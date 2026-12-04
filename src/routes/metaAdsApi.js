const express = require('express');
const multer = require('multer');
const { resolveClienteAccess } = require('../middleware/requireAuth');
const metaAds = require('../services/metaAdsService');
const creativos = require('../services/metaAdsCreativosService');
const lanzador = require('../services/metaAdsLanzadorService');
const gestor = require('../services/metaAdsGestorService');
const whatsapp = require('../services/whatsappService');

// Sección Meta Ads (lanzador, creativos, gestor de campañas). Se monta dentro de
// routes/api.js después de requireAuth y del control CSRF. La conexión (OAuth,
// elegir cuenta, desconectar) sigue en api.js: es la misma del Dashboard.
// Ver docs/FUNCIONES.md › Meta Ads.

const router = express.Router();
const P = '/clientes/:clienteId/meta-ads';

router.param('id', (req, res, next, id) => {
  if (!/^\d{1,10}$/.test(id) || Number(id) < 1 || Number(id) > 2147483647) return res.status(404).json({ ok: false, tipo: 'warning', mensaje: 'No Encontrado' });
  next();
});
// Ids de Meta (campañas, conjuntos, anuncios): solo números.
router.param('objetoId', (req, res, next, id) => {
  if (!/^\d{5,25}$/.test(id)) return res.status(404).json({ ok: false, tipo: 'warning', mensaje: 'No Encontrado' });
  next();
});

const ok = (res, mensaje, extra = {}) => res.json({ ok: true, tipo: 'success', mensaje, ...extra });
const falla = (res, status, mensaje, extra = {}) => res.status(status).json({ ok: false, tipo: 'warning', mensaje, ...extra });

// Errores de Meta: título en Title Case para el toast + `detalle` con lo que dijo Meta.
const ERRORES = {
  sin_conexion: [409, 'Conectá Tu Cuenta De Meta'],
  sin_permiso: [409, 'Volvé A Conectar Meta Para Lanzar'],
  sin_pagina: [409, 'Falta Elegir La Página De Facebook'],
  sin_sesion: [409, 'La Subida Se Cortó'],
  no_encontrado: [404, 'No Encontrado En Tu Cuenta'],
  incompleto: [400, 'Falta Completar El Lanzamiento'],
  ya_lanzado: [409, 'Ese Lanzamiento Ya Se Publicó'],
};
const sinSql = err => metaAds.sinProcedure(err) || /Invalid object name 'dbo\.MetaAds/i.test(err?.message || '') || /Invalid column name/i.test(err?.message || '');

const h = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch((err) => {
  if (err instanceof metaAds.MetaAdsError) {
    const [status, titulo] = ERRORES[err.codigo] || [400, 'Meta No Aceptó El Pedido'];
    return falla(res, status, titulo, { detalle: err.message, codigo: err.codigo || null });
  }
  if (sinSql(err)) {
    console.warn('[meta-ads] Falta el SQL de Meta Ads:', err.message);
    return falla(res, 409, 'Falta Correr El SQL De Meta Ads');
  }
  return next(err);
});

const usuarioDe = req => req.session.usuario?.email || null;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

// ── Archivos ────────────────────────────────────────────────────────────────

const subidaImagen = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: creativos.MAX_IMAGEN_BYTES, files: 2, fields: 5 },
}).fields([{ name: 'archivo', maxCount: 1 }, { name: 'miniatura', maxCount: 1 }]);

const subidaParte = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: creativos.MAX_PARTE_BYTES, files: 1, fields: 5 },
}).fields([{ name: 'parte', maxCount: 1 }, { name: 'miniatura', maxCount: 1 }]);

const conArchivos = subida => (req, res, next) => subida(req, res, (err) => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') return falla(res, 400, 'El Archivo Pesa Demasiado');
  if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') return falla(res, 400, 'Archivo Inesperado');
  return next(err);
});
const archivo = (req, campo) => req.files?.[campo]?.[0]?.buffer || null;

// ── Estado y ajustes de la cuenta ───────────────────────────────────────────

router.get(`${P}/estado`, resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const [conexion, wa] = await Promise.all([
    metaAds.obtenerConexion(req.clienteId),
    whatsapp.leer(req.clienteId).catch(() => null),
  ]);
  res.json({
    oauth: metaAds.oauthDisponible(),
    conexion,
    whatsapp: wa?.telefono || null,
    ctas: creativos.CTAS,
  });
}));

router.get(`${P}/opciones`, resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await metaAds.opciones(req.clienteId));
}));

