const crypto = require('crypto');
const { ejecutar, sql } = require('./db');
const metaAds = require('./metaAdsService');
const creativos = require('./metaAdsCreativosService');
const eventos = require('./eventosService');
const logs = require('./logService');
const { enParalelo } = require('./tareaService');

// Lanzador de anuncios de Meta (ver docs/FUNCIONES.md › Meta Ads). Como Ecomind:
// muchos creativos + los textos una sola vez → una campaña nueva o una existente,
// uno o varios conjuntos, todos los anuncios de una. Cada lanzamiento se guarda
// (MetaAdsLanzamientos): `config` es lo que se armó, `resultado` los ids que se
// fueron creando en Meta, así "Reintentar" sigue desde donde quedó sin duplicar.

const { MetaAdsError, graph } = metaAds;

// ── Mejoras de Meta (Advantage+ creative) ───────────────────────────────────
// "Las mejoras de Meta, apagadas": Meta no retoca la imagen, no cambia el texto
// ni le agrega música. Cada mejora va en OPT_OUT. Meta cambia esta lista seguido
// (standard_enhancements ya no existe desde v22, music dejó de aceptarse en dic 2026):
// si rechaza una, `conMejoras` la saca, se acuerda y reintenta; si no dice cuál,
// sale sin el bloque (el creativo sale igual).
const MEJORAS_APAGADAS = [
  'image_touchups', 'image_brightness_and_contrast', 'image_templates', 'image_animation', 'image_uncrop',
  'text_optimizations', 'enhance_cta', 'inline_comment', 'description_automation', 'add_text_overlay',
  'adapt_to_placement', 'video_auto_crop', 'music', 'product_extensions', 'site_extensions', 'reveal_details_over_time',
];
const rechazadas = new Set(); // las que Meta no aceptó desde que arrancó el proceso

const sinMejoras = (lista) => {
  const vigentes = lista.filter(f => !rechazadas.has(f));
  return vigentes.length ? { creative_features_spec: Object.fromEntries(vigentes.map(f => [f, { enroll_status: 'OPT_OUT' }])) } : null;
};

// ── Plata ───────────────────────────────────────────────────────────────────
// Meta pide los presupuestos en la unidad mínima de la moneda (centavos), salvo
// las monedas sin decimales de su lista.
const SIN_CENTAVOS = new Set(['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND']);
const factor = moneda => (SIN_CENTAVOS.has(String(moneda || '').toUpperCase()) ? 1 : 100);
const aMenor = (monto, moneda) => Math.round(Number(monto) * factor(moneda));
const aMayor = (menor, moneda) => (menor == null || menor === '' ? null : Number(menor) / factor(moneda));

// ── Config del lanzador ─────────────────────────────────────────────────────

const MAX_ITEMS = 100;
const MAX_CONJUNTOS = 10;
const MAX_ANUNCIOS = 250;
const OBJETIVOS = { ventas: 'OUTCOME_SALES', whatsapp: 'OUTCOME_ENGAGEMENT' };

const texto = (v, max) => String(v ?? '').trim().slice(0, max);
const idMeta = v => (/^\d{1,30}(_\d{1,30})?$/.test(String(v ?? '')) ? String(v) : null);
const montoValido = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v) * 100) / 100 : null);

function itemLimpio(it) {
  if (!it || typeof it !== 'object') return null;
  if (it.tipo === 'creativo' && Number.isInteger(Number(it.id)) && Number(it.id) > 0) {
    return { clave: `c${Number(it.id)}`, tipo: 'creativo', id: Number(it.id), nombre: texto(it.nombre, 200) || `Creativo ${it.id}` };
  }
  if (it.tipo === 'post' && ['fb', 'ig'].includes(it.origen) && idMeta(it.postId)) {
    return {
      clave: `${it.origen}${it.postId}`, tipo: 'post', origen: it.origen, postId: String(it.postId),
      nombre: texto(it.nombre, 200) || `Publicación ${it.postId}`,
      imagen: /^https:\/\//.test(String(it.imagen || '')) ? String(it.imagen).slice(0, 2000) : null,
    };
  }
  return null;
}

