const { ejecutar, ejecutarBot, sql } = require('./db');
const { conNombres } = require('./chatService');
const { numero: formatearNumero } = require('../viewHelpers');
const cotizaciones = require('./cotizacionService');
const shopify = require('./shopifyClient');

// Resumen del asistente (sección "Tu asistente" del Dashboard): lo que hizo el bot
// en un período (del `desde` al `hasta`, días locales; o los últimos `dias` días)
// comparado con el período anterior de la misma duración, series diarias para el gráfico y los
// mini-gráficos, cuándo escriben (para el % de noche o domingo) y lo que necesita
// atención. Todo de solo lectura.
//
// Las fechas se guardan en UTC; los cortes de día y hora se hacen en la zona
// horaria del Cliente (un "día" es de 00:00 a 23:59 en su hora local).
const PERIODOS = [7, 30];
const diasEntre = (desde, hasta) => Math.round((new Date(`${hasta}T00:00:00Z`) - new Date(`${desde}T00:00:00Z`)) / 86400000) + 1;
const VENTANA_MINUTOS = 24 * 60;

function sumarDias(fecha, n) {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Si el procedure todavía no acepta @desde/@hasta (no se corrió el SQL del
// 2026-12-01), se vuelve a los últimos 7 o 30 días y se avisa una vez en el log.
let avisoRango = false;
const sinRango = err => err?.number === 8144 || /too many arguments/i.test(err?.message || '');
async function conRango(fn, rango, dias) {
  if (!rango) return { r: await fn(null, dias), rango: null };
  try {
    return { r: await fn(rango, dias), rango };
  } catch (err) {
    if (!sinRango(err)) throw err;
    if (!avisoRango) { avisoRango = true; console.warn('[inicio] Falta correr el SQL de rango de fechas (2026-12-01): uso 7/30 días.'); }
    const d = dias > 7 ? 30 : 7;
    return { r: await fn(null, d), rango: null, dias: d };
  }
}

async function resumen(clienteId, { dias, desde, hasta } = {}) {
  const pedido = desde && hasta && desde <= hasta ? { desde, hasta } : null;
  dias = pedido ? diasEntre(desde, hasta) : (PERIODOS.includes(dias) ? dias : 7);
  // Los chats salen de la base del bot (usp_Portal_InicioResumenChat) y la tienda de
  // RyuHub (usp_Portal_InicioResumen); se juntan acá por día.
  const params = (rango, d) => ({
    clienteId: [sql.Int, clienteId],
    dias: [sql.Int, d],
    ventana: [sql.Int, VENTANA_MINUTOS],
    ...(rango ? { desde: [sql.Date, rango.desde], hasta: [sql.Date, rango.hasta] } : {}),
  });
  const llamar = (rango, d) => Promise.all([
    ejecutarBot('dbo.usp_Portal_InicioResumenChat', params(rango, d)),
    ejecutar('dbo.usp_Portal_InicioResumen', params(rango, d)),
  ]);
  const [principal, extras] = await Promise.all([conRango(llamar, pedido, dias), extrasDe(clienteId, dias, pedido)]);
  const [chat, tienda] = principal.r;
  const rango = principal.rango;
  if (principal.dias) dias = principal.dias;

  const [totalesChat, nuevosRows, velocidadRows, serieChat, calorRows, reclamos, sinResponder, ultimoRows = []] = chat.recordsets;
  const [totalesTienda, serieTienda, porCobrar, embudoRows] = tienda.recordsets;
  const t = { ...totalesTienda[0], ...totalesChat[0] };
  const serieRows = [];
  {
    const m = new Map();
    for (const r of [...serieChat, ...serieTienda]) m.set(r.dia, { ...m.get(r.dia), ...r });
    serieRows.push(...m.values());
  }
  await conNombres(clienteId, porCobrar, 'nombre');
  const n = nuevosRows[0] || {};
  const vel = velocidadRows[0];

  // Series con todos los días del período, aunque no haya datos.
  const porDia = new Map(serieRows.map(r => [r.dia, r]));
  const finSerie = new Date(`${rango ? rango.hasta : t.hoy}T00:00:00Z`);
  const serie = [];
  for (let i = dias - 1; i >= 0; i--) {
    const d = new Date(finSerie);
    d.setUTCDate(d.getUTCDate() - i);
    const clave = d.toISOString().slice(0, 10);
    const r = porDia.get(clave) || {};
    serie.push({
      dia: clave,
      chats: r.chats || 0,
      respuestas: r.respuestas || 0,
      ventas: r.ventas || 0,
      vendido: Number(r.vendido || 0),
      nuevos: r.nuevos || 0,
      consultas: r.consultas || 0,
    });
  }

  // Mapa de calor como matriz 7 × 24 (lunes a domingo, 0 a 23 hs).
  const calor = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const r of calorRows) calor[r.dow][r.hora] = r.n;

  const contacto = r => ({ ...r, nombre: r.nombre || null, numero: formatearNumero(r.userId), total: undefined });
  const ultimo = ultimoRows[0];

  // Último recordset: moneda y cotización fija de la tienda y, según la versión
  // del procedure, también el embudo del bot (conLink, compraron, pagaron…).
  const e = embudoRows?.[0] || {};
  const moneda = e.moneda !== undefined ? e.moneda : (await shopify.obtenerConexion(clienteId).catch(() => null))?.moneda;

  // Montos en dólares, como el resto del Dashboard: los links están en la moneda
  // de la tienda. Cada día con su cotización (o la fija de Costos); lo que no
  // tiene día (intenciones) con la de hoy.
  const inicio = serie[0]?.dia || t.hoy;
  const { usd: aUsd, monedaFinal } = await aDolares({ moneda, cotizacionUsd: e.cotizacionUsd }, sumarDias(inicio, -dias), t.hoy);
  const usd = (n, dia) => Math.round(aUsd(Number(n || 0), dia) * 100) / 100;
  const fechaLocal = f => (f ? new Date(f).toISOString().slice(0, 10) : t.hoy);
  for (const s of serie) s.vendido = usd(s.vendido, s.dia);
  // El período anterior viene sumado: va con la cotización promedio de esos días.
  const diasPrevios = Array.from({ length: dias }, (_, i) => sumarDias(inicio, i - dias));
  const factorPrevio = diasPrevios.reduce((s, d) => s + aUsd(1, d), 0) / dias;
  const vendidoPrevio = Math.round(Number(t.vendidoPrevio || 0) * factorPrevio * 100) / 100;

  // Embudo del bot: conversaciones → recibieron link → pagaron. Solo si el
  // procedure ya devuelve esas columnas.
  const tasa = (a, b) => (b > 0 ? a / b : null);
  const embudo = e.conLink !== undefined ? {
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
    rango, // { desde, hasta } si el resumen es de ese rango; null = los últimos `dias` días
    moneda: monedaFinal, // 'USD' si se pudo convertir; si no, la moneda de la tienda
    periodos: PERIODOS,
    hoy: { chats: t.chatsHoy, respuestasBot: t.respuestasBotHoy },
    // Primer día con mensajes (hora local). Si cae dentro del período, no hay
    // período anterior con qué comparar.
    desde: t.desde || null,
    // Las ventas del bot son los links de compra pagados; sin ningún link nunca
    // (sin Shopify o recién conectado) Inicio muestra otras tarjetas.
    conVentas: t.linksHistoricos > 0,
    intenciones: { cantidad: t.intenciones, monto: usd(t.montoIntenciones, t.hoy) },
    // Links del bot del período que no se pagaron (sin comprar o comprados sin pagar).
    // Sin el SQL nuevo, solo los sin comprar y sin comparación.
    sinPagar: t.montoSinPagar !== undefined
      ? { cantidad: t.sinPagar, monto: usd(t.montoSinPagar, t.hoy), previo: Math.round(Number(t.montoSinPagarPrevio || 0) * factorPrevio * 100) / 100 }
      : { cantidad: t.intenciones, monto: usd(t.montoIntenciones, t.hoy), previo: null },
    embudo,
    kpis: {
      chats: { valor: t.chats, previo: t.chatsPrevio },
      respuestasBot: { valor: t.respuestasBot, previo: t.respuestasBotPrevio },
      ventas: { valor: t.ventas, previo: t.ventasPrevio },
      vendido: { valor: Math.round(serie.reduce((a, x) => a + x.vendido, 0) * 100) / 100, previo: vendidoPrevio },
      consultas: { valor: t.consultas, previo: t.consultasPrevio },
      nuevos: { valor: n.nuevos || 0, previo: n.nuevosPrevio || 0 },
    },
    velocidad: vel && vel.muestras ? { segundos: Math.round(Number(vel.medianaMs) / 1000), muestras: vel.muestras } : null,
    serie,
    calor,
    atencion: {
      reclamos: { total: reclamos[0]?.total || 0, items: reclamos.map(contacto) },
      // Compras hechas con el link del bot que todavía no se pagaron.
      porCobrar: { total: porCobrar[0]?.total || 0, items: porCobrar.map(r => ({ ...contacto(r), monto: usd(r.monto, fechaLocal(r.fecha)) })) },
      sinResponder: { total: sinResponder[0]?.total || 0, items: sinResponder.map(contacto) },
    },
    ultimoMensaje: ultimo ? contacto(ultimo) : null,
    masBuscado: extras?.masBuscado ?? null,
    arranque: extras?.arranque ?? null,
  };
}

// Conversor a dólares para el resumen (moneda y cotización fija vienen en el
// último recordset de usp_Portal_InicioResumen). Si no hay cotización, deja la
// moneda de la tienda y lo avisa en `monedaFinal`.
async function aDolares(fila, desde, hasta) {
  const moneda = fila?.moneda ? String(fila.moneda).toUpperCase() : null;
  const igual = { usd: n => n, monedaFinal: moneda || 'USD' };
  if (!moneda || moneda === 'USD') return { usd: n => n, monedaFinal: 'USD' };
  const fija = Number(fila.cotizacionUsd) || null;
  if (fija) return { usd: n => n / fija, monedaFinal: 'USD' };
  try {
    const tab = await cotizaciones.tabla([moneda], desde || hasta, hasta);
    if (!tab.valor(moneda, hasta)) return igual;
    return { usd: (n, fecha) => n / (tab.valor(moneda, fecha || hasta) || tab.valor(moneda, hasta)), monedaFinal: 'USD' };
  } catch (err) {
    console.warn('[inicio] Cotizaciones:', err.message);
    return igual;
  }
}

// "Lo que te piden y no tenés" y el checklist de arranque (usp_Portal_InicioExtras).
// Si el procedure todavía no existe en la base, el Inicio sale igual sin esas dos
// tarjetas (null) y se avisa una sola vez en el log.
let avisoExtras = false;
async function extrasDe(clienteId, dias, pedido) {
  try {
    const llamar = (rango, d) => ejecutar('dbo.usp_Portal_InicioExtras', {
      clienteId: [sql.Int, clienteId],
      dias: [sql.Int, d],
      ...(rango ? { desde: [sql.Date, rango.desde], hasta: [sql.Date, rango.hasta] } : {}),
    });
    const [{ r }, nucleo] = await Promise.all([
      conRango(llamar, pedido, dias),
      ejecutarBot('dbo.usp_Portal_NucleoResumen', { clienteId: [sql.Int, clienteId] }).then(x => x.recordset[0] || {}),
    ]);
    const [perdidas = []] = r.recordsets;
    const a = r.recordsets[1]?.[0] ? { ...r.recordsets[1][0], ...nucleo } : null;
    return {
      masBuscado: {
        total: perdidas[0]?.totalVeces || 0,
        productos: perdidas[0]?.totalGrupos || 0,
        items: perdidas.map(p => ({
          motivo: p.motivo, articuloId: p.articuloId, texto: p.texto, veces: p.veces, personas: p.personas,
          ultima: p.ultima, stockActual: p.stockActual,
        })),
      },
      arranque: a ? {
        contexto: Boolean(a.contexto),
        articulos: a.articulos,
        telefonoAlertas: Boolean(a.telefonoAlertas),
        aprendizajes: a.aprendizajes,
        shopify: Boolean(a.shopify),
        primerMensaje: Boolean(a.primerMensaje),
      } : null,
    };
  } catch (err) {
    if (!avisoExtras) { avisoExtras = true; console.warn('[inicio] usp_Portal_InicioExtras:', err.message); }
    return null;
  }
}

// Números chiquitos del menú lateral: chats que esperan respuesta de una persona
// (mismo criterio que "Necesita tu atención"), reclamos abiertos y pedidos por
// confirmar. Liviano porque se pide seguido.
async function contadores(clienteId) {
  const [r, p] = await Promise.all([
    ejecutarBot('dbo.usp_Portal_InicioContadoresChat', {
      clienteId: [sql.Int, clienteId],
      ventana: [sql.Int, VENTANA_MINUTOS],
    }),
    ejecutar('dbo.usp_Portal_PedidosPendientesContar', { clienteId: [sql.Int, clienteId] }),
  ]);
  return { ...r.recordsets[0][0], pedidos: p.recordset[0]?.pedidos || 0, revisionChats: r.recordsets[1] };
}

// Alertas importantes de la barra de arriba (fechas en UTC: Chats/Escalamientos).
async function alertas(clienteId) {
  const [r, p] = await Promise.all([
    ejecutarBot('dbo.usp_Portal_AlertasImportantesChat', { clienteId: [sql.Int, clienteId] }),
    ejecutar('dbo.usp_Portal_PedidosPendientesContar', { clienteId: [sql.Int, clienteId] }),
  ]);
  return {
    chats: r.recordsets[0] || [], reclamos: r.recordsets[1] || [],
    totales: { ...r.recordsets[2]?.[0], pedidos: p.recordset[0]?.pedidos || 0 },
  };
}

module.exports = { resumen, contadores, alertas, PERIODOS };
