// Mail del Cliente: API + asistente "Usar mi Gmail" en Chrome, contra el fake-server.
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
  const api = (ruta, method = 'GET', body) => page.evaluate(async (ruta, method, body) => {
    const r = await fetch('/api' + ruta, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => null) };
  }, ruta, method, body);

  // API
  let r = await api('/clientes/1/email');
  check(r.status === 200 && r.data.modo === 'ryu' && r.data.usuario === null, 'arranca en Ryu', r.data);
  r = await api('/clientes/2/email');
  check(r.status === 403, 'otro Cliente → 403', r.status);
  r = await api('/clientes/1/email/gmail', 'POST', { usuario: 'mala', password: 'abcdabcdabcdabcd' });
  check(r.status === 400 && /Gmail/.test(r.data.mensaje), 'mail inválido', r.data);
  r = await api('/clientes/1/email/gmail', 'POST', { usuario: 'tienda@gmail.com', password: 'corta' });
  check(r.status === 400 && /16 Letras/.test(r.data.mensaje), 'contraseña con formato inválido', r.data);
  r = await api('/clientes/1/email/gmail', 'POST', { usuario: 'tienda@gmail.com', password: 'zzzz zzzz zzzz zzzz' });
  check(r.status === 400 && /No Aceptó/.test(r.data.mensaje), 'Gmail rechaza', r.data);
  r = await api('/clientes/1/email/ryu', 'POST', { nombreRemitente: 'Tienda <Linda>' });
  check(r.status === 200 && r.data.mensaje === 'Remitente Guardado', 'guarda remitente', r.data);
  r = await api('/clientes/1/email');
  check(r.data.nombreRemitente === 'Tienda <Linda>' || r.data.nombreRemitente === 'Tienda Linda', 'remitente leído', r.data);
  const logs = await api('/clientes/1/email/ryu', 'POST', { nombreRemitente: '' });
  check(logs.status === 200, 'remitente vacío ok');

  // UI: asistente
  await page.goto(URL + '/integraciones#mail', { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => /Ryu Hub/.test(document.querySelector('#mail')?.innerText || ''));
  await page.screenshot({ path: 'shots/mail-1-ryu.png' });
  await page.$eval('#mail details summary', s => s.click());
  await (await page.waitForFunction(() => [...document.querySelectorAll('#mail button')].find(b => /Usar mi Gmail/.test(b.innerText)))).click();
  await page.waitForSelector('#mail .mail-asistente');
  check(await page.$eval('#mail', el => el.innerHTML.includes('myaccount.google.com/signinoptions/twosv')), 'paso 1: link a verificación en 2 pasos');
  await page.screenshot({ path: 'shots/mail-2-paso1.png' });
  await (await page.waitForFunction(() => [...document.querySelectorAll('#mail button')].find(b => /Ya la tengo activada/.test(b.innerText)))).click();
  check(await page.$eval('#mail', el => el.innerHTML.includes('myaccount.google.com/apppasswords')), 'paso 2: link a contraseñas de aplicación');
  await page.screenshot({ path: 'shots/mail-3-paso2.png' });
  await (await page.waitForFunction(() => [...document.querySelectorAll('#mail button')].find(b => /Ya la copié/.test(b.innerText)))).click();
  await page.waitForSelector('#mail input[name=usuario]');
  await page.type('#mail input[name=usuario]', 'tienda@gmail.com');
  await page.type('#mail input[name=password]', 'abcd efgh ijkl mnop');
  await page.click('#mail button[type=submit]');
  await espera(600);
  let toast = await page.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | '));
  check(/No Aceptó/.test(toast), 'contraseña rechazada muestra toast', toast);
  await page.$eval('#mail input[name=password]', el => { el.value = ''; });
  await page.type('#mail input[name=password]', 'abcd abcd abcd abcd');
  await page.click('#mail button[type=submit]');
  await page.waitForFunction(() => document.querySelector('#mail .integracion-head .badge')?.innerText === 'Tu Gmail', { timeout: 5000 })
    .then(() => check(true, 'conectado: muestra "Tu Gmail"')).catch(() => check(false, 'conectado: muestra "Tu Gmail"'));
  const txt = await page.$eval('#mail', el => el.innerText);
  check(/tienda@gmail\.com/.test(txt) && /12/.test(txt) && /500/.test(txt), 'muestra cuenta y enviados hoy', txt.slice(0, 200));
  await page.screenshot({ path: 'shots/mail-4-propio.png' });

  r = await api('/clientes/1/email');
  check(r.data.modo === 'gmail' && !JSON.stringify(r.data).includes('abcd'), 'la API nunca devuelve la contraseña', r.data);

  // Volver a Ryu
  await (await page.waitForFunction(() => [...document.querySelectorAll('#mail button')].find(b => /Usar el mail de Ryu Hub/.test(b.innerText)))).click();
  await (await page.waitForFunction(() => [...document.querySelectorAll('dialog[open] button')].find(b => /Usar Ryu Hub/.test(b.innerText)))).click();
  await page.waitForFunction(() => /salen desde Ryu Hub/.test(document.querySelector('#mail')?.innerText || ''), { timeout: 5000 })
    .then(() => check(true, 'volvió a Ryu')).catch(() => check(false, 'volvió a Ryu'));

  check(errores.length === 0, 'sin errores de consola', errores.slice(0, 5));
  console.log(ok ? 'TODO OK' : 'HAY FALLAS');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
