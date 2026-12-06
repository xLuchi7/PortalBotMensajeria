// Meta Ads por API contra fake-server.js (con meta-stub.js): ajustes de la cuenta,
// subida de imagen y video por partes, plantillas, vista previa, publicaciones,
// lanzamiento completo, lanzamiento con errores + reintento sin duplicar, gestor
// (estado y presupuesto), objetos de otra cuenta y Cliente sin Meta. OK/FAIL por paso.
// Uso: node api-meta.js (con el fake-server recién levantado).
const BASE = 'http://localhost:3197';
const LOG = 'http://localhost:3199/graph-log';
let cookie = '';
let fallas = 0;
const ok = (cond, msg, extra) => { if (!cond) fallas++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}${!cond && extra !== undefined ? ` → ${JSON.stringify(extra).slice(0, 400)}` : ''}`); };
const esperar = ms => new Promise(r => setTimeout(r, ms));

async function api(path, { method = 'GET', body, form, redirect = 'follow' } = {}) {
  const headers = { 'X-Requested-With': 'portal', Cookie: cookie };
  let b;
  if (form) b = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; b = JSON.stringify(body); }
  const res = await fetch(BASE + path, { method, headers, body: b, redirect });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const data = await res.json().catch(() => null);
  return { status: res.status, data, res };
}
const log = async (limpiar = false) => (await fetch(`${LOG}${limpiar ? '?limpiar=1' : ''}`)).json();
const C = '/api/clientes/1/meta-ads';

// Bytes con la firma de un PNG / un MP4 (el servidor mira los primeros bytes).
const png = (n = 200) => { const b = Buffer.alloc(n); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b); return b; };
const mp4 = (n) => { const b = Buffer.alloc(n); b.write('ftypisom', 4, 'ascii'); return b; };

async function esperarEstado(id, estados, max = 20000) {
  const fin = Date.now() + max;
  for (;;) {
    const r = await api(`${C}/lanzamientos/${id}`);
    if (estados.includes(r.data?.lanzamiento?.estado) || Date.now() > fin) return r.data?.lanzamiento;
    await esperar(300);
  }
}

(async () => {
  let r = await api('/api/login', { method: 'POST', body: { email: 'admin@test.com', password: 'admin' } });
  ok(r.status === 200, 'login admin', r.data);

  // ── Conexión y ajustes ──
  r = await api(`${C}/estado`);
  ok(r.data?.conexion?.puedeLanzar === true && !r.data.conexion.paginaId && !('tokenEnc' in r.data.conexion), 'estado: puede lanzar, sin página, sin token', r.data);
  r = await api(`${C}/vista-previa`, { method: 'POST', body: { item: { tipo: 'post', origen: 'fb', postId: '111_4444' } } });
  ok(r.status === 409 && r.data?.codigo === 'sin_pagina', 'vista previa sin página → 409 sin_pagina', r.data);
  r = await api(`${C}/opciones`);
  ok(r.data?.paginas?.length === 1 && r.data.paginas[0].instagram?.usuario === 'tiendatest' && r.data.pixeles?.length === 1, 'opciones: página con IG y píxel', r.data);
  r = await api(`${C}/ajustes`, { method: 'PUT', body: { paginaId: '999' } });
  ok(r.status === 400, 'ajustes con página ajena → 400', r.data);
  r = await api(`${C}/ajustes`, { method: 'PUT', body: { paginaId: '111', instagramId: '222', pixelId: '333', paisDefecto: 'uy', urlTagsDefecto: 'utm_source=meta' } });
  ok(r.data?.ok && r.data.conexion?.paginaNombre === 'Tienda Test' && r.data.conexion.instagramUsuario === 'tiendatest' && r.data.conexion.paisDefecto === 'UY', 'ajustes guardados', r.data);

  // ── Creativos ──
  const subirImagen = async (nombre, buf = png()) => {
    const f = new FormData();
    f.append('nombre', nombre);
    f.append('archivo', new Blob([buf], { type: 'image/png' }), `${nombre}.png`);
    f.append('miniatura', new Blob([png(100)], { type: 'image/png' }), 'mini');
    return api(`${C}/creativos/imagen`, { method: 'POST', form: f });
  };
  r = await subirImagen('Remera azul');
  const img1 = r.data?.id;
  ok(r.data?.ok && img1, 'subir imagen', r.data);
  r = await subirImagen('Imagen que falla');
  const imgFalla = r.data?.id;
  r = await subirImagen('Texto', Buffer.from('esto no es una imagen pero es largo'));
  ok(r.status === 400, 'archivo que no es imagen → 400', r.data);

  const video = mp4(2.5 * 1024 * 1024);
  r = await api(`${C}/creativos/video/iniciar`, { method: 'POST', body: { nombre: 'Video verano', tamano: video.length } });
  ok(r.data?.sesion && r.data.inicio === 0, 'video: iniciar', r.data);
  let { sesion, inicio, fin } = r.data || {};
  let partes = 0;
  while (sesion && inicio < video.length && partes < 10) {
    const f = new FormData();
    f.append('inicio', String(inicio));
    f.append('parte', new Blob([video.subarray(inicio, fin)]), 'parte');
    r = await api(`${C}/creativos/video/${sesion}/parte`, { method: 'POST', form: f });
    if (!r.data?.ok) break;
    ({ inicio, fin } = r.data);
    partes++;
  }
  ok(partes === 3 && inicio === video.length, `video: ${partes} partes`, r.data);
  const fT = new FormData();
  fT.append('miniatura', new Blob([png(100)], { type: 'image/png' }), 'mini');
  fT.append('duracionSeg', '14.5');
  r = await api(`${C}/creativos/video/${sesion}/terminar`, { method: 'POST', form: fT });
  const vid = r.data?.id;
  ok(r.data?.ok && vid, 'video: terminar', r.data);
  r = await api(`${C}/creativos`);
  ok(r.data?.creativos?.find(c => c.id === vid)?.estado === 'procesando', 'video queda procesando', r.data);
  await esperar(11000);
  r = await api(`${C}/creativos`);
  ok(r.data?.creativos?.find(c => c.id === vid)?.estado === 'listo', 'video listo tras vigilar', r.data);
  ok(r.data.creativos.every(c => !('miniatura' in c)), 'lista sin bytes de miniatura');
  const mini = await fetch(`${BASE}${C}/creativos/${img1}/miniatura?v=1`, { headers: { Cookie: cookie } });
  ok(mini.status === 200 && mini.headers.get('content-type') === 'image/png' && /immutable/.test(mini.headers.get('cache-control')), 'miniatura servida con caché', mini.status);

  // ── Plantillas ──
  r = await api(`${C}/plantillas`, { method: 'POST', body: { nombre: 'Promo', textos: { principales: ['a', '', 'b'], titulos: ['t'], cta: 'HACKEO', link: 'https://x.com' } } });
  ok(r.data?.ok, 'plantilla guardada', r.data);
  r = await api(`${C}/plantillas`);
  const pl = r.data?.plantillas?.[0];
  ok(pl?.textos?.principales?.length === 2 && pl.textos.cta === 'SHOP_NOW', 'plantilla limpia (sin vacíos, CTA válido)', r.data);
  r = await api(`${C}/plantillas/${pl?.id}/eliminar`, { method: 'POST' });
  ok(r.data?.ok, 'plantilla eliminada', r.data);

  // ── Vista previa ──
  await log(true);
  r = await api(`${C}/vista-previa`, { method: 'POST', body: { item: { tipo: 'creativo', id: img1 }, textos: { principales: ['Uno', 'Dos'], titulos: ['T1'], link: 'https://tienda.com', urlTags: 'utm_source=meta' }, objetivo: 'ventas', formato: 'reels_ig', indice: 1 } });
  ok(r.data?.src?.startsWith('https://www.facebook.com/ads/api/preview_iframe.php') && !r.data.src.includes('&amp;'), 'vista previa: src de facebook.com', r.data);
  let l = await log();
  const previas = l.filter(x => /generatepreviews/.test(x.ruta));
  const prev = previas.pop();
  const spec = prev && JSON.parse(prev.q.creative);
  ok(previas.length === 1 && JSON.parse(previas[0].q.creative).degrees_of_freedom_spec.creative_features_spec.music && !spec.degrees_of_freedom_spec.creative_features_spec.music,
    'vista previa: Meta rechaza la mejora "music" → reintenta sin ella', l.map(x => x.ruta));
  ok(prev?.q.ad_format === 'INSTAGRAM_REELS' && spec?.object_story_spec?.link_data?.message === 'Dos' && spec.object_story_spec.instagram_user_id === '222', 'vista previa: variante elegida, formato e Instagram', prev);
  ok(spec?.degrees_of_freedom_spec?.creative_features_spec?.image_touchups?.enroll_status === 'OPT_OUT', 'vista previa: mejoras de Meta apagadas', spec);
  await log(true);
  r = await api(`${C}/vista-previa`, { method: 'POST', body: { item: { tipo: 'creativo', id: vid }, textos: { principales: ['V'], link: 'https://tienda.com' }, objetivo: 'ventas' } });
  l = await log();
  const pvs = l.filter(x => /generatepreviews/.test(x.ruta));
  const pv = pvs[pvs.length - 1];
  ok(pvs.length === 1 && !JSON.parse(pv.q.creative).degrees_of_freedom_spec.creative_features_spec.music, 'vista previa: ya no manda "music" (se acuerda)', pvs);
  ok(r.data?.src && JSON.parse(pv.q.creative).object_story_spec?.video_data?.image_url, 'vista previa de video con portada', pv);
  r = await api(`${C}/anuncios/8003001/vista-previa?formato=feed_ig`);
  ok(r.data?.src, 'vista previa de un anuncio existente', r.data);
  r = await api(`${C}/anuncios/555555/vista-previa`);
  ok(r.status === 404, 'vista previa de anuncio de otra cuenta → 404', r.data);

  // ── Publicaciones y destino ──
  r = await api(`${C}/publicaciones?origen=fb`);
  ok(r.data?.items?.[0]?.id === '111_4444', 'publicaciones de Facebook', r.data);
  r = await api(`${C}/publicaciones?origen=ig`);
  ok(r.data?.items?.[0]?.id === '17900001', 'publicaciones de Instagram', r.data);
  r = await api(`${C}/campanias-existentes`);
  ok(r.data?.campanias?.find(c => c.id === '8001001')?.presupuestoDiario === 25000, 'campañas existentes con presupuesto en pesos', r.data);
  r = await api(`${C}/campanias-existentes/8001001/conjuntos`);
  ok(r.data?.conjuntos?.[0]?.id === '8002001', 'conjuntos de una campaña', r.data);
  r = await api(`${C}/campanias-existentes/555555/conjuntos`);
  ok(r.status === 404, 'conjuntos de campaña ajena → 404', r.data);

  // ── Lanzamiento completo: campaña nueva, 2 conjuntos, 3 creativos ──
  const textos = { principales: ['Texto A', 'Texto B'], titulos: ['Título'], descripciones: [], cta: 'SHOP_NOW', link: 'https://tienda.com/p', urlTags: 'utm_source=meta' };
  const config = {
    items: [{ tipo: 'creativo', id: img1, nombre: 'Remera azul' }, { tipo: 'creativo', id: vid, nombre: 'Video verano' }, { tipo: 'post', origen: 'fb', postId: '111_4444', nombre: 'Post verano' }],
    textos, porItem: {},
    destino: { modo: 'nueva', nombreCampania: 'Verano 2027', objetivo: 'ventas', presupuesto: 15000.5, paises: ['AR', 'UY'], edadMin: 21, conjuntos: [{ nombre: 'Amplio' }, { nombre: 'Amplio 2' }] },
    reparto: 'todos', mejorasApagadas: true, activo: false,
  };
  r = await api(`${C}/lanzamientos`, { method: 'POST', body: { config: { ...config, destino: { ...config.destino, nombreCampania: '' } } } });
  const incompleto = r.data?.id;
  r = await api(`${C}/lanzamientos/${incompleto}/lanzar`, { method: 'POST' });
  ok(r.status === 400 && r.data?.codigo === 'incompleto', 'lanzar sin nombre de campaña → 400', r.data);
  r = await api(`${C}/lanzamientos/${incompleto}/eliminar`, { method: 'POST' });
  ok(r.data?.ok, 'borrador eliminado', r.data);

  r = await api(`${C}/lanzamientos`, { method: 'POST', body: { config } });
  const lid = r.data?.id;
  ok(lid, 'borrador guardado', r.data);
  await log(true);
  r = await api(`${C}/lanzamientos/${lid}/lanzar`, { method: 'POST' });
  ok(r.data?.ok && r.data.total === 12, 'lanzar: 12 pasos (1 campaña + 2 conjuntos + 3 creativos + 6 anuncios)', r.data);
  r = await api(`${C}/lanzamientos/${lid}/lanzar`, { method: 'POST' });
  ok(r.status === 400, 'no se puede lanzar dos veces a la vez', r.data);
  let lz = await esperarEstado(lid, ['lanzado', 'parcial', 'error']);
  ok(lz?.estado === 'lanzado' && lz.hechos === 12 && Object.keys(lz.resultado.anuncios).length === 6, 'lanzamiento completo', lz);
  l = await log();
  const camp = l.find(x => x.ruta.endsWith('/campaigns') && x.method === 'POST');
  ok(camp?.b.daily_budget === '1500050' && camp.b.objective === 'OUTCOME_SALES' && camp.b.status === 'PAUSED', 'campaña: presupuesto en centavos, Ventas, pausada', camp?.b);
  const cj = l.filter(x => x.ruta.endsWith('/adsets') && x.method === 'POST');
  const tg = cj[0] && JSON.parse(cj[0].b.targeting);
  ok(cj.length === 2 && JSON.parse(cj[0].b.promoted_object).pixel_id === '333' && tg.age_min === 21 && tg.targeting_automation.advantage_audience === 1 && tg.geo_locations.countries.join() === 'AR,UY', 'conjuntos: píxel, edad, países, Advantage+', cj[0]?.b);
  const cr = l.filter(x => x.ruta.endsWith('/adcreatives'));
  const crPost = cr.find(x => x.b.object_story_id === '111_4444');
  const crImg = cr.find(x => x.b.asset_feed_spec);
  ok(cr.length === 3 && crPost && crImg && JSON.parse(crImg.b.asset_feed_spec).bodies.length === 2 && crImg.b.url_tags === 'utm_source=meta', 'creativos: post por ID y variantes con asset_feed_spec', cr.map(x => x.b));
  ok(l.filter(x => x.ruta.endsWith('/ads') && x.method === 'POST').every(x => x.b.status === 'PAUSED'), 'anuncios pausados');
  r = await api(`${C}/lanzamientos/${lid}`, { method: 'PUT', body: { config } });
  ok(r.status === 409, 'un lanzamiento ya lanzado no se edita', r.data);

  // ── Con errores + reintento, en campaña existente (CBO) con un conjunto existente y uno nuevo ──
  const config2 = {
    ...config,
    items: [{ tipo: 'creativo', id: img1, nombre: 'Remera azul' }, { tipo: 'creativo', id: imgFalla, nombre: 'Imagen que falla' }],
    destino: { modo: 'existente', campaniaId: '8001001', campaniaNombre: 'Ventas Verano', modeloConjuntoId: '8002001', conjuntos: [{ id: '8002001', nombre: 'Público amplio' }, { nombre: 'Nuevo copiado' }] },
    reparto: 'repartir',
  };
  r = await api(`${C}/lanzamientos`, { method: 'POST', body: { config: config2 } });
  const lid2 = r.data?.id;
  await log(true);
  await api(`${C}/lanzamientos/${lid2}/lanzar`, { method: 'POST' });
  lz = await esperarEstado(lid2, ['lanzado', 'parcial', 'error']);
  ok(lz?.estado === 'parcial' && lz.errores === 1 && /600 px/.test(lz.resultado.errores[0].mensaje), 'lanzamiento parcial con el error de Meta', lz);
  l = await log();
  const nuevoCj = l.find(x => x.ruta.endsWith('/adsets') && x.method === 'POST');
  ok(nuevoCj && !nuevoCj.b.daily_budget && nuevoCj.b.optimization_goal === 'OFFSITE_CONVERSIONS', 'conjunto nuevo copia el modelo, sin presupuesto (CBO)', nuevoCj?.b);
  ok(l.filter(x => x.ruta.endsWith('/ads') && x.method === 'POST').length === 1, 'reparto uno por uno: 1 anuncio creado');
  await log(true);
  await api(`${C}/lanzamientos/${lid2}/lanzar`, { method: 'POST' });
  lz = await esperarEstado(lid2, ['lanzado', 'parcial', 'error']);
  l = await log();
  ok(!l.some(x => x.method === 'POST' && /\/(campaigns|adsets|ads)$/.test(x.ruta)) && l.filter(x => x.ruta.endsWith('/adcreatives')).length === 1, 'reintento: solo el creativo que faltaba, nada duplicado', l.map(x => `${x.method} ${x.ruta}`));

  // ── ABO sin presupuesto en el conjunto nuevo ──
  r = await api(`${C}/lanzamientos`, { method: 'POST', body: { config: { ...config2, items: [config2.items[0]], destino: { modo: 'existente', campaniaId: '8001002', modeloConjuntoId: '8002002', conjuntos: [{ nombre: 'Sin plata' }] } } } });
  await api(`${C}/lanzamientos/${r.data.id}/lanzar`, { method: 'POST' });
  lz = await esperarEstado(r.data.id, ['lanzado', 'parcial', 'error']);
  ok(lz?.estado === 'error' && /presupuesto por conjunto/.test(lz.resultado.errores[0]?.mensaje), 'campaña ABO: pide presupuesto del conjunto', lz?.resultado);

  // ── Gestor ──
  const hoy = new Date().toISOString().slice(0, 10);
  r = await api(`${C}/gestor?nivel=campaign&desde=${hoy}&hasta=${hoy}`);
  const v = r.data?.filas?.find(f => f.id === '8001001');
  ok(v && v.presupuestoDiario === 25000 && Math.abs(v.roas - 3.1) < 0.01 && v.compras === 7 && v.conversaciones === 12, 'gestor: campañas con métricas', r.data);
  ok(!r.data.filas.some(f => f.id === '555555'), 'gestor: no muestra objetos de otra cuenta');
  r = await api(`${C}/gestor?nivel=ad&padre=8002001&desde=${hoy}&hasta=${hoy}`);
  ok(r.data?.filas?.find(f => f.id === '8003001')?.post?.postId === '111_4444', 'gestor: anuncios con su publicación para relanzar', r.data);
  r = await api(`${C}/gestor?nivel=adset&padre=555555&desde=${hoy}&hasta=${hoy}`);
  ok(r.status === 404, 'gestor: padre de otra cuenta → 404', r.data);
  await log(true);
  r = await api(`${C}/gestor/8001001/presupuesto`, { method: 'POST', body: { monto: 30000 } });
  l = await log();
  ok(r.data?.ok && l.find(x => x.method === 'POST' && x.ruta === '8001001')?.b.daily_budget === '3000000', 'gestor: presupuesto en centavos', r.data);
  r = await api(`${C}/gestor/8001002/presupuesto`, { method: 'POST', body: { monto: 100 } });
  ok(r.status === 400, 'gestor: campaña sin presupuesto diario → 400', r.data);
  r = await api(`${C}/gestor/8001002/estado`, { method: 'POST', body: { activo: true } });
  ok(r.data?.ok && r.data.mensaje === 'Activado', 'gestor: activar', r.data);
  r = await api(`${C}/gestor/555555/estado`, { method: 'POST', body: { activo: false } });
  ok(r.status === 404, 'gestor: pausar objeto de otra cuenta → 404', r.data);
  r = await api(`${C}/gestor/abc/estado`, { method: 'POST', body: { activo: false } });
  ok(r.status === 404, 'gestor: id no numérico → 404', r.data);

  // ── OAuth vuelve a la pantalla de origen ──
  r = await api('/api/clientes/1/meta-ads/oauth', { method: 'POST', body: { volver: 'meta-ads' } });
  const url = r.data?.url ? new URL(r.data.url) : null;
  ok(url && /ads_management/.test(url.searchParams.get('scope')), 'OAuth pide ads_management', r.data);
  const vuelta = await fetch(`${BASE}/meta/callback?state=${encodeURIComponent(url?.searchParams.get('state'))}&error=denied`, { headers: { Cookie: cookie }, redirect: 'manual' });
  ok(vuelta.status === 302 && vuelta.headers.get('location') === '/meta-ads', 'OAuth vuelve a /meta-ads', vuelta.headers.get('location'));
  r = await api('/api/clientes/1/meta-ads/oauth', { method: 'POST', body: { volver: 'https://malo.com' } });
  const v2 = await fetch(`${BASE}/meta/callback?state=${encodeURIComponent(new URL(r.data.url).searchParams.get('state'))}&error=denied`, { headers: { Cookie: cookie }, redirect: 'manual' });
  ok(v2.headers.get('location') === '/dashboard', 'OAuth con vuelta desconocida → /dashboard', v2.headers.get('location'));

  // ── Cliente sin Meta ──
  r = await api('/api/clientes/2/meta-ads/estado');
  ok(r.data && r.data.conexion === null, 'cliente 2: sin conexión', r.data);
  r = await api('/api/clientes/2/meta-ads/creativos');
  ok(r.status === 409 && r.data?.codigo === 'sin_conexion', 'cliente 2: creativos → 409 sin_conexion', r.data);

  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO OK');
  process.exit(fallas ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
