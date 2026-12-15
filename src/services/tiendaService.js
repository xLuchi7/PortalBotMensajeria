const { ejecutar, sql } = require('./db');
const { rangoDe, ejecutarConRango } = require('./rangoFechas');
const { cifrar, descifrar } = require('./cryptoService');
const eventos = require('./eventosService');

// Capa común de las tiendas que no son Shopify (Tiendanube y Mercado Libre):
// conexión (tokens cifrados), artículos, pedidos y preguntas en la base.
// La parte de cada plataforma está en tiendanubeService / mercadoLibreService.
// Ver docs/FUNCIONES.md › Tiendanube y Mercado Libre.

const PLATAFORMAS = ['tiendanube', 'mercadolibre'];
const NOMBRES = { tiendanube: 'Tiendanube', mercadolibre: 'Mercado Libre' };

function leerToken(enc) {
  if (!enc) return null;
  try { return descifrar(enc); } catch { return null; }
}

function mapear(f) {
  if (!f) return null;
  return {
    clienteId: f.clienteId,
    plataforma: f.plataforma,
    cuentaId: f.cuentaId,
    nombre: f.nombre,
    url: f.url,
    moneda: f.moneda,
    accessToken: leerToken(f.accessTokenEnc),
    refreshToken: leerToken(f.refreshTokenEnc),
    refreshTokenEnc: f.refreshTokenEnc,
    tokenExpira: f.tokenExpira,
    estado: f.estado,
    catalogo: Boolean(f.catalogo),
    ultimaSync: f.ultimaSync,
    cursorPedidos: f.cursorPedidos,
    ultimoError: f.ultimoError,
    fechaAlta: f.fechaAlta,
  };
}

// Lo que puede ver el navegador: nunca tokens.
function publica(c) {
  if (!c) return null;
  const { accessToken, refreshToken, refreshTokenEnc, tokenExpira, cursorPedidos, ...resto } = c;
  if (!accessToken && resto.estado === 'activa') {
    return { ...resto, estado: 'error', ultimoError: 'No se pudo leer el acceso guardado. Volvé a conectar la cuenta.' };
  }
  return resto;
}

let sinTablas = false; // todavía no se corrió el SQL de la fase 5
const faltaSql = err => /Could not find stored procedure|Invalid object name/i.test(err.message);

async function listar(clienteId) {
  if (sinTablas) return [];
  try {
    const r = await ejecutar('dbo.usp_Portal_TiendaConexionesListar', { clienteId: [sql.Int, clienteId] });
    return r.recordset.map(mapear);
  } catch (err) {
    if (faltaSql(err)) { sinTablas = true; console.warn('[tiendas] Falta correr el SQL de Tiendanube / Mercado Libre.'); return []; }
    throw err;
  }
}

async function obtener(clienteId, plataforma) {
  return (await listar(clienteId)).find(c => c.plataforma === plataforma) ?? null;
}

async function porPlataforma(plataforma, cuentaId = null) {
  if (sinTablas) return [];
  try {
    const r = await ejecutar('dbo.usp_Portal_TiendaConexionesPorPlataforma', {
      plataforma: [sql.NVarChar(20), plataforma],
      cuentaId: [sql.NVarChar(50), cuentaId == null ? null : String(cuentaId)],
    });
    return r.recordset.map(mapear);
  } catch (err) {
    if (faltaSql(err)) { sinTablas = true; return []; }
    throw err;
  }
}

class CuentaDeOtroCliente extends Error {}

