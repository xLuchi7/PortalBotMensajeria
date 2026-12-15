const sql = require('mssql');
const config = require('../config');

let poolPromise = null;

// Errores del pool: cuando la base se cae, mssql emite uno por conexión (el 27/11,
// con la base pausada por el tope del plan gratis de Azure, fueron 5000 en un
// segundo y llenaron Logs). Se muestra como mucho uno por minuto, con cuántos hubo.
let ultimoAvisoPool = 0;
let avisosCallados = 0;
function avisarErrorPool(texto, err) {
  if (Date.now() - ultimoAvisoPool < 60 * 1000) { avisosCallados++; return; }
  ultimoAvisoPool = Date.now();
  const extra = avisosCallados ? ` (+${avisosCallados} iguales en el último minuto)` : '';
  avisosCallados = 0;
  console.error(`${texto}${extra}:`, err.message);
}


// Pool explícito: el default de mssql es 10 conexiones, que con cientos de Clientes
// (bandejas en vivo, webhooks de Shopify, tareas periódicas) se agota y todo espera.
// DB_POOL_MAX según el tier de Azure SQL (cada tier tiene un tope de workers).
const POOL_MAX = parseInt(process.env.DB_POOL_MAX, 10) > 0 ? parseInt(process.env.DB_POOL_MAX, 10) : 30;

function getPool() {
  if (!poolPromise) {
    poolPromise = sql.connect({
      server: config.db.server,
      database: config.db.database,
      user: config.db.user,
      password: config.db.password,
      port: config.db.port,
      pool: { max: POOL_MAX, min: 0, idleTimeoutMillis: 30000 },
      options: {
        encrypt: true, // requerido por Azure SQL
        trustServerCertificate: false,
      },
    }).then((pool) => {
      // Sin un listener de 'error', un error del pool (failover de Azure SQL, la base
      // despertando) es un evento sin manejar y tira abajo todo el proceso.
      pool.on('error', err => avisarErrorPool('[db] Error de la conexión a SQL', err));
      return pool;
    }).catch(err => {
      // Si la conexión falla (timeout, firewall, la base despertando), no se
      // guarda el error: el próximo pedido vuelve a intentar conectar.
      poolPromise = null;
      throw err;
    });
  }
  return poolPromise;
}

// Errores pasajeros de Azure SQL en los que el procedure NO llegó a ejecutarse
// (base no disponible / reconfigurándose / limitando conexiones), y conexión que no
// se pudo abrir (ConnectionError: mssql lo tira al conectar o al tomar una conexión
// del pool, antes de mandar el pedido). Solo esos se reintentan: un timeout o un
// corte a mitad de un procedure (RequestError) podría haber escrito, no se repite.
const SQL_PASAJEROS = new Set([4060, 40501, 40613, 49918, 49919, 49920, 10928, 10929]);
const ESPERAS_MS = [400, 1500];

function esPasajero(err) {
  if (SQL_PASAJEROS.has(err?.number) || SQL_PASAJEROS.has(err?.originalError?.info?.number)) return true;
  return err?.name === 'ConnectionError';
}

/**
 * Ejecuta un stored procedure (D:/SQL Scripts/Bot_Mensajeria.sql).
 * @param {string} procedure  ej. 'dbo.usp_Portal_LogsListar'
 * @param {Record<string, [any, any]>} params  { nombre: [tipoMssql, valor] }
 */
async function ejecutar(procedure, params = {}) {
  for (let intento = 0; ; intento++) {
    try {
      const pool = await getPool();
      const request = pool.request();
      for (const [nombre, [tipo, valor]] of Object.entries(params)) {
        request.input(nombre, tipo, valor === undefined ? null : valor);
      }
      return await request.execute(procedure);
    } catch (err) {
      if (intento >= ESPERAS_MS.length || !esPasajero(err)) throw err;
      console.warn(`[db] ${procedure}: error pasajero (${err.number || err.code}), reintento ${intento + 1}`);
      await new Promise(r => setTimeout(r, ESPERAS_MS[intento]));
    }
  }
}

/**
 * Igual que ejecutar(), pero el procedure corre en la base del BOT (núcleo WhatsApp IA:
 * chats, aprendizajes, saldo, plantillas, Flows, campañas, alertas…) a través de su
 * pasarela POST /portal/proc. RyuHub no tiene connection string a BotMensajeria.
 * Devuelve la misma forma que mssql (recordset/recordsets/rowsAffected/returnValue),
 * con fechas como Date y binarios como Buffer. Error de SQL → Error con .number.
 */
async function ejecutarBot(procedure, params = {}) {
  if (!config.bot.url || !config.bot.apiToken) throw new Error('BOT_URL / BOT_API_TOKEN sin configurar');
  const cuerpo = {};
  for (const [nombre, [tipo, valor]] of Object.entries(params)) {
    const t = typeof tipo === 'function' ? { type: tipo } : tipo;
    cuerpo[nombre] = {
      tipo: t.type.name,
      largo: t.length,
      precision: t.precision,
      escala: t.scale,
      valor: Buffer.isBuffer(valor) ? valor.toString('base64') : (valor === undefined ? null : valor),
    };
  }
  const resp = await fetch(`${config.bot.url}/portal/proc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.bot.apiToken}` },
    body: JSON.stringify({ proc: procedure, params: cuerpo }),
    signal: AbortSignal.timeout(30000),
  });
  const r = await resp.json().catch(() => ({}));
  if (!resp.ok || !r.ok) {
    const err = new Error(r.message || r.error || `bot /portal/proc ${resp.status}`);
    err.name = r.error === 'sql' ? 'RequestError' : 'BotError';
    if (r.number != null) err.number = r.number;
    throw err;
  }
  const recordsets = r.recordsets.map(({ filas, fechas, binarios }) => {
    if (fechas.length || binarios.length) {
      for (const f of filas) {
        for (const c of fechas) if (f[c] != null) f[c] = new Date(f[c]);
        for (const c of binarios) if (f[c] != null) f[c] = Buffer.from(f[c], 'base64');
      }
    }
    return filas;
  });
  return { recordsets, recordset: recordsets[0], rowsAffected: r.rowsAffected, returnValue: r.returnValue };
}

// Para /readyz: ¿hay conexión con la base? (sin correr SQL: abre el pool si no está).
async function conectada(timeoutMs = 3000) {
  const pool = await Promise.race([
    getPool(),
    new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs).unref()),
  ]);
  return Boolean(pool?.connected);
}

module.exports = { getPool, ejecutar, ejecutarBot, conectada, sql };
