// UI: Conectar WhatsApp (Embedded Signup con un SDK de Facebook falso) + Plantillas.
// El SDK falso abre un iframe de https://www.facebook.com (interceptado) que le
// manda al portal el postMessage WA_EMBEDDED_SIGNUP, como el popup real.
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const URL = 'http://localhost:3197';
fs.mkdirSync('shots', { recursive: true });

const SDK_FALSO = `
window.FB = {
  init: function (o) { window.__fbInit = o; },
  login: function (cb, opts) {
    window.__fbLoginOpts = opts;
    var f = document.createElement('iframe');
    f.src = 'https://www.facebook.com/__fake_signup';
    f.style.display = 'none';
    document.body.appendChild(f);
    setTimeout(function () { cb({ authResponse: { code: 'codigo-fake-1234567890' } }); }, 400);
  }
};
setTimeout(function () { window.fbAsyncInit && window.fbAsyncInit(); }, 50);
`;
const IFRAME_FB = `<!doctype html><script>
parent.postMessage(JSON.stringify({ type: 'WA_EMBEDDED_SIGNUP', event: 'FINISH', data: { phone_number_id: '88888888', waba_id: '77777777' } }), '*');
</script>`;

let ok = true;
const check = (c, m) => { console.log(c ? 'OK  ' : 'FAIL', m); if (!c) ok = false; };
const espera = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  const errores = [];
  page.on('console', m => { if (m.type() === 'error') errores.push(m.text()); });
  page.on('pageerror', e => errores.push(e.message));
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url();
    if (u.startsWith('https://connect.facebook.net/')) return req.respond({ status: 200, contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: SDK_FALSO });
    if (u.startsWith('https://www.facebook.com/__fake_signup')) return req.respond({ status: 200, contentType: 'text/html', body: IFRAME_FB });
    if (/^https?:\/\/(?!localhost)/.test(u) && !u.includes('fonts.g')) return req.abort();
    return req.continue();
  });

  await page.goto(URL + '/login');
  await page.evaluate(async () => {
    await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal' }, body: JSON.stringify({ email: 'admin@test.com', password: 'admin' }) });
    await fetch('/api/admin/cliente-activo', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal' }, body: JSON.stringify({ clienteId: 2 }) });
  });

  // Plantillas sin WhatsApp
  await page.goto(URL + '/plantillas', { waitUntil: 'networkidle2' });
  check(await page.$eval('main', el => /Primero conectá tu WhatsApp/i.test(el.innerText)), 'plantillas: pide conectar primero');
  await page.screenshot({ path: 'shots/wa-1-plantillas-vacio.png' });

  // Integraciones: tarjeta WhatsApp
  await page.goto(URL + '/integraciones#whatsapp', { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => /Conectar WhatsApp/.test(document.querySelector('#whatsapp')?.innerText || ''), { timeout: 5000 });
  const csp = await page.evaluate(() => window.__fbInit);
  check(csp && csp.appId === '123' && csp.version === 'v25.0', 'SDK cargado e inicializado con appId/versión');
  await page.screenshot({ path: 'shots/wa-2-integraciones.png' });

  const boton = await page.waitForFunction(() => [...document.querySelectorAll('#whatsapp button')].find(b => /Conectar WhatsApp/.test(b.innerText) && !b.disabled));
  await boton.click();
  await page.waitForFunction(() => /Plantillas/.test(document.querySelector('#whatsapp')?.innerText || '') && /Tienda Fake/.test(document.querySelector('#whatsapp').innerText), { timeout: 8000 })
    .then(() => check(true, 'conectado: muestra número y botón Plantillas'))
    .catch(() => check(false, 'conectado: muestra número y botón Plantillas'));
  const opts = await page.evaluate(() => window.__fbLoginOpts);
  check(opts && opts.config_id === '456' && opts.response_type === 'code' && opts.override_default_response_type === true && opts.extras.sessionInfoVersion === '3' && !opts.extras.featureType, 'FB.login con config_id/code/sessionInfoVersion');
  const toast = await page.evaluate(() => document.querySelector('.toast, .toasts')?.innerText || '');
  check(/WhatsApp Conectado/i.test(toast), 'toast WhatsApp Conectado (' + toast.replace(/\s+/g, ' ').slice(0, 60) + ')');
  await page.screenshot({ path: 'shots/wa-3-conectado.png' });

  // Plantillas
  await page.goto(URL + '/plantillas', { waitUntil: 'networkidle2' });
  const txt = await page.$eval('main', el => el.innerText);
  check(/Aviso de atención humana/.test(txt) && /Carrito abandonado/.test(txt) && /En revisión/.test(txt), 'plantillas del sistema listadas en revisión');
  check(/Todavía no creaste plantillas/.test(txt), 'sin plantillas propias');
  await page.screenshot({ path: 'shots/wa-4-plantillas.png', fullPage: true });

  // Nueva desde modelo "Promoción"
  await (await page.waitForFunction(() => [...document.querySelectorAll('button')].find(b => /Nueva plantilla/.test(b.innerText)))).click();
  await (await page.waitForFunction(() => [...document.querySelectorAll('.plantillas-modelo')].find(b => /Promoción/.test(b.innerText)))).click();
  await page.waitForSelector('.plantilla-editor');
  const preview = await page.$eval('.plantilla-preview', el => el.innerText);
  check(/María/.test(preview) && /20%/.test(preview) && /Quiero ver/.test(preview), 'preview con ejemplos y botón');
  await page.screenshot({ path: 'shots/wa-5-editor.png' });

  // Agregar variable → aparece el ejemplo {{3}} requerido
  await (await page.waitForFunction(() => [...document.querySelectorAll('button')].find(b => /Agregar variable/.test(b.innerText)))).click();
  const hay3 = await page.$$eval('.plantilla-editor label', ls => ls.some(l => /\{\{3\}\}/.test(l.innerText)));
  check(hay3, 'agregar variable suma el ejemplo {{3}}');
  // Enviar sin el ejemplo 3: el form pide completarlo (no llama a la API)
  await (await page.waitForFunction(() => [...document.querySelectorAll('button[type=submit]')].find(b => /Mandar a revisión/.test(b.innerText)))).click();
  await espera(300);
  const t2 = await page.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | '));
  check(/Falta Completar/i.test(t2), 'valida el ejemplo faltante (' + t2.replace(/\s+/g, ' ').slice(0, 80) + ')');
  // Sacar la variable del cuerpo: reemplazar el textarea
  await page.$eval('.plantilla-editor textarea', (el) => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    set.call(el, '¡Hola {{1}}! 🎉 Esta semana tenés {{2}} de descuento. ¿Te muestro lo nuevo?');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await (await page.waitForFunction(() => [...document.querySelectorAll('button[type=submit]')].find(b => /Mandar a revisión/.test(b.innerText)))).click();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'), { timeout: 5000 }).catch(() => {});
  await espera(500);
  const txt2 = await page.$eval('main', el => el.innerText);
  check(/promo_descuento/.test(txt2), 'plantilla creada aparece en Tus plantillas');
  await page.screenshot({ path: 'shots/wa-6-creada.png', fullPage: true });

  // Borrar
  await (await page.waitForFunction(() => [...document.querySelectorAll('.plantilla')].find(p => /promo_descuento/.test(p.innerText))?.querySelector('button'))).click();
  await (await page.waitForFunction(() => [...document.querySelectorAll('dialog[open] button')].find(b => /^Borrar$/.test(b.innerText.trim())))).click();
  await page.waitForFunction(() => !/promo_descuento/.test(document.querySelector('main').innerText), { timeout: 5000 })
    .then(() => check(true, 'borrada')).catch(() => check(false, 'borrada'));

  // Menú tiene Plantillas
  check(await page.$$eval('nav a, .sidebar a', as => as.some(a => a.getAttribute('href') === '/plantillas')), 'menú con Plantillas');

  // Mobile
  await page.setViewport({ width: 390, height: 844 });
  await page.goto(URL + '/plantillas', { waitUntil: 'networkidle2' });
  await page.screenshot({ path: 'shots/wa-7-mobile.png', fullPage: true });

  const relevantes = errores.filter(e => !/favicon|ERR_FAILED|net::/.test(e));
  check(relevantes.length === 0, 'sin errores de consola ' + JSON.stringify(relevantes.slice(0, 5)));
  console.log(ok ? 'TODO OK' : 'HAY FALLAS');
  await browser.close();
})().catch(async (e) => { console.error(e); process.exit(1); });
