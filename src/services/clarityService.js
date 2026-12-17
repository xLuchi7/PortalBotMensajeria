const { ejecutar, sql } = require('./db');
const { cifrar, descifrar } = require('./cryptoService');
const { conLease, enParalelo, PARALELO } = require('./tareaService');
const { hoyArgentina, sumarDias, diasEntre } = require('./rangoFechas');

// Microsoft Clarity (docs/FUNCIONES.md › Microsoft Clarity): cómo se mueven los
// visitantes en la tienda del Cliente y dónde se traban (rage clicks, dead clicks,
// quick backs, errores). Clarity graba todo en su tienda; acá se trae el resumen
// con la Data Export API y se guarda una foto por día, porque la API:
//   - solo devuelve las últimas 24/48/72 h (numOfDays 1-3), en un solo bloque,
//   - permite 10 consultas por día por proyecto (429 al pasarse),
//   - corta en 1.000 filas sin paginar.
// Cada foto gasta 3 consultas (por URL, por dispositivo y por canal). Las
// grabaciones y mapas de calor no salen por la API: se abren en Clarity.

const API = 'https://www.clarity.ms/export-data/api/v1/project-live-insights';
const TIMEOUT_MS = 60 * 1000;
const CORTES = ['URL', 'Device', 'Channel'];
const CADA_MS = 30 * 60 * 1000;
const LEASE_S = 25 * 60;
const REINTENTO_MS = 6 * 3600 * 1000; // tras un error no se reintenta antes (cada intento gasta cuota)
const MIN_SESIONES = 20;              // menos que esto por página es ruido para el ranking

class ClarityError extends Error {
  constructor(message, { tokenInvalido = false, limite = false } = {}) {
    super(message);
    this.name = 'ClarityError';
    this.tokenInvalido = tokenInvalido;
    this.limite = limite;
  }
}

const sinSql = err => /Could not find stored procedure 'dbo\.usp_Portal_Clarity|Invalid object name 'dbo\.Clarity/i.test(err?.message || '');

