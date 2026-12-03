// Formularios de WhatsApp en Chrome: galería → editor → publicar → mandar desde el chat → respuestas.
// Correr con un fake-server recién levantado.
const puppeteer = require('puppeteer-core');
const URL = 'http://localhost:3197';
let ok = true;
const check = (c, m, x) => { console.log(c ? 'OK  ' : 'FAIL', m, c ? '' : JSON.stringify(x ?? '')); if (!c) ok = false; };
const espera = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/facebook|ERR_|net::|Failed to load resource/.test(m.text())) errores.push(m.text()); });
  await page.setRequestInterception(true);
  page.on('request', r => (/^https?:\/\/(?!localhost)/.test(r.url()) && !r.url().includes('fonts.g') ? r.abort() : r.continue()));

  await page.goto(URL + '/login');
  await page.evaluate(async () => {
    await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal' }, body: JSON.stringify({ email: 'cliente@test.com', password: 'cliente' }) });
  });
  const boton = async (texto, dentro = 'body') => {
    const h = await page.waitForFunction((t, d) => [...document.querySelectorAll(`${d} button`)].find(b => b.innerText.trim().includes(t) && !b.disabled), { timeout: 8000 }, texto, dentro);
    await h.click();
  };
  const cerrarToasts = () => page.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.click()));

  // Menú y página vacía
  await page.goto(URL + '/formularios', { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => /Todavía no tenés formularios/.test(document.body.innerText));
  check(await page.evaluate(() => [...document.querySelectorAll('.sidebar a')].some(a => a.innerText.includes('Formularios'))), 'item en el menú');
  await page.screenshot({ path: 'shots/form-1-vacio.png' });

  // Galería → modelo Reclamo
  await boton('Nuevo formulario');
  await page.waitForSelector('.plantillas-galeria');
  await page.screenshot({ path: 'shots/form-2-galeria.png' });
  await boton('Reclamo o cambio');
  await page.waitForSelector('.formulario-vista');
  check(await page.$$eval('.formulario-campo', x => x.length) === 3, 'modelo con 3 campos');
  check(await page.$eval('.formulario-vista', el => el.innerText.includes('Motivo') && el.innerText.includes('Enviar reclamo')), 'vista previa muestra campos y botón');

  // Agregar un campo "Elegir varias" y probar la validación de nombre vacío
  await boton('Agregar campo');
  const n = await page.$$eval('.formulario-campo', x => x.length);
  check(n === 4, 'agrega campo');
  await page.select(`.formulario-campo:nth-child(${n + 1}) select`, 'varias');
  check(await page.$eval(`.formulario-campo:nth-child(${n + 1})`, el => Boolean(el.querySelector('textarea'))), 'tipo con opciones muestra el cuadro de opciones');
  await boton('Guardar borrador');
  await espera(400);
  const toastVacio = await page.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | '));
  check(/Falta Completar/.test(toastVacio), 'valida nombre de campo vacío', toastVacio);
  await cerrarToasts();
  await page.type(`.formulario-campo:nth-child(${n + 1}) input[type=text]`, 'Qué preferís');
  await page.screenshot({ path: 'shots/form-3-editor.png' });

  // Guardar y publicar (con confirmación)
  await boton('Guardar y publicar');
  await boton('Publicar', '.confirm-dialog, .modal');
  await page.waitForFunction(() => /Formulario Publicado/.test(document.body.innerText), { timeout: 8000 });
  await page.waitForFunction(() => document.querySelectorAll('.plantilla').length === 1);
  check(await page.$eval('.plantilla', el => el.innerText.includes('Publicado') && el.innerText.includes('4 campos')), 'tarjeta publicada con 4 campos');
  await cerrarToasts();
  await page.screenshot({ path: 'shots/form-4-lista.png' });

  // Duplicar → editor con "(copia)" → guardar borrador
  await boton('Duplicar');
  await page.waitForSelector('.formulario-vista');
  check(await page.$eval('.modal input[type=text]', el => el.value === 'Reclamo (copia)'), 'duplicar sugiere nombre');
  await boton('Guardar borrador');
  await page.waitForFunction(() => document.querySelectorAll('.plantilla').length === 2, { timeout: 8000 });
  check(await page.evaluate(() => [...document.querySelectorAll('.plantilla')].some(p => p.innerText.includes('Borrador') && p.innerText.includes('Editar'))), 'copia en borrador editable');
  await cerrarToasts();

  // Mandarlo desde el chat
  await page.goto(URL + '/chats?chat=5491132101982', { waitUntil: 'networkidle2' });
  await boton('Formulario', '.conv-composer');
  await page.waitForSelector('.chat-formularios');
  check(await page.$$eval('.chat-formularios button', b => b.length) === 1, 'solo los publicados en el chat');
  await page.screenshot({ path: 'shots/form-5-chat.png' });
  await boton('Reclamo', '.chat-formularios');
  await page.waitForFunction(() => /Formulario Enviado/.test(document.body.innerText), { timeout: 8000 });
  await page.waitForFunction(() => /Se envió el formulario «Reclamo»/.test(document.body.innerText), { timeout: 8000 });
  check(true, 'formulario enviado y visible en el chat');
  await cerrarToasts();

  // Respuesta (en vivo) en la pestaña Respuestas
  const lista = await page.evaluate(async () => (await (await fetch('/api/clientes/1/whatsapp/formularios/publicados')).json()).formularios);
  await page.goto(URL + '/formularios?ver=respuestas', { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => /Todavía no hay respuestas/.test(document.body.innerText));
  const json = JSON.stringify({ flow_token: `ryu_${lista[0].flowId}`, campo_1: '#2048', campo_2: 'o1', campo_3: 'Llegó roto', campo_4: ['o1'] });
  await fetch(`http://localhost:3198/inject-formulario?cliente=1&user=5491132101982&flow=${lista[0].flowId}&json=${encodeURIComponent(json)}`);
  await page.waitForFunction(() => /#2048/.test(document.body.innerText), { timeout: 8000 });
  const fila = await page.$eval('tbody tr', el => el.innerText);
  check(/Llegó dañado/.test(fila) && /Número de pedido/.test(fila) && /Reclamo/.test(fila), 'respuesta legible en vivo', fila);
  await page.screenshot({ path: 'shots/form-6-respuestas.png' });

  // Plantilla con botón de formulario: aparece la opción
  await page.goto(URL + '/plantillas', { waitUntil: 'networkidle2' });
  await boton('Nueva plantilla');
  await boton('En blanco');
  await boton('Agregar botón');
  await page.waitForFunction(() => [...document.querySelectorAll('.plantilla-boton-fila option')].some(o => o.value === 'FLOW'));
  await page.select('.plantilla-boton-fila select', 'FLOW');
  await page.waitForSelector('.plantilla-boton-flow');
  check(await page.$$eval('.plantilla-boton-flow option', o => o.length) === 2, 'plantilla: elegir formulario publicado');
  check(!(await page.evaluate(() => [...document.querySelectorAll('.modal button')].some(b => b.innerText.includes('Agregar botón')))), 'con formulario no deja agregar otro botón');
  await page.screenshot({ path: 'shots/form-7-plantilla.png' });

  // Celular
  await page.setViewport({ width: 390, height: 844 });
  await page.goto(URL + '/formularios', { waitUntil: 'networkidle2' });
  await page.waitForSelector('.plantilla');
  await page.screenshot({ path: 'shots/form-8-celu.png', fullPage: true });
  const desborde = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check(!desborde, 'sin scroll horizontal en celular');

  check(errores.length === 0, 'sin errores de consola', errores);
  await browser.close();
  console.log(ok ? 'TODO OK' : 'HAY FALLAS');
})().catch(e => { console.error('ERROR', e); process.exit(1); });