router.put(`${P}/ajustes`, resolveClienteAccess, h(async (req, res) => {
  await metaAds.guardarAjustes(req.clienteId, req.body || {});
  ok(res, 'Ajustes Guardados', { conexion: await metaAds.obtenerConexion(req.clienteId) });
}));

// ── Creativos ───────────────────────────────────────────────────────────────

router.get(`${P}/creativos`, resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ creativos: await creativos.listar(req.clienteId) });
}));

router.post(`${P}/creativos/imagen`, resolveClienteAccess, conArchivos(subidaImagen), h(async (req, res) => {
  const id = await creativos.subirImagen(req.clienteId, {
    buffer: archivo(req, 'archivo'),
    miniatura: archivo(req, 'miniatura'),
    nombre: req.body?.nombre || req.files?.archivo?.[0]?.originalname,
    usuario: usuarioDe(req),
  });
  ok(res, 'Imagen Subida', { id });
}));

router.post(`${P}/creativos/video/iniciar`, resolveClienteAccess, h(async (req, res) => {
  res.json({ ok: true, ...(await creativos.videoIniciar(req.clienteId, { nombre: req.body?.nombre, tamano: req.body?.tamano })) });
}));

router.post(`${P}/creativos/video/:sesion/parte`, resolveClienteAccess, conArchivos(subidaParte), h(async (req, res) => {
  res.json({ ok: true, ...(await creativos.videoParte(req.clienteId, req.params.sesion, { inicio: req.body?.inicio, buffer: archivo(req, 'parte') })) });
}));

router.post(`${P}/creativos/video/:sesion/terminar`, resolveClienteAccess, conArchivos(subidaParte), h(async (req, res) => {
  const id = await creativos.videoTerminar(req.clienteId, req.params.sesion, {
    miniatura: archivo(req, 'miniatura'),
    duracionSeg: req.body?.duracionSeg,
    ancho: req.body?.ancho,
    alto: req.body?.alto,
    usuario: usuarioDe(req),
  });
  ok(res, 'Video Subido: Meta Lo Está Procesando', { id });
}));

router.post(`${P}/creativos/:id/renombrar`, resolveClienteAccess, h(async (req, res) => {
  if (!String(req.body?.nombre || '').trim()) return falla(res, 400, 'Poné Un Nombre');
  if (!(await creativos.cambiar(req.clienteId, Number(req.params.id), 'renombrar', { nombre: req.body.nombre }))) return falla(res, 404, 'No Encontrado');
  ok(res, 'Nombre Cambiado');
}));

router.post(`${P}/creativos/:id/eliminar`, resolveClienteAccess, h(async (req, res) => {
  if (!(await creativos.cambiar(req.clienteId, Number(req.params.id), 'eliminar'))) return falla(res, 404, 'No Encontrado');
  ok(res, 'Creativo Quitado De La Biblioteca');
}));

router.get(`${P}/creativos/:id/miniatura`, resolveClienteAccess, h(async (req, res) => {
  const f = await creativos.miniatura(req.clienteId, Number(req.params.id));
  if (!f?.imagen) return res.status(404).set('Cache-Control', 'no-store').end();
  res.set({
    'Content-Type': f.tipo,
    'Cache-Control': req.query.v ? 'private, max-age=31536000, immutable' : 'private, no-cache',
    'Content-Security-Policy': "default-src 'none'",
  });
  res.send(f.imagen);
}));

// ── Plantillas de texto ─────────────────────────────────────────────────────

router.get(`${P}/plantillas`, resolveClienteAccess, h(async (req, res) => {
  res.json({ plantillas: await creativos.plantillas(req.clienteId) });
}));

router.post(`${P}/plantillas`, resolveClienteAccess, h(async (req, res) => {
  const id = await creativos.guardarPlantilla(req.clienteId, req.body || {});
  ok(res, 'Plantilla Guardada', { id });
}));

router.post(`${P}/plantillas/:id/eliminar`, resolveClienteAccess, h(async (req, res) => {
  if (!(await creativos.eliminarPlantilla(req.clienteId, Number(req.params.id)))) return falla(res, 404, 'No Encontrada');
  ok(res, 'Plantilla Eliminada');
}));

// ── Vista previa, publicaciones y destino ───────────────────────────────────

router.post(`${P}/vista-previa`, resolveClienteAccess, h(async (req, res) => {
  const b = req.body || {};
  res.json(await lanzador.vistaPrevia(req.clienteId, {
    item: b.item, textos: b.textos, objetivo: b.objetivo, formato: b.formato, indice: b.indice, mejorasApagadas: b.mejorasApagadas !== false,
  }));
}));

