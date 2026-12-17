const { ejecutarBot, sql } = require('./db');

// Configuración WSP (pantalla /configuracion-wsp): menú de bienvenida y mensaje de derivación del Cliente.
// Viven en BotMensajeria (Clientes.menuBienvenida JSON y Clientes.mensajeDerivacion): los lee el bot
// (Bot_Mensajeria menuService / pasajesService). Escritura con los mismos procedures que usa AguirreSRL.
// Ver docs/FUNCIONES.md › Configuración WSP.

// Mismas acciones que entiende el bot (menuService.ACCIONES). Para un e-commerce no se ofrecen
// compra / mi_pasaje / confirmar_fecha (son del perfil pasajes), pero si un menú viejo las tiene se respetan.
const ACCIONES = new Set(['compra', 'mi_pasaje', 'confirmar_fecha', 'humano', 'texto', 'escribir', 'bot']);
const TIPOS_HUMANO = new Set(['pide_persona', 'reclamo', 'accion_equipo']);
const corto = (v, max) => String(v ?? '').trim().slice(0, max);

async function obtener(clienteId) {
  const r = await ejecutarBot('dbo.usp_Portal_ClienteWspConfigObtener', { clienteId: [sql.Int, clienteId] });
  const fila = r.recordset[0] || {};
  let menu = null;
  if (fila.menuBienvenida) {
    try { menu = JSON.parse(fila.menuBienvenida); } catch { menu = null; }
  }
  return { menu: menu && typeof menu === 'object' ? menu : null, mensajeDerivacion: fila.mensajeDerivacion || '' };
}

// Limpia lo que llega del front con los límites de WhatsApp (lista: 10 filas, título 24, descripción 72,
// botón 20, pie 60, cuerpo 1000). Devuelve { menu } o { error } con el texto para el toast.
function validarMenu(m) {
  if (!m || typeof m !== 'object') return { error: 'Menú Inválido' };
  const activo = m.activo === true;
  const ids = new Set();
  const opciones = [];
  for (const o of (Array.isArray(m.opciones) ? m.opciones : []).slice(0, 10)) {
    const id = corto(o?.id, 40).replace(/[^\w-]/g, '');
    const titulo = corto(o?.titulo, 24);
    if (!id || !titulo || ids.has(id)) continue;
    ids.add(id);
    const accion = ACCIONES.has(o.accion) ? o.accion : 'bot';
    const respuesta = corto(o.respuesta, 1000);
    if ((accion === 'texto') && !respuesta) return { error: `Falta La Respuesta De «${titulo}»` };
    opciones.push({
      id,
      titulo,
      descripcion: corto(o.descripcion, 72),
      accion,
      respuesta,
      tipo: TIPOS_HUMANO.has(o.tipo) ? o.tipo : 'pide_persona',
    });
  }
  const texto = corto(m.texto, 1000);
  if (activo && !texto) return { error: 'Falta El Saludo' };
  if (activo && !opciones.length) return { error: 'Agregá Al Menos Una Opción' };
  return { menu: { activo, texto, boton: corto(m.boton, 20) || 'Ver opciones', pie: corto(m.pie, 60), opciones } };
}

async function guardarMenu(clienteId, menu) {
  await ejecutarBot('dbo.usp_Portal_ClienteMenuBienvenidaSet', {
    clienteId: [sql.Int, clienteId],
    menuBienvenida: [sql.NVarChar(sql.MAX), JSON.stringify(menu)],
  });
}

async function guardarDerivacion(clienteId, mensaje) {
  const limpio = corto(mensaje, 1000);
  await ejecutarBot('dbo.usp_Portal_ClienteMensajeDerivacionSet', {
    clienteId: [sql.Int, clienteId],
    mensajeDerivacion: [sql.NVarChar(1000), limpio || null],
  });
}

module.exports = { obtener, validarMenu, guardarMenu, guardarDerivacion };
