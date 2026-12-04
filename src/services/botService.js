const config = require('../config');

// Textos para el toast según el error que devuelve Bot_Mensajeria (/portal/enviar).
const ERRORES = {
  fuera_de_ventana: 'Pasaron Más De 24 Hs: WhatsApp No Deja Escribirle Hasta Que Te Vuelva A Escribir',
  sin_numero: 'Todavía No Se Puede Enviar: Falta Que Entre Un Mensaje Nuevo Al Bot',
  chat_inexistente: 'Chat No Encontrado',
  cliente_inexistente: 'Cliente Inactivo',
  whatsapp_error: 'WhatsApp Rechazó El Mensaje, Probá De Nuevo',
  formulario_error: 'WhatsApp Rechazó El Formulario: Revisá Que Esté Publicado',
  no_autorizado: 'El Portal No Está Autorizado Por El Bot (Revisá BOT_API_TOKEN)',
  sin_configurar: 'Falta Configurar PORTAL_API_TOKEN En El Bot',
  formato_invalido: 'WhatsApp No Acepta Ese Formato De Archivo',
  archivo_grande: 'El Archivo Pesa Demasiado Para WhatsApp',
};

function envioHabilitado() {
  return Boolean(config.bot.url && config.bot.apiToken);
}

// POST al bot con timeout. Devuelve { ok } o { ok: false, error, mensaje }
// (error = código del bot, ej. 'fuera_de_ventana'; mensaje = texto del toast).
async function llamar(ruta, body, { silencioso = false, timeout = 15000 } = {}) {
  if (!envioHabilitado()) return { ok: false, error: 'sin_configurar_portal', mensaje: 'Envío De Mensajes Sin Configurar' };

  let resp;
  try {
    resp = await fetch(`${config.bot.url}${ruta}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.bot.apiToken}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
  } catch (err) {
    console.error('[bot] No se pudo contactar al bot:', err.message);
    return { ok: false, error: 'sin_conexion', mensaje: 'No Se Pudo Contactar Al Bot, Probá De Nuevo' };
  }

  const data = await resp.json().catch(() => ({}));
  if (resp.ok && data.ok) return { ok: true, waMessageId: data.waMessageId ?? null };
  if (!silencioso) console.warn(`[bot] ${ruta} respondió ${resp.status}: ${data.error || 'sin detalle'}${data.detalle ? ` (${data.detalle})` : ''}`);
  return { ok: false, error: data.error || 'desconocido', detalle: data.detalle, mensaje: ERRORES[data.error] || 'No Se Pudo Enviar El Mensaje' };
}

function enviarMensaje({ clienteId, userId, texto, enviadoPor }) {
  return llamar('/portal/enviar', { clienteId, userId, texto, enviadoPor });
}

// Foto, video, audio, documento o sticker (endpoint /portal/adjunto del bot): el bot
// lo sube a WhatsApp, lo manda y lo guarda en MensajeAdjuntos. Más tiempo: sube el archivo a Meta.
// tipo: imagen | video | audio | documento | sticker. buffer: el archivo.
function enviarAdjunto({ clienteId, userId, tipo, mime, nombre, buffer, texto, notaVoz, enviadoPor }) {
  return llamar('/portal/adjunto', { clienteId, userId, tipo, mime, nombre, datos: buffer.toString('base64'), texto, notaVoz, enviadoPor }, { timeout: 120000 });
}

// Plantilla aprobada por Meta, para avisos fuera de la ventana de 24 h
// (endpoint /portal/plantilla del bot).
// nuevoChat: también a un número que nunca le escribió al negocio (ej. carrito
// abandonado de Shopify); el bot solo lo acepta con BOT_API_TOKEN.
// campania: envío masivo (el bot no deja una fila de Logs por cada uno y devuelve el waMessageId).
function enviarPlantilla({ clienteId, userId, plantilla, idioma, parametros, texto, enviadoPor, nuevoChat = false, campania = false }) {
  return llamar('/portal/plantilla', { clienteId, userId, plantilla, idioma, parametros, texto, enviadoPor, nuevoChat, campania }, { silencioso: campania });
}

// Formulario de WhatsApp (Flow publicado) con un botón que lo abre; dentro de las 24 h.
function enviarFormulario({ clienteId, userId, flowId, nombre, mensaje, boton, enviadoPor }) {
  return llamar('/portal/formulario', { clienteId, userId, flowId, nombre, mensaje, boton, enviadoPor });
}

// Mail a nombre del negocio (sale de la cuenta de Gmail del bot, endpoint /portal/email).
function enviarEmail({ clienteId, para, asunto, html, texto, remitente, responderA, imagenes }) {
  return llamar('/portal/email', { clienteId, para, asunto, html, texto, remitente, responderA, imagenes });
}

// Prueba un Gmail propio del Cliente (el bot entra y se manda un mail a sí mismo).
// No se guarda nada en el bot. Devuelve { ok } o { ok: false, error: 'email_auth' | ... }.
function probarEmail({ usuario, password, remitente }) {
  return llamar('/portal/email/probar', { usuario, password, remitente });
}

// Avisa al bot que cambió el mail del Cliente (para que no use su cache de 1 minuto).
function olvidarEmail(clienteId) {
  return llamar('/portal/email/olvidar', { clienteId });
}

module.exports = { envioHabilitado, enviarMensaje, enviarAdjunto,enviarPlantilla, enviarFormulario, enviarEmail, probarEmail, olvidarEmail };
