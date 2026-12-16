const crypto = require('crypto');
const config = require('../config');
const tiendas = require('./tiendaService');
const eventos = require('./eventosService');
const { igualesSeguro } = require('./cryptoService');

// Tiendanube (Nuvemshop): app de partners.tiendanube.com (TIENDANUBE_APP_ID /
// TIENDANUBE_CLIENT_SECRET). El comerciante toca "Conectar", acepta en Tiendanube
// y vuelve a /tiendanube/callback con un code (vence en 5 min) que se canjea por
// un token que no vence (se invalida si desinstala la app).
// API: https://api.tiendanube.com/{version}/{store_id}, Authorization: Bearer,
// User-Agent obligatorio. Límite: balde de 40 pedidos, 2 por segundo.
// Webhooks: {store_id, event, id}, firmados con x-linkedstore-hmac-sha256 =
// HMAC-SHA256 hex del body crudo con el client secret; hay que responder en < 3 s.

const PLATAFORMA = 'tiendanube';
const TIMEOUT_MS = 30 * 1000;
const POR_PAGINA = 200;
const DIAS_PEDIDOS = 60;
const EVENTOS_WEBHOOK = [
  'product/created', 'product/updated', 'product/deleted',
  'order/created', 'order/updated', 'order/paid', 'order/cancelled', 'order/fulfilled',
  'app/uninstalled',
];

class ErrorTiendanube extends Error {
  constructor(message, { status = null, tokenInvalido = false } = {}) {
    super(message);
    this.name = 'ErrorTiendanube';
    this.status = status;
    this.tokenInvalido = tokenInvalido;
  }
}

const disponible = () => Boolean(config.tiendanube.appId && config.tiendanube.clientSecret);

function urlAutorizacion(state) {
  return `https://www.tiendanube.com/apps/${encodeURIComponent(config.tiendanube.appId)}/authorize?state=${encodeURIComponent(state)}`;
}

async function canjearCodigo(code) {
  let res;
  try {
    res = await fetch('https://www.tiendanube.com/apps/authorize/token', {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': config.tiendanube.userAgent },
      body: JSON.stringify({
        client_id: config.tiendanube.appId,
        client_secret: config.tiendanube.clientSecret,
        grant_type: 'authorization_code',
        code,
      }),
    });
  } catch (err) {
    throw new ErrorTiendanube(`No se pudo conectar con Tiendanube: ${err.message}`);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.access_token) {
    throw new ErrorTiendanube(`Tiendanube no entregó el acceso: ${data?.error_description || data?.error || `HTTP ${res.status}`}`);
  }
  return { token: data.access_token, storeId: String(data.user_id ?? data.store_id) };
}

const esperar = ms => new Promise(r => setTimeout(r, ms));

