const { ejecutarBot, sql } = require('./db');
const meta = require('./metaService');
const whatsapp = require('./whatsappService');
const bot = require('./botService');

// Formularios de WhatsApp (Meta los llama "Flows"): el Cliente arma un formulario
// simple en el portal (campos + textos), acá se convierte al Flow JSON de Meta y se
// crea en su cuenta de WhatsApp. Se manda desde el chat o como botón de una
// plantilla; lo que completa la persona llega al bot (webhook nfm_reply), queda en
// FlowRespuestas y como mensaje en el chat. Ver docs/FUNCIONES.md › Formularios de WhatsApp.

// Versión del Flow JSON (Meta las va dando de baja: se puede subir sin deploy).
const VERSION = process.env.META_FLOW_JSON_VERSION || '6.3';
const PANTALLA = 'FORMULARIO';
const ES_ID = /^\d{5,30}$/;
const MAX_CAMPOS = 15;

const CATEGORIAS = {
  contacto: 'CONTACT_US',
  soporte: 'CUSTOMER_SUPPORT',
  ventas: 'LEAD_GENERATION',
  encuesta: 'SURVEY',
  turnos: 'APPOINTMENT_BOOKING',
  registro: 'SIGN_UP',
  otro: 'OTHER',
};

// Tipos de campo → componente de Meta. etiqueta = largo máximo del label en Meta.
const TIPOS = {
  texto: { etiqueta: 20, componente: 'TextInput', inputType: 'text' },
  email: { etiqueta: 20, componente: 'TextInput', inputType: 'email' },
  telefono: { etiqueta: 20, componente: 'TextInput', inputType: 'phone' },
  numero: { etiqueta: 20, componente: 'TextInput', inputType: 'number' },
  parrafo: { etiqueta: 20, componente: 'TextArea' },
  fecha: { etiqueta: 40, componente: 'DatePicker' },
  lista: { etiqueta: 20, componente: 'Dropdown', opciones: 200 },
  eleccion: { etiqueta: 30, componente: 'RadioButtonsGroup', opciones: 20 },
  varias: { etiqueta: 30, componente: 'CheckboxGroup', opciones: 20 },
};

class ErrorFlow extends Error {}

const texto = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max + 1);

// Valida lo que arma el usuario (mensajes claros antes de ir a Meta). { datos } o { error }.
function validar(body) {
  const nombre = texto(body?.nombre, 60);
  if (!nombre) return { error: 'Ponele Un Nombre Al Formulario' };
  if (nombre.length > 60) return { error: 'El Nombre Puede Tener Hasta 60 Caracteres' };
  const categoria = CATEGORIAS[body?.categoria] ? body.categoria : 'otro';
  const titulo = texto(body?.titulo, 30);
  if (!titulo) return { error: 'Escribí El Título Del Formulario' };
  if (titulo.length > 30) return { error: 'El Título Puede Tener Hasta 30 Caracteres' };
  const intro = String(body?.intro ?? '').trim();
  if (intro.length > 500) return { error: 'La Introducción Puede Tener Hasta 500 Caracteres' };
  const botonEnviar = texto(body?.botonEnviar, 35) || 'Enviar';
  if (botonEnviar.length > 35) return { error: 'El Botón De Enviar Puede Tener Hasta 35 Caracteres' };
  const mensaje = String(body?.mensaje ?? '').trim() || 'Completá este formulario 👇';
  if (mensaje.length > 1024) return { error: 'El Mensaje Puede Tener Hasta 1024 Caracteres' };
  const botonAbrir = texto(body?.botonAbrir, 20) || 'Completar';
  if (botonAbrir.length > 20) return { error: 'El Botón Para Abrirlo Puede Tener Hasta 20 Caracteres' };

  const lista = Array.isArray(body?.campos) ? body.campos : [];
  if (!lista.length) return { error: 'Agregá Al Menos Un Campo' };
  if (lista.length > MAX_CAMPOS) return { error: `El Formulario Puede Tener Hasta ${MAX_CAMPOS} Campos` };
  const campos = [];
  const etiquetas = new Set();
  for (const [i, c] of lista.entries()) {
    const n = i + 1;
    const tipo = TIPOS[c?.tipo] ? c.tipo : null;
    if (!tipo) return { error: `Elegí El Tipo Del Campo ${n}` };
    const etiqueta = texto(c.etiqueta, TIPOS[tipo].etiqueta);
    if (!etiqueta) return { error: `Escribí El Nombre Del Campo ${n}` };
    if (etiqueta.length > TIPOS[tipo].etiqueta) return { error: `El Nombre Del Campo ${n} Puede Tener Hasta ${TIPOS[tipo].etiqueta} Caracteres` };
    if (etiquetas.has(etiqueta.toLowerCase())) return { error: `Hay Dos Campos Que Se Llaman "${etiqueta}"` };
    etiquetas.add(etiqueta.toLowerCase());
    const campo = { tipo, etiqueta, requerido: c.requerido !== false };
    if (TIPOS[tipo].opciones) {
      const opciones = (Array.isArray(c.opciones) ? c.opciones : []).map(o => texto(o, 30)).filter(Boolean);
      if (opciones.length < 2) return { error: `El Campo "${etiqueta}" Necesita Al Menos 2 Opciones` };
      if (opciones.length > TIPOS[tipo].opciones) return { error: `El Campo "${etiqueta}" Puede Tener Hasta ${TIPOS[tipo].opciones} Opciones` };
      if (opciones.some(o => o.length > 30)) return { error: `Cada Opción De "${etiqueta}" Puede Tener Hasta 30 Caracteres` };
      if (new Set(opciones.map(o => o.toLowerCase())).size !== opciones.length) return { error: `Hay Opciones Repetidas En "${etiqueta}"` };
      campo.opciones = opciones;
    }
    campos.push(campo);
  }
  // reclamo: cada respuesta abre un reclamo (lo hace el bot al recibirla).
  return { datos: { nombre, categoria, reclamo: body?.reclamo === true, titulo, intro, botonEnviar, mensaje, botonAbrir, campos } };
}

