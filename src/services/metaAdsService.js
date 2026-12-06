const config = require('../config');
const { ejecutar, sql } = require('./db');
const { cifrar, descifrar } = require('./cryptoService');

// Gasto en publicidad de Meta (Facebook / Instagram) para el Dashboard.
// Cada Cliente conecta su cuenta publicitaria (act_XXXX) con un token que tenga
// el permiso ads_read sobre esa cuenta (ej. un usuario del sistema de su Business
// Manager). Si no carga token, se prueba con el del Tech Provider
// (WHATSAPP_ACCESS_TOKEN), que sirve si la cuenta está compartida con ese Business.
// Se guarda el gasto por campaña y por día en MetaAdsDiario.

const BASE = `https://graph.facebook.com/${config.meta.apiVersion}`;
const TIMEOUT_MS = 30 * 1000;
const MAX_DIAS_POR_PEDIDO = 31; // Meta responde mejor con rangos cortos y time_increment=1

// Orden de preferencia: la primera que venga es la que se usa.
const TIPOS_COMPRA = ['omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase', 'onsite_web_purchase'];
const TIPO_CONVERSACION = 'onsite_conversion.messaging_conversation_started_7d';

class MetaAdsError extends Error {
  constructor(message, { tokenInvalido = false, ilegible = false, limitado = false, codigo = null, original = null } = {}) {
    super(message);
    this.original = original; // el texto de Meta, para los logs
    this.name = 'MetaAdsError';
    this.tokenInvalido = tokenInvalido;
    this.ilegible = ilegible;
    this.limitado = limitado;
    this.codigo = codigo;
  }
}

const MSG_ILEGIBLE = 'No se pudo leer el token guardado. Volvé a conectar la cuenta.';

// La base es compartida entre entornos (Railway y `npm run dev` local): si uno
// tiene otra TOKEN_ENC_KEY / SESSION_SECRET no puede leer el token que guardó el
// otro. Eso es un problema de ese servidor, no de la conexión: nunca se guarda
// como error en la base (si no, un entorno le "rompía" la conexión al otro).
function tokenLegible(tokenEnc) {
  if (!tokenEnc) return true;
  try { return Boolean(descifrar(tokenEnc)); } catch { return false; }
}

// Error de lectura que quedó guardado de antes (por otro entorno o versión):
// si acá el token se lee bien, no vale.
const errorDeLecturaViejo = c => c.estado === 'error' && /no se pudo leer el token/i.test(c.ultimoError || '') && tokenLegible(c.tokenEnc);

function normalizarCuenta(valor) {
  const id = String(valor || '').trim().replace(/^act_/i, '');
  return /^\d{5,25}$/.test(id) ? id : null;
}

