const express = require('express');
const shopify = require('../services/shopifyClient');
const apps = require('../services/shopifyAppService');
const oauth = require('../services/shopifyOAuthService');
const sync = require('../services/shopifySyncService');
const webhooks = require('../services/shopifyWebhookService');
const instalacion = require('../services/instalacionService');
const { irAConfirmar } = require('./tiendas');
const { setFlash } = require('../services/flash');

// ── Rutas públicas (las llama Shopify, no el usuario logueado) ──────────────
// Las navega el navegador: terminan en un redirect a una página del frontend
// (React) y dejan el toast en la sesión, que el frontend lee de /api/sesion.

const publicRouter = express.Router();

// Webhooks: necesitan el body crudo para validar la firma HMAC, así que se
// montan en index.js antes de cualquier parser y de la sesión.
const webhookRouter = express.Router();
webhookRouter.post('/shopify/webhooks', express.raw({ type: '*/*', limit: '5mb' }), webhooks.handler);

// Las URLs del panel no llevan el Cliente (/integraciones): si vuelve un admin,
// ese Cliente queda elegido en su sesión.
function irAIntegraciones(req, res, clienteId, extra = '') {
  if (req.session.usuario?.rol === 'admin') req.session.clienteActivo = clienteId;
  return res.redirect(`/integraciones${extra}`);
}

// "App URL" de la app en Shopify: es adonde cae el comerciante cuando instala
// desde el link de instalación o abre la app desde su admin de Shopify.
publicRouter.get('/shopify', async (req, res, next) => {
  try {
    const { shop } = req.query;
    if (!oauth.esShopValido(shop)) return res.redirect('/');
    const app = await oauth.appQueFirmo(req.query);
    if (!app) return res.redirect('/');

    const { usuario } = req.session;
    const existente = await shopify.obtenerConexionPorShop(shop);
    if (existente && existente.estado === 'activa') {
      return usuario ? irAIntegraciones(req, res, existente.clienteId) : res.redirect('/login');
    }

    // Se recuerda la tienda: después del login (o desde Integraciones) se
    // completa la conexión sin tener que volver a escribirla.
    req.session.shopifyPendiente = shop;

    if (usuario && usuario.rol !== 'admin' && usuario.clienteId) {
      // Una app personalizada es de un solo Cliente.
      if (app.clienteId != null && app.clienteId !== usuario.clienteId) return res.redirect('/');
      const state = oauth.crearState({ clienteId: usuario.clienteId, usuarioId: usuario.id, shop, appId: app.id });
      return res.redirect(oauth.urlAutorizacion({ app, shop, state }));
    }
    // Instalación desde el link de instalación o el App Store, sin sesión (o admin):
    // Shopify exige pedir el acceso enseguida, antes de cualquier login. El state va
    // sin Cliente y la tienda queda pendiente hasta que la confirmen en Integraciones.
    const state = oauth.crearState({ clienteId: null, usuarioId: null, shop, appId: app.id });
    res.redirect(oauth.urlAutorizacion({ app, shop, state }));
  } catch (err) {
    next(err);
  }
});

