const config = require('../config');

const BASE = `https://graph.facebook.com/${config.meta.apiVersion}`;
const MAX_PAGINAS = 20; // tope de seguridad, no debería haber tantas WABAs compartidas
const TIMEOUT_MS = 15 * 1000;

function normalizeTelefono(telefono) {
  return (telefono || '').replace(/\D/g, '');
}

async function graphFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { Authorization: `Bearer ${config.meta.whatsappToken}`, ...options.headers },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.error) {
    const msg = data?.error?.message || `Error ${res.status} llamando a la API de Meta`;
    throw new Error(msg);
  }
  return data;
}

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
async function suscribirWaba(wabaId) {
  const data = await graphFetch(`${BASE}/${wabaId}/subscribed_apps`, { method: 'POST' });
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
      'Confirmá que el cliente ya completó el Embedded Signup antes de cargarlo acá.'
    );
  }
  await suscribirWaba(wabaId);
  return wabaId;
}

// ── Plantillas de WhatsApp (ej. la del carrito abandonado) ──────────────────

// Estado de una plantilla en la WABA del Cliente: null si no existe.
// { nombre, estado: 'APPROVED'|'PENDING'|'REJECTED'|'PAUSED'|'DISABLED'…, idioma, motivo }
async function estadoPlantilla(wabaId, nombre, idioma) {
  const url = `${BASE}/${wabaId}/message_templates?name=${encodeURIComponent(nombre)}&fields=name,status,language,category,rejected_reason&limit=50`;
  const data = await graphFetch(url);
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

// Manda la plantilla a revisión de Meta. cuerpo con {{1}}, {{2}}…; ejemplos = un
// valor de muestra por variable (Meta los exige para aprobarla).
async function crearPlantilla(wabaId, { nombre, idioma, categoria, cuerpo, ejemplos }) {
  const data = await graphFetch(`${BASE}/${wabaId}/message_templates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: nombre,
      language: idioma,
      category: categoria,
      components: [{ type: 'BODY', text: cuerpo, example: { body_text: [ejemplos] } }],
    }),
  });
  return { id: data.id, estado: data.status, categoria: data.category };
}

function envioConfigurado() {
  return Boolean(config.meta.whatsappToken);
}

module.exports = { suscribirClientePorTelefono, estadoPlantilla, crearPlantilla, envioConfigurado };
