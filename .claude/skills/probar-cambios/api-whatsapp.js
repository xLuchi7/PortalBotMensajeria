// API de WhatsApp (Embedded Signup + plantillas) contra el fake-server.
const BASE = 'http://localhost:3197/api';
let resultado = true;
const check = (c, m, extra) => { console.log(c ? 'OK  ' : 'FAIL', m, c ? '' : JSON.stringify(extra ?? '')); if (!c) resultado = false; };

async function sesion(email, password) {
  let cookie = '';
  const llamar = async (ruta, { method = 'GET', body } = {}) => {
    const r = await fetch(BASE + ruta, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal', cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    let data = null;
    try { data = await r.json(); } catch {}
    return { status: r.status, data };
  };
  const l = await llamar('/login', { method: 'POST', body: { email, password } });
  if (l.status !== 200) throw new Error('login ' + email + ' ' + l.status);
  return llamar;
}

(async () => {
  const cli = await sesion('cliente@test.com', 'cliente'); // Cliente 1
  const adm = await sesion('admin@test.com', 'admin');

  let r = await cli('/clientes/1/whatsapp');
  check(r.status === 200 && r.data.conexion && r.data.conexion.propia === false, 'estado cliente 1 (conectado por Ryu)', r.data);
  check(!('tokenEnc' in (r.data.conexion || {})) && !JSON.stringify(r.data).includes('TOKEN'), 'no expone tokens');

  r = await cli('/clientes/2/whatsapp');
  check(r.status === 403, 'cliente no ve WhatsApp de otro', r.status);

  r = await adm('/clientes/2/whatsapp');
  check(r.status === 200 && r.data.conexion === null && r.data.configurado, 'admin: cliente 2 sin conexión', r.data);

  r = await adm('/clientes/2/whatsapp/plantillas');
  check(r.status === 200 && r.data.conectado === false && r.data.sistema.length === 4, 'plantillas sin conexión', r.data);

  r = await adm('/clientes/2/whatsapp/plantillas', { method: 'POST', body: { nombre: 'x', categoria: 'MARKETING', cuerpo: 'hola' } });
  check(r.status === 400 && /Conectá/.test(r.data.mensaje), 'crear sin conexión → 400', r.data);

  r = await adm('/clientes/2/whatsapp/conectar', { method: 'POST', body: { code: 'corto', wabaId: '12345', phoneNumberId: '67890' } });
  check(r.status === 400, 'code inválido → 400', r.data);

  r = await adm('/clientes/2/whatsapp/conectar', { method: 'POST', body: { code: 'codigo-largo-ok', wabaId: 'abc', phoneNumberId: '67890' } });
  check(r.status === 400 && /Número/.test(r.data.mensaje), 'waba inválida → 400', r.data);

  r = await adm('/clientes/2/whatsapp/conectar', { method: 'POST', body: { code: 'codigo-largo-ok', wabaId: '55555', phoneNumberId: '200100' } });
  check(r.status === 400 && /Otro Negocio/.test(r.data.mensaje), 'número de otro cliente → 400', r.data);

  r = await adm('/clientes/2/whatsapp/conectar', { method: 'POST', body: { code: 'codigo-largo-ok', wabaId: '55555', phoneNumberId: '77777' } });
  check(r.status === 200 && r.data.ok && r.data.tipo === 'success' && r.data.estado.conexion.propia, 'conecta', r.data);

  r = await adm('/clientes/2/whatsapp/plantillas');
  check(r.data.conectado && r.data.plantillas.length === 4, 'plantillas del sistema creadas solas', r.data.plantillas?.map(p => p.nombre));

  r = await adm('/clientes/2/whatsapp/plantillas/sistema', { method: 'POST' });
  check(r.status === 200 && /Ya Tenés/.test(r.data.mensaje), 'sistema: ya están todas', r.data);

  const mala = (body, re, m) => adm('/clientes/2/whatsapp/plantillas', { method: 'POST', body }).then(x => check(x.status === 400 && re.test(x.data.mensaje), m, x.data));
  await mala({ nombre: 'Promo Verano!', categoria: 'MARKETING', cuerpo: 'Hola' }, /Minúsculas/, 'nombre inválido');
  await mala({ nombre: 'promo', categoria: 'OTRA', cuerpo: 'Hola' }, /Marketing/, 'categoría inválida');
  await mala({ nombre: 'promo', categoria: 'MARKETING', cuerpo: 'Hola {{2}} che' , ejemplos: ['a'] }, /En Orden/, 'variables fuera de orden');
  await mala({ nombre: 'promo', categoria: 'MARKETING', cuerpo: '{{1}} hola che', ejemplos: ['a'] }, /Empezar Ni Terminar/, 'empieza con variable');
  await mala({ nombre: 'promo', categoria: 'MARKETING', cuerpo: 'hola che {{1}}.', ejemplos: ['a'] }, /Empezar Ni Terminar/, 'termina con variable');
  await mala({ nombre: 'promo', categoria: 'MARKETING', cuerpo: 'hola {{1}} che' }, /Ejemplo/, 'falta ejemplo');
  await mala({ nombre: 'promo', categoria: 'MARKETING', cuerpo: 'hola {{1}} che', ejemplos: ['a'], botones: [{ tipo: 'URL', texto: 'Ver', url: 'http://x.com' }] }, /https/, 'botón url sin https');

  r = await adm('/clientes/2/whatsapp/plantillas', { method: 'POST', body: { nombre: 'promo_verano', categoria: 'MARKETING', cuerpo: '¡Hola {{1}}! Tenés {{2}} off hoy.', ejemplos: ['María', '20%'], botones: [{ tipo: 'URL', texto: 'Ver', url: 'https://x.com' }, { tipo: 'QUICK_REPLY', texto: '' }] } });
  check(r.status === 200 && /Revisión/.test(r.data.mensaje), 'crea plantilla', r.data);

  r = await adm('/clientes/2/whatsapp/plantillas', { method: 'POST', body: { nombre: 'promo_verano', categoria: 'MARKETING', cuerpo: 'Hola che', ejemplos: [] } });
  check(r.status === 400 && /Ya Existe/.test(r.data.mensaje), 'duplicada → mensaje claro', r.data);

  r = await adm('/clientes/2/whatsapp/plantillas/alerta_revision', { method: 'DELETE' });
  check(r.status === 400 && /Sistema/.test(r.data.mensaje), 'no borra las del sistema', r.data);

  r = await adm('/clientes/2/whatsapp/plantillas/..%2Fx', { method: 'DELETE' });
  check(r.status === 400, 'nombre inválido al borrar', r.status);

  r = await adm('/clientes/2/whatsapp/plantillas/promo_verano', { method: 'DELETE' });
  check(r.status === 200, 'borra', r.data);
  r = await adm('/clientes/2/whatsapp/plantillas');
  check(!r.data.plantillas.some(p => p.nombre === 'promo_verano'), 'ya no está');

  // Registro fallido → pendiente (aviso)
  r = await cli('/clientes/1/whatsapp/conectar', { method: 'POST', body: { code: 'codigo-largo-ok', wabaId: '100100', phoneNumberId: '99912' } });
  check(r.status === 200 && r.data.tipo === 'warning' && r.data.estado.conexion.estado === 'pendiente', 'registro fallido → pendiente', r.data);

  // Límite por cliente
  let ultimo;
  for (let i = 0; i < 35; i++) ultimo = await cli('/clientes/1/whatsapp/plantillas/sistema', { method: 'POST' });
  check(ultimo.status === 429, 'límite de acciones por cliente', ultimo.status);

  console.log(resultado ? 'TODO OK' : 'HAY FALLAS');
})().catch(e => { console.error(e); process.exit(1); });
