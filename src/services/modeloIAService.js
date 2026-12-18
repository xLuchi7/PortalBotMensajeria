const { ejecutarBot, sql } = require('./db');
const clientes = require('./clienteService');

// Modelo de Claude con el que responde el bot de cada negocio (Clientes.modeloIA, base del bot).
// El bot lo lee antes de cada respuesta (usp_Bot_ClienteModeloIA, caché de 30 s) y solo acepta
// los de esta lista: es la misma que MODELOS_ELEGIBLES de src/config/precios.js del bot. Los
// precios (USD por millón de tokens) son copia de esa tabla: si cambian, cambiarlos en los dos.
const MODELOS = [
  {
    id: 'claude-haiku-5-5', nombre: 'Claude Haiku 5.5', nivel: 'Rápido y económico',
    descripcion: 'Le sobra para atender por WhatsApp: consultas, catálogo, pedidos y links de compra. Es el que responde más rápido.',
    precio: { entrada: 0.10, salida: 0.50, leerCache: 0.01, escribirCache: 0.125 },
  },
  {
    id: 'claude-sonnet-5-5', nombre: 'Claude Sonnet 5.5', nivel: 'Equilibrado',
    descripcion: 'Entiende mejor los casos enredados y redacta con más cuidado. Tarda un poco más en contestar.',
    precio: { entrada: 2, salida: 10, leerCache: 0.10, escribirCache: 2.5 },
  },
  {
    id: 'claude-opus-5-5', nombre: 'Claude Opus 5.5', nivel: 'El más inteligente',
    descripcion: 'Para consultas muy técnicas o ventas complejas. Es el más caro y el más lento.',
    precio: { entrada: 4, salida: 20, leerCache: 0.20, escribirCache: 5 },
  },
];
const POR_DEFECTO = 'claude-haiku-5-5';
const MARGEN_POR_DEFECTO = 20; // SaldoIA.margenPct cuando el negocio no tiene fila
// Con menos respuestas que esto el promedio no dice mucho: se usa el de todos los negocios.
const MINIMO_RESPUESTAS = 20;
// Una respuesta típica del bot (si todavía no hay consumo en ningún lado).
const TIPICA = { entrada: 1500, salida: 300, cacheEscritura: 500, cacheLectura: 8000 };

const valido = id => MODELOS.some(m => m.id === id);

function costoDe(p, t) {
  return (t.entrada * p.entrada + t.salida * p.salida + t.cacheLectura * p.leerCache + t.cacheEscritura * p.escribirCache) / 1e6;
}

/**
 * Modelo del negocio y cuánto sale una respuesta con cada uno: los tokens promedio de sus
 * respuestas de los últimos 30 días (SaldoConsumos) con el precio de cada modelo y el margen
 * del Saldo de IA: lo que se le descuenta. El costo de Anthropic no sale de acá (ni para el admin).
 */
async function obtener(clienteId) {
  let fila = {};
  let promedios = [];
  try {
    const r = await ejecutarBot('dbo.usp_Portal_ClienteModeloIA', { clienteId: [sql.Int, clienteId] });
    fila = r.recordsets[0]?.[0] || {};
    promedios = r.recordsets[1] || [];
  } catch (err) {
    // Sin el SQL nuevo la pantalla muestra el modelo de siempre con la respuesta típica.
    if (!/Could not find stored procedure/i.test(err.message || '')) throw err;
  }
  const negocio = promedios.find(p => p.alcance === 'negocio');
  const todos = promedios.find(p => p.alcance === 'todos');
  const base = negocio?.respuestas >= MINIMO_RESPUESTAS ? negocio : todos?.respuestas >= MINIMO_RESPUESTAS ? todos : null;
  const tokens = base
    ? { entrada: +base.entrada || 0, salida: +base.salida || 0, cacheEscritura: +base.cacheEscritura || 0, cacheLectura: +base.cacheLectura || 0 }
    : TIPICA;
  const margenPct = fila.margenPct == null ? MARGEN_POR_DEFECTO : Number(fila.margenPct);
  return {
    modelo: valido(fila.modeloIA) ? fila.modeloIA : POR_DEFECTO,
    porDefecto: POR_DEFECTO,
    // 'negocio': sus propias respuestas; 'todos': promedio de todos los negocios; 'tipica': sin datos.
    estimadoCon: base === negocio && base ? 'negocio' : base ? 'todos' : 'tipica',
    respuestas: negocio?.respuestas || 0,
    modelos: MODELOS.map(m => {
      const costo = costoDe(m.precio, tokens);
      const cobrado = costo * (1 + margenPct / 100);
      return {
        id: m.id,
        nombre: m.nombre,
        nivel: m.nivel,
        descripcion: m.descripcion,
        porRespuestaUsd: cobrado,
        respuestasPorDolar: cobrado > 0 ? Math.floor(1 / cobrado) : null,
      };
    }),
  };
}

/** @returns {Promise<object|null>} el modelo guardado, o null si no es uno de la lista */
async function guardar(clienteId, id) {
  const modelo = MODELOS.find(m => m.id === id);
  if (!modelo) return null;
  await clientes.setModeloIA(clienteId, modelo.id);
  return modelo;
}

module.exports = { MODELOS, POR_DEFECTO, obtener, guardar };
