import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Form from '../components/Form.jsx';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import { Breadcrumb, ErrorCarga, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useCliente } from '../components/Layout.jsx';
import LinkInvitacion from '../components/LinkInvitacion.jsx';
import { api, useApi } from '../lib/api.js';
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
  useTitulo(editando ? 'Editar cliente' : 'Nuevo cliente');
  const { data, error, reload } = useApi(editando ? `/clientes/${clienteId}` : null);
  const { recargarCliente } = useCliente();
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

  if (editando && error && !data) return <ErrorCarga error={error} onReintentar={reload} />;
  const editar = data?.cliente;
  if (editando && !editar) return <div className="card form-card"><span className="skeleton" style={{ width: '60%' }} /></div>;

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

  return (
    <>
      <Breadcrumb to="/admin/clientes">Clientes</Breadcrumb>
      <div className="topbar"><h1>{editando ? 'Editar cliente' : 'Nuevo cliente'}</h1></div>

      {errorForm && <div className="alert alert-error">{errorForm}</div>}

      <div className="card form-card">
        <Form onSubmit={enviar}>
          <div className="form-seccion"><Icon name="building" /> El negocio</div>
          <label>
            Razón social
            <input type="text" name="razonSocial" defaultValue={editar?.razonSocial || ''} required autoFocus />
          </label>
          <label>
            CUIT
            <input type="text" name="cuit" defaultValue={editar?.cuit || ''} required />
          </label>
          <label>
            {editando ? 'Email del negocio' : 'Email del dueño'}{' '}
            <span className="field-hint">{editando ? '(le llegan los avisos y es el "responder a" de los mails)' : '(para recuperar la contraseña y los avisos)'}</span>
            <input type="email" name="email" defaultValue={editar?.email || ''} required={!editando} />
          </label>
          <label>
            Teléfono de WhatsApp Business <span className="field-hint">(opcional: el cliente lo conecta solo desde el portal)</span>
            <input type="text" name="telefono" defaultValue={editar?.telefono || ''} inputMode="tel" />
          </label>
          {!editando && (
            <p className="field-hint" style={{ marginTop: '-0.5rem' }}>
              Dejalo vacío para que el cliente conecte su WhatsApp con un click. Completalo solo si ya hizo el
              registro de WhatsApp por fuera: buscamos y suscribimos su cuenta con ese número.
            </p>
          )}
          <div className="form-grid-2">
            <label>
              Zona horaria <span className="field-hint">(fechas del portal)</span>
              <select name="zonaHoraria" defaultValue={editar?.zonaHoraria || 'Argentina Standard Time'}>
                {timezones.map(tz => <option key={tz.id} value={tz.id}>{tz.label}</option>)}
              </select>
            </label>
            <label>
              Tope de usuarios <span className="field-hint">(su plan)</span>
              <input type="number" name="limiteUsuarios" min={1} max={50} defaultValue={editar?.limiteUsuarios ?? 3} required />
            </label>
          </div>

          {!editando && (
            <>
              <div className="form-seccion"><Icon name="key" /> Su usuario administrador</div>
              <p className="field-hint" style={{ marginTop: '-0.25rem' }}>
                Con acceso total: desde ahí da de alta a su equipo en Usuarios. Si dejás la contraseña vacía,
                le llega un mail al email del dueño para elegirla.
              </p>
              <div className="form-grid-2">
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
              </div>
              <label>
                Contraseña <span className="field-hint">(opcional, mínimo 10 caracteres)</span>
                <div className="campo-password">
                  <input type={verPassword ? 'text' : 'password'} name="password" value={password} onChange={e => setPassword(e.target.value)}
                         minLength={password ? 10 : undefined} maxLength={200} autoComplete="new-password" placeholder="Vacía = le mandamos la invitación" />
                  <button type="button" className="icon-btn" title={verPassword ? 'Ocultar' : 'Mostrar'} onClick={() => setVerPassword(v => !v)}><Icon name={verPassword ? 'eyeOff' : 'eye'} /></button>
                  <button type="button" className="icon-btn" title="Generar una al azar" onClick={() => { setPassword(generarPassword()); setVerPassword(true); }}><Icon name="sparkles" /></button>
                </div>
              </label>
            </>
          )}
          <button type="submit" className="btn btn-primary" disabled={enviando}>
            {enviando ? 'Guardando…' : editando ? 'Guardar cambios' : password ? 'Crear cliente y su usuario' : 'Crear cliente e invitar'}
          </button>
        </Form>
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