router.get(`${P}/anuncios/:objetoId/vista-previa`, resolveClienteAccess, h(async (req, res) => {
  res.json(await lanzador.vistaPreviaAnuncio(req.clienteId, req.params.objetoId, String(req.query.formato || '')));
}));

router.get(`${P}/publicaciones`, resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const origen = req.query.origen === 'ig' ? 'ig' : 'fb';
  res.json(await lanzador.publicaciones(req.clienteId, origen, req.query.despues ? String(req.query.despues) : null));
}));

router.get(`${P}/campanias-existentes`, resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ campanias: await lanzador.campaniasExistentes(req.clienteId) });
}));

router.get(`${P}/campanias-existentes/:objetoId/conjuntos`, resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ conjuntos: await lanzador.conjuntosDe(req.clienteId, req.params.objetoId) });
}));

// ── Lanzamientos (borradores e historial) ───────────────────────────────────

router.get(`${P}/lanzamientos`, resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ lanzamientos: await lanzador.listar(req.clienteId) });
}));

router.get(`${P}/lanzamientos/:id`, resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const l = await lanzador.obtener(req.clienteId, Number(req.params.id));
  if (!l) return falla(res, 404, 'Lanzamiento No Encontrado');
  res.json({ lanzamiento: l });
}));

router.post(`${P}/lanzamientos`, resolveClienteAccess, h(async (req, res) => {
  const id = await lanzador.guardar(req.clienteId, { nombre: req.body?.nombre, config: req.body?.config }, usuarioDe(req));
  ok(res, 'Borrador Guardado', { id });
}));

router.put(`${P}/lanzamientos/:id`, resolveClienteAccess, h(async (req, res) => {
  const id = await lanzador.guardar(req.clienteId, { id: Number(req.params.id), nombre: req.body?.nombre, config: req.body?.config }, usuarioDe(req));
  ok(res, 'Borrador Guardado', { id });
}));

router.post(`${P}/lanzamientos/:id/duplicar`, resolveClienteAccess, h(async (req, res) => {
  const l = await lanzador.obtener(req.clienteId, Number(req.params.id));
  if (!l) return falla(res, 404, 'Lanzamiento No Encontrado');
  const id = await lanzador.guardar(req.clienteId, { nombre: `${l.nombre} (copia)`.slice(0, 200), config: l.config }, usuarioDe(req));
  ok(res, 'Lanzamiento Duplicado', { id });
}));

router.post(`${P}/lanzamientos/:id/eliminar`, resolveClienteAccess, h(async (req, res) => {
  if (!(await lanzador.eliminar(req.clienteId, Number(req.params.id)))) return falla(res, 409, 'Solo Se Pueden Borrar Los Borradores');
  ok(res, 'Borrador Eliminado');
}));

// Lanza (o reintenta lo que faltó). Corre en segundo plano: el avance llega por SSE ('anuncios').
router.post(`${P}/lanzamientos/:id/lanzar`, resolveClienteAccess, h(async (req, res) => {
  const r = await lanzador.lanzar(req.clienteId, Number(req.params.id), usuarioDe(req));
  ok(res, r.hechos ? 'Seguimos Desde Donde Quedó' : 'Lanzando En Meta', r);
}));

// ── Gestor de campañas ──────────────────────────────────────────────────────

router.get(`${P}/gestor`, resolveClienteAccess, h(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { desde, hasta } = req.query;
  if (!FECHA.test(String(desde || '')) || !FECHA.test(String(hasta || ''))) return falla(res, 400, 'Revisá El Período');
  const nivel = ['campaign', 'adset', 'ad'].includes(req.query.nivel) ? req.query.nivel : 'campaign';
  const padre = req.query.padre && /^\d{5,25}$/.test(String(req.query.padre)) ? String(req.query.padre) : null;
  res.json(await gestor.listar(req.clienteId, { nivel, padre, desde: String(desde), hasta: String(hasta) }));
}));

router.post(`${P}/gestor/:objetoId/estado`, resolveClienteAccess, h(async (req, res) => {
  const activo = req.body?.activo === true;
  await gestor.cambiarEstado(req.clienteId, req.params.objetoId, activo, usuarioDe(req));
  ok(res, activo ? 'Activado' : 'Pausado');
}));

router.post(`${P}/gestor/:objetoId/presupuesto`, resolveClienteAccess, h(async (req, res) => {
  await gestor.cambiarPresupuesto(req.clienteId, req.params.objetoId, req.body?.monto, usuarioDe(req));
  ok(res, 'Presupuesto Actualizado');
}));

module.exports = router;
