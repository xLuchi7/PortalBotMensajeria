// Formularios de WhatsApp en Chrome: asistente (Modelo → Preguntas → Cómo le llega → Revisar) → publicar →
// duplicar → mandar desde el chat → respuestas en vivo → botón de formulario en una plantilla → celular.
// Correr con un fake-server recién levantado.
const puppeteer = require('puppeteer-core');
const URL = 'http://localhost:3197';
require('fs').mkdirSync('shots', { recursive: true });
let ok = true;
const check = (c, m, x) => { console.log(c ? 'OK  ' : 'FAIL', m, c ? '' : JSON.stringify(x ?? '')); if (!c) ok = false; };
const espera = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 900 });
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/facebook|ERR_|net::|Failed to load resource/.test(m.text())) errores.push(m.text()); });
  await page.setRequestInterception(true);
  page.on('request', r => (/^https?:\/\/(?!localhost)/.test(r.url()) && !r.url().includes('fonts.g') ? r.abort() : r.continue()));
  const popups = [];
  browser.on('targetcreated', t => { if (t.type() === 'page') popups.push(t); });

  await page.goto(URL + '/login');
  await page.evaluate(async () => {
    await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal' }, body: JSON.stringify({ email: 'cliente@test.com', password: 'cliente' }) });
  });
  const boton = async (texto, dentro = 'body') => {
    const h = await page.waitForFunction((t, d) => [...document.querySelectorAll(`${d} button, ${d} a`)].find(b => b.innerText.trim().includes(t) && !b.disabled), { timeout: 8000 }, texto, dentro);
    await h.click();
  };
  const texto = sel => page.$eval(sel, el => el.innerText);
  const vaciar = async sel => { await page.click(sel); await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control'); await page.keyboard.press('Backspace'); };
  const cerrarToasts = async () => { await page.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.click())); await espera(300); };
  const fueraDePantalla = () => page.evaluate(() => [...document.querySelectorAll('.pa-pie button')].filter(b => { const r = b.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth; }).map(b => b.innerText));

  // Vacío: los modelos a la vista
  await page.goto(URL + '/formularios', { waitUntil: 'networkidle2' });
  await page.waitForSelector('.pl-arranque');
  check(await page.$$eval('.sidebar a', as => as.some(a => a.innerText.includes('Formularios'))), 'item en el menú');
  check(await page.$$eval('.pl-arranque .pl-modelo', x => x.length) === 7, 'vacío con 6 modelos + en blanco');
  check(!(await page.$('.segmentado')), 'sin formularios no muestra Formularios/Respuestas');
  await page.screenshot({ path: 'shots/form-1-vacio.png' });

  // Paso Modelo: el celular muestra el modelo bajo el mouse
  await boton('Nuevo formulario');
  await page.waitForSelector('.modal-plantilla .pa-modelos');
  await page.hover('.pa-modelo:nth-child(5)');
  await espera(400);
  check((await texto('.wsp-hoja')).includes('¿Cómo te atendimos?'), 'el celular muestra el modelo bajo el mouse');

  // Reclamo → Preguntas
  await boton('Reclamo o cambio', '.modal-plantilla');
  await page.waitForSelector('.fa-preguntas');
  check(await page.$$eval('.fa-pregunta', x => x.length) === 3, 'reclamo trae 3 preguntas');
  await page.click('.fa-pregunta:nth-child(2) .fa-pregunta-nombre input');
  await espera(300);
  check(await page.$eval('.wsp-hoja [data-campo="1"]', el => el.classList.contains('is-activa')), 'la pregunta en edición se resalta en el celular');
  const opciones = '.fa-pregunta:nth-child(2) .fa-opciones input';
  const antes = await page.$$eval(opciones, x => x.length);
  await page.click('.fa-pregunta:nth-child(2) .fa-opciones li:last-child input');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Me arrepentí');
  check(await page.$$eval(opciones, x => x.length) === antes + 1, 'Enter suma una opción');

  // Pregunta nueva: vacía bloquea con el motivo en el pie; tope de 20 letras
  await boton('Agregar pregunta', '.modal-plantilla');
  await espera(200);
  check((await texto('.pa-pie-falta')).includes('Escribí la pregunta 4'), 'el pie dice qué falta');
  check(await page.$eval('.pa-pie .btn-primary', b => b.disabled), 'Siguiente bloqueado');
  await page.keyboard.type('¿Cuál es tu dirección?');
  check((await texto('.fa-pregunta:nth-child(4) .fa-cuenta')).trim() === '20/20', 'corta en 20 letras');
  await vaciar('.fa-pregunta:nth-child(4) .fa-pregunta-nombre input');
  await page.keyboard.type('Motivo');
  await espera(150);
  check((await texto('.fa-pregunta:nth-child(4)')).includes('Hay dos preguntas que dicen «Motivo»'), 'avisa preguntas repetidas');
  await vaciar('.fa-pregunta:nth-child(4) .fa-pregunta-nombre input');
  await page.keyboard.type('Dirección');
  const elegirEn = async (sel, txt) => { await page.click(`${sel} .desplegable-boton`); await page.waitForSelector(`${sel} .desplegable-lista li`); await page.evaluate((s, t) => [...document.querySelectorAll(`${s} .desplegable-lista li`)].find(li => li.innerText.trim() === t).click(), sel, txt); };
  await elegirEn('.fa-pregunta:nth-child(4)', 'Una opción');
  await espera(150);
  check(await page.$$eval('.fa-pregunta:nth-child(4) .fa-opciones input', x => x.length) === 2, '"Una opción" trae 2 opciones');
  await elegirEn('.fa-pregunta:nth-child(4)', 'Texto corto');
  await page.click('.fa-pregunta:nth-child(1) .fa-mover-bajar');
  check(await page.$eval('.fa-pregunta:nth-child(2) .fa-pregunta-nombre input', i => i.value) === 'Número de pedido', 'Bajar mueve la pregunta');
  await page.click('.fa-pregunta:nth-child(2) .fa-mover-subir');
  await page.screenshot({ path: 'shots/form-2-preguntas.png' });

  // Esc con cambios pregunta antes de cerrar
  await page.click('.pa-head');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => [...document.querySelectorAll('dialog[open]')].pop()?.innerText.includes('¿Salir sin guardar?'), { timeout: 4000 });
  check(true, 'Esc con cambios pregunta');
  await boton('Cancelar', 'dialog[open]:last-of-type');
  await espera(250);

  // Cómo le llega → Revisar
  await boton('Siguiente: cómo le llega');
  await page.waitForSelector('.fa-mensaje');
  check((await texto('.wsp-tel-chat')).includes('Hacer el reclamo'), 'el chat muestra el botón que lo abre');
  await boton('Siguiente: revisar');
  await page.waitForSelector('.fa-probar');
  check(await page.$eval('.pa-nombre-campo input', i => i.value) === 'Reclamo', 'nombre del modelo en lenguaje normal');

  // Probar: guarda el borrador y abre la vista previa de Meta
  await boton('Probar', '.fa-probar');
  await espera(800);
  await page.bringToFront();
  await page.waitForFunction(() => document.querySelector('.fa-probar small')?.innerText.includes('Ya está guardado'), { timeout: 8000, polling: 300 });
  check(popups.length >= 1, 'Probar guarda como borrador y abre otra pestaña');
  for (const t of popups) { const p = await t.page(); if (p && p !== page) await p.close(); }
  check(await page.$eval('.pa-nombre-campo', el => el.innerText.includes('Disponible')), 'su propio nombre no cuenta como repetido');

  // Publicar (confirmación en oro) → Listo
  await boton('Publicar', '.pa-pie');
  await page.waitForFunction(() => [...document.querySelectorAll('dialog[open]')].pop()?.innerText.includes('¿Publicar el formulario?'), { timeout: 4000 });
  check(await page.evaluate(() => !![...document.querySelectorAll('dialog[open]')].pop().querySelector('.btn-primary')), 'publicar se confirma en oro');
  await boton('Publicar', 'dialog[open]:last-of-type .modal-actions');
  await page.waitForSelector('.fa-formas', { timeout: 8000 });
  check((await texto('.pa-listo')).includes('Desde un chat'), 'Listo explica cómo mandarlo');
  await boton('Listo', '.pa-listo');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'), { timeout: 4000 });
  await page.waitForSelector('.pl-grid .pl-tarjeta');
  await espera(400);
  check((await texto('.pl-tarjeta')).includes('Publicado') && (await texto('.pl-tarjeta')).includes('4 preguntas'), 'tarjeta publicada con 4 preguntas');
  await cerrarToasts();

  // Duplicar → abre como nuevo con "(copia)" → guardar borrador
  await page.click('.pl-tarjeta [aria-label^="Duplicar"]');
  await page.waitForSelector('.fa-preguntas');
  check((await texto('.pa-head h2')) === 'Nuevo formulario', 'duplicar abre como nuevo');
  await boton('Siguiente: cómo le llega');
  await boton('Siguiente: revisar');
  check(await page.$eval('.pa-nombre-campo input', i => i.value) === 'Reclamo (copia)', 'nombre de la copia');
  await boton('Guardar borrador');
  await page.waitForFunction(() => document.querySelectorAll('.pl-grid .pl-tarjeta').length === 2, { timeout: 8000 });
  check(await page.evaluate(() => [...document.querySelectorAll('.pl-tarjeta')].some(p => p.innerText.includes('Borrador') && p.querySelector('[aria-label^="Editar"]'))), 'copia en borrador editable');
  await cerrarToasts();
  await page.screenshot({ path: 'shots/form-3-lista.png' });

  // Mandarlo desde el chat
  await page.goto(URL + '/chats?chat=5491132101982', { waitUntil: 'networkidle2' });
  await boton('Formulario', '.conv-composer');
  await page.waitForSelector('.chat-formularios');
  check(await page.$$eval('.chat-formularios button', b => b.length) === 1, 'solo los publicados en el chat');
  await boton('Reclamo', '.chat-formularios');
  await page.waitForFunction(() => /Se envió el formulario «Reclamo»/.test(document.body.innerText), { timeout: 8000 });
  check(true, 'formulario enviado y visible en el chat');
  await cerrarToasts();

  // Respuesta en vivo en la pestaña Respuestas
  const lista = await page.evaluate(async () => (await (await fetch('/api/clientes/1/whatsapp/formularios/publicados')).json()).formularios);
  await page.goto(URL + '/formularios?ver=respuestas', { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => /Todavía no hay respuestas/.test(document.body.innerText));
  const json = JSON.stringify({ flow_token: `ryu_${lista[0].flowId}`, campo_1: '#2048', campo_2: 'o1', campo_3: 'Llegó roto', campo_4: 'Mitre 450' });
  await fetch(`http://localhost:3198/inject-formulario?cliente=1&user=5491132101982&flow=${lista[0].flowId}&json=${encodeURIComponent(json)}`);
  await page.waitForFunction(() => /#2048/.test(document.body.innerText), { timeout: 8000 });
  const fila = await page.$eval('tbody tr', el => el.innerText);
  check(/Llegó dañado/.test(fila) && /Número de pedido/.test(fila) && /Reclamo/.test(fila), 'respuesta legible en vivo', fila);
  await page.screenshot({ path: 'shots/form-4-respuestas.png' });

  // Plantilla con botón de formulario: aparece la opción con los publicados
  await page.goto(URL + '/plantillas', { waitUntil: 'networkidle2' });
  await boton('Nueva plantilla');
  await boton('Promoción', '.pa-modelos');
  await page.waitForSelector('.pa-texto textarea');
  await boton('Siguiente', '.pa-pie');
  await boton('Siguiente', '.pa-pie');
  await page.waitForSelector('.pa-boton');
  while (await page.$('.pa-boton [aria-label="Quitar botón"]')) { await page.click('.pa-boton [aria-label="Quitar botón"]'); await espera(100); }
  await boton('Formulario', '.pa-agregar');
  await page.waitForSelector('.pa-boton .desplegable-boton');
  await page.click('.pa-boton .desplegable-boton');
  await page.waitForSelector('.pa-boton .desplegable-lista li');
  check(await page.$$eval('.pa-boton .desplegable-lista li', o => o.length) === 1, 'plantilla: elegir formulario publicado');
  await page.click('.pa-boton .desplegable-lista li');
  check(!(await page.$eval('.pa-boton .desplegable-texto strong', e => e.classList.contains('is-placeholder'))), 'plantilla: formulario elegido');
  check(!(await page.$('.pa-agregar')), 'con formulario no deja agregar otro botón');
  await page.screenshot({ path: 'shots/form-5-plantilla.png' });

  // Celular: sin scroll horizontal y el pie del asistente entra
  await page.setViewport({ width: 390, height: 844 });
  await page.goto(URL + '/formularios', { waitUntil: 'networkidle2' });
  await page.waitForSelector('.pl-tarjeta');
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'sin scroll horizontal en celular');
  await page.click('.pl-tarjeta:last-child [aria-label^="Editar"]');
  await page.waitForSelector('.fa-preguntas');
  check((await fueraDePantalla()).length === 0, 'celular: el pie de Preguntas entra');
  await boton('Siguiente: cómo le llega');
  await boton('Siguiente: revisar');
  await espera(300);
  check((await fueraDePantalla()).length === 0, 'celular: el pie de Revisar entra');
  await page.screenshot({ path: 'shots/form-6-celu.png' });

  check(errores.length === 0, 'sin errores de consola', errores);
  await browser.close();
  console.log(ok ? 'TODO OK' : 'HAY FALLAS');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
