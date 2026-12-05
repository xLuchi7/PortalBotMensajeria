const { ejecutar, sql } = require('./db');
const cotizaciones = require('./cotizacionService');
const { hoyArgentina } = require('./rangoFechas');

// Pasa montos a dólares para el reporte de Ventas (todo en USD, como el Dashboard).
// La moneda de la tienda y la cotización fija de Costos salen de
// usp_Portal_MonedaTiendaObtener (la fija manda para la moneda de la tienda); el
// resto, de cotizacionService, con la cotización del día de cada venta.

const redondear = n => Math.round(n * 100) / 100;
const sinProcedure = err => /Could not find stored procedure/i.test(err?.message || '');

// 'dd/MM/yyyy, HH:mm' | 'dd/MM/yyyy HH:mm' | ISO | Date → 'AAAA-MM-DD' (o null).
function diaDe(valor) {
  if (!valor) return null;
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor.toISOString().slice(0, 10);
  const s = String(valor);
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

// Conversor para un rango de días. `usd(monto, moneda, dia)` → dólares, o null si
// no hay cotización para esa moneda (no se mezclan monedas). Sin `moneda`, la de la tienda.
async function conversor(clienteId, { desde, hasta = hoyArgentina(), monedas = [] } = {}) {
  let fila = {};
  try {
    fila = (await ejecutar('dbo.usp_Portal_MonedaTiendaObtener', { clienteId: [sql.Int, clienteId] })).recordset[0] || {};
  } catch (err) {
    if (!sinProcedure(err)) console.warn('[dolares] Moneda de la tienda:', err.message);
  }
  const base = String(fila.monedaTienda || fila.monedaLinks || '').toUpperCase() || 'USD';
  const fija = Number(fila.cotizacionUsd) || null;
  const hoy = hoyArgentina();
  const todas = [...new Set([base, ...monedas].filter(Boolean).map(m => String(m).toUpperCase()))].filter(m => m !== 'USD');
  let tabla = null;
  if (todas.length) {
    tabla = await cotizaciones.tabla(todas, desde || hasta, hasta > hoy ? hasta : hoy).catch((err) => {
      console.warn('[dolares] Cotizaciones:', err.message);
      return null;
    });
  }
  // Unidades de `moneda` por 1 USD el día `dia`.
  const porDolar = (moneda, dia) => {
    const m = String(moneda || base).toUpperCase();
    if (m === 'USD') return 1;
    if (fija && m === base) return fija;
    return tabla?.valor(m, dia || hoy) || null;
  };
  const faltan = new Set();
  const usd = (monto, moneda, dia) => {
    if (monto == null) return null;
    const k = porDolar(moneda, dia);
    if (!k) { faltan.add(String(moneda || base).toUpperCase()); return null; }
    return redondear(Number(monto) / k);
  };
  return { base, usd, porDolar, faltan };
}

// Pasa a dólares las filas de un listado (en el lugar). `campos`: los montos;
// `dia(fila)` y `moneda(fila)` (de entrada, su campo moneda; sin él, la de la
// tienda) dicen con qué cotización. Devuelve la moneda en que quedaron: 'USD', o
// la original si falta alguna cotización (entonces no se toca nada).
async function filasEnDolares(clienteId, filas, { campos, dia, moneda = f => f.moneda || null, items = true }) {
  if (!filas?.length) return 'USD';
  const dias = filas.map(dia).filter(Boolean).sort();
  const conv = await conversor(clienteId, { desde: dias[0], monedas: filas.map(moneda) });
  const sinCotizacion = filas.some(f => !conv.porDolar(moneda(f), dia(f)));
  if (sinCotizacion) return moneda(filas[0]) || conv.base;
  for (const f of filas) {
    const k = conv.porDolar(moneda(f), dia(f));
    for (const c of campos) if (f[c] != null && Number.isFinite(Number(f[c]))) f[c] = redondear(Number(f[c]) / k);
    if (items) for (const i of f.items || []) if (i?.precio != null && Number.isFinite(Number(i.precio))) i.precio = redondear(Number(i.precio) / k);
    if ('moneda' in f) { f.monedaOriginal = f.moneda; f.moneda = 'USD'; }
  }
  return 'USD';
}

module.exports = { conversor, filasEnDolares, diaDe };
