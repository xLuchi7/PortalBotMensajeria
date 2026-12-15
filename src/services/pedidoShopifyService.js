const { sql } = require('./db');
const { rangoDe, ejecutarConRango } = require('./rangoFechas');
const { conNombres } = require('./chatService');

// Pedidos Shopify: histórico de solo lectura de las órdenes de la tienda. Sale de
// ShopifyOrdenes, la copia que arma dashboardService (cada 1 h, con cada webhook
// orders/* y al abrir el Dashboard). Las que vinieron de un link de compra del
// bot traen el contacto de WhatsApp.

const PAGE_SIZE = 25;
const PERIODOS = [7, 30, 90, 365];
const ESTADOS = ['pagado', 'pendiente', 'cancelado', 'bot'];

const horaArgentinaAUtc = d => (d ? new Date(new Date(d).getTime() + 3 * 3600 * 1000).toISOString() : null);

// `desde`/`hasta` (AAAA-MM-DD): rango del reporte de Ventas; manda sobre `dias`.
async function listar(clienteId, { page = 1, dias = null, estado = null, buscar = null, desde = null, hasta = null, pageSize = PAGE_SIZE } = {}) {
  const n = parseInt(dias, 10);
  const rango = rangoDe(desde, hasta);
  const r = await ejecutarConRango('dbo.usp_Portal_PedidosShopifyListar', {
    clienteId: [sql.Int, clienteId],
    page: [sql.Int, page],
    pageSize: [sql.Int, pageSize],
    dias: [sql.Int, !rango && PERIODOS.includes(n) ? n : null],
    estado: [sql.VarChar(20), ESTADOS.includes(estado) ? estado : null],
    buscar: [sql.NVarChar(100), buscar ? String(buscar).trim().slice(0, 100) : null],
  }, rango);
  const [resumenRows, filas, syncRows] = r.recordsets;
  const resumen = resumenRows[0];
  const sync = syncRows[0] || null;
  const rows = filas.map((f) => {
    let items = [];
    try { items = f.items ? JSON.parse(f.items) : []; } catch { /* sin detalle */ }
    return { ...f, total: Number(f.total), reembolsado: Number(f.reembolsado), items };
  });
  await conNombres(clienteId, rows);
  return {
    resumen: { ...resumen, facturado: Number(resumen.facturado), facturadoBot: Number(resumen.facturadoBot) },
    rows,
    page,
    pageSize,
    total: resumen.filtrados,
    totalPages: Math.max(1, Math.ceil(resumen.filtrados / pageSize)),
    sync: sync ? {
      ultimaSync: horaArgentinaAUtc(sync.ultimaSync),
      error: sync.ultimoError || null,
      primeraFecha: sync.primeraFecha ? new Date(sync.primeraFecha).toISOString().slice(0, 10) : null,
    } : null,
  };
}

module.exports = { listar };
