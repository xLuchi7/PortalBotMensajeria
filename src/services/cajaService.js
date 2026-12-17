const { ejecutar, sql } = require('./db');
const dolares = require('./dolaresService');
const { leerSeries } = require('./ventasService');
const { previoDe, sumarDias, hoyArgentina, diasEntre } = require('./rangoFechas');

// Caja (/caja, docs/FUNCIONES.md › Caja): el flujo de caja del negocio. Junta lo
// que se carga a mano (CajaMovimientos: gastos, ingresos, pagos de compras de
// mercadería y de gastos mensuales) con lo que el portal ya sabe solo: las ventas
// de las tiendas (usp_Portal_VentasSerie), lo invertido en Meta Ads y las
// comisiones de Mercado Pago (usp_Portal_CajaDatos). Todo se muestra en la moneda
// local (la de la tienda, si no ARS) o en dólares, con la cotización de cada día.

class CajaError extends Error {}
const sinSql = err => /Could not find stored procedure 'dbo\.usp_Portal_Caja|Invalid object name 'dbo\.Caja/i.test(err?.message || '');

// Monedas en que se carga y se ve la caja. La vista arranca en dólares.
const MONEDAS = ['USD', 'ARS', 'UYU'];
// Las categorías (de fábrica + las de cada Cliente) y las formas de pago están en la
// base: CajaCategorias y CajaMediosPago (usp_Portal_CajaCategoriasListar).
const NOMBRE_TIENDA = { shopify: 'Shopify', tiendanube: 'Tiendanube', mercadolibre: 'Mercado Libre' };

const num = v => Number(v) || 0;
const r2 = n => Math.round(n * 100) / 100;
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const PERIODO_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const periodoDe = dia => dia.slice(0, 7);
const periodoValido = p => (PERIODO_RE.test(String(p || '')) ? p : null);

// ── Validación de lo que llega del front ────────────────────────────────────

function txt(v, max, { req = false, campo = 'dato' } = {}) {
  const s = typeof v === 'string' ? v.trim().slice(0, max) : '';
  if (req && !s) throw new CajaError(`Falta ${campo}`);
  return s || null;
}
function monto(v, campo = 'El Monto') {
  const n = Math.round(Number(String(v ?? '').replace(',', '.')) * 100) / 100;
  if (!Number.isFinite(n) || n <= 0 || n > 1e13) throw new CajaError(`Revisá ${campo}`);
  return n;
}
function fecha(v, campo = 'La Fecha', { req = true } = {}) {
  if (!v && !req) return null;
  const s = String(v || '');
  if (!FECHA_RE.test(s) || Number.isNaN(new Date(`${s}T00:00:00Z`).getTime())) throw new CajaError(`Revisá ${campo}`);
  return s;
}
const moneda = v => (MONEDAS.includes(String(v || '').toUpperCase()) ? String(v).toUpperCase() : 'USD');
// Código de CajaMediosPago; el procedure descarta uno que no exista.
const medio = v => (typeof v === 'string' && /^[a-z]{1,30}$/.test(v) ? v : null);
function categoriaId(v) {
  const n = parseInt(v, 10);
  if (!(n > 0)) throw new CajaError('Elegí Una Categoría');
  return n;
}

function limpiarMovimiento(b) {
  const tipo = b?.tipo === 'ingreso' ? 'ingreso' : 'egreso';
  return {
    tipo,
    fecha: fecha(b?.fecha),
    categoriaId: categoriaId(b?.categoriaId),
    descripcion: txt(b?.descripcion, 200),
    monto: monto(b?.monto),
    moneda: moneda(b?.moneda),
    medio: medio(b?.medio),
    notas: txt(b?.notas, 500),
  };
}

