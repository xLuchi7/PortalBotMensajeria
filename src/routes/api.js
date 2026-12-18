// API JSON del portal: la usa el frontend en React (client/). Cada ruta hace lo
// mismo que hacía la página EJS equivalente; en vez de redirect + toast,
// responde { ok, tipo, mensaje } y el frontend muestra el toast.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const express = require('express');
const multer = require('multer');
const config = require('../config');
const { requireAuth, requireAdmin, resolveClienteAccess, exigirPermiso, sincronizarSesion } = require('../middleware/requireAuth');
const permisos = require('../services/permisoService');
const equipo = require('../services/equipoService');
const mcpOAuth = require('../services/mcpOAuthService');
const { PROMPT_REVISAR } = require('../services/mcpHerramientas');
const usuarios = require('../services/usuarioService');
const invitaciones = require('../services/invitacionService');
const chats = require('../services/chatService');
const bot = require('../services/botService');
const blob = require('../services/blobService');
const escalamientos = require('../services/escalamientoService');
const pedidos = require('../services/pedidoService');
const clientes = require('../services/clienteService');
const meta = require('../services/metaService');
const whatsapp = require('../services/whatsappService');
const flows = require('../services/flowService');
const emailConfig = require('../services/emailConfigService');
const articulos = require('../services/articuloService');
const consultas = require('../services/consultaService');
const inicio = require('../services/inicioService');
const importacion = require('../services/importService');
const shopify = require('../services/shopifyClient');
const shopifyApps = require('../services/shopifyAppService');
const shopifyOAuth = require('../services/shopifyOAuthService');
const shopifySync = require('../services/shopifySyncService');
const shopifyOrders = require('../services/shopifyOrderService');
const avisos = require('../services/avisoService');
const logs = require('../services/logService');
const eventos = require('../services/eventosService');
const aprendizajes = require('../services/aprendizajeService');
const modeloIA = require('../services/modeloIAService');
const respuestasRapidas = require('../services/respuestaRapidaService');
const linksCompra = require('../services/linkCompraService');
const pedidosShopify = require('../services/pedidoShopifyService');
const carritos = require('../services/carritoService');
const seguimientos = require('../services/seguimientoService');
const ventas = require('../services/ventasService');
const dolares = require('../services/dolaresService');
const dashboard = require('../services/dashboardService');
const metaAds = require('../services/metaAdsService');
const mercadoPago = require('../services/mercadoPagoService');
const tiendas = require('../services/tiendaService');
const tiendanube = require('../services/tiendanubeService');
const mercadoLibre = require('../services/mercadoLibreService');
const tiendasSync = require('../services/tiendasSyncService');
const instalacion = require('../services/instalacionService');
const campanias = require('../services/campaniaService');
const saldo = require('../services/saldoService');
const alertasMail = require('../services/alertasMailService');
const facturacion = require('../services/facturacionService');
const wspConfig = require('../services/wspConfigService');
const caja = require('../services/cajaService');
const clarity = require('../services/clarityService');
const { rangoDe, hoyArgentina, sumarDias } = require('../services/rangoFechas');
const imagenes = require('../services/imagenService');
const oauthState = require('../services/oauthStateService');
const { descifrar } = require('../services/cryptoService');
const { crearLimite } = require('../services/limiteService');
const { memo } = require('../services/cacheCorto');

// Huella de la bandeja: la piden todas las pantallas de chats con cada aviso.
const huellaDe = clienteId => memo(clienteId, 'huella', () => chats.huellaBandeja(clienteId));
const { invalidar: invalidarSesiones } = require('../middleware/requireAuth');

const ES_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const router = express.Router();

// Logs de la API:
// - Todo lo que se loguee durante un request (incluidos los console.error de
//   cualquier servicio) queda con el Cliente, el chat y el usuario del request.
// - Cada request queda registrado con método, ruta, status, duración, IP y (en
//   POST/PUT/DELETE) el body, sin contraseñas ni tokens. Los GET solo si fallan
//   o tardan más de GET_LENTO_MS; los de SIN_LOG (automáticos), nunca.
const GET_LENTO_MS = 1000;
const SIN_LOG = /^\/(sesion|logs|clientes\/\d+\/(contadores|eventos|chats\/novedades|importar\/[^/]+|shopify\/sync\/[^/]+))$/;
const CAMPOS_SECRETOS = /pass|contrase|token|secret|clave|apikey|api_key/i;

// Redacta en cualquier nivel (ej. { app: { clientSecret } }), no solo arriba.
function limpiarParaLog(v, nivel = 0) {
  if (typeof v === 'string') return v.length > 2000 ? `${v.slice(0, 2000)}…` : v;
  if (!v || typeof v !== 'object') return v;
  if (nivel > 4) return '…';
  if (Array.isArray(v)) return v.slice(0, 50).map(x => limpiarParaLog(x, nivel + 1));
  const limpio = {};
  for (const [k, x] of Object.entries(v)) limpio[k] = CAMPOS_SECRETOS.test(k) ? '***' : limpiarParaLog(x, nivel + 1);
  return limpio;
}

function bodyParaLog(body) {
  if (!body || typeof body !== 'object' || !Object.keys(body).length) return undefined;
  return limpiarParaLog(body);
}

router.use((req, res, next) => {
  const ruta = req.path;
  logs.conContexto({
    get clienteId() { return req.clienteId ?? (parseInt(/^\/clientes\/(\d+)/.exec(ruta)?.[1], 10) || null); },
    get userId() {
      const m = /\/chats\/([^/]+)/.exec(ruta);
      if (!m || m[1] === 'novedades') return null;
      try { return decodeURIComponent(m[1]); } catch { return null; }
    },
    get usuario() { return req.session?.usuario?.email ?? null; },
  }, () => {
    if (req.method !== 'GET' || !SIN_LOG.test(ruta)) {
      const inicio = Date.now();
      res.on('finish', () => {
        // Los avisos del bot (uno por mensaje) solo se loguean si fallan.
        if ((ruta === '/interno/eventos' || ruta.startsWith('/interno/bot/')) && res.statusCode < 400) return;
        // Con el tiempo real, cada mensaje hace que cada pestaña vuelva a pedir sus
        // datos: los GET que salieron bien y rápido no se guardan (solo errores o lentos).
        if (req.method === 'GET' && res.statusCode < 400 && Date.now() - inicio < GET_LENTO_MS) return;
        const nivel = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
        logs.registrar(nivel, `api_${req.method.toLowerCase()}`, {
          duracionMs: Date.now() - inicio,
          detalle: {
            // El token de los links de activar/recuperar es una llave: no va al log.
            ruta: req.originalUrl.replace(/(\/publico\/invitacion\/)[^/?]+/, '$1***'),
            status: res.statusCode,
            ip: req.ip,
            navegador: req.get('user-agent')?.slice(0, 200) ?? null,
            body: req.method === 'GET' ? undefined : bodyParaLog(req.body),
            archivo: req.file ? { nombre: req.file.originalname, bytes: req.file.size } : undefined,
          },
        });
      });
    }
    next();
  });
});
// CSRF: todo lo que cambia algo (no GET) tiene que venir del propio frontend.
// - X-Requested-With: lo agrega api() del cliente; otro sitio no puede mandarlo
//   sin permiso CORS (que no damos).
// - Sec-Fetch-Site (lo mandan los navegadores): si dice que viene de otro sitio, no.
// /interno/eventos, /interno/bot/* y /externo/* quedan afuera: los llaman servidores con su token, no un navegador.
router.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS' || req.path === '/interno/eventos' || req.path.startsWith('/interno/bot/') || req.path.startsWith('/externo/')) return next();
  const sitio = req.get('sec-fetch-site');
  if (!req.get('x-requested-with') || (sitio && sitio !== 'same-origin' && sitio !== 'none')) {
    logs.warn('csrf_rechazado', { detalle: { ruta: req.originalUrl, ip: req.ip, origen: req.get('origin') ?? null, sitio: sitio ?? null } });
    return res.status(403).json({ ok: false, tipo: 'warning', mensaje: 'Pedido Rechazado: Recargá La Página' });
  }
  next();
});

// Todos los :id de la API son enteros: cualquier otra cosa es 404 (antes llegaba
// a SQL como texto y terminaba en un 500).
router.param('id', (req, res, next, id) => {
  if (!/^\d{1,10}$/.test(id) || Number(id) < 1 || Number(id) > 2147483647) return res.status(404).json({ ok: false, tipo: 'warning', mensaje: 'No Encontrado' });
  next();
});

const uploadExcel = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 5 },
  fileFilter: (req, file, cb) => {
    if (/\.xlsx$/i.test(file.originalname)) return cb(null, true);
    const err = new Error('Tipo de archivo inválido');
    err.code = 'TIPO_INVALIDO';
    cb(err);
  },
});

// Envuelve un handler async: cualquier error inesperado termina en el handler
// de errores de abajo (500 + mensaje genérico).
const h = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const ok = (res, mensaje, extra = {}) => res.json({ ok: true, tipo: 'success', mensaje, ...extra });
const aviso = (res, mensaje, extra = {}) => res.json({ ok: true, tipo: 'warning', mensaje, ...extra });
const falla = (res, status, mensaje, extra = {}) => res.status(status).json({ ok: false, tipo: 'warning', mensaje, ...extra });

function paginaDe(req) {
  return Math.max(1, parseInt(req.query.page, 10) || 1);
}

// Bandejas de chats: se cargan de a 100 y, al bajar, se piden más de una vez
// (?cantidad=200, 300…; tope 500). Sin cantidad, el paginado de siempre (?page=).
const LOTE_BANDEJA = 100;
function loteDe(req) {
  const cantidad = parseInt(req.query.cantidad, 10);
  if (!cantidad) return { page: paginaDe(req), pageSize: LOTE_BANDEJA };
  return { page: 1, pageSize: Math.min(500, Math.max(LOTE_BANDEJA, cantidad)) };
}

// La misma bandeja con los mismos filtros la piden todas las pestañas a la vez con
// cada aviso: una sola consulta a la base por Cliente y filtros (cacheCorto, se
// invalida con cada evento). Las filas cacheadas no se tocan (conNoLeidos copia).
// La huella va en la misma entrada y se lee ANTES que las filas: nunca sale una lista
// vieja con una huella nueva (el front no recargaría). Si llega un cambio entre las dos
// lecturas, la huella queda vieja y el próximo polling recarga.
function bandejaCacheada(req, nombre, filtros, fn) {
  return memo(req.clienteId, `bandeja:${nombre}:${JSON.stringify(filtros)}`, async () => {
    const huella = await chats.huellaBandeja(req.clienteId);
    return { resultado: await fn(filtros), huella };
  });
}

// Suma a cada fila cuántos mensajes del cliente no leyó este usuario. Si falla
// (por ejemplo, falta correr el SQL) la bandeja sale igual, sin los no leídos.
let avisoNoLeidos = false;
async function conNoLeidos(req, resultado) {
  try {
    const mapa = await chats.noLeidos(req.clienteId, req.session.usuario?.id, resultado.rows.map(r => r.userId));
    return { ...resultado, rows: resultado.rows.map(r => ({ ...r, noLeidos: mapa.get(r.userId) || 0 })) };
  } catch (err) {
    if (!avisoNoLeidos) { avisoNoLeidos = true; console.warn('[chats] No leídos no disponibles:', err.message); }
  }
  return resultado;
}

function texto(v, max) {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

const esDuplicado = err => err && (err.number === 2627 || err.number === 2601);

// ── Sesión ──────────────────────────────────────────────────────────────────

// Lo primero que pide el frontend: quién está logueado y el toast pendiente
// (los que deja el flujo de Shopify antes de volver al portal).
router.get('/sesion', h(async (req, res) => {
  // Al día con la base: el front la pide de nuevo cuando le cambian el perfil.
  if (req.session.usuario && !(await sincronizarSesion(req))) {
    await new Promise(r => req.session.destroy(r));
    return res.set('Cache-Control', 'no-store').json({ usuario: null, clienteActivo: null, flash: null, shopifyPendiente: false, instalacion: null });
  }
  const flash = req.session.flash || null;
  delete req.session.flash;
  res.set('Cache-Control', 'no-store');
  const usuario = req.session.usuario ? { ...req.session.usuario, ...(await fotoDe(req.session.usuario.id)) } : null;
  res.json({
    usuario,
    // Admin: el Cliente que eligió ver (las URLs del panel no llevan el Cliente).
    clienteActivo: usuario?.rol === 'admin' ? req.session.clienteActivo ?? null : null,
    flash,
    // Tienda instalada desde Shopify o Tiendanube que falta confirmar (instalacionService).
    shopifyPendiente: Boolean(req.session.shopifyPendiente || instalacion.leer(req)),
    instalacion: instalacion.publica(req),
  });
}));

// Versión de la foto del usuario (Perfil) para armar la URL; si falla, sin foto.
async function fotoDe(usuarioId) {
  try {
    return { fotoVersion: (await imagenes.versiones({ usuarioId })).fotoVersion };
  } catch (err) {
    console.warn('[perfil] Versión de la foto:', err.message);
    return { fotoVersion: null };
  }
}

// Datos de la sesión con el perfil y sus permisos (los mismos que mira requireAuth).
async function conPerfil(usuario) {
  const estado = await usuarios.estadoSesion(usuario.id);
  if (estado) return usuarios.datosDeSesion(estado);
  const { passwordCambiadaEn, tipo, ...datos } = usuario;
  return datos;
}

// Fuerza bruta: se cuentan los intentos fallidos por IP y por email (15 min).
const fallosPorIp = crearLimite({ max: 10, ventanaMs: 15 * 60 * 1000 });
const fallosPorEmail = crearLimite({ max: 5, ventanaMs: 15 * 60 * 1000 });

router.post('/login', h(async (req, res) => {
  const body = req.body ?? {};
  // Se entra con el nombre de usuario; el email sigue andando (usuarios viejos, sin usuario).
  // La clave de los límites es lo tipeado (en el log solo va si es un email: puede ser la contraseña).
  const email = texto(body.usuario ?? body.email, 200).trim().toLowerCase();
  const password = texto(body.password, 200);
  if (!email || !password) return falla(res, 400, 'Completá Usuario Y Contraseña');

  const claveIp = req.ip || 'sin-ip';
  if (fallosPorIp.bloqueado(claveIp) || fallosPorEmail.bloqueado(email)) {
    const minutos = Math.max(fallosPorIp.minutosRestantes(claveIp), fallosPorEmail.minutosRestantes(email));
    logs.warn('login_bloqueado', { detalle: { ip: req.ip, email: ES_EMAIL.test(email) ? email : '(no es un email)' } });
    return falla(res, 429, `Demasiados Intentos: Probá De Nuevo En ${minutos} ${minutos === 1 ? 'Minuto' : 'Minutos'}`);
  }

  try {
    const usuario = await usuarios.autenticar(email, password);
    if (!usuario) {
      fallosPorIp.sumar(claveIp);
      fallosPorEmail.sumar(email);
      // A veces se tipea la contraseña en el campo del email: solo se loguea si parece un email.
      logs.warn('login_fallido', { usuario: ES_EMAIL.test(email) ? email : '(no es un email)', detalle: { ip: req.ip } });
      return falla(res, 401, 'Usuario o contraseña incorrectos.');
    }
    fallosPorEmail.limpiar(email);
    logs.info('login', { usuario: usuario.email, clienteId: usuario.clienteId ?? null, detalle: { rol: usuario.rol, ip: req.ip } });
    // Sesión nueva al loguearse (evita fijación de sesión); se conserva la
    // tienda de Shopify pendiente si vino desde el link de instalación.
    const shopifyPendiente = req.session.shopifyPendiente;
    const instalacionPendiente = req.session.instalacion;
    const { passwordCambiadaEn } = usuario;
    const datosUsuario = await conPerfil(usuario);
    const foto = await fotoDe(usuario.id);
    req.session.regenerate(err => {
      if (err) return falla(res, 500, 'Ocurrió un error, probá de nuevo.');
      req.session.usuario = datosUsuario;
      req.session.passwordMarca = passwordCambiadaEn; // si cambia, requireAuth corta la sesión
      if (shopifyPendiente) req.session.shopifyPendiente = shopifyPendiente;
      if (instalacionPendiente) req.session.instalacion = instalacionPendiente;
      res.json({ ok: true, usuario: { ...datosUsuario, ...foto }, shopifyPendiente: Boolean(shopifyPendiente || instalacion.leer(req)), instalacion: instalacion.publica(req) });
    });
  } catch (err) {
    console.error('[auth] Error al autenticar:', err.message);
    falla(res, 500, 'Ocurrió un error, probá de nuevo.');
  }
}));

router.post('/logout', (req, res) => {
  if (req.session.usuario) logs.info('logout', { usuario: req.session.usuario.email });
  req.session.destroy(() => {
    res.clearCookie(config.sessionCookie);
    res.json({ ok: true });
  });
});

// ── Tiempo real (eventos) ───────────────────────────────────────────────────

// Bot_Mensajeria avisa acá cuando escribe algo en la base (mensaje nuevo,
// reclamo, pedido, revisión humana) y el portal se lo pasa a las pestañas
// abiertas de ese Cliente. Usa el mismo token compartido que /portal/* del bot.
function tokenDelBot(req) {
  const esperado = config.bot.apiToken;
  const recibido = (req.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!esperado || !recibido) return false;
  const a = Buffer.from(esperado);
  const b = Buffer.from(recibido);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

router.post('/interno/eventos', (req, res) => {
  if (!config.bot.apiToken) return falla(res, 503, 'Falta Configurar BOT_API_TOKEN');
  if (!tokenDelBot(req)) return falla(res, 401, 'No Autorizado');
  const clienteId = parseInt(req.body?.clienteId, 10);
  const tipo = req.body?.tipo;
  if (!clienteId || !eventos.TIPOS.has(tipo)) return falla(res, 400, 'Evento Inválido');
  const userId = typeof req.body.userId === 'string' ? req.body.userId.slice(0, 100) : undefined;
  eventos.emitir(clienteId, tipo, { userId });
  res.json({ ok: true });
});

// Módulo embebido: el servidor de un sistema propio pide un link firmado para su usuario
// (Bearer = Clientes.apiExternaToken). Ver embebidoService.
const embebido = require('../services/embebidoService');
const intentosEmbebido = crearLimite({ max: 30, ventanaMs: 15 * 60 * 1000 });
router.post('/externo/embebido/link', h(async (req, res) => {
  const ip = req.ip || 'sin-ip';
  if (intentosEmbebido.bloqueado(ip)) return falla(res, 429, 'Demasiados Intentos');
  const clienteId = parseInt(req.body?.clienteId, 10);
  const bearer = (req.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const sistema = await embebido.autorizarSistema(clienteId, bearer);
  if (!sistema) {
    intentosEmbebido.sumar(ip);
    return falla(res, 401, 'No Autorizado');
  }
  const usuario = req.body?.usuario && typeof req.body.usuario === 'object' ? req.body.usuario : {};
  const token = embebido.crearToken({ clienteId, razonSocial: sistema.razonSocial, usuario, pantalla: req.body?.pantalla });
  res.json({ ok: true, url: `${req.protocol}://${req.get('host')}/embebido?t=${token}`, venceEnSegundos: 300 });
}));

// Herramientas de la tienda para el bot (catálogo, pedidos, links): manifiesto y ejecución.
// Las llama Bot_Mensajeria (herramientasService) con su token; ver herramientasBotService.
const herramientasBot = require('../services/herramientasBotService');
function clienteDelBot(req, res) {
  if (!config.bot.apiToken) { falla(res, 503, 'Falta Configurar BOT_API_TOKEN'); return null; }
  if (!tokenDelBot(req)) { falla(res, 401, 'No Autorizado'); return null; }
  const clienteId = parseInt(req.query.clienteId ?? req.body?.clienteId, 10);
  if (!(clienteId > 0)) { falla(res, 400, 'Falta El Cliente'); return null; }
  return clienteId;
}
router.get('/interno/bot/herramientas', h(async (req, res) => {
  const clienteId = clienteDelBot(req, res);
  if (!clienteId) return;
  res.json(await herramientasBot.manifiesto(clienteId));
}));
router.post('/interno/bot/herramientas/:nombre', h(async (req, res) => {
  const clienteId = clienteDelBot(req, res);
  if (!clienteId) return;
  const userId = typeof req.body?.userId === 'string' ? req.body.userId.slice(0, 100) : '';
  if (!userId) return falla(res, 400, 'Falta El Chat');
  const input = req.body?.input && typeof req.body.input === 'object' ? req.body.input : {};
  const turno = req.body?.turno && typeof req.body.turno === 'object' ? req.body.turno : {};
  res.json(await herramientasBot.ejecutarHerramienta(clienteId, String(req.params.nombre).slice(0, 64), { userId, input, turno }));
}));

// ── Activar cuenta / recuperar contraseña (públicas) ────────────────────────
// Links de un solo uso que llegan por mail (ver invitacionService). Respuestas
// 400/404/429, nunca 401: el frontend trata un 401 como "sesión vencida".
const intentosInvitacion = crearLimite({ max: 20, ventanaMs: 15 * 60 * 1000 });
const pedidosRecuperarIp = crearLimite({ max: 5, ventanaMs: 15 * 60 * 1000 });
const pedidosRecuperarEmail = crearLimite({ max: 3, ventanaMs: 60 * 60 * 1000 });
const LINK_INVALIDO = 'Este Link Ya Se Usó O Venció';

function frenarInvitacion(req, res) {
  const ip = req.ip || 'sin-ip';
  if (intentosInvitacion.bloqueado(ip)) {
    falla(res, 429, `Demasiados Intentos: Probá De Nuevo En ${intentosInvitacion.minutosRestantes(ip)} Minutos`);
    return true;
  }
  intentosInvitacion.sumar(ip);
  return false;
}

router.get('/publico/invitacion/:token', h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (frenarInvitacion(req, res)) return;
  const inv = await invitaciones.leer(String(req.params.token || ''));
  if (!inv) return falla(res, 404, LINK_INVALIDO);
  res.json({ ok: true, invitacion: { tipo: inv.tipo, email: inv.email, razonSocial: inv.razonSocial || null } });
}));

router.post('/publico/invitacion/:token', h(async (req, res) => {
  if (frenarInvitacion(req, res)) return;
  const password = texto(req.body?.password, 200);
  if (password.length < usuarios.PASSWORD_MIN) return falla(res, 400, PASSWORD_CORTA);
  const usuario = await invitaciones.consumir(String(req.params.token || ''), password);
  if (!usuario) return falla(res, 404, LINK_INVALIDO);

  const { passwordCambiadaEn, tipo } = usuario;
  const datosUsuario = await conPerfil(usuario);
  logs.info(tipo === 'reset' ? 'password_recuperada' : 'cuenta_activada', { usuario: usuario.email, clienteId: usuario.clienteId ?? null, detalle: { ip: req.ip } });
  // La contraseña cambió: las otras sesiones de ese usuario se cortan ya.
  invalidarSesiones(usuario.id);
  eventos.cerrarUsuario(usuario.id);
  req.session.regenerate(err => {
    if (err) return falla(res, 500, 'Ocurrió un error, probá de nuevo.');
    req.session.usuario = datosUsuario;
    req.session.passwordMarca = passwordCambiadaEn;
    res.json({ ok: true, tipo: 'success', mensaje: tipo === 'reset' ? 'Contraseña Actualizada' : '¡Cuenta Activada!', usuario: datosUsuario, shopifyPendiente: false });
  });
}));

router.post('/publico/recuperar', h(async (req, res) => {
  const email = texto(req.body?.email, 200).trim().toLowerCase();
  if (!ES_EMAIL.test(email)) return falla(res, 400, 'Revisá El Email');
  const ip = req.ip || 'sin-ip';
  if (pedidosRecuperarIp.bloqueado(ip)) return falla(res, 429, `Demasiados Pedidos: Probá De Nuevo En ${pedidosRecuperarIp.minutosRestantes(ip)} Minutos`);
  pedidosRecuperarIp.sumar(ip);
  // Siempre la misma respuesta (exista o no el email); el mail sale en segundo
  // plano para que el tiempo de respuesta tampoco delate si hay cuenta.
  if (!pedidosRecuperarEmail.bloqueado(email)) {
    pedidosRecuperarEmail.sumar(email);
    const baseUrl = oauthState.baseUrl(req);
    invitaciones.usuarioParaRecuperar(email)
      .then(u => {
        if (!u) return logs.info('recuperar_sin_cuenta', { detalle: { ip } });
        // Un invitado que nunca activó recibe de nuevo el link de activación.
        return invitaciones.invitar({ usuario: u, tipo: u.pendiente ? 'activar' : 'reset', baseUrl, creadaPor: 'recuperar' })
          .then(r => logs.info('recuperar_enviado', { usuario: u.email, detalle: { enviado: r.enviado, ip } }));
      })
      .catch(err => console.error('[recuperar] Error:', err.message));
  }
  res.json({ ok: true });
}));

// ── Seguimiento público de un envío (link que recibe el comprador) ──────────
// Sin login: el token (24 caracteres al azar) es la llave. Solo datos del envío,
// nada del comprador salvo su primer nombre.
const consultasSeguimiento = crearLimite({ max: 30, ventanaMs: 60 * 1000 });

router.get('/publico/seguimiento/:token', h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex');
  const ip = req.ip || 'sin-ip';
  if (consultasSeguimiento.bloqueado(ip)) return falla(res, 429, 'Demasiadas Consultas: Probá De Nuevo En Un Minuto');
  consultasSeguimiento.sumar(ip);
  const datos = await seguimientos.publico(String(req.params.token || ''));
  if (!datos) return falla(res, 404, 'No Encontramos Ese Seguimiento');
  res.json({ ok: true, seguimiento: datos });
}));

