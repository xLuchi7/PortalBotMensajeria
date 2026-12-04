const { ejecutar, sql } = require('./db');
const config = require('../config');
const { cifrar, descifrar } = require('./cryptoService');

// Credenciales de las apps de Shopify (Client ID / Client secret del Dev
// Dashboard). Se cargan desde Integraciones, no en variables del servidor.
//   clienteId NULL  => app general (distribución pública): sirve para todos.
//   clienteId = X   => app de distribución personalizada, solo para ese Cliente.
// Cada conexión guarda con qué app se creó: el token pertenece a esa app.

const CACHE_MS = 30 * 1000;
let cache = null;

function mapear(f) {
  if (!f) return null;
  let clientSecret = null;
  try {
    clientSecret = descifrar(f.clientSecretEnc);
  } catch {
    // La clave de cifrado cambió: hay que volver a cargar el secret.
  }
  return {
    id: f.id,
    clienteId: f.clienteId,
    clientId: f.clientId,
    clientSecret,
    secretIlegible: !clientSecret,
    appUrl: f.appUrl,
    fechaAlta: f.fechaAlta,
  };
}

async function leerApps() {
  const r = await ejecutar('dbo.usp_Portal_ShopifyAppsListar');
  return r.recordset.map(mapear);
}

async function listarApps() {
  if (cache && Date.now() - cache.t < CACHE_MS) return cache.apps;
  let apps = await leerApps();
  if (await asegurarAppGeneral(apps)) apps = await leerApps();
  cache = { t: Date.now(), apps };
  return apps;
}

// App pública por variables (SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET): queda como
// la app general de la base, así cada conexión guarda su appId como siempre. Se
// revisa una vez por proceso; si cambian las variables, se actualiza al reiniciar.
//
// APAGADO por ahora (APP_PUBLICA_ACTIVA): cada Cliente se conecta con su app
// propia (asistente de admin en Integraciones). Se prende cuando esté aprobada la
// app pública de Shopify Partners; con esto en false, SHOPIFY_CLIENT_ID no se usa.
const APP_PUBLICA_ACTIVA = false;
let generalRevisada = false;
async function asegurarAppGeneral(apps) {
  const { clientId, clientSecret } = config.shopify;
  if (!APP_PUBLICA_ACTIVA || generalRevisada || !clientId || !clientSecret) return false;
  generalRevisada = true;
  const general = apps.find(a => a.clienteId == null);
  if (general && general.clientId === clientId && general.clientSecret === clientSecret) return false;
  const appUrl = config.appUrl || general?.appUrl;
  if (!appUrl) {
    console.warn('[shopify] SHOPIFY_CLIENT_ID está cargado pero falta APP_URL: no se puede armar la app general.');
    return false;
  }
  try {
    await guardarApp({ clienteId: null, clientId, clientSecret, appUrl });
  } catch (err) {
    generalRevisada = false; // se reintenta en la próxima lectura
    console.warn('[shopify] No se pudo guardar la app pública de las variables:', err.message);
    return false;
  }
  console.log('[shopify] App pública de Shopify tomada de las variables del servidor.');
  return true;
}

// Hay app pública configurada por variables: el admin no necesita el asistente.
const appPorVariables = () => APP_PUBLICA_ACTIVA && Boolean(config.shopify.clientId && config.shopify.clientSecret);

async function obtenerApp(id) {
  if (!id) return null;
  return (await listarApps()).find(a => a.id === id) ?? null;
}

// La app con la que se conecta un Cliente nuevo: la suya propia si tiene,
// si no la general.
async function obtenerAppDeCliente(clienteId) {
  const apps = await listarApps();
  return apps.find(a => a.clienteId === clienteId) ?? apps.find(a => a.clienteId == null) ?? null;
}

// Reemplaza la app del alcance (Cliente o general) si ya existe: las tiendas
// conectadas con las credenciales anteriores tendrán que reconectar.
async function guardarApp({ clienteId, clientId, clientSecret, appUrl }) {
  await ejecutar('dbo.usp_Portal_ShopifyAppGuardar', {
    clienteId: [sql.Int, clienteId ?? null],
    clientId: [sql.NVarChar(100), clientId],
    secretEnc: [sql.NVarChar(1000), cifrar(clientSecret)],
    appUrl: [sql.NVarChar(255), appUrl],
  });
  cache = null;
}

// Para validar firmas cuando todavía no sabemos de qué app viene el aviso.
async function secretos() {
  return (await listarApps()).filter(a => a.clientSecret);
}

module.exports = { appPorVariables, listarApps, obtenerApp, obtenerAppDeCliente, guardarApp, secretos };