function limpiarCompra(b) {
  const items = (Array.isArray(b?.items) ? b.items : []).slice(0, 200).map(i => ({
    nombre: txt(i?.nombre, 120),
    cantidad: Math.max(0, Number(i?.cantidad) || 0),
    costo: Math.max(0, Math.round((Number(i?.costo) || 0) * 100) / 100),
  })).filter(i => i.nombre && i.cantidad > 0);
  const deItems = r2(items.reduce((a, i) => a + i.cantidad * i.costo, 0));
  const total = b?.total != null && b.total !== '' ? monto(b.total, 'El Total') : monto(deItems, 'El Total (Cargá Los Productos O El Total)');
  const pago = b?.pagoMonto != null && b.pagoMonto !== '' ? monto(b.pagoMonto, 'Lo Pagado') : null;
  if (pago && pago > total) throw new CajaError('Lo Pagado No Puede Superar El Total');
  return {
    fecha: fecha(b?.fecha),
    proveedor: txt(b?.proveedor, 120, { req: true, campo: 'El Proveedor' }),
    comprobante: txt(b?.comprobante, 60),
    items: items.length ? JSON.stringify(items) : null,
    total,
    moneda: moneda(b?.moneda),
    vencimiento: fecha(b?.vencimiento, 'El Vencimiento', { req: false }),
    notas: txt(b?.notas, 500),
    pagoMonto: pago,
    pagoMedio: medio(b?.pagoMedio),
  };
}

// Uno nuevo arranca en el mes actual o en uno futuro, nunca en uno pasado. Sin categoría:
// la de fábrica "Gastos mensuales" (la pone guardarMensual).
function limpiarMensual(b, { nuevo = false } = {}) {
  const dia = b?.diaVencimiento == null || b.diaVencimiento === '' ? null : parseInt(b.diaVencimiento, 10);
  if (dia != null && !(dia >= 1 && dia <= 31)) throw new CajaError('El Día De Vencimiento Va Del 1 Al 31');
  const actual = periodoDe(hoyArgentina());
  const pedido = periodoValido(b?.desdePeriodo) || actual;
  const desde = nuevo && pedido < actual ? actual : pedido;
  return {
    nombre: txt(b?.nombre, 100, { req: true, campo: 'El Nombre' }),
    categoriaId: b?.categoriaId ? categoriaId(b.categoriaId) : null,
    monto: monto(b?.monto),
    moneda: moneda(b?.moneda),
    diaVencimiento: dia,
    desdePeriodo: desde,
    notas: txt(b?.notas, 500),
  };
}

// ── Monedas ─────────────────────────────────────────────────────────────────

// Moneda local del negocio: la de la tienda; sin tienda (o tienda en dólares), pesos.
async function conversorCaja(clienteId, desde, hasta, monedas = []) {
  const conv = await dolares.conversor(clienteId, { desde, hasta, monedas: ['ARS', 'UYU', ...monedas] });
  const local = conv.base && conv.base !== 'USD' ? conv.base : 'USD';
  const faltan = new Set();
  // `monto` en `mon` el día `dia`, pasado a `vista`. null si falta la cotización.
  const a = (vista, montoOrig, mon, dia) => {
    const m = String(mon || conv.base).toUpperCase();
    if (m === vista) return num(montoOrig);
    const kDe = conv.porDolar(m, dia);
    const kA = conv.porDolar(vista, dia);
    if (!kDe || !kA) { faltan.add(m === 'USD' ? vista : m); return null; }
    return (num(montoOrig) / kDe) * kA;
  };
  return { local, base: conv.base, a, faltan, porDolar: conv.porDolar };
}

// ── Flujo de caja ───────────────────────────────────────────────────────────

const ORIGEN_MANUAL = m => (m.compraId ? 'compra' : m.gastoFijoId ? 'mensual' : 'manual');

