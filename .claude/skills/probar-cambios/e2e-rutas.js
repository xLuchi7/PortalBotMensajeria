// Recorrido en Chrome de la Fase 1: URLs sin Cliente, selector del admin,
// links viejos, invitación y primeros pasos. Contra fake-server (:3197).
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const BASE = 'http://localhost:3197';
fs.mkdirSync('shots', { recursive: true });
let fallas = 0;
const ok = (n, c, x = '') => { console.log(`${c ? 'OK  ' : 'FAIL'} ${n}${c ? '' : ` ${x}`}`); if (!c) fallas++; };

(async () => {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--window-size=1400,900'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  const errores = [];
  page.on('console', m => { if (m.type() === 'error') errores.push(m.text()); });
  page.on('pageerror', e => errores.push(e.message));
  page.on('response', r => { if (r.status() >= 400 && r.url().includes('/api/')) errores.push(`${r.status()} ${r.url()}`); });
  const ruta = () => new URL(page.url()).pathname;
  const ir = async p => { await page.goto(BASE + p, { waitUntil: 'networkidle2' }); };
  const login = async (email, password) => {
    await ir('/login');
    await page.evaluate(async (e, p) => {
      await fetch('/api/logout', { method: 'POST', headers: { 'X-Requested-With': 'portal' } });
      await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal' }, body: JSON.stringify({ email: e, password: p }) });
    }, email, password);
  };
  const texto = () => page.evaluate(() => document.body.innerText);

  // ── Admin ──
  await login('admin@test.com', 'admin');
  await ir('/');
  ok('admin sin cliente → /admin/clientes', ruta() === '/admin/clientes', ruta());
  await page.screenshot({ path: 'shots/01-admin-clientes.png' });
  await ir('/dashboard');
  ok('admin sin cliente en /dashboard → /admin/clientes', ruta() === '/admin/clientes', ruta());

  // Entrar a Cliente 1 desde la lista
  const botones = await page.$$('button.btn-accent');
  await botones[0].click();
  await page.waitForFunction(() => location.pathname === '/dashboard', { timeout: 5000 }).catch(() => {});
  ok('Entrar → /dashboard', ruta() === '/dashboard', ruta());
  await new Promise(r => setTimeout(r, 600));
  ok('muestra nombre del cliente', (await texto()).includes('Cliente de Prueba'));
  await page.screenshot({ path: 'shots/02-inicio.png' });

  // Menú: cada link sin id
  const links = await page.$$eval('.sidebar-nav a', as => as.map(a => a.getAttribute('href')));
  ok('links del menú sin /clientes/', links.length > 5 && links.every(h => !h.startsWith('/clientes/')), links.join(','));
  for (const p of ['/dashboard', '/chats', '/atencion-humana', '/reclamos', '/consultas', '/ventas-bot', '/pedidos-shopify', '/envios', '/carritos-abandonados', '/articulos', '/configuracion-ia', '/integraciones', '/bienvenida', '/articulos/2/editar']) {
    await ir(p);
    const t = await texto();
    ok(`carga ${p}`, ruta() === p && !t.includes('Página no encontrada') && !/no encontramos/i.test(t.slice(0, 300)), `${ruta()} ${t.slice(0, 120)}`);
  }
  await ir('/bienvenida');
  await page.screenshot({ path: 'shots/03-bienvenida.png', fullPage: true });

  // Recargar mantiene el cliente
  await ir('/chats');
  await page.reload({ waitUntil: 'networkidle2' });
  ok('recargar mantiene cliente', ruta() === '/chats' && (await texto()).includes('Cliente de Prueba'));

  // Selector: cambiar a Luma Uruguay
  await page.$eval('.selector-cliente > button', b => b.click()); // el menú contraído lo tapa
  await page.waitForSelector('.selector-cliente-lista button', { timeout: 3000 });
  await page.type('.selector-cliente-menu input', 'luma');
  await page.screenshot({ path: 'shots/04-selector.png' });
  await page.keyboard.press('Enter');
  await new Promise(r => setTimeout(r, 900));
  ok('selector cambia a Luma (se queda en /chats)', ruta() === '/chats' && (await texto()).includes('Luma Uruguay'), ruta());

  // Link viejo de otro cliente
  await ir('/clientes/1/chats?chat=5491132101982');
  await new Promise(r => setTimeout(r, 800));
  ok('link viejo → /chats?chat=… y elige cliente 1', ruta() === '/chats' && page.url().includes('chat=5491132101982') && (await texto()).includes('Cliente de Prueba'), page.url());
  await ir('/clientes/1/mensajes');
  ok('link viejo /mensajes → /chats', ruta() === '/chats', ruta());
  await ir('/clientes');
  ok('/clientes → /admin/clientes', ruta() === '/admin/clientes', ruta());
  await ir('/clientes/1/editar');
  ok('/clientes/1/editar → /admin/clientes/1/editar', ruta() === '/admin/clientes/1/editar', ruta());
  await ir('/usuarios');
  // /usuarios es la pantalla de usuarios y perfiles del negocio elegido (el ABM global sigue en /admin/usuarios).
  ok('/usuarios → usuarios del negocio', ruta() === '/usuarios' && (await texto()).includes('Perfiles'), ruta());

  // Alta con invitación
  await ir('/admin/clientes/nuevo');
  await page.type('input[name=razonSocial]', 'Kiosco Ejemplo');
  await page.type('input[name=cuit]', '30555666777');
  await page.type('input[name=email]', 'kiosco@ejemplo.com');
  await page.click('button[type=submit]');
  await page.waitForSelector('.invitacion-link input', { timeout: 5000 }).catch(() => {});
  const link = await page.$eval('.invitacion-link input', i => i.value).catch(() => '');
  ok('alta muestra link de invitación', link.includes('/activar/'), link);
  await page.screenshot({ path: 'shots/05-invitacion.png' });

  // ── Activar cuenta (sin sesión) ──
  await page.evaluate(() => fetch('/api/logout', { method: 'POST', headers: { 'X-Requested-With': 'portal' } }));
  await page.goto(link, { waitUntil: 'networkidle2' });
  await page.waitForSelector('input[name=password]', { timeout: 5000 }).catch(() => {});
  ok('pantalla activar muestra email', (await texto()).toLowerCase().includes('kiosco@ejemplo.com'));
  await page.screenshot({ path: 'shots/06-activar.png' });
  await page.type('input[name=password]', 'una frase larga');
  await page.type('input[name=repetir]', 'una frase larga');
  await page.click('button[type=submit]');
  await page.waitForFunction(() => location.pathname === '/bienvenida', { timeout: 5000 }).catch(() => {});
  ok('activar → /bienvenida logueado', ruta() === '/bienvenida', ruta());
  await new Promise(r => setTimeout(r, 500));
  ok('bienvenida con nombre del negocio', (await texto()).includes('Kiosco Ejemplo'));
  await page.screenshot({ path: 'shots/07-bienvenida-nuevo.png', fullPage: true });
  await ir('/inicio');
  ok('/inicio → dashboard con tarjeta de primeros pasos', Boolean(await page.$('.tarjeta-pasos')));
  await ir('/admin/clientes');
  ok('cliente no entra a /admin', !ruta().startsWith('/admin'), ruta());
  await ir('/clientes/1/chats');
  ok('cliente con link viejo de OTRO cliente → /', !page.url().includes('/clientes/1') && ruta() !== '/chats', ruta());

  // Link usado
  await page.evaluate(() => fetch('/api/logout', { method: 'POST', headers: { 'X-Requested-With': 'portal' } }));
  await page.goto(link, { waitUntil: 'networkidle2' });
  await new Promise(r => setTimeout(r, 500));
  ok('link usado muestra error', /ya se usó o venció/i.test(await texto()));
  await page.screenshot({ path: 'shots/08-link-usado.png' });

  // Recuperar
  await ir('/login');
  ok('login tiene link a recuperar', Boolean(await page.$('a[href="/recuperar"]')));
  await ir('/recuperar');
  await page.type('input[name=email]', 'cliente@test.com');
  await page.click('button[type=submit]');
  await new Promise(r => setTimeout(r, 800));
  ok('recuperar → revisá tu mail', /revisá tu mail/i.test(await texto()));
  await page.screenshot({ path: 'shots/09-recuperar.png' });

  // Cliente normal
  await login('cliente@test.com', 'cliente');
  await ir('/');
  ok('cliente → /dashboard', ruta() === '/dashboard', ruta());
  await ir('/clientes/1/integraciones');
  ok('cliente con link viejo propio → /integraciones', ruta() === '/integraciones', ruta());

  // Celular
  await page.setViewport({ width: 390, height: 844, isMobile: true });
  await ir('/inicio');
  const tabs = await page.$$eval('.tabbar a', as => as.map(a => a.getAttribute('href')));
  ok('tabbar sin id', tabs.length === 4 && tabs.every(h => !h.includes('clientes')), tabs.join(','));
  await page.screenshot({ path: 'shots/10-celular.png' });

  const relevantes = errores.filter(e => !/favicon|401|sesion-vencida|404 .*publico\/invitacion|403 .*\/clientes\/1\//.test(e));
  ok('sin errores de consola/HTTP inesperados', relevantes.length === 0, '\n  ' + relevantes.join('\n  '));
  await browser.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo OK');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
