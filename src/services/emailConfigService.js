const { ejecutar, sql } = require('./db');
const { cifrar } = require('./cryptoService');
const bot = require('./botService');

// Desde qué cuenta salen los mails del Cliente (carritos abandonados, etc.):
// - 'ryu' (por defecto): el Gmail de la plataforma, con el nombre del negocio como
//   remitente y "responder a" el email del negocio.
// - 'gmail': su propio Gmail, con una contraseña de aplicación de Google. Se guarda
//   CIFRADA (AES-256-GCM, cryptoService): no se puede hashear porque el bot la
//   necesita para entrar a Gmail. Nunca vuelve al navegador.
// El que manda es el bot (emailService). Ver docs/FUNCIONES.md › Mail de cada Cliente.

class ErrorEmail extends Error {}

const ES_EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

async function estado(clienteId) {
  const r = await ejecutar('dbo.usp_Portal_EmailConfigObtener', { clienteId: [sql.Int, clienteId] });
  const c = r.recordset[0];
  return {
    modo: c?.modo || 'ryu',
    usuario: c?.modo === 'gmail' ? c.usuario : null,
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

  await ejecutar('dbo.usp_Portal_EmailConfigGuardar', {
    clienteId: [sql.Int, clienteId],
    modo: [sql.NVarChar(10), 'gmail'],
    usuario: [sql.NVarChar(200), email],
    passwordEnc: [sql.NVarChar(500), cifrar(pass)],
    nombreRemitente: [sql.NVarChar(100), nombre],
  });
  bot.olvidarEmail(clienteId).catch(() => {});
  return email;
}

// Vuelve al Gmail de Ryu (borra la cuenta propia) o cambia solo el nombre del remitente.
async function usarRyu(clienteId, { nombreRemitente }) {
  await ejecutar('dbo.usp_Portal_EmailConfigGuardar', {
    clienteId: [sql.Int, clienteId],
    modo: [sql.NVarChar(10), 'ryu'],
    usuario: [sql.NVarChar(200), null],
    passwordEnc: [sql.NVarChar(500), null],
    nombreRemitente: [sql.NVarChar(100), limpiarNombre(nombreRemitente)],
  });
  bot.olvidarEmail(clienteId).catch(() => {});
}

module.exports = { ErrorEmail, estado, conectarGmail, usarRyu, normalizarPassword };