// Movimientos (manuales + automáticos) de `desde` a `hasta`, cada uno con su monto
// original y moneda. Los automáticos van agrupados por día.
async function leerMovimientos(clienteId, desde, hasta) {
  const rango = { desde, hasta };
  const [datos, series] = await Promise.all([
    ejecutar('dbo.usp_Portal_CajaDatos', { clienteId: [sql.Int, clienteId], desde: [sql.Date, desde], hasta: [sql.Date, hasta] }),
    leerSeries(clienteId, rango, desde).catch((err) => { console.warn('[caja] Ventas:', err.message); return null; }),
  ]);
  const [manuales = [], meta = [], mp = []] = datos.recordsets;
  const lista = manuales.map(m => ({
    id: `m${m.id}`,
    movId: m.id,
    tipo: m.tipo,
    fecha: m.fecha,
    categoriaId: m.categoriaId,
    categoria: m.categoria,
    descripcion: m.descripcion || (m.compraId ? `Compra a ${m.proveedor}` : m.gastoFijo) || null,
    original: num(m.monto),
    moneda: m.moneda,
    medio: m.medio,
    notas: m.notas,
    origen: ORIGEN_MANUAL(m),
    compraId: m.compraId,
    proveedor: m.proveedor,
    gastoFijoId: m.gastoFijoId,
    periodo: m.periodo,
  }));
  if (series) {
    for (const f of series.shopify) {
      if (!num(f.facturado)) continue;
      lista.push({ id: `shopify-${f.dia}`, tipo: 'ingreso', fecha: f.dia, categoria: 'Ventas', origen: 'shopify', original: num(f.facturado), moneda: null,
        descripcion: `Ventas de Shopify${num(f.pedidos) ? ` · ${num(f.pedidos)} ${num(f.pedidos) === 1 ? 'pedido' : 'pedidos'}` : ''}`, cantidad: num(f.pedidos) });
    }
    for (const f of series.tiendas) {
      if (!num(f.monto)) continue;
      const p = f.plataforma;
      lista.push({ id: `${p}-${f.dia}-${f.moneda || ''}`, tipo: 'ingreso', fecha: f.dia, categoria: 'Ventas', origen: p, original: num(f.monto), moneda: (f.moneda || 'ARS').toUpperCase(),
        descripcion: `Ventas de ${NOMBRE_TIENDA[p] || p}${num(f.pedidos) ? ` · ${num(f.pedidos)} ${num(f.pedidos) === 1 ? 'venta' : 'ventas'}` : ''}`, cantidad: num(f.pedidos) });
    }
  }
  for (const f of meta) {
    lista.push({ id: `meta-${f.dia}`, tipo: 'egreso', fecha: f.dia, categoria: 'Publicidad', origen: 'meta', original: num(f.gasto), moneda: f.moneda || 'USD', descripcion: 'Meta Ads (Facebook e Instagram)' });
  }
  for (const f of mp) {
    lista.push({ id: `mp-${f.dia}-${f.moneda}`, tipo: 'egreso', fecha: f.dia, categoria: 'Comisiones', origen: 'mp', original: num(f.costo), moneda: f.moneda || 'ARS', descripcion: 'Comisiones de Mercado Pago' });
  }
  return { lista, conVentas: Boolean(series) };
}

function totalesDe(movs) {
  const t = { ingresos: 0, egresos: 0 };
  for (const m of movs) t[m.tipo === 'ingreso' ? 'ingresos' : 'egresos'] += m.monto;
  return { ingresos: r2(t.ingresos), egresos: r2(t.egresos), neto: r2(t.ingresos - t.egresos), movimientos: movs.length };
}

function porCategoria(movs, tipo) {
  const mapa = new Map();
  for (const m of movs) {
    if (m.tipo !== tipo) continue;
    const c = mapa.get(m.categoria) || { categoria: m.categoria, monto: 0, movimientos: 0, automatico: false };
    c.monto += m.monto;
    c.movimientos++;
    if (!m.movId) c.automatico = true;
    mapa.set(m.categoria, c);
  }
  return [...mapa.values()].map(c => ({ ...c, monto: r2(c.monto) })).sort((a, b) => b.monto - a.monto);
}