async function guardar(clienteId, plataforma, { cuentaId, nombre, url, moneda, accessToken, refreshToken = null, expiraSeg = null }) {
  try {
    await ejecutar('dbo.usp_Portal_TiendaConexionGuardar', {
      clienteId: [sql.Int, clienteId],
      plataforma: [sql.NVarChar(20), plataforma],
      cuentaId: [sql.NVarChar(50), String(cuentaId)],
      nombre: [sql.NVarChar(255), nombre ? String(nombre).slice(0, 255) : null],
      url: [sql.NVarChar(500), url ? String(url).slice(0, 500) : null],
      moneda: [sql.NVarChar(10), moneda ? String(moneda).slice(0, 10) : null],
      accessTokenEnc: [sql.NVarChar(2000), cifrar(accessToken)],
      refreshTokenEnc: [sql.NVarChar(2000), refreshToken ? cifrar(refreshToken) : null],
      tokenExpira: [sql.DateTime2, expiraSeg ? new Date(Date.now() + expiraSeg * 1000) : null],
    });
  } catch (err) {
    if (err.number === 50030 || /ya está conectada a otro Cliente/i.test(err.message)) throw new CuentaDeOtroCliente('Esa Cuenta Ya Está Conectada A Otro Cliente');
    throw err;
  }
  sinTablas = false;
  eventos.emitir(clienteId, 'tienda');
}

async function guardarTokens(clienteId, plataforma, { accessToken, refreshToken, expiraSeg }) {
  await ejecutar('dbo.usp_Portal_TiendaTokensGuardar', {
    clienteId: [sql.Int, clienteId],
    plataforma: [sql.NVarChar(20), plataforma],
    accessTokenEnc: [sql.NVarChar(2000), cifrar(accessToken)],
    refreshTokenEnc: [sql.NVarChar(2000), refreshToken ? cifrar(refreshToken) : null],
    tokenExpira: [sql.DateTime2, expiraSeg ? new Date(Date.now() + expiraSeg * 1000) : null],
  });
}

async function marcar(clienteId, plataforma, campo, { estado = null, ultimoError = null, catalogo = null, cursor = null } = {}) {
  await ejecutar('dbo.usp_Portal_TiendaConexionMarcar', {
    clienteId: [sql.Int, clienteId],
    plataforma: [sql.NVarChar(20), plataforma],
    campo: [sql.NVarChar(20), campo],
    estado: [sql.NVarChar(20), estado],
    ultimoError: [sql.NVarChar(1000), ultimoError ? String(ultimoError).slice(0, 1000) : null],
    catalogo: [sql.Bit, catalogo],
    cursor: [sql.DateTime2, cursor],
  });
  if (campo !== 'cursor') eventos.emitir(clienteId, 'tienda');
}

const marcarError = (clienteId, plataforma, mensaje) => marcar(clienteId, plataforma, 'estado', { estado: 'error', ultimoError: mensaje });

async function borrar(clienteId, plataforma) {
  await ejecutar('dbo.usp_Portal_TiendaConexionBorrar', {
    clienteId: [sql.Int, clienteId],
    plataforma: [sql.NVarChar(20), plataforma],
  });
  eventos.emitir(clienteId, 'tienda');
}

// ── Artículos ──
// a = { externoId, codigo, nombre, descripcion, precio, precioComparacion, activo, usaStock, stock,
//       imagenes[], marca, categoria, etiquetas[], opciones[], urlTienda, codigoBarras }
const recortar = (v, n) => (v == null || v === '' ? null : String(v).slice(0, n));
const numero = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
const lista = v => (Array.isArray(v) && v.length ? JSON.stringify(v) : null);

async function guardarArticulo(clienteId, origen, a) {
  const r = await ejecutar('dbo.usp_Portal_TiendaArticuloGuardar', {
    clienteId: [sql.Int, clienteId],
    origen: [sql.NVarChar(20), origen],
    externoId: [sql.NVarChar(100), String(a.externoId)],
    codigo: [sql.NVarChar(50), recortar(a.codigo, 50)],
    nombre: [sql.NVarChar(200), recortar(a.nombre, 200) || `Artículo ${a.externoId}`],
    descripcion: [sql.NVarChar(sql.MAX), a.descripcion || null],
    precio: [sql.Decimal(12, 2), numero(a.precio)],
    precioComparacion: [sql.Decimal(12, 2), numero(a.precioComparacion)],
    activo: [sql.Bit, Boolean(a.activo)],
    usaStock: [sql.Bit, Boolean(a.usaStock)],
    stock: [sql.Int, Number.isFinite(Number(a.stock)) ? Math.max(0, Math.round(Number(a.stock))) : 0],
    imagenes: [sql.NVarChar(sql.MAX), lista(a.imagenes)],
    marca: [sql.NVarChar(255), recortar(a.marca, 255)],
    categoria: [sql.NVarChar(500), recortar(a.categoria, 500)],
    etiquetas: [sql.NVarChar(sql.MAX), lista(a.etiquetas)],
    opciones: [sql.NVarChar(sql.MAX), lista(a.opciones)],
    urlTienda: [sql.NVarChar(500), recortar(a.urlTienda, 500)],
    codigoBarras: [sql.NVarChar(100), recortar(a.codigoBarras, 100)],
  });
  return r.recordset[0] ?? { creado: false };
}

