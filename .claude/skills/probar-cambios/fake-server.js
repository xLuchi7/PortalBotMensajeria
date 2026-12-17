// Levanta el index.js real del portal con todos los servicios de datos
// reemplazados por versiones en memoria (nunca toca la base real).
// Uso: node fake-server.js <ruta-del-repo>
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const root = process.argv[2];

process.env.SESSION_SECRET = 'test-secret-1234567890';
process.env.PORT = '3197';
process.env.DB_SERVER = 'fake';
process.env.BOT_URL = 'http://fake-bot';
process.env.BOT_API_TOKEN = 'x';
process.env.MP_SALDO_ACCESS_TOKEN = 'APP_USR-falso'; // recargas de Saldo de IA (saldo-stub.js)
// Tiendanube y Mercado Libre "configurados" (las llamadas a sus APIs están parchadas abajo).
process.env.TIENDANUBE_APP_ID = '999';
process.env.TIENDANUBE_CLIENT_SECRET = 'secreto-tn';
process.env.ML_CLIENT_ID = '777';
process.env.ML_CLIENT_SECRET = 'secreto-ml';
process.env.META_APP_ID = '555';
process.env.META_APP_SECRET = 'secreto-meta';
// Adjuntos prendidos: el Blob es falso (en memoria, servido en /__blob/… del mismo puerto).
process.env.ADJUNTOS_ACTIVOS = '1';
process.env.AZURE_STORAGE_CONNECTION_STRING = 'AccountName=fake;AccountKey=ZmFrZQ==';

function stub(rel, exports) {
  const file = path.resolve(root, rel);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

// ── Estado en memoria ────────────────────────────────────────────────────────
const clientes = [
  { id: 1, razonSocial: 'Cliente de Prueba', cuit: '20123456789', telefono: '59899111222', email: 'prueba@test.com', activo: true, zonaHoraria: 'Montevideo Standard Time', botActivo: true, botChatsNuevosActivo: true, contexto: 'Somos una tienda de ropa.' },
  { id: 2, razonSocial: 'Luma Uruguay', cuit: '20999888777', telefono: '59899333444', email: null, activo: true, zonaHoraria: 'Montevideo Standard Time', botActivo: false, botChatsNuevosActivo: false, contexto: '' },
];
const usuarios = [
  { id: 1, email: 'admin@test.com', password: 'admin', rol: 'admin', clienteId: null, activo: true },
  { id: 2, email: 'cliente@test.com', password: 'cliente', rol: 'cliente', clienteId: 1, activo: true },
];
let msgId = 100;
const mensajes = []; // { id, clienteId, userId, role, content, enviadoPor, esError, at }
const chatsMeta = new Map(); // `${clienteId}|${userId}` → { botActivo, nombre, nombrePerfil, por }
function addMsg(clienteId, userId, role, content, enviadoPor = null, minutosAtras = 0) {
  mensajes.push({ id: ++msgId, clienteId, userId, role, content, enviadoPor, esError: false, at: new Date(Date.now() - minutosAtras * 60000) });
}
addMsg(1, '5491132101982', 'user', 'Hola!! estaba buscando productos', null, 30);
addMsg(1, '5491132101982', 'assistant', '¡Hola! Qué bueno. ¿Qué producto estás buscando?', null, 29);
addMsg(1, '5491132101982', 'user', 'Hola test, todo bien?', null, 10);
addMsg(1, '5491132101982', 'assistant', 'Todo bien, gracias! Decime qué producto buscás.', null, 9);
// Adjuntos (MensajeAdjuntos): una foto PNG del cliente, un PDF y un audio que no se pudo guardar.
// Los archivos van a un Blob falso en memoria (ruta → { datos, mime }).
const adjuntos = new Map(); // id → { tipo, mime, nombre, tamanio, notaVoz, blobRuta }
const blobs = new Map();
let adjId = 500;
function addAdjunto(clienteId, userId, role, adj, content, enviadoPor = null, minutosAtras = 0) {
  addMsg(clienteId, userId, role, content, enviadoPor, minutosAtras);
  const id = ++adjId;
  const { datos, ...resto } = adj;
  let blobRuta = adj.blobRuta || null;
  if (datos) { blobRuta = `c${clienteId}/prueba/${id}`; blobs.set(blobRuta, { datos, mime: adj.mime }); }
  adjuntos.set(id, { clienteId, ...resto, blobRuta, tamanio: datos ? datos.length : adj.tamanio });
  mensajes[mensajes.length - 1].adjuntoId = id;
}
const PNG_PRUEBA = Buffer.from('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', 'base64');
addAdjunto(1, '5491132101982', 'user', { tipo: 'imagen', mime: 'image/png', nombre: null, datos: PNG_PRUEBA }, '[Foto] ¿Tenés este modelo?', null, 8);
addAdjunto(1, '5491132101982', 'user', { tipo: 'documento', mime: 'application/pdf', nombre: 'presupuesto-octubre.pdf', datos: Buffer.from('%PDF-1.4 prueba') }, '[Documento: presupuesto-octubre.pdf]', null, 7);
addAdjunto(1, '5491132101982', 'user', { tipo: 'audio', mime: 'audio/ogg', nombre: null, notaVoz: true, datos: null, tamanio: 20 * 1024 * 1024 }, '[Nota de voz]', null, 6);
addMsg(1, '5491128773915', 'user', 'Hola', null, 60);
addMsg(1, '5491128773915', 'user', '¿Hacen envíos a Córdoba?', null, 59);
addMsg(1, '5491128773915', 'assistant', 'Sí, enviamos por Andreani, tarda de 3 a 5 días hábiles.', 'admin@test.com', 58);
addMsg(1, '59894422029', 'user', 'Gracias', null, 60 * 26);
addMsg(1, '59894422029', 'assistant', '¡De nada! Que tengas buen día.', null, 60 * 26);
addMsg(1, '59898970017', 'user', 'Me llegó roto', null, 60 * 25);
addMsg(1, '59898970017', 'assistant', 'Ya quedó registrado tu caso. En breve te contactan.', null, 60 * 25);
chatsMeta.set('1|5491132101982', { botActivo: true, nombre: 'Luciano', nombrePerfil: 'Luchi Sessarego' });
chatsMeta.set('1|5491128773915', { botActivo: false, nombre: null, nombrePerfil: 'Patricio Sessarego', por: 'admin@test.com' });

const pedidos = [
  { id: 11, clienteId: 1, userId: '5491132101982', estado: 'pendiente', total: 2500, notas: 'PEDIDO DE PRUEBA SHOPIFY', shopifyOrderId: null, shopifyEstado: null },
  { id: 10, clienteId: 1, userId: '59894422029', estado: 'confirmado', total: 1200, notas: null, shopifyOrderId: 'gid://shopify/Order/555', shopifyOrderName: '#1001', shopifyEstado: 'enviado' },
  { id: 9, clienteId: 1, userId: '59898970017', estado: 'reclamado', total: 800, notas: null, shopifyOrderId: null, shopifyEstado: 'error', shopifyError: 'Variante sin stock' },
  { id: 8, clienteId: 1, userId: '59894422029', estado: 'entregado', total: 300, notas: 'Entregado en mano', shopifyOrderId: null, shopifyEstado: null },
];
// Fotos de prueba: SVG en data URL (no dependen de internet).
const foto = (color, texto) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="${color}"/><text x="300" y="320" font-size="64" text-anchor="middle" fill="#fff" font-family="sans-serif">${texto}</text></svg>`)}`;
const articulos = [
  { id: 1, clienteId: 1, codigo: 'REM-001', nombre: 'Remera Básica - M', descripcion: 'Remera de algodón peinado.\nCorte regular.', precio: 1250, precioComparacion: 1500, activo: true, usaStock: true, stock: 8, origen: 'shopify', shopifyProductId: 'gid://shopify/Product/1',
    imagenes: [foto('#5b4cf0', 'Frente'), foto('#16a34a', 'Espalda'), foto('#d97706', 'Detalle')], marca: 'Luma', tipoProducto: 'Remeras', categoria: 'Ropa > Remeras',
    etiquetas: 'algodón, verano', colecciones: 'Novedades, Básicos', opciones: [{ nombre: 'Talle', valor: 'M' }], codigoBarras: '7790001', costo: 600, urlTienda: 'https://tienda.test/products/remera',
    shopifyActualizado: '2026-11-25T10:00:00Z', fechaAlta: '2026-11-01T10:00:00Z',
    shopifyDatos: { producto: { title: 'Remera Básica', handle: 'remera-basica', status: 'ACTIVE', publishedAt: '2026-11-02T10:00:00Z', createdAt: '2026-11-01T10:00:00Z', totalInventory: 20, tracksInventory: true, seo: { title: 'Remera Básica', description: 'La remera de siempre' }, options: [{ name: 'Talle', values: ['S', 'M', 'L'] }], metafields: [{ namespace: 'custom', key: 'material', value: 'Algodón 100%' }] }, variante: { title: 'M', inventoryPolicy: 'DENY', availableForSale: true, taxable: true, inventoryItem: { requiresShipping: true, countryCodeOfOrigin: 'UY', measurement: { weight: { value: 0.2, unit: 'KILOGRAMS' } } }, metafields: [] }, imagenes: [] } },
  { id: 2, clienteId: 1, codigo: null, nombre: 'Gorra', descripcion: '', precio: 900, activo: true, usaStock: true, stock: 0, origen: 'manual' },
  { id: 5, clienteId: 1, codigo: 'BUZ-L', nombre: 'Buzo Oversize - L', descripcion: 'Buzo de frisa con capucha.', precio: 18000, precioComparacion: 22000, activo: true, usaStock: true, stock: 4, origen: 'tiendanube',
    imagenes: [foto('#c9a24a', 'Buzo'), foto('#3f6f5e', 'Espalda'), foto('#6b5a8e', 'Detalle')], opciones: ['L'], marca: 'Luma', urlTienda: 'https://tienda.test/productos/buzo/' },
  { id: 3, clienteId: 2, codigo: 'X1', nombre: 'Taza', descripcion: 'Taza blanca', precio: 500, activo: true, usaStock: true, stock: 4, origen: 'manual' },
  { id: 4, clienteId: 2, codigo: null, nombre: 'Envío', descripcion: '', precio: 300, activo: false, usaStock: false, stock: 0, origen: 'manual' },
];
// Catálogo largo del Cliente 1 (para ver el paginado, stock bajo, sin foto e inactivos).
const PRODUCTOS = ['Farol colgante vintage', 'Guirnalda LED 10 m', 'Estaca Solar Premium x4 - 8 LEDs cálidas', 'Velador de madera', 'Lámpara de escritorio articulada', 'Tira LED RGB 5 m con control', 'Aplique de pared exterior', 'Foco filamento E27', 'Spot embutido orientable', 'Plafón redondo 30 cm'];
const COLORES = ['#b8862b', '#8f3b2b', '#3f6f5e', '#6b5b95', '#9a7b4f'];
for (let i = 0; i < 58; i++) {
  const base = PRODUCTOS[i % PRODUCTOS.length];
  articulos.push({
    id: 100 + i, clienteId: 1, codigo: i % 3 ? `ART-${String(100 + i).padStart(4, '0')}` : null,
    nombre: `${base}${i >= PRODUCTOS.length ? ` · modelo ${Math.floor(i / PRODUCTOS.length) + 1}` : ''}`,
    descripcion: '', precio: 450 + ((i * 373) % 4200), precioComparacion: i % 7 === 0 ? 450 + ((i * 373) % 4200) + 600 : null,
    activo: i % 11 !== 5, usaStock: i % 6 !== 4, stock: [0, 2, 5, 14, 40, 1][i % 6], origen: i % 4 === 0 ? 'shopify' : 'manual',
    shopifyProductId: i % 4 === 0 ? `gid://shopify/Product/${100 + i}` : null,
    marca: ['Luma', 'Nórdica', null, 'Brillo'][i % 4], etiquetas: 'iluminación',
    imagenes: i % 5 === 3 ? [] : [foto(COLORES[i % COLORES.length], base.split(' ')[0])],
  });
}
const escalamientos = [
  { id: 1, clienteId: 1, userId: '59898970017', motivo: 'Producto llegó roto', estado: 'pendiente' },
  { id: 2, clienteId: 1, userId: '59894422029', motivo: 'Consulta de devolución', estado: 'resuelto' },
];
let conexion1 = { clienteId: 1, appId: 1, shopDomain: 'prueba-luchi.myshopify.com', nombreTienda: 'Prueba Luchi', moneda: 'UYU', estado: 'activa', ultimaSync: new Date(), ultimoError: null };

const fechaTxt = d => `${d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' })}, ${d.toLocaleTimeString('es-AR', { hour12: false })}`;
const pag = (arr, page, size = 25) => ({ rows: arr.slice((page - 1) * size, page * size), total: arr.length, page, pageSize: size, totalPages: Math.max(1, Math.ceil(arr.length / size)) });
const numero = require(path.resolve(root, 'src/viewHelpers')).numero;
const contactoNombre = (c, u) => { const m = chatsMeta.get(`${c}|${u}`); return m ? (m.nombre || m.nombrePerfil) : null; };

class EstadoFinalError extends Error {}

// ── Servicios falsos ─────────────────────────────────────────────────────────
// Lo que no tiene stub propio y consulta la base recibe un resultado vacío (ej.
// avisoService.leerConfig, listarDePedido), en vez de romper con un 500.
const vacio = () => ({ recordset: [], recordsets: [[]], rowsAffected: [0] });
const requestFalso = () => { const r = { input: () => r, query: async () => vacio(), batch: async () => vacio(), execute: async () => vacio() }; return r; };
// Procedures que tienen versión en memoria (servicios reales que llaman a ejecutar):
// spFalsos['dbo.usp_X'] = (p) => resultado, con p = { nombre: valor }.
const spFalsos = {};
// SIN_SQL_VENTAS=1: como en una base sin el SQL del tablero de Ventas (sin series ni extras).
const SIN_SQL = process.env.SIN_SQL_VENTAS ? ['dbo.usp_Portal_VentasSerie', 'dbo.usp_Portal_VentasExtras'] : [];
const ejecutarFalso = async (proc, params = {}) => {
  if (SIN_SQL.includes(proc)) throw new Error(`Could not find stored procedure '${proc}'.`);
  const fn = spFalsos[proc];
  if (!fn) return vacio();
  const p = Object.fromEntries(Object.entries(params).map(([k, [, v]]) => [k, v]));
  return fn(p);
};
stub('src/services/db.js', { sql: require(path.resolve(root, 'node_modules/mssql')), getPool: async () => ({ request: requestFalso }), ejecutar: ejecutarFalso, conectada: async () => true });
// Meta Ads (lanzador, creativos, gestor): procedures en memoria + Graph API falsa. Ver meta-stub.js.
require('./meta-stub.js')({ spFalsos, vacio });
// Usuarios y perfiles de cada Cliente + Claude (MCP). Ver equipo-stub.js.
const equipoMem = require('./equipo-stub.js')({ spFalsos, usuarios, clientes });
// Saldo de IA + Mercado Pago falso. Ver saldo-stub.js.
require('./saldo-stub.js')({ spFalsos });
// Microsoft Clarity (Experiencia Web): procedures en memoria + Data Export API falsa. Ver clarity-stub.js.
require('./clarity-stub.js')({ spFalsos });

// Perfil y Configuración: foto de cada usuario y logo de cada Cliente (imagenService real).
const imagenesFalsas = { foto: new Map(), logo: new Map() };
const guardarImagenFalsa = (mapa, id, imagen, tipo) => {
  if (!imagen) { mapa.delete(id); return vacio(); }
  const version = new Date().toISOString().slice(0, 23);
  mapa.set(id, { imagen, tipo, version });
  return { recordset: [{ version }], recordsets: [[{ version }]] };
};
const leerImagenFalsa = (mapa, id) => { const f = mapa.get(id); return { recordset: f ? [f] : [], recordsets: [f ? [f] : []] }; };
// Logs (/admin/logs): 60 registros de bot y portal, con llamadas a Claude, avisos y errores.
const logsFalsos = Array.from({ length: 60 }, (_, i) => {
  const t = new Date(Date.now() - i * 170 * 60000 - 3 * 3600000);
  const p = n => String(n).padStart(2, '0');
  const fecha = `${p(t.getUTCDate())}/${p(t.getUTCMonth() + 1)}/${t.getUTCFullYear()} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())}`;
  const claude = i % 3 === 0;
  const nivel = i % 11 === 4 ? 'error' : i % 7 === 2 ? 'warn' : 'info';
  const origen = claude || i % 2 ? 'bot' : 'portal';
  const evento = claude ? 'claude.respuesta' : nivel === 'error' ? 'shopify.webhook' : nivel === 'warn' ? 'whatsapp.reintento' : origen === 'portal' ? 'api.request' : 'mensaje.entrante';
  return {
    id: 1000 - i, fecha, nivel, origen, evento, clienteId: i % 4 ? 1 : 2, razonSocial: i % 4 ? 'Cliente de Prueba' : 'Luma Uruguay',
    userId: origen === 'bot' ? '5491132101982' : null, usuario: origen === 'portal' ? 'admin@test.com' : null,
    modelo: claude ? 'claude-haiku-5-5' : null,
    inputTokens: claude ? 1200 + i * 13 : null, outputTokens: claude ? 180 + i * 3 : null,
    cacheLecturaTokens: claude ? 5400 : null, cacheEscrituraTokens: claude ? (i % 6 ? 0 : 900) : null,
    costoUsd: claude ? 0.0021 + i * 0.00004 : null, duracionMs: claude ? 1400 + i * 37 : origen === 'portal' ? 120 + i : null,
    detalle: nivel === 'error' ? JSON.stringify({ error: 'Firma inválida', topic: 'orders/create', shop: 'tienda-test.myshopify.com' })
      : claude ? 'Respondió consulta de stock' : nivel === 'warn' ? 'Meta devolvió 429, reintento en 2 s' : 'POST /api/clientes/1/chats/5491132101982/mensajes 200',
  };
});
const iso = f => `${f.slice(6, 10)}-${f.slice(3, 5)}-${f.slice(0, 2)}`; // dd/MM/yyyy → AAAA-MM-DD
spFalsos['dbo.usp_Portal_LogsListar'] = p => {
  const q = (p.q || '').toLowerCase();
  const filas = logsFalsos.filter(l => (!p.origen || l.origen === p.origen) && (!p.nivel || l.nivel === p.nivel)
    && (!p.clienteId || l.clienteId === p.clienteId) && (!p.evento || l.evento === p.evento)
    && (!q || JSON.stringify(l).toLowerCase().includes(q))
    && (!p.desde || iso(l.fecha) >= p.desde) && (!p.hasta || iso(l.fecha) <= p.hasta));
  const suma = k => filas.reduce((s, l) => s + (l[k] || 0), 0);
  return { recordsets: [
    filas.slice(p.offset, p.offset + p.pageSize),
    [{ total: filas.length, inputTokens: suma('inputTokens'), outputTokens: suma('outputTokens'), cacheLecturaTokens: suma('cacheLecturaTokens'), cacheEscrituraTokens: suma('cacheEscrituraTokens'), costoUsd: suma('costoUsd') }],
    [...new Set(logsFalsos.map(l => l.evento))].sort().map(evento => ({ evento })),
  ] };
};
spFalsos['dbo.usp_Portal_UsuarioFotoGuardar'] =p => guardarImagenFalsa(imagenesFalsas.foto, p.usuarioId, p.imagen, p.tipo);
spFalsos['dbo.usp_Portal_UsuarioFotoObtener'] = p => leerImagenFalsa(imagenesFalsas.foto, p.usuarioId);
spFalsos['dbo.usp_Portal_ClienteLogoGuardar'] = p => guardarImagenFalsa(imagenesFalsas.logo, p.clienteId, p.imagen, p.tipo);
spFalsos['dbo.usp_Portal_ClienteLogoObtener'] = p => leerImagenFalsa(imagenesFalsas.logo, p.clienteId);
spFalsos['dbo.usp_Portal_ImagenesVersion'] = p => ({ recordset: [{ fotoVersion: imagenesFalsas.foto.get(p.usuarioId)?.version || null, logoVersion: imagenesFalsas.logo.get(p.clienteId)?.version || null }] });

// Formularios (WhatsAppFlows / FlowRespuestas) en memoria.
const flowsDb = new Map(); // flowId -> { clienteId, nombre, definicion, fechaAlta }
const flowRespuestas = []; // { id, clienteId, flowId, userId, respuesta, fecha, atendidaEn, atendidaPor, escalamientoId }
const isoAr = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 19);
spFalsos['dbo.usp_Portal_FlowsListar'] = ({ clienteId }) => ({
  recordset: [...flowsDb.entries()].filter(([, x]) => x.clienteId === clienteId).map(([flowId, x]) => ({
    flowId, nombre: x.nombre, definicion: x.definicion, fechaAlta: x.fechaAlta, actualizadoEn: null,
    respuestas: flowRespuestas.filter(r => r.clienteId === clienteId && r.flowId === flowId).length,
  })),
});
spFalsos['dbo.usp_Portal_FlowObtener'] = ({ clienteId, flowId }) => {
  const x = flowsDb.get(flowId);
  return { recordset: x && x.clienteId === clienteId ? [{ flowId, nombre: x.nombre, definicion: x.definicion }] : [] };
};
spFalsos['dbo.usp_Portal_FlowGuardar'] = ({ clienteId, flowId, nombre, definicion }) => {
  const x = flowsDb.get(flowId);
  if (x && x.clienteId !== clienteId) throw Object.assign(new Error('El formulario es de otro Cliente.'), { number: 50020 });
  flowsDb.set(flowId, { clienteId, nombre, definicion, fechaAlta: x?.fechaAlta || isoAr() });
  return vacio();
};
spFalsos['dbo.usp_Portal_FlowBorrar'] = ({ clienteId, flowId }) => { if (flowsDb.get(flowId)?.clienteId === clienteId) flowsDb.delete(flowId); return vacio(); };
const sinAtender = r => !r.atendidaEn && !r.escalamientoId;
spFalsos['dbo.usp_Portal_FlowRespuestasListar'] = ({ clienteId, flowId, desde, cantidad, soloSinAtender }) => {
  const delFlow = flowRespuestas.filter(r => r.clienteId === clienteId && (!flowId || r.flowId === flowId));
  const todas = delFlow.filter(r => !soloSinAtender || sinAtender(r)).sort((a, b) => b.id - a.id);
  const filas = todas.slice(desde, desde + cantidad).map(r => {
    const x = flowsDb.get(r.flowId);
    const e = escalamientos.find(y => y.id === r.escalamientoId);
    return { id: r.id, flowId: r.flowId, formulario: x?.nombre || null, definicion: x?.definicion || null, userId: r.userId, respuesta: r.respuesta, contacto: contactoNombre(clienteId, r.userId), fecha: r.fecha,
      atendidaEn: r.atendidaEn || null, atendidaPor: r.atendidaPor || null, escalamientoId: r.escalamientoId || null, reclamoEstado: e?.estado || null };
  });
  return { recordsets: [filas, [{ total: todas.length, sinAtender: delFlow.filter(sinAtender).length }]], recordset: filas };
};
spFalsos['dbo.usp_Portal_FlowRespuestaAtender'] = ({ clienteId, id, flowId, atendida, usuario }) => {
  if (!id && !atendida) return { recordset: [{ cambiadas: 0 }] };
  let n = 0;
  for (const r of flowRespuestas) {
    if (r.clienteId !== clienteId || r.escalamientoId || (id && String(r.id) !== String(id)) || (flowId && r.flowId !== flowId) || Boolean(r.atendidaEn) === Boolean(atendida)) continue;
    r.atendidaEn = atendida ? isoAr() : null; r.atendidaPor = atendida ? usuario : null; n++;
  }
  return { recordset: [{ cambiadas: n }] };
};
// Sesiones en memoria (el real las guarda en la tabla Sesiones).
stub('src/services/sesionStore.js', require(path.resolve(root, 'node_modules/express-session')).MemoryStore);