// Lo que falta pagar: gastos mensuales del mes en curso sin pagar y deudas con proveedores.
async function pendientes(clienteId, conv, vista) {
  const hoy = hoyArgentina();
  const [mens, comp] = await Promise.all([
    ejecutar('dbo.usp_Portal_CajaMensualesListar', { clienteId: [sql.Int, clienteId], periodo: [sql.Char(7), periodoDe(hoy)] }),
    ejecutar('dbo.usp_Portal_CajaComprasListar', { clienteId: [sql.Int, clienteId], soloPendientes: [sql.Bit, 1] }),
  ]);
  const mensuales = (mens.recordsets[0] || []).filter(g => !g.pagoId).map(g => ({
    id: g.id, nombre: g.nombre, categoria: g.categoria, diaVencimiento: g.diaVencimiento, original: num(g.monto), moneda: g.moneda,
    monto: r2(conv.a(vista, g.monto, g.moneda, hoy) ?? 0),
    vencido: g.diaVencimiento != null && Number(hoy.slice(8, 10)) > g.diaVencimiento,
  }));
  const compras = (comp.recordsets[0] || []).map(c => ({
    id: c.id, proveedor: c.proveedor, fecha: c.fecha, vencimiento: c.vencimiento, original: r2(num(c.total) - num(c.pagado)), moneda: c.moneda,
    monto: r2(conv.a(vista, num(c.total) - num(c.pagado), c.moneda, hoy) ?? 0),
    vencido: Boolean(c.vencimiento && c.vencimiento < hoy),
  })).sort((a, b) => (a.vencimiento || '9999') < (b.vencimiento || '9999') ? -1 : 1);
  return {
    periodo: periodoDe(hoy),
    mensuales,
    mensualesTotal: r2(mensuales.reduce((a, g) => a + g.monto, 0)),
    compras,
    comprasTotal: r2(compras.reduce((a, c) => a + c.monto, 0)),
  };
}

async function flujo(clienteId, rango, { moneda: pedida } = {}) {
  const previo = previoDe(rango);
  const { lista, conVentas } = await leerMovimientos(clienteId, previo.desde, rango.hasta);
  const monedas = [...new Set(lista.map(m => m.moneda).filter(Boolean))];
  const conv = await conversorCaja(clienteId, previo.desde, rango.hasta, monedas);
  const vista = MONEDAS.includes(pedida) ? pedida : 'USD';
  for (const m of lista) {
    const v = conv.a(vista, m.original, m.moneda, m.fecha);
    m.monto = v == null ? 0 : r2(v);
    m.sinCotizacion = v == null;
    if (!m.moneda) m.moneda = conv.base;
  }
  const actuales = lista.filter(m => m.fecha >= rango.desde).sort((a, b) => (a.fecha === b.fecha ? (b.movId || 0) - (a.movId || 0) : a.fecha < b.fecha ? 1 : -1));
  const previos = lista.filter(m => m.fecha < rango.desde);

  // Por día, con el saldo acumulado del período.
  const porDia = new Map();
  for (const m of actuales) {
    const d = porDia.get(m.fecha) || { ingresos: 0, egresos: 0 };
    d[m.tipo === 'ingreso' ? 'ingresos' : 'egresos'] += m.monto;
    porDia.set(m.fecha, d);
  }
  let saldo = 0;
  const serie = [];
  for (let d = rango.desde; d <= rango.hasta; d = sumarDias(d, 1)) {
    const x = porDia.get(d) || { ingresos: 0, egresos: 0 };
    saldo += x.ingresos - x.egresos;
    serie.push({ dia: d, ingresos: r2(x.ingresos), egresos: r2(x.egresos), neto: r2(x.ingresos - x.egresos), saldo: r2(saldo) });
  }

  const porOrigen = (tipo) => {
    const mapa = new Map();
    for (const m of actuales) if (m.tipo === tipo) mapa.set(m.origen, r2((mapa.get(m.origen) || 0) + m.monto));
    return Object.fromEntries(mapa);
  };

  const pend = await pendientes(clienteId, conv, vista);
  return {
    rango: { ...rango, dias: diasEntre(rango.desde, rango.hasta), previoDesde: previo.desde, previoHasta: previo.hasta },
    moneda: vista,
    monedaLocal: conv.local,
    cotizacion: conv.local !== 'USD' ? conv.porDolar(conv.local, hoyArgentina()) : null,
    sinCotizacion: [...conv.faltan],
    conVentas,
    totales: { actual: totalesDe(actuales), previo: totalesDe(previos) },
    egresosPorCategoria: porCategoria(actuales, 'egreso'),
    ingresosPorCategoria: porCategoria(actuales, 'ingreso'),
    ingresosPorOrigen: porOrigen('ingreso'),
    egresosPorOrigen: porOrigen('egreso'),
    serie,
    movimientos: actuales.map(({ original, ...m }) => ({ ...m, original: r2(original) })),
    pendientes: pend,
  };
}

