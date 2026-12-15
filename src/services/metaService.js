const config = require('../config');
const { ejecutarBot, sql } = require('./db');
const { descifrar } = require('./cryptoService');

const BASE = `https://graph.facebook.com/${config.meta.apiVersion}`;
const MAX_PAGINAS = 20; // tope de seguridad, no debería haber tantas WABAs compartidas
const TIMEOUT_MS = 15 * 1000;

function normalizeTelefono(telefono) {
  return (telefono || '').replace(/\D/g, '');
}

// Error de la Graph API con el código de Meta (para decidir qué mostrar).
class ErrorMeta extends Error {
  constructor(mensaje, { codigo = null, subcodigo = null, status = null } = {}) {
    super(mensaje);
    this.codigo = codigo;
    this.subcodigo = subcodigo;
    this.status = status;
  }
}

async function graphFetch(url, options = {}, token = config.meta.whatsappToken) {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.error) {
    const e = data?.error || {};
    throw new ErrorMeta(e.error_user_msg || e.message || `Error ${res.status} llamando a la API de Meta`,
      { codigo: e.code ?? null, subcodigo: e.error_subcode ?? null, status: res.status });
  }
  return data;
}

// ── Token de cada WABA ──────────────────────────────────────────────────────
// Los Clientes que conectaron su WhatsApp desde el portal (Embedded Signup) tienen
// su propio token de negocio (WhatsAppConexiones.tokenEnc). Los conectados antes
// por Ryu usan el del Tech Provider (WHATSAPP_ACCESS_TOKEN).
const TOKEN_TTL_MS = 5 * 60 * 1000;
const tokensWaba = new Map(); // wabaId -> { token, hasta }

async function tokenDeWaba(wabaId) {
  const c = tokensWaba.get(wabaId);
  if (c && c.hasta > Date.now()) return c.token;
  let token = config.meta.whatsappToken || null;
  try {
    const r = await ejecutarBot('dbo.usp_Portal_WhatsAppTokenPorWaba', { wabaId: [sql.NVarChar(50), String(wabaId)] });
    const enc = r.recordset[0]?.tokenEnc;
    if (enc) token = descifrar(enc);
  } catch (err) {
    console.error('[meta] No se pudo leer el token de la WABA:', err.message);
  }
  tokensWaba.set(wabaId, { token, hasta: Date.now() + TOKEN_TTL_MS });
  return token;
}

function olvidarToken(wabaId) {
  if (wabaId) tokensWaba.delete(String(wabaId));
  else tokensWaba.clear();
}

// ── Alta vieja: buscar la WABA por teléfono (conectada por fuera) ───────────

// Recorre las WABAs compartidas con el Business del Tech Provider (todas las que
// algún cliente conectó vía Embedded Signup) hasta encontrar una cuyo número de
// WhatsApp coincida con el teléfono del Cliente que se está cargando.
async function buscarWabaIdPorTelefono(telefonoNormalizado) {
  // Los números de cada WABA vienen en la misma respuesta (field expansion): una
  // llamada por página en vez de una por WABA.
  let url = `${BASE}/${config.meta.businessId}/client_whatsapp_business_accounts?fields=id,phone_numbers{display_phone_number}&limit=100`;
  let paginas = 0;

  while (url && paginas < MAX_PAGINAS) {
    paginas++;
    const pagina = await graphFetch(url);
    for (const waba of pagina.data || []) {
      const coincide = (waba.phone_numbers?.data || []).some(n => normalizeTelefono(n.display_phone_number) === telefonoNormalizado);
      if (coincide) return waba.id;
    }
    url = pagina.paging?.next || null;
  }
  return null;
}

// Sin esto, el bot nunca recibe los webhooks de esa WABA aunque el Embedded
// Signup haya terminado "bien" del lado del cliente (ver historial con Luma Uruguay).
async function suscribirWaba(wabaId, token = config.meta.whatsappToken) {
  const data = await graphFetch(`${BASE}/${wabaId}/subscribed_apps`, { method: 'POST' }, token);
  if (!data?.success) throw new Error('Meta no confirmó la suscripción al WABA.');
}

