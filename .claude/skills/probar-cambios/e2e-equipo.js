const puppeteer = require('puppeteer-core');
const crypto = require('crypto');
const fs = require('fs');
const B = 'http://localhost:3197';
fs.mkdirSync('shots', { recursive: true });
let fallas = 0;
const ok = (c, m, x) => { console.log(c ? 'OK  ' : 'FAIL', m, c ? '' : (x ?? '')); if (!c) fallas++; };
const espera = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', defaultViewport: { width: 1440, height: 900 } });
  const nueva = async () => {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    page.on('console', m => { if (m.type() === 'error') console.log('   [consola]', m.text()); });
    page.on('response', r => { if (r.status() >= 400 && r.url().includes('/api/')) console.log('   [http]', r.status(), r.url().replace(B, '')); });
    page.on('pageerror', e => console.log('   [pageerror]', e.message));
    return page;
  };
  const loguear = async (page, email, password) => {
    await page.goto(B + '/login');
    await page.evaluate(async (email, password) => { await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal' }, body: JSON.stringify({ email, password }) }); }, email, password);
  };
  const texto = page => page.evaluate(() => document.body.innerText);
  const clic = async (page, sel, txt) => page.evaluate((sel, txt) => { const el = [...document.querySelectorAll(sel)].find(e => e.innerText.trim().includes(txt)); if (el) el.click(); return Boolean(el); }, sel, txt);

  // ── Dueño ──
  const p = await nueva();
  await loguear(p, 'cliente@test.com', 'cliente');
  await p.goto(B + '/usuarios', { waitUntil: 'networkidle2' });
  let t = await texto(p);
  ok(t.includes('vendedor@test.com') && t.includes('Vendedor'), 'Usuarios lista al vendedor');
  await p.screenshot({ path: 'shots/eq-1-usuarios.png' });
  ok(await clic(p, 'button', 'Invitar'), 'botón Invitar');
  await espera(400);
  await p.screenshot({ path: 'shots/eq-2-invitar.png' });
  await p.type('.modal input[type=email]', 'nuevo@test.com');
  await clic(p, '.modal label, .modal .perfil-opcion, .modal [role=radio]', 'Vendedor');
  await clic(p, '.modal button', 'Mandar invitación');
  await espera(800);
  t = await texto(p);
  ok(await p.evaluate(() => [...document.querySelectorAll('.modal input')].some(i => i.value.includes('/activar/'))), 'link de invitación a la vista');
  await p.screenshot({ path: 'shots/eq-3-invitado.png' });
  await p.keyboard.press('Escape');
  await espera(300);

  await p.goto(B + '/usuarios?ver=perfiles', { waitUntil: 'networkidle2' });
  t = await texto(p);
  ok(t.includes('Acceso total') && t.includes('Vendedor'), 'pestaña Perfiles');
  await p.screenshot({ path: 'shots/eq-4-perfiles.png' });
  ok(await clic(p, 'button, .perfil-nuevo', 'Nuevo perfil'), 'Nuevo perfil');
  await espera(400);
  await p.screenshot({ path: 'shots/eq-5-editor.png', fullPage: false });
  await clic(p, '.modal button', 'Vendedor');
  await espera(200);
  await p.screenshot({ path: 'shots/eq-5b-plantilla.png' });
  const nombre = await p.$('.modal input[type=text], .modal input:not([type])');
  await nombre.click({ clickCount: 3 }); await nombre.type('Asistente');
  await clic(p, '.modal button[type=submit], .modal .btn-primary', 'Guardar');
  await espera(800);
  t = await texto(p);
  ok(t.includes('Asistente'), 'perfil Asistente creado desde la UI');
  await p.screenshot({ path: 'shots/eq-6-perfil-creado.png' });

  await p.goto(B + '/integraciones', { waitUntil: 'networkidle2' });
  await p.evaluate(() => document.getElementById('claude')?.scrollIntoView());
  await espera(300);
  t = await texto(p);
  ok(t.includes('Claude') && t.includes('/mcp'), 'tarjeta Claude en Integraciones');
  const claudeCard = await p.$('#claude');
  if (claudeCard) await claudeCard.screenshot({ path: 'shots/eq-7-claude.png' });

  // Pantalla de autorización (con una app registrada de verdad)
  const reg = await (await fetch(B + '/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], token_endpoint_auth_method: 'none' }) })).json();
  const ch = crypto.createHash('sha256').update(crypto.randomBytes(40).toString('base64url')).digest('base64url');
  const q = new URLSearchParams({ client_id: reg.client_id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', response_type: 'code', code_challenge: ch, code_challenge_method: 'S256', state: 's1' });
  await p.goto(B + '/oauth/authorize?' + q, { waitUntil: 'networkidle2' });
  ok(p.url().includes('/autorizar?'), 'authorize lleva a /autorizar');
  t = await texto(p);
  ok(t.includes('Permitir'), 'consentimiento con Permitir');
  await p.screenshot({ path: 'shots/eq-8-autorizar.png' });

  // ── Vendedor ──
  const v = await nueva();
  await loguear(v, 'vendedor@test.com', 'vendedor123');
  await v.goto(B + '/', { waitUntil: 'networkidle2' });
  await v.screenshot({ path: 'shots/eq-9-vendedor-inicio.png' });
  const menu = await v.evaluate(() => [...document.querySelectorAll('nav a, aside a')].map(a => a.getAttribute('href')));
  ok(!menu.includes('/usuarios') && !menu.includes('/reclamos') && menu.includes('/chats'), 'menú del vendedor filtrado', JSON.stringify(menu));
  await v.goto(B + '/usuarios', { waitUntil: 'networkidle2' });
  t = await texto(v);
  ok(/acceso|permiso/i.test(t), 'pantalla sin acceso en /usuarios', t.slice(0, 200));
  await v.screenshot({ path: 'shots/eq-10-sin-acceso.png' });
  await v.goto(B + '/integraciones', { waitUntil: 'networkidle2' });
  t = await texto(v);
  ok(t.includes('Claude') && !t.includes('Shopify'), 'vendedor: Integraciones solo con Claude');
  await v.screenshot({ path: 'shots/eq-11-vendedor-claude.png' });
  await v.goto(B + '/articulos', { waitUntil: 'networkidle2' });
  t = await texto(v);
  ok(t.includes('Solo lectura'), 'chip Solo lectura en Artículos');
  await v.screenshot({ path: 'shots/eq-12-articulos-solo-lectura.png' });

  // Cambiar el perfil en vivo: chats → ver, el composer se bloquea
  await p.goto(B + '/usuarios', { waitUntil: 'networkidle2' });
  await p.evaluate(async () => {
    const r = await fetch('/api/clientes/1/equipo'); const d = await r.json();
    const pf = d.perfiles.find(x => x.nombre === 'Vendedor');
    await fetch(`/api/clientes/1/equipo/perfiles/${pf.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal' }, body: JSON.stringify({ nombre: 'Vendedor', descripcion: '', permisos: { ...pf.permisos, chats: 1 } }) });
  });
  await v.goto(B + '/chats?chat=59898970017', { waitUntil: 'networkidle2' });
  await espera(500);
  t = await texto(v);
  ok(t.includes('no responder') || t.includes('puede leer'), 'chat solo lectura para el vendedor');
  await v.screenshot({ path: 'shots/eq-13-chat-solo-lectura.png' });

  // Celular
  await v.setViewport({ width: 390, height: 844 });
  await v.goto(B + '/chats', { waitUntil: 'networkidle2' });
  await v.screenshot({ path: 'shots/eq-14-celu.png' });
  await p.setViewport({ width: 390, height: 844 });
  await p.goto(B + '/usuarios?ver=perfiles', { waitUntil: 'networkidle2' });
  await p.screenshot({ path: 'shots/eq-15-celu-perfiles.png' });

  await browser.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO OK');
})().catch(e => { console.error(e); process.exit(1); });
