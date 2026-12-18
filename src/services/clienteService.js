const { ejecutar, ejecutarBot, sql } = require('./db');

const PAGE_SIZE = 20;

// Clientes.telefono se guarda solo con dígitos (sin +, espacios ni guiones) —
// es como el bot matchea el número de WhatsApp entrante contra este Cliente.
function normalizePhone(phoneNumber) {
  return (phoneNumber || '').replace(/\D/g, '');
}

async function listarClientes(page = 1) {
  const r = await ejecutarBot('dbo.usp_Portal_ClientesListar', {
    page: [sql.Int, page],
    pageSize: [sql.Int, PAGE_SIZE],
  });
  const { total, activos } = r.recordsets[0][0];
  return {
    rows: r.recordsets[1],
    total,
    page,
    pageSize: PAGE_SIZE,
    totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    activos,
  };
}

async function listarClientesActivos() {
  return (await ejecutarBot('dbo.usp_Portal_ClientesActivos')).recordset;
}

// La fila completa (con contextoNegocio, telefonoAlertas y avisosConfig).
async function leerCliente(id) {
  const r = await ejecutarBot('dbo.usp_Portal_ClienteObtener', { id: [sql.Int, id] });
  return r.recordset[0] ?? null;
}

async function obtenerCliente(id) {
  const c = await leerCliente(id);
  if (!c) return null;
  const { contextoNegocio: _c, telefonoAlertas: _t, avisosConfig: _a, ...datos } = c;
  return datos;
}

// Clientes vive en las dos bases con el mismo id: en la del bot (fuente de verdad: lo que
// lee el bot y las pantallas del núcleo) y en RyuHub (espejo para sus procedures: razón
// social, zona horaria, activo...). Toda escritura va primero al bot y después a RyuHub.
async function escribirEnLasDos(procedure, params) {
  await ejecutarBot(procedure, params);
  await ejecutar(procedure, params);
}

// Un solo procedure para los interruptores y datos sueltos del Cliente.
async function setCampo(id, campo, { bit = null, texto = null } = {}) {
  await escribirEnLasDos('dbo.usp_Portal_ClienteCampoSet', {
    id: [sql.Int, id],
    campo: [sql.VarChar(30), campo],
    bit: [sql.Bit, bit],
    texto: [sql.NVarChar(sql.MAX), texto],
  });
}

// Interruptor general: con botActivo = 0 el bot no le responde a ningún chat de
// este Cliente (Bot_Mensajeria lo lee en cada mensaje entrante, sin caché).
async function setBotGeneral(id, activo) {
  await setCampo(id, 'botActivo', { bit: activo });
}

// Con qué arranca el bot en el chat de un número que escribe por primera vez.
// Bot_Mensajeria lo aplica al crear la fila en Chats: cambiarlo no toca chats existentes.
async function setBotChatsNuevos(id, activo) {
  await setCampo(id, 'botChatsNuevosActivo', { bit: activo });
}

function datosCliente({ razonSocial, cuit, telefono, email, zonaHoraria, wabaId }) {
  return {
    razonSocial: [sql.NVarChar(200), razonSocial],
    cuit: [sql.NVarChar(20), cuit],
    telefono: [sql.NVarChar(20), normalizePhone(telefono) || null], // vacío = NULL: el índice único solo ignora NULL
    email: [sql.NVarChar(200), email || null],
    zonaHoraria: [sql.NVarChar(50), zonaHoraria || 'Argentina Standard Time'],
    wabaId: [sql.NVarChar(50), wabaId || null],
  };
}

