const { ejecutar, sql } = require('./db');

// Rango Desde/Hasta (días locales, AAAA-MM-DD, ambos incluidos) para los listados
// de ventas. Los procedures los aceptan desde el SQL del 2026-12-04; si todavía no
// se corrió, se vuelve a "los últimos N días" (desde `desde` hasta hoy) y se avisa
// una vez en el log.

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DIAS = 3 * 366;

const diasEntre = (desde, hasta) => Math.round((new Date(`${hasta}T00:00:00Z`) - new Date(`${desde}T00:00:00Z`)) / 86400000) + 1;
const hoyArgentina = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);

function sumarDias(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// { desde, hasta } válido o null.
function rangoDe(desde, hasta) {
  if (!FECHA_RE.test(String(desde || '')) || !FECHA_RE.test(String(hasta || ''))) return null;
  const [a, b] = desde <= hasta ? [desde, hasta] : [hasta, desde];
  if (Number.isNaN(new Date(`${a}T00:00:00Z`).getTime()) || Number.isNaN(new Date(`${b}T00:00:00Z`).getTime())) return null;
  if (diasEntre(a, b) > MAX_DIAS) return null;
  return { desde: a, hasta: b };
}

// El período anterior de la misma duración.
function previoDe({ desde, hasta }) {
  const n = diasEntre(desde, hasta);
  return { desde: sumarDias(desde, -n), hasta: sumarDias(desde, -1) };
}

const sinRango = err => err?.number === 8144 || /too many arguments|is not a parameter for procedure/i.test(err?.message || '');
const avisados = new Set();

// Llama al procedure con @desde/@hasta; si no los acepta, con @dias (`campoDias`).
async function ejecutarConRango(proc, params, rango, campoDias = 'dias') {
  if (!rango) return ejecutar(proc, params);
  try {
    return await ejecutar(proc, { ...params, desde: [sql.Date, rango.desde], hasta: [sql.Date, rango.hasta] });
  } catch (err) {
    if (!sinRango(err)) throw err;
    if (!avisados.has(proc)) { avisados.add(proc); console.warn(`[ventas] Falta correr el SQL del 2026-12-04 (${proc} sin @desde/@hasta): uso los últimos días.`); }
    return ejecutar(proc, { ...params, [campoDias]: [sql.Int, Math.max(1, diasEntre(rango.desde, hoyArgentina()))] });
  }
}

module.exports = { rangoDe, previoDe, diasEntre, sumarDias, hoyArgentina, sinRango, ejecutarConRango };