let aprId = 0;
const aprendizajes = []; // { id, clienteId, pregunta, respuesta, activo, origenUserId, fecha, usuario }
stub('src/services/aprendizajeService.js', {
  TOPE_ACTIVOS: 3, MAX_PREGUNTA: 300, MAX_RESPUESTA: 1000, // tope bajo para probarlo
  async listar(clienteId) { return aprendizajes.filter(a => a.clienteId === clienteId).sort((a, b) => b.activo - a.activo || b.id - a.id); },
  async guardar(clienteId, { id, pregunta, respuesta, origenUserId }, usuario) {
    if (!id) {
      if (aprendizajes.filter(a => a.clienteId === clienteId && a.activo).length >= 3) return 'tope';
      aprendizajes.push({ id: ++aprId, clienteId, pregunta, respuesta, activo: true, origenUserId, fecha: fechaTxt(new Date()).slice(0, 17), usuario });
      return 'ok';
    }
    const a = aprendizajes.find(x => x.id === id && x.clienteId === clienteId);
    if (!a) return 'no_existe';
    Object.assign(a, { pregunta, respuesta, usuario });
    return 'ok';
  },
  async setActivo(clienteId, id, activo, usuario) {
    const a = aprendizajes.find(x => x.id === id && x.clienteId === clienteId);
    if (!a) return 'no_existe';
    if (activo && aprendizajes.filter(x => x.clienteId === clienteId && x.activo && x.id !== id).length >= 3) return 'tope';
    Object.assign(a, { activo, usuario });
    return 'ok';
  },
  async borrar(clienteId, id) {
    const i = aprendizajes.findIndex(x => x.id === id && x.clienteId === clienteId);
    if (i < 0) return false;
    aprendizajes.splice(i, 1);
    return true;
  },
});

// Invitaciones (activar cuenta / recuperar contraseña) en memoria. El último
// link generado queda en GET :3198/ultimo-link para que el e2e lo abra.
const invitacionesMem = []; // { token, usuarioId, tipo, usada, expira }
let ultimoLink = null;
stub('src/services/invitacionService.js', {
  tokenValido: t => typeof t === 'string' && t.length >= 20,
  async leer(token) {
    const i = invitacionesMem.find(x => x.token === token && !x.usada && x.expira > Date.now());
    const u = i && usuarios.find(x => x.id === i.usuarioId && x.activo);
    if (!u) return null;
    return { tipo: i.tipo, email: u.email, razonSocial: clientes.find(c => c.id === u.clienteId)?.razonSocial ?? null };
  },
  async consumir(token, password) {
    const i = invitacionesMem.find(x => x.token === token && !x.usada && x.expira > Date.now());
    const u = i && usuarios.find(x => x.id === i.usuarioId && x.activo);
    if (!u) return null;
    i.usada = true;
    invitacionesMem.filter(x => x.usuarioId === u.id).forEach(x => { x.usada = true; });
    u.password = password;
    u.passwordCambiadaEn = new Date().toISOString();
    const c = clientes.find(x => x.id === u.clienteId);
    return { id: u.id, clienteId: u.clienteId, email: u.email, rol: u.rol, razonSocial: c?.razonSocial ?? null, passwordCambiadaEn: u.passwordCambiadaEn, tipo: i.tipo };
  },
  async invitar({ usuario, tipo, baseUrl }) {
    invitacionesMem.filter(x => x.usuarioId === usuario.id).forEach(x => { x.usada = true; });
    const token = require('crypto').randomBytes(32).toString('base64url');
    invitacionesMem.push({ token, usuarioId: usuario.id, tipo, usada: false, expira: Date.now() + 3600e3 });
    ultimoLink = `${baseUrl}${tipo === 'reset' ? '/recuperar/' : '/activar/'}${token}`;
    return { link: ultimoLink, enviado: !usuario.email.includes('falla'), tipo, email: usuario.email };
  },
  async duenoDe(clienteId) {
    let u = usuarios.find(x => x.clienteId === clienteId && x.rol === 'cliente' && x.activo);
    const c = clientes.find(x => x.id === clienteId);
    if (!u && c?.email && !usuarios.some(x => x.email === c.email)) {
      u = { id: usuarios.length + 1, email: c.email, password: null, rol: 'cliente', clienteId, activo: true };
      usuarios.push(u);
    }
    return u ? { id: u.id, email: u.email, razonSocial: c?.razonSocial, pendiente: !u.password } : null;
  },
  async usuarioParaRecuperar(email) {
    const u = usuarios.find(x => x.email === email && x.activo);
    return u ? { id: u.id, email: u.email, razonSocial: clientes.find(c => c.id === u.clienteId)?.razonSocial, pendiente: !u.password } : null;
  },
});