// Moneda con la que se cargan los montos por defecto: la de la tienda (si está entre las de la caja), si no dólares.
async function monedaLocal(clienteId) {
  try {
    const f = (await ejecutar('dbo.usp_Portal_MonedaTiendaObtener', { clienteId: [sql.Int, clienteId] })).recordset?.[0] || {};
    const m = String(f.monedaTienda || f.monedaLinks || '').toUpperCase();
    return MONEDAS.includes(m) ? m : 'USD';
  } catch {
    return 'USD';
  }
}

async function leerCategorias(clienteId) {
  const r = await ejecutar('dbo.usp_Portal_CajaCategoriasListar', { clienteId: [sql.Int, clienteId] });
  const [cats = [], medios = []] = r.recordsets;
  return { cats, medios };
}

// Lo que necesitan los formularios: categorías por tipo, formas de pago, monedas y la moneda por defecto.
async function categorias(clienteId) {
  const [{ cats, medios }, local] = await Promise.all([leerCategorias(clienteId), monedaLocal(clienteId)]);
  const lista = tipo => cats.filter(c => c.tipo === tipo).map(c => ({ id: c.id, nombre: c.nombre, propia: Boolean(c.propia), usos: c.usos }));
  return {
    egreso: lista('egreso'),
    ingreso: lista('ingreso'),
    medios: medios.map(m => ({ codigo: m.codigo, nombre: m.nombre })),
    monedas: MONEDAS,
    monedaLocal: local,
  };
}

// El "+" de los formularios: una categoría propia del Cliente. Devuelve { id, nombre, existia }.
async function crearCategoria(clienteId, body) {
  const tipo = body?.tipo === 'ingreso' ? 'ingreso' : 'egreso';
  const nombre = txt(body?.nombre, 60, { req: true, campo: 'El Nombre De La Categoría' }).replace(/\s+/g, ' ');
  const nombreLindo = nombre.charAt(0).toUpperCase() + nombre.slice(1);
  const r = await ejecutar('dbo.usp_Portal_CajaCategoriaCrear', {
    clienteId: [sql.Int, clienteId], tipo: [sql.NVarChar(10), tipo], nombre: [sql.NVarChar(60), nombreLindo],
  });
  const f = r.recordset?.[0];
  return { id: f.id, nombre: f.nombre, tipo, existia: Boolean(f.existia) };
}

// Todas las compras del Cliente con sus pagos (para validar ediciones contra lo pagado).
async function comprasYPagos(clienteId) {
  const r = await ejecutar('dbo.usp_Portal_CajaComprasListar', {
    clienteId: [sql.Int, clienteId], desde: [sql.Date, '2000-01-01'], hasta: [sql.Date, '2099-12-31'], soloPendientes: [sql.Bit, 0],
  });
  const [compras = [], pagos = []] = r.recordsets;
  return { compras, pagos };
}

// `compraId` solo lo pone pagarCompra (ya validado): el body nunca ata un movimiento a una compra.
async function guardarMovimiento(clienteId, id, body, usuarioId, { compraId = null } = {}) {
  const m = limpiarMovimiento(body);
  // El pago de una compra se edita en la moneda de la compra y sin pasarse de lo que se debe.
  if (id) {
    const { compras, pagos } = await comprasYPagos(clienteId);
    const pago = pagos.find(p => p.id === id);
    const compra = pago && compras.find(c => c.id === pago.compraId);
    if (compra) {
      m.moneda = compra.moneda;
      const maximo = r2(num(compra.total) - num(compra.pagado) + num(pago.monto));
      if (m.monto > maximo + 0.009) throw new CajaError('El Pago Supera Lo Que Se Debe');
    }
  }
  const r = await ejecutar('dbo.usp_Portal_CajaMovimientoGuardar', {
    clienteId: [sql.Int, clienteId],
    id: [sql.Int, id || null],
    tipo: [sql.NVarChar(10), m.tipo],
    fecha: [sql.Date, m.fecha],
    categoriaId: [sql.Int, m.categoriaId],
    descripcion: [sql.NVarChar(200), m.descripcion],
    monto: [sql.Decimal(18, 2), m.monto],
    moneda: [sql.NVarChar(3), m.moneda],
    medio: [sql.NVarChar(30), m.medio],
    notas: [sql.NVarChar(500), m.notas],
    compraId: [sql.Int, id ? null : compraId],
    usuarioId: [sql.Int, usuarioId || null],
  });
  const nuevoId = r.recordset?.[0]?.id;
  if (!nuevoId) throw new CajaError('El Movimiento No Existe');
  return nuevoId;
}

