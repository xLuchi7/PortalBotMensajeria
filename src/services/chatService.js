const { ejecutarBot, sql } = require('./db');
const { numero: formatearNumero } = require('../viewHelpers');
const { sinRango } = require('./rangoFechas');

const PAGE_SIZE = 25;
const MAX_MENSAJES_CHAT = 300;
const VENTANA_MINUTOS = 24 * 60;

// Estado de cada chat, calculado a partir de lo que ya registra el bot (de mayor a
// menor prioridad): un reclamo sin resolver tapa todo lo demás, después si compró
// con el link del bot (LinksCompra comprado/pagado), después si el bot le mandó un
// link de compra, después si buscó Artículos que tenemos (intención de compra), y
// si no, es solo una consulta. Solo cuenta lo que pasó en la conversación en curso:
// a las 3 h del último mensaje el chat vuelve a Solo Consulta (salvo un reclamo
// sin resolver), y el estado elegido a mano dura esa conversación. La clave 'pedido' (= Link Enviado) es la de siempre
// en la base: AguirreSRL la usa como "Pasaje Reservado", no renombrarla.
const ESTADOS = {
  // El bot se pausó solo porque pidieron una persona o insultaron (Bot_Mensajeria, revisionService).
  revision: { label: 'Humano Solicitado', clase: 'badge-revision' },
  reclamo: { label: 'Reclamo Abierto', clase: 'badge-danger' },
  compro: { label: 'Compró', clase: 'badge-success' },
  pedido: { label: 'Link Enviado', clase: 'badge-link' },
  intencion: { label: 'Intención De Compra', clase: 'badge-info' },
  consulta: { label: 'Solo Consulta', clase: 'badge-neutral' },
};

// Estados que una persona puede elegir a mano (Chats.estadoManual). "Humano
// Solicitado" no: depende de Chats.revisionHumana y siempre tapa al resto.
const ESTADOS_MANUALES = ['reclamo', 'compro', 'pedido', 'intencion', 'consulta'];

// La bandeja (una fila por número con su último mensaje y su estado) se arma en
// usp_Portal_ChatsListar; el estado de un solo chat, en usp_Portal_ChatObtener.
// estadoAuto = el calculado; estado = el que se muestra (Humano Solicitado >
// elegido a mano > calculado). Sin fila en Chats = bot activo.

function fechaCorta(local, hoy) {
  // local/hoy vienen como datetime2/date ya pasados a la zona del Cliente, y mssql
  // los arma como Date en UTC: se leen con getUTC* para no correrlos de nuevo.
  const pad = n => String(n).padStart(2, '0');
  const hora = `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`;
  const dias = Math.round(
    (Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate()) -
      Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate())) / 86400000
  );
  if (dias <= 0) return hora;
  if (dias === 1) return 'Ayer';
  if (dias < 7) return ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'][local.getUTCDay()];
  return `${pad(local.getUTCDate())}/${pad(local.getUTCMonth() + 1)}/${String(local.getUTCFullYear()).slice(2)}`;
}

// Período de las bandejas (días locales del Cliente). Si el SQL del 2026-12-15 todavía
// no se corrió, los procedures no lo aceptan: se lista sin filtrar y se avisa una vez.
let avisoRango = false;
async function conRango(proc, params, rango) {
  if (!rango) return ejecutarBot(proc, params);
  try {
    return await ejecutarBot(proc, { ...params, desde: [sql.Date, rango.desde], hasta: [sql.Date, rango.hasta] });
  } catch (err) {
    if (!sinRango(err)) throw err;
    if (!avisoRango) { avisoRango = true; console.warn(`[chats] Falta correr el SQL del 2026-12-15 (${proc} sin @desde/@hasta): sin filtro de fecha.`); }
    return ejecutarBot(proc, params);
  }
}

function filtrosDe({ q, estado, bot }) {
  return {
    // Se busca por nombre (el propio o el de WhatsApp) o por número; para el número
    // se ignoran espacios, guiones y el +, así se puede pegar tal cual se ve.
    q: q ? `%${String(q).replace(/[%_[\]]/g, '')}%` : null,
    qDigitos: q && /\d/.test(q) ? `%${String(q).replace(/\D/g, '')}%` : null,
    estado: ESTADOS[estado] ? estado : null,
    bot: bot === 'pausado' ? 0 : bot === 'activo' ? 1 : null,
  };
}

