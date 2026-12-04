const crypto = require('crypto');
const config = require('../config');
const { ejecutar, sql } = require('./db');
const metaAds = require('./metaAdsService');
const eventos = require('./eventosService');
const imagenes = require('./imagenService');

// Biblioteca de creativos de la sección Meta Ads (ver docs/FUNCIONES.md › Meta Ads).
// El archivo se sube directo a la cuenta publicitaria del Cliente (adimages /
// advideos) y acá queda la ficha (MetaAdsCreativos) con una miniatura chica que
// arma el navegador: las URLs de Meta vencen y Railway no tiene disco.
// Los videos se suben por partes (subida reanudable de Meta): el navegador manda
// cada parte y el servidor la pasa a graph-video.facebook.com.

const { MetaAdsError, graph } = metaAds;
const BASE_VIDEO = `https://graph-video.facebook.com/${config.meta.apiVersion}`;

const MAX_IMAGEN_BYTES = 30 * 1024 * 1024;
const MAX_VIDEO_BYTES = 1024 * 1024 * 1024;
const MAX_PARTE_BYTES = 32 * 1024 * 1024;
const TIMEOUT_SUBIDA_MS = 5 * 60 * 1000;

const TIPOS_IMAGEN = new Set(['image/jpeg', 'image/png']);

// ── Archivos ────────────────────────────────────────────────────────────────

function tipoVideo(buf) {
  // MP4 / MOV: caja "ftyp" en los bytes 4-8 (MOV viejos: "moov", "mdat", "wide").
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  const caja = buf.toString('ascii', 4, 8);
  if (caja === 'ftyp') return buf.toString('ascii', 8, 10) === 'qt' ? 'video/quicktime' : 'video/mp4';
  if (['moov', 'mdat', 'wide', 'free', 'skip'].includes(caja)) return 'video/quicktime';
  return null;
}

const nombreLimpio = n => String(n || '').replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').trim().slice(0, 200) || 'Creativo';

// Miniatura que arma el navegador: PNG/JPEG/WebP chica, se valida igual que los logos.
function miniaturaValida(buf) {
  if (!buf?.length) return null;
  if (buf.length > imagenes.MAX_BYTES) throw new MetaAdsError('La miniatura pesa demasiado.');
  const tipo = imagenes.tipoDe(buf);
  if (!tipo) throw new MetaAdsError('La miniatura no es una imagen válida.');
  return { buf, tipo };
}

async function guardarFicha(clienteId, cuenta, datos) {
  const r = await ejecutar('dbo.usp_Portal_MetaAdsCreativoGuardar', {
    clienteId: [sql.Int, clienteId],
    adAccountId: [sql.NVarChar(40), cuenta.replace(/^act_/, '')],
    tipo: [sql.VarChar(10), datos.tipo],
    nombre: [sql.NVarChar(200), nombreLimpio(datos.nombre)],
    imageHash: [sql.NVarChar(100), datos.imageHash || null],
    videoId: [sql.NVarChar(40), datos.videoId || null],
    ancho: [sql.Int, datos.ancho || null],
    alto: [sql.Int, datos.alto || null],
    duracionSeg: [sql.Decimal(9, 2), datos.duracionSeg || null],
    pesoBytes: [sql.BigInt, datos.pesoBytes || null],
    estado: [sql.VarChar(15), datos.estado || 'listo'],
    miniatura: [sql.VarBinary(sql.MAX), datos.miniatura?.buf || null],
    miniaturaTipo: [sql.VarChar(30), datos.miniatura?.tipo || null],
    creadoPor: [sql.NVarChar(200), datos.usuario || null],
  });
  return r.recordset[0]?.id;
}