const permisoSvc = require(path.resolve(root, 'src/services/permisoService.js'));
stub('src/services/usuarioService.js', {
  PASSWORD_MIN: 10,
  COSTO_BCRYPT: 4,
  marcaPassword: f => (f ? new Date(f).toISOString() : null),
  async autenticar(email, password) {
    const u = usuarios.find(x => x.email === email && x.password && x.password === password && x.activo);
    if (!u) return null;
    const c = clientes.find(x => x.id === u.clienteId);
    const p = equipoMem.perfilDeUsuario(u);
    return { id: u.id, clienteId: u.clienteId, email: u.email, rol: u.rol, razonSocial: c ? c.razonSocial : null, passwordCambiadaEn: u.passwordCambiadaEn ?? null, perfilId: p.perfilId, perfilNombre: p.perfilNombre };
  },
  // Lo que mira requireAuth: usuario borrado/inactivo, Cliente inactivo, contraseña cambiada.
  async estadoSesion(id) {
    const u = usuarios.find(x => x.id === id);
    if (!u) return null;
    const c = clientes.find(x => x.id === u.clienteId);
    return { id: u.id, email: u.email, rol: u.rol, clienteId: u.clienteId, razonSocial: c ? c.razonSocial : null,
      activo: Boolean(u.activo) && (!c || c.activo), passwordCambiadaEn: u.passwordCambiadaEn ?? null,
      ...(p => ({ perfilId: p.perfilId, perfilNombre: p.perfilNombre, permisos: u.rol === 'admin' ? null : permisoSvc.desdeJson(p.perfilId, p.permisosJson) }))(equipoMem.perfilDeUsuario(u)) };
  },
  datosDeSesion: e => ({ id: e.id, clienteId: e.clienteId, email: e.email, rol: e.rol, razonSocial: e.razonSocial, perfilId: e.perfilId, perfilNombre: e.perfilNombre, permisos: e.permisos }),
  async listarUsuarios(page) { return pag(usuarios.map(u => ({ ...u, password: undefined, pendiente: !u.password, razonSocial: clientes.find(c => c.id === u.clienteId)?.razonSocial })), page); },
  async obtenerUsuario(id) { const u = usuarios.find(x => x.id === id); return u ? { id: u.id, email: u.email, rol: u.rol, clienteId: u.clienteId, activo: u.activo } : null; },
  async crearUsuario(d) { if (usuarios.some(u => u.email === d.email)) { const e = new Error('dup'); e.number = 2627; throw e; } usuarios.push({ id: usuarios.length + 1, activo: true, ...d }); },
  async actualizarUsuario(id, d) {
    const u = usuarios.find(x => x.id === id);
    Object.assign(u, { email: d.email, rol: d.rol, clienteId: d.clienteId }, d.password ? { password: d.password, passwordCambiadaEn: new Date().toISOString() } : {});
    return u.passwordCambiadaEn ?? null;
  },
  async borrarUsuario(id) { const i = usuarios.findIndex(x => x.id === id); if (i >= 0) usuarios.splice(i, 1); },
});

stub('src/services/clienteService.js', {
  avisosConfig: {},
  async obtenerAvisosConfig(id) { return this.avisosConfig[id] ?? null; },
  async setAvisosConfig(id, json) { this.avisosConfig[id] = json; },
  async listarClientes(page) { return { ...pag(clientes, page), activos: clientes.filter(c => c.activo).length }; },
  async listarClientesActivos() { return clientes.filter(c => c.activo).map(c => ({ id: c.id, razonSocial: c.razonSocial })); },
  async obtenerCliente(id) { const c = clientes.find(x => x.id === Number(id)); if (!c) return null; const { contexto, ...resto } = c; return resto; },
  async setBotGeneral(id, a) { clientes.find(x => x.id === id).botActivo = a; },
  async setBotChatsNuevos(id, a) { clientes.find(x => x.id === id).botChatsNuevosActivo = a; },
  async altaCliente(d) {
    if (clientes.some(c => c.cuit === d.cuit)) { const e = new Error('dup'); e.number = 2627; throw e; }
    if (usuarios.some(u => u.email === d.email)) { const e = new Error("Violation of UNIQUE KEY constraint. Cannot insert duplicate key in object 'dbo.Usuarios'."); e.number = 2627; throw e; }
    const id = clientes.length + 1;
    clientes.push({ id, activo: true, botActivo: true, botChatsNuevosActivo: true, contexto: '', ...d, telefono: d.telefono || null });
    const usuarioId = usuarios.length + 1;
    usuarios.push({ id: usuarioId, email: d.email, password: null, rol: 'cliente', clienteId: id, activo: true });
    return { clienteId: id, usuarioId };
  },
  async onboardingEstado(id) {
    const c = clientes.find(x => x.id === Number(id));
    if (!c) return null;
    const s = Number(id) === 1 ? conexion1 : null;
    return { whatsapp: Boolean(c.telefono), telefono: c.telefono, tienda: s?.shopDomain ?? null, tiendaEstado: s?.estado ?? null,
      negocio: (c.contexto || '').length >= 40, articulos: articulos.filter(a => a.clienteId === c.id && a.activo).length, aprendizajes: 0,
      telefonoAlertas: c.telefonoAlertas ?? null, email: c.email };
  },
  async actualizarCliente(id, d) { Object.assign(clientes.find(x => x.id === Number(id)), d); },
  async obtenerContexto(id) { return clientes.find(x => x.id === id).contexto; },
  async actualizarContexto(id, t) { clientes.find(x => x.id === id).contexto = t; },
  async desactivarCliente(id) { clientes.find(x => x.id === Number(id)).activo = false; },
  async activarCliente(id) { clientes.find(x => x.id === Number(id)).activo = true; },
  async obtenerTelefonoAlertas(id) { return clientes.find(x => x.id === Number(id))?.telefonoAlertas ?? null; },
  async setTelefonoAlertas(id, t) { clientes.find(x => x.id === Number(id)).telefonoAlertas = t; },
  horarios: {},
  async obtenerHorarioBot(id) { return this.horarios[id] || { desde: null, hasta: null }; },
  async setHorarioBot(id, desde, hasta) { this.horarios[id] = { desde, hasta }; },
  async zonaHorariaValida(z) { return typeof z === 'string' && /Standard Time$/.test(z); },
  mismoTelefono: (a, b) => String(a || '').replace(/\D/g, '') === String(b || '').replace(/\D/g, ''),
});

const ESTADOS = {
  revision: { label: 'Humano Solicitado', clase: 'badge-revision' },
  reclamo: { label: 'Reclamo Abierto', clase: 'badge-danger' },
  compro: { label: 'Compró', clase: 'badge-success' },
  pedido: { label: 'Link Enviado', clase: 'badge-link' },
  intencion: { label: 'Intención De Compra', clase: 'badge-info' },
  consulta: { label: 'Solo Consulta', clase: 'badge-neutral' },
};
function bandeja(clienteId) {
  const porUser = new Map();
  mensajes.filter(m => m.clienteId === clienteId).forEach(m => porUser.set(m.userId, [...(porUser.get(m.userId) || []), m]));
  return [...porUser.entries()].map(([userId, ms]) => {
    const u = ms[ms.length - 1];
    const meta = chatsMeta.get(`${clienteId}|${userId}`) || {};
    const estado = escalamientos.some(e => e.clienteId === clienteId && e.userId === userId && e.estado !== 'resuelto') ? 'reclamo'
      : pedidos.some(p => p.clienteId === clienteId && p.userId === userId) ? 'compro' : userId.endsWith('4') ? 'pedido' : userId.endsWith('2') ? 'intencion' : 'consulta';
    const hoy = new Date().toDateString() === u.at.toDateString();
    return {
      userId, ultId: u.id, cantidad: ms.length, ultimoMensaje: u.content, ultimoRol: u.role, ultimoEsError: false, ultimoEnviadoPor: u.enviadoPor,
      botActivo: meta.botActivo !== false, nombre: meta.nombre || null, nombrePerfil: meta.nombrePerfil || null, estado,
      numero: numero(userId), nombreVisible: meta.nombre || meta.nombrePerfil || null,
      fechaCorta: hoy ? u.at.toTimeString().slice(0, 5) : 'Ayer', estadoInfo: ESTADOS[estado], _ms: ms, _meta: meta,
    };
  }).sort((a, b) => b.ultId - a.ultId);
}
stub('src/services/chatService.js', {
  ESTADOS,
  async listarChats(clienteId, { page = 1, q, estado, bot } = {}) {
    const todos = bandeja(clienteId);
    let rows = todos;
    if (q) rows = rows.filter(r => (r.nombreVisible || '').toLowerCase().includes(q.toLowerCase()) || r.userId.includes(q.replace(/\D/g, '') || '@@'));
    if (estado && ESTADOS[estado]) rows = rows.filter(r => r.estado === estado);
    if (bot === 'pausado') rows = rows.filter(r => !r.botActivo);
    if (bot === 'activo') rows = rows.filter(r => r.botActivo);
    const cuenta = k => todos.filter(r => r.estado === k).length;
    return {
      ...pag(rows.map(({ _ms, _meta, ...r }) => r), page),
      resumen: { total: todos.length, pausados: todos.filter(r => !r.botActivo).length, revision: 0, reclamo: cuenta('reclamo'), compro: cuenta('compro'), pedido: cuenta('pedido'), intencion: cuenta('intencion'), consulta: cuenta('consulta') },
      filtros: { q: q || '', estado: estado || '', bot: bot || '' },
    };
  },
  async obtenerChat(clienteId, userId) {
    const r = bandeja(clienteId).find(x => x.userId === userId);
    if (!r) return null;
    const ultCliente = [...r._ms].reverse().find(m => m.role === 'user');
    const minutos = ultCliente ? Math.floor((Date.now() - ultCliente.at) / 60000) : null;
    return {
      userId, cantidad: r.cantidad, platform: 'whatsapp', botActivo: r.botActivo, estado: r.estado, nombre: r.nombre, nombrePerfil: r.nombrePerfil,
      botActualizadoPor: r._meta.por || null, botActualizadoEn: r.botActivo ? null : '25/11/2026 12:00', minutosDesdeCliente: minutos,
      numero: r.numero, nombreVisible: r.nombreVisible, estadoInfo: r.estadoInfo,
      ventanaAbierta: minutos != null && minutos < 1440, ventanaRestante: minutos != null ? Math.max(0, 1440 - minutos) : 0,
      mensajes: r._ms.map(m => {
        const a = m.adjuntoId ? adjuntos.get(m.adjuntoId) : null;
        return {
          id: m.id, role: m.role, content: m.content, esError: false, enviadoPor: m.enviadoPor, hora: m.at.toTimeString().slice(0, 5), dia: m.at.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }),
          adjuntoId: a ? m.adjuntoId : null, adjuntoTipo: a?.tipo ?? null, adjuntoMime: a?.mime ?? null, adjuntoNombre: a?.nombre ?? null,
          adjuntoTamanio: a?.tamanio ?? null, adjuntoNotaVoz: a ? Boolean(a.notaVoz) : null, adjuntoDisponible: a ? Boolean(a.blobRuta) : null,
        };
      }),
    };
  },
  MAX_ADJUNTO: 16 * 1024 * 1024,
  tipoAdjunto(mime) {
    if (['image/jpeg', 'image/png'].includes(mime)) return 'imagen';
    if (['video/mp4', 'video/3gpp'].includes(mime)) return 'video';
    if (['audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr'].includes(mime)) return 'audio';
    return 'documento';
  },
  async obtenerAdjunto(clienteId, id) {
    const a = adjuntos.get(Number(id));
    return a && a.clienteId === clienteId ? { id: Number(id), ...a } : null;
  },
  async setBotChat(clienteId, userId, activo, por) {
    if (!mensajes.some(m => m.clienteId === clienteId && m.userId === userId)) return false;
    const k = `${clienteId}|${userId}`; chatsMeta.set(k, { ...(chatsMeta.get(k) || {}), botActivo: activo, por }); return true;
  },
  async setNombreChat(clienteId, userId, nombre) {
    if (!mensajes.some(m => m.clienteId === clienteId && m.userId === userId)) return false;
    const k = `${clienteId}|${userId}`; chatsMeta.set(k, { botActivo: true, ...(chatsMeta.get(k) || {}), nombre: nombre || null }); return true;
  },
  async atenderRevision() { return true; },
  // Bandejas de Atención Humana y Reclamos: la misma lista que Chats.
  async listarHumanoSolicitado(clienteId, o = {}) { return this.listarChats(clienteId, { page: o.page, q: o.q }); },
  async listarReclamosBandeja(clienteId, o = {}) { return this.listarChats(clienteId, { page: o.page, q: o.q }); },
  async noLeidos() { return new Map(); },
  async marcarVisto() {},
  async huellaBandeja(clienteId) {
    const ms = mensajes.filter(m => m.clienteId === clienteId);
    const pausados = [...chatsMeta.entries()].filter(([k, v]) => k.startsWith(`${clienteId}|`) && v.botActivo === false).length;
    return `${ms.length ? Math.max(...ms.map(m => m.id)) : 0}-${pausados}`;
  },
});