async function borrarMovimiento(clienteId, id) {
  const r = await ejecutar('dbo.usp_Portal_CajaMovimientoBorrar', { clienteId: [sql.Int, clienteId], id: [sql.Int, id] });
  return num(r.recordset?.[0]?.borrados) > 0;
}

// ── Compras de mercadería ───────────────────────────────────────────────────

function estadoCompra(c, hoy) {
  const saldo = r2(num(c.total) - num(c.pagado));
  if (saldo <= 0) return 'pagada';
  if (c.vencimiento && c.vencimiento < hoy) return 'vencida';
  return num(c.pagado) > 0 ? 'parcial' : 'pendiente';
}

async function listarCompras(clienteId, { desde, hasta, soloPendientes }) {
  const r = await ejecutar('dbo.usp_Portal_CajaComprasListar', {
    clienteId: [sql.Int, clienteId],
    desde: [sql.Date, soloPendientes ? null : desde],
    hasta: [sql.Date, soloPendientes ? null : hasta],
    soloPendientes: [sql.Bit, soloPendientes ? 1 : 0],
  });
  const [compras = [], pagos = [], proveedores = [], deuda = []] = r.recordsets;
  const hoy = hoyArgentina();
  const pagosDe = new Map();
  for (const p of pagos) {
    if (!pagosDe.has(p.compraId)) pagosDe.set(p.compraId, []);
    pagosDe.get(p.compraId).push({ id: p.id, fecha: p.fecha, monto: num(p.monto), medio: p.medio, notas: p.notas });
  }
  const filas = compras.map((c) => {
    let items = [];
    try { items = c.items ? JSON.parse(c.items) : []; } catch { items = []; }
    return {
      id: c.id, fecha: c.fecha, proveedor: c.proveedor, comprobante: c.comprobante, items, total: num(c.total), moneda: c.moneda,
      vencimiento: c.vencimiento, notas: c.notas, pagado: num(c.pagado), saldo: r2(num(c.total) - num(c.pagado)),
      estado: estadoCompra(c, hoy), pagos: pagosDe.get(c.id) || [],
    };
  });
  // Resumen del período por moneda (lo comprado y lo pagado).
  const porMoneda = new Map();
  for (const c of filas) {
    const x = porMoneda.get(c.moneda) || { moneda: c.moneda, comprado: 0, pagado: 0, compras: 0, unidades: 0 };
    x.comprado += c.total; x.pagado += c.pagado; x.compras++;
    x.unidades += c.items.reduce((a, i) => a + num(i.cantidad), 0);
    porMoneda.set(c.moneda, x);
  }
  // Proveedores con lo comprado en el período.
  const porProveedor = new Map();
  for (const c of filas) {
    const k = `${c.proveedor}|${c.moneda}`;
    const x = porProveedor.get(k) || { proveedor: c.proveedor, moneda: c.moneda, comprado: 0, compras: 0, saldo: 0 };
    x.comprado += c.total; x.compras++; x.saldo += Math.max(0, c.saldo);
    porProveedor.set(k, x);
  }
  return {
    compras: filas,
    resumen: [...porMoneda.values()].map(x => ({ ...x, comprado: r2(x.comprado), pagado: r2(x.pagado) })),
    proveedores: [...porProveedor.values()].map(x => ({ ...x, comprado: r2(x.comprado), saldo: r2(x.saldo) })).sort((a, b) => b.comprado - a.comprado),
    nombresProveedores: proveedores.map(p => p.proveedor),
    deuda: deuda.map(d => ({ moneda: d.moneda, deuda: r2(num(d.deuda)), compras: d.compras, proximoVencimiento: d.proximoVencimiento })),
  };
}

