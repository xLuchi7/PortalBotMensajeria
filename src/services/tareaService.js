const os = require('os');
const crypto = require('crypto');
const { ejecutar, sql } = require('./db');

// Tareas periódicas coordinadas (carritos, envíos, sync de Shopify, purga de Logs).
// Con una sola instancia no cambia nada; con dos o más (Railway replicas), cada
// vuelta la corre UNA sola: la que toma el "lease" en SQL (tabla TareasLease, ver
// usp_Tarea_Tomar). Mientras la vuelta sigue corriendo se renueva; si la instancia
// se cae, el lease vence solo y la toma otra.
// Ver docs/FUNCIONES.md › Base y salud.

const INSTANCIA = `${process.env.RAILWAY_REPLICA_ID || os.hostname()}:${process.pid}:${crypto.randomBytes(3).toString('hex')}`;
// Cuántos Clientes atiende a la vez cada vuelta (carritos, envíos, órdenes de Shopify).
const PARALELO = parseInt(process.env.TAREAS_PARALELO, 10) > 0 ? parseInt(process.env.TAREAS_PARALELO, 10) : 3;
let sinProcedure = false; // todavía no se corrió el SQL: se corre como antes (una instancia)

async function tomar(nombre, segundos) {
  if (sinProcedure) return true;
  try {
    const r = await ejecutar('dbo.usp_Tarea_Tomar', {
      nombre: [sql.NVarChar(100), nombre],
      instancia: [sql.NVarChar(200), INSTANCIA],
      segundos: [sql.Int, Math.max(10, Math.round(segundos))],
    });
    return Boolean(r.recordset[0]?.tomada);
  } catch (err) {
    if (/Could not find stored procedure/i.test(err.message)) {
      sinProcedure = true;
      return true;
    }
    throw err;
  }
}

// Corre fn si esta instancia se queda con la tarea. segundos = cuánto dura el
// lease (≈ el intervalo de la tarea). Devuelve true si la corrió.
async function conLease(nombre, segundos, fn) {
  let tomada;
  try {
    tomada = await tomar(nombre, segundos);
  } catch (err) {
    console.warn(`[tareas] No se pudo tomar "${nombre}":`, err.message);
    return false;
  }
  if (!tomada) return false;
  // Vuelta larga: se renueva a mitad de camino para que otra instancia no la arranque en paralelo.
  const renovar = setInterval(() => { tomar(nombre, segundos).catch(() => {}); }, Math.max(5000, (segundos * 1000) / 2));
  renovar.unref();
  try {
    await fn();
  } finally {
    clearInterval(renovar);
  }
  return true;
}

// Recorre items de a `limite` a la vez (en vez de uno por uno o todos juntos).
// Un error en un item no corta los demás (fn decide qué loguear).
async function enParalelo(items, limite, fn) {
  const lista = [...items];
  let i = 0;
  const trabajador = async () => {
    while (i < lista.length) {
      const item = lista[i++];
      try { await fn(item); } catch { /* cada fn loguea lo suyo */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limite, lista.length) }, trabajador));
}

module.exports = { conLease, enParalelo, INSTANCIA, PARALELO };