// Contadores del menú (el resumen de Inicio sigue sin stub: esa página no se prueba acá).
stub('src/services/inicioService.js', {
  PERIODOS: [7, 30],
  async contadores(clienteId) {
    return {
      chats: [...chatsMeta.entries()].filter(([k, v]) => k.startsWith(`${clienteId}|`) && v.botActivo === false).length,
      escalamientos: escalamientos.filter(e => e.clienteId === clienteId && e.estado !== 'resuelto').length,
      formularios: flowRespuestas.filter(r => r.clienteId === clienteId && !r.atendidaEn && !r.escalamientoId).length,
      pedidos: pedidos.filter(p => p.clienteId === clienteId && p.estado === 'pendiente').length,
      revision: clienteId === 1 ? 1 : 0,
      revisionChats: clienteId === 1 ? [{ userId: '59891000111', nombre: 'Natalia', motivo: 'La clienta pregunta si alguien del equipo la va a ayudar; ya había pedido que la contactaran' }] : [],
    };
  },
  // Resumen de Inicio con datos fijos (ventas del bot = links pagados).
  async resumen(clienteId, { dias, desde, hasta } = {}) {
    const rango = desde && hasta ? { desde, hasta } : null;
    dias = rango ? Math.round((new Date(hasta) - new Date(desde)) / 86400000) + 1 : (dias === 30 ? 30 : 7);
    const hoy = rango ? new Date(`${hasta}T12:00:00Z`) : new Date();
    const serie = Array.from({ length: dias }, (_, i) => {
      const d = new Date(hoy); d.setUTCDate(d.getUTCDate() - (dias - 1 - i));
      return { dia: d.toISOString().slice(0, 10), chats: 3 + (i % 4), respuestas: 10 + i, ventas: i % 3 === 0 ? 1 : 0, vendido: i % 3 === 0 ? 51.38 : 0, nuevos: i % 2, consultas: 2 };
    });
    const ahora = new Date().toISOString();
    return {
      dias, rango, periodos: [7, 30], hoy: { chats: 3, respuestasBot: 12 }, desde: '2026-01-01',
      conVentas: clienteId === 1, moneda: 'USD', intenciones: { cantidad: 1, monto: 22.25 },
      sinPagar: { cantidad: 2, monto: 71.15, previo: 40 },
      embudo: { chats: 25, conLink: 6, compraron: 4, pagaron: 3, tasaLink: 6 / 25, tasaCompra: 3 / 6, tasaTotal: 3 / 25, previo: { chats: 20, conLink: 3, pagaron: 1, tasaTotal: 1 / 20 } },
      kpis: { chats: { valor: 25, previo: 20 }, respuestasBot: { valor: 120, previo: 90 }, ventas: { valor: 3, previo: 1 },
              vendido: { valor: 154.13, previo: 51.38 }, consultas: { valor: 14, previo: 10 }, nuevos: { valor: 6, previo: 4 } },
      velocidad: { segundos: 8, muestras: 40 }, serie,
      calor: Array.from({ length: 7 }, () => Array(24).fill(1)),
      atencion: {
        reclamos: { total: 0, items: [] },
        porCobrar: { total: 1, items: [{ id: 3, userId: '59899111222', nombre: null, numero: '+598 99 111 222', monto: 4915, orden: '#1041', fecha: ahora }] },
        sinResponder: { total: 2, items: [{ userId: '59899333444', nombre: 'Martín', numero: '+598 99 333 444', mensaje: '¿Tienen envío a Salto?', minutosRestantes: 95 }, { userId: '59891000111', nombre: 'Lucía', numero: '+598 91 000 111', mensaje: 'Quiero cambiar el color', minutosRestantes: 600 }] },
      },
      actividad: [
        { tipo: 'venta', id: '4', userId: '59894422029', nombre: 'Ana', detalle: 'pagado', monto: 2055, articulo: '#1042', fecha: ahora },
        { tipo: 'link', id: '2', userId: '59899333444', nombre: 'Martín', detalle: 'enviado', monto: 890, fecha: ahora },
        // Reclamo largo y consultas repetidas: para probar el motivo en 2 líneas y el "preguntó 2 veces".
        { tipo: 'reclamo', id: '7', userId: '59891222333', nombre: 'Andreas', detalle: 'Cliente pregunta por su pedido #1509 (aún no llegó y no tuvo respuesta a su email). Informa un pago por Mercado Pago el 24/11 que quiere verificar. El número de pedido no está vinculado a este WhatsApp.', fecha: ahora },
        { tipo: 'consulta', id: '11', userId: '59893444555', nombre: 'Matias Garcia', articulo: 'Estaca Solar Premium x4 - 8 LEDs cálidas', detalle: 'estacas', sinStock: false, fecha: ahora },
        { tipo: 'consulta', id: '10', userId: '59893444555', nombre: 'Matias Garcia', articulo: 'Estaca Solar Premium x4 - 8 LEDs cálidas', detalle: 'estacas', sinStock: false, fecha: ahora },
        { tipo: 'contacto', userId: '59893444555', nombre: 'Matias Garcia', fecha: ahora },
      ],
      ultimoMensaje: { userId: '59894422029', nombre: 'Ana', numero: '+598 94 422 029', fecha: new Date(Date.now() - 3 * 60000).toISOString() },
      arranque: clienteId === 2 ? { contexto: true, articulos: 0, telefonoAlertas: false, aprendizajes: 0, shopify: false, primerMensaje: true } : null,
      masBuscado: { total: 9, productos: 3, items: [{ motivo: 'sinStock', articuloId: 1, texto: 'Farol colgante vintage', veces: 5, personas: 4, ultima: ahora, stockActual: 0 }, { motivo: 'noEsta', articuloId: null, texto: 'lámpara de pie', veces: 3, personas: 3, ultima: ahora, stockActual: null }] },
    };
  },
});

// Dashboard: sin syncs reales (index.js arranca la copia horaria de órdenes).
stub('src/services/dashboardService.js', {
  async datos(clienteId, rango) { return require('./dash-stub.js').datos(clienteId, rango); },
  // 40 órdenes para probar la tabla del detalle (scroll, encabezado y Total fijos).
  async detalle(clienteId, { fuente }) {
    if (fuente !== 'ordenes') return { movimientos: [], total: 0 };
    const movimientos = Array.from({ length: 40 }, (_, i) => ({
      id: String(1640 - i), nombre: `#${1640 - i}`, productos: `${1 + (i % 3)} × Estaca Solar Premium x4`, fecha: `2026-11-${String(30 - (i % 6)).padStart(2, '0')}`, hora: '10:15',
      estado: i % 13 === 5 ? 'cancelada' : 'ok', cuenta: i % 13 !== 5, canal: i % 4 === 0 ? 'whatsapp' : 'web', unidades: 1 + (i % 3),
      reembolsado: 0, descuentos: i % 2 ? 9.63 : 0, total: 58.28 * (1 + (i % 3)), ventas: 58.28 * (1 + (i % 3)), costo: 14.66 * (1 + (i % 3)), sinCosto: false,
    }));
    return { movimientos, total: movimientos.length };
  },
  async avisosConexiones(clienteId) { return clienteId === 1 ? [{ id: 'mp', tipo: 'error', icono: 'wallet', titulo: 'Mercado Pago se desconectó', texto: 'El token venció. Volvé a conectar la cuenta.', accion: { tipo: 'boton', texto: 'Reconectar', modal: 'mp' } }] : []; },
  async actualizar() {}, async guardarConfig() {}, programarSync() {}, async sincronizarOrdenes() { return 0; },
  iniciarSyncPeriodica() {}, async sincronizarMeta() {}, async sincronizarMp() {},
  diasEntre: (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000),
});
// Pedidos Shopify (cliente 1): copia de órdenes de la tienda; la #1042 vino de un link del bot.
const ordenesShopify = [
  { id: '9001', nombre: '#1042', total: 2055, reembolsado: 0, unidades: 1, estado: 'pagado', estadoPago: 'PAID', estadoEnvio: 'FULFILLED', canal: 'web', moneda: 'UYU', linkId: 4, userId: '59894422029', linkEstado: 'pagado', contactoNombre: 'Ana', fecha: '27/11/2026, 16:53', items: [{ nombre: 'Estaca Solar Premium x4 - 8 LEDs cálidas', cantidad: 1, total: 1970 }] },
  { id: '9000', nombre: '#1041', total: 4915, reembolsado: 0, unidades: 3, estado: 'pendiente', estadoPago: 'PENDING', estadoEnvio: 'UNFULFILLED', canal: 'web', moneda: 'UYU', linkId: 3, userId: '59899111222', linkEstado: 'comprado', contactoNombre: null, fecha: '26/11/2026, 11:20', items: [{ nombre: 'Estaca Solar Premium x4 - 8 LEDs cálidas', cantidad: 2, total: 3940 }, { nombre: 'Guirnalda LED 10 m', cantidad: 1, total: 890 }] },
  { id: '8998', nombre: '#1038', total: 3200, reembolsado: 0, unidades: 2, estado: 'pagado', estadoPago: 'PAID', estadoEnvio: 'UNFULFILLED', canal: 'pos', moneda: 'UYU', linkId: null, userId: null, linkEstado: null, contactoNombre: null, fecha: '19/11/2026, 10:05', items: [{ nombre: 'Guirnalda LED 10 m', cantidad: 2, total: 1780 }] },
  { id: '8997', nombre: '#1037', total: 1970, reembolsado: 1970, unidades: 1, estado: 'cancelado', estadoPago: 'REFUNDED', estadoEnvio: 'UNFULFILLED', canal: 'web', moneda: 'UYU', linkId: null, userId: null, linkEstado: null, contactoNombre: null, fecha: '18/11/2026, 18:40', items: [{ nombre: 'Estaca Solar Premium x4 - 8 LEDs cálidas', cantidad: 1, total: 1970 }] },
];
stub('src/services/pedidoShopifyService.js', {
  async listar(clienteId, { page = 1, estado = null, buscar = null } = {}) {
    const todos = clienteId === 1 ? ordenesShopify : [];
    const rows = todos.filter(o => (!estado || (estado === 'bot' ? o.linkId : o.estado === estado))
      && (!buscar || o.nombre.includes(buscar) || o.items.some(i => i.nombre.toLowerCase().includes(buscar.toLowerCase()))));
    const vivos = todos.filter(o => o.estado !== 'cancelado');
    return {
      resumen: {
        pedidos: todos.length, pagados: todos.filter(o => o.estado === 'pagado').length, pendientes: todos.filter(o => o.estado === 'pendiente').length,
        cancelados: todos.filter(o => o.estado === 'cancelado').length, delBot: todos.filter(o => o.linkId).length,
        facturado: vivos.reduce((s, o) => s + o.total - o.reembolsado, 0), unidades: vivos.reduce((s, o) => s + o.unidades, 0),
        facturadoBot: vivos.filter(o => o.linkEstado === 'pagado').reduce((s, o) => s + o.total, 0), moneda: 'UYU', filtrados: rows.length,
      },
      rows: structuredClone(rows), page, pageSize: 25, total: rows.length, totalPages: 1,
      sync: clienteId === 1 ? { ultimaSync: new Date(Date.now() - 20 * 60000).toISOString(), error: null, primeraFecha: '2025-11-29' } : null,
    };
  },
});

// Alta de Clientes: sin esto se llamaba a la API real de Meta con el token del .env.
// WhatsApp (Embedded Signup + plantillas) en memoria: plantillasMeta[wabaId] = [...]
class ErrorMetaFake extends Error { constructor(m, o = {}) { super(m); Object.assign(this, { codigo: null, subcodigo: null, status: 400 }, o); } }
const plantillasMeta = {};
const flowsMeta = {}; // wabaId -> [{ id, nombre, estado, categorias, errores, json }]
let flowSeq = 0;
let ultimoFlowJson = null;
stub('src/services/metaService.js', {
  ErrorMeta: ErrorMetaFake,
  async suscribirClientePorTelefono(telefono) {
    if (String(telefono).replace(/\D/g, '').startsWith('000')) throw new Error('No encontramos ninguna Cuenta de WhatsApp Business con ese teléfono (fake).');
    return 'waba-fake';
  },
  signupConfigurado: () => true,
  envioConfigurado: () => true,
  async canjearCodigoSignup(code) { if (code === 'codigo-malo') throw new ErrorMetaFake('Invalid code'); return 'TOKEN-' + code; },
  async datosNumero(id) { return { display_phone_number: '+54 9 11 5555-0000', verified_name: 'Tienda Fake', quality_rating: 'GREEN' }; },
  async suscribirWaba() {},
  async registrarNumero(id) { if (String(id).startsWith('999')) throw new ErrorMetaFake('Two step verification PIN mismatch'); },
  async listarPlantillas(waba) { return (plantillasMeta[waba] || []).map(p => ({ ...p })); },
  async crearPlantilla(waba, d) {
    plantillasMeta[waba] = plantillasMeta[waba] || [];
    if (plantillasMeta[waba].some(p => p.nombre === d.nombre)) throw new ErrorMetaFake('Template already exists', { subcodigo: 2388024 });
    plantillasMeta[waba].push({ id: String(Date.now()), nombre: d.nombre, estado: d.nombre.startsWith('rechazar') ? 'REJECTED' : 'PENDING', idioma: d.idioma, categoria: d.categoria,
      motivo: d.nombre.startsWith('rechazar') ? 'TAG_CONTENT_MISMATCH' : null, encabezado: d.encabezado, cuerpo: d.cuerpo, ejemplos: d.ejemplos || [], pie: d.pie, botones: (d.botones || []).map(b => ({ tipo: b.tipo, texto: b.texto, url: b.url || null, flowId: b.flowId || null })) });
    return { id: '1', estado: 'PENDING', categoria: d.categoria };
  },
  async borrarPlantilla(waba, nombre) { plantillasMeta[waba] = (plantillasMeta[waba] || []).filter(p => p.nombre !== nombre); },
  async estadoPlantilla(waba, nombre) { const p = (plantillasMeta[waba] || []).find(x => x.nombre === nombre); return p ? { nombre, estado: p.estado, idioma: p.idioma } : null; },
  tokenDeWaba: async () => 'TOKEN',
  olvidarToken() {},
  // Flows: un nombre que empieza con "errores" vuelve con errores de validación de Meta.
  async listarFlows(waba) { return (flowsMeta[waba] || []).map(x => ({ id: x.id, nombre: x.nombre, estado: x.estado, categorias: x.categorias, errores: [...x.errores] })); },
  async crearFlow(waba, { nombre, categorias, flowJson }) {
    flowsMeta[waba] = flowsMeta[waba] || [];
    if (flowsMeta[waba].some(x => x.nombre === nombre)) throw new ErrorMetaFake('Flow name already exists');
    const errores = nombre.toLowerCase().startsWith('errores') ? ['Invalid component (fake)'] : [];
    const id = String(700000 + (++flowSeq));
    flowsMeta[waba].push({ id, nombre, categorias, estado: 'DRAFT', errores, json: flowJson });
    ultimoFlowJson = flowJson;
    return { id, errores };
  },
  async actualizarFlow(waba, id, { nombre, categorias, flowJson }) {
    const x = (flowsMeta[waba] || []).find(y => y.id === id);
    Object.assign(x, { nombre, categorias, json: flowJson, errores: nombre.toLowerCase().startsWith('errores') ? ['Invalid component (fake)'] : [] });
    ultimoFlowJson = flowJson;
    return { errores: [...x.errores] };
  },
  async publicarFlow(waba, id) { flowsMeta[waba].find(y => y.id === id).estado = 'PUBLISHED'; },
  async darDeBajaFlow(waba, id) { flowsMeta[waba].find(y => y.id === id).estado = 'DEPRECATED'; },
  async borrarFlow(waba, id) {
    const x = flowsMeta[waba].find(y => y.id === id);
    if (x.estado !== 'DRAFT') throw new ErrorMetaFake('Only draft flows can be deleted');
    flowsMeta[waba] = flowsMeta[waba].filter(y => y.id !== id);
  },
  async vistaPreviaFlow(waba, id) { return `http://localhost:3198/preview?flow=${id}`; },
  async limiteDiario() { return { valor: 250, tier: 'TIER_250' }; },
});