async function desactivarProducto(clienteId, origen, prefijo) {
  const r = await ejecutar('dbo.usp_Portal_TiendaArticulosDesactivar', {
    clienteId: [sql.Int, clienteId],
    origen: [sql.NVarChar(20), origen],
    prefijo: [sql.NVarChar(100), String(prefijo)],
  });
  return r.recordset[0]?.desactivados ?? 0;
}

// Después de una sync completa: lo que ya no está en la tienda queda inactivo.
async function desactivarFaltantes(clienteId, origen, vigentes) {
  const r = await ejecutar('dbo.usp_Portal_TiendaArticulosDesactivar', {
    clienteId: [sql.Int, clienteId],
    origen: [sql.NVarChar(20), origen],
    vigentes: [sql.NVarChar(sql.MAX), JSON.stringify(vigentes.map(String))],
  });
  return r.recordset[0]?.desactivados ?? 0;
}

// ── Pedidos ──
// Las fechas de las plataformas vienen con zona: se guardan en hora Argentina.
function horaArgentina(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() - 3 * 3600 * 1000);
}

async function guardarPedido(clienteId, plataforma, p) {
  await ejecutar('dbo.usp_Portal_TiendaPedidoGuardar', {
    clienteId: [sql.Int, clienteId],
    plataforma: [sql.NVarChar(20), plataforma],
    pedidoId: [sql.NVarChar(50), String(p.pedidoId)],
    numero: [sql.NVarChar(50), recortar(p.numero, 50)],
    estado: [sql.NVarChar(30), recortar(p.estado, 30)],
    estadoPago: [sql.NVarChar(30), recortar(p.estadoPago, 30)],
    estadoEnvio: [sql.NVarChar(30), recortar(p.estadoEnvio, 30)],
    total: [sql.Decimal(14, 2), numero(p.total)],
    moneda: [sql.NVarChar(10), recortar(p.moneda, 10)],
    comprador: [sql.NVarChar(255), recortar(p.comprador, 255)],
    telefono: [sql.NVarChar(50), recortar(p.telefono, 50)],
    email: [sql.NVarChar(255), recortar(p.email, 255)],
    items: [sql.NVarChar(sql.MAX), JSON.stringify((p.items || []).slice(0, 100))],
    fecha: [sql.DateTime2, horaArgentina(p.fecha)],
  });
}

// Privacidad (LGPD): saca nombre, teléfono y email del comprador de los pedidos. Sin
// pedidoIds ni email: todos los de la plataforma (la tienda pidió borrar sus datos).
async function anonimizarPedidos(clienteId, plataforma, { pedidoIds = null, email = null } = {}) {
  const r = await ejecutar('dbo.usp_Portal_TiendaPedidosAnonimizar', {
    clienteId: [sql.Int, clienteId],
    plataforma: [sql.NVarChar(20), plataforma],
    pedidoIds: [sql.NVarChar(sql.MAX), pedidoIds ? JSON.stringify(pedidoIds.map(String)) : null],
    email: [sql.NVarChar(255), email || null],
  });
  return r.recordset[0]?.anonimizados || 0;
}

