import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Form from '../components/Form.jsx';
import Modal from '../components/Modal.jsx';
import { CargaFlotante, CargaRyu, Contacto, Empty, ErrorCarga, PageHead, Pagination, TablaCargando, paginaDe, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { api, useApi } from '../lib/api.js';
import { useAuth, useClienteId } from '../lib/auth.jsx';
import { useEnVivo } from '../lib/eventos.jsx';
import { centavosSaldo, dolares, dolaresChicos, dolaresSaldo, fecha, plata } from '../lib/format.js';
import { nivelDe, EDITAR } from '../lib/permisos.js';
import { ESTADO_SALDO, costoPorRespuesta, diasRestantes, marcaAviso, nivelSaldo, respuestasCon, textoDias } from '../lib/saldo.js';

// Saldo de IA (docs/FUNCIONES.md › Saldo de IA): lo que queda para que responda el
// asistente, cuánto dura, el consumo de los últimos 30 días, recargas con Mercado
// Pago y el historial. El admin además prende el cobro, cambia el margen y carga
// saldo a mano.
const ESTADO_MOV = {
  acreditada: ['Acreditada', 'badge-activo'],
  pendiente: ['Pendiente', 'badge-pendiente'],
  rechazada: ['Rechazada', 'badge-inactivo'],
};

const AYUDA = (
  <>
    <p>Cada vez que el asistente responde un mensaje usa inteligencia artificial, y eso tiene un costo según lo largo de la conversación.
      Ese costo se descuenta de tu saldo, en dólares. Una respuesta típica cuesta unos centavos de dólar.</p>
    <p>Recargás con Mercado Pago (en pesos, a la cotización del día) y el saldo se acredita apenas se aprueba el pago.
      Si se termina, el asistente deja de responder y los chats nuevos pasan a <strong>Atención Humana</strong> hasta que recargues.</p>
  </>
);

// 2 decimales, truncado al centavo (centavosSaldo): 4,9967 se ve 4,99.
const numero = n => Math.abs(centavosSaldo(n)).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
  const [dias, setDias] = useState(30);
  const consumos = useApi(`/clientes/${clienteId}/saldo/consumos?dias=${dias}`);
  const recargar = () => { resumen.reload(); movs.reload(); consumos.reload(); };
  useEnVivo(['saldo'], recargar);
  // Cada respuesta del bot descuenta: el saldo y la tabla se mueven solos.
  useEnVivo(['mensaje'], () => { resumen.reload(); consumos.reload(); });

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
                sub="El crédito que usa tu asistente para responder. Se carga por adelantado y cada respuesta descuenta unos centavos."
                ayuda={{ titulo: '¿Cómo funciona el saldo?', contenido: AYUDA }} />

      {resumen.error && !s ? <div className="card"><ErrorCarga error={resumen.error} onReintentar={resumen.reload} /></div> : (
        <div className={`saldo-tablero ${puedeRecargar ? '' : 'is-sin-recarga'}`}>
          <Resumen s={s} consumo={movs.data?.consumo} />
          {puedeRecargar && <Recargar saldo={s} clienteId={clienteId} alPagar={recargar} />}
        </div>
      )}

      {esAdmin && s && <AdminSaldo saldo={s} clienteId={clienteId} alGuardar={recargar} />}

      <section className={`card saldo-movs ${movs.loading && movs.data && !movs.cambiando ? 'is-loading' : ''}`}>
        <Cabeza icono="receipt" titulo="Recargas y movimientos" texto="Lo que entró a tu saldo: recargas, ajustes y regalos." />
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
                          <td className="saldo-mov-fecha"><span className="cell-fecha">{f.dia}<small>{f.hora}</small></span></td>
                          <td className="saldo-mov-texto">
                            {m.tipo === 'recarga' ? `Recarga con Mercado Pago${m.montoArs != null ? ` (${plata(m.montoArs)})` : ''}` : m.detalle || 'Ajuste'}
                            {m.tipo === 'recarga' && m.detalle && <small className="saldo-mov-detalle">{m.detalle}</small>}
                          </td>
                          <td className={`col-num saldo-monto saldo-mov-monto ${m.estado !== 'acreditada' ? `is-sin-acreditar is-${m.estado}` : m.montoUsd < 0 ? 'is-negativo' : ''}`}>{m.montoUsd > 0 ? '+' : ''}{dolares(m.montoUsd)}</td>
                          <td className="col-center saldo-mov-estado"><span className={`badge ${clase}`}>{estado}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination page={movs.data.page} totalPages={movs.data.totalPages} />
            </>
          )}
      </section>

      <Consumos api={consumos} dias={dias} setDias={setDias} clienteId={clienteId} esAdmin={esAdmin} />
    </>
  );
}

