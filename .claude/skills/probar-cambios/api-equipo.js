// API: usuarios y perfiles, permisos por perfil y Claude (OAuth + MCP).
const crypto = require('crypto');
const B = 'http://localhost:3197';
let fallas = 0;
const ok = (cond, msg, extra) => { console.log(cond ? 'OK  ' : 'FAIL', msg, cond ? '' : JSON.stringify(extra ?? '')); if (!cond) fallas++; };

function sesion() {
  let cookie = '';
  return async (ruta, { method = 'GET', body } = {}) => {
    const r = await fetch(B + '/api' + ruta, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'portal', cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    let data = null; try { data = await r.json(); } catch {}
    return { status: r.status, data };
  };
}
const login = async (email, password) => { const s = sesion(); const r = await s('/login', { method: 'POST', body: { email, password } }); ok(r.status === 200, `login ${email}`, r); return s; };

(async () => {
  const dueno = await login('cliente@test.com', 'cliente');
  let r = await dueno('/sesion');
  ok(r.data?.usuario?.permisos === null || r.data?.permisos === null || r.data?.usuario?.permisos === undefined, 'dueño con acceso total', r.data);

  r = await dueno('/clientes/1/equipo');
  ok(r.status === 200 && r.data.yo.total && r.data.usuarios.length >= 2 && r.data.perfiles.length === 1, 'equipo del dueño', r);
  const vendedorPerfil = r.data.perfiles[0];
  ok(vendedorPerfil.asignable && vendedorPerfil.editable, 'perfil asignable/editable por el dueño', vendedorPerfil);
  const yoFila = r.data.usuarios.find(u => u.email === 'cliente@test.com');
  ok(yoFila && !yoFila.editable, 'no puede editarse a sí mismo', yoFila);

  // Perfil nuevo
  r = await dueno('/clientes/1/equipo/perfiles', { method: 'POST', body: { nombre: 'Asistente', descripcion: 'Solo chats', permisos: { chats: 2, reclamos: 1 } } });
  ok(r.status === 200 && r.data.ok, 'crear perfil Asistente', r);
  r = await dueno('/clientes/1/equipo/perfiles', { method: 'POST', body: { nombre: 'asistente', permisos: { chats: 1 } } });
  ok(r.status === 409, 'nombre repetido → 409', r);
  r = await dueno('/clientes/1/equipo/perfiles', { method: 'POST', body: { nombre: 'Vacío', permisos: {} } });
  ok(r.status === 400, 'perfil sin secciones → 400', r);
  r = await dueno('/clientes/1/equipo/perfiles', { method: 'POST', body: { nombre: 'Acceso total', permisos: { chats: 1 } } });
  ok(r.status === 400, 'nombre reservado → 400', r);
  r = await dueno('/clientes/1/equipo');
  const asistente = r.data.perfiles.find(p => p.nombre === 'Asistente');
  ok(asistente && asistente.permisos.chats === 2 && asistente.permisos.ventas === 0, 'perfil guardado normalizado', asistente);

  // Invitar
  r = await dueno('/clientes/1/equipo/usuarios', { method: 'POST', body: { email: 'asis@test.com', perfilId: asistente.id } });
  ok(r.status === 200 && r.data.invitacion?.link, 'invitar asistente', r);
  r = await dueno('/clientes/1/equipo/usuarios', { method: 'POST', body: { email: 'asis@test.com', perfilId: asistente.id } });
  ok(r.status === 409, 'email repetido → 409', r);
  r = await dueno('/clientes/1/equipo/usuarios', { method: 'POST', body: { email: 'otro@test.com', perfilId: 9999 } });
  ok(r.status >= 400, 'perfil inexistente → error', r);

  // Vendedor: permisos
  const vend = await login('vendedor@test.com', 'vendedor123');
  r = await vend('/sesion');
  const sv = r.data?.usuario || r.data;
  ok(sv?.permisos?.chats === 2 && sv?.permisos?.integraciones === 0 && sv.perfilNombre === 'Vendedor', 'sesión del vendedor con permisos', r.data);
  r = await vend('/clientes/1/chats'); ok(r.status === 200, 'vendedor ve chats', r.status);
  r = await vend('/clientes/1/equipo'); ok(r.status === 403 && r.data?.sinPermiso, 'vendedor sin Usuarios → 403', r);
  r = await vend('/clientes/1/integraciones'); ok(r.status === 403, 'vendedor sin Integraciones → 403', r.status);
  r = await vend('/clientes/1/escalamientos'); ok(r.status === 403, 'vendedor sin Reclamos → 403', r.status);
  r = await vend('/clientes/1/articulos'); ok(r.status === 200, 'vendedor ve artículos', r.status);
  r = await vend('/clientes/2/chats'); ok(r.status === 403 || r.status === 404, 'vendedor no entra a otro Cliente', r.status);
  r = await vend('/clientes/1/claude'); ok(r.status === 200 && r.data.nivel === 1 && !r.data.todas, 'vendedor ve tarjeta Claude (consultar)', r.data);

  // Cambiar perfil del vendedor en vivo → la sesión se actualiza
  r = await dueno(`/clientes/1/equipo/perfiles/${vendedorPerfil.id}`, { method: 'PUT', body: { nombre: 'Vendedor', descripcion: '', permisos: { chats: 1, ventas: 2, claude: 2 } } });
  ok(r.status === 200, 'editar perfil Vendedor', r);
  r = await vend('/clientes/1/chats/59898970017/enviar', { method: 'POST', body: { texto: 'hola' } });
  ok(r.status === 403, 'vendedor (chats: ver) no puede responder', r.status);

  // Último acceso total
  r = await dueno('/clientes/1/equipo');
  const vendFila = r.data.usuarios.find(u => u.email === 'vendedor@test.com');
  r = await dueno(`/clientes/1/equipo/usuarios/${yoFila.id}`, { method: 'PUT', body: { perfilId: asistente.id, activo: true } });
  ok(r.status === 403 || r.status === 400, 'no puede cambiarse su propio perfil', r);
  r = await dueno(`/clientes/1/equipo/usuarios/${vendFila.id}`, { method: 'PUT', body: { perfilId: asistente.id, activo: true } });
  ok(r.status === 200, 'cambiar perfil del vendedor a Asistente', r);
  r = await dueno(`/clientes/1/equipo/perfiles/${asistente.id}`, { method: 'DELETE' });
  ok(r.status === 409 || r.status === 400, 'no borra perfil en uso', r);
  r = await dueno(`/clientes/1/equipo/usuarios/${vendFila.id}`, { method: 'PUT', body: { perfilId: vendedorPerfil.id, activo: true } });
  ok(r.status === 200, 'volver a Vendedor', r);

  // Escalada: el vendedor no puede tocar equipo; un perfil con usuarios:2 pero sin chats no puede dar chats
  r = await dueno('/clientes/1/equipo/perfiles', { method: 'POST', body: { nombre: 'Encargado', permisos: { usuarios: 2, dashboard: 1 } } });
  r = await dueno('/clientes/1/equipo');
  const encargado = r.data.perfiles.find(p => p.nombre === 'Encargado');
  r = await dueno('/clientes/1/equipo/usuarios', { method: 'POST', body: { email: 'enc@test.com', perfilId: encargado.id } });
  const linkEnc = r.data?.invitacion?.link;
  const token = linkEnc?.split('/activar/')[1];
  const anon = sesion();
  r = await anon(`/publico/invitacion/${token}`, { method: 'POST', body: { password: 'encargado-123', password2: 'encargado-123' } });
  ok(r.status === 200, 'encargado activa cuenta', r);
  const enc = await login('enc@test.com', 'encargado-123');
  r = await enc('/clientes/1/equipo');
  ok(r.status === 200 && !r.data.yo.total, 'encargado ve equipo', r.status);
  const perfVend = r.data.perfiles.find(p => p.nombre === 'Vendedor');
  ok(perfVend && !perfVend.asignable && !perfVend.editable, 'encargado no puede asignar ni editar Vendedor (más permisos)', perfVend);
  r = await enc('/clientes/1/equipo/perfiles', { method: 'POST', body: { nombre: 'Trucho', permisos: { chats: 2 } } });
  ok(r.status === 403 || r.status === 400, 'encargado no crea perfil con más permisos', r);
  r = await enc(`/clientes/1/equipo/usuarios/${vendFila.id}`, { method: 'DELETE' });
  ok(r.status === 403 || r.status === 400, 'encargado no borra a quien tiene más', r);
  r = await enc('/clientes/1/equipo/perfiles', { method: 'POST', body: { nombre: 'Mini', permisos: { dashboard: 1 } } });
  ok(r.status === 200, 'encargado crea perfil menor', r);

  // ── Claude: OAuth + MCP ──
  r = await fetch(B + '/.well-known/oauth-protected-resource/mcp'); let j = await r.json();
  ok(r.status === 200 && j.resource?.endsWith('/mcp') && j.authorization_servers?.length, 'protected resource metadata', j);
  r = await fetch(B + '/.well-known/oauth-authorization-server'); j = await r.json();
  ok(j.code_challenge_methods_supported?.includes('S256') && j.registration_endpoint, 'AS metadata', j);
  r = await fetch(B + '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"initialize"}' });
  ok(r.status === 401 && /resource_metadata=/.test(r.headers.get('www-authenticate') || ''), 'MCP sin token → 401 + WWW-Authenticate', r.headers.get('www-authenticate'));

  const redirect = 'https://claude.ai/api/mcp/auth_callback';
  r = await fetch(B + '/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [redirect], token_endpoint_auth_method: 'none' }) });
  const app = await r.json();
  ok(r.status === 201 && app.client_id, 'registro dinámico', app);
  r = await fetch(B + '/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['http://evil.com/cb'] }) });
  ok(r.status === 400, 'redirect http no local → 400', r.status);

  const verifier = crypto.randomBytes(40).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const q = new URLSearchParams({ client_id: app.client_id, redirect_uri: redirect, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz', resource: B + '/mcp' });
  r = await fetch(B + '/oauth/authorize?' + q, { redirect: 'manual' });
  ok(r.status === 302 && r.headers.get('location').startsWith('/autorizar?'), 'authorize → /autorizar', r.headers.get('location'));

  // El vendedor (claude: 2 ahora) autoriza
  r = await vend('/oauth/solicitud?' + q);
  ok(r.status === 200 && r.data.permitido !== false && r.data.nivel === 2, 'solicitud para el vendedor', r.data);
  r = await vend('/oauth/autorizar', { method: 'POST', body: { ...Object.fromEntries(q), permitir: true } });
  ok(r.status === 200 && r.data.redirect?.startsWith(redirect), 'autorizar → redirect con code', r.data);
  const vuelta = new URL(r.data.redirect);
  ok(vuelta.searchParams.get('state') === 'xyz', 'state vuelve', vuelta.search);
  const code = vuelta.searchParams.get('code');

  const tok = async body => { const x = await fetch(B + '/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) }); return { status: x.status, data: await x.json() }; };
  r = await tok({ grant_type: 'authorization_code', code, client_id: app.client_id, redirect_uri: redirect, code_verifier: 'x'.repeat(50) });
  ok(r.status === 400 && r.data.error === 'invalid_grant', 'PKCE incorrecto → invalid_grant', r);
  // El código ya se consumió (de un solo uso): pedir otro
  r = await vend('/oauth/autorizar', { method: 'POST', body: { ...Object.fromEntries(q), permitir: true } });
  const code2 = new URL(r.data.redirect).searchParams.get('code');
  r = await tok({ grant_type: 'authorization_code', code: code2, client_id: app.client_id, redirect_uri: redirect, code_verifier: verifier });
  ok(r.status === 200 && r.data.access_token?.startsWith('ryu_at_') && r.data.refresh_token, 'canje del código', r);
  let { access_token: at, refresh_token: rt } = r.data;
  r = await tok({ grant_type: 'authorization_code', code: code2, client_id: app.client_id, redirect_uri: redirect, code_verifier: verifier });
  ok(r.status === 400, 'código reusado → 400', r.status);

  let rpcId = 0;
  const mcp = async (method, params, token = at) => {
    const x = await fetch(B + '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + token }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }) });
    let d = null; try { d = await x.json(); } catch {}
    return { status: x.status, data: d };
  };
  r = await mcp('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  ok(r.status === 200 && r.data.result?.serverInfo && r.data.result.capabilities?.tools, 'initialize', r.data);
  r = await mcp('tools/list', {});
  const nombres = (r.data.result?.tools || []).map(t => t.name);
  console.log('     herramientas vendedor:', nombres.join(', '));
  ok(nombres.includes('listar_chats') && nombres.includes('reporte_ventas') && !nombres.includes('listar_reclamos') && !nombres.includes('responder_chat'), 'tools según perfil (chats ver, ventas editar, sin reclamos)', nombres);
  r = await mcp('tools/call', { name: 'mi_acceso', arguments: {} });
  ok(r.data.result && !r.data.result.isError, 'mi_acceso', r.data);
  console.log('     mi_acceso:', r.data.result?.content?.[0]?.text?.slice(0, 200));
  r = await mcp('tools/call', { name: 'listar_chats', arguments: {} });
  ok(r.data.result && !r.data.result.isError, 'listar_chats', r.data);
  r = await mcp('tools/call', { name: 'ver_chat', arguments: { userId: '59898970017' } });
  ok(r.data.result && !r.data.result.isError, 'ver_chat', JSON.stringify(r.data).slice(0, 300));
  r = await mcp('tools/call', { name: 'listar_reclamos', arguments: {} });
  ok(r.data.error || r.data.result?.isError, 'herramienta sin permiso → error', r.data);
  r = await mcp('tools/call', { name: 'reporte_ventas', arguments: { dias: 30 } });
  ok(r.data.result && !r.data.result.isError, 'reporte_ventas', JSON.stringify(r.data).slice(0, 300));
  r = await mcp('tools/call', { name: 'buscar_articulos', arguments: {} });
  ok(r.data.error || r.data.result?.isError, 'artículos sacados del perfil → no disponible', r.data);

  // Le damos chats: editar → aparece responder_chat (tras el cache de 30 s se ve; olvidarCache se llama al cambiar permisos?)
  r = await dueno(`/clientes/1/equipo/perfiles/${vendedorPerfil.id}`, { method: 'PUT', body: { nombre: 'Vendedor', descripcion: '', permisos: { chats: 2, ventas: 2, claude: 2 } } });
  r = await mcp('tools/list', {});
  const n2 = (r.data.result?.tools || []).map(t => t.name);
  ok(n2.includes('responder_chat'), 'cambio de perfil se refleja en Claude al instante', n2);
  r = await mcp('tools/call', { name: 'responder_chat', arguments: { userId: '59898970017', texto: 'Hola, te escribo desde Claude' } });
  ok(r.data.result && !r.data.result.isError, 'responder_chat', JSON.stringify(r.data).slice(0, 300));
  r = await vend('/clientes/1/chats/59898970017');
  const ult = r.data?.chat?.mensajes?.at(-1);
  ok(ult?.content?.includes('desde Claude') && /\(Claude\)/.test(ult?.enviadoPor || ''), 'mensaje en el chat con autor (Claude)', ult);

  // Refresh con rotación
  r = await tok({ grant_type: 'refresh_token', refresh_token: rt, client_id: app.client_id });
  ok(r.status === 200 && r.data.access_token !== at, 'refresh rota tokens', r);
  const atViejo = at; at = r.data.access_token; const rtViejo = rt; rt = r.data.refresh_token;
  r = await mcp('tools/list', {}, atViejo); ok(r.status === 401, 'access viejo ya no sirve', r.status);
  r = await tok({ grant_type: 'refresh_token', refresh_token: rtViejo, client_id: app.client_id });
  ok(r.status === 400, 'refresh viejo no sirve', r.status);
  r = await mcp('ping', {}); ok(r.status === 200, 'access nuevo anda', r);

  // Conexiones en la tarjeta
  r = await vend('/clientes/1/claude');
  ok(r.data.conexiones?.length === 1 && r.data.conexiones[0].mia, 'vendedor ve su conexión', r.data);
  r = await dueno('/clientes/1/claude');
  ok(r.data.todas && r.data.conexiones?.length === 1 && !r.data.conexiones[0].mia, 'dueño ve las conexiones de todos', r.data);

  // Sacarle Claude al perfil → se corta al instante
  r = await dueno(`/clientes/1/equipo/perfiles/${vendedorPerfil.id}`, { method: 'PUT', body: { nombre: 'Vendedor', descripcion: '', permisos: { chats: 2, ventas: 2, claude: 0 } } });
  r = await mcp('tools/list', {}); ok(r.status === 401, 'sin Claude en el perfil → 401', r.status);
  r = await dueno(`/clientes/1/equipo/perfiles/${vendedorPerfil.id}`, { method: 'PUT', body: { nombre: 'Vendedor', descripcion: '', permisos: { chats: 2, ventas: 2, claude: 1 } } });
  r = await mcp('tools/list', {}); ok(r.status === 200, 'vuelve Claude → anda', r.status);
  const n3 = (r.data.result?.tools || []).map(t => t.name);
  ok(!n3.includes('responder_chat'), 'claude: consultar → sin acciones', n3);

  // Desconectar desde el portal
  r = await dueno('/clientes/1/claude');
  const cid = r.data.conexiones[0].id;
  r = await dueno(`/clientes/1/claude/${cid}/desconectar`, { method: 'POST' });
  ok(r.status === 200, 'dueño desconecta', r);
  r = await mcp('tools/list', {}); ok(r.status === 401, 'desconectado → 401', r.status);

  // Revoke RFC 7009
  r = await fetch(B + '/oauth/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: 'cualquiera', client_id: app.client_id }) });
  ok(r.status === 200, 'revoke siempre 200', r.status);

  // Denegar
  r = await vend('/oauth/autorizar', { method: 'POST', body: { ...Object.fromEntries(q), permitir: false } });
  ok(r.data?.redirect && new URL(r.data.redirect).searchParams.get('error') === 'access_denied', 'cancelar → access_denied', r.data);

  // Asistente sin Claude no puede autorizar
  // Desactivar usuario
  r = await dueno(`/clientes/1/equipo/usuarios/${vendFila.id}`, { method: 'PUT', body: { perfilId: vendedorPerfil.id, activo: false } });
  ok(r.status === 200, 'desactivar vendedor', r);
  r = await vend('/clientes/1/chats'); ok(r.status === 401, 'vendedor desactivado pierde la sesión', r.status);
  r = await dueno(`/clientes/1/equipo/usuarios/${vendFila.id}`, { method: 'DELETE' });
  ok(r.status === 200, 'borrar vendedor', r);

  // Admin
  const admin = await login('admin@test.com', 'admin');
  r = await admin('/clientes/2/equipo'); ok(r.status === 200, 'admin ve equipo de otro Cliente', r.status);

  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO OK');
})().catch(e => { console.error(e); process.exit(1); });
