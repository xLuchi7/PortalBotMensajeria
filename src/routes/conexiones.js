const express = require('express');
const metaAds = require('../services/metaAdsService');
const mercadoPago = require('../services/mercadoPagoService');
const dashboard = require('../services/dashboardService');
const saldo = require('../services/saldoService');
const oauthState = require('../services/oauthStateService');
const { cifrar } = require('../services/cryptoService');
const { setFlash } = require('../services/flash');

// Vuelta de los OAuth del Dashboard (Meta Ads y Mercado Pago). Las navega el
// navegador: terminan en un redirect al Dashboard con un toast en la sesión
// (lo lee /api/sesion). El inicio está en routes/api.js (.../oauth).

const router = express.Router();

// Las URLs del panel no llevan el Cliente (/dashboard): si vuelve un admin, ese
// Cliente queda elegido en su sesión.
function alDashboard(res, clienteId, extra = '', volver = '/dashboard') {
  const { session } = res.req;
  if (session.usuario?.rol === 'admin') session.clienteActivo = clienteId;
  return res.redirect(`${volver}${extra}`);
}

// La sesión tiene que ser la misma persona que inició la conexión (el state lo ata).
function validar(req, res, proveedor) {
  const datos = oauthState.leer(proveedor, req.query.state);
  const { usuario } = req.session;
  if (!datos) {
    if (usuario) {
      setFlash(req, 'warning', 'El Link De Conexión Venció, Probá De Nuevo');
      res.redirect('/');
    } else {
      res.redirect('/login');
    }
    return null;
  }
  if (!usuario) { res.redirect('/login'); return null; }
  const puedeVer = usuario.rol === 'admin' || usuario.clienteId === datos.clienteId;
  if (usuario.id !== datos.usuarioId || !puedeVer) { res.redirect('/'); return null; }
  return datos;
}

router.get('/meta/callback', async (req, res) => {
  const datos = validar(req, res, 'meta');
  if (!datos) return;
  const { clienteId, volver } = datos;
  // Vuelve a la pantalla desde donde se tocó "Conectar" (Dashboard, Meta Ads o Integraciones).
  const volverA = (extra = '') => alDashboard(res, clienteId, extra, volver);
  if (req.query.error || !req.query.code) {
    setFlash(req, 'warning', 'No Se Conectó Meta Ads');
    return volverA();
  }
  let paso = 'canje del código';
  let tokenRecibido = null;
  try {
    const { token, expiraSeg } = await metaAds.canjearCodigo({ code: String(req.query.code), redirectUri: `${oauthState.baseUrl(req)}/meta/callback` });
    tokenRecibido = token;
    paso = 'leer cuentas (me/adaccounts)';
    const cuentas = await metaAds.cuentasDe(token);
    if (!cuentas.length) {
      setFlash(req, 'warning', 'Tu Usuario De Facebook No Tiene Cuentas Publicitarias');
      return volverA();
    }
    if (cuentas.length === 1) {
      paso = `guardar la cuenta act_${cuentas[0].id}`;
      const info = await metaAds.conectar(clienteId, { adAccountId: cuentas[0].id, token, expiraSeg });
      dashboard.sincronizarMeta(clienteId, new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10), { forzar: true })
        .catch(err => console.warn(`[dashboard] Primera sync de Meta Ads (cliente ${clienteId}):`, err.message));
      setFlash(req, info.activa ? 'success' : 'warning', info.activa ? 'Meta Ads Conectado' : 'Conectado, Pero La Cuenta Publicitaria No Está Activa');
      return volverA();
    }
    // Varias cuentas: la pantalla de vuelta abre el selector (el token queda cifrado en la sesión).
    req.session.metaPendiente = { clienteId, tokenEnc: cifrar(token), expiraSeg, cuentas, t: Date.now() };
    return volverA('?meta=elegir');
  } catch (err) {
    console.warn(`[meta-ads] Falló la conexión por OAuth (cliente ${clienteId}) en ${paso}:`, err.message,
      err.codigo ? `| Meta (#${err.codigo}): ${err.original}` : '');
    if (tokenRecibido) console.warn(`[meta-ads] Token recibido (cliente ${clienteId}):`, await metaAds.describirToken(tokenRecibido));
    setFlash(req, 'warning', 'No Se Pudo Conectar Con Meta, Probá De Nuevo');
    return volverA();
  }
});

router.get('/mercadopago/callback', async (req, res) => {
  const datos = validar(req, res, 'mp');
  if (!datos) return;
  const { clienteId } = datos;
  if (req.query.error || !req.query.code) {
    setFlash(req, 'warning', 'No Se Conectó Mercado Pago');
    return alDashboard(res, clienteId);
  }
  try {
    await mercadoPago.canjearCodigo(clienteId, { code: String(req.query.code), redirectUri: `${oauthState.baseUrl(req)}/mercadopago/callback` });
    dashboard.sincronizarMp(clienteId)
      .catch(err => console.warn(`[dashboard] Primera sync de Mercado Pago (cliente ${clienteId}):`, err.message));
    setFlash(req, 'success', 'Mercado Pago Conectado');
  } catch (err) {
    console.warn(`[mercadopago] Falló la conexión por OAuth (cliente ${clienteId}):`, err.message);
    setFlash(req, 'warning', 'No Se Pudo Conectar Con Mercado Pago, Probá De Nuevo');
  }
  return alDashboard(res, clienteId);
});

// Webhook de Mercado Pago para las recargas de Saldo de IA (cuenta de Ryu). No se
// confía en lo que llega: con el id del pago se lo pide a Mercado Pago con nuestro
// token y se acredita solo si está aprobado y apunta a una recarga (saldoService).
// Se responde 200 siempre, si no Mercado Pago reintenta por días.
router.post('/mercadopago/saldo/webhook', async (req, res) => {
  res.sendStatus(200);
  const tipo = req.body?.type || req.query.type || req.query.topic;
  const pagoId = req.body?.data?.id || req.query['data.id'] || req.query.id;
  if (tipo !== 'payment' || !pagoId) return;
  try {
    const r = await saldo.procesarPago(String(pagoId));
    if (r?.estado === 'acreditada') saldo.avisarAcreditada(r);
  } catch (err) {
    console.warn(`[saldo] Webhook de Mercado Pago (pago ${pagoId}):`, err.message);
  }
});

module.exports = router;
