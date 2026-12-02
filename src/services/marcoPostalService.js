// Marco Postal (la mensajería que despacha los pedidos de LUMA) no tiene una API
// pública: su página de seguimiento (plataforma ePresis) arma la línea de tiempo
// con un GET a /seguimiento/{guía} que devuelve JSON, sin login ni captcha (el
// captcha de la página es solo del navegador). Usamos ese mismo pedido.
//
//   GET https://marcopostal.epresis.com/seguimiento/309574
//   { status: 'ok', guia: { fechas: [{ fecha: '26/11/2026', hora: '19:09', estado: 'ENTREGADA',
//     descripcion, receptor, sucursal, comprador_localidad, comprador_provincia }, ...] } }
//   { status: 'error', mensaje: 'Tracker no encontrado.' }
//
// Si un día cambian el formato, consultar() tira error y el seguimiento sigue con
// lo que diga Shopify (y el error queda en el detalle del envío).

const BASE = 'https://marcopostal.epresis.com/seguimiento';
const EMPRESA = 'Marco Postal';
const TIMEOUT_MS = 12000;
const GUIA_RE = /^[A-Za-z0-9-]{3,40}$/;

function guiaValida(guia) {
  return GUIA_RE.test(String(guia || '').trim());
}

// Link a su página (para "Ver en Marco Postal").
function urlPublica(guia) {
  return `${BASE}/consultar/${encodeURIComponent(String(guia).trim())}`;
}

// Si Shopify trae como link de seguimiento la página de Marco Postal, de ahí sale la guía.
function guiaDeUrl(url) {
  const m = /^https?:\/\/[a-z0-9.-]*epresis\.com\/seguimiento\/(?:consultar\/)?([A-Za-z0-9-]{3,40})(?:[/?#]|$)/i.exec(String(url || '').trim());
  return m ? m[1] : null;
}

function esMarcoPostal(empresa) {
  return /marco\s*postal|epresis/i.test(String(empresa || ''));
}

// "RECIBIDO EN CASA MATRIZ" → "Recibido en casa matriz"; lo que ya viene bien escrito, igual.
function oracion(texto) {
  const t = String(texto || '').replace(/\s+/g, ' ').trim();
  if (!t || t !== t.toUpperCase()) return t;
  return t.charAt(0) + t.slice(1).toLowerCase();
}
// "LA COMERCIAL" → "La Comercial".
function nombrePropio(texto) {
  const t = String(texto || '').replace(/\s+/g, ' ').trim();
  if (!t || t !== t.toUpperCase()) return t;
  return t.toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
}

// "26/11/2026" + "19:09" → "2026-11-26T19:09:00" (hora local de Uruguay = la de Argentina).
function fechaIso(fecha, hora) {
  const f = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(fecha || '').trim());
  if (!f) return null;
  const h = /^(\d{1,2}):(\d{2})/.exec(String(hora || '').trim());
  const p = n => String(n).padStart(2, '0');
  return `${f[3]}-${p(f[2])}-${p(f[1])}T${h ? `${p(h[1])}:${h[2]}` : '00:00'}:00`;
}

// Etapa de un evento de Marco Postal (en el orden del envío), o null si no se reconoce.
// 'problema' = no se pudo entregar, devuelto, etc.
function etapaDeEvento(evento) {
  const t = `${evento?.titulo || ''} ${evento?.detalle || ''}`.toLowerCase();
  if (/no entregad|devuel|devoluci|rechaz|ausente|siniestr|extravi|incorrect|no se pudo|anulad|cancelad|fallid/.test(t)) return 'problema';
  if (/entregad/.test(t)) return 'entregado';
  if (/en ruta|en camino|reparto|en distribuci|sali[oó] a|para su entrega/.test(t)) return 'en_camino';
  if (/recibid|casa matriz|sucursal|despach|tr[aá]nsito|retirad|en viaje|centro de|clasific|ingres[oó] a/.test(t)) return 'despachado';
  if (/stock|armad|prepar|reserv|ingresad|pendiente|cread|generad|etiqueta|embalad/.test(t)) return 'preparando';
  return null;
}

/**
 * Consulta una guía. { encontrada: false } si Marco Postal no la conoce;
 * { encontrada: true, eventos (del más nuevo al más viejo), localidad }.
 * Tira error si no responde o responde algo que no entendemos.
 */
async function consultar(guia) {
  const numero = String(guia || '').trim();
  if (!guiaValida(numero)) return { encontrada: false };

  let resp;
  try {
    resp = await fetch(`${BASE}/${encodeURIComponent(numero)}`, {
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'User-Agent': 'Mozilla/5.0 (compatible; SeguimientoEnvios/1.0)' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new Error(`Marco Postal no respondió (${err.name === 'TimeoutError' ? 'tardó demasiado' : err.message}).`);
  }
  if (resp.status === 404) return { encontrada: false };
  if (!resp.ok) throw new Error(`Marco Postal respondió HTTP ${resp.status}.`);
  const data = await resp.json().catch(() => null);
  if (!data || typeof data !== 'object') throw new Error('Marco Postal respondió algo que no es el seguimiento (¿cambió su página?).');
  if (data.status !== 'ok') {
    if (/no encontrad/i.test(String(data.mensaje || ''))) return { encontrada: false };
    throw new Error(`Marco Postal: ${String(data.mensaje || 'respuesta inesperada').slice(0, 200)}`);
  }

  const crudos = Array.isArray(data.guia?.fechas) ? data.guia.fechas : [];
  const eventos = crudos
    .map((e, orden) => ({
      fecha: fechaIso(e.fecha, e.hora),
      titulo: oracion(e.estado).slice(0, 200) || 'Actualización',
      detalle: e.descripcion ? oracion(e.descripcion).slice(0, 300) : null,
      sucursal: e.sucursal ? nombrePropio(e.sucursal).slice(0, 100) : null,
      receptor: e.receptor ? String(e.receptor).trim().slice(0, 100) || null : null,
      orden,
    }))
    .filter(e => e.fecha)
    // Del más nuevo al más viejo (así lo manda Marco Postal; si empatan, se respeta su orden).
    .sort((a, b) => (a.fecha === b.fecha ? a.orden - b.orden : a.fecha < b.fecha ? 1 : -1))
    .map(({ orden, ...e }) => ({ ...e, etapa: etapaDeEvento(e) }));

  const ultimo = crudos[0] || {};
  const localidad = [ultimo.comprador_localidad, ultimo.comprador_provincia]
    .map(x => nombrePropio(x))
    .filter((x, i, arr) => x && arr.indexOf(x) === i)
    .join(', ') || null;

  return { encontrada: true, eventos, localidad };
}

module.exports = { EMPRESA, consultar, urlPublica, guiaDeUrl, guiaValida, esMarcoPostal, etapaDeEvento };