async function subirImagen(clienteId, { buffer, nombre, miniatura, usuario }) {
  if (!buffer?.length) throw new MetaAdsError('Elegí una imagen.');
  if (buffer.length > MAX_IMAGEN_BYTES) throw new MetaAdsError('La imagen pesa más de 30 MB.');
  const tipo = imagenes.tipoDe(buffer);
  if (!TIPOS_IMAGEN.has(tipo)) throw new MetaAdsError('La imagen tiene que ser JPG o PNG.');
  const mini = miniaturaValida(miniatura);
  const { cuenta, token } = await metaAds.contexto(clienteId);

  const archivo = `${crypto.randomBytes(6).toString('hex')}.${tipo === 'image/png' ? 'png' : 'jpg'}`;
  const form = new FormData();
  form.append('filename', new Blob([buffer], { type: tipo }), archivo);
  const r = await graph('POST', `${cuenta}/adimages`, form, token, { timeoutMs: TIMEOUT_SUBIDA_MS });
  const img = Object.values(r.images || {})[0];
  if (!img?.hash) throw new MetaAdsError('Meta no devolvió la imagen subida.');
  const id = await guardarFicha(clienteId, cuenta, {
    tipo: 'imagen', nombre, imageHash: img.hash, ancho: img.width, alto: img.height, pesoBytes: buffer.length, miniatura: mini, usuario,
  });
  eventos.emitir(clienteId, 'anuncios', { que: 'creativos' });
  return id;
}

// ── Video por partes ────────────────────────────────────────────────────────
// Sesiones en memoria (una sola instancia): si se reinicia el servidor a mitad
// de una subida, el navegador avisa y se vuelve a subir.

const SESIONES_TTL_MS = 3 * 60 * 60 * 1000;
const sesiones = new Map(); // id -> { clienteId, cuenta, uploadSessionId, videoId, nombre, tamano, siguiente, fin, t }

function limpiarSesiones() {
  const ahora = Date.now();
  for (const [id, s] of sesiones) if (ahora - s.t > SESIONES_TTL_MS) sesiones.delete(id);
}

function sesionDe(clienteId, id) {
  limpiarSesiones();
  const s = sesiones.get(String(id || ''));
  if (!s || s.clienteId !== clienteId) throw new MetaAdsError('La subida se cortó: volvé a subir el video.', { codigo: 'sin_sesion' });
  return s;
}

async function videoIniciar(clienteId, { nombre, tamano }) {
  const bytes = Number(tamano);
  if (!Number.isInteger(bytes) || bytes <= 0) throw new MetaAdsError('Elegí un video.');
  if (bytes > MAX_VIDEO_BYTES) throw new MetaAdsError('El video pesa más de 1 GB.');
  const { cuenta, token } = await metaAds.contexto(clienteId);
  const r = await graph('POST', `${cuenta}/advideos`, { upload_phase: 'start', file_size: bytes }, token, { base: BASE_VIDEO });
  if (!r.upload_session_id || !r.video_id) throw new MetaAdsError('Meta no aceptó la subida del video.');
  const id = crypto.randomBytes(12).toString('hex');
  sesiones.set(id, {
    clienteId, cuenta, uploadSessionId: String(r.upload_session_id), videoId: String(r.video_id), nombre: nombreLimpio(nombre),
    tamano: bytes, siguiente: Number(r.start_offset), fin: Number(r.end_offset), t: Date.now(),
  });
  return { sesion: id, inicio: Number(r.start_offset), fin: Number(r.end_offset), maxParte: MAX_PARTE_BYTES };
}

// Una parte: [inicio, fin) tal como la pidió Meta. Devuelve la próxima.
async function videoParte(clienteId, sesionId, { inicio, buffer }) {
  const s = sesionDe(clienteId, sesionId);
  if (Number(inicio) !== s.siguiente) throw new MetaAdsError('Las partes del video llegaron desordenadas: volvé a subirlo.');
  if (!buffer?.length || buffer.length > MAX_PARTE_BYTES) throw new MetaAdsError('Parte del video inválida.');
  if (s.siguiente === 0 && !tipoVideo(buffer)) throw new MetaAdsError('El video tiene que ser MP4 o MOV.');
  const { token } = await metaAds.contexto(clienteId);
  const form = new FormData();
  form.append('upload_phase', 'transfer');
  form.append('upload_session_id', s.uploadSessionId);
  form.append('start_offset', String(s.siguiente));
  form.append('video_file_chunk', new Blob([buffer]), 'parte');
  const r = await graph('POST', `${s.cuenta}/advideos`, form, token, { base: BASE_VIDEO, timeoutMs: TIMEOUT_SUBIDA_MS });
  s.siguiente = Number(r.start_offset);
  s.fin = Number(r.end_offset);
  s.t = Date.now();
  return { inicio: s.siguiente, fin: s.fin, listo: s.siguiente >= s.tamano };
}

