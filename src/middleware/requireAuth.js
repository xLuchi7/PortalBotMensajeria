const usuarios = require('../services/usuarioService');
const permisos = require('../services/permisoService');

// Las rutas de /api responden JSON (el frontend en React decide adónde ir); las
// demás (el flujo de Shopify, que navega el navegador) redirigen como siempre.
function esApi(req) {
  return req.originalUrl.startsWith('/api/');
}

function sinSesion(req, res) {
  if (esApi(req)) return res.status(401).json({ ok: false, sesion: false, mensaje: 'Tu Sesión Venció, Volvé A Ingresar' });
  return res.redirect('/login');
}

// La sesión guarda una foto del usuario del momento del login. Cada VALIDEZ_MS se
// vuelve a mirar en la base: si lo borraron o desactivaron (a él o a su Cliente),
// o si le cambiaron la contraseña, la sesión se corta; si le cambiaron el rol o
// el Cliente, se actualiza. invalidar() fuerza a mirar de nuevo en el próximo pedido.
const VALIDEZ_MS = 30 * 1000;
const cache = new Map(); // usuarioId -> { en, estado }

async function estadoActual(usuarioId) {
  const guardado = cache.get(usuarioId);
  if (guardado && Date.now() - guardado.en < VALIDEZ_MS) return guardado.estado;
  const estado = await usuarios.estadoSesion(usuarioId);
  cache.set(usuarioId, { en: Date.now(), estado });
  if (cache.size > 5000) cache.delete(cache.keys().next().value);
  return estado;
}

function invalidar(usuarioId) {
  if (usuarioId == null) cache.clear();
  else cache.delete(usuarioId);
}

// Pone al día req.session.usuario con la base. false = la sesión ya no vale
// (usuario borrado o inactivo, Cliente inactivo o contraseña cambiada).
async function sincronizarSesion(req) {
  const usuario = req.session.usuario;
  // Módulo embebido (embebidoService): sin fila en Usuarios; vale mientras el Cliente
  // siga activo y con su sistema propio configurado.
  if (usuario.embebido) {
    const activo = await require('../services/embebidoService').clienteActivo(usuario.clienteId);
    if (!activo) console.warn(`[auth] Sesión embebida cortada: el Cliente ${usuario.clienteId} ya no está activo o no tiene sistema propio`);
    return activo;
  }
  const estado = await estadoActual(usuario.id);
  if (!estado || !estado.activo || estado.passwordCambiadaEn !== (req.session.passwordMarca ?? null)) {
    console.warn(`[auth] Sesión cortada para ${usuario.email}: ${!estado ? 'usuario borrado' : !estado.activo ? 'usuario o Cliente inactivo' : 'cambió la contraseña'}`);
    return false;
  }
  // Rol, Cliente, email o perfil (y sus permisos) cambiados: la sesión se pone al día.
  const nuevo = usuarios.datosDeSesion(estado);
  const cambio = ['rol', 'clienteId', 'email', 'razonSocial', 'perfilId', 'perfilNombre'].some(k => (nuevo[k] ?? null) !== (usuario[k] ?? null))
    || JSON.stringify(nuevo.permisos ?? null) !== JSON.stringify(usuario.permisos ?? null);
  if (cambio) req.session.usuario = { ...usuario, ...nuevo };
  return true;
}

async function requireAuth(req, res, next) {
  if (!req.session.usuario) return sinSesion(req, res);
  let vale;
  try {
    vale = await sincronizarSesion(req);
  } catch (err) {
    return next(err);
  }
  if (!vale) return req.session.destroy(() => sinSesion(req, res));
  next();
}

// Permisos del perfil para /api/clientes/:clienteId/... (montado con
// router.use('/clientes/:clienteId', ...) después de requireAuth: req.path es lo
// que sigue al id). El admin y los usuarios sin perfil tienen acceso total.
function exigirPermiso(req, res, next) {
  const usuario = req.session.usuario;
  if (!usuario || usuario.rol === 'admin' || usuario.permisos == null) return next();
  const ruta = req.path === '/' ? '' : req.path.replace(/\/+$/, '');
  if (permisos.permitido(usuario.permisos, req.method, ruta)) return next();
  return res.status(403).json({ ok: false, tipo: 'warning', sinPermiso: true, mensaje: 'Tu Perfil No Tiene Permiso Para Esto' });
}

function requireAdmin(req, res, next) {
  if (req.session.usuario.rol !== 'admin') {
    if (esApi(req)) return res.status(403).json({ ok: false, mensaje: 'No Tenés Permiso Para Esto' });
    return res.redirect('/');
  }
  next();
}

// Habilita /clientes/:clienteId/... — un admin puede entrar a cualquier Cliente,
// un usuario de tipo "cliente" solo al suyo.
function resolveClienteAccess(req, res, next) {
  const clienteId = parseInt(req.params.clienteId, 10);
  const { usuario } = req.session;

  if (!clienteId || (usuario.rol !== 'admin' && usuario.clienteId !== clienteId)) {
    if (esApi(req)) return res.status(403).json({ ok: false, mensaje: 'No Tenés Acceso A Este Cliente' });
    return res.redirect('/');
  }

  req.clienteId = clienteId;
  next();
}

module.exports = { sincronizarSesion, requireAuth, requireAdmin, resolveClienteAccess, exigirPermiso, invalidar, estadoActual };
