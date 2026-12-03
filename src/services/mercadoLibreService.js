const config = require('../config');
const tiendas = require('./tiendaService');
const eventos = require('./eventosService');

// Mercado Libre: app de developers.mercadolibre.com.ar (ML_CLIENT_ID / ML_CLIENT_SECRET),
// con los permisos offline_access + lectura/escritura y las notificaciones
// (orders_v2, questions, items) apuntando a {APP_URL}/mercadolibre/notificaciones.
//
// Token: dura 6 h. El refresh token sirve UNA sola vez: cada renovación devuelve
// otro y se guarda siempre el último (si se pierde, hay que volver a conectar).
// Un refresh por Cliente a la vez; si dos instancias chocan, la que pierde relee
// el token que dejó la otra. La tarea periódica lo renueva antes de que venza.
//
// Notificaciones: { resource: '/orders/123', user_id, topic, application_id, ... }.
// Hay que responder 200 al toque (si no, Mercado Libre reintenta y después las
// apaga) y recién ahí ir a buscar el recurso.

const PLATAFORMA = 'mercadolibre';
const API = 'https://api.mercadolibre.com';
const TIMEOUT_MS = 30 * 1000;
const RENOVAR_ANTES_MS = 60 * 60 * 1000; // la tarea renueva si vence en menos de 1 h
const RENOVAR_YA_MS = 5 * 60 * 1000;     // una llamada renueva si vence en menos de 5 min
const DIAS_PEDIDOS = 60;
const MAX_RESPUESTA = 2000;

class ErrorMercadoLibre extends Error {
  constructor(message, { status = null, tokenInvalido = false } = {}) {
    super(message);
    this.name = 'ErrorMercadoLibre';
    this.status = status;
    this.tokenInvalido = tokenInvalido;
  }
}

const disponible = () => Boolean(config.mercadoLibre.clientId && config.mercadoLibre.clientSecret);

function urlAutorizacion({ state, redirectUri }) {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: config.mercadoLibre.clientId,
    redirect_uri: redirectUri,
    state,
  });
  return `${config.mercadoLibre.authUrl}?${params}`;
}

async function pedirToken(params) {
  let res;
  try {
    res = await fetch(`${API}/oauth/token`, {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.mercadoLibre.clientId,
        client_secret: config.mercadoLibre.clientSecret,
        ...params,
      }),
    });
  } catch (err) {
    throw new ErrorMercadoLibre(`No se pudo conectar con Mercado Libre: ${err.message}`);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.access_token) {
    const invalido = res.status === 400 || res.status === 401;
    throw new ErrorMercadoLibre(`Mercado Libre no entregó el acceso: ${data?.message || data?.error || `HTTP ${res.status}`}`, { status: res.status, tokenInvalido: invalido });
  }
  return data;
}

// ── Token vigente ──
const renovando = new Map(); // clienteId -> promesa
// Lo último que renovó este proceso: una conexión leída antes de renovar no debe
// volver a gastar el refresh token viejo.
const frescos = new Map(); // clienteId -> { accessToken, refreshToken, tokenExpira, refreshTokenEnc }
function actualizarCon(conexion) {
  const f = frescos.get(conexion.clienteId);
  if (f && (!conexion.tokenExpira || new Date(f.tokenExpira) > new Date(conexion.tokenExpira))) Object.assign(conexion, f);
  return conexion;
}