async function llamarUnaVez(url, token, { method, body, timeoutMs }) {
  let res;
  try {
    res = await fetch(url, {
      method,
      body: body ?? undefined,
      signal: AbortSignal.timeout(timeoutMs),
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch (err) {
    throw new MetaAdsError(`No se pudo conectar con Meta: ${err.message}`);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.error) {
    const e = data?.error || {};
    // 190 = token vencido o inválido; 200/10/100 con permisos = sin acceso a la cuenta.
    const tokenInvalido = e.code === 190 || e.code === 102;
    const limitado = [4, 17, 613, 80004].includes(e.code);
    const escribe = method !== 'GET';
    let msg = e.error_user_msg || e.message || `Meta respondió HTTP ${res.status}`;
    if (e.error_user_title && e.error_user_msg) msg = `${e.error_user_title}: ${e.error_user_msg}`;
    if (e.code === 190) msg = 'El acceso a Meta venció o no es válido. Volvé a conectar la cuenta.';
    else if (e.code === 200 || e.code === 10 || /permission|ads_read|ads_management/i.test(e.message || '')) {
      msg = escribe
        ? 'Falta permiso para crear o cambiar anuncios en esa cuenta (hace falta ads_management). Volvé a conectar Meta.'
        : 'El token no tiene permiso para ver esa cuenta publicitaria (hace falta ads_read sobre la cuenta).';
    } else if (limitado) {
      msg = 'Meta está limitando las consultas de esta cuenta. Probá de nuevo en unos minutos.';
    }
    throw new MetaAdsError(msg, { tokenInvalido, limitado, codigo: e.code ?? null, original: e.message || null });
  }
  return data;
}

// Con límite de consultas (4, 17, 613, 80004) Meta no hizo nada: se puede reintentar
// sin miedo a duplicar, también en un POST.
const ESPERAS_REINTENTO_MS = [3000, 10000];

async function llamar(url, token, { method = 'GET', body = null, timeoutMs = TIMEOUT_MS } = {}) {
  for (let intento = 0; ; intento++) {
    try {
      return await llamarUnaVez(url, token, { method, body, timeoutMs });
    } catch (err) {
      if (!err.limitado || intento >= ESPERAS_REINTENTO_MS.length) throw err;
      await new Promise(r => setTimeout(r, ESPERAS_REINTENTO_MS[intento]));
    }
  }
}

function url(path, params) {
  return `${BASE}/${path}?${new URLSearchParams(params)}`;
}

// Parámetros de la Graph API: los objetos y listas van como JSON.
function aForm(params = {}) {
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    form.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  }
  return form;
}

// graph('GET', 'act_1/campaigns', { fields }, token) | graph('POST', 'act_1/ads', { ... }, token)
// Un FormData (subida de archivos) va tal cual.
function graph(method, path, params, token, { base = BASE, timeoutMs } = {}) {
  if (method === 'GET') return llamar(`${base}/${path}?${aForm(params)}`, token, { timeoutMs });
  const body = params instanceof FormData ? params : aForm(params);
  return llamar(`${base}/${path}`, token, { method, body, timeoutMs });
}

// ── Conexión ────────────────────────────────────────────────────────────────

async function obtenerConexionInterna(clienteId) {
  const r = await ejecutar('dbo.usp_Portal_MetaAdsConexionObtener', { clienteId: [sql.Int, clienteId] });
  return r.recordset[0] ?? null;
}

// Permisos concedidos al conectar (MetaAdsConexiones.permisos, separados por coma).
// Para lanzar anuncios hace falta ads_management; los que conectaron solo para el
// Dashboard (ads_read) tienen que volver a conectar.
const listaPermisos = c => String(c?.permisos || '').split(',').map(p => p.trim()).filter(Boolean);
const puedeLanzar = c => listaPermisos(c).includes('ads_management');

// Lo que puede ver el navegador (sin token).
async function obtenerConexion(clienteId) {
  const c = await obtenerConexionInterna(clienteId);
  if (!c) return null;
  const { tokenEnc, ...resto } = c;
  const extra = { tokenPropio: Boolean(tokenEnc), permisos: listaPermisos(c), puedeLanzar: puedeLanzar(c) };
  if (!tokenLegible(tokenEnc)) return { ...resto, ...extra, estado: 'error', ultimoError: MSG_ILEGIBLE, tokenPropio: false, tokenIlegible: true, puedeLanzar: false };
  if (errorDeLecturaViejo(c)) return { ...resto, ...extra, estado: 'activa', ultimoError: null };
  return { ...resto, ...extra };
}

const sinProcedure = err => /Could not find stored procedure/i.test(err?.message || '');

// Guarda qué permisos le dio la persona a la app (me/permissions). Sin el SQL
// nuevo no hace nada: el Dashboard sigue andando igual.
async function guardarPermisos(clienteId, token) {
  let permisos = '';
  try {
    const r = await llamar(url('me/permissions', { limit: '100' }), token);
    permisos = (r.data || []).filter(p => p.status === 'granted').map(p => p.permission).join(',');
  } catch (err) {
    console.warn(`[meta-ads] No se pudieron leer los permisos (cliente ${clienteId}):`, err.message);
    return;
  }
  try {
    await ejecutar('dbo.usp_Portal_MetaAdsPermisosGuardar', {
      clienteId: [sql.Int, clienteId],
      permisos: [sql.NVarChar(1000), permisos.slice(0, 1000)],
    });
  } catch (err) {
    if (!sinProcedure(err)) throw err;
  }
}

function tokenDe(conexion) {
  if (conexion.tokenEnc) {
    try { return descifrar(conexion.tokenEnc); } catch (err) {
      console.warn('[meta-ads] No se pudo descifrar el token guardado (¿TOKEN_ENC_KEY distinta en este entorno?):', err.message);
      throw new MetaAdsError(MSG_ILEGIBLE, { tokenInvalido: true, ilegible: true });
    }
  }
  if (!config.meta.whatsappToken) throw new MetaAdsError('Falta el token de Meta. Cargalo al conectar la cuenta.', { tokenInvalido: true });
  return config.meta.whatsappToken;
}

// Prueba el token contra la cuenta y la guarda. Sin token nuevo: si ya había uno
// para esa misma cuenta lo conserva; si no, usa el del Tech Provider.
async function conectar(clienteId, { adAccountId, token, expiraSeg = null }) {
  const cuenta = normalizarCuenta(adAccountId);
  if (!cuenta) throw new MetaAdsError('Revisá el ID de la cuenta publicitaria (son solo números, ej. act_1234567890).');
  const anterior = await obtenerConexionInterna(clienteId);
  let tokenEnc = null;
  let tokenUsado;
  let mismoToken = false;
  const nuevo = String(token || '').trim();
  if (nuevo) {
    if (nuevo.length < 20 || /\s/.test(nuevo)) throw new MetaAdsError('El token no parece válido.');
    tokenUsado = nuevo;
    tokenEnc = cifrar(nuevo);
  } else if (anterior?.tokenEnc && anterior.adAccountId === cuenta) {
    if (!tokenLegible(anterior.tokenEnc)) {
      throw new MetaAdsError('El token guardado no se puede leer: pegalo de nuevo o usá "Conectar con Facebook".');
    }
    tokenEnc = anterior.tokenEnc;
    tokenUsado = tokenDe(anterior);
    mismoToken = true;
  } else {
    tokenUsado = tokenDe({ tokenEnc: null });
  }

  const info = await llamar(url(`act_${cuenta}`, { fields: 'name,currency,timezone_name,account_status' }), tokenUsado);
  await ejecutar('dbo.usp_Portal_MetaAdsConexionGuardar', {
    clienteId: [sql.Int, clienteId],
    adAccountId: [sql.NVarChar(40), cuenta],
    tokenEnc: [sql.NVarChar(2000), tokenEnc],
    nombreCuenta: [sql.NVarChar(255), info.name ? String(info.name).slice(0, 255) : null],
    moneda: [sql.NVarChar(10), info.currency || null],
    zonaHoraria: [sql.NVarChar(100), info.timezone_name || null],
    tokenExpiraSeg: [sql.Int, expiraSeg ? Math.round(expiraSeg) : null],
    mismoToken: [sql.Bit, mismoToken],
  });
  await guardarPermisos(clienteId, tokenUsado);
  return { nombreCuenta: info.name, moneda: info.currency, activa: info.account_status === 1 };
}

// ── OAuth ("Conectar con Facebook") ─────────────────────────────────────────
// Necesita META_APP_ID + META_APP_SECRET (una app de Meta con Facebook Login).
// Una sola conexión sirve para el Dashboard (leer el gasto) y para la sección
// Meta Ads (crear campañas, subir creativos, vistas previas): por eso pide todos
// los permisos. Para cuentas de otros negocios, cada uno con acceso avanzado
// (App Review). Con META_ADS_CONFIG_ID (Facebook Login for Business) los permisos
// salen de esa configuración: tienen que estar todos los de PERMISOS_OAUTH.
// El token de usuario se canjea por uno largo (~60 días).

const PERMISOS_OAUTH = [
  'ads_management', // crear y cambiar campañas, conjuntos, anuncios; subir imágenes y videos
  'ads_read', // gasto y resultados (Dashboard, gestor de campañas)
  'business_management', // cuentas publicitarias y píxeles del Business
  'pages_show_list', // elegir la página de Facebook que firma los anuncios
  'pages_read_engagement', // publicaciones de la página (relanzar por Post ID)
  'instagram_basic', // cuenta de Instagram de la página y sus publicaciones
];

const oauthDisponible = () => Boolean(config.meta.appId && config.meta.appSecret);

function urlAutorizacion({ state, redirectUri }) {
  const params = new URLSearchParams({ client_id: config.meta.appId, redirect_uri: redirectUri, state, response_type: 'code' });
  if (config.meta.adsConfigId) params.set('config_id', config.meta.adsConfigId);
  else params.set('scope', PERMISOS_OAUTH.join(','));
  return `https://www.facebook.com/${config.meta.apiVersion}/dialog/oauth?${params}`;
}

async function canjearCodigo({ code, redirectUri }) {
  const corto = await llamar(url('oauth/access_token', {
    client_id: config.meta.appId, client_secret: config.meta.appSecret, redirect_uri: redirectUri, code,
  }), '');
  if (!corto?.access_token) throw new MetaAdsError('Meta no devolvió el token.');
  // Token largo (~60 días). Los de "Facebook Login for Business" con usuario del
  // sistema ya no vencen y el canje puede fallar: se usa el que vino.
  try {
    const largo = await llamar(url('oauth/access_token', {
      grant_type: 'fb_exchange_token', client_id: config.meta.appId, client_secret: config.meta.appSecret, fb_exchange_token: corto.access_token,
    }), '');
    if (largo?.access_token) return { token: largo.access_token, expiraSeg: largo.expires_in || null };
  } catch { /* se queda con el corto */ }
  return { token: corto.access_token, expiraSeg: corto.expires_in || null };
}

// Para los logs cuando falla el OAuth: tipo de token, permisos y a qué activos
// alcanza cada uno (granular_scopes.target_ids). Nunca tira.
async function describirToken(token) {
  try {
    const r = await llamar(url('debug_token', { input_token: token }), `${config.meta.appId}|${config.meta.appSecret}`);
    const d = r.data || {};
    const alcance = (d.granular_scopes || []).map(g => `${g.scope}${g.target_ids ? `[${g.target_ids.join(',')}]` : ''}`).join(' ');
    return `tipo=${d.type} usuario=${d.user_id} valido=${d.is_valid} vence=${d.expires_at} permisos: ${alcance}`;
  } catch (err) {
    return `debug_token falló: ${err.original || err.message}`;
  }
}

// Cuentas publicitarias que puede ver el token.
async function cuentasDe(token) {
  const cuentas = [];
  let siguiente = url('me/adaccounts', { fields: 'account_id,name,currency,account_status,business{name}', limit: '200' });
  for (let paginas = 0; siguiente && paginas < 10; paginas++) {
    const data = await llamar(siguiente, token);
    for (const c of data.data || []) {
      cuentas.push({
        id: String(c.account_id || '').replace(/^act_/, ''),
        nombre: c.name || `act_${c.account_id}`,
        moneda: c.currency || null,
        activa: c.account_status === 1,
        negocio: c.business?.name || null,
      });
    }
    siguiente = data.paging?.next || null;
  }
  return cuentas.filter(c => normalizarCuenta(c.id));
}

async function desconectar(clienteId) {
  await ejecutar('dbo.usp_Portal_MetaAdsConexionCambiar', { clienteId: [sql.Int, clienteId], accion: [sql.VarChar(10), 'eliminar'] });
}

async function marcarError(clienteId, error) {
  await ejecutar('dbo.usp_Portal_MetaAdsConexionCambiar', {
    clienteId: [sql.Int, clienteId],
    accion: [sql.VarChar(10), 'error'],
    error: [sql.NVarChar(1000), String(error).slice(0, 1000)],
  });
}

// ── Sección Meta Ads: cuenta lista para escribir y sus ajustes ──────────────

// Cuenta y token de un Cliente. `escribir`: hace falta ads_management (lanzar,
// subir, pausar). Tira MetaAdsError con codigo 'sin_conexion' | 'sin_permiso'.
async function contexto(clienteId, { escribir = true } = {}) {
  const c = await obtenerConexionInterna(clienteId);
  if (!c) throw new MetaAdsError('Conectá tu cuenta de Meta para usar esta sección.', { codigo: 'sin_conexion' });
  if (escribir && !puedeLanzar(c)) {
    throw new MetaAdsError('Volvé a conectar Meta y aceptá todos los permisos para lanzar anuncios.', { codigo: 'sin_permiso' });
  }
  return { conexion: c, cuenta: `act_${c.adAccountId}`, token: tokenDe(c) };
}

// Una campaña / conjunto / anuncio que llega del navegador tiene que ser de la
// cuenta del Cliente (con el token de una agencia se podría tocar la de otro).
async function delaCuenta(ctx, objetoId, campos = '') {
  const id = String(objetoId || '');
  if (!/^\d{5,25}$/.test(id)) throw new MetaAdsError('No encontramos eso en tu cuenta publicitaria.', { codigo: 'no_encontrado' });
  const o = await graph('GET', id, { fields: ['account_id', campos].filter(Boolean).join(',') }, ctx.token)
    .catch(() => { throw new MetaAdsError('No encontramos eso en tu cuenta publicitaria.', { codigo: 'no_encontrado' }); });
  if (String(o.account_id || '') !== String(ctx.conexion.adAccountId)) {
    throw new MetaAdsError('No encontramos eso en tu cuenta publicitaria.', { codigo: 'no_encontrado' });
  }
  return o;
}

// Páginas (con su Instagram) que puede usar la cuenta publicitaria, y sus píxeles.
async function opciones(clienteId) {
  const { cuenta, token } = await contexto(clienteId, { escribir: false });
  const camposPagina = 'id,name,picture{url},instagram_business_account{id,username,profile_picture_url}';
  const [promo, propias, pixeles] = await Promise.all([
    graph('GET', `${cuenta}/promote_pages`, { fields: camposPagina, limit: 100 }, token).catch(() => ({ data: [] })),
    graph('GET', 'me/accounts', { fields: camposPagina, limit: 100 }, token).catch(() => ({ data: [] })),
    graph('GET', `${cuenta}/adspixels`, { fields: 'id,name,last_fired_time', limit: 100 }, token).catch(() => ({ data: [] })),
  ]);
  const paginas = new Map();
  for (const p of [...(promo.data || []), ...(propias.data || [])]) {
    if (paginas.has(p.id)) continue;
    paginas.set(p.id, {
      id: p.id,
      nombre: p.name,
      foto: p.picture?.data?.url || null,
      instagram: p.instagram_business_account
        ? { id: p.instagram_business_account.id, usuario: p.instagram_business_account.username || null, foto: p.instagram_business_account.profile_picture_url || null }
        : null,
    });
  }
  return {
    paginas: [...paginas.values()],
    pixeles: (pixeles.data || []).map(p => ({ id: p.id, nombre: p.name, ultimoUso: p.last_fired_time || null })),
  };
}

const PAIS = /^[A-Z]{2}$/;

// Guarda página / Instagram / píxel / país / UTM. Solo acepta lo que devuelve opciones().
async function guardarAjustes(clienteId, datos) {
  const { paginas, pixeles } = await opciones(clienteId);
  const pagina = paginas.find(p => p.id === String(datos.paginaId || ''));
  if (!pagina) throw new MetaAdsError('Elegí una página de Facebook de la lista.');
  const instagram = datos.instagramId && pagina.instagram?.id === String(datos.instagramId) ? pagina.instagram : null;
  const pixel = datos.pixelId ? pixeles.find(p => p.id === String(datos.pixelId)) : null;
  if (datos.pixelId && !pixel) throw new MetaAdsError('Elegí un píxel de la lista.');
  const pais = String(datos.paisDefecto || 'AR').toUpperCase();
  await ejecutar('dbo.usp_Portal_MetaAdsAjustesGuardar', {
    clienteId: [sql.Int, clienteId],
    paginaId: [sql.NVarChar(40), pagina.id],
    paginaNombre: [sql.NVarChar(255), String(pagina.nombre || '').slice(0, 255)],
    instagramId: [sql.NVarChar(40), instagram?.id || null],
    instagramUsuario: [sql.NVarChar(100), instagram?.usuario || null],
    pixelId: [sql.NVarChar(40), pixel?.id || null],
    pixelNombre: [sql.NVarChar(255), pixel ? String(pixel.nombre || '').slice(0, 255) : null],
    paisDefecto: [sql.Char(2), PAIS.test(pais) ? pais : 'AR'],
    urlTagsDefecto: [sql.NVarChar(500), String(datos.urlTagsDefecto || '').trim().slice(0, 500) || null],
  });
}

// ── Insights ────────────────────────────────────────────────────────────────

const numero = v => (v == null || v === '' || Number.isNaN(Number(v)) ? 0 : Number(v));

function accion(lista, tipos) {
  for (const t of tipos) {
    const a = (lista || []).find(x => x.action_type === t);
    if (a) return numero(a.value);
  }
  return 0;
}

function sumarDias(iso, dias) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

// "Hoy" en la zona de la cuenta publicitaria (Meta no acepta un until futuro).
function hoyDeCuenta(conexion) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: conexion.zonaHoraria || 'America/Argentina/Buenos_Aires' }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
  }
}

