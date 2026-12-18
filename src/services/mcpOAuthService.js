const crypto = require('crypto');
const { ejecutar, sql } = require('./db');
const usuarios = require('./usuarioService');
const permisos = require('./permisoService');

// OAuth 2.1 del conector MCP (Claude, ChatGPT, Gemini, Grok…). Ver docs/FUNCIONES.md › Asistentes de IA (MCP).
// - Claude se registra solo (Dynamic Client Registration, RFC 7591).
// - El usuario autoriza en /autorizar del portal (con su sesión): sale un código
//   de un solo uso (10 min) atado a PKCE S256.
// - El código se canjea por un access token (1 h) y un refresh token (60 días,
//   rota en cada uso). En la base solo queda el SHA-256 de cada uno.
// - Claude actúa COMO el usuario que autorizó: sus permisos se leen en cada
//   pedido, así que cambiarle el perfil, desactivarlo o cambiarle la contraseña
//   aplica enseguida (la contraseña corta la conexión).

const ACCESS_MINUTOS = 60;
const REFRESH_DIAS = 60;
const CACHE_MS = 30 * 1000;

const hashDe = v => crypto.createHash('sha256').update(String(v)).digest('hex');
const aleatorio = (prefijo, bytes = 32) => `${prefijo}${crypto.randomBytes(bytes).toString('base64url')}`;
const iguales = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

class ErrorOAuth extends Error {
  constructor(error, descripcion, status = 400) {
    super(descripcion);
    this.error = error;
    this.descripcion = descripcion;
    this.status = status;
  }
}

// ── Aplicaciones (registro dinámico) ────────────────────────────────────────

// https en cualquier dominio; http solo en la propia PC (Claude Desktop, Claude Code, inspectores);
// y el esquema propio de apps de escritorio conocidas (RFC 8252; PKCE es obligatorio igual).
const ESQUEMAS_APPS = ['cursor:', 'windsurf:', 'vscode:', 'vscode-insiders:'];
function redirectValida(uri) {
  if (typeof uri !== 'string' || uri.length > 2000) return false;
  let u;
  try { u = new URL(uri); } catch { return false; }
  if (u.hash) return false;
  if (u.protocol === 'https:' || ESQUEMAS_APPS.includes(u.protocol)) return true;
  return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
}

async function registrarApp(body = {}) {
  const redirects = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (!redirects.length || redirects.length > 10 || !redirects.every(redirectValida)) {
    throw new ErrorOAuth('invalid_redirect_uri', 'redirect_uris: hace falta al menos una URL https (o http://localhost)');
  }
  const metodo = body.token_endpoint_auth_method || 'none';
  if (!['none', 'client_secret_post', 'client_secret_basic'].includes(metodo)) {
    throw new ErrorOAuth('invalid_client_metadata', 'token_endpoint_auth_method no soportado');
  }
  const grants = Array.isArray(body.grant_types) ? body.grant_types : ['authorization_code', 'refresh_token'];
  if (!grants.every(g => g === 'authorization_code' || g === 'refresh_token')) {
    throw new ErrorOAuth('invalid_client_metadata', 'grant_types soportados: authorization_code y refresh_token');
  }
  const nombre = typeof body.client_name === 'string' ? body.client_name.trim().slice(0, 200) : '';
  const clientId = aleatorio('mcp_', 24);
  const secret = metodo === 'none' ? null : aleatorio('mcps_', 32);
  await ejecutar('dbo.usp_Portal_McpAppRegistrar', {
    clientId: [sql.VarChar(64), clientId],
    secretHash: [sql.Char(64), secret ? hashDe(secret) : null],
    nombre: [sql.NVarChar(200), nombre || null],
    redirectUris: [sql.NVarChar(sql.MAX), JSON.stringify(redirects)],
  });
  return {
    client_id: clientId,
    ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: nombre || undefined,
    redirect_uris: redirects,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: metodo,
  };
}

const apps = new Map(); // clientId -> app (no cambian nunca)
async function obtenerApp(clientId) {
  if (typeof clientId !== 'string' || !/^mcp_[A-Za-z0-9_-]{20,60}$/.test(clientId)) return null;
  if (apps.has(clientId)) return apps.get(clientId);
  const r = await ejecutar('dbo.usp_Portal_McpAppObtener', { clientId: [sql.VarChar(64), clientId] });
  const fila = r.recordset[0];
  if (!fila) return null;
  let redirectUris = [];
  try { redirectUris = JSON.parse(fila.redirectUris); } catch { /* queda vacía */ }
  const app = { clientId: fila.clientId, secretHash: fila.secretHash, nombre: fila.nombre, redirectUris };
  apps.set(clientId, app);
  if (apps.size > 2000) apps.delete(apps.keys().next().value);
  return app;
}

