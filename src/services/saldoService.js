const config = require('../config');
const { ejecutar, sql } = require('./db');
const cotizaciones = require('./cotizacionService');
const logs = require('./logService');
const eventos = require('./eventosService');

// Saldo de IA prepago de cada Cliente (docs/FUNCIONES.md › Saldo de IA).
//
// Todo corre con la API key de Anthropic de Ryu. El bot descuenta lo que cuesta
// cada respuesta (costoUsd de src/config/precios.js del bot) + el margen del
// Cliente (SaldoIA.margenPct) con usp_Bot_SaldoConsumir; si el cobro está activo
// y el saldo llega a 0, el bot deja de responder y el chat pasa a Atención Humana.
//
// Recargas: el Cliente elige cuántos dólares; se cobran en pesos (cotización del
// día) con Checkout Pro en la cuenta de Mercado Pago de Ryu (MP_SALDO_ACCESS_TOKEN).
// Se acredita con el webhook (/mercadopago/saldo/webhook) o al volver del checkout,
// lo que llegue primero: usp_Portal_SaldoRecargaAcreditar acredita una sola vez.

const API = 'https://api.mercadopago.com';
const TIMEOUT_MS = 20 * 1000;
const POR_PAGINA = 20;
const MINIMO_USD = 5;
const MAXIMO_USD = 1000;
const PAQUETES = [10, 25, 50, 100];
const REF = /^saldo-(\d{1,10})$/;
const MOTIVO_RECHAZO = {
  rejected: 'Mercado Pago rechazó el pago',
  cancelled: 'El pago se canceló',
  refunded: 'El pago se devolvió',
  charged_back: 'El pago tuvo un contracargo',
};

const recargaDisponible = () => Boolean(config.saldo.mpToken);
const num = v => Number(v || 0);

async function obtener(clienteId) {
  const r = await ejecutar('dbo.usp_Portal_SaldoObtener', { clienteId: [sql.Int, clienteId] });
  const f = r.recordset[0] || {};
  const saldoUsd = num(f.saldoUsd);
  const respuestas30 = num(f.respuestas30);
  // Cuántas respuestas más alcanzan, con el promedio de los últimos 30 días.
  const porRespuesta = respuestas30 ? num(f.consumo30Usd) / respuestas30 : 0;
  return {
    cobroActivo: Boolean(f.cobroActivo),
    saldoUsd,
    avisoUsd: num(f.avisoUsd),
    agotadoDesde: f.agotadoDesde || null,
    estado: !f.cobroActivo ? 'sin_cobro' : saldoUsd <= 0 ? 'agotado' : saldoUsd < num(f.avisoUsd) ? 'bajo' : 'ok',
    consumoHoyUsd: num(f.consumoHoyUsd),
    consumo30Usd: num(f.consumo30Usd),
    respuestas30,
    respuestasRestantes: porRespuesta > 0 && saldoUsd > 0 ? Math.floor(saldoUsd / porRespuesta) : null,
    recargaDisponible: recargaDisponible(),
    paquetes: PAQUETES,
    minimoUsd: MINIMO_USD,
    maximoUsd: MAXIMO_USD,
    // Solo para el admin (api.js lo saca para el resto).
    margenPct: num(f.margenPct),
    costo30Usd: num(f.costo30Usd),
  };
}

async function movimientos(clienteId, page = 1) {
  const r = await ejecutar('dbo.usp_Portal_SaldoMovimientos', {
    clienteId: [sql.Int, clienteId],
    offset: [sql.Int, (page - 1) * POR_PAGINA],
    limite: [sql.Int, POR_PAGINA],
  });
  const total = r.recordsets[1][0]?.total || 0;
  return {
    rows: r.recordsets[0].map(m => ({ ...m, montoUsd: num(m.montoUsd), montoArs: m.montoArs == null ? null : num(m.montoArs) })),
    total,
    page,
    pageSize: POR_PAGINA,
    totalPages: Math.max(1, Math.ceil(total / POR_PAGINA)),
    consumo: r.recordsets[2].map(d => ({ fecha: d.fecha, respuestas: d.respuestas, usd: num(d.cobradoUsd) })),
  };
}

// Pesos por dólar de hoy (la última cotización publicada).
async function cotizacionArs() {
  const hoy = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const desde = new Date(Date.now() - 10 * 86400 * 1000).toISOString().slice(0, 10);
  const { valor } = await cotizaciones.tabla(['ARS'], desde, hoy);
  const v = valor('ARS', hoy);
  if (!v) throw new Error('No hay cotización del dólar para cobrar en pesos');
  return v;
}

async function mp(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${config.saldo.mpToken}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new Error(`No se pudo conectar con Mercado Pago: ${err.message}`);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`Mercado Pago respondió ${res.status}: ${data?.message || data?.error || 'sin detalle'}`);
  return data;
}

