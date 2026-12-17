import { useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import Form from './Form.jsx';
import { ErrorCarga } from './ui.jsx';
import { useAvisar } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { api, useApi } from '../lib/api.js';

// Tarjeta "Microsoft Clarity" de Integraciones: el token de la Data Export API del
// proyecto de Clarity que tiene instalada la tienda. Con eso RyuHub guarda una
// foto por día y la muestra en Experiencia Web (docs/FUNCIONES.md › Microsoft Clarity).

function fechaHora(v) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString('es-AR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export default function ClarityConexion({ clienteId }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/clarity`);
  const [cambiar, setCambiar] = useState(false);
  const conexion = data?.conexion;
  const problema = conexion && conexion.estado !== 'activa';

  const desconectar = async () => {
    if (!(await confirmar({ titulo: 'Desconectar Clarity', mensaje: 'Se deja de guardar la foto de cada día. Lo que ya se guardó sigue en Experiencia Web.', boton: 'Desconectar' }))) return;
    try { avisar(await api(`/clientes/${clienteId}/clarity/desconectar`, { method: 'POST' })); reload(); } catch (err) { avisar(err); }
  };

  return (
    <div className="card integracion-card" id="clarity">
      <div className="integracion-head">
        <div className="integracion-logo"><Icon name="mousePointer" /></div>
        <div>
          <h2>Microsoft Clarity</h2>
          <p>Cómo se mueven los visitantes en tu tienda y en qué páginas se traban. Es gratis.</p>
        </div>
        {data && (
          <span className={`badge ${!conexion ? 'badge-neutral' : problema ? 'badge-pendiente' : 'badge-activo'}`}>
            {!conexion ? 'Sin conectar' : problema ? 'Requiere atención' : 'Conectado'}
          </span>
        )}
      </div>

      {error && !data ? <ErrorCarga error={error} onReintentar={reload} compacto />
        : !data ? <div style={{ padding: '1rem 0' }}><span className="skeleton" style={{ width: '60%' }} /></div>
          : !conexion ? (
            <>
              <p className="field-hint">Clarity graba lo que hacen los visitantes en tu tienda. Acá traemos el resumen de cada día; las grabaciones y los mapas de calor se miran en Clarity.</p>
              <TokenClarity clienteId={clienteId} onListo={reload} />
            </>
          ) : (
            <>
              {problema && conexion.ultimoError && <div className="alert alert-warning">{conexion.ultimoError}</div>}
              <ul className="tienda-datos">
                <li><Icon name="clock" /> {conexion.ultimaSync ? `Última foto: ${fechaHora(conexion.ultimaSync)}` : 'Trayendo la primera foto…'}</li>
                <li><Icon name="trendingUp" /> <Link to="/experiencia-web">Ver Experiencia Web</Link></li>
              </ul>
              <div className="integracion-actions">
                <button type="button" className={`btn ${conexion.estado === 'invalida' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setCambiar(v => !v)}><Icon name="key" /> Cambiar token</button>
                <button type="button" className="btn btn-danger-outline" onClick={desconectar}>Desconectar</button>
              </div>
              {cambiar && (
                <div className="meta-manual-cambiar">
                  <TokenClarity clienteId={clienteId} onListo={() => { setCambiar(false); reload(); }} />
                </div>
              )}
            </>
          )}
    </div>
  );
}

function TokenClarity({ clienteId, onListo }) {
  const avisar = useAvisar();
  const [token, setToken] = useState('');
  const [proyecto, setProyecto] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [detalle, setDetalle] = useState('');

  const guardar = async () => {
    if (guardando) return;
    setGuardando(true);
    setDetalle('');
    try {
      avisar(await api(`/clientes/${clienteId}/clarity`, { method: 'POST', body: { token, proyecto } }));
      setToken('');
      setProyecto('');
      onListo?.();
    } catch (err) {
      setDetalle(err.data?.detalle || '');
      avisar(err);
    }
    setGuardando(false);
  };

  return (
    <Form onSubmit={guardar} className="meta-form meta-manual">
      <label>
        Token de la API de Clarity
        <input type="password" value={token} onChange={e => setToken(e.target.value)} placeholder="eyJ…" autoComplete="off" required />
      </label>
      <label>
        Link del proyecto <span className="muted">(opcional, para abrir las grabaciones desde acá)</span>
        <input type="text" value={proyecto} onChange={e => setProyecto(e.target.value)} placeholder="https://clarity.microsoft.com/projects/view/…" autoComplete="off" />
      </label>
      <details className="dash-ayuda-token">
        <summary>¿Cómo lo instalo y de dónde saco el token?</summary>
        <ol>
          <li>Entrá a <strong>clarity.microsoft.com</strong>, creá una cuenta gratis y un proyecto nuevo con la dirección de tu tienda.</li>
          <li>Instalalo en la tienda: en <strong>Shopify</strong>, con la app oficial <strong>Microsoft Clarity</strong> de la tienda de apps; en <strong>Tiendanube</strong> u otra, copiá el código que te da Clarity (<strong>Settings › Setup</strong>) y pegalo en la sección de códigos externos de tu tienda.</li>
          <li>En el proyecto de Clarity andá a <strong>Settings › Data Export</strong> y tocá <strong>Generate new API token</strong> (lo puede hacer el administrador del proyecto). Copialo: se muestra una sola vez.</li>
          <li>Pegalo arriba. Opcional: copiá la dirección de cualquier pantalla del proyecto en Clarity y pegala en "Link del proyecto".</li>
        </ol>
        <p className="muted">Clarity deja hacer 10 consultas por día y solo da las últimas 24 horas: por eso guardamos una foto cada noche y la historia se arma desde que conectás.</p>
      </details>
      {detalle && <div className="alert alert-error">{detalle}</div>}
      <div className="integracion-actions">
        <button type="submit" className="btn btn-primary" disabled={guardando || !token.trim()}>
          {guardando ? <><span className="spinner spinner-sm" /> Probando conexión…</> : <><Icon name="plug" /> Conectar Clarity</>}
        </button>
      </div>
    </Form>
  );
}
