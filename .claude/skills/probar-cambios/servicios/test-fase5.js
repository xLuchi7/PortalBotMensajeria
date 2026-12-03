// Fase 5: Tiendanube + Mercado Libre con DB y APIs falsas.
const ROOT = process.argv[2] || 'D:/Mis Proyectos/Portal_Mensajeria';
const path = require('path');
const crypto = require('crypto');
process.env.SESSION_SECRET = 'x'.repeat(40);
process.env.TIENDANUBE_APP_ID = '999';
process.env.TIENDANUBE_CLIENT_SECRET = 'secreto-tn';
process.env.ML_CLIENT_ID = '777';
process.env.ML_CLIENT_SECRET = 'secreto-ml';
process.env.APP_URL = 'https://portal.test';
let ok = true;
const check = (c, m, x) => { console.log(c ? 'OK  ' : 'FAIL', m, c ? '' : JSON.stringify(x ?? '')); if (!c) ok = false; };
const stub = (rel, exports) => { const id = require.resolve(path.join(ROOT, rel)); require.cache[id] = { id, filename: id, loaded: true, exports }; };

// ── DB falsa ──
const conexiones = new Map(); // `${c}:${p}` -> fila
const articulos = new Map(); // `${c}:${origen}:${ext}` -> fila
const pedidos = new Map();
const preguntas = new Map();
const llamadas = [];
const ejecutar = async (proc, params = {}) => {
  const p = Object.fromEntries(Object.entries(params).map(([k, [, v]]) => [k, v]));
  llamadas.push(proc);
  const k = `${p.clienteId}:${p.plataforma}`;
  switch (proc) {
    case 'dbo.usp_Portal_TiendaConexionesListar':
      return { recordset: [...conexiones.values()].filter(f => f.clienteId === p.clienteId) };
    case 'dbo.usp_Portal_TiendaConexionesPorPlataforma':
      return { recordset: [...conexiones.values()].filter(f => f.plataforma === p.plataforma && (p.cuentaId == null || f.cuentaId === p.cuentaId)) };
    case 'dbo.usp_Portal_TiendaConexionGuardar': {
      const otra = [...conexiones.values()].find(f => f.plataforma === p.plataforma && f.cuentaId === p.cuentaId && f.clienteId !== p.clienteId && f.estado !== 'desinstalada');
      if (otra) { const e = new Error('Esa cuenta ya está conectada a otro Cliente.'); e.number = 50030; throw e; }
      const prev = conexiones.get(k) || { catalogo: true, ultimaSync: null, cursorPedidos: null };
      conexiones.set(k, { ...prev, clienteId: p.clienteId, plataforma: p.plataforma, cuentaId: p.cuentaId, nombre: p.nombre, url: p.url, moneda: p.moneda,
        accessTokenEnc: p.accessTokenEnc, refreshTokenEnc: p.refreshTokenEnc, tokenExpira: p.tokenExpira, estado: 'activa', ultimoError: null });
      return { recordset: [] };
    }
    case 'dbo.usp_Portal_TiendaTokensGuardar': {
      const f = conexiones.get(k);
      f.accessTokenEnc = p.accessTokenEnc; if (p.refreshTokenEnc) f.refreshTokenEnc = p.refreshTokenEnc; f.tokenExpira = p.tokenExpira;
      return { recordset: [] };
    }
    case 'dbo.usp_Portal_TiendaConexionMarcar': {
      const f = conexiones.get(k); if (!f) return { recordset: [] };
      if (p.campo === 'estado') { f.estado = p.estado; f.ultimoError = p.ultimoError; }
      if (p.campo === 'catalogo') f.catalogo = p.catalogo;
      if (p.campo === 'sync') { f.ultimaSync = new Date(); f.ultimoError = null; if (f.estado === 'error') f.estado = 'activa'; }
      if (p.campo === 'cursor') f.cursorPedidos = p.cursor;
      return { recordset: [] };
    }
    case 'dbo.usp_Portal_TiendaConexionBorrar':
      conexiones.delete(k);
      for (const a of articulos.values()) if (a.clienteId === p.clienteId && a.origen === p.plataforma) a.activo = false;
      return { recordset: [] };
    case 'dbo.usp_Portal_TiendaArticuloGuardar': {
      const ak = `${p.clienteId}:${p.origen}:${p.externoId}`;
      const creado = !articulos.has(ak);
      articulos.set(ak, { ...p });
      return { recordset: [{ id: 1, creado }] };
    }
    case 'dbo.usp_Portal_TiendaArticulosDesactivar': {
      let n = 0;
      const vig = p.vigentes ? JSON.parse(p.vigentes) : null;
      for (const a of articulos.values()) {
        if (a.clienteId !== p.clienteId || a.origen !== p.origen || !a.activo) continue;
        if (p.prefijo != null ? (a.externoId === p.prefijo || a.externoId.startsWith(p.prefijo + ':')) : !vig.includes(a.externoId)) { a.activo = false; n++; }
      }
      return { recordset: [{ desactivados: n }] };
    }
    case 'dbo.usp_Portal_TiendaPedidoGuardar':
      pedidos.set(`${k}:${p.pedidoId}`, { ...p });
      return { recordset: [] };
    case 'dbo.usp_Portal_MLPreguntaGuardar': {
      const nueva = !preguntas.has(p.id);
      preguntas.set(p.id, { ...preguntas.get(p.id), ...p });
      return { recordset: [{ nueva }] };
    }
    case 'dbo.usp_Portal_MLPreguntaObtener':
      return { recordset: preguntas.has(p.id) && preguntas.get(p.id).clienteId === p.clienteId ? [preguntas.get(p.id)] : [] };
    case 'dbo.usp_Portal_MLPreguntaResponder': {
      const q = preguntas.get(p.id); q.estado = 'ANSWERED'; q.respuesta = p.respuesta; q.respondidaPor = p.respondidaPor;
      return { recordset: [] };
    }
    case 'dbo.usp_Tarea_Tomar': return { recordset: [{ tomada: true }] };
    default: throw new Error('proc inesperado ' + proc);
  }
};
stub('src/services/db.js', { sql: require(ROOT + '/node_modules/mssql'), ejecutar, getPool: async () => ({}) });
const emitidos = [];
stub('src/services/eventosService.js', { emitir: (c, t) => emitidos.push(`${c}:${t}`), TIPOS: new Set() });