async function guardarCompra(clienteId, id, body, usuarioId) {
  const c = limpiarCompra(body);
  // Al editar: el total no baja de lo ya pagado y, con pagos, la moneda no cambia.
  if (id) {
    const actual = (await comprasYPagos(clienteId)).compras.find(x => x.id === id);
    const pagado = num(actual?.pagado);
    if (pagado > 0 && c.total < pagado - 0.009) throw new CajaError('El Total No Puede Ser Menor A Lo Ya Pagado');
    if (pagado > 0 && actual.moneda !== c.moneda) throw new CajaError('La Compra Ya Tiene Pagos: No Se Puede Cambiar La Moneda');
  }
  const r = await ejecutar('dbo.usp_Portal_CajaCompraGuardar', {
    clienteId: [sql.Int, clienteId],
    id: [sql.Int, id || null],
    fecha: [sql.Date, c.fecha],
    proveedor: [sql.NVarChar(120), c.proveedor],
    comprobante: [sql.NVarChar(60), c.comprobante],
    items: [sql.NVarChar(sql.MAX), c.items],
    total: [sql.Decimal(18, 2), c.total],
    moneda: [sql.NVarChar(3), c.moneda],
    vencimiento: [sql.Date, c.vencimiento],
    notas: [sql.NVarChar(500), c.notas],
    pagoMonto: [sql.Decimal(18, 2), id ? null : c.pagoMonto],
    pagoMedio: [sql.NVarChar(30), c.pagoMedio],
    usuarioId: [sql.Int, usuarioId || null],
  });
  return r.recordset?.[0]?.id;
}

async function pagarCompra(clienteId, compraId, body, usuarioId) {
  const r = await ejecutar('dbo.usp_Portal_CajaComprasListar', { clienteId: [sql.Int, clienteId], desde: [sql.Date, null], hasta: [sql.Date, null], soloPendientes: [sql.Bit, 1] });
  const c = (r.recordsets[0] || []).find(x => x.id === compraId);
  if (!c) throw new CajaError('Esa Compra Ya Está Pagada');
  const saldo = r2(num(c.total) - num(c.pagado));
  const m = monto(body?.monto, 'El Monto Del Pago');
  if (m > saldo + 0.009) throw new CajaError('El Pago Supera Lo Que Se Debe');
  // Los pagos de compras van a la categoría de fábrica Mercadería.
  const { cats } = await leerCategorias(clienteId);
  const mercaderia = cats.find(x => x.tipo === 'egreso' && !x.propia && x.nombre === 'Mercadería');
  return guardarMovimiento(clienteId, null, {
    tipo: 'egreso', fecha: body?.fecha, categoriaId: mercaderia?.id, descripcion: `Compra a ${c.proveedor}`, monto: m, moneda: c.moneda,
    medio: body?.medio, notas: body?.notas,
  }, usuarioId, { compraId });
}

async function borrarCompra(clienteId, id) {
  const r = await ejecutar('dbo.usp_Portal_CajaCompraBorrar', { clienteId: [sql.Int, clienteId], id: [sql.Int, id] });
  return num(r.recordset?.[0]?.borrados) > 0;
}

// ── Gastos mensuales ────────────────────────────────────────────────────────

async function listarMensuales(clienteId, periodo) {
  const p = periodoValido(periodo) || periodoDe(hoyArgentina());
  const r = await ejecutar('dbo.usp_Portal_CajaMensualesListar', { clienteId: [sql.Int, clienteId], periodo: [sql.Char(7), p] });
  const [gastos = [], historial = [], bajas = []] = r.recordsets;
  const hoy = hoyArgentina();
  const esActual = p === periodoDe(hoy);
  const pasado = p < periodoDe(hoy);
  const filas = gastos.map(g => ({
    id: g.id, nombre: g.nombre, categoriaId: g.categoriaId, categoria: g.categoria, monto: num(g.monto), moneda: g.moneda, diaVencimiento: g.diaVencimiento,
    desdePeriodo: g.desdePeriodo, notas: g.notas,
    pago: g.pagoId ? { id: g.pagoId, monto: num(g.pagoMonto), fecha: g.pagoFecha, medio: g.pagoMedio } : null,
    ultimo: g.ultimoPeriodo ? { monto: num(g.ultimoMonto), periodo: g.ultimoPeriodo } : null,
    vencido: !g.pagoId && (pasado || (esActual && g.diaVencimiento != null && Number(hoy.slice(8, 10)) > g.diaVencimiento)),
  }));
  const totales = new Map();
  for (const g of filas) {
    const t = totales.get(g.moneda) || { moneda: g.moneda, total: 0, pagado: 0, pendiente: 0 };
    if (g.pago) { t.pagado += g.pago.monto; t.total += g.pago.monto; } else { t.pendiente += g.monto; t.total += g.monto; }
    totales.set(g.moneda, t);
  }
  // Los últimos 12 meses (con los que no tuvieron pagos en cero).
  const meses = [];
  const [a, m] = p.split('-').map(Number);
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(a, m - 1 - i, 1));
    meses.push(d.toISOString().slice(0, 7));
  }
  return {
    periodo: p,
    actual: periodoDe(hoy),
    gastos: filas,
    totales: [...totales.values()].map(t => ({ ...t, total: r2(t.total), pagado: r2(t.pagado), pendiente: r2(t.pendiente) })),
    historial: meses.map(per => ({
      periodo: per,
      montos: historial.filter(h => h.periodo === per).map(h => ({ moneda: h.moneda, pagado: num(h.pagado), pagos: h.pagos })),
    })),
    bajas: bajas.map(b => ({ id: b.id, nombre: b.nombre, categoria: b.categoria, monto: num(b.monto), moneda: b.moneda, bajaPeriodo: b.bajaPeriodo })),
  };
}

