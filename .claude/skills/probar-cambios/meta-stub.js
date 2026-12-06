// Meta Ads en memoria para fake-server.js: procedures usp_Portal_MetaAds* y una
// Graph API falsa (graph.facebook.com y graph-video.facebook.com) vía global.fetch.
// Cliente 1: cuenta act_1234567890 (ARS) conectada con ads_management, sin página
// elegida. Cliente 2: sin Meta. Un creativo cuyo nombre tenga "falla" lo rechaza
// Meta (sirve para probar "Lanzado con errores" + Reintentar). El objeto 555555
// es de otra cuenta (delaCuenta tiene que rechazarlo).
// GET http://localhost:3199/graph-log devuelve las llamadas a Meta; ?limpiar=1 las borra.
const http = require('http');

module.exports = function metaStub({ spFalsos, vacio }) {
  process.env.WHATSAPP_ACCESS_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN || 'token-tech-provider-falso';
  process.env.META_APP_ID = process.env.META_APP_ID || '123';
  process.env.META_APP_SECRET = process.env.META_APP_SECRET || 'secreto-meta';

  const ahora = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString();
  const CUENTA = '1234567890';
  const conexiones = new Map([[1, {
    clienteId: 1, adAccountId: CUENTA, tokenEnc: null, nombreCuenta: 'Cuenta Tienda Test', moneda: 'ARS', zonaHoraria: 'America/Argentina/Buenos_Aires',
    estado: 'activa', ultimoError: null, syncDesde: null, ultimaSync: null, fechaAlta: ahora(), tokenExpira: null,
    permisos: 'ads_management,ads_read,business_management,pages_show_list,pages_read_engagement,instagram_basic',
    paginaId: null, paginaNombre: null, instagramId: null, instagramUsuario: null, pixelId: null, pixelNombre: null, paisDefecto: 'AR', urlTagsDefecto: null,
  }]]);
  const creativos = [];
  const plantillas = [];
  const lanzamientos = [];
  let sig = 1;

  spFalsos['dbo.usp_Portal_MetaAdsConexionObtener'] = ({ clienteId }) => ({ recordset: conexiones.has(clienteId) ? [{ ...conexiones.get(clienteId) }] : [] });
  spFalsos['dbo.usp_Portal_MetaAdsPermisosGuardar'] = ({ clienteId, permisos }) => { const c = conexiones.get(clienteId); if (c) c.permisos = permisos; return vacio(); };
  spFalsos['dbo.usp_Portal_MetaAdsAjustesGuardar'] = (p) => { const c = conexiones.get(p.clienteId); if (c) { const { clienteId, ...resto } = p; Object.assign(c, resto); } return vacio(); };
  spFalsos['dbo.usp_Portal_MetaAdsConexionCambiar'] = ({ clienteId, accion }) => { if (accion === 'eliminar') conexiones.delete(clienteId); return vacio(); };
  spFalsos['dbo.usp_Portal_MetaAdsConexionGuardar'] = (p) => {
    const c = conexiones.get(p.clienteId) || { clienteId: p.clienteId, permisos: null, fechaAlta: ahora() };
    Object.assign(c, { adAccountId: p.adAccountId, tokenEnc: p.tokenEnc, nombreCuenta: p.nombreCuenta, moneda: p.moneda, zonaHoraria: p.zonaHoraria, estado: 'activa', ultimoError: null });
    conexiones.set(p.clienteId, c);
    return vacio();
  };

  spFalsos['dbo.usp_Portal_MetaAdsCreativoGuardar'] = (p) => {
    const id = sig++;
    creativos.push({ ...p, id, eliminado: false, error: null, creadoEn: ahora() });
    return { recordset: [{ id }] };
  };
  spFalsos['dbo.usp_Portal_MetaAdsCreativoListar'] = ({ clienteId, adAccountId, ids }) => {
    const lista = ids ? JSON.parse(ids) : null;
    return {
      recordset: creativos.filter(c => c.clienteId === clienteId && c.adAccountId === adAccountId && !c.eliminado && (!lista || lista.includes(c.id)))
        .sort((a, b) => b.id - a.id)
        .map(({ miniatura, miniaturaTipo, ...c }) => ({ ...c, tieneMiniatura: Boolean(miniatura), version: c.creadoEn })),
    };
  };
  spFalsos['dbo.usp_Portal_MetaAdsCreativoCambiar'] = (p) => {
    const c = creativos.find(x => x.id === p.id && x.clienteId === p.clienteId);
    if (!c) return { recordset: [{ cambiados: 0 }] };
    if (p.accion === 'renombrar') c.nombre = p.nombre;
    if (p.accion === 'eliminar') c.eliminado = true;
    if (p.accion === 'estado') Object.assign(c, { estado: p.estado, error: p.error });
    return { recordset: [{ cambiados: 1 }] };
  };
  spFalsos['dbo.usp_Portal_MetaAdsCreativoMiniatura'] = ({ clienteId, id }) => {
    const c = creativos.find(x => x.id === id && x.clienteId === clienteId);
    return { recordset: c ? [{ imagen: c.miniatura, tipo: c.miniaturaTipo }] : [] };
  };

  spFalsos['dbo.usp_Portal_MetaAdsPlantillaListar'] = ({ clienteId }) => ({ recordset: plantillas.filter(p => p.clienteId === clienteId) });
  spFalsos['dbo.usp_Portal_MetaAdsPlantillaGuardar'] = ({ clienteId, nombre, textos }) => {
    let p = plantillas.find(x => x.clienteId === clienteId && x.nombre === nombre);
    if (p) p.textos = textos; else { p = { id: sig++, clienteId, nombre, textos, actualizadoEn: ahora() }; plantillas.push(p); }
    return { recordset: [{ id: p.id }] };
  };
  spFalsos['dbo.usp_Portal_MetaAdsPlantillaEliminar'] = ({ clienteId, id }) => {
    const i = plantillas.findIndex(x => x.id === id && x.clienteId === clienteId);
    if (i >= 0) plantillas.splice(i, 1);
    return { recordset: [{ cambiados: i >= 0 ? 1 : 0 }] };
  };

  spFalsos['dbo.usp_Portal_MetaAdsLanzamientoGuardar'] = ({ clienteId, id, adAccountId, nombre, config, usuario }) => {
    if (id == null) {
      const l = { id: sig++, clienteId, adAccountId, nombre, estado: 'borrador', config, resultado: null, total: 0, hechos: 0, errores: 0, creadoPor: usuario, creadoEn: ahora(), actualizadoEn: null, lanzadoPor: null, lanzadoEn: null };
      lanzamientos.push(l);
      return { recordset: [{ id: l.id }] };
    }
    const l = lanzamientos.find(x => x.id === id && x.clienteId === clienteId && x.estado === 'borrador');
    if (!l) return { recordset: [{ id: null }] };
    Object.assign(l, { nombre, config, adAccountId, actualizadoEn: ahora() });
    return { recordset: [{ id }] };
  };
  spFalsos['dbo.usp_Portal_MetaAdsLanzamientoObtener'] = ({ clienteId, id }) => ({ recordset: lanzamientos.filter(l => l.id === id && l.clienteId === clienteId) });
  spFalsos['dbo.usp_Portal_MetaAdsLanzamientoListar'] = ({ clienteId }) => ({
    recordset: lanzamientos.filter(l => l.clienteId === clienteId).sort((a, b) => b.id - a.id).map(({ config, resultado, ...l }) => l),
  });
  spFalsos['dbo.usp_Portal_MetaAdsLanzamientoProgreso'] = (p) => {
    const l = lanzamientos.find(x => x.id === p.id && x.clienteId === p.clienteId);
    if (l) {
      if (p.estado === 'lanzando' && !l.lanzadoEn) Object.assign(l, { lanzadoEn: ahora(), lanzadoPor: p.usuario });
      Object.assign(l, { estado: p.estado, resultado: p.resultado ?? l.resultado, total: p.total ?? l.total, hechos: p.hechos ?? l.hechos, errores: p.errores ?? l.errores, actualizadoEn: ahora() });
    }
    return vacio();
  };
  spFalsos['dbo.usp_Portal_MetaAdsLanzamientoEliminar'] = ({ clienteId, id }) => {
    const i = lanzamientos.findIndex(x => x.id === id && x.clienteId === clienteId && x.estado === 'borrador');
    if (i >= 0) lanzamientos.splice(i, 1);
    return { recordset: [{ cambiados: i >= 0 ? 1 : 0 }] };
  };

  // ── Graph API falsa ────────────────────────────────────────────────────────
  const log = [];
  const objetos = new Map(); // id -> { account_id, name, status, daily_budget, ... }
  let sigMeta = 9000;
  const nuevoId = () => String(++sigMeta * 1000 + Math.floor(Math.random() * 999));
  const insight = (gasto) => ({ data: [{ spend: String(gasto), impressions: '12000', clicks: '340', ctr: '2.83', cpm: '1500', actions: [{ action_type: 'purchase', value: '7' }, { action_type: 'onsite_conversion.messaging_conversation_started_7d', value: '12' }], action_values: [{ action_type: 'purchase', value: String(gasto * 3.1) }] }] });
  objetos.set('8001001', { id: '8001001', account_id: CUENTA, name: 'Ventas Verano', status: 'ACTIVE', effective_status: 'ACTIVE', objective: 'OUTCOME_SALES', daily_budget: '2500000', nivel: 'campaign' });
  objetos.set('8001002', { id: '8001002', account_id: CUENTA, name: 'Retargeting 14d', status: 'PAUSED', effective_status: 'PAUSED', objective: 'OUTCOME_SALES', nivel: 'campaign' });
  objetos.set('8002001', { id: '8002001', account_id: CUENTA, name: 'Público amplio', status: 'ACTIVE', effective_status: 'ACTIVE', campaign_id: '8001001', optimization_goal: 'OFFSITE_CONVERSIONS', nivel: 'adset', targeting: { geo_locations: { countries: ['AR'] } }, billing_event: 'IMPRESSIONS', promoted_object: { pixel_id: '333', custom_event_type: 'PURCHASE' } });
  objetos.set('8002002', { id: '8002002', account_id: CUENTA, name: 'Carrito 14d', status: 'ACTIVE', effective_status: 'ACTIVE', campaign_id: '8001002', daily_budget: '800000', optimization_goal: 'OFFSITE_CONVERSIONS', nivel: 'adset' });
  objetos.set('8003001', { id: '8003001', account_id: CUENTA, name: 'Video remera', status: 'ACTIVE', effective_status: 'ACTIVE', adset_id: '8002001', nivel: 'ad', creative: { id: '77', thumbnail_url: 'https://picsum.photos/seed/a/64', effective_object_story_id: '111_4444' } });
  objetos.set('555555', { id: '555555', account_id: '999', name: 'De otro', nivel: 'campaign' });

  const responder = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const error = (code, message, extra = {}) => responder(400, { error: { code, message, ...extra } });
  const filtrar = (nivel, padre) => [...objetos.values()].filter(o => o.nivel === nivel && o.account_id === CUENTA
    && (!padre || o.campaign_id === padre || o.adset_id === padre))
    .map(o => ({ ...o, insights: insight(o.nivel === 'campaign' ? 150000 : 50000) }));

  async function leerBody(init) {
    const b = init?.body;
    if (!b) return {};
    if (b instanceof URLSearchParams) return Object.fromEntries(b);
    if (b instanceof FormData) {
      const o = {};
      for (const [k, v] of b) o[k] = typeof v === 'string' ? v : { archivo: true, size: v.size };
      return o;
    }
    return { crudo: String(b) };
  }

  const fetchReal = global.fetch;
  global.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (!/(^|\.)facebook\.com$/.test(u.hostname) || !/^graph/.test(u.hostname)) return fetchReal(url, init);
    const method = init.method || 'GET';
    const ruta = u.pathname.replace(/^\/v[\d.]+\//, '');
    const q = Object.fromEntries(u.searchParams);
    const b = method === 'GET' ? {} : await leerBody(init);
    log.push({ method, host: u.hostname, ruta, q, b });
    const p = ruta.split('/');

    if (ruta === 'oauth/access_token') return q.code === 'malo' ? error(100, 'Invalid verification code format.') : responder(200, { access_token: `token-oauth-${q.code || q.fb_exchange_token}`, expires_in: 5183944 });
    if (ruta === 'me/permissions') return responder(200, { data: ['ads_management', 'ads_read', 'business_management', 'pages_show_list', 'pages_read_engagement', 'instagram_basic'].map(permission => ({ permission, status: 'granted' })) });
    if (ruta === 'me/adaccounts') return responder(200, { data: [{ account_id: CUENTA, name: 'Cuenta Tienda Test', currency: 'ARS', account_status: 1 }] });
    const pagina = { id: '111', name: 'Tienda Test', picture: { data: { url: 'https://picsum.photos/seed/p/40' } }, instagram_business_account: { id: '222', username: 'tiendatest' } };
    if (ruta === 'me/accounts' || /\/promote_pages$/.test(ruta)) return responder(200, { data: [pagina] });
    if (/\/adspixels$/.test(ruta)) return responder(200, { data: [{ id: '333', name: 'Pixel Tienda' }] });
    if (ruta === `act_${CUENTA}` && method === 'GET') return responder(200, { name: 'Cuenta Tienda Test', currency: 'ARS', timezone_name: 'America/Argentina/Buenos_Aires', account_status: 1 });
    if (p[0] !== `act_${CUENTA}` && p[0].startsWith('act_')) return error(200, '(#200) Ad account owner has NOT grant ads_management or ads_read permission');

    if (/\/adimages$/.test(ruta) && method === 'POST') { const h = `hash${nuevoId()}`; return responder(200, { images: { x: { hash: h, url: 'https://x/i.jpg', width: 1080, height: 1350 } } }); }
    if (/\/advideos$/.test(ruta) && method === 'POST') {
      const MB = 1024 * 1024;
      if (b.upload_phase === 'start') { const id = nuevoId(); objetos.set(id, { id, nivel: 'video', size: Number(b.file_size), account_id: CUENTA }); return responder(200, { upload_session_id: `s${id}`, video_id: id, start_offset: '0', end_offset: String(Math.min(MB, Number(b.file_size))) }); }
      if (b.upload_phase === 'transfer') { const v = objetos.get(b.upload_session_id.slice(1)); const ini = Number(b.start_offset) + b.video_file_chunk.size; return responder(200, { start_offset: String(ini), end_offset: String(Math.min(ini + MB, v.size)) }); }
      if (b.upload_phase === 'finish') return responder(200, { success: true });
    }
    // Como Meta desde dic 2026: 'music' ya no es una mejora válida.
    const leer = x => { try { return typeof x === 'string' ? JSON.parse(x) : x; } catch { return null; } };
    const conMusica = dof => Boolean(leer(dof)?.creative_features_spec?.music);
    if ((/\/generatepreviews$/.test(ruta) && conMusica(leer(q.creative)?.degrees_of_freedom_spec)) || (/\/adcreatives$/.test(ruta) && method === 'POST' && conMusica(b.degrees_of_freedom_spec))) {
      return error(100, `(#100) Param key 'music' in degrees_of_freedom_spec[creative_features_spec] must be one of {IMAGE_ANIMATION, PROFILE_CARD} - got "music".`);
    }
    if (/\/generatepreviews$/.test(ruta) || /\/previews$/.test(ruta)) {
      return responder(200, { data: [{ body: `<iframe src="https://www.facebook.com/ads/api/preview_iframe.php?d=AQ${encodeURIComponent(q.ad_format)}&amp;t=1" width="540" height="690" scrolling="yes"></iframe>` }] });
    }
    if (/\/thumbnails$/.test(ruta)) return responder(200, { data: [{ uri: 'https://picsum.photos/seed/v/600', is_preferred: true }] });
    if (/\/published_posts$/.test(ruta)) return responder(200, { data: [{ id: '111_4444', message: 'Nueva colección verano 🔥', full_picture: 'https://picsum.photos/seed/f/300', created_time: '2026-11-20T10:00:00+0000', permalink_url: 'https://facebook.com/1' }], paging: {} });
    if (/\/media$/.test(ruta)) return responder(200, { data: [{ id: '17900001', caption: 'Post IG', media_type: 'IMAGE', media_url: 'https://picsum.photos/seed/i/300', permalink: 'https://instagram.com/p/1', timestamp: '2026-11-21T10:00:00+0000' }], paging: {} });

    if (ruta === `act_${CUENTA}/campaigns`) {
      if (method === 'POST') { const id = nuevoId(); objetos.set(id, { id, account_id: CUENTA, nivel: 'campaign', name: b.name, status: b.status, effective_status: b.status, objective: b.objective, daily_budget: b.daily_budget }); return responder(200, { id }); }
      return responder(200, { data: filtrar('campaign'), paging: {} });
    }
    if (ruta === `act_${CUENTA}/adsets` && method === 'POST') {
      if (!b.campaign_id || !b.name) return error(100, 'Invalid parameter', { error_user_title: 'Falta la campaña', error_user_msg: 'El conjunto necesita campaign_id.' });
      const id = nuevoId(); objetos.set(id, { id, account_id: CUENTA, nivel: 'adset', name: b.name, campaign_id: b.campaign_id, status: b.status, effective_status: b.status, daily_budget: b.daily_budget }); return responder(200, { id });
    }
    if (ruta === `act_${CUENTA}/adcreatives` && method === 'POST') {
      if (/falla/i.test(b.name)) return error(100, 'Invalid parameter', { error_user_title: 'Imagen muy chica', error_user_msg: 'La imagen tiene que medir al menos 600 px.' });
      return responder(200, { id: nuevoId() });
    }
    if (ruta === `act_${CUENTA}/ads` && method === 'POST') {
      const id = nuevoId(); objetos.set(id, { id, account_id: CUENTA, nivel: 'ad', name: b.name, adset_id: b.adset_id, status: b.status, effective_status: b.status, creative: { id: JSON.parse(b.creative).creative_id } }); return responder(200, { id });
    }
    if (p.length === 2 && ['adsets', 'ads'].includes(p[1]) && objetos.has(p[0])) return responder(200, { data: filtrar(p[1] === 'adsets' ? 'adset' : 'ad', p[0]), paging: {} });
    if (p.length === 1 && objetos.has(p[0])) {
      const o = objetos.get(p[0]);
      if (method === 'POST') { if (b.status) { o.status = b.status; o.effective_status = b.status; } if (b.daily_budget) o.daily_budget = b.daily_budget; return responder(200, { success: true }); }
      if (o.nivel === 'video') return responder(200, { status: { video_status: 'ready' } });
      return responder(200, o);
    }
    if (p.length === 1 && /^\d+$/.test(p[0]) && q.fields === 'access_token') return responder(200, { access_token: 'token-pagina', id: p[0] });
    return error(100, `Ruta falsa no implementada: ${method} ${ruta}`);
  };

  http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/graph-log') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(log));
      if (u.searchParams.get('limpiar')) log.length = 0;
      return;
    }
    res.statusCode = 404; res.end();
  }).listen(3199);
};
