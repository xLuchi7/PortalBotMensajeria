// API de Formularios de WhatsApp (Flows) contra el fake-server.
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

const reclamo = {
  nombre: 'Reclamo', categoria: 'soporte', titulo: 'Contanos qué pasó', intro: 'Te respondemos por acá.',
  mensaje: 'Completá este formulario 👇', botonAbrir: 'Hacer reclamo', botonEnviar: 'Enviar reclamo',
  campos: [
    { tipo: 'texto', etiqueta: 'Número de pedido', requerido: true },
    { tipo: 'lista', etiqueta: 'Motivo', requerido: true, opciones: ['Llegó dañado', 'No llegó', ''] },
    { tipo: 'fecha', etiqueta: '¿Cuándo lo recibiste?', requerido: false },
    { tipo: 'varias', etiqueta: 'Qué querés', requerido: false, opciones: ['Cambio', 'Devolución'] },
    { tipo: 'parrafo', etiqueta: 'Contanos qué pasó', requerido: true },
  ],
};

(async () => {
  const cli = await sesion('cliente@test.com', 'cliente'); // Cliente 1 (WABA 100100)
  const adm = await sesion('admin@test.com', 'admin');

  let r = await cli('/clientes/1/whatsapp/formularios');
  check(r.status === 200 && r.data.conectado && r.data.formularios.length === 0, 'lista vacía', r.data);
  r = await adm('/clientes/2/whatsapp/formularios');
  check(r.status === 200 && r.data.conectado === false, 'cliente 2 sin WhatsApp', r.data);
  r = await cli('/clientes/2/whatsapp/formularios');
  check(r.status === 403, 'no ve los de otro', r.status);

  // Validaciones
  const malo = async (cambio, texto) => {
    const x = await cli('/clientes/1/whatsapp/formularios', { method: 'POST', body: { ...reclamo, ...cambio } });
    check(x.status === 400 && x.data.mensaje.includes(texto), `valida: ${texto}`, x.data);
  };
  await malo({ nombre: '' }, 'Nombre');
  await malo({ titulo: 'x'.repeat(31) }, '30 Caracteres');
  await malo({ campos: [] }, 'Al Menos Un Campo');
  await malo({ campos: [{ tipo: 'texto', etiqueta: 'x'.repeat(21) }] }, '20 Caracteres');
  await malo({ campos: [{ tipo: 'lista', etiqueta: 'Motivo', opciones: ['Uno'] }] }, '2 Opciones');
  await malo({ campos: [{ tipo: 'texto', etiqueta: 'A' }, { tipo: 'texto', etiqueta: 'a' }] }, 'Dos Campos');
  await malo({ campos: [{ tipo: 'raro', etiqueta: 'A' }] }, 'Tipo');
  await malo({ campos: Array.from({ length: 16 }, (_, i) => ({ tipo: 'texto', etiqueta: `C${i}` })) }, '15 Campos');
  await malo({ botonAbrir: 'x'.repeat(21) }, 'Abrirlo');

  // Crear borrador
  r = await cli('/clientes/1/whatsapp/formularios', { method: 'POST', body: reclamo });
  check(r.status === 200 && r.data.flowId && !r.data.publicado && r.data.tipo === 'success', 'crea borrador', r.data);
  const id1 = r.data.flowId;

  // Flow JSON generado
  const json = await (await fetch('http://localhost:3198/ultimo-flow-json')).json();
  const pantalla = json.screens?.[0];
  const hijos = pantalla?.layout?.children || [];
  check(json.version && pantalla.id === 'FORMULARIO' && pantalla.terminal === true && pantalla.title === 'Contanos qué pasó', 'flow json: pantalla', json);
  check(hijos[0].type === 'TextBody' && hijos.at(-1).type === 'Footer' && hijos.at(-1).label === 'Enviar reclamo', 'flow json: intro + footer', hijos);
  const lista = hijos.find(h => h.type === 'Dropdown');
  check(lista && lista['data-source'].length === 2 && lista['data-source'][0].id === 'o1', 'flow json: opciones vacías se descartan', lista);
  check(hijos.find(h => h.type === 'TextInput')['input-type'] === 'text' && hijos.find(h => h.type === 'DatePicker').required === false, 'flow json: tipos y requerido');
  check(hijos.at(-1)['on-click-action'].name === 'complete' && hijos.at(-1)['on-click-action'].payload.campo_5 === '${form.campo_5}', 'flow json: payload', hijos.at(-1));

  r = await cli('/clientes/1/whatsapp/formularios');
  const f1 = r.data.formularios.find(f => f.flowId === id1);
  check(f1 && f1.estado === 'DRAFT' && f1.definicion?.campos.length === 5, 'lista con definición', r.data);

  // Editar borrador
  r = await cli(`/clientes/1/whatsapp/formularios/${id1}`, { method: 'PUT', body: { ...reclamo, titulo: 'Reclamo nuevo' } });
  check(r.status === 200, 'edita borrador', r.data);

  // Con errores de Meta: guarda pero no publica
  r = await cli('/clientes/1/whatsapp/formularios', { method: 'POST', body: { ...reclamo, nombre: 'Errores prueba', publicar: true } });
  check(r.status === 200 && r.data.tipo === 'warning' && r.data.errores.length === 1 && !r.data.publicado, 'errores de Meta → aviso, sin publicar', r.data);
  const idErr = r.data.flowId;
  r = await cli(`/clientes/1/whatsapp/formularios/${idErr}/publicar`, { method: 'POST' });
  check(r.status === 400, 'no publica con errores', r.data);

  // Nombre repetido
  r = await cli('/clientes/1/whatsapp/formularios', { method: 'POST', body: reclamo });
  check(r.status === 400 && /Ese Nombre/.test(r.data.mensaje), 'nombre repetido', r.data);

  // Publicar
  r = await cli(`/clientes/1/whatsapp/formularios/${id1}/publicar`, { method: 'POST' });
  check(r.status === 200, 'publica', r.data);
  r = await cli(`/clientes/1/whatsapp/formularios/${id1}`, { method: 'PUT', body: reclamo });
  check(r.status === 400 && /Duplicalo/.test(r.data.mensaje), 'publicado no se edita', r.data);

  r = await cli('/clientes/1/whatsapp/formularios/publicados');
  check(r.data.formularios.length === 1 && r.data.formularios[0].flowId === id1, 'publicados', r.data);

  r = await cli(`/clientes/1/whatsapp/formularios/${id1}/vista-previa`);
  check(r.status === 200 && /preview/.test(r.data.url), 'vista previa', r.data);

  // Ids ajenos / inválidos
  r = await cli('/clientes/1/whatsapp/formularios/999999/publicar', { method: 'POST' });
  check(r.status === 400 && /No Encontrado/.test(r.data.mensaje), 'flow inexistente', r.data);
  r = await cli('/clientes/1/whatsapp/formularios/abc/publicar', { method: 'POST' });
  check(r.status === 400, 'flow id inválido', r.data);

  // Mandar desde el chat
  r = await cli('/clientes/1/chats/5491132101982/formulario', { method: 'POST', body: { flowId: id1 } });
  check(r.status === 200 && r.data.mensaje === 'Formulario Enviado', 'manda formulario al chat', r.data);
  r = await cli('/clientes/1/chats/5491132101982/formulario', { method: 'POST', body: { flowId: idErr } });
  check(r.status === 400 && /Publicá/.test(r.data.mensaje), 'borrador no se manda', r.data);
  r = await cli('/clientes/1/chats/5490000000000/formulario', { method: 'POST', body: { flowId: id1 } });
  check(r.status === 404, 'chat inexistente', r.data);

  // Plantilla con botón de formulario
  const plantilla = { nombre: 'promo_form', categoria: 'MARKETING', cuerpo: 'Hola {{1}}, completá esto por favor.', ejemplos: ['María'], idioma: 'es_AR' };
  r = await cli('/clientes/1/whatsapp/plantillas', { method: 'POST', body: { ...plantilla, botones: [{ tipo: 'FLOW', texto: 'Completar', flowId: idErr }] } });
  check(r.status === 400 && /Publicado/.test(r.data.mensaje), 'plantilla: formulario no publicado', r.data);
  r = await cli('/clientes/1/whatsapp/plantillas', { method: 'POST', body: { ...plantilla, botones: [{ tipo: 'FLOW', texto: 'Completar', flowId: id1 }, { tipo: 'QUICK_REPLY', texto: 'No' }] } });
  check(r.status === 400 && /Va Solo/.test(r.data.mensaje), 'plantilla: botón formulario va solo', r.data);
  r = await cli('/clientes/1/whatsapp/plantillas', { method: 'POST', body: { ...plantilla, botones: [{ tipo: 'FLOW', texto: 'Completar', flowId: id1 }] } });
  check(r.status === 200, 'plantilla con botón de formulario', r.data);
  r = await cli('/clientes/1/whatsapp/plantillas');
  const pf = r.data.plantillas.find(p => p.nombre === 'promo_form');
  check(pf?.botones?.[0]?.tipo === 'FLOW' && pf.botones[0].flowId === id1, 'plantilla guarda el formulario', pf);

  // Respuestas
  const respuesta = JSON.stringify({ flow_token: `ryu_${id1}`, campo_1: '#1024', campo_2: 'o2', campo_3: '2026-12-01', campo_4: ['o1', 'o2'], campo_5: 'Nunca llegó' });
  await fetch(`http://localhost:3198/inject-formulario?cliente=1&user=5491132101982&flow=${id1}&json=${encodeURIComponent(respuesta)}`);
  r = await cli('/clientes/1/whatsapp/formularios-respuestas');
  const fila = r.data.filas?.[0];
  check(r.data.total === 1 && fila.formulario === 'Reclamo', 'respuestas: total y formulario', r.data);
  const valor = e => fila?.campos.find(c => c.etiqueta === e)?.valor;
  check(valor('Motivo') === 'No llegó' && valor('¿Cuándo lo recibiste?') === '01/12/2026' && valor('Qué querés') === 'Cambio, Devolución' && valor('Número de pedido') === '#1024', 'respuestas legibles', fila);
  r = await cli(`/clientes/1/whatsapp/formularios-respuestas?flowId=${idErr}`);
  check(r.data.total === 0, 'filtro por formulario', r.data);
  r = await cli('/clientes/2/whatsapp/formularios-respuestas');
  check(r.status === 403, 'respuestas de otro: 403', r.status);
  r = await cli('/clientes/1/whatsapp/formularios');
  check(r.data.formularios.find(f => f.flowId === id1).respuestas === 1, 'cuenta respuestas', r.data);

  // Quitar: publicado → baja; borrador → borrado
  r = await cli(`/clientes/1/whatsapp/formularios/${id1}`, { method: 'DELETE' });
  check(r.status === 200 && r.data.resultado === 'dado_de_baja', 'publicado: se da de baja', r.data);
  r = await cli(`/clientes/1/whatsapp/formularios/${idErr}`, { method: 'DELETE' });
  check(r.status === 200 && r.data.resultado === 'borrado', 'borrador: se borra', r.data);
  r = await cli('/clientes/1/whatsapp/formularios');
  check(r.data.formularios.length === 1 && r.data.formularios[0].estado === 'DEPRECATED', 'queda el dado de baja', r.data);

  console.log(resultado ? 'TODO OK' : 'HAY FALLAS');
})().catch(e => { console.error('ERROR', e); process.exit(1); });
