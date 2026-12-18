import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { CargaRyu, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';

// "Autorizar a un asistente de IA" (Claude, ChatGPT, Gemini, Grok…): acá llega el navegador desde la IA (GET /oauth/authorize
// redirige con los mismos parámetros). Con la sesión del portal se elige Permitir
// o Cancelar y se vuelve a la IA con el código (o con access_denied).
// Ver docs/FUNCIONES.md › Asistentes de IA (MCP).

const PARAMETROS = ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'];

export default function Autorizar() {
  useTitulo('Conectar asistente de IA');
  const [params] = useSearchParams();
  const { usuario } = useAuth();
  const avisar = useAvisar();
  const pedido = useMemo(() => Object.fromEntries(PARAMETROS.filter(k => params.has(k)).map(k => [k, params.get(k)])), [params]);
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(null); // 'permitir' | 'cancelar'

  useEffect(() => {
    const q = new URLSearchParams(pedido).toString();
    api(`/oauth/solicitud?${q}`).then(setInfo).catch(err => setError(err.message));
  }, [pedido]);

  const responder = async (permitir) => {
    if (enviando) return;
    setEnviando(permitir ? 'permitir' : 'cancelar');
    try {
      const r = await api('/oauth/autorizar', { method: 'POST', body: { ...pedido, permitir } });
      window.location.assign(r.redirect);
    } catch (err) {
      avisar(err);
      setEnviando(null);
    }
  };

  const puedeActuar = info?.nivel >= 2;
  // El nombre lo pone la app al registrarse: lo que vale es a dónde vuelve (mcpOAuthService.origenDe).
  const origen = info?.origen;
  const bloqueada = origen?.tipo === 'suplantacion';

  return (
    <div className="autorizar-shell tema-noche">
      <header className="autorizar-marca" aria-label="Ryu Hub">
        <img src="/brand/ryu-dragon-medio.svg" alt="" width="34" height="34" />
        <span className="login-palabra" aria-hidden="true"><b>Ryu</b><i>Hub</i></span>
        <span className="login-kanji" lang="ja" aria-hidden="true">竜</span>
      </header>

      <main className="autorizar-tarjeta">
        <div className="autorizar-sellos" aria-hidden="true">
          <span className="autorizar-sello"><Icon name="bot" /></span>
          <span className="autorizar-enlace"><Icon name="link" /></span>
          <span className="autorizar-sello is-ryu"><img src="/brand/ryu-dragon-medio.svg" alt="" /></span>
        </div>

        {error ? (
          <>
            <h1>No pudimos conectar</h1>
            <div className="alert alert-error">{error}</div>
            <p className="muted">Volvé a tu asistente de IA y tocá <strong>Conectar</strong> otra vez en el conector de Ryu Hub.</p>
            <div className="autorizar-acciones"><Link to="/" className="btn btn-outline">Ir al portal</Link></div>
          </>
        ) : !info ? (
          <div className="autorizar-cargando"><CargaRyu texto="Revisando el pedido…" /></div>
        ) : (
          <>
            <h1>{info.app} quiere conectarse{info.cliente ? <> a <span className="autorizar-negocio">{info.cliente}</span></> : null}</h1>
            <p className="autorizar-cuenta">
              {info.app} va a entrar con tu usuario, <strong>{info.email}</strong>, y con los permisos de tu perfil.
            </p>

            {origen && (
              <p className={`autorizar-destino is-${origen.tipo}`}>
                <Icon name={origen.tipo === 'conocida' ? 'shieldCheck' : origen.tipo === 'local' ? 'link' : 'alertTriangle'} />
                <span>Al permitir volvés a <strong>{origen.destino}</strong>{origen.tipo === 'conocida' ? <>: es de {origen.marca}.</> : '.'}</span>
              </p>
            )}

            {bloqueada ? (
              <div className="alert alert-error">
                <strong>No la conectes.</strong> Dice ser {origen.marca}, pero te devuelve a <strong>{origen.destino}</strong>, que no es de {origen.marca}: alguien puede estar haciéndose pasar por tu asistente de IA para entrar a tu cuenta. Cerrá esta pestaña y conectá {origen.marca} solo desde su propia página.
              </div>
            ) : origen?.tipo === 'desconocida' && !info.motivo ? (
              <div className="alert alert-warning">
                <strong>Revisá que sea tuya.</strong> {origen.destino} no es de Claude, ChatGPT, Gemini, Grok ni Perplexity. Permití solo si vos mismo estás conectando esa app: quien reciba el permiso va a poder ver tu negocio como vos.
              </div>
            ) : null}

            {bloqueada ? null : info.motivo ? (
              <div className="alert alert-warning">{info.motivo}</div>
            ) : (
              <ul className="autorizar-lista">
                <li><Icon name="eye" /><span><strong>Consultar</strong> los datos de las secciones que tu perfil puede ver: chats, ventas, pedidos, artículos, reclamos…</span></li>
                {puedeActuar
                  ? <li><Icon name="edit" /><span><strong>Hacer cambios</strong> donde tu perfil puede editar, como responder un chat o cambiar el estado de un reclamo. Te pregunta antes.</span></li>
                  : <li><Icon name="lock" /><span><strong>No va a poder cambiar nada</strong>: tu perfil le da solo permiso para consultar.</span></li>}
                <li><Icon name="power" /><span>Lo desconectás cuando quieras desde <strong>Integraciones › Asistentes de IA</strong>.</span></li>
              </ul>
            )}

            <div className="autorizar-acciones">
              <button type="button" className="btn btn-outline" onClick={() => responder(false)} disabled={Boolean(enviando)}>
                {enviando === 'cancelar' ? <><span className="spinner spinner-sm" /> Volviendo…</> : 'Cancelar'}
              </button>
              {!info.motivo && !bloqueada && (
                <button type="button" className="btn btn-primary" onClick={() => responder(true)} disabled={Boolean(enviando)}>
                  {enviando === 'permitir' ? <><span className="spinner spinner-sm" /> Conectando…</> : <><Icon name="check" /> Permitir</>}
                </button>
              )}
            </div>
          </>
        )}
      </main>

      <footer className="autorizar-pie">Conectado como {usuario.email}</footer>
    </div>
  );
}