// De acá para abajo todo requiere login.
router.use(requireAuth);

// Sesión del módulo embebido: solo su Cliente (permisos del núcleo) y la sesión; nada de
// perfil, usuarios ni administración (no tiene fila en Usuarios).
router.use((req, res, next) => {
  if (!req.session.usuario?.embebido) return next();
  if (/^\/(sesion|logout)$/.test(req.path) || /^\/clientes\/\d+\//.test(req.path)) return next();
  return res.status(403).json({ ok: false, tipo: 'warning', mensaje: 'No Disponible En El Módulo' });
});

// Perfiles: cada endpoint de un Cliente pide un permiso (permisoService.REGLAS).
router.use('/clientes/:clienteId', exigirPermiso);

// Cambios hechos desde el portal: se avisan a las otras pestañas y usuarios del
// mismo Cliente (lo que escribe el bot lo avisa el bot).
const EVENTO_POR_SECCION = { chats: 'chat', escalamientos: 'escalamiento', 'humano-solicitado': 'revision', pedidos: 'pedido' };
router.use((req, res, next) => {
  if (req.method === 'GET') return next();
  const m = /^\/clientes\/(\d+)\/([^/]+)(?:\/([^/]+))?/.exec(req.path);
  const tipo = m && EVENTO_POR_SECCION[m[2]];
  if (tipo) {
    const conUsuario = m[2] === 'chats' || m[2] === 'humano-solicitado';
    let userId;
    try { userId = conUsuario && m[3] ? decodeURIComponent(m[3]) : undefined; } catch { /* path mal armado */ }
    res.on('finish', () => { if (res.statusCode < 400) eventos.emitir(m[1], tipo, { userId }); });
  }
  next();
});

// El navegador queda escuchando acá (EventSource). Ver eventosService.
router.get('/clientes/:clienteId/eventos', resolveClienteAccess, (req, res) => {
  eventos.suscribir(req.clienteId, req, res);
});

// ── Admin: Clientes ─────────────────────────────────────────────────────────

router.get('/clientes', requireAdmin, h(async (req, res) => {
  res.json(await clientes.listarClientes(paginaDe(req)));
}));

// El Cliente que el admin está viendo. Las URLs del panel no llevan el Cliente
// (/dashboard, no /clientes/3/dashboard): queda en la sesión y lo devuelve /sesion.
// Las llamadas a la API siguen siendo /clientes/:clienteId/... (explícitas).
router.post('/admin/cliente-activo', requireAdmin, h(async (req, res) => {
  const id = req.body?.clienteId == null ? null : parseInt(req.body.clienteId, 10);
  if (id === null) {
    delete req.session.clienteActivo;
    return res.json({ ok: true, clienteActivo: null });
  }
  if (!Number.isInteger(id) || id < 1) return falla(res, 400, 'Cliente Inválido');
  const cliente = await clientes.obtenerCliente(id);
  if (!cliente) return falla(res, 404, 'Cliente No Encontrado');
  if (!cliente.activo) return falla(res, 400, 'Ese Cliente Está Desactivado');
  req.session.clienteActivo = id;
  res.json({ ok: true, clienteActivo: id });
}));

function datosCliente(body) {
  return {
    razonSocial: texto(body.razonSocial, 200).trim(),
    cuit: texto(body.cuit, 20).trim(),
    telefono: texto(body.telefono, 30).replace(/\D/g, ''),
    email: texto(body.email, 200).trim().toLowerCase(),
    zonaHoraria: texto(body.zonaHoraria, 100) || 'Argentina Standard Time',
  };
}

// Un duplicado puede ser del Cliente (CUIT/teléfono) o del usuario del dueño (email).
const mensajeDuplicado = err => (/Usuarios/.test(err.message || '')
  ? 'Ya Existe Un Usuario Con Ese Email: Usá Otro'
  : 'Ya Existe Un Cliente Con Ese CUIT O Teléfono');

// Alta de un negocio: el Cliente + el usuario de su dueño, y le llega un mail
// para activar la cuenta. El WhatsApp lo conecta el cliente solo desde el portal;
// el teléfono es opcional (para negocios que ya hicieron el registro por fuera).
router.post('/clientes', requireAdmin, h(async (req, res) => {
  const datos = datosCliente(req.body ?? {});
  if (!datos.razonSocial || !datos.cuit || !datos.email) return falla(res, 400, 'Completá Razón Social, CUIT Y Email Del Dueño');
  if (!ES_EMAIL.test(datos.email)) return falla(res, 400, 'Revisá El Email');
  if (!(await clientes.zonaHorariaValida(datos.zonaHoraria))) return falla(res, 400, 'Zona Horaria Inválida');

  // Usuario administrador del Cliente: con usuario + contraseña entra ya (sin mail);
  // sin contraseña, le llega la invitación al email del dueño como antes.
  const admin = {
    usuario: usuarios.normalizarUsuario(texto(req.body?.usuario, 40)),
    nombre: texto(req.body?.nombre, 100).trim().replace(/\s+/g, ' '),
    password: texto(req.body?.password, 200),
  };
  if (admin.usuario && !usuarios.USUARIO_RE.test(admin.usuario)) return falla(res, 400, 'El Usuario Va De 3 A 40 Letras, Números, Punto O Guion, Sin Espacios');
  if (admin.password && !admin.usuario) return falla(res, 400, 'Poné El Usuario Con El Que Va A Entrar');
  if (admin.password && admin.password.length < usuarios.PASSWORD_MIN) return falla(res, 400, `La Contraseña Tiene Que Tener Al Menos ${usuarios.PASSWORD_MIN} Caracteres`);
  const limiteUsuarios = Math.min(50, Math.max(1, parseInt(req.body?.limiteUsuarios, 10) || 3));

  // Con teléfono: buscamos su WABA entre las compartidas con el Tech Provider y la
  // suscribimos — si falla no creamos el Cliente, porque sin la suscripción el bot
  // nunca recibiría sus mensajes (ver historial con Luma Uruguay).
  let wabaId = null;
  if (datos.telefono) {
    try {
      wabaId = await meta.suscribirClientePorTelefono(datos.telefono);
    } catch (err) {
      return falla(res, 400, err.message);
    }
  }

  let alta;
  try {
    const passwordHash = admin.password ? await bcrypt.hash(admin.password, usuarios.COSTO_BCRYPT) : null;
    alta = await clientes.altaCliente({ ...datos, wabaId }, admin.usuario || limiteUsuarios !== 3 ? { usuario: admin.usuario, nombre: admin.nombre, passwordHash } : null, limiteUsuarios);
  } catch (err) {
    if (esDuplicado(err)) return falla(res, 409, /UX_Usuarios_usuario/.test(err.message) ? 'Ese Nombre De Usuario Ya Está Tomado: Probá Otro' : mensajeDuplicado(err));
    throw err;
  }

  if (admin.password) {
    logs.info('cliente_alta', { clienteId: alta.clienteId, detalle: { email: datos.email, usuario: admin.usuario, limiteUsuarios, conPassword: true } });
    return ok(res, `Cliente Creado: Ya Puede Entrar Con El Usuario ${admin.usuario}`, { clienteId: alta.clienteId, usuario: admin.usuario });
  }

  const invitacion = await invitaciones.invitar({
    usuario: { id: alta.usuarioId, email: datos.email, razonSocial: datos.razonSocial },
    tipo: 'activar',
    baseUrl: oauthState.baseUrl(req),
    creadaPor: req.session.usuario.email,
  });
  logs.info('cliente_alta', { clienteId: alta.clienteId, detalle: { email: datos.email, mailEnviado: invitacion.enviado } });
  (invitacion.enviado ? ok : aviso)(res,
    invitacion.enviado ? 'Cliente Creado: Le Mandamos La Invitación Por Mail' : 'Cliente Creado, Pero No Pudimos Mandar El Mail: Copiá El Link',
    { clienteId: alta.clienteId, invitacion });
}));

// Tope de usuarios del Cliente (por defecto 3): solo el admin de Ryu lo cambia.
router.put('/clientes/:clienteId/limite-usuarios', requireAdmin, resolveClienteAccess, h(async (req, res) => {
  const limite = parseInt(req.body?.limite, 10);
  if (!Number.isInteger(limite) || limite < 1 || limite > 50) return falla(res, 400, 'El Tope Va De 1 A 50 Usuarios');
  try {
    await clientes.setLimiteUsuarios(req.clienteId, limite);
  } catch (err) {
    if (/Could not find stored procedure/i.test(err.message || '')) return falla(res, 503, 'Falta Correr El SQL De Usuarios');
    throw err;
  }
  logs.info('cliente_limite_usuarios', { clienteId: req.clienteId, detalle: { limite } });
  eventos.emitir(req.clienteId, 'permisos');
  ok(res, `Tope Guardado: ${limite} ${limite === 1 ? 'Usuario' : 'Usuarios'}`);
}));

// Manda (o vuelve a mandar) el link al dueño: si nunca activó su cuenta, el de
// activar; si ya tiene contraseña, uno para elegir una nueva.
router.post('/clientes/:clienteId/invitacion', requireAdmin, resolveClienteAccess, h(async (req, res) => {
  const dueno = await invitaciones.duenoDe(req.clienteId);
  if (!dueno) return falla(res, 400, 'El Cliente No Tiene Usuario Ni Email: Cargale Un Email En Editar');
  const invitacion = await invitaciones.invitar({
    usuario: dueno,
    tipo: dueno.pendiente ? 'activar' : 'reset',
    baseUrl: oauthState.baseUrl(req),
    creadaPor: req.session.usuario.email,
  });
  (invitacion.enviado ? ok : aviso)(res,
    invitacion.enviado ? `Le Mandamos El Link A ${dueno.email}` : 'No Pudimos Mandar El Mail: Copiá El Link',
    { invitacion });
}));

// Datos del Cliente: los usa el menú (nombre, estado del bot) y el form de edición.
router.get('/clientes/:clienteId', resolveClienteAccess, h(async (req, res) => {
  const [cliente, { logoVersion }] = await Promise.all([
    clientes.obtenerCliente(req.clienteId),
    imagenes.versiones({ clienteId: req.clienteId }).catch((err) => {
      console.warn('[configuracion] Versión del logo:', err.message);
      return { logoVersion: null };
    }),
  ]);
  if (!cliente) return falla(res, 404, 'Cliente No Encontrado');
  res.json({ cliente: { ...cliente, logoVersion } });
}));

// ── Perfil (foto del usuario) y Configuración (logo del negocio) ────────────
// El frontend ya manda la imagen achicada (256 px); se guarda en la base y se
// sirve por acá con la versión en la URL (?v=), así el navegador la guarda.

const uploadImagen = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: imagenes.MAX_BYTES, files: 1, fields: 2 },
});

function subirImagen(req, res, next) {
  uploadImagen.single('imagen')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') return falla(res, 400, 'La Imagen Pesa Demasiado');
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') return falla(res, 400, 'Subí Una Sola Imagen');
      return next(err);
    }
    if (!req.file || !imagenes.tipoDe(req.file.buffer)) return falla(res, 400, 'La Imagen Tiene Que Ser PNG, JPG O WebP');
    next();
  });
}

function mandarImagen(req, res, fila) {
  if (!fila?.imagen) return res.status(404).set('Cache-Control', 'no-store').end();
  res.set({
    'Content-Type': fila.tipo,
    // Con ?v= la URL cambia cuando cambia la imagen: se puede guardar para siempre.
    'Cache-Control': req.query.v ? 'private, max-age=31536000, immutable' : 'private, no-cache',
    'Content-Security-Policy': "default-src 'none'",
  });
  res.send(fila.imagen);
}

// Sin el SQL nuevo, un 409 claro en vez de un 500.
const SIN_SQL_IMAGENES = 'Falta Correr El SQL De Perfil Y Configuración';
const conSqlImagenes = fn => h(async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (imagenes.sinProcedure(err)) return falla(res, 409, SIN_SQL_IMAGENES);
    throw err;
  }
});

router.get('/perfil/foto', conSqlImagenes(async (req, res) => {
  mandarImagen(req, res, await imagenes.obtenerFoto(req.session.usuario.id));
}));

router.post('/perfil/foto', subirImagen, conSqlImagenes(async (req, res) => {
  const fotoVersion = await imagenes.guardarFoto(req.session.usuario.id, req.file.buffer);
  ok(res, 'Foto Actualizada', { fotoVersion });
}));

// El nombre visible de cada uno (barra de arriba, lista de Usuarios).
router.put('/perfil/nombre', h(async (req, res) => {
  const nombre = texto(req.body?.nombre, 100).trim().replace(/\s+/g, ' ');
  if (!nombre) return falla(res, 400, 'Poné Tu Nombre');
  try {
    await usuarios.cambiarNombre(req.session.usuario.id, nombre);
  } catch (err) {
    if (/Could not find stored procedure/i.test(err.message || '')) return falla(res, 503, 'Falta Correr El SQL De Usuarios');
    throw err;
  }
  req.session.usuario = { ...req.session.usuario, nombre };
  ok(res, 'Nombre Guardado', { nombre });
}));

router.delete('/perfil/foto', conSqlImagenes(async (req, res) => {
  await imagenes.guardarFoto(req.session.usuario.id, null);
  ok(res, 'Foto Eliminada', { fotoVersion: null });
}));

router.get('/clientes/:clienteId/logo', resolveClienteAccess, conSqlImagenes(async (req, res) => {
  mandarImagen(req, res, await imagenes.obtenerLogo(req.clienteId));
}));

router.post('/clientes/:clienteId/logo', resolveClienteAccess, subirImagen, conSqlImagenes(async (req, res) => {
  const logoVersion = await imagenes.guardarLogo(req.clienteId, req.file.buffer);
  ok(res, 'Logo Actualizado', { logoVersion });
}));

router.delete('/clientes/:clienteId/logo', resolveClienteAccess, conSqlImagenes(async (req, res) => {
  await imagenes.guardarLogo(req.clienteId, null);
  ok(res, 'Logo Eliminado', { logoVersion: null });
}));

// Inicio: resumen de los últimos 7 o 30 días, lo que necesita atención y la actividad reciente.
router.get('/clientes/:clienteId/contadores', resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await memo(req.clienteId, 'contadores', () => inicio.contadores(req.clienteId)));
}));

// Primeros pasos (/bienvenida y tarjeta de Inicio): qué falta configurar.
router.get('/clientes/:clienteId/onboarding', resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const e = await clientes.onboardingEstado(req.clienteId);
  if (!e) return falla(res, 404, 'Cliente No Encontrado');
  // Sin Shopify, cuenta Tiendanube o Mercado Libre.
  if (!e.tienda || e.tiendaEstado !== 'activa') {
    const otra = (await tiendas.listar(req.clienteId).catch(() => [])).find(t => t.estado === 'activa') ?? null;
    if (otra) { e.tienda = `${otra.nombre} (${tiendas.NOMBRES[otra.plataforma]})`; e.tiendaEstado = 'activa'; }
  }
  const pasos = [
    { clave: 'whatsapp', hecho: Boolean(e.whatsapp), detalle: e.telefono || null },
    { clave: 'negocio', hecho: Boolean(e.negocio) },
    { clave: 'tienda', hecho: Boolean(e.tienda) && e.tiendaEstado === 'activa', detalle: e.tienda || null, error: Boolean(e.tienda) && e.tiendaEstado !== 'activa' },
    { clave: 'articulos', hecho: e.articulos > 0, detalle: e.articulos },
    { clave: 'alertas', hecho: Boolean(e.telefonoAlertas) },
  ];
  res.json({ pasos, completos: pasos.filter(p => p.hecho).length, total: pasos.length });
}));

router.get('/clientes/:clienteId/inicio', resolveClienteAccess, h(async (req, res) => {
  // Con ?desde&hasta (días locales) el resumen es de ese rango; si no, de los últimos ?dias (7 o 30).
  const desde = fechaValida(req.query.desde);
  const hasta = fechaValida(req.query.hasta);
  if (desde && hasta) {
    if (desde > hasta || dashboard.diasEntre(desde, hasta) > MAX_DIAS_DASHBOARD) return falla(res, 400, 'Revisá Las Fechas');
    return res.json(await memo(req.clienteId, `inicio:${desde}:${hasta}`, () => inicio.resumen(req.clienteId, { desde, hasta })));
  }
  const dias = parseInt(req.query.dias, 10) || 7;
  res.json(await memo(req.clienteId, `inicio:${dias}`, () => inicio.resumen(req.clienteId, { dias })));
}));

router.put('/clientes/:clienteId', requireAdmin, resolveClienteAccess, h(async (req, res) => {
  const datos = datosCliente(req.body ?? {});
  if (!datos.razonSocial || !datos.cuit) return falla(res, 400, 'Completá Razón Social Y CUIT');
  if (datos.email && !ES_EMAIL.test(datos.email)) return falla(res, 400, 'Revisá El Email');
  if (!(await clientes.zonaHorariaValida(datos.zonaHoraria))) return falla(res, 400, 'Zona Horaria Inválida');
  const actual = await clientes.obtenerCliente(req.clienteId);
  if (!actual) return falla(res, 404, 'Cliente No Encontrado');
  // El bot identifica al negocio por su número: una vez cargado no se puede vaciar.
  if (actual.telefono && !datos.telefono) return falla(res, 400, 'El Teléfono De WhatsApp No Se Puede Borrar, Solo Cambiar');

  // Teléfono nuevo: hay que encontrar y suscribir su WABA, igual que al crear el
  // Cliente; si no, el bot deja de recibir los mensajes de ese número.
  let wabaId = null;
  if (datos.telefono && !clientes.mismoTelefono(actual.telefono, datos.telefono)) {
    try {
      wabaId = await meta.suscribirClientePorTelefono(datos.telefono);
    } catch (err) {
      return falla(res, 400, err.message);
    }
  }

  try {
    await clientes.actualizarCliente(req.clienteId, { ...datos, wabaId });
  } catch (err) {
    if (esDuplicado(err)) return falla(res, 409, 'Ya Existe Otro Cliente Con Ese CUIT O Teléfono');
    throw err;
  }
  ok(res, 'Cliente Actualizado Correctamente');
}));

router.post('/clientes/:clienteId/desactivar', requireAdmin, resolveClienteAccess, h(async (req, res) => {
  await clientes.desactivarCliente(req.clienteId);
  // Los usuarios de ese Cliente quedan afuera ya, no cuando venza su sesión.
  invalidarSesiones();
  eventos.cerrarCliente(req.clienteId);
  ok(res, 'Cliente Desactivado');
}));

router.post('/clientes/:clienteId/activar', requireAdmin, resolveClienteAccess, h(async (req, res) => {
  await clientes.activarCliente(req.clienteId);
  invalidarSesiones();
  ok(res, 'Cliente Reactivado');
}));

// ── Admin: Usuarios ─────────────────────────────────────────────────────────

router.get('/usuarios', requireAdmin, h(async (req, res) => {
  res.json(await usuarios.listarUsuarios(paginaDe(req)));
}));

router.get('/usuarios/clientes-activos', requireAdmin, h(async (req, res) => {
  res.json({ clientes: await clientes.listarClientesActivos() });
}));

router.get('/usuarios/:id', requireAdmin, h(async (req, res) => {
  const usuario = await usuarios.obtenerUsuario(parseInt(req.params.id, 10) || 0);
  if (!usuario) return falla(res, 404, 'Usuario No Encontrado');
  res.json({ usuario });
}));

function datosUsuario(body) {
  const rol = body.rol === 'admin' ? 'admin' : 'cliente';
  return {
    email: texto(body.email, 200).trim(),
    password: texto(body.password, 200),
    rol,
    clienteId: rol === 'admin' ? null : parseInt(body.clienteId, 10) || null,
  };
}

const PASSWORD_CORTA = `La Contraseña Tiene Que Tener Al Menos ${usuarios.PASSWORD_MIN} Caracteres`;

router.post('/usuarios', requireAdmin, h(async (req, res) => {
  const datos = datosUsuario(req.body ?? {});
  if (!datos.email || !datos.password) return falla(res, 400, 'Completá Email Y Contraseña');
  if (!ES_EMAIL.test(datos.email)) return falla(res, 400, 'Revisá El Email');
  if (datos.password.length < usuarios.PASSWORD_MIN) return falla(res, 400, PASSWORD_CORTA);
  if (datos.rol === 'cliente' && !datos.clienteId) return falla(res, 400, 'Elegí El Cliente Del Usuario');
  try {
    await usuarios.crearUsuario(datos);
  } catch (err) {
    if (esDuplicado(err)) return falla(res, 409, 'Ya existe un usuario con ese email.');
    throw err;
  }
  ok(res, 'Usuario Creado Correctamente');
}));

router.put('/usuarios/:id', requireAdmin, h(async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  const datos = datosUsuario(req.body ?? {});
  if (!datos.email) return falla(res, 400, 'Completá El Email');
  if (!ES_EMAIL.test(datos.email)) return falla(res, 400, 'Revisá El Email');
  if (datos.password && datos.password.length < usuarios.PASSWORD_MIN) return falla(res, 400, PASSWORD_CORTA);
  if (datos.rol === 'cliente' && !datos.clienteId) return falla(res, 400, 'Elegí El Cliente Del Usuario');
  if (id === req.session.usuario.id && datos.rol !== 'admin') return falla(res, 400, 'No Podés Quitarte El Rol De Admin');
  let marca;
  try {
    marca = await usuarios.actualizarUsuario(id, datos);
  } catch (err) {
    if (esDuplicado(err)) return falla(res, 409, 'Ya existe un usuario con ese email.');
    throw err;
  }
  // Las sesiones de ese usuario se revisan ya (rol/Cliente nuevos, o se cortan si
  // cambió la contraseña). A uno mismo no se lo desloguea por cambiarse la clave.
  invalidarSesiones(id);
  if (id === req.session.usuario.id) req.session.passwordMarca = marca;
  else eventos.cerrarUsuario(id);
  ok(res, 'Usuario Actualizado Correctamente');
}));

router.delete('/usuarios/:id', requireAdmin, h(async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  if (id === req.session.usuario.id) return falla(res, 400, 'No Podés Borrar Tu Propio Usuario');
  await usuarios.borrarUsuario(id);
  invalidarSesiones(id);
  eventos.cerrarUsuario(id);
  ok(res, 'Usuario Borrado');
}));

// ── Equipo: usuarios y perfiles de cada Cliente ─────────────────────────────
// Lo administra el propio negocio (permiso "usuarios"). Reglas: nadie da ni toca
// más permisos que los suyos (permisos.cubre), nadie cambia su propio acceso, y
// siempre queda al menos un usuario activo con acceso total (lo cuida el SQL).

const SIN_SQL_EQUIPO = 'Falta Correr El SQL De Usuarios Y Perfiles';
const conSqlEquipo = fn => h(async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (err) {
    if (/Could not find stored procedure|Invalid column name 'perfilId'|Invalid object name 'dbo.Perfiles'/i.test(err.message || '')) return falla(res, 503, SIN_SQL_EQUIPO);
    throw err;
  }
});

const misPermisos = req => (req.session.usuario.rol === 'admin' ? null : req.session.usuario.permisos ?? null);

// Avisa a las pestañas abiertas del Cliente que cambiaron los permisos (vuelven a pedir la sesión).
// Sesiones del portal y conexiones de Claude toman los permisos nuevos al instante.
function permisosCambiaron(clienteId, usuarioId) {
  invalidarSesiones(usuarioId);
  mcpOAuth.olvidarCache();
  eventos.emitir(clienteId, 'permisos');
}

function datosPerfil(body) {
  return {
    nombre: texto(body.nombre, 60).trim().replace(/\s+/g, ' '),
    descripcion: texto(body.descripcion, 200).trim(),
    permisos: permisos.normalizar(body.permisos),
  };
}

// perfilId del body: null/'' = acceso total; si no, un entero.
function perfilDelBody(v) {
  if (v === null || v === undefined || v === '' || v === 'total') return { ok: true, perfilId: null };
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? { ok: true, perfilId: n } : { ok: false };
}

router.get('/clientes/:clienteId/equipo', resolveClienteAccess, conSqlEquipo(async (req, res) => {
  const mios = misPermisos(req);
  const [{ usuarios: lista, limite }, perfiles] = await Promise.all([equipo.listarUsuarios(req.clienteId), equipo.listarPerfiles(req.clienteId)]);
  const puedoEditar = permisos.puede(mios, 'usuarios', permisos.EDITAR);
  res.set('Cache-Control', 'no-store');
  res.json({
    modulos: permisos.catalogo(),
    yo: { id: req.session.usuario.id, perfilId: req.session.usuario.perfilId ?? null, total: mios == null, permisos: mios, puedeEditar: puedoEditar },
    limite,
    passwordMin: usuarios.PASSWORD_MIN,
    usuarios: lista.map(u => ({
      ...u,
      // Se puede tocar si no es uno mismo y no tiene más permisos que uno.
      editable: puedoEditar && u.id !== req.session.usuario.id && permisos.cubre(mios, u.permisos),
    })),
    perfiles: perfiles.map(p => ({
      ...p,
      asignable: permisos.cubre(mios, p.permisos),
      editable: puedoEditar && permisos.cubre(mios, p.permisos) && p.id !== req.session.usuario.perfilId,
    })),
  });
}));

