// Fase 5 y 6 en Chrome: Integraciones (tiendas), /tiendas (ventas + preguntas ML), /campanias (crear, detalle, pausar, cancelar, bajas).
const puppeteer = require('puppeteer-core');
const URL = 'http://localhost:3197';
let ok = true;
const check = (c, m, x) => { console.log(c ? 'OK  ' : 'FAIL', m, c ? '' : JSON.stringify(x ?? '')); if (!c) ok = false; };
const espera = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage(); globalThis.__b = browser;
  await page.setViewport({ width: 1366, height: 900 });
  const errores = [];
  const http = [];
  page.on('pageerror', e => errores.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/facebook|ERR_|net::|Failed to load resource/.test(m.text())) errores.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400 && r.url().includes('/api/')) http.push(`${r.status()} ${r.request().method()} ${r.url()}`); });
  page.on('dialog', d => d.dismiss());
  await page.setRequestInterception(true);
  page.on('request', r => (/^https?:\/\/(?!localhost)/.test(r.url()) && !r.url().includes('fonts.g') ? r.abort() : r.continue()));

  await page.goto(URL + '/login');
  await page.evaluate(async () => {
    await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal' }, body: JSON.stringify({ email: 'cliente@test.com', password: 'cliente' }) });
  });
  const boton = async (texto, dentro = 'body') => {
    const h = await page.waitForFunction((t, d) => [...document.querySelectorAll(`${d} button, ${d} a.btn`)].find(b => b.innerText.trim().includes(t) && !b.disabled), { timeout: 8000 }, texto, dentro);
    await h.click();
  };
  const cerrarToasts = () => page.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.click()));
  const texto = () => page.evaluate(() => document.body.innerText);
  const esperaTexto = (re, timeout = 8000) => page.waitForFunction(r => new RegExp(r).test(document.body.innerText), { timeout }, re.source);

  // ── Integraciones: tarjetas de tiendas ──
  await page.goto(URL + '/integraciones', { waitUntil: 'networkidle2' });
  await esperaTexto(/Conectar Tiendanube/);
  const t1 = await texto();
  check(/TIENDAFAKE|Mercado Libre/.test(t1) && /Desconectar/.test(t1), 'ML conectado se ve en Integraciones');
  check(/Conectar Tiendanube/.test(t1), 'Tiendanube con botón de conectar');
  await page.screenshot({ path: 'shots/f5-1-integraciones.png', fullPage: true });
  // Conectar Tiendanube → devuelve la URL de autorización (la navegación externa se aborta)
  const conectar = await page.evaluate(async () => {
    const r = await fetch('/api/clientes/1/tiendas/tiendanube/conectar', { method: 'POST', headers: { 'X-Requested-With': 'portal', 'Content-Type': 'application/json' }, body: '{}' });
    return r.json();
  });
  check(/tiendanube\.com\/apps\/999\/authorize\?state=/.test(conectar.redirect || ''), 'URL de autorización de Tiendanube', conectar);
  // Sincronizar ML
  await boton('Sincronizar ahora');
  await esperaTexto(/Sincroniz/);
  await espera(800);
  await cerrarToasts();

  // ── /tiendas: ventas y preguntas ──
  await page.goto(URL + '/tiendas', { waitUntil: 'networkidle2' });
  await esperaTexto(/Juan Pérez/);
  const t2 = await texto();
  check(/Zapatilla Running 42/.test(t2), 'venta con productos');
  check(/COMPRA22/.test(t2), 'venta cancelada listada');
  check(await page.evaluate(() => [...document.querySelectorAll('.sidebar a')].some(a => a.innerText.includes('Tiendanube y ML'))), 'item Tiendanube y ML en el menú');
  await page.screenshot({ path: 'shots/f5-2-ventas.png', fullPage: true });
  await page.goto(URL + '/tiendas?ver=preguntas', { waitUntil: 'networkidle2' });
  await esperaTexto(/Tenés talle 43/);
  check(!/Hacen envíos a Córdoba/.test(await texto()), 'filtro Sin responder oculta las respondidas');
  // Respuesta con datos de contacto → error de ML
  await page.type('textarea[aria-label="Respuesta"]', 'Escribime a ventas@x.com');
  await boton('Responder');
  await esperaTexto(/Datos De Contacto/);
  check(true, 'respuesta rechazada muestra aviso');
  await cerrarToasts();
  await page.$eval('textarea[aria-label="Respuesta"]', el => { el.value = ''; });
  await page.click('textarea[aria-label="Respuesta"]', { clickCount: 3 });
  await page.keyboard.press('Backspace');
  await page.evaluate(() => { const t = document.querySelector('textarea[aria-label="Respuesta"]'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ''); t.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.type('textarea[aria-label="Respuesta"]', 'Sí, tenemos talle 43.');
  await boton('Responder');
  await page.waitForFunction(() => !document.querySelector('textarea[aria-label="Respuesta"]'), { timeout: 8000 });
  check(true, 'pregunta respondida sale de pendientes');
  await page.screenshot({ path: 'shots/f5-3-preguntas.png', fullPage: true });
  await boton('Todas');
  await esperaTexto(/Sí, tenemos talle 43/);
  check(true, 'respuesta visible en Todas');
  await cerrarToasts();

  // ── /campanias ──
  await page.goto(URL + '/campanias', { waitUntil: 'networkidle2' });
  await esperaTexto(/Todavía no mandaste campañas/);
  check(await page.evaluate(() => [...document.querySelectorAll('.sidebar a')].some(a => a.innerText.includes('Campañas'))), 'item Campañas en el menú');
  await page.screenshot({ path: 'shots/f6-1-vacio.png', fullPage: true });
  await boton('Nueva campaña');
  await page.waitForSelector('select option[value^="promo_mes|"]', { timeout: 8000 });
  const opciones = await page.$$eval('select option', os => os.map(o => o.value));
  check(!opciones.some(v => v.startsWith('promo_foto')), 'plantilla con foto no aparece como apta');
  await page.type('input[placeholder="Ej. Promo fin de mes"]', 'Promo diciembre');
  const val = opciones.find(v => v.startsWith('promo_mes|'));
  await page.select('dialog[open] select', val);
  await page.waitForSelector('input[aria-label="Texto de la variable 2"]', { timeout: 5000 }).catch(() => null);
  // variable 2 → texto fijo
  const sel2 = await page.$('select[aria-label="Variable 2"]');
  if (sel2) await page.select('select[aria-label="Variable 2"]', 'texto');
  await page.waitForSelector('input[aria-label="Texto de la variable 2"]');
  await page.type('input[aria-label="Texto de la variable 2"]', '20% OFF');
  await page.waitForFunction(() => /\d+ contactos?/.test(document.querySelector('.campania-previa')?.innerText || ''), { timeout: 8000 });
  const previa = await page.$eval('.campania-previa', e => e.innerText);
  check(/pidió la baja/.test(previa), 'previa cuenta la baja', previa);
  const burbuja = await page.$eval('.plantilla-burbuja', e => e.innerText);
  check(/20% OFF/.test(burbuja), 'vista previa con la variable', burbuja);
  await page.screenshot({ path: 'shots/f6-2-editor.png', fullPage: true });
  // Programar para mañana
  await page.evaluate(() => [...document.querySelectorAll('.campania-cuando label')].find(l => l.innerText.includes('Programar')).querySelector('input').click());
  await page.waitForSelector('input[type="datetime-local"]');
  const manana = new Date(Date.now() - 3 * 3600e3 + 86400e3).toISOString().slice(0, 16);
  await page.$eval('input[type="datetime-local"]', (el, v) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }, manana);
  await boton('Programar', '.modal-actions');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'), { timeout: 8000 });
  await esperaTexto(/Promo diciembre/);
  check(/campania=[0-9]+/.test(page.url()), 'al crear abre el detalle', page.url());
  await page.goto(URL + '/campanias', { waitUntil: 'networkidle2' });
  await esperaTexto(/Promo diciembre/);
  check(/programada/i.test(await texto()), 'campaña programada en la lista');
  await cerrarToasts();
  await page.screenshot({ path: 'shots/f6-3-lista.png', fullPage: true });

  // Campaña "ahora" a números puntuales (uno inválido para WhatsApp: termina en 999)
  await boton('Nueva campaña');
  await page.waitForSelector('select option[value^="promo_mes|"]');
  await page.type('input[placeholder="Ej. Promo fin de mes"]', 'Prueba números');
  await page.select('dialog[open] select', val);
  await page.waitForSelector('select[aria-label="Variable 2"]');
  await page.select('select[aria-label="Variable 2"]', 'texto');
  await page.type('input[aria-label="Texto de la variable 2"]', 'envío gratis');
  await page.evaluate(() => [...document.querySelectorAll('.campania-audiencia label')].at(-1).querySelector('input').click());
  await page.waitForSelector('textarea[aria-label="Números"]');
  await page.type('textarea[aria-label="Números"]', '5491111111111\n5491122222222\n5491100000999\n123');
  await page.waitForFunction(() => /3 contactos/.test(document.querySelector('.campania-previa')?.innerText || ''), { timeout: 8000 }).catch(() => null);
  const previa2 = await page.$eval('.campania-previa', e => e.innerText);
  check(/3 contactos/.test(previa2) && /inválido/.test(previa2), 'previa por números (1 inválido)', previa2);
  await boton('Enviar a', '.modal-actions');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'), { timeout: 8000 });
  await cerrarToasts();
  // detalle
  await esperaTexto(/Prueba números/);
  await espera(3000);
  await page.reload({ waitUntil: 'networkidle2' });
  await esperaTexto(/Por enviar/);
  await page.waitForFunction(() => /no llegaron|Message undeliverable|fallido/i.test(document.body.innerText), { timeout: 15000 }).catch(() => null);
  const t3 = await texto();
  check(/Prueba números/.test(t3), 'detalle abre la campaña');
  check(/1111-1111/.test(t3), 'detalle lista contactos');
  check(/undeliverable|no llegó|fallid/i.test(t3), 'detalle muestra el que falló', t3.slice(0, 600));
  await page.screenshot({ path: 'shots/f6-4-detalle.png', fullPage: true });

  // Volver: cancelar la programada
  await page.goto(URL + '/campanias', { waitUntil: 'networkidle2' });
  await esperaTexto(/Promo diciembre/);
  await boton('Pausar');
  await esperaTexto(/Reanudar/);
  check(true, 'pausar → aparece Reanudar');
  await cerrarToasts();
  await boton('Cancelar');
  await page.waitForSelector('dialog[open]');
  await page.screenshot({ path: 'shots/f6-5-confirmar.png' });
  await page.evaluate(() => [...document.querySelectorAll('dialog[open] button')].find(b => /Cancelar campaña|Sí/.test(b.innerText))?.click() || [...document.querySelectorAll('dialog[open] button')].at(-1).click());
  await esperaTexto(/Cancelada/);
  check(true, 'campaña cancelada');
  await cerrarToasts();

  // Bajas
  await page.evaluate(() => [...document.querySelectorAll('a, button')].find(b => /Bajas|pidieron la baja|De baja/i.test(b.innerText))?.click());
  await esperaTexto(/0000-0777/);
  await page.type('input[aria-label="Número a dar de baja"]', '5491133334444');
  await boton('Dar de baja');
  await esperaTexto(/3333-4444/);
  check(true, 'baja manual agregada');
  await cerrarToasts();
  await boton('Volver a habilitar');
  await page.waitForSelector('dialog[open]', { timeout: 3000 }).then(() => page.evaluate(() => [...document.querySelectorAll('dialog[open] button')].at(-1).click())).catch(() => null);
  await espera(1200);
  await page.screenshot({ path: 'shots/f6-6-bajas.png', fullPage: true });
  const nBajas = await page.$$eval('table tbody tr', rs => rs.length);
  check(nBajas === 1, 'volver a habilitar saca una baja', nBajas);

  console.log('errores consola:', errores.length ? errores : 'ninguno');
  console.log('HTTP >= 400:', http.length ? http : 'ninguno');
  await browser.close();
  process.exit(ok ? 0 : 1);
})().catch(async e => { console.error('CRASH', e.message); try { const p = (await globalThis.__b.pages()).at(-1); await p.screenshot({ path: 'shots/crash.png', fullPage: true }); console.log(await p.evaluate(() => document.body.innerText.slice(0, 1500))); } catch {} process.exit(1); });
