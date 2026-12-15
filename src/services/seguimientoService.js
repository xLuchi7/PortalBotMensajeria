const crypto = require('crypto');
const { ejecutar, sql } = require('./db');
const { conNombres, idsPorNombre } = require('./chatService');
const tareas = require('./tareaService');
const config = require('../config');
const shopify = require('./shopifyClient');
const apps = require('./shopifyAppService');
const bot = require('./botService');
const meta = require('./metaService');
const eventos = require('./eventosService');
const marcoPostal = require('./marcoPostalService');
const { primerNombre, esNumeroDelNegocio, normalizarWhatsapp } = require('./carritoService');
const { armarEmail } = require('./seguimientoEmail');

// Seguimiento de TODAS las compras pagadas de la tienda: las de los links del bot
// (LinksCompra, linkCompraId) y las hechas directo en la tienda web (linkCompraId
// NULL, con el WhatsApp y el mail del checkout). Cada compra pagada
// tiene una fila en Seguimientos con un token propio: el link público
// {portal}/seguimiento/{token} muestra en qué anda el pedido, con los datos de
// Shopify (despachado / entregado) y, si tiene guía de Marco Postal, la línea de
// tiempo de su página. Al pagar se le manda al comprador un "gracias" con ese
// link (WhatsApp + mail) y después un aviso cada vez que el pedido avanza
// (despachado → en camino → entregado). Cada etapa se avisa una sola vez
// (usp_Portal_SeguimientoAvisoReservar lo garantiza).
//
// Se actualiza por los webhooks de órdenes de Shopify, por una revisión cada 1 h
// (Marco Postal no avisa a nadie: hay que preguntarle) y cuando alguien abre el
// link público (si la última consulta tiene más de 10 minutos).

const ETAPAS = ['confirmado', 'preparando', 'despachado', 'en_camino', 'entregado'];
const RANGO = Object.fromEntries(ETAPAS.map((e, i) => [e, i]));
const AVISABLES = ['despachado', 'en_camino', 'entregado'];
const CERRADOS = ['entregado', 'cancelado'];
const FILTROS = ['preparando', 'en_camino', 'entregado', 'problema', 'cancelado'];

const PAGE_SIZE = 20;
const HORA_MS = 60 * 60 * 1000;
const REVISION_CADA_MS = HORA_MS;
const TICK_MS = 5 * 60 * 1000;
const DIAS_ABIERTO = 45; // un envío sin entregar después de esto ya no se consulta solo
const DIAS_FALTANTES = 30; // compras pagadas sin seguimiento que se completan en la revisión
const PAGADAS = ['paid', 'partially_paid', 'partially_refunded']; // financial_status del webhook
const PAGADAS_GQL = ['PAID', 'PARTIALLY_PAID', 'PARTIALLY_REFUNDED'];
const REFRESCO_PUBLICO_MS = 10 * 60 * 1000;
const REINTENTO_AVISO_MS = 3 * 24 * HORA_MS; // un aviso que no salió (plantilla sin aprobar) se reintenta hasta esto
const ENVIADO_POR = 'Seguimiento de envío';

// Qué se le dice en el aviso de cada etapa (va en el {{3}} de la plantilla).
const NOVEDAD = {
  despachado: 'ya fue despachado',
  en_camino: 'salió a reparto y está en camino',
  entregado: 'ya fue entregado',
};

// Plantillas de WhatsApp (se crean desde el portal; Meta las tiene que aprobar).
// No pueden empezar ni terminar con una variable.
const PLANTILLAS = {
  compra: {
    campo: 'plantillaCompra',
    categoria: 'UTILITY',
    cuerpo: '¡Hola {{1}}! Gracias por tu compra en {{2}} 🙌\n\n'
      + 'Ya recibimos el pago de tu pedido {{3}}. Podés seguir el envío en todo momento desde este link:\n{{4}}\n\n'
      + 'Cualquier duda, respondé este mensaje.',
    ejemplos: (tienda, url) => ['María', tienda, '#1001', url],
  },
  novedad: {
    campo: 'plantillaNovedad',
    categoria: 'UTILITY',
    cuerpo: '¡Hola {{1}}! Hay novedades de tu pedido {{2}}: {{3}}.\n\n'
      + 'Seguí el envío desde este link:\n{{4}}\n\n'
      + 'Cualquier duda, respondé este mensaje.',
    ejemplos: (tienda, url) => ['María', '#1001', NOVEDAD.en_camino, url],
  },
};

function sinProcedure(err) {
  return /Could not find stored procedure/i.test(err?.message || '');
}
const esperar = ms => new Promise(ok => setTimeout(ok, ms));

