import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Form from '../components/Form.jsx';
import Modal from '../components/Modal.jsx';
import LinkInvitacion from '../components/LinkInvitacion.jsx';
import { Empty, ErrorCarga, PageHead, TablaCargando, useTitulo } from '../components/ui.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useCliente } from '../components/Layout.jsx';
import { api, useApi } from '../lib/api.js';
import { useClienteId } from '../lib/auth.jsx';
import { useEnVivo } from '../lib/eventos.jsx';
import { iniciales, plural } from '../lib/format.js';
import { nivelDe, NADA, VER, EDITAR } from '../lib/permisos.js';

// Usuarios del negocio y sus perfiles (docs/FUNCIONES.md › Usuarios y perfiles).
// Cada perfil (Vendedor, Asistente…) dice, sección por sección, si no la ve, la ve
// o la puede editar. "Acceso total" es fijo: el dueño y quien él elija. El servidor
// controla todo (nadie da más permisos que los suyos); acá solo se guía.

const NOMBRE_NIVEL = ['Sin acceso', 'Ver', 'Editar'];
const nombresNivel = m => m.niveles || NOMBRE_NIVEL;

// Perfiles para arrancar rápido (se pueden cambiar antes de guardar).
const PLANTILLAS = [
  { clave: 'admin', nombre: 'Administrador', icono: 'key', texto: 'Todo, incluido invitar usuarios',
    permisos: m => (m.soloVer ? VER : EDITAR) },
  { clave: 'vendedor', nombre: 'Vendedor', icono: 'trendingUp', texto: 'Chats y ventas; consulta el resto',
    permisos: m => ({ chats: EDITAR, ventas: EDITAR, dashboard: VER, reclamos: VER, consultas: VER, articulos: VER, claude: VER })[m.clave] ?? NADA },
  { clave: 'atencion', nombre: 'Atención al cliente', icono: 'headset', texto: 'Responde chats y reclamos',
    permisos: m => ({ chats: EDITAR, reclamos: EDITAR, consultas: VER, articulos: VER, ventas: VER, claude: VER })[m.clave] ?? NADA },
  { clave: 'lectura', nombre: 'Solo lectura', icono: 'eye', texto: 'Mira todo, no cambia nada',
    permisos: m => (m.clave === 'usuarios' ? NADA : VER) },
];

function aplicarPlantilla(plantilla, modulos, mios) {
  return Object.fromEntries(modulos.map(m => [m.clave, Math.min(plantilla.permisos(m), nivelDe(mios, m.clave))]));
}

// "Edita: Chats, Ventas · Ve: Dashboard" para las tarjetas y el invitar.
function resumen(permisos, modulos) {
  if (permisos == null) return { editar: ['Todo el portal'], ver: [] };
  const con = n => modulos.filter(m => (permisos[m.clave] || 0) === n).map(m => m.label);
  return { editar: con(EDITAR), ver: con(VER) };
}

function Resumen({ permisos, modulos, compacto = false }) {
  const r = resumen(permisos, modulos);
  if (!r.editar.length && !r.ver.length) return <span className="muted">Sin acceso a ninguna sección</span>;
  return (
    <div className={`perfil-resumen ${compacto ? 'is-compacto' : ''}`}>
      {r.editar.length > 0 && <p><span className="perfil-nivel is-editar"><Icon name="edit" /> Edita</span> {r.editar.join(', ')}</p>}
      {r.ver.length > 0 && <p><span className="perfil-nivel is-ver"><Icon name="eye" /> Ve</span> {r.ver.join(', ')}</p>}
    </div>
  );
}

