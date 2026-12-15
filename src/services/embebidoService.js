const crypto = require('crypto');
const config = require('../config');
const { ejecutarBot, sql } = require('./db');
const { NADA, EDITAR, MODULOS } = require('./permisoService');

// Módulo embebido de RyuHub: un sistema propio (AguirreSRL y los que vengan) muestra
// las pantallas del núcleo WhatsApp IA (chats, reclamos, configuración IA, plantillas,
// campañas, formularios, saldo) en un iframe, sin que sus usuarios tengan cuenta acá.
//
// 1. Su servidor pide un link: POST /api/externo/embebido/link con Bearer = su
//    Clientes.apiExternaToken y { clienteId, usuario: { id, nombre }, pantalla }.
// 2. Le devolvemos /embebido?t=<token> (firmado, 5 minutos, un solo uso).
// 3. El iframe abre ese link: se crea una sesión solo de ese Cliente y de esas
//    secciones (permisos del perfil), con el nombre del usuario externo para la auditoría.
// Las páginas de esa sesión se pueden mostrar en un iframe solo desde EMBEBIDO_ORIGENES.

const VIGENCIA_MS = 5 * 60 * 1000;
const MODULOS_NUCLEO = ['chats', 'reclamos', 'ia', 'plantillas', 'campanias', 'formularios', 'saldo'];
const PERMISOS = Object.fromEntries(MODULOS.map(m => [m.clave, MODULOS_NUCLEO.includes(m.clave) ? EDITAR : NADA]));
const PANTALLAS = {
  chats: '/chats', reclamos: '/reclamos', ia: '/configuracion-ia', plantillas: '/plantillas',
  campanias: '/campanias', formularios: '/formularios', saldo: '/saldo',
};

const clave = () => crypto.createHmac('sha256', String(config.sessionSecret || '')).update('ryuhub-embebido').digest();
const firmar = datos => crypto.createHmac('sha256', clave()).update(datos).digest('base64url');
const usados = new Map(); // jti -> vence (un solo uso)

// Orígenes que pueden mostrar el módulo en un iframe (https://sistema.com, separados por coma).
function origenes() {
  return String(process.env.EMBEBIDO_ORIGENES || '').split(',').map(s => s.trim().replace(/\/+$/, ''))
    .filter(o => /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o) || /^http:\/\/localhost(:\d+)?$/i.test(o));
}

// ¿El Bearer es el token del sistema propio de este Cliente? Se comparan hashes (la base no lo devuelve).
async function autorizarSistema(clienteId, bearer) {
  if (!Number.isInteger(clienteId) || clienteId < 1 || !bearer) return null;
  const r = await ejecutarBot('dbo.usp_Portal_ClienteTokenHash', { clienteId: [sql.Int, clienteId] });
  const fila = r.recordset[0];
  if (!fila?.activo || !fila.tokenHash) return null;
  const a = Buffer.from(fila.tokenHash, 'hex');
  const b = crypto.createHash('sha256').update(String(bearer), 'utf8').digest();
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? { clienteId, razonSocial: fila.razonSocial } : null;
}

function crearToken({ clienteId, razonSocial, usuario, pantalla }) {
  const datos = Buffer.from(JSON.stringify({
    c: clienteId,
    r: String(razonSocial || '').slice(0, 100),
    u: String(usuario?.id ?? '').slice(0, 64),
    n: String(usuario?.nombre ?? '').trim().slice(0, 80),
    p: PANTALLAS[pantalla] ? pantalla : 'chats',
    v: Date.now() + VIGENCIA_MS,
    j: crypto.randomBytes(12).toString('base64url'),
  })).toString('base64url');
  return `${datos}.${firmar(datos)}`;
}

// Valida y gasta el token. null si es inválido, venció o ya se usó.
function consumir(token) {
  const [datos, firma] = String(token || '').split('.');
  if (!datos || !firma) return null;
  const esperada = Buffer.from(firmar(datos));
  const recibida = Buffer.from(firma);
  if (esperada.length !== recibida.length || !crypto.timingSafeEqual(esperada, recibida)) return null;
  let p;
  try { p = JSON.parse(Buffer.from(datos, 'base64url').toString('utf8')); } catch { return null; }
  const ahora = Date.now();
  for (const [j, vence] of usados) if (vence < ahora) usados.delete(j);
  if (!Number.isInteger(p.c) || !(p.v > ahora) || usados.has(p.j)) return null;
  usados.set(p.j, p.v);
  return p;
}

// Id negativo y estable por usuario externo (no choca con Usuarios.id): sirve para
// "visto" por usuario en los chats.
function idExterno(clienteId, u) {
  const h = crypto.createHash('sha256').update(`${clienteId}:${u}`).digest().readUInt32BE(0);
  return -1 - (h % 2000000000);
}

function sesionDe(p, razonSocial) {
  const nombre = p.n || 'Usuario';
  return {
    id: idExterno(p.c, p.u || nombre),
    clienteId: p.c,
    email: null,
    usuario: null,
    nombre: `${nombre} (${razonSocial || 'sistema propio'})`,
    rol: 'cliente',
    razonSocial,
    perfilId: null,
    perfilNombre: 'Módulo WhatsApp IA',
    permisos: { ...PERMISOS },
    embebido: true,
  };
}

// La sesión embebida no tiene fila en Usuarios: se mantiene mientras el Cliente siga activo.
const vigencia = new Map(); // clienteId -> { en, activo }
async function clienteActivo(clienteId) {
  const g = vigencia.get(clienteId);
  if (g && Date.now() - g.en < 30 * 1000) return g.activo;
  const r = await ejecutarBot('dbo.usp_Portal_ClienteTokenHash', { clienteId: [sql.Int, clienteId] });
  const activo = Boolean(r.recordset[0]?.activo && r.recordset[0]?.tokenHash);
  vigencia.set(clienteId, { en: Date.now(), activo });
  return activo;
}

module.exports = { autorizarSistema, crearToken, consumir, sesionDe, clienteActivo, origenes, PANTALLAS, MODULOS_NUCLEO };