// Limpia lo que manda el navegador (sirve para guardar borradores a medio armar).
function configLimpia(raw = {}) {
  const items = [];
  const claves = new Set();
  for (const it of Array.isArray(raw.items) ? raw.items : []) {
    const limpio = itemLimpio(it);
    if (limpio && !claves.has(limpio.clave) && items.length < MAX_ITEMS) { claves.add(limpio.clave); items.push(limpio); }
  }
  const porItem = {};
  for (const [clave, t] of Object.entries(raw.porItem && typeof raw.porItem === 'object' ? raw.porItem : {})) {
    if (claves.has(clave) && t && typeof t === 'object') porItem[clave] = creativos.textosLimpios(t);
  }
  const d = raw.destino && typeof raw.destino === 'object' ? raw.destino : {};
  const conjuntos = (Array.isArray(d.conjuntos) ? d.conjuntos : []).slice(0, MAX_CONJUNTOS).map(c => ({
    id: idMeta(c?.id),
    nombre: texto(c?.nombre, 200),
    presupuesto: montoValido(c?.presupuesto),
  }));
  const paises = (Array.isArray(d.paises) ? d.paises : []).map(p => String(p).toUpperCase()).filter(p => /^[A-Z]{2}$/.test(p)).slice(0, 25);
  const edad = parseInt(d.edadMin, 10);
  return {
    items,
    textos: creativos.textosLimpios(raw.textos),
    porItem,
    destino: {
      modo: d.modo === 'existente' ? 'existente' : 'nueva',
      nombreCampania: texto(d.nombreCampania, 200),
      objetivo: OBJETIVOS[d.objetivo] ? d.objetivo : 'ventas',
      presupuesto: montoValido(d.presupuesto),
      paises: paises.length ? paises : ['AR'],
      edadMin: Number.isInteger(edad) ? Math.min(65, Math.max(18, edad)) : 18,
      campaniaId: idMeta(d.campaniaId),
      campaniaNombre: texto(d.campaniaNombre, 200),
      modeloConjuntoId: idMeta(d.modeloConjuntoId),
      conjuntos: conjuntos.length ? conjuntos : [{ id: null, nombre: '', presupuesto: null }],
    },
    reparto: raw.reparto === 'repartir' ? 'repartir' : 'todos',
    mejorasApagadas: raw.mejorasApagadas !== false,
    activo: raw.activo !== false,
  };
}

const textosDe = (cfg, item) => cfg.porItem[item.clave] || cfg.textos;
const esUrl = v => { try { return ['https:', 'http:'].includes(new URL(v).protocol); } catch { return false; } };

// Qué falta para poder lanzar (en el orden en que la persona lo arma).
function problemasParaLanzar(cfg, conexion) {
  const p = [];
  const d = cfg.destino;
  if (!conexion.paginaId) p.push('Elegí la página de Facebook en "Ajustes de la cuenta".');
  if (!cfg.items.length) p.push('Sumá al menos un creativo o una publicación.');
  if (cfg.items.some(i => i.tipo === 'post' && i.origen === 'ig') && !conexion.instagramId) {
    p.push('Para usar publicaciones de Instagram elegí la cuenta de Instagram en "Ajustes de la cuenta".');
  }
  for (const item of cfg.items.filter(i => i.tipo === 'creativo')) {
    const t = textosDe(cfg, item);
    if (!t.principales.length) { p.push(`Falta el texto principal${cfg.porItem[item.clave] ? ` de «${item.nombre}»` : ''}.`); break; }
    if (d.objetivo !== 'whatsapp' && !esUrl(t.link)) { p.push(`Falta el link de destino${cfg.porItem[item.clave] ? ` de «${item.nombre}»` : ''} (con https://).`); break; }
  }
  if (d.modo === 'nueva') {
    if (!d.nombreCampania) p.push('Poné el nombre de la campaña.');
    if (!d.presupuesto) p.push('Poné el presupuesto diario de la campaña.');
    if (d.objetivo === 'ventas' && !conexion.pixelId) p.push('Para una campaña de Ventas elegí el píxel en "Ajustes de la cuenta".');
  } else {
    if (!d.campaniaId) p.push('Elegí la campaña.');
    if (d.conjuntos.some(c => !c.id) && !d.modeloConjuntoId) p.push('Elegí de qué conjunto se copia la configuración de los conjuntos nuevos.');
  }
  if (d.conjuntos.some(c => !c.id && !c.nombre)) p.push('Poné el nombre de cada conjunto nuevo.');
  const anuncios = cfg.reparto === 'repartir' ? cfg.items.length : cfg.items.length * d.conjuntos.length;
  if (anuncios > MAX_ANUNCIOS) p.push(`Son ${anuncios} anuncios: el máximo por lanzamiento es ${MAX_ANUNCIOS}.`);
  return p;
}

// ── Spec del creativo (igual para la vista previa y para lanzar) ────────────

const miniaturasVideo = new Map(); // videoId -> { url, t }
const MINIATURA_TTL_MS = 60 * 60 * 1000;