// Nombre, usuario y email del body (alta y edición). { ok, datos } | { ok: false, mensaje }
function datosUsuarioEquipo(body) {
  const datos = {
    nombre: texto(body?.nombre, 100).trim().replace(/\s+/g, ' '),
    usuario: usuarios.normalizarUsuario(texto(body?.usuario, 40)),
    email: texto(body?.email, 200).trim().toLowerCase(),
    password: texto(body?.password, 200),
  };
  if (!datos.nombre) return { ok: false, mensaje: 'Poné El Nombre De La Persona' };
  if (!usuarios.USUARIO_RE.test(datos.usuario)) return { ok: false, mensaje: 'El Usuario Va De 3 A 40 Letras, Números, Punto O Guion, Sin Espacios' };
  if (!ES_EMAIL.test(datos.email)) return { ok: false, mensaje: 'Revisá El Email' };
  if (datos.password && datos.password.length < usuarios.PASSWORD_MIN) return { ok: false, mensaje: `La Contraseña Tiene Que Tener Al Menos ${usuarios.PASSWORD_MIN} Caracteres` };
  return { ok: true, datos };
}

const MENSAJE_ALTA = {
  perfil_invalido: [400, 'Ese Perfil Ya No Existe'],
  limite: [409, 'Llegaste Al Tope De Usuarios De Tu Plan: Desactivá O Borrá Uno, O Escribinos Para Sumar Más'],
  usuario_repetido: [409, 'Ese Nombre De Usuario Ya Está Tomado: Probá Otro'],
  email_repetido: [409, 'Ese Email Ya Tiene Un Usuario En Ryu Hub'],
  no_existe: [404, 'Usuario No Encontrado'],
};

router.get('/clientes/:clienteId/equipo/usuarios/:id/foto', resolveClienteAccess, conSqlImagenes(async (req, res) => {
  mandarImagen(req, res, await equipo.foto(req.clienteId, Number(req.params.id)));
}));

router.post('/clientes/:clienteId/equipo/usuarios', resolveClienteAccess, conSqlEquipo(async (req, res) => {
  const d = datosUsuarioEquipo(req.body);
  if (!d.ok) return falla(res, 400, d.mensaje);
  const { nombre, usuario, email, password } = d.datos;
  // Con contraseña entra ya; sin ella le llega la invitación para elegirla.
  const conPassword = req.body?.modo !== 'invitacion';
  if (conPassword && !password) return falla(res, 400, `Poné Una Contraseña De Al Menos ${usuarios.PASSWORD_MIN} Caracteres`);
  const perfil = perfilDelBody(req.body?.perfilId);
  if (!perfil.ok) return falla(res, 400, 'Elegí Un Perfil');
  const mios = misPermisos(req);
  if (perfil.perfilId == null && mios != null) return falla(res, 403, 'Solo Alguien Con Acceso Total Puede Dar Acceso Total');
  if (perfil.perfilId != null) {
    const p = (await equipo.listarPerfiles(req.clienteId)).find(x => x.id === perfil.perfilId);
    if (!p) return falla(res, 400, 'Ese Perfil Ya No Existe');
    if (!permisos.cubre(mios, p.permisos)) return falla(res, 403, 'Ese Perfil Tiene Más Permisos Que El Tuyo');
  }
  let alta;
  try {
    const passwordHash = conPassword ? await bcrypt.hash(password, usuarios.COSTO_BCRYPT) : null;
    alta = await equipo.alta(req.clienteId, { usuario, nombre, email, passwordHash, perfilId: perfil.perfilId });
  } catch (err) {
    if (esDuplicado(err)) return falla(res, 409, /UX_Usuarios_usuario/.test(err.message) ? MENSAJE_ALTA.usuario_repetido[1] : MENSAJE_ALTA.email_repetido[1]);
    throw err;
  }
  if (alta.resultado !== 'ok') return falla(res, ...(MENSAJE_ALTA[alta.resultado] || MENSAJE_ALTA.perfil_invalido));
  eventos.emitir(req.clienteId, 'permisos');
  if (conPassword) {
    logs.info('equipo_alta', { clienteId: req.clienteId, detalle: { usuario, email, perfilId: perfil.perfilId } });
    return ok(res, `Listo: ${nombre} Ya Puede Entrar Con El Usuario ${usuario}`, { usuario: { id: alta.id, usuario } });
  }
  const cliente = await clientes.obtenerCliente(req.clienteId);
  const invitacion = await invitaciones.invitar({
    usuario: { id: alta.id, email, razonSocial: cliente?.razonSocial },
    tipo: 'activar',
    baseUrl: oauthState.baseUrl(req),
    creadaPor: req.session.usuario.email,
  });
  logs.info('equipo_invitado', { clienteId: req.clienteId, detalle: { email, perfilId: perfil.perfilId, mailEnviado: invitacion.enviado } });
  (invitacion.enviado ? ok : aviso)(res,
    invitacion.enviado ? `Le Mandamos La Invitación A ${email}` : 'Usuario Creado, Pero No Pudimos Mandar El Mail: Copiá El Link',
    { invitacion: { ...invitacion, razonSocial: cliente?.razonSocial } });
}));

// Carga el usuario del Cliente y controla que se pueda tocar (no uno mismo, no con más permisos).
async function usuarioEditable(req, res) {
  const id = parseInt(req.params.id, 10);
  if (id === req.session.usuario.id) { falla(res, 400, 'No Podés Cambiar Tu Propio Acceso: Pedíselo A Otro Usuario Con Acceso Total'); return null; }
  const u = await equipo.obtenerUsuario(req.clienteId, id);
  if (!u) { falla(res, 404, 'Usuario No Encontrado'); return null; }
  if (!permisos.cubre(misPermisos(req), u.permisos)) { falla(res, 403, 'Ese Usuario Tiene Más Permisos Que Vos'); return null; }
  return u;
}

const MENSAJE_EQUIPO = {
  no_existe: [404, 'Usuario No Encontrado'],
  perfil_invalido: [400, 'Ese Perfil Ya No Existe'],
  ultimo_total: [409, 'Tiene Que Quedar Al Menos Un Usuario Activo Con Acceso Total'],
};

router.put('/clientes/:clienteId/equipo/usuarios/:id', resolveClienteAccess, conSqlEquipo(async (req, res) => {
  const u = await usuarioEditable(req, res);
  if (!u) return;
  // Datos (nombre, usuario, email, contraseña nueva): se mandan juntos desde el modal de Editar.
  if (req.body?.datos) {
    const d = datosUsuarioEquipo(req.body.datos);
    if (!d.ok) return falla(res, 400, d.mensaje);
    const passwordHash = d.datos.password ? await bcrypt.hash(d.datos.password, usuarios.COSTO_BCRYPT) : null;
    let resultado;
    try {
      resultado = await equipo.actualizarDatos(req.clienteId, u.id, { ...d.datos, passwordHash });
    } catch (err) {
      if (esDuplicado(err)) return falla(res, 409, /UX_Usuarios_usuario/.test(err.message) ? MENSAJE_ALTA.usuario_repetido[1] : MENSAJE_ALTA.email_repetido[1]);
      throw err;
    }
    if (resultado !== 'ok') return falla(res, ...(MENSAJE_ALTA[resultado] || MENSAJE_ALTA.no_existe));
    // Contraseña nueva: requireAuth le corta las sesiones abiertas.
    permisosCambiaron(req.clienteId, u.id);
    if (passwordHash) eventos.cerrarUsuario(u.id);
    logs.info('equipo_datos', { clienteId: req.clienteId, detalle: { usuarioId: u.id, usuario: d.datos.usuario, email: d.datos.email, password: passwordHash ? 'cambiada' : undefined } });
    return ok(res, passwordHash ? 'Datos Guardados: Tiene Que Entrar Con La Contraseña Nueva' : 'Datos Guardados');
  }
  const perfil = req.body?.perfilId === undefined ? { ok: true, perfilId: u.perfilId } : perfilDelBody(req.body.perfilId);
  if (!perfil.ok) return falla(res, 400, 'Elegí Un Perfil');
  const activo = req.body?.activo === undefined ? u.activo : req.body.activo === true;
  const mios = misPermisos(req);
  if (perfil.perfilId == null && mios != null && u.perfilId != null) return falla(res, 403, 'Solo Alguien Con Acceso Total Puede Dar Acceso Total');
  if (perfil.perfilId != null && perfil.perfilId !== u.perfilId) {
    const p = (await equipo.listarPerfiles(req.clienteId)).find(x => x.id === perfil.perfilId);
    if (!p) return falla(res, 400, 'Ese Perfil Ya No Existe');
    if (!permisos.cubre(mios, p.permisos)) return falla(res, 403, 'Ese Perfil Tiene Más Permisos Que El Tuyo');
  }
  const resultado = await equipo.actualizarUsuario(req.clienteId, u.id, { perfilId: perfil.perfilId, activo });
  if (resultado !== 'ok') return falla(res, ...(MENSAJE_EQUIPO[resultado] || MENSAJE_EQUIPO.no_existe));
  permisosCambiaron(req.clienteId, u.id);
  if (!activo) eventos.cerrarUsuario(u.id);
  logs.info('equipo_actualizado', { clienteId: req.clienteId, detalle: { email: u.email, perfilId: perfil.perfilId, activo } });
  ok(res, !activo && u.activo ? 'Usuario Desactivado: Ya No Puede Entrar' : activo && !u.activo ? 'Usuario Reactivado' : 'Acceso Actualizado');
}));

router.delete('/clientes/:clienteId/equipo/usuarios/:id', resolveClienteAccess, conSqlEquipo(async (req, res) => {
  const u = await usuarioEditable(req, res);
  if (!u) return;
  const resultado = await equipo.borrarUsuario(req.clienteId, u.id);
  if (resultado !== 'ok') return falla(res, ...(MENSAJE_EQUIPO[resultado] || MENSAJE_EQUIPO.no_existe));
  invalidarSesiones(u.id);
  eventos.cerrarUsuario(u.id);
  mcpOAuth.olvidarCache();
  logs.info('equipo_borrado', { clienteId: req.clienteId, detalle: { email: u.email } });
  ok(res, 'Usuario Borrado');
}));

// Vuelve a mandar el link a quien todavía no activó su cuenta.
router.post('/clientes/:clienteId/equipo/usuarios/:id/invitacion', resolveClienteAccess, conSqlEquipo(async (req, res) => {
  const u = await usuarioEditable(req, res);
  if (!u) return;
  if (!u.pendiente) return falla(res, 400, 'Ese Usuario Ya Activó Su Cuenta');
  if (!u.activo) return falla(res, 400, 'Primero Reactivá El Usuario');
  const invitacion = await invitaciones.invitar({ usuario: u, tipo: 'activar', baseUrl: oauthState.baseUrl(req), creadaPor: req.session.usuario.email });
  (invitacion.enviado ? ok : aviso)(res,
    invitacion.enviado ? `Le Mandamos El Link A ${u.email}` : 'No Pudimos Mandar El Mail: Copiá El Link',
    { invitacion: { ...invitacion, razonSocial: u.razonSocial } });
}));

async function validarPerfil(req, res, datos) {
  if (!datos.nombre) { falla(res, 400, 'Ponele Un Nombre Al Perfil'); return false; }
  if (/^acceso total$/i.test(datos.nombre)) { falla(res, 400, '"Acceso Total" Ya Existe: Elegí Otro Nombre'); return false; }
  if (!permisos.puede(datos.permisos, permisos.CLAVES)) { falla(res, 400, 'Dale Acceso A Al Menos Una Sección'); return false; }
  if (!permisos.cubre(misPermisos(req), datos.permisos)) { falla(res, 403, 'No Podés Dar Permisos Que Vos No Tenés'); return false; }
  return true;
}

router.post('/clientes/:clienteId/equipo/perfiles', resolveClienteAccess, conSqlEquipo(async (req, res) => {
  const datos = datosPerfil(req.body ?? {});
  if (!(await validarPerfil(req, res, datos))) return;
  let id;
  try {
    id = await equipo.guardarPerfil(req.clienteId, datos, req.session.usuario.email);
  } catch (err) {
    if (esDuplicado(err)) return falla(res, 409, 'Ya Tenés Un Perfil Con Ese Nombre');
    throw err;
  }
  logs.info('perfil_creado', { clienteId: req.clienteId, detalle: { id, nombre: datos.nombre } });
  ok(res, `Perfil «${datos.nombre}» Creado`, { id });
}));

router.put('/clientes/:clienteId/equipo/perfiles/:id', resolveClienteAccess, conSqlEquipo(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const actual = (await equipo.listarPerfiles(req.clienteId)).find(p => p.id === id);
  if (!actual) return falla(res, 404, 'Perfil No Encontrado');
  if (id === req.session.usuario.perfilId) return falla(res, 400, 'No Podés Editar Tu Propio Perfil');
  if (!permisos.cubre(misPermisos(req), actual.permisos)) return falla(res, 403, 'Ese Perfil Tiene Más Permisos Que El Tuyo');
  const datos = datosPerfil(req.body ?? {});
  if (!(await validarPerfil(req, res, datos))) return;
  try {
    await equipo.guardarPerfil(req.clienteId, { ...datos, id }, req.session.usuario.email);
  } catch (err) {
    if (esDuplicado(err)) return falla(res, 409, 'Ya Tenés Un Perfil Con Ese Nombre');
    throw err;
  }
  permisosCambiaron(req.clienteId);
  logs.info('perfil_actualizado', { clienteId: req.clienteId, detalle: { id, nombre: datos.nombre } });
  ok(res, actual.usuarios ? `Perfil Guardado: Ya Aplica A ${actual.usuarios} ${actual.usuarios === 1 ? 'Usuario' : 'Usuarios'}` : 'Perfil Guardado');
}));

router.delete('/clientes/:clienteId/equipo/perfiles/:id', resolveClienteAccess, conSqlEquipo(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const actual = (await equipo.listarPerfiles(req.clienteId)).find(p => p.id === id);
  if (!actual) return falla(res, 404, 'Perfil No Encontrado');
  if (!permisos.cubre(misPermisos(req), actual.permisos)) return falla(res, 403, 'Ese Perfil Tiene Más Permisos Que El Tuyo');
  const resultado = await equipo.borrarPerfil(req.clienteId, id);
  if (resultado === 'en_uso') return falla(res, 409, 'Ese Perfil Tiene Usuarios: Pasalos A Otro Perfil Antes De Borrarlo');
  if (resultado !== 'ok') return falla(res, 404, 'Perfil No Encontrado');
  logs.info('perfil_borrado', { clienteId: req.clienteId, detalle: { id, nombre: actual.nombre } });
  ok(res, 'Perfil Borrado');
}));

// ── Asistentes de IA (conector MCP: Claude, ChatGPT, Gemini, Grok…) ────────
// La tarjeta de Integraciones: la URL para pegar en la IA y las conexiones. Cada
// usuario ve y corta las suyas; quien puede editar Integraciones, las de todos.

router.get('/clientes/:clienteId/claude', resolveClienteAccess, h(async (req, res) => {
  const mios = misPermisos(req);
  const todas = permisos.puede(mios, 'integraciones', permisos.EDITAR);
  let conexiones = [];
  let sinSql = false;
  try {
    conexiones = await mcpOAuth.listarConexiones(req.clienteId, todas ? null : req.session.usuario.id);
  } catch (err) {
    if (!/Could not find stored procedure/i.test(err.message || '')) throw err;
    sinSql = true;
  }
  res.set('Cache-Control', 'no-store');
  res.json({
    url: `${urlPublica(req)}/mcp`,
    nivel: permisos.nivel(mios, 'claude'),
    todas,
    sinSql,
    conexiones: conexiones.map(c => ({ ...c, mia: c.usuarioId === req.session.usuario.id })),
    // "Revisar y aprender" de Chats: el pedido que se le escribe a la IA ({dias} = días).
    promptRevisar: PROMPT_REVISAR,
  });
}));

router.post('/clientes/:clienteId/claude/:id/desconectar', resolveClienteAccess, h(async (req, res) => {
  const todas = permisos.puede(misPermisos(req), 'integraciones', permisos.EDITAR);
  const listo = await mcpOAuth.revocarConexion(req.clienteId, parseInt(req.params.id, 10), todas ? null : req.session.usuario.id);
  if (!listo) return falla(res, 404, 'Esa Conexión Ya No Existe');
  logs.info('claude_desconectado', { clienteId: req.clienteId, detalle: { id: req.params.id } });
  ok(res, 'Asistente Desconectado: Ya No Puede Entrar');
}));

// Pantalla "Autorizar" (/autorizar): qué IA pide entrar y a qué negocio.
function clienteParaClaude(req) {
  const u = req.session.usuario;
  return u.rol === 'admin' ? req.session.clienteActivo ?? null : u.clienteId;
}

router.get('/oauth/solicitud', h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const s = await mcpOAuth.validarSolicitud(req.query);
  if (s.error) return falla(res, 400, s.descripcion);
  const clienteId = clienteParaClaude(req);
  const cliente = clienteId ? await clientes.obtenerCliente(clienteId) : null;
  const nivel = permisos.nivel(misPermisos(req), 'claude');
  res.json({
    ok: true,
    app: s.app.nombre || 'Tu asistente de IA',
    // A dónde vuelve el código y si es de una IA conocida (el nombre lo pone la app: mcpOAuthService.origenDe).
    origen: mcpOAuth.origenDe(s.app, s.redirectUri),
    cliente: cliente?.razonSocial || null,
    email: req.session.usuario.email,
    nivel,
    motivo: !clienteId ? 'Elegí un negocio en Administración › Clientes antes de conectar un asistente de IA.'
      : nivel < permisos.VER ? 'Tu perfil no tiene permiso para conectar asistentes de IA. Pedíselo a quien administra los usuarios de tu negocio.'
        : null,
  });
}));

router.post('/oauth/autorizar', h(async (req, res) => {
  const b = req.body ?? {};
  const s = await mcpOAuth.validarSolicitud(b);
  if (s.error) return falla(res, 400, s.descripcion);
  if (b.permitir !== true) return res.json({ ok: true, redirect: mcpOAuth.urlDeVuelta(s.redirectUri, { error: 'access_denied', state: s.state }) });
  const origen = mcpOAuth.origenDe(s.app, s.redirectUri);
  if (origen.tipo === 'suplantacion') {
    logs.warn('claude_suplantacion', { usuario: req.session.usuario.email, detalle: { app: s.app.nombre, clientId: s.app.clientId, destino: origen.destino } });
    return falla(res, 403, `Conexión Bloqueada: Dice Ser ${origen.marca} Pero Devuelve A ${origen.destino}`);
  }
  const clienteId = clienteParaClaude(req);
  if (!clienteId) return falla(res, 400, 'Elegí Un Negocio Antes De Conectar Un Asistente De IA');
  if (permisos.nivel(misPermisos(req), 'claude') < permisos.VER) return falla(res, 403, 'Tu Perfil No Tiene Permiso Para Conectar Asistentes De IA');
  const code = await mcpOAuth.crearCodigo({
    clientId: s.app.clientId,
    usuarioId: req.session.usuario.id,
    clienteId,
    redirectUri: s.redirectUri,
    codeChallenge: s.codeChallenge,
    passwordMarca: req.session.passwordMarca ?? null,
  });
  logs.info('claude_autorizado', { clienteId, detalle: { app: s.app.nombre || s.app.clientId, destino: origen.destino, tipo: origen.tipo } });
  res.json({ ok: true, redirect: mcpOAuth.urlDeVuelta(s.redirectUri, { code, state: s.state }) });
}));

// ── Mi Negocio ──────────────────────────────────────────────────────────────

router.get('/clientes/:clienteId/negocio', resolveClienteAccess, h(async (req, res) => {
  const [contexto, telefonoAlertas, horarioBot] = await Promise.all([
    clientes.obtenerContexto(req.clienteId),
    clientes.obtenerTelefonoAlertas(req.clienteId),
    // Si todavía no se corrió el SQL del horario, la página carga igual (sin horario).
    clientes.obtenerHorarioBot(req.clienteId).catch(err => {
      console.warn(`[negocio] No se pudo leer el horario del bot: ${err.message}`);
      return { desde: null, hasta: null };
    }),
  ]);
  res.json({ contexto: contexto || '', telefonoAlertas: telefonoAlertas || '', horarioBot });
}));

router.put('/clientes/:clienteId/negocio', resolveClienteAccess, h(async (req, res) => {
  await clientes.actualizarContexto(req.clienteId, texto(req.body.contextoNegocio, 8000));
  ok(res, 'Información Guardada');
}));

// Número al que el bot le escribe por WhatsApp cuando un chat pasa a revisión
// humana (piden una persona o insultan). Vacío = no se avisa a nadie.
router.put('/clientes/:clienteId/negocio/alertas', resolveClienteAccess, h(async (req, res) => {
  // Siempre internacional (WhatsApp rechaza "3873300107" con "(#100) Invalid parameter"): 10 dígitos o menos = sin código de
  // país; Argentina sin el 9 de celular (54 + 10 dígitos) se completa.
  let digitos = texto(req.body.telefonoAlertas, 40).replace(/\D/g, '').replace(/^00/, '');
  if (/^54\d{10}$/.test(digitos)) digitos = `549${digitos.slice(2)}`;
  if (digitos && (digitos.length < 11 || digitos.length > 15)) {
    return falla(res, 400, 'Número Inválido: Poné El Código De País, Ej. +54 9 11 1234-5678');
  }
  await clientes.setTelefonoAlertas(req.clienteId, digitos || null);
  (digitos ? ok : aviso)(res, digitos ? 'Número De Alertas Guardado' : 'Sin Número De Alertas: Nadie Recibe El Aviso Por WhatsApp', { telefonoAlertas: digitos });
}));

// Alertas por mail a los admins (alertasMailService): hasta 4 mails + qué alertas les llegan.
router.get('/clientes/:clienteId/negocio/alertas-mail', resolveClienteAccess, h(async (req, res) => {
  res.json(await alertasMail.obtener(req.clienteId));
}));

router.put('/clientes/:clienteId/negocio/alertas-mail', resolveClienteAccess, h(async (req, res) => {
  const lista = Array.isArray(req.body.mails) ? req.body.mails.map(m => texto(m, 200)).filter(Boolean) : [];
  const mails = alertasMail.parsearMails(lista.join(';'));
  if (!mails) return falla(res, 400, 'Hay Un Mail Inválido: Revisalo (Ej. Nombre@Gmail.com)');
  if (mails.length > alertasMail.MAXIMO_MAILS) return falla(res, 400, `Se Pueden Cargar Hasta ${alertasMail.MAXIMO_MAILS} Mails`);
  const alertas = Object.fromEntries(alertasMail.ALERTAS.map(a => [a, req.body[a] === true]));
  await alertasMail.guardar(req.clienteId, { mails, alertas, email: req.session.usuario.email });
  (mails.length ? ok : aviso)(res, mails.length ? 'Alertas Por Mail Guardadas' : 'Sin Mails: No Le Llega Ninguna Alerta A Nadie', { mails });
}));

router.post('/clientes/:clienteId/negocio/alertas-mail/probar', resolveClienteAccess, h(async (req, res) => {
  const motivo = await alertasMail.enviarPrueba(req.clienteId);
  motivo ? falla(res, 400, motivo) : ok(res, 'Reporte De Prueba Enviado');
}));

// Horario de atención del bot (hora Argentina): hasta 5 tramos { desde, hasta }. Sin horario = las 24 hs.
router.put('/clientes/:clienteId/negocio/horario', resolveClienteAccess, h(async (req, res) => {
  const conHorario = req.body.activo === true;
  let tramos = [];
  if (conHorario) {
    const v = clientes.validarTramos(req.body.tramos);
    if (v.error) return falla(res, 400, v.error);
    tramos = v.tramos;
  }
  await clientes.setHorarioBot(req.clienteId, tramos);
  const horarioBot = { desde: tramos[0]?.desde ?? null, hasta: tramos[0]?.hasta ?? null, tramos };
  ok(res, conHorario ? 'Horario Guardado' : 'El Bot Responde Las 24 Hs', { horarioBot });
}));

// ── Modelo de IA del bot ────────────────────────────────────────────────────
// Con qué modelo de Claude responde el bot de este negocio y cuánto sale cada respuesta.

router.get('/clientes/:clienteId/negocio/modelo', resolveClienteAccess, h(async (req, res) => {
  res.json(await modeloIA.obtener(req.clienteId));
}));

router.put('/clientes/:clienteId/negocio/modelo', resolveClienteAccess, h(async (req, res) => {
  let modelo;
  try {
    modelo = await modeloIA.guardar(req.clienteId, texto(req.body.modelo, 60));
  } catch (err) {
    if (/campo inválido|Invalid column name 'modeloIA'/i.test(err.message || '')) return falla(res, 503, 'Falta Actualizar La Base: Avisale Al Soporte De Ryu');
    throw err;
  }
  if (!modelo) return falla(res, 400, 'Elegí Uno De Los Modelos De La Lista');
  logs.info('modelo_ia_cambiado', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { modelo: modelo.id } });
  ok(res, `Listo: El Bot Ahora Responde Con ${modelo.nombre}`, { modelo: modelo.id });
}));