// Busca la WABA de este teléfono entre las compartidas con el Tech Provider y la
// suscribe. Tira un error (sin side effects) si el cliente todavía no completó el
// Embedded Signup con este número — el llamador no debe crear el Cliente en ese caso.
async function suscribirClientePorTelefono(telefono) {
  const telefonoNormalizado = normalizeTelefono(telefono);
  const wabaId = await buscarWabaIdPorTelefono(telefonoNormalizado);
  if (!wabaId) {
    throw new Error(
      'No encontramos ninguna Cuenta de WhatsApp Business con ese teléfono entre las conectadas al Tech Provider. ' +
      'Dejá el teléfono vacío y que el cliente conecte su WhatsApp desde el portal.'
    );
  }
  await suscribirWaba(wabaId);
  return wabaId;
}

// ── Embedded Signup (el cliente conecta su WhatsApp desde el portal) ────────

function signupConfigurado() {
  return Boolean(config.meta.appId && config.meta.appSecret && config.meta.whatsappConfigId);
}

// El `code` que devuelve FB.login (dura 30 s) → token de negocio del Cliente.
async function canjearCodigoSignup(code) {
  const url = `${BASE}/oauth/access_token?client_id=${encodeURIComponent(config.meta.appId)}`
    + `&client_secret=${encodeURIComponent(config.meta.appSecret)}&code=${encodeURIComponent(code)}`;
  const data = await graphFetch(url, {}, null);
  if (!data?.access_token) throw new Error('Meta no devolvió el acceso a tu cuenta de WhatsApp.');
  return data.access_token;
}

async function datosNumero(phoneNumberId, token) {
  return graphFetch(`${BASE}/${phoneNumberId}?fields=display_phone_number,verified_name,quality_rating,status,code_verification_status,platform_type`, {}, token);
}

