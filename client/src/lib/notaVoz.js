// Notas de voz para WhatsApp. WhatsApp acepta audio OGG/Opus (y AAC en MP4), pero
// Chrome y Edge graban WebM/Opus: aca se reempaqueta el mismo audio de WebM a OGG
// sin volver a codificarlo (sin librerias). Firefox ya graba OGG y Safari MP4/AAC.
// Copia en AguirreSRL: wwwroot/Scripts/WhatsAppIA/NotaVoz.js (si cambias algo, cambialo alla).

// Que pedirle al MediaRecorder, en orden de preferencia.
export function formatoGrabacion() {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const mime of ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/mp4']) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return null;
}

// Blob grabado -> { blob, mime, nombre } listo para mandar.
export async function prepararNotaVoz(grabado) {
  const tipo = (grabado.type || '').split(';')[0];
  if (tipo === 'audio/webm') {
    const ogg = webmAOgg(new Uint8Array(await grabado.arrayBuffer()));
    return { blob: new Blob([ogg], { type: 'audio/ogg' }), mime: 'audio/ogg', nombre: 'nota-de-voz.ogg' };
  }
  if (tipo === 'audio/mp4') return { blob: grabado, mime: 'audio/mp4', nombre: 'nota-de-voz.m4a' };
  return { blob: grabado, mime: 'audio/ogg', nombre: 'nota-de-voz.ogg' };
}

// ── WebM (Matroska) -> paquetes Opus ───────────────────────────────────────
const MAESTROS = new Set([0x18538067, 0x1F43B675, 0x1654AE6B, 0xAE, 0xA0]); // Segment, Cluster, Tracks, TrackEntry, BlockGroup

function leerVint(d, pos, conMarca) {
  const b = d[pos];
  let largo = 1;
  let mascara = 0x80;
  while (largo <= 8 && !(b & mascara)) { largo++; mascara >>= 1; }
  if (largo > 8) throw new Error('WebM invalido');
  let valor = conMarca ? b : (b & (mascara - 1));
  let todoUnos = (b & (mascara - 1)) === mascara - 1;
  for (let i = 1; i < largo; i++) {
    valor = valor * 256 + d[pos + i];
    if (d[pos + i] !== 0xFF) todoUnos = false;
  }
  return { valor, largo, desconocido: !conMarca && todoUnos };
}

function paquetesWebm(d) {
  let opusHead = null;
  const paquetes = [];
  let pos = 0;
  while (pos < d.length) {
    const id = leerVint(d, pos, true);
    const tam = leerVint(d, pos + id.largo, false);
    const ini = pos + id.largo + tam.largo;
    if (MAESTROS.has(id.valor)) { pos = ini; continue; } // se entra al elemento (tamanio desconocido incluido)
    const fin = tam.desconocido ? d.length : Math.min(d.length, ini + tam.valor);
    if (id.valor === 0x63A2) opusHead = d.slice(ini, fin); // CodecPrivate
    if (id.valor === 0xA3 || id.valor === 0xA1) { // SimpleBlock / Block
      const pista = leerVint(d, ini, false);
      const flags = d[ini + pista.largo + 2];
      if (flags & 0x06) throw new Error('WebM con lacing no soportado');
      const datos = d.slice(ini + pista.largo + 3, fin);
      if (datos.length) paquetes.push(datos);
    }
    pos = fin;
  }
  return { opusHead, paquetes };
}

// Muestras (a 48 kHz) de un paquete Opus, segun su byte TOC.
function muestrasOpus(p) {
  const config = p[0] >> 3;
  let ms;
  if (config < 12) ms = [10, 20, 40, 60][config % 4];
  else if (config < 16) ms = [10, 20][config % 2];
  else ms = [2.5, 5, 10, 20][config % 4];
  const c = p[0] & 3;
  const tramas = c === 0 ? 1 : c === 3 ? (p[1] & 0x3F) : 2;
  return tramas * ms * 48;
}

// ── Paginas OGG ───────────────────────────────────────────────────────────
let tablaCrc = null;
function crcOgg(d) {
  if (!tablaCrc) {
    tablaCrc = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let r = i << 24;
      for (let j = 0; j < 8; j++) r = (r & 0x80000000) ? ((r << 1) ^ 0x04C11DB7) : (r << 1);
      tablaCrc[i] = r >>> 0;
    }
  }
  let crc = 0;
  for (let i = 0; i < d.length; i++) crc = ((crc << 8) ^ tablaCrc[((crc >>> 24) ^ d[i]) & 0xFF]) >>> 0;
  return crc;
}

function paginaOgg(paquetes, granulo, serie, secuencia, tipo) {
  const lacing = [];
  for (const p of paquetes) {
    let n = p.length;
    while (n >= 255) { lacing.push(255); n -= 255; }
    lacing.push(n);
  }
  const cuerpo = paquetes.reduce((s, p) => s + p.length, 0);
  const pag = new Uint8Array(27 + lacing.length + cuerpo);
  const v = new DataView(pag.buffer);
  pag.set([0x4F, 0x67, 0x67, 0x53], 0); // OggS
  pag[4] = 0;
  pag[5] = tipo;
  v.setUint32(6, granulo % 0x100000000, true);
  v.setUint32(10, Math.floor(granulo / 0x100000000), true);
  v.setUint32(14, serie, true);
  v.setUint32(18, secuencia, true);
  pag[26] = lacing.length;
  pag.set(lacing, 27);
  let pos = 27 + lacing.length;
  for (const p of paquetes) { pag.set(p, pos); pos += p.length; }
  v.setUint32(22, crcOgg(pag), true);
  return pag;
}

function opusHeadPorDefecto() {
  const h = new Uint8Array(19);
  h.set([0x4F, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64], 0); // OpusHead
  const v = new DataView(h.buffer);
  h[8] = 1; // version
  h[9] = 1; // canales
  v.setUint16(10, 312, true); // pre-skip
  v.setUint32(12, 48000, true);
  return h;
}

export function webmAOgg(d) {
  const { opusHead, paquetes } = paquetesWebm(d);
  if (!paquetes.length) throw new Error('La grabacion esta vacia');
  const serie = (Math.random() * 0xFFFFFFFF) >>> 0;
  const vendor = new TextEncoder().encode('ryu');
  const tags = new Uint8Array(8 + 4 + vendor.length + 4);
  tags.set(new TextEncoder().encode('OpusTags'), 0);
  new DataView(tags.buffer).setUint32(8, vendor.length, true);
  tags.set(vendor, 12);

  const paginas = [paginaOgg([opusHead || opusHeadPorDefecto()], 0, serie, 0, 0x02), paginaOgg([tags], 0, serie, 1, 0)];
  let granulo = 0;
  let grupo = [];
  let segmentos = 0;
  for (let i = 0; i < paquetes.length; i++) {
    const p = paquetes[i];
    const seg = Math.floor(p.length / 255) + 1;
    if (grupo.length && (segmentos + seg > 255 || grupo.length >= 50)) {
      paginas.push(paginaOgg(grupo, granulo, serie, paginas.length, 0));
      grupo = [];
      segmentos = 0;
    }
    grupo.push(p);
    segmentos += seg;
    granulo += muestrasOpus(p);
  }
  paginas.push(paginaOgg(grupo, granulo, serie, paginas.length, 0x04));

  const total = paginas.reduce((s, p) => s + p.length, 0);
  const salida = new Uint8Array(total);
  let pos = 0;
  for (const p of paginas) { salida.set(p, pos); pos += p.length; }
  return salida;
}