// Si la app tiene secret, tiene que venir y coincidir.
function autenticarApp(app, secret) {
  if (!app.secretHash) return true;
  return typeof secret === 'string' && iguales(hashDe(secret), app.secretHash);
}

// ── Autorización ────────────────────────────────────────────────────────────

const CHALLENGE = /^[A-Za-z0-9_-]{43,128}$/;
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

// Los parámetros de /oauth/authorize (los repite la pantalla del portal).
// { app, redirectUri, codeChallenge, state } o { error, descripcion }.
async function validarSolicitud(p = {}) {
  const app = await obtenerApp(p.client_id);
  if (!app) return { error: 'invalid_client', descripcion: 'Esta Aplicación No Está Registrada: Volvé A Conectar Desde Tu Asistente De IA' };
  if (typeof p.redirect_uri !== 'string' || !app.redirectUris.includes(p.redirect_uri)) {
    return { error: 'invalid_request', descripcion: 'La Dirección De Vuelta No Coincide: Volvé A Conectar Desde Tu Asistente De IA' };
  }
  if (p.response_type !== 'code') return { error: 'unsupported_response_type', descripcion: 'Pedido De Autorización Inválido' };
  if (p.code_challenge_method !== 'S256' || !CHALLENGE.test(String(p.code_challenge || ''))) {
    return { error: 'invalid_request', descripcion: 'Pedido De Autorización Inválido (Falta PKCE)' };
  }
  const state = typeof p.state === 'string' ? p.state.slice(0, 2000) : undefined;
  return { app, redirectUri: p.redirect_uri, codeChallenge: p.code_challenge, state };
}

// ¿A dónde vuelve el código y es de quien dice ser? El nombre lo pone la propia app al
// registrarse (cualquiera puede registrar una llamada "Claude" que devuelve a su sitio y
// mandarle el link a un usuario): la pantalla /autorizar muestra el sitio de vuelta,
// avisa si no es de una IA conocida y no deja permitir si el nombre se hace pasar por una.
// `dominios`: los de esa IA (vuelve ahí = verificada). `familia`: otros de la misma empresa
// (no se bloquean, pero se avisa: en google.com cualquiera publica una página).
const MARCAS = [
  { nombre: 'Claude', palabras: ['claude', 'anthropic'], dominios: ['claude.ai', 'claude.com', 'anthropic.com'] },
  { nombre: 'ChatGPT', palabras: ['chatgpt', 'openai'], dominios: ['chatgpt.com', 'openai.com'] },
  { nombre: 'Gemini', palabras: ['gemini'], dominios: ['gemini.google.com'], familia: ['google.com'] },
  { nombre: 'Grok', palabras: ['grok', 'xai'], dominios: ['grok.com', 'x.ai'], familia: ['x.com'] },
  { nombre: 'Perplexity', palabras: ['perplexity'], dominios: ['perplexity.ai'] },
];
const enDominio = (host, d) => host === d || host.endsWith(`.${d}`);
const enAlguno = (host, lista = []) => lista.some(d => enDominio(host, d));

// { destino, tipo: 'conocida' | 'local' | 'desconocida' | 'suplantacion', marca }
function origenDe(app, redirectUri) {
  const u = new URL(redirectUri);
  const nombre = String(app.nombre || '').toLowerCase();
  const dice = MARCAS.find(m => m.palabras.some(p => new RegExp(`\\b${p}\\b`).test(nombre)));
  if (u.protocol !== 'https:') {
    // http://localhost o el esquema de una app de escritorio: un programa de esta misma computadora.
    return { destino: u.protocol === 'http:' ? 'esta computadora' : `la app ${u.protocol.slice(0, -1)}`, tipo: 'local', marca: dice?.nombre ?? null };
  }
  const host = u.hostname.toLowerCase();
  const es = MARCAS.find(m => enAlguno(host, m.dominios));
  if (dice && dice !== es && !enAlguno(host, dice.familia)) return { destino: host, tipo: 'suplantacion', marca: dice.nombre };
  return { destino: host, tipo: es ? 'conocida' : 'desconocida', marca: es?.nombre ?? null };
}

