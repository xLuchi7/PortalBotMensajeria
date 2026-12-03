import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Form from '../components/Form.jsx';
import { api } from '../lib/api.js';
import { inicioDe, useAuth } from '../lib/auth.jsx';
import { ErrorAcceso, MarcoAcceso } from './Login.jsx';

const MINIMO = 10;

// Link del mail de invitación (/activar/:token) o de "olvidé mi contraseña"
// (/recuperar/:token): el usuario elige su contraseña y queda logueado. El
// token es de un solo uso y vence a los 7 días (invitación) o 1 hora (recuperar).
export default function Activar({ modo = 'activar' }) {
  const { token } = useParams();
  const { iniciar } = useAuth();
  const navigate = useNavigate();
  const [info, setInfo] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [ver, setVer] = useState(false);

  useEffect(() => {
    document.title = `${modo === 'reset' ? 'Nueva contraseña' : 'Activá tu cuenta'} — Ryu Hub`;
    api(`/publico/invitacion/${encodeURIComponent(token)}`)
      .then(d => setInfo(d.invitacion))
      .catch(err => setErrorCarga(err.message));
  }, [token, modo]);

  const reset = (info?.tipo || modo) === 'reset';

  const enviar = async (e) => {
    const datos = new FormData(e.currentTarget);
    const password = String(datos.get('password') || '');
    if (password.length < MINIMO) return setError(`La contraseña tiene que tener al menos ${MINIMO} caracteres.`);
    if (password !== datos.get('repetir')) return setError('Las dos contraseñas no coinciden.');
    setEnviando(true);
    setError(null);
    try {
      const data = await api(`/publico/invitacion/${encodeURIComponent(token)}`, { method: 'POST', body: { password } });
      iniciar(data);
      navigate(reset ? inicioDe(data.usuario, false) : '/bienvenida', { replace: true });
    } catch (err) {
      setError(err.message);
      setEnviando(false);
    }
  };

  if (errorCarga) {
    return (
      <MarcoAcceso titulo="Link no válido" alerta>
        <ErrorAcceso titulo="No podemos usar este link" error={errorCarga} />
        <p className="login-ayuda">
          Los links sirven una sola vez y vencen. <Link to="/recuperar">Pedí uno nuevo</Link> o <Link to="/login">ingresá</Link>.
        </p>
      </MarcoAcceso>
    );
  }

  if (!info) {
    return <MarcoAcceso titulo={reset ? 'Nueva contraseña en' : 'Activá tu cuenta en'}><div className="pantalla-carga-mini"><span className="spinner" /></div></MarcoAcceso>;
  }

  return (
    <MarcoAcceso titulo={reset ? 'Nueva contraseña en' : 'Activá tu cuenta en'} alerta={Boolean(error)}
                 subtitulo={reset ? `Elegí una contraseña nueva para ${info.email}` : `${info.razonSocial ? `${info.razonSocial} · ` : ''}${info.email}`}>
      <ErrorAcceso titulo="Revisá la contraseña" error={error} />
      <Form onSubmit={enviar} onInput={() => error && setError(null)}>
        {/* Para que el gestor de contraseñas guarde la clave con este email (no se ve). */}
        <input type="email" name="email" value={info.email} autoComplete="username" readOnly tabIndex={-1} aria-hidden="true" style={{ display: 'none' }} />
        <label>
          Contraseña
          <div className="input-icon-wrap">
            <span className="input-icon"><Icon name="lock" /></span>
            <input type={ver ? 'text' : 'password'} name="password" required minLength={MINIMO} autoComplete="new-password" autoFocus />
            <button type="button" className="input-ver" onClick={() => setVer(v => !v)}
                    title={ver ? 'Ocultar contraseña' : 'Ver contraseña'} aria-label={ver ? 'Ocultar contraseña' : 'Ver contraseña'}>
              <Icon name={ver ? 'eyeOff' : 'eye'} />
            </button>
          </div>
        </label>
        <label>
          Repetila
          <div className="input-icon-wrap">
            <span className="input-icon"><Icon name="lock" /></span>
            <input type={ver ? 'text' : 'password'} name="repetir" required minLength={MINIMO} autoComplete="new-password" />
          </div>
        </label>
        <p className="login-ayuda login-ayuda-form">Al menos {MINIMO} caracteres. Una frase que te acuerdes es ideal.</p>
        <button type="submit" className="btn login-btn" disabled={enviando}>
          {enviando
            ? <><span className="spinner spinner-sm" /> Guardando…</>
            : <>{reset ? 'Guardar y entrar' : 'Activar mi cuenta'} <Icon name="arrowLeft" className="login-btn-flecha" /></>}
        </button>
      </Form>
    </MarcoAcceso>
  );
}
