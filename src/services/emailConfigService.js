const { ejecutarBot, sql } = require('./db');
const { cifrar, descifrar, hashCuenta } = require('./cryptoService');
const bot = require('./botService');

// Desde qué cuenta salen los mails del Cliente (carritos abandonados, envíos, etc.):
// - 'ryu' (por defecto): el Gmail de Ryu Hub (ryuhub.info@gmail.com, GMAIL_USER del bot),
//   con el nombre del negocio como remitente y "responder a" el email del negocio.
// - 'gmail': su propio Gmail, con una contraseña de aplicación de Google. La dirección y
//   la contraseña se guardan CIFRADAS (AES-256-GCM, cryptoService): no se pueden hashear
//   porque el bot las necesita para entrar a Gmail. La contraseña nunca vuelve al
//   navegador. El contador de envíos (EmailEnvios) va por cuentaHash (SHA-256).
// El que manda es el bot (emailService). Ver docs/FUNCIONES.md › Mail de cada Cliente.

class ErrorEmail extends Error {}

const ES_EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

// Las filas viejas tienen la dirección en claro (con '@'; lo cifrado no tiene).
function leerUsuario(v) {
  if (!v) return null;
  if (String(v).includes('@')) return v;
  try { return descifrar(v); } catch { return null; }
}

async function estado(clienteId) {
  const r = await ejecutarBot('dbo.usp_Portal_EmailConfigObtener', { clienteId: [sql.Int, clienteId] });
  const c = r.recordset[0];
  return {
    modo: c?.modo || 'ryu',
    usuario: c?.modo === 'gmail' ? leerUsuario(c.usuario) : null,
    nombreRemitente: c?.nombreRemitente || null,
    verificadoEn: c?.verificadoEn || null,
    ultimoError: c?.ultimoError || null,
    ultimoErrorEn: c?.ultimoErrorEn || null,
    enviadosHoy: c?.modo === 'gmail' ? c.enviadosHoy : null,
  };
}

const limpiarNombre = n => String(n || '').replace(/["\r\n<>]/g, '').trim().slice(0, 100) || null;

// La contraseña de aplicación de Google: 16 letras (la muestran en 4 grupos con espacios).
function normalizarPassword(p) {
  const limpia = String(p || '').replace(/\s+/g, '');
  return /^[a-zA-Z]{16}$/.test(limpia) ? limpia.toLowerCase() : null;
}

// Prueba la cuenta (el bot entra y se manda un mail a sí misma) y, si anda, la guarda.
async function conectarGmail(clienteId, { usuario, password, nombreRemitente }, { remitentePorDefecto }) {
  const email = String(usuario || '').trim().toLowerCase();
  if (!ES_EMAIL.test(email) || email.length > 200) throw new ErrorEmail('Revisá La Dirección De Gmail');
  const pass = normalizarPassword(password);
  if (!pass) throw new ErrorEmail('La Contraseña De Aplicación Son 16 Letras (Las Que Te Muestra Google)');
  const nombre = limpiarNombre(nombreRemitente);

  if (!bot.envioHabilitado()) throw new ErrorEmail('El Envío De Mails No Está Configurado Todavía');
  const prueba = await bot.probarEmail({ usuario: email, password: pass, remitente: nombre || remitentePorDefecto });
  if (!prueba.ok) {
    if (prueba.error === 'email_auth') throw new ErrorEmail('Gmail No Aceptó La Cuenta O La Contraseña: Revisá Que Sea Una Contraseña De Aplicación');
    if (prueba.error === 'email_invalido' || prueba.error === 'datos_invalidos') throw new ErrorEmail('Revisá La Dirección De Gmail');
    throw new ErrorEmail('No Pudimos Probar Tu Gmail: Probá De Nuevo En Un Rato');
  }

  await ejecutarBot('dbo.usp_Portal_EmailConfigGuardar', {
    clienteId: [sql.Int, clienteId],
    modo: [sql.NVarChar(10), 'gmail'],
    usuario: [sql.NVarChar(500), cifrar(email)],
    cuentaHash: [sql.NVarChar(64), hashCuenta(email)],
    passwordEnc: [sql.NVarChar(500), cifrar(pass)],
    nombreRemitente: [sql.NVarChar(100), nombre],
  });
  bot.olvidarEmail(clienteId).catch(() => {});
  return email;
}

// Vuelve al Gmail de Ryu (borra la cuenta propia) o cambia solo el nombre del remitente.
async function usarRyu(clienteId, { nombreRemitente }) {
  await ejecutarBot('dbo.usp_Portal_EmailConfigGuardar', {
    clienteId: [sql.Int, clienteId],
    modo: [sql.NVarChar(10), 'ryu'],
    usuario: [sql.NVarChar(500), null],
    cuentaHash: [sql.NVarChar(64), null],
    passwordEnc: [sql.NVarChar(500), null],
    nombreRemitente: [sql.NVarChar(100), limpiarNombre(nombreRemitente)],
  });
  bot.olvidarEmail(clienteId).catch(() => {});
}

module.exports = { ErrorEmail, estado, conectarGmail, usarRyu, normalizarPassword };
