import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Form from '../components/Form.jsx';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import { Breadcrumb, ErrorCarga, PageHead, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useCliente } from '../components/Layout.jsx';
import LinkInvitacion from '../components/LinkInvitacion.jsx';
import { useAuth } from '../lib/auth.jsx';
import { api, useApi } from '../lib/api.js';
import { iniciales } from '../lib/format.js';
import timezones from '../lib/timezones.js';

// "Juan Pérez" → "juan.perez"
const sugerirUsuario = t => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
  .replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').slice(0, 40);

function generarPassword() {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const n = new Uint32Array(14);
  crypto.getRandomValues(n);
  return Array.from(n, x => letras[x % letras.length]).join('');
}

// Alta y edición de un Cliente (solo admin). Al crearlo se crea también su usuario
// administrador: con usuario y contraseña entra ya; sin contraseña le llega un mail
// para elegirla. Desde ahí el negocio se configura solo en /bienvenida y suma a su
// equipo en Usuarios (hasta el tope de usuarios, 3 por defecto).
export default function ClienteForm() {
  const { clienteId } = useParams();
  const editando = Boolean(clienteId);
  const titulo = editando ? 'Editar cliente' : 'Nuevo cliente';
  useTitulo(titulo);
  const { data, error, reload } = useApi(editando ? `/clientes/${clienteId}` : null);
  const { recargarCliente } = useCliente();
  const { elegirCliente } = useAuth();
  const navigate = useNavigate();
  const avisar = useAvisar();
  const [errorForm, setErrorForm] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [invitacion, setInvitacion] = useState(null);
  const [creado, setCreado] = useState(null);
  const [nombre, setNombre] = useState('');
  const [usuario, setUsuario] = useState('');
  const [usuarioTocado, setUsuarioTocado] = useState(false);
  const [password, setPassword] = useState('');
  const [verPassword, setVerPassword] = useState(false);

  const editar = data?.cliente;
  const cabeza = (
    <>
      <Breadcrumb to="/admin/clientes">Clientes</Breadcrumb>
      <PageHead icono="store" titulo={titulo}
                sub={editando ? 'Los datos del negocio en Ryu. Lo que responde su asistente lo configura el negocio desde su panel.'
                  : 'Cargá el negocio y le mandamos al dueño la invitación para entrar. El resto lo configura él.'} />
    </>
  );

  if (editando && error && !data) return <>{cabeza}<ErrorCarga error={error} onReintentar={reload} /></>;
  if (editando && !editar) return <>{cabeza}<FormCargando /></>;

  const enviar = async (e) => {
    const body = Object.fromEntries(new FormData(e.currentTarget));
    setEnviando(true);
    setErrorForm(null);
    try {
      const r = await api(editando ? `/clientes/${clienteId}` : '/clientes', { method: editando ? 'PUT' : 'POST', body });
      if (editando && body.limiteUsuarios && Number(body.limiteUsuarios) !== Number(editar?.limiteUsuarios ?? 3)) {
        await api(`/clientes/${clienteId}/limite-usuarios`, { method: 'PUT', body: { limite: Number(body.limiteUsuarios) } });
      }
      avisar(r);
      if (editando) {
        recargarCliente();
        navigate('/admin/clientes');
      } else if (r.invitacion) {
        setInvitacion({ ...r.invitacion, razonSocial: body.razonSocial });
      } else if (r.usuario) {
        setCreado({ razonSocial: body.razonSocial, usuario: r.usuario, password: body.password });
      } else {
        navigate('/admin/clientes');
      }
    } catch (err) {
      setErrorForm(err.message);
      setEnviando(false);
    }
  };

  const copiarDatos = async () => {
    try {
      await navigator.clipboard.writeText(`Entrá a ${window.location.origin}\nUsuario: ${creado.usuario}\nContraseña: ${creado.password}`);
      avisar({ ok: true, tipo: 'success', mensaje: 'Datos Copiados' });
    } catch { /* sin permiso */ }
  };

  const entrar = async () => {
    try { await elegirCliente(Number(clienteId)); navigate('/dashboard'); } catch (err) { avisar(err); }
  };

  return (
    <>
      {cabeza}

      {errorForm && <div className="alert alert-error">{errorForm}</div>}

      <div className="abm-grilla">
        <Form onSubmit={enviar} className="card abm-form">
          <section className="abm-seccion">
            <header className="ajuste-cabeza">
              <span className="ajuste-icono"><Icon name="store" /></span>
              <div>
                <h3>El negocio</h3>
                <p>Cómo figura en el portal y en los mails que le mandamos.</p>
              </div>
            </header>
            <div className="abm-campos">
              <label className="abm-ancho">
                Razón social
                <input type="text" name="razonSocial" defaultValue={editar?.razonSocial || ''} required autoFocus />
              </label>
              <label>
                CUIT
                <input type="text" name="cuit" defaultValue={editar?.cuit || ''} required inputMode="numeric" placeholder="20123456789" />
              </label>
              <label>
                Zona horaria
                <select name="zonaHoraria" defaultValue={editar?.zonaHoraria || 'Argentina Standard Time'}>
                  {timezones.map(tz => <option key={tz.id} value={tz.id}>{tz.label}</option>)}
                </select>
                <span className="abm-ayuda">Para mostrarle las fechas en su hora.</span>
              </label>
              <label>
                Tope de usuarios
                <input type="number" name="limiteUsuarios" min={1} max={50} defaultValue={editar?.limiteUsuarios ?? 3} required />
                <span className="abm-ayuda">Cuántos usuarios puede tener (su plan).</span>
              </label>
            </div>
          </section>

          <section className="abm-seccion">
            <header className="ajuste-cabeza">
              <span className="ajuste-icono"><Icon name="mail" /></span>
              <div>
                <h3>Contacto</h3>
                <p>{editando ? 'Adónde le llegan los avisos.' : 'A quién invitamos y con qué WhatsApp atiende.'}</p>
              </div>
            </header>
            <div className="abm-campos">
              <label>
                {editando ? 'Email del negocio' : 'Email del dueño'}
                <input type="email" name="email" defaultValue={editar?.email || ''} required={!editando} placeholder="dueno@negocio.com" />
                <span className="abm-ayuda">{editando ? 'Le llegan los avisos y es el «responder a» de los mails.' : 'Le llega la invitación para entrar al portal.'}</span>
              </label>
              <label>
                WhatsApp Business <span className="field-hint">(opcional)</span>
                <input type="text" name="telefono" defaultValue={editar?.telefono || ''} inputMode="tel" placeholder="5491122334455" />
                <span className="abm-ayuda">
                  {editando && editar?.telefono ? 'Ya conectado: se puede cambiar, pero no dejar vacío.' : 'Vacío: el negocio lo conecta solo, con un click.'}
                </span>
              </label>
            </div>
            {!editando && (
              <p className="abm-nota">
                <Icon name="info" />
                <span>Completá el teléfono solo si el negocio ya hizo el registro de WhatsApp por fuera: buscamos y suscribimos su cuenta con ese número.</span>
              </p>
            )}
          </section>

          {!editando && (
            <section className="abm-seccion">
              <header className="ajuste-cabeza">
                <span className="ajuste-icono"><Icon name="key" /></span>
                <div>
                  <h3>Su usuario administrador</h3>
                  <p>Con acceso total: desde ahí da de alta a su equipo en Usuarios. Si dejás la contraseña vacía, le llega un mail para elegirla.</p>
                </div>
              </header>
              <div className="abm-campos">
                <label>
                  Nombre
                  <input type="text" name="nombre" maxLength={100} value={nombre} placeholder="Juan Pérez"
                         onChange={e => { setNombre(e.target.value); if (!usuarioTocado) setUsuario(sugerirUsuario(e.target.value)); }} />
                </label>
                <label>
                  Usuario
                  <input type="text" name="usuario" maxLength={40} value={usuario} autoCapitalize="none" spellCheck={false}
                         pattern="[a-z0-9][a-z0-9._\-]{2,39}" required={Boolean(password)} placeholder="juan.perez"
                         title="De 3 a 40 letras, números, punto o guion, sin espacios"
                         onChange={e => { setUsuarioTocado(true); setUsuario(e.target.value.toLowerCase().replace(/\s/g, '')); }} />
                </label>
                <label className="abm-ancho">
                  Contraseña <span className="field-hint">(opcional, mínimo 10 caracteres)</span>
                  <div className="campo-password">
                    <input type={verPassword ? 'text' : 'password'} name="password" value={password} onChange={e => setPassword(e.target.value)}
                           minLength={password ? 10 : undefined} maxLength={200} autoComplete="new-password" placeholder="Vacía = le mandamos la invitación" />
                    <button type="button" className="icon-btn" title={verPassword ? 'Ocultar' : 'Mostrar'} onClick={() => setVerPassword(v => !v)}><Icon name={verPassword ? 'eyeOff' : 'eye'} /></button>
                    <button type="button" className="icon-btn" title="Generar una al azar" onClick={() => { setPassword(generarPassword()); setVerPassword(true); }}><Icon name="sparkles" /></button>
                  </div>
                </label>
              </div>
            </section>
          )}

          <footer className="abm-pie">
            <Link to="/admin/clientes" className="btn btn-outline">Cancelar</Link>
            <button type="submit" className="btn btn-primary" disabled={enviando}>
              {enviando ? <><span className="spinner-sm" /> Guardando…</> : editando ? <><Icon name="save" /> Guardar cambios</> : password ? <><Icon name="send" /> Crear cliente y su usuario</> : <><Icon name="send" /> Crear cliente e invitar</>}
            </button>
          </footer>
        </Form>

        {editando ? (
          <aside className="card abm-lado">
            <div className="abm-ficha">
              <span className="cli-sello" aria-hidden="true">{iniciales(editar.razonSocial)}</span>
              <div>
                <strong>{editar.razonSocial}</strong>
                <span className={`adm-estado ${editar.activo ? 'is-on' : 'is-off'}`}><i aria-hidden="true" />{editar.activo ? 'Activo' : 'Inactivo'}</span>
              </div>
            </div>
            <dl className="ajuste-datos">
              <div><dt>Número de cliente</dt><dd>{clienteId}</dd></div>
              <div><dt>WhatsApp</dt><dd>{editar.telefono ? 'Conectado' : <span className="cli-falta">Sin conectar</span>}</dd></div>
            </dl>
            {editar.activo && (
              <button type="button" className="btn btn-outline abm-lado-boton" onClick={entrar}>
                Entrar al negocio <Icon name="arrowRight" />
              </button>
            )}
          </aside>
        ) : (
          <aside className="card abm-lado">
            <h3 className="abm-lado-titulo">Qué pasa al crearlo</h3>
            <ol className="abm-pasos">
              <li><strong>Se crea el negocio</strong> y su usuario administrador.</li>
              <li><strong>Con contraseña</strong> entra ya: te mostramos los datos para pasárselos. <strong>Sin contraseña</strong> le llega un mail para elegirla (si no le llega, te mostramos el link para pasárselo por WhatsApp).</li>
              <li><strong>Él configura el resto</strong> desde sus primeros pasos: WhatsApp, su tienda y su mail.</li>
            </ol>
          </aside>
        )}
      </div>

      <Modal open={Boolean(invitacion)} onClose={() => navigate('/admin/clientes')}>
        {invitacion && <LinkInvitacion invitacion={invitacion} onClose={() => navigate('/admin/clientes')} />}
      </Modal>

      <Modal open={Boolean(creado)} onClose={() => navigate('/admin/clientes')}>
        {creado && (
          <div className="alta-lista">
            <span className="alta-lista-icono"><Icon name="checkCircle" /></span>
            <h3>{creado.razonSocial} ya está en Ryu Hub</h3>
            <p className="muted">Pasale estos datos a su administrador (la contraseña no se vuelve a mostrar):</p>
            <dl className="alta-datos">
              <dt>Usuario</dt><dd><code>{creado.usuario}</code></dd>
              <dt>Contraseña</dt><dd><code>{creado.password}</code></dd>
              <dt>Dónde</dt><dd><code>{window.location.origin}</code></dd>
            </dl>
            <div className="modal-actions">
              <button type="button" className="btn btn-outline" onClick={copiarDatos}><Icon name="copy" /> Copiar datos</button>
              <button type="button" className="btn btn-primary" onClick={() => navigate('/admin/clientes')}>Listo</button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

// Mientras llega el Cliente a editar: la forma del formulario, en gris.
export function FormCargando() {
  return (
    <div className="abm-grilla" aria-hidden="true">
      <div className="card abm-form">
        {[3, 2].map((n, s) => (
          <div key={s} className="abm-seccion">
            <div className="ajuste-cabeza">
              <span className="skeleton ajuste-icono" />
              <div style={{ flex: 1 }}>
                <span className="skeleton" style={{ display: 'block', width: '30%', height: '1em' }} />
                <span className="skeleton" style={{ display: 'block', width: '55%', height: '0.75em', marginTop: '0.45rem' }} />
              </div>
            </div>
            <div className="abm-campos">
              {Array.from({ length: n }, (_, i) => (
                <div key={i} className={i === 0 && n === 3 ? 'abm-ancho' : ''}>
                  <span className="skeleton" style={{ display: 'block', width: '35%', height: '0.8em' }} />
                  <span className="skeleton" style={{ display: 'block', width: '100%', height: '2.6rem', marginTop: '0.5rem', borderRadius: 10 }} />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="card abm-lado">
        <span className="skeleton" style={{ display: 'block', width: '60%', height: '1em' }} />
        {[0, 1, 2].map(i => <span key={i} className="skeleton" style={{ display: 'block', width: `${70 + i * 8}%`, height: '0.8em', marginTop: '0.9rem' }} />)}
      </div>
    </div>
  );
}
