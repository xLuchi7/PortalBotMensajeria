const { cifrar, descifrar } = require('./cryptoService');
const shopify = require('./shopifyClient');
const apps = require('./shopifyAppService');
const shopifyOAuth = require('./shopifyOAuthService');
const shopifySync = require('./shopifySyncService');
const tiendanube = require('./tiendanubeService');
const tiendasSync = require('./tiendasSyncService');

// Instalación iniciada desde la tienda de apps (Tiendanube App Store, link de
// instalación de Shopify): la plataforma vuelve con el acceso pero sin saber de
// qué Cliente es. El acceso se canjea al toque (el code vence en minutos) y queda
// cifrado en la sesión de quien instaló; la conexión se completa cuando esa persona
// (ya logueada) confirma en Integraciones con un botón. Nunca se engancha sola:
// un link armado no puede meter la tienda de otro en la cuenta de alguien.

const TTL_MS = {
  shopify: 50 * 60 * 1000, // el token offline de Shopify vence en 1 h (el refresh dura 90 días)
  tiendanube: 24 * 60 * 60 * 1000, // el de Tiendanube no vence
};
const NOMBRES = { shopify: 'Shopify', tiendanube: 'Tiendanube' };

function guardar(req, { plataforma, cuenta, nombre, appId = null, datos }) {
  req.session.instalacion = {
    plataforma, cuenta, nombre: nombre || cuenta, appId, t: Date.now(),
    datosEnc: cifrar(JSON.stringify(datos)),
  };
}

function leer(req) {
  const i = req.session?.instalacion;
  if (!i) return null;
  if (!TTL_MS[i.plataforma] || Date.now() - i.t > TTL_MS[i.plataforma]) {
    delete req.session.instalacion;
    return null;
  }
  return i;
}

// Lo que ve el navegador: nunca el token.
function publica(req) {
  const i = leer(req);
  return i ? { plataforma: i.plataforma, plataformaNombre: NOMBRES[i.plataforma], nombre: i.nombre } : null;
}

function descartar(req) {
  delete req.session.instalacion;
}

class InstalacionError extends Error {}

// Conecta la tienda pendiente al Cliente. Devuelve { plataforma, nombre, fallas, jobId? }.
async function completar(req, clienteId) {
  const i = leer(req);
  if (!i) throw new InstalacionError('La Instalación Venció: Volvé A Abrir La App Desde Tu Tienda');
  let datos;
  try {
    datos = JSON.parse(descifrar(i.datosEnc));
  } catch {
    descartar(req);
    throw new InstalacionError('La Instalación Venció: Volvé A Abrir La App Desde Tu Tienda');
  }

  if (i.plataforma === 'tiendanube') {
    const r = await tiendanube.guardarConexion(clienteId, datos); // CuentaDeOtroCliente si ya es de otro
    descartar(req);
    tiendasSync.sincronizar(clienteId, 'tiendanube', { forzarCatalogo: true })
      .catch(err => console.warn(`[tiendanube] Primera sync (cliente ${clienteId}):`, err.message));
    return { plataforma: i.plataforma, nombre: r.nombre, fallas: r.fallas };
  }

  // Shopify
  const app = await apps.obtenerApp(i.appId);
  if (!app || app.secretIlegible) throw new InstalacionError('La App De Shopify Ya No Está Disponible, Volvé A Instalarla');
  if (app.clienteId != null && app.clienteId !== clienteId) throw new InstalacionError('Esa App De Shopify Es De Otro Cliente');
  const otra = await shopify.obtenerConexionPorShop(i.cuenta);
  if (otra && otra.clienteId !== clienteId) throw new InstalacionError('Esa Tienda Ya Está Conectada A Otro Cliente');
  // Los vencimientos son relativos: se descuenta lo que estuvo esperando en la sesión.
  const pasaron = Math.floor((Date.now() - i.t) / 1000);
  const tokenData = { ...datos };
  if (tokenData.expires_in) tokenData.expires_in = Math.max(60, tokenData.expires_in - pasaron);
  if (tokenData.refresh_token_expires_in) tokenData.refresh_token_expires_in = Math.max(60, tokenData.refresh_token_expires_in - pasaron);

  await shopify.guardarConexion(clienteId, { shopDomain: i.cuenta, tokenData, appId: app.id });
  descartar(req);
  delete req.session.shopifyPendiente;
  await shopifyOAuth.cargarDatosTienda(clienteId);
  const fallas = await shopifyOAuth.registrarWebhooks(clienteId, app);
  const jobId = shopifySync.crearJobSync(clienteId);
  return { plataforma: i.plataforma, nombre: i.nombre, fallas, jobId };
}

module.exports = { guardar, leer, publica, descartar, completar, InstalacionError, NOMBRES };