async function renovar(conexion) {
  const { clienteId } = conexion;
  if (!renovando.has(clienteId)) {
    const p = (async () => {
      if (!conexion.refreshToken) throw new ErrorMercadoLibre('Falta el permiso de acceso sin conexión. Volvé a conectar Mercado Libre.', { tokenInvalido: true });
      try {
        const t = await pedirToken({ grant_type: 'refresh_token', refresh_token: conexion.refreshToken });
        // Se guarda ANTES de usarlo: el refresh viejo ya no sirve.
        await tiendas.guardarTokens(clienteId, PLATAFORMA, { accessToken: t.access_token, refreshToken: t.refresh_token, expiraSeg: t.expires_in });
        frescos.set(clienteId, {
          accessToken: t.access_token,
          refreshToken: t.refresh_token || conexion.refreshToken,
          tokenExpira: new Date(Date.now() + t.expires_in * 1000),
          refreshTokenEnc: null, // ya no es el de la base que se leyó
        });
        return t.access_token;
      } catch (err) {
        if (err instanceof ErrorMercadoLibre && err.tokenInvalido) {
          // Otra instancia pudo haberlo renovado recién: el refresh que usamos quedó viejo.
          const actual = await tiendas.obtener(clienteId, PLATAFORMA);
          if (actual?.refreshTokenEnc && actual.refreshTokenEnc !== conexion.refreshTokenEnc && actual.accessToken) {
            frescos.set(clienteId, {
              accessToken: actual.accessToken,
              refreshToken: actual.refreshToken,
              tokenExpira: actual.tokenExpira || new Date(Date.now() + 3600e3),
              refreshTokenEnc: actual.refreshTokenEnc,
            });
            return actual.accessToken;
          }
          await tiendas.marcarError(clienteId, PLATAFORMA, 'Mercado Libre venció el acceso. Volvé a conectar la cuenta.').catch(() => {});
        }
        throw err;
      } finally {
        renovando.delete(clienteId);
      }
    })();
    renovando.set(clienteId, p);
  }
  return renovando.get(clienteId);
}

async function tokenDe(conexion, margenMs = RENOVAR_YA_MS) {
  if (conexion) actualizarCon(conexion);
  if (!conexion?.accessToken) throw new ErrorMercadoLibre('No se pudo leer el acceso guardado. Volvé a conectar Mercado Libre.', { tokenInvalido: true });
  const vence = conexion.tokenExpira ? new Date(conexion.tokenExpira).getTime() : 0;
  if (vence && vence - Date.now() > margenMs) return conexion.accessToken;
  return renovar(conexion);
}

async function api(conexion, path, { method = 'GET', body, reintentos = 0 } = {}) {
  const token = await tokenDe(conexion);
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new ErrorMercadoLibre(`No se pudo conectar con Mercado Libre: ${err.message}`);
  }
  // Token revocado o vencido antes de tiempo: se renueva y se reintenta. Hasta dos
  // veces: la primera puede devolver el token que dejó otra instancia, ya vencido.
  if (res.status === 401 && reintentos < 2) {
    actualizarCon(conexion);
    if (conexion.accessToken === token) {
      await renovar(conexion);
      // Lo que dejó la renovación (propia o de otra instancia) manda, aunque venza antes.
      const f = frescos.get(conexion.clienteId);
      if (f) Object.assign(conexion, f);
    }
    return api(conexion, path, { method, body, reintentos: reintentos + 1 });
  }
  if (res.status === 404 && method === 'GET') return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const detalle = data?.message || data?.error || `HTTP ${res.status}`;
    if (res.status === 429) throw new ErrorMercadoLibre('Mercado Libre está limitando las consultas. Probá en unos minutos.', { status: 429 });
    throw new ErrorMercadoLibre(`Mercado Libre respondió: ${detalle}`, { status: res.status });
  }
  return data;
}

// ── Conexión ──
async function conectar(clienteId, { code, redirectUri }) {
  const t = await pedirToken({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });
  const temporal = { clienteId, accessToken: t.access_token, tokenExpira: new Date(Date.now() + t.expires_in * 1000) };
  const yo = await api(temporal, '/users/me');
  if (!yo?.id) throw new ErrorMercadoLibre('Mercado Libre no devolvió los datos de la cuenta.');
  await tiendas.guardar(clienteId, PLATAFORMA, {
    cuentaId: String(yo.id),
    nombre: yo.nickname || `Usuario ${yo.id}`,
    url: yo.permalink || null,
    moneda: null,
    accessToken: t.access_token,
    refreshToken: t.refresh_token || null,
    expiraSeg: t.expires_in,
  });
  return { nombre: yo.nickname, sinRefresh: !t.refresh_token };
}

const desconectar = clienteId => tiendas.borrar(clienteId, PLATAFORMA);

// ── Mapeo ──
function skuDe(objeto) {
  if (objeto?.seller_custom_field) return objeto.seller_custom_field;
  const attr = (objeto?.attributes || []).find(a => a.id === 'SELLER_SKU');
  return attr?.value_name || null;
}

