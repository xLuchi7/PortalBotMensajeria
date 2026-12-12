// Saldo de IA en Chrome: pastilla de la barra, /saldo, recarga con MP falso, admin.
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const B = 'http://localhost:3197';
fs.mkdirSync('shots', { recursive: true });
let fallas = 0;
const check = (ok, txt, extra = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${txt}${ok ? '' : ' ' + extra}`); if (!ok) fallas++; };
const espera = ms => new Promise(r => setTimeout(r, ms));

async function entrar(browser, email, password) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  page.on('console', m => { if (m.type() === 'error') console.log('  consola:', m.text()); });
  page.on('response', r => { if (r.status() >= 400 && r.url().includes('/api/')) console.log('  HTTP', r.status(), r.url()); });
  await page.goto(`${B}/login`);
  await page.evaluate(async (email, password) => {
    await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal' }, body: JSON.stringify({ email, password }) });
  }, email, password);
  return page;
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const page = await entrar(browser, 'cliente@test.com', 'cliente');
  await page.goto(`${B}/chats`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.barra-saldo', { timeout: 8000 }).catch(() => {});
  const chip = await page.$eval('.barra-saldo', el => ({ txt: el.innerText, cls: el.className, href: el.getAttribute('href') })).catch(() => null);
  check(chip && /US\$/.test(chip.txt), 'pastilla de saldo en la barra', JSON.stringify(chip));
  await page.screenshot({ path: 'shots/saldo-barra.png', clip: { x: 0, y: 0, width: 1440, height: 80 } });

  await page.click('.barra-saldo');
  await page.waitForSelector('.saldo-paquetes', { timeout: 8000 }).catch(() => {});
  check(page.url().endsWith('/saldo'), 'la pastilla lleva a /saldo', page.url());
  await espera(600);
  await page.screenshot({ path: 'shots/saldo-cliente.png', fullPage: true });

  // Recargar US$ 50: el MP falso vuelve directo a /saldo?recarga=…&payment_id=…
  const antes = await page.$eval('.barra-saldo strong', el => el.innerText);
  const botones = await page.$$('.saldo-paquete');
  await botones[2].click();
  await page.click('.saldo-recargar button[type=submit]');
  await page.waitForFunction(() => !location.search.includes('recarga') && location.pathname === '/saldo', { timeout: 10000 }).catch(() => {});
  await espera(1500);
  const despues = await page.$eval('.barra-saldo strong', el => el.innerText);
  const toast = await page.$$eval('.toast', ts => ts.map(t => t.innerText).join(' | ')).catch(() => '');
  check(/Acreditado/i.test(toast), 'toast de saldo acreditado', toast);
  check(antes !== despues, 'la barra se actualiza tras recargar', `${antes} → ${despues}`);
  await page.screenshot({ path: 'shots/saldo-recargado.png', fullPage: true });

  // Celu
  await page.setViewport({ width: 390, height: 844 });
  await page.goto(`${B}/saldo`, { waitUntil: 'domcontentloaded' });
  await espera(500);
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth);
  check(ancho <= 390, 'sin scroll horizontal en el celu', ancho);
  await page.screenshot({ path: 'shots/saldo-celu.png', fullPage: true });
  await page.close();

  const adm = await entrar(browser, 'admin@test.com', 'admin');
  await adm.evaluate(async () => {
    await fetch('/api/admin/cliente-activo', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal' }, body: JSON.stringify({ clienteId: 1 }) });
  });
  await adm.goto(`${B}/saldo`, { waitUntil: 'domcontentloaded' });
  await adm.waitForSelector('.saldo-admin', { timeout: 8000 }).catch(() => {});
  check(Boolean(await adm.$('.saldo-admin')), 'admin ve el panel de cobro');
  await espera(500);
  await adm.screenshot({ path: 'shots/saldo-admin.png', fullPage: true });

  await browser.close();
  console.log(fallas ? `${fallas} FALLAS` : 'TODO OK');
})();