// ── Aprendizajes ────────────────────────────────────────────────────────────
// Pares pregunta → respuesta que el bot suma a su system prompt.

router.get('/clientes/:clienteId/aprendizajes', resolveClienteAccess, h(async (req, res) => {
  res.json({ rows: await aprendizajes.listar(req.clienteId), tope: aprendizajes.TOPE_ACTIVOS });
}));

function datosAprendizaje(body) {
  return {
    pregunta: texto(body.pregunta, aprendizajes.MAX_PREGUNTA).trim(),
    respuesta: texto(body.respuesta, aprendizajes.MAX_RESPUESTA).trim(),
  };
}

const MENSAJE_TOPE = `Llegaste Al Tope De ${aprendizajes.TOPE_ACTIVOS} Aprendizajes Activos: Desactivá O Borrá Alguno`;

router.post('/clientes/:clienteId/aprendizajes', resolveClienteAccess, h(async (req, res) => {
  const datos = datosAprendizaje(req.body);
  if (!datos.pregunta || !datos.respuesta) return falla(res, 400, 'Completá La Pregunta Y La Respuesta');
  const origenUserId = texto(req.body.origenUserId, 100) || null;
  const resultado = await aprendizajes.guardar(req.clienteId, { ...datos, origenUserId }, req.session.usuario.email);
  if (resultado === 'tope') return falla(res, 400, MENSAJE_TOPE);
  ok(res, 'Aprendizaje Guardado: El Bot Ya Lo Usa');
}));

router.post('/clientes/:clienteId/aprendizajes/:id', resolveClienteAccess, h(async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  const datos = datosAprendizaje(req.body);
  if (!datos.pregunta || !datos.respuesta) return falla(res, 400, 'Completá La Pregunta Y La Respuesta');
  const resultado = await aprendizajes.guardar(req.clienteId, { ...datos, id }, req.session.usuario.email);
  if (resultado === 'no_existe') return falla(res, 404, 'Aprendizaje No Encontrado');
  ok(res, 'Aprendizaje Actualizado');
}));

router.post('/clientes/:clienteId/aprendizajes/:id/activo', resolveClienteAccess, h(async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  const activo = req.body.activo === true;
  const resultado = await aprendizajes.setActivo(req.clienteId, id, activo, req.session.usuario.email);
  if (resultado === 'tope') return falla(res, 400, MENSAJE_TOPE);
  if (resultado === 'no_existe') return falla(res, 404, 'Aprendizaje No Encontrado');
  (activo ? ok : aviso)(res, activo ? 'Aprendizaje Activado' : 'Aprendizaje Desactivado: El Bot Ya No Lo Usa');
}));

router.post('/clientes/:clienteId/aprendizajes/:id/borrar', resolveClienteAccess, h(async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  if (!(await aprendizajes.borrar(req.clienteId, id))) return falla(res, 404, 'Aprendizaje No Encontrado');
  ok(res, 'Aprendizaje Borrado');
}));

// ── Respuestas rápidas ──────────────────────────────────────────────────────
// Como las de WhatsApp Business: en el chat, "/" + atajo pone el mensaje guardado.

router.get('/clientes/:clienteId/respuestas-rapidas', resolveClienteAccess, h(async (req, res) => {
  res.json({ rows: await respuestasRapidas.listar(req.clienteId), tope: respuestasRapidas.TOPE });
}));

function datosRespuestaRapida(body) {
  return {
    atajo: respuestasRapidas.limpiarAtajo(body.atajo),
    mensaje: texto(body.mensaje, respuestasRapidas.MAX_MENSAJE).trim(),
  };
}

const MENSAJE_RESPUESTA_RAPIDA = {
  repetido: 'Ya Tenés Otra Respuesta Rápida Con Ese Atajo',
  tope: `Llegaste Al Tope De ${respuestasRapidas.TOPE} Respuestas Rápidas: Borrá Alguna`,
  no_existe: 'Respuesta Rápida No Encontrada',
};

router.post('/clientes/:clienteId/respuestas-rapidas', resolveClienteAccess, h(async (req, res) => {
  const datos = datosRespuestaRapida(req.body);
  if (!datos.atajo || !datos.mensaje) return falla(res, 400, 'Completá El Atajo Y El Mensaje');
  const resultado = await respuestasRapidas.guardar(req.clienteId, datos, req.session.usuario.email);
  if (resultado !== 'ok') return falla(res, resultado === 'no_existe' ? 404 : 400, MENSAJE_RESPUESTA_RAPIDA[resultado]);
  ok(res, 'Respuesta Rápida Guardada');
}));

router.post('/clientes/:clienteId/respuestas-rapidas/importar', resolveClienteAccess, h(async (req, res) => {
  const lista = (Array.isArray(req.body.respuestas) ? req.body.respuestas : []).slice(0, respuestasRapidas.TOPE)
    .map(r => datosRespuestaRapida(r || {}))
    .filter(r => r.atajo && r.mensaje);
  if (!lista.length) return falla(res, 400, 'No Encontramos Respuestas Para Cargar');
  const r = await respuestasRapidas.importar(req.clienteId, lista, req.session.usuario.email);
  const extra = [r.repetidas ? `${r.repetidas} Ya Estaban` : '', r.sinLugar ? `${r.sinLugar} No Entraron (Tope ${respuestasRapidas.TOPE})` : ''].filter(Boolean).join(', ');
  (r.agregadas ? ok : aviso)(res, `${r.agregadas} Respuestas Rápidas Cargadas${extra ? ` · ${extra}` : ''}`, r);
}));

router.post('/clientes/:clienteId/respuestas-rapidas/:id', resolveClienteAccess, h(async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  const datos = datosRespuestaRapida(req.body);
  if (!datos.atajo || !datos.mensaje) return falla(res, 400, 'Completá El Atajo Y El Mensaje');
  const resultado = await respuestasRapidas.guardar(req.clienteId, { ...datos, id }, req.session.usuario.email);
  if (resultado !== 'ok') return falla(res, resultado === 'no_existe' ? 404 : 400, MENSAJE_RESPUESTA_RAPIDA[resultado]);
  ok(res, 'Respuesta Rápida Actualizada');
}));

router.post('/clientes/:clienteId/respuestas-rapidas/:id/borrar', resolveClienteAccess, h(async (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  if (!(await respuestasRapidas.borrar(req.clienteId, id))) return falla(res, 404, MENSAJE_RESPUESTA_RAPIDA.no_existe);
  ok(res, 'Respuesta Rápida Borrada');
}));

// Interruptor general del bot.
router.post('/clientes/:clienteId/negocio/bot', resolveClienteAccess, h(async (req, res) => {
  const activo = req.body.activo === true;
  await clientes.setBotGeneral(req.clienteId, activo);
  const mensaje = activo ? 'Bot Encendido Para Todos Los Chats' : 'Bot Apagado: No Responde A Ningún Chat';
  (activo ? ok : aviso)(res, mensaje, { activo });
}));

// Default para números nuevos (lo cambia cualquier usuario de su Cliente).
router.post('/clientes/:clienteId/negocio/chats-nuevos', resolveClienteAccess, h(async (req, res) => {
  const activo = req.body.activo === true;
  await clientes.setBotChatsNuevos(req.clienteId, activo);
  ok(res, activo ? 'Los Chats Nuevos Arrancan Con El Bot Respondiendo' : 'Los Chats Nuevos Arrancan Sin Respuesta Del Bot', { activo });
}));

// ── Artículos ───────────────────────────────────────────────────────────────

router.get('/clientes/:clienteId/articulos', resolveClienteAccess, h(async (req, res) => {
  const [resultado, shopifyConexion] = await Promise.all([
    articulos.listarArticulos(req.clienteId, {
      page: paginaDe(req),
      q: texto(req.query.q, 100),
      estado: texto(req.query.estado, 20),
    }),
    shopify.obtenerConexionActiva(req.clienteId),
  ]);
  // Sin Shopify, la tienda (Tiendanube / Mercado Libre) que le suma productos al catálogo.
  const tienda = shopifyConexion ? null
    : (await tiendas.listar(req.clienteId)).find(c => c.catalogo && c.estado !== 'desinstalada');
  const tiendaConexion = tienda ? { ...tiendas.publica(tienda), nombrePlataforma: tiendas.NOMBRES[tienda.plataforma] } : null;
  res.json({ ...resultado, shopifyConexion, tiendaConexion });
}));

// Toda la info guardada del artículo (también los de Shopify), para el modal.
router.get('/clientes/:clienteId/articulos/:id/detalle', resolveClienteAccess, h(async (req, res) => {
  const articulo = await articulos.obtenerDetalle(req.params.id, req.clienteId);
  if (!articulo) return falla(res, 404, 'Artículo No Encontrado');
  res.json({ articulo });
}));

// Con Shopify conectado, los Artículos que vienen de Shopify se editan allá:
// si se tocaran acá, el próximo aviso de Shopify pisaría el cambio igual.
// Los de Tiendanube sí se editan acá (`enTienda`): el cambio va a Tiendanube y
// vuelve; activar/desactivar no, porque la sync lo pisaría.
function articuloEditable({ enTienda = false } = {}) {
  return h(async (req, res, next) => {
    const [articulo, conexion] = await Promise.all([
      articulos.obtenerArticulo(parseInt(req.params.id, 10) || 0, req.clienteId),
      shopify.obtenerConexionActiva(req.clienteId),
    ]);
    if (!articulo) return falla(res, 404, 'Artículo No Encontrado');
    if (articulo.origen === 'shopify' && conexion) return falla(res, 409, 'Este Artículo Se Edita En Shopify');
    // Lo mismo con Tiendanube y Mercado Libre: la próxima sync pisaría el cambio.
    if (tiendas.PLATAFORMAS.includes(articulo.origen)) {
      const t = await tiendas.obtener(req.clienteId, articulo.origen);
      if (t && t.estado !== 'desinstalada' && t.catalogo) {
        if (!enTienda || articulo.origen !== 'tiendanube') return falla(res, 409, `Este Artículo Se Edita En ${tiendas.NOMBRES[articulo.origen]}`);
        req.enTienda = { conexion: t, externoId: await articulos.tiendaOrigen(articulo.id, req.clienteId) };
      }
    }
    req.articulo = articulo;
    next();
  });
}
const bloquearSiEsDeShopify = articuloEditable();
const editableEnTienda = articuloEditable({ enTienda: true });

// Error de Tiendanube al editar → toast en criollo.
function fallaTiendanube(res, err) {
  if (!(err instanceof tiendanube.ErrorTiendanube)) throw err;
  if (err.status === 403) return falla(res, 409, 'Tiendanube No Dio Permiso Para Editar: Volvé A Conectar La Tienda Desde Integraciones');
  return falla(res, err.status === 404 ? 404 : 502, err.message);
}

// Número finito >= 0 (precio) o entero >= 0 (stock). null si viene vacío; NaN si es inválido.
function numeroDe(v, { entero = false } = {}) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 999999999 || (entero && !Number.isInteger(n))) return NaN;
  return entero ? n : Math.round(n * 100) / 100;
}

// Los largos son los de las columnas de Articulos (si no, SQL corta con error).
function datosArticulo(body) {
  return {
    codigo: texto(body.codigo, 50).trim(),
    nombre: texto(body.nombre, 200).trim(),
    descripcion: texto(body.descripcion, 4000).trim(),
    precio: numeroDe(body.precio),
    usaStock: Boolean(body.usaStock),
  };
}

router.post('/clientes/:clienteId/articulos', resolveClienteAccess, h(async (req, res) => {
  const body = req.body ?? {};
  const datos = datosArticulo(body);
  if (!datos.nombre || datos.precio === null) return falla(res, 400, 'Completá Nombre Y Precio');
  if (Number.isNaN(datos.precio)) return falla(res, 400, 'Revisá El Precio');
  const cantidadInicial = numeroDe(body.cantidadInicial, { entero: true }) ?? 0;
  if (Number.isNaN(cantidadInicial)) return falla(res, 400, 'Revisá La Cantidad: Tiene Que Ser Un Número Entero');
  await articulos.crearArticulo(req.clienteId, { ...datos, cantidadInicial });
  ok(res, 'Artículo Creado Correctamente');
}));

router.get('/clientes/:clienteId/articulos/:id', resolveClienteAccess, editableEnTienda, h(async (req, res) => {
  if (!req.enTienda) return res.json({ articulo: req.articulo });
  // Para el formulario: stock y oferta actuales (vienen de la tienda).
  const [d, fotos] = await Promise.all([
    articulos.obtenerDetalle(req.articulo.id, req.clienteId),
    // Si Tiendanube no responde, el formulario igual abre (sin la sección de fotos).
    tiendanube.fotos(req.enTienda.conexion, req.enTienda.externoId).catch(() => null),
  ]);
  res.json({
    articulo: req.articulo,
    tienda: {
      plataforma: req.articulo.origen,
      nombre: tiendas.NOMBRES[req.articulo.origen],
      stock: d?.stock ?? 0,
      precioComparacion: d?.precioComparacion ?? null,
      // Variante de un producto con varias: el nombre es "Producto - Talle / Color".
      variante: Boolean(d?.opciones?.length && req.articulo.nombre.endsWith(` - ${d.opciones.join(' / ')}`)),
      fotos,
    },
  });
}));

router.put('/clientes/:clienteId/articulos/:id', resolveClienteAccess, editableEnTienda, h(async (req, res) => {
  const datos = datosArticulo(req.body ?? {});
  if (!datos.nombre || datos.precio === null) return falla(res, 400, 'Completá Nombre Y Precio');
  if (Number.isNaN(datos.precio)) return falla(res, 400, 'Revisá El Precio');
  if (req.enTienda) {
    const stock = datos.usaStock ? numeroDe(req.body?.stock, { entero: true }) : null;
    if (datos.usaStock && (stock === null || Number.isNaN(stock))) return falla(res, 400, 'Revisá El Stock: Tiene Que Ser Un Número Entero');
    try {
      await tiendanube.editarArticulo(req.clienteId, req.enTienda.conexion, req.enTienda.externoId, { ...datos, stock });
    } catch (err) { return fallaTiendanube(res, err); }
    return ok(res, 'Artículo Actualizado En Tiendanube');
  }
  await articulos.actualizarArticulo(req.articulo.id, req.clienteId, datos);
  ok(res, 'Artículo Actualizado Correctamente');
}));

router.post('/clientes/:clienteId/articulos/:id/stock', resolveClienteAccess, editableEnTienda, h(async (req, res) => {
  const cantidad = numeroDe(req.body?.cantidad, { entero: true });
  if (cantidad === null || Number.isNaN(cantidad)) return falla(res, 400, 'Revisá La Cantidad: Tiene Que Ser Un Número Entero');
  if (req.enTienda) {
    try {
      await tiendanube.editarStock(req.clienteId, req.enTienda.conexion, req.enTienda.externoId, cantidad);
    } catch (err) { return fallaTiendanube(res, err); }
    return ok(res, 'Stock Actualizado En Tiendanube');
  }
  await articulos.actualizarStock(req.articulo.id, req.clienteId, cantidad);
  ok(res, 'Stock Actualizado');
}));

// Fotos de los artículos de Tiendanube (se alojan allá; ver tiendanubeService).
const uploadFoto = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 2 } });
const soloTiendanube = (req, res, next) => (req.enTienda ? next() : falla(res, 409, 'Las Fotos Se Cargan Solo En Artículos De Tiendanube'));
const fotoIdValido = (req, res, next) => (/^\d{1,20}$/.test(req.params.fotoId) ? next() : falla(res, 400, 'Foto Inválida'));

router.post('/clientes/:clienteId/articulos/:id/fotos', resolveClienteAccess, editableEnTienda, soloTiendanube, (req, res, next) => {
  uploadFoto.single('foto')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') return falla(res, 400, 'La Foto Pesa Más De 10 MB');
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') return falla(res, 400, 'Subí Una Sola Foto');
      return next(err);
    }
    next();
  });
}, h(async (req, res) => {
  const tipo = req.file && imagenes.tipoDe(req.file.buffer);
  if (!tipo) return falla(res, 400, 'La Foto Tiene Que Ser PNG, JPG O WebP');
  try {
    await tiendanube.agregarFoto(req.clienteId, req.enTienda.conexion, req.enTienda.externoId, req.file.buffer, tipo);
  } catch (err) { return fallaTiendanube(res, err); }
  ok(res, 'Foto Subida A Tiendanube');
}));

router.delete('/clientes/:clienteId/articulos/:id/fotos/:fotoId', resolveClienteAccess, fotoIdValido, editableEnTienda, soloTiendanube, h(async (req, res) => {
  try {
    await tiendanube.borrarFoto(req.clienteId, req.enTienda.conexion, req.enTienda.externoId, req.params.fotoId);
  } catch (err) { return fallaTiendanube(res, err); }
  ok(res, 'Foto Borrada De Tiendanube');
}));

router.post('/clientes/:clienteId/articulos/:id/fotos/:fotoId/principal', resolveClienteAccess, fotoIdValido, editableEnTienda, soloTiendanube, h(async (req, res) => {
  try {
    await tiendanube.fotoPrincipal(req.clienteId, req.enTienda.conexion, req.enTienda.externoId, req.params.fotoId);
  } catch (err) { return fallaTiendanube(res, err); }
  ok(res, 'Foto Principal Cambiada');
}));

router.post('/clientes/:clienteId/articulos/:id/desactivar', resolveClienteAccess, bloquearSiEsDeShopify, h(async (req, res) => {
  await articulos.desactivarArticulo(req.articulo.id, req.clienteId);
  ok(res, 'Artículo Desactivado');
}));

router.post('/clientes/:clienteId/articulos/:id/activar', resolveClienteAccess, bloquearSiEsDeShopify, h(async (req, res) => {
  await articulos.activarArticulo(req.articulo.id, req.clienteId);
  ok(res, 'Artículo Reactivado');
}));

// Los errores de multer (archivo muy grande, más de un archivo) en español y como 400.
function subirExcel(req, res, next) {
  uploadExcel.single('archivo')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return falla(res, 400, 'El Archivo Pesa Más De 10 MB');
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') return falla(res, 400, 'Subí Un Solo Archivo');
    if (err.code === 'TIPO_INVALIDO') return falla(res, 400, 'El Archivo Tiene Que Ser Un Excel (.xlsx)');
    next(err);
  });
}

router.post('/clientes/:clienteId/importar', resolveClienteAccess, h(async (req, res, next) => {
  // Con Shopify conectado, el catálogo lo manda Shopify (la pantalla ni muestra el botón).
  if (await shopify.obtenerConexionActiva(req.clienteId)) return falla(res, 409, 'Con Shopify Conectado, Los Artículos Se Cargan Desde Shopify');
  if (importacion.enCurso(req.clienteId)) return falla(res, 409, 'Ya Hay Una Importación En Curso, Esperá A Que Termine');
  next();
}), subirExcel, h(async (req, res) => {
  if (!req.file) return falla(res, 400, 'No se recibió ningún archivo.');
  // Un .xlsx es un ZIP: tiene que empezar con "PK".
  if (req.file.buffer.length < 4 || req.file.buffer.toString('latin1', 0, 2) !== 'PK') {
    return falla(res, 400, 'El Archivo Tiene Que Ser Un Excel (.xlsx)');
  }
  let filas;
  try {
    filas = await importacion.leerFilas(req.file.buffer);
  } catch (err) {
    // Los errores propios (formato del modelo, demasiadas filas) ya vienen en español;
    // los de ExcelJS (archivo dañado) no se muestran tal cual.
    const propio = /modelo|hoja|filas/i.test(err.message);
    if (!propio) console.warn('[importar] No se pudo leer el Excel:', err.message);
    return falla(res, 400, propio ? err.message : 'No Se Pudo Leer El Archivo: ¿Es Un Excel Válido?');
  }
  if (!filas.length) return falla(res, 400, 'El archivo no tiene filas de datos.');
  const jobId = importacion.crearJob(req.clienteId, filas);
  if (!jobId) return falla(res, 409, 'Ya Hay Una Importación En Curso, Esperá A Que Termine');
  res.json({ ok: true, jobId });
}));

router.get('/clientes/:clienteId/importar/:jobId', resolveClienteAccess, (req, res) => {
  const estado = importacion.obtenerEstado(req.params.jobId, req.clienteId);
  if (!estado) return falla(res, 404, 'Importación no encontrada (puede haber expirado).');
  res.json(estado);
});

router.get('/clientes/:clienteId/importar/:jobId/errores.xlsx', resolveClienteAccess, h(async (req, res) => {
  const buffer = await importacion.generarExcelErrores(req.params.jobId, req.clienteId);
  if (!buffer) return res.status(404).send('No hay errores para esta importación.');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="Errores-Importacion.xlsx"');
  res.send(buffer);
}));

// ── Chats ───────────────────────────────────────────────────────────────────

// Bandeja: lista de chats con filtros + huella para el polling en tiempo real.
router.get('/clientes/:clienteId/chats', resolveClienteAccess, h(async (req, res) => {
  const filtros = { ...loteDe(req), q: texto(req.query.q, 50), estado: req.query.estado, bot: req.query.bot, rango: rangoDe(req.query.desde, req.query.hasta) };
  const { resultado, huella } = await bandejaCacheada(req, 'chats', filtros, f => chats.listarChats(req.clienteId, f));
  res.set('Cache-Control', 'no-store');
  res.json({ ...(await conNoLeidos(req, resultado)), huella, estados: chats.ESTADOS, envioHabilitado: bot.envioHabilitado(), adjuntosHabilitados: config.adjuntosActivos });
}));

// Polling: cambia con cada mensaje nuevo o cuando se pausa/reactiva un chat.
router.get('/clientes/:clienteId/chats/novedades', resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ huella: await huellaDe(req.clienteId) });
}));

router.get('/clientes/:clienteId/chats/:userId', resolveClienteAccess, h(async (req, res) => {
  const userId = String(req.params.userId).slice(0, 100);
  const chat = await chats.obtenerChat(req.clienteId, userId);
  res.set('Cache-Control', 'no-store');
  if (!chat) return falla(res, 404, 'Chat No Encontrado');
  // Leerlo lo marca leído para este usuario (si falla, el chat se muestra igual).
  await chats.marcarVisto(req.clienteId, req.session.usuario?.id, userId).catch(() => {});
  res.json({ chat });
}));

// Respuesta escrita a mano. La manda Bot_Mensajeria (que tiene el token de
// WhatsApp) y queda guardada en Mensajes con enviadoPor. Si el bot estaba
// activo en ese chat se pausa solo, para que no conteste encima tuyo.
router.post('/clientes/:clienteId/chats/:userId/enviar', resolveClienteAccess, h(async (req, res) => {
  const userId = String(req.params.userId).slice(0, 100);
  const mensaje = typeof req.body.texto === 'string' ? req.body.texto.trim() : '';
  if (!mensaje) return falla(res, 400, 'Escribí Un Mensaje');
  if (mensaje.length > 4096) return falla(res, 400, 'El Mensaje Es Demasiado Largo');

  const chat = await chats.obtenerChat(req.clienteId, userId);
  if (!chat) return falla(res, 404, 'Chat No Encontrado');

  const resultado = await bot.enviarMensaje({ clienteId: req.clienteId, userId, texto: mensaje, enviadoPor: req.session.usuario.email });
  if (!resultado.ok) return falla(res, 400, resultado.mensaje);

  const pausado = await despuesDeResponder(req, chat, userId);
  ok(res, pausado ? 'Mensaje Enviado Y Bot Pausado En Este Chat' : 'Mensaje Enviado', { botPausado: pausado });
}));

// Al responder a mano: se pausa el bot en el chat y, si había pedido una persona,
// queda Atendido con quién respondió. Devuelve si el bot quedó pausado ahora.
async function despuesDeResponder(req, chat, userId) {
  const pausado = chat.botActivo;
  if (pausado) await chats.setBotChat(req.clienteId, userId, false, req.session.usuario.email);
  if (chat.revisionHumana) await chats.atenderRevision(req.clienteId, userId, req.session.usuario.email);
  return pausado;
}

// Foto, video, audio (o nota de voz) o documento, con epígrafe opcional. Multipart
// (campo `archivo`); como el texto, lo manda Bot_Mensajeria.
const uploadAdjunto = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: chats.MAX_ADJUNTO, files: 1, fields: 4 },
});

const ETIQUETA_ADJUNTO = { imagen: 'Foto Enviada', video: 'Video Enviado', audio: 'Audio Enviado', documento: 'Documento Enviado' };