// Crea la recarga pendiente y la preferencia de Checkout Pro. Devuelve la URL de pago.
async function crearRecarga(clienteId, { montoUsd, baseUrl, appUrl, email }) {
  const cotizacion = await cotizacionArs();
  const montoArs = Math.ceil(montoUsd * cotizacion);
  const r = await ejecutar('dbo.usp_Portal_SaldoRecargaCrear', {
    clienteId: [sql.Int, clienteId],
    montoUsd: [sql.Decimal(18, 6), montoUsd],
    montoArs: [sql.Decimal(18, 2), montoArs],
    cotizacion: [sql.Decimal(18, 4), cotizacion],
    creadoPor: [sql.NVarChar(255), email],
  });
  const id = r.recordset[0].id;
  const volver = `${baseUrl}/saldo?recarga=${id}`;
  // Mercado Pago solo llama a URLs https públicas (en la PC no hay webhook: se acredita al volver).
  const notificar = /^https:\/\//.test(appUrl || '') ? `${appUrl}/mercadopago/saldo/webhook` : undefined;
  const pref = await mp('/checkout/preferences', {
    method: 'POST',
    body: {
      items: [{ id: `saldo-ia-${montoUsd}`, title: `Saldo de IA Ryu Hub (US$ ${montoUsd})`, quantity: 1, unit_price: montoArs, currency_id: 'ARS' }],
      external_reference: `saldo-${id}`,
      back_urls: { success: volver, pending: volver, failure: volver },
      ...(/^https:\/\//.test(baseUrl) ? { auto_return: 'approved' } : {}),
      ...(notificar ? { notification_url: notificar } : {}),
      payer: email ? { email } : undefined,
      statement_descriptor: 'RYU HUB',
    },
  });
  await ejecutar('dbo.usp_Portal_SaldoRecargaPreferencia', {
    id: [sql.Int, id],
    clienteId: [sql.Int, clienteId],
    preferenciaId: [sql.NVarChar(100), String(pref.id || '')],
  });
  return { id, url: pref.init_point, montoArs, cotizacion };
}

// Mira un pago en Mercado Pago y acredita (o rechaza) la recarga a la que apunta.
// Si se pasa `clienteId`, el pago tiene que ser de una recarga de ese Cliente.
// Devuelve { clienteId, estado: 'acreditada' | 'ya_acreditada' | 'pendiente' | 'rechazada', montoUsd } o null.
async function procesarPago(pagoId, { clienteId = null, recargaId = null } = {}) {
  if (!recargaDisponible() || !/^\d{1,20}$/.test(String(pagoId))) return null;
  const pago = await mp(`/v1/payments/${pagoId}`);
  const ref = REF.exec(String(pago.external_reference || ''));
  if (!ref) return null;
  const id = Number(ref[1]);
  if (recargaId && id !== recargaId) return null;
  const r = await ejecutar('dbo.usp_Portal_SaldoRecargaObtener', { id: [sql.Int, id] });
  const recarga = r.recordset[0];
  if (!recarga || (clienteId && recarga.clienteId !== clienteId)) return null;
  const base = { clienteId: recarga.clienteId, recargaId: id, montoUsd: num(recarga.montoUsd) };

  if (pago.status === 'approved') {
    // Lo cobrado tiene que cubrir lo pedido (en pesos; un peso de tolerancia por redondeo).
    if (pago.currency_id !== 'ARS' || num(pago.transaction_amount) + 1 < num(recarga.montoArs)) {
      throw new Error(`Pago ${pagoId} no coincide con la recarga ${id}: ${pago.currency_id} ${pago.transaction_amount}`);
    }
    const a = await ejecutar('dbo.usp_Portal_SaldoRecargaAcreditar', {
      id: [sql.Int, id],
      clienteId: [sql.Int, recarga.clienteId],
      mpPagoId: [sql.NVarChar(50), String(pagoId)],
    });
    return { ...base, estado: a.recordset[0]?.acreditada ? 'acreditada' : 'ya_acreditada' };
  }
  if (['rejected', 'cancelled', 'refunded', 'charged_back'].includes(pago.status)) {
    await ejecutar('dbo.usp_Portal_SaldoRecargaRechazar', {
      id: [sql.Int, id],
      clienteId: [sql.Int, recarga.clienteId],
      mpPagoId: [sql.NVarChar(50), String(pagoId)],
      detalle: [sql.NVarChar(300), MOTIVO_RECHAZO[pago.status] || 'Mercado Pago no aprobó el pago'],
    });
    return { ...base, estado: 'rechazada' };
  }
  return { ...base, estado: recarga.estado === 'acreditada' ? 'ya_acreditada' : 'pendiente' };
}

function avisarAcreditada(r) {
  logs.info('saldo_recarga_acreditada', { clienteId: r.clienteId, detalle: { recargaId: r.recargaId, montoUsd: r.montoUsd } });
  eventos.emitir(r.clienteId, 'saldo');
}

async function ajustar(clienteId, { montoUsd, detalle, email }) {
  await ejecutar('dbo.usp_Portal_SaldoAjustar', {
    clienteId: [sql.Int, clienteId],
    montoUsd: [sql.Decimal(18, 6), montoUsd],
    detalle: [sql.NVarChar(300), detalle],
    creadoPor: [sql.NVarChar(255), email],
  });
}

async function configurar(clienteId, { cobroActivo, margenPct, avisoUsd }) {
  await ejecutar('dbo.usp_Portal_SaldoConfigurar', {
    clienteId: [sql.Int, clienteId],
    cobroActivo: [sql.Bit, cobroActivo],
    margenPct: [sql.Decimal(5, 2), margenPct],
    avisoUsd: [sql.Decimal(10, 2), avisoUsd],
  });
}

module.exports = { obtener, movimientos, crearRecarga, procesarPago, avisarAcreditada, ajustar, configurar, recargaDisponible, MINIMO_USD, MAXIMO_USD };
