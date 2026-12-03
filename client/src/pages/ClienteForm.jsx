import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Form from '../components/Form.jsx';
import Modal from '../components/Modal.jsx';
import { Breadcrumb, ErrorCarga, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useCliente } from '../components/Layout.jsx';
import LinkInvitacion from '../components/LinkInvitacion.jsx';
import { api, useApi } from '../lib/api.js';
import timezones from '../lib/timezones.js';

// Alta y edición de un Cliente (solo admin). Al crearlo se crea también el
// usuario del dueño y le llega un mail para activar su cuenta: desde ahí el
// negocio se configura solo (WhatsApp, tienda, mail) en /bienvenida.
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

  if (editando && error && !data) return <ErrorCarga error={error} onReintentar={reload} />;
  const editar = data?.cliente;
  if (editando && !editar) return <div className="card form-card"><span className="skeleton" style={{ width: '60%' }} /></div>;

  const enviar = async (e) => {
    const body = Object.fromEntries(new FormData(e.currentTarget));
    setEnviando(true);
    setErrorForm(null);
    try {
      const r = await api(editando ? `/clientes/${clienteId}` : '/clientes', { method: editando ? 'PUT' : 'POST', body });
      avisar(r);
      if (editando) {
        recargarCliente();
        navigate('/admin/clientes');
      } else if (r.invitacion) {
        setInvitacion({ ...r.invitacion, razonSocial: body.razonSocial });
      } else {
        navigate('/admin/clientes');
      }
    } catch (err) {
      setErrorForm(err.message);
      setEnviando(false);
    }
  };

  return (
    <>
      <Breadcrumb to="/admin/clientes">Clientes</Breadcrumb>
      <div className="topbar"><h1>{editando ? 'Editar cliente' : 'Nuevo cliente'}</h1></div>

      {errorForm && <div className="alert alert-error">{errorForm}</div>}

      <div className="card form-card">
        <Form onSubmit={enviar}>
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
            <span className="field-hint">{editando ? '(le llegan los avisos y es el "responder a" de los mails)' : '(le llega la invitación para entrar al portal)'}</span>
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
          <label>
            Zona horaria <span className="field-hint">(para mostrar fechas en el portal)</span>
            <select name="zonaHoraria" defaultValue={editar?.zonaHoraria || 'Argentina Standard Time'}>
              {timezones.map(tz => <option key={tz.id} value={tz.id}>{tz.label}</option>)}
            </select>
          </label>
          <button type="submit" className="btn btn-primary" disabled={enviando}>
            {enviando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Crear cliente e invitar'}
          </button>
        </Form>
      </div>

      <Modal open={Boolean(invitacion)} onClose={() => navigate('/admin/clientes')}>
        {invitacion && <LinkInvitacion invitacion={invitacion} onClose={() => navigate('/admin/clientes')} />}
      </Modal>
    </>
  );
}
