const config = require('../config');
const { ejecutarBot, sql } = require('./db');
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
// Tarjeta dentro del portal (Card Payment Brick): hace falta la Public Key de la misma cuenta.
const tarjetaDisponible = () => recargaDisponible() && Boolean(config.saldo.mpPublicKey);
const montoArsDe = (montoUsd, cotizacion) => Math.ceil(montoUsd * cotizacion);
// status_detail de /v1/payments → qué decirle al Cliente.
const RECHAZO_TARJETA = {
  cc_rejected_insufficient_amount: 'La Tarjeta No Tiene Saldo Suficiente',
  cc_rejected_bad_filled_security_code: 'El Código De Seguridad No Es Correcto',
  cc_rejected_bad_filled_date: 'La Fecha De Vencimiento No Es Correcta',
  cc_rejected_bad_filled_card_number: 'El Número De Tarjeta No Es Correcto',
  cc_rejected_bad_filled_other: 'Algún Dato De La Tarjeta No Es Correcto',
  cc_rejected_call_for_authorize: 'Tu Banco Pide Que Autorices El Pago: Llamalo Y Volvé A Intentar',
  cc_rejected_card_disabled: 'La Tarjeta No Está Habilitada: Llamá Al Banco Para Activarla',
  cc_rejected_duplicated_payment: 'Ya Hiciste Un Pago Igual Hace Un Momento',
  cc_rejected_high_risk: 'Mercado Pago Rechazó El Pago Por Seguridad: Probá Con Otra Tarjeta O Con Mercado Pago',
  cc_rejected_max_attempts: 'Llegaste Al Límite De Intentos: Probá Con Otra Tarjeta',
  cc_rejected_blacklist: 'No Se Pudo Procesar El Pago Con Esa Tarjeta',
};
const num = v => Number(v || 0);

async function obtener(clienteId) {
  const r = await ejecutarBot('dbo.usp_Portal_SaldoObtener', { clienteId: [sql.Int, clienteId] });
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
    // Tarjeta en el modal: Public Key (pública) y cotización para mostrar el total en pesos.
    publicKeyTarjeta: tarjetaDisponible() ? config.saldo.mpPublicKey : null,
    cotizacionArs: recargaDisponible() ? await cotizacionArs().catch(() => null) : null,
    paquetes: PAQUETES,
    minimoUsd: MINIMO_USD,
    maximoUsd: MAXIMO_USD,
    // Solo para el admin (api.js lo saca para el resto).
    margenPct: num(f.margenPct),
    costo30Usd: num(f.costo30Usd),
  };
}

