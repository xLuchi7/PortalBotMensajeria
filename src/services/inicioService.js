const { ejecutar, sql } = require('./db');
const { numero: formatearNumero } = require('../viewHelpers');
const cotizaciones = require('./cotizacionService');
const shopify = require('./shopifyClient');

// Página de Inicio: un resumen de lo que hizo el bot en los últimos `dias` días
// (comparado con los `dias` anteriores), series diarias para el gráfico y los
// mini-gráficos, el mapa de calor de cuándo escriben, lo que necesita atención y
// la actividad reciente. Todo de solo lectura.
//
// Las fechas se guardan en UTC; los cortes de día y hora se hacen en la zona
// horaria del Cliente (un "día" es de 00:00 a 23:59 en su hora local).
const PERIODOS = [7, 30];
const VENTANA_MINUTOS = 24 * 60;

function sumarDias(fecha, n) {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// factor(dia) = cuántos USD vale 1 unidad de la moneda de la tienda ese día.
// Sin moneda (sin Shopify) o en USD: 1. Sin ninguna cotización: 1 y sinCotizacion.
async function conversorUsd(moneda, cotFija, desde, hasta) {
  const m = String(moneda || '').toUpperCase();
  if (!m || m === 'USD') return { factor: () => 1, sinCotizacion: false };
  if (cotFija) return { factor: () => 1 / cotFija, sinCotizacion: false };
  const tabla = await cotizaciones.tabla([m], desde, hasta).catch((err) => {
    console.warn('[inicio] Cotizaciones:', err.message);
    return null;
  });
  if (!tabla || !tabla.valor(m, hasta)) return { factor: () => 1, sinCotizacion: true };
  return { factor: dia => 1 / (tabla.valor(m, dia) || tabla.valor(m, hasta)), sinCotizacion: false };
}

async function resumen(clienteId, dias) {
  dias = PERIODOS.includes(dias) ? dias : 7;
  // Las 10 partes del resumen salen de usp_Portal_InicioResumen (un recordset cada una).
  const result = await ejecutar('dbo.usp_Portal_InicioResumen', {
    clienteId: [sql.Int, clienteId],
    dias: [sql.Int, dias],
    ventana: [sql.Int, VENTANA_MINUTOS],
  });

  const [totales, nuevosRows, velocidadRows, serieRows, calorRows, reclamos, porCobrar, sinResponder, actividad, ultimoRows, embudoRows = []] = result.recordsets;
  const t = totales[0];
  const n = nuevosRows[0] || {};
  const vel = velocidadRows[0];
  const e = embudoRows[0] || {};

  // Montos en USD, como el Dashboard: cotización de cada día (o la fija de Costos).
  const moneda = e.moneda !== undefined ? e.moneda : (await shopify.obtenerConexion(clienteId).catch(() => null))?.moneda;
  const hoyIso = t.hoy;
  const usd = await conversorUsd(moneda, Number(e.cotizacionUsd) || null, sumarDias(hoyIso, 1 - 2 * dias), hoyIso);
  const fechaLocal = f => (f ? new Date(f).toISOString().slice(0, 10) : hoyIso);
  const enUsd = (monto, dia) => Math.round(Number(monto || 0) * usd.factor(dia || hoyIso) * 100) / 100;

  // Series con todos los días del período, aunque no haya datos.
  const porDia = new Map(serieRows.map(r => [r.dia, r]));
  const hoyLocal = new Date(`${t.hoy}T00:00:00Z`);
  const serie = [];
  for (let i = dias - 1; i >= 0; i--) {
    const d = new Date(hoyLocal);
    d.setUTCDate(d.getUTCDate() - i);
    const clave = d.toISOString().slice(0, 10);
    const r = porDia.get(clave) || {};
    serie.push({
      dia: clave,
      chats: r.chats || 0,
      respuestas: r.respuestas || 0,
      ventas: r.ventas || 0,
      vendido: enUsd(r.vendido, clave),
      nuevos: r.nuevos || 0,
      consultas: r.consultas || 0,
    });
  }

  // Mapa de calor como matriz 7 × 24 (lunes a domingo, 0 a 23 hs).
  const calor = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const r of calorRows) calor[r.dow][r.hora] = r.n;

  const contacto = r => ({ ...r, nombre: r.nombre || null, numero: formatearNumero(r.userId), total: undefined });
  const ultimo = ultimoRows[0];

  // Vendido: el período actual suma la serie (ya en USD día por día); el anterior
  // viene sumado, así que va con la cotización promedio de esos días.
  const vendido = Math.round(serie.reduce((s, d) => s + d.vendido, 0) * 100) / 100;
  const diasPrevios = Array.from({ length: dias }, (_, i) => sumarDias(hoyIso, 1 - 2 * dias + i));
  const factorPrevio = diasPrevios.reduce((s, d) => s + usd.factor(d), 0) / dias;
  const vendidoPrevio = Math.round(Number(t.vendidoPrevio) * factorPrevio * 100) / 100;

  // Embudo del bot: conversaciones → recibieron link → pagaron.
  const tasa = (a, b) => (b > 0 ? a / b : null);
  const embudo = embudoRows.length ? {
    chats: t.chats,
    conLink: e.conLink || 0,
    compraron: e.compraron || 0,
    pagaron: e.pagaron || 0,
    tasaLink: tasa(e.conLink || 0, t.chats),
    tasaCompra: tasa(e.pagaron || 0, e.conLink || 0),
    tasaTotal: tasa(e.pagaron || 0, t.chats),
    previo: {
      chats: t.chatsPrevio,
      conLink: e.conLinkPrevio || 0,
      pagaron: e.pagaronPrevio || 0,
      tasaTotal: tasa(e.pagaronPrevio || 0, t.chatsPrevio),
    },
  } : null;

  return {
    dias,
    periodos: PERIODOS,
    hoy: { chats: t.chatsHoy, respuestasBot: t.respuestasBotHoy },
    // Primer día con mensajes (hora local). Si cae dentro del período, no hay
    // período anterior con qué comparar.
    desde: t.desde || null,
    // Las ventas del bot son los links de compra pagados; sin ningún link nunca
    // (sin Shopify o recién conectado) Inicio muestra otras tarjetas.
    conVentas: t.linksHistoricos > 0,
    // Todos los montos están en USD; sin cotización (y tienda en otra moneda) quedan
    // en la moneda de la tienda y `moneda` lo dice.
    moneda: usd.sinCotizacion ? moneda : 'USD',
    intenciones: { cantidad: t.intenciones, monto: enUsd(t.montoIntenciones) },
    embudo,
    kpis: {
      chats: { valor: t.chats, previo: t.chatsPrevio },
      respuestasBot: { valor: t.respuestasBot, previo: t.respuestasBotPrevio },
      ventas: { valor: t.ventas, previo: t.ventasPrevio },
      vendido: { valor: vendido, previo: vendidoPrevio },
      consultas: { valor: t.consultas, previo: t.consultasPrevio },
      nuevos: { valor: n.nuevos || 0, previo: n.nuevosPrevio || 0 },
    },
    velocidad: vel && vel.muestras ? { segundos: Math.round(Number(vel.medianaMs) / 1000), muestras: vel.muestras } : null,
    serie,
    calor,
    atencion: {
      reclamos: { total: reclamos[0]?.total || 0, items: reclamos.map(contacto) },
      // Compras hechas con el link del bot que todavía no se pagaron.
      porCobrar: { total: porCobrar[0]?.total || 0, items: porCobrar.map(r => ({ ...contacto(r), monto: enUsd(r.monto, fechaLocal(r.fecha)) })) },
      sinResponder: { total: sinResponder[0]?.total || 0, items: sinResponder.map(contacto) },
    },
    actividad: actividad.map(r => ({ ...contacto(r), monto: r.monto != null ? enUsd(r.monto, fechaLocal(r.fecha)) : null })),
    ultimoMensaje: ultimo ? contacto(ultimo) : null,
  };
}

// Números chiquitos del menú lateral: chats que esperan respuesta de una persona
// (mismo criterio que "Necesita tu atención"), reclamos abiertos y pedidos por
// confirmar. Liviano porque se pide seguido.
async function contadores(clienteId) {
  const r = await ejecutar('dbo.usp_Portal_InicioContadores', {
    clienteId: [sql.Int, clienteId],
    ventana: [sql.Int, VENTANA_MINUTOS],
  });
  return { ...r.recordsets[0][0], revisionChats: r.recordsets[1] };
}

module.exports = { resumen, contadores, PERIODOS };