async function insights(conexion, desde, hasta) {
  const token = tokenDe(conexion);
  const filas = [];
  let siguiente = url(`act_${conexion.adAccountId}/insights`, {
    level: 'campaign',
    time_increment: '1',
    time_range: JSON.stringify({ since: desde, until: hasta }),
    fields: 'campaign_id,campaign_name,spend,impressions,clicks,actions,action_values',
    limit: '500',
  });
  for (let paginas = 0; siguiente && paginas < 50; paginas++) {
    const data = await llamar(siguiente, token);
    for (const f of data.data || []) {
      filas.push({
        fecha: f.date_start,
        campaniaId: String(f.campaign_id || 'sin-campania'),
        campania: f.campaign_name ? String(f.campaign_name).slice(0, 255) : null,
        gasto: numero(f.spend),
        impresiones: numero(f.impressions),
        clics: numero(f.clicks),
        compras: Math.round(accion(f.actions, TIPOS_COMPRA)),
        valorCompras: accion(f.action_values, TIPOS_COMPRA),
        conversaciones: Math.round(accion(f.actions, [TIPO_CONVERSACION])),
      });
    }
    siguiente = data.paging?.next || null;
  }
  return filas;
}

// Trae y guarda [desde, hasta] de a tramos de un mes.
async function sincronizarRango(clienteId, conexion, desde, hasta) {
  const hoy = hoyDeCuenta(conexion);
  const tope = hasta > hoy ? hoy : hasta;
  for (let inicio = desde; inicio <= tope; inicio = sumarDias(inicio, MAX_DIAS_POR_PEDIDO)) {
    const fin = [sumarDias(inicio, MAX_DIAS_POR_PEDIDO - 1), tope].sort()[0];
    const filas = await insights(conexion, inicio, fin);
    await ejecutar('dbo.usp_Portal_MetaAdsDiarioGuardar', {
      clienteId: [sql.Int, clienteId],
      desde: [sql.Date, inicio],
      hasta: [sql.Date, fin],
      filas: [sql.NVarChar(sql.MAX), JSON.stringify(filas)],
    });
  }
}