// Alta de un Cliente junto con el usuario de su dueño (email = el del negocio,
// sin contraseña: la elige con el link de invitación). Devuelve { clienteId, usuarioId }.
// Con `admin` ({ usuario, nombre, passwordHash }) el usuario administrador entra ya
// con su usuario y contraseña; sin passwordHash, con la invitación.
// El id lo da la base del bot (usp_Portal_ClienteCrear); RyuHub crea su fila con ese mismo id
// junto con el usuario (usp_Portal_ClienteAlta @id).
async function altaCliente(datos, admin = null, limiteUsuarios = 3) {
  const params = datosCliente(datos);
  const creado = await ejecutarBot('dbo.usp_Portal_ClienteCrear', params);
  const id = Object.values(creado.recordset?.[0] || {})[0];
  if (!Number.isInteger(id)) throw new Error('La base del bot no devolvió el id del Cliente nuevo');
  params.id = [sql.Int, id];
  if (admin) {
    Object.assign(params, {
      usuario: [sql.NVarChar(40), admin.usuario || null],
      nombre: [sql.NVarChar(100), admin.nombre || null],
      passwordHash: [sql.NVarChar(200), admin.passwordHash || null],
      limiteUsuarios: [sql.Int, limiteUsuarios],
    });
  }
  const r = await ejecutar('dbo.usp_Portal_ClienteAlta', params);
  return r.recordset[0];
}

async function setLimiteUsuarios(id, limite) {
  await ejecutar('dbo.usp_Portal_ClienteLimiteUsuarios', { clienteId: [sql.Int, id], limite: [sql.Int, limite] });
}

// Qué tiene configurado el negocio (pantalla /bienvenida y tarjeta de Inicio).
async function onboardingEstado(id) {
  // WhatsApp, negocio, aprendizajes y avisos son del núcleo (base del bot); tienda y artículos, de RyuHub.
  const [r, nucleo] = await Promise.all([
    ejecutar('dbo.usp_Portal_OnboardingEstado', { clienteId: [sql.Int, id] }),
    ejecutarBot('dbo.usp_Portal_NucleoResumen', { clienteId: [sql.Int, id] }),
  ]);
  const base = r.recordset[0];
  if (!base) return null;
  const n = nucleo.recordset[0] || {};
  return {
    ...base,
    whatsapp: n.whatsapp ?? base.whatsapp, telefono: n.telefono ?? base.telefono, negocio: n.negocio ?? base.negocio,
    aprendizajes: n.aprendizajes ?? base.aprendizajes, telefonoAlertas: n.telefonoAlertas ?? base.telefonoAlertas, email: n.email ?? base.email,
  };
}

// wabaId: solo si cambió el teléfono (se volvió a buscar y suscribir la WABA).
async function actualizarCliente(id, datos) {
  await escribirEnLasDos('dbo.usp_Portal_ClienteActualizar', { id: [sql.Int, id], ...datosCliente(datos) });
}

// Una zona inválida rompe todos los AT TIME ZONE de ese Cliente (chats, pedidos, inicio...).
async function zonaHorariaValida(zona) {
  const result = await ejecutar('dbo.usp_Portal_ZonaHorariaValida', { zona: [sql.NVarChar(50), zona] });
  return Boolean(result.recordset[0]?.valida);
}

const mismoTelefono = (a, b) => normalizePhone(a) === normalizePhone(b);

// Texto libre que el propio Cliente escribe sobre su negocio (horarios, políticas,
// cómo quiere que hable el bot, etc.) — claudeService.buildSystemPrompt() en
// Bot_Mensajeria lo suma a las instrucciones generales antes de cada respuesta, así
// que el cambio se aplica al toque, sin redeploy.
async function obtenerContexto(id) {
  return (await leerCliente(id))?.contextoNegocio ?? '';
}

async function actualizarContexto(id, contextoNegocio) {
  await setCampo(id, 'contextoNegocio', { texto: contextoNegocio || null });
}

// Modelo de Claude del bot de este negocio (modeloIAService valida que sea uno de la lista).
async function setModeloIA(id, modelo) {
  await setCampo(id, 'modeloIA', { texto: modelo });
}

// Número (solo dígitos) al que Bot_Mensajeria avisa por WhatsApp cuando un chat
// pasa a revisión humana (revisionService.alertar).
async function obtenerTelefonoAlertas(id) {
  return (await leerCliente(id))?.telefonoAlertas ?? null;
}

async function setTelefonoAlertas(id, telefono) {
  await setCampo(id, 'telefonoAlertas', { texto: telefono });
}

