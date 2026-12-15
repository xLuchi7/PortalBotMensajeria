// API del Saldo de IA contra el fake-server (:3197).
const B = 'http://localhost:3197';
let fallas = 0;
const check = (ok, txt, extra = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${txt}${ok ? '' : ' ' + extra}`); if (!ok) fallas++; };

async function sesion(email, password) {
  const r = await fetch(`${B}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal' }, body: JSON.stringify({ email, password }) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  return async (path, { method = 'GET', body } = {}) => {
    const res = await fetch(`${B}/api${path}`, { method, headers: { cookie, 'Content-Type': 'application/json', 'X-Requested-With': 'portal' }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
}

(async () => {
  for (let i = 0; i < 40; i++) { try { await fetch(`${B}/api/sesion`); break; } catch { await new Promise(r => setTimeout(r, 500)); } }
  const cli = await sesion('cliente@test.com', 'cliente');
  let r = await cli('/clientes/1/saldo');
  check(r.status === 200 && r.data.estado === 'bajo' && r.data.saldoUsd === 3.2, 'cliente ve saldo bajo', JSON.stringify(r.data));
  check(r.data.margenPct === undefined && r.data.costo30Usd === undefined, 'cliente no ve margen ni costo');
  check(r.data.respuestasRestantes > 0, 'estima respuestas restantes', r.data.respuestasRestantes);
  r = await cli('/clientes/2/saldo');
  check(r.status === 403 || r.status === 404, 'cliente no ve saldo de otro Cliente', r.status);

  r = await cli('/clientes/1/saldo/recarga', { method: 'POST', body: { montoUsd: 2 } });
  check(r.status === 400, 'monto mínimo', r.status);
  r = await cli('/clientes/1/saldo/recarga', { method: 'POST', body: { montoUsd: 25 } });
  check(r.status === 200 && /payment_id=/.test(r.data.url), 'crea recarga y devuelve URL de MP', JSON.stringify(r.data));
  const u = new URL(r.data.url);
  const recarga = u.searchParams.get('recarga'); const pago = u.searchParams.get('payment_id');
  r = await cli(`/clientes/1/saldo/recarga/${recarga}/verificar`, { method: 'POST', body: { pagoId: pago } });
  check(r.status === 200 && r.data.estado === 'acreditada', 'verifica y acredita', JSON.stringify(r.data));
  r = await cli(`/clientes/1/saldo/recarga/${recarga}/verificar`, { method: 'POST', body: { pagoId: pago } });
  check(r.status === 200, 'segunda verificación no duplica (responde ok)');
  r = await cli('/clientes/1/saldo');
  check(Math.abs(r.data.saldoUsd - 28.2) < 1e-6 && r.data.estado === 'ok', 'saldo = 3,20 + 25 una sola vez', r.data.saldoUsd);

  // Webhook (sin sesión ni CSRF) sobre una recarga nueva.
  r = await cli('/clientes/1/saldo/recarga', { method: 'POST', body: { montoUsd: 10 } });
  const p2 = new URL(r.data.url).searchParams.get('payment_id');
  const w = await fetch(`${B}/mercadopago/saldo/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'payment', data: { id: p2 } }) });
  check(w.status === 200, 'webhook responde 200');
  await new Promise(x => setTimeout(x, 300));
  r = await cli('/clientes/1/saldo');
  check(Math.abs(r.data.saldoUsd - 38.2) < 1e-6, 'webhook acredita', r.data.saldoUsd);

  // Rechazado.
  r = await cli('/clientes/1/saldo/recarga', { method: 'POST', body: { montoUsd: 13 } });
  const u3 = new URL(r.data.url);
  r = await cli(`/clientes/1/saldo/recarga/${u3.searchParams.get('recarga')}/verificar`, { method: 'POST', body: { pagoId: u3.searchParams.get('payment_id') } });
  check(r.status === 400 && r.data.estado === 'rechazada', 'pago rechazado', JSON.stringify(r.data));
  // Pago de otra recarga contra este id: no.
  r = await cli(`/clientes/1/saldo/recarga/1/verificar`, { method: 'POST', body: { pagoId: pago } });
  check(r.status === 404, 'pago no coincide con la recarga → 404', r.status);

  r = await cli('/clientes/1/saldo/movimientos');
  check(r.status === 200 && r.data.rows.length === 4 && r.data.rows.some(m => m.estado === 'rechazada'), 'movimientos', JSON.stringify(r.data.rows.map(m => m.estado)));

  r = await cli('/clientes/1/saldo/ajuste', { method: 'POST', body: { montoUsd: 5, detalle: 'x' } });
  check(r.status === 403, 'cliente no puede ajustar', r.status);
  r = await cli('/clientes/1/saldo/config', { method: 'POST', body: { cobroActivo: false, margenPct: 0, avisoUsd: 0 } });
  check(r.status === 403, 'cliente no puede configurar', r.status);

  const ven = await sesion('vendedor@test.com', 'vendedor123');
  r = await ven('/clientes/1/saldo');
  check(r.status === 200, 'vendedor ve el saldo de la barra', r.status);
  r = await ven('/clientes/1/saldo/movimientos');
  check(r.status === 403, 'vendedor sin módulo saldo no ve movimientos', r.status);
  r = await ven('/clientes/1/saldo/recarga', { method: 'POST', body: { montoUsd: 25 } });
  check(r.status === 403, 'vendedor no recarga', r.status);

  const adm = await sesion('admin@test.com', 'admin');
  r = await adm('/clientes/1/saldo');
  check(r.data.margenPct === 20 && r.data.costo30Usd > 0, 'admin ve margen y costo');
  r = await adm('/clientes/2/saldo/ajuste', { method: 'POST', body: { montoUsd: 10, detalle: 'Regalo' } });
  check(r.status === 200, 'admin carga saldo al Cliente 2', JSON.stringify(r.data));
  r = await adm('/clientes/2/saldo/config', { method: 'POST', body: { cobroActivo: true, margenPct: 15, avisoUsd: 3 } });
  check(r.status === 200, 'admin configura cobro', JSON.stringify(r.data));
  r = await adm('/clientes/2/saldo');
  check(r.data.cobroActivo && r.data.saldoUsd === 10 && r.data.margenPct === 15, 'config aplicada', JSON.stringify(r.data));
  console.log(fallas ? `${fallas} FALLAS` : 'TODO OK');
})();