async function guardarMensual(clienteId, id, body) {
  const g = limpiarMensual(body, { nuevo: !id });
  if (!g.categoriaId) {
    const { cats } = await leerCategorias(clienteId);
    g.categoriaId = cats.find(c => c.tipo === 'egreso' && !c.propia && c.nombre === 'Gastos mensuales')?.id
      || cats.find(c => c.tipo === 'egreso')?.id || null;
  }
  const r = await ejecutar('dbo.usp_Portal_CajaMensualGuardar', {
    clienteId: [sql.Int, clienteId],
    id: [sql.Int, id || null],
    nombre: [sql.NVarChar(100), g.nombre],
    categoriaId: [sql.Int, g.categoriaId],
    monto: [sql.Decimal(18, 2), g.monto],
    moneda: [sql.NVarChar(3), g.moneda],
    diaVencimiento: [sql.TinyInt, g.diaVencimiento],
    desdePeriodo: [sql.Char(7), g.desdePeriodo],
    notas: [sql.NVarChar(500), g.notas],
  });
  const nuevoId = r.recordset?.[0]?.id;
  if (!nuevoId) throw new CajaError('El Gasto Mensual No Existe');
  return nuevoId;
}

// periodo null = reactivar. Devuelve { cambiados, borrado }.
async function bajaMensual(clienteId, id, periodo) {
  const r = await ejecutar('dbo.usp_Portal_CajaMensualBaja', {
    clienteId: [sql.Int, clienteId], id: [sql.Int, id], periodo: [sql.Char(7), periodo ? periodoValido(periodo) : null],
  });
  return { cambiados: num(r.recordset?.[0]?.cambiados), borrado: Boolean(r.recordset?.[0]?.borrado) };
}

async function pagarMensuales(clienteId, periodo, items, usuarioId) {
  const p = periodoValido(periodo);
  if (!p) throw new CajaError('Revisá El Mes');
  const limpios = (Array.isArray(items) ? items : []).slice(0, 200).map(i => ({
    id: parseInt(i?.id, 10), monto: monto(i?.monto), fecha: fecha(i?.fecha), medio: medio(i?.medio),
  })).filter(i => i.id > 0);
  if (!limpios.length) throw new CajaError('Elegí Qué Gastos Pagar');
  const r = await ejecutar('dbo.usp_Portal_CajaMensualesPagar', {
    clienteId: [sql.Int, clienteId], periodo: [sql.Char(7), p], items: [sql.NVarChar(sql.MAX), JSON.stringify(limpios)], usuarioId: [sql.Int, usuarioId || null],
  });
  return num(r.recordset?.[0]?.pagados);
}

module.exports = {
  CajaError, sinSql, flujo, categorias, crearCategoria, guardarMovimiento, borrarMovimiento,
  listarCompras, guardarCompra, pagarCompra, borrarCompra,
  listarMensuales, guardarMensual, bajaMensual, pagarMensuales,
};