function articulosDeItem(item) {
  const imagenes = (item.pictures || []).map(p => p.secure_url || p.url).filter(Boolean);
  const marca = (item.attributes || []).find(a => a.id === 'BRAND')?.value_name || null;
  const base = {
    descripcion: null,
    precioComparacion: item.original_price && Number(item.original_price) > Number(item.price) ? item.original_price : null,
    activo: item.status === 'active',
    usaStock: true,
    imagenes,
    marca,
    categoria: null,
    etiquetas: [],
    urlTienda: item.permalink || null,
  };
  const variaciones = Array.isArray(item.variations) ? item.variations : [];
  if (!variaciones.length) {
    return [{ ...base, externoId: item.id, codigo: skuDe(item), nombre: item.title, precio: item.price, stock: item.available_quantity ?? 0, opciones: [], codigoBarras: null }];
  }
  return variaciones.map((v) => {
    const valores = (v.attribute_combinations || []).map(a => a.value_name).filter(Boolean);
    return {
      ...base,
      externoId: `${item.id}:${v.id}`,
      codigo: skuDe(v) || skuDe(item),
      nombre: valores.length ? `${item.title} - ${valores.join(' / ')}` : `${item.title} (${v.id})`,
      precio: v.price ?? item.price,
      stock: v.available_quantity ?? 0,
      opciones: valores,
      codigoBarras: null,
    };
  });
}

const ESTADOS = {
  paid: 'pagado', confirmed: 'confirmado', payment_required: 'pendiente', payment_in_process: 'pendiente',
  partially_paid: 'pago parcial', partially_refunded: 'devuelto parcial', pending_cancel: 'cancelando', cancelled: 'cancelado', invalid: 'cancelado',
};

function pedido(o) {
  const b = o.buyer || {};
  const nombre = [b.first_name, b.last_name].filter(Boolean).join(' ');
  return {
    pedidoId: o.id,
    numero: String(o.pack_id || o.id),
    estado: ESTADOS[o.status] || o.status,
    estadoPago: o.status,
    estadoEnvio: o.shipping?.status || null,
    total: o.total_amount,
    moneda: o.currency_id,
    comprador: nombre ? `${nombre} (${b.nickname || b.id})` : (b.nickname || (b.id ? `Comprador ${b.id}` : null)),
    telefono: null,
    email: null,
    items: (o.order_items || []).map(i => ({ nombre: i.item?.title, cantidad: Number(i.quantity) || 1, precio: Number(i.unit_price) || 0 })),
    fecha: o.date_created,
  };
}

// ── Sincronización ──
async function idsDeItems(conexion) {
  const ids = [];
  let scroll = null;
  for (let vuelta = 0; vuelta < 1000; vuelta++) {
    const qs = new URLSearchParams({ status: 'active', search_type: 'scan', limit: '100' });
    if (scroll) qs.set('scroll_id', scroll);
    const r = await api(conexion, `/users/${conexion.cuentaId}/items/search?${qs}`);
    const lote = r?.results || [];
    if (!lote.length) break;
    ids.push(...lote);
    scroll = r.scroll_id;
    if (!scroll) break;
  }
  return [...new Set(ids)];
}

async function itemsPorId(conexion, ids) {
  const items = [];
  for (let i = 0; i < ids.length; i += 20) {
    const lote = ids.slice(i, i + 20);
    const r = await api(conexion, `/items?ids=${lote.map(encodeURIComponent).join(',')}`);
    for (const x of r || []) if (x?.code === 200 && x.body) items.push(x.body);
  }
  return items;
}