async function videoTerminar(clienteId, sesionId, { miniatura, duracionSeg, ancho, alto, usuario }) {
  const s = sesionDe(clienteId, sesionId);
  if (s.siguiente < s.tamano) throw new MetaAdsError('Todavía faltan partes del video.');
  const mini = miniaturaValida(miniatura);
  const { token } = await metaAds.contexto(clienteId);
  await graph('POST', `${s.cuenta}/advideos`, { upload_phase: 'finish', upload_session_id: s.uploadSessionId, title: s.nombre }, token, { base: BASE_VIDEO });
  sesiones.delete(String(sesionId));
  const num = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
  const id = await guardarFicha(clienteId, s.cuenta, {
    tipo: 'video', nombre: s.nombre, videoId: s.videoId, estado: 'procesando', pesoBytes: s.tamano, miniatura: mini, usuario,
    duracionSeg: num(duracionSeg), ancho: num(ancho) && Math.round(num(ancho)), alto: num(alto) && Math.round(num(alto)),
  });
  vigilarVideo(clienteId, id, s.videoId);
  eventos.emitir(clienteId, 'anuncios', { que: 'creativos' });
  return id;
}

// Meta procesa el video unos minutos: se consulta en segundo plano y se avisa por
// SSE cuando queda listo (o falla).
const VIGILANCIA_MS = 10 * 1000;
const VIGILANCIA_MAX_MS = 30 * 60 * 1000;
const vigilados = new Set();

function vigilarVideo(clienteId, id, videoId) {
  const clave = `${clienteId}:${id}`;
  if (vigilados.has(clave)) return;
  vigilados.add(clave);
  const inicio = Date.now();
  const marcar = (estado, error = null) => ejecutar('dbo.usp_Portal_MetaAdsCreativoCambiar', {
    clienteId: [sql.Int, clienteId], id: [sql.Int, id], accion: [sql.VarChar(15), 'estado'],
    estado: [sql.VarChar(15), estado], error: [sql.NVarChar(500), error],
  });
  const revisar = async () => {
    try {
      const { token } = await metaAds.contexto(clienteId, { escribir: false });
      const v = await graph('GET', videoId, { fields: 'status' }, token);
      const st = v.status?.video_status;
      if (st === 'ready') {
        await marcar('listo');
      } else if (st === 'error') {
        await marcar('error', 'Meta no pudo procesar el video: probá con otro archivo (MP4 H.264).');
      } else if (Date.now() - inicio < VIGILANCIA_MAX_MS) {
        setTimeout(revisar, VIGILANCIA_MS).unref();
        return;
      }
      vigilados.delete(clave);
      eventos.emitir(clienteId, 'anuncios', { que: 'creativos' });
    } catch (err) {
      vigilados.delete(clave);
      console.warn(`[meta-ads] No se pudo revisar el video ${videoId} (cliente ${clienteId}):`, err.message);
    }
  };
  setTimeout(revisar, VIGILANCIA_MS).unref();
}

// ── Biblioteca ──────────────────────────────────────────────────────────────

async function listar(clienteId, { ids = null } = {}) {
  const { conexion } = await metaAds.contexto(clienteId, { escribir: false });
  const r = await ejecutar('dbo.usp_Portal_MetaAdsCreativoListar', {
    clienteId: [sql.Int, clienteId],
    adAccountId: [sql.NVarChar(40), conexion.adAccountId],
    ids: [sql.NVarChar(sql.MAX), ids ? JSON.stringify(ids.map(Number).filter(Number.isInteger)) : null],
  });
  const filas = r.recordset;
  // Videos que quedaron procesando (por ejemplo, tras un reinicio): se vuelven a vigilar.
  for (const f of filas) if (f.tipo === 'video' && f.estado === 'procesando' && f.videoId) vigilarVideo(clienteId, f.id, f.videoId);
  return filas;
}

