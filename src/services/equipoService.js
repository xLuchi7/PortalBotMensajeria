const { ejecutar, sql } = require('./db');
const permisos = require('./permisoService');

// Usuarios y perfiles de un Cliente (pantalla /usuarios del negocio). Los
// controles de quién puede tocar qué están en api.js (sección Equipo).

async function listarPerfiles(clienteId) {
  const r = await ejecutar('dbo.usp_Portal_PerfilesListar', { clienteId: [sql.Int, clienteId] });
  return r.recordset.map(p => ({
    id: p.id,
    nombre: p.nombre,
    descripcion: p.descripcion || '',
    permisos: permisos.desdeJson(p.id, p.permisos),
    usuarios: p.usuarios || 0,
    actualizadoEn: p.actualizadoEn,
    actualizadoPor: p.actualizadoPor,
  }));
}

// { usuarios, limite } (limite: tope de usuarios del Cliente; null sin el SQL del 2026-12-11).
async function listarUsuarios(clienteId) {
  const r = await ejecutar('dbo.usp_Portal_EquipoListar', { clienteId: [sql.Int, clienteId] });
  const usuarios = r.recordsets[0].map(u => ({
    id: u.id,
    email: u.email,
    usuario: u.usuario ?? null,
    nombre: u.nombre ?? null,
    fotoVersion: u.fotoVersion ? new Date(u.fotoVersion).getTime() : null,
    activo: Boolean(u.activo),
    pendiente: Boolean(u.pendiente),
    esDueno: Boolean(u.esDueno),
    perfilId: u.perfilId ?? null,
    perfilNombre: u.perfilNombre ?? null,
    permisos: permisos.desdeJson(u.perfilId ?? null, u.permisos),
    fechaAlta: u.fechaAlta,
  }));
  return { usuarios, limite: r.recordsets[1]?.[0]?.limiteUsuarios ?? null };
}

async function obtenerUsuario(clienteId, usuarioId) {
  const r = await ejecutar('dbo.usp_Portal_EquipoUsuario', { clienteId: [sql.Int, clienteId], usuarioId: [sql.Int, usuarioId] });
  const u = r.recordset[0];
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    usuario: u.usuario ?? null,
    nombre: u.nombre ?? null,
    activo: Boolean(u.activo),
    pendiente: Boolean(u.pendiente),
    razonSocial: u.razonSocial,
    perfilId: u.perfilId ?? null,
    permisos: permisos.desdeJson(u.perfilId ?? null, u.permisos),
  };
}

// Devuelve el id o null si el perfil no es de este Cliente. Nombre repetido: error 2627/2601.
async function guardarPerfil(clienteId, { id = null, nombre, descripcion, permisos: p }, por) {
  const r = await ejecutar('dbo.usp_Portal_PerfilGuardar', {
    clienteId: [sql.Int, clienteId],
    id: [sql.Int, id],
    nombre: [sql.NVarChar(60), nombre],
    descripcion: [sql.NVarChar(200), descripcion || null],
    permisos: [sql.NVarChar(sql.MAX), JSON.stringify(permisos.normalizar(p))],
    por: [sql.NVarChar(200), por ? String(por).slice(0, 200) : null],
  });
  return r.recordset[0]?.id ?? null;
}

// 'ok' | 'en_uso' | 'no_existe'
async function borrarPerfil(clienteId, id) {
  const r = await ejecutar('dbo.usp_Portal_PerfilBorrar', { clienteId: [sql.Int, clienteId], id: [sql.Int, id] });
  return r.recordset[0]?.resultado ?? 'no_existe';
}

// { resultado: 'ok' | 'perfil_invalido', id }. Email repetido: error 2627/2601.
async function invitar(clienteId, email, perfilId) {
  const r = await ejecutar('dbo.usp_Portal_EquipoInvitar', {
    clienteId: [sql.Int, clienteId],
    email: [sql.NVarChar(200), email],
    perfilId: [sql.Int, perfilId],
  });
  return r.recordset[0] ?? { resultado: 'perfil_invalido', id: null };
}

// Alta con tope de usuarios. Sin passwordHash entra con la invitación.
// { resultado: 'ok' | 'perfil_invalido' | 'limite' | 'usuario_repetido' | 'email_repetido', id }
async function alta(clienteId, { usuario, nombre, email, passwordHash = null, perfilId = null }) {
  const r = await ejecutar('dbo.usp_Portal_EquipoAlta', {
    clienteId: [sql.Int, clienteId],
    usuario: [sql.NVarChar(40), usuario],
    nombre: [sql.NVarChar(100), nombre || null],
    email: [sql.NVarChar(200), email],
    passwordHash: [sql.NVarChar(200), passwordHash],
    perfilId: [sql.Int, perfilId],
  });
  return r.recordset[0] ?? { resultado: 'perfil_invalido', id: null };
}

// 'ok' | 'no_existe' | 'usuario_repetido' | 'email_repetido'
async function actualizarDatos(clienteId, usuarioId, { usuario, nombre, email, passwordHash = null }) {
  const r = await ejecutar('dbo.usp_Portal_EquipoDatos', {
    clienteId: [sql.Int, clienteId],
    usuarioId: [sql.Int, usuarioId],
    usuario: [sql.NVarChar(40), usuario],
    nombre: [sql.NVarChar(100), nombre || null],
    email: [sql.NVarChar(200), email],
    passwordHash: [sql.NVarChar(200), passwordHash],
  });
  return r.recordset[0]?.resultado ?? 'no_existe';
}

async function foto(clienteId, usuarioId) {
  const r = await ejecutar('dbo.usp_Portal_EquipoFoto', { clienteId: [sql.Int, clienteId], usuarioId: [sql.Int, usuarioId] });
  return r.recordset[0] ?? null;
}

// 'ok' | 'no_existe' | 'perfil_invalido' | 'ultimo_total'
async function actualizarUsuario(clienteId, usuarioId, { perfilId, activo }) {
  const r = await ejecutar('dbo.usp_Portal_EquipoActualizar', {
    clienteId: [sql.Int, clienteId],
    usuarioId: [sql.Int, usuarioId],
    perfilId: [sql.Int, perfilId],
    activo: [sql.Bit, activo],
  });
  return r.recordset[0]?.resultado ?? 'no_existe';
}

// 'ok' | 'no_existe' | 'ultimo_total'
async function borrarUsuario(clienteId, usuarioId) {
  const r = await ejecutar('dbo.usp_Portal_EquipoBorrar', { clienteId: [sql.Int, clienteId], usuarioId: [sql.Int, usuarioId] });
  return r.recordset[0]?.resultado ?? 'no_existe';
}

module.exports = { listarPerfiles, listarUsuarios, obtenerUsuario, guardarPerfil, borrarPerfil, invitar, alta, actualizarDatos, foto, actualizarUsuario, borrarUsuario };
