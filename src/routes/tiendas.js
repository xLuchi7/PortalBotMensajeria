const express = require('express');
const oauthState = require('../services/oauthStateService');
const tiendas = require('../services/tiendaService');
const tiendanube = require('../services/tiendanubeService');
const mercadoLibre = require('../services/mercadoLibreService');
const tiendasSync = require('../services/tiendasSyncService');
const logs = require('../services/logService');
const { setFlash } = require('../services/flash');

// Tiendanube y Mercado Libre: avisos de las plataformas (sin sesión) y vuelta de
// los OAuth (los navega el navegador: terminan en /integraciones con un toast).
// El inicio ("Conectar") está en routes/api.js.

// Antes de los parsers y la sesión: la firma de Tiendanube va sobre el body crudo.
const webhookRouter = express.Router();
webhookRouter.post('/tiendanube/webhooks', express.raw({ type: '*/*', limit: '1mb' }), tiendanube.webhookHandler);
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

publicRouter.get('/tiendanube/callback', async (req, res) => {
  const datos = validar(req, res, 'tiendanube');
  if (!datos) return;
  const { clienteId } = datos;
  if (!req.query.code) {
    setFlash(req, 'warning', 'No Se Conectó Tiendanube');
    return aIntegraciones(req, res, clienteId);
  }
  try {
    const r = await tiendanube.conectar(clienteId, String(req.query.code));
    logs.info('tienda_conectada', { clienteId, usuario: req.session.usuario.email, detalle: { plataforma: 'tiendanube', tienda: r.nombre } });
    despuesDeConectar(clienteId, 'tiendanube');
    setFlash(req, r.fallas.length ? 'warning' : 'success', r.fallas.length ? 'Tiendanube Conectado, Pero Faltan Algunos Avisos Automáticos' : 'Tiendanube Conectado');
  } catch (err) {
    console.warn(`[tiendanube] Falló la conexión (cliente ${clienteId}):`, err.message);
    setFlash(req, 'warning', err instanceof tiendas.CuentaDeOtroCliente ? err.message : 'No Se Pudo Conectar Con Tiendanube, Probá De Nuevo');
  }
  return aIntegraciones(req, res, clienteId);
});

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

module.exports = { webhookRouter, publicRouter };