// Los anuncios de video necesitan una imagen de portada: la que eligió Meta.
async function portadaDeVideo(videoId, token) {
  const c = miniaturasVideo.get(videoId);
  if (c && Date.now() - c.t < MINIATURA_TTL_MS) return c.url;
  let url = null;
  try {
    const r = await graph('GET', `${videoId}/thumbnails`, { fields: 'uri,is_preferred' }, token);
    const lista = r.data || [];
    url = (lista.find(t => t.is_preferred) || lista[0])?.uri || null;
  } catch { /* abajo */ }
  if (!url) {
    const v = await graph('GET', videoId, { fields: 'picture' }, token).catch(() => ({}));
    url = v.picture || null;
  }
  if (!url) throw new MetaAdsError('El video todavía no tiene portada: esperá a que Meta lo termine de procesar.');
  miniaturasVideo.set(videoId, { url, t: Date.now() });
  return url;
}

async function specCreativo({ item, media, t, conexion, objetivo, mejorasApagadas, token }) {
  const spec = {};
  if (item.tipo === 'post') {
    if (item.origen === 'ig') {
      Object.assign(spec, { object_id: conexion.paginaId, instagram_user_id: conexion.instagramId, source_instagram_media_id: item.postId });
    } else {
      spec.object_story_id = item.postId.includes('_') ? item.postId : `${conexion.paginaId}_${item.postId}`;
    }
    return spec;
  }
  if (!media) throw new MetaAdsError(`No encontramos el creativo «${item.nombre}» en la biblioteca.`);
  if (media.estado !== 'listo') throw new MetaAdsError(`El video «${item.nombre}» todavía se está procesando en Meta.`);
  const actor = { page_id: conexion.paginaId };
  if (conexion.instagramId) actor.instagram_user_id = conexion.instagramId;
  const whatsapp = objetivo === 'whatsapp';
  const link = whatsapp ? 'https://api.whatsapp.com/send' : t.link;
  let cta = null;
  if (whatsapp) cta = { type: 'WHATSAPP_MESSAGE', value: { app_destination: 'WHATSAPP' } };
  else if (t.cta !== 'NO_BUTTON') cta = { type: t.cta === 'WHATSAPP_MESSAGE' ? 'LEARN_MORE' : t.cta, value: { link } };
  const portada = media.tipo === 'video' ? await portadaDeVideo(media.videoId, token) : null;
  const variantes = t.principales.length > 1 || t.titulos.length > 1 || t.descripciones.length > 1;

  if (variantes && !whatsapp) {
    // Hasta 5 de cada texto: Meta prueba las combinaciones y muestra la que mejor anda.
    spec.object_story_spec = actor;
    spec.asset_feed_spec = {
      ...(media.tipo === 'imagen'
        ? { images: [{ hash: media.imageHash }], ad_formats: ['SINGLE_IMAGE'] }
        : { videos: [{ video_id: media.videoId, thumbnail_url: portada }], ad_formats: ['SINGLE_VIDEO'] }),
      bodies: t.principales.map(text => ({ text })),
      ...(t.titulos.length ? { titles: t.titulos.map(text => ({ text })) } : {}),
      ...(t.descripciones.length ? { descriptions: t.descripciones.map(text => ({ text })) } : {}),
      link_urls: [{ website_url: link }],
      call_to_action_types: [cta ? cta.type : 'NO_BUTTON'],
      optimization_type: 'DEGREES_OF_FREEDOM',
    };
  } else if (media.tipo === 'imagen') {
    spec.object_story_spec = {
      ...actor,
      link_data: {
        image_hash: media.imageHash, link, message: t.principales[0],
        name: t.titulos[0], description: t.descripciones[0], call_to_action: cta || undefined,
      },
    };
  } else {
    spec.object_story_spec = {
      ...actor,
      video_data: {
        video_id: media.videoId, image_url: portada, message: t.principales[0],
        title: t.titulos[0], link_description: t.descripciones[0],
        // Un video con link necesita botón: sin botón elegido va "Más información".
        call_to_action: cta || { type: 'LEARN_MORE', value: { link } },
      },
    };
  }
  if (t.urlTags && !whatsapp) spec.url_tags = t.urlTags;
  if (mejorasApagadas) spec.degrees_of_freedom_spec = sinMejoras(MEJORAS_APAGADAS);
  return spec;
}

const rechazaMejoras = err => err.codigo === 100 && /creative_features_spec|degrees_of_freedom|enroll_status|feature/i.test(err.original || err.message);

