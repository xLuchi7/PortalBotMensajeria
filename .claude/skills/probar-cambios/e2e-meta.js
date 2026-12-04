// Meta Ads en Chrome contra fake-server.js (+ meta-stub.js): Creativos (subir una
// imagen de verdad, vista previa en modal), Lanzador (biblioteca → textos → destino
// → lanzar → resultado), Campañas (abrir campaña, pausar) e Integraciones.
// Las vistas previas de facebook.com se responden con un HTML falso.
// Uso: node e2e-meta.js (después de api-meta.js o con el server recién levantado).
const puppeteer = require('puppeteer-core');
const path = require('path');
const fs = require('fs');
const BASE = 'http://localhost:3197';
const SHOTS = path.join(__dirname, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
let fallas = 0;
const ok = (cond, msg) => { if (!cond) fallas++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`); };
const esperar = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--window-size=1440,1000'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  const errores = [];
  page.on('console', m => { if (m.type() === 'error') errores.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400 && r.url().startsWith(BASE)) errores.push(`HTTP ${r.status()} ${r.url()}`); });
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url();
    if (/facebook\.com\/ads\/api\/preview_iframe/.test(u)) {
      const formato = decodeURIComponent((/d=AQ([^&]+)/.exec(u) || [])[1] || '');
      return req.respond({ status: 200, contentType: 'text/html', body: `<body style="margin:0;font:16px sans-serif;background:#fff;display:grid;place-items:center;height:100vh"><div>Vista previa falsa<br><b>${formato}</b></div></body>` });
    }
    if (/picsum\.photos/.test(u)) return req.respond({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#c94"/></svg>' });
    return req.continue();
  });
  const texto = async (t, ms = 8000) => { try { await page.waitForFunction(x => document.body.innerText.includes(x), { timeout: ms }, t); return true; } catch { return false; } };
  const clicTexto = async (sel, t) => page.evaluate((s, x) => { const el = [...document.querySelectorAll(s)].find(e => e.innerText.trim().includes(x)); if (el) el.click(); return Boolean(el); }, sel, t);

  // Login del cliente por fetch (el formulario dispara el aviso de contraseña filtrada).
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2' });
  await page.evaluate(() => fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal' }, body: JSON.stringify({ email: 'cliente@test.com', password: 'cliente' }) }));

  // ── Creativos ──
  await page.goto(`${BASE}/meta-ads/creativos`, { waitUntil: 'networkidle2' });
  ok(await texto('Arrastrá los creativos'), 'creativos: zona de subida');
  ok(await page.evaluate(() => [...document.querySelectorAll('.sidebar a, nav a')].some(a => a.innerText.includes('Lanzador'))), 'menú: grupo Publicidad con Lanzador');
  // Una imagen PNG real (captura de la propia página) para que el navegador arme la miniatura.
  const archivo = path.join(SHOTS, 'creativo-prueba.png');
  await page.screenshot({ path: archivo, clip: { x: 0, y: 0, width: 1080, height: 1080 } });
  const input = await page.$('.meta-dropzone input[type=file]');
  await input.uploadFile(archivo);
  ok(await texto('Listo', 15000), 'creativos: imagen subida (cola dice Listo)');
  await esperar(800);
  const tarjetas = await page.$$eval('.meta-grilla .meta-creativo:not(.is-esqueleto)', els => els.length);
  ok(tarjetas >= 1, `creativos: ${tarjetas} en la biblioteca`);
  ok(await page.$eval('.meta-grilla .meta-creativo img', img => img.complete && img.naturalWidth > 0).catch(() => false), 'creativos: miniatura se ve');
  await page.click('.meta-grilla .meta-creativo [aria-label^="Ver "]');
  await page.waitForSelector('.meta-celular iframe', { timeout: 8000 }).catch(() => {});
  const frame = await page.$('.meta-celular iframe');
  ok(Boolean(frame), 'creativos: vista previa en el modal (iframe)');
  await esperar(600);
  await page.screenshot({ path: path.join(SHOTS, 'meta-creativos-previa.png') });
  await clicTexto('.segmentado button', 'Stories');
  await esperar(1200);
  ok(await page.evaluate(() => /INSTAGRAM_STORY/.test(document.querySelector('.meta-celular iframe')?.src || '')), 'creativos: cambia a Stories');
  await page.keyboard.press('Escape');
  await page.screenshot({ path: path.join(SHOTS, 'meta-creativos.png'), fullPage: true });

  // ── Lanzador ──
  await page.goto(`${BASE}/meta-ads/lanzar`, { waitUntil: 'networkidle2' });
  ok(await texto('Dónde se publica'), 'lanzador: tres pasos');
  await clicTexto('.meta-origen button', 'Biblioteca');
  await page.waitForSelector('.meta-biblio-acciones button', { timeout: 8000 });
  await clicTexto('.meta-biblio-acciones button', 'Elegir todos');
  ok(await texto('En este lanzamiento'), 'lanzador: creativos elegidos');
  await page.waitForSelector('.meta-lateral .meta-celular iframe', { timeout: 10000 }).catch(() => {});
  ok(Boolean(await page.$('.meta-lateral .meta-celular iframe')), 'lanzador: vista previa al costado');
  await clicTexto('.meta-paso-pie button', 'Seguir con los textos');
  await page.waitForSelector('.meta-form-textos textarea');
  await page.type('.meta-form-textos textarea', 'Nueva colección de verano. Envío gratis.');
  await page.type('.meta-form-textos .meta-textos:nth-of-type(2) input', '30% OFF esta semana');
  await page.type('.meta-form-textos input[type=url]', 'https://tienda.com/verano');
  await clicTexto('.meta-paso-pie button', 'Seguir con el destino');
  await page.waitForSelector('.meta-destino input[type=number]');
  await page.type('.meta-destino input[type=number]', '20000');
  ok(await texto('Todo listo para lanzar'), 'lanzador: checklist en verde');
  await page.screenshot({ path: path.join(SHOTS, 'meta-lanzador.png'), fullPage: true });
  await clicTexto('.meta-resumen-botones button', 'Lanzar');
  await page.waitForSelector('dialog[open] .modal-actions', { timeout: 5000 });
  await clicTexto('dialog[open] button', 'Lanzar');
  ok(await texto('Lanzado', 20000), 'lanzador: lanzamiento terminado');
  ok(await texto('Borradores e historial'), 'lanzador: historial');
  await page.screenshot({ path: path.join(SHOTS, 'meta-lanzado.png'), fullPage: true });

  // ── Campañas ──
  await page.goto(`${BASE}/meta-ads`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.meta-tabla tbody tr', { timeout: 8000 }).catch(() => {});
  ok(await texto('Ventas Verano'), 'campañas: tabla con campañas');
  await page.click('.meta-tabla .meta-abrir');
  ok(await texto('Público amplio'), 'campañas: se abren los conjuntos');
  const sw = await page.$('.meta-tabla .mini-switch[aria-checked="true"]');
  await sw.click();
  ok(await texto('Pausado'), 'campañas: pausar (toast)');
  await page.screenshot({ path: path.join(SHOTS, 'meta-campanias.png'), fullPage: true });

  // ── Integraciones ──
  await page.goto(`${BASE}/integraciones`, { waitUntil: 'networkidle2' });
  ok(await texto('Meta Ads') && await texto('Tienda Test'), 'integraciones: tarjeta de Meta Ads con la página');
  const card = await page.$('#meta-ads');
  if (card) await card.screenshot({ path: path.join(SHOTS, 'meta-integraciones.png') });

  // ── Celular ──
  await page.setViewport({ width: 390, height: 844, isMobile: true });
  await page.goto(`${BASE}/meta-ads/lanzar`, { waitUntil: 'networkidle2' });
  await esperar(800);
  await page.screenshot({ path: path.join(SHOTS, 'meta-lanzador-celular.png'), fullPage: true });

  const reales = errores.filter(e => !/favicon/.test(e));
  ok(!reales.length, `sin errores de consola ni HTTP ≥ 400${reales.length ? `: ${reales.slice(0, 6).join(' | ')}` : ''}`);
  await browser.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO OK');
  process.exit(fallas ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