router.post('/clientes/:clienteId/chats/:userId/adjunto', resolveClienteAccess, (req, res, next) => {
  // "Próximamente" (config.adjuntosActivos): ni se lee el archivo.
  if (!config.adjuntosActivos) return falla(res, 409, 'Próximamente: Mandar Fotos, Audios Y Documentos');
  uploadAdjunto.single('archivo')(req, res, (err) => {
    if (err?.code === 'LIMIT_FILE_SIZE') return falla(res, 400, 'El Archivo Pesa Más De 16 MB');
    if (err) return falla(res, 400, 'Mandá Un Solo Archivo');
    next();
  });
}, h(async (req, res) => {
  const userId = String(req.params.userId).slice(0, 100);
  const archivo = req.file;
  if (!archivo?.buffer?.length) return falla(res, 400, 'Elegí Un Archivo');
  const caption = texto(req.body?.texto, 1024).trim();

  let mime = String(archivo.mimetype || '').split(';')[0].trim().toLowerCase() || 'application/octet-stream';
  // Una foto se reconoce por sus primeros bytes, no por lo que diga el navegador.
  if (mime.startsWith('image/')) mime = imagenes.tipoDe(archivo.buffer) || mime;
  const tipo = chats.tipoAdjunto(mime);
  if (tipo === 'imagen' && archivo.buffer.length > 5 * 1024 * 1024) return falla(res, 400, 'La Foto Pesa Más De 5 MB');

  const chat = await chats.obtenerChat(req.clienteId, userId);
  if (!chat) return falla(res, 404, 'Chat No Encontrado');

  // multer deja el nombre en latin1: se pasa a UTF-8 para que lleguen bien los acentos.
  const nombre = Buffer.from(archivo.originalname || '', 'latin1').toString('utf8').slice(0, 200);
  const resultado = await bot.enviarAdjunto({
    clienteId: req.clienteId, userId, tipo, mime, nombre, buffer: archivo.buffer, texto: caption,
    notaVoz: tipo === 'audio' && req.body?.notaVoz === '1', enviadoPor: req.session.usuario.email,
  });
  if (!resultado.ok) return falla(res, 400, resultado.mensaje);

  const pausado = await despuesDeResponder(req, chat, userId);
  ok(res, pausado ? `${ETIQUETA_ADJUNTO[tipo]} Y Bot Pausado En Este Chat` : ETIQUETA_ADJUNTO[tipo], { botPausado: pausado });
}));

// El archivo de un adjunto. Fotos, audios y videos se ven en la página (con
// Range, para poder adelantar un audio o un video); el resto siempre se descarga.
const MOSTRAR_EN_LINEA = /^(image\/(jpeg|png|webp|gif)|audio\/[\w.+-]+|video\/[\w.+-]+)$/;

router.get('/clientes/:clienteId/adjuntos/:adjuntoId', resolveClienteAccess, h(async (req, res) => {
  const id = String(req.params.adjuntoId);
  if (!/^\d{1,18}$/.test(id)) return res.status(404).end();
  const fila = await chats.obtenerAdjunto(req.clienteId, id);
  if (!fila?.blobRuta && !fila?.datos) return res.status(404).set('Cache-Control', 'no-store').end();

  const enLinea = MOSTRAR_EN_LINEA.test(fila.mime);
  const nombre = fila.nombre || `${fila.tipo}-${fila.id}`;
  const tipoContenido = enLinea ? fila.mime : (fila.mime === 'application/pdf' ? fila.mime : 'application/octet-stream');
  const disposicion = `${enLinea ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(nombre)}`;

  // Archivo en Azure Blob Storage: redirige a un link de lectura corto (Azure resuelve el Range).
  if (fila.blobRuta) {
    const link = blob.linkLectura(fila.blobRuta, tipoContenido, disposicion);
    if (!link) return res.status(404).set('Cache-Control', 'no-store').end();
    return res.set('Cache-Control', 'private, max-age=3000').redirect(302, link);
  }

  res.set({
    'Content-Type': tipoContenido,
    'Content-Disposition': disposicion,
    // Un adjunto nunca cambia.
    'Cache-Control': 'private, max-age=31536000, immutable',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
  });

  const total = fila.datos.length;
  const rango = /^bytes=(\d*)-(\d*)$/.exec(req.get('Range') || '');
  if (rango && (rango[1] || rango[2])) {
    let inicio = rango[1] ? Number(rango[1]) : total - Number(rango[2]);
    let fin = rango[1] && rango[2] ? Number(rango[2]) : total - 1;
    inicio = Math.max(0, inicio);
    fin = Math.min(fin, total - 1);
    if (inicio > fin) return res.status(416).set('Content-Range', `bytes */${total}`).end();
    res.status(206).set('Content-Range', `bytes ${inicio}-${fin}/${total}`);
    return res.send(fila.datos.subarray(inicio, fin + 1));
  }
  res.send(fila.datos);
}));

// Nombre propio para identificar un número (vacío lo borra).
router.post('/clientes/:clienteId/chats/:userId/nombre', resolveClienteAccess, h(async (req, res) => {
  const nombre = texto(req.body.nombre, 100).trim();
  const listo = await chats.setNombreChat(req.clienteId, String(req.params.userId).slice(0, 100), nombre);
  if (!listo) return falla(res, 404, 'Chat No Encontrado');
  ok(res, nombre ? 'Nombre Guardado' : 'Nombre Borrado', { nombre });
}));

// Estado del chat elegido a mano (null o 'auto' = vuelve al calculado).
router.post('/clientes/:clienteId/chats/:userId/estado', resolveClienteAccess, h(async (req, res) => {
  const pedido = req.body.estado;
  const estado = pedido == null || pedido === 'auto' ? null : String(pedido);
  if (estado && !chats.ESTADOS_MANUALES.includes(estado)) return falla(res, 400, 'Estado Inválido');
  const listo = await chats.setEstadoManual(req.clienteId, String(req.params.userId).slice(0, 100), estado, req.session.usuario.email);
  if (!listo) return falla(res, 404, 'Chat No Encontrado');
  ok(res, estado ? `Estado Cambiado A ${chats.ESTADOS[estado].label}` : 'Estado Automático Restablecido', { estado });
}));

// Saca el chat de "Revisión Humana" sin reactivar el bot (ej. lo atendieron por teléfono).
router.post('/clientes/:clienteId/chats/:userId/revision/atender', resolveClienteAccess, h(async (req, res) => {
  const listo = await chats.atenderRevision(req.clienteId, String(req.params.userId).slice(0, 100), req.session.usuario.email);
  if (!listo) return falla(res, 404, 'El Chat No Tenía Un Humano Solicitado');
  ok(res, 'Marcado Como Atendido');
}));

// Pausa / reactiva el bot para un número puntual. Con `indefinida` (true/false) se
// marca o se saca la pausa sin vencimiento: el bot queda pausado igual y nada
// automático lo reactiva (en AguirreSRL, la reactivación por 1 h sin mensajes).
router.post('/clientes/:clienteId/chats/:userId/bot', resolveClienteAccess, h(async (req, res) => {
  const indefinida = typeof req.body.indefinida === 'boolean' ? req.body.indefinida : undefined;
  const activo = indefinida === undefined && req.body.activo === true;
  // Reactivar el bot da por atendido el pedido de persona (si había uno pendiente).
  if (activo) await chats.atenderRevision(req.clienteId, String(req.params.userId).slice(0, 100), req.session.usuario.email);
  const listo = await chats.setBotChat(req.clienteId, String(req.params.userId).slice(0, 100), activo, req.session.usuario.email, indefinida);
  if (!listo) return falla(res, 404, 'Chat No Encontrado');
  const datos = { activo, indefinida: indefinida === true };
  if (indefinida === true) return aviso(res, 'Bot Pausado Hasta Que Lo Reactives', datos);
  if (indefinida === false) return ok(res, 'Pausa Indefinida Quitada', datos);
  (activo ? ok : aviso)(res, activo ? 'Bot Reactivado En Este Chat' : 'Bot Pausado: Ya No Le Responde', datos);
}));

// ── Escalamientos ───────────────────────────────────────────────────────────

router.get('/clientes/:clienteId/escalamientos', resolveClienteAccess, h(async (req, res) => {
  res.json(await escalamientos.listarEscalamientos(req.clienteId, paginaDe(req)));
}));

// Bandeja de la página Reclamos: chats con reclamos + los reclamos de cada uno.
// El estado de cada reclamo se cambia con POST .../escalamientos/:id/estado.
router.get('/clientes/:clienteId/reclamos-bandeja', resolveClienteAccess, h(async (req, res) => {
  const { resultado, huella } = await bandejaCacheada(req, 'reclamos', { ...loteDe(req), estado: req.query.estado, q: texto(req.query.q, 50), rango: rangoDe(req.query.desde, req.query.hasta) },
    f => chats.listarReclamosBandeja(req.clienteId, f));
  res.set('Cache-Control', 'no-store');
  res.json({ ...(await conNoLeidos(req, resultado)), huella, envioHabilitado: bot.envioHabilitado(), adjuntosHabilitados: config.adjuntosActivos });
}));

router.post('/clientes/:clienteId/escalamientos/:id/estado', resolveClienteAccess, h(async (req, res) => {
  const estado = req.body?.estado;
  if (!escalamientos.ESTADOS.includes(estado)) return falla(res, 400, 'Estado Inválido');
  const resultado = await escalamientos.actualizarEstado(req.params.id, req.clienteId, estado);
  if (resultado === 'no_existe') return falla(res, 404, 'Reclamo No Encontrado');
  if (resultado === 'final') {
    console.warn(`[escalamientos] Intento de modificar un escalamiento ya resuelto (id=${req.params.id})`);
    return falla(res, 409, 'Escalamiento Ya Resuelto');
  }
  if (resultado !== 'ok') return falla(res, 400, 'Estado Inválido');
  ok(res, 'Estado Actualizado');
}));

// ── Atención Humana (chats que pidieron una persona) ───────────────────────
// La conversación se abre con las rutas de /chats/:userId (historial, enviar, bot).

router.get('/clientes/:clienteId/humano-solicitado', resolveClienteAccess, h(async (req, res) => {
  const { resultado, huella } = await bandejaCacheada(req, 'humano', { ...loteDe(req), estado: req.query.estado, q: texto(req.query.q, 50), rango: rangoDe(req.query.desde, req.query.hasta) },
    f => chats.listarHumanoSolicitado(req.clienteId, f));
  res.set('Cache-Control', 'no-store');
  res.json({ ...(await conNoLeidos(req, resultado)), huella, envioHabilitado: bot.envioHabilitado(), adjuntosHabilitados: config.adjuntosActivos });
}));

router.post('/clientes/:clienteId/humano-solicitado/:userId/estado', resolveClienteAccess, h(async (req, res) => {
  const estado = req.body.estado;
  if (estado !== 'pendiente' && estado !== 'atendido') return falla(res, 400, 'Estado Inválido');
  const listo = await chats.setEstadoHumano(req.clienteId, String(req.params.userId).slice(0, 100), estado, req.session.usuario.email);
  if (!listo) return falla(res, 404, 'El Chat Ya Estaba En Ese Estado');
  ok(res, estado === 'atendido' ? 'Marcado Como Atendido' : 'Marcado Como Pendiente');
}));

// ── Pedidos ─────────────────────────────────────────────────────────────────

router.get('/clientes/:clienteId/pedidos', resolveClienteAccess, h(async (req, res) => {
  const [resultado, shopifyConexion] = await Promise.all([
    pedidos.listarPedidos(req.clienteId, paginaDe(req)),
    shopify.obtenerConexionActiva(req.clienteId),
  ]);
  res.json({ ...resultado, shopifyConexion });
}));

router.get('/clientes/:clienteId/pedidos/:id/detalle', resolveClienteAccess, h(async (req, res) => {
  const [items, avisosPedido] = await Promise.all([
    pedidos.obtenerDetalle(req.params.id, req.clienteId),
    avisos.listarDePedido(req.clienteId, parseInt(req.params.id, 10) || 0),
  ]);
  res.json({ pedidoId: req.params.id, items, avisos: avisosPedido });
}));

router.post('/clientes/:clienteId/pedidos/:id/notas', resolveClienteAccess, h(async (req, res) => {
  await pedidos.actualizarNotas(req.params.id, req.clienteId, texto(req.body?.notas, 500));
  ok(res, 'Notas Guardadas');
}));

router.post('/clientes/:clienteId/pedidos/:id/estado', resolveClienteAccess, h(async (req, res) => {
  const estado = req.body?.estado;
  // "reclamado" lo pone el bot; a mano solo se elige uno de estos.
  if (!pedidos.ESTADOS_ELEGIBLES.includes(estado)) return falla(res, 400, 'Estado Inválido');
  const conexion = await shopify.obtenerConexionActiva(req.clienteId);
  const resultado = await pedidos.actualizarEstado(req.params.id, req.clienteId, estado, { omitirStock: !!conexion });
  if (resultado === 'no_existe') return falla(res, 404, 'Pedido No Encontrado');
  if (resultado === 'final') {
    console.warn(`[pedidos] Intento de modificar un pedido ya finalizado (id=${req.params.id})`);
    return falla(res, 409, 'Pedido en Estado Final');
  }
  if (resultado === 'solo_solucionado') return falla(res, 409, 'Reclamado Solo Puede Pasar a Solucionado');
  if (resultado !== 'ok') return falla(res, 400, 'Estado Inválido');

  // El estado en el portal ya quedó guardado; lo de Shopify nunca lo revierte.
  const r = conexion
    ? await shopifyOrders.alCambiarEstado(parseInt(req.params.id, 10), req.clienteId, estado)
    : { omitido: true };
  if (r.enviado) return ok(res, `Estado Actualizado Y Enviado A Shopify (${r.orderName})`);
  if (r.cancelado) return ok(res, 'Pedido Cancelado También En Shopify');
  if (r.error && estado === 'cancelado') return aviso(res, 'Cancelado En El Portal, Pero No En Shopify');
  if (r.error) return aviso(res, 'Estado Actualizado, Pero No Se Pudo Enviar A Shopify');
  ok(res, 'Estado Actualizado');
}));

router.post('/clientes/:clienteId/pedidos/:id/shopify/reintentar', resolveClienteAccess, h(async (req, res) => {
  const r = await shopifyOrders.enviarPedido(parseInt(req.params.id, 10), req.clienteId, { reintento: true });
  if (r.enviado) return ok(res, `Pedido Enviado A Shopify (${r.orderName})`);
  if (r.error) return aviso(res, 'No Se Pudo Enviar A Shopify');
  if (r.yaEnviado) return ok(res, 'El Pedido Ya Estaba En Shopify');
  aviso(res, 'Este Pedido No Se Puede Enviar A Shopify Todavía');
}));

// ── Reporte de Ventas (todas las fuentes conectadas, ventasService) ─────────

router.get('/clientes/:clienteId/ventas', resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await ventas.reporte(req.clienteId, { desde: req.query.desde, hasta: req.query.hasta }));
}));

// ── Pedidos Shopify (histórico de la tienda, copia de dashboardService) ─────

router.get('/clientes/:clienteId/pedidos-shopify', resolveClienteAccess, h(async (req, res) => {
  const conexion = await shopify.obtenerConexionActiva(req.clienteId);
  const resultado = await pedidosShopify.listar(req.clienteId, {
    page: paginaDe(req), dias: req.query.dias, estado: String(req.query.estado || ''), buscar: req.query.q ? String(req.query.q) : null,
    desde: req.query.desde, hasta: req.query.hasta,
  });
  // ?usd=1 (detalle del reporte de Ventas): cada pedido en dólares con la cotización de su día.
  const moneda = req.query.usd === '1' ? await dolares.filasEnDolares(req.clienteId, resultado.rows, { campos: ['total', 'reembolsado'], dia: f => dolares.diaDe(f.fecha) }) : null;
  res.json({ ...resultado, moneda, shopDomain: conexion?.shopDomain || null, conectado: Boolean(conexion) });
}));

// Trae lo nuevo ahora (en segundo plano): al terminar avisa 'pedido' por SSE y la página se recarga.
router.post('/clientes/:clienteId/pedidos-shopify/actualizar', resolveClienteAccess, h(async (req, res) => {
  if (!(await shopify.obtenerConexionActiva(req.clienteId))) return falla(res, 409, 'Primero Conectá Tu Tienda De Shopify');
  dashboard.sincronizarOrdenes(req.clienteId)
    .catch(err => console.warn(`[pedidos-shopify] Actualización manual (cliente ${req.clienteId}) falló:`, err.message));
  ok(res, 'Actualizando Pedidos De Shopify');
}));

// ── Ventas del bot (links de compra: el bot manda el checkout de Shopify con el carrito armado) ──

router.get('/clientes/:clienteId/links-compra', resolveClienteAccess, h(async (req, res) => {
  const [resultado, config, conexion] = await Promise.all([
    linksCompra.listar(req.clienteId, { page: paginaDe(req), estado: req.query.estado, dias: req.query.dias, desde: req.query.desde, hasta: req.query.hasta }),
    linksCompra.leerConfig(req.clienteId),
    shopify.obtenerConexionActiva(req.clienteId),
  ]);
  res.json({ ...resultado, config: conexion ? config : null, shopDomain: conexion?.shopDomain || null });
}));

router.post('/clientes/:clienteId/links-compra/config', resolveClienteAccess, h(async (req, res) => {
  const activo = req.body?.activo === true;
  if (!(await linksCompra.guardarConfig(req.clienteId, activo))) return falla(res, 409, 'Primero Conectá Tu Tienda De Shopify');
  ok(res, activo ? 'Venta Por Link Activada' : 'Venta Por Link Desactivada', { config: { activo } });
}));

// ── Carritos abandonados (Shopify → link de recuperación por mail y WhatsApp) ──

const SIN_SQL_CARRITOS = 'Falta Correr El SQL De Carritos Abandonados';

router.get('/clientes/:clienteId/carritos', resolveClienteAccess, h(async (req, res) => {
  const cfg = await carritos.leerConfig(req.clienteId);
  if (!cfg) return falla(res, 503, SIN_SQL_CARRITOS);
  carritos.refrescarSiHaceFalta(req.clienteId, cfg);
  const resultado = await carritos.listar(req.clienteId, { page: paginaDe(req), estado: req.query.estado, dias: req.query.dias, buscar: req.query.buscar, desde: req.query.desde, hasta: req.query.hasta });
  const moneda = req.query.usd === '1' ? await dolares.filasEnDolares(req.clienteId, resultado.rows, { campos: ['total', 'recuperadoTotal'], dia: f => dolares.diaDe(f.creadoEn) }) : null;
  res.json({
    ...resultado,
    moneda,
    config: carritos.configPublica(cfg),
    sincronizando: carritos.sincronizando(req.clienteId),
    envioMensajes: bot.envioHabilitado(),
  });
}));

router.post('/clientes/:clienteId/carritos/config', resolveClienteAccess, h(async (req, res) => {
  const actual = await carritos.leerConfig(req.clienteId);
  if (!actual) return falla(res, 503, SIN_SQL_CARRITOS);
  if (req.body?.activo === true && !actual.conectado) return falla(res, 409, 'Primero Conectá Tu Tienda De Shopify');
  if (req.body?.activo === true && req.body?.email === false && req.body?.whatsapp === false) {
    return falla(res, 400, 'Elegí Al Menos Un Canal: Mail O WhatsApp');
  }
  const cfg = await carritos.guardarConfig(req.clienteId, req.body || {});
  const mensaje = cfg.activo && !actual.activo ? 'Recuperación De Carritos Activada'
    : !cfg.activo && actual.activo ? 'Recuperación De Carritos Pausada'
    : 'Configuración Guardada';
  ok(res, mensaje, { config: carritos.configPublica(cfg) });
}));

// Botón "Revisar y enviar ahora": lo mismo que la vuelta automática de cada hora,
// en el momento (copia de Shopify + links que ya tocan, si está activa).
router.post('/clientes/:clienteId/carritos/revisar', resolveClienteAccess, h(async (req, res) => {
  const cfg = await carritos.leerConfig(req.clienteId);
  if (!cfg) return falla(res, 503, SIN_SQL_CARRITOS);
  if (!cfg.conectado) return falla(res, 409, 'Primero Conectá Tu Tienda De Shopify');
  carritos.revisar(req.clienteId, { conEnvios: true }).catch(() => {});
  ok(res, cfg.activo ? 'Revisando Carritos Y Mandando Los Links Que Ya Tocan' : 'Trayendo Los Carritos Nuevos De Shopify', { sincronizando: true });
}));

router.post('/clientes/:clienteId/carritos/:id/enviar', resolveClienteAccess, h(async (req, res) => {
  const cfg = await carritos.leerConfig(req.clienteId);
  if (!cfg) return falla(res, 503, SIN_SQL_CARRITOS);
  if (!bot.envioHabilitado()) return falla(res, 409, 'Envío De Mensajes Sin Configurar');
  // Canales elegidos en el detalle del carrito; sin elegir, los de la configuración.
  const elegidos = Array.isArray(req.body?.canales) ? req.body.canales : null;
  const canales = elegidos ? { email: elegidos.includes('email'), whatsapp: elegidos.includes('whatsapp') } : { email: cfg.email, whatsapp: cfg.whatsapp };
  if (!canales.email && !canales.whatsapp) return falla(res, 400, 'Elegí Al Menos Un Canal: Mail O WhatsApp');
  const r = await carritos.enviarCarrito(req.clienteId, parseInt(req.params.id, 10), cfg, { manual: true, canales, usuario: req.session.usuario.nombre || req.session.usuario.email });
  eventos.emitir(req.clienteId, 'pedido');
  if (r.estado === 'enviado') {
    const enviados = [r.emailEstado === 'enviado' && 'Mail', r.whatsappEstado === 'enviado' && 'WhatsApp'].filter(Boolean).join(' Y ');
    const titulo = `Link ${r.reenvio ? 'Reenviado' : 'Enviado'} Por ${enviados}`;
    return r.detalle ? aviso(res, `${titulo} (Con Avisos)`, r) : ok(res, titulo, r);
  }
  if (r.estado === 'no_disponible') return falla(res, 409, 'Este Carrito Ya Compró O Se Está Enviando');
  if (r.estado === 'recuperado') return aviso(res, 'No Se Reenvió: Ya Compró Después Del Link (Carrito Recuperado)', r);
  if (r.estado === 'compro_solo') return aviso(res, 'No Se Envió: Ya Hizo Una Compra En Tu Tienda', r);
  if (r.estado === 'sin_contacto') return aviso(res, 'No Se Envió: El Carrito No Tiene Email Ni WhatsApp', r);
  if (r.estado === 'pendiente') return aviso(res, 'No Se Envió: La Plantilla De WhatsApp Todavía No Está Aprobada', r);
  aviso(res, 'No Se Pudo Enviar El Link', r);
}));

router.get('/clientes/:clienteId/carritos/plantilla', resolveClienteAccess, h(async (req, res) => {
  const cfg = await carritos.leerConfig(req.clienteId);
  if (!cfg) return falla(res, 503, SIN_SQL_CARRITOS);
  const estado = await carritos.estadoPlantilla(req.clienteId, cfg, { fresco: req.query.fresco === '1' });
  res.json({ ...estado, texto: carritos.PLANTILLA.cuerpo });
}));

router.post('/clientes/:clienteId/carritos/plantilla', resolveClienteAccess, h(async (req, res) => {
  const cfg = await carritos.leerConfig(req.clienteId);
  if (!cfg) return falla(res, 503, SIN_SQL_CARRITOS);
  try {
    await carritos.crearPlantilla(req.clienteId, cfg);
  } catch (err) {
    console.warn(`[carritos] No se pudo crear la plantilla (cliente ${req.clienteId}):`, err.message);
    return falla(res, 502, 'Meta No Aceptó La Plantilla', { detalle: err.message });
  }
  const estado = await carritos.estadoPlantilla(req.clienteId, cfg, { fresco: true });
  ok(res, 'Plantilla Enviada A Revisión De Meta', { plantilla: { ...estado, texto: carritos.PLANTILLA.cuerpo } });
}));

// ── Envíos (seguimiento de las compras del bot: Shopify + Marco Postal) ─────

const SIN_SQL_ENVIOS = 'Falta Correr El SQL Del Seguimiento De Envíos';

router.get('/clientes/:clienteId/envios', resolveClienteAccess, h(async (req, res) => {
  const cfg = await seguimientos.leerConfig(req.clienteId);
  if (!cfg) return falla(res, 503, SIN_SQL_ENVIOS);
  const resultado = await seguimientos.listar(req.clienteId, { page: paginaDe(req), estado: req.query.estado, buscar: req.query.buscar });
  const moneda = req.query.usd === '1' ? await dolares.filasEnDolares(req.clienteId, resultado.rows, { campos: ['total'], dia: f => dolares.diaDe(f.fechaPago) }) : null;
  res.json({
    ...resultado,
    moneda,
    config: seguimientos.configPublica(cfg),
    revisando: seguimientos.revisando(req.clienteId),
    envioMensajes: bot.envioHabilitado(),
  });
}));

router.post('/clientes/:clienteId/envios/config', resolveClienteAccess, h(async (req, res) => {
  const actual = await seguimientos.leerConfig(req.clienteId);
  if (!actual) return falla(res, 503, SIN_SQL_ENVIOS);
  const body = req.body || {};
  if (body.activo === true && !actual.conectado) return falla(res, 409, 'Primero Conectá Tu Tienda De Shopify');
  const whatsapp = body.whatsapp ?? actual.whatsapp;
  const email = body.email ?? actual.email;
  if ((body.activo ?? actual.activo) === true && whatsapp === false && email === false) return falla(res, 400, 'Elegí Al Menos Un Canal: WhatsApp O Mail');
  const cfg = await seguimientos.guardarConfig(req.clienteId, body);
  const mensaje = cfg.activo && !actual.activo ? 'Seguimiento De Envíos Activado'
    : !cfg.activo && actual.activo ? 'Seguimiento De Envíos Pausado'
    : 'Configuración Guardada';
  // Al activarlo se completan las compras pagadas que todavía no tienen seguimiento (sin avisarles).
  if (cfg.activo && !actual.activo) seguimientos.revisar(req.clienteId).catch(() => {});
  ok(res, mensaje, { config: seguimientos.configPublica(cfg) });
}));

