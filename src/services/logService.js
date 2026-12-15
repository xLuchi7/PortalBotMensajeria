const { AsyncLocalStorage } = require('async_hooks');
const { ejecutarBot, sql } = require('./db');

// Tabla Logs (compartida con Bot_Mensajeria): todo lo que pasa en el portal.
// - Los eventos se juntan en memoria y se mandan de a lotes cada pocos segundos a
//   usp_Logs_Insertar, así loguear nunca demora ni rompe una respuesta de la API.
// - La fecha la pone SQL en hora de Argentina (GETDATE() - 3 hs), corrida por los
//   milisegundos que el evento esperó en la cola, así queda exacta.
// - clienteId / userId / usuario salen solos del contexto (conContexto): todo lo
//   que se loguea mientras se atiende un request queda asociado a su Cliente, chat y usuario, incluso
//   los console.warn/error de cualquier parte del código.
// - La página Logs (solo admin) lee con usp_Portal_LogsListar.
const ORIGEN = 'portal';
const FLUSH_MS = 3000;
const MAX_LOTE = 200;
const MAX_COLA = 5000;         // si la base está caída no crece sin límite
const MAX_DETALLE = 16000;
const DIAS_RETENCION = 7;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const PURGA_MS = 60 * 60 * 1000;

const consolaOriginal = { warn: console.warn.bind(console), error: console.error.bind(console) };
const contexto = new AsyncLocalStorage();
let cola = [];
let escribiendo = false;

/**
 * Corre fn con datos de contexto (clienteId, userId, usuario...) que se suman a
 * cada log que se registre adentro, también en lo asincrónico que dispare. Los
 * valores pueden ser getters (se leen recién al loguear).
 */
function conContexto(datos, fn) {
  const store = Object.create(contexto.getStore() ?? null, Object.getOwnPropertyDescriptors(datos));
  return contexto.run(store, fn);
}

function aTexto(detalle) {
  if (detalle == null) return null;
  if (detalle instanceof Error) return detalle.stack || detalle.message;
  const s = typeof detalle === 'string' ? detalle : JSON.stringify(detalle);
  return s.length > MAX_DETALLE ? `${s.slice(0, MAX_DETALLE)}…` : s;
}

const entero = v => (Number.isFinite(v) ? Math.round(v) : null);
const corto = (v, max) => (v == null || v === '' ? null : String(v).slice(0, max));

/**
 * @param {'info'|'warn'|'error'} nivel
 * @param {string} evento  ej. 'mensaje_recibido', 'claude_llamada'
 * @param {{clienteId?: number, userId?: string, usuario?: string, detalle?: any, modelo?: string,
 *   inputTokens?: number, outputTokens?: number, cacheLecturaTokens?: number, cacheEscrituraTokens?: number,
 *   costoUsd?: number, duracionMs?: number}} datos
 */
function registrar(nivel, evento, datos = {}) {
  const ctx = contexto.getStore() || {};
  const clienteId = datos.clienteId ?? ctx.clienteId ?? null;
  if (cola.length >= MAX_COLA) cola.shift();
  cola.push({
    t: Date.now(),
    nivel,
    evento: String(evento).slice(0, 100),
    clienteId: Number.isInteger(clienteId) ? clienteId : null,
    userId: corto(datos.userId ?? ctx.userId, 100),
    usuario: corto(datos.usuario ?? ctx.usuario, 255),
    detalle: aTexto(datos.detalle),
    modelo: corto(datos.modelo, 100),
    inputTokens: entero(datos.inputTokens),
    outputTokens: entero(datos.outputTokens),
    cacheLecturaTokens: entero(datos.cacheLecturaTokens),
    cacheEscrituraTokens: entero(datos.cacheEscrituraTokens),
    costoUsd: Number.isFinite(datos.costoUsd) ? Number(datos.costoUsd.toFixed(8)) : null,
    duracionMs: entero(datos.duracionMs),
  });
}

const info = (evento, datos) => registrar('info', evento, datos);
const warn = (evento, datos) => registrar('warn', evento, datos);
const error = (evento, datos) => registrar('error', evento, datos);

async function flush() {
  if (escribiendo || !cola.length) return;
  escribiendo = true;
  const lote = cola.splice(0, MAX_LOTE);
  const ahora = Date.now();
  try {
    await ejecutarBot('dbo.usp_Portal_LogsInsertar', {
      origen: [sql.NVarChar(20), ORIGEN],
      logs: [sql.NVarChar(sql.MAX), JSON.stringify(lote.map(({ t, intentos, ...l }) => ({ hace: ahora - t, ...l })))],
    });
  } catch (err) {
    // La base puede estar despertando: el lote vuelve a la cola (hasta 3 intentos y
    // sin pasar el tope), en vez de perderse.
    const reintentar = lote.filter(l => (l.intentos = (l.intentos || 0) + 1) < 3);
    const lugar = Math.max(0, MAX_COLA - cola.length);
    if (lugar > 0) cola.unshift(...reintentar.slice(-lugar));
    consolaOriginal.error(`[logs] No se pudieron guardar ${lote.length} logs (${reintentar.length} se reintentan):`, err.message);
  } finally {
    escribiendo = false;
  }
  if (cola.length >= MAX_LOTE) setImmediate(flush);
}

