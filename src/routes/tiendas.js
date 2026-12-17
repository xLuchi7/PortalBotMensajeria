const express = require('express');
const oauthState = require('../services/oauthStateService');
const tiendas = require('../services/tiendaService');
const tiendanube = require('../services/tiendanubeService');
const mercadoLibre = require('../services/mercadoLibreService');
const tiendasSync = require('../services/tiendasSyncService');
const logs = require('../services/logService');
const instalacion = require('../services/instalacionService');
const { setFlash } = require('../services/flash');

// Tiendanube y Mercado Libre: avisos de las plataformas (sin sesión) y vuelta de
// los OAuth (los navega el navegador: terminan en /integraciones con un toast).
// El inicio ("Conectar") está en routes/api.js.

// Antes de los parsers y la sesión: la firma de Tiendanube va sobre el body crudo.
const webhookRouter = express.Router();
// Los de privacidad (LGPD) llegan a su propia subruta: /store/redact, /customers/redact, /customers/data_request.
webhookRouter.post(['/tiendanube/webhooks', '/tiendanube/webhooks/store/redact', '/tiendanube/webhooks/customers/redact', '/tiendanube/webhooks/customers/data_request'], express.raw({ type: '*/*', limit: '1mb' }), tiendanube.webhookHandler);
webhookRouter.post('/mercadolibre/notificaciones', express.json({ limit: '100kb', type: () => true }), mercadoLibre.notificacionHandler);

const publicRouter = express.Router();

function aIntegraciones(req, res, clienteId) {
  if (req.session.usuario?.rol === 'admin') req.session.clienteActivo = clienteId;
  return res.redirect('/integraciones');
}

// La sesión tiene que ser la misma persona que inició la conexión (el state lo ata).
function validar(req, res, proveedor) {
  const datos = oauthState.leer(proveedor, req.query.state);
  const { usuario } = req.session;
  if (!usuario) { res.redirect('/login'); return null; }
  if (!datos) {
    setFlash(req, 'warning', 'El Link De Conexión Venció, Probá De Nuevo');
    res.redirect('/integraciones');
    return null;
  }
  const puedeVer = usuario.rol === 'admin' || usuario.clienteId === datos.clienteId;
  if (usuario.id !== datos.usuarioId || !puedeVer) { res.redirect('/'); return null; }
  return datos;
}

function despuesDeConectar(clienteId, plataforma) {
  tiendasSync.sincronizar(clienteId, plataforma, { forzarCatalogo: true })
    .catch(err => console.warn(`[tiendas] Primera sync de ${plataforma} (cliente ${clienteId}):`, err.message));
}

// Vuelta de Tiendanube. Dos casos:
// - Con state: "Conectar" desde Integraciones (el state ata Cliente y usuario).
// - Sin state (o vencido) y con code: la instalaron desde el App Store de Tiendanube.
//   Se canjea el code al toque (vence en 5 min) y queda pendiente en la sesión hasta
//   que la persona, logueada, confirme en Integraciones (ver instalacionService).
publicRouter.get('/tiendanube/callback', async (req, res) => {
  const conState = req.query.state ? oauthState.leer('tiendanube', req.query.state) : null;
  if (conState) return conectarDesdePortal(req, res, conState);
  if (req.query.code && tiendanube.disponible()) return instalacionDesdeAppStore(req, res);
  return validar(req, res, 'tiendanube'); // sin code ni state válido: avisa y vuelve
});

async function instalacionDesdeAppStore(req, res) {
  try {
    const acceso = await tiendanube.canjearCodigo(String(req.query.code));
    const { nombre } = await tiendanube.datosTienda(acceso);
    instalacion.guardar(req, { plataforma: 'tiendanube', cuenta: acceso.storeId, nombre, datos: acceso });
    logs.info('tienda_instalada', { usuario: req.session.usuario?.email ?? null, detalle: { plataforma: 'tiendanube', tienda: nombre } });
  } catch (err) {
    console.warn('[tiendanube] Falló la instalación desde el App Store:', err.message);
    setFlash(req, 'warning', 'No Se Pudo Instalar Tiendanube, Probá De Nuevo');
    return res.redirect(req.session.usuario ? '/integraciones' : '/login');
  }
  return irAConfirmar(req, res);
}

