const { ejecutarBot, sql } = require('./db');

// Respuestas rápidas del chat, como las de WhatsApp Business: "/" + atajo pone el mensaje guardado
// en la caja de respuesta. Tabla RespuestasRapidas (BotMensajeria); AguirreSRL usa los mismos procedures.
// Meta no da por API las que el negocio tenía en la app: se cargan a mano o pegándolas (importar).
const TOPE = 300;
const MAX_ATAJO = 25;
const MAX_MENSAJE = 2000;

// "/Hola Chau" → "holachau": sin la barra, sin espacios, en minúscula (WhatsApp tampoco acepta espacios).
function limpiarAtajo(valor) {
  return String(valor ?? '').trim().replace(/^\/+/, '').replace(/\s+/g, '').toLowerCase().slice(0, MAX_ATAJO);
}

async function listar(clienteId) {
  const result = await ejecutarBot('dbo.usp_Portal_RespuestasRapidasListar', { clienteId: [sql.Int, clienteId] });
  return result.recordset;
}

/** @returns {Promise<'ok'|'repetido'|'tope'|'no_existe'>} */
async function guardar(clienteId, { id = null, atajo, mensaje }, usuario) {
  const result = await ejecutarBot('dbo.usp_Portal_RespuestaRapidaGuardar', {
    clienteId: [sql.Int, clienteId],
    id: [sql.Int, id],
    atajo: [sql.NVarChar(MAX_ATAJO), atajo],
    mensaje: [sql.NVarChar(MAX_MENSAJE), mensaje],
    usuario: [sql.NVarChar(255), usuario],
    tope: [sql.Int, TOPE],
  });
  return result.recordset[0]?.resultado ?? 'no_existe';
}

async function borrar(clienteId, id) {
  const result = await ejecutarBot('dbo.usp_Portal_RespuestaRapidaBorrar', {
    clienteId: [sql.Int, clienteId],
    id: [sql.Int, id],
  });
  return (result.recordset[0]?.borrados ?? 0) > 0;
}

/** @returns {Promise<{ agregadas: number, repetidas: number, sinLugar: number }>} */
async function importar(clienteId, lista, usuario) {
  const result = await ejecutarBot('dbo.usp_Portal_RespuestasRapidasImportar', {
    clienteId: [sql.Int, clienteId],
    json: [sql.NVarChar(sql.MAX), JSON.stringify(lista)],
    usuario: [sql.NVarChar(255), usuario],
    tope: [sql.Int, TOPE],
  });
  return result.recordset[0] || { agregadas: 0, repetidas: 0, sinLugar: 0 };
}

module.exports = { listar, guardar, borrar, importar, limpiarAtajo, TOPE, MAX_ATAJO, MAX_MENSAJE };
