// Usuarios y perfiles de cada Cliente + Claude (MCP/OAuth) en memoria: los
// procedures usp_Portal_Perfil*, usp_Portal_Equipo* y usp_Portal_Mcp*, con la
// misma lógica que el SQL (último acceso total, perfil de otro Cliente, etc.).
// Lo carga fake-server.js.
module.exports = function equipoStub({ spFalsos, usuarios, clientes }) {
  const perfiles = []; // { id, clienteId, nombre, descripcion, permisos (json), actualizadoEn, actualizadoPor }
  let perfilSeq = 0;
  const filas = arr => ({ recordset: arr, recordsets: [arr], rowsAffected: [arr.length] });
  const ahora = () => new Date();
  const dup = () => { const e = new Error('Cannot insert duplicate key row'); e.number = 2601; return e; };

  const perfilDe = u => (u.perfilId ? perfiles.find(p => p.id === u.perfilId && p.clienteId === u.clienteId) : null);
  const total = u => !u.perfilId;
  const duenoId = clienteId => usuarios.filter(u => u.clienteId === clienteId && u.rol === 'cliente').map(u => u.id).sort((a, b) => a - b)[0];

  // Lo que usa el stub de usuarioService para la sesión.
  const perfilDeUsuario = u => {
    const p = u.rol === 'admin' ? null : perfilDe(u);
    return { perfilId: p ? p.id : null, perfilNombre: p ? p.nombre : null, permisosJson: p ? p.permisos : null };
  };

  // Semilla: el Cliente 1 con un perfil Vendedor y un usuario con ese perfil.
  perfiles.push({ id: ++perfilSeq, clienteId: 1, nombre: 'Vendedor', descripcion: 'Atiende chats y ventas',
    permisos: JSON.stringify({ dashboard: 1, chats: 2, ventas: 2, articulos: 1, claude: 1 }), actualizadoEn: ahora(), actualizadoPor: 'cliente@test.com' });
  usuarios.push({ id: usuarios.length + 1, email: 'vendedor@test.com', password: 'vendedor123', rol: 'cliente', clienteId: 1, activo: true, perfilId: 1 });

  spFalsos['dbo.usp_Portal_PerfilesListar'] = ({ clienteId }) => filas(perfiles.filter(p => p.clienteId === clienteId)
    .map(p => ({ ...p, usuarios: usuarios.filter(u => u.perfilId === p.id).length }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre)));

  spFalsos['dbo.usp_Portal_PerfilGuardar'] = ({ clienteId, id, nombre, descripcion, permisos, por }) => {
    if (perfiles.some(p => p.clienteId === clienteId && p.nombre.toLowerCase() === nombre.toLowerCase() && p.id !== id)) throw dup();
    if (id == null) {
      const p = { id: ++perfilSeq, clienteId, nombre, descripcion, permisos, actualizadoEn: ahora(), actualizadoPor: por };
      perfiles.push(p);
      return filas([{ id: p.id }]);
    }
    const p = perfiles.find(x => x.id === id && x.clienteId === clienteId);
    if (!p) return filas([]);
    Object.assign(p, { nombre, descripcion, permisos, actualizadoEn: ahora(), actualizadoPor: por });
    return filas([{ id: p.id }]);
  };

  spFalsos['dbo.usp_Portal_PerfilBorrar'] = ({ clienteId, id }) => {
    const i = perfiles.findIndex(x => x.id === id && x.clienteId === clienteId);
    if (i < 0) return filas([{ resultado: 'no_existe' }]);
    if (usuarios.some(u => u.perfilId === id)) return filas([{ resultado: 'en_uso' }]);
    perfiles.splice(i, 1);
    return filas([{ resultado: 'ok' }]);
  };

  const filaEquipo = u => {
    const p = perfilDe(u);
    return { id: u.id, email: u.email, activo: u.activo, pendiente: !u.password, esDueno: u.id === duenoId(u.clienteId),
      perfilId: p ? p.id : null, perfilNombre: p ? p.nombre : null, permisos: p ? p.permisos : null, fechaAlta: u.fechaAlta || ahora(),
      razonSocial: clientes.find(c => c.id === u.clienteId)?.razonSocial };
  };
  spFalsos['dbo.usp_Portal_EquipoListar'] = ({ clienteId }) => filas(usuarios.filter(u => u.clienteId === clienteId && u.rol === 'cliente').map(filaEquipo));
  spFalsos['dbo.usp_Portal_EquipoUsuario'] = ({ clienteId, usuarioId }) => filas(usuarios.filter(u => u.id === usuarioId && u.clienteId === clienteId && u.rol === 'cliente').map(filaEquipo));

  spFalsos['dbo.usp_Portal_EquipoInvitar'] = ({ clienteId, email, perfilId }) => {
    if (perfilId != null && !perfiles.some(p => p.id === perfilId && p.clienteId === clienteId)) return filas([{ resultado: 'perfil_invalido', id: null }]);
    if (usuarios.some(u => u.email.toLowerCase() === email.toLowerCase())) { const e = new Error('Violation of UNIQUE KEY constraint'); e.number = 2627; throw e; }
    const id = Math.max(...usuarios.map(u => u.id)) + 1;
    usuarios.push({ id, email, password: null, rol: 'cliente', clienteId, activo: true, perfilId: perfilId ?? null, fechaAlta: ahora() });
    return filas([{ resultado: 'ok', id }]);
  };

  // Tiene que quedar al menos un usuario activo con acceso total.
  const quedaTotal = (clienteId, cambio) => usuarios
    .filter(u => u.clienteId === clienteId && u.rol === 'cliente' && !(cambio.borrar && u.id === cambio.id))
    .map(u => (u.id === cambio.id ? { ...u, ...cambio.datos } : u))
    .some(u => u.activo && total(u));

  spFalsos['dbo.usp_Portal_EquipoActualizar'] = ({ clienteId, usuarioId, perfilId, activo }) => {
    const u = usuarios.find(x => x.id === usuarioId && x.clienteId === clienteId && x.rol === 'cliente');
    if (!u) return filas([{ resultado: 'no_existe' }]);
    if (perfilId != null && !perfiles.some(p => p.id === perfilId && p.clienteId === clienteId)) return filas([{ resultado: 'perfil_invalido' }]);
    if (!quedaTotal(clienteId, { id: u.id, datos: { perfilId: perfilId ?? null, activo } })) return filas([{ resultado: 'ultimo_total' }]);
    Object.assign(u, { perfilId: perfilId ?? null, activo });
    return filas([{ resultado: 'ok' }]);
  };

  spFalsos['dbo.usp_Portal_EquipoBorrar'] = ({ clienteId, usuarioId }) => {
    const i = usuarios.findIndex(x => x.id === usuarioId && x.clienteId === clienteId && x.rol === 'cliente');
    if (i < 0) return filas([{ resultado: 'no_existe' }]);
    if (!quedaTotal(clienteId, { id: usuarioId, borrar: true })) return filas([{ resultado: 'ultimo_total' }]);
    usuarios.splice(i, 1);
    conexiones.filter(c => c.usuarioId === usuarioId).forEach(c => { c.revocadaEn = ahora(); });
    return filas([{ resultado: 'ok' }]);
  };

  // ── Claude (MCP) ──
  const apps = [];
  const codigos = [];
  const conexiones = [];
  let conexionSeq = 0;
  const vigente = c => !c.revocadaEn && c.refreshExpira > Date.now();

  spFalsos['dbo.usp_Portal_McpAppRegistrar'] = p => { apps.push({ ...p, fechaAlta: ahora() }); return filas([]); };
  spFalsos['dbo.usp_Portal_McpAppObtener'] = ({ clientId }) => filas(apps.filter(a => a.clientId === clientId));
  spFalsos['dbo.usp_Portal_McpCodigoCrear'] = p => { codigos.push({ ...p, expira: Date.now() + 600e3, usadoEn: null }); return filas([]); };
  spFalsos['dbo.usp_Portal_McpCodigoConsumir'] = ({ codigoHash }) => {
    const c = codigos.find(x => x.codigoHash === codigoHash && !x.usadoEn && x.expira > Date.now());
    if (!c) return filas([]);
    c.usadoEn = ahora();
    return filas([c]);
  };
  spFalsos['dbo.usp_Portal_McpConexionCrear'] = p => {
    conexiones.push({ id: ++conexionSeq, clienteId: p.clienteId, usuarioId: p.usuarioId, clientId: p.clientId, nombreApp: p.nombreApp,
      accessHash: p.accessHash, accessExpira: Date.now() + p.accessMinutos * 60e3, refreshHash: p.refreshHash,
      refreshExpira: Date.now() + p.refreshDias * 864e5, passwordMarca: p.passwordMarca, fechaAlta: ahora(), ultimoUso: null, revocadaEn: null });
    return filas([]);
  };
  spFalsos['dbo.usp_Portal_McpConexionRenovar'] = p => {
    const c = conexiones.find(x => x.refreshHash === p.refreshHash && x.clientId === p.clientId && vigente(x));
    if (!c) return filas([]);
    const accessHashViejo = c.accessHash;
    Object.assign(c, { accessHash: p.accessHash, accessExpira: Date.now() + p.accessMinutos * 60e3, refreshHash: p.nuevoRefreshHash, refreshExpira: Date.now() + p.refreshDias * 864e5 });
    return filas([{ id: c.id, clienteId: c.clienteId, usuarioId: c.usuarioId, passwordMarca: c.passwordMarca, accessHashViejo }]);
  };
  spFalsos['dbo.usp_Portal_McpTokenValidar'] = ({ accessHash }) => {
    const c = conexiones.find(x => x.accessHash === accessHash && !x.revocadaEn && x.accessExpira > Date.now());
    const u = c && usuarios.find(x => x.id === c.usuarioId);
    const cli = c && clientes.find(x => x.id === c.clienteId);
    if (!u || !cli) return filas([]);
    c.ultimoUso = ahora();
    const p = perfilDe(u);
    return filas([{ conexionId: c.id, clienteId: c.clienteId, usuarioId: u.id, passwordMarca: c.passwordMarca, email: u.email, rol: u.rol,
      activo: u.activo, usuarioClienteId: u.clienteId, passwordCambiadaEn: u.passwordCambiadaEn ?? null, razonSocial: cli.razonSocial,
      clienteActivo: cli.activo, perfilId: p ? p.id : null, perfilNombre: p ? p.nombre : null, permisos: p ? p.permisos : null }]);
  };
  spFalsos['dbo.usp_Portal_McpConexionesListar'] = ({ clienteId, usuarioId }) => filas(conexiones
    .filter(c => c.clienteId === clienteId && vigente(c) && (usuarioId == null || c.usuarioId === usuarioId))
    .map(c => ({ id: c.id, usuarioId: c.usuarioId, email: usuarios.find(u => u.id === c.usuarioId)?.email, nombreApp: c.nombreApp, fechaAlta: c.fechaAlta, ultimoUso: c.ultimoUso })));
  spFalsos['dbo.usp_Portal_McpConexionRevocar'] = ({ clienteId, id, usuarioId }) => {
    const c = conexiones.find(x => x.id === id && x.clienteId === clienteId && !x.revocadaEn && (usuarioId == null || x.usuarioId === usuarioId));
    if (!c) return filas([]);
    c.revocadaEn = ahora();
    return filas([{ accessHash: c.accessHash }]);
  };
  spFalsos['dbo.usp_Portal_McpTokenRevocar'] = ({ tokenHash }) => filas(conexiones
    .filter(c => !c.revocadaEn && (c.accessHash === tokenHash || c.refreshHash === tokenHash))
    .map(c => { c.revocadaEn = ahora(); return { accessHash: c.accessHash }; }));

  return { perfilDeUsuario, perfiles, conexiones };
};
