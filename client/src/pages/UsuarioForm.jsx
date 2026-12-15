import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Form from '../components/Form.jsx';
import Icon from '../components/Icon.jsx';
import { Breadcrumb, ErrorCarga, PageHead, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { api, useApi } from '../lib/api.js';
import { FormCargando } from './ClienteForm.jsx';

const ROLES = [
  { valor: 'cliente', icono: 'store', titulo: 'Del negocio', texto: 'Ve y maneja solo el negocio que elijas.' },
  { valor: 'admin', icono: 'key', titulo: 'Administrador', texto: 'Ve todos los negocios y la administración.' },
];

export default function UsuarioForm() {
  const { id } = useParams();
  const editando = Boolean(id);
  const titulo = editando ? 'Editar usuario' : 'Nuevo usuario';
  useTitulo(titulo);
  const usuarioApi = useApi(editando ? `/usuarios/${id}` : null);
  const clientesApi = useApi('/usuarios/clientes-activos');
  const navigate = useNavigate();
  const avisar = useAvisar();
  const [errorForm, setErrorForm] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [rol, setRol] = useState('cliente');
  const [verClave, setVerClave] = useState(false);

  const editar = usuarioApi.data?.usuario;
  useEffect(() => { if (editar) setRol(editar.rol); }, [editar]);

  const cabeza = (
    <>
      <Breadcrumb to="/admin/usuarios">Usuarios</Breadcrumb>
      <PageHead icono="users" titulo={titulo}
                sub={editando ? 'Cambiá su email, su acceso o su contraseña.' : 'Dale acceso al portal a alguien de un negocio o del equipo de Ryu.'} />
    </>
  );

  const error = usuarioApi.error || clientesApi.error;
  if (error && !(clientesApi.data && (!editando || editar))) {
    return <>{cabeza}<ErrorCarga error={error} onReintentar={() => { usuarioApi.reload(); clientesApi.reload(); }} /></>;
  }
  if (!clientesApi.data || (editando && !editar)) return <>{cabeza}<FormCargando /></>;

  const enviar = async (e) => {
    const body = Object.fromEntries(new FormData(e.currentTarget));
    setEnviando(true);
    setErrorForm(null);
    try {
      avisar(await api(editando ? `/usuarios/${id}` : '/usuarios', { method: editando ? 'PUT' : 'POST', body }));
      navigate('/admin/usuarios');
    } catch (err) {
      setErrorForm(err.message);
      setEnviando(false);
    }
  };

  return (
    <>
      {cabeza}

      {errorForm && <div className="alert alert-error">{errorForm}</div>}

      <div className="abm-grilla">
        <Form onSubmit={enviar} key={editar?.id || 'nuevo'} className="card abm-form">
          <section className="abm-seccion">
            <header className="ajuste-cabeza">
              <span className="ajuste-icono"><Icon name="user" /></span>
              <div>
                <h3>La cuenta</h3>
                <p>Con estos datos entra al portal.</p>
              </div>
            </header>
            <div className="abm-campos">
              <label className="abm-ancho">
                Email
                <input type="email" name="email" defaultValue={editar?.email || ''} required autoFocus autoComplete="off" placeholder="nombre@negocio.com" />
              </label>
              <label className="abm-ancho">
                Contraseña {editando && <span className="field-hint">(dejala en blanco para no cambiarla)</span>}
                <span className="abm-clave">
                  <input type={verClave ? 'text' : 'password'} name="password" required={!editando} minLength={10} maxLength={200} autoComplete="new-password" />
                  <button type="button" className="icon-btn" onClick={() => setVerClave(v => !v)}
                          title={verClave ? 'Ocultar' : 'Mostrar'} aria-label={verClave ? 'Ocultar la contraseña' : 'Mostrar la contraseña'}>
                    <Icon name={verClave ? 'eyeOff' : 'eye'} />
                  </button>
                </span>
                <span className="abm-ayuda">Mínimo 10 caracteres.</span>
              </label>
            </div>
          </section>

          <section className="abm-seccion">
            <header className="ajuste-cabeza">
              <span className="ajuste-icono"><Icon name="lock" /></span>
              <div>
                <h3>Qué puede ver</h3>
                <p>Un usuario del negocio nunca ve los datos de otro.</p>
              </div>
            </header>
            <div className="abm-roles" role="radiogroup" aria-label="Rol">
              {ROLES.map(r => (
                <label key={r.valor} className={`abm-rol ${rol === r.valor ? 'is-on' : ''}`}>
                  <input type="radio" name="rol" value={r.valor} checked={rol === r.valor} onChange={() => setRol(r.valor)} className="abm-rol-input" />
                  <span className="abm-rol-icono" aria-hidden="true"><Icon name={r.icono} /></span>
                  <span className="abm-rol-texto">
                    <strong>{r.titulo}</strong>
                    <small>{r.texto}</small>
                  </span>
                  <span className="abm-rol-marca" aria-hidden="true"><Icon name="check" /></span>
                </label>
              ))}
            </div>
            {rol !== 'admin' && (
              <div className="abm-campos">
                <label className="abm-ancho">
                  Negocio
                  <select name="clienteId" defaultValue={editar?.clienteId || ''} required>
                    <option value="">Elegí el negocio…</option>
                    {clientesApi.data.clientes.map(c => <option key={c.id} value={c.id}>{c.razonSocial}</option>)}
                  </select>
                </label>
              </div>
            )}
          </section>

          <footer className="abm-pie">
            <Link to="/admin/usuarios" className="btn btn-outline">Cancelar</Link>
            <button type="submit" className="btn btn-primary" disabled={enviando}>
              {enviando ? <><span className="spinner-sm" /> Guardando…</> : editando ? <><Icon name="save" /> Guardar cambios</> : <><Icon name="userPlus" /> Crear usuario</>}
            </button>
          </footer>
        </Form>

        <aside className="card abm-lado">
          <h3 className="abm-lado-titulo">Bueno saber</h3>
          <ul className="abm-tips">
            <li><Icon name="lock" /><span>Entra con este email y la contraseña que le pongas acá: pasásela por un canal seguro.</span></li>
            <li><Icon name="mail" /><span>¿Es el dueño de un negocio nuevo? Crealo desde <Link to="/admin/clientes/nuevo">Nuevo cliente</Link>: le llega una invitación y elige él su contraseña.</span></li>
            <li><Icon name="refresh" /><span>Si se olvida la contraseña, desde el ingreso puede pedir un link para cambiarla.</span></li>
          </ul>
        </aside>
      </div>
    </>
  );
}