export default function Equipo() {
  useTitulo('Usuarios');
  const clienteId = useClienteId();
  const { cliente } = useCliente();
  const [params, setParams] = useSearchParams();
  const vista = params.get('ver') === 'perfiles' ? 'perfiles' : 'usuarios';
  const { data, error, reload } = useApi(`/clientes/${clienteId}/equipo`);
  useEnVivo(['permisos'], reload);
  const [invitando, setInvitando] = useState(false);
  const [editor, setEditor] = useState(null); // null | { perfil?, copia? }
  const [editando, setEditando] = useState(null); // usuario a editar

  const yo = data?.yo;
  const puedeEditar = Boolean(yo?.puedeEditar);
  // Tope de usuarios del plan (3 por defecto; el admin de Ryu lo sube). null = sin el SQL nuevo.
  const limite = data?.limite ?? null;
  const usados = data?.usuarios.length ?? 0;
  const lleno = limite != null && usados >= limite;
  const cambiarVista = v => setParams(v === 'perfiles' ? { ver: 'perfiles' } : {}, { replace: true });

  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} />;

  return (
    <>
      <PageHead icono="users" titulo="Usuarios"
                sub={<>Quién entra al portal de {cliente?.razonSocial || 'tu negocio'} y qué puede hacer cada uno. Armá <strong>perfiles</strong> (Vendedor, Asistente…) y asignáselos a cada persona.</>}>
        {puedeEditar && vista === 'usuarios' && (
          <button type="button" className="btn btn-primary" onClick={() => setInvitando(true)} disabled={lleno}
                  title={lleno ? `Tu plan permite ${limite} usuarios: desactivá o borrá uno para sumar otro` : undefined}>
            <Icon name="userPlus" /> Nuevo usuario
          </button>
        )}
        {puedeEditar && vista === 'perfiles' && (
          <button type="button" className="btn btn-primary" onClick={() => setEditor({})}><Icon name="plus" /> Nuevo perfil</button>
        )}
      </PageHead>

      <div className="equipo-tabs">
        <div className="tabs-mini" role="tablist" aria-label="Qué mostrar">
          <button type="button" role="tab" aria-selected={vista === 'usuarios'} className={vista === 'usuarios' ? 'active' : ''} onClick={() => cambiarVista('usuarios')}>
            Usuarios{data && <span className="tabs-mini-n"> {data.usuarios.length}</span>}
          </button>
          <button type="button" role="tab" aria-selected={vista === 'perfiles'} className={vista === 'perfiles' ? 'active' : ''} onClick={() => cambiarVista('perfiles')}>
            Perfiles{data && <span className="tabs-mini-n"> {data.perfiles.length + 1}</span>}
          </button>
        </div>
        {limite != null && vista === 'usuarios' && (
          <span className={`equipo-cupo ${lleno ? 'is-lleno' : ''}`} data-ayuda="Usuarios que permite tu plan (cuentan también los desactivados)">
            <span className="equipo-cupo-puntos" aria-hidden="true">
              {Array.from({ length: Math.min(limite, 12) }, (_, i) => <i key={i} className={i < usados ? 'is-usado' : ''} />)}
            </span>
            {usados} de {limite} usuarios
          </span>
        )}
        {yo && !yo.total && <span className="equipo-mi-perfil"><Icon name="info" /> Solo podés dar los permisos que vos tenés.</span>}
      </div>

      {vista === 'usuarios'
        ? <ListaUsuarios data={data} clienteId={clienteId} reload={reload} onInvitar={() => setInvitando(true)} onEditar={setEditando}
                         lleno={lleno} onVerPerfiles={() => cambiarVista('perfiles')} />
        : <ListaPerfiles data={data} clienteId={clienteId} reload={reload} onEditar={setEditor} />}

      <Modal open={invitando} onClose={() => setInvitando(false)} wide>
        {invitando && data && (
          <Invitar data={data} clienteId={clienteId} onCerrar={() => setInvitando(false)} onListo={reload}
                   onCrearPerfil={() => { setInvitando(false); cambiarVista('perfiles'); setEditor({}); }} />
        )}
      </Modal>

      <Modal open={Boolean(editando)} onClose={() => setEditando(null)}>
        {editando && data && (
          <EditarUsuario usuario={editando} clienteId={clienteId} passwordMin={data.passwordMin}
                         onCerrar={() => setEditando(null)} onListo={() => { setEditando(null); reload(); }} />
        )}
      </Modal>

      <Modal open={Boolean(editor)} onClose={() => setEditor(null)} wide className="modal-perfil">
        {editor && data && (
          <EditorPerfil data={data} clienteId={clienteId} perfil={editor.perfil} copia={editor.copia}
                        onCerrar={() => setEditor(null)} onListo={() => { setEditor(null); reload(); }} />
        )}
      </Modal>
    </>
  );
}

// ── Usuarios ────────────────────────────────────────────────────────────────

// Foto del usuario (si subió una en Mi perfil) o sus iniciales.
function AvatarUsuario({ u, clienteId }) {
  const [rota, setRota] = useState(false);
  const nombre = u.nombre || u.usuario || u.email;
  if (u.fotoVersion && !rota) {
    return <img className="avatar avatar-sm avatar-foto" alt="" loading="lazy" onError={() => setRota(true)}
                src={`/api/clientes/${clienteId}/equipo/usuarios/${u.id}/foto?v=${u.fotoVersion}`} />;
  }
  return <span className="avatar avatar-sm">{iniciales(nombre)}</span>;
}

const nombreDe = u => u.nombre || u.usuario || u.email;