// Hace el pedido con el creativo (crear o vista previa). Si Meta rechaza una mejora y dice
// cuál ("Param key 'music' …"), la saca y reintenta; si no dice cuál, va sin el bloque.
async function conMejoras(spec, pedir) {
  let s = spec;
  for (;;) {
    try {
      return await pedir(s);
    } catch (err) {
      if (!s.degrees_of_freedom_spec || !rechazaMejoras(err)) throw err;
      const { degrees_of_freedom_spec: dof, ...sinBloque } = s;
      const clave = /Param key '([^']+)'/.exec(err.original || err.message)?.[1];
      if (clave && dof.creative_features_spec?.[clave]) {
        rechazadas.add(clave);
        console.warn(`[meta-ads] Meta ya no acepta la mejora "${clave}": sigo sin ella.`);
        const resto = sinMejoras(Object.keys(dof.creative_features_spec));
        s = resto ? { ...sinBloque, degrees_of_freedom_spec: resto } : sinBloque;
      } else {
        console.warn('[meta-ads] Meta rechazó las mejoras, sigo sin el bloque:', err.original || err.message);
        s = sinBloque;
      }
    }
  }
}

async function crearCreativo(ctx, spec, nombre) {
  return (await conMejoras(spec, s => graph('POST', `${ctx.cuenta}/adcreatives`, { name: nombre.slice(0, 100), ...s }, ctx.token))).id;
}

// ── Vista previa ────────────────────────────────────────────────────────────

const FORMATOS = {
  feed_fb: 'MOBILE_FEED_STANDARD',
  feed_ig: 'INSTAGRAM_STANDARD',
  stories_ig: 'INSTAGRAM_STORY',
  reels_ig: 'INSTAGRAM_REELS',
  stories_fb: 'FACEBOOK_STORY_MOBILE',
  reels_fb: 'FACEBOOK_REELS_MOBILE',
};

const PREVIA_TTL_MS = 10 * 60 * 1000;
const previas = new Map(); // hash -> { src, t }

// Meta devuelve un <iframe src="https://www.facebook.com/ads/api/preview_iframe.php?...">:
// se manda solo el src (de facebook.com) y el navegador arma su propio iframe.
function srcDe(body) {
  const m = /src="([^"]+)"/.exec(String(body || ''));
  if (!m) return null;
  const src = m[1].replace(/&amp;/g, '&');
  try {
    const u = new URL(src);
    return u.protocol === 'https:' && /(^|\.)facebook\.com$/.test(u.hostname) ? src : null;
  } catch { return null; }
}

// La variante que se mira: un texto de cada lista (las flechas de la vista previa).
function variante(t, indice = 0) {
  const uno = lista => (lista.length ? [lista[((indice % lista.length) + lista.length) % lista.length]] : []);
  return { ...t, principales: uno(t.principales), titulos: uno(t.titulos), descripciones: uno(t.descripciones) };
}

async function mediaDe(clienteId, items) {
  const ids = items.filter(i => i.tipo === 'creativo').map(i => i.id);
  if (!ids.length) return new Map();
  const filas = await creativos.listar(clienteId, { ids });
  return new Map(filas.map(f => [f.id, f]));
}

async function vistaPrevia(clienteId, { item: itemRaw, textos, objetivo, formato, indice = 0, mejorasApagadas = true }) {
  const ctx = await metaAds.contexto(clienteId);
  if (!ctx.conexion.paginaId) throw new MetaAdsError('Elegí la página de Facebook en "Ajustes de la cuenta" para ver la vista previa.', { codigo: 'sin_pagina' });
  const item = itemLimpio(itemRaw);
  if (!item) throw new MetaAdsError('Elegí un creativo.');
  const adFormat = FORMATOS[formato] || FORMATOS.feed_fb;
  const t = variante(creativos.textosLimpios(textos), Number(indice) || 0);
  if (item.tipo === 'creativo' && !t.link && objetivo !== 'whatsapp') t.link = 'https://www.facebook.com/';
  const media = (await mediaDe(clienteId, [item])).get(item.id);
  const spec = await specCreativo({ item, media, t, conexion: ctx.conexion, objetivo, mejorasApagadas: Boolean(mejorasApagadas), token: ctx.token });
  const clave = crypto.createHash('sha1').update(JSON.stringify([ctx.cuenta, adFormat, spec])).digest('hex');
  const c = previas.get(clave);
  if (c && Date.now() - c.t < PREVIA_TTL_MS) return { src: c.src };
  const r = await conMejoras(spec, s => graph('GET', `${ctx.cuenta}/generatepreviews`, { creative: s, ad_format: adFormat }, ctx.token));
  const src = srcDe(r.data?.[0]?.body);
  if (!src) throw new MetaAdsError('Meta no devolvió la vista previa para esa ubicación.');
  if (previas.size > 500) previas.clear();
  previas.set(clave, { src, t: Date.now() });
  return { src };
}

