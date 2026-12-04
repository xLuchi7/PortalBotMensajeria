const metaAds = require('./metaAdsService');
const { aMayor, aMenor } = require('./metaAdsLanzadorService');
const eventos = require('./eventosService');
const logs = require('./logService');

// Gestor de campañas de la sección Meta Ads (ver docs/FUNCIONES.md › Meta Ads):
// campañas → conjuntos → anuncios con su rendimiento del período, en vivo desde
// la Graph API (sin tabla). Pausar, activar y cambiar el presupuesto diario sin
// abrir el Administrador de anuncios. Los montos van en la moneda de la cuenta
// publicitaria (es la que pide Meta para los presupuestos), no en USD.

const { MetaAdsError, graph, numero, accion, TIPOS_COMPRA, TIPO_CONVERSACION } = metaAds;

const CACHE_MS = 60 * 1000;
const cache = new Map(); // `${clienteId}|...` -> { t, datos }

function invalidar(clienteId) {
  for (const k of cache.keys()) if (k.startsWith(`${clienteId}|`)) cache.delete(k);
}

const VISIBLES = ['ACTIVE', 'PAUSED', 'IN_PROCESS', 'WITH_ISSUES', 'PENDING_REVIEW', 'DISAPPROVED', 'PREAPPROVED', 'PENDING_BILLING_INFO', 'CAMPAIGN_PAUSED', 'ADSET_PAUSED'];
const METRICAS = 'spend,impressions,clicks,ctr,cpm,actions,action_values';

const NIVELES = {
  campaign: { ruta: 'campaigns', campos: 'id,name,status,effective_status,objective,daily_budget,lifetime_budget' },
  adset: { ruta: 'adsets', campos: 'id,name,status,effective_status,daily_budget,lifetime_budget,optimization_goal,campaign_id' },
  ad: { ruta: 'ads', campos: 'id,name,status,effective_status,adset_id,creative{id,thumbnail_url,image_url,effective_object_story_id,effective_instagram_media_id,instagram_permalink_url}' },
};

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

function fila(o, moneda, nivel) {
  const m = o.insights?.data?.[0] || {};
  const gasto = numero(m.spend);
  const compras = Math.round(accion(m.actions, TIPOS_COMPRA));
  const valor = accion(m.action_values, TIPOS_COMPRA);
  const conversaciones = Math.round(accion(m.actions, [TIPO_CONVERSACION]));
  const f = {
    id: o.id,
    nombre: o.name,
    estado: o.status, // lo que se puede cambiar (ACTIVE / PAUSED)
    efectivo: o.effective_status, // lo que pasa de verdad (ej. CAMPAIGN_PAUSED)
    presupuestoDiario: aMayor(o.daily_budget, moneda),
    presupuestoTotal: aMayor(o.lifetime_budget, moneda),
    gasto,
    impresiones: numero(m.impressions),
    clics: numero(m.clicks),
    ctr: numero(m.ctr),
    cpm: numero(m.cpm),
    compras,
    valor,
    roas: gasto > 0 ? valor / gasto : null,
    cpa: compras > 0 ? gasto / compras : null,
    conversaciones,
  };
  if (nivel === 'campaign') f.objetivo = o.objective;
  if (nivel === 'adset') f.optimizacion = o.optimization_goal;
  if (nivel === 'ad') {
    const c = o.creative || {};
    f.miniatura = c.thumbnail_url || c.image_url || null;
    // Para relanzar: la publicación que hay detrás del anuncio.
    if (c.effective_instagram_media_id) f.post = { origen: 'ig', postId: String(c.effective_instagram_media_id) };
    else if (c.effective_object_story_id) f.post = { origen: 'fb', postId: String(c.effective_object_story_id) };
  }
  return f;
}