// Azure Blob falso: los "links SAS" son /__blob/<ruta> del mismo portal (ver el
// parche de http.Server al final), con el Content-Type y Content-Disposition del link.
stub('src/services/blobService.js', {
  configurado: () => true,
  origen: () => null,
  linkSas(ruta, { tipo = '', disposicion = '' } = {}) {
    const q = new URLSearchParams();
    if (tipo) q.set('rsct', tipo);
    if (disposicion) q.set('rscd', disposicion);
    return `/__blob/${ruta}?${q}`;
  },
  rutaNueva: (clienteId, mime) => `c${clienteId}/${Date.now()}-${crypto.randomUUID()}.${(mime.split('/')[1] || 'bin').replace(/[^a-z0-9]/g, '')}`,
  async subir(ruta, datos, mime) { blobs.set(ruta, { datos, mime }); },
  async borrar(ruta) { blobs.delete(ruta); },
});

stub('src/services/botService.js', {
  envioHabilitado: () => true,
  async enviarMensaje({ clienteId, userId, texto, enviadoPor }) { addMsg(clienteId, userId, 'assistant', texto, enviadoPor); return { ok: true }; },
  // Archivos del chat: quedan en memoria como los guardaría el bot ("[Foto] epígrafe").
  // El portal ya lo subió al Blob falso (blobRuta).
  async enviarAdjunto({ clienteId, userId, tipo, mime, nombre, tamanio, blobRuta, link, texto, notaVoz, enviadoPor }) {
    if (!blobs.has(blobRuta) || !link) return { ok: false, error: 'datos_invalidos', mensaje: 'No Se Pudo Enviar El Mensaje' };
    const etiqueta = tipo === 'audio' && notaVoz ? 'Nota de voz' : { imagen: 'Foto', video: 'Video', audio: 'Audio', documento: `Documento: ${nombre}` }[tipo];
    const conEpigrafe = texto && tipo !== 'audio';
    addAdjunto(clienteId, userId, 'assistant', { tipo, mime, nombre: nombre || null, notaVoz, tamanio, blobRuta }, conEpigrafe ? `[${etiqueta}] ${texto}` : `[${etiqueta}]`, enviadoPor);
    if (texto && tipo === 'audio') addMsg(clienteId, userId, 'assistant', texto, enviadoPor);
    return { ok: true };
  },
  async enviarEmail() { return { ok: true }; },
  // Campañas: un número que termina en 999 "no existe en WhatsApp".
  async enviarPlantilla({ clienteId, userId, texto, enviadoPor }) {
    if (String(userId).endsWith('999')) return { ok: false, error: 'plantilla_error', detalle: '(#131026) Message undeliverable' };
    addMsg(clienteId, userId, 'assistant', texto, enviadoPor);
    return { ok: true, waMessageId: 'wamid.' + Math.random().toString(36).slice(2) };
  },
  async enviarFormulario({ clienteId, userId, nombre, mensaje, enviadoPor }) { addMsg(clienteId, userId, 'assistant', `${mensaje}\n(Se envió el formulario «${nombre}» para completar)`, enviadoPor); return { ok: true }; },
  // Gmail propio: la contraseña "abcdabcdabcdabcd" anda, cualquier otra la rechaza Gmail.
  async probarEmail({ password }) { return password === 'abcdabcdabcdabcd' ? { ok: true } : { ok: false, error: 'email_auth' }; },
  async olvidarEmail() { return { ok: true }; },
});