// Llamada a la API con la tienda del Cliente. Reintenta 429 respetando el balde.
async function api(conexion, path, { method = 'GET', body, intento = 0 } = {}) {
  const url = `https://api.tiendanube.com/${config.tiendanube.apiVersion}/${conexion.cuentaId}${path}`;
  let res;
  try {
    res = await fetch(url, {
      method,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${conexion.accessToken}`,
        'User-Agent': config.tiendanube.userAgent,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new ErrorTiendanube(`No se pudo conectar con Tiendanube: ${err.message}`);
  }
  if (res.status === 429 && intento < 4) {
    const reset = Number(res.headers.get('x-rate-limit-reset'));
    await esperar(Math.min(10000, Number.isFinite(reset) && reset > 0 ? reset : 1000 * (intento + 1)));
    return api(conexion, path, { method, body, intento: intento + 1 });
  }
  if (res.status === 404 && method === 'GET') return null;
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) throw new ErrorTiendanube('Tiendanube rechazó el acceso (la app se desinstaló o se volvió a instalar). Volvé a conectar.', { status: 401, tokenInvalido: true });
    if (res.status === 402) throw new ErrorTiendanube('La tienda o la app están suspendidas por falta de pago en Tiendanube.', { status: 402 });
    const detalle = data?.description || data?.message || data?.error || `HTTP ${res.status}`;
    throw new ErrorTiendanube(`Tiendanube respondió: ${typeof detalle === 'string' ? detalle : JSON.stringify(detalle)}`, { status: res.status });
  }
  return { data, link: res.headers.get('link') || '' };
}

// Recorre todas las páginas (per_page = 200).
async function todasLasPaginas(conexion, path, params = {}) {
  const items = [];
  for (let page = 1; page <= 500; page++) {
    const qs = new URLSearchParams({ ...params, page: String(page), per_page: String(POR_PAGINA) });
    const r = await api(conexion, `${path}?${qs}`);
    const lote = Array.isArray(r?.data) ? r.data : [];
    items.push(...lote);
    if (lote.length < POR_PAGINA || !/rel="next"/.test(r.link)) break;
  }
  return items;
}

// ── Conexión ──
async function conectar(clienteId, code) {
  return guardarConexion(clienteId, await canjearCodigo(code));
}

// Nombre de la tienda (para mostrar antes de confirmar una instalación desde el App Store).
async function datosTienda({ token, storeId }) {
  const tienda = (await api({ cuentaId: storeId, accessToken: token }, '/store'))?.data || {};
  return {
    nombre: texto(tienda.name) || `Tienda ${storeId}`,
    url: tienda.url_with_protocol || (tienda.original_domain ? `https://${tienda.original_domain}` : null),
    moneda: tienda.main_currency || null,
  };
}

// Con el acceso ya canjeado: lo guarda en el Cliente y registra los webhooks.
async function guardarConexion(clienteId, { token, storeId }) {
  const conexion = { cuentaId: storeId, accessToken: token };
  const { nombre, url, moneda } = await datosTienda({ token, storeId });
  await tiendas.guardar(clienteId, PLATAFORMA, { cuentaId: storeId, nombre, url, moneda, accessToken: token });
  const fallas = await registrarWebhooks({ ...conexion, clienteId }).catch(err => [err.message]);
  if (fallas.length) console.warn(`[tiendanube] Webhooks con problemas (cliente ${clienteId}):`, fallas.join(' | '));
  return { nombre, fallas };
}

function webhookUrl() {
  return `${config.appUrl}/tiendanube/webhooks`;
}

// Tiendanube no acepta localhost: sin APP_URL pública no se registran (queda la sync periódica).
async function registrarWebhooks(conexion) {
  if (!/^https:\/\//.test(config.appUrl || '')) return ['Falta APP_URL con https: no se registraron avisos automáticos'];
  const existentes = (await api(conexion, '/webhooks'))?.data || [];
  const fallas = [];
  for (const event of EVENTOS_WEBHOOK) {
    if (existentes.some(w => w.event === event && w.url === webhookUrl())) continue;
    try {
      await api(conexion, '/webhooks', { method: 'POST', body: { event, url: webhookUrl() } });
    } catch (err) {
      fallas.push(`${event}: ${err.message}`);
    }
  }
  return fallas;
}

async function desconectar(clienteId) {
  const conexion = await tiendas.obtener(clienteId, PLATAFORMA);
  if (conexion?.accessToken) {
    try {
      const existentes = (await api(conexion, '/webhooks'))?.data || [];
      for (const w of existentes.filter(x => x.url === webhookUrl())) await api(conexion, `/webhooks/${w.id}`, { method: 'DELETE' });
    } catch (err) {
      console.warn(`[tiendanube] No se pudieron borrar los webhooks (cliente ${clienteId}):`, err.message);
    }
  }
  await tiendas.borrar(clienteId, PLATAFORMA);
}

// ── Mapeo ──
// Los textos vienen por idioma: { es: '...', pt: '...' }.
function texto(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  return v.es || v.es_AR || v.es_MX || v.pt || v.en || Object.values(v).find(x => typeof x === 'string') || '';
}

const sinHtml = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

function articulosDeProducto(producto, conexion) {
  const nombre = texto(producto.name).trim();
  const variantes = Array.isArray(producto.variants) ? producto.variants : [];
  const imagenes = (producto.images || []).map(i => i.src).filter(Boolean);
  const urlBase = conexion.url && texto(producto.handle) ? `${conexion.url.replace(/\/+$/, '')}/productos/${texto(producto.handle)}/` : null;
  const categorias = (producto.categories || []).map(c => (typeof c === 'object' ? texto(c.name) : null)).filter(Boolean);
  const etiquetas = String(producto.tags || '').split(',').map(t => t.trim()).filter(Boolean);
  return variantes.map((v) => {
    const valores = (v.values || []).map(texto).filter(Boolean);
    const conVariante = variantes.length > 1 && valores.length;
    const promo = v.promotional_price != null && Number(v.promotional_price) > 0 && Number(v.promotional_price) < Number(v.price);
    return {
      externoId: `${producto.id}:${v.id}`,
      codigo: v.sku || null,
      nombre: conVariante ? `${nombre} - ${valores.join(' / ')}` : nombre,
      descripcion: sinHtml(texto(producto.description)) || null,
      precio: promo ? v.promotional_price : v.price,
      precioComparacion: promo ? v.price : null,
      activo: producto.published !== false && v.price != null,
      // stock null = sin control de stock (infinito).
      usaStock: v.stock_management === true && v.stock != null,
      stock: v.stock ?? 0,
      imagenes,
      marca: producto.brand || null,
      categoria: categorias.join(' > ') || null,
      etiquetas,
      opciones: valores,
      urlTienda: urlBase,
      codigoBarras: v.barcode || null,
    };
  });
}

const ESTADOS = { open: 'abierto', closed: 'cerrado', cancelled: 'cancelado' };

function pedido(o) {
  const cliente = o.customer || {};
  return {
    pedidoId: o.id,
    numero: o.number != null ? `#${o.number}` : String(o.id),
    estado: ESTADOS[o.status] || o.status,
    estadoPago: o.payment_status,
    estadoEnvio: o.shipping_status,
    total: o.total,
    moneda: o.currency,
    comprador: o.contact_name || cliente.name || null,
    telefono: o.contact_phone || cliente.phone || null,
    email: o.contact_email || cliente.email || null,
    items: (o.products || []).map(p => ({ nombre: p.name, cantidad: Number(p.quantity) || 1, precio: Number(p.price) || 0 })),
    fecha: o.created_at,
  };
}

// ── Sincronización ──
async function sincronizarCatalogo(clienteId) {
  const conexion = await tiendas.obtener(clienteId, PLATAFORMA);
  if (!conexion?.accessToken) return null;
  const progreso = { creados: 0, actualizados: 0, desactivados: 0, errores: 0 };
  try {
    const productos = await todasLasPaginas(conexion, '/products');
    const vigentes = [];
    for (const p of productos) {
      for (const a of articulosDeProducto(p, conexion)) {
        try {
          const r = await tiendas.guardarArticulo(clienteId, PLATAFORMA, a);
          vigentes.push(a.externoId);
          if (r.creado) progreso.creados++; else progreso.actualizados++;
        } catch (err) {
          progreso.errores++;
          console.warn(`[tiendanube] No se pudo guardar ${a.externoId} (cliente ${clienteId}):`, err.message);
        }
      }
    }
    // Si la tienda devolvió 0 productos por un error raro, no se apaga todo el catálogo.
    if (productos.length) progreso.desactivados = await tiendas.desactivarFaltantes(clienteId, PLATAFORMA, vigentes);
    await tiendas.marcar(clienteId, PLATAFORMA, 'sync');
    return progreso;
  } catch (err) {
    await alFallar(clienteId, err);
    throw err;
  }
}

async function sincronizarPedidos(clienteId) {
  const conexion = await tiendas.obtener(clienteId, PLATAFORMA);
  if (!conexion?.accessToken) return 0;
  const desde = conexion.cursorPedidos ? new Date(new Date(conexion.cursorPedidos).getTime() - 10 * 60 * 1000) : new Date(Date.now() - DIAS_PEDIDOS * 86400000);
  try {
    const pedidos = await todasLasPaginas(conexion, '/orders', { updated_at_min: desde.toISOString() });
    let ultimo = conexion.cursorPedidos ? new Date(conexion.cursorPedidos) : null;
    for (const o of pedidos) {
      await tiendas.guardarPedido(clienteId, PLATAFORMA, pedido(o));
      const u = new Date(o.updated_at || o.created_at);
      if (!Number.isNaN(u.getTime()) && (!ultimo || u > ultimo)) ultimo = u;
    }
    if (ultimo) await tiendas.marcar(clienteId, PLATAFORMA, 'cursor', { cursor: ultimo });
    if (pedidos.length) eventos.emitir(clienteId, 'tienda');
    return pedidos.length;
  } catch (err) {
    await alFallar(clienteId, err);
    throw err;
  }
}

async function alFallar(clienteId, err) {
  if (err instanceof ErrorTiendanube && (err.tokenInvalido || err.status === 402)) {
    await tiendas.marcarError(clienteId, PLATAFORMA, err.message).catch(() => {});
  }
}

// ── Webhooks ──
function firmaValida(cuerpoCrudo, firma) {
  if (!firma || !config.tiendanube.clientSecret) return false;
  const calculada = crypto.createHmac('sha256', config.tiendanube.clientSecret).update(cuerpoCrudo).digest('hex');
  return igualesSeguro(calculada, String(firma).trim().toLowerCase());
}

async function procesarAviso(aviso) {
  const storeId = String(aviso.store_id ?? '');
  const evento = String(aviso.event || '');
  if (!storeId || !evento) return;
  // Privacidad (LGPD). Lo único personal que guardamos de Tiendanube es el comprador
  // (nombre, teléfono, email) de cada pedido. data_request: el pedido de datos lo
  // atiende Ryu por mail (ver /privacidad); acá solo queda registrado.
  if (evento === 'customers/data_request') {
    console.log(`[tiendanube] Pedido de datos de un comprador (tienda ${storeId}, cliente ${aviso.customer?.id ?? '?'}).`);
    return;
  }
  const conexiones = await tiendas.porPlataforma(PLATAFORMA, storeId);
  if (evento === 'customers/redact' || evento === 'store/redact') {
    const redactCliente = evento === 'customers/redact';
    const pedidoIds = redactCliente ? (aviso.orders_to_redact || []) : null;
    const email = redactCliente ? (aviso.customer?.email || null) : null;
    for (const { clienteId } of conexiones) {
      const n = await tiendas.anonimizarPedidos(clienteId, PLATAFORMA, { pedidoIds, email });
      if (!redactCliente) await tiendas.borrar(clienteId, PLATAFORMA);
      console.log(`[tiendanube] ${evento} de la tienda ${storeId} (cliente ${clienteId}): ${n} pedidos anonimizados.`);
    }
    return;
  }
  for (const conexion of conexiones) {
    const { clienteId } = conexion;
    if (evento === 'app/uninstalled') {
      await tiendas.marcar(clienteId, PLATAFORMA, 'estado', { estado: 'desinstalada', ultimoError: 'La app se desinstaló desde Tiendanube.' });
      continue;
    }
    if (!conexion.accessToken || conexion.estado === 'desinstalada') continue;
    if (evento.startsWith('product/')) {
      if (!conexion.catalogo) continue;
      if (evento === 'product/deleted') {
        await tiendas.desactivarProducto(clienteId, PLATAFORMA, aviso.id);
        continue;
      }
      const r = await api(conexion, `/products/${encodeURIComponent(aviso.id)}`);
      if (!r?.data) { await tiendas.desactivarProducto(clienteId, PLATAFORMA, aviso.id); continue; }
      const nuevos = articulosDeProducto(r.data, conexion);
      for (const a of nuevos) await tiendas.guardarArticulo(clienteId, PLATAFORMA, a);
      // Variantes que se borraron del producto.
      await desactivarVariantesQuitadas(clienteId, aviso.id, nuevos);
    } else if (evento.startsWith('order/')) {
      const r = await api(conexion, `/orders/${encodeURIComponent(aviso.id)}`);
      if (r?.data) {
        await tiendas.guardarPedido(clienteId, PLATAFORMA, pedido(r.data));
        eventos.emitir(clienteId, 'tienda');
      }
    }
  }
}

// Un producto sin variantes queda apagado entero. Si se borró solo una variante,
// la sync diaria (desactivarFaltantes) la apaga.
async function desactivarVariantesQuitadas(clienteId, productoId, vigentes) {
  if (!vigentes.length) await tiendas.desactivarProducto(clienteId, PLATAFORMA, productoId);
}

const cola = new Map(); // store_id -> promesa (los avisos de una tienda, de a uno)
function encolar(aviso) {
  const clave = String(aviso.store_id);
  const anterior = cola.get(clave) || Promise.resolve();
  const siguiente = anterior
    .then(() => procesarAviso(aviso))
    .catch(err => console.warn(`[tiendanube] Error procesando ${aviso.event} de ${clave}:`, err.message))
    .finally(() => { if (cola.get(clave) === siguiente) cola.delete(clave); });
  cola.set(clave, siguiente);
}

// ---- Editar desde el portal (permiso write_products) -----------------------
// El nombre y la descripción son del producto (en todos sus idiomas va el mismo
// cambio solo en el principal); SKU, precio y stock son de la variante. Si la
// variante está en oferta, "precio" es el de oferta (lo que cobra), igual que al
// sincronizar. Después se relee el producto y se guarda acá sin esperar el webhook.
const IDIOMAS = ['es', 'es_AR', 'es_MX', 'pt', 'en'];
const idiomaDe = v => (v && typeof v === 'object' ? IDIOMAS.find(k => typeof v[k] === 'string') || Object.keys(v)[0] || 'es' : 'es');
const multi = v => (v && typeof v === 'object' ? v : {});
const escaparHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const aHtml = s => (s ? `<p>${escaparHtml(s).replace(/\r?\n/g, '<br>')}</p>` : '');

class ArticuloNoEncontrado extends ErrorTiendanube {}

async function productoYVariante(conexion, externoId) {
  const [productoId, varianteId] = String(externoId || '').split(':');
  if (!productoId || !varianteId) throw new ArticuloNoEncontrado('No encontramos este artículo en Tiendanube. Tocá "Sincronizar ahora" y probá de nuevo.', { status: 404 });
  const r = await api(conexion, `/products/${encodeURIComponent(productoId)}`);
  const producto = r?.data;
  const variante = (producto?.variants || []).find(v => String(v.id) === varianteId);
  if (!variante) throw new ArticuloNoEncontrado('Este artículo ya no está en Tiendanube.', { status: 404 });
  return { producto, variante, productoId, varianteId };
}

async function aplicarCambios(clienteId, conexion, { productoId, varianteId }, cambiosProducto, cambiosVariante) {
  const base = `/products/${encodeURIComponent(productoId)}`;
  if (Object.keys(cambiosProducto).length) await api(conexion, base, { method: 'PUT', body: cambiosProducto });
  if (Object.keys(cambiosVariante).length) await api(conexion, `${base}/variants/${encodeURIComponent(varianteId)}`, { method: 'PUT', body: cambiosVariante });
  const r = await api(conexion, base);
  if (r?.data) for (const a of articulosDeProducto(r.data, conexion)) await tiendas.guardarArticulo(clienteId, PLATAFORMA, a);
}

// datos = { nombre, descripcion, codigo, precio, usaStock, stock }
async function editarArticulo(clienteId, conexion, externoId, datos) {
  const pv = await productoYVariante(conexion, externoId);
  const { producto, variante } = pv;
  const cambiosProducto = {};
  const cambiosVariante = {};

  // El nombre del artículo de una variante es "Producto - Talle / Color": se edita el del producto.
  const variantes = producto.variants || [];
  const valores = (variante.values || []).map(texto).filter(Boolean);
  const sufijo = variantes.length > 1 && valores.length ? ` - ${valores.join(' / ')}` : '';
  let nombre = String(datos.nombre || '').trim();
  if (sufijo && nombre.endsWith(sufijo)) nombre = nombre.slice(0, -sufijo.length).trim();
  if (nombre && nombre !== texto(producto.name).trim()) {
    cambiosProducto.name = { ...multi(producto.name), [idiomaDe(producto.name)]: nombre };
  }
  const descripcion = String(datos.descripcion || '').trim();
  if (descripcion !== sinHtml(texto(producto.description))) {
    cambiosProducto.description = { ...multi(producto.description), [idiomaDe(producto.description)]: aHtml(descripcion) };
  }

  if ((datos.codigo || null) !== (variante.sku || null)) cambiosVariante.sku = datos.codigo || null;
  const lista = Number(variante.price);
  const oferta = Number(variante.promotional_price);
  const enOferta = variante.promotional_price != null && oferta > 0 && oferta < lista;
  if (enOferta && datos.precio >= lista) Object.assign(cambiosVariante, { price: datos.precio, promotional_price: null });
  else if (enOferta && datos.precio !== oferta) cambiosVariante.promotional_price = datos.precio;
  else if (!enOferta && datos.precio !== lista) cambiosVariante.price = datos.precio;
  // stock null = infinito (sin control).
  const stockActual = variante.stock_management === true && variante.stock != null ? Number(variante.stock) : null;
  const stockNuevo = datos.usaStock ? datos.stock : null;
  if (stockNuevo !== stockActual) cambiosVariante.stock = stockNuevo;

  await aplicarCambios(clienteId, conexion, pv, cambiosProducto, cambiosVariante);
}

async function editarStock(clienteId, conexion, externoId, cantidad) {
  const pv = await productoYVariante(conexion, externoId);
  await aplicarCambios(clienteId, conexion, pv, {}, { stock: cantidad });
}


// Fotos: son del producto (todas las variantes comparten). Tiendanube las aloja:
// se suben en base64 y vuelven en `images` al releer el producto.
const FOTOS_MAX = 250; // tope de Tiendanube por producto

async function fotos(conexion, externoId) {
  const { producto } = await productoYVariante(conexion, externoId);
  return (producto.images || [])
    .slice()
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map(i => ({ id: i.id, src: i.src }));
}

async function agregarFoto(clienteId, conexion, externoId, buffer, tipo) {
  const pv = await productoYVariante(conexion, externoId);
  if ((pv.producto.images || []).length >= FOTOS_MAX) throw new ErrorTiendanube('Este producto ya tiene el máximo de fotos de Tiendanube.', { status: 400 });
  const ext = { 'image/png': 'png', 'image/webp': 'webp' }[tipo] || 'jpg';
  await api(conexion, `/products/${encodeURIComponent(pv.productoId)}/images`, {
    method: 'POST',
    body: { attachment: buffer.toString('base64'), filename: `ryu-${Date.now()}.${ext}` },
  });
  await aplicarCambios(clienteId, conexion, pv, {}, {});
}

// La foto tiene que ser de este producto (si no, Tiendanube la buscaría en otro).
async function fotoDelProducto(conexion, externoId, fotoId) {
  const pv = await productoYVariante(conexion, externoId);
  if (!(pv.producto.images || []).some(i => String(i.id) === String(fotoId))) throw new ArticuloNoEncontrado('Esa foto ya no está en Tiendanube.', { status: 404 });
  return pv;
}

async function borrarFoto(clienteId, conexion, externoId, fotoId) {
  const pv = await fotoDelProducto(conexion, externoId, fotoId);
  await api(conexion, `/products/${encodeURIComponent(pv.productoId)}/images/${encodeURIComponent(fotoId)}`, { method: 'DELETE' });
  await aplicarCambios(clienteId, conexion, pv, {}, {});
}

async function fotoPrincipal(clienteId, conexion, externoId, fotoId) {
  const pv = await fotoDelProducto(conexion, externoId, fotoId);
  await api(conexion, `/products/${encodeURIComponent(pv.productoId)}/images/${encodeURIComponent(fotoId)}`, { method: 'PUT', body: { position: 1 } });
  await aplicarCambios(clienteId, conexion, pv, {}, {});
}

// POST /tiendanube/webhooks (body crudo). Responde al toque y procesa después.
function webhookHandler(req, res) {
  const cuerpo = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!firmaValida(cuerpo, req.get('x-linkedstore-hmac-sha256'))) return res.status(401).send('Firma inválida');
  let aviso;
  try { aviso = JSON.parse(cuerpo.toString('utf8')); } catch { return res.status(400).send('JSON inválido'); }
  // Los de privacidad pueden venir sin "event": se deduce de la subruta.
  const deRuta = req.path.match(/\/webhooks\/((?:store|customers)\/(?:redact|data_request))\/?$/);
  if (deRuta && !aviso.event) aviso.event = deRuta[1];
  res.status(200).send('ok');
  setImmediate(() => encolar(aviso));
}

module.exports = {
  PLATAFORMA,
  ErrorTiendanube,
  disponible,
  urlAutorizacion,
  conectar,
  canjearCodigo,
  datosTienda,
  guardarConexion,
  desconectar,
  registrarWebhooks,
  sincronizarCatalogo,
  sincronizarPedidos,
  webhookHandler,
  editarArticulo,
  editarStock,
  fotos,
  agregarFoto,
  borrarFoto,
  fotoPrincipal,
  ArticuloNoEncontrado,
  firmaValida,
  procesarAviso,
  articulosDeProducto,
  pedido,
  texto,
};