async function listarChats(clienteId, { page = 1, pageSize = PAGE_SIZE, q, estado, bot, rango } = {}) {
  const f = filtrosDe({ q, estado, bot });
  const resultado = await conRango('dbo.usp_Portal_ChatsListar', {
    clienteId: [sql.Int, clienteId],
    q: [sql.NVarChar(60), f.q],
    qDigitos: [sql.NVarChar(60), f.qDigitos],
    estado: [sql.NVarChar(20), f.estado],
    bot: [sql.Bit, f.bot],
    page: [sql.Int, page],
    pageSize: [sql.Int, pageSize],
  }, rango);
  const rowsResult = { recordset: resultado.recordsets[0] };
  const resumenResult = { recordset: resultado.recordsets[1] };

  const rows = rowsResult.recordset.map(r => ({
    ...r,
    numero: formatearNumero(r.userId),
    nombreVisible: r.nombre || r.nombrePerfil || null,
    fechaCorta: fechaCorta(r.ultimaFechaLocal, r.hoyLocal),
    estadoInfo: ESTADOS[r.estado],
  }));
  const total = rows[0]?.totalFiltrado ?? 0;
  const resumen = resumenResult.recordset[0];

  return {
    rows,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    resumen: {
      total: resumen.total || 0,
      pausados: resumen.pausados || 0,
      revision: resumen.revision || 0,
      reclamo: resumen.reclamo || 0,
      compro: resumen.compro || 0,
      pedido: resumen.pedido || 0,
      intencion: resumen.intencion || 0,
      consulta: resumen.consulta || 0,
    },
    filtros: { q: q || '', estado: f.estado || '', bot: bot === 'pausado' || bot === 'activo' ? bot : '' },
  };
}

// Conversación completa de un número (los últimos MAX_MENSAJES_CHAT), más el estado
// del interruptor. null si ese número nunca le escribió a este Cliente.
async function obtenerChat(clienteId, userId) {
  const r = await ejecutarBot('dbo.usp_Portal_ChatObtener', {
    clienteId: [sql.Int, clienteId],
    userId: [sql.NVarChar(100), userId],
    max: [sql.Int, MAX_MENSAJES_CHAT],
  });
  const [mensajes, chatRows] = r.recordsets;
  const chatResult = { recordset: chatRows };
  const mensajesResult = { recordset: mensajes };

  const chat = chatResult.recordset[0];
  if (!chat) return null;
  return {
    ...chat,
    numero: formatearNumero(chat.userId),
    nombreVisible: chat.nombre || chat.nombrePerfil || null,
    estadoInfo: ESTADOS[chat.estado],
    estadoAutoInfo: ESTADOS[chat.estadoAuto],
    // WhatsApp solo deja mandar texto libre hasta 24 h después del último mensaje del cliente.
    ventanaAbierta: chat.minutosDesdeCliente != null && chat.minutosDesdeCliente < VENTANA_MINUTOS,
    ventanaRestante: chat.minutosDesdeCliente != null ? Math.max(0, VENTANA_MINUTOS - chat.minutosDesdeCliente) : 0,
    mensajes: mensajesResult.recordset,
  };
}

// "Revisar chats y aprender" (herramienta MCP revisar_chats_recientes): los chats con mensajes en
// los últimos `dias`, de a `porPagina` (los más recientes primero), cada uno con sus últimos
// mensajes del período. Para que la IA conectada vea qué respondió mal el bot.
async function chatsParaRevisar(clienteId, { dias = 7, pagina = 1, porPagina = 15, maxMensajes = 40 } = {}) {
  const r = await ejecutarBot('dbo.usp_Portal_ChatsParaRevisar', {
    clienteId: [sql.Int, clienteId],
    dias: [sql.Int, dias],
    pagina: [sql.Int, pagina],
    porPagina: [sql.Int, porPagina],
    maxMensajes: [sql.Int, maxMensajes],
  });
  const [totales, filas, mensajes] = r.recordsets;
  const total = totales?.[0]?.total ?? 0;
  const porChat = new Map();
  for (const m of mensajes || []) {
    if (!porChat.has(m.userId)) porChat.set(m.userId, []);
    porChat.get(m.userId).push({ de: m.role === 'user' ? 'cliente' : m.enviadoPor ? `persona (${m.enviadoPor})` : 'bot', fecha: m.fecha, texto: m.texto });
  }
  return {
    dias,
    pagina,
    totalChats: total,
    totalPaginas: Math.max(1, Math.ceil(total / porPagina)),
    chats: (filas || []).map(c => ({
      userId: c.userId,
      nombre: c.nombre || formatearNumero(c.userId),
      mensajesEnElPeriodo: c.mensajes,
      ultimo: c.ultimo,
      pidioUnaPersona: Boolean(c.pidioPersona),
      motivo: c.motivoPersona || undefined,
      conversacion: porChat.get(c.userId) || [],
    })),
  };
}

