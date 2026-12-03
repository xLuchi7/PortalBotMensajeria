const { ejecutar, sql } = require('./db');

// Foto de cada usuario (Perfil) y logo de cada Cliente (Configuración). Se guardan
// en la base (UsuarioFotos / ClienteLogos): Railway no tiene disco que dure. El
// frontend ya las achica a 256 px antes de subirlas; acá solo se aceptan PNG,
// JPEG o WebP reconocidos por sus primeros bytes (no por lo que diga el navegador).

const MAX_BYTES = 512 * 1024;

function tipoDe(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function sinProcedure(err) {
  return /Could not find stored procedure/i.test(err?.message || '');
}

// La versión es la fecha de la última carga: va en la URL (?v=) para que el
// navegador guarde la imagen y la vuelva a pedir solo cuando cambia.
async function versiones({ usuarioId = null, clienteId = null }) {
  try {
    const r = await ejecutar('dbo.usp_Portal_ImagenesVersion', {
      usuarioId: [sql.Int, usuarioId],
      clienteId: [sql.Int, clienteId],
    });
    const f = r.recordset[0] || {};
    return { fotoVersion: f.fotoVersion || null, logoVersion: f.logoVersion || null };
  } catch (err) {
    // Sin el SQL nuevo, el portal anda igual (con las iniciales).
    if (sinProcedure(err)) return { fotoVersion: null, logoVersion: null };
    throw err;
  }
}

async function guardar(proc, clave, id, buf) {
  const r = await ejecutar(proc, {
    [clave]: [sql.Int, id],
    imagen: [sql.VarBinary(sql.MAX), buf ?? null],
    tipo: [sql.VarChar(30), buf ? tipoDe(buf) : null],
  });
  return r.recordset?.[0]?.version || null;
}

async function obtener(proc, clave, id) {
  const r = await ejecutar(proc, { [clave]: [sql.Int, id] });
  return r.recordset[0] || null;
}

module.exports = {
  MAX_BYTES,
  tipoDe,
  sinProcedure,
  versiones,
  guardarFoto: (usuarioId, buf) => guardar('dbo.usp_Portal_UsuarioFotoGuardar', 'usuarioId', usuarioId, buf),
  obtenerFoto: usuarioId => obtener('dbo.usp_Portal_UsuarioFotoObtener', 'usuarioId', usuarioId),
  guardarLogo: (clienteId, buf) => guardar('dbo.usp_Portal_ClienteLogoGuardar', 'clienteId', clienteId, buf),
  obtenerLogo: clienteId => obtener('dbo.usp_Portal_ClienteLogoObtener', 'clienteId', clienteId),
};