// Las fechas de la base están en hora Argentina; mssql las lee como si fueran UTC.
function desdeArgentina(fecha) {
  return fecha ? new Date(new Date(fecha).getTime() + 3 * HORA_MS) : null;
}
// Fecha de la base → "26/11/2026 19:09" (ya está en hora Argentina).
function fechaTexto(fecha) {
  if (!fecha) return null;
  const d = new Date(fecha);
  if (Number.isNaN(d.getTime())) return null;
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

function nuevoToken() {
  return crypto.randomBytes(18).toString('base64url'); // 24 caracteres
}
const TOKEN_RE = /^[A-Za-z0-9_-]{16,40}$/;

function parsear(json, porDefecto) {
  try { return json ? JSON.parse(json) : porDefecto; } catch { return porDefecto; }
}

// ── Config ──────────────────────────────────────────────────────────────────

// null si todavía no se corrió el SQL.
async function leerConfig(clienteId) {
  let r;
  try {
    r = await ejecutar('dbo.usp_Portal_SeguimientoConfigObtener', { clienteId: [sql.Int, clienteId] });
  } catch (err) {
    if (sinProcedure(err)) return null;
    throw err;
  }
  const f = r.recordset[0];
  if (!f) return null;
  return {
    clienteId: f.clienteId,
    conectado: Boolean(f.conectado),
    shopDomain: f.shopDomain,
    tienda: f.nombreTienda || f.razonSocial || 'nuestra tienda',
    clienteEmail: f.clienteEmail,
    wabaId: f.wabaId,
    activo: Boolean(f.activo),
    whatsapp: Boolean(f.whatsapp),
    email: Boolean(f.email),
    plantillaCompra: f.plantillaCompra,
    plantillaNovedad: f.plantillaNovedad,
    idioma: f.idioma,
    activadoEn: f.activadoEn,
    ultimaRevision: f.ultimaRevision,
    ultimoError: f.ultimoError,
  };
}

function configPublica(cfg) {
  if (!cfg) return null;
  const iso = d => (d ? desdeArgentina(d).toISOString() : null);
  return {
    conectado: cfg.conectado,
    shopDomain: cfg.shopDomain,
    tienda: cfg.tienda,
    activo: cfg.activo,
    whatsapp: cfg.whatsapp,
    email: cfg.email,
    plantillaCompra: cfg.plantillaCompra,
    plantillaNovedad: cfg.plantillaNovedad,
    idioma: cfg.idioma,
    activadoEn: iso(cfg.activadoEn),
    ultimaRevision: iso(cfg.ultimaRevision),
    proximaRevision: cfg.activo
      ? new Date(Math.max(Date.now(), (cfg.ultimaRevision ? desdeArgentina(cfg.ultimaRevision).getTime() : Date.now()) + REVISION_CADA_MS)).toISOString()
      : null,
    ultimoError: cfg.ultimoError,
    tieneWaba: Boolean(cfg.wabaId),
  };
}

async function guardarConfig(clienteId, entrada = {}) {
  const actual = await leerConfig(clienteId);
  if (!actual) throw new Error('Falta correr el SQL del seguimiento de envíos.');
  const nombre = (v, def) => {
    const t = String(v ?? def).trim().toLowerCase();
    return /^[a-z0-9_]{1,512}$/.test(t) ? t : def;
  };
  const idioma = String(entrada.idioma ?? actual.idioma).trim();
  await ejecutar('dbo.usp_Portal_SeguimientoConfigGuardar', {
    clienteId: [sql.Int, clienteId],
    activo: [sql.Bit, (entrada.activo ?? actual.activo) === true ? 1 : 0],
    whatsapp: [sql.Bit, (entrada.whatsapp ?? actual.whatsapp) === false ? 0 : 1],
    email: [sql.Bit, (entrada.email ?? actual.email) === false ? 0 : 1],
    plantillaCompra: [sql.NVarChar(512), nombre(entrada.plantillaCompra, actual.plantillaCompra)],
    plantillaNovedad: [sql.NVarChar(512), nombre(entrada.plantillaNovedad, actual.plantillaNovedad)],
    idioma: [sql.NVarChar(10), /^[a-z]{2}(_[A-Z]{2})?$/.test(idioma) ? idioma : actual.idioma],
  });
  return leerConfig(clienteId);
}

// Activo o no (para que linkCompraService no mande los avisos viejos de pago/envío
// por duplicado). Cache corto: se consulta en cada webhook de orden.
const activoCache = new Map(); // clienteId -> { hasta, valor }
async function estaActivo(clienteId) {
  const c = activoCache.get(clienteId);
  if (c && c.hasta > Date.now()) return c.valor;
  const cfg = await leerConfig(clienteId).catch(() => null);
  const valor = Boolean(cfg?.activo);
  activoCache.set(clienteId, { hasta: Date.now() + 30 * 1000, valor });
  return valor;
}

// ── Link público ────────────────────────────────────────────────────────────

// URL pública del portal: APP_URL o la que quedó guardada en la app de Shopify
// (el dominio desde el que se cargaron las credenciales; ver shopifyOAuthService).
async function baseUrl(clienteId) {
  if (config.appUrl) return config.appUrl;
  const app = await apps.obtenerAppDeCliente(clienteId).catch(() => null);
  return app?.appUrl ? String(app.appUrl).replace(/\/+$/, '') : null;
}

async function linkPublico(clienteId, token) {
  const base = await baseUrl(clienteId);
  return base ? `${base}/seguimiento/${token}` : null;
}

// ── Lectura de Shopify ──────────────────────────────────────────────────────

const ACTIVOS = ['success', 'open', 'pending'];

// Fulfillments del webhook (REST) o de GraphQL → [{ estado, trackings: [{ empresa, numero, url }] }]
// (solo los que no se cancelaron), del más viejo al más nuevo.
function fulfillmentsRest(lista) {
  return (lista || [])
    .filter(f => ACTIVOS.includes(String(f.status || '').toLowerCase()))
    .map((f) => {
      const numeros = [f.tracking_number, ...(f.tracking_numbers || [])].filter(Boolean);
      const urls = [f.tracking_url, ...(f.tracking_urls || [])].filter(Boolean);
      const n = Math.max(numeros.length, urls.length, 0);
      const trackings = [];
      for (let i = 0; i < n; i++) trackings.push({ empresa: f.tracking_company || null, numero: numeros[i] || null, url: urls[i] || null });
      return { estado: String(f.shipment_status || '').toLowerCase(), trackings };
    });
}
function fulfillmentsGraphql(lista) {
  return (lista || [])
    .filter(f => ACTIVOS.includes(String(f.status || '').toLowerCase()))
    .sort((a, b) => Date.parse(a.createdAt || 0) - Date.parse(b.createdAt || 0))
    .map(f => ({
      estado: String(f.displayStatus || '').toLowerCase(),
      trackings: (f.trackingInfo || []).map(t => ({ empresa: t.company || null, numero: t.number || null, url: t.url || null })),
    }));
}

// Etapa según Shopify: sin fulfillment = confirmado; con fulfillment = despachado
// (o más, si la empresa de envíos le informa el estado a Shopify).
function etapaShopify(fulfillments, displayFulfillmentStatus) {
  if (!fulfillments.length) return String(displayFulfillmentStatus || '').toUpperCase() === 'IN_PROGRESS' ? 'preparando' : 'confirmado';
  const estados = fulfillments.map(f => f.estado);
  if (estados.some(e => ['delivered', 'picked_up'].includes(e))) return 'entregado';
  if (estados.some(e => ['in_transit', 'out_for_delivery', 'attempted_delivery'].includes(e))) return 'en_camino';
  return 'despachado';
}

// De los trackings de Shopify, el que sirve: el más nuevo con número o link.
// Si es de Marco Postal (por la empresa o porque el link es su página), con la guía.
function trackingDe(fulfillments) {
  const todos = fulfillments.flatMap(f => f.trackings).filter(t => t.numero || t.url);
  const t = todos[todos.length - 1];
  if (!t) return null;
  const url = t.url && /^https?:\/\//i.test(t.url) ? String(t.url).slice(0, 500) : null;
  const guiaUrl = marcoPostal.guiaDeUrl(url);
  if (guiaUrl) return { empresa: marcoPostal.EMPRESA, guia: guiaUrl, url: null };
  const numero = t.numero ? String(t.numero).trim().slice(0, 100) : null;
  if (marcoPostal.esMarcoPostal(t.empresa)) return { empresa: marcoPostal.EMPRESA, guia: numero, url: numero ? null : url };
  return { empresa: t.empresa ? String(t.empresa).slice(0, 100) : null, guia: numero, url };
}

function itemsGraphql(nodes) {
  return (nodes || []).map(li => ({
    nombre: li.title || 'Producto',
    variante: li.variantTitle && li.variantTitle !== 'Default Title' ? li.variantTitle : null,
    cantidad: li.quantity,
    imagen: li.image?.url || null,
  }));
}

// Orden normalizada (lo que procesar() usa de Shopify), desde un webhook.
// WhatsApp de la orden: el teléfono que dejó en el checkout (con el país del envío).
function whatsappDeOrden({ telefonos, paises }) {
  const pais = paises.find(Boolean) || null;
  for (const t of telefonos) {
    const n = t ? normalizarWhatsapp(t, pais) : null;
    if (n) return n.slice(0, 100);
  }
  return null;
}

function fechaArgentina(iso) {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t - 3 * HORA_MS) : null;
}

