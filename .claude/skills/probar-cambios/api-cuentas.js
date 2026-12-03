// Prueba de la API de la Fase 1 contra fake-server (:3197).
const BASE = 'http://localhost:3197/api';
let fallas = 0;
const ok = (nombre, cond, extra = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${nombre}${cond ? '' : ` ${extra}`}`); if (!cond) fallas++; };

function sesion() {
  let cookie = '';
  return async (ruta, { method = 'GET', body } = {}) => {
    const r = await fetch(BASE + ruta, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal', ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    let data = null;
    try { data = await r.json(); } catch { /* vacío */ }
    return { status: r.status, data };
  };
}

(async () => {
  const admin = sesion();
  let r = await admin('/login', { method: 'POST', body: { email: 'admin@test.com', password: 'admin' } });
  ok('login admin', r.status === 200);
  r = await admin('/sesion');
  ok('sesion sin cliente activo', r.data.clienteActivo === null, JSON.stringify(r.data));

  r = await admin('/admin/cliente-activo', { method: 'POST', body: { clienteId: 2 } });
  ok('elegir cliente 2', r.status === 200 && r.data.clienteActivo === 2, JSON.stringify(r.data));
  r = await admin('/sesion');
  ok('sesion recuerda cliente 2', r.data.clienteActivo === 2);
  r = await admin('/admin/cliente-activo', { method: 'POST', body: { clienteId: 999 } });
  ok('cliente inexistente 404', r.status === 404);
  r = await admin('/admin/cliente-activo', { method: 'POST', body: { clienteId: 'abc' } });
  ok('cliente inválido 400', r.status === 400);

  // Alta sin teléfono, con invitación
  r = await admin('/clientes', { method: 'POST', body: { razonSocial: 'Nuevo SA', cuit: '30111222333', email: 'Dueno@Nuevo.com', zonaHoraria: 'Argentina Standard Time' } });
  ok('alta cliente sin teléfono', r.status === 200 && r.data.invitacion?.link?.includes('/activar/'), JSON.stringify(r.data));
  const link = r.data.invitacion?.link || '';
  const token = link.split('/activar/')[1];
  ok('email normalizado', r.data.invitacion?.email === 'dueno@nuevo.com', r.data.invitacion?.email);
  r = await admin('/clientes', { method: 'POST', body: { razonSocial: 'Otro', cuit: '30999', email: 'dueno@nuevo.com' } });
  ok('email duplicado 409', r.status === 409 && /Usuario/.test(r.data.mensaje), JSON.stringify(r.data));
  r = await admin('/clientes', { method: 'POST', body: { razonSocial: 'Sin mail', cuit: '30888' } });
  ok('alta sin email 400', r.status === 400);

  // Público: activar
  const anon = sesion();
  r = await anon('/publico/invitacion/' + token);
  ok('leer invitación', r.status === 200 && r.data.invitacion.email === 'dueno@nuevo.com' && r.data.invitacion.tipo === 'activar', JSON.stringify(r.data));
  r = await anon('/login', { method: 'POST', body: { email: 'dueno@nuevo.com', password: 'cualquiera123' } });
  ok('invitado no puede loguearse antes de activar', r.status === 401);
  r = await anon('/publico/invitacion/' + token, { method: 'POST', body: { password: 'corta' } });
  ok('password corta 400', r.status === 400);
  r = await anon('/publico/invitacion/' + token, { method: 'POST', body: { password: 'una-frase-larga' } });
  ok('activar cuenta', r.status === 200 && r.data.usuario?.email === 'dueno@nuevo.com', JSON.stringify(r.data));
  const nuevoClienteId = r.data.usuario?.clienteId;
  r = await anon('/sesion');
  ok('queda logueado', r.data.usuario?.email === 'dueno@nuevo.com' && r.data.clienteActivo === null);
  r = await anon('/publico/invitacion/' + token, { method: 'POST', body: { password: 'otra-frase-larga' } });
  ok('token reusado 404', r.status === 404);
  r = await anon(`/clientes/${nuevoClienteId}/onboarding`);
  ok('onboarding del nuevo', r.status === 200 && r.data.total === 5 && r.data.pasos[0].hecho === false, JSON.stringify(r.data));
  r = await anon('/clientes/1/onboarding');
  ok('no ve onboarding de otro cliente (403)', r.status === 403);
  r = await anon('/admin/cliente-activo', { method: 'POST', body: { clienteId: 1 } });
  ok('cliente no puede elegir cliente activo (403)', r.status === 403);

  // Recuperar
  const otro = sesion();
  r = await otro('/publico/recuperar', { method: 'POST', body: { email: 'cliente@test.com' } });
  ok('recuperar responde ok', r.status === 200);
  r = await otro('/publico/recuperar', { method: 'POST', body: { email: 'noexiste@test.com' } });
  ok('recuperar email inexistente igual ok', r.status === 200);
  await new Promise(res => setTimeout(res, 300));
  const ultimo = await (await fetch('http://localhost:3198/ultimo-link')).text();
  ok('link de reset generado', ultimo.includes('/recuperar/'), ultimo);
  const tokenReset = ultimo.split('/recuperar/')[1];
  r = await otro('/publico/invitacion/' + tokenReset);
  ok('leer link reset', r.data?.invitacion?.tipo === 'reset', JSON.stringify(r.data));
  r = await otro('/publico/invitacion/' + tokenReset, { method: 'POST', body: { password: 'cliente-nueva-1' } });
  ok('reset contraseña', r.status === 200);
  r = await sesion()('/login', { method: 'POST', body: { email: 'cliente@test.com', password: 'cliente-nueva-1' } });
  ok('login con contraseña nueva', r.status === 200);

  // Reenviar invitación desde admin (cliente 2 sin usuario, sin email → 400)
  r = await admin('/clientes/2/invitacion', { method: 'POST' });
  ok('invitar cliente sin email 400', r.status === 400, JSON.stringify(r.data));
  r = await admin('/clientes/1/invitacion', { method: 'POST' });
  ok('invitar dueño existente → reset', r.status === 200 && r.data.invitacion.tipo === 'reset', JSON.stringify(r.data));

  // Editar: teléfono no se puede vaciar
  r = await admin('/clientes/1', { method: 'PUT', body: { razonSocial: 'Cliente de Prueba', cuit: '20123456789', telefono: '', email: 'prueba@test.com', zonaHoraria: 'Montevideo Standard Time' } });
  ok('no vaciar teléfono 400', r.status === 400, JSON.stringify(r.data));

  console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo OK');
  process.exit(fallas ? 1 : 0);
})();