// Vista previa de un anuncio que ya existe (gestor de campañas).
async function vistaPreviaAnuncio(clienteId, adId, formato) {
  const ctx = await metaAds.contexto(clienteId, { escribir: false });
  await metaAds.delaCuenta(ctx, adId);
  const r = await graph('GET', `${adId}/previews`, { ad_format: FORMATOS[formato] || FORMATOS.feed_fb }, ctx.token);
  const src = srcDe(r.data?.[0]?.body);
  if (!src) throw new MetaAdsError('Meta no devolvió la vista previa para esa ubicación.');
  return { src };
}

// ── Publicaciones para relanzar (Post ID) ───────────────────────────────────

async function publicaciones(clienteId, origen, despues = null) {
  const { conexion, token } = await metaAds.contexto(clienteId, { escribir: false });
  const pagina = despues && /^[\w=-]{1,200}$/.test(despues) ? { after: despues } : {};
  if (origen === 'ig') {
    if (!conexion.instagramId) throw new MetaAdsError('Elegí la cuenta de Instagram en "Ajustes de la cuenta".', { codigo: 'sin_pagina' });
    const r = await graph('GET', `${conexion.instagramId}/media`, {
      fields: 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp', limit: 24, ...pagina,
    }, token);
    return {
      items: (r.data || []).map(m => ({
        id: m.id, texto: m.caption || '', imagen: m.thumbnail_url || m.media_url || null,
        fecha: m.timestamp, link: m.permalink, tipo: m.media_type === 'VIDEO' ? 'video' : 'imagen',
      })),
      despues: r.paging?.next ? r.paging?.cursors?.after || null : null,
    };
  }
  if (!conexion.paginaId) throw new MetaAdsError('Elegí la página de Facebook en "Ajustes de la cuenta".', { codigo: 'sin_pagina' });
  // Las publicaciones de la página se leen con el token de la página.
  const p = await graph('GET', conexion.paginaId, { fields: 'access_token' }, token);
  const r = await graph('GET', `${conexion.paginaId}/published_posts`, {
    fields: 'id,message,full_picture,created_time,permalink_url,status_type', limit: 24, ...pagina,
  }, p.access_token || token);
  return {
    items: (r.data || []).map(m => ({
      id: m.id, texto: m.message || '', imagen: m.full_picture || null,
      fecha: m.created_time, link: m.permalink_url, tipo: /video/.test(m.status_type || '') ? 'video' : 'imagen',
    })),
    despues: r.paging?.next ? r.paging?.cursors?.after || null : null,
  };
}

// ── Destino: campañas y conjuntos que ya existen ────────────────────────────

const ACTIVAS = ['ACTIVE', 'PAUSED', 'IN_PROCESS', 'WITH_ISSUES', 'PENDING_REVIEW', 'PREAPPROVED', 'PENDING_BILLING_INFO', 'CAMPAIGN_PAUSED', 'ADSET_PAUSED'];

async function campaniasExistentes(clienteId) {
  const { cuenta, token, conexion } = await metaAds.contexto(clienteId, { escribir: false });
  const r = await graph('GET', `${cuenta}/campaigns`, {
    fields: 'id,name,objective,effective_status,daily_budget,lifetime_budget',
    effective_status: ACTIVAS.slice(0, 7), limit: 200,
  }, token);
  return (r.data || []).map(c => ({
    id: c.id, nombre: c.name, objetivo: c.objective, estado: c.effective_status,
    cbo: Boolean(c.daily_budget || c.lifetime_budget), presupuestoDiario: aMayor(c.daily_budget, conexion.moneda),
  }));
}

async function conjuntosDe(clienteId, campaniaId) {
  const ctx = await metaAds.contexto(clienteId, { escribir: false });
  await metaAds.delaCuenta(ctx, campaniaId);
  const r = await graph('GET', `${campaniaId}/adsets`, {
    fields: 'id,name,effective_status,daily_budget,lifetime_budget,optimization_goal', effective_status: ACTIVAS, limit: 200,
  }, ctx.token);
  return (r.data || []).map(a => ({
    id: a.id, nombre: a.name, estado: a.effective_status, optimizacion: a.optimization_goal,
    presupuestoDiario: aMayor(a.daily_budget, ctx.conexion.moneda),
  }));
}

// ── Borradores e historial ──────────────────────────────────────────────────

const enCurso = new Set(); // `${clienteId}:${id}` que este servidor está lanzando