const REFRESCO_MS = 15 * 60 * 1000;
const DIAS_A_REFRESCAR = 3; // Meta sigue ajustando los últimos días (atribución)

// Una conexión con error se vuelve a probar cada tanto (el error puede ser
// pasajero: Meta caído, límite de consultas, un arranque con otra clave...). Si
// la sync sale bien, usp_Portal_MetaAdsDiarioGuardar la vuelve a 'activa'.
const REINTENTO_ERROR_MS = 30 * 60 * 1000;
const ultimoIntento = new Map(); // clienteId → ms del último intento fallido

const puedeReintentar = clienteId => Date.now() - (ultimoIntento.get(clienteId) || 0) > REINTENTO_ERROR_MS;

// Se asegura de tener [desde, hoy] guardado: completa lo que falta hacia atrás y
// refresca los últimos días si pasó un rato. `forzar` refresca aunque sea reciente.
async function sincronizar(clienteId, desdeNecesario, { forzar = false } = {}) {
  const conexion = await obtenerConexionInterna(clienteId);
  if (!conexion) return false;
  const conError = conexion.estado === 'error' && !errorDeLecturaViejo(conexion);
  if (conError && !forzar && !puedeReintentar(clienteId)) return false;
  if (conError || conexion.estado === 'error') forzar = true; // reintento: refresca aunque la última sync sea reciente
  const hoy = hoyDeCuenta(conexion);
  const syncDesde = conexion.syncDesde ? new Date(conexion.syncDesde).toISOString().slice(0, 10) : null;
  const ultima = conexion.ultimaSync ? new Date(conexion.ultimaSync).getTime() + 3 * 3600 * 1000 : 0; // hora Argentina → UTC
  try {
    let hizoAlgo = false;
    if (!syncDesde) {
      await sincronizarRango(clienteId, conexion, desdeNecesario, hoy);
      return true;
    }
    if (desdeNecesario < syncDesde) {
      await sincronizarRango(clienteId, conexion, desdeNecesario, sumarDias(syncDesde, -1));
      hizoAlgo = true;
    }
    if (forzar || Date.now() - ultima > REFRESCO_MS) {
      await sincronizarRango(clienteId, conexion, [sumarDias(hoy, -DIAS_A_REFRESCAR), syncDesde].sort().pop(), hoy);
      hizoAlgo = true;
    }
    ultimoIntento.delete(clienteId);
    return hizoAlgo;
  } catch (err) {
    ultimoIntento.set(clienteId, Date.now());
    if (!err.ilegible) await marcarError(clienteId, err.message).catch(() => {});
    throw err;
  }
}

function necesitaSync(clienteId, conexion, desdeNecesario) {
  if (!conexion) return false;
  if (conexion.estado === 'error') return !conexion.tokenIlegible && puedeReintentar(clienteId);
  const syncDesde = conexion.syncDesde ? new Date(conexion.syncDesde).toISOString().slice(0, 10) : null;
  const ultima = conexion.ultimaSync ? new Date(conexion.ultimaSync).getTime() + 3 * 3600 * 1000 : 0;
  return !syncDesde || desdeNecesario < syncDesde || Date.now() - ultima > REFRESCO_MS;
}

module.exports = {
  MetaAdsError,
  describirToken,
  BASE,
  TIPOS_COMPRA,
  TIPO_CONVERSACION,
  graph,
  numero,
  accion,
  tokenDe,
  sinProcedure,
  obtenerConexionInterna,
  puedeLanzar,
  contexto,
  delaCuenta,
  opciones,
  guardarAjustes,
  normalizarCuenta,
  obtenerConexion,
  conectar,
  desconectar,
  oauthDisponible,
  urlAutorizacion,
  canjearCodigo,
  cuentasDe,
  sincronizar,
  necesitaSync,
};