// Mail de cada Cliente en memoria (emailConfigService real, con la DB de mentira de acá).
const emailConfigs = {};
stub('src/services/emailConfigService.js', (() => {
  const real = require(path.resolve(root, 'src/services/emailConfigService.js'));
  const bot = () => require(path.resolve(root, 'src/services/botService.js'));
  return {
    ...real,
    async estado(id) {
      const c = emailConfigs[id];
      return { modo: c?.modo || 'ryu', usuario: c?.modo === 'gmail' ? c.usuario : null, nombreRemitente: c?.nombreRemitente || null,
        verificadoEn: c?.verificadoEn || null, ultimoError: c?.ultimoError || null, ultimoErrorEn: null, enviadosHoy: c?.modo === 'gmail' ? 12 : null };
    },
    async conectarGmail(id, { usuario, password, nombreRemitente }) {
      const email = String(usuario || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new real.ErrorEmail('Revisá La Dirección De Gmail');
      const pass = real.normalizarPassword(password);
      if (!pass) throw new real.ErrorEmail('La Contraseña De Aplicación Son 16 Letras (Las Que Te Muestra Google)');
      const r = await bot().probarEmail({ usuario: email, password: pass });
      if (!r.ok) throw new real.ErrorEmail('Gmail No Aceptó La Cuenta O La Contraseña: Revisá Que Sea Una Contraseña De Aplicación');
      emailConfigs[id] = { modo: 'gmail', usuario: email, nombreRemitente: nombreRemitente || null, verificadoEn: new Date().toISOString() };
      return email;
    },
    async usarRyu(id, { nombreRemitente }) { emailConfigs[id] = { modo: 'ryu', nombreRemitente: String(nombreRemitente || '').trim() || null }; },
  };
})());

stub('src/services/escalamientoService.js', {
  ESTADOS: ['pendiente', 'en_proceso', 'resuelto'],
  async listarEscalamientos(clienteId, page) {
    const rows = escalamientos.filter(e => e.clienteId === clienteId).map(e => ({ ...e, fecha: fechaTxt(new Date()), contactoNombre: contactoNombre(clienteId, e.userId) }));
    return { ...pag(rows, page), pendientes: rows.filter(e => e.estado !== 'resuelto').length };
  },
  async actualizarEstado(id, clienteId, estado) {
    const e = escalamientos.find(x => x.id === Number(id) && x.clienteId === clienteId);
    if (!e) return 'no_existe';
    if (e.estado === 'resuelto') return 'final';
    e.estado = estado;
    return 'ok';
  },
});

stub('src/services/pedidoService.js', {
  ESTADOS_ELEGIBLES: ['pendiente', 'confirmado', 'entregado', 'cancelado', 'solucionado'],
  async listarPedidos(clienteId, page) {
    const rows = pedidos.filter(p => p.clienteId === clienteId).map(p => ({ ...p, fecha: fechaTxt(new Date()), contactoNombre: contactoNombre(clienteId, p.userId) }));
    return { ...pag(rows, page), totalMonto: rows.reduce((a, p) => a + p.total, 0), pendientes: rows.filter(p => p.estado === 'pendiente').length, reclamados: rows.filter(p => p.estado === 'reclamado').length };
  },
  async obtenerDetalle(id) { return [{ nombre: 'Remera Básica - M', cantidad: 1, precioUnitario: 1250, subtotal: 1250 }, { nombre: 'Gorra', cantidad: 1, precioUnitario: 1250, subtotal: 1250 }].slice(0, Number(id) % 2 ? 2 : 1); },
  async actualizarEstado(id, clienteId, estado) {
    const p = pedidos.find(x => x.id === Number(id) && x.clienteId === clienteId);
    if (!p) return 'no_existe';
    if (p.estado === 'reclamado') { if (estado !== 'solucionado') return 'solo_solucionado'; p.estado = estado; return 'ok'; }
    if (['entregado', 'cancelado', 'solucionado'].includes(p.estado)) return 'final';
    if (estado === 'solucionado') return 'invalido';
    p.estado = estado;
    return 'ok';
  },
  async actualizarNotas(id, clienteId, notas) { pedidos.find(x => x.id === Number(id)).notas = notas || null; },
});

stub('src/services/articuloService.js', {
  async listarArticulos(clienteId, { page = 1, q = '', estado = '' } = {}) {
    const todos = articulos.filter(a => a.clienteId === clienteId);
    const filtros = { activos: a => a.activo, inactivos: a => !a.activo, agotados: a => a.activo && a.usaStock && a.stock <= 0, sinFoto: a => a.activo && !a.imagenes?.length };
    const rows = todos
      .filter(a => !q || q.toLowerCase().split(/\s+/).every(p => [a.nombre, a.codigo, a.marca, a.etiquetas].join(' ').toLowerCase().includes(p)))
      .filter(filtros[estado] || (() => true))
      .map(a => ({ imagenes: [], opciones: [], ...a }));
    return { ...pag(rows, page), total: todos.length, filtrados: rows.length, activos: todos.filter(a => a.activo).length,
      agotados: todos.filter(filtros.agotados).length, conFoto: todos.filter(a => a.activo && a.imagenes?.length).length };
  },
  async obtenerDetalle(id, clienteId) { const a = articulos.find(x => x.id === Number(id) && x.clienteId === clienteId); return a ? { imagenes: [], opciones: [], shopifyDatos: null, ...a } : null; },
  async obtenerArticulo(id, clienteId) { return articulos.find(a => a.id === Number(id) && a.clienteId === clienteId) || null; },
  async tiendaOrigen(id, clienteId) { const a = articulos.find(x => x.id === Number(id) && x.clienteId === clienteId); return a?.origen === 'tiendanube' ? `77:${a.id}` : null; },
  async crearArticulo(clienteId, d) { articulos.push({ id: articulos.length + 1, clienteId, activo: true, origen: 'manual', stock: Number(d.cantidadInicial) || 0, ...d, precio: Number(d.precio) }); },
  async actualizarArticulo(id, clienteId, d) { Object.assign(articulos.find(a => a.id === Number(id)), d, { precio: Number(d.precio) }); },
  async actualizarStock(id, clienteId, c) { articulos.find(a => a.id === Number(id)).stock = Number(c); },
  async desactivarArticulo(id) { articulos.find(a => a.id === Number(id)).activo = false; },
  async activarArticulo(id) { articulos.find(a => a.id === Number(id)).activo = true; },
});

// Consultas: el servicio real contra la DB falsa (los procedures sin stub devuelven vacío).

const jobs = new Map();
stub('src/services/importService.js', {
  enCurso: () => null,
  async leerFilas(buf) { if (buf.length < 10) throw new Error('El archivo no es un Excel válido.'); return [1, 2, 3, 4, 5]; },
  crearJob(clienteId, filas) {
    const id = crypto.randomUUID(); const job = { clienteId, total: filas.length, procesado: 0, exitosos: 0, errores: 0, terminado: false }; jobs.set(id, job);
    const t = setInterval(() => { job.procesado++; if (job.procesado === 3) job.errores++; else job.exitosos++; if (job.procesado >= job.total) { job.terminado = true; clearInterval(t); } }, 300);
    return id;
  },
  obtenerEstado(id, clienteId) { const j = jobs.get(id); if (!j || j.clienteId !== clienteId) return null; return { total: j.total, procesado: j.procesado, terminado: j.terminado, exitosos: j.exitosos, erroresCount: j.errores, errorFatal: null }; },
  async generarExcelErrores() { return Buffer.from('fake-xlsx'); },
});

stub('src/services/shopifyClient.js', {
  async obtenerConexion(clienteId) { return clienteId === 1 ? conexion1 : null; },
  async obtenerConexionActiva(clienteId) { return clienteId === 1 && conexion1 && conexion1.estado !== 'desinstalada' ? conexion1 : null; },
  async obtenerConexionPorShop(shop) { return conexion1 && conexion1.shopDomain === shop ? conexion1 : null; },
  async eliminarConexion() { conexion1 = null; },
});
stub('src/services/shopifyAppService.js', {
  async obtenerAppDeCliente(clienteId) { return clienteId === 1 ? { id: 1, clienteId: 1, clientId: 'abcdef1234567890abcd', clientSecret: 'secret', secretIlegible: false } : null; },
  async obtenerApp() { return { id: 1, clienteId: 1, clientId: 'abcdef1234567890abcd', clientSecret: 'secret' }; },
  async guardarApp() {},
});
const realOAuth = { normalizarShop: s => { let v = String(s || '').trim().toLowerCase(); if (!v.includes('.')) v += '.myshopify.com'; return /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(v) ? v : null; } };
stub('src/services/shopifyOAuthService.js', {
  ...realOAuth,
  esShopValido: s => Boolean(realOAuth.normalizarShop(s)),
  crearState: () => 'state',
  leerState: () => null,
  urlAutorizacion: ({ shop }) => `https://${shop}/admin/oauth/authorize?fake=1`,
  async borrarWebhooks() {},
  async appQueFirmo() { return null; },
});
const syncJobs = new Map();
stub('src/services/shopifySyncService.js', {
  async resumen() { return { articulosShopify: 1, pedidosEnviados: 1, pedidosConError: 1, articulosManuales: 1 }; },
  crearJobSync(clienteId) {
    const id = crypto.randomUUID(); const j = { clienteId, total: 4, procesado: 0, terminado: false, creados: 1, actualizados: 3, desactivados: 0, erroresCount: 0, errores: [] }; syncJobs.set(id, j);
    const t = setInterval(() => { j.procesado++; if (j.procesado >= j.total) { j.terminado = true; clearInterval(t); } }, 250);
    return id;
  },
  obtenerEstadoSync(id, clienteId) { const j = syncJobs.get(id); return j && j.clienteId === clienteId ? j : null; },
  iniciarSyncPeriodica() {},
});
stub('src/services/shopifyOrderService.js', {
  async alCambiarEstado(id, clienteId, estado) {
    const p = pedidos.find(x => x.id === id);
    if (estado === 'confirmado') { p.shopifyOrderId = 'gid://shopify/Order/777'; p.shopifyOrderName = '#1002'; p.shopifyEstado = 'enviado'; return { enviado: true, orderName: '#1002' }; }
    if (estado === 'cancelado' && p.shopifyOrderId) { p.shopifyEstado = 'cancelado'; return { cancelado: true }; }
    return { omitido: true };
  },
  async enviarPedido(id) { const p = pedidos.find(x => x.id === id); return p.shopifyOrderId ? { omitido: true, yaEnviado: true } : { error: 'Sigue sin stock' }; },
});
// Links de compra (cliente 1, el de Shopify). Estados: enviado | comprado | pagado | cancelado.
let linkCompraActivo = true;
const linksCompra = [
  { id: 4, userId: '59894422029', contactoNombre: 'Ana', estado: 'pagado', fecha: '27/11/2026, 16:40', fechaCompra: '27/11/2026, 16:53', fechaPago: '27/11/2026, 16:54', url: 'https://tienda-test.myshopify.com/cart/111:1?attributes%5Bwhatsapp%5D=AAAAAAAAAAAAAAAA&ref=wa-AAAAAAAAAAAAAAAA', items: [{ articuloId: 1, nombre: 'Estaca Solar Premium x4 - 8 LEDs cálidas', cantidad: 1, precio: 1970 }], unidades: 1, total: 1970, totalCompra: 2055, moneda: 'UYU', shopifyOrderId: 'gid://shopify/Order/9001', shopifyOrderName: '#1042', shopifyPago: 'pagado', shopifyEnvio: 'despachado' },
  { id: 3, userId: '59899111222', contactoNombre: null, estado: 'comprado', fecha: '26/11/2026, 11:02', fechaCompra: '26/11/2026, 11:20', url: 'https://tienda-test.myshopify.com/cart/111:2,222:1?attributes%5Bwhatsapp%5D=BBBBBBBBBBBBBBBB&ref=wa-BBBBBBBBBBBBBBBB', items: [{ articuloId: 1, nombre: 'Estaca Solar Premium x4 - 8 LEDs cálidas', cantidad: 2, precio: 1970 }, { articuloId: 2, nombre: 'Guirnalda LED 10 m', cantidad: 1, precio: 890 }], unidades: 3, total: 4830, totalCompra: 4915, moneda: 'UYU', shopifyOrderId: 'gid://shopify/Order/9000', shopifyOrderName: '#1041', shopifyPago: 'pendiente', shopifyEnvio: 'sin_enviar' },
  { id: 2, userId: '59899333444', contactoNombre: 'Martín', estado: 'enviado', fecha: '25/11/2026, 20:15', url: 'https://tienda-test.myshopify.com/cart/222:1?attributes%5Bwhatsapp%5D=CCCCCCCCCCCCCCCC&ref=wa-CCCCCCCCCCCCCCCC', items: [{ articuloId: 2, nombre: 'Guirnalda LED 10 m', cantidad: 1, precio: 890 }], unidades: 1, total: 890 },
  { id: 1, userId: '59899555666', contactoNombre: null, estado: 'cancelado', fecha: '20/11/2026, 09:30', fechaCompra: '20/11/2026, 09:45', url: 'https://tienda-test.myshopify.com/cart/111:1?attributes%5Bwhatsapp%5D=DDDDDDDDDDDDDDDD&ref=wa-DDDDDDDDDDDDDDDD', items: [{ articuloId: 1, nombre: 'Estaca Solar Premium x4 - 8 LEDs cálidas', cantidad: 1, precio: 1970 }], unidades: 1, total: 1970, totalCompra: 2055, shopifyOrderId: 'gid://shopify/Order/8999', shopifyOrderName: '#1039', shopifyPago: 'reembolsado', shopifyEnvio: 'sin_enviar' },
];
const USD = n => (n == null ? n : Math.round((n / 40) * 100) / 100);
stub('src/services/linkCompraService.js', {
  async actualizarDesdeOrden() { return false; },
  tokenDeOrden: () => null,
  async listar(clienteId, { page = 1, estado = null } = {}) {
    const todos = clienteId === 1 ? linksCompra : [];
    const cuenta = e => todos.filter(l => l.estado === e).length;
    const rows = todos.filter(l => !['enviado', 'comprado', 'pagado', 'cancelado'].includes(estado) || l.estado === estado);
    const pagados = todos.filter(l => l.estado === 'pagado');
    return {
      resumen: {
        links: todos.length, personas: new Set(todos.map(l => l.userId)).size,
        comprados: cuenta('comprado') + cuenta('pagado'), pagados: cuenta('pagado'), cancelados: cuenta('cancelado'), sinComprar: cuenta('enviado'),
        montoLinks: USD(todos.reduce((s, l) => s + l.total, 0)),
        montoPagado: USD(pagados.reduce((s, l) => s + (l.totalCompra ?? l.total), 0)),
        montoPendiente: USD(todos.filter(l => l.estado === 'comprado').reduce((s, l) => s + (l.totalCompra ?? l.total), 0)),
        montoSinComprar: USD(todos.filter(l => l.estado === 'enviado').reduce((s, l) => s + l.total, 0)),
        clientesPagaron: new Set(pagados.map(l => l.userId)).size,
        filtrados: rows.length,
      },
      // En dólares, como el real (cotización de prueba: 40 UYU = 1 USD).
      moneda: 'USD', monedaOriginal: 'UYU',
      rows: rows.map(l => ({ ...l, total: USD(l.total), totalCompra: USD(l.totalCompra), items: l.items.map(i => ({ ...i, precio: USD(i.precio) })), moneda: 'USD', monedaOriginal: 'UYU' })),
      page, pageSize: 20, total: rows.length, totalPages: 1,
    };
  },
  async leerConfig(clienteId) { return clienteId === 1 && conexion1 ? { activo: linkCompraActivo } : null; },
  // Reporte /ventas: pasa los montos por día a dólares (cotización de prueba 40).
  async enDolares(clienteId, resumen, rows) { for (const r of rows) r.total = USD(r.total); return { moneda: 'USD', monedaOriginal: 'UYU' }; },
  async guardarConfig(clienteId, activo) { if (clienteId !== 1 || !conexion1) return false; linkCompraActivo = activo; return true; },
});
stub('src/services/shopifyWebhookService.js', { handler: (req, res) => res.sendStatus(200), verificarFirma: () => true });

// Carritos abandonados y Envíos (cliente 1, el de Shopify): procedures en memoria para
// carritoService y seguimientoService reales (listado + resumen; lo usa el reporte /ventas).
{
  const ar = h => new Date(Date.now() - 3 * 3600e3 - h * 3600e3);
  const carritosFalsos = [
    { id: 31, checkoutId: 'c31', contactoNombre: 'Lucía', email: 'lucia@mail.com', estado: 'recuperado', total: 3940, recuperadoTotal: 3940, moneda: 'UYU', creadoEn: ar(30), items: JSON.stringify([{ nombre: 'Estaca Solar Premium x4', cantidad: 2 }]), unidades: 2 },
    { id: 30, checkoutId: 'c30', contactoNombre: 'Pedro', email: 'pedro@mail.com', estado: 'enviado', total: 890, moneda: 'UYU', creadoEn: ar(40), items: JSON.stringify([{ nombre: 'Guirnalda LED 10 m', cantidad: 1 }]), unidades: 1 },
    { id: 29, checkoutId: 'c29', contactoNombre: null, email: null, telefono: null, estado: 'sin_contacto', total: 1970, moneda: 'UYU', creadoEn: ar(50), items: JSON.stringify([{ nombre: 'Estaca Solar Premium x4', cantidad: 1 }]), unidades: 1 },
    { id: 28, checkoutId: 'c28', contactoNombre: 'Sofía', email: 'sofi@mail.com', estado: 'pendiente', total: 2860, moneda: 'UYU', creadoEn: ar(5), items: JSON.stringify([{ nombre: 'Guirnalda LED 10 m', cantidad: 2 }, { nombre: 'Estaca Solar Premium x4', cantidad: 1 }]), unidades: 3 },
    { id: 27, checkoutId: 'c27', contactoNombre: 'Juan', email: 'juan@mail.com', estado: 'compro_solo', total: 890, moneda: 'UYU', creadoEn: ar(70), items: JSON.stringify([{ nombre: 'Guirnalda LED 10 m', cantidad: 1 }]), unidades: 1 },
  ];
  spFalsos['dbo.usp_Portal_CarritosConfigObtener'] = ({ clienteId }) => ({ recordset: clienteId === 1 && conexion1 ? [{
    conectado: 1, shopDomain: conexion1.shopDomain, nombreTienda: 'Tienda Test', activo: 1, email: 1, whatsapp: 1, horasEspera: 23,
    plantilla: 'carrito_abandonado', idioma: 'es_AR', scopes: 'read_customers', ultimaSync: ar(0), ultimaRevision: ar(0), ultimoError: null,
  }] : [] });
  spFalsos['dbo.usp_Portal_CarritosListar'] = ({ clienteId }) => {
    const t = clienteId === 1 ? carritosFalsos : [];
    const n = e => t.filter(c => [].concat(e).includes(c.estado)).length;
    const abandonados = t.filter(c => c.estado !== 'compro_solo');
    const resumen = {
      abandonados: abandonados.length, enviados: n(['enviado', 'recuperado']), recuperados: n('recuperado'), sinComprar: n('enviado'),
      pendientes: n('pendiente'), noEnviados: n(['sin_contacto', 'vencido', 'error']), compraronSolos: n('compro_solo'), porEmail: 2, porWhatsapp: 1,
      montoRecuperado: t.filter(c => c.estado === 'recuperado').reduce((s, c) => s + c.recuperadoTotal, 0),
      montoAbandonado: abandonados.reduce((s, c) => s + c.total, 0), filtrados: t.length,
    };
    return { recordset: [resumen], recordsets: [[resumen], t] };
  };
  const enviosFalsos = [
    { id: 11, linkCompraId: 4, orderName: '#1042', userId: '59894422029', contactoNombre: 'Ana', estado: 'en_camino', empresa: 'Marco Postal', guia: 'MP123456', ultimoEvento: 'Salió a reparto', fechaPago: ar(48), items: '[]', total: 2055 },
    { id: 10, linkCompraId: 5, orderName: '#1035', userId: '59899111222', contactoNombre: 'Carla', estado: 'preparando', fechaPago: ar(20), items: '[]', total: 1970 },
    { id: 9, linkCompraId: 6, orderName: '#1030', userId: '59899333444', contactoNombre: 'Martín', estado: 'entregado', empresa: 'Marco Postal', guia: 'MP998877', fechaPago: ar(200), items: '[]', total: 890 },
    { id: 8, linkCompraId: 7, orderName: '#1028', userId: '59899555666', contactoNombre: null, nombreChat: 'Rosa', estado: 'problema', empresa: 'Marco Postal', guia: 'MP554433', ultimoEvento: 'Domicilio cerrado', fechaPago: ar(240), items: '[]', total: 1970 },
  ];
  // Moneda de la tienda y cotizaciones (dolaresService, reporte /ventas en USD): la
  // tienda del Cliente 1 vende en UYU (40 por dólar) y Mercado Libre en ARS (1000 por dólar).
  spFalsos['dbo.usp_Portal_MonedaTiendaObtener'] = ({ clienteId }) => ({ recordset: clienteId === 1 ? [{ monedaTienda: 'UYU', monedaLinks: 'UYU', cotizacionUsd: null }] : [] });
  spFalsos['dbo.usp_Portal_CotizacionesObtener'] = ({ monedas, desde, hasta }) => {
    const valores = { UYU: 40, ARS: 1000 };
    const filas = [];
    const iso = v => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
    for (const m of JSON.parse(monedas || '[]')) {
      if (!valores[m]) continue;
      for (let d = new Date(`${iso(desde)}T00:00:00Z`); d.toISOString().slice(0, 10) <= iso(hasta); d.setUTCDate(d.getUTCDate() + 1)) {
        filas.push({ moneda: m, fecha: new Date(d), valor: valores[m] });
      }
    }
    return { recordset: filas };
  };
  // Series por día del reporte /ventas (cliente 1): bot, carritos, Shopify y Mercado Libre.
  spFalsos['dbo.usp_Portal_VentasSerie'] = ({ clienteId, desde, hasta }) => {
    if (clienteId !== 1) return { recordset: [], recordsets: [[], [], [], []] };
    const iso = v => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
    const dias = [];
    for (let d = new Date(`${iso(desde)}T00:00:00Z`); d.toISOString().slice(0, 10) <= iso(hasta); d.setUTCDate(d.getUTCDate() + 1)) dias.push(d.toISOString().slice(0, 10));
    const r = (dia, k, max) => { let h = 7 * k; for (const c of dia) h = (h * 31 + c.charCodeAt(0)) % 9973; return h % (max + 1); };
    const bot = [], carr = [], shop = [], tnd = [];
    for (const dia of dias) {
      const pagados = r(dia, 1, 3), links = pagados + r(dia, 2, 4);
      if (links) bot.push({ dia, links, pagados, montoPagado: pagados * 1970 });
      const ab = r(dia, 3, 4), rec = Math.min(ab, r(dia, 4, 2));
      if (ab) carr.push({ dia, abandonados: ab, recuperados: rec, montoRecuperado: rec * 2860 });
      const ped = r(dia, 5, 6), sinBot = Math.max(0, ped - pagados);
      if (ped) shop.push({ dia, pedidos: ped, pedidosSinBot: sinBot, facturado: ped * 2450 });
      const ml = r(dia, 6, 3);
      if (ml) tnd.push({ dia, plataforma: 'mercadolibre', moneda: 'ARS', pedidos: ml, monto: ml * 18500 });
    }
    return { recordset: bot, recordsets: [bot, carr, shop, tnd] };
  };
  // Lo que suma el tablero de Ventas (cliente 1): productos, horarios, embudo y clientes del bot, por cobrar.
  spFalsos['dbo.usp_Portal_VentasExtras'] = ({ clienteId }) => {
    if (clienteId !== 1) return { recordset: [], recordsets: [[], [], [], [{}], [], [{}]] };
    const productos = [
      ['shopify', 'Estaca Solar Premium x4 - 12 LEDs cálidas', 'UYU', 181, 314313, 93, 22, 38200],
      ['shopify', 'Traje de baño con flotadores Coral Kids', 'UYU', 93, 205620, 75, 7, 15180],
      ['shopify', 'Estaca Solar Premium x4 - 8 LEDs cálidas', 'UYU', 111, 192666, 53, 2, 3546],
      ['shopify', 'Guirnaldas Solares Premium Mejoradas - 10M de largo', 'UYU', 72, 163250, 44, 14, 31500],
      ['mercadolibre', 'Guirnaldas Solares Premium Mejoradas - 10M de largo', 'ARS', 9, 189000, 9, 0, 0],
      ['shopify', 'Farol solar colgante vintage', 'UYU', 31, 58900, 27, 6, 11400],
      ['mercadolibre', 'Zapatilla Running 42', 'ARS', 4, 63998, 4, 0, 0],
      ['shopify', 'Estaca Solar Premium x4 12 LEDs - Luz cálida', 'UYU', 27, 53700, 12, 1, 2290],
      ['shopify', 'Kit tira LED 5 m con control', 'UYU', 15, 27750, 14, 0, 0],
      ['shopify', 'Estaca Solar Premium x4 - Luz cálida', 'UYU', 3, 5836, 2, 0, 0],
    ].map(([plataforma, nombre, moneda, unidades, monto, pedidos, unidadesBot, montoBot]) => ({ plataforma, nombre, moneda, unidades, monto, pedidos, unidadesBot, montoBot }));
    // Más pedidos de tarde-noche entre semana, y el bot vendiendo de noche y el finde.
    const horarios = [];
    const horariosBot = [];
    for (let dow = 0; dow < 7; dow++) {
      for (let hora = 0; hora < 24; hora++) {
        const base = hora < 7 ? 0.2 : hora < 11 ? 1 : hora < 17 ? 2 : hora < 23 ? 3.6 : 1;
        const n = Math.round(base * (dow === 3 ? 1.6 : dow >= 5 ? 1.25 : 1) * (1 + ((dow * 7 + hora * 13) % 5) / 6));
        if (n) horarios.push({ dow, hora, pedidos: n, pedidosBot: hora >= 20 || hora < 2 ? 1 : 0 });
        if ((hora >= 21 || hora < 1 || (dow >= 5 && hora > 10 && hora % 3 === 0)) && (dow + hora) % 2 === 0) horariosBot.push({ dow, hora, moneda: 'UYU', ventas: 1 + (hora % 2), monto: 2290 * (1 + (hora % 2)) });
        if (dow < 5 && hora === 11 && dow % 2) horariosBot.push({ dow, hora, moneda: 'UYU', ventas: 1, monto: 1970 });
      }
    }
    const embudo = { chats: 198, chatsPrevio: 171, conCarrito: 41, compraron: 23, pagaron: 19, pagaronPrevio: 14, volvieron: 4, minutosLinkPago: 6, minutosChatPago: 47 };
    const clientes = [
      ['59898332067', 'Sylvia Zorrilla', 3, 13500, 2],
      ['59899164760', 'José Albano', 2, 8280, 1],
      ['59897505146', 'Ro Blanco', 1, 4140, 0],
      ['59898175315', 'María Inés Romero', 1, 3546, 0],
      ['59899048313', null, 1, 2631.89, 0],
      ['59899699128', 'Enrique Garcia', 1, 2630, 0],
      ['59894422029', 'Ana', 1, 2055, 3],
    ].map(([userId, nombre, compras, monto, comprasAntes], i) => ({ userId, nombre, compras, monto, moneda: 'UYU', ultima: `2026-12-0${(i % 4) + 1}`, comprasAntes }));
    const porCobrar = { pedidosPendientes: 2, montoPedidosPendientes: 11887.5, carritosSinRecuperar: 3, montoCarritosSinRecuperar: 5720 };
    return { recordset: productos, recordsets: [productos, horarios, horariosBot, [embudo], clientes, [porCobrar]] };
  };
  spFalsos['dbo.usp_Portal_SeguimientoConfigObtener'] = ({ clienteId }) => ({ recordset: clienteId === 1 && conexion1 ? [{
    clienteId: 1, conectado: 1, shopDomain: conexion1.shopDomain, nombreTienda: 'Tienda Test', activo: 1, whatsapp: 1, email: 1,
    plantillaCompra: 'compra_confirmada', plantillaNovedad: 'novedad_envio', idioma: 'es_AR', activadoEn: ar(500), ultimaRevision: ar(1), ultimoError: null,
  }] : [] });
  spFalsos['dbo.usp_Portal_SeguimientosListar'] = ({ clienteId }) => {
    const t = clienteId === 1 ? enviosFalsos : [];
    const n = e => t.filter(s => [].concat(e).includes(s.estado)).length;
    const resumen = { total: t.length, preparando: n(['confirmado', 'preparando']), enCamino: n(['despachado', 'en_camino']), entregados: n('entregado'), problemas: n('problema'), cancelados: n('cancelado'), filtrados: t.length };
    return { recordset: [resumen], recordsets: [[resumen], t] };
  };
}

// ── Control para las pruebas: simular un mensaje entrante ────────────────────
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/inject') {
    const cliente = Number(u.searchParams.get('cliente') || 1);
    addMsg(cliente, u.searchParams.get('user'), 'user', u.searchParams.get('texto'));
    require(path.resolve(root, 'src/services/eventosService')).emitir(cliente, 'mensaje', { userId: u.searchParams.get('user') });
    return res.end('ok');
  }
  if (u.pathname === '/ultimo-link') return res.end(ultimoLink || '');
  // Simula que alguien completó un formulario: /inject-formulario?cliente=1&user=...&flow=...&json={...}
  if (u.pathname === '/inject-formulario') {
    const cliente = Number(u.searchParams.get('cliente') || 1);
    const r = { id: flowRespuestas.length + 1, clienteId: cliente, flowId: u.searchParams.get('flow') || null, userId: u.searchParams.get('user'), respuesta: u.searchParams.get('json'), fecha: isoAr() };
    flowRespuestas.push(r);
    // Como el bot: si el formulario abre reclamos, cada respuesta abre uno enlazado.
    let def = null;
    try { def = JSON.parse(flowsDb.get(r.flowId)?.definicion || 'null'); } catch { /* sin definición */ }
    const ev = require(path.resolve(root, 'src/services/eventosService'));
    if (def?.reclamo === true) {
      const id = Math.max(0, ...escalamientos.map(e => e.id)) + 1;
      escalamientos.push({ id, clienteId: cliente, userId: r.userId, motivo: `Formulario «${def.nombre}»`, estado: 'pendiente' });
      r.escalamientoId = id;
      ev.emitir(cliente, 'escalamiento', { userId: r.userId });
    }
    ev.emitir(cliente, 'formulario', { userId: u.searchParams.get('user') });
    return res.end('ok');
  }
  if (u.pathname === '/ultimo-flow-json') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(ultimoFlowJson)); }
  if (u.pathname === '/preview') return res.end('vista previa ' + u.searchParams.get('flow'));
  res.statusCode = 404; res.end();
}).listen(3198);