// Horario de atención del bot: hasta TOPE_TRAMOS tramos [{ desde, hasta }] ("HH:MM", hora Argentina;
// desde > hasta cruza la medianoche), en Clientes.horarioBotTramos "08:00-13:00,16:00-21:00".
// Sin tramos = responde las 24 hs. Fuera de horario el bot guarda los mensajes y los responde al abrir
// el tramo siguiente (horarioService del bot).
const TOPE_TRAMOS = 5;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const aMin = hm => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

function leerTramos(texto) {
  return String(texto || '').split(',').map(t => t.trim().split('-'))
    .filter(([d, h]) => HORA.test(d || '') && HORA.test(h || '') && d !== h)
    .map(([desde, hasta]) => ({ desde, hasta }));
}

async function obtenerHorarioBot(id) {
  const fila = (await ejecutarBot('dbo.usp_Portal_ClienteHorarioBot', { id: [sql.Int, id] })).recordset[0];
  const desde = fila?.desde ?? null;
  const hasta = fila?.hasta ?? null;
  // Sin la columna nueva (o sin cargar), el horario de un solo tramo de antes.
  const tramos = fila?.tramos ? leerTramos(fila.tramos) : (desde && hasta ? [{ desde, hasta }] : []);
  return { desde, hasta, tramos };
}

// Valida y ordena los tramos que manda el front. { tramos } o { error } (mensaje para el toast).
function validarTramos(lista) {
  if (!Array.isArray(lista) || !lista.length) return { error: 'Agregá Al Menos Un Horario' };
  if (lista.length > TOPE_TRAMOS) return { error: `Hasta ${TOPE_TRAMOS} Horarios` };
  const tramos = lista.map(t => ({ desde: String(t?.desde ?? ''), hasta: String(t?.hasta ?? '') }));
  if (tramos.some(t => !HORA.test(t.desde) || !HORA.test(t.hasta))) return { error: 'Horario Inválido' };
  if (tramos.some(t => t.desde === t.hasta)) return { error: 'La Hora De Inicio Y De Fin No Pueden Ser Iguales' };
  const usado = new Uint8Array(24 * 60);
  for (const t of tramos) {
    for (let m = aMin(t.desde); m !== aMin(t.hasta); m = (m + 1) % usado.length) {
      if (usado[m]) return { error: 'Los Horarios Se Pisan Entre Sí' };
      usado[m] = 1;
    }
  }
  return { tramos: tramos.sort((a, b) => a.desde.localeCompare(b.desde)) };
}

// tramos ya validados; [] = las 24 hs.
async function setHorarioBot(id, tramos) {
  await ejecutarBot('dbo.usp_Portal_ClienteHorarioBotSet', {
    id: [sql.Int, id],
    tramos: [sql.VarChar(60), tramos.length ? tramos.map(t => `${t.desde}-${t.hasta}`).join(',') : null],
  });
}

// Config de los avisos automáticos (JSON crudo: lo valida avisoService).
async function obtenerAvisosConfig(id) {
  return (await leerCliente(id))?.avisosConfig ?? null;
}

async function setAvisosConfig(id, json) {
  await setCampo(id, 'avisosConfig', { texto: json });
}

// No borramos de verdad: desactivar preserva el historial (Mensajes, Pedidos,
// Escalamientos) y ya corta el acceso del bot y del portal, porque ambos
// filtran por Clientes.activo = 1.
async function desactivarCliente(id) {
  await setCampo(id, 'activo', { bit: false });
}

async function activarCliente(id) {
  await setCampo(id, 'activo', { bit: true });
}

module.exports = {
  listarClientes,
  listarClientesActivos,
  obtenerCliente,
  setBotGeneral,
  setBotChatsNuevos,
  altaCliente,
  setLimiteUsuarios,
  onboardingEstado,
  actualizarCliente,
  obtenerContexto,
  actualizarContexto,
  setModeloIA,
  obtenerTelefonoAlertas,
  setTelefonoAlertas,
  obtenerHorarioBot,
  validarTramos,
  setHorarioBot,
  TOPE_TRAMOS,
  obtenerAvisosConfig,
  setAvisosConfig,
  desactivarCliente,
  activarCliente,
  zonaHorariaValida,
  mismoTelefono,
};