// `desde`/`hasta` (AAAA-MM-DD): rango del reporte de Ventas (página, total y resumen de ese rango).
async function listarPedidos(clienteId, { plataforma = null, pagina = 1, porPagina = 25, dias = 30, desde = null, hasta = null } = {}) {
  if (sinTablas) return { pedidos: [], total: 0, resumen: [] };
  const r = await ejecutarConRango('dbo.usp_Portal_TiendaPedidosListar', {
    clienteId: [sql.Int, clienteId],
    plataforma: [sql.NVarChar(20), PLATAFORMAS.includes(plataforma) ? plataforma : null],
    pagina: [sql.Int, Math.max(1, pagina)],
    porPagina: [sql.Int, porPagina],
    dias: [sql.Int, dias],
  }, rangoDe(desde, hasta));
  const [filas, total, resumen] = r.recordsets;
  return {
    pedidos: filas.map(f => {
      let items = [];
      try { items = JSON.parse(f.items || '[]'); } catch { /* items viejos */ }
      return { ...f, total: f.total == null ? null : Number(f.total), items };
    }),
    total: total[0]?.total ?? 0,
    resumen: resumen.map(x => ({ ...x, monto: Number(x.monto) })),
  };
}

// ── Preguntas de Mercado Libre ──
async function guardarPregunta(clienteId, q) {
  const r = await ejecutar('dbo.usp_Portal_MLPreguntaGuardar', {
    id: [sql.BigInt, Number(q.id)],
    clienteId: [sql.Int, clienteId],
    itemId: [sql.NVarChar(50), recortar(q.itemId, 50)],
    itemTitulo: [sql.NVarChar(300), recortar(q.itemTitulo, 300)],
    itemUrl: [sql.NVarChar(500), recortar(q.itemUrl, 500)],
    texto: [sql.NVarChar(2000), recortar(q.texto, 2000)],
    estado: [sql.NVarChar(30), recortar(q.estado, 30)],
    respuesta: [sql.NVarChar(2000), recortar(q.respuesta, 2000)],
    fecha: [sql.DateTime2, horaArgentina(q.fecha)],
    respondidaEn: [sql.DateTime2, horaArgentina(q.respondidaEn)],
  });
  return Boolean(r.recordset[0]?.nueva);
}

async function listarPreguntas(clienteId, { pendientes = true, pagina = 1, porPagina = 25 } = {}) {
  if (sinTablas) return { preguntas: [], total: 0, pendientes: 0 };
  const r = await ejecutar('dbo.usp_Portal_MLPreguntasListar', {
    clienteId: [sql.Int, clienteId],
    pendientes: [sql.Bit, pendientes],
    pagina: [sql.Int, Math.max(1, pagina)],
    porPagina: [sql.Int, porPagina],
  });
  const [filas, total, pend] = r.recordsets;
  return { preguntas: filas, total: total[0]?.total ?? 0, pendientes: pend[0]?.pendientes ?? 0 };
}

async function obtenerPregunta(clienteId, id) {
  const r = await ejecutar('dbo.usp_Portal_MLPreguntaObtener', { clienteId: [sql.Int, clienteId], id: [sql.BigInt, Number(id)] });
  return r.recordset[0] ?? null;
}

async function marcarRespondida(clienteId, id, respuesta, usuario) {
  await ejecutar('dbo.usp_Portal_MLPreguntaResponder', {
    clienteId: [sql.Int, clienteId],
    id: [sql.BigInt, Number(id)],
    respuesta: [sql.NVarChar(2000), String(respuesta).slice(0, 2000)],
    respondidaPor: [sql.NVarChar(255), usuario ? String(usuario).slice(0, 255) : null],
  });
}

module.exports = {
  PLATAFORMAS,
  NOMBRES,
  CuentaDeOtroCliente,
  listar,
  obtener,
  porPlataforma,
  publica,
  guardar,
  guardarTokens,
  marcar,
  marcarError,
  borrar,
  guardarArticulo,
  desactivarProducto,
  desactivarFaltantes,
  guardarPedido,
  anonimizarPedidos,
  listarPedidos,
  guardarPregunta,
  listarPreguntas,
  obtenerPregunta,
  marcarRespondida,
  horaArgentina,
};
