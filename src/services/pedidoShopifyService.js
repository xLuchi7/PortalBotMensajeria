const { ejecutar, sql } = require('./db');

// Pedidos Shopify: histórico de solo lectura de las órdenes de la tienda. Sale de
// ShopifyOrdenes, la copia que arma dashboardService (cada 1 h, con cada webhook
// orders/* y al abrir el Dashboard). Las que vinieron de un link de compra del
// bot traen el contacto de WhatsApp.

const PAGE_SIZE = 25;
const PERIODOS = [7, 30, 90, 365];
const ESTADOS = ['pagado', 'pendiente', 'cancelado', 'bot'];

const horaArgentinaAUtc = d => (d ? new Date(new Date(d).getTime() + 3 * 3600 * 1000).toISOString() : null);

async function listar(clienteId, { page = 1, dias = null, estado = null, buscar = null } = {}) {
  const n = parseInt(dias, 10);
  const r = await ejecutar('dbo.usp_Portal_PedidosShopifyListar', {
    clienteId: [sql.Int, clienteId],
    page: [sql.Int, page],
    pageSize: [sql.Int, PAGE_SIZE],
    dias: [sql.Int, PERIODOS.includes(n) ? n : null],
    estado: [sql.VarChar(20), ESTADOS.includes(estado) ? estado : null],
    buscar: [sql.NVarChar(100), buscar ? String(buscar).trim().slice(0, 100) : null],
  });
  const [resumenRows, filas, syncRows] = r.recordsets;
  const resumen = resumenRows[0];
  const sync = syncRows[0] || null;
  const rows = filas.map((f) => {
    let items = [];
    try { items = f.items ? JSON.parse(f.items) : []; } catch { /* sin detalle */ }
    return { ...f, total: Number(f.total), reembolsado: Number(f.reembolsado), items };
  });
  return {
    resumen: { ...resumen, facturado: Number(resumen.facturado), facturadoBot: Number(resumen.facturadoBot) },
    rows,
    page,
    pageSize: PAGE_SIZE,
    total: resumen.filtrados,
    totalPages: Math.max(1, Math.ceil(resumen.filtrados / PAGE_SIZE)),
    sync: sync ? {
      ultimaSync: horaArgentinaAUtc(sync.ultimaSync),
      error: sync.ultimoError || null,
      primeraFecha: sync.primeraFecha ? new Date(sync.primeraFecha).toISOString().slice(0, 10) : null,
    } : null,
  };
}

module.exports = { listar };