// Pausa o reactiva el bot para un número. El bot lo lee en cada mensaje entrante
// (y otra vez antes de mandar la respuesta), así que el cambio corta al instante.
// Al reactivar un chat pausado, el procedure corta el historial que ve Claude
// (Chats.historialDesdeId): arranca de cero desde ahí, para que no relea un
// "quiero hablar con una persona" ya atendido y se vuelva a pausar solo.
// `indefinida`: true = pausa sin vencimiento (nada automático la levanta, ni la
// reactivación por inactividad de AguirreSRL), false = vuelve a la pausa común,
// undefined = no la toca. Reactivar siempre la saca.
// Devuelve false si ese número no tiene mensajes con este Cliente.
async function setBotChat(clienteId, userId, activo, actualizadoPor, indefinida) {
  const r = await ejecutarBot('dbo.usp_Portal_ChatBotSet', {
    clienteId: [sql.Int, clienteId],
    userId: [sql.NVarChar(100), userId],
    activo: [sql.Bit, activo],
    por: [sql.NVarChar(255), actualizadoPor ? String(actualizadoPor).slice(0, 255) : null],
    ...(typeof indefinida === 'boolean' && { indefinida: [sql.Bit, indefinida] }),
  });
  return Boolean(r.recordset[0]?.ok);
}

// Estado elegido a mano (null = volver al automático). false = número sin mensajes
// con este Cliente o estado inválido.
async function setEstadoManual(clienteId, userId, estado, por) {
  if (estado != null && !ESTADOS_MANUALES.includes(estado)) return false;
  const r = await ejecutarBot('dbo.usp_Portal_ChatEstadoManual', {
    clienteId: [sql.Int, clienteId],
    userId: [sql.NVarChar(100), userId],
    estado: [sql.NVarChar(20), estado ?? null],
    por: [sql.NVarChar(255), por ? String(por).slice(0, 255) : null],
  });
  return Boolean(r.recordset[0]?.ok);
}

// Nombre propio para un número (vacío = volver a mostrar el de WhatsApp o el número).
// Si el chat todavía no tiene fila en Chats (chats de antes de que existiera la
// tabla), se crea con el bot activo, que es como ya venía funcionando.
async function setNombreChat(clienteId, userId, nombre) {
  const result = await ejecutarBot('dbo.usp_Portal_ChatNombreSet', {
    clienteId: [sql.Int, clienteId],
    userId: [sql.NVarChar(100), userId],
    nombre: [sql.NVarChar(100), nombre ? String(nombre).trim().slice(0, 100) : null],
  });
  return Boolean(result.recordset[0]?.ok);
}

// Huella barata de la bandeja para el polling de la página de Chats: el id del
// último mensaje (sube con cada mensaje nuevo, de cualquier chat) más cuántos
// chats tienen el bot pausado. Si cambia, la página se vuelve a pedir.
async function huellaBandeja(clienteId) {
  const result = await ejecutarBot('dbo.usp_Portal_ChatsHuella', { clienteId: [sql.Int, clienteId] });
  const r = result.recordset[0] || {};
  // activos (chats con mensajes en las últimas 3 h) cambia cuando un chat pasa a Solo Consulta por tiempo.
  return `${r.ultimoId || 0}-${r.pausados || 0}-${r.revision || 0}-${r.activos ?? ''}-${r.ultimoEvento || 0}`;
}

// "Humano Solicitado" (Reclamos > Humano Solicitado): Pendiente mientras
// Chats.revisionHumana = 1, Atendido cuando alguien lo marca, le responde desde
// el portal o reactiva el bot. El bot sigue pausado al atenderlo: se reactiva aparte.
const ESTADOS_HUMANO = ['pendiente', 'atendido'];