async function purgar() {
  try {
    const r = await ejecutarBot('dbo.usp_Portal_LogsPurgar', { dias: [sql.Int, DIAS_RETENCION] });
    const borrados = r.recordset[0]?.borrados || 0;
    if (borrados) info('logs_purgados', { detalle: `${borrados} registros de más de ${DIAS_RETENCION} días` });
  } catch (err) {
    consolaOriginal.error('[logs] Error purgando logs viejos:', err.message);
  }
}

// Objetos circulares o con BigInt hacen fallar JSON.stringify: un console.error
// nunca tiene que tirar una excepción en quien lo llamó.
function aTextoConsola(a) {
  if (a instanceof Error) return a.stack || a.message;
  if (typeof a === 'string') return a;
  try { return JSON.stringify(a) ?? String(a); } catch { return String(a); }
}

// console.warn / console.error de cualquier parte del portal también van a Logs
// (con el contexto del request), así ningún error queda solo en la consola.
function capturarConsola() {
  for (const nivel of ['warn', 'error']) {
    console[nivel] = (...args) => {
      consolaOriginal[nivel](...args);
      const texto = args.map(aTextoConsola).join(' ');
      const etiqueta = /^\[([\w-]+)\]/.exec(texto)?.[1];
      registrar(nivel, etiqueta ? `consola_${etiqueta}` : 'consola', { detalle: texto });
    };
  }
}

function iniciar() {
  capturarConsola();
  setInterval(flush, FLUSH_MS).unref();
  setTimeout(purgar, 30 * 1000).unref();
  setInterval(purgar, PURGA_MS).unref();
}

// Al apagar (deploy en Railway, ver index.js): manda todo lo que quedó en la
// cola, de a lotes, con un tope de tiempo para no colgar el apagado.
async function vaciar(timeoutMs = 8000) {
  const limite = Date.now() + timeoutMs;
  while (cola.length && Date.now() < limite) {
    if (escribiendo) await new Promise(r => setTimeout(r, 50));
    else await flush();
  }
}

// ── Lectura (página Logs del admin) ──

const PAGE_SIZE = 50;
const ORIGENES = ['bot', 'portal'];
const NIVELES = ['info', 'warn', 'error'];

async function listar({ page = 1, origen, nivel, clienteId, evento, q, desde, hasta } = {}) {
  await flush(); // que se vea lo último sin esperar al próximo lote
  const r = await ejecutarBot('dbo.usp_Portal_LogsListar', {
    origen: [sql.NVarChar(20), ORIGENES.includes(origen) ? origen : null],
    nivel: [sql.NVarChar(10), NIVELES.includes(nivel) ? nivel : null],
    clienteId: [sql.Int, Number.isInteger(clienteId) ? clienteId : null],
    evento: [sql.NVarChar(100), evento ? String(evento).slice(0, 100) : null],
    q: [sql.NVarChar(200), q ? String(q).replace(/[%_[\]]/g, '').slice(0, 200) : null],
    desde: [sql.Date, FECHA.test(desde || '') ? desde : null],
    hasta: [sql.Date, FECHA.test(hasta || '') ? hasta : null],
    offset: [sql.Int, (page - 1) * PAGE_SIZE],
    pageSize: [sql.Int, PAGE_SIZE],
  });
  const [rows = [], [totales = {}] = [], eventos = []] = r.recordsets;
  const total = totales.total || 0;
  return {
    rows: rows.map(l => ({ ...l, costoUsd: l.costoUsd == null ? null : Number(l.costoUsd) })),
    total,
    page,
    pageSize: PAGE_SIZE,
    totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    totales: {
      inputTokens: Number(totales.inputTokens || 0),
      outputTokens: Number(totales.outputTokens || 0),
      cacheLecturaTokens: Number(totales.cacheLecturaTokens || 0),
      cacheEscrituraTokens: Number(totales.cacheEscrituraTokens || 0),
      costoUsd: Number(totales.costoUsd || 0),
    },
    eventos: eventos.map(e => e.evento),
    diasRetencion: DIAS_RETENCION,
  };
}

module.exports = { iniciar, conContexto, registrar, info, warn, error, flush, vaciar, listar, DIAS_RETENCION };
