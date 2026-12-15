import { useState } from 'react';
import Icon from './Icon.jsx';
import Form from './Form.jsx';
import { useAvisar } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { api, useApi } from '../lib/api.js';

// Tarjeta "Mail" de Integraciones: por defecto los mails del negocio (carritos
// abandonados…) salen del Gmail de Ryu Hub con el nombre del negocio; opcional,
// un paso a paso para que salgan de su propio Gmail (contraseña de aplicación,
// que se guarda cifrada). Ver docs/FUNCIONES.md › Mail de cada Cliente.

const LIMITE_GMAIL = 500;
const MAIL_RYU = 'ryuhub.info@gmail.com'; // GMAIL_USER del bot

export default function EmailConexion({ clienteId }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/email`);
  const [asistente, setAsistente] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const propio = data?.modo === 'gmail';

  const volverARyu = async () => {
    const ok = await confirmar({
      titulo: '¿Usar el mail de Ryu Hub?',
      mensaje: `Los mails van a salir desde ${MAIL_RYU} con el nombre de tu negocio, y olvidamos la contraseña de ${data.usuario}. Si querés, después la borrás también desde tu cuenta de Google.`,
      boton: 'Usar Ryu Hub',
    });
    if (!ok) return;
    try { avisar(await api(`/clientes/${clienteId}/email/ryu`, { method: 'POST', body: { nombreRemitente: data.nombreRemitente } })); } catch (err) { avisar(err); }
    reload();
  };

  const guardarNombre = async (e) => {
    const nombreRemitente = new FormData(e.currentTarget).get('nombreRemitente');
    setGuardando(true);
    try { avisar(await api(`/clientes/${clienteId}/email/ryu`, { method: 'POST', body: { nombreRemitente } })); } catch (err) { avisar(err); }
    setGuardando(false);
    reload();
  };

  return (
    <div className="card integracion-card wa-card" id="mail">
      <div className="integracion-head">
        <div className="integracion-logo"><Icon name="mail" /></div>
        <div>
          <h2>Mail</h2>
          <p>{!data ? 'Desde dónde salen los mails a tus clientes'
            : propio ? data.usuario
            : `Los mails a tus clientes salen desde ${MAIL_RYU} con el nombre de tu negocio`}</p>
        </div>
        {data && <span className={`badge ${propio ? 'badge-activo' : 'badge-neutral'}`}>{propio ? 'Tu Gmail' : 'Ryu Hub'}</span>}
      </div>

      {error && !data ? (
        <div className="alert alert-warning">No pudimos ver la configuración del mail. <button type="button" className="link-btn" onClick={reload}>Reintentar</button></div>
      ) : !data ? (
        <div style={{ padding: '1rem 0' }}><span className="skeleton" style={{ width: '60%' }} /></div>
      ) : asistente ? (
        <AsistenteGmail clienteId={clienteId} data={data} onListo={() => { setAsistente(false); reload(); }} onCancelar={() => setAsistente(false)} />
      ) : propio ? (
        <>
          {data.ultimoError && (
            <div className="alert alert-warning">
              {data.ultimoError} Mientras tanto, los mails salen desde Ryu Hub.
              <div><button type="button" className="btn btn-primary" style={{ marginTop: '0.6rem' }} onClick={() => setAsistente(true)}><Icon name="key" /> Cargar contraseña nueva</button></div>
            </div>
          )}
          <div className="integracion-stats">
            <div className="integracion-stat"><span>Cuenta</span><strong style={{ fontSize: '0.92rem', overflowWrap: 'anywhere' }}>{data.usuario}</strong></div>
            <div className="integracion-stat"><span>Remitente</span><strong style={{ fontSize: '0.92rem' }}>{data.nombreRemitente || data.razonSocial || '-'}</strong></div>
            <div className="integracion-stat"><span>Enviados hoy</span><strong>{data.enviadosHoy ?? 0}<small className="field-hint"> / {LIMITE_GMAIL}</small></strong></div>
          </div>
          <div className="integracion-actions">
            <button type="button" className="btn btn-outline" onClick={() => setAsistente(true)}><Icon name="key" /> Cambiar contraseña</button>
            <button type="button" className="btn btn-danger-outline" onClick={volverARyu}>Usar el mail de Ryu Hub</button>
          </div>
        </>
      ) : (
        <>
          <Form onSubmit={guardarNombre} className="mail-remitente">
            <label>Nombre del remitente <span className="field-hint">(lo que ve tu cliente en "De:")</span>
              <div className="integracion-form">
                <input type="text" name="nombreRemitente" maxLength={100} defaultValue={data.nombreRemitente || ''} placeholder={data.razonSocial || 'Mi Tienda'} />
                <button type="submit" className="btn btn-outline" disabled={guardando}><Icon name="save" /> Guardar</button>
              </div>
            </label>
          </Form>
          <p className="field-hint">
            {data.emailNegocio ? <>Si tu cliente responde, el mail te llega a <strong>{data.emailNegocio}</strong>. No tenés que configurar nada más.</> : <>No tenés que configurar nada más.</>}
          </p>
          {!data.envioHabilitado && <div className="alert alert-info">El envío de mails todavía no está habilitado en tu cuenta.</div>}
          <details className="ayuda">
            <summary>¿Querés que salgan desde tu propio Gmail?</summary>
            <p>Es opcional. Tus clientes ven tu dirección y las respuestas te llegan directo. Lleva unos 3 minutos y necesitás tener la verificación en dos pasos de Google.</p>
            <button type="button" className="btn btn-primary" style={{ marginTop: '0.75rem' }} onClick={() => setAsistente(true)} disabled={!data.envioHabilitado}>
              <Icon name="mail" /> Usar mi Gmail
            </button>
          </details>
        </>
      )}
    </div>
  );
}

function AsistenteGmail({ clienteId, data, onListo, onCancelar }) {
  const avisar = useAvisar();
  const [paso, setPaso] = useState(data.modo === 'gmail' ? 3 : 1);
  const [enviando, setEnviando] = useState(false);

  const enviar = async (e) => {
    const f = new FormData(e.currentTarget);
    setEnviando(true);
    try {
      avisar(await api(`/clientes/${clienteId}/email/gmail`, {
        method: 'POST',
        body: { usuario: f.get('usuario'), password: f.get('password'), nombreRemitente: f.get('nombreRemitente') },
      }));
      onListo();
    } catch (err) {
      avisar(err);
      setEnviando(false);
    }
  };

  return (
    <div className="mail-asistente">
      <ol className="pasos-conexion">
        {['Verificación en 2 pasos', 'Contraseña de aplicación', 'Probar y guardar'].map((t, i) => (
          <li key={t} className={paso === i + 1 ? 'activo' : ''}><span>{paso > i + 1 ? '✓' : i + 1}</span>{t}</li>
        ))}
      </ol>

      {paso === 1 && (
        <div className="mail-paso">
          <p>Google solo deja que otra app mande mails con tu cuenta si tenés activada la <strong>verificación en dos pasos</strong>.</p>
          <ol>
            <li>Abrí la página de Google con el botón de abajo (entrá con el Gmail que querés usar).</li>
            <li>Si dice <strong>"La verificación en 2 pasos está activada"</strong>, ya está: seguí al paso 2.</li>
            <li>Si no, tocá <strong>"Activar la verificación en 2 pasos"</strong> y seguí los pasos (te pide tu celular).</li>
          </ol>
          <div className="integracion-actions">
            <a className="btn btn-outline" href="https://myaccount.google.com/signinoptions/twosv" target="_blank" rel="noopener noreferrer"><Icon name="externalLink" /> Abrir Google</a>
            <button type="button" className="btn btn-primary" onClick={() => setPaso(2)}>Ya la tengo activada <Icon name="arrowRight" /></button>
            <button type="button" className="btn btn-outline" onClick={onCancelar}>Cancelar</button>
          </div>
        </div>
      )}

      {paso === 2 && (
        <div className="mail-paso">
          <p>Ahora creá una <strong>contraseña de aplicación</strong>: es una clave solo para Ryu Hub, distinta de la de tu Gmail, que podés borrar cuando quieras.</p>
          <ol>
            <li>Abrí la página de contraseñas de aplicación con el botón de abajo.</li>
            <li>En <strong>"Nombre de la app"</strong> escribí <strong>Ryu Hub</strong> y tocá <strong>Crear</strong>.</li>
            <li>Google te muestra una clave de <strong>16 letras</strong> en un recuadro amarillo. Copiala: la vas a pegar en el paso 3 (Google no la vuelve a mostrar).</li>
          </ol>
          <p className="field-hint">¿No aparece la página? Revisá que la verificación en dos pasos esté activada. Si tu Gmail es de una empresa (Google Workspace), puede que el administrador tenga que habilitarlo.</p>
          <div className="integracion-actions">
            <a className="btn btn-outline" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer"><Icon name="externalLink" /> Crear contraseña de aplicación</a>
            <button type="button" className="btn btn-primary" onClick={() => setPaso(3)}>Ya la copié <Icon name="arrowRight" /></button>
            <button type="button" className="btn btn-outline" onClick={() => setPaso(1)}><Icon name="arrowLeft" /> Atrás</button>
          </div>
        </div>
      )}

      {paso === 3 && (
        <Form onSubmit={enviar} className="mail-paso">
          <label>Tu Gmail
            <input type="email" name="usuario" required maxLength={200} autoComplete="off" defaultValue={data.usuario || ''} placeholder="mitienda@gmail.com" />
          </label>
          <label>Contraseña de aplicación <span className="field-hint">(las 16 letras; con o sin espacios)</span>
            <input type="password" name="password" required autoComplete="new-password" maxLength={40} placeholder="abcd efgh ijkl mnop" spellCheck="false" />
          </label>
          <label>Nombre del remitente <span className="field-hint">(opcional)</span>
            <input type="text" name="nombreRemitente" maxLength={100} defaultValue={data.nombreRemitente || ''} placeholder={data.razonSocial || 'Mi Tienda'} />
          </label>
          <p className="field-hint">Al guardar te mandamos un mail de prueba a esa misma cuenta. La contraseña se guarda cifrada y nadie la puede ver, ni siquiera vos desde acá.</p>
          <div className="integracion-actions">
            <button type="submit" className="btn btn-primary" disabled={enviando}>
              {enviando ? <><span className="spinner spinner-sm" /> Probando…</> : <><Icon name="send" /> Probar y guardar</>}
            </button>
            <button type="button" className="btn btn-outline" onClick={() => (data.modo === 'gmail' ? onCancelar() : setPaso(2))} disabled={enviando}>
              {data.modo === 'gmail' ? 'Cancelar' : <><Icon name="arrowLeft" /> Atrás</>}
            </button>
          </div>
        </Form>
      )}
    </div>
  );
}