// nivel: campaign (de la cuenta) | adset (de una campaña) | ad (de un conjunto).
async function listar(clienteId, { nivel = 'campaign', padre = null, desde, hasta }) {
  const n = NIVELES[nivel];
  if (!n) throw new MetaAdsError('Nivel inválido.');
  if (!FECHA.test(desde || '') || !FECHA.test(hasta || '') || desde > hasta) throw new MetaAdsError('Revisá el período.');
  const ctx = await metaAds.contexto(clienteId, { escribir: false });
  const clave = `${clienteId}|${nivel}|${padre || ''}|${desde}|${hasta}`;
  const c = cache.get(clave);
  if (c && Date.now() - c.t < CACHE_MS) return c.datos;

  let origen = ctx.cuenta;
  if (nivel !== 'campaign') {
    if (!padre) throw new MetaAdsError('Falta la campaña o el conjunto.');
    await metaAds.delaCuenta(ctx, padre);
    origen = padre;
  }
  const moneda = ctx.conexion.moneda;
  const filas = [];
  const params = {
    fields: `${n.campos},insights.time_range(${JSON.stringify({ since: desde, until: hasta })}){${METRICAS}}`,
    effective_status: VISIBLES,
    limit: 100,
  };
  let r = await graph('GET', `${origen}/${n.ruta}`, params, ctx.token);
  for (let paginas = 0; ; paginas++) {
    for (const o of r.data || []) filas.push(fila(o, moneda, nivel));
    const after = r.paging?.next ? r.paging?.cursors?.after : null;
    if (!after || paginas >= 9) break;
    r = await graph('GET', `${origen}/${n.ruta}`, { ...params, after }, ctx.token);
  }
  // Las que gastaron primero; después las activas.
  filas.sort((a, b) => b.gasto - a.gasto || (a.efectivo === 'ACTIVE' ? -1 : 0) - (b.efectivo === 'ACTIVE' ? -1 : 0));
  const datos = { filas, moneda, adAccountId: ctx.conexion.adAccountId, puedeLanzar: metaAds.puedeLanzar(ctx.conexion) };
  if (cache.size > 300) cache.clear();
  cache.set(clave, { t: Date.now(), datos });
  return datos;
}

async function cambiarEstado(clienteId, objetoId, activo, usuario) {
  const ctx = await metaAds.contexto(clienteId);
  const o = await metaAds.delaCuenta(ctx, objetoId, 'name');
  await graph('POST', String(objetoId), { status: activo ? 'ACTIVE' : 'PAUSED' }, ctx.token);
  invalidar(clienteId);
  eventos.emitir(clienteId, 'anuncios', { que: 'gestor' });
  logs.info('meta_ads_estado', { clienteId, usuario, detalle: { objetoId: String(objetoId), nombre: o.name, activo: Boolean(activo) } });
}

// Presupuesto diario de una campaña (CBO) o de un conjunto (ABO), en la moneda de la cuenta.
async function cambiarPresupuesto(clienteId, objetoId, monto, usuario) {
  const valor = Number(monto);
  if (!Number.isFinite(valor) || valor <= 0) throw new MetaAdsError('Poné un presupuesto mayor a cero.');
  const ctx = await metaAds.contexto(clienteId);
  const o = await metaAds.delaCuenta(ctx, objetoId, 'name,daily_budget,lifetime_budget');
  if (o.lifetime_budget && !o.daily_budget) throw new MetaAdsError('Tiene presupuesto total, no diario: cambialo desde el Administrador de anuncios.');
  if (!o.daily_budget) throw new MetaAdsError('El presupuesto está en el otro nivel (campaña o conjunto).');
  const moneda = ctx.conexion.moneda;
  await graph('POST', String(objetoId), { daily_budget: aMenor(valor, moneda) }, ctx.token);
  invalidar(clienteId);
  eventos.emitir(clienteId, 'anuncios', { que: 'gestor' });
  logs.info('meta_ads_presupuesto', {
    clienteId, usuario,
    detalle: { objetoId: String(objetoId), nombre: o.name, antes: aMayor(o.daily_budget, moneda), ahora: valor, moneda },
  });
}

module.exports = { listar, cambiarEstado, cambiarPresupuesto, invalidar };