function leerJson(v, porDefecto) {
  if (!v) return porDefecto;
  try { return JSON.parse(v); } catch { return porDefecto; }
}

// Un 'lanzando' que nadie está lanzando quedó cortado (reinicio del servidor).
const estadoReal = (clienteId, f) => (f.estado === 'lanzando' && !enCurso.has(`${clienteId}:${f.id}`) ? 'interrumpido' : f.estado);

const urlAdsManager = (adAccountId, campaniaId) => `https://adsmanager.facebook.com/adsmanager/manage/${campaniaId ? 'adsets' : 'campaigns'}?act=${adAccountId}${campaniaId ? `&selected_campaign_ids=${campaniaId}` : ''}`;

async function listar(clienteId) {
  const r = await ejecutar('dbo.usp_Portal_MetaAdsLanzamientoListar', { clienteId: [sql.Int, clienteId] });
  return r.recordset.map(f => ({ ...f, estado: estadoReal(clienteId, f) }));
}

async function obtenerFila(clienteId, id) {
  const r = await ejecutar('dbo.usp_Portal_MetaAdsLanzamientoObtener', { clienteId: [sql.Int, clienteId], id: [sql.Int, id] });
  return r.recordset[0] || null;
}

async function obtener(clienteId, id) {
  const f = await obtenerFila(clienteId, id);
  if (!f) return null;
  const resultado = leerJson(f.resultado, null);
  return {
    ...f,
    estado: estadoReal(clienteId, f),
    config: configLimpia(leerJson(f.config, {})),
    resultado,
    adsManager: urlAdsManager(f.adAccountId, resultado?.campaniaId),
  };
}

async function guardar(clienteId, { id = null, nombre, config }, usuario) {
  const { conexion } = await metaAds.contexto(clienteId, { escribir: false });
  const cfg = configLimpia(config);
  const n = texto(nombre, 200) || cfg.destino.nombreCampania || cfg.destino.campaniaNombre || 'Lanzamiento sin nombre';
  const r = await ejecutar('dbo.usp_Portal_MetaAdsLanzamientoGuardar', {
    clienteId: [sql.Int, clienteId],
    id: [sql.Int, id],
    adAccountId: [sql.NVarChar(40), conexion.adAccountId],
    nombre: [sql.NVarChar(200), n],
    config: [sql.NVarChar(sql.MAX), JSON.stringify(cfg)],
    usuario: [sql.NVarChar(200), usuario || null],
  });
  const nuevoId = r.recordset[0]?.id;
  if (!nuevoId) throw new MetaAdsError('Ese lanzamiento ya se publicó: duplicalo para armar otro.', { codigo: 'ya_lanzado' });
  eventos.emitir(clienteId, 'anuncios', { que: 'lanzamientos' });
  return nuevoId;
}

async function eliminar(clienteId, id) {
  const r = await ejecutar('dbo.usp_Portal_MetaAdsLanzamientoEliminar', { clienteId: [sql.Int, clienteId], id: [sql.Int, id] });
  eventos.emitir(clienteId, 'anuncios', { que: 'lanzamientos' });
  return (r.recordset[0]?.cambiados || 0) > 0;
}

// ── Lanzar ──────────────────────────────────────────────────────────────────

function pares(cfg, cantidadConjuntos) {
  if (cfg.reparto === 'repartir') return cfg.items.map((item, k) => [k % cantidadConjuntos, item]);
  return Array.from({ length: cantidadConjuntos }, (_, i) => cfg.items.map(item => [i, item])).flat();
}

function totalDe(cfg) {
  const d = cfg.destino;
  return (d.modo === 'nueva' ? 1 : 0) + d.conjuntos.filter(c => !c.id).length + cfg.items.length + pares(cfg, d.conjuntos.length).length;
}

function hechosDe(cfg, res) {
  return (cfg.destino.modo === 'nueva' && res.campaniaId ? 1 : 0)
    + Object.keys(res.conjuntosNuevos || {}).length
    + Object.keys(res.creativos || {}).length
    + Object.keys(res.anuncios || {}).length;
}

function conjuntoNuevo(cfg, conexion) {
  const d = cfg.destino;
  const targeting = {
    geo_locations: { countries: d.paises },
    age_min: d.edadMin,
    targeting_automation: { advantage_audience: 1 }, // público amplio Advantage+
  };
  if (d.objetivo === 'whatsapp') {
    return {
      billing_event: 'IMPRESSIONS', optimization_goal: 'CONVERSATIONS', destination_type: 'WHATSAPP',
      promoted_object: { page_id: conexion.paginaId }, targeting,
    };
  }
  return {
    billing_event: 'IMPRESSIONS', optimization_goal: 'OFFSITE_CONVERSIONS',
    promoted_object: { pixel_id: conexion.pixelId, custom_event_type: 'PURCHASE' }, targeting,
  };
}

