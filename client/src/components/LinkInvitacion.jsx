import Icon from './Icon.jsx';
import { useAvisar } from './Toasts.jsx';

// Después de invitar: el link por si el mail no llega (se puede mandar por WhatsApp).
export default function LinkInvitacion({ invitacion, onClose }) {
  const avisar = useAvisar();
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(invitacion.link);
      avisar({ tipo: 'success', mensaje: 'Link Copiado' });
    } catch { avisar({ tipo: 'warning', mensaje: 'No Pudimos Copiar El Link' }); }
  };
  return (
    <>
      <h3>Invitación para {invitacion.razonSocial || 'el negocio'}</h3>
      <p className="muted">
        {invitacion.enviado
          ? <>Le mandamos un mail a <strong>{invitacion.email}</strong> para que {invitacion.tipo === 'reset' ? 'cambie su contraseña' : 'active su cuenta'}.</>
          : <>No pudimos mandar el mail a <strong>{invitacion.email}</strong>. Pasale este link por WhatsApp.</>}
        {' '}Vence en 7 días y sirve una sola vez.
      </p>
      <div className="invitacion-link">
        <input className="form-control" readOnly value={invitacion.link} onFocus={e => e.target.select()} />
        <button type="button" className="btn btn-outline" onClick={copiar}><Icon name="copy" /> Copiar</button>
      </div>
      <div className="modal-actions"><button type="button" className="btn btn-primary" onClick={onClose}>Listo</button></div>
    </>
  );
}