// Devuelve true si cambió (false = no tenía un pedido de persona o ya estaba así).
async function setEstadoHumano(clienteId, userId, estado, por) {
  if (!ESTADOS_HUMANO.includes(estado)) return false;
  const r = await ejecutarBot('dbo.usp_Portal_HumanoSolicitadoEstado', {
    clienteId: [sql.Int, clienteId],
    userId: [sql.NVarChar(100), userId],
    estado: [sql.NVarChar(20), estado],
    por: [sql.NVarChar(255), por ? String(por).slice(0, 255) : null],
  });
  return (r.recordset[0]?.cambiados || 0) > 0;
}

function atenderRevision(clienteId, userId, por) {
  return setEstadoHumano(clienteId, userId, 'atendido', por);
}

// Etiqueta de cada fila en la bandeja de Atención Humana (mismo formato que ESTADOS).
const ESTADOS_HUMANO_INFO = {
  pendiente: { label: 'Pendiente', clase: 'badge-revision' },
  atendido: { label: 'Atendido', clase: 'badge-success' },
};

// Bandeja de Atención Humana: las filas salen con la misma forma que listarChats
// para que el frontend use la misma lista y la misma conversación.
async function listarHumanoSolicitado(clienteId, { page = 1, pageSize = PAGE_SIZE, estado, q, rango } = {}) {
  const f = filtrosDe({ q });
  const r = await conRango('dbo.usp_Portal_HumanoSolicitadoListar', {
    clienteId: [sql.Int, clienteId],
    estado: [sql.NVarChar(20), ESTADOS_HUMANO.includes(estado) ? estado : null],
    q: [sql.NVarChar(60), f.q],
    qDigitos: [sql.NVarChar(60), f.qDigitos],
    page: [sql.Int, page],
    pageSize: [sql.Int, pageSize],
  }, rango);
  const totales = r.recordsets[0][0] || {};
  const rows = r.recordsets[1].map(row => ({
    ...row,
    numero: formatearNumero(row.userId),
    nombreVisible: row.nombre || row.nombrePerfil || null,
    fechaCorta: row.ultimaFechaLocal ? fechaCorta(row.ultimaFechaLocal, row.hoyLocal) : '',
    estadoInfo: ESTADOS_HUMANO_INFO[row.estado],
  }));
  return {
    rows,
    resumen: { total: totales.total || 0, pendiente: totales.pendientes || 0, atendido: totales.atendidos || 0 },
    estados: ESTADOS_HUMANO_INFO,
    page,
    total: rows[0]?.totalFiltrado || 0,
    totalPages: Math.max(1, Math.ceil((rows[0]?.totalFiltrado || 0) / pageSize)),
  };
}

// Bandeja de Reclamos: un chat por número con sus reclamos (Escalamientos). El
// estado del chat es el de su reclamo más atrasado. Misma forma que listarChats.
const ESTADOS_RECLAMO_INFO = {
  pendiente: { label: 'Pendiente', clase: 'badge-danger' },
  en_proceso: { label: 'En Proceso', clase: 'badge-info' },
  resuelto: { label: 'Resuelto', clase: 'badge-success' },
};

async function listarReclamosBandeja(clienteId, { page = 1, pageSize = PAGE_SIZE, estado, q, rango } = {}) {
  const f = filtrosDe({ q });
  const r = await conRango('dbo.usp_Portal_ReclamosBandeja', {
    clienteId: [sql.Int, clienteId],
    estado: [sql.NVarChar(20), ESTADOS_RECLAMO_INFO[estado] ? estado : null],
    q: [sql.NVarChar(60), f.q],
    qDigitos: [sql.NVarChar(60), f.qDigitos],
    page: [sql.Int, page],
    pageSize: [sql.Int, pageSize],
  }, rango);
  const [totalesRows, filas, reclamos] = r.recordsets;
  const t = totalesRows[0] || {};
  const rows = filas.map(row => ({
    ...row,
    numero: formatearNumero(row.userId),
    nombreVisible: row.nombre || row.nombrePerfil || null,
    fechaCorta: row.ultimaFechaLocal ? fechaCorta(row.ultimaFechaLocal, row.hoyLocal) : '',
    estadoInfo: ESTADOS_RECLAMO_INFO[row.estado],
    listaReclamos: reclamos.filter(e => e.userId === row.userId),
  }));
  return {
    rows,
    resumen: { total: t.total || 0, pendiente: t.pendiente || 0, en_proceso: t.en_proceso || 0, resuelto: t.resuelto || 0 },
    estados: ESTADOS_RECLAMO_INFO,
    page,
    total: rows[0]?.totalFiltrado || 0,
    totalPages: Math.max(1, Math.ceil((rows[0]?.totalFiltrado || 0) / pageSize)),
  };
}