// Definición del portal → Flow JSON de Meta (una pantalla, sin servidor propio:
// al tocar el botón, WhatsApp manda lo completado en el webhook del bot).
function construirFlowJson(d) {
  const children = [];
  if (d.intro) children.push({ type: 'TextBody', text: d.intro });
  const payload = {};
  d.campos.forEach((c, i) => {
    const name = `campo_${i + 1}`;
    const t = TIPOS[c.tipo];
    const comp = { type: t.componente, name, label: c.etiqueta, required: c.requerido };
    if (t.inputType) comp['input-type'] = t.inputType;
    if (t.opciones) comp['data-source'] = c.opciones.map((titulo, j) => ({ id: `o${j + 1}`, title: titulo }));
    children.push(comp);
    payload[name] = `\${form.${name}}`;
  });
  children.push({ type: 'Footer', label: d.botonEnviar, 'on-click-action': { name: 'complete', payload } });
  return {
    version: VERSION,
    screens: [{ id: PANTALLA, title: d.titulo, terminal: true, success: true, layout: { type: 'SingleColumnLayout', children } }],
  };
}

// Lo que mandó WhatsApp → [{ etiqueta, valor }] con los textos del formulario.
// (Misma lógica en el bot, formularioService.js, para el texto del chat.)
function fechaLegible(v) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v.split('-').reverse().join('/');
  if (/^\d{10,13}$/.test(v)) {
    const d = new Date(Number(v.length === 10 ? `${v}000` : v));
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10).split('-').reverse().join('/');
  }
  return v;
}

function camposRespuesta(definicion, respuesta) {
  const r = respuesta && typeof respuesta === 'object' ? respuesta : {};
  if (!definicion?.campos) {
    return Object.entries(r).filter(([k]) => k !== 'flow_token').map(([k, v]) => ({ etiqueta: k, valor: Array.isArray(v) ? v.join(', ') : String(v ?? '') }));
  }
  const opcion = (c, id) => {
    const m = /^o(\d+)$/.exec(String(id));
    return (m && c.opciones?.[Number(m[1]) - 1]) || String(id);
  };
  const salida = [];
  definicion.campos.forEach((c, i) => {
    const v = r[`campo_${i + 1}`];
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return;
    let valor;
    if (c.tipo === 'varias') valor = (Array.isArray(v) ? v : [v]).map(x => opcion(c, x)).join(', ');
    else if (c.tipo === 'lista' || c.tipo === 'eleccion') valor = opcion(c, v);
    else if (c.tipo === 'fecha') valor = fechaLegible(String(v));
    else valor = String(v);
    salida.push({ etiqueta: c.etiqueta, valor });
  });
  return salida;
}

function parsear(json) {
  try { return JSON.parse(json); } catch { return null; }
}

async function conexion(clienteId) {
  const c = await whatsapp.leer(clienteId);
  if (!c?.wabaId) throw new ErrorFlow('Primero Conectá Tu WhatsApp');
  return c;
}

async function propios(clienteId) {
  const r = await ejecutarBot('dbo.usp_Portal_FlowsListar', { clienteId: [sql.Int, clienteId] });
  return new Map(r.recordset.map(f => [f.flowId, f]));
}

