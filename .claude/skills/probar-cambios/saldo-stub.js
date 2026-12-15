// Saldo de IA en memoria: los procedures usp_Portal_Saldo* / usp_Bot_Saldo* y un
// Mercado Pago falso (Checkout Pro) por global.fetch. Lo carga fake-server.js.
// Cliente 1: cobro activo con US$ 3,20 (saldo bajo) y consumo de 30 días; Cliente 2 sin fila.
// La preferencia devuelve como init_point la vuelta directa a /saldo con el pago
// aprobado (id 9000 + recargaId); un monto de US$ 13 sale rechazado.
// GET :3198 no hace falta: POST /mercadopago/saldo/webhook con { type:'payment', data:{ id } } también acredita.
module.exports = function saldoStub({ spFalsos }) {
  const filas = arr => ({ recordset: arr, recordsets: [arr], rowsAffected: [arr.length] });
  const ahora = () => new Date().toLocaleString('es-AR', { hour12: false }).replace(/(\d+)\/(\d+)\/(\d+)/, (m, d, mm, a) => `${d.padStart(2, '0')}/${mm.padStart(2, '0')}/${a}`);
  const saldos = new Map([[1, { saldoUsd: 3.2, cobroActivo: true, margenPct: 20, avisoUsd: 5, agotadoDesde: null }]]);
  const movs = [{ id: 1, clienteId: 1, tipo: 'ajuste', estado: 'acreditada', montoUsd: 10, montoArs: null, detalle: 'Regalo de bienvenida', creadoPor: 'admin@test.com', fecha: '01/12/2026, 10:00:00' }];
  const consumo = [];
  for (let i = 0; i < 30; i++) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    consumo.push({ clienteId: 1, fecha: d, respuestas: 20 + (i % 7) * 3, costoUsd: 0.12 + (i % 5) * 0.02, cobradoUsd: (0.12 + (i % 5) * 0.02) * 1.2 });
  }
  const hoy = new Date().toISOString().slice(0, 10);
  const de30 = c => consumo.filter(x => x.clienteId === c);

  spFalsos['dbo.usp_Portal_SaldoObtener'] = ({ clienteId }) => {
    const s = saldos.get(clienteId);
    const c = de30(clienteId);
    return filas([{
      cobroActivo: s?.cobroActivo || false, saldoUsd: s?.saldoUsd || 0, margenPct: s?.margenPct ?? 20, avisoUsd: s?.avisoUsd ?? 5, agotadoDesde: s?.agotadoDesde || null,
      consumoHoyUsd: c.filter(x => x.fecha === hoy).reduce((a, x) => a + x.cobradoUsd, 0),
      consumo30Usd: c.reduce((a, x) => a + x.cobradoUsd, 0),
      costo30Usd: c.reduce((a, x) => a + x.costoUsd, 0),
      respuestas30: c.reduce((a, x) => a + x.respuestas, 0),
    }]);
  };
  spFalsos['dbo.usp_Portal_SaldoMovimientos'] = ({ clienteId, offset, limite }) => {
    const mios = movs.filter(m => m.clienteId === clienteId).sort((a, b) => b.id - a.id);
    const pagina = mios.slice(offset, offset + limite);
    const dias = de30(clienteId).map(x => ({ fecha: x.fecha, respuestas: x.respuestas, cobradoUsd: x.cobradoUsd })).reverse();
    return { recordset: pagina, recordsets: [pagina, [{ total: mios.length }], dias] };
  };
  spFalsos['dbo.usp_Portal_SaldoRecargaCrear'] = ({ clienteId, montoUsd, montoArs, cotizacion, creadoPor }) => {
    const id = movs.length + 1;
    movs.push({ id, clienteId, tipo: 'recarga', estado: 'pendiente', montoUsd, montoArs, cotizacion, creadoPor, detalle: null, fecha: ahora() });
    return filas([{ id }]);
  };
  spFalsos['dbo.usp_Portal_SaldoRecargaPreferencia'] = ({ id, preferenciaId }) => { const m = movs.find(x => x.id === id); if (m) m.mpPreferenciaId = preferenciaId; return filas([]); };
  spFalsos['dbo.usp_Portal_SaldoRecargaObtener'] = ({ id }) => filas(movs.filter(m => m.id === id && m.tipo === 'recarga'));
  spFalsos['dbo.usp_Portal_SaldoRecargaAcreditar'] = ({ id, clienteId, mpPagoId }) => {
    const m = movs.find(x => x.id === id && x.clienteId === clienteId && ['pendiente', 'rechazada'].includes(x.estado));
    if (!m) return filas([{ acreditada: false, montoUsd: null }]);
    m.estado = 'acreditada'; m.mpPagoId = mpPagoId;
    const s = saldos.get(clienteId) || { saldoUsd: 0, cobroActivo: true, margenPct: 20, avisoUsd: 5 };
    s.saldoUsd += m.montoUsd; saldos.set(clienteId, s);
    return filas([{ acreditada: true, montoUsd: m.montoUsd }]);
  };
  spFalsos['dbo.usp_Portal_SaldoRecargaRechazar'] = ({ id, clienteId, detalle }) => {
    const m = movs.find(x => x.id === id && x.clienteId === clienteId && x.estado === 'pendiente');
    if (m) { m.estado = 'rechazada'; m.detalle = detalle; }
    return filas([]);
  };
  spFalsos['dbo.usp_Portal_SaldoAjustar'] = ({ clienteId, montoUsd, detalle, creadoPor }) => {
    const s = saldos.get(clienteId) || { saldoUsd: 0, cobroActivo: false, margenPct: 20, avisoUsd: 5 };
    s.saldoUsd += montoUsd; saldos.set(clienteId, s);
    movs.push({ id: movs.length + 1, clienteId, tipo: 'ajuste', estado: 'acreditada', montoUsd, montoArs: null, detalle, creadoPor, fecha: ahora() });
    return filas([]);
  };
  spFalsos['dbo.usp_Portal_SaldoConfigurar'] = ({ clienteId, cobroActivo, margenPct, avisoUsd }) => {
    const s = saldos.get(clienteId) || { saldoUsd: 0 };
    saldos.set(clienteId, { ...s, cobroActivo, margenPct, avisoUsd });
    return filas([]);
  };

  // Mercado Pago falso.
  const pagos = new Map(); // pagoId -> pago
  const previo = global.fetch;
  global.fetch = async (url, init = {}) => {
    const u = String(url);
    if (!u.startsWith('https://api.mercadopago.com/')) return previo(url, init);
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (u.endsWith('/checkout/preferences')) {
      const b = JSON.parse(init.body);
      const recargaId = Number(b.external_reference.split('-')[1]);
      const pagoId = String(9000 + recargaId);
      const rechazado = /US\$ 13\)/.test(b.items[0].title);
      pagos.set(pagoId, { id: Number(pagoId), status: rechazado ? 'rejected' : 'approved', status_detail: rechazado ? 'cc_rejected_insufficient_amount' : 'accredited', currency_id: 'ARS', transaction_amount: b.items[0].unit_price, external_reference: b.external_reference });
      const vuelta = `${b.back_urls.success}&payment_id=${pagoId}&status=${rechazado ? 'rejected' : 'approved'}`;
      return json(201, { id: `pref-${recargaId}`, init_point: vuelta });
    }
    const m = /\/v1\/payments\/(\d+)$/.exec(u);
    if (m) return pagos.has(m[1]) ? json(200, pagos.get(m[1])) : json(404, { message: 'Payment not found' });
    return json(404, { message: 'not found' });
  };
  return { saldos, movs };
};