function ListaUsuarios({ data, clienteId, reload, onInvitar, onEditar, lleno, onVerPerfiles }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const [ocupado, setOcupado] = useState(null);
  const [link, setLink] = useState(null);

  if (!data) return <div className="card"><TablaCargando columnas={4} filas={3} /></div>;
  const { usuarios, perfiles, yo, modulos } = data;
  const asignables = perfiles.filter(p => p.asignable);

  const cambiar = async (u, cambios, mensajeConfirmar) => {
    if (mensajeConfirmar && !(await confirmar(mensajeConfirmar))) return;
    setOcupado(u.id);
    try {
      avisar(await api(`/clientes/${clienteId}/equipo/usuarios/${u.id}`, { method: 'PUT', body: cambios }));
      reload();
    } catch (err) { avisar(err); }
    setOcupado(null);
  };

  const cambiarPerfil = (u, valor) => {
    const perfilId = valor === 'total' ? null : Number(valor);
    const p = perfiles.find(x => x.id === perfilId);
    cambiar(u, { perfilId }, perfilId == null ? {
      titulo: '¿Darle acceso total?', boton: 'Dar acceso total', peligro: false,
      mensaje: `${nombreDe(u)} va a poder ver y cambiar todo, incluidos los usuarios y perfiles.`,
    } : u.perfilId == null ? {
      titulo: `¿Pasarlo a «${p?.nombre}»?`, boton: 'Cambiar perfil', peligro: false,
      mensaje: `${nombreDe(u)} deja de tener acceso total y pasa a tener solo lo que permite «${p?.nombre}».`,
    } : null);
  };

  const alternarActivo = u => cambiar(u, { activo: !u.activo }, u.activo ? {
    titulo: '¿Desactivar este usuario?', boton: 'Desactivar',
    mensaje: `${nombreDe(u)} no va a poder entrar al portal (se le cierra la sesión y se desconectan sus asistentes de IA). Lo podés reactivar cuando quieras.`,
  } : null);

  const borrar = async u => {
    if (!(await confirmar({ titulo: '¿Borrar este usuario?', boton: 'Borrar', mensaje: `Se borra ${nombreDe(u)} y pierde el acceso para siempre. Si solo querés frenarlo un tiempo, desactivalo.` }))) return;
    setOcupado(u.id);
    try { avisar(await api(`/clientes/${clienteId}/equipo/usuarios/${u.id}`, { method: 'DELETE' })); reload(); } catch (err) { avisar(err); }
    setOcupado(null);
  };

  const reenviar = async u => {
    setOcupado(u.id);
    try {
      const r = await api(`/clientes/${clienteId}/equipo/usuarios/${u.id}/invitacion`, { method: 'POST' });
      avisar(r);
      if (r.invitacion) setLink(r.invitacion);
    } catch (err) { avisar(err); }
    setOcupado(null);
  };

  return (
    <>
      <div className="card equipo-card">
        {!usuarios.length ? (
          <Empty icono="users" titulo="Todavía no hay usuarios">Sumá a tu equipo: cada uno entra con su usuario y su contraseña.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="tabla-equipo">
              <thead>
                <tr><th>Usuario</th><th>Perfil</th><th className="col-center">Estado</th><th /></tr>
              </thead>
              <tbody>
                {usuarios.map(u => (
                  <tr key={u.id} className={!u.activo ? 'is-inactivo' : ''}>
                    <td>
                      <span className="cell-cliente">
                        <AvatarUsuario u={u} clienteId={clienteId} />
                        <span className="equipo-quien">
                          <span className="equipo-email">{nombreDe(u)}</span>
                          <small className="equipo-sub">{u.usuario ? <><Icon name="user" /> {u.usuario} · </> : null}{u.email}</small>
                        </span>
                        {u.id === yo.id && <span className="tag badge-neutral">Vos</span>}
                        {u.esDueno && <span className="tag badge-neutral" data-ayuda="El mail con el que se dio de alta el negocio">Dueño</span>}
                      </span>
                    </td>
                    <td>
                      {u.editable ? (
                        <select className="form-control select-perfil" value={u.perfilId ?? 'total'} disabled={ocupado === u.id}
                                onChange={e => cambiarPerfil(u, e.target.value)} aria-label={`Perfil de ${nombreDe(u)}`}>
                          {(yo.total || u.perfilId == null) && <option value="total">Acceso total</option>}
                          {perfiles.filter(p => p.asignable || p.id === u.perfilId).map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                        </select>
                      ) : (
                        <span className={`perfil-chip ${u.perfilId == null ? 'is-total' : ''}`}
                              data-ayuda={u.perfilId == null ? 'Ve y cambia todo, incluidos usuarios y perfiles' : resumenTexto(u.permisos, modulos)}>
                          {u.perfilId == null ? <><Icon name="key" /> Acceso total</> : u.perfilNombre}
                        </span>
                      )}
                    </td>
                    <td className="col-center">
                      {!u.activo ? <span className="badge badge-inactivo">Desactivado</span>
                        : u.pendiente ? <span className="badge badge-neutral" data-ayuda="Todavía no eligió su contraseña con el link de la invitación">Invitación pendiente</span>
                          : <span className="badge badge-activo">Activo</span>}
                    </td>
                    <td>
                      {u.editable && (
                        <div className="cell-actions">
                          {u.pendiente && u.activo && (
                            <button type="button" className="icon-btn" title="Volver a mandar la invitación" onClick={() => reenviar(u)} disabled={ocupado === u.id}><Icon name="mail" /></button>
                          )}
                          <button type="button" className="icon-btn" title="Editar datos y contraseña" onClick={() => onEditar(u)} disabled={ocupado === u.id}><Icon name="edit" /></button>
                          <button type="button" className="icon-btn" title={u.activo ? 'Desactivar' : 'Reactivar'} onClick={() => alternarActivo(u)} disabled={ocupado === u.id}>
                            <Icon name="power" />
                          </button>
                          <button type="button" className="icon-btn danger" title="Borrar" onClick={() => borrar(u)} disabled={ocupado === u.id}><Icon name="trash" /></button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {yo.puedeEditar && !perfiles.length && (
        <div className="card equipo-sugerencia">
          <span className="equipo-sugerencia-icono"><Icon name="sparkles" /></span>
          <div>
            <strong>¿Tu equipo no tiene que ver todo?</strong>
            <p className="muted">Creá un perfil (por ejemplo Vendedor o Asistente) con lo que puede ver y editar, y asignáselo a cada persona.</p>
          </div>
          <button type="button" className="btn btn-outline" onClick={onVerPerfiles}><Icon name="list" /> Ver perfiles</button>
        </div>
      )}
      {yo.puedeEditar && usuarios.length === 1 && perfiles.length > 0 && (
        <div className="card equipo-sugerencia">
          <span className="equipo-sugerencia-icono"><Icon name="userPlus" /></span>
          <div>
            <strong>Sumá a tu equipo</strong>
            <p className="muted">Cada persona entra con su propio usuario: así sabés quién respondió cada chat.</p>
          </div>
          <button type="button" className="btn btn-outline" onClick={onInvitar} disabled={lleno}><Icon name="userPlus" /> Nuevo usuario</button>
        </div>
      )}
      {!asignables.length && !yo.total && yo.puedeEditar && (
        <p className="field-hint">No hay perfiles con permisos iguales o menores a los tuyos para asignar.</p>
      )}

      <Modal open={Boolean(link)} onClose={() => setLink(null)}>
        {link && <LinkInvitacion invitacion={link} onClose={() => setLink(null)} />}
      </Modal>
    </>
  );
}

function resumenTexto(permisos, modulos) {
  const r = resumen(permisos, modulos);
  return [r.editar.length ? `Edita: ${r.editar.join(', ')}` : null, r.ver.length ? `Ve: ${r.ver.join(', ')}` : null].filter(Boolean).join(' · ') || 'Sin acceso a ninguna sección';
}

// ── Alta y edición de usuarios ──────────────────────────────────────────────

// "Juan Pérez" → "juan.perez" (sugerencia; se puede cambiar).
function sugerirUsuario(nombre) {
  return nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').slice(0, 40);
}

// Contraseña al azar fácil de dictar (sin 0/O ni 1/l).
function generarPassword() {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const n = new Uint32Array(14);
  crypto.getRandomValues(n);
  return Array.from(n, x => letras[x % letras.length]).join('');
}

function CampoPassword({ valor, onChange, min, requerido, etiqueta = 'Contraseña', ayuda }) {
  const [ver, setVer] = useState(false);
  const avisar = useAvisar();
  const generar = () => { const p = generarPassword(); onChange(p); setVer(true); };
  const copiar = async () => {
    try { await navigator.clipboard.writeText(valor); avisar({ ok: true, tipo: 'success', mensaje: 'Contraseña Copiada' }); } catch { /* sin permiso */ }
  };
  return (
    <label>
      {etiqueta}
      <div className="campo-password">
        <input type={ver ? 'text' : 'password'} value={valor} onChange={e => onChange(e.target.value)} minLength={valor || requerido ? min : undefined}
               required={requerido} maxLength={200} autoComplete="new-password" placeholder={`Mínimo ${min} caracteres`} />
        <button type="button" className="icon-btn" title={ver ? 'Ocultar' : 'Mostrar'} onClick={() => setVer(v => !v)}><Icon name={ver ? 'eyeOff' : 'eye'} /></button>
        <button type="button" className="icon-btn" title="Generar una al azar" onClick={generar}><Icon name="sparkles" /></button>
        {valor && <button type="button" className="icon-btn" title="Copiar" onClick={copiar}><Icon name="copy" /></button>}
      </div>
      {ayuda && <small className="field-hint">{ayuda}</small>}
    </label>
  );
}

function Invitar({ data, clienteId, onCerrar, onListo, onCrearPerfil }) {
  const avisar = useAvisar();
  const { perfiles, yo, modulos, passwordMin = 10 } = data;
  const opciones = [
    ...perfiles.filter(p => p.asignable),
    ...(yo.total ? [{ id: 'total', nombre: 'Acceso total', descripcion: 'Ve y cambia todo, incluidos usuarios y perfiles.', permisos: null }] : []),
  ];
  const [nombre, setNombre] = useState('');
  const [usuario, setUsuario] = useState('');
  const [usuarioTocado, setUsuarioTocado] = useState(false);
  const [email, setEmail] = useState('');
  const [modo, setModo] = useState('password'); // password | invitacion
  const [password, setPassword] = useState('');
  const [perfil, setPerfil] = useState(opciones[0]?.id ?? null);
  const [enviando, setEnviando] = useState(false);
  const [invitacion, setInvitacion] = useState(null);
  const [creado, setCreado] = useState(null);

  if (invitacion) return <LinkInvitacion invitacion={invitacion} onClose={onCerrar} />;
  if (creado) {
    return (
      <div className="alta-lista">
        <span className="alta-lista-icono"><Icon name="checkCircle" /></span>
        <h3>{creado.nombre} ya puede entrar</h3>
        <p className="muted">Pasale estos datos (la contraseña no se vuelve a mostrar):</p>
        <dl className="alta-datos">
          <dt>Usuario</dt><dd><code>{creado.usuario}</code></dd>
          <dt>Contraseña</dt><dd><code>{creado.password}</code></dd>
          <dt>Dónde</dt><dd><code>{window.location.origin}</code></dd>
        </dl>
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={async () => {
            try { await navigator.clipboard.writeText(`Entrá a ${window.location.origin}\nUsuario: ${creado.usuario}\nContraseña: ${creado.password}`); avisar({ ok: true, tipo: 'success', mensaje: 'Datos Copiados' }); } catch { /* sin permiso */ }
          }}><Icon name="copy" /> Copiar datos</button>
          <button type="button" className="btn btn-primary" onClick={onCerrar}>Listo</button>
        </div>
      </div>
    );
  }

  const cambiarNombre = v => { setNombre(v); if (!usuarioTocado) setUsuario(sugerirUsuario(v)); };

  const enviar = async () => {
    if (enviando || perfil == null) return;
    setEnviando(true);
    try {
      const r = await api(`/clientes/${clienteId}/equipo/usuarios`, {
        method: 'POST',
        body: { nombre, usuario, email, modo, password: modo === 'password' ? password : undefined, perfilId: perfil === 'total' ? null : perfil },
      });
      avisar(r);
      onListo();
      if (r.invitacion) setInvitacion(r.invitacion);
      else setCreado({ nombre, usuario: r.usuario?.usuario || usuario, password });
    } catch (err) { avisar(err); }
    setEnviando(false);
  };

  return (
    <Form onSubmit={enviar}>
      <h3>Nuevo usuario</h3>
      <p className="muted">Cada persona entra con su usuario y ve solo lo que permita su perfil.</p>
      <div className="form-grid-2">
        <label>
          Nombre
          <input required maxLength={100} value={nombre} onChange={e => cambiarNombre(e.target.value)} placeholder="Juan Pérez" autoFocus />
        </label>
        <label>
          Usuario
          <input required maxLength={40} pattern="[a-z0-9][a-z0-9._\-]{2,39}" value={usuario} autoCapitalize="none" spellCheck={false}
                 onChange={e => { setUsuarioTocado(true); setUsuario(e.target.value.toLowerCase().replace(/\s/g, '')); }}
                 placeholder="juan.perez" title="De 3 a 40 letras, números, punto o guion, sin espacios" />
        </label>
      </div>
      <label>
        Email
        <input type="email" required maxLength={200} value={email} onChange={e => setEmail(e.target.value)} placeholder="nombre@tunegocio.com" />
        <small className="field-hint">Para recuperar la contraseña si se la olvida.</small>
      </label>
      <div className="campo-titulo">¿Cómo entra la primera vez?</div>
      <div className="tabs-mini alta-modo" role="radiogroup" aria-label="Cómo entra">
        <button type="button" role="radio" aria-checked={modo === 'password'} className={modo === 'password' ? 'active' : ''} onClick={() => setModo('password')}>
          <Icon name="key" /> Le pongo una contraseña
        </button>
        <button type="button" role="radio" aria-checked={modo === 'invitacion'} className={modo === 'invitacion' ? 'active' : ''} onClick={() => setModo('invitacion')}>
          <Icon name="mail" /> Le llega un mail para elegirla
        </button>
      </div>
      {modo === 'password' && (
        <CampoPassword valor={password} onChange={setPassword} min={passwordMin} requerido
                       ayuda="Al terminar te mostramos los datos para pasárselos." />
      )}
      <div className="campo-titulo">Perfil</div>
      {!opciones.length ? (
        <div className="alert alert-info">
          Todavía no hay perfiles para asignar. <button type="button" className="btn btn-outline btn-sm" onClick={onCrearPerfil}><Icon name="plus" /> Crear un perfil</button>
        </div>
      ) : (
        <div className="perfil-opciones" role="radiogroup" aria-label="Perfil">
          {opciones.map(p => (
            <label key={p.id} className={`perfil-opcion ${perfil === p.id ? 'is-elegido' : ''}`}>
              <input type="radio" name="perfil" value={p.id} checked={perfil === p.id} onChange={() => setPerfil(p.id)} />
              <span className="perfil-opcion-cabeza">
                <strong>{p.id === 'total' && <Icon name="key" />} {p.nombre}</strong>
                {p.descripcion && <span className="muted">{p.descripcion}</span>}
              </span>
              {p.id !== 'total' && <Resumen permisos={p.permisos} modulos={modulos} compacto />}
            </label>
          ))}
        </div>
      )}
      <div className="modal-actions">
        <button type="button" className="btn btn-outline" onClick={onCerrar}>Cancelar</button>
        <button type="submit" className="btn btn-primary" disabled={enviando || perfil == null}>
          {enviando ? <><span className="spinner spinner-sm" /> Creando…</>
            : modo === 'invitacion' ? <><Icon name="send" /> Crear y mandar invitación</> : <><Icon name="userPlus" /> Crear usuario</>}
        </button>
      </div>
    </Form>
  );
}

function EditarUsuario({ usuario: u, clienteId, passwordMin = 10, onCerrar, onListo }) {
  const avisar = useAvisar();
  const [nombre, setNombre] = useState(u.nombre || '');
  const [usuario, setUsuario] = useState(u.usuario || sugerirUsuario(u.nombre || u.email.split('@')[0]));
  const [email, setEmail] = useState(u.email);
  const [password, setPassword] = useState('');
  const [enviando, setEnviando] = useState(false);

  const enviar = async () => {
    if (enviando) return;
    setEnviando(true);
    try {
      avisar(await api(`/clientes/${clienteId}/equipo/usuarios/${u.id}`, { method: 'PUT', body: { datos: { nombre, usuario, email, password: password || undefined } } }));
      onListo();
    } catch (err) { avisar(err); }
    setEnviando(false);
  };

  return (
    <Form onSubmit={enviar}>
      <h3>Editar usuario</h3>
      <div className="form-grid-2">
        <label>
          Nombre
          <input required maxLength={100} value={nombre} onChange={e => setNombre(e.target.value)} autoFocus />
        </label>
        <label>
          Usuario
          <input required maxLength={40} pattern="[a-z0-9][a-z0-9._\-]{2,39}" value={usuario} autoCapitalize="none" spellCheck={false}
                 onChange={e => setUsuario(e.target.value.toLowerCase().replace(/\s/g, ''))} title="De 3 a 40 letras, números, punto o guion, sin espacios" />
        </label>
      </div>
      <label>
        Email
        <input type="email" required maxLength={200} value={email} onChange={e => setEmail(e.target.value)} />
      </label>
      <CampoPassword valor={password} onChange={setPassword} min={passwordMin} etiqueta="Contraseña nueva (opcional)"
                     ayuda="Si la cambiás, se le cierran las sesiones abiertas y entra con la nueva." />
      <div className="modal-actions">
        <button type="button" className="btn btn-outline" onClick={onCerrar}>Cancelar</button>
        <button type="submit" className="btn btn-primary" disabled={enviando}>
          {enviando ? <><span className="spinner spinner-sm" /> Guardando…</> : <><Icon name="check" /> Guardar</>}
        </button>
      </div>
    </Form>
  );
}

// ── Perfiles ────────────────────────────────────────────────────────────────

function ListaPerfiles({ data, clienteId, reload, onEditar }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  if (!data) return <div className="perfiles-grid">{[0, 1, 2].map(i => <div key={i} className="card perfil-card"><span className="skeleton" style={{ width: '50%' }} /><br /><span className="skeleton" style={{ width: '80%', marginTop: '0.8rem' }} /></div>)}</div>;
  const { perfiles, usuarios, modulos, yo } = data;
  const totales = usuarios.filter(u => u.perfilId == null).length;

  const borrar = async p => {
    if (p.usuarios) return avisar({ tipo: 'warning', mensaje: 'Ese Perfil Tiene Usuarios: Pasalos A Otro Perfil Antes De Borrarlo' });
    if (!(await confirmar({ titulo: `¿Borrar «${p.nombre}»?`, mensaje: 'No tiene usuarios. Se borra para siempre.', boton: 'Borrar' }))) return;
    try { avisar(await api(`/clientes/${clienteId}/equipo/perfiles/${p.id}`, { method: 'DELETE' })); reload(); } catch (err) { avisar(err); }
  };

  return (
    <div className="perfiles-grid">
      <div className="card perfil-card is-total">
        <div className="perfil-card-cabeza">
          <span className="perfil-card-icono"><Icon name="key" /></span>
          <div>
            <h3>Acceso total</h3>
            <span className="muted">{totales} {plural(totales, 'usuario')}</span>
          </div>
        </div>
        <p className="perfil-card-texto">Ve y cambia todo el portal, incluidos usuarios y perfiles. Es el del dueño: no se puede editar ni borrar.</p>
      </div>

      {perfiles.map(p => (
        <div key={p.id} className="card perfil-card">
          <div className="perfil-card-cabeza">
            <span className="perfil-card-icono"><Icon name="user" /></span>
            <div>
              <h3>{p.nombre}</h3>
              <span className="muted">{p.usuarios} {plural(p.usuarios, 'usuario')}</span>
            </div>
            {yo.puedeEditar && (
              <div className="cell-actions perfil-card-acciones">
                {p.editable && <button type="button" className="icon-btn" title="Editar" onClick={() => onEditar({ perfil: p })}><Icon name="edit" /></button>}
                {p.asignable && <button type="button" className="icon-btn" title="Duplicar" onClick={() => onEditar({ copia: p })}><Icon name="copy" /></button>}
                {p.editable && <button type="button" className="icon-btn danger" title="Borrar" onClick={() => borrar(p)}><Icon name="trash" /></button>}
              </div>
            )}
          </div>
          {p.descripcion && <p className="perfil-card-texto">{p.descripcion}</p>}
          <Resumen permisos={p.permisos} modulos={modulos} />
          {!p.editable && yo.puedeEditar && (
            <p className="field-hint">{p.id === yo.perfilId ? 'Es tu perfil: lo edita otra persona.' : 'Tiene permisos que vos no tenés: no lo podés editar.'}</p>
          )}
        </div>
      ))}

      {yo.puedeEditar && (
        <button type="button" className="card perfil-card perfil-card-nuevo" onClick={() => onEditar({})}>
          <span className="perfil-card-icono"><Icon name="plus" /></span>
          <strong>Nuevo perfil</strong>
          <span className="muted">Por ejemplo: Vendedor, Asistente, Depósito</span>
        </button>
      )}
    </div>
  );
}

// ── Editor de un perfil ─────────────────────────────────────────────────────

function EditorPerfil({ data, clienteId, perfil, copia, onCerrar, onListo }) {
  const avisar = useAvisar();
  const { modulos, yo } = data;
  const mios = yo.permisos;
  const base = perfil || copia;
  const [nombre, setNombre] = useState(perfil ? perfil.nombre : copia ? `${copia.nombre} (copia)`.slice(0, 60) : '');
  const [descripcion, setDescripcion] = useState(base?.descripcion || '');
  const [niveles, setNiveles] = useState(() => Object.fromEntries(modulos.map(m => [m.clave, base?.permisos?.[m.clave] ?? NADA])));
  const [guardando, setGuardando] = useState(false);

  const grupos = useMemo(() => {
    const porGrupo = new Map();
    for (const m of modulos) {
      if (!porGrupo.has(m.grupo)) porGrupo.set(m.grupo, []);
      porGrupo.get(m.grupo).push(m);
    }
    return [...porGrupo.entries()];
  }, [modulos]);

  const tope = m => Math.min(m.soloVer ? VER : EDITAR, nivelDe(mios, m.clave));
  const poner = (clave, n) => setNiveles(v => ({ ...v, [clave]: n }));
  const ponerGrupo = (lista, n) => setNiveles(v => ({ ...v, ...Object.fromEntries(lista.map(m => [m.clave, Math.min(n, tope(m))])) }));
  const conAcceso = modulos.filter(m => niveles[m.clave] > 0).length;

  const guardar = async () => {
    if (guardando) return;
    if (!conAcceso) return avisar({ tipo: 'warning', mensaje: 'Dale Acceso A Al Menos Una Sección' });
    setGuardando(true);
    try {
      const body = { nombre, descripcion, permisos: niveles };
      avisar(await api(perfil ? `/clientes/${clienteId}/equipo/perfiles/${perfil.id}` : `/clientes/${clienteId}/equipo/perfiles`, { method: perfil ? 'PUT' : 'POST', body }));
      onListo();
    } catch (err) {
      avisar(err);
      setGuardando(false);
    }
  };

  return (
    <Form onSubmit={guardar} className="editor-perfil">
      <header className="editor-perfil-cabeza">
        <h3>{perfil ? `Editar «${perfil.nombre}»` : 'Nuevo perfil'}</h3>
        <button type="button" className="icon-btn" onClick={onCerrar} aria-label="Cerrar"><Icon name="x" /></button>
      </header>

      <div className="editor-perfil-datos">
        <label>
          Nombre
          <input required maxLength={60} value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Vendedor" autoFocus={!perfil} />
        </label>
        <label>
          Descripción <span className="muted">(opcional)</span>
          <input maxLength={200} value={descripcion} onChange={e => setDescripcion(e.target.value)} placeholder="Atiende el WhatsApp y hace seguimiento de las ventas" />
        </label>
      </div>

      {!perfil && (
        <div className="editor-perfil-plantillas">
          <span className="campo-titulo">Empezá con</span>
          <div>
            {PLANTILLAS.map(p => (
              <button key={p.clave} type="button" className="plantilla-perfil"
                      onClick={() => { setNiveles(aplicarPlantilla(p, modulos, mios)); if (!nombre.trim()) setNombre(p.nombre); }}>
                <Icon name={p.icono} />
                <span><strong>{p.nombre}</strong><small>{p.texto}</small></span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="matriz-permisos">
        {grupos.map(([grupo, lista]) => (
          <section key={grupo} className="matriz-grupo">
            <header>
              <h4>{grupo}</h4>
              <div className="matriz-todo" aria-label={`Todo ${grupo}`}>
                <span>Todo:</span>
                {[NADA, VER, EDITAR].map(n => (
                  <button key={n} type="button" onClick={() => ponerGrupo(lista, n)}>{NOMBRE_NIVEL[n]}</button>
                ))}
              </div>
            </header>
            {lista.map(m => {
              const n = niveles[m.clave] || 0;
              const nombres = nombresNivel(m);
              const opciones = m.soloVer ? [NADA, VER] : [NADA, VER, EDITAR];
              return (
                <div key={m.clave} className={`matriz-fila nivel-${n}`}>
                  <span className="matriz-icono"><Icon name={m.icono} /></span>
                  <div className="matriz-texto">
                    <strong>{m.label}</strong>
                    <small>{n === EDITAR ? `${m.ver}. ${m.editar}` : n === VER ? m.ver : 'No la ve en el menú ni puede entrar'}</small>
                  </div>
                  <div className="segmentado matriz-niveles" role="radiogroup" aria-label={m.label}>
                    {opciones.map(o => {
                      const bloqueado = o > tope(m);
                      return (
                        <button key={o} type="button" role="radio" aria-checked={n === o} disabled={bloqueado}
                                className={`${n === o ? 'active' : ''} nivel-op-${o}`}
                                data-ayuda={bloqueado ? 'Tu perfil no tiene este permiso: no lo podés dar' : undefined}
                                onClick={() => poner(m.clave, o)}>
                          {nombres[o]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </section>
        ))}
      </div>

      <div className="modal-actions editor-perfil-pie">
        <span className="muted">{conAcceso ? `Accede a ${conAcceso} ${plural(conAcceso, 'sección', 'secciones')}` : 'Todavía sin acceso a nada'}{perfil?.usuarios ? ` · Se aplica ya a ${perfil.usuarios} ${plural(perfil.usuarios, 'usuario')}` : ''}</span>
        <button type="button" className="btn btn-outline" onClick={onCerrar}>Cancelar</button>
        <button type="submit" className="btn btn-primary" disabled={guardando}>
          {guardando ? <><span className="spinner spinner-sm" /> Guardando…</> : <><Icon name="save" /> Guardar perfil</>}
        </button>
      </div>
    </Form>
  );
}