async function sincronizarCatalogo(clienteId) {
  const conexion = await tiendas.obtener(clienteId, PLATAFORMA);
  if (!conexion?.accessToken || !conexion.catalogo) return null;
  const progreso = { creados: 0, actualizados: 0, desactivados: 0, errores: 0 };
  const ids = await idsDeItems(conexion);
  const items = await itemsPorId(conexion, ids);
  const vigentes = [];
  for (const item of items) {
    for (const a of articulosDeItem(item)) {
      try {
        const r = await tiendas.guardarArticulo(clienteId, PLATAFORMA, a);
        if (a.activo) vigentes.push(a.externoId);
        if (r.creado) progreso.creados++; else progreso.actualizados++;
      } catch (err) {
        progreso.errores++;
        console.warn(`[mercadolibre] No se pudo guardar ${a.externoId} (cliente ${clienteId}):`, err.message);
      }
    }
  }
  if (ids.length) progreso.desactivados = await tiendas.desactivarFaltantes(clienteId, PLATAFORMA, vigentes);
  await tiendas.marcar(clienteId, PLATAFORMA, 'sync');
  return progreso;
}

async function sincronizarPedidos(clienteId) {
  const conexion = await tiendas.obtener(clienteId, PLATAFORMA);
  if (!conexion?.accessToken) return 0;
  const desde = conexion.cursorPedidos ? new Date(new Date(conexion.cursorPedidos).getTime() - 10 * 60 * 1000) : new Date(Date.now() - DIAS_PEDIDOS * 86400000);
  let ultimo = conexion.cursorPedidos ? new Date(conexion.cursorPedidos) : null;
  let total = 0;
  for (let offset = 0; offset < 10000; offset += 50) {
    const qs = new URLSearchParams({
      seller: conexion.cuentaId,
      'order.date_last_updated.from': desde.toISOString(),
      sort: 'date_asc',
      limit: '50',
      offset: String(offset),
    });
    const r = await api(conexion, `/orders/search?${qs}`);
    const lote = r?.results || [];
    for (const o of lote) {
      await tiendas.guardarPedido(clienteId, PLATAFORMA, pedido(o));
      const u = new Date(o.date_last_updated || o.date_created);
      if (!Number.isNaN(u.getTime()) && (!ultimo || u > ultimo)) ultimo = u;
    }
    total += lote.length;
    if (lote.length < 50) break;
  }
  if (ultimo) await tiendas.marcar(clienteId, PLATAFORMA, 'cursor', { cursor: ultimo });
  if (total) eventos.emitir(clienteId, 'tienda');
  return total;
}

const titulos = new Map(); // itemId -> { titulo, url, t }
async function datosItem(conexion, itemId) {
  const c = titulos.get(itemId);
  if (c && Date.now() - c.t < 3600e3) return c;
  const item = await api(conexion, `/items/${encodeURIComponent(itemId)}?attributes=title,permalink`).catch(() => null);
  const d = { titulo: item?.title || null, url: item?.permalink || null, t: Date.now() };
  if (titulos.size > 2000) titulos.clear();
  titulos.set(itemId, d);
  return d;
}

async function guardarPregunta(conexion, q) {
  const item = q.item_id ? await datosItem(conexion, q.item_id) : {};
  const nueva = await tiendas.guardarPregunta(conexion.clienteId, {
    id: q.id,
    itemId: q.item_id,
    itemTitulo: item.titulo,
    itemUrl: item.url,
    texto: q.text,
    estado: q.status,
    respuesta: q.answer?.text || null,
    fecha: q.date_created,
    respondidaEn: q.answer?.date_created || null,
  });
  eventos.emitir(conexion.clienteId, 'pregunta');
  return nueva;
}

// Las preguntas sin responder (por si se perdió alguna notificación).
async function sincronizarPreguntas(clienteId) {
  const conexion = await tiendas.obtener(clienteId, PLATAFORMA);
  if (!conexion?.accessToken) return 0;
  const qs = new URLSearchParams({ seller_id: conexion.cuentaId, status: 'UNANSWERED', api_version: '4', limit: '50', sort_fields: 'date_created', sort_types: 'DESC' });
  const r = await api(conexion, `/questions/search?${qs}`);
  const preguntas = r?.questions || [];
  for (const q of preguntas) await guardarPregunta(conexion, q);
  return preguntas.length;
}

class ErrorRespuesta extends Error {}