process.chdir(root);
// whatsappService real (validación, plantillas del sistema) con la conexión en memoria.
// Cliente 1 arranca conectado (como los viejos, por Ryu); el 2 sin WhatsApp.
const conexionesWa = { 1: { wabaId: '100100', phoneNumberId: '200100', telefono: '5491111111111', nombreVerificado: null, propia: false, estado: 'conectado' } };
plantillasMeta['100100'] = [];
{
  const wa = require(path.resolve(root, 'src/services/whatsappService.js'));
  const meta = require(path.resolve(root, 'src/services/metaService.js'));
  wa.leer = async id => conexionesWa[id] || null;
  wa.estado = async id => {
    const c = conexionesWa[id];
    return { configurado: true, appId: '123', configId: '456', apiVersion: 'v25.0', faltaClave: false,
      conexion: c ? { ...c, calidad: 'GREEN', ultimoError: c.ultimoError || null, coexistencia: Boolean(c.coexistencia), conectadoEn: c.propia ? new Date().toISOString() : null } : null };
  };
  wa.conectar = async (id, { code, wabaId, phoneNumberId, coexistencia }, { cliente, baseUrl }) => {
    if (typeof code !== 'string' || code.length < 10) throw new wa.ErrorConexion('Meta No Devolvió El Permiso: Probá De Nuevo');
    if (!/^\d{5,30}$/.test(String(wabaId)) || !/^\d{5,30}$/.test(String(phoneNumberId))) throw new wa.ErrorConexion('Faltan Los Datos De Tu Número: Elegí Un Número En La Ventana De Meta');
    if (Object.entries(conexionesWa).some(([cid, c]) => Number(cid) !== Number(id) && c.phoneNumberId === String(phoneNumberId))) throw new wa.ErrorConexion('Ese Número Ya Está Conectado A Otro Negocio');
    await meta.canjearCodigoSignup(code).catch(() => { throw new wa.ErrorConexion('Meta Rechazó La Conexión (El Permiso Vence En 30 Segundos): Probá De Nuevo'); });
    let estado = 'conectado'; let ultimoError = null;
    if (!coexistencia) await meta.registrarNumero(phoneNumberId).catch((e) => { estado = 'pendiente'; ultimoError = e.message; });
    conexionesWa[id] = { wabaId: String(wabaId), phoneNumberId: String(phoneNumberId), telefono: '5491155550000', nombreVerificado: 'Tienda Fake', propia: true, estado, ultimoError, coexistencia: Boolean(coexistencia) };
    await wa.crearPlantillasSistema(id, { cliente, baseUrl, wabaId: String(wabaId) });
    return { estado, telefono: '5491155550000', ultimoError };
  };
  wa.crearPlantillasSistema = async (id, { cliente, baseUrl, wabaId }) => {
    const waba = wabaId || conexionesWa[id]?.wabaId;
    if (!waba) throw new wa.ErrorConexion('Primero Conectá Tu WhatsApp');
    const existentes = new Set((await meta.listarPlantillas(waba)).map(t => t.nombre));
    const creadas = [];
    for (const p of wa.plantillasSistema(cliente, baseUrl)) {
      if (existentes.has(p.nombre)) continue;
      await meta.crearPlantilla(waba, { nombre: p.nombre, idioma: wa.IDIOMA, categoria: p.categoria, cuerpo: p.cuerpo, ejemplos: p.ejemplos });
      creadas.push(p.nombre);
    }
    return { creadas, fallidas: [] };
  };
}

// ── Tiendanube / Mercado Libre en memoria ──
// Cliente 1 con Mercado Libre conectado (2 ventas, 1 pregunta sin responder).
{
  const { cifrar } = require(path.resolve(root, 'src/services/cryptoService.js'));
  const tconex = new Map(); // `${clienteId}:${plataforma}` -> fila
  const tpedidos = [];
  const preguntas = new Map();
  const hace = h => new Date(Date.now() - 3 * 3600e3 - h * 3600e3);
  tconex.set('1:mercadolibre', { clienteId: 1, plataforma: 'mercadolibre', cuentaId: '4242', nombre: 'TIENDAFAKE', url: 'https://perfil.mercadolibre.com.ar/TIENDAFAKE',
    moneda: null, accessTokenEnc: cifrar('at'), refreshTokenEnc: cifrar('rt'), tokenExpira: new Date(Date.now() + 5 * 3600e3), estado: 'activa', catalogo: false, ultimaSync: hace(2), cursorPedidos: null, ultimoError: null, fechaAlta: hace(48) });
  tpedidos.push(
    { id: 1, clienteId: 1, plataforma: 'mercadolibre', pedidoId: '2001', numero: '2001', estado: 'pagado', estadoPago: 'paid', estadoEnvio: 'ready_to_ship', total: 15999.5, moneda: 'ARS', comprador: 'Juan Pérez (JUANP)', telefono: null, email: null, items: JSON.stringify([{ nombre: 'Zapatilla Running 42', cantidad: 1, precio: 15999.5 }]), fecha: hace(3) },
    { id: 2, clienteId: 1, plataforma: 'mercadolibre', pedidoId: '2002', numero: '2002', estado: 'cancelado', estadoPago: 'cancelled', estadoEnvio: null, total: 300, moneda: 'ARS', comprador: 'COMPRA22', telefono: null, email: null, items: JSON.stringify([{ nombre: 'Media', cantidad: 2, precio: 150 }]), fecha: hace(30) },
  );
  preguntas.set(501, { id: 501, clienteId: 1, itemId: 'MLA1', itemTitulo: 'Zapatilla Running', itemUrl: 'https://articulo.mercadolibre.com.ar/MLA-1', texto: '¿Tenés talle 43?', estado: 'UNANSWERED', respuesta: null, respondidaPor: null, fecha: hace(1), respondidaEn: null });
  preguntas.set(502, { id: 502, clienteId: 1, itemId: 'MLA2', itemTitulo: 'Media deportiva', itemUrl: null, texto: '¿Hacen envíos a Córdoba?', estado: 'ANSWERED', respuesta: 'Sí, a todo el país.', respondidaPor: 'admin@test.com', fecha: hace(20), respondidaEn: hace(19) });
  const filas = c => [...tconex.values()].filter(x => x.clienteId === c);
  spFalsos['dbo.usp_Portal_TiendaConexionesListar'] = ({ clienteId }) => ({ recordset: filas(clienteId) });
  spFalsos['dbo.usp_Portal_TiendaConexionesPorPlataforma'] = ({ plataforma }) => ({ recordset: [...tconex.values()].filter(x => x.plataforma === plataforma) });
  spFalsos['dbo.usp_Portal_TiendaConexionMarcar'] = ({ clienteId, plataforma, campo, estado, ultimoError, catalogo }) => {
    const x = tconex.get(`${clienteId}:${plataforma}`);
    if (x && campo === 'estado') Object.assign(x, { estado, ultimoError });
    if (x && campo === 'catalogo') x.catalogo = catalogo;
    if (x && campo === 'sync') Object.assign(x, { ultimaSync: hace(0), ultimoError: null });
    return vacio();
  };
  spFalsos['dbo.usp_Portal_TiendaConexionBorrar'] = ({ clienteId, plataforma }) => { tconex.delete(`${clienteId}:${plataforma}`); return vacio(); };
  spFalsos['dbo.usp_Portal_TiendaArticulosDesactivar'] = () => ({ recordset: [{ desactivados: 0 }] });
  spFalsos['dbo.usp_Portal_TiendaPedidosListar'] = ({ clienteId, plataforma, pagina, porPagina }) => {
    const todos = tpedidos.filter(p => p.clienteId === clienteId && (!plataforma || p.plataforma === plataforma)).sort((a, b) => b.fecha - a.fecha);
    const res = {};
    for (const p of todos.filter(x => x.estado !== 'cancelado')) {
      const k = `${p.plataforma}|${p.moneda}`;
      res[k] = res[k] || { plataforma: p.plataforma, moneda: p.moneda, pedidos: 0, monto: 0 };
      res[k].pedidos++;
      res[k].monto += p.total;
    }
    return { recordsets: [todos.slice((pagina - 1) * porPagina, pagina * porPagina), [{ total: todos.length }], Object.values(res)] };
  };
  spFalsos['dbo.usp_Portal_MLPreguntasListar'] = ({ clienteId, pendientes, pagina, porPagina }) => {
    const delCliente = [...preguntas.values()].filter(q => q.clienteId === clienteId);
    const todas = delCliente.filter(q => !pendientes || q.estado === 'UNANSWERED').sort((a, b) => b.fecha - a.fecha);
    return { recordsets: [todas.slice((pagina - 1) * porPagina, pagina * porPagina), [{ total: todas.length }], [{ pendientes: delCliente.filter(q => q.estado === 'UNANSWERED').length }]] };
  };
  spFalsos['dbo.usp_Portal_MLPreguntaObtener'] = ({ clienteId, id }) => ({ recordset: preguntas.get(id)?.clienteId === clienteId ? [preguntas.get(id)] : [] });
  spFalsos['dbo.usp_Portal_MLPreguntaResponder'] = ({ clienteId, id, respuesta, respondidaPor }) => {
    const q = preguntas.get(id);
    if (q?.clienteId === clienteId) Object.assign(q, { respuesta, respondidaPor, estado: 'ANSWERED', respondidaEn: hace(0) });
    return vacio();
  };
  // Sin llamar a las APIs de verdad.
  const ml = require(path.resolve(root, 'src/services/mercadoLibreService.js'));
  const tn = require(path.resolve(root, 'src/services/tiendanubeService.js'));
  const tsync = require(path.resolve(root, 'src/services/tiendasSyncService.js'));
  const tiendas = require(path.resolve(root, 'src/services/tiendaService.js'));
  ml.responderPregunta = async (clienteId, id, texto, usuario) => {
    const t = String(texto || '').trim();
    if (!t) throw new ml.ErrorRespuesta('Escribí La Respuesta');
    if (/@|https?:/.test(t)) throw new ml.ErrorRespuesta('Mercado Libre No Aceptó La Respuesta (Revisá Que No Tenga Datos De Contacto)');
    const q = await tiendas.obtenerPregunta(clienteId, id);
    if (!q) throw new ml.ErrorRespuesta('Pregunta No Encontrada');
    if (q.estado !== 'UNANSWERED') throw new ml.ErrorRespuesta('Esa Pregunta Ya No Se Puede Responder');
    await tiendas.marcarRespondida(clienteId, id, t, usuario);
  };
  ml.desconectar = clienteId => tiendas.borrar(clienteId, 'mercadolibre');
  tn.desconectar = clienteId => tiendas.borrar(clienteId, 'tiendanube');
  // Tiendanube conectada en el Cliente 1 con catálogo: el artículo 5 (Buzo) se edita desde el portal.
  // Las fotos y los cambios quedan en memoria; una foto llamada "falla" la rechaza Tiendanube.
  tconex.set('1:tiendanube', { clienteId: 1, plataforma: 'tiendanube', cuentaId: '77', nombre: 'Tienda Test', url: 'https://tienda.test',
    moneda: 'ARS', accessTokenEnc: cifrar('at'), refreshTokenEnc: null, tokenExpira: null, estado: 'activa', catalogo: true, ultimaSync: hace(1), cursorPedidos: null, ultimoError: null, fechaAlta: hace(24) });
  const artDe = ext => articulos.find(a => `77:${a.id}` === ext);
  let fotoSig = 900;
  const fotosTn = new Map(); // ext -> [{ id, src }]
  const fotosDe = ext => { if (!fotosTn.has(ext)) fotosTn.set(ext, (artDe(ext)?.imagenes || []).map(src => ({ id: fotoSig++, src }))); return fotosTn.get(ext); };
  const reflejar = ext => { artDe(ext).imagenes = fotosDe(ext).map(f => f.src); };
  tn.fotos = async (c, ext) => fotosDe(ext).slice();
  tn.agregarFoto = async (clienteId, c, ext, buffer, tipo) => {
    await new Promise(r => setTimeout(r, 400));
    fotosDe(ext).push({ id: fotoSig++, src: `data:${tipo};base64,${buffer.toString('base64')}` }); reflejar(ext);
  };
  tn.borrarFoto = async (clienteId, c, ext, fotoId) => {
    const l = fotosDe(ext); const i = l.findIndex(f => String(f.id) === String(fotoId));
    if (i < 0) throw new tn.ArticuloNoEncontrado('Esa foto ya no está en Tiendanube.', { status: 404 });
    l.splice(i, 1); reflejar(ext);
  };
  tn.fotoPrincipal = async (clienteId, c, ext, fotoId) => {
    const l = fotosDe(ext); const i = l.findIndex(f => String(f.id) === String(fotoId));
    if (i < 0) throw new tn.ArticuloNoEncontrado('Esa foto ya no está en Tiendanube.', { status: 404 });
    l.unshift(...l.splice(i, 1)); reflejar(ext);
  };
  tn.editarArticulo = async (clienteId, c, ext, d) => {
    if (/falla/i.test(d.nombre)) throw new tn.ErrorTiendanube('Tiendanube respondió: name is invalid', { status: 422 });
    const a = artDe(ext);
    const enOferta = a.precioComparacion > a.precio;
    Object.assign(a, { nombre: d.nombre, descripcion: d.descripcion, codigo: d.codigo || null, usaStock: d.usaStock, stock: d.usaStock ? d.stock : a.stock });
    if (enOferta && d.precio >= a.precioComparacion) Object.assign(a, { precio: d.precio, precioComparacion: null });
    else a.precio = d.precio;
  };
  tn.editarStock = async (clienteId, c, ext, cantidad) => { artDe(ext).stock = cantidad; };
  tsync.sincronizar = async (clienteId, plataforma) => { await tiendas.marcar(clienteId, plataforma, 'sync'); return {}; };
}