// Formularios de la cuenta de WhatsApp (Meta) + los textos que guardamos de los armados acá.
async function listar(clienteId) {
  const c = await whatsapp.leer(clienteId);
  if (!c?.wabaId) return { conectado: false, formularios: [] };
  const [deMeta, nuestros] = await Promise.all([meta.listarFlows(c.wabaId), propios(clienteId)]);
  const formularios = deMeta.map(f => {
    const p = nuestros.get(f.id);
    return {
      flowId: f.id,
      nombre: f.nombre,
      estado: f.estado,
      errores: f.errores,
      definicion: p ? parsear(p.definicion) : null,
      respuestas: p?.respuestas || 0,
      fechaAlta: p?.fechaAlta || null,
    };
  });
  return { conectado: true, formularios };
}

// El Flow tiene que estar en la cuenta de WhatsApp del Cliente (así no se toca uno ajeno).
async function delCliente(clienteId, flowId) {
  if (!ES_ID.test(String(flowId))) throw new ErrorFlow('Formulario No Encontrado');
  const c = await conexion(clienteId);
  const flow = (await meta.listarFlows(c.wabaId)).find(f => f.id === String(flowId));
  if (!flow) throw new ErrorFlow('Formulario No Encontrado');
  return { wabaId: c.wabaId, flow };
}

async function guardarDefinicion(clienteId, flowId, d, usuario) {
  await ejecutarBot('dbo.usp_Portal_FlowGuardar', {
    clienteId: [sql.Int, clienteId],
    flowId: [sql.NVarChar(50), String(flowId)],
    nombre: [sql.NVarChar(200), d.nombre],
    definicion: [sql.NVarChar(sql.MAX), JSON.stringify(d)],
    usuario: [sql.NVarChar(200), usuario || null],
  });
}

// Crea el Flow en Meta (DRAFT) y, si se pidió y no tiene errores, lo publica.
// Devuelve { flowId, errores, publicado }.
async function crear(clienteId, d, { publicar = false, usuario } = {}) {
  const c = await conexion(clienteId);
  const { id, errores } = await meta.crearFlow(c.wabaId, { nombre: d.nombre, categorias: [CATEGORIAS[d.categoria]], flowJson: construirFlowJson(d) });
  try {
    await guardarDefinicion(clienteId, id, d, usuario);
  } catch (err) {
    // Sin la definición no se pueden leer las respuestas: se deshace en Meta.
    await meta.borrarFlow(c.wabaId, id).catch(e => console.error('[flows] No se pudo borrar el formulario huérfano:', e.message));
    throw err;
  }
  let publicado = false;
  if (publicar && !errores.length) {
    await meta.publicarFlow(c.wabaId, id);
    publicado = true;
  }
  return { flowId: id, errores, publicado };
}

async function actualizar(clienteId, flowId, d, { publicar = false, usuario } = {}) {
  const { wabaId, flow } = await delCliente(clienteId, flowId);
  if (flow.estado !== 'DRAFT') throw new ErrorFlow('Un Formulario Publicado No Se Puede Cambiar: Duplicalo Y Editá La Copia');
  const { errores } = await meta.actualizarFlow(wabaId, flow.id, { nombre: d.nombre, categorias: [CATEGORIAS[d.categoria]], flowJson: construirFlowJson(d) });
  await guardarDefinicion(clienteId, flow.id, d, usuario);
  let publicado = false;
  if (publicar && !errores.length) {
    await meta.publicarFlow(wabaId, flow.id);
    publicado = true;
  }
  return { flowId: flow.id, errores, publicado };
}

async function publicar(clienteId, flowId) {
  const { wabaId, flow } = await delCliente(clienteId, flowId);
  if (flow.estado === 'PUBLISHED') return;
  if (flow.estado !== 'DRAFT') throw new ErrorFlow('Este Formulario Ya No Se Puede Publicar');
  if (flow.errores.length) throw new ErrorFlow('Corregí Los Errores Del Formulario Antes De Publicarlo');
  await meta.publicarFlow(wabaId, flow.id);
}

// Borrador: se borra. Publicado: se da de baja (Meta no deja borrarlo; deja de poder mandarse).
async function quitar(clienteId, flowId) {
  const { wabaId, flow } = await delCliente(clienteId, flowId);
  if (flow.estado === 'DRAFT') {
    await meta.borrarFlow(wabaId, flow.id);
    await ejecutarBot('dbo.usp_Portal_FlowBorrar', { clienteId: [sql.Int, clienteId], flowId: [sql.NVarChar(50), flow.id] });
    return 'borrado';
  }
  if (flow.estado === 'DEPRECATED') return 'dado_de_baja';
  await meta.darDeBajaFlow(wabaId, flow.id);
  return 'dado_de_baja';
}