// ── fetch falso ──
const pedidosFetch = [];
let rutas = [];
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  pedidosFetch.push({ url: u, opts });
  for (const [re, fn] of rutas) {
    if (re.test(u)) {
      const r = await fn(u, opts);
      const status = r.status ?? 200;
      return { ok: status < 400, status, headers: { get: h => (r.headers || {})[h.toLowerCase()] ?? null }, json: async () => r.body };
    }
  }
  throw new Error('fetch inesperado ' + u);
};

(async () => {
  const tiendas = require(ROOT + '/src/services/tiendaService.js');
  const tn = require(ROOT + '/src/services/tiendanubeService.js');
  const ml = require(ROOT + '/src/services/mercadoLibreService.js');
  const sync = require(ROOT + '/src/services/tiendasSyncService.js');

  // ═════ Tiendanube ═════
  check(tn.disponible(), 'Tiendanube disponible con las variables');
  check(tn.urlAutorizacion('abc') === 'https://www.tiendanube.com/apps/999/authorize?state=abc', 'URL de autorización');
  const cuerpo = Buffer.from(JSON.stringify({ store_id: 555, event: 'product/updated', id: 10 }));
  const firma = crypto.createHmac('sha256', 'secreto-tn').update(cuerpo).digest('hex');
  check(tn.firmaValida(cuerpo, firma), 'firma válida');
  check(!tn.firmaValida(cuerpo, firma.replace(/^./, c => (c === 'a' ? 'b' : 'a'))), 'firma alterada: rechazada');
  check(!tn.firmaValida(cuerpo, undefined), 'sin firma: rechazada');

  const producto = {
    id: 10, name: { es: 'Remera', pt: 'Camiseta' }, description: { es: '<p>Algodón&nbsp;100%</p>' }, handle: { es: 'remera' }, published: true, brand: 'Ryu', tags: 'verano, algodón',
    images: [{ src: 'https://img/1.jpg' }],
    variants: [
      { id: 1, price: '1000.00', promotional_price: '800.00', stock_management: true, stock: 5, sku: 'R-S', values: [{ es: 'S' }] },
      { id: 2, price: '1000.00', promotional_price: null, stock_management: false, stock: null, sku: null, values: [{ es: 'M' }] },
    ],
  };
  const arts = tn.articulosDeProducto(producto, { url: 'https://mitienda.com.ar' });
  check(arts.length === 2 && arts[0].externoId === '10:1' && arts[0].nombre === 'Remera - S', 'variantes con nombre', arts);
  check(arts[0].precio === '800.00' && arts[0].precioComparacion === '1000.00', 'precio promocional', arts[0]);
  check(arts[0].usaStock && arts[0].stock === 5 && !arts[1].usaStock, 'stock gestionado vs infinito');
  check(arts[0].descripcion === 'Algodón 100%' && arts[0].urlTienda === 'https://mitienda.com.ar/productos/remera/', 'descripción sin HTML y URL', arts[0]);
  check(JSON.stringify(arts[0].etiquetas) === '["verano","algodón"]', 'etiquetas');

  let webhooksCreados = [];
  rutas = [
    [/apps\/authorize\/token/, (u, o) => (JSON.parse(o.body).code === 'bueno' ? { body: { access_token: 'tok-tn', token_type: 'bearer', user_id: 555 } } : { status: 400, body: { error: 'invalid_grant' } })],
    [/\/555\/store$/, () => ({ body: { name: { es: 'Mi Tienda' }, url_with_protocol: 'https://mitienda.com.ar', main_currency: 'ARS' } })],
    [/\/555\/webhooks$/, (u, o) => { if (o.method === 'POST') { webhooksCreados.push(JSON.parse(o.body)); return { status: 201, body: {} }; } return { body: [{ id: 1, event: 'product/created', url: 'https://portal.test/tiendanube/webhooks' }] }; }],
    [/\/555\/products\/10$/, () => ({ body: producto })],
    [/\/555\/products\/11$/, () => ({ status: 404, body: { code: 404 } })],
    [/\/555\/products\?/, (u) => ({ body: u.includes('page=1') ? [producto] : [] })],
    [/\/555\/orders\/77$/, () => ({ body: { id: 77, number: 101, status: 'open', payment_status: 'paid', shipping_status: 'unshipped', total: '2500.50', currency: 'ARS', contact_name: 'Ana', contact_phone: '+54911', created_at: '2026-12-01T10:00:00-03:00', updated_at: '2026-12-01T11:00:00-03:00', products: [{ name: 'Remera - S', quantity: 2, price: '1250.25' }] } })],
    [/\/555\/orders\?/, (u) => ({ body: u.includes('page=1') ? [{ id: 78, number: 102, status: 'cancelled', total: '10', currency: 'ARS', created_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-02T12:00:00Z', products: [] }] : [] })],
  ];
  let error = null;
  try { await tn.conectar(1, 'malo'); } catch (e) { error = e; }
  check(error instanceof tn.ErrorTiendanube, 'code inválido: error claro');
  const r = await tn.conectar(1, 'bueno');
  const c1 = await tiendas.obtener(1, 'tiendanube');
  check(r.nombre === 'Mi Tienda' && c1.cuentaId === '555' && c1.accessToken === 'tok-tn', 'conecta y guarda el token cifrado', c1);
  check(!conexiones.get('1:tiendanube').accessTokenEnc.includes('tok-tn'), 'el token no queda en claro en la base');
  check(webhooksCreados.length === 8 && !webhooksCreados.some(w => w.event === 'product/created'), 'registra los webhooks que faltan (no repite)', webhooksCreados.map(w => w.event));
  const headers = pedidosFetch.find(x => /\/555\/store$/.test(x.url)).opts.headers;
  check(headers.Authorization === 'Bearer tok-tn' && /Ryu Hub/.test(headers['User-Agent']), 'headers Authorization y User-Agent', headers);
  error = null;
  try { await tiendas.guardar(2, 'tiendanube', { cuentaId: '555', accessToken: 'x' }); } catch (e) { error = e; }
  check(error instanceof tiendas.CuentaDeOtroCliente, 'la misma tienda en otro Cliente: rechazada');

  await tn.procesarAviso({ store_id: 555, event: 'product/updated', id: 10 });
  check(articulos.has('1:tiendanube:10:1') && articulos.has('1:tiendanube:10:2'), 'product/updated guarda las variantes');
  await tn.procesarAviso({ store_id: 555, event: 'product/deleted', id: 10 });
  check(!articulos.get('1:tiendanube:10:1').activo && !articulos.get('1:tiendanube:10:2').activo, 'product/deleted las desactiva');
  await tn.procesarAviso({ store_id: 555, event: 'product/updated', id: 11 });
  check(true, 'producto que ya no existe (404): no rompe');
  await tn.procesarAviso({ store_id: 555, event: 'order/paid', id: 77 });
  const ped = pedidos.get('1:tiendanube:77');
  check(ped && ped.numero === '#101' && ped.total === 2500.5 && ped.estadoPago === 'paid' && ped.comprador === 'Ana', 'order/paid guarda el pedido', ped);
  check(ped.fecha.toISOString() === '2026-12-01T10:00:00.000Z', 'fecha en hora Argentina', ped.fecha);
  check(JSON.parse(ped.items)[0].cantidad === 2, 'items del pedido');
  await tn.procesarAviso({ store_id: 999, event: 'order/paid', id: 77 });
  check(true, 'aviso de una tienda desconocida: se ignora');

  // webhookHandler
  const res = () => { const o = { codigo: null, status(c) { o.codigo = c; return o; }, send() { return o; } }; return o; };
  let rr = res(); tn.webhookHandler({ body: cuerpo, get: () => 'mala' }, rr);
  check(rr.codigo === 401, 'webhook con firma mala: 401');
  rr = res(); tn.webhookHandler({ body: cuerpo, get: () => firma }, rr);
  check(rr.codigo === 200, 'webhook firmado: 200 al toque');
  await new Promise(r2 => setTimeout(r2, 30));

  // Sync completa
  articulos.set('1:tiendanube:99:1', { clienteId: 1, origen: 'tiendanube', externoId: '99:1', activo: true });
  const s1 = await sync.sincronizar(1, 'tiendanube', { forzarCatalogo: true });
  check(s1.pedidos === 1 && s1.catalogo.creados + s1.catalogo.actualizados === 2, 'sync: pedidos y catálogo', s1);
  check(!articulos.get('1:tiendanube:99:1').activo && articulos.get('1:tiendanube:10:1').activo, 'sync completa: apaga lo que ya no está y prende lo vigente');
  check(conexiones.get('1:tiendanube').cursorPedidos.toISOString() === '2026-12-02T12:00:00.000Z', 'cursor de pedidos guardado');
  const urlOrders = pedidosFetch.filter(x => /\/orders\?/.test(x.url)).pop().url;
  check(/updated_at_min=/.test(urlOrders), 'pide solo pedidos actualizados', urlOrders);

  await tn.procesarAviso({ store_id: 555, event: 'app/uninstalled' });
  check(conexiones.get('1:tiendanube').estado === 'desinstalada', 'app/uninstalled: queda desinstalada');
  const s2 = await sync.sincronizar(1, 'tiendanube');
  check(s2.sinConexion, 'desinstalada: la sync no corre');
  const pub = tiendas.publica(await tiendas.obtener(1, 'tiendanube'));
  check(!('accessToken' in pub) && !('refreshToken' in pub) && !('refreshTokenEnc' in pub), 'la vista pública no lleva tokens', Object.keys(pub));

  // 401 en sync → marca error
  await tn.conectar(1, 'bueno');
  rutas.unshift([/\/555\/orders\?/, () => ({ status: 401, body: {} })]);
  error = null;
  try { await sync.sincronizar(1, 'tiendanube'); } catch (e) { error = e; }
  check(error && conexiones.get('1:tiendanube').estado === 'error', 'token inválido: conexión en error', conexiones.get('1:tiendanube'));
  rutas.shift();

  // ═════ Mercado Libre ═════
  let refreshes = 0;
  let tokenVigente = 'at-1';
  let refreshVigente = 'rt-1';
  const respondidas = [];
  rutas = [
    [/oauth\/token$/, (u, o) => {
      const b = new URLSearchParams(o.body);
      check(o.headers['Content-Type'] === 'application/x-www-form-urlencoded', 'token: form-urlencoded');
      if (b.get('grant_type') === 'authorization_code') return { body: { access_token: 'at-1', refresh_token: 'rt-1', expires_in: 21600, user_id: 4242 } };
      if (b.get('refresh_token') !== refreshVigente) return { status: 400, body: { error: 'invalid_grant' } };
      refreshes++;
      tokenVigente = `at-${refreshes + 1}`;
      refreshVigente = `rt-${refreshes + 1}`;
      return { body: { access_token: tokenVigente, refresh_token: refreshVigente, expires_in: 21600 } };
    }],
    [/\/users\/me$/, () => ({ body: { id: 4242, nickname: 'VENDEDOR', permalink: 'https://perfil' } })],
    [/\/users\/4242\/items\/search/, (u) => ({ body: u.includes('scroll_id') ? { results: [] } : { results: ['MLA1', 'MLA2'], scroll_id: 's1' } })],
    [/\/items\?ids=/, () => ({ body: [
      { code: 200, body: { id: 'MLA1', title: 'Zapatilla', price: 5000, available_quantity: 3, status: 'active', permalink: 'https://ml/1', pictures: [{ secure_url: 'https://p/1' }], variations: [{ id: 11, price: 5000, available_quantity: 1, attribute_combinations: [{ value_name: '40' }] }, { id: 12, price: 5000, available_quantity: 2, attribute_combinations: [{ value_name: '41' }] }] } },
      { code: 200, body: { id: 'MLA2', title: 'Media', price: 300, available_quantity: 10, status: 'active', seller_custom_field: 'MED', variations: [] } },
    ] })],
    [/\/orders\/search/, () => ({ body: { results: [{ id: 9001, status: 'paid', total_amount: 5000, currency_id: 'ARS', buyer: { id: 1, nickname: 'COMPRADOR' }, order_items: [{ item: { title: 'Zapatilla' }, quantity: 1, unit_price: 5000 }], date_created: '2026-12-01T15:00:00.000-04:00', date_last_updated: '2026-12-01T16:00:00.000-04:00' }] } })],
    [/\/orders\/9002$/, (u, o) => (o.headers.Authorization === `Bearer ${tokenVigente}` ? { body: { id: 9002, status: 'cancelled', total_amount: 1, currency_id: 'ARS', order_items: [], date_created: '2026-12-01T15:00:00Z' } } : { status: 401, body: {} })],
    [/\/questions\/search/, () => ({ body: { questions: [{ id: 501, text: '¿Hay talle 42?', status: 'UNANSWERED', item_id: 'MLA1', date_created: '2026-12-02T10:00:00.000-03:00' }] } })],
    [/\/questions\/502/, () => ({ body: { id: 502, text: '¿Envío gratis?', status: 'UNANSWERED', item_id: 'MLA2', date_created: '2026-12-02T11:00:00.000-03:00' } })],
    [/\/items\/MLA1\?attributes/, () => ({ body: { title: 'Zapatilla', permalink: 'https://ml/1' } })],
    [/\/items\/MLA2\?attributes/, () => ({ body: { title: 'Media', permalink: 'https://ml/2' } })],
    [/\/items\/MLA9$/, () => ({ status: 404, body: {} })],
    [/\/answers$/, (u, o) => { const b = JSON.parse(o.body); if (/@/.test(b.text)) return { status: 400, body: { message: 'contact info' } }; respondidas.push(b); return { body: { ok: true } }; }],
  ];
  check(ml.urlAutorizacion({ state: 's', redirectUri: 'https://portal.test/mercadolibre/callback' }).startsWith('https://auth.mercadolibre.com.ar/authorization?response_type=code&client_id=777'), 'URL de autorización ML');
  const rml = await ml.conectar(1, { code: 'c', redirectUri: 'https://portal.test/mercadolibre/callback' });
  const cml = await tiendas.obtener(1, 'mercadolibre');
  check(rml.nombre === 'VENDEDOR' && cml.cuentaId === '4242' && cml.refreshToken === 'rt-1', 'ML conectado con refresh token', cml);

  // Token por vencer: dos llamadas a la vez → un solo refresh, y se guarda el último.
  conexiones.get('1:mercadolibre').tokenExpira = new Date(Date.now() + 60 * 1000);
  const [a, b] = await Promise.all([ml.sincronizarPreguntas(1), ml.sincronizarPedidos(1)]);
  check(refreshes === 1, 'dos llamadas simultáneas: un solo refresh', refreshes);
  const tras = await tiendas.obtener(1, 'mercadolibre');
  check(tras.refreshToken === 'rt-2' && tras.accessToken === 'at-2', 'se guarda el refresh nuevo', tras);
  check(a === 1 && b === 1, 'preguntas y pedidos traídos', { a, b });
  const q501 = preguntas.get(501);
  check(q501 && q501.itemTitulo === 'Zapatilla' && q501.estado === 'UNANSWERED', 'pregunta guardada con el título de la publicación', q501);
  const p9001 = pedidos.get('1:mercadolibre:9001');
  check(p9001 && p9001.estado === 'pagado' && p9001.fecha.toISOString() === '2026-12-01T16:00:00.000Z', 'pedido ML en hora Argentina', p9001);

  // Conexión leída antes del refresh (refresh viejo): no lo vuelve a gastar.
  const vieja = { ...cml, tokenExpira: new Date(Date.now() + 1000) };
  await ml.mantenerToken(vieja);
  check(refreshes === 1, 'conexión vieja en memoria: usa el token renovado, sin otro refresh', refreshes);

  // Otra instancia renovó (refresh en la base distinto): el nuestro da invalid_grant y se relee.
  conexiones.get('1:mercadolibre').tokenExpira = new Date(Date.now() - 1000);
  refreshVigente = 'rt-X';
  const { cifrar } = require(ROOT + '/src/services/cryptoService.js');
  let leida = await tiendas.obtener(1, 'mercadolibre');
  leida.tokenExpira = new Date(Date.now() - 1000);
  conexiones.get('1:mercadolibre').refreshTokenEnc = cifrar('rt-X');
  conexiones.get('1:mercadolibre').accessTokenEnc = cifrar('at-de-otra');
  error = null;
  let tok;
  try { tok = await (async () => { await ml.mantenerToken(leida); return 'ok'; })(); } catch (e) { error = e; }
  check(!error && conexiones.get('1:mercadolibre').estado !== 'error', 'carrera con otra instancia: no marca error', { error: error?.message, estado: conexiones.get('1:mercadolibre').estado });

  // Carrera real (sin nada en memoria): Cliente 3, otra instancia ya gastó rt-viejo.
  conexiones.set('3:mercadolibre', { clienteId: 3, plataforma: 'mercadolibre', cuentaId: '9', estado: 'activa', catalogo: true,
    accessTokenEnc: cifrar('at-viejo'), refreshTokenEnc: cifrar('rt-viejo'), tokenExpira: new Date(Date.now() - 1000) });
  const leida3 = await tiendas.obtener(3, 'mercadolibre');
  conexiones.get('3:mercadolibre').accessTokenEnc = cifrar('at-nuevo-otra');
  conexiones.get('3:mercadolibre').refreshTokenEnc = cifrar('rt-nuevo-otra');
  conexiones.get('3:mercadolibre').tokenExpira = new Date(Date.now() + 3600e3);
  error = null;
  try { await ml.mantenerToken(leida3); } catch (e) { error = e; }
  check(!error && conexiones.get('3:mercadolibre').estado === 'activa', 'carrera real: relee el token de la otra instancia sin marcar error', error?.message);

  // 401 en una llamada: renueva y reintenta.
  refreshVigente = 'rt-X';
  conexiones.get('1:mercadolibre').tokenExpira = new Date(Date.now() + 3600e3 * 5);
  tokenVigente = 'otro-token-que-no-tenemos';
  // el próximo refresh emite at-N y lo vuelve vigente
  await ml.procesarNotificacion({ application_id: 777, user_id: 4242, topic: 'orders_v2', resource: '/orders/9002' });
  check(pedidos.has('1:mercadolibre:9002'), '401: renueva el token y reintenta', [...pedidos.keys()]);

  await ml.procesarNotificacion({ application_id: 1, user_id: 4242, topic: 'orders_v2', resource: '/orders/9003' });
  check(!pedidosFetch.some(x => /orders\/9003/.test(x.url)), 'notificación de otra app: se ignora');
  await ml.procesarNotificacion({ application_id: '777', user_id: 4242, topic: 'questions', resource: '/questions/502' });
  check(preguntas.get(502)?.itemTitulo === 'Media', 'notificación de pregunta nueva');

  // Responder
  error = null;
  try { await ml.responderPregunta(1, 502, '   ', 'yo'); } catch (e) { error = e; }
  check(error instanceof ml.ErrorRespuesta, 'respuesta vacía: rechazada');
  error = null;
  try { await ml.responderPregunta(2, 502, 'hola', 'yo'); } catch (e) { error = e; }
  check(error?.message === 'Pregunta No Encontrada', 'pregunta de otro Cliente: no encontrada');
  error = null;
  try { await ml.responderPregunta(1, 502, 'escribime a a@b.com', 'yo'); } catch (e) { error = e; }
  check(error instanceof ml.ErrorRespuesta && preguntas.get(502).estado === 'UNANSWERED', 'ML rechaza la respuesta: error claro y sigue pendiente', error?.message);
  await ml.responderPregunta(1, 502, 'Sí, envío gratis', 'ana@test.com');
  check(respondidas[0]?.question_id === 502 && preguntas.get(502).estado === 'ANSWERED' && preguntas.get(502).respondidaPor === 'ana@test.com', 'respuesta publicada y guardada');
  error = null;
  try { await ml.responderPregunta(1, 502, 'otra', 'yo'); } catch (e) { error = e; }
  check(error?.message === 'Esa Pregunta Ya No Se Puede Responder', 'no se responde dos veces');

  // Catálogo ML
  const cat = await ml.sincronizarCatalogo(1);
  check(cat.creados === 3 && articulos.get('1:mercadolibre:MLA1:11').nombre === 'Zapatilla - 40' && articulos.get('1:mercadolibre:MLA2').codigo === 'MED', 'catálogo ML con variaciones', cat);
  await ml.procesarNotificacion({ application_id: 777, user_id: 4242, topic: 'items', resource: '/items/MLA9' });
  check(true, 'item borrado (404): no rompe');
  await tiendas.marcar(1, 'mercadolibre', 'catalogo', { catalogo: false });
  check((await ml.sincronizarCatalogo(1)) === null, 'catálogo apagado: no sincroniza');
  const n = await tiendas.desactivarFaltantes(1, 'mercadolibre', []);
  check(n === 3, 'apagar catálogo desactiva sus artículos', n);

  // Refresh vencido de verdad → error y aviso para reconectar
  conexiones.set('5:mercadolibre', { clienteId: 5, plataforma: 'mercadolibre', cuentaId: '4242', estado: 'activa', catalogo: true,
    accessTokenEnc: cifrar('at-5'), refreshTokenEnc: cifrar('rt-5'), tokenExpira: new Date(Date.now() - 1000) });
  refreshVigente = 'nadie';
  error = null;
  try { await ml.sincronizarPedidos(5); } catch (e) { error = e; }
  check(error && conexiones.get('5:mercadolibre').estado === 'error' && /Volvé a conectar/.test(conexiones.get('5:mercadolibre').ultimoError), 'refresh vencido: pide reconectar', conexiones.get('5:mercadolibre'));
  conexiones.delete('5:mercadolibre');

  // Handler de notificaciones: 200 siempre y al toque
  let rn = res(); ml.notificacionHandler({ body: {} }, rn);
  check(rn.codigo === 200, 'notificación incompleta: 200 igual');

  await tiendas.borrar(1, 'mercadolibre');
  check(!(await tiendas.obtener(1, 'mercadolibre')), 'desconectar borra la conexión');

  console.log(ok ? 'TODO OK' : 'HAY FALLAS');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