router.post('/clientes/:clienteId/envios/revisar', resolveClienteAccess, h(async (req, res) => {
  const cfg = await seguimientos.leerConfig(req.clienteId);
  if (!cfg) return falla(res, 503, SIN_SQL_ENVIOS);
  if (!cfg.conectado) return falla(res, 409, 'Primero Conectá Tu Tienda De Shopify');
  seguimientos.revisar(req.clienteId).catch(() => {});
  ok(res, 'Revisando Los Envíos En Shopify Y Marco Postal', { revisando: true });
}));

router.get('/clientes/:clienteId/envios/plantillas', resolveClienteAccess, h(async (req, res) => {
  const cfg = await seguimientos.leerConfig(req.clienteId);
  if (!cfg) return falla(res, 503, SIN_SQL_ENVIOS);
  res.json(await seguimientos.estadoPlantillas(req.clienteId, cfg, { fresco: req.query.fresco === '1' }));
}));

router.post('/clientes/:clienteId/envios/plantillas/:tipo', resolveClienteAccess, h(async (req, res) => {
  const cfg = await seguimientos.leerConfig(req.clienteId);
  if (!cfg) return falla(res, 503, SIN_SQL_ENVIOS);
  if (!Object.hasOwn(seguimientos.PLANTILLAS, req.params.tipo)) return falla(res, 404, 'No Encontrado');
  try {
    await seguimientos.crearPlantilla(req.clienteId, cfg, req.params.tipo);
  } catch (err) {
    console.warn(`[seguimiento] No se pudo crear la plantilla ${req.params.tipo} (cliente ${req.clienteId}):`, err.message);
    return falla(res, 502, 'Meta No Aceptó La Plantilla', { detalle: err.message });
  }
  const plantillas = await seguimientos.estadoPlantillas(req.clienteId, cfg, { fresco: true });
  ok(res, 'Plantilla Enviada A Revisión De Meta', { plantillas });
}));

router.get('/clientes/:clienteId/envios/:id', resolveClienteAccess, h(async (req, res) => {
  const d = await seguimientos.detalle(req.clienteId, Number(req.params.id));
  if (!d) return falla(res, 404, 'Envío No Encontrado');
  res.json(d);
}));

router.post('/clientes/:clienteId/envios/:id/actualizar', resolveClienteAccess, h(async (req, res) => {
  const s = await seguimientos.procesar(req.clienteId, Number(req.params.id), { consultarShopify: true });
  if (!s) return falla(res, 404, 'Envío No Encontrado');
  const d = await seguimientos.detalle(req.clienteId, Number(req.params.id));
  d?.errorConsulta ? aviso(res, 'Actualizado (Con Avisos)', { envio: d }) : ok(res, 'Envío Actualizado', { envio: d });
}));

router.post('/clientes/:clienteId/envios/:id/guia', resolveClienteAccess, h(async (req, res) => {
  const guia = texto(req.body?.guia, 60).trim();
  let r;
  try {
    r = await seguimientos.cargarGuia(req.clienteId, Number(req.params.id), guia);
  } catch (err) {
    return falla(res, 502, 'No Se Pudo Consultar A Marco Postal, Probá De Nuevo', { detalle: err.message });
  }
  if (!r.ok) {
    if (r.motivo === 'invalida') return falla(res, 400, 'La Guía Solo Puede Tener Letras, Números Y Guiones');
    if (r.motivo === 'no_encontrada') return falla(res, 404, 'Marco Postal No Encontró Esa Guía');
    return falla(res, 404, 'Envío No Encontrado');
  }
  const d = await seguimientos.detalle(req.clienteId, Number(req.params.id));
  ok(res, guia ? 'Guía Guardada' : 'Guía Borrada: Se Toma La De Shopify', { envio: d });
}));

router.post('/clientes/:clienteId/envios/:id/enviar', resolveClienteAccess, h(async (req, res) => {
  if (!bot.envioHabilitado()) return falla(res, 409, 'Envío De Mensajes Sin Configurar');
  const elegidos = Array.isArray(req.body?.canales) ? req.body.canales : [];
  const canales = { whatsapp: elegidos.includes('whatsapp'), email: elegidos.includes('email') };
  if (!canales.whatsapp && !canales.email) return falla(res, 400, 'Elegí Al Menos Un Canal: WhatsApp O Mail');
  const r = await seguimientos.enviarManual(req.clienteId, Number(req.params.id), { canales, usuario: req.session.usuario.nombre || req.session.usuario.email });
  if (r.estado === 'inexistente') return falla(res, 404, 'Envío No Encontrado');
  if (r.estado === 'cancelado') return falla(res, 409, 'El Pedido Está Cancelado');
  const d = await seguimientos.detalle(req.clienteId, Number(req.params.id));
  if (r.estado === 'enviado') {
    const por = [r.whatsapp === 'enviado' && 'WhatsApp', r.email === 'enviado' && 'Mail'].filter(Boolean).join(' Y ');
    return r.detalle ? aviso(res, `Seguimiento Enviado Por ${por} (Con Avisos)`, { ...r, envio: d }) : ok(res, `Seguimiento Enviado Por ${por}`, { ...r, envio: d });
  }
  aviso(res, 'No Se Pudo Enviar El Seguimiento', { ...r, envio: d });
}));

// ── Dashboard (Shopify + Meta Ads + costos) ─────────────────────────────────

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DIAS_DASHBOARD = 366;

function fechaValida(v) {
  if (!FECHA_RE.test(String(v || ''))) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v;
}

// Avisos de conexiones para la barra de arriba (Meta / Mercado Pago / Shopify con error).
router.get('/clientes/:clienteId/avisos', resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ avisos: await memo(req.clienteId, 'avisos', () => dashboard.avisosConexiones(req.clienteId)) });
}));

router.get('/clientes/:clienteId/dashboard', resolveClienteAccess, h(async (req, res) => {
  const desde = fechaValida(req.query.desde);
  const hasta = fechaValida(req.query.hasta);
  if (!desde || !hasta || desde > hasta) return falla(res, 400, 'Revisá Las Fechas');
  if (dashboard.diasEntre(desde, hasta) > MAX_DIAS_DASHBOARD) return falla(res, 400, 'Elegí Un Rango De Hasta Un Año');
  res.set('Cache-Control', 'no-store');
  res.json(await dashboard.datos(req.clienteId, { desde, hasta }));
}));

// Movimientos detallados de una tarjeta (órdenes, gasto de Meta Ads o pagos de Mercado Pago).
router.get('/clientes/:clienteId/dashboard/detalle', resolveClienteAccess, h(async (req, res) => {
  const desde = fechaValida(req.query.desde);
  const hasta = fechaValida(req.query.hasta);
  if (!desde || !hasta || desde > hasta) return falla(res, 400, 'Revisá Las Fechas');
  if (dashboard.diasEntre(desde, hasta) > MAX_DIAS_DASHBOARD) return falla(res, 400, 'Elegí Un Rango De Hasta Un Año');
  const d = await dashboard.detalle(req.clienteId, { desde, hasta, fuente: String(req.query.fuente || '') });
  if (!d) return falla(res, 400, 'Detalle Desconocido');
  res.set('Cache-Control', 'no-store');
  res.json(d);
}));

router.post('/clientes/:clienteId/dashboard/actualizar', resolveClienteAccess, h(async (req, res) => {
  const desde = fechaValida(req.body?.desde) || new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  await dashboard.actualizar(req.clienteId, desde);
  ok(res, 'Actualizando Datos');
}));

// Costos que Shopify no sabe: comisión del medio de pago, envíos, costos fijos...
router.post('/clientes/:clienteId/dashboard/config', resolveClienteAccess, h(async (req, res) => {
  const b = req.body || {};
  const num = (v, max, { opcional = false } = {}) => {
    if (opcional && (v === '' || v == null)) return null;
    const n = Number(v ?? 0);
    return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 10000) / 10000 : undefined;
  };
  const cfg = {
    comisionFija: num(b.comisionFija, 1e9),
    envioPorOrden: num(b.envioPorOrden, 1e9),
    costoProductoPct: num(b.costoProductoPct, 100, { opcional: true }),
    costosFijosMes: num(b.costosFijosMes, 1e11),
    cotizacionUsd: num(b.cotizacionUsd, 1e9, { opcional: true }),
  };
  if (Object.values(cfg).some(v => v === undefined)) return falla(res, 400, 'Revisá Los Números');
  const lista = Array.isArray(b.comisiones) ? b.comisiones : [];
  if (lista.length > 20) return falla(res, 400, 'Demasiadas Comisiones');
  cfg.comisiones = [];
  for (const c of lista) {
    const titulo = String(c?.titulo ?? '').trim().slice(0, 60);
    const pct = num(c?.pct, 100);
    if (!titulo || pct === undefined) return falla(res, 400, 'Revisá Las Comisiones');
    cfg.comisiones.push({ titulo, pct });
  }
  if (cfg.cotizacionUsd === 0) cfg.cotizacionUsd = null;
  await dashboard.guardarConfig(req.clienteId, cfg);
  ok(res, 'Costos Guardados');
}));

// Cuentas publicitarias que quedaron para elegir después del OAuth (el token
// queda cifrado en la sesión 15 min, nunca va al navegador).
const PENDIENTE_TTL_MS = 15 * 60 * 1000;
function metaPendiente(req) {
  const p = req.session.metaPendiente;
  if (!p || p.clienteId !== req.clienteId || Date.now() - p.t > PENDIENTE_TTL_MS) return null;
  return p;
}

router.post('/clientes/:clienteId/meta-ads/oauth', resolveClienteAccess, h(async (req, res) => {
  if (!metaAds.oauthDisponible()) return falla(res, 409, 'Falta Configurar La App De Meta En El Servidor');
  const state = oauthState.crear('meta', { clienteId: req.clienteId, usuarioId: req.session.usuario.id, volver: req.body?.volver });
  res.json({ ok: true, url: metaAds.urlAutorizacion({ state, redirectUri: `${oauthState.baseUrl(req)}/meta/callback` }) });
}));

router.get('/clientes/:clienteId/meta-ads/pendiente', resolveClienteAccess, h(async (req, res) => {
  const p = metaPendiente(req);
  res.set('Cache-Control', 'no-store');
  res.json({ cuentas: p ? p.cuentas : [] });
}));

router.post('/clientes/:clienteId/meta-ads', resolveClienteAccess, h(async (req, res) => {
  try {
    let token = req.body?.token;
    let expiraSeg = null;
    if (req.body?.pendiente) {
      const p = metaPendiente(req);
      if (!p) return falla(res, 409, 'Pasó Mucho Tiempo: Volvé A Conectar Con Facebook');
      if (!p.cuentas.some(c => c.id === metaAds.normalizarCuenta(req.body?.adAccountId))) return falla(res, 400, 'Elegí Una De Las Cuentas');
      token = descifrar(p.tokenEnc);
      expiraSeg = p.expiraSeg;
    }
    const info = await metaAds.conectar(req.clienteId, { adAccountId: req.body?.adAccountId, token, expiraSeg });
    if (req.body?.pendiente) delete req.session.metaPendiente;
    const desde = fechaValida(req.body?.desde) || new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
    dashboard.sincronizarMeta(req.clienteId, desde, { forzar: true })
      .catch(err => console.warn(`[dashboard] Primera sync de Meta Ads (cliente ${req.clienteId}):`, err.message));
    (info.activa ? ok : aviso)(res, info.activa ? 'Meta Ads Conectado' : 'Conectado, Pero La Cuenta Publicitaria No Está Activa');
  } catch (err) {
    if (err instanceof metaAds.MetaAdsError) return falla(res, 400, 'No Pudimos Conectar Meta Ads', { detalle: err.message });
    throw err;
  }
}));

router.post('/clientes/:clienteId/meta-ads/desconectar', resolveClienteAccess, h(async (req, res) => {
  await metaAds.desconectar(req.clienteId);
  ok(res, 'Meta Ads Desconectado');
}));

// Sección Meta Ads (lanzador, creativos, gestor de campañas): routes/metaAdsApi.js.
router.use(require('./metaAdsApi'));

// ── Mercado Pago (cobros y comisiones reales para el Dashboard) ─────────────

// Tarjeta de Integraciones: la conexión sin tokens.
router.get('/clientes/:clienteId/mercadopago', resolveClienteAccess, h(async (req, res) => {
  res.json({ conexion: await mercadoPago.obtenerConexion(req.clienteId), oauth: mercadoPago.oauthDisponible() });
}));

router.post('/clientes/:clienteId/mercadopago/oauth', resolveClienteAccess, h(async (req, res) => {
  if (!mercadoPago.oauthDisponible()) return falla(res, 409, 'Falta Configurar La App De Mercado Pago En El Servidor');
  const state = oauthState.crear('mp', { clienteId: req.clienteId, usuarioId: req.session.usuario.id });
  res.json({ ok: true, url: mercadoPago.urlAutorizacion({ state, redirectUri: `${oauthState.baseUrl(req)}/mercadopago/callback` }) });
}));

// Access Token de producción pegado a mano.
router.post('/clientes/:clienteId/mercadopago', resolveClienteAccess, h(async (req, res) => {
  try {
    await mercadoPago.conectarManual(req.clienteId, req.body?.token);
  } catch (err) {
    if (err instanceof mercadoPago.MercadoPagoError) return falla(res, 400, 'No Pudimos Conectar Mercado Pago', { detalle: err.message });
    throw err;
  }
  dashboard.sincronizarMp(req.clienteId)
    .catch(err => console.warn(`[dashboard] Primera sync de Mercado Pago (cliente ${req.clienteId}):`, err.message));
  ok(res, 'Mercado Pago Conectado');
}));

router.post('/clientes/:clienteId/mercadopago/desconectar', resolveClienteAccess, h(async (req, res) => {
  await mercadoPago.desconectar(req.clienteId);
  ok(res, 'Mercado Pago Desconectado');
}));

// ── Microsoft Clarity (comportamiento de los visitantes en la tienda) ───────

const conSqlClarity = fn => h(async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (clarity.sinSql(err)) return falla(res, 409, 'Falta Correr El SQL De Clarity');
    throw err;
  }
});

router.get('/clientes/:clienteId/clarity', resolveClienteAccess, conSqlClarity(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ conexion: await clarity.obtenerConexion(req.clienteId) });
}));

router.post('/clientes/:clienteId/clarity', resolveClienteAccess, conSqlClarity(async (req, res) => {
  try {
    await clarity.conectar(req.clienteId, { token: req.body?.token, proyecto: req.body?.proyecto });
  } catch (err) {
    if (err instanceof clarity.ClarityError) return falla(res, 400, 'No Pudimos Conectar Clarity', { detalle: err.message });
    throw err;
  }
  logs.info('clarity_conectado', { clienteId: req.clienteId });
  ok(res, 'Clarity Conectado');
}));

router.post('/clientes/:clienteId/clarity/desconectar', resolveClienteAccess, conSqlClarity(async (req, res) => {
  await clarity.desconectar(req.clienteId);
  ok(res, 'Clarity Desconectado');
}));

// ?desde&hasta (días locales); por defecto los últimos 30 días hasta ayer (la foto de hoy se saca a la noche).
router.get('/clientes/:clienteId/clarity/resumen', resolveClienteAccess, conSqlClarity(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const ayer = sumarDias(hoyArgentina(), -1);
  const rango = rangoDe(req.query.desde, req.query.hasta) || { desde: sumarDias(ayer, -29), hasta: ayer };
  res.json(await clarity.resumen(req.clienteId, rango));
}));

// ── Consultas ───────────────────────────────────────────────────────────────

// ?dias=7|30|90|0 (0 = todo). La actividad además filtra por ?tipo y ?q.
const diasConsultas = req => (req.query.dias === undefined ? 30 : parseInt(req.query.dias, 10) || 0);

router.get('/clientes/:clienteId/consultas/resumen', resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await consultas.resumen(req.clienteId, diasConsultas(req)));
}));

router.get('/clientes/:clienteId/consultas', resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await consultas.actividad(req.clienteId, {
    dias: diasConsultas(req),
    tipo: req.query.tipo,
    q: texto(req.query.q, 50),
    page: paginaDe(req),
  }));
}));

// ── Integraciones (Shopify) ─────────────────────────────────────────────────

// Dominio público con el que se está usando el portal (Railway termina el
// HTTPS en un proxy: requiere app.set('trust proxy')).
function urlPublica(req) {
  return config.appUrl || `${req.protocol}://${req.get('host')}`;
}

router.get('/clientes/:clienteId/integraciones', resolveClienteAccess, h(async (req, res) => {
  const [conexion, resumen, app, avisosConfig, linkCompra] = await Promise.all([
    shopify.obtenerConexion(req.clienteId),
    shopifySync.resumen(req.clienteId),
    shopifyApps.obtenerAppDeCliente(req.clienteId),
    avisos.leerConfig(req.clienteId),
    linksCompra.leerConfig(req.clienteId),
  ]);
  const base = urlPublica(req);
  const esAdmin = req.session.usuario.rol === 'admin';
  res.json({
    conexion,
    resumen,
    avisos: avisosConfig,
    linkCompra,
    // Sin BOT_URL / BOT_API_TOKEN el portal no puede mandar avisos.
    envioMensajes: bot.envioHabilitado(),
    configurado: Boolean(app && !app.secretIlegible),
    // Nunca el secret al navegador; el Client ID solo lo ve el admin.
    app: app && esAdmin ? { clientId: app.clientId, esGeneral: app.clienteId == null, secretIlegible: app.secretIlegible, porVariables: app.clienteId == null && shopifyApps.appPorVariables() } : null,
    // Lo que el admin pega en el Dev Dashboard de Shopify.
    urlsApp: esAdmin ? {
      appUrl: `${base}/shopify`,
      redirect: `${base}/shopify/callback`,
      webhooks: `${base}/shopify/webhooks`,
      scopes: config.shopify.scopes,
      apiVersion: config.shopify.apiVersion,
    } : null,
    shopPendiente: req.session.shopifyPendiente || '',
  });
}));

// Avisos automáticos por WhatsApp (pago recibido, pedido despachado).
router.post('/clientes/:clienteId/avisos', resolveClienteAccess, h(async (req, res) => {
  const cfg = await avisos.guardarConfig(req.clienteId, req.body || {});
  ok(res, 'Avisos Guardados', { avisos: cfg });
}));

// Solo admin: credenciales de la app (Client ID / secret del Dev Dashboard).
router.post('/clientes/:clienteId/shopify/app', requireAdmin, resolveClienteAccess, h(async (req, res) => {
  const clientId = String(req.body.clientId || '').trim();
  const clientSecret = String(req.body.clientSecret || '').trim();
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(clientId) || clientSecret.length < 16 || /\s/.test(clientSecret)) {
    return falla(res, 400, 'Revisá El Client ID Y El Client Secret');
  }
  await shopifyApps.guardarApp({
    clienteId: req.body.alcance === 'general' ? null : req.clienteId,
    clientId,
    clientSecret,
    appUrl: urlPublica(req),
  });
  ok(res, 'Credenciales De Shopify Guardadas');
}));

// Arma el link de autorización: el frontend manda al navegador ahí (Shopify
// pide aceptar los permisos y vuelve a /shopify/callback).
router.post('/clientes/:clienteId/shopify/conectar', resolveClienteAccess, h(async (req, res) => {
  const app = await shopifyApps.obtenerAppDeCliente(req.clienteId);
  if (!app || !app.clientSecret) return falla(res, 400, 'La Integración Con Shopify No Está Configurada');
  const shop = shopifyOAuth.normalizarShop(req.body.shop);
  if (!shop) return falla(res, 400, 'Revisá La Dirección De La Tienda');
  const otra = await shopify.obtenerConexionPorShop(shop);
  if (otra && otra.clienteId !== req.clienteId) return falla(res, 409, 'Esa Tienda Ya Está Conectada A Otro Cliente');
  const state = shopifyOAuth.crearState({ clienteId: req.clienteId, usuarioId: req.session.usuario.id, shop, appId: app.id });
  res.json({ ok: true, redirect: shopifyOAuth.urlAutorizacion({ app, shop, state }) });
}));

router.post('/clientes/:clienteId/shopify/desconectar', resolveClienteAccess, h(async (req, res) => {
  const conexion = await shopify.obtenerConexion(req.clienteId);
  const app = conexion && await shopifyApps.obtenerApp(conexion.appId);
  if (app) await shopifyOAuth.borrarWebhooks(req.clienteId, app).catch(err => {
    console.warn('[shopify] No se pudieron borrar los webhooks al desconectar:', err.message);
  });
  await shopify.eliminarConexion(req.clienteId);
  ok(res, 'Shopify Desconectado');
}));

router.post('/clientes/:clienteId/shopify/sync', resolveClienteAccess, h(async (req, res) => {
  const conexion = await shopify.obtenerConexionActiva(req.clienteId);
  if (!conexion) return falla(res, 400, 'La tienda no está conectada.');
  res.json({ ok: true, jobId: shopifySync.crearJobSync(req.clienteId) });
}));

router.get('/clientes/:clienteId/shopify/sync/:jobId', resolveClienteAccess, (req, res) => {
  const estado = shopifySync.obtenerEstadoSync(req.params.jobId, req.clienteId);
  if (!estado) return falla(res, 404, 'Sincronización no encontrada (puede haber expirado).');
  res.json(estado);
});

// ── Campañas de WhatsApp ────────────────────────────────────────────────────

function idCampania(req, res) {
  const id = /^\d{1,9}$/.test(req.params.campaniaId) ? Number(req.params.campaniaId) : 0;
  if (!id) falla(res, 404, 'Campaña No Encontrada');
  return id;
}

router.get('/clientes/:clienteId/campanias', resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ ...(await campanias.listar(req.clienteId)), envioMensajes: bot.envioHabilitado() });
}));

router.get('/clientes/:clienteId/campanias/plantillas', resolveClienteAccess, h(async (req, res) => {
  try {
    res.json(await campanias.plantillasAptas(req.clienteId));
  } catch (err) {
    console.error('[campanias] No se pudieron leer las plantillas:', err.message);
    res.json({ conectado: true, plantillas: [], error: 'No Pudimos Leer Tus Plantillas De Meta: Probá En Un Rato' });
  }
}));

router.post('/clientes/:clienteId/campanias/previa', resolveClienteAccess, h(async (req, res) => {
  try {
    res.json(await campanias.previa(req.clienteId, req.body || {}));
  } catch (err) {
    if (err instanceof campanias.ErrorCampania) return falla(res, 400, err.message);
    throw err;
  }
}));

router.post('/clientes/:clienteId/campanias', resolveClienteAccess, frenarWhatsApp, h(async (req, res) => {
  if (!bot.envioHabilitado()) return falla(res, 503, 'El Envío De Mensajes No Está Configurado');
  const { plantillas, conectado } = await campanias.plantillasAptas(req.clienteId);
  if (!conectado) return falla(res, 400, 'Primero Conectá Tu WhatsApp');
  const v = campanias.validar(req.body || {}, plantillas);
  if (v.error) return falla(res, 400, v.error);
  try {
    const r = await campanias.crear(req.clienteId, v.datos, req.session.usuario.email);
    logs.info('campania_creada', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { id: r.id, nombre: v.datos.nombre, plantilla: v.datos.plantilla, destinatarios: r.total } });
    const ya = v.datos.programadaPara.getTime() <= Date.now() - 3 * 3600 * 1000 + 60 * 1000;
    ok(res, ya ? `Campaña En Marcha: ${r.total} Contactos` : `Campaña Programada: ${r.total} Contactos`, { id: r.id });
  } catch (err) {
    if (err instanceof campanias.ErrorCampania) return falla(res, 400, err.message);
    throw err;
  }
}));

router.get('/clientes/:clienteId/campanias/:campaniaId', resolveClienteAccess, h(async (req, res) => {
  const id = idCampania(req, res);
  if (!id) return;
  res.set('Cache-Control', 'no-store');
  const campania = await campanias.obtener(req.clienteId, id);
  if (!campania) return falla(res, 404, 'Campaña No Encontrada');
  const estados = ['pendiente', 'enviado', 'entregado', 'leido', 'respondido', 'fallido', 'omitido'];
  const estado = estados.includes(req.query.estado) ? req.query.estado : null;
  res.json({ campania, ...(await campanias.envios(req.clienteId, id, { estado, pagina: parseInt(req.query.page, 10) || 1 })) });
}));

router.post('/clientes/:clienteId/campanias/:campaniaId/:accion', resolveClienteAccess, h(async (req, res) => {
  const id = idCampania(req, res);
  if (!id) return;
  const textos = { pausar: 'Campaña Pausada', reanudar: 'Campaña Reanudada', cancelar: 'Campaña Cancelada' };
  if (!textos[req.params.accion]) return falla(res, 404, 'Acción No Encontrada');
  const antes = await campanias.obtener(req.clienteId, id);
  if (!antes) return falla(res, 404, 'Campaña No Encontrada');
  const estado = await campanias.accion(req.clienteId, id, req.params.accion);
  if (estado === antes.estado) return falla(res, 409, 'La Campaña Ya No Se Puede Cambiar Así');
  logs.info(`campania_${req.params.accion}`, { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { id } });
  if (req.params.accion === 'reanudar') setImmediate(() => { campanias.vuelta().catch(() => {}); });
  ok(res, textos[req.params.accion]);
}));