// Instalación pendiente: con sesión, a Integraciones (ahí está el botón para
// confirmar); sin sesión, al login (después el portal arranca en Integraciones).
function irAConfirmar(req, res) {
  const { usuario } = req.session;
  if (!usuario) {
    setFlash(req, 'warning', 'Ingresá Para Terminar De Conectar Tu Tienda');
    return res.redirect('/login');
  }
  if (usuario.rol === 'admin' && !req.session.clienteActivo) {
    setFlash(req, 'warning', 'Elegí El Cliente Y Terminá La Conexión Desde Integraciones');
    return res.redirect('/admin/clientes');
  }
  return res.redirect('/integraciones');
}

async function conectarDesdePortal(req, res, datos) {
  const { usuario } = req.session;
  if (!usuario) return res.redirect('/login');
  const puedeVer = usuario.rol === 'admin' || usuario.clienteId === datos.clienteId;
  if (usuario.id !== datos.usuarioId || !puedeVer) return res.redirect('/');
  const { clienteId } = datos;
  if (!req.query.code) {
    setFlash(req, 'warning', 'No Se Conectó Tiendanube');
    return aIntegraciones(req, res, clienteId);
  }
  try {
    const r = await tiendanube.conectar(clienteId, String(req.query.code));
    logs.info('tienda_conectada', { clienteId, usuario: req.session.usuario.email, detalle: { plataforma: 'tiendanube', tienda: r.nombre } });
    despuesDeConectar(clienteId, 'tiendanube');
    // Si quedó una instalación pendiente desde la tienda, ya no hace falta confirmarla.
    if (instalacion.leer(req)?.plataforma === 'tiendanube') instalacion.descartar(req);
    setFlash(req, r.fallas.length ? 'warning' : 'success', r.fallas.length ? 'Tiendanube Conectado, Pero Faltan Algunos Avisos Automáticos' : 'Tiendanube Conectado');
  } catch (err) {
    console.warn(`[tiendanube] Falló la conexión (cliente ${clienteId}):`, err.message);
    setFlash(req, 'warning', err instanceof tiendas.CuentaDeOtroCliente ? err.message : 'No Se Pudo Conectar Con Tiendanube, Probá De Nuevo');
  }
  return aIntegraciones(req, res, clienteId);
}

publicRouter.get('/mercadolibre/callback', async (req, res) => {
  const datos = validar(req, res, 'mercadolibre');
  if (!datos) return;
  const { clienteId } = datos;
  if (req.query.error || !req.query.code) {
    setFlash(req, 'warning', 'No Se Conectó Mercado Libre');
    return aIntegraciones(req, res, clienteId);
  }
  try {
    const r = await mercadoLibre.conectar(clienteId, { code: String(req.query.code), redirectUri: `${oauthState.baseUrl(req)}/mercadolibre/callback` });
    logs.info('tienda_conectada', { clienteId, usuario: req.session.usuario.email, detalle: { plataforma: 'mercadolibre', cuenta: r.nombre } });
    despuesDeConectar(clienteId, 'mercadolibre');
    setFlash(req, r.sinRefresh ? 'warning' : 'success', r.sinRefresh ? 'Conectado, Pero La App No Pide Acceso Sin Conexión: Se Desconecta En 6 Horas' : 'Mercado Libre Conectado');
  } catch (err) {
    console.warn(`[mercadolibre] Falló la conexión (cliente ${clienteId}):`, err.message);
    setFlash(req, 'warning', err instanceof tiendas.CuentaDeOtroCliente ? err.message : 'No Se Pudo Conectar Con Mercado Libre, Probá De Nuevo');
  }
  return aIntegraciones(req, res, clienteId);
});

module.exports = { webhookRouter, publicRouter, irAConfirmar };
