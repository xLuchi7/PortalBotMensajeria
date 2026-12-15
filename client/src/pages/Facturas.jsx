import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Form from '../components/Form.jsx';
import Modal from '../components/Modal.jsx';
import { CargaFlotante, CargaRyu, Empty, ErrorCarga, PageHead, Pagination, Stat, Stats, TablaCargando, paginaDe, useTitulo } from '../components/ui.jsx';
import { Periodo, usePeriodo } from '../components/Periodo.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { api, useApi } from '../lib/api.js';
import { useClienteId, usePermiso } from '../lib/auth.jsx';
import { useEnVivo } from '../lib/eventos.jsx';

// Facturas (docs/FUNCIONES.md › Facturas): factura electrónica a ARCA de las ventas
// (Shopify, Tiendanube, Mercado Libre y pedidos del bot), una por una o en masa,
// con el CUIT y el punto de venta de cada negocio. Se firma con el certificado de
// Ryu Hub (el negocio le delega el servicio en ARCA) o con uno propio. Tres vistas
// (?ver=): Por facturar, Emitidas y Configuración de ARCA. Guía: /facturas/guia.

// Lista para emitir: datos cargados y con qué firmar (certificado propio o el de
// Ryu para ese entorno).
const conectada = cfg => Boolean(cfg?.cuit && cfg?.puntoVenta && (cfg.certificado || cfg.ryu?.entornos?.[cfg.entorno]));
const formatoCuit = c => (String(c || '').length === 11 ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : c || '');