router.get('/clientes/:clienteId/campanias-bajas', resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ bajas: await campanias.bajas(req.clienteId) });
}));

router.post('/clientes/:clienteId/campanias-bajas', resolveClienteAccess, h(async (req, res) => {
  const userId = String(req.body?.userId || '').replace(/\D/g, '');
  if (userId.length < 8 || userId.length > 15) return falla(res, 400, 'Revisá El Número');
  const baja = req.body?.baja === true;
  await campanias.cambiarBaja(req.clienteId, userId, baja);
  logs.info(baja ? 'contacto_baja' : 'contacto_alta', { clienteId: req.clienteId, userId, usuario: req.session.usuario.email });
  ok(res, baja ? 'Ya No Va A Recibir Campañas' : 'Vuelve A Recibir Campañas');
}));

// ── Instalación desde la tienda de apps (Shopify / Tiendanube) ──────────────
// La plataforma ya dio el acceso; falta elegir el Cliente: el de la persona
// logueada (o el que eligió el admin). Ver instalacionService.
router.post('/clientes/:clienteId/instalacion', resolveClienteAccess, h(async (req, res) => {
  try {
    const r = await instalacion.completar(req, req.clienteId);
    logs.info('tienda_conectada', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { plataforma: r.plataforma, tienda: r.nombre, desde: 'app-store' } });
    const nombre = instalacion.NOMBRES[r.plataforma];
    if (r.fallas.length) return aviso(res, `${nombre} Conectado, Pero Faltan Algunos Avisos Automáticos`, { plataforma: r.plataforma, jobId: r.jobId ?? null });
    ok(res, `${nombre} Conectado`, { plataforma: r.plataforma, jobId: r.jobId ?? null });
  } catch (err) {
    if (err instanceof instalacion.InstalacionError || err instanceof tiendas.CuentaDeOtroCliente) return falla(res, 409, err.message);
    throw err;
  }
}));

router.delete('/clientes/:clienteId/instalacion', resolveClienteAccess, (req, res) => {
  instalacion.descartar(req);
  delete req.session.shopifyPendiente;
  ok(res, 'Instalación Descartada');
});

// ── Tiendanube y Mercado Libre ──────────────────────────────────────────────

const serviciosTienda = { tiendanube, mercadolibre: mercadoLibre };
function plataformaValida(req, res, next) {
  if (!tiendas.PLATAFORMAS.includes(req.params.plataforma)) return falla(res, 404, 'Plataforma No Encontrada');
  next();
}

router.get('/clientes/:clienteId/tiendas', resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const conexiones = await tiendas.listar(req.clienteId);
  res.json({
    plataformas: tiendas.PLATAFORMAS.map(p => ({
      plataforma: p,
      nombre: tiendas.NOMBRES[p],
      disponible: serviciosTienda[p].disponible(),
      conexion: tiendas.publica(conexiones.find(c => c.plataforma === p) ?? null),
    })),
  });
}));

router.post('/clientes/:clienteId/tiendas/:plataforma/conectar', resolveClienteAccess, plataformaValida, h(async (req, res) => {
  const { plataforma } = req.params;
  if (!serviciosTienda[plataforma].disponible()) return falla(res, 409, `${tiendas.NOMBRES[plataforma]} Todavía No Está Disponible`);
  const state = oauthState.crear(plataforma, { clienteId: req.clienteId, usuarioId: req.session.usuario.id });
  const redirect = plataforma === 'tiendanube'
    ? tiendanube.urlAutorizacion(state)
    : mercadoLibre.urlAutorizacion({ state, redirectUri: `${oauthState.baseUrl(req)}/mercadolibre/callback` });
  res.json({ ok: true, redirect });
}));

router.post('/clientes/:clienteId/tiendas/:plataforma/desconectar', resolveClienteAccess, plataformaValida, h(async (req, res) => {
  const { plataforma } = req.params;
  await serviciosTienda[plataforma].desconectar(req.clienteId);
  logs.info('tienda_desconectada', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { plataforma } });
  ok(res, `${tiendas.NOMBRES[plataforma]} Desconectado`);
}));

router.post('/clientes/:clienteId/tiendas/:plataforma/sincronizar', resolveClienteAccess, plataformaValida, h(async (req, res) => {
  const { plataforma } = req.params;
  const conexion = await tiendas.obtener(req.clienteId, plataforma);
  if (!conexion?.accessToken || conexion.estado === 'desinstalada') return falla(res, 409, `Primero Conectá ${tiendas.NOMBRES[plataforma]}`);
  tiendasSync.sincronizar(req.clienteId, plataforma, { forzarCatalogo: true }).catch(() => {});
  ok(res, 'Sincronizando: En Unos Minutos Ves Todo Actualizado');
}));

// Sumar (o sacar) sus productos de Artículos, que es lo que usa el bot.
router.put('/clientes/:clienteId/tiendas/:plataforma/catalogo', resolveClienteAccess, plataformaValida, h(async (req, res) => {
  const { plataforma } = req.params;
  const conexion = await tiendas.obtener(req.clienteId, plataforma);
  if (!conexion) return falla(res, 409, `Primero Conectá ${tiendas.NOMBRES[plataforma]}`);
  const activo = req.body?.activo === true;
  await tiendas.marcar(req.clienteId, plataforma, 'catalogo', { catalogo: activo });
  if (activo) {
    tiendasSync.sincronizar(req.clienteId, plataforma, { forzarCatalogo: true }).catch(() => {});
    return ok(res, 'Sumando Los Productos A Tus Artículos');
  }
  const n = await tiendas.desactivarFaltantes(req.clienteId, plataforma, []);
  ok(res, n ? `Se Desactivaron ${n} Artículos` : 'Listo: El Bot No Usa Estos Productos');
}));

router.get('/clientes/:clienteId/tiendas/pedidos', resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const resultado = await tiendas.listarPedidos(req.clienteId, {
    plataforma: req.query.plataforma ? String(req.query.plataforma) : null,
    pagina: parseInt(req.query.pagina, 10) || 1,
    desde: req.query.desde, hasta: req.query.hasta,
  });
  // ?usd=1 (detalle del reporte de Ventas): cada venta en dólares con la cotización de su día
  // (y el total en su moneda, para mostrarlo abajo).
  if (req.query.usd === '1') {
    for (const p of resultado.pedidos || []) p.totalOriginal = p.total;
    await dolares.filasEnDolares(req.clienteId, resultado.pedidos, { campos: ['total'], dia: f => dolares.diaDe(f.fecha), moneda: f => f.moneda || 'ARS' });
  }
  // Tiendanube: la URL de la tienda, para abrir cada venta en su admin.
  if (req.query.plataforma === 'tiendanube') resultado.tiendaUrl = (await tiendas.obtener(req.clienteId, 'tiendanube'))?.url || null;
  res.json(resultado);
}));

router.get('/clientes/:clienteId/mercadolibre/preguntas', resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await tiendas.listarPreguntas(req.clienteId, {
    pendientes: req.query.todas !== '1',
    pagina: parseInt(req.query.pagina, 10) || 1,
  }));
}));

router.post('/clientes/:clienteId/mercadolibre/preguntas/:preguntaId/responder', resolveClienteAccess, h(async (req, res) => {
  if (!/^\d{1,19}$/.test(req.params.preguntaId)) return falla(res, 404, 'Pregunta No Encontrada');
  try {
    await mercadoLibre.responderPregunta(req.clienteId, req.params.preguntaId, req.body?.texto, req.session.usuario.email);
  } catch (err) {
    if (err instanceof mercadoLibre.ErrorRespuesta) return falla(res, 400, err.message);
    throw err;
  }
  ok(res, 'Respuesta Publicada En Mercado Libre');
}));

// ── WhatsApp en un click (Embedded Signup + plantillas + formularios) ───────

// Cada acción pega a la Graph API de Meta: tope por Cliente para no gastar su cuota.
const accionesWhatsApp = crearLimite({ max: 30, ventanaMs: 15 * 60 * 1000 });
function frenarWhatsApp(req, res, next) {
  const clave = String(req.clienteId);
  if (accionesWhatsApp.bloqueado(clave)) {
    return falla(res, 429, `Demasiados Intentos: Esperá ${accionesWhatsApp.minutosRestantes(clave)} Minutos`);
  }
  accionesWhatsApp.sumar(clave);
  next();
}

router.get('/clientes/:clienteId/whatsapp', resolveClienteAccess, h(async (req, res) => {
  res.json(await whatsapp.estado(req.clienteId));
}));

// El front terminó el Embedded Signup: { code, wabaId, phoneNumberId, coexistencia }.
router.post('/clientes/:clienteId/whatsapp/conectar', resolveClienteAccess, frenarWhatsApp, h(async (req, res) => {
  if (!meta.signupConfigurado()) return falla(res, 503, 'La Conexión Con WhatsApp No Está Disponible Todavía');
  const cliente = await clientes.obtenerCliente(req.clienteId);
  try {
    const r = await whatsapp.conectar(req.clienteId, req.body || {}, {
      usuario: req.session.usuario.email,
      cliente,
      baseUrl: oauthState.baseUrl(req),
    });
    logs.info('whatsapp_conectado', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { telefono: r.telefono, estado: r.estado } });
    if (r.estado === 'pendiente') {
      return aviso(res, 'WhatsApp Conectado, Pero Falta Activar El Número', { estado: await whatsapp.estado(req.clienteId) });
    }
    ok(res, 'WhatsApp Conectado', { estado: await whatsapp.estado(req.clienteId) });
  } catch (err) {
    if (err instanceof whatsapp.ErrorConexion) {
      logs.warn('whatsapp_conexion_fallida', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { error: err.message } });
      return falla(res, 400, err.message);
    }
    throw err;
  }
}));

async function wabaDe(req, res) {
  const c = await whatsapp.leer(req.clienteId);
  if (!c?.wabaId) {
    falla(res, 400, 'Primero Conectá Tu WhatsApp');
    return null;
  }
  return c.wabaId;
}

router.get('/clientes/:clienteId/whatsapp/plantillas', resolveClienteAccess, h(async (req, res) => {
  const cliente = await clientes.obtenerCliente(req.clienteId);
  const sistema = whatsapp.plantillasSistema(cliente, oauthState.baseUrl(req));
  const c = await whatsapp.leer(req.clienteId);
  if (!c?.wabaId) return res.json({ conectado: false, plantillas: [], sistema });
  try {
    res.json({ conectado: true, plantillas: await meta.listarPlantillas(c.wabaId), sistema });
  } catch (err) {
    console.error('[whatsapp] No se pudieron listar las plantillas:', err.message);
    res.json({ conectado: true, plantillas: [], sistema, error: 'No Pudimos Leer Tus Plantillas De Meta: Probá En Un Rato' });
  }
}));

router.post('/clientes/:clienteId/whatsapp/plantillas', resolveClienteAccess, frenarWhatsApp, h(async (req, res) => {
  const wabaId = await wabaDe(req, res);
  if (!wabaId) return;
  const { datos, error } = whatsapp.validarPlantilla(req.body || {});
  if (error) return falla(res, 400, error);
  const botonFlow = datos.botones.find(b => b.tipo === 'FLOW');
  if (botonFlow) {
    const publicados = await flows.publicados(req.clienteId).catch(() => []);
    if (!publicados.some(p => p.flowId === botonFlow.flowId)) return falla(res, 400, 'El Formulario Del Botón Tiene Que Estar Publicado');
  }
  try {
    const r = await meta.crearPlantilla(wabaId, datos);
    logs.info('plantilla_creada', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { nombre: datos.nombre, estado: r.estado } });
    ok(res, r.estado === 'APPROVED' ? 'Plantilla Aprobada' : 'Plantilla Enviada A Revisión De Meta', { plantilla: r });
  } catch (err) {
    if (err instanceof meta.ErrorMeta) return falla(res, 400, whatsapp.mensajeErrorPlantilla(err));
    throw err;
  }
}));

// Crea las plantillas del sistema que falten (por si alguna falló al conectar).
router.post('/clientes/:clienteId/whatsapp/plantillas/sistema', resolveClienteAccess, frenarWhatsApp, h(async (req, res) => {
  const wabaId = await wabaDe(req, res);
  if (!wabaId) return;
  const cliente = await clientes.obtenerCliente(req.clienteId);
  try {
    const r = await whatsapp.crearPlantillasSistema(req.clienteId, { cliente, baseUrl: oauthState.baseUrl(req), wabaId });
    if (r.fallidas.length) return aviso(res, `No Se Pudieron Crear: ${r.fallidas.map(f => f.nombre).join(', ')}`, r);
    ok(res, r.creadas.length ? 'Plantillas Enviadas A Revisión' : 'Ya Tenés Todas Las Plantillas', r);
  } catch (err) {
    if (err instanceof whatsapp.ErrorConexion || err instanceof meta.ErrorMeta) return falla(res, 400, err.message);
    throw err;
  }
}));

router.delete('/clientes/:clienteId/whatsapp/plantillas/:nombre', resolveClienteAccess, h(async (req, res) => {
  const nombre = String(req.params.nombre || '');
  if (!/^[a-z0-9_]{1,512}$/.test(nombre)) return falla(res, 400, 'Plantilla Inválida');
  const cliente = await clientes.obtenerCliente(req.clienteId);
  if (whatsapp.plantillasSistema(cliente, '').some(p => p.nombre === nombre)) {
    return falla(res, 400, 'Esa Plantilla La Usa El Sistema: No Se Puede Borrar');
  }
  const wabaId = await wabaDe(req, res);
  if (!wabaId) return;
  try {
    await meta.borrarPlantilla(wabaId, nombre);
  } catch (err) {
    if (err instanceof meta.ErrorMeta) return falla(res, 400, `Meta No Dejó Borrarla: ${String(err.message).slice(0, 200)}`);
    throw err;
  }
  logs.info('plantilla_borrada', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { nombre } });
  ok(res, 'Plantilla Borrada');
}));

// ── Formularios de WhatsApp (Flows) ─────────────────────────────────────────

function fallaFlow(res, err) {
  if (err instanceof flows.ErrorFlow) return falla(res, 400, err.message);
  if (err instanceof meta.ErrorMeta) {
    const m = String(err.message || '');
    if (/name.*(already|exist|taken)|nombre.*(existe|uso)/i.test(m)) return falla(res, 400, 'Ya Tenés Un Formulario Con Ese Nombre: Usá Otro');
    return falla(res, 400, `Meta Rechazó El Formulario: ${m.slice(0, 200)}`);
  }
  throw err;
}

router.get('/clientes/:clienteId/whatsapp/formularios', resolveClienteAccess, h(async (req, res) => {
  try {
    res.json(await flows.listar(req.clienteId));
  } catch (err) {
    if (!(err instanceof meta.ErrorMeta)) throw err;
    console.error('[flows] No se pudieron listar los formularios:', err.message);
    res.json({ conectado: true, formularios: [], error: 'No Pudimos Leer Tus Formularios De Meta: Probá En Un Rato' });
  }
}));

// Solo los publicados armados acá (para mandarlos desde el chat o ponerlos en una plantilla).
router.get('/clientes/:clienteId/whatsapp/formularios/publicados', resolveClienteAccess, h(async (req, res) => {
  try {
    res.json({ formularios: await flows.publicados(req.clienteId) });
  } catch (err) {
    if (!(err instanceof meta.ErrorMeta)) throw err;
    res.json({ formularios: [] });
  }
}));

router.post('/clientes/:clienteId/whatsapp/formularios', resolveClienteAccess, frenarWhatsApp, h(async (req, res) => {
  const { datos, error } = flows.validar(req.body || {});
  if (error) return falla(res, 400, error);
  try {
    const r = await flows.crear(req.clienteId, datos, { publicar: req.body?.publicar === true, usuario: req.session.usuario.email });
    logs.info('formulario_creado', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { flowId: r.flowId, nombre: datos.nombre, publicado: r.publicado, errores: r.errores } });
    if (r.errores.length) return aviso(res, 'Formulario Guardado Como Borrador: Meta Marcó Errores', r);
    ok(res, r.publicado ? 'Formulario Publicado' : 'Formulario Guardado Como Borrador', r);
  } catch (err) {
    fallaFlow(res, err);
  }
}));

router.put('/clientes/:clienteId/whatsapp/formularios/:flowId', resolveClienteAccess, frenarWhatsApp, h(async (req, res) => {
  const { datos, error } = flows.validar(req.body || {});
  if (error) return falla(res, 400, error);
  try {
    const r = await flows.actualizar(req.clienteId, req.params.flowId, datos, { publicar: req.body?.publicar === true, usuario: req.session.usuario.email });
    logs.info('formulario_editado', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { flowId: r.flowId, publicado: r.publicado, errores: r.errores } });
    if (r.errores.length) return aviso(res, 'Cambios Guardados, Pero Meta Marcó Errores', r);
    ok(res, r.publicado ? 'Formulario Publicado' : 'Cambios Guardados', r);
  } catch (err) {
    fallaFlow(res, err);
  }
}));

router.post('/clientes/:clienteId/whatsapp/formularios/:flowId/publicar', resolveClienteAccess, frenarWhatsApp, h(async (req, res) => {
  try {
    await flows.publicar(req.clienteId, req.params.flowId);
    logs.info('formulario_publicado', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { flowId: req.params.flowId } });
    ok(res, 'Formulario Publicado');
  } catch (err) {
    fallaFlow(res, err);
  }
}));

router.get('/clientes/:clienteId/whatsapp/formularios/:flowId/vista-previa', resolveClienteAccess, frenarWhatsApp, h(async (req, res) => {
  try {
    res.json({ url: await flows.vistaPrevia(req.clienteId, req.params.flowId) });
  } catch (err) {
    fallaFlow(res, err);
  }
}));

router.delete('/clientes/:clienteId/whatsapp/formularios/:flowId', resolveClienteAccess, frenarWhatsApp, h(async (req, res) => {
  try {
    const r = await flows.quitar(req.clienteId, req.params.flowId);
    logs.info('formulario_quitado', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { flowId: req.params.flowId, resultado: r } });
    ok(res, r === 'borrado' ? 'Formulario Borrado' : 'Formulario Dado De Baja', { resultado: r });
  } catch (err) {
    fallaFlow(res, err);
  }
}));

router.get('/clientes/:clienteId/whatsapp/formularios-respuestas', resolveClienteAccess, h(async (req, res) => {
  const flowId = /^\d{5,30}$/.test(String(req.query.flowId || '')) ? String(req.query.flowId) : null;
  const pagina = Math.max(1, parseInt(req.query.pagina, 10) || 1);
  const porPagina = 25;
  const soloSinAtender = req.query.estado === 'sin-atender';
  const r = await flows.respuestas(req.clienteId, { flowId, desde: (pagina - 1) * porPagina, cantidad: porPagina, soloSinAtender });
  res.json({ ...r, pagina, porPagina });
}));

// { id, atendida } una respuesta, o { todas: true, flowId? } todas las sin atender.
router.post('/clientes/:clienteId/whatsapp/formularios-respuestas/atender', resolveClienteAccess, h(async (req, res) => {
  const b = req.body || {};
  const id = /^\d{1,18}$/.test(String(b.id ?? '')) ? String(b.id) : null;
  const flowId = /^\d{5,30}$/.test(String(b.flowId || '')) ? String(b.flowId) : null;
  if (!id && b.todas !== true) return falla(res, 400, 'Falta La Respuesta');
  const atendida = id ? b.atendida !== false : true;
  const n = await flows.atender(req.clienteId, { id, flowId: id ? null : flowId, atendida, usuario: req.session.usuario.email });
  if (n) eventos.emitir(req.clienteId, 'formulario');
  if (!id) return ok(res, n ? `${n} ${n === 1 ? 'Respuesta Atendida' : 'Respuestas Atendidas'}` : 'No Había Respuestas Sin Atender', { cambiadas: n });
  ok(res, atendida ? 'Respuesta Atendida' : 'Respuesta Sin Atender', { cambiadas: n });
}));

// ── Configuración WSP: menú de bienvenida y mensaje de derivación (wspConfigService) ──
router.get('/clientes/:clienteId/wsp-config', resolveClienteAccess, h(async (req, res) => {
  res.json(await wspConfig.obtener(req.clienteId));
}));

router.put('/clientes/:clienteId/wsp-config/menu', resolveClienteAccess, h(async (req, res) => {
  const { menu, error } = wspConfig.validarMenu(req.body?.menu);
  if (error) return falla(res, 400, error);
  await wspConfig.guardarMenu(req.clienteId, menu);
  ok(res, menu.activo ? 'Menú Guardado' : 'Menú Apagado', { menu });
}));

router.put('/clientes/:clienteId/wsp-config/derivacion', resolveClienteAccess, h(async (req, res) => {
  const mensaje = req.body?.mensaje;
  if (mensaje != null && typeof mensaje !== 'string') return falla(res, 400, 'Mensaje Inválido');
  await wspConfig.guardarDerivacion(req.clienteId, mensaje || '');
  ok(res, 'Mensaje De Derivación Guardado');
}));

router.put('/clientes/:clienteId/whatsapp/formularios/:flowId/reclamo', resolveClienteAccess, h(async (req, res) => {
  if (!/^\d{5,30}$/.test(String(req.params.flowId))) return falla(res, 404, 'Formulario No Encontrado');
  const activo = req.body?.activo === true;
  try {
    await flows.cambiarReclamo(req.clienteId, req.params.flowId, activo, req.session.usuario.email);
  } catch (err) {
    return fallaFlow(res, err);
  }
  logs.info('formulario_reclamo', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { flowId: req.params.flowId, activo } });
  eventos.emitir(req.clienteId, 'formulario');
  ok(res, activo ? 'Las Respuestas Abren Un Reclamo' : 'Las Respuestas Ya No Abren Reclamos');
}));

// Desde el chat: { flowId } (el bot lo manda; solo dentro de las 24 h).
router.post('/clientes/:clienteId/chats/:userId/formulario', resolveClienteAccess, frenarWhatsApp, h(async (req, res) => {
  const userId = String(req.params.userId).slice(0, 100);
  if (!(await chats.obtenerChat(req.clienteId, userId))) return falla(res, 404, 'Chat No Encontrado');
  try {
    const r = await flows.enviar(req.clienteId, { userId, flowId: String(req.body?.flowId || ''), enviadoPor: req.session.usuario.email });
    if (!r.ok) return falla(res, 400, r.mensaje);
    ok(res, 'Formulario Enviado');
  } catch (err) {
    fallaFlow(res, err);
  }
}));

// ── Mail del Cliente (Gmail de Ryu o el suyo) ───────────────────────────────

router.get('/clientes/:clienteId/email', resolveClienteAccess, h(async (req, res) => {
  const [estado, cliente] = await Promise.all([emailConfig.estado(req.clienteId), clientes.obtenerCliente(req.clienteId)]);
  res.json({ ...estado, razonSocial: cliente?.razonSocial || null, emailNegocio: cliente?.email || null, envioHabilitado: bot.envioHabilitado() });
}));

// Cada intento entra a Gmail: tope por Cliente (Google bloquea la cuenta si hay muchos fallidos).
const pruebasEmail = crearLimite({ max: 8, ventanaMs: 15 * 60 * 1000 });

router.post('/clientes/:clienteId/email/gmail', resolveClienteAccess, h(async (req, res) => {
  const clave = String(req.clienteId);
  if (pruebasEmail.bloqueado(clave)) return falla(res, 429, `Demasiados Intentos: Esperá ${pruebasEmail.minutosRestantes(clave)} Minutos`);
  pruebasEmail.sumar(clave);
  const cliente = await clientes.obtenerCliente(req.clienteId);
  try {
    const usuario = await emailConfig.conectarGmail(req.clienteId, req.body || {}, { remitentePorDefecto: cliente?.razonSocial });
    logs.info('email_gmail_conectado', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { cuenta: usuario } });
    ok(res, 'Gmail Conectado: Te Mandamos Un Mail De Prueba', { email: await emailConfig.estado(req.clienteId) });
  } catch (err) {
    if (err instanceof emailConfig.ErrorEmail) return falla(res, 400, err.message);
    throw err;
  }
}));

router.post('/clientes/:clienteId/email/ryu', resolveClienteAccess, h(async (req, res) => {
  const antes = await emailConfig.estado(req.clienteId);
  await emailConfig.usarRyu(req.clienteId, req.body || {});
  if (antes.modo === 'gmail') logs.info('email_gmail_desconectado', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { cuenta: antes.usuario } });
  ok(res, antes.modo === 'gmail' ? 'Listo: Los Mails Salen Desde Ryu Hub' : 'Remitente Guardado', { email: await emailConfig.estado(req.clienteId) });
}));

// ── Saldo de IA ─────────────────────────────────────────────────────────────
// docs/FUNCIONES.md › Saldo de IA. El margen y el costo real solo los ve el admin.

const esAdminDe = req => req.session.usuario?.rol === 'admin';
function saldoPara(req, s) {
  if (esAdminDe(req)) return s;
  const { margenPct, costo30Usd, ...resto } = s;
  return resto;
}

router.get('/clientes/:clienteId/saldo', resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(saldoPara(req, await memo(req.clienteId, 'saldo', () => saldo.obtener(req.clienteId))));
}));

