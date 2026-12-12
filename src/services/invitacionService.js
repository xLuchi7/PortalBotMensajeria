const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { ejecutar, sql } = require('./db');
const bot = require('./botService');
const { poweredByHtml, poweredByTexto } = require('./marcaEmail');
const { COSTO_BCRYPT, marcaPassword } = require('./usuarioService');

// Links de un solo uso para que el dueño de un negocio active su cuenta
// (invitación del admin) o elija una contraseña nueva ("olvidé mi contraseña").
// En la base se guarda el SHA-256 del token, nunca el token: con una copia de la
// tabla no se puede usar ningún link. Ver docs/FUNCIONES.md › Alta y onboarding.
const MINUTOS = { activar: 7 * 24 * 60, reset: 60 };

const hashDe = token => crypto.createHash('sha256').update(String(token)).digest('hex');
const tokenValido = token => typeof token === 'string' && /^[A-Za-z0-9_-]{40,60}$/.test(token);

const rutaDe = (tipo, token) => (tipo === 'reset' ? `/recuperar/${token}` : `/activar/${token}`);

// Crea el link (invalida los anteriores del mismo usuario) y devuelve el token.
async function crear(usuarioId, tipo, creadaPor = null) {
  const token = crypto.randomBytes(32).toString('base64url');
  await ejecutar('dbo.usp_Portal_InvitacionCrear', {
    usuarioId: [sql.Int, usuarioId],
    tokenHash: [sql.Char(64), hashDe(token)],
    tipo: [sql.NVarChar(10), tipo],
    minutos: [sql.Int, MINUTOS[tipo]],
    creadaPor: [sql.NVarChar(200), creadaPor ? String(creadaPor).slice(0, 200) : null],
  });
  return token;
}

// { tipo, email, razonSocial } o null si el link venció, ya se usó o no existe.
async function leer(token) {
  if (!tokenValido(token)) return null;
  const r = await ejecutar('dbo.usp_Portal_InvitacionLeer', { tokenHash: [sql.Char(64), hashDe(token)] });
  return r.recordset[0] ?? null;
}

// Usa el link y guarda la contraseña. Devuelve el usuario con el mismo formato
// que usuarioService.autenticar (para iniciar la sesión) más `tipo`, o null.
async function consumir(token, password) {
  if (!tokenValido(token)) return null;
  const passwordHash = await bcrypt.hash(password, COSTO_BCRYPT);
  const r = await ejecutar('dbo.usp_Portal_InvitacionConsumir', {
    tokenHash: [sql.Char(64), hashDe(token)],
    passwordHash: [sql.NVarChar(200), passwordHash],
  });
  const u = r.recordset[0];
  if (!u) return null;
  return {
    id: u.id,
    clienteId: u.clienteId,
    email: u.email,
    rol: u.rol,
    razonSocial: u.razonSocial,
    passwordCambiadaEn: marcaPassword(u.passwordCambiadaEn),
    tipo: u.tipo,
  };
}

// ── Mail ────────────────────────────────────────────────────────────────────

const escapar = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function armarEmail({ tipo, razonSocial, link }) {
  const reset = tipo === 'reset';
  const asunto = reset ? 'Elegí una contraseña nueva para Ryu Hub' : `Activá tu cuenta de Ryu Hub${razonSocial ? ` · ${razonSocial}` : ''}`;
  const titulo = reset ? 'Elegí una contraseña nueva' : '¡Bienvenido a Ryu Hub!';
  const cuerpo = reset
    ? 'Pediste cambiar la contraseña de tu cuenta. Tocá el botón para elegir una nueva. El link vence en 1 hora y sirve una sola vez.'
    : `Ya creamos la cuenta${razonSocial ? ` de <strong>${escapar(razonSocial)}</strong>` : ''}. Tocá el botón para elegir tu contraseña y conectar tu WhatsApp, tu tienda y tu mail en pocos minutos. El link vence en 7 días.`;
  const boton = reset ? 'Elegir contraseña' : 'Activar mi cuenta';
  const pie = reset
    ? 'Si no lo pediste vos, ignorá este mail: tu contraseña no cambia.'
    : 'Si no esperabas este mail, ignoralo.';

  const html = `<!DOCTYPE html>
<html lang="es"><body style="margin:0;padding:0;background:#f5f6fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#11142a">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f6fa;padding:32px 12px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;border:1px solid #e7e9f0">
        <tr><td style="padding:28px 32px 8px;font-size:20px;font-weight:700;letter-spacing:-0.01em">Ryu <span style="color:#5b4cf0">Hub</span></td></tr>
        <tr><td style="padding:8px 32px 0;font-size:22px;font-weight:700">${titulo}</td></tr>
        <tr><td style="padding:12px 32px 0;font-size:15px;line-height:1.55;color:#40445c">${cuerpo}</td></tr>
        <tr><td style="padding:24px 32px">
          <a href="${escapar(link)}" style="display:inline-block;background:#5b4cf0;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:10px">${boton}</a>
        </td></tr>
        <tr><td style="padding:0 32px 8px;font-size:12px;line-height:1.5;color:#6b7088">Si el botón no funciona, copiá este link en el navegador:<br><a href="${escapar(link)}" style="color:#5b4cf0;word-break:break-all">${escapar(link)}</a></td></tr>
        <tr><td style="padding:16px 32px 28px;font-size:12px;color:#9a9eb3">${pie}</td></tr>
      </table>
      ${poweredByHtml()}
    </td></tr>
  </table>
</body></html>`;
  const texto = `${titulo}\n\n${cuerpo.replace(/<[^>]+>/g, '')}\n\n${boton}: ${link}\n\n${pie}\n\n${poweredByTexto}`;
  return { asunto, html, texto };
}

// Crea el link y lo manda por mail (sale de la cuenta de Ryu, no de la del
// negocio). Devuelve { link, enviado, tipo, email }: el admin ve el link aunque
// el mail falle, para mandarlo por otro lado.
async function invitar({ usuario, tipo, baseUrl, creadaPor }) {
  const token = await crear(usuario.id, tipo, creadaPor);
  const link = `${baseUrl}${rutaDe(tipo, token)}`;
  const m = armarEmail({ tipo, razonSocial: usuario.razonSocial, link });
  const r = await bot.enviarEmail({ clienteId: null, para: usuario.email, asunto: m.asunto, html: m.html, texto: m.texto, remitente: 'Ryu Hub' });
  if (!r.ok) console.warn(`[invitacion] No se pudo mandar el mail a ${usuario.email}: ${r.error}${r.detalle ? ` (${r.detalle})` : ''}`);
  return { link, enviado: r.ok, tipo, email: usuario.email };
}

// Usuario "dueño" del Cliente (lo crea si no tiene ninguno y hay email cargado).
async function duenoDe(clienteId) {
  const r = await ejecutar('dbo.usp_Portal_ClienteDuenoAsegurar', { clienteId: [sql.Int, clienteId] });
  return r.recordset[0] ?? null;
}

async function usuarioParaRecuperar(email) {
  const r = await ejecutar('dbo.usp_Portal_UsuarioParaRecuperar', { email: [sql.NVarChar(200), email] });
  return r.recordset[0] ?? null;
}

module.exports = { crear, leer, consumir, invitar, duenoDe, usuarioParaRecuperar, tokenValido };