const CAMPOS_MODELO = 'targeting,optimization_goal,billing_event,promoted_object,destination_type,bid_strategy,bid_amount,attribution_spec';

async function lanzar(clienteId, id, usuario) {
  const clave = `${clienteId}:${id}`;
  if (enCurso.has(clave)) throw new MetaAdsError('Ese lanzamiento ya se está publicando.');
  const fila = await obtenerFila(clienteId, id);
  if (!fila) throw new MetaAdsError('No encontramos el lanzamiento.', { codigo: 'no_encontrado' });
  if (fila.estado === 'lanzado') throw new MetaAdsError('Ese lanzamiento ya se publicó entero.');
  const ctx = await metaAds.contexto(clienteId);
  if (fila.adAccountId !== ctx.conexion.adAccountId) throw new MetaAdsError('Ese borrador es de otra cuenta publicitaria: duplicalo para usarlo con la actual.');
  const cfg = configLimpia(leerJson(fila.config, {}));
  const problemas = problemasParaLanzar(cfg, ctx.conexion);
  if (problemas.length) throw new MetaAdsError(problemas[0], { codigo: 'incompleto' });
  const medias = await mediaDe(clienteId, cfg.items);
  const faltan = cfg.items.filter(i => i.tipo === 'creativo' && medias.get(i.id)?.estado !== 'listo');
  if (faltan.length) {
    const f = faltan[0];
    throw new MetaAdsError(medias.has(f.id) ? `«${f.nombre}» todavía se está procesando en Meta.` : `«${f.nombre}» ya no está en la biblioteca.`, { codigo: 'incompleto' });
  }

  const resultado = { conjuntos: {}, conjuntosNuevos: {}, creativos: {}, anuncios: {}, ...leerJson(fila.resultado, {}), errores: [] };
  const total = totalDe(cfg);
  enCurso.add(clave);
  try {
    await progreso(clienteId, id, 'lanzando', resultado, cfg, total, usuario);
  } catch (err) {
    enCurso.delete(clave);
    throw err;
  }
  publicar({ clienteId, id, ctx, cfg, medias, resultado, total, usuario })
    .catch(err => console.error(`[meta-ads] Lanzamiento ${id} (cliente ${clienteId}) cortado:`, err))
    .finally(() => enCurso.delete(clave));
  return { total, hechos: hechosDe(cfg, resultado) };
}

async function progreso(clienteId, id, estado, resultado, cfg, total, usuario = null) {
  await ejecutar('dbo.usp_Portal_MetaAdsLanzamientoProgreso', {
    clienteId: [sql.Int, clienteId],
    id: [sql.Int, id],
    estado: [sql.VarChar(15), estado],
    resultado: [sql.NVarChar(sql.MAX), JSON.stringify(resultado)],
    total: [sql.Int, total],
    hechos: [sql.Int, hechosDe(cfg, resultado)],
    errores: [sql.Int, resultado.errores.length],
    usuario: [sql.NVarChar(200), usuario],
  });
  eventos.emitir(clienteId, 'anuncios', { que: 'lanzamientos', id });
}