router.get('/clientes/:clienteId/saldo/movimientos', resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await saldo.movimientos(req.clienteId, paginaDe(req)));
}));

// Cada consulta del asistente con tokens y lo cobrado (?dias=7|30|90|365).
router.get('/clientes/:clienteId/saldo/consumos', resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  // Quien no ve chats ni reclamos no recibe los números ni los nombres de los contactos (como en eventosService).
  const conChats = permisos.puede(misPermisos(req), ['chats', 'reclamos']);
  res.json(await saldo.consumos(req.clienteId, parseInt(req.query.dias, 10), { admin: esAdminDe(req), conChats }));
}));

const recargasPorCliente = crearLimite({ max: 10, ventanaMs: 15 * 60 * 1000 });
router.post('/clientes/:clienteId/saldo/recarga', resolveClienteAccess, h(async (req, res) => {
  if (!saldo.recargaDisponible()) return falla(res, 503, 'Las Recargas Todavía No Están Disponibles');
  const montoUsd = Math.round(Number(req.body?.montoUsd) * 100) / 100;
  if (!Number.isFinite(montoUsd) || montoUsd < saldo.MINIMO_USD || montoUsd > saldo.MAXIMO_USD) {
    return falla(res, 400, `Elegí Entre US$ ${saldo.MINIMO_USD} Y US$ ${saldo.MAXIMO_USD}`);
  }
  const clave = String(req.clienteId);
  if (recargasPorCliente.bloqueado(clave)) return falla(res, 429, 'Demasiados Intentos: Probá En Unos Minutos');
  recargasPorCliente.sumar(clave);
  try {
    const r = await saldo.crearRecarga(req.clienteId, {
      montoUsd, baseUrl: oauthState.baseUrl(req), appUrl: config.appUrl, email: req.session.usuario.email,
    });
    logs.info('saldo_recarga_creada', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { recargaId: r.id, montoUsd, montoArs: r.montoArs } });
    res.json({ ok: true, url: r.url });
  } catch (err) {
    logs.error('saldo_recarga_error', { clienteId: req.clienteId, detalle: err.message });
    falla(res, 502, 'No Se Pudo Abrir Mercado Pago, Probá De Nuevo');
  }
}));

// Tarjeta en el modal: el Brick ya tokenizó la tarjeta en el navegador; acá se cobra el
// token en la cuenta de Ryu y se acredita (los datos de la tarjeta nunca llegan acá).
router.post('/clientes/:clienteId/saldo/tarjeta', resolveClienteAccess, h(async (req, res) => {
  const b = req.body || {};
  const montoUsd = Math.round(Number(b.montoUsd) * 100) / 100;
  const montoArsMostrado = Number(b.montoArs);
  if (!Number.isFinite(montoUsd) || montoUsd < saldo.MINIMO_USD || montoUsd > saldo.MAXIMO_USD || !Number.isFinite(montoArsMostrado)) {
    return falla(res, 400, `Elegí Entre US$ ${saldo.MINIMO_USD} Y US$ ${saldo.MAXIMO_USD}`);
  }
  const clave = String(req.clienteId);
  if (recargasPorCliente.bloqueado(clave)) return falla(res, 429, 'Demasiados Intentos: Probá En Unos Minutos');
  recargasPorCliente.sumar(clave);
  const tarjeta = {
    token: texto(b.token, 64), medioDePago: texto(b.medioDePago, 30), emisor: texto(b.emisor, 20),
    cuotas: Number(b.cuotas) || 1, email: texto(b.email, 255).trim(),
    tipoDocumento: texto(b.tipoDocumento, 20), numeroDocumento: texto(b.numeroDocumento, 30).replace(/\D/g, ''),
  };
  let r;
  try {
    r = await saldo.pagarConTarjeta(req.clienteId, {
      montoUsd, montoArsMostrado, tarjeta, appUrl: config.appUrl, email: req.session.usuario.email,
    });
  } catch (err) {
    logs.error('saldo_tarjeta_error', { clienteId: req.clienteId, detalle: err.message });
    return falla(res, 502, 'No Se Pudo Procesar El Pago: Revisá En Movimientos Antes De Volver A Intentar', { estado: 'error' });
  }
  logs.info('saldo_tarjeta', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { montoUsd, estado: r.estado } });
  if (r.estado === 'acreditada') return ok(res, r.mensaje, { estado: r.estado });
  if (r.estado === 'pendiente') return aviso(res, r.mensaje, { estado: r.estado });
  falla(res, 400, r.mensaje, { estado: r.estado });
}));

// Vuelta del checkout (?recarga=ID&payment_id=...): acredita sin esperar el webhook.
router.post('/clientes/:clienteId/saldo/recarga/:id/verificar', resolveClienteAccess, h(async (req, res) => {
  const pagoId = String(req.body?.pagoId || '');
  if (!/^\d{1,20}$/.test(pagoId)) return aviso(res, 'Tu Pago Está En Proceso', { estado: 'pendiente' });
  let r = null;
  try {
    r = await saldo.procesarPago(pagoId, { clienteId: req.clienteId, recargaId: Number(req.params.id) });
  } catch (err) {
    logs.error('saldo_verificar_error', { clienteId: req.clienteId, detalle: err.message });
    return falla(res, 502, 'No Pudimos Confirmar El Pago, Se Acredita Solo En Unos Minutos');
  }
  if (!r) return falla(res, 404, 'Recarga No Encontrada');
  if (r.estado === 'acreditada') saldo.avisarAcreditada(r);
  if (r.estado === 'acreditada' || r.estado === 'ya_acreditada') return ok(res, 'Saldo Acreditado', { estado: 'acreditada' });
  if (r.estado === 'rechazada') return falla(res, 400, 'Mercado Pago Rechazó El Pago', { estado: 'rechazada' });
  aviso(res, 'Tu Pago Está En Proceso: Se Acredita Apenas Se Apruebe', { estado: 'pendiente' });
}));

router.post('/clientes/:clienteId/saldo/ajuste', requireAdmin, resolveClienteAccess, h(async (req, res) => {
  const montoUsd = Math.round(Number(req.body?.montoUsd) * 100) / 100;
  const detalle = texto(req.body?.detalle, 300).trim();
  if (!Number.isFinite(montoUsd) || !montoUsd || Math.abs(montoUsd) > 10000) return falla(res, 400, 'Revisá El Monto');
  if (!detalle) return falla(res, 400, 'Contá El Motivo Del Ajuste');
  await saldo.ajustar(req.clienteId, { montoUsd, detalle, email: req.session.usuario.email });
  logs.info('saldo_ajuste', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { montoUsd, detalle } });
  eventos.emitir(req.clienteId, 'saldo');
  ok(res, montoUsd > 0 ? 'Saldo Cargado' : 'Saldo Descontado');
}));

router.post('/clientes/:clienteId/saldo/config', requireAdmin, resolveClienteAccess, h(async (req, res) => {
  const margenPct = Number(req.body?.margenPct);
  const avisoUsd = Number(req.body?.avisoUsd);
  if (!Number.isFinite(margenPct) || margenPct < 0 || margenPct > 200) return falla(res, 400, 'El Margen Va De 0 A 200 %');
  if (!Number.isFinite(avisoUsd) || avisoUsd < 0 || avisoUsd > 1000) return falla(res, 400, 'Revisá El Aviso De Saldo Bajo');
  const cobroActivo = req.body?.cobroActivo === true;
  await saldo.configurar(req.clienteId, { cobroActivo, margenPct, avisoUsd });
  logs.info('saldo_config', { clienteId: req.clienteId, usuario: req.session.usuario.email, detalle: { cobroActivo, margenPct, avisoUsd } });
  eventos.emitir(req.clienteId, 'saldo');
  ok(res, 'Cobro Guardado');
}));

// ── Alertas importantes (barra de arriba) ───────────────────────────────────
// Chats que piden una persona, reclamos sin resolver y pedidos por confirmar, en
// UN pedido. Cada parte sale solo si el perfil puede ver esa pantalla.

let avisoAlertas = false;
router.get('/clientes/:clienteId/alertas', resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const mios = misPermisos(req);
  const ve = modulo => permisos.puede(mios, modulo, permisos.VER);
  let r;
  try {
    r = await memo(req.clienteId, 'alertas', () => inicio.alertas(req.clienteId));
  } catch (err) {
    if (!/Could not find stored procedure/i.test(err.message || '')) throw err;
    if (!avisoAlertas) { avisoAlertas = true; console.warn('[alertas] Falta correr el SQL del 2026-12-11 (usp_Portal_AlertasImportantes).'); }
    return res.json({ chats: [], reclamos: [], totales: { chats: 0, reclamos: 0, pedidos: 0 }, sinSql: true });
  }
  res.json({
    chats: ve('chats') ? r.chats : [],
    reclamos: ve('reclamos') ? r.reclamos : [],
    totales: {
      chats: ve('chats') ? r.totales.chats || 0 : 0,
      reclamos: ve('reclamos') ? r.totales.reclamos || 0 : 0,
      pedidos: ve('ventas') ? r.totales.pedidos || 0 : 0,
    },
  });
}));

// ── Facturas (ARCA) ─────────────────────────────────────────────────────────
// docs/FUNCIONES.md › Facturas. Cada Cliente factura con su certificado y su
// punto de venta; el masivo lo arma el front llamando a /emitir de a una venta.

const SIN_SQL_FACTURAS = 'Falta Correr El SQL De Facturación';
const conSqlFacturas = fn => h(async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (facturacion.sinSql(err)) return falla(res, 503, SIN_SQL_FACTURAS);
    if (err instanceof facturacion.AfipError) return falla(res, 400, err.message);
    throw err;
  }
});

const uploadCertificado = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 64 * 1024, files: 2, fields: 3 },
});
function subirCertificadoArchivos(req, res, next) {
  uploadCertificado.fields([{ name: 'crt', maxCount: 1 }, { name: 'key', maxCount: 1 }, { name: 'pfx', maxCount: 1 }])(req, res, (err) => {
    if (err) return falla(res, 400, err.code === 'LIMIT_FILE_SIZE' ? 'El Archivo Pesa Demasiado: ¿Es El Certificado?' : 'Revisá Los Archivos');
    next();
  });
}

const FUENTES_VENTA = new Set(['shopify', 'tiendanube', 'mercadolibre', 'bot']);
function ventaDelBody(body) {
  const fuente = texto(body?.fuente, 20);
  const ref = texto(body?.ref, 60).trim();
  if (!FUENTES_VENTA.has(fuente) || !ref) return null;
  return { fuente, ref, receptor: body?.receptor && typeof body.receptor === 'object' ? body.receptor : {} };
}

function rangoFacturas(req) {
  const hoy = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const r = rangoDe(req.query.desde, req.query.hasta);
  if (r) return r;
  const desde = new Date(Date.now() - 3 * 3600 * 1000 - 29 * 86400000).toISOString().slice(0, 10);
  return { desde, hasta: hoy };
}

// Respuesta de una emisión → toast: aprobada (ok), pendiente (aviso), rechazada (falla 422).
function responderEmision(req, res, r, accion) {
  logs.info(`factura_${accion}`, { clienteId: req.clienteId, detalle: { resultado: r.resultado, id: r.id ?? null, comprobante: r.comprobante ?? null, mensaje: r.mensaje || null } });
  if (r.id) eventos.emitir(req.clienteId, 'factura');
  if (r.resultado === 'aprobada') return ok(res, `${r.comprobante} Emitida`, { emision: r });
  if (r.resultado === 'pendiente') return aviso(res, r.mensaje, { emision: r });
  return falla(res, 422, r.mensaje, { emision: r });
}

router.get('/clientes/:clienteId/facturas/config', resolveClienteAccess, conSqlFacturas(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ config: await facturacion.obtenerConfig(req.clienteId), catalogos: facturacion.catalogos() });
}));

router.put('/clientes/:clienteId/facturas/config', resolveClienteAccess, conSqlFacturas(async (req, res) => {
  const v = facturacion.validarConfig(req.body ?? {});
  if (!v.ok) return falla(res, 400, v.mensaje);
  const actual = await facturacion.obtenerConfig(req.clienteId);
  if (v.datos.habilitada && !actual.certificado) return falla(res, 400, 'Primero Subí El Certificado De ARCA');
  await facturacion.guardarConfig(req.clienteId, v.datos, req.session.usuario.email);
  logs.info('facturacion_config', { clienteId: req.clienteId, detalle: { ...v.datos } });
  ok(res, v.datos.habilitada && !actual.habilitada ? 'Facturación Prendida' : 'Configuración Guardada', { config: await facturacion.obtenerConfig(req.clienteId) });
}));

// Genera la clave y el pedido (CSR) para subir en ARCA › Administración de Certificados Digitales.
router.post('/clientes/:clienteId/facturas/certificado/csr', resolveClienteAccess, conSqlFacturas(async (req, res) => {
  const alias = texto(req.body?.alias, 40).trim().replace(/[^A-Za-z0-9._-]/g, '') || 'ryuhub';
  const csr = await facturacion.generarCsr(req.clienteId, alias, req.session.usuario.email);
  logs.info('facturacion_csr', { clienteId: req.clienteId, detalle: { alias } });
  ok(res, 'Pedido Generado: Descargalo Y Subilo En ARCA', { csr, config: await facturacion.obtenerConfig(req.clienteId) });
}));

router.get('/clientes/:clienteId/facturas/certificado/csr', resolveClienteAccess, conSqlFacturas(async (req, res) => {
  const csr = await facturacion.csrPendiente(req.clienteId);
  if (!csr) return falla(res, 404, 'No Hay Un Pedido Pendiente');
  res.set({ 'Content-Type': 'application/pkcs10', 'Content-Disposition': 'attachment; filename="pedido-arca.csr"', 'Cache-Control': 'no-store' });
  res.send(csr);
}));

router.post('/clientes/:clienteId/facturas/certificado', resolveClienteAccess, subirCertificadoArchivos, conSqlFacturas(async (req, res) => {
  const crt = req.files?.crt?.[0]?.buffer;
  const key = req.files?.key?.[0]?.buffer;
  const pfx = req.files?.pfx?.[0]?.buffer;
  if (!crt && !pfx) return falla(res, 400, 'Subí El Certificado (.crt) O El .pfx');
  const config = await facturacion.subirCertificado(req.clienteId, { crt, key, pfx, password: texto(req.body?.password, 200) }, req.session.usuario.email);
  logs.info('facturacion_certificado', { clienteId: req.clienteId, detalle: { sujeto: config.certificado?.sujeto, vence: config.certificado?.vence } });
  ok(res, 'Certificado Guardado', { config });
}));

router.delete('/clientes/:clienteId/facturas/certificado', resolveClienteAccess, conSqlFacturas(async (req, res) => {
  await facturacion.borrarCertificado(req.clienteId, req.session.usuario.email);
  logs.info('facturacion_certificado_borrado', { clienteId: req.clienteId });
  ok(res, 'Certificado Borrado: Ahora Facturás Con Ryu Hub (Quedó Apagada Hasta Que La Prendas)', { config: await facturacion.obtenerConfig(req.clienteId) });
}));

// Prueba la conexión: servidores de ARCA, login con el certificado y último número.
router.get('/clientes/:clienteId/facturas/estado', resolveClienteAccess, conSqlFacturas(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await facturacion.estado(req.clienteId));
}));

router.get('/clientes/:clienteId/facturas/ventas', resolveClienteAccess, conSqlFacturas(async (req, res) => {
  const fuente = FUENTES_VENTA.has(req.query.fuente) ? req.query.fuente : null;
  const estado = ['sin', 'facturadas', 'rechazadas'].includes(req.query.estado) ? req.query.estado : null;
  res.set('Cache-Control', 'no-store');
  res.json(await facturacion.listarVentas(req.clienteId, { ...rangoFacturas(req), fuente, estado, q: texto(req.query.q, 100).trim(), page: paginaDe(req) }));
}));

router.post('/clientes/:clienteId/facturas/previa', resolveClienteAccess, conSqlFacturas(async (req, res) => {
  const v = ventaDelBody(req.body);
  if (!v) return falla(res, 400, 'Venta Inválida');
  res.json(await facturacion.previa(req.clienteId, v.fuente, v.ref, v.receptor));
}));

router.post('/clientes/:clienteId/facturas/emitir', resolveClienteAccess, conSqlFacturas(async (req, res) => {
  const v = ventaDelBody(req.body);
  if (!v) return falla(res, 400, 'Venta Inválida');
  responderEmision(req, res, await facturacion.facturarVenta(req.clienteId, v, req.session.usuario.email), 'emitida');
}));

router.get('/clientes/:clienteId/facturas/comprobantes', resolveClienteAccess, conSqlFacturas(async (req, res) => {
  const resultado = ['Aprobada', 'Rechazada', 'Pendiente', 'Anulada'].includes(req.query.resultado) ? req.query.resultado : null;
  res.set('Cache-Control', 'no-store');
  res.json(await facturacion.listarComprobantes(req.clienteId, { ...rangoFacturas(req), resultado, q: texto(req.query.q, 100).trim(), page: paginaDe(req) }));
}));

router.get('/clientes/:clienteId/facturas/comprobantes/:id', resolveClienteAccess, conSqlFacturas(async (req, res) => {
  const c = await facturacion.comprobante(req.clienteId, Number(req.params.id));
  if (!c) return falla(res, 404, 'Comprobante No Encontrado');
  res.set('Cache-Control', 'no-store');
  res.json({ comprobante: c });
}));

router.post('/clientes/:clienteId/facturas/comprobantes/:id/anular', resolveClienteAccess, conSqlFacturas(async (req, res) => {
  responderEmision(req, res, await facturacion.anular(req.clienteId, Number(req.params.id), req.session.usuario.email), 'anulada');
}));

router.post('/clientes/:clienteId/facturas/comprobantes/:id/reintentar', resolveClienteAccess, conSqlFacturas(async (req, res) => {
  responderEmision(req, res, await facturacion.reintentar(req.clienteId, Number(req.params.id), req.session.usuario.email), 'reintentada');
}));

// ── Caja: flujo de caja, compras de mercadería y gastos mensuales (cajaService) ──

const conSqlCaja = fn => h(async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (caja.sinSql(err)) return falla(res, 503, 'Falta Correr El SQL De Caja');
    if (err instanceof caja.CajaError) return falla(res, 400, err.message);
    if (err?.number === 50001) return falla(res, 404, err.message);
    if (esDuplicado(err)) return falla(res, 409, 'Ese Gasto Ya Está Pago Este Mes');
    throw err;
  }
});
const usuarioDe = req => req.session.usuario?.id || null;
const cambioCaja = req => eventos.emitir(req.clienteId, 'caja');

function rangoCaja(req) {
  const r = rangoDe(req.query.desde, req.query.hasta);
  if (r) return r;
  const hoy = hoyArgentina();
  return { desde: `${hoy.slice(0, 7)}-01`, hasta: hoy };
}

router.get('/clientes/:clienteId/caja', resolveClienteAccess, conSqlCaja(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await caja.flujo(req.clienteId, rangoCaja(req), { moneda: texto(req.query.moneda, 3).toUpperCase() }));
}));

router.get('/clientes/:clienteId/caja/categorias', resolveClienteAccess, conSqlCaja(async (req, res) => {
  res.json(await caja.categorias(req.clienteId));
}));

router.post('/clientes/:clienteId/caja/categorias', resolveClienteAccess, conSqlCaja(async (req, res) => {
  const c = await caja.crearCategoria(req.clienteId, req.body);
  if (c.existia) return aviso(res, 'Esa Categoría Ya Existía: La Dejamos Elegida', { categoria: c });
  ok(res, 'Categoría Creada', { categoria: c });
}));

router.post('/clientes/:clienteId/caja/movimientos', resolveClienteAccess, conSqlCaja(async (req, res) => {
  const ingreso = req.body?.tipo === 'ingreso';
  await caja.guardarMovimiento(req.clienteId, null, req.body, usuarioDe(req));
  cambioCaja(req);
  ok(res, ingreso ? 'Ingreso Cargado' : 'Gasto Cargado');
}));

router.put('/clientes/:clienteId/caja/movimientos/:id', resolveClienteAccess, conSqlCaja(async (req, res) => {
  await caja.guardarMovimiento(req.clienteId, Number(req.params.id), req.body, usuarioDe(req));
  cambioCaja(req);
  ok(res, 'Movimiento Guardado');
}));

router.delete('/clientes/:clienteId/caja/movimientos/:id', resolveClienteAccess, conSqlCaja(async (req, res) => {
  if (!(await caja.borrarMovimiento(req.clienteId, Number(req.params.id)))) return falla(res, 404, 'Movimiento No Encontrado');
  cambioCaja(req);
  ok(res, 'Movimiento Borrado');
}));

router.get('/clientes/:clienteId/caja/compras', resolveClienteAccess, conSqlCaja(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await caja.listarCompras(req.clienteId, { ...rangoCaja(req), soloPendientes: req.query.pendientes === '1' }));
}));

router.post('/clientes/:clienteId/caja/compras', resolveClienteAccess, conSqlCaja(async (req, res) => {
  await caja.guardarCompra(req.clienteId, null, req.body, usuarioDe(req));
  cambioCaja(req);
  ok(res, 'Compra Registrada');
}));

router.put('/clientes/:clienteId/caja/compras/:id', resolveClienteAccess, conSqlCaja(async (req, res) => {
  await caja.guardarCompra(req.clienteId, Number(req.params.id), req.body, usuarioDe(req));
  cambioCaja(req);
  ok(res, 'Compra Guardada');
}));

router.delete('/clientes/:clienteId/caja/compras/:id', resolveClienteAccess, conSqlCaja(async (req, res) => {
  if (!(await caja.borrarCompra(req.clienteId, Number(req.params.id)))) return falla(res, 404, 'Compra No Encontrada');
  cambioCaja(req);
  ok(res, 'Compra Borrada');
}));

router.post('/clientes/:clienteId/caja/compras/:id/pagos', resolveClienteAccess, conSqlCaja(async (req, res) => {
  await caja.pagarCompra(req.clienteId, Number(req.params.id), req.body, usuarioDe(req));
  cambioCaja(req);
  ok(res, 'Pago Registrado');
}));

router.get('/clientes/:clienteId/caja/mensuales', resolveClienteAccess, conSqlCaja(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await caja.listarMensuales(req.clienteId, texto(req.query.periodo, 7)));
}));

router.post('/clientes/:clienteId/caja/mensuales', resolveClienteAccess, conSqlCaja(async (req, res) => {
  await caja.guardarMensual(req.clienteId, null, req.body);
  cambioCaja(req);
  ok(res, 'Gasto Mensual Creado');
}));

router.post('/clientes/:clienteId/caja/mensuales/pagar', resolveClienteAccess, conSqlCaja(async (req, res) => {
  const n = await caja.pagarMensuales(req.clienteId, texto(req.body?.periodo, 7), req.body?.items, usuarioDe(req));
  cambioCaja(req);
  if (!n) return aviso(res, 'Esos Gastos Ya Estaban Pagos');
  ok(res, n === 1 ? 'Gasto Pagado' : `${n} Gastos Pagados`);
}));

router.put('/clientes/:clienteId/caja/mensuales/:id', resolveClienteAccess, conSqlCaja(async (req, res) => {
  await caja.guardarMensual(req.clienteId, Number(req.params.id), req.body);
  cambioCaja(req);
  ok(res, 'Gasto Mensual Guardado');
}));

router.post('/clientes/:clienteId/caja/mensuales/:id/baja', resolveClienteAccess, conSqlCaja(async (req, res) => {
  const periodo = texto(req.body?.periodo, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodo)) return falla(res, 400, 'Revisá El Mes');
  const r = await caja.bajaMensual(req.clienteId, Number(req.params.id), periodo);
  if (!r.cambiados) return falla(res, 404, 'Gasto Mensual No Encontrado');
  cambioCaja(req);
  ok(res, r.borrado ? 'Gasto Mensual Borrado' : 'Gasto Mensual Dado De Baja');
}));

router.post('/clientes/:clienteId/caja/mensuales/:id/reactivar', resolveClienteAccess, conSqlCaja(async (req, res) => {
  const r = await caja.bajaMensual(req.clienteId, Number(req.params.id), null);
  if (!r.cambiados) return falla(res, 404, 'Gasto Mensual No Encontrado');
  cambioCaja(req);
  ok(res, 'Gasto Mensual Reactivado');
}));

// ── Errores ─────────────────────────────────────────────────────────────────

// ── Logs (solo admin) ───────────────────────────────────────────────────────

router.get('/logs', requireAdmin, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await logs.listar({
    page: paginaDe(req),
    origen: req.query.origen,
    nivel: req.query.nivel,
    clienteId: parseInt(req.query.clienteId, 10) || null,
    evento: texto(req.query.evento, 100).trim(),
    q: texto(req.query.q, 100).trim(),
    desde: texto(req.query.desde, 10),
    hasta: texto(req.query.hasta, 10),
  }));
}));

router.use((req, res) => falla(res, 404, 'No Encontrado'));

// eslint-disable-next-line no-unused-vars
router.use((err, req, res, next) => {
  console.error(`[api] ${req.method} ${req.originalUrl}:`, err);
  if (res.headersSent) return;
  falla(res, 500, 'Ocurrió Un Error, Probá De Nuevo');
});

module.exports = router;