async function cambiar(clienteId, id, accion, { nombre } = {}) {
  if (!['renombrar', 'eliminar'].includes(accion)) throw new MetaAdsError('Acción inválida.');
  const r = await ejecutar('dbo.usp_Portal_MetaAdsCreativoCambiar', {
    clienteId: [sql.Int, clienteId], id: [sql.Int, id], accion: [sql.VarChar(15), accion],
    nombre: [sql.NVarChar(200), accion === 'renombrar' ? nombreLimpio(nombre) : null],
  });
  eventos.emitir(clienteId, 'anuncios', { que: 'creativos' });
  return (r.recordset[0]?.cambiados || 0) > 0;
}

async function miniatura(clienteId, id) {
  const r = await ejecutar('dbo.usp_Portal_MetaAdsCreativoMiniatura', { clienteId: [sql.Int, clienteId], id: [sql.Int, id] });
  return r.recordset[0] || null;
}

// ── Plantillas de texto ─────────────────────────────────────────────────────

const CTAS = ['SHOP_NOW', 'LEARN_MORE', 'ORDER_NOW', 'BUY_NOW', 'GET_OFFER', 'SIGN_UP', 'CONTACT_US', 'SEE_MORE', 'WHATSAPP_MESSAGE', 'NO_BUTTON'];

const lista = (v, max, largo) => (Array.isArray(v) ? v : [])
  .map(x => String(x ?? '').trim().slice(0, largo)).filter(Boolean).slice(0, max);

// Textos del lanzador, limpios: hasta 5 de cada uno (Meta combina las variantes).
function textosLimpios(t = {}) {
  return {
    principales: lista(t.principales, 5, 2200),
    titulos: lista(t.titulos, 5, 255),
    descripciones: lista(t.descripciones, 5, 255),
    cta: CTAS.includes(t.cta) ? t.cta : 'SHOP_NOW',
    link: String(t.link || '').trim().slice(0, 1000),
    urlTags: String(t.urlTags || '').trim().replace(/^\?/, '').slice(0, 500),
  };
}

async function plantillas(clienteId) {
  const r = await ejecutar('dbo.usp_Portal_MetaAdsPlantillaListar', { clienteId: [sql.Int, clienteId] });
  return r.recordset.map(p => {
    let textos = {};
    try { textos = JSON.parse(p.textos); } catch { /* fila rota: vacía */ }
    return { id: p.id, nombre: p.nombre, textos: textosLimpios(textos), actualizadoEn: p.actualizadoEn };
  });
}

async function guardarPlantilla(clienteId, { nombre, textos }) {
  const n = String(nombre || '').trim().slice(0, 100);
  if (!n) throw new MetaAdsError('Poné un nombre para la plantilla.');
  const r = await ejecutar('dbo.usp_Portal_MetaAdsPlantillaGuardar', {
    clienteId: [sql.Int, clienteId],
    nombre: [sql.NVarChar(100), n],
    textos: [sql.NVarChar(sql.MAX), JSON.stringify(textosLimpios(textos))],
  });
  return r.recordset[0]?.id;
}

async function eliminarPlantilla(clienteId, id) {
  const r = await ejecutar('dbo.usp_Portal_MetaAdsPlantillaEliminar', { clienteId: [sql.Int, clienteId], id: [sql.Int, id] });
  return (r.recordset[0]?.cambiados || 0) > 0;
}

module.exports = {
  MAX_IMAGEN_BYTES,
  MAX_PARTE_BYTES,
  CTAS,
  textosLimpios,
  subirImagen,
  videoIniciar,
  videoParte,
  videoTerminar,
  listar,
  cambiar,
  miniatura,
  plantillas,
  guardarPlantilla,
  eliminarPlantilla,
};