async function llamar(token, { dias = 1, corte } = {}) {
  const params = new URLSearchParams({ numOfDays: String(dias) });
  if (corte) params.set('dimension1', corte);
  let res;
  try {
    res = await fetch(`${API}?${params}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    });
  } catch (err) {
    throw new ClarityError(`No se pudo conectar con Clarity: ${err.message}`);
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401) throw new ClarityError('Clarity rechazó el token (vencido, borrado o mal copiado). Generá uno nuevo y volvé a conectar.', { tokenInvalido: true });
  if (res.status === 403) throw new ClarityError('El token no tiene acceso a ese proyecto de Clarity.', { tokenInvalido: true });
  if (res.status === 429) throw new ClarityError('Se usaron las 10 consultas del día que da Clarity. Se vuelve a intentar mañana.', { limite: true });
  if (!res.ok) throw new ClarityError(`Clarity respondió: ${data?.message || data?.error || `HTTP ${res.status}`}`);
  if (!Array.isArray(data)) throw new ClarityError('Clarity devolvió una respuesta que no entendemos.');
  return data;
}

// ── Respuesta de Clarity → filas ────────────────────────────────────────────

// [{ metricName: 'Traffic', information: [{ totalSessionCount: '12', Url: '...' }, ...] }, ...]
// Los conteos vienen como texto y los porcentajes como número (0-100). Las
// señales de fricción traen el % de sesiones que la tuvieron: se pasa a sesiones.
const SENALES = {
  deadclickcount: 'conDeadClick',
  rageclickcount: 'conRageClick',
  quickbackclick: 'conQuickback',
  excessivescroll: 'conExcessiveScroll',
  scripterrorcount: 'conScriptError',
  errorclickcount: 'conErrorClick',
};
const CAMPOS_METRICA = new Set(['totalsessioncount', 'totalbotsessioncount', 'distinctusercount', 'distantusercount', 'pagespersessionpercentage',
  'sessionscount', 'sessionswithmetricpercentage', 'sessionswithoutmetricpercentage', 'pagesviews', 'subtotal', 'averagescrolldepth', 'totaltime', 'activetime']);

const clave = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const num = v => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
function campo(item, nombre) {
  const buscado = clave(nombre);
  for (const k of Object.keys(item)) if (clave(k) === buscado) return item[k];
  return undefined;
}

function valorDelCorte(item, corte) {
  let v = campo(item, corte);
  if (v === undefined) {
    const k = Object.keys(item).find(x => !CAMPOS_METRICA.has(clave(x)) && typeof item[x] === 'string');
    v = k ? item[k] : undefined;
  }
  const s = String(v ?? '').trim();
  if (corte !== 'URL') return (s || 'Sin dato').slice(0, 400);
  // Mismas páginas con distinto ?utm=… o #ancla van juntas.
  try {
    const u = new URL(s);
    const ruta = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : '/';
    return `${u.host.toLowerCase()}${ruta}`.slice(0, 400);
  } catch {
    return s.split(/[?#]/)[0].slice(0, 400);
  }
}

const filaVacia = (dimension, valor) => ({
  dimension, valor, sesiones: 0, sesionesBot: 0, usuarios: 0, paginasPorSesion: null, scrollProm: null,
  tiempoTotalSeg: 0, tiempoActivoSeg: 0,
  conDeadClick: 0, conRageClick: 0, conQuickback: 0, conExcessiveScroll: 0, conScriptError: 0, conErrorClick: 0,
});

function normalizar(respuesta, corte) {
  // Primero por valor tal como viene; después se juntan las que normalizan igual
  // (con promedios pesados por sesiones).
  const crudas = new Map();
  const fila = (crudo, valor) => {
    if (!crudas.has(crudo)) crudas.set(crudo, { ...filaVacia(corte, valor), _paginas: null });
    return crudas.get(crudo);
  };
  for (const bloque of Array.isArray(respuesta) ? respuesta : []) {
    const metrica = clave(bloque?.metricName);
    for (const item of Array.isArray(bloque?.information) ? bloque.information : []) {
      if (!item || typeof item !== 'object') continue;
      const crudo = String(campo(item, corte) ?? valorDelCorte(item, corte));
      const f = fila(crudo, valorDelCorte(item, corte));
      if (metrica === 'traffic') {
        f.sesiones += num(campo(item, 'totalSessionCount'));
        f.sesionesBot += num(campo(item, 'totalBotSessionCount'));
        f.usuarios += num(campo(item, 'distinctUserCount') ?? campo(item, 'distantUserCount'));
        const pps = campo(item, 'pagesPerSessionPercentage');
        if (pps !== undefined) f._paginas = num(pps);
      } else if (metrica === 'scrolldepth') {
        const s = campo(item, 'averageScrollDepth');
        if (s !== undefined) f.scrollProm = Math.min(100, Math.max(0, num(s)));
      } else if (metrica === 'engagementtime') {
        f.tiempoTotalSeg += Math.round(num(campo(item, 'totalTime')));
        f.tiempoActivoSeg += Math.round(num(campo(item, 'activeTime')));
      } else if (SENALES[metrica]) {
        const pct = Math.min(100, Math.max(0, num(campo(item, 'sessionsWithMetricPercentage'))));
        f[SENALES[metrica]] += Math.round((pct * num(campo(item, 'sessionsCount'))) / 100);
      }
    }
  }

  const juntas = new Map();
  for (const c of crudas.values()) {
    const j = juntas.get(c.valor) || { ...filaVacia(corte, c.valor), _scroll: 0, _pesoScroll: 0, _pag: 0, _pesoPag: 0 };
    for (const k of ['sesiones', 'sesionesBot', 'usuarios', 'tiempoTotalSeg', 'tiempoActivoSeg', ...Object.values(SENALES)]) j[k] += c[k];
    const peso = Math.max(1, c.sesiones);
    if (c.scrollProm != null) { j._scroll += c.scrollProm * peso; j._pesoScroll += peso; }
    if (c._paginas != null) { j._pag += c._paginas * peso; j._pesoPag += peso; }
    juntas.set(c.valor, j);
  }
  return [...juntas.values()].map(({ _scroll, _pesoScroll, _pag, _pesoPag, ...f }) => ({
    ...f,
    scrollProm: _pesoScroll ? Math.round((_scroll / _pesoScroll) * 100) / 100 : null,
    paginasPorSesion: _pesoPag ? Math.round((_pag / _pesoPag) * 100) / 100 : null,
  }));
}

// ── Conexión ────────────────────────────────────────────────────────────────

async function obtenerInterna(clienteId) {
  const r = await ejecutar('dbo.usp_Portal_ClarityConexionObtener', { clienteId: [sql.Int, clienteId] });
  return r.recordset[0] ?? null;
}

const MSG_ILEGIBLE = 'No se pudo leer el token guardado. Volvé a conectar Clarity.';
function tokenDe(conexion) {
  try { return descifrar(conexion.tokenEnc); } catch { return null; }
}

// Para el navegador: sin el token.
async function obtenerConexion(clienteId) {
  const c = await obtenerInterna(clienteId);
  if (!c) return null;
  const { tokenEnc, ...resto } = c;
  if (!tokenDe(c)) return { ...resto, estado: 'invalida', ultimoError: MSG_ILEGIBLE };
  return resto;
}

// Acepta el link de cualquier pantalla del proyecto (…/projects/view/<id>/…) o el id solo.
function proyectoDe(texto) {
  const s = String(texto || '').trim();
  if (!s) return null;
  const m = s.match(/projects\/view\/([a-z0-9]+)/i) || s.match(/^([a-z0-9]{6,20})$/i);
  if (!m) throw new ClarityError('No reconocemos el link del proyecto. Copiá la dirección de cualquier pantalla del proyecto en Clarity, o dejalo vacío.');
  return m[1].toLowerCase();
}

// Valida el token con la primera foto (la consulta por URL ya sirve de prueba),
// guarda la conexión y la foto. Gasta 3 de las 10 consultas del día.
async function conectar(clienteId, { token, proyecto } = {}) {
  const valor = String(token || '').trim();
  if (valor.length < 20 || /\s/.test(valor)) throw new ClarityError('Pegá el token completo que generaste en Clarity (Settings › Data Export).');
  const proyectoId = proyectoDe(proyecto);
  const porUrl = await llamar(valor, { corte: 'URL' });
  await ejecutar('dbo.usp_Portal_ClarityConexionGuardar', {
    clienteId: [sql.Int, clienteId],
    tokenEnc: [sql.NVarChar(sql.MAX), cifrar(valor)],
    proyectoId: [sql.NVarChar(40), proyectoId],
  });
  // El resto de la foto en segundo plano: la conexión ya quedó.
  sincronizar(clienteId, { primeraUrl: porUrl })
    .catch(err => console.warn(`[clarity] Primera foto (cliente ${clienteId}) falló:`, err.message));
}

async function desconectar(clienteId) {
  await ejecutar('dbo.usp_Portal_ClarityConexionCambiar', { clienteId: [sql.Int, clienteId], accion: [sql.NVarChar(20), 'desconectar'] });
  ultimoIntento.delete(clienteId);
}

async function marcar(clienteId, accion, ultimoError) {
  await ejecutar('dbo.usp_Portal_ClarityConexionCambiar', {
    clienteId: [sql.Int, clienteId],
    accion: [sql.NVarChar(20), accion],
    ultimoError: [sql.NVarChar(500), ultimoError ?? null],
  });
}

// ── Foto diaria ─────────────────────────────────────────────────────────────

// La foto de las últimas 24 h se guarda como el día de ayer: la tarea corre
// apenas pasada la medianoche de Argentina, así la ventana coincide con el día.
// Si quedó atrasada (servidor caído, límite de Clarity), la siguiente trae hasta
// 3 días juntos en una sola foto (`dias`): la API no los separa.
const enCurso = new Set();
const ultimoIntento = new Map(); // clienteId → ms (por instancia; la tarea corre en una sola)

async function sincronizar(clienteId, { primeraUrl = null } = {}) {
  if (enCurso.has(clienteId)) return { enCurso: true };
  enCurso.add(clienteId);
  ultimoIntento.set(clienteId, Date.now());
  try {
    const conexion = await obtenerInterna(clienteId);
    if (!conexion) return { sinConexion: true };
    const token = tokenDe(conexion);
    if (!token) { await marcar(clienteId, 'invalida', MSG_ILEGIBLE); return { sinConexion: true }; }
    const ayer = sumarDias(hoyArgentina(), -1);
    const ultima = conexion.ultimaFecha ? new Date(conexion.ultimaFecha).toISOString().slice(0, 10) : null;
    if (!primeraUrl && ultima && ultima >= ayer) return { alDia: true };
    const dias = primeraUrl || !ultima ? 1 : Math.min(3, Math.max(1, diasEntre(ultima, ayer) - 1));

    const filas = [];
    for (const corte of CORTES) {
      const respuesta = corte === 'URL' && primeraUrl ? primeraUrl : await llamar(token, { dias, corte });
      filas.push(...normalizar(respuesta, corte));
    }
    await ejecutar('dbo.usp_Portal_ClarityDiarioGuardar', {
      clienteId: [sql.Int, clienteId],
      fecha: [sql.Date, ayer],
      dias: [sql.TinyInt, dias],
      filas: [sql.NVarChar(sql.MAX), JSON.stringify(filas)],
    });
    return { fecha: ayer, dias, filas: filas.length };
  } catch (err) {
    if (err instanceof ClarityError) {
      console.warn(`[clarity] Foto (cliente ${clienteId}) falló:`, err.message);
      await marcar(clienteId, err.tokenInvalido ? 'invalida' : 'error', err.message).catch(() => {});
    }
    throw err;
  } finally {
    enCurso.delete(clienteId);
  }
}

async function vuelta() {
  const ayer = sumarDias(hoyArgentina(), -1);
  const r = await ejecutar('dbo.usp_Portal_ClarityConexionesActivas', {});
  const pendientes = (r.recordset || []).filter(c => {
    const ultima = c.ultimaFecha ? new Date(c.ultimaFecha).toISOString().slice(0, 10) : null;
    if (ultima && ultima >= ayer) return false;
    return Date.now() - (ultimoIntento.get(c.clienteId) || 0) > REINTENTO_MS;
  });
  await enParalelo(pendientes, PARALELO, c => sincronizar(c.clienteId).catch(() => {}));
}

function iniciarSyncPeriodica() {
  const correr = () => conLease('clarity', LEASE_S, vuelta).catch(err => {
    if (!sinSql(err)) console.warn('[clarity] Vuelta falló:', err.message);
  });
  setTimeout(correr, 2 * 60 * 1000).unref();
  setInterval(correr, CADA_MS).unref();
}

// ── Resumen para la pantalla ────────────────────────────────────────────────

const senalesDe = f => (f.conDeadClick || 0) + (f.conRageClick || 0) + (f.conQuickback || 0) + (f.conErrorClick || 0);
const cada100 = (n, sesiones) => (sesiones > 0 ? Math.round((n / sesiones) * 1000) / 10 : 0);
const fechaIso = d => (d ? new Date(d).toISOString().slice(0, 10) : null);

async function resumen(clienteId, { desde, hasta }) {
  const [conexion, r] = await Promise.all([
    obtenerConexion(clienteId),
    ejecutar('dbo.usp_Portal_ClarityResumen', { clienteId: [sql.Int, clienteId], desde: [sql.Date, desde], hasta: [sql.Date, hasta] }),
  ]);
  const [tot = [], urls = [], cortes = [], porDia = []] = r.recordsets;
  const t = tot[0] || {};
  const sesiones = t.sesiones || 0;

  // Páginas con pocas visitas no entran al ranking (una sesión con un rage click
  // sería "100 % de fricción"). Si la tienda tiene poco tráfico, se afloja el piso.
  let piso = MIN_SESIONES;
  if (urls.filter(u => u.sesiones >= piso).length < 3) piso = 5;
  const paginas = urls.filter(u => u.sesiones >= piso).map(u => ({
    url: u.valor,
    sesiones: u.sesiones,
    scrollProm: u.scrollProm == null ? null : Number(u.scrollProm),
    tiempoActivoProm: u.sesiones ? Math.round(u.tiempoActivoSeg / u.sesiones) : 0,
    friccion: cada100(senalesDe(u), u.sesiones),
    rage: cada100(u.conRageClick, u.sesiones),
    dead: cada100(u.conDeadClick, u.sesiones),
    quickback: cada100(u.conQuickback, u.sesiones),
    errores: cada100(u.conErrorClick + u.conScriptError, u.sesiones),
  }));

  const corte = dim => cortes.filter(c => c.dimension === dim)
    .map(c => ({ valor: c.valor, sesiones: c.sesiones, friccion: cada100(c.senales, c.sesiones) }));

  return {
    conexion,
    piso,
    totales: {
      fotos: t.fotos || 0,
      primera: fechaIso(t.primera),
      ultima: fechaIso(t.ultima),
      sesiones,
      sesionesBot: t.sesionesBot || 0,
      scrollProm: t.scrollProm == null ? null : Number(t.scrollProm),
      tiempoActivoProm: sesiones ? Math.round((t.tiempoActivoSeg || 0) / sesiones) : 0,
      friccion: cada100(senalesDe(t), sesiones),
      rage: cada100(t.conRageClick || 0, sesiones),
      dead: cada100(t.conDeadClick || 0, sesiones),
      quickback: cada100(t.conQuickback || 0, sesiones),
      errores: cada100((t.conScriptError || 0) + (t.conErrorClick || 0), sesiones),
    },
    paginas,
    dispositivos: corte('Device'),
    canales: corte('Channel'),
    porDia: porDia.map(d => ({ fecha: fechaIso(d.fecha), dias: d.dias, sesiones: d.sesiones, friccion: cada100(d.senales, d.sesiones) })),
  };
}

module.exports = {
  ClarityError, sinSql, normalizar, proyectoDe,
  obtenerConexion, conectar, desconectar, sincronizar, iniciarSyncPeriodica, resumen,
};