// ── Campañas en memoria ──
// Plantilla apta "promo_mes" (2 variables) y una no apta (con foto). Un número de baja.
{
  plantillasMeta['100100'].push(
    { id: 'p1', nombre: 'promo_mes', estado: 'APPROVED', idioma: 'es_AR', categoria: 'MARKETING', formatoEncabezado: null, encabezado: null, cuerpo: 'Hola {{1}}! Este mes tenés {{2}} en toda la tienda.', ejemplos: ['María', '15% off'], pie: 'Respondé BAJA para no recibir más', botones: [{ tipo: 'QUICK_REPLY', texto: 'Dejar de recibir' }] },
    { id: 'p2', nombre: 'promo_foto', estado: 'APPROVED', idioma: 'es_AR', categoria: 'MARKETING', formatoEncabezado: 'IMAGE', encabezado: null, cuerpo: 'Mirá lo nuevo', pie: null, botones: [] },
  );
  const camps = [];
  const cenvios = [];
  const cbajas = new Map([['1:5491100000777', { motivo: 'Lo pidió por WhatsApp', fecha: new Date(Date.now() - 3 * 3600e3 - 86400e3) }]]);
  const ahoraAr = () => new Date(Date.now() - 3 * 3600e3);
  const contactos = (clienteId) => {
    const vistos = new Map();
    for (const m of mensajes) if (m.clienteId === clienteId && /^\d{8,15}$/.test(m.userId)) vistos.set(m.userId, null);
    vistos.set('5491100000777', null); // el de baja también escribió alguna vez
    return [...vistos.entries()].map(([userId, nombre]) => ({ userId, nombre }));
  };
  function metricas(id) {
    const e = cenvios.filter(x => x.campaniaId === id);
    const n = (...est) => e.filter(x => est.includes(x.estado)).length;
    return { total: e.length, pendientes: n('pendiente', 'enviando'), enviados: n('enviado', 'entregado', 'leido', 'respondido'), entregados: n('entregado', 'leido', 'respondido'), leidos: n('leido', 'respondido'), respondidos: n('respondido'), fallidos: n('fallido'), omitidos: n('omitido') };
  }
  const esBaja = (c, u) => cbajas.has(`${c}:${u}`);
  spFalsos['dbo.usp_Portal_CampaniaAudiencia'] = ({ clienteId, tipo, numeros, soloContar }) => {
    const lista = tipo === 'numeros' ? JSON.parse(numeros).map(u => ({ userId: u, nombre: null })) : contactos(clienteId);
    const nb = lista.filter(l => esBaja(clienteId, l.userId)).length;
    if (soloContar) return { recordset: [{ destinatarios: lista.length - nb, bajas: nb }] };
    return { recordsets: [lista.filter(l => !esBaja(clienteId, l.userId)), [{ bajas: nb }]] };
  };
  spFalsos['dbo.usp_Portal_CampaniaEnviados24h'] = ({ clienteId }) => ({ recordset: [{ enviados: cenvios.filter(e => e.clienteId === clienteId && e.enviadoEn).length }] });
  spFalsos['dbo.usp_Portal_CampaniaCrear'] = (p) => {
    const id = camps.length + 1;
    camps.push({ id, clienteId: p.clienteId, nombre: p.nombre, plantilla: p.plantilla, idioma: p.idioma, cuerpo: p.cuerpo, variables: p.variables, audiencia: p.audiencia, estado: 'programada', programadaPara: p.programadaPara, ultimoError: null, creadoPor: p.creadoPor, fechaAlta: ahoraAr(), iniciadaEn: null, terminadaEn: null });
    for (const d of JSON.parse(p.destinatarios)) if (!esBaja(p.clienteId, d.userId)) cenvios.push({ id: cenvios.length + 1, campaniaId: id, clienteId: p.clienteId, userId: d.userId, nombre: d.nombre, estado: 'pendiente', error: null, enviadoEn: null });
    return { recordset: [{ id, total: cenvios.filter(e => e.campaniaId === id).length }] };
  };
  spFalsos['dbo.usp_Portal_CampaniasListar'] = ({ clienteId }) => ({
    recordsets: [camps.filter(c => c.clienteId === clienteId).slice().reverse().map(c => ({ ...c, ...metricas(c.id) })), [{ bajas: [...cbajas.keys()].filter(k => k.startsWith(`${clienteId}:`)).length }]],
  });
  spFalsos['dbo.usp_Portal_CampaniaObtener'] = ({ clienteId, id }) => ({ recordset: camps.filter(c => c.id === id && c.clienteId === clienteId).map(c => ({ ...c, ...metricas(c.id) })) });
  spFalsos['dbo.usp_Portal_CampaniaAccion'] = ({ clienteId, id, accion, error }) => {
    const c = camps.find(x => x.id === id && x.clienteId === clienteId);
    if (!c) return { recordset: [] };
    const pend = cenvios.some(e => e.campaniaId === id && ['pendiente', 'enviando'].includes(e.estado));
    if (accion === 'pausar' && ['programada', 'enviando'].includes(c.estado)) Object.assign(c, { estado: 'pausada', ultimoError: error });
    if (accion === 'reanudar' && c.estado === 'pausada') Object.assign(c, { estado: c.iniciadaEn ? 'enviando' : 'programada', ultimoError: null });
    if (accion === 'cancelar' && ['programada', 'enviando', 'pausada'].includes(c.estado)) {
      c.estado = 'cancelada';
      cenvios.filter(e => e.campaniaId === id && e.estado === 'pendiente').forEach(e => { e.estado = 'omitido'; e.error = 'Campaña cancelada'; });
    }
    if (accion === 'iniciar' && c.estado === 'programada') Object.assign(c, { estado: 'enviando', iniciadaEn: ahoraAr() });
    if (accion === 'terminar' && c.estado === 'enviando' && !pend) Object.assign(c, { estado: 'terminada', terminadaEn: ahoraAr() });
    if (accion === 'error') c.ultimoError = error;
    return { recordset: [{ estado: c.estado }] };
  };
  spFalsos['dbo.usp_Portal_CampaniasParaEnviar'] = () => ({ recordset: camps.filter(c => c.estado === 'enviando' || (c.estado === 'programada' && c.programadaPara <= ahoraAr())) });
  spFalsos['dbo.usp_Portal_CampaniaEnviosTomar'] = ({ campaniaId, cantidad }) => {
    const lote = cenvios.filter(e => e.campaniaId === campaniaId && e.estado === 'pendiente').slice(0, cantidad);
    lote.forEach(e => { e.estado = 'enviando'; });
    return { recordset: lote.map(e => ({ id: e.id, userId: e.userId, nombre: e.nombre })) };
  };
  spFalsos['dbo.usp_Portal_CampaniaEnvioMarcar'] = ({ id, estado, waMessageId, error }) => {
    const e = cenvios.find(x => x.id === id && x.estado === 'enviando');
    if (e) Object.assign(e, { estado, waMessageId, error, enviadoEn: estado === 'enviado' ? ahoraAr() : e.enviadoEn });
    return vacio();
  };
  spFalsos['dbo.usp_Portal_CampaniaEnviosListar'] = ({ clienteId, campaniaId, estado, pagina, porPagina }) => {
    const grupos = { leido: ['leido', 'respondido'], entregado: ['entregado', 'leido', 'respondido'] };
    const e = cenvios.filter(x => x.clienteId === clienteId && x.campaniaId === campaniaId && (!estado || (grupos[estado] || [estado]).includes(x.estado)));
    return { recordsets: [e.slice((pagina - 1) * porPagina, pagina * porPagina), [{ total: e.length }]] };
  };
  spFalsos['dbo.usp_Portal_ContactosBajaListar'] = ({ clienteId }) => ({
    recordset: [...cbajas.entries()].filter(([k]) => k.startsWith(`${clienteId}:`)).map(([k, v]) => ({ userId: k.split(':')[1], nombre: null, ...v })),
  });
  spFalsos['dbo.usp_Portal_ContactoBaja'] = ({ clienteId, userId, accion, motivo }) => {
    if (accion === 'quitar') cbajas.delete(`${clienteId}:${userId}`);
    else cbajas.set(`${clienteId}:${userId}`, { motivo, fecha: ahoraAr() });
    return vacio();
  };
  spFalsos['dbo.usp_Tarea_Tomar'] = () => ({ recordset: [{ tomada: true }] });
  // Simula los avisos de WhatsApp: cada 2 s lo enviado pasa a entregado y la mitad a leído.
  setInterval(() => {
    for (const e of cenvios) {
      if (e.estado === 'enviado') e.estado = 'entregado';
      else if (e.estado === 'entregado' && e.id % 2 === 0) e.estado = 'leido';
    }
  }, 2000).unref();
}

// El Blob falso responde antes que Express (con Range, como Azure).
const emitirOriginal = http.Server.prototype.emit;
http.Server.prototype.emit = function (evento, req, res) {
  if (evento === 'request' && req.url.startsWith('/__blob/')) {
    const u = new URL(req.url, 'http://x');
    const b = blobs.get(decodeURIComponent(u.pathname.slice('/__blob/'.length)));
    if (!b) { res.writeHead(404); res.end(); return true; }
    const headers = { 'Content-Type': u.searchParams.get('rsct') || b.mime, 'Accept-Ranges': 'bytes' };
    if (u.searchParams.get('rscd')) headers['Content-Disposition'] = u.searchParams.get('rscd');
    const rango = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (rango && rango[1]) {
      const inicio = Number(rango[1]);
      const fin = rango[2] ? Math.min(Number(rango[2]), b.datos.length - 1) : b.datos.length - 1;
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${inicio}-${fin}/${b.datos.length}` });
      res.end(b.datos.subarray(inicio, fin + 1));
    } else {
      res.writeHead(200, headers);
      res.end(b.datos);
    }
    return true;
  }
  return emitirOriginal.apply(this, arguments);
};

require(path.resolve(root, 'index.js'));