async function movimientos(clienteId, page = 1) {
  const r = await ejecutarBot('dbo.usp_Portal_SaldoMovimientos', {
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

// Cada consulta a la IA del período (SaldoConsumos, las 500 más nuevas) con sus tokens,
// lo cobrado y cómo quedó el saldo; más los totales por origen. `fecha` ya está en hora
// Argentina. El costo real de Anthropic y el margen solo van para el admin.
const PERIODO_DIAS = { 7: 7, 30: 30, 90: 90, 365: 365 };
// "15/12/2026, 10:30" (lo que espera fecha() del front). La columna ya es hora Argentina:
// mssql la trae como si fuera UTC, por eso los getters UTC.
function fechaTexto(v) {
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}, ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
// `conChats` = false: sin el número del chat (ni su nombre) para perfiles que no ven chats ni reclamos.
const ES_NUMERO_CHAT = /^\d{6,20}$/;
async function consumos(clienteId, dias = 30, { admin = false, conChats = true } = {}) {
  const n = PERIODO_DIAS[dias] || 30;
  const hoy = new Date(Date.now() - 3 * 3600 * 1000);
  hoy.setUTCHours(0, 0, 0, 0);
  const desde = new Date(hoy.getTime() - (n - 1) * 86400 * 1000);
  // Hasta mañana a las 00:00, así entra todo lo de hoy (hoy a las 00:00 lo dejaba afuera).
  const hasta = new Date(hoy.getTime() + 86400 * 1000);
  const r = await ejecutarBot('dbo.usp_Portal_SaldoConsumos', {
    clienteId: [sql.Int, clienteId],
    fechaDesde: [sql.DateTime, desde],
    fechaHasta: [sql.DateTime, hasta],
  });
  const filas = r.recordsets[0].map(c => ({
    id: Number(c.id),
    fecha: fechaTexto(c.fecha),
    origen: c.origen,
    modelo: c.modelo || '',
    userId: c.referencia && (conChats || !ES_NUMERO_CHAT.test(c.referencia)) ? c.referencia : null,
    usuario: c.usuario || null,
    tokensEntrada: num(c.tokensEntrada) + num(c.tokensCacheEscritura) + num(c.tokensCacheLectura),
    tokensSalida: num(c.tokensSalida),
    cobradoUsd: num(c.cobradoUsd),
    saldoDespuesUsd: num(c.saldoDespuesUsd),
    ...(admin ? { costoUsd: num(c.costoUsd) } : {}),
  }));
  // El bot guarda el número del chat en `referencia`: se le pone el nombre del chat.
  await require('./chatService').conNombres(clienteId, filas.filter(f => ES_NUMERO_CHAT.test(f.userId || '')));
  const totales = r.recordsets[1].reduce((t, o) => ({
    consultas: t.consultas + num(o.consultas),
    tokensEntrada: t.tokensEntrada + num(o.tokensEntrada),
    tokensSalida: t.tokensSalida + num(o.tokensSalida),
    cobradoUsd: t.cobradoUsd + num(o.cobradoUsd),
    ...(admin ? { costoUsd: t.costoUsd + num(o.costoUsd) } : {}),
  }), { consultas: 0, tokensEntrada: 0, tokensSalida: 0, cobradoUsd: 0, ...(admin ? { costoUsd: 0 } : {}) });
  return { dias: n, rows: filas, totales, truncado: totales.consultas > filas.length };
}

// Pesos por dólar de hoy (la última cotización publicada). 10 min en memoria: la pide
// GET /saldo (barra de arriba) y así el total del modal y el cobro usan el mismo valor.
let cotizacionMemo = { valor: 0, hasta: 0 };
async function cotizacionArs() {
  if (cotizacionMemo.valor && Date.now() < cotizacionMemo.hasta) return cotizacionMemo.valor;
  const v = await cotizacionFresca();
  cotizacionMemo = { valor: v, hasta: Date.now() + 10 * 60 * 1000 };
  return v;
}
async function cotizacionFresca() {
  const hoy = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const desde = new Date(Date.now() - 10 * 86400 * 1000).toISOString().slice(0, 10);
  const { valor } = await cotizaciones.tabla(['ARS'], desde, hoy);
  const v = valor('ARS', hoy);
  if (!v) throw new Error('No hay cotización del dólar para cobrar en pesos');
  return v;
}

async function mp(path, { method = 'GET', body, idempotencia } = {}) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${config.saldo.mpToken}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(idempotencia ? { 'X-Idempotency-Key': idempotencia } : {}),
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
  const montoArs = montoArsDe(montoUsd, cotizacion);
  const r = await ejecutarBot('dbo.usp_Portal_SaldoRecargaCrear', {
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
  await ejecutarBot('dbo.usp_Portal_SaldoRecargaPreferencia', {
    id: [sql.Int, id],
    clienteId: [sql.Int, clienteId],
    preferenciaId: [sql.NVarChar(100), String(pref.id || '')],
  });
  return { id, url: pref.init_point, montoArs, cotizacion };
}

// Pago con tarjeta dentro del portal (Checkout API): el Card Payment Brick tokeniza la
// tarjeta en el navegador (los datos nunca pasan por acá) y se cobra el token con
// /v1/payments en la cuenta de Ryu. El importe lo calcula el servidor: si no coincide
// con el que vio el Cliente (cambió el dólar) no se cobra.
// Devuelve { estado: 'acreditada' | 'pendiente' | 'rechazada' | 'error', mensaje }.
async function pagarConTarjeta(clienteId, { montoUsd, montoArsMostrado, tarjeta, appUrl, email }) {
  if (!tarjetaDisponible()) return { estado: 'error', mensaje: 'El Pago Con Tarjeta No Está Disponible' };
  if (!/^[A-Za-z0-9]{8,64}$/.test(tarjeta.token) || !/^[a-z_]{2,30}$/.test(tarjeta.medioDePago)) {
    return { estado: 'error', mensaje: 'Faltan Los Datos De La Tarjeta: Volvé A Cargarlos' };
  }
  const cotizacion = await cotizacionArs();
  const montoArs = montoArsDe(montoUsd, cotizacion);
  if (Math.abs(montoArs - montoArsMostrado) > 1) {
    return { estado: 'error', mensaje: `Cambió La Cotización Del Dólar: El Total Ahora Es $ ${montoArs.toLocaleString('es-AR')}. Volvé A Intentar` };
  }
  const r = await ejecutarBot('dbo.usp_Portal_SaldoRecargaCrear', {
    clienteId: [sql.Int, clienteId],
    montoUsd: [sql.Decimal(18, 6), montoUsd],
    montoArs: [sql.Decimal(18, 2), montoArs],
    cotizacion: [sql.Decimal(18, 4), cotizacion],
    creadoPor: [sql.NVarChar(255), email],
  });
  const id = r.recordset[0].id;
  const notificar = /^https:\/\//.test(appUrl || '') ? `${appUrl}/mercadopago/saldo/webhook` : undefined;
  const emisor = Number(tarjeta.emisor);
  let pago;
  try {
    pago = await mp('/v1/payments', {
      method: 'POST',
      idempotencia: `saldo-${id}-tarjeta`,
      body: {
        transaction_amount: montoArs,
        token: tarjeta.token,
        description: `Saldo de IA Ryu Hub (US$ ${montoUsd})`,
        installments: Math.max(1, Math.trunc(Number(tarjeta.cuotas)) || 1),
        payment_method_id: tarjeta.medioDePago,
        ...(Number.isInteger(emisor) && emisor > 0 ? { issuer_id: emisor } : {}),
        payer: {
          email: tarjeta.email || email,
          ...(tarjeta.numeroDocumento ? { identification: { type: tarjeta.tipoDocumento, number: tarjeta.numeroDocumento } } : {}),
        },
        external_reference: `saldo-${id}`,
        ...(notificar ? { notification_url: notificar } : {}),
        statement_descriptor: 'RYU HUB',
      },
    });
  } catch (err) {
    logs.warn('saldo_tarjeta_error', { clienteId, detalle: { recargaId: id, error: err.message } });
    await rechazar(id, clienteId, '', 'Mercado Pago no pudo procesar la tarjeta');
    return { estado: 'rechazada', mensaje: 'Mercado Pago No Pudo Procesar La Tarjeta: Revisá Los Datos O Probá Con Otra' };
  }

  if (pago.status === 'approved') {
    // Se vuelve a leer el pago y se acredita una sola vez (igual que la vuelta del checkout).
    const p = await procesarPago(String(pago.id), { clienteId, recargaId: id }).catch(() => null);
    if (p?.estado === 'acreditada') avisarAcreditada(p);
    return p && (p.estado === 'acreditada' || p.estado === 'ya_acreditada')
      ? { estado: 'acreditada', mensaje: 'Saldo Acreditado' }
      : { estado: 'pendiente', mensaje: 'El Pago Se Aprobó: Se Acredita En Unos Minutos' };
  }
  if (pago.status === 'rejected' || pago.status === 'cancelled') {
    const mensaje = RECHAZO_TARJETA[pago.status_detail] || 'La Tarjeta Fue Rechazada: Probá Con Otra O Con Mercado Pago';
    await rechazar(id, clienteId, String(pago.id || ''), mensaje);
    return { estado: 'rechazada', mensaje };
  }
  // in_process / pending: lo confirma el webhook de Mercado Pago.
  return { estado: 'pendiente', mensaje: 'Mercado Pago Está Revisando El Pago: Se Acredita Solo Apenas Lo Apruebe' };
}

function rechazar(id, clienteId, mpPagoId, detalle) {
  return ejecutarBot('dbo.usp_Portal_SaldoRecargaRechazar', {
    id: [sql.Int, id],
    clienteId: [sql.Int, clienteId],
    mpPagoId: [sql.NVarChar(50), mpPagoId],
    detalle: [sql.NVarChar(300), detalle.slice(0, 300)],
  });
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
  const r = await ejecutarBot('dbo.usp_Portal_SaldoRecargaObtener', { id: [sql.Int, id] });
  const recarga = r.recordset[0];
  if (!recarga || (clienteId && recarga.clienteId !== clienteId)) return null;
  const base = { clienteId: recarga.clienteId, recargaId: id, montoUsd: num(recarga.montoUsd) };

  if (pago.status === 'approved') {
    // Lo cobrado tiene que cubrir lo pedido (en pesos; un peso de tolerancia por redondeo).
    if (pago.currency_id !== 'ARS' || num(pago.transaction_amount) + 1 < num(recarga.montoArs)) {
      throw new Error(`Pago ${pagoId} no coincide con la recarga ${id}: ${pago.currency_id} ${pago.transaction_amount}`);
    }
    const a = await ejecutarBot('dbo.usp_Portal_SaldoRecargaAcreditar', {
      id: [sql.Int, id],
      clienteId: [sql.Int, recarga.clienteId],
      mpPagoId: [sql.NVarChar(50), String(pagoId)],
    });
    return { ...base, estado: a.recordset[0]?.acreditada ? 'acreditada' : 'ya_acreditada' };
  }
  if (['rejected', 'cancelled', 'refunded', 'charged_back'].includes(pago.status)) {
    await ejecutarBot('dbo.usp_Portal_SaldoRecargaRechazar', {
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
  // Mail a los admins (Alertas por mail). require acá: alertasMailService usa ventasService.
  require('./alertasMailService').avisarRecarga(r.clienteId, r.montoUsd);
}

async function ajustar(clienteId, { montoUsd, detalle, email }) {
  await ejecutarBot('dbo.usp_Portal_SaldoAjustar', {
    clienteId: [sql.Int, clienteId],
    montoUsd: [sql.Decimal(18, 6), montoUsd],
    detalle: [sql.NVarChar(300), detalle],
    creadoPor: [sql.NVarChar(255), email],
  });
}

async function configurar(clienteId, { cobroActivo, margenPct, avisoUsd }) {
  await ejecutarBot('dbo.usp_Portal_SaldoConfigurar', {
    clienteId: [sql.Int, clienteId],
    cobroActivo: [sql.Bit, cobroActivo],
    margenPct: [sql.Decimal(5, 2), margenPct],
    avisoUsd: [sql.Decimal(10, 2), avisoUsd],
  });
}

module.exports = { obtener, movimientos, consumos, crearRecarga, pagarConTarjeta, procesarPago, avisarAcreditada, ajustar, configurar, recargaDisponible, MINIMO_USD, MAXIMO_USD };
