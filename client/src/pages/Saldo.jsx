import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Form from '../components/Form.jsx';
import Modal from '../components/Modal.jsx';
import { CargaFlotante, CargaRyu, Empty, ErrorCarga, PageHead, PageHelp, Pagination, Stat, Stats, TablaCargando, paginaDe, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { api, useApi } from '../lib/api.js';
import { useAuth, useClienteId } from '../lib/auth.jsx';
import { useEnVivo } from '../lib/eventos.jsx';
import { dolares, fecha, plata } from '../lib/format.js';
import { nivelDe, EDITAR } from '../lib/permisos.js';

// Saldo de IA (docs/FUNCIONES.md › Saldo de IA): lo que queda para que responda el
// asistente, recargas con Mercado Pago y el historial. El admin además prende el
// cobro, cambia el margen y carga saldo a mano.
const ESTADO_MOV = {
  acreditada: ['Acreditada', 'badge-activo'],
  pendiente: ['Pendiente', 'badge-pendiente'],
  rechazada: ['Rechazada', 'badge-inactivo'],
};

export default function Saldo() {
  useTitulo('Saldo de IA');
  const clienteId = useClienteId();
  const { usuario, permisos } = useAuth();
  const esAdmin = usuario?.rol === 'admin';
  const puedeRecargar = nivelDe(permisos, 'saldo') >= EDITAR;
  const [params, setParams] = useSearchParams();
  const avisar = useAvisar();

  const resumen = useApi(`/clientes/${clienteId}/saldo`);
  const movs = useApi(`/clientes/${clienteId}/saldo/movimientos?page=${paginaDe(params)}`);
  const recargar = () => { resumen.reload(); movs.reload(); };
  useEnVivo(['saldo'], recargar);

  // Vuelta de Mercado Pago (?recarga=ID&payment_id=…): se confirma sin esperar el webhook.
  const verificada = useRef(false);
  useEffect(() => {
    const recarga = params.get('recarga');
    if (!recarga || verificada.current) return;
    verificada.current = true;
    const pagoId = params.get('payment_id') || params.get('collection_id') || '';
    const limpiar = () => setParams(p => { ['recarga', 'payment_id', 'collection_id', 'collection_status', 'status', 'external_reference', 'payment_type', 'merchant_order_id', 'preference_id', 'site_id', 'processing_mode', 'merchant_account_id'].forEach(k => p.delete(k)); return p; }, { replace: true });
    if (!pagoId || params.get('status') === 'null') { avisar({ ok: false, tipo: 'warning', mensaje: 'No Se Completó El Pago' }); limpiar(); return; }
    api(`/clientes/${clienteId}/saldo/recarga/${encodeURIComponent(recarga)}/verificar`, { method: 'POST', body: { pagoId } })
      .then(r => { avisar(r); recargar(); })
      .catch(avisar)
      .finally(limpiar);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const s = resumen.data;
  return (
    <>
      <PageHead icono="wallet" titulo="Saldo de IA"
                sub="Lo que queda para que el asistente responda. Cada respuesta descuenta lo que cuesta; recargás cuando quieras." />

      <PageHelp titulo="¿Cómo funciona el saldo?">
        <p>Cada vez que el asistente responde un mensaje usa inteligencia artificial, y eso tiene un costo según lo largo de la conversación.
          Ese costo se descuenta de tu saldo, en dólares. Una respuesta típica cuesta unos centavos de dólar.</p>
        <p>Recargás con Mercado Pago (en pesos, a la cotización del día) y el saldo se acredita apenas se aprueba el pago.
          Si se termina, el asistente deja de responder y los chats nuevos pasan a <strong>Atención Humana</strong> hasta que recargues.</p>
      </PageHelp>

      {resumen.error && !s ? <div className="card"><ErrorCarga error={resumen.error} onReintentar={resumen.reload} /></div> : (
        <>
          {s?.estado === 'agotado' && (
            <div className="alert alert-error"><Icon name="alertTriangle" /> Se terminó el saldo: el asistente no está respondiendo. Recargá para que vuelva a atender.</div>
          )}
          {s?.estado === 'bajo' && (
            <div className="alert alert-warning"><Icon name="alertTriangle" /> Te queda poco saldo. Recargá antes de que el asistente deje de responder.</div>
          )}

          <Stats>
            <Stat icono="wallet" tono={s?.estado === 'agotado' ? 'danger' : s?.estado === 'bajo' ? 'warning' : 'success'} cargando={!s}
                  valor={s ? dolares(Math.max(s.saldoUsd, 0)) : '…'} texto="Saldo disponible" />
            <Stat icono="messages" tono="primary" cargando={!s}
                  valor={s?.respuestasRestantes != null ? `≈ ${s.respuestasRestantes.toLocaleString('es-AR')}` : '—'} texto="Respuestas que alcanzan" />
            <Stat icono="clock" tono="info" cargando={!s} valor={s ? dolares(s.consumoHoyUsd) : '…'} texto="Consumido hoy" />
            <Stat icono="trendingUp" tono="primary" cargando={!s}
                  valor={s ? dolares(s.consumo30Usd) : '…'} texto={s ? `Últimos 30 días · ${s.respuestas30.toLocaleString('es-AR')} respuestas` : 'Últimos 30 días'} />
          </Stats>

          <div className="saldo-grilla">
            {puedeRecargar && <Recargar saldo={s} clienteId={clienteId} alPagar={recargar} />}
            {esAdmin && s && <AdminSaldo saldo={s} clienteId={clienteId} alGuardar={recargar} />}
          </div>
        </>
      )}

      <div className={`card ${movs.loading && movs.data && !movs.cambiando ? 'is-loading' : ''}`}>
        <h3 className="saldo-tabla-titulo">Recargas y movimientos</h3>
        <CargaFlotante enTarjeta visible={movs.cambiando} titulo="Buscando tus movimientos" />
        {movs.error && !movs.data ? <ErrorCarga error={movs.error} onReintentar={movs.reload} />
          : !movs.data ? <TablaCargando columnas={4} />
          : !movs.data.rows.length ? <Empty icono="receipt">Todavía no hay recargas.</Empty>
          : (
            <>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Fecha</th><th>Detalle</th><th className="col-num">Monto</th><th className="col-center">Estado</th></tr></thead>
                  <tbody>
                    {movs.data.rows.map(m => {
                      const f = fecha(m.fecha);
                      const [estado, clase] = ESTADO_MOV[m.estado] || [m.estado, 'badge-neutral'];
                      return (
                        <tr key={m.id}>
                          <td><span className="cell-fecha">{f.dia}<small>{f.hora}</small></span></td>
                          <td>
                            {m.tipo === 'recarga' ? `Recarga con Mercado Pago${m.montoArs != null ? ` (${plata(m.montoArs)})` : ''}` : m.detalle || 'Ajuste'}
                            {m.tipo === 'recarga' && m.detalle && <small className="saldo-mov-detalle">{m.detalle}</small>}
                          </td>
                          <td className={`col-num saldo-monto ${m.estado !== 'acreditada' ? `is-sin-acreditar is-${m.estado}` : m.montoUsd < 0 ? 'is-negativo' : ''}`}>{m.montoUsd > 0 ? '+' : ''}{dolares(m.montoUsd)}</td>
                          <td className="col-center"><span className={`badge ${clase}`}>{estado}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination page={movs.data.page} totalPages={movs.data.totalPages} />
            </>
          )}
      </div>
    </>
  );
}

function Recargar({ saldo, clienteId, alPagar }) {
  const avisar = useAvisar();
  const [monto, setMonto] = useState(25);
  const [yendo, setYendo] = useState(false);
  const [pagando, setPagando] = useState(null); // US$ del modal de pago abierto

  if (!saldo) return <section className="card saldo-recargar"><TablaCargando filas={2} columnas={4} /></section>;
  if (!saldo.recargaDisponible) {
    return (
      <section className="card saldo-recargar">
        <Cabeza icono="wallet" titulo="Recargar saldo" texto="Las recargas online todavía no están habilitadas." />
        <p className="saldo-nota">Escribinos y te cargamos saldo por transferencia.</p>
      </section>
    );
  }

  const montoUsd = Math.round(Number(monto) * 100) / 100;
  // Con tarjeta habilitada (Public Key + cotización) se abre el modal para elegir; si no, directo a Mercado Pago.
  const conTarjeta = Boolean(saldo.publicKeyTarjeta && saldo.cotizacionArs);

  const irAMercadoPago = async () => {
    setYendo(true);
    try {
      const r = await api(`/clientes/${clienteId}/saldo/recarga`, { method: 'POST', body: { montoUsd } });
      window.location.assign(r.url);
    } catch (err) { avisar(err); setYendo(false); }
  };
  const ir = () => {
    if (!(montoUsd >= saldo.minimoUsd && montoUsd <= saldo.maximoUsd)) {
      avisar({ ok: false, tipo: 'warning', mensaje: `Elegí Entre US$ ${saldo.minimoUsd} Y US$ ${saldo.maximoUsd}` });
      return;
    }
    if (conTarjeta) setPagando(montoUsd);
    else irAMercadoPago();
  };

  return (
    <section className="card saldo-recargar">
      <Cabeza icono="wallet" titulo="Recargar saldo"
              texto={`Elegí cuánto cargar. Pagás en pesos ${conTarjeta ? 'con tarjeta o Mercado Pago' : 'con Mercado Pago'}, a la cotización del día.`} />
      <Form onSubmit={ir}>
        <div className="saldo-paquetes" role="radiogroup" aria-label="Monto a recargar">
          {saldo.paquetes.map(p => (
            <button key={p} type="button" role="radio" aria-checked={Number(monto) === p}
                    className={`saldo-paquete ${Number(monto) === p ? 'is-elegido' : ''}`} onClick={() => setMonto(p)}>
              {dolares(p)}
            </button>
          ))}
        </div>
        <label className="saldo-otro">
          Otro monto (US$)
          <input type="number" min={saldo.minimoUsd} max={saldo.maximoUsd} step="1" value={monto}
                 onChange={e => setMonto(e.target.value)} required />
        </label>
        {conTarjeta && montoUsd >= saldo.minimoUsd && montoUsd <= saldo.maximoUsd && (
          <p className="saldo-nota saldo-total-pesos">Total: <strong>{plata(Math.ceil(montoUsd * saldo.cotizacionArs))}</strong></p>
        )}
        <button type="submit" className="btn btn-primary" disabled={yendo}>
          {yendo ? <><span className="spinner-sm" /> Abriendo Mercado Pago…</>
            : conTarjeta ? <><Icon name="wallet" /> Pagar</>
            : <><Icon name="externalLink" /> Pagar con Mercado Pago</>}
        </button>
        <p className="saldo-nota saldo-seguro"><Icon name="lock" /> Tarjeta de crédito o débito, dinero en cuenta o QR. Lo procesa Mercado Pago.</p>
      </Form>
      {pagando != null && (
        <ModalPago montoUsd={pagando} saldo={saldo} clienteId={clienteId} irAMercadoPago={irAMercadoPago} yendo={yendo}
                   onCerrar={() => { setPagando(null); alPagar(); }} onRefrescar={alPagar} />
      )}
    </section>
  );
}

// SDK v2 de Mercado Pago: se carga recién cuando eligen tarjeta (una sola vez).
let sdkMp = null;
function cargarSdkMp() {
  if (window.MercadoPago) return Promise.resolve();
  if (!sdkMp) {
    sdkMp = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://sdk.mercadopago.com/js/v2';
      s.onload = () => resolve();
      s.onerror = () => { sdkMp = null; reject(new Error('No se pudo cargar Mercado Pago')); };
      document.head.appendChild(s);
    });
  }
  return sdkMp;
}

// Colores del Brick sacados del tema (variables de styles.css, nada fijo acá).
function coloresDelTema() {
  const css = getComputedStyle(document.documentElement);
  const v = n => css.getPropertyValue(n).trim();
  return {
    baseColor: v('--oro'),
    baseColorFirstVariant: v('--oro-claro'),
    baseColorSecondVariant: v('--oro-claro'),
    textPrimaryColor: v('--laca-texto'),
    textSecondaryColor: v('--laca-sub'),
    inputBackgroundColor: v('--laca-panel-2'),
    formBackgroundColor: 'transparent',
    outlinePrimaryColor: v('--laca-borde-fuerte'),
    errorColor: v('--rosado'),
    buttonTextColor: v('--oro-tinta'),
    borderRadiusMedium: '10px',
    borderRadiusLarge: '14px',
  };
}

const RESULTADO = {
  acreditada: ['checkCircle', '¡Recarga acreditada!'],
  pendiente: ['clock', 'Pago en revisión'],
  rechazada: ['x', 'No se pudo cobrar'],
  error: ['alertTriangle', 'No se pudo cobrar'],
};

// Modal de pago: Tarjeta (Card Payment Brick acá mismo, cobra la cuenta de Ryu) o
// Mercado Pago (Checkout Pro). Los datos de la tarjeta van directo a Mercado Pago.
function ModalPago({ montoUsd, saldo, clienteId, irAMercadoPago, yendo, onCerrar, onRefrescar }) {
  const { usuario } = useAuth();
  const [paso, setPaso] = useState('opciones'); // opciones | tarjeta | resultado
  const [listo, setListo] = useState(false);
  const [cobrando, setCobrando] = useState(false);
  const [resultado, setResultado] = useState(null);
  const montoArs = Math.ceil(montoUsd * saldo.cotizacionArs);
  const contenedor = `brick-saldo-${clienteId}`;

  useEffect(() => {
    if (paso !== 'tarjeta') return undefined;
    let brick = null;
    let vivo = true;
    setListo(false);
    (async () => {
      try {
        await cargarSdkMp();
        if (!vivo) return;
        const mp = new window.MercadoPago(saldo.publicKeyTarjeta, { locale: 'es-AR' });
        brick = await mp.bricks().create('cardPayment', contenedor, {
          initialization: { amount: montoArs, payer: { email: usuario?.email || '' } },
          customization: {
            visual: {
              hideFormTitle: true,
              texts: { formSubmit: `Pagar ${plata(montoArs)}` },
              style: { theme: 'dark', customVariables: coloresDelTema() },
            },
            paymentMethods: { maxInstallments: 1 },
          },
          callbacks: {
            onReady: () => vivo && setListo(true),
            onSubmit: pagar,
            onError: err => console.error('[saldo] Brick de Mercado Pago:', err),
          },
        });
        if (!vivo) brick.unmount();
      } catch (err) {
        console.error('[saldo] Brick de Mercado Pago:', err);
        if (vivo) { setResultado({ estado: 'error', mensaje: 'No Se Pudo Abrir El Formulario De La Tarjeta: Probá Con Mercado Pago' }); setPaso('resultado'); }
      }
    })();
    return () => { vivo = false; try { brick?.unmount(); } catch { /* ya desmontado */ } };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paso]);

  // El Brick ya tokenizó la tarjeta: el servidor cobra el token.
  async function pagar(formData) {
    const payer = formData.payer || {};
    const doc = payer.identification || {};
    setCobrando(true);
    let r;
    try {
      r = await api(`/clientes/${clienteId}/saldo/tarjeta`, {
        method: 'POST',
        body: {
          montoUsd, montoArs,
          token: formData.token || '', medioDePago: formData.payment_method_id || '', emisor: String(formData.issuer_id || ''),
          cuotas: Number(formData.installments) || 1, email: payer.email || '',
          tipoDocumento: doc.type || '', numeroDocumento: doc.number || '',
        },
      });
    } catch (err) {
      r = { estado: err.data?.estado || 'error', mensaje: err.message };
    }
    setCobrando(false);
    setResultado({ estado: r.estado || 'error', mensaje: r.mensaje });
    setPaso('resultado');
  }

  const [icono, titulo] = RESULTADO[resultado?.estado] || RESULTADO.error;
  const salio = resultado?.estado === 'acreditada' || resultado?.estado === 'pendiente';
  return (
    <Modal open onClose={cobrando ? undefined : onCerrar} className="saldo-pago">
      <header className="saldo-pago-cabeza">
        <small>Total a pagar</small>
        <strong>{plata(montoArs)}</strong>
        <span>{dolares(montoUsd)} de saldo de IA</span>
      </header>

      {paso === 'opciones' && (
        <div className="saldo-pago-opciones">
          <h3>¿Cómo querés pagar?</h3>
          <button type="button" className="saldo-opcion" onClick={() => setPaso('tarjeta')}>
            <span className="saldo-opcion-icono"><Icon name="wallet" /></span>
            <span><strong>Tarjeta de crédito o débito</strong><small>Cargás los datos acá mismo y se acredita al instante.</small></span>
            <Icon name="chevronRight" />
          </button>
          <button type="button" className="saldo-opcion" onClick={irAMercadoPago} disabled={yendo}>
            <span className="saldo-opcion-icono is-mp">{yendo ? <span className="spinner-sm" /> : <Icon name="externalLink" />}</span>
            <span><strong>Mercado Pago</strong><small>Dinero en cuenta, tarjetas guardadas o QR. Te lleva a Mercado Pago y volvés solo.</small></span>
            <Icon name="chevronRight" />
          </button>
          <p className="saldo-nota saldo-seguro"><Icon name="lock" /> Pago seguro procesado por Mercado Pago.</p>
        </div>
      )}

      {paso === 'tarjeta' && (
        <div className="saldo-pago-tarjeta">
          <button type="button" className="btn btn-outline btn-sm saldo-pago-volver" onClick={() => setPaso('opciones')} disabled={cobrando}>
            <Icon name="arrowLeft" /> Otra forma de pago
          </button>
          {!listo && <CargaRyu texto="Preparando el formulario de la tarjeta" />}
          <div id={contenedor} className={cobrando ? 'is-cobrando' : ''} />
          <p className="saldo-nota saldo-seguro"><Icon name="lock" /> Los datos de la tarjeta van directo a Mercado Pago: no se guardan en Ryu Hub.</p>
        </div>
      )}

      {paso === 'resultado' && (
        <div className={`saldo-pago-resultado is-${resultado?.estado || 'error'}`}>
          <span className="saldo-pago-resultado-icono"><Icon name={icono} /></span>
          <h3>{titulo}</h3>
          <p>{resultado?.mensaje}</p>
          <div className="modal-actions">
            {salio ? <button type="button" className="btn btn-primary" onClick={onCerrar}>Listo</button> : (
              <>
                <button type="button" className="btn btn-outline" onClick={onCerrar}>Cerrar</button>
                <button type="button" className="btn btn-primary" onClick={() => { setResultado(null); setPaso('opciones'); onRefrescar(); }}>
                  <Icon name="refresh" /> Intentar de nuevo
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function AdminSaldo({ saldo, clienteId, alGuardar }) {
  const avisar = useAvisar();
  const [guardando, setGuardando] = useState(null);
  const ganancia = saldo.consumo30Usd - saldo.costo30Usd;

  const guardarConfig = async (e) => {
    const f = new FormData(e.currentTarget);
    setGuardando('config');
    try {
      avisar(await api(`/clientes/${clienteId}/saldo/config`, {
        method: 'POST',
        body: { cobroActivo: f.get('cobroActivo') === 'on', margenPct: Number(f.get('margenPct')), avisoUsd: Number(f.get('avisoUsd')) },
      }));
      alGuardar();
    } catch (err) { avisar(err); } finally { setGuardando(null); }
  };
  const ajustar = async (e) => {
    const form = e.currentTarget;
    const f = new FormData(form);
    setGuardando('ajuste');
    try {
      avisar(await api(`/clientes/${clienteId}/saldo/ajuste`, { method: 'POST', body: { montoUsd: Number(f.get('montoUsd')), detalle: f.get('detalle') } }));
      form.reset();
      alGuardar();
    } catch (err) { avisar(err); } finally { setGuardando(null); }
  };

  return (
    <section className="card saldo-admin">
      <Cabeza icono="sliders" titulo="Cobro (solo admin)"
              texto={`Últimos 30 días: Anthropic ${dolares(saldo.costo30Usd)} · cobrado ${dolares(saldo.consumo30Usd)} · ganancia ${dolares(ganancia)}`} />
      <Form onSubmit={guardarConfig} className="saldo-admin-form">
        <label className="saldo-check">
          <input type="checkbox" name="cobroActivo" defaultChecked={saldo.cobroActivo} />
          Cobrar el consumo <span className="field-hint">(sin saldo, el bot deja de responder)</span>
        </label>
        <label>
          Margen % <input type="number" name="margenPct" min="0" max="200" step="0.5" defaultValue={saldo.margenPct} required />
        </label>
        <label>
          Aviso de saldo bajo (US$) <input type="number" name="avisoUsd" min="0" max="1000" step="0.5" defaultValue={saldo.avisoUsd} required />
        </label>
        <button type="submit" className="btn btn-outline" disabled={Boolean(guardando)}>
          {guardando === 'config' ? <><span className="spinner-sm" /> Guardando…</> : 'Guardar cobro'}
        </button>
      </Form>
      <Form onSubmit={ajustar} className="saldo-admin-form">
        <label>
          Cargar o descontar (US$) <input type="number" name="montoUsd" step="0.01" placeholder="10 o -5" required />
        </label>
        <label>
          Motivo <input type="text" name="detalle" maxLength={300} placeholder="Transferencia, regalo de bienvenida…" required />
        </label>
        <button type="submit" className="btn btn-outline" disabled={Boolean(guardando)}>
          {guardando === 'ajuste' ? <><span className="spinner-sm" /> Guardando…</> : 'Ajustar saldo'}
        </button>
      </Form>
    </section>
  );
}

function Cabeza({ icono, titulo, texto }) {
  return (
    <header className="ajuste-cabeza">
      <span className="ajuste-icono"><Icon name={icono} /></span>
      <div><h3>{titulo}</h3><p>{texto}</p></div>
    </header>
  );
}
