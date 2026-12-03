import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Form from '../components/Form.jsx';
import { api } from '../lib/api.js';
import { ErrorAcceso, MarcoAcceso } from './Login.jsx';

// "¿Te olvidaste la contraseña?": se pide el email y, si existe, le llega un
// link (/recuperar/:token) para elegir una nueva. La respuesta es siempre la
// misma, exista o no el email (así no se puede averiguar quién tiene cuenta).
export default function Recuperar() {
  const [enviado, setEnviado] = useState(null);
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => { document.title = 'Recuperar contraseña — Ryu Hub'; }, []);

  const enviar = async (e) => {
    const email = String(new FormData(e.currentTarget).get('email') || '').trim();
    setEnviando(true);
    setError(null);
    try {
      await api('/publico/recuperar', { method: 'POST', body: { email } });
      setEnviado(email);
    } catch (err) {
      setError(err.message);
    }
    setEnviando(false);
  };

  if (enviado) {
    return (
      <MarcoAcceso titulo="Revisá tu mail" subtitulo={enviado}>
        <div className="login-ok">
          <span className="login-ok-icono"><Icon name="mail" /></span>
          <p>Si ese email tiene una cuenta, te llega un link para elegir una contraseña nueva. Vence en 1 hora.
            Mirá también en Spam o Promociones.</p>
        </div>
        <p className="login-ayuda"><Link to="/login">Volver a ingresar</Link></p>
      </MarcoAcceso>
    );
  }

  return (
    <MarcoAcceso titulo="Recuperá tu acceso a" subtitulo="Te mandamos un link para elegir una contraseña nueva" alerta={Boolean(error)}>
      <ErrorAcceso titulo="No pudimos mandar el link" error={error} />
      <Form onSubmit={enviar}>
        <label>
          Email
          <div className="input-icon-wrap">
            <span className="input-icon"><Icon name="mail" /></span>
            <input type="email" name="email" required autoFocus autoComplete="username" placeholder="vos@tunegocio.com" />
          </div>
        </label>
        <button type="submit" className="btn login-btn" disabled={enviando}>
          {enviando ? <><span className="spinner spinner-sm" /> Enviando…</> : <>Mandarme el link <Icon name="arrowLeft" className="login-btn-flecha" /></>}
        </button>
      </Form>
      <p className="login-ayuda"><Link to="/login">Volver a ingresar</Link></p>
    </MarcoAcceso>
  );
}