publicRouter.get('/shopify/callback', async (req, res) => {
  const { shop, code, state } = req.query;
  const datos = oauth.leerState(state);
  const { usuario } = req.session;
  const app = datos ? await apps.obtenerApp(datos.appId).catch(() => null) : null;

  const firmaOk = Boolean(app) && oauth.verificarHmacQuery(req.query, app.clientSecret);
  if (!app || !oauth.esShopValido(shop) || !code || !firmaOk) {
    // Ruta pública: el shop se loguea escapado y corto (sin saltos de línea ni texto largo en Logs).
    const shopLog = JSON.stringify(String(shop ?? '').slice(0, 100));
    const motivo = !datos ? 'state inválido, vencido o ya usado' : !app ? `no existe la app ${datos.appId}`
      : !oauth.esShopValido(shop) ? 'shop inválido' : !code ? 'falta el code' : 'la firma (HMAC) no coincide con el Client secret guardado';
    console.warn(`[shopify] Callback rechazado (cliente ${datos?.clienteId ?? '-'}, shop ${shopLog}): ${motivo}`);
    if (usuario && datos?.clienteId != null) {
      // Firma mala con todo lo demás bien: el secret guardado no es el de la app que respondió.
      setFlash(req, 'warning', app && code && !firmaOk
        ? 'Shopify Respondió Con Otra Firma: Revisá Que El Client Secret Sea El De Esta App'
        : 'No Se Pudo Verificar La Respuesta De Shopify, Probá De Nuevo');
      return irAIntegraciones(req, res, datos.clienteId);
    }
    return res.status(400).send('Solicitud de Shopify inválida o vencida. Volvé al portal e intentá conectar de nuevo.');
  }

  // Instalación sin Cliente (link de instalación / App Store): se canjea el code y
  // queda pendiente en la sesión hasta que la confirmen en Integraciones.
  if (datos.clienteId == null) {
    try {
      const tokenData = await shopify.canjearCodigo(app, shop, code);
      instalacion.guardar(req, { plataforma: 'shopify', cuenta: shop, nombre: shop.replace(/\.myshopify\.com$/, ''), appId: app.id, datos: tokenData });
      req.session.shopifyPendiente = shop;
    } catch (err) {
      console.error('[shopify] Falló la instalación:', err.message);
      setFlash(req, 'warning', 'No Se Pudo Instalar La App, Probá De Nuevo');
      return res.redirect(usuario ? '/integraciones' : '/login');
    }
    return irAConfirmar(req, res);
  }

  // La sesión tiene que ser la misma persona que inició la conexión: evita
  // que alguien enganche su tienda a la cuenta de otro con un link armado.
  if (!usuario) {
    req.session.shopifyPendiente = shop;
    return res.redirect('/login');
  }
  const puedeVer = usuario.rol === 'admin' || usuario.clienteId === datos.clienteId;
  if (usuario.id !== datos.usuarioId || !puedeVer) return res.redirect('/');

  // El nombre que se ve en admin.shopify.com/store/<nombre> no siempre es el
  // dominio .myshopify.com real (ej. "luma-uruguay" → "abc123-4x.myshopify.com"):
  // Shopify redirige a la tienda verdadera y vuelve con su dominio. Ese `shop`
  // viene firmado por Shopify (HMAC con el secret de la app, verificado arriba)
  // y el state ata la conexión a este usuario y Cliente, así que se usa el real.
  if (datos.shop !== shop) {
    console.log(`[shopify] Se pidió ${datos.shop} y Shopify devolvió ${shop}: se usa el dominio real.`);
  }

  try {
    const otra = await shopify.obtenerConexionPorShop(shop);
    if (otra && otra.clienteId !== datos.clienteId) {
      console.warn(`[shopify] ${shop} ya está conectada al cliente ${otra.clienteId} (se pidió desde el ${datos.clienteId}).`);
      setFlash(req, 'warning', 'Esa Tienda Ya Está Conectada A Otro Cliente');
      return irAIntegraciones(req, res, datos.clienteId);
    }

    const tokenData = await shopify.canjearCodigo(app, shop, code);
    await shopify.guardarConexion(datos.clienteId, { shopDomain: shop, tokenData, appId: app.id });
    delete req.session.shopifyPendiente;

    await oauth.cargarDatosTienda(datos.clienteId);
    const fallas = await oauth.registrarWebhooks(datos.clienteId, app);
    const jobId = sync.crearJobSync(datos.clienteId);

    setFlash(req, fallas.length ? 'warning' : 'success',
      fallas.length ? 'Shopify Conectado, Pero Faltan Algunos Avisos Automáticos' : 'Shopify Conectado');
    irAIntegraciones(req, res, datos.clienteId, `?sync=${jobId}`);
  } catch (err) {
    console.error('[shopify] Falló la conexión:', err.message);
    setFlash(req, 'warning', 'No Se Pudo Conectar Con Shopify, Probá De Nuevo');
    irAIntegraciones(req, res, datos.clienteId);
  }
});

// Las rutas del panel (conectar, desconectar, sincronizar, credenciales) están
// en routes/api.js: las llama el frontend con fetch.

module.exports = { webhookRouter, publicRouter };