// ── Consultas a la IA: cada respuesta con sus tokens, lo gastado y el saldo ──

const PERIODOS = [[7, '7 días'], [30, '30 días'], [90, '90 días'], [365, '1 año']];
const ORIGEN = {
  WhatsApp: ['bot', 'Asistente de WhatsApp'],
  Asistente: ['sparkles', 'Asistente de gestión'],
  Aprendizajes: ['messageQuestion', 'Aprendizajes'],
};
const POR_PAGINA_CONSULTAS = 15;
const enteros = n => Math.round(n || 0).toLocaleString('es-AR');

function Consumos({ api: c, dias, setDias, clienteId, esAdmin }) {
  const [params, setParams] = useSearchParams();
  const ancla = useRef(null);
  const elegirPeriodo = n => {
    setDias(n);
    const nuevos = new URLSearchParams(params);
    nuevos.delete('consultas');
    setParams(nuevos, { replace: true });
  };
  const d = c.data;
  const t = d?.totales;
  // Paginado de 15 sobre las consultas traídas (las 500 más nuevas), con su propio ?consultas= en la URL.
  const total = d?.rows.length || 0;
  const totalPages = Math.max(1, Math.ceil(total / POR_PAGINA_CONSULTAS));
  const page = Math.min(paginaDe(params, 'consultas'), totalPages);
  const filas = d ? d.rows.slice((page - 1) * POR_PAGINA_CONSULTAS, page * POR_PAGINA_CONSULTAS) : [];

  return (
    <section ref={ancla} className={`card saldo-movs saldo-consumos ${c.loading && d && !c.cambiando ? 'is-loading' : ''}`}>
      <div className="saldo-consumos-cabeza">
        <Cabeza icono="activity" titulo="Consultas a la IA"
                texto="Cada respuesta del asistente: cuántos tokens usó, lo que se descontó y cómo quedó el saldo." />
        <div className="periodo-opciones" role="radiogroup" aria-label="Período">
          {PERIODOS.map(([n, texto]) => (
            <button key={n} type="button" role="radio" aria-checked={dias === n} className={dias === n ? 'active' : ''} onClick={() => elegirPeriodo(n)}>{texto}</button>
          ))}
        </div>
      </div>
      <CargaFlotante enTarjeta visible={c.cambiando} titulo="Buscando las consultas" />
      {c.error && !d ? <ErrorCarga error={c.error} onReintentar={c.reload} />
        : !d ? <TablaCargando columnas={esAdmin ? 7 : 6} />
        : !d.rows.length ? <Empty icono="activity">No hubo consultas a la IA en este período.</Empty>
        : (
          <>
            <div className="saldo-consumos-totales">
              <span><small>Consultas</small><strong>{enteros(t.consultas)}</strong></span>
              <span><small>Tokens de entrada</small><strong>{enteros(t.tokensEntrada)}</strong></span>
              <span><small>Tokens de salida</small><strong>{enteros(t.tokensSalida)}</strong></span>
              <span><small>Gastado</small><strong>{dolaresChicos(t.cobradoUsd)}</strong></span>
              {esAdmin && <span><small>Costo Anthropic</small><strong>{dolaresChicos(t.costoUsd)}</strong></span>}
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Fecha</th><th>Origen</th><th>Detalle</th>
                    <th className="col-num">Tokens <small>(entrada / salida)</small></th>
                    {esAdmin && <th className="col-num">Costo</th>}
                    <th className="col-num">Gastado</th><th className="col-num">Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map(r => {
                    const f = fecha(r.fecha);
                    const [icono, origen] = ORIGEN[r.origen] || ['zap', r.origen];
                    return (
                      <tr key={r.id}>
                        <td className="saldo-con-fecha"><span className="cell-fecha">{f.dia}<small>{f.hora}</small></span></td>
                        <td className="saldo-con-origen"><span className="saldo-origen"><Icon name={icono} />{origen}</span></td>
                        <td className="saldo-con-detalle">
                          {r.userId && /^\d{6,20}$/.test(r.userId)
                            ? <Contacto clienteId={clienteId} userId={r.userId} nombre={r.contactoNombre} />
                            : r.userId || r.usuario || '—'}
                          {r.modelo && <small className="saldo-mov-detalle">{r.modelo}</small>}
                        </td>
                        <td className="col-num saldo-con-tokens">{enteros(r.tokensEntrada)} / {enteros(r.tokensSalida)}</td>
                        {esAdmin && <td className="col-num saldo-con-costo">{dolaresChicos(r.costoUsd)}</td>}
                        <td className="col-num saldo-monto is-negativo saldo-con-gastado">−{dolaresChicos(r.cobradoUsd).replace('−', '')}</td>
                        <td className={`col-num saldo-con-saldo ${r.saldoDespuesUsd < 0 ? 'is-negativo' : ''}`}>{dolaresSaldo(r.saldoDespuesUsd)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination param="consultas" ancla={ancla} page={page} totalPages={totalPages}
                        total={total} pageSize={POR_PAGINA_CONSULTAS} unidad="consultas" />
            {d.truncado && (
              <div className="saldo-consumos-pie">
                <small>Se muestran las {enteros(total)} consultas más nuevas de {enteros(t.consultas)}.</small>
              </div>
            )}
          </>
        )}
    </section>
  );
}

// ── Resumen: saldo, batería, cuánto dura, consumo de 30 días y uso ─────────────

function Resumen({ s, consumo }) {
  if (!s) {
    return (
      <section className="card saldo-resumen is-cargando" aria-busy="true">
        <div className="saldo-resumen-cuerpo">
          <div className="saldo-principal">
            <span className="skeleton" style={{ width: 140, height: 14 }} />
            <span className="skeleton" style={{ width: 220, height: 54, marginTop: 18 }} />
            <span className="skeleton" style={{ width: '100%', height: 10, marginTop: 22 }} />
            <span className="skeleton" style={{ width: '80%', height: 44, marginTop: 22 }} />
          </div>
          <div className="saldo-evolucion"><span className="skeleton" style={{ width: '100%', height: 150 }} /></div>
        </div>
      </section>
    );
  }
  const [nombre, nota] = ESTADO_SALDO[s.estado] || ESTADO_SALDO.ok;
  const nivel = nivelSaldo(s);
  const aviso = marcaAviso(s);
  const dias = textoDias(diasRestantes(s));
  const porRespuesta = costoPorRespuesta(s);
  const promedioDia = s.consumo30Usd / 30;

  return (
    <section className={`card saldo-resumen is-${s.estado}`}>
      <div className="saldo-resumen-cuerpo">
        <div className="saldo-principal">
          <div className="saldo-arriba">
            <span className="saldo-etiqueta"><Icon name="wallet" /> Saldo disponible</span>
            <span className="saldo-estado">{s.estado === 'agotado' ? <Icon name="alertTriangle" /> : s.estado === 'bajo' ? <Icon name="clock" /> : null}{nombre}</span>
          </div>
          <div className="saldo-monto-grande" aria-label={dolaresSaldo(s.saldoUsd)}>
            <small>US$</small>{centavosSaldo(s.saldoUsd) < 0 ? '-' : ''}{numero(s.saldoUsd)}
          </div>
          <p className="saldo-nota-estado">{nota}</p>

          {s.estado !== 'sin_cobro' && (
            <div className="saldo-bateria">
              <span className="saldo-bateria-barra" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(nivel)} aria-label="Nivel del saldo">
                <i style={{ width: `${nivel}%` }} />
                {aviso != null && <b style={{ left: `${aviso}%` }} />}
              </span>
              {s.avisoUsd > 0 && <span className="saldo-bateria-texto">Te avisamos cuando baja de {dolares(s.avisoUsd)}</span>}
            </div>
          )}

          <div className="saldo-principal-pie">
            <div className="saldo-equivale">
              <div className="saldo-equivale-item is-jade">
                <span className="saldo-equivale-icono"><Icon name="bot" /></span>
                <span><strong>{s.respuestasRestantes != null ? `~${s.respuestasRestantes.toLocaleString('es-AR')}` : '—'}</strong><small>respuestas más del asistente</small></span>
              </div>
              <div className="saldo-equivale-item is-oro">
                <span className="saldo-equivale-icono"><Icon name="clock" /></span>
                <span><strong>{dias || '—'}</strong><small>al ritmo de los últimos 30 días</small></span>
              </div>
            </div>
            <div className="saldo-metricas">
              <Metrica icono="activity" titulo="Gastado hoy" valor={dolaresChicos(s.consumoHoyUsd)} texto="desde las 0 h" />
              <Metrica icono="calendar" titulo="Últimos 30 días" valor={dolaresChicos(s.consumo30Usd)} texto={`${dolaresChicos(promedioDia)} por día`} />
              <Metrica icono="messages" titulo="Respuestas" valor={s.respuestas30.toLocaleString('es-AR')} texto="últimos 30 días" />
              <Metrica icono="tagSparkle" titulo="Cada respuesta" valor={porRespuesta ? `US$ ${porRespuesta.toLocaleString('es-AR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })}` : '—'} texto="en promedio" />
            </div>
          </div>
        </div>

        <div className="saldo-evolucion">
          <div className="saldo-evolucion-titulo">
            <strong>Consumo de los últimos 30 días</strong>
            <span>{dolaresChicos(promedioDia)} por día en promedio</span>
          </div>
          <BarrasConsumo consumo={consumo} />
        </div>
      </div>

    </section>
  );
}

function Metrica({ icono, titulo, valor, texto }) {
  return (
    <div className="saldo-metrica">
      <span className="saldo-metrica-icono"><Icon name={icono} /></span>
      <span><small>{titulo}</small><strong>{valor}</strong><em>{texto}</em></span>
    </div>
  );
}

// Clave "AAAA-MM-DD" de un día local.
const claveDia = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Barras del consumo por día (lo cobrado). Los días sin uso quedan en cero; hoy va
// marcado con el sello, como en el resto de los gráficos.
function BarrasConsumo({ consumo }) {
  const dias = useMemo(() => {
    const porDia = new Map((consumo || []).map(d => [String(d.fecha).slice(0, 10), d]));
    const hoy = new Date();
    return Array.from({ length: 30 }, (_, i) => {
      const d = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - (29 - i));
      const k = claveDia(d);
      const v = porDia.get(k);
      return { k, d, usd: v?.usd || 0, respuestas: v?.respuestas || 0, hoy: i === 29 };
    });
  }, [consumo]);
  if (!consumo) return <span className="skeleton saldo-barras-esqueleto" />;
  const max = Math.max(...dias.map(d => d.usd), 0.01);
  const ddmm = d => d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
  if (!dias.some(d => d.usd > 0)) return <p className="saldo-barras-vacio">Todavía no hay consumo en estos 30 días.</p>;
  return (
    <>
      <div className="saldo-barras" role="img" aria-label={`Consumo por día. Máximo ${dolares(max)}`}>
        {dias.map(d => (
          <span key={d.k} className={`saldo-barra ${d.hoy ? 'is-hoy' : ''}`}
                title={`${d.hoy ? 'Hoy' : ddmm(d.d)}: ${dolaresChicos(d.usd)} · ${d.respuestas.toLocaleString('es-AR')} respuestas`}>
            <i style={{ height: `${Math.max(d.usd > 0 ? 3 : 0, (d.usd / max) * 100)}%` }} />
          </span>
        ))}
      </div>
      <div className="saldo-barras-eje"><span>{ddmm(dias[0].d)}</span><span>Máx. {dolares(max)}</span><span>Hoy</span></div>
    </>
  );
}

// ── Recargar ────────────────────────────────────────────────────────────────

function Recargar({ saldo, clienteId, alPagar }) {
  const avisar = useAvisar();
  const [monto, setMonto] = useState(25);
  const [yendo, setYendo] = useState(false);
  const [pagando, setPagando] = useState(null); // US$ del modal de pago abierto

  if (!saldo) {
    return (
      <section className="card saldo-recarga" aria-busy="true">
        <span className="skeleton" style={{ width: 160, height: 18 }} />
        <span className="skeleton" style={{ width: '100%', height: 150, marginTop: 20 }} />
        <span className="skeleton" style={{ width: '100%', height: 46, marginTop: 16 }} />
      </section>
    );
  }
  if (!saldo.recargaDisponible) {
    return (
      <section className="card saldo-recarga">
        <Cabeza icono="zap" titulo="Cargar saldo" texto="Las recargas online todavía no están habilitadas." />
        <p className="saldo-nota">Escribinos y te cargamos saldo por transferencia.</p>
      </section>
    );
  }

  const montoUsd = Math.round(Number(monto) * 100) / 100;
  const valido = montoUsd >= saldo.minimoUsd && montoUsd <= saldo.maximoUsd;
  // Con tarjeta habilitada (Public Key + cotización) se abre el modal para elegir; si no, directo a Mercado Pago.
  const conTarjeta = Boolean(saldo.publicKeyTarjeta && saldo.cotizacionArs);
  const despues = Math.max(saldo.saldoUsd, 0) + (valido ? montoUsd : 0);
  const respuestasDespues = respuestasCon(saldo, despues);

  const irAMercadoPago = async () => {
    setYendo(true);
    try {
      const r = await api(`/clientes/${clienteId}/saldo/recarga`, { method: 'POST', body: { montoUsd } });
      window.location.assign(r.url);
    } catch (err) { avisar(err); setYendo(false); }
  };
  const ir = () => {
    if (!valido) {
      avisar({ ok: false, tipo: 'warning', mensaje: `Elegí Entre US$ ${saldo.minimoUsd} Y US$ ${saldo.maximoUsd}` });
      return;
    }
    if (conTarjeta) setPagando(montoUsd);
    else irAMercadoPago();
  };

  return (
    <section className="card saldo-recarga">
      <Cabeza icono="zap" titulo="Cargar saldo" texto="Elegí un monto. Pagás en pesos, a la cotización del día." />
      <Form onSubmit={ir}>
        <div className="saldo-paquetes" role="radiogroup" aria-label="Monto a recargar">
          {saldo.paquetes.map(p => {
            const resp = respuestasCon(saldo, p);
            return (
              <button key={p} type="button" role="radio" aria-checked={Number(monto) === p}
                      className={`saldo-paquete ${Number(monto) === p ? 'is-elegido' : ''}`} onClick={() => setMonto(p)}>
                <strong>{dolares(p).replace(',00', '')}</strong>
                {resp != null && <small>~{resp.toLocaleString('es-AR')} respuestas</small>}
              </button>
            );
          })}
        </div>
        <label className="saldo-otro">
          <span>Otro monto</span>
          <span className="saldo-otro-campo">
            <b>US$</b>
            <input type="number" min={saldo.minimoUsd} max={saldo.maximoUsd} step="1" value={monto}
                   onChange={e => setMonto(e.target.value)} required aria-label="Otro monto en dólares" />
          </span>
        </label>

        <div className="saldo-total">
          <div className="saldo-total-fila">
            <span>Total a pagar</span>
            <strong>{saldo.cotizacionArs && valido ? plata(Math.ceil(montoUsd * saldo.cotizacionArs)) : valido ? dolares(montoUsd) : '—'}</strong>
          </div>
          {valido && (
            <div className="saldo-total-despues">
              Después de recargar: <strong>{dolares(despues)}</strong>{respuestasDespues != null && <> · ~{respuestasDespues.toLocaleString('es-AR')} respuestas</>}
            </div>
          )}
          {saldo.cotizacionArs && <small>US$ 1 = {plata(saldo.cotizacionArs)}</small>}
        </div>

        <button type="submit" className="btn btn-primary saldo-pagar" disabled={yendo}>
          {yendo ? <><span className="spinner-sm" /> Abriendo Mercado Pago…</>
            : conTarjeta ? <><Icon name="lock" /> Pagar</>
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
    errorColor: v('--estado-error-texto'),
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