// Da de alta el número en la Cloud API. El PIN es el de la verificación en dos
// pasos del número (lo elegimos nosotros y lo guardamos cifrado).
async function registrarNumero(phoneNumberId, pin, token) {
  return graphFetch(`${BASE}/${phoneNumberId}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', pin }),
  }, token);
}

// ── Plantillas de WhatsApp ──────────────────────────────────────────────────

const camposPlantilla = 'id,name,status,language,category,components,rejected_reason,quality_score';

function plantillaPublica(t) {
  const comp = tipo => (t.components || []).find(c => c.type === tipo);
  return {
    id: t.id,
    nombre: t.name,
    estado: t.status,
    idioma: t.language,
    categoria: t.category,
    motivo: t.rejected_reason && t.rejected_reason !== 'NONE' ? t.rejected_reason : null,
    calidad: t.quality_score?.score || null,
    formatoEncabezado: comp('HEADER')?.format || null,
    encabezado: comp('HEADER')?.format === 'TEXT' ? comp('HEADER').text : null,
    cuerpo: comp('BODY')?.text || '',
    ejemplos: (comp('BODY')?.example?.body_text?.[0] || []).map(String), // uno por {{n}} (para la vista previa y Duplicar)
    pie: comp('FOOTER')?.text || null,
    botones: (comp('BUTTONS')?.buttons || []).map(b => ({ tipo: b.type, texto: b.text, url: b.url || null, flowId: b.flow_id ? String(b.flow_id) : null })),
  };
}

// Estado de una plantilla en la WABA del Cliente: null si no existe.
// { nombre, estado: 'APPROVED'|'PENDING'|'REJECTED'|'PAUSED'|'DISABLED'…, idioma, motivo }
async function estadoPlantilla(wabaId, nombre, idioma) {
  const url = `${BASE}/${wabaId}/message_templates?name=${encodeURIComponent(nombre)}&fields=name,status,language,category,rejected_reason&limit=50`;
  const data = await graphFetch(url, {}, await tokenDeWaba(wabaId));
  // name= filtra por "contiene": se queda con la exacta (y con el idioma pedido, si hay varias).
  const iguales = (data.data || []).filter(t => t.name === nombre);
  const t = iguales.find(x => x.language === idioma) || iguales[0];
  if (!t) return null;
  return {
    nombre: t.name,
    estado: t.status,
    idioma: t.language,
    categoria: t.category,
    motivo: t.rejected_reason && t.rejected_reason !== 'NONE' ? t.rejected_reason : null,
  };
}

// Todas las plantillas de la WABA (página de Plantillas).
async function listarPlantillas(wabaId) {
  const token = await tokenDeWaba(wabaId);
  let url = `${BASE}/${wabaId}/message_templates?fields=${camposPlantilla}&limit=100`;
  const lista = [];
  for (let i = 0; url && i < 10; i++) {
    const data = await graphFetch(url, {}, token);
    lista.push(...(data.data || []).map(plantillaPublica));
    url = data.paging?.next || null;
  }
  return lista;
}

// Manda la plantilla a revisión de Meta. cuerpo con {{1}}, {{2}}…; ejemplos = un
// valor de muestra por variable (Meta los exige para aprobarla). Opcionales:
// encabezado (texto, sin variables), pie y botones [{ tipo: 'QUICK_REPLY'|'URL'|'FLOW', texto, url, flowId }].
async function crearPlantilla(wabaId, { nombre, idioma, categoria, cuerpo, ejemplos, encabezado, pie, botones }) {
  const components = [];
  if (encabezado) components.push({ type: 'HEADER', format: 'TEXT', text: encabezado });
  components.push({ type: 'BODY', text: cuerpo, ...(ejemplos?.length ? { example: { body_text: [ejemplos] } } : {}) });
  if (pie) components.push({ type: 'FOOTER', text: pie });
  if (botones?.length) {
    components.push({
      type: 'BUTTONS',
      buttons: botones.map(b => (b.tipo === 'URL' ? { type: 'URL', text: b.texto, url: b.url }
        : b.tipo === 'FLOW' ? { type: 'FLOW', text: b.texto, flow_id: b.flowId, flow_action: 'navigate' }
          : { type: 'QUICK_REPLY', text: b.texto })),
    });
  }
  const data = await graphFetch(`${BASE}/${wabaId}/message_templates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: nombre, language: idioma, category: categoria, components }),
  }, await tokenDeWaba(wabaId));
  return { id: data.id, estado: data.status, categoria: data.category };
}

// Borra la plantilla (todas sus traducciones con ese nombre).
async function borrarPlantilla(wabaId, nombre) {
  await graphFetch(`${BASE}/${wabaId}/message_templates?name=${encodeURIComponent(nombre)}`, { method: 'DELETE' }, await tokenDeWaba(wabaId));
}

// ── Formularios (WhatsApp Flows) ────────────────────────────────────────────
// Ver docs/FUNCIONES.md › Formularios de WhatsApp. Se crean en DRAFT; publicados
// ya no se pueden editar ni borrar (solo dar de baja = deprecate).

function erroresFlow(lista) {
  return (lista || []).map(e => String(e.message || e.error || 'Error en el formulario').slice(0, 300));
}

async function listarFlows(wabaId) {
  const token = await tokenDeWaba(wabaId);
  let url = `${BASE}/${wabaId}/flows?fields=id,name,status,categories,validation_errors&limit=100`;
  const lista = [];
  for (let i = 0; url && i < 10; i++) {
    const data = await graphFetch(url, {}, token);
    lista.push(...(data.data || []).map(f => ({ id: f.id, nombre: f.name, estado: f.status, categorias: f.categories || [], errores: erroresFlow(f.validation_errors) })));
    url = data.paging?.next || null;
  }
  return lista;
}

