import { useState } from 'react';
import Icon from './Icon.jsx';
import Form from './Form.jsx';
import { ErrorCarga } from './ui.jsx';
import { useAvisar } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { api, useApi } from '../lib/api.js';

// Tarjeta "Mercado Pago" de Integraciones: el Access Token de producción de la
// cuenta del negocio, pegado a mano (POST /mercadopago, igual que el Dashboard).
// Solo lee los cobros para el Dashboard (comisiones y neto reales).

function fechaHora(v) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString('es-AR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export default function MercadoPagoConexion({ clienteId }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/mercadopago`);
  const [cambiar, setCambiar] = useState(false);
  const conexion = data?.conexion;

  const desconectar = async () => {
    if (!(await confirmar({ titulo: 'Desconectar Mercado Pago', mensaje: 'Se borran los pagos guardados y la ganancia del Dashboard vuelve a usar el % de comisión de Costos.', boton: 'Desconectar' }))) return;
    try { avisar(await api(`/clientes/${clienteId}/mercadopago/desconectar`, { method: 'POST' })); reload(); } catch (err) { avisar(err); }
  };

  return (
    <div className="card integracion-card" id="mercado-pago">
      <div className="integracion-head">
        <div className="integracion-logo"><Icon name="wallet" /></div>
        <div>
          <h2>Mercado Pago</h2>
          <p>{conexion ? (conexion.nickname || conexion.email || 'Cuenta conectada') : 'Tus cobros reales: cuánto pagó cada cliente, la comisión y lo que te llegó'}</p>
        </div>
        {data && (
          <span className={`badge ${!conexion ? 'badge-neutral' : conexion.estado === 'error' ? 'badge-pendiente' : 'badge-activo'}`}>
            {!conexion ? 'Sin conectar' : conexion.estado === 'error' ? 'Requiere atención' : 'Conectado'}
          </span>
        )}
      </div>

      {error && !data ? <ErrorCarga error={error} onReintentar={reload} compacto />
        : !data ? <div style={{ padding: '1rem 0' }}><span className="skeleton" style={{ width: '60%' }} /></div>
          : !conexion ? (
            <>
              <p className="field-hint">Solo leemos tus cobros para el Dashboard. No podemos mover plata ni cobrar nada.</p>
              <TokenMp clienteId={clienteId} onListo={reload} />
            </>
          ) : (
            <>
              {conexion.estado === 'error' && conexion.ultimoError && <div className="alert alert-warning">{conexion.ultimoError}</div>}
              <ul className="tienda-datos">
                {conexion.email && <li><Icon name="mail" /> {conexion.email}</li>}
                <li><Icon name="clock" /> {conexion.ultimaSync ? `Cobros al día: ${fechaHora(conexion.ultimaSync)}` : 'Trayendo los cobros…'}</li>
              </ul>
              <div className="integracion-actions">
                <button type="button" className={`btn ${conexion.estado === 'error' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setCambiar(v => !v)}><Icon name="key" /> Cambiar token</button>
                <button type="button" className="btn btn-danger-outline" onClick={desconectar}>Desconectar</button>
              </div>
              {cambiar && (
                <div className="meta-manual-cambiar">
                  <TokenMp clienteId={clienteId} onListo={() => { setCambiar(false); reload(); }} />
                </div>
              )}
            </>
          )}
    </div>
  );
}

function TokenMp({ clienteId, onListo }) {
  const avisar = useAvisar();
  const [token, setToken] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [detalle, setDetalle] = useState('');

  const guardar = async () => {
    if (guardando) return;
    setGuardando(true);
    setDetalle('');
    try {
      avisar(await api(`/clientes/${clienteId}/mercadopago`, { method: 'POST', body: { token } }));
      setToken('');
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
        Access Token de producción
        <input type="password" value={token} onChange={e => setToken(e.target.value)} placeholder="APP_USR-…" autoComplete="off" required />
      </label>
      <details className="dash-ayuda-token">
        <summary>¿De dónde saco el Access Token?</summary>
        <ol>
          <li>Entrá a <strong>mercadopago.com.ar/developers</strong> con la cuenta de Mercado Pago del negocio (la que recibe los cobros) y tocá <strong>Integraciones</strong>, arriba a la derecha.</li>
          <li>Tocá <strong>Crear aplicación</strong> → <strong>Crear manualmente</strong>, elegí <strong>Checkout Pro</strong> y dejá <strong>Preferences</strong> como tipo de API.</li>
          <li>En la aplicación, andá a <strong>Credenciales</strong> → <strong>Producción</strong> → <strong>Activar ambiente de producción</strong> y completá los datos del negocio.</li>
          <li>Copiá el <strong>Access Token</strong> de producción (empieza con <code>APP_USR-</code>) y pegalo arriba.</li>
        </ol>
      </details>
      {detalle && <div className="alert alert-error">{detalle}</div>}
      <div className="integracion-actions">
        <button type="submit" className="btn btn-primary" disabled={guardando || !token.trim()}>
          {guardando ? <><span className="spinner spinner-sm" /> Probando conexión…</> : <><Icon name="plug" /> Conectar Mercado Pago</>}
        </button>
      </div>
    </Form>
  );
}