async function vistaPrevia(clienteId, flowId) {
  const { wabaId, flow } = await delCliente(clienteId, flowId);
  const url = await meta.vistaPreviaFlow(wabaId, flow.id);
  if (!url) throw new ErrorFlow('Meta No Devolvió La Vista Previa');
  return url;
}

async function respuestas(clienteId, { flowId = null, desde = 0, cantidad = 50, soloSinAtender = false } = {}) {
  const r = await ejecutarBot('dbo.usp_Portal_FlowRespuestasListar', {
    clienteId: [sql.Int, clienteId],
    flowId: [sql.NVarChar(50), flowId ? String(flowId) : null],
    desde: [sql.Int, desde],
    cantidad: [sql.Int, cantidad],
    soloSinAtender: [sql.Bit, soloSinAtender],
  });
  const filas = r.recordsets[0].map(f => ({
    id: f.id,
    flowId: f.flowId,
    formulario: f.formulario || 'Formulario',
    userId: f.userId,
    contacto: f.contacto || null,
    fecha: f.fecha,
    atendidaEn: f.atendidaEn || null,
    atendidaPor: f.atendidaPor || null,
    reclamo: f.escalamientoId ? { id: f.escalamientoId, estado: f.reclamoEstado || 'pendiente' } : null,
    campos: camposRespuesta(parsear(f.definicion), parsear(f.respuesta)),
  }));
  const t = r.recordsets[1][0] || {};
  return { filas, total: t.total ?? 0, sinAtender: t.sinAtender ?? 0 };
}

// Marca una respuesta (id) o todas las sin atender (id null, de flowId si viene)
// como atendidas, o una sola de nuevo como sin atender. Devuelve cuántas cambiaron.
async function atender(clienteId, { id = null, flowId = null, atendida = true, usuario = null } = {}) {
  const r = await ejecutarBot('dbo.usp_Portal_FlowRespuestaAtender', {
    clienteId: [sql.Int, clienteId],
    id: [sql.BigInt, id],
    flowId: [sql.NVarChar(50), flowId ? String(flowId) : null],
    atendida: [sql.Bit, atendida],
    usuario: [sql.NVarChar(200), usuario],
  });
  return r.recordset[0]?.cambiadas ?? 0;
}

// Prende o apaga "cada respuesta abre un reclamo". Solo toca la definición que
// guarda el portal (Meta no la conoce), así que sirve también para los publicados.
async function cambiarReclamo(clienteId, flowId, activo, usuario) {
  const r = await ejecutarBot('dbo.usp_Portal_FlowObtener', { clienteId: [sql.Int, clienteId], flowId: [sql.NVarChar(50), String(flowId)] });
  const d = parsear(r.recordset[0]?.definicion);
  if (!d) throw new ErrorFlow('Formulario No Encontrado');
  await guardarDefinicion(clienteId, flowId, { ...d, reclamo: activo === true }, usuario);
}

// Lo manda el bot (mensaje con botón que abre el formulario; dentro de las 24 h).
async function enviar(clienteId, { userId, flowId, enviadoPor }) {
  const { flow } = await delCliente(clienteId, flowId);
  if (flow.estado !== 'PUBLISHED') throw new ErrorFlow('Publicá El Formulario Antes De Mandarlo');
  const r = await ejecutarBot('dbo.usp_Portal_FlowObtener', { clienteId: [sql.Int, clienteId], flowId: [sql.NVarChar(50), flow.id] });
  const d = parsear(r.recordset[0]?.definicion);
  if (!d) throw new ErrorFlow('Este Formulario Se Armó Fuera De Ryu Hub: No Se Puede Mandar Desde Acá');
  return bot.enviarFormulario({ clienteId, userId, flowId: flow.id, nombre: d.nombre, mensaje: d.mensaje, boton: d.botonAbrir, enviadoPor });
}

// Formularios publicados con definición (para elegir en el chat y en las plantillas).
async function publicados(clienteId) {
  const { conectado, formularios } = await listar(clienteId);
  if (!conectado) return [];
  return formularios.filter(f => f.estado === 'PUBLISHED' && f.definicion).map(f => ({ flowId: f.flowId, nombre: f.nombre }));
}

module.exports = {
  ErrorFlow,
  CATEGORIAS,
  TIPOS,
  validar,
  construirFlowJson,
  camposRespuesta,
  listar,
  crear,
  actualizar,
  publicar,
  quitar,
  vistaPrevia,
  respuestas,
  atender,
  cambiarReclamo,
  enviar,
  publicados,
};