function numeroONull(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Datos para crear el seguimiento de una compra de la tienda web (REST del webhook).
function contactoDesdeWebhook(payload) {
  const envio = payload.shipping_address || {};
  const fact = payload.billing_address || {};
  return {
    userId: whatsappDeOrden({
      telefonos: [envio.phone, payload.phone, fact.phone, payload.customer?.phone, payload.customer?.default_address?.phone],
      paises: [envio.country_code, fact.country_code, payload.customer?.default_address?.country_code],
    }),
    total: numeroONull(payload.current_total_price ?? payload.total_price),
    moneda: payload.currency ? String(payload.currency).slice(0, 10) : null,
    fechaPago: fechaArgentina(payload.processed_at || payload.created_at),
  };
}

function ordenDesdeWebhook(payload) {
  const f = fulfillmentsRest(payload.fulfillments);
  const nombre = payload.shipping_address?.first_name || payload.billing_address?.first_name || payload.customer?.first_name || null;
  return {
    cancelada: Boolean(payload.cancelled_at),
    orderName: payload.name ? String(payload.name).slice(0, 50) : null,
    email: String(payload.email || payload.contact_email || payload.customer?.email || '').trim().slice(0, 320) || null,
    nombre: nombre ? String(nombre).slice(0, 200) : null,
    items: null, // las del webhook no traen foto: quedan las de la revisión
    etapa: etapaShopify(f, null),
    tracking: trackingDe(f),
  };
}

function queryOrdenes(conCliente) {
  return `query Ordenes($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on Order {
        id name cancelledAt displayFulfillmentStatus displayFinancialStatus processedAt createdAt
        currentTotalPriceSet { shopMoney { amount currencyCode } }
        ${conCliente ? `email phone shippingAddress { firstName phone countryCodeV2 } billingAddress { phone countryCodeV2 }
          customer { firstName defaultPhoneNumber { phoneNumber } }` : ''}
        lineItems(first: 10) { nodes { title variantTitle quantity image { url(transform: { maxWidth: 200, maxHeight: 200 }) } } }
        fulfillments(first: 10) { status displayStatus createdAt trackingInfo(first: 5) { company number url } }
      }
    }
  }`;
}

function esAccesoDenegado(err) {
  return /access.?denied|protected customer data|not approved to access|ACCESS_DENIED/i.test(String(err?.message || err || ''));
}

/** Órdenes de Shopify por id numérico → Map(id → orden normalizada). */
async function leerOrdenes(clienteId, ids) {
  const res = new Map();
  let conCliente = true;
  for (let i = 0; i < ids.length; i += 50) {
    const tanda = ids.slice(i, i + 50);
    const variables = { ids: tanda.map(id => shopify.gid('Order', id)) };
    let data;
    try {
      data = await shopify.graphql(clienteId, queryOrdenes(conCliente), variables);
    } catch (err) {
      // Sin acceso a los datos protegidos de clientes: sin email ni nombre.
      if (!conCliente || !esAccesoDenegado(err)) throw err;
      conCliente = false;
      data = await shopify.graphql(clienteId, queryOrdenes(false), variables);
    }
    for (const n of data.nodes || []) {
      if (!n?.id) continue;
      const f = fulfillmentsGraphql(n.fulfillments);
      const nombre = n.shippingAddress?.firstName || n.customer?.firstName || null;
      const plata = n.currentTotalPriceSet?.shopMoney;
      res.set(Number(shopify.idNumerico(n.id)), {
        pagada: PAGADAS_GQL.includes(n.displayFinancialStatus),
        userId: whatsappDeOrden({
          telefonos: [n.shippingAddress?.phone, n.phone, n.billingAddress?.phone, n.customer?.defaultPhoneNumber?.phoneNumber],
          paises: [n.shippingAddress?.countryCodeV2, n.billingAddress?.countryCodeV2],
        }),
        total: numeroONull(plata?.amount),
        moneda: plata?.currencyCode ? String(plata.currencyCode).slice(0, 10) : null,
        fechaPago: fechaArgentina(n.processedAt || n.createdAt),
        cancelada: Boolean(n.cancelledAt),
        orderName: n.name ? String(n.name).slice(0, 50) : null,
        email: n.email ? String(n.email).slice(0, 320) : null,
        nombre: nombre ? String(nombre).slice(0, 200) : null,
        items: itemsGraphql(n.lineItems?.nodes),
        etapa: etapaShopify(f, n.displayFulfillmentStatus),
        tracking: trackingDe(f),
      });
    }
  }
  return res;
}

// ── Filas ───────────────────────────────────────────────────────────────────

async function obtener(clienteId, id) {
  const r = await ejecutar('dbo.usp_Portal_SeguimientoObtener', {
    clienteId: [sql.Int, clienteId],
    id: [sql.Int, id],
  });
  const s = r.recordsets[0][0];
  if (!s) return null;
  await conNombres(clienteId, [s], 'nombreChat');
  return { ...s, avisos: r.recordsets[1] || [] };
}

// Crea (si no existe) el seguimiento de una compra pagada. Devuelve el id.
async function asegurar(clienteId, linkCompraId, shopifyOrderId) {
  const r = await ejecutar('dbo.usp_Portal_SeguimientoAsegurar', {
    clienteId: [sql.Int, clienteId],
    linkCompraId: [sql.Int, linkCompraId],
    shopifyOrderId: [sql.BigInt, shopifyOrderId],
    token: [sql.VarChar(40), nuevoToken()],
  });
  return r.recordset[0]?.id ?? null;
}

/**
 * Crea (si no existe) el seguimiento de una compra pagada de la tienda web.
 * Devuelve el id; null si la orden es de un link del bot (va por asegurar) o si
 * falta el SQL (usp_Portal_SeguimientoAsegurarOrden).
 */
async function asegurarOrden(clienteId, shopifyOrderId, o) {
  try {
    const r = await ejecutar('dbo.usp_Portal_SeguimientoAsegurarOrden', {
      clienteId: [sql.Int, clienteId],
      shopifyOrderId: [sql.BigInt, shopifyOrderId],
      token: [sql.VarChar(40), nuevoToken()],
      orderName: [sql.NVarChar(50), o.orderName ?? null],
      userId: [sql.NVarChar(100), o.userId ?? null],
      email: [sql.NVarChar(320), o.email ?? null],
      contactoNombre: [sql.NVarChar(200), o.nombre ?? null],
      total: [sql.Decimal(18, 2), o.total ?? null],
      moneda: [sql.NVarChar(10), o.moneda ?? null],
      fechaPago: [sql.DateTime2, o.fechaPago ?? null],
    });
    return r.recordset[0]?.id ?? null;
  } catch (err) {
    if (sinProcedure(err)) {
      if (!asegurarOrden.avisado) console.warn('[seguimiento] Falta usp_Portal_SeguimientoAsegurarOrden: las compras de la tienda web no se siguen hasta correr el SQL.');
      asegurarOrden.avisado = true;
      return null;
    }
    throw err;
  }
}

// ── Etapa ───────────────────────────────────────────────────────────────────

/**
 * Etapa del envío con todo lo que se sabe. Nunca retrocede (salvo a 'problema',
 * que se va apenas Marco Postal informa otro avance).
 * - Con eventos de Marco Postal, mandan ellos (Shopify puede marcar "despachado"
 *   cuando recién se armó el paquete); Shopify solo suma si dice entregado.
 * - Sin eventos, la etapa de Shopify.
 */
function calcularEtapa({ anterior, eventosMp, etapaShop, cancelada }) {
  if (cancelada) return 'cancelado';
  let rango = RANGO[anterior] ?? 0;
  let problema = false;
  if (eventosMp?.length) {
    for (const e of eventosMp) if (RANGO[e.etapa] !== undefined) rango = Math.max(rango, RANGO[e.etapa]);
    problema = eventosMp[0].etapa === 'problema';
    if (etapaShop === 'entregado') rango = RANGO.entregado;
  } else if (etapaShop) {
    rango = Math.max(rango, RANGO[etapaShop] ?? 0);
  }
  if (problema && rango < RANGO.entregado) return 'problema';
  return ETAPAS[rango];
}

// ── Avisos al comprador ─────────────────────────────────────────────────────

function textoPlantilla(cuerpo, parametros) {
  return cuerpo.replace(/\{\{(\d)\}\}/g, (_, n) => parametros[Number(n) - 1] ?? '');
}

function plantillaNoLista(r) {
  return r?.error === 'plantilla_error' && /\b(132000|132001|132015|132016)\b|does not exist|not approved|paused|disabled/i.test(r.detalle || '');
}

function detalleError(r) {
  if (plantillaNoLista(r)) return 'La plantilla de WhatsApp todavía no está aprobada por Meta (o no existe con ese nombre e idioma).';
  const porCodigo = {
    email_sin_configurar: 'El envío de mails no está configurado (GMAIL_USER / GMAIL_APP_PASSWORD en el bot).',
    email_cupo_diario: 'Se llegó al tope de mails del día de esa cuenta de Gmail: sigue mañana.',
    email_invalido: 'El email no es válido.',
    sin_conexion: 'No se pudo contactar al bot.',
    no_autorizado: 'El bot no autorizó al portal (revisá BOT_API_TOKEN).',
  };
  return String(r?.detalle || porCodigo[r?.error] || r?.mensaje || r?.error || 'Error desconocido').slice(0, 450);
}

async function registrarAviso(clienteId, seguimientoId, { etapa, canal, resultado, via = null, detalle = null, enviadoPor }) {
  await ejecutar('dbo.usp_Portal_SeguimientoAvisoRegistrar', {
    clienteId: [sql.Int, clienteId],
    seguimientoId: [sql.Int, seguimientoId],
    etapa: [sql.NVarChar(20), etapa],
    canal: [sql.NVarChar(20), canal],
    resultado: [sql.NVarChar(20), resultado],
    via: [sql.NVarChar(20), via],
    detalle: [sql.NVarChar(500), detalle ? String(detalle).slice(0, 500) : null],
    enviadoPor: [sql.NVarChar(255), enviadoPor],
  }).catch(err => console.warn(`[seguimiento] No se pudo registrar el aviso del envío ${seguimientoId}:`, err.message));
}

/**
 * Le manda al comprador el link de seguimiento. tipo 'compra' (gracias) o
 * 'novedad' (etapa = despachado | en_camino | entregado). Por WhatsApp prueba
 * primero como mensaje común (ventana de 24 h) y si no, con la plantilla.
 * Devuelve { whatsapp, email, salio, reintentar, detalle }.
 */
async function enviarAviso(s, cfg, { tipo, etapa, canales = null, usuario = null }) {
  const porWhatsapp = canales ? Boolean(canales.whatsapp) : cfg.whatsapp;
  const porEmail = canales ? Boolean(canales.email) : cfg.email;
  const enviadoPor = usuario || ENVIADO_POR;
  const etapaRegistro = tipo === 'compra' ? 'confirmado' : etapa;
  const url = await linkPublico(s.clienteId, s.token);
  const res = { whatsapp: 'omitido', email: 'omitido', salio: false, reintentar: false, detalle: [] };
  if (!url) {
    res.detalle.push('No se sabe la URL pública del portal: cargá APP_URL en Railway.');
    return { ...res, detalle: res.detalle.join(' · ') };
  }

  const nombre = primerNombre(s.contactoNombre || s.nombreChat);
  const orderName = s.orderName || 'tu pedido';
  const items = parsear(s.items, []);
  const plantilla = PLANTILLAS[tipo];
  const parametros = (tipo === 'compra'
    ? [nombre || 'de nuevo', cfg.tienda, orderName, url]
    : [nombre || 'de nuevo', orderName, NOVEDAD[etapa] || 'hay novedades', url]
  ).map(p => String(p).replace(/\s*\n\s*/g, ' '));
  const texto = textoPlantilla(plantilla.cuerpo, parametros);

  if (porWhatsapp) {
    if (!s.userId) res.detalle.push('Sin WhatsApp');
    else if (await esNumeroDelNegocio(s.clienteId, s.userId)) res.detalle.push('El WhatsApp de la compra es el del negocio');
    else {
      let via = 'texto';
      let w = await bot.enviarMensaje({ clienteId: s.clienteId, userId: s.userId, texto, enviadoPor });
      // Fuera de las 24 h, o un número que nunca le escribió al negocio (compra de
      // la tienda web): plantilla aprobada (Meta la cobra aparte).
      if (!w.ok && (w.error === 'fuera_de_ventana' || w.error === 'chat_inexistente')) {
        via = 'plantilla';
        w = await bot.enviarPlantilla({
          clienteId: s.clienteId, userId: s.userId, plantilla: cfg[plantilla.campo], idioma: cfg.idioma, parametros, texto, enviadoPor,
          nuevoChat: w.error === 'chat_inexistente',
        });
        if (!w.ok && plantillaNoLista(w)) res.reintentar = true;
      }
      if (!w.ok && w.error === 'sin_conexion') res.reintentar = true;
      res.whatsapp = w.ok ? 'enviado' : 'error';
      const detalle = w.ok ? null : detalleError(w);
      if (detalle) res.detalle.push(`WhatsApp: ${detalle}`);
      await registrarAviso(s.clienteId, s.id, { etapa: etapaRegistro, canal: 'whatsapp', resultado: res.whatsapp, via, detalle, enviadoPor });
    }
  }

  if (porEmail) {
    if (!s.email) res.detalle.push('Sin email');
    else {
      const m = armarEmail({
        etapa: tipo === 'compra' ? 'compra' : etapa, tienda: cfg.tienda, nombre, orderName, items, url,
        empresa: s.empresa, guia: s.guia,
      });
      const e = await bot.enviarEmail({
        clienteId: s.clienteId, para: s.email, asunto: m.asunto, html: m.html, texto: m.texto, imagenes: m.imagenes,
        remitente: cfg.tienda, responderA: cfg.clienteEmail,
      });
      if (!e.ok && e.error === 'sin_conexion') res.reintentar = true;
      res.email = e.ok ? 'enviado' : 'error';
      const detalle = e.ok ? null : detalleError(e);
      if (detalle) res.detalle.push(`Mail: ${detalle}`);
      await registrarAviso(s.clienteId, s.id, { etapa: etapaRegistro, canal: 'email', resultado: res.email, detalle, enviadoPor });
    }
  }

  res.salio = res.whatsapp === 'enviado' || res.email === 'enviado';
  return { ...res, detalle: res.detalle.join(' · ') || null };
}

// Reserva la etapa a avisar (atómico: dos procesos no avisan lo mismo).
async function reservarAviso(clienteId, id, { etapa, anterior, forzar = false }) {
  const r = await ejecutar('dbo.usp_Portal_SeguimientoAvisoReservar', {
    clienteId: [sql.Int, clienteId],
    id: [sql.Int, id],
    etapa: [sql.NVarChar(20), etapa],
    anterior: [sql.NVarChar(20), anterior ?? null],
    forzar: [sql.Bit, forzar ? 1 : 0],
  });
  return (r.recordset[0]?.reservado ?? 0) > 0;
}

// Qué aviso automático le toca: el "gracias" si todavía no se mandó nada (y
// cubre la etapa actual: no se mandan dos mensajes seguidos), o la novedad de la
// etapa más avanzada que todavía no se avisó.
function avisoPendiente(s) {
  if (s.silencioso || s.estado === 'cancelado') return null;
  const actual = RANGO[s.estado];
  if (!s.avisado) {
    return { tipo: 'compra', etapa: AVISABLES.includes(s.estado) ? s.estado : 'confirmado' };
  }
  if (AVISABLES.includes(s.estado) && actual > (RANGO[s.avisado] ?? -1)) return { tipo: 'novedad', etapa: s.estado };
  return null;
}

// Un servidor local (npm run dev) contra la base real no manda avisos solos: los
// mandaría repetidos con el de Railway (igual que las tareas periódicas).
const AVISOS_AUTOMATICOS = config.produccion || process.env.TAREAS_PERIODICAS === '1';

async function avisarSiToca(s, cfg) {
  if (!AVISOS_AUTOMATICOS || !cfg?.activo || !bot.envioHabilitado()) return null;
  const toca = avisoPendiente(s);
  if (!toca) return null;
  if (!(await reservarAviso(s.clienteId, s.id, { etapa: toca.etapa, anterior: s.avisado }))) return null;
  const r = await enviarAviso(s, cfg, toca);
  // Nada salió por algo que se arregla solo (plantilla en revisión, bot caído):
  // se libera para reintentar en la próxima revisión, mientras la compra sea reciente.
  const reciente = Date.now() - (desdeArgentina(s.fechaPago || s.fechaAlta)?.getTime() || 0) < REINTENTO_AVISO_MS;
  if (!r.salio && r.reintentar && reciente) {
    await reservarAviso(s.clienteId, s.id, { etapa: s.avisado, anterior: toca.etapa }).catch(() => {});
  }
  console.log(`[seguimiento] Envío ${s.orderName || s.id} (cliente ${s.clienteId}): aviso ${toca.tipo}/${toca.etapa} → WhatsApp ${r.whatsapp}, mail ${r.email}${r.detalle ? ` (${r.detalle})` : ''}.`);
  return r;
}

// ── Procesar un envío ───────────────────────────────────────────────────────

// De a uno por envío: el webhook, la revisión y el link público pueden coincidir.
const colas = new Map(); // id -> Promise
function encolar(id, tarea) {
  const anterior = colas.get(id) || Promise.resolve();
  const actual = anterior.then(tarea, tarea);
  colas.set(id, actual);
  actual.finally(() => { if (colas.get(id) === actual) colas.delete(id); }).catch(() => {});
  return actual;
}

/**
 * Actualiza un envío con lo que se sepa (orden de Shopify ya leída, si la hay;
 * Marco Postal, si tiene guía) y manda el aviso que toque.
 * opciones: orden (normalizada), cfg, consultarShopify (lee la orden si no vino), sinAvisos.
 */
function procesar(clienteId, id, opciones = {}) {
  return encolar(id, () => procesarAhora(clienteId, id, opciones));
}

async function procesarAhora(clienteId, id, { orden = null, cfg = null, consultarShopify = false, sinAvisos = false } = {}) {
  const s = await obtener(clienteId, id);
  if (!s) return null;
  const config_ = cfg || await leerConfig(clienteId);

  if (!orden && consultarShopify && config_?.conectado) {
    orden = (await leerOrdenes(clienteId, [Number(s.shopifyOrderId)]).catch((err) => {
      console.warn(`[seguimiento] No se pudo leer la orden ${s.orderName || s.shopifyOrderId} de Shopify:`, err.message);
      return new Map();
    })).get(Number(s.shopifyOrderId)) || null;
  }

  // Guía: la cargada a mano manda; si no, la de Shopify; si no, la que ya tenía.
  let empresa = s.empresa;
  let guia = s.guia;
  let trackingUrl = s.trackingUrl;
  if (!s.guiaManual && orden?.tracking) {
    ({ empresa, guia } = orden.tracking);
    trackingUrl = orden.tracking.url;
  }

  // Marco Postal: si la empresa es Marco Postal o no se sabe (número suelto).
  let eventosMp = null;
  let localidad = null;
  let errorConsulta = null;
  const consultarMp = guia && (marcoPostal.esMarcoPostal(empresa) || !empresa) && marcoPostal.guiaValida(guia);
  if (consultarMp) {
    try {
      const mp = await marcoPostal.consultar(guia);
      if (mp.encontrada) {
        empresa = marcoPostal.EMPRESA;
        eventosMp = mp.eventos;
        localidad = mp.localidad;
      } else if (marcoPostal.esMarcoPostal(empresa)) {
        errorConsulta = `Marco Postal todavía no tiene la guía ${guia}.`;
      }
    } catch (err) {
      errorConsulta = err.message;
      eventosMp = parsear(s.eventos, null); // se sigue con lo último que se supo
    }
  }
  const eventosUsar = eventosMp ?? (consultarMp ? null : parsear(s.eventos, null));

  const estado = calcularEtapa({
    anterior: s.estado,
    eventosMp: eventosUsar,
    etapaShop: orden?.etapa ?? null,
    cancelada: Boolean(orden?.cancelada) || s.estado === 'cancelado',
  });
  const ultimo = eventosUsar?.[0] || null;

  await ejecutar('dbo.usp_Portal_SeguimientoActualizar', {
    clienteId: [sql.Int, clienteId],
    id: [sql.Int, id],
    estado: [sql.NVarChar(20), estado],
    orderName: [sql.NVarChar(50), orden?.orderName ?? null],
    email: [sql.NVarChar(320), orden?.email ?? null],
    contactoNombre: [sql.NVarChar(200), orden?.nombre ?? null],
    items: [sql.NVarChar(sql.MAX), orden?.items?.length ? JSON.stringify(orden.items) : null],
    empresa: [sql.NVarChar(100), empresa ?? null],
    guia: [sql.NVarChar(100), guia ?? null],
    trackingUrl: [sql.NVarChar(500), trackingUrl ?? null],
    ultimoEvento: [sql.NVarChar(300), ultimo ? [ultimo.titulo, ultimo.sucursal].filter(Boolean).join(' · ').slice(0, 300) : null],
    ultimoEventoEn: [sql.DateTime2, ultimo?.fecha ? new Date(`${ultimo.fecha}Z`) : null],
    localidad: [sql.NVarChar(200), localidad],
    eventos: [sql.NVarChar(sql.MAX), eventosMp ? JSON.stringify(eventosMp) : null],
    errorConsulta: [sql.NVarChar(500), errorConsulta ? String(errorConsulta).slice(0, 500) : null],
    consultado: [sql.Bit, 1],
  });

  const nuevo = await obtener(clienteId, id);
  if (nuevo && nuevo.estado !== s.estado) {
    console.log(`[seguimiento] Envío ${nuevo.orderName || id} (cliente ${clienteId}): ${s.estado} → ${nuevo.estado}.`);
  }
  if (nuevo && !sinAvisos) await avisarSiToca(nuevo, config_);
  eventos.emitir(clienteId, 'pedido');
  return nuevo;
}

// ── Webhook de orden (desde linkCompraService) ──────────────────────────────

/**
 * Una orden de un link del bot cambió. Pagada → se crea el seguimiento (si no
 * existía) y se procesa con los datos del webhook; cancelada → se cierra.
 * Devuelve true si el seguimiento está activo (los avisos de pago/envío viejos no
 * se mandan, para no duplicar).
 */
async function desdeWebhook(clienteId, { link, estado, payload }) {
  const cfg = await leerConfig(clienteId);
  if (!cfg) return false; // sin el SQL
  const orderId = Number(payload.id);
  if (!Number.isSafeInteger(orderId) || orderId <= 0) return cfg.activo;

  if (estado === 'cancelado') {
    await ejecutar('dbo.usp_Portal_SeguimientoCancelar', {
      clienteId: [sql.Int, clienteId],
      shopifyOrderId: [sql.BigInt, orderId],
    });
    return cfg.activo;
  }
  if (estado !== 'pagado') return cfg.activo;

  const id = await asegurar(clienteId, link.id, orderId);
  if (!id) return cfg.activo;
  // No se espera: Marco Postal puede tardar y el webhook tiene que seguir con la cola.
  procesar(clienteId, id, { orden: ordenDesdeWebhook(payload), cfg })
    .catch(err => console.error(`[seguimiento] Error procesando la orden ${payload.name || orderId} (cliente ${clienteId}):`, err.message));
  return cfg.activo;
}

/**
 * Orden de la tienda que NO salió de un link del bot (compra web, o un Pedido del
 * portal enviado a Shopify). Pagada → se crea el seguimiento (si no existía) y se
 * procesa; ya existente → se actualiza (despachada, etc.); cancelada → se cierra.
 * Devuelve true si la orden tiene seguimiento y el seguimiento está activo (así los
 * avisos viejos de pago/envío de los Pedidos no salen repetidos).
 */
async function desdeOrdenTienda(clienteId, payload) {
  const cfg = await leerConfig(clienteId);
  if (!cfg) return false; // sin el SQL
  const orderId = Number(payload.id);
  if (!Number.isSafeInteger(orderId) || orderId <= 0) return false;

  if (payload.cancelled_at) {
    await ejecutar('dbo.usp_Portal_SeguimientoCancelar', {
      clienteId: [sql.Int, clienteId],
      shopifyOrderId: [sql.BigInt, orderId],
    });
    return cfg.activo;
  }
  if (!PAGADAS.includes(payload.financial_status)) return false;

  const orden = ordenDesdeWebhook(payload);
  const id = await asegurarOrden(clienteId, orderId, { ...orden, ...contactoDesdeWebhook(payload) });
  if (!id) return false;
  // Sin esperar: Marco Postal puede tardar y el webhook tiene que seguir con la cola.
  // Se lee la orden por GraphQL (el webhook no trae las fotos de los productos,
  // que van en el mail del gracias); si falla, sigue con lo que se sabe.
  procesar(clienteId, id, { cfg, consultarShopify: true })
    .catch(err => console.error(`[seguimiento] Error procesando la orden ${payload.name || orderId} (cliente ${clienteId}):`, err.message));
  return cfg.activo;
}

// ── Revisión (cada 1 h, y botón "Revisar ahora") ────────────────────────────

const enCurso = new Map(); // clienteId -> Promise

function revisar(clienteId) {
  if (enCurso.has(clienteId)) return enCurso.get(clienteId);
  const p = (async () => {
    const cfg = await leerConfig(clienteId);
    if (!cfg?.conectado) return { omitido: true };
    let error = null;
    let revisados = 0;
    try {
      // Compras pagadas que no tienen seguimiento (ej. se pagaron antes del SQL,
      // o se perdió el webhook): se crean.
      const faltantes = (await ejecutar('dbo.usp_Portal_SeguimientosFaltantes', {
        clienteId: [sql.Int, clienteId],
        dias: [sql.Int, DIAS_FALTANTES],
      })).recordset;
      for (const f of faltantes) {
        const orderId = Number(shopify.idNumerico(f.shopifyOrderId));
        if (Number.isSafeInteger(orderId) && orderId > 0) await asegurar(clienteId, f.linkCompraId, orderId);
      }
      // Compras de la tienda web pagadas sin seguimiento (se perdió el webhook, o
      // se pagaron antes de este cambio): se leen de Shopify y se crean.
      error = await completarTienda(clienteId).catch((err) => {
        console.warn(`[seguimiento] Cliente ${clienteId}: no se pudieron completar las compras de la tienda:`, err.message);
        return `No se pudieron leer las compras de la tienda: ${err.message}`.slice(0, 1000);
      });

      const abiertos = (await ejecutar('dbo.usp_Portal_SeguimientosAbiertos', {
        clienteId: [sql.Int, clienteId],
        dias: [sql.Int, DIAS_ABIERTO],
      })).recordset;
      let ordenes = new Map();
      try {
        ordenes = await leerOrdenes(clienteId, abiertos.map(s => Number(s.shopifyOrderId)));
      } catch (err) {
        // Sin Shopify se sigue con Marco Postal.
        error = `No se pudieron leer los pedidos de Shopify: ${err.message}`.slice(0, 1000);
        console.warn(`[seguimiento] Cliente ${clienteId}:`, err.message);
      }
      for (const s of abiertos) {
        await procesar(clienteId, s.id, { orden: ordenes.get(Number(s.shopifyOrderId)) || null, cfg });
        revisados++;
        if (s.guia) await esperar(400); // sin apurar a Marco Postal
      }
    } catch (err) {
      error = String(err.message || err).slice(0, 1000);
      console.warn(`[seguimiento] Revisión del cliente ${clienteId} falló:`, err.message);
    }
    await ejecutar('dbo.usp_Portal_SeguimientosMarcarRevision', {
      clienteId: [sql.Int, clienteId],
      error: [sql.NVarChar(1000), error],
    }).catch(() => {});
    eventos.emitir(clienteId, 'pedido');
    return { error, revisados };
  })().finally(() => enCurso.delete(clienteId));
  enCurso.set(clienteId, p);
  return p;
}

async function completarTienda(clienteId) {
  let ids;
  try {
    ids = (await ejecutar('dbo.usp_Portal_SeguimientosFaltantesTienda', {
      clienteId: [sql.Int, clienteId],
      dias: [sql.Int, DIAS_FALTANTES],
    })).recordset.map(f => Number(f.shopifyOrderId)).filter(id => Number.isSafeInteger(id) && id > 0);
  } catch (err) {
    if (sinProcedure(err)) return null;
    throw err;
  }
  if (!ids.length) return null;
  const ordenes = await leerOrdenes(clienteId, ids);
  for (const [orderId, o] of ordenes) {
    if (o.pagada && !o.cancelada) await asegurarOrden(clienteId, orderId, o);
  }
  return null;
}

function revisando(clienteId) {
  return enCurso.has(clienteId);
}

function iniciarRevisionPeriodica() {
  let corriendo = false;
  // Con varias instancias la corre una sola, de a TAREAS_PARALELO Clientes (tareaService).
  const vuelta = async () => {
    let lista;
    try {
      lista = (await ejecutar('dbo.usp_Portal_SeguimientosPorRevisar')).recordset;
    } catch (err) {
      if (!sinProcedure(err)) console.error('[seguimiento] Chequeo periódico falló:', err.message);
      return;
    }
    const tocan = lista.filter(c => Date.now() - (c.ultimaRevision ? desdeArgentina(c.ultimaRevision).getTime() : 0) >= REVISION_CADA_MS - TICK_MS);
    await tareas.enParalelo(tocan, tareas.PARALELO, c =>
      revisar(c.clienteId).catch(err => console.error(`[seguimiento] Cliente ${c.clienteId}:`, err.message)));
  };
  const tick = async () => {
    if (corriendo) return;
    corriendo = true;
    try {
      await tareas.conLease('seguimiento', (TICK_MS * 0.9) / 1000, vuelta);
    } finally {
      corriendo = false;
    }
  };
  setTimeout(tick, 2 * 60 * 1000).unref();
  setInterval(tick, TICK_MS).unref();
}

// ── Portal ──────────────────────────────────────────────────────────────────

function filtroEstado(v) {
  return FILTROS.includes(v) ? v : null;
}

async function listar(clienteId, { page = 1, estado = null, buscar = null } = {}) {
  const r = await ejecutar('dbo.usp_Portal_SeguimientosListar', {
    clienteId: [sql.Int, clienteId],
    page: [sql.Int, page],
    pageSize: [sql.Int, PAGE_SIZE],
    estado: [sql.NVarChar(20), filtroEstado(estado)],
    buscar: [sql.NVarChar(100), typeof buscar === 'string' && buscar.trim() ? buscar.trim().slice(0, 100) : null],
    userIdsNombre: [sql.NVarChar(sql.MAX), typeof buscar === 'string' ? await idsPorNombre(clienteId, buscar.slice(0, 100)) : null],
  });
  const resumen = r.recordsets[0][0];
  await conNombres(clienteId, r.recordsets[1], 'nombreChat');
  const base = await baseUrl(clienteId);
  const rows = r.recordsets[1].map(f => filaPortal(f, base));
  return {
    resumen,
    rows,
    page,
    pageSize: PAGE_SIZE,
    total: resumen.filtrados,
    totalPages: Math.max(1, Math.ceil(resumen.filtrados / PAGE_SIZE)),
  };
}

function urlEmpresa(s) {
  if (s.guia && marcoPostal.esMarcoPostal(s.empresa)) return marcoPostal.urlPublica(s.guia);
  return s.trackingUrl || null;
}

// Lo que ve el portal de un envío (sin el token suelto: va armado en el link).
function filaPortal(s, base) {
  return {
    id: s.id,
    linkCompraId: s.linkCompraId,
    shopifyOrderId: s.shopifyOrderId != null ? String(s.shopifyOrderId) : null,
    orderName: s.orderName,
    userId: s.userId,
    email: s.email,
    nombre: s.contactoNombre || s.nombreChat || null,
    items: parsear(s.items, []),
    total: s.total,
    moneda: s.moneda,
    estado: s.estado,
    empresa: s.empresa,
    guia: s.guia,
    guiaManual: Boolean(s.guiaManual),
    urlEmpresa: urlEmpresa(s),
    ultimoEvento: s.ultimoEvento,
    ultimoEventoEn: fechaTexto(s.ultimoEventoEn),
    localidad: s.localidad,
    eventos: parsear(s.eventos, []),
    avisado: s.avisado,
    silencioso: Boolean(s.silencioso),
    errorConsulta: s.errorConsulta,
    fechaPago: fechaTexto(s.fechaPago),
    entregadoEn: fechaTexto(s.entregadoEn),
    consultadoEn: s.consultadoEn ? desdeArgentina(s.consultadoEn).toISOString() : null,
    whatsappAviso: s.whatsappAviso ?? null,
    emailAviso: s.emailAviso ?? null,
    link: base ? `${base}/seguimiento/${s.token}` : null,
  };
}

async function detalle(clienteId, id) {
  const s = await obtener(clienteId, id);
  if (!s) return null;
  const base = await baseUrl(clienteId);
  return {
    ...filaPortal(s, base),
    avisos: s.avisos.map(a => ({ ...a, fecha: fechaTexto(a.fecha) })),
  };
}

/**
 * Guía cargada a mano (o borrada, con guia vacía → vuelve a tomar la de Shopify).
 * Con Marco Postal se valida que exista. Devuelve { ok, motivo }.
 */
async function cargarGuia(clienteId, id, guiaEntrada) {
  const guia = String(guiaEntrada || '').trim();
  if (guia && !marcoPostal.guiaValida(guia)) return { ok: false, motivo: 'invalida' };
  if (guia) {
    const mp = await marcoPostal.consultar(guia);
    if (!mp.encontrada) return { ok: false, motivo: 'no_encontrada' };
  }
  const r = await ejecutar('dbo.usp_Portal_SeguimientoGuiaSet', {
    clienteId: [sql.Int, clienteId],
    id: [sql.Int, id],
    guia: [sql.NVarChar(100), guia || null],
    empresa: [sql.NVarChar(100), guia ? marcoPostal.EMPRESA : null],
  });
  if (!(r.recordset[0]?.cambiados > 0)) return { ok: false, motivo: 'inexistente' };
  const s = await procesar(clienteId, id, { consultarShopify: !guia });
  return { ok: true, seguimiento: s };
}

/**
 * Botón "Enviar link de seguimiento": manda ya el mensaje que corresponde a la
 * etapa actual (gracias + link, o la novedad), por los canales elegidos. Lo que
 * se manda acá cuenta como avisado (la revisión no lo repite).
 */
async function enviarManual(clienteId, id, { canales, usuario }) {
  const cfg = await leerConfig(clienteId);
  const s = await obtener(clienteId, id);
  if (!s || !cfg) return { estado: 'inexistente' };
  if (s.estado === 'cancelado') return { estado: 'cancelado' };
  const tipo = AVISABLES.includes(s.estado) ? 'novedad' : 'compra';
  const etapa = tipo === 'novedad' ? s.estado : 'confirmado';
  const r = await enviarAviso(s, cfg, { tipo, etapa, canales, usuario });
  if (r.salio) {
    // Nunca baja lo ya avisado (ej. se reenvía el gracias de un pedido en camino).
    const nueva = (RANGO[s.avisado] ?? -1) > RANGO[etapa] ? s.avisado : etapa;
    await reservarAviso(clienteId, id, { etapa: nueva, anterior: null, forzar: true });
  }
  eventos.emitir(clienteId, 'pedido');
  return { estado: r.salio ? 'enviado' : 'error', ...r };
}

// ── Página pública ──────────────────────────────────────────────────────────

const refrescando = new Map(); // token -> Promise

/** Datos del link público {portal}/seguimiento/{token}. null si no existe. */
async function publico(token) {
  if (!TOKEN_RE.test(String(token || ''))) return null;
  const leer = async () => {
    const fila = (await ejecutar('dbo.usp_Portal_SeguimientoPublico', { token: [sql.VarChar(40), token] })).recordset[0] || null;
    if (fila) await conNombres(fila.clienteId, [fila], 'nombreChat').catch(() => {});
    return fila;
  };
  let s = await leer();
  if (!s) return null;

  // Si la última consulta es vieja, se actualiza antes de mostrar (máximo ~8 s).
  const viejo = !s.consultadoEn || Date.now() - desdeArgentina(s.consultadoEn).getTime() > REFRESCO_PUBLICO_MS;
  if (viejo && !CERRADOS.includes(s.estado)) {
    if (!refrescando.has(token)) {
      const p = procesar(s.clienteId, s.id, { consultarShopify: true })
        .catch(err => console.warn(`[seguimiento] Refresco del link público (envío ${s.id}) falló:`, err.message))
        .finally(() => refrescando.delete(token));
      refrescando.set(token, p);
    }
    await Promise.race([refrescando.get(token), esperar(8000)]);
    s = (await leer()) || s;
  }

  const items = parsear(s.items, []).map(i => ({
    nombre: i.nombre, variante: i.variante || null, cantidad: i.cantidad, imagen: i.imagen || null,
  }));
  const eventosMp = parsear(s.eventos, []).map(e => ({
    fecha: e.fecha, titulo: e.titulo, detalle: e.detalle, sucursal: e.sucursal, etapa: e.etapa,
  }));
  const telefono = String(s.telefonoTienda || '').replace(/\D/g, '');
  return {
    tienda: s.tienda,
    orderName: s.orderName,
    nombre: primerNombre(s.contactoNombre || s.nombreChat) || null,
    estado: s.estado,
    empresa: s.empresa,
    guia: s.guia,
    urlEmpresa: urlEmpresa(s),
    localidad: s.localidad,
    eventos: eventosMp,
    items,
    fechaPago: fechaTexto(s.fechaPago),
    entregadoEn: fechaTexto(s.entregadoEn),
    actualizado: s.consultadoEn ? desdeArgentina(s.consultadoEn).toISOString() : null,
    whatsappTienda: telefono.length >= 8 ? telefono : null,
  };
}

// ── Plantillas ──────────────────────────────────────────────────────────────

const plantillaCache = new Map(); // `${clienteId}|${tipo}` -> { clave, hasta, valor }

async function estadoPlantillas(clienteId, cfg, { fresco = false } = {}) {
  const res = {};
  for (const [tipo, p] of Object.entries(PLANTILLAS)) {
    const nombre = cfg[p.campo];
    const base = { tipo, nombre, texto: p.cuerpo };
    if (!cfg.wabaId) { res[tipo] = { ...base, disponible: false, motivo: 'Este Cliente no tiene cargada su cuenta de WhatsApp Business (WABA).' }; continue; }
    if (!meta.envioConfigurado()) { res[tipo] = { ...base, disponible: false, motivo: 'Falta conectar el WhatsApp del negocio (Integraciones).' }; continue; }
    const k = `${clienteId}|${tipo}`;
    const clave = `${nombre}|${cfg.idioma}`;
    const c = plantillaCache.get(k);
    if (!fresco && c && c.clave === clave && c.hasta > Date.now()) { res[tipo] = c.valor; continue; }
    let valor;
    try {
      const t = await meta.estadoPlantilla(cfg.wabaId, nombre, cfg.idioma);
      valor = { ...base, disponible: true, existe: Boolean(t), ...(t || {}), nombre };
    } catch (err) {
      valor = { ...base, disponible: false, motivo: `No se pudo consultar a Meta: ${err.message}` };
    }
    plantillaCache.set(k, { clave, hasta: Date.now() + 60 * 1000, valor });
    res[tipo] = valor;
  }
  return res;
}

async function crearPlantilla(clienteId, cfg, tipo) {
  const p = Object.hasOwn(PLANTILLAS, tipo) ? PLANTILLAS[tipo] : null;
  if (!p) throw new Error('Plantilla desconocida.');
  if (!cfg.wabaId) throw new Error('Este Cliente no tiene cargada su cuenta de WhatsApp Business (WABA).');
  const base = (await baseUrl(clienteId)) || 'https://portal.ejemplo.com';
  const r = await meta.crearPlantilla(cfg.wabaId, {
    nombre: cfg[p.campo],
    idioma: cfg.idioma,
    categoria: p.categoria,
    cuerpo: p.cuerpo,
    ejemplos: p.ejemplos(cfg.tienda, `${base}/seguimiento/Ab12Cd34Ef56Gh78Ij90Kl12`),
  });
  plantillaCache.delete(`${clienteId}|${tipo}`);
  return r;
}

module.exports = {
  ETAPAS,
  PLANTILLAS,
  leerConfig,
  configPublica,
  guardarConfig,
  estaActivo,
  desdeWebhook,
  desdeOrdenTienda,
  procesar,
  revisar,
  revisando,
  iniciarRevisionPeriodica,
  listar,
  detalle,
  cargarGuia,
  enviarManual,
  publico,
  estadoPlantillas,
  crearPlantilla,
  // para pruebas
  calcularEtapa,
  avisoPendiente,
  trackingDe,
  fulfillmentsRest,
  etapaShopify,
};
