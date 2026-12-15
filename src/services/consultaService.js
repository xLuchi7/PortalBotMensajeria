const { ejecutar, sql } = require('./db');
const { conNombres, idsPorNombre } = require('./chatService');

// Consultas: qué buscan los clientes del negocio y quién preguntó por su pedido.
// El bot guarda una fila por artículo encontrado en cada búsqueda; los procedures
// las juntan, así se cuentan búsquedas y no filas.

const PAGE_SIZE = 30;
const PERIODOS = [7, 30, 90];
const TIPOS = ['articulo', 'noEsta', 'sinStock', 'pedido'];

const diasDe = (dias) => (PERIODOS.includes(dias) ? dias : dias === 0 ? 0 : 30);

// Números del período, lo más buscado y lo que piden y no hay.
async function resumen(clienteId, dias) {
  const d = diasDe(dias);
  const r = await ejecutar('dbo.usp_Portal_ConsultasResumen', {
    clienteId: [sql.Int, clienteId],
    dias: [sql.Int, d || null],
  });
  const [[n = {}] = [], buscado = [], perdidas = []] = r.recordsets;
  return {
    dias: d,
    numeros: {
      busquedas: n.busquedas || 0,
      personas: n.personas || 0,
      noEncontradas: n.noEncontradas || 0,
      sinStock: n.sinStock || 0,
      pedidos: n.pedidos || 0,
      pedidosPersonas: n.pedidosPersonas || 0,
    },
    masBuscado: {
      terminos: buscado[0]?.totalTerminos || 0,
      items: buscado.map(b => ({ texto: b.texto, veces: b.veces, personas: b.personas, ultima: b.ultima, resultado: b.resultado })),
    },
    // Mismo formato que "Lo que te piden y no tenés" del Dashboard.
    perdidas: {
      total: perdidas[0]?.totalVeces || 0,
      productos: perdidas[0]?.totalGrupos || 0,
      items: perdidas.map(p => ({
        motivo: p.motivo, articuloId: p.articuloId, texto: p.texto, veces: p.veces, personas: p.personas,
        ultima: p.ultima, stockActual: p.stockActual,
      })),
    },
  };
}

// Cada búsqueda y cada consulta por un pedido, de la más nueva a la más vieja.
async function actividad(clienteId, { dias, tipo, q, page = 1 } = {}) {
  const r = await ejecutar('dbo.usp_Portal_ConsultasActividad', {
    clienteId: [sql.Int, clienteId],
    dias: [sql.Int, diasDe(dias) || null],
    tipo: [sql.NVarChar(20), TIPOS.includes(tipo) ? tipo : null],
    // Como en las bandejas: por texto buscado o nombre, y por número sin espacios ni +.
    q: [sql.NVarChar(60), q ? `%${String(q).replace(/[%_[\]]/g, '')}%` : null],
    qDigitos: [sql.NVarChar(60), q && /\d/.test(q) ? `%${String(q).replace(/\D/g, '')}%` : null],
    userIdsNombre: [sql.NVarChar(sql.MAX), await idsPorNombre(clienteId, q)],
    page: [sql.Int, page],
    pageSize: [sql.Int, PAGE_SIZE],
  });
  const rows = await conNombres(clienteId, r.recordset);
  const total = rows[0]?.total || 0;
  return {
    rows: rows.map(({ total: _t, articulos, ...x }) => ({ ...x, articulos: articulos ? articulos.split('\n') : [] })),
    total,
    page,
    pageSize: PAGE_SIZE,
    totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

module.exports = { resumen, actividad, PERIODOS };