async function publicar({ clienteId, id, ctx, cfg, medias, resultado, total, usuario }) {
  const { cuenta, token, conexion } = ctx;
  const d = cfg.destino;
  const status = cfg.activo ? 'ACTIVE' : 'PAUSED';
  const moneda = conexion.moneda;
  // Los avances se guardan de a uno (el último siempre con lo más nuevo).
  let cadena = Promise.resolve();
  const avance = () => { cadena = cadena.then(() => progreso(clienteId, id, 'lanzando', resultado, cfg, total)).catch(() => {}); return cadena; };
  const fallo = (paso, mensaje, item = null) => resultado.errores.push({ paso, mensaje: String(mensaje).slice(0, 500), clave: item?.clave || null, nombre: item?.nombre || null });

  // 1 y 2: campaña y conjuntos. Si falla algo acá no se sigue (no hay dónde poner los anuncios).
  const conjuntos = [];
  try {
    let cbo;
    if (d.modo === 'nueva') {
      if (!resultado.campaniaId) {
        const r = await graph('POST', `${cuenta}/campaigns`, {
          name: d.nombreCampania,
          objective: OBJETIVOS[d.objetivo],
          status,
          special_ad_categories: [],
          daily_budget: aMenor(d.presupuesto, moneda), // presupuesto de campaña (CBO)
          bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
        }, token);
        resultado.campaniaId = r.id;
        await avance();
      }
      cbo = true;
    } else {
      const c = await metaAds.delaCuenta(ctx, d.campaniaId, 'daily_budget,lifetime_budget');
      cbo = Boolean(c.daily_budget || c.lifetime_budget);
      resultado.campaniaId = d.campaniaId;
    }

    let modelo = null;
    for (const [i, cj] of d.conjuntos.entries()) {
      if (cj.id) {
        await metaAds.delaCuenta(ctx, cj.id);
        resultado.conjuntos[i] = cj.id;
        conjuntos.push(cj.id);
        continue;
      }
      if (resultado.conjuntosNuevos[i]) { conjuntos.push(resultado.conjuntosNuevos[i]); continue; }
      let base;
      if (d.modo === 'nueva') {
        base = conjuntoNuevo(cfg, conexion);
      } else {
        modelo = modelo || await metaAds.delaCuenta(ctx, d.modeloConjuntoId, CAMPOS_MODELO);
        base = {};
        for (const k of CAMPOS_MODELO.split(',')) if (modelo[k] != null) base[k] = modelo[k];
      }
      if (!cbo && !cj.presupuesto) throw new MetaAdsError(`Esa campaña tiene presupuesto por conjunto: poné el presupuesto diario de «${cj.nombre}».`);
      const params = { ...base, name: cj.nombre, campaign_id: resultado.campaniaId, status };
      if (!cbo) {
        params.daily_budget = aMenor(cj.presupuesto, moneda);
        if (!params.bid_strategy) params.bid_strategy = 'LOWEST_COST_WITHOUT_CAP';
      } else {
        delete params.bid_amount; // con presupuesto de campaña la puja la maneja la campaña
        delete params.bid_strategy;
      }
      const r = await graph('POST', `${cuenta}/adsets`, params, token);
      resultado.conjuntosNuevos[i] = r.id;
      resultado.conjuntos[i] = r.id;
      conjuntos.push(r.id);
      await avance();
    }
  } catch (err) {
    fallo(resultado.campaniaId ? 'conjunto' : 'campania', err.message);
    return terminar({ clienteId, id, cfg, resultado, total, usuario, cadena });
  }

  // 3: un creativo por archivo o publicación (de a 3 a la vez).
  await enParalelo(cfg.items, 3, async (item) => {
    if (resultado.creativos[item.clave]) return;
    try {
      const spec = await specCreativo({
        item, media: medias.get(item.id), t: textosDe(cfg, item), conexion, objetivo: d.objetivo, mejorasApagadas: cfg.mejorasApagadas, token,
      });
      resultado.creativos[item.clave] = await crearCreativo(ctx, spec, item.nombre);
      await avance();
    } catch (err) {
      fallo('creativo', err.message, item);
    }
  });

  // 4: los anuncios (todos en cada conjunto, o repartidos uno por uno).
  await enParalelo(pares(cfg, conjuntos.length), 3, async ([i, item]) => {
    const k = `${i}|${item.clave}`;
    const creativeId = resultado.creativos[item.clave];
    if (resultado.anuncios[k] || !creativeId) return; // sin creativo ya figura su error
    try {
      const r = await graph('POST', `${cuenta}/ads`, {
        name: item.nombre.slice(0, 200), adset_id: conjuntos[i], creative: { creative_id: creativeId }, status,
      }, token);
      resultado.anuncios[k] = r.id;
      await avance();
    } catch (err) {
      fallo('anuncio', err.message, item);
    }
  });

  return terminar({ clienteId, id, cfg, resultado, total, usuario, cadena });
}

async function terminar({ clienteId, id, cfg, resultado, total, usuario, cadena }) {
  await cadena;
  const hechos = hechosDe(cfg, resultado);
  const estado = !resultado.errores.length ? 'lanzado' : hechos > 0 ? 'parcial' : 'error';
  await progreso(clienteId, id, estado, resultado, cfg, total);
  logs[estado === 'lanzado' ? 'info' : 'warn']('meta_ads_lanzamiento', {
    clienteId, usuario,
    detalle: { id, estado, total, hechos, anuncios: Object.keys(resultado.anuncios).length, errores: resultado.errores.slice(0, 5) },
  });
}

module.exports = {
  FORMATOS,
  aMayor,
  aMenor,
  configLimpia,
  vistaPrevia,
  vistaPreviaAnuncio,
  publicaciones,
  campaniasExistentes,
  conjuntosDe,
  listar,
  obtener,
  guardar,
  eliminar,
  lanzar,
};