// ── No leídos (por usuario del portal) ──────────────────────────────────────
// Cuántos mensajes del cliente llegaron a cada chat desde la última vez que este
// usuario lo abrió. La primera vez que un usuario mira la bandeja de un Cliente
// todo arranca leído (usp_Portal_ChatsNoLeidos guarda ese punto de partida).
async function noLeidos(clienteId, usuarioId, userIds) {
  if (!usuarioId || !userIds.length) return new Map();
  const r = await ejecutarBot('dbo.usp_Portal_ChatsNoLeidos', {
    clienteId: [sql.Int, clienteId],
    usuarioId: [sql.Int, usuarioId],
    userIds: [sql.NVarChar(sql.MAX), JSON.stringify(userIds)],
  });
  return new Map(r.recordset.map(x => [x.userId, x.noLeidos]));
}

// Abrir (o tener abierto) un chat lo marca leído hasta su último mensaje.
async function marcarVisto(clienteId, usuarioId, userId) {
  if (!usuarioId) return;
  await ejecutarBot('dbo.usp_Portal_ChatVistoMarcar', {
    clienteId: [sql.Int, clienteId],
    usuarioId: [sql.Int, usuarioId],
    userId: [sql.NVarChar(100), userId],
  });
}

// ── Adjuntos (fotos, audios, videos, documentos) ────────────────────────────
// Los guarda el bot en MensajeAdjuntos (entrantes y los que se mandan desde acá).
const MAX_ADJUNTO = 16 * 1024 * 1024;

// Qué tipo de mensaje de WhatsApp sale según el archivo. Lo que WhatsApp no
// muestra como foto/video/audio (ej. un .mov o un .webm) va como documento.
function tipoAdjunto(mime) {
  if (['image/jpeg', 'image/png'].includes(mime)) return 'imagen';
  if (['video/mp4', 'video/3gpp'].includes(mime)) return 'video';
  if (['audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr'].includes(mime)) return 'audio';
  return 'documento';
}

async function obtenerAdjunto(clienteId, id) {
  const r = await ejecutarBot('dbo.usp_Portal_MensajeAdjuntoObtener', {
    clienteId: [sql.Int, clienteId],
    id: [sql.BigInt, id],
  });
  return r.recordset[0] || null;
}

// Los chats viven en la base del bot: las pantallas de RyuHub (pedidos, links, envíos,
// facturas…) traen el nombre vacío y lo completan acá por número.
async function nombresChat(clienteId, userIds) {
  const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
  const mapa = new Map();
  if (!ids.length) return mapa;
  const r = await ejecutarBot('dbo.usp_Portal_ChatsNombres', {
    clienteId: [sql.Int, clienteId], userIds: [sql.NVarChar(sql.MAX), JSON.stringify(ids)],
  });
  for (const f of r.recordset) mapa.set(f.userId, f.nombreChat);
  return mapa;
}

// Completa `campo` (si está vacío) en cada fila con el nombre del chat de `fila.userId`.
async function conNombres(clienteId, filas, campo = 'contactoNombre', campoUser = 'userId') {
  if (!filas?.length) return filas;
  const mapa = await nombresChat(clienteId, filas.map(f => f[campoUser]));
  for (const f of filas) if (f[campoUser] && !f[campo]) f[campo] = mapa.get(String(f[campoUser])) || null;
  return filas;
}

// JSON de números cuyo chat se llama como lo buscado (para los filtros por nombre de RyuHub).
async function idsPorNombre(clienteId, texto) {
  texto = String(texto || '').trim();
  if (!texto) return null;
  const patron = `%${texto.replace(/[[%_]/g, c => `[${c}]`)}%`;
  const r = await ejecutarBot('dbo.usp_Portal_ChatsBuscarNombre', {
    clienteId: [sql.Int, clienteId], q: [sql.NVarChar(120), patron],
  });
  return JSON.stringify(r.recordset.map(f => f.userId));
}

module.exports = { nombresChat, conNombres, idsPorNombre, MAX_ADJUNTO, tipoAdjunto, obtenerAdjunto, ESTADOS, ESTADOS_MANUALES, noLeidos, marcarVisto, listarChats, obtenerChat,setBotChat, setEstadoManual, setNombreChat, atenderRevision, setEstadoHumano, listarHumanoSolicitado, listarReclamosBandeja, huellaBandeja, chatsParaRevisar };
