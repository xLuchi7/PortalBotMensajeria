import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import { useAvisar } from './Toasts.jsx';
import { useAuth } from '../lib/auth.jsx';
import { api, useApi } from '../lib/api.js';
import { cargarFacebook, embeddedSignup } from '../lib/facebook.js';

// Tarjeta "WhatsApp" de Integraciones: el Cliente conecta su número solo, con el
// Embedded Signup de Meta. Ver docs/FUNCIONES.md › WhatsApp en un click.

const CALIDAD = {
  GREEN: ['Alta'],
  YELLOW: ['Media'],
  RED: ['Baja'],
};

export default function WhatsAppConexion({ clienteId, onCambio }) {
  const { usuario } = useAuth();
  const avisar = useAvisar();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/whatsapp`);
  const [sdkListo, setSdkListo] = useState(false);
  const [conectando, setConectando] = useState(false);
  const [coexistencia, setCoexistencia] = useState(false);
  const [mostrarConexion, setMostrarConexion] = useState(false);

  const conexion = data?.conexion;
  const configurado = data?.configurado;
  // El SDK se carga apenas se sabe que se va a usar: FB.login tiene que correr
  // directo en el clic o el navegador bloquea el popup.
  const necesitaSdk = Boolean(configurado && (!conexion || mostrarConexion || conexion.estado === 'pendiente'));

  useEffect(() => {
    if (!necesitaSdk || sdkListo) return;
    let vivo = true;
    cargarFacebook({ appId: data.appId, version: data.apiVersion })
      .then(() => { if (vivo) setSdkListo(true); })
      .catch(err => { if (vivo) avisar(err); });
    return () => { vivo = false; };
  }, [necesitaSdk, sdkListo, data, avisar]);

  // Desde Primeros pasos se llega con /integraciones#whatsapp.
  const cargado = Boolean(data);
  useEffect(() => {
    if (cargado && window.location.hash === '#whatsapp') {
      document.getElementById('whatsapp')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [cargado]);

  const conectar = () => {
    setConectando(true);
    embeddedSignup({ configId: data.configId, coexistencia })
      .then(datos => api(`/clientes/${clienteId}/whatsapp/conectar`, { method: 'POST', body: { ...datos, coexistencia } }))
      .then((r) => {
        avisar(r);
        setMostrarConexion(false);
        reload();
        onCambio?.();
      })
      .catch((err) => { if (!err.cancelado) avisar(err); })
      .finally(() => setConectando(false));
  };

  const head = (
    <div className="integracion-head">
      <div className="integracion-logo"><Icon name="message" /></div>
      <div>
        <h2>WhatsApp</h2>
        <p>{conexion
          ? [conexion.nombreVerificado, conexion.telefono && `+${conexion.telefono}`].filter(Boolean).join(' · ') || 'Número conectado'
          : 'El número con el que el bot atiende a tus clientes'}</p>
      </div>
      {conexion && (conexion.estado === 'pendiente'
        ? <span className="badge badge-pendiente">Falta activar</span>
        : <span className="badge badge-activo">Conectado</span>)}
    </div>
  );

  if (error && !data) {
    return (
      <div className="card integracion-card wa-card" id="whatsapp">
        {head}
        <div className="alert alert-warning">No pudimos ver el estado de tu WhatsApp. <button type="button" className="link-btn" onClick={reload}>Reintentar</button></div>
      </div>
    );
  }

  return (
    <div className="card integracion-card wa-card" id="whatsapp">
      {head}

      {data?.faltaClave && configurado && usuario.rol === 'admin' && (
        <div className="alert alert-warning">Solo admin: falta <code>TOKEN_ENC_KEY</code> (la misma en el portal y en el bot). Sin eso, el bot manda con el token global en vez del token propio de cada número.</div>
      )}

      {!data ? (
        <div style={{ padding: '1rem 0' }}><span className="skeleton" style={{ width: '70%' }} /><br /><span className="skeleton" style={{ width: '45%', marginTop: '0.6rem' }} /></div>
      ) : conexion && !mostrarConexion ? (
        <Conectado conexion={conexion} sdkListo={sdkListo} conectando={conectando}
                   onReconectar={conectar} onOtroNumero={() => setMostrarConexion(true)} />
      ) : !configurado ? (
        <div className="alert alert-info">
          {usuario.rol === 'admin'
            ? <>Falta configurar el Embedded Signup en Railway: <code>META_APP_ID</code>, <code>META_APP_SECRET</code> y <code>META_WHATSAPP_CONFIG_ID</code>.</>
            : <>La conexión de WhatsApp se está habilitando. Te avisamos apenas esté lista.</>}
        </div>
      ) : (
        <>
          <ol className="pasos-conexion">
            <li className="activo"><span>1</span>Tocá Conectar</li>
            <li><span>2</span>Elegí tu número en Meta</li>
            <li><span>3</span>¡Listo!</li>
          </ol>

          <label className="check-row">
            <input type="checkbox" checked={coexistencia} onChange={e => setCoexistencia(e.target.checked)} />
            <span>Ya uso este número en la app <strong>WhatsApp Business</strong> del celular y quiero seguir usándola</span>
          </label>

          <div className="integracion-actions" style={{ marginTop: '1rem' }}>
            <button type="button" className="btn btn-primary" onClick={conectar} disabled={!sdkListo || conectando}>
              {conectando ? <><span className="spinner spinner-sm" /> Conectando…</>
                : !sdkListo ? <><span className="spinner spinner-sm" /> Preparando…</>
                : <><Icon name="plug" /> Conectar WhatsApp</>}
            </button>
            {mostrarConexion && (
              <button type="button" className="btn btn-outline" onClick={() => setMostrarConexion(false)} disabled={conectando}>Cancelar</button>
            )}
          </div>

          <details className="ayuda" style={{ marginTop: '1rem' }}>
            <summary>¿Qué necesito?</summary>
            <ul>
              <li>Una cuenta de <strong>Facebook</strong> (la tuya personal sirve: no publicamos nada).</li>
              <li>Un número de teléfono que pueda recibir un SMS o una llamada para verificarlo.</li>
              <li>Si el número está en el WhatsApp <strong>común</strong>, primero borrá esa cuenta desde la app (Ajustes › Cuenta › Eliminar cuenta). Si está en <strong>WhatsApp Business</strong>, tildá la opción de arriba y lo seguís usando en el celular.</li>
            </ul>
          </details>
          <details className="ayuda">
            <summary>¿Qué pasa al conectar?</summary>
            <p>Se abre una ventana de Meta donde elegís (o creás) tu negocio y tu número. Al terminar, el bot empieza a responder en ese número y creamos solas las plantillas que usa el sistema (avisos de compra, envío, carritos y alertas). Meta las revisa en unos minutos.</p>
          </details>
          <details className="ayuda">
            <summary>¿Cuánto cuesta?</summary>
            <p>Responder a tus clientes dentro de las 24 h de su último mensaje es gratis. Los mensajes que inicia tu negocio (plantillas) los cobra Meta según la categoría; se pagan con la tarjeta que cargues en tu cuenta de WhatsApp Business.</p>
          </details>
        </>
      )}
    </div>
  );
}

function Conectado({ conexion, sdkListo, conectando, onReconectar, onOtroNumero }) {
  const calidad = CALIDAD[conexion.calidad];
  const conectadoEn = conexion.conectadoEn
    ? new Date(conexion.conectadoEn).toLocaleDateString('es-AR', { dateStyle: 'medium' })
    : null;

  return (
    <>
      {conexion.estado === 'pendiente' && (
        <div className="alert alert-warning">
          Tu número quedó conectado pero Meta no lo activó todavía{conexion.ultimoError ? `: ${conexion.ultimoError}` : '.'}
          <div>
            <button type="button" className="btn btn-primary" style={{ marginTop: '0.6rem' }} disabled={!sdkListo || conectando} onClick={onReconectar}>
              {conectando ? <><span className="spinner spinner-sm" /> Conectando…</> : <><Icon name="refresh" /> Volver a conectar</>}
            </button>
          </div>
        </div>
      )}

      <div className="integracion-stats">
        <div className="integracion-stat"><span>Número</span><strong style={{ fontSize: '0.95rem' }}>{conexion.telefono ? `+${conexion.telefono}` : '-'}</strong></div>
        <div className="integracion-stat"><span>Calidad</span><strong className={calidad ? `wa-calidad-${conexion.calidad}` : undefined}>{calidad ? calidad[0] : '-'}</strong></div>
        <div className="integracion-stat"><span>{conexion.propia ? 'Conectado el' : 'Conexión'}</span><strong style={{ fontSize: '0.9rem' }}>{conexion.propia ? (conectadoEn || '-') : 'Hecha por Ryu'}</strong></div>
      </div>

      {conexion.coexistencia && (
        <p className="field-hint">Seguís usando este número en la app WhatsApp Business del celular: lo que respondas ahí también lo ve el cliente.</p>
      )}

      <div className="integracion-actions">
        <Link to="/plantillas" className="btn btn-primary"><Icon name="fileText" /> Plantillas</Link>
        {conexion.wabaId && (
          <a href={`https://business.facebook.com/wa/manage/home/?waba_id=${encodeURIComponent(conexion.wabaId)}`} target="_blank" rel="noopener noreferrer" className="btn btn-outline">
            <Icon name="externalLink" /> Abrir en Meta
          </a>
        )}
        <button type="button" className="btn btn-outline" onClick={onOtroNumero}>Conectar otro número</button>
      </div>
    </>
  );
}