function urlDeVuelta(redirectUri, params) {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) u.searchParams.set(k, v);
  return u.toString();
}

async function crearCodigo({ clientId, usuarioId, clienteId, redirectUri, codeChallenge, passwordMarca }) {
  const code = aleatorio('mcpc_', 32);
  await ejecutar('dbo.usp_Portal_McpCodigoCrear', {
    codigoHash: [sql.Char(64), hashDe(code)],
    clientId: [sql.VarChar(64), clientId],
    usuarioId: [sql.Int, usuarioId],
    clienteId: [sql.Int, clienteId],
    redirectUri: [sql.NVarChar(2000), redirectUri],
    codeChallenge: [sql.VarChar(128), codeChallenge],
    passwordMarca: [sql.NVarChar(40), passwordMarca],
  });
  return code;
}

// ── Tokens ──────────────────────────────────────────────────────────────────

function respuestaTokens(access, refresh) {
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_MINUTOS * 60, refresh_token: refresh, scope: 'portal' };
}

// El usuario sigue pudiendo usar Claude en ese Cliente (activo, misma contraseña, permiso).
async function usuarioHabilitado(usuarioId, clienteId, passwordMarca) {
  const estado = await usuarios.estadoSesion(usuarioId);
  if (!estado || !estado.activo) return false;
  if (estado.rol !== 'admin' && estado.clienteId !== clienteId) return false;
  if ((estado.passwordCambiadaEn ?? null) !== (passwordMarca ?? null)) return false;
  return permisos.nivel(estado.permisos, 'claude') >= permisos.VER;
}

async function canjearCodigo({ code, clientId, clientSecret, redirectUri, codeVerifier }) {
  const app = await obtenerApp(clientId);
  if (!app || !autenticarApp(app, clientSecret)) throw new ErrorOAuth('invalid_client', 'Cliente OAuth inválido', 401);
  if (typeof code !== 'string' || !code || code.length > 200) throw new ErrorOAuth('invalid_grant', 'Código inválido');
  if (!VERIFIER.test(String(codeVerifier || ''))) throw new ErrorOAuth('invalid_grant', 'code_verifier inválido');
  const r = await ejecutar('dbo.usp_Portal_McpCodigoConsumir', { codigoHash: [sql.Char(64), hashDe(code)] });
  const c = r.recordset[0];
  if (!c || c.clientId !== clientId) throw new ErrorOAuth('invalid_grant', 'El código venció, ya se usó o es de otra aplicación');
  if (redirectUri !== undefined && redirectUri !== c.redirectUri) throw new ErrorOAuth('invalid_grant', 'redirect_uri no coincide');
  const calculado = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  if (!iguales(calculado, c.codeChallenge)) throw new ErrorOAuth('invalid_grant', 'PKCE inválido');
  if (!(await usuarioHabilitado(c.usuarioId, c.clienteId, c.passwordMarca))) throw new ErrorOAuth('invalid_grant', 'El usuario ya no puede conectar asistentes de IA');

  const access = aleatorio('ryu_at_');
  const refresh = aleatorio('ryu_rt_');
  await ejecutar('dbo.usp_Portal_McpConexionCrear', {
    clienteId: [sql.Int, c.clienteId],
    usuarioId: [sql.Int, c.usuarioId],
    clientId: [sql.VarChar(64), clientId],
    nombreApp: [sql.NVarChar(200), app.nombre || 'Asistente de IA'],
    accessHash: [sql.Char(64), hashDe(access)],
    accessMinutos: [sql.Int, ACCESS_MINUTOS],
    refreshHash: [sql.Char(64), hashDe(refresh)],
    refreshDias: [sql.Int, REFRESH_DIAS],
    passwordMarca: [sql.NVarChar(40), c.passwordMarca],
  });
  return respuestaTokens(access, refresh);
}