// Devuelve { id, errores } (errores de validación del JSON: el Flow queda creado en DRAFT igual).
async function crearFlow(wabaId, { nombre, categorias, flowJson }) {
  const data = await graphFetch(`${BASE}/${wabaId}/flows`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: nombre, categories: categorias, flow_json: JSON.stringify(flowJson) }),
  }, await tokenDeWaba(wabaId));
  if (!data?.id) throw new ErrorMeta('Meta no devolvió el formulario creado.');
  return { id: String(data.id), errores: erroresFlow(data.validation_errors) };
}

// Cambia nombre/categorías y el JSON de un Flow en DRAFT. Devuelve { errores }.
async function actualizarFlow(wabaId, flowId, { nombre, categorias, flowJson }) {
  const token = await tokenDeWaba(wabaId);
  await graphFetch(`${BASE}/${flowId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: nombre, categories: categorias }),
  }, token);
  const form = new FormData();
  form.append('file', new Blob([JSON.stringify(flowJson)], { type: 'application/json' }), 'flow.json');
  form.append('name', 'flow.json');
  form.append('asset_type', 'FLOW_JSON');
  const data = await graphFetch(`${BASE}/${flowId}/assets`, { method: 'POST', body: form }, token);
  return { errores: erroresFlow(data?.validation_errors) };
}

async function publicarFlow(wabaId, flowId) {
  await graphFetch(`${BASE}/${flowId}/publish`, { method: 'POST' }, await tokenDeWaba(wabaId));
}

async function darDeBajaFlow(wabaId, flowId) {
  await graphFetch(`${BASE}/${flowId}/deprecate`, { method: 'POST' }, await tokenDeWaba(wabaId));
}

async function borrarFlow(wabaId, flowId) {
  await graphFetch(`${BASE}/${flowId}`, { method: 'DELETE' }, await tokenDeWaba(wabaId));
}

// Link de Meta para ver y probar el formulario en el navegador (dura 30 días).
async function vistaPreviaFlow(wabaId, flowId) {
  const data = await graphFetch(`${BASE}/${flowId}?fields=preview.invalidate(false)`, {}, await tokenDeWaba(wabaId));
  return data?.preview?.preview_url || null;
}

function envioConfigurado() {
  return Boolean(config.meta.whatsappToken || signupConfigurado());
}

// Límite de Meta: a cuántas personas distintas se les puede escribir primero (con
// plantilla) en 24 h. Depende de la calidad y el uso del número; se lee del número
// y se cachea 1 h. Sin dato: 250 (el de un número nuevo).
const LIMITES = { TIER_50: 50, TIER_250: 250, TIER_1K: 1000, TIER_2K: 2000, TIER_10K: 10000, TIER_100K: 100000, TIER_UNLIMITED: Infinity };
const limites = new Map(); // phoneNumberId -> { valor, tier, hasta }
async function limiteDiario(wabaId, phoneNumberId) {
  const c = limites.get(phoneNumberId);
  if (c && c.hasta > Date.now()) return c;
  let tier = null;
  try {
    const data = await graphFetch(`${BASE}/${phoneNumberId}?fields=messaging_limit_tier`, {}, await tokenDeWaba(wabaId));
    tier = data.messaging_limit_tier || null;
  } catch (err) {
    console.warn('[meta] No se pudo leer el límite de mensajes del número:', err.message);
  }
  const r = { valor: LIMITES[tier] ?? 250, tier, hasta: Date.now() + 3600e3 };
  limites.set(phoneNumberId, r);
  return r;
}

module.exports = {
  limiteDiario,
  ErrorMeta,
  suscribirClientePorTelefono,
  suscribirWaba,
  signupConfigurado,
  canjearCodigoSignup,
  datosNumero,
  registrarNumero,
  estadoPlantilla,
  listarPlantillas,
  crearPlantilla,
  borrarPlantilla,
  listarFlows,
  crearFlow,
  actualizarFlow,
  publicarFlow,
  darDeBajaFlow,
  borrarFlow,
  vistaPreviaFlow,
  envioConfigurado,
  tokenDeWaba,
  olvidarToken,
};