const pesos = n => `$${Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pesosCorto = n => `$${Math.round(Number(n || 0)).toLocaleString('es-AR')}`;
const fechaCorta = f => (f ? new Date(f).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '');
const fechaDia = f => (f ? new Date(`${String(f).slice(0, 10)}T12:00:00Z`).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

const FUENTES = {
  shopify: { label: 'Shopify', tono: 'shopify' },
  tiendanube: { label: 'Tiendanube', tono: 'tiendanube' },
  mercadolibre: { label: 'Mercado Libre', tono: 'mercadolibre' },
  bot: { label: 'Bot', tono: 'bot' },
};
const ESTADOS_VENTA = [['sin', 'Sin factura'], ['facturadas', 'Facturadas'], ['rechazadas', 'Con problemas'], ['', 'Todas']];
const RESULTADOS = [['', 'Todos'], ['Aprobada', 'Aprobados'], ['Anulada', 'Anuladas'], ['Rechazada', 'Rechazados'], ['Pendiente', 'Pendientes']];
const BADGE_RESULTADO = { Aprobada: 'badge-activo', Anulada: 'badge-inactivo', Rechazada: 'badge-error', Pendiente: 'badge-pendiente' };

// Búsqueda con espera: escribe en la URL (?q=) 350 ms después de la última tecla.
function useBusqueda(params, setParams) {
  const [texto, setTexto] = useState(params.get('q') || '');
  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get('q') || '') === texto.trim()) return;
      const n = new URLSearchParams(params);
      if (texto.trim()) n.set('q', texto.trim()); else n.delete('q');
      n.delete('page');
      setParams(n, { replace: true });
    }, 350);
    return () => clearTimeout(t);
  }, [texto]); // eslint-disable-line react-hooks/exhaustive-deps
  return [texto, setTexto];
}

export default function Facturas() {
  useTitulo('Facturas');
  const clienteId = useClienteId();
  const [params, setParams] = useSearchParams();
  const vista = ['emitidas', 'config'].includes(params.get('ver')) ? params.get('ver') : 'ventas';
  const puedeEditar = usePermiso('facturas').editar;
  const config = useApi(`/clientes/${clienteId}/facturas/config`);
  const cfg = config.data?.config;
  const lista = conectada(cfg);

  const cambiarVista = v => {
    const n = new URLSearchParams(params);
    if (v === 'ventas') n.delete('ver'); else n.set('ver', v);
    n.delete('page'); n.delete('q'); n.delete('estado'); n.delete('resultado');
    setParams(n, { replace: true });
  };

  return (
    <>
      <PageHead icono="receipt" titulo="Facturas"
                sub="Facturá tus ventas a ARCA de a una o todas juntas. Cada comprobante sale con su CAE y su QR, listo para mandar.">
        {cfg?.entorno === 'Homologacion' && lista && (
          <span className="factura-entorno" data-ayuda="Estás en el entorno de pruebas de ARCA: los comprobantes no tienen validez fiscal. Pasalo a Producción en Configuración.">
            <Icon name="flask" /> Modo prueba
          </span>
        )}
      </PageHead>

      <div className="equipo-tabs">
        <div className="tabs-mini" role="tablist" aria-label="Qué mostrar">
          <button type="button" role="tab" aria-selected={vista === 'ventas'} className={vista === 'ventas' ? 'active' : ''} onClick={() => cambiarVista('ventas')}>Por facturar</button>
          <button type="button" role="tab" aria-selected={vista === 'emitidas'} className={vista === 'emitidas' ? 'active' : ''} onClick={() => cambiarVista('emitidas')}>Emitidas</button>
          <button type="button" role="tab" aria-selected={vista === 'config'} className={vista === 'config' ? 'active' : ''} onClick={() => cambiarVista('config')}>
            Configuración ARCA {config.data && !lista && <span className="factura-punto" aria-label="Falta configurar" />}
          </button>
        </div>
      </div>

      {config.error && !config.data ? <ErrorCarga error={config.error} onReintentar={config.reload} />
        : vista === 'config' ? <Configuracion clienteId={clienteId} data={config.data} reload={config.reload} puedeEditar={puedeEditar} />
        : (
          <>
            {config.data && (!lista || !cfg.habilitada) && (
              <div className="factura-falta card">
                <span className="factura-falta-icono"><Icon name="receipt" /></span>
                <div>
                  <strong>{!lista ? 'Conectá tu facturación de ARCA' : 'La facturación está apagada'}</strong>
                  <p className="muted">{!lista
                    ? 'Autorizá a Ryu Hub en ARCA, creá tu punto de venta y cargá tu CUIT (te guiamos paso a paso). Después facturás con un click.'
                    : 'Ya está todo cargado: prendela en Configuración para empezar a emitir.'}</p>
                </div>
                <button type="button" className="btn btn-primary" onClick={() => cambiarVista('config')}><Icon name="settings" /> Configurar</button>
              </div>
            )}
            {vista === 'ventas'
              ? <Ventas clienteId={clienteId} habilitada={lista && cfg?.habilitada} puedeEditar={puedeEditar} />
              : <Emitidas clienteId={clienteId} habilitada={lista && cfg?.habilitada} puedeEditar={puedeEditar} />}
          </>
        )}
    </>
  );
}

// ── Por facturar ────────────────────────────────────────────────────────────

function Ventas({ clienteId, habilitada, puedeEditar }) {
  const [params, setParams] = useSearchParams();
  const periodo = usePeriodo('30');
  const estado = params.has('estado') ? params.get('estado') : 'sin';
  const fuente = params.get('fuente') || '';
  const q = params.get('q') || '';
  const page = paginaDe(params);
  const [busqueda, setBusqueda] = useBusqueda(params, setParams);
  const qs = new URLSearchParams({ desde: periodo.desde, hasta: periodo.hasta, estado, page: String(page), ...(fuente ? { fuente } : {}), ...(q ? { q } : {}) });
  const { data, error, loading, cambiando, cambiaEn, reload } = useApi(`/clientes/${clienteId}/facturas/ventas?${qs}`);
  useEnVivo(['factura', 'pedido', 'tienda'], reload);
  const [seleccion, setSeleccion] = useState(() => new Map()); // clave → venta
  const [emitiendo, setEmitiendo] = useState(null); // venta del modal
  const [masivo, setMasivo] = useState(null); // lista de ventas
  const ancla = useRef(null);

  const cambiar = cambios => {
    const n = new URLSearchParams(params);
    for (const [k, v] of Object.entries(cambios)) { if (v === null || v === undefined) n.delete(k); else n.set(k, v); }
    n.delete('page');
    setParams(n, { replace: true });
  };
  const clave = v => `${v.fuente}|${v.ref}`;
  const facturables = (data?.rows || []).filter(v => v.facturable);
  const todasElegidas = facturables.length > 0 && facturables.every(v => seleccion.has(clave(v)));
  const alternar = v => setSeleccion(s => { const n = new Map(s); if (n.has(clave(v))) n.delete(clave(v)); else n.set(clave(v), v); return n; });
  const alternarTodas = () => setSeleccion(s => {
    const n = new Map(s);
    if (todasElegidas) facturables.forEach(v => n.delete(clave(v))); else facturables.forEach(v => n.set(clave(v), v));
    return n;
  });
  const elegidas = [...seleccion.values()];
  const montoElegido = elegidas.reduce((s, v) => s + v.total, 0);
  const r = data?.resumen;
  const puedeFacturar = habilitada && puedeEditar;

  return (
    <>
      <div className="links-toolbar factura-toolbar">
        <Periodo desde={periodo.desde} hasta={periodo.hasta} preset={periodo.preset} onPreset={periodo.elegirPreset} onFechas={periodo.elegirFechas} />
      </div>

      <Stats>
        <Stat icono="clock" tono="warning" valor={r && pesosCorto(r.montoSinFactura)} texto={`sin facturar · ${r?.sinFactura ?? ''} ${r?.sinFactura === 1 ? 'venta' : 'ventas'}`} cargando={!r} />
        <Stat icono="checkCircle" tono="success" valor={r && pesosCorto(r.montoFacturado)} texto={`facturado · ${r?.facturadas ?? ''} ${r?.facturadas === 1 ? 'venta' : 'ventas'}`} cargando={!r} />
      </Stats>

      <div className="chip-row links-filtros">
        {ESTADOS_VENTA.map(([c, label]) => (
          <button key={c || 'todas'} type="button" className={`chip ${estado === c ? 'active' : ''}`} onClick={() => cambiar({ estado: c })}>{label}</button>
        ))}
        <span className="chip-sep" aria-hidden="true" />
        <button type="button" className={`chip ${!fuente ? 'active' : ''}`} onClick={() => cambiar({ fuente: null })}>Todas las tiendas</button>
        {Object.entries(FUENTES).map(([c, f]) => (
          <button key={c} type="button" className={`chip ${fuente === c ? 'active' : ''}`} onClick={() => cambiar({ fuente: fuente === c ? null : c })}>
            <i className={`factura-fuente-punto is-${f.tono}`} /> {f.label}
          </button>
        ))}
      </div>

      <div className={`card ${loading && data && !cambiando ? 'is-loading' : ''}`} ref={ancla}>
        <CargaFlotante enTarjeta visible={cambiando && !cambiaEn('desde')} titulo="Buscando tus ventas" />
        <CargaFlotante visible={cambiando && cambiaEn('desde')} detalle={periodo.texto} />
        <div className="tabla-toolbar">
          <label className="buscador">
            <Icon name="search" />
            <input type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar por número de venta o comprador…" aria-label="Buscar ventas" />
            {busqueda && <button type="button" className="buscador-limpiar" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda"><Icon name="x" /></button>}
          </label>
        </div>
        {error && !data ? <ErrorCarga error={error} onReintentar={reload} />
          : !data ? <TablaCargando columnas={6} />
          : !data.rows.length ? (
            <Empty icono="receipt" titulo={estado === 'sin' && !q && !fuente ? 'No hay ventas sin facturar' : 'No hay ventas con este filtro'}>
              {estado === 'sin' && !q && !fuente ? 'Todo lo vendido en el período ya tiene su factura. 🎉' : 'Probá con otro período, tienda o búsqueda.'}
            </Empty>
          ) : (
            <>
              <div className="table-wrap">
                <table className="tabla-facturas">
                  <thead>
                    <tr>
                      <th className="col-check">
                        {puedeFacturar && facturables.length > 0 && (
                          <input type="checkbox" checked={todasElegidas} onChange={alternarTodas} aria-label="Elegir todas las de esta página" />
                        )}
                      </th>
                      <th>Venta</th><th className="col-fecha">Fecha</th><th>Comprador</th><th className="col-num">Total</th><th>Factura</th><th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map(v => (
                      <tr key={clave(v)} className={seleccion.has(clave(v)) ? 'is-elegida' : ''}>
                        <td className="col-check">
                          {puedeFacturar && v.facturable && (
                            <input type="checkbox" checked={seleccion.has(clave(v))} onChange={() => alternar(v)} aria-label={`Elegir la venta ${v.numero}`} />
                          )}
                        </td>
                        <td>
                          <span className="factura-venta">
                            <i className={`factura-fuente-punto is-${FUENTES[v.fuente]?.tono}`} />
                            <strong>{v.numero || v.ref}</strong>
                            <small>{FUENTES[v.fuente]?.label}</small>
                          </span>
                        </td>
                        <td className="col-fecha">{fechaCorta(v.fecha)}</td>
                        <td>{v.comprador || <span className="muted">Consumidor final</span>}</td>
                        <td className="col-num"><strong>{pesos(v.total)}</strong>{v.moneda !== 'ARS' && <small className="muted"> {v.moneda}</small>}</td>
                        <td><EstadoFactura venta={v} /></td>
                        <td>
                          <div className="cell-actions">
                            {v.factura && ['Aprobada', 'Anulada'].includes(v.factura.resultado) && (
                              <Link className="icon-btn" to={`/facturas/${v.factura.id}`} title="Ver e imprimir la factura"><Icon name="printer" /></Link>
                            )}
                            {puedeFacturar && v.facturable && (
                              <button type="button" className="btn btn-outline btn-sm" onClick={() => setEmitiendo(v)}><Icon name="receipt" /> Facturar</button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={data.page} totalPages={data.totalPages} total={data.total} pageSize={data.pageSize} unidad="ventas" ancla={ancla} />
            </>
          )}
      </div>

      {elegidas.length > 0 && (
        <div className="factura-barra-masiva" role="region" aria-label="Facturar las elegidas">
          <span><strong>{elegidas.length}</strong> {elegidas.length === 1 ? 'venta elegida' : 'ventas elegidas'} · {pesos(montoElegido)}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setSeleccion(new Map())}>Limpiar</button>
          <button type="button" className="btn btn-primary" onClick={() => setMasivo(elegidas)}><Icon name="zap" /> Facturar {elegidas.length === 1 ? 'la venta' : `las ${elegidas.length}`}</button>
        </div>
      )}

      <Modal open={Boolean(emitiendo)} onClose={() => setEmitiendo(null)} wide>
        {emitiendo && <EmitirFactura clienteId={clienteId} venta={emitiendo} onCerrar={() => setEmitiendo(null)} onListo={() => { setEmitiendo(null); reload(); }} />}
      </Modal>
      <Modal open={Boolean(masivo)} onClose={() => {}} wide>
        {masivo && <FacturarMasivo clienteId={clienteId} ventas={masivo}
                                   onCerrar={() => { setMasivo(null); setSeleccion(new Map()); reload(); }} />}
      </Modal>
    </>
  );
}

function EstadoFactura({ venta }) {
  const f = venta.factura;
  if (venta.moneda !== 'ARS') return <span className="badge badge-neutral" data-ayuda="Por ahora se facturan solo ventas en pesos">En {venta.moneda}</span>;
  if (!f || f.resultado === 'Anulada') return <span className="badge badge-neutral">Sin factura</span>;
  if (f.resultado === 'Aprobada') return <span className="badge badge-activo" data-ayuda={`CAE ${f.cae}`}>{f.numero}</span>;
  if (f.resultado === 'Pendiente') return <span className="badge badge-pendiente" data-ayuda={f.mensaje || 'Esperando respuesta de ARCA'}>Pendiente</span>;
  return <span className="badge badge-error" data-ayuda={f.mensaje || ''}>Rechazada</span>;
}

// Modal de una venta: el comprador (consumidor final por defecto) y la vista previa.
function EmitirFactura({ clienteId, venta, onCerrar, onListo }) {
  const avisar = useAvisar();
  const [receptor, setReceptor] = useState({ docTipo: 99, docNumero: '', condicionIva: 5, nombre: venta.comprador || '' });
  const [previa, setPrevia] = useState(null);
  const [errorPrevia, setErrorPrevia] = useState(null);
  const [emitiendo, setEmitiendo] = useState(false);
  const [resultado, setResultado] = useState(null);
  const { data: cat } = useApi(`/clientes/${clienteId}/facturas/config`);

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        setPrevia(await api(`/clientes/${clienteId}/facturas/previa`, { method: 'POST', body: { fuente: venta.fuente, ref: venta.ref, receptor }, signal: ctrl.signal }));
        setErrorPrevia(null);
      } catch (err) { if (err.name !== 'AbortError') setErrorPrevia(err.message); }
    }, 300);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [clienteId, venta, receptor]);

  const cambiar = c => setReceptor(r => ({ ...r, ...c }));
  const emitir = async () => {
    if (emitiendo) return;
    setEmitiendo(true);
    try {
      const r = await api(`/clientes/${clienteId}/facturas/emitir`, { method: 'POST', body: { fuente: venta.fuente, ref: venta.ref, receptor } });
      avisar(r);
      setResultado(r.emision);
    } catch (err) { avisar(err); }
    setEmitiendo(false);
  };

  if (resultado?.resultado === 'aprobada') {
    return (
      <div className="alta-lista">
        <span className="alta-lista-icono"><Icon name="checkCircle" /></span>
        <h3>{resultado.comprobante}</h3>
        <p className="muted">CAE <code>{resultado.cae}</code>{resultado.mensaje ? ` · ${resultado.mensaje}` : ''}</p>
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onListo}>Listo</button>
          <Link className="btn btn-primary" to={`/facturas/${resultado.id}`}><Icon name="printer" /> Ver e imprimir</Link>
        </div>
      </div>
    );
  }

  const docs = cat?.catalogos?.documentos || [{ id: 99, nombre: 'Sin identificar' }, { id: 96, nombre: 'DNI' }, { id: 80, nombre: 'CUIT' }];
  const condiciones = cat?.catalogos?.condicionesReceptor || [{ id: 5, nombre: 'Consumidor Final' }];
  const c = previa?.comprobante;
  const error = errorPrevia || previa?.error;

  return (
    <Form onSubmit={emitir}>
      <h3>Facturar la venta {venta.numero}</h3>
      <p className="muted">{FUENTES[venta.fuente]?.label} · {fechaCorta(venta.fecha)}</p>

      <div className="factura-emitir">
        <div>
          <div className="campo-titulo">¿A quién?</div>
          <div className="form-grid-2">
            <label>
              Documento
              <select value={receptor.docTipo} onChange={e => cambiar({ docTipo: Number(e.target.value), docNumero: Number(e.target.value) === 99 ? '' : receptor.docNumero })}>
                {docs.map(d => <option key={d.id} value={d.id}>{d.nombre}</option>)}
              </select>
            </label>
            <label>
              Número
              <input inputMode="numeric" value={receptor.docNumero} disabled={receptor.docTipo === 99} maxLength={13}
                     onChange={e => cambiar({ docNumero: e.target.value.replace(/[^\d-]/g, '') })} placeholder={receptor.docTipo === 80 ? '20-12345678-9' : '12345678'} />
            </label>
          </div>
          <label>
            Condición frente al IVA
            <select value={receptor.condicionIva} onChange={e => cambiar({ condicionIva: Number(e.target.value) })}>
              {condiciones.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </select>
          </label>
          <label>
            Nombre o razón social
            <input value={receptor.nombre} maxLength={200} onChange={e => cambiar({ nombre: e.target.value })} placeholder="Consumidor Final" />
          </label>
        </div>

        <aside className="factura-previa">
          {!previa && !errorPrevia ? <CargaRyu chico texto="Armando la factura…" /> : (
            <>
              <div className="factura-previa-letra">{c?.letra || '·'}</div>
              <strong>{c?.nombre || 'Factura'}</strong>
              <small className="muted">Punto de venta {previa?.puntoVenta} · {previa?.entorno === 'Produccion' ? 'Producción' : 'Prueba (homologación)'}</small>
              <dl>
                {c?.iva > 0 && <><dt>Neto</dt><dd>{pesos(c.neto)}</dd><dt>IVA {c.alicuotaIva}%</dt><dd>{pesos(c.iva)}</dd></>}
                <dt className="is-total">Total</dt><dd className="is-total">{pesos(c?.total ?? venta.total)}</dd>
              </dl>
            </>
          )}
        </aside>
      </div>

      {error && <div className="alert alert-warning"><Icon name="alertTriangle" /> {error}</div>}
      {resultado && resultado.resultado !== 'aprobada' && <div className="alert alert-error">{resultado.mensaje}</div>}

      <div className="modal-actions">
        <button type="button" className="btn btn-outline" onClick={onCerrar}>Cancelar</button>
        <button type="submit" className="btn btn-primary" disabled={emitiendo || !previa || Boolean(error)}>
          {emitiendo ? <><span className="spinner spinner-sm" /> Pidiendo el CAE…</> : <><Icon name="send" /> Emitir {c?.nombre || 'factura'}</>}
        </button>
      </div>
    </Form>
  );
}

// Masivo: de a una venta (el número lo da ARCA en orden), con progreso y frenable.
// Cada una sale a consumidor final; las que necesitan otros datos quedan con su motivo.
function FacturarMasivo({ clienteId, ventas, onCerrar }) {
  const [estado, setEstado] = useState(() => ventas.map(v => ({ venta: v, resultado: null, mensaje: '' })));
  const [corriendo, setCorriendo] = useState(false);
  const [terminado, setTerminado] = useState(false);
  const frenar = useRef(false);

  const correr = async () => {
    setCorriendo(true);
    frenar.current = false;
    let fallasSeguidas = 0;
    for (let i = 0; i < ventas.length; i++) {
      if (frenar.current) break;
      if (estado[i].resultado === 'aprobada') continue;
      setEstado(e => e.map((x, j) => (j === i ? { ...x, resultado: 'enviando' } : x)));
      let r;
      try {
        const resp = await api(`/clientes/${clienteId}/facturas/emitir`, { method: 'POST', body: { fuente: ventas[i].fuente, ref: ventas[i].ref } });
        r = resp.emision || { resultado: 'aprobada', mensaje: resp.mensaje };
        if (!r.mensaje) r.mensaje = resp.mensaje;
      } catch (err) {
        r = err.data?.emision || { resultado: 'rechazada', mensaje: err.message };
        if (!r.mensaje) r.mensaje = err.message;
      }
      setEstado(e => e.map((x, j) => (j === i ? { ...x, resultado: r.resultado, mensaje: r.comprobante || r.mensaje } : x)));
      // Si ARCA no responde o falta configuración, no tiene sentido seguir martillando.
      fallasSeguidas = r.resultado === 'pendiente' ? fallasSeguidas + 1 : 0;
      if (fallasSeguidas >= 3) break;
    }
    setCorriendo(false);
    setTerminado(true);
  };

  const hechas = estado.filter(x => x.resultado && x.resultado !== 'enviando').length;
  const ok = estado.filter(x => x.resultado === 'aprobada').length;
  const mal = estado.filter(x => ['rechazada', 'pendiente'].includes(x.resultado)).length;
  const pct = Math.round((hechas / ventas.length) * 100);
  const total = ventas.reduce((s, v) => s + v.total, 0);

  return (
    <div className="factura-masivo">
      <h3>Facturar {ventas.length} {ventas.length === 1 ? 'venta' : 'ventas'}</h3>
      <p className="muted">
        {!corriendo && !terminado
          ? <>Se emiten de a una, a <strong>consumidor final</strong>, por {pesos(total)} en total. Si alguna necesita el DNI o CUIT del comprador, queda marcada para hacerla a mano.</>
          : terminado ? <>Listo: <strong>{ok}</strong> {ok === 1 ? 'emitida' : 'emitidas'}{mal ? <>, <strong>{mal}</strong> con problemas</> : ''}.</>
          : <>Emitiendo… no cierres esta ventana.</>}
      </p>
      <div className="factura-progreso" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${pct}%` }} />
        <em>{hechas} / {ventas.length}</em>
      </div>
      <ul className="factura-masivo-lista">
        {estado.map(({ venta: v, resultado, mensaje }) => (
          <li key={`${v.fuente}|${v.ref}`} className={resultado ? `is-${resultado}` : ''}>
            <span className="factura-masivo-icono">
              {resultado === 'enviando' ? <span className="spinner spinner-sm" />
                : resultado === 'aprobada' ? <Icon name="checkCircle" />
                : resultado ? <Icon name="alertTriangle" /> : <Icon name="clock" />}
            </span>
            <strong>{v.numero || v.ref}</strong>
            <span className="muted">{pesos(v.total)}</span>
            <small>{mensaje}</small>
          </li>
        ))}
      </ul>
      <div className="modal-actions">
        {corriendo ? (
          <button type="button" className="btn btn-outline" onClick={() => { frenar.current = true; }}><Icon name="x" /> Frenar después de esta</button>
        ) : (
          <>
            <button type="button" className="btn btn-outline" onClick={onCerrar}>{terminado ? 'Cerrar' : 'Cancelar'}</button>
            {(!terminado || mal > 0) && (
              <button type="button" className="btn btn-primary" onClick={correr}>
                <Icon name="zap" /> {terminado ? 'Reintentar las que fallaron' : 'Empezar'}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ── Emitidas ────────────────────────────────────────────────────────────────

function Emitidas({ clienteId, habilitada, puedeEditar }) {
  const [params, setParams] = useSearchParams();
  const periodo = usePeriodo('30');
  const resultado = params.get('resultado') || '';
  const q = params.get('q') || '';
  const page = paginaDe(params);
  const [busqueda, setBusqueda] = useBusqueda(params, setParams);
  const qs = new URLSearchParams({ desde: periodo.desde, hasta: periodo.hasta, page: String(page), ...(resultado ? { resultado } : {}), ...(q ? { q } : {}) });
  const { data, error, loading, cambiando, cambiaEn, reload } = useApi(`/clientes/${clienteId}/facturas/comprobantes?${qs}`);
  useEnVivo(['factura'], reload);
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const [ocupado, setOcupado] = useState(null);
  const ancla = useRef(null);
  const r = data?.resumen;

  const cambiar = c => {
    const n = new URLSearchParams(params);
    for (const [k, v] of Object.entries(c)) { if (!v) n.delete(k); else n.set(k, v); }
    n.delete('page');
    setParams(n, { replace: true });
  };

  const accion = async (f, tipo) => {
    if (tipo === 'anular' && !(await confirmar({
      titulo: `¿Anular la ${f.nombre} ${f.numero}?`, boton: 'Emitir nota de crédito',
      mensaje: `Se emite una Nota de Crédito por ${pesos(f.importeTotal)} que la anula en ARCA. La venta vuelve a quedar para facturar.`,
    }))) return;
    setOcupado(f.id);
    try { avisar(await api(`/clientes/${clienteId}/facturas/comprobantes/${f.id}/${tipo}`, { method: 'POST' })); } catch (err) { avisar(err); }
    setOcupado(null);
    reload();
  };

  return (
    <>
      <div className="links-toolbar factura-toolbar">
        <Periodo desde={periodo.desde} hasta={periodo.hasta} preset={periodo.preset} onPreset={periodo.elegirPreset} onFechas={periodo.elegirFechas} />
      </div>
      <Stats>
        <Stat icono="receipt" tono="success" valor={r && pesosCorto(r.neto)} texto="facturado neto (facturas − notas de crédito)" cargando={!r} />
        <Stat icono="fileText" tono="info" valor={r?.facturas} texto={`${r?.facturas === 1 ? 'factura' : 'facturas'} · ${r?.notas ?? 0} ${r?.notas === 1 ? 'nota de crédito' : 'notas de crédito'}`} cargando={!r} />
        <Stat icono="alertTriangle" tono="warning" valor={r?.conProblemas} texto="rechazadas o pendientes" alerta={r?.conProblemas > 0} cargando={!r} />
      </Stats>
      <div className="chip-row links-filtros">
        {RESULTADOS.map(([c, label]) => (
          <button key={c || 'todos'} type="button" className={`chip ${resultado === c ? 'active' : ''}`} onClick={() => cambiar({ resultado: c })}>{label}</button>
        ))}
      </div>
      <div className={`card ${loading && data && !cambiando ? 'is-loading' : ''}`} ref={ancla}>
        <CargaFlotante enTarjeta visible={cambiando && !cambiaEn('desde')} titulo="Buscando tus comprobantes" />
        <CargaFlotante visible={cambiando && cambiaEn('desde')} detalle={periodo.texto} />
        <div className="tabla-toolbar">
          <label className="buscador">
            <Icon name="search" />
            <input type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar por número, comprador, documento, venta o CAE…" aria-label="Buscar comprobantes" />
            {busqueda && <button type="button" className="buscador-limpiar" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda"><Icon name="x" /></button>}
          </label>
        </div>
        {error && !data ? <ErrorCarga error={error} onReintentar={reload} />
          : !data ? <TablaCargando columnas={6} />
          : !data.rows.length ? (
            <Empty icono="receipt" titulo={q || resultado ? 'No hay comprobantes con este filtro' : 'Todavía no emitiste comprobantes en este período'}>
              {q || resultado ? 'Probá con otro período o búsqueda.' : 'Facturá desde "Por facturar".'}
            </Empty>
          ) : (
            <>
              <div className="table-wrap">
                <table className="tabla-facturas">
                  <thead>
                    <tr><th>Comprobante</th><th className="col-fecha">Fecha</th><th>Comprador</th><th className="col-num">Total</th><th>CAE</th><th className="col-center">Estado</th><th /></tr>
                  </thead>
                  <tbody>
                    {data.rows.map(f => (
                      <tr key={f.id}>
                        <td>
                          <span className="factura-venta">
                            <span className={`factura-letra ${f.tipo === 'NotaDeCredito' ? 'is-nota' : ''}`}>{f.letra}</span>
                            <strong>{f.numero || 'Sin número'}</strong>
                            <small>{f.nombre}{f.ventaNumero ? ` · venta ${f.ventaNumero}` : ''}</small>
                          </span>
                        </td>
                        <td className="col-fecha">{fechaDia(f.fecha)}</td>
                        <td>{f.receptor || 'Consumidor Final'}{f.docTipo !== 99 && <small className="muted"> · {f.docNumero}</small>}</td>
                        <td className="col-num"><strong>{f.tipo === 'NotaDeCredito' ? '−' : ''}{pesos(f.importeTotal)}</strong></td>
                        <td>{f.cae ? <code className="factura-cae">{f.cae}</code> : <span className="muted">—</span>}</td>
                        <td className="col-center">
                          <span className={`badge ${BADGE_RESULTADO[f.resultado] || 'badge-neutral'}`} data-ayuda={f.mensaje || undefined}>{f.resultado}</span>
                          {f.entorno === 'Homologacion' && <span className="factura-chip-prueba" data-ayuda="Emitida en el entorno de pruebas de ARCA">prueba</span>}
                        </td>
                        <td>
                          <div className="cell-actions">
                            {['Aprobada', 'Anulada'].includes(f.resultado) && (
                              <Link className="icon-btn" to={`/facturas/${f.id}`} title="Ver e imprimir"><Icon name="printer" /></Link>
                            )}
                            {puedeEditar && habilitada && ['Rechazada', 'Pendiente'].includes(f.resultado) && (
                              <button type="button" className="icon-btn" title="Reintentar" disabled={ocupado === f.id} onClick={() => accion(f, 'reintentar')}><Icon name="refresh" /></button>
                            )}
                            {puedeEditar && habilitada && f.tipo === 'Factura' && f.resultado === 'Aprobada' && (
                              <button type="button" className="icon-btn danger" title="Anular con nota de crédito" disabled={ocupado === f.id} onClick={() => accion(f, 'anular')}><Icon name="rotateCcw" /></button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={data.page} totalPages={data.totalPages} total={data.total} pageSize={data.pageSize} unidad="comprobantes" ancla={ancla} />
            </>
          )}
      </div>
    </>
  );
}

// ── Configuración de ARCA ───────────────────────────────────────────────────

function descargar(nombre, contenido, tipo = 'application/pkcs10') {
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  const a = document.createElement('a');
  a.href = url; a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Configuracion({ clienteId, data, reload, puedeEditar }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const cfg = data?.config;
  const cat = data?.catalogos;
  const [form, setForm] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [estado, setEstado] = useState(null);
  const [probando, setProbando] = useState(false);
  useEffect(() => { if (cfg) setForm({ ...cfg }); }, [cfg]);

  if (!data || !form) return <div className="card"><CargaRyu texto="Cargando la configuración…" /></div>;
  const set = c => setForm(f => ({ ...f, ...c }));

  const guardar = async (cambios = {}) => {
    if (guardando) return;
    setGuardando(true);
    try {
      avisar(await api(`/clientes/${clienteId}/facturas/config`, { method: 'PUT', body: { ...form, ...cambios } }));
      reload();
    } catch (err) { avisar(err); }
    setGuardando(false);
  };
  const probar = async () => {
    setProbando(true);
    try { setEstado(await api(`/clientes/${clienteId}/facturas/estado`)); } catch (err) { avisar(err); }
    setProbando(false);
  };
  const pasarAProduccion = async () => {
    if (!(await confirmar({
      titulo: '¿Pasar a Producción?', boton: 'Pasar a Producción', peligro: false,
      mensaje: cfg.modo === 'propio'
        ? 'Desde ahora los comprobantes tienen validez fiscal. Necesitás un certificado de PRODUCCIÓN de ARCA (el de homologación no sirve) y un punto de venta "Web Services".'
        : 'Desde ahora los comprobantes tienen validez fiscal. Antes tenés que haberle delegado a Ryu Hub la Facturación Electrónica en ARCA y creado tu punto de venta "Web Services" (está en la guía).',
    }))) return;
    set({ entorno: 'Produccion' });
    guardar({ entorno: 'Produccion' });
  };

  return (
    <div className="factura-config">
      <section className="card ajuste-card">
        <header className="ajuste-cabeza">
          <span className="ajuste-icono"><Icon name="building" /></span>
          <div><h3>Tus datos fiscales</h3><p>Con qué CUIT y punto de venta se emiten las facturas.</p></div>
        </header>
        <Form onSubmit={() => guardar()}>
          <fieldset disabled={!puedeEditar} className="factura-fieldset">
            <div className="form-grid-2">
              <label>
                CUIT
                <input required inputMode="numeric" maxLength={13} value={form.cuit} onChange={e => set({ cuit: e.target.value.replace(/[^\d-]/g, '') })} placeholder="20-12345678-9" />
              </label>
              <label>
                Punto de venta
                <input required type="number" min={1} max={99998} value={form.puntoVenta ?? ''} onChange={e => set({ puntoVenta: e.target.value })} placeholder="Ej. 3" />
                <small className="field-hint">El que creaste en ARCA de tipo «Web Services».</small>
              </label>
            </div>
            <div className="campo-titulo">Condición frente al IVA</div>
            <div className="segmentado factura-segmentado" role="radiogroup" aria-label="Condición frente al IVA">
              {(cat?.condicionesEmisor || []).map(c => (
                <button key={c.id} type="button" role="radio" aria-checked={form.condicionIva === c.id} className={form.condicionIva === c.id ? 'active' : ''} onClick={() => set({ condicionIva: c.id })}>{c.nombre}</button>
              ))}
            </div>
            <small className="field-hint">{form.condicionIva === 'RI' ? 'Emitís Factura A a responsables inscriptos y monotributistas con CUIT, y B al resto.' : 'Emitís Factura C (sin IVA discriminado).'}</small>
            <div className="form-grid-2">
              <label>
                Qué vendés
                <select value={form.concepto} onChange={e => set({ concepto: Number(e.target.value) })}>
                  <option value={1}>Productos</option>
                  <option value={2}>Servicios</option>
                  <option value={3}>Productos y servicios</option>
                </select>
              </label>
              {form.condicionIva === 'RI' && (
                <label>
                  Alícuota de IVA
                  <select value={form.alicuotaIva} onChange={e => set({ alicuotaIva: Number(e.target.value) })}>
                    {(cat?.alicuotas || [21]).map(a => <option key={a} value={a}>{String(a).replace('.', ',')}%</option>)}
                  </select>
                  <small className="field-hint">Los precios de tus ventas ya incluyen el IVA.</small>
                </label>
              )}
            </div>
            <div className="factura-entorno-fila">
              <div>
                <strong>Entorno: {form.entorno === 'Produccion' ? 'Producción' : 'Prueba (homologación)'}</strong>
                <small className="muted">{form.entorno === 'Produccion' ? 'Los comprobantes tienen validez fiscal.'
                  : cfg.modo === 'propio' ? 'Para probar sin validez fiscal, con un certificado de homologación.'
                  : 'Para probar sin validez fiscal. ARCA no tiene delegaciones en prueba: pedinos que habilitemos tu CUIT, o pasá directo a Producción.'}</small>
              </div>
              {form.entorno === 'Produccion'
                ? <button type="button" className="btn btn-outline btn-sm" onClick={() => { set({ entorno: 'Homologacion' }); guardar({ entorno: 'Homologacion' }); }}>Volver a prueba</button>
                : <button type="button" className="btn btn-outline btn-sm" onClick={pasarAProduccion}><Icon name="rocket" /> Pasar a Producción</button>}
            </div>
            <div className="modal-actions">
              <button type="submit" className="btn btn-primary" disabled={guardando}>{guardando ? <><span className="spinner spinner-sm" /> Guardando…</> : 'Guardar datos'}</button>
            </div>
          </fieldset>
        </Form>
      </section>

      {cfg.modo === 'propio'
        ? <Certificado clienteId={clienteId} cfg={cfg} puedeEditar={puedeEditar} reload={reload} />
        : <ConexionRyu clienteId={clienteId} cfg={cfg} puedeEditar={puedeEditar} reload={reload} />}

      <section className="card ajuste-card factura-encendido">
        <header className="ajuste-cabeza">
          <span className="ajuste-icono"><Icon name="zap" /></span>
          <div><h3>Facturación</h3><p>{cfg.habilitada ? 'Prendida: podés facturar tus ventas.' : 'Apagada: nadie puede emitir comprobantes.'}</p></div>
          <button type="button" role="switch" aria-checked={cfg.habilitada} className="mini-switch" disabled={!puedeEditar || guardando || (!conectada(cfg) && !cfg.habilitada)}
                  aria-label={cfg.habilitada ? 'Apagar la facturación' : 'Prender la facturación'} onClick={() => guardar({ habilitada: !cfg.habilitada })}>
            <span />
          </button>
        </header>
        <div className="factura-probar">
          <button type="button" className="btn btn-outline" onClick={probar} disabled={probando}>
            {probando ? <><span className="spinner spinner-sm" /> Probando con ARCA…</> : <><Icon name="activity" /> Probar la conexión</>}
          </button>
          {estado && (
            <ul className="factura-estado">
              <li className={estado.servidores?.ok ? 'is-ok' : 'is-mal'}><Icon name={estado.servidores?.ok ? 'checkCircle' : 'alertTriangle'} /> Servidores de ARCA: {estado.servidores?.ok ? 'funcionando' : estado.servidores?.error || 'con problemas'}</li>
              {estado.login ? (
                <li className={estado.login.ok ? 'is-ok' : 'is-mal'}>
                  <Icon name={estado.login.ok ? 'checkCircle' : 'alertTriangle'} />
                  {estado.login.ok
                    ? `${estado.login.modo === 'propio' ? 'Tu certificado entra bien' : 'ARCA autoriza a Ryu Hub a facturar por tu CUIT'}. Último comprobante del punto de venta: ${estado.login.ultimo}`
                    : `No pudimos entrar: ${estado.login.error}`}
                </li>
              ) : <li className="is-mal"><Icon name="alertTriangle" /> Guardá tu CUIT y el punto de venta para probar el ingreso.</li>}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

// Lo normal: Ryu Hub factura con su certificado y el negocio solo lo autoriza en
// ARCA (delegación) y crea el punto de venta. El certificado propio queda como
// opción avanzada, plegada.
function ConexionRyu({ clienteId, cfg, puedeEditar, reload }) {
  const avisar = useAvisar();
  const ryu = cfg.ryu || {};
  const activo = ryu.entornos?.[cfg.entorno];
  const datosOk = Boolean(cfg.cuit && cfg.puntoVenta);
  const copiar = async () => {
    try { await navigator.clipboard.writeText(ryu.cuit); avisar({ ok: true, tipo: 'success', mensaje: 'CUIT Copiado' }); } catch { /* sin portapapeles: se ve en pantalla */ }
  };

  return (
    <div className="factura-conexion">
      <section className="card ajuste-card factura-cert">
        <header className="ajuste-cabeza">
          <span className="ajuste-icono"><Icon name="shieldCheck" /></span>
          <div>
            <h3>Conexión con ARCA</h3>
            <p>{ryu.razonSocial || 'Ryu Hub'} pide el CAE en tu nombre con su propio certificado. Vos solo lo autorizás una vez en ARCA: no hay que generar ni subir certificados.</p>
          </div>
        </header>

        {!activo && (
          <p className="factura-aviso"><Icon name="alertTriangle" /> Ryu Hub todavía no activó la facturación de {cfg.entorno === 'Produccion' ? 'producción' : 'prueba'}. Podés ir haciendo los pasos: te avisamos cuando esté.</p>
        )}

        <ol className="factura-pasos">
          <li className="is-actual">
            <strong>Autorizá a Ryu Hub en ARCA</strong>
            <p className="muted">
              Entrá a <a href="https://auth.afip.gob.ar/contribuyente_/login.xhtml" target="_blank" rel="noreferrer">ARCA con tu clave fiscal <Icon name="externalLink" /></a> ›
              {' '}<em>Administrador de Relaciones de Clave Fiscal</em> › <em>Nueva relación</em> › <em>Buscar</em> ›
              {' '}<strong>ARCA › WebServices › Facturación Electrónica</strong>. En <em>Representante</em> poné este CUIT y confirmá:
            </p>
            {ryu.cuit ? (
              <div className="factura-paso-fila">
                <code className="factura-cuit-ryu">{formatoCuit(ryu.cuit)}</code>
                <button type="button" className="btn btn-outline btn-sm" onClick={copiar}><Icon name="copy" /> Copiar</button>
                <small className="muted">{ryu.razonSocial}</small>
              </div>
            ) : <p className="muted">Pedinos el CUIT de Ryu Hub para este paso.</p>}
          </li>
          <li className="is-actual">
            <strong>Creá un punto de venta para Ryu Hub</strong>
            <p className="muted">
              En ARCA › <em>Administración de puntos de venta y domicilios</em> › <em>A/B/M de Puntos de venta</em> › <em>Agregar</em>.
              {' '}Elegí un número que no uses y el sistema <strong>Factura Electrónica - Monotributo - Web Services</strong> (si sos monotributista)
              {' '}o <strong>RECE para aplicativo y web services</strong> (responsable inscripto o exento). Cargá ese número arriba.
            </p>
          </li>
          <li className={datosOk ? 'is-hecho' : 'is-actual'}>
            <strong>Guardá tus datos y probá la conexión</strong>
            <p className="muted">Con tu CUIT y el punto de venta guardados, tocá <em>Probar la conexión</em> acá abajo. Si sale bien, prendé la facturación.</p>
          </li>
        </ol>

        <div className="factura-guia-fila">
          <Link to="/facturas/guia" className="btn btn-outline btn-sm"><Icon name="fileText" /> Ver la guía completa (PDF)</Link>
        </div>
      </section>

      {puedeEditar && (
        <details className="factura-avanzado">
          <summary>Prefiero usar mi propio certificado de ARCA</summary>
          <Certificado clienteId={clienteId} cfg={cfg} puedeEditar={puedeEditar} reload={reload} />
        </details>
      )}
    </div>
  );
}

// Certificado: lo generamos acá (clave + pedido CSR) para no pelear con openssl,
// o se sube uno propio (.crt + .key, o .pfx).
function Certificado({ clienteId, cfg, puedeEditar, reload }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const [modo, setModo] = useState('guiado'); // guiado | propio
  const [alias, setAlias] = useState('ryuhub');
  const [ocupado, setOcupado] = useState(false);
  const crt = useRef(null);
  const key = useRef(null);
  const pfx = useRef(null);
  const [password, setPassword] = useState('');
  const c = cfg.certificado;
  const paso = c ? 4 : cfg.csrPendiente ? 2 : 1;

  const generar = async () => {
    if (cfg.csrPendiente && !(await confirmar({ titulo: '¿Generar otro pedido?', boton: 'Generar otro', peligro: false, mensaje: 'El pedido anterior deja de servir: si ya lo subiste a ARCA, tenés que subir el nuevo.' }))) return;
    setOcupado(true);
    try {
      const r = await api(`/clientes/${clienteId}/facturas/certificado/csr`, { method: 'POST', body: { alias } });
      avisar(r);
      descargar(`pedido-arca-${alias}.csr`, r.csr);
      reload();
    } catch (err) { avisar(err); }
    setOcupado(false);
  };
  const bajarPedido = async () => {
    try {
      const r = await fetch(`/api/clientes/${clienteId}/facturas/certificado/csr`, { credentials: 'same-origin' });
      if (!r.ok) throw new Error('No Hay Un Pedido Pendiente');
      descargar('pedido-arca.csr', await r.text());
    } catch (err) { avisar(err); }
  };
  const subir = async () => {
    const form = new FormData();
    if (modo === 'propio' && pfx.current?.files[0]) {
      form.append('pfx', pfx.current.files[0]);
      form.append('password', password);
    } else {
      if (!crt.current?.files[0]) return avisar({ ok: false, tipo: 'warning', mensaje: 'Elegí El Archivo .crt Que Te Dio ARCA' });
      form.append('crt', crt.current.files[0]);
      if (modo === 'propio' && key.current?.files[0]) form.append('key', key.current.files[0]);
    }
    setOcupado(true);
    try { avisar(await api(`/clientes/${clienteId}/facturas/certificado`, { method: 'POST', body: form })); reload(); } catch (err) { avisar(err); }
    setOcupado(false);
  };
  const borrar = async () => {
    if (!(await confirmar({ titulo: '¿Quitar tu certificado?', boton: 'Quitar', mensaje: 'Volvés a facturar con el certificado de Ryu Hub (tenés que tenerlo autorizado en ARCA). La facturación queda apagada hasta que la prendas.' }))) return;
    try { avisar(await api(`/clientes/${clienteId}/facturas/certificado`, { method: 'DELETE' })); reload(); } catch (err) { avisar(err); }
  };

  return (
    <section className="card ajuste-card factura-cert">
      <header className="ajuste-cabeza">
        <span className="ajuste-icono"><Icon name="key" /></span>
        <div><h3>Tu certificado de ARCA</h3><p>{c ? 'Facturás con tu propio certificado en vez del de Ryu Hub.' : 'Opcional: si lo cargás, se usa en vez del de Ryu Hub.'} La clave privada queda cifrada y nunca sale de acá.</p></div>
      </header>

      {c ? (
        <div className={`factura-cert-ok ${c.dias != null && c.dias < 30 ? 'is-vence' : ''}`}>
          <Icon name={c.dias != null && c.dias < 30 ? 'alertTriangle' : 'shieldCheck'} />
          <div>
            <strong>{c.sujeto}</strong>
            <small>Vence el {fechaDia(c.vence)}{c.dias != null ? ` (${c.dias < 0 ? 'vencido' : `en ${c.dias} días`})` : ''}</small>
          </div>
          {puedeEditar && <button type="button" className="btn btn-outline btn-sm" onClick={borrar}><Icon name="trash" /> Quitar</button>}
        </div>
      ) : !puedeEditar ? <p className="muted">Todavía no hay un certificado cargado.</p> : (
        <>
          <div className="tabs-mini factura-cert-modo" role="tablist">
            <button type="button" role="tab" aria-selected={modo === 'guiado'} className={modo === 'guiado' ? 'active' : ''} onClick={() => setModo('guiado')}><Icon name="sparkles" /> Te guiamos</button>
            <button type="button" role="tab" aria-selected={modo === 'propio'} className={modo === 'propio' ? 'active' : ''} onClick={() => setModo('propio')}><Icon name="upload" /> Ya tengo uno</button>
          </div>

          {modo === 'guiado' ? (
            <ol className="factura-pasos">
              <li className={paso > 1 ? 'is-hecho' : 'is-actual'}>
                <strong>Generá el pedido de certificado</strong>
                <p className="muted">Creamos tu clave y el archivo <code>.csr</code> para ARCA. Guardá primero tu CUIT arriba.</p>
                <div className="factura-paso-fila">
                  <input value={alias} maxLength={40} onChange={e => setAlias(e.target.value.replace(/[^A-Za-z0-9._-]/g, ''))} aria-label="Nombre del certificado" placeholder="ryuhub" />
                  <button type="button" className="btn btn-primary btn-sm" onClick={generar} disabled={ocupado}><Icon name="download" /> {cfg.csrPendiente ? 'Generar otro' : 'Generar y descargar'}</button>
                  {cfg.csrPendiente && <button type="button" className="btn btn-outline btn-sm" onClick={bajarPedido}>Descargar de nuevo</button>}
                </div>
              </li>
              <li className={paso === 2 ? 'is-actual' : paso > 2 ? 'is-hecho' : ''}>
                <strong>Subilo en ARCA y descargá el certificado</strong>
                <p className="muted">
                  Entrá a <a href="https://auth.afip.gob.ar/contribuyente_/login.xhtml" target="_blank" rel="noreferrer">ARCA con tu clave fiscal <Icon name="externalLink" /></a> ›
                  {' '}<em>Administración de Certificados Digitales</em> (para pruebas: <em>WSASS - Autogestión Certificados Homologación</em>) ›
                  {' '}<em>Agregar alias</em> con el mismo nombre, subí el <code>.csr</code> y descargá el <code>.crt</code>.
                </p>
                <p className="muted">
                  Después, en <em>Administrador de Relaciones de Clave Fiscal</em> › <em>Nueva relación</em>, asociá el servicio
                  {' '}<strong>Facturación Electrónica</strong> a ese certificado, y en <em>Puntos de venta</em> creá uno de tipo <strong>RECE / Web Services</strong>.
                </p>
              </li>
              <li className={paso === 2 ? 'is-actual' : ''}>
                <strong>Subí el <code>.crt</code> acá</strong>
                <div className="factura-paso-fila">
                  <input ref={crt} type="file" accept=".crt,.cer,.pem" aria-label="Certificado .crt" />
                  <button type="button" className="btn btn-primary btn-sm" onClick={subir} disabled={ocupado || !cfg.csrPendiente}>
                    {ocupado ? <><span className="spinner spinner-sm" /> Subiendo…</> : <><Icon name="upload" /> Subir certificado</>}
                  </button>
                </div>
              </li>
            </ol>
          ) : (
            <div className="factura-propio">
              <label>Certificado (<code>.crt</code>) <input ref={crt} type="file" accept=".crt,.cer,.pem" /></label>
              <label>Clave privada (<code>.key</code>) <input ref={key} type="file" accept=".key,.pem" /></label>
              <div className="factura-o"><span>o</span></div>
              <label>Archivo <code>.pfx</code> / <code>.p12</code> <input ref={pfx} type="file" accept=".pfx,.p12" /></label>
              <label>Contraseña del .pfx <input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="off" /></label>
              <div className="modal-actions">
                <button type="button" className="btn btn-primary" onClick={subir} disabled={ocupado}>
                  {ocupado ? <><span className="spinner spinner-sm" /> Subiendo…</> : <><Icon name="upload" /> Subir</>}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