async function renovar({ refreshToken, clientId, clientSecret }) {
  const app = await obtenerApp(clientId);
  if (!app || !autenticarApp(app, clientSecret)) throw new ErrorOAuth('invalid_client', 'Cliente OAuth inválido', 401);
  if (typeof refreshToken !== 'string' || !/^ryu_rt_[A-Za-z0-9_-]{40,60}$/.test(refreshToken)) throw new ErrorOAuth('invalid_grant', 'refresh_token inválido');
  const access = aleatorio('ryu_at_');
  const refresh = aleatorio('ryu_rt_');
  const r = await ejecutar('dbo.usp_Portal_McpConexionRenovar', {
    refreshHash: [sql.Char(64), hashDe(refreshToken)],
    clientId: [sql.VarChar(64), clientId],
    accessHash: [sql.Char(64), hashDe(access)],
    accessMinutos: [sql.Int, ACCESS_MINUTOS],
    nuevoRefreshHash: [sql.Char(64), hashDe(refresh)],
    refreshDias: [sql.Int, REFRESH_DIAS],
  });
  const fila = r.recordset[0];
  if (!fila) throw new ErrorOAuth('invalid_grant', 'El refresh_token venció o la conexión se cortó');
  if (fila.accessHashViejo) cache.delete(fila.accessHashViejo);
  if (!(await usuarioHabilitado(fila.usuarioId, fila.clienteId, fila.passwordMarca))) {
    await revocarConexion(fila.clienteId, fila.id, null);
    throw new ErrorOAuth('invalid_grant', 'El usuario ya no puede usar asistentes de IA en este negocio');
  }
  return respuestaTokens(access, refresh);
}

// ── Validar cada pedido al MCP ──────────────────────────────────────────────

const cache = new Map(); // accessHash -> { en, contexto }

// Contexto del pedido: quién es, en qué Cliente y con qué permisos; null si no vale.
async function validarToken(token) {
  if (typeof token !== 'string' || !/^ryu_at_[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const h = hashDe(token);
  const guardado = cache.get(h);
  if (guardado && Date.now() - guardado.en < CACHE_MS) return guardado.contexto;

  const r = await ejecutar('dbo.usp_Portal_McpTokenValidar', { accessHash: [sql.Char(64), h] });
  const f = r.recordset[0];
  let contexto = null;
  if (f && f.activo && f.clienteActivo
      && (f.rol === 'admin' || f.usuarioClienteId === f.clienteId)
      && (usuarios.marcaPassword(f.passwordCambiadaEn) ?? null) === (f.passwordMarca ?? null)) {
    const p = f.rol === 'admin' ? null : permisos.desdeJson(f.perfilId ?? null, f.permisos);
    if (permisos.nivel(p, 'claude') >= permisos.VER) {
      contexto = {
        conexionId: f.conexionId,
        clienteId: f.clienteId,
        usuarioId: f.usuarioId,
        email: f.email,
        razonSocial: f.razonSocial,
        perfilNombre: f.rol === 'admin' ? null : f.perfilNombre ?? null,
        permisos: p,
      };
    }
  }
  cache.set(h, { en: Date.now(), contexto });
  if (cache.size > 5000) cache.delete(cache.keys().next().value);
  return contexto;
}

const olvidarCache = () => cache.clear();

// RFC 7009: siempre responde bien, exista o no el token.
async function revocarToken(token) {
  if (typeof token !== 'string' || !token || token.length > 200) return;
  const r = await ejecutar('dbo.usp_Portal_McpTokenRevocar', { tokenHash: [sql.Char(64), hashDe(token)] });
  for (const f of r.recordset) if (f.accessHash) cache.delete(f.accessHash);
  cache.delete(hashDe(token));
}

// ── Conexiones (tarjeta de Integraciones) ───────────────────────────────────

async function listarConexiones(clienteId, usuarioId = null) {
  const r = await ejecutar('dbo.usp_Portal_McpConexionesListar', { clienteId: [sql.Int, clienteId], usuarioId: [sql.Int, usuarioId] });
  return r.recordset;
}

async function revocarConexion(clienteId, id, usuarioId = null) {
  const r = await ejecutar('dbo.usp_Portal_McpConexionRevocar', { clienteId: [sql.Int, clienteId], id: [sql.Int, id], usuarioId: [sql.Int, usuarioId] });
  for (const f of r.recordset) if (f.accessHash) cache.delete(f.accessHash);
  return r.recordset.length > 0;
}

module.exports = {
  ErrorOAuth, ACCESS_MINUTOS, registrarApp, obtenerApp, validarSolicitud, origenDe, urlDeVuelta, crearCodigo,
  canjearCodigo, renovar, validarToken, olvidarCache, revocarToken, listarConexiones, revocarConexion,
};