async function responderPregunta(clienteId, preguntaId, textoRespuesta, usuario) {
  const respuesta = String(textoRespuesta || '').trim();
  if (!respuesta) throw new ErrorRespuesta('Escribí La Respuesta');
  if (respuesta.length > MAX_RESPUESTA) throw new ErrorRespuesta(`La Respuesta Puede Tener Hasta ${MAX_RESPUESTA} Caracteres`);
  const pregunta = await tiendas.obtenerPregunta(clienteId, preguntaId);
  if (!pregunta) throw new ErrorRespuesta('Pregunta No Encontrada');
  if (pregunta.estado !== 'UNANSWERED') throw new ErrorRespuesta('Esa Pregunta Ya No Se Puede Responder');
  const conexion = await tiendas.obtener(clienteId, PLATAFORMA);
  if (!conexion?.accessToken) throw new ErrorRespuesta('Primero Conectá Mercado Libre');
  try {
    await api(conexion, '/answers', { method: 'POST', body: { question_id: Number(preguntaId), text: respuesta } });
  } catch (err) {
    if (err instanceof ErrorMercadoLibre && err.status && err.status < 500 && err.status !== 429) {
      throw new ErrorRespuesta('Mercado Libre No Aceptó La Respuesta (Revisá Que No Tenga Datos De Contacto)');
    }
    throw err;
  }
  await tiendas.marcarRespondida(clienteId, preguntaId, respuesta, usuario);
  eventos.emitir(clienteId, 'pregunta');
}

// ── Notificaciones ──
async function procesarNotificacion(n) {
  if (String(n.application_id) !== String(config.mercadoLibre.clientId)) return;
  const conexiones = await tiendas.porPlataforma(PLATAFORMA, String(n.user_id));
  const recurso = String(n.resource || '');
  for (const conexion of conexiones) {
    if (!conexion.accessToken || conexion.estado === 'desinstalada') continue;
    const { clienteId } = conexion;
    if (n.topic === 'orders_v2' || n.topic === 'orders') {
      const id = recurso.match(/\/orders\/(\d+)/)?.[1];
      const o = id && await api(conexion, `/orders/${id}`);
      if (o) { await tiendas.guardarPedido(clienteId, PLATAFORMA, pedido(o)); eventos.emitir(clienteId, 'tienda'); }
    } else if (n.topic === 'questions') {
      const id = recurso.match(/\/questions\/(\d+)/)?.[1];
      const q = id && await api(conexion, `/questions/${id}?api_version=4`);
      if (q) await guardarPregunta(conexion, q);
    } else if (n.topic === 'items' && conexion.catalogo) {
      const id = recurso.match(/\/items\/(\w+)/)?.[1];
      const item = id && await api(conexion, `/items/${id}`);
      if (!item) { if (id) await tiendas.desactivarProducto(clienteId, PLATAFORMA, id); continue; }
      const articulos = articulosDeItem(item);
      for (const a of articulos) await tiendas.guardarArticulo(clienteId, PLATAFORMA, a);
    }
  }
}

const cola = new Map(); // user_id -> promesa
function encolar(n) {
  const clave = String(n.user_id);
  const anterior = cola.get(clave) || Promise.resolve();
  const siguiente = anterior
    .then(() => procesarNotificacion(n))
    .catch(err => console.warn(`[mercadolibre] Error procesando ${n.topic} ${n.resource}:`, err.message))
    .finally(() => { if (cola.get(clave) === siguiente) cola.delete(clave); });
  cola.set(clave, siguiente);
}

// POST /mercadolibre/notificaciones: 200 al toque, después se procesa.
function notificacionHandler(req, res) {
  const n = req.body && typeof req.body === 'object' ? req.body : {};
  res.status(200).send('ok');
  if (!n.user_id || !n.topic || !n.resource) return;
  setImmediate(() => encolar(n));
}

// Tarea periódica: renueva antes de que venza (así el refresh token no caduca nunca).
async function mantenerToken(conexion) {
  await tokenDe(conexion, RENOVAR_ANTES_MS);
}

module.exports = {
  PLATAFORMA,
  ErrorMercadoLibre,
  ErrorRespuesta,
  disponible,
  urlAutorizacion,
  conectar,
  desconectar,
  sincronizarCatalogo,
  sincronizarPedidos,
  sincronizarPreguntas,
  responderPregunta,
  mantenerToken,
  notificacionHandler,
  procesarNotificacion,
  articulosDeItem,
  pedido,
};
