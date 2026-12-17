import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import Form from '../components/Form.jsx';
import { PageHead, useTitulo, ErrorCarga, CargaFlotante, Empty, TablaCargando } from '../components/ui.jsx';
import { usePeriodo, Periodo, fechaCorta, fechaLarga, hoyIso } from '../components/Periodo.jsx';
import { useApi, api } from '../lib/api.js';
import { useClienteId, usePermiso } from '../lib/auth.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { useEnVivo } from '../lib/eventos.jsx';
import { query } from '../lib/format.js';
import { plataEn, simbolo, MONEDAS, CampoMedio, nombreMedio, Segmento, cuandoVence } from '../components/Caja.jsx';

// Compras de mercadería (/caja/compras, docs/FUNCIONES.md › Caja): qué se le
// compró a cada proveedor, lo que se pagó (de una o en partes) y lo que se le
// debe. Cada pago es un egreso de Mercadería en el Flujo de Caja.

const ESTADOS = {
  pagada: { texto: 'Pagada', icono: 'checkCircle' },
  parcial: { texto: 'Pago parcial', icono: 'clock' },
  pendiente: { texto: 'A pagar', icono: 'clock' },
  vencida: { texto: 'Vencida', icono: 'alert' },
};

export default function CajaCompras() {
  useTitulo('Compras de Mercadería');
  const clienteId = useClienteId();
  const { editar } = usePermiso('caja');
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const periodo = usePeriodo('mes');
  const [params, setParams] = useSearchParams();
  const soloPendientes = params.get('pendientes') === '1';
  const ver = Number(params.get('ver')) || null;
  const { data, error, loading, cambiando, reload } = useApi(`/clientes/${clienteId}/caja/compras${query({
    desde: soloPendientes ? '' : periodo.desde, hasta: soloPendientes ? '' : periodo.hasta, pendientes: soloPendientes ? '1' : '',
  })}`);
  const { data: categorias } = useApi(`/clientes/${clienteId}/caja/categorias`);
  useEnVivo(['caja'], reload);

  const [form, setForm] = useState(null);     // null | {} (nueva) | compra (editar)
  const [pagando, setPagando] = useState(null);
  const [abierta, setAbierta] = useState(ver);
  const [buscar, setBuscar] = useState('');
  useEffect(() => { if (ver) setAbierta(ver); }, [ver]);

  const cambiarParam = (k, v) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    p.delete('ver');
    setParams(p, { replace: true });
  };

  const compras = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return (data?.compras || []).filter(c => !q || `${c.proveedor} ${c.comprobante || ''} ${c.items.map(i => i.nombre).join(' ')}`.toLowerCase().includes(q));
  }, [data, buscar]);
  const nombresItems = useMemo(() => [...new Set((data?.compras || []).flatMap(c => c.items.map(i => i.nombre)))], [data]);

  const borrar = async (c) => {
    const ok = await confirmar({
      titulo: '¿Borrar esta compra?',
      mensaje: c.pagos.length ? `Se borran también sus ${c.pagos.length === 1 ? 'pago' : `${c.pagos.length} pagos`} del Flujo de Caja.` : 'No tiene pagos cargados.',
      boton: 'Borrar compra',
    });
    if (!ok) return;
    try { avisar(await api(`/clientes/${clienteId}/caja/compras/${c.id}`, { method: 'DELETE' })); reload(); } catch (err) { avisar(err); }
  };
  const borrarPago = async (p) => {
    if (!(await confirmar({ titulo: '¿Borrar este pago?', mensaje: `${plataEn(p.monto)} del ${fechaLarga(p.fecha)}. La compra vuelve a quedar con esa deuda.`, boton: 'Borrar pago' }))) return;
    try { avisar(await api(`/clientes/${clienteId}/caja/movimientos/${p.id}`, { method: 'DELETE' })); reload(); } catch (err) { avisar(err); }
  };

  const cabecera = (
    <PageHead icono="shoppingBag" titulo="Compras de Mercadería" sub="Lo que le comprás a tus proveedores, lo que pagaste y lo que les debés.">
      {editar && <button type="button" className="btn btn-primary" onClick={() => setForm({})}><Icon name="plus" /> Nueva compra</button>}
    </PageHead>
  );
  if (error && !data) return <>{cabecera}<ErrorCarga error={error} onReintentar={reload} /></>;

  const resumen = data?.resumen || [];
  const deuda = data?.deuda || [];
  const principal = resumen[0] || { moneda: deuda[0]?.moneda || categorias?.monedaLocal || 'USD', comprado: 0, pagado: 0, compras: 0, unidades: 0 };
  const vencidas = (data?.compras || []).filter(c => c.estado === 'vencida').length;
  const proxVenc = deuda.map(d => d.proximoVencimiento).filter(Boolean).sort()[0];

  return (
    <div className="caja">
      {cabecera}
      <div className="caja-filtros">
        {!soloPendientes && <Periodo desde={periodo.desde} hasta={periodo.hasta} preset={periodo.preset} onPreset={periodo.elegirPreset} onFechas={periodo.elegirFechas} />}
        <Segmento etiqueta="Mostrar" chico valor={soloPendientes ? '1' : ''} onCambiar={v => cambiarParam('pendientes', v)}
                  opciones={[{ valor: '', texto: 'Por fecha', icono: 'calendar' }, { valor: '1', texto: 'Todo lo que debo', icono: 'clock' }]} />
      </div>

      <div className="caja-cuerpo">
        <CargaFlotante visible={cambiando} titulo="Buscando tus compras" />
        <section className="caja-kpis is-cuatro">
          <div className="caja-kpi">
            <span className="caja-kpi-icono"><Icon name="shoppingBag" /></span>
            <span className="caja-kpi-rotulo">{soloPendientes ? 'Compras con deuda' : 'Compraste'}</span>
            <strong>{data ? plataEn(principal.comprado, principal.moneda) : <span className="skeleton skeleton-num" />}</strong>
            <small className="caja-var is-neutro">{data ? `${principal.compras} ${principal.compras === 1 ? 'compra' : 'compras'}${principal.unidades ? ` · ${principal.unidades.toLocaleString('es-AR')} unidades` : ''}` : ' '}</small>
          </div>
          <div className="caja-kpi is-ingreso">
            <span className="caja-kpi-icono"><Icon name="checkCircle" /></span>
            <span className="caja-kpi-rotulo">Pagaste</span>
            <strong>{data ? plataEn(principal.pagado, principal.moneda) : <span className="skeleton skeleton-num" />}</strong>
            <small className="caja-var is-neutro">{data && principal.comprado ? `${Math.round((principal.pagado / principal.comprado) * 100)}% de lo comprado` : ' '}</small>
          </div>
          <div className={`caja-kpi ${vencidas ? 'is-error' : 'is-pendiente'}`}>
            <span className="caja-kpi-icono"><Icon name={vencidas ? 'alert' : 'clock'} /></span>
            <span className="caja-kpi-rotulo">Le debés a proveedores</span>
            <strong>{data ? (deuda.length ? deuda.map(d => plataEn(d.deuda, d.moneda)).join(' + ') : plataEn(0, principal.moneda)) : <span className="skeleton skeleton-num" />}</strong>
            <small className="caja-var is-neutro">{!data ? ' ' : !deuda.length ? 'No debés nada' : proxVenc ? `Lo próximo ${cuandoVence(proxVenc)}` : 'Sin fecha de vencimiento'}</small>
          </div>
          {resumen.length > 1 && (
            <div className="caja-kpi">
              <span className="caja-kpi-icono"><Icon name="wallet" /></span>
              <span className="caja-kpi-rotulo">En {resumen[1].moneda}</span>
              <strong>{plataEn(resumen[1].comprado, resumen[1].moneda)}</strong>
              <small className="caja-var is-neutro">pagaste {plataEn(resumen[1].pagado, resumen[1].moneda)}</small>
            </div>
          )}
        </section>

        <div className="caja-grilla is-lateral">
          <section className="card caja-tarjeta">
            <header className="caja-tarjeta-cabeza">
              <h2><Icon name="list" /> {soloPendientes ? 'Compras con deuda' : 'Compras del período'}</h2>
              <label className="caja-buscar">
                <Icon name="search" />
                <input type="search" placeholder="Proveedor, producto, factura…" value={buscar} aria-label="Buscar compras" onChange={e => setBuscar(e.target.value)} />
              </label>
            </header>
            {!data ? <TablaCargando filas={5} columnas={4} /> : compras.length ? (
              <ul className="compras-lista">
                {compras.map(c => (
                  <FilaCompra key={c.id} c={c} abierta={abierta === c.id} editar={editar}
                              onAbrir={() => setAbierta(abierta === c.id ? null : c.id)}
                              onPagar={() => setPagando(c)} onEditar={() => setForm(c)} onBorrar={() => borrar(c)} onBorrarPago={borrarPago} />
                ))}
              </ul>
            ) : (
              <Empty icono="shoppingBag" titulo={buscar ? 'Nada por acá' : soloPendientes ? 'No le debés nada a nadie' : 'Sin compras en estas fechas'}>
                {buscar ? 'Ninguna compra coincide con la búsqueda.' : soloPendientes ? 'Todas tus compras están pagas.' : 'Registrá lo que le comprás a tus proveedores y llevá la cuenta de lo que les debés.'}
              </Empty>
            )}
          </section>

          <aside className="card caja-tarjeta compras-proveedores">
            <header className="caja-tarjeta-cabeza"><h2><Icon name="building" /> Tus proveedores</h2></header>
            {!data ? <TablaCargando filas={4} columnas={2} /> : data.proveedores.length ? (
              <ul>
                {data.proveedores.slice(0, 10).map(p => {
                  const max = data.proveedores[0].comprado || 1;
                  return (
                    <li key={`${p.proveedor}|${p.moneda}`}>
                      <button type="button" onClick={() => setBuscar(buscar === p.proveedor ? '' : p.proveedor)} className={buscar === p.proveedor ? 'is-activo' : ''}>
                        <span className="compras-prov-nombre">{p.proveedor}<small>{p.compras} {p.compras === 1 ? 'compra' : 'compras'}</small></span>
                        <span className="compras-prov-monto">
                          {plataEn(p.comprado, p.moneda)}
                          {p.saldo > 0 && <small className="is-pendiente">debés {plataEn(p.saldo, p.moneda)}</small>}
                        </span>
                        <span className="caja-reparto-barra"><i style={{ width: `${(p.comprado / max) * 100}%` }} /></span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="caja-vacio-chico">Acá vas a ver a quién le comprás más y cuánto le debés a cada uno.</p>}
          </aside>
        </div>
      </div>

      {form && <CompraModal clienteId={clienteId} compra={form.id ? form : null} proveedores={data?.nombresProveedores || []} productos={nombresItems} monedaLocal={categorias?.monedaLocal} medios={categorias?.medios}
                            onCerrar={() => setForm(null)} onGuardado={reload} />}
      {pagando && <PagoModal clienteId={clienteId} compra={pagando} medios={categorias?.medios} onCerrar={() => setPagando(null)} onGuardado={reload} />}
    </div>
  );
}

function FilaCompra({ c, abierta, editar, onAbrir, onPagar, onEditar, onBorrar, onBorrarPago }) {
  const e = ESTADOS[c.estado];
  const pct = c.total ? Math.min(1, c.pagado / c.total) : 0;
  const unidades = c.items.reduce((a, i) => a + Number(i.cantidad || 0), 0);
  return (
    <li className={`compra estado-${c.estado} ${abierta ? 'is-abierta' : ''}`}>
      <button type="button" className="compra-fila" onClick={onAbrir} aria-expanded={abierta}>
        <span className="compra-fecha"><b>{fechaCorta(c.fecha).split(' ')[0]}</b><small>{fechaCorta(c.fecha).split(' ')[1]}</small></span>
        <span className="compra-texto">
          <strong>{c.proveedor}</strong>
          <small>
            {c.comprobante && <span>{c.comprobante}</span>}
            {c.items.length > 0 && <span>{c.items.length === 1 ? c.items[0].nombre : `${c.items.length} productos · ${unidades.toLocaleString('es-AR')} u.`}</span>}
            {c.saldo > 0 && c.vencimiento && <span className={c.estado === 'vencida' ? 'is-error' : ''}>{cuandoVence(c.vencimiento)}</span>}
          </small>
        </span>
        <span className="compra-monto">
          <b>{plataEn(c.total, c.moneda)}</b>
          <span className="compra-barra" title={`Pagado ${Math.round(pct * 100)}%`}><i style={{ width: `${pct * 100}%` }} /></span>
        </span>
        <span className={`caja-estado estado-${c.estado}`}><Icon name={e.icono} />{e.texto}</span>
        <Icon name="chevronDown" className="compra-flecha" />
      </button>
      {abierta && (
        <div className="compra-detalle">
          {c.items.length > 0 && (
            <table className="compra-items">
              <thead><tr><th>Producto</th><th>Cant.</th><th>Costo unit.</th><th>Subtotal</th></tr></thead>
              <tbody>
                {c.items.map((i, n) => (
                  <tr key={n}><td>{i.nombre}</td><td>{Number(i.cantidad).toLocaleString('es-AR')}</td><td>{plataEn(i.costo, c.moneda)}</td><td>{plataEn(i.cantidad * i.costo, c.moneda)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="compra-pagos">
            <h4>Pagos</h4>
            {c.pagos.length ? (
              <ul>
                {c.pagos.map(p => (
                  <li key={p.id}>
                    <Icon name="checkCircle" />
                    <span>{fechaLarga(p.fecha)}{p.medio && <small> · {nombreMedio(p.medio)}</small>}</span>
                    <b>{plataEn(p.monto, c.moneda)}</b>
                    {editar && <button type="button" className="icon-btn" onClick={() => onBorrarPago(p)} aria-label="Borrar pago" title="Borrar pago"><Icon name="trash" /></button>}
                  </li>
                ))}
              </ul>
            ) : <p className="caja-vacio-chico">Todavía no le pagaste nada.</p>}
            <p className="compra-saldo">{c.saldo > 0 ? <>Falta pagar <b>{plataEn(c.saldo, c.moneda)}</b></> : <><Icon name="checkCircle" /> Pagada completa</>}</p>
          </div>
          {c.notas && <p className="caja-nota"><Icon name="fileText" /> {c.notas}</p>}
          {editar && (
            <div className="compra-acciones">
              {c.saldo > 0 && <button type="button" className="btn btn-primary" onClick={onPagar}><Icon name="wallet" /> Registrar pago</button>}
              <button type="button" className="btn btn-outline" onClick={onEditar}><Icon name="edit" /> Editar</button>
              <button type="button" className="btn btn-danger-outline" onClick={onBorrar}><Icon name="trash" /> Borrar</button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

const itemVacio = () => ({ nombre: '', cantidad: '', costo: '' });
const DEBE = 'a-deber';

function CompraModal({ clienteId, compra, proveedores, productos, monedaLocal = 'USD', medios, onCerrar, onGuardado }) {
  const avisar = useAvisar();
  const editando = Boolean(compra);
  const [f, setF] = useState(() => ({
    proveedor: compra?.proveedor || '',
    fecha: compra?.fecha || hoyIso(),
    comprobante: compra?.comprobante || '',
    moneda: compra?.moneda || monedaLocal,
    vencimiento: compra?.vencimiento || '',
    notas: compra?.notas || '',
    conDetalle: compra ? compra.items.length > 0 : true,
    total: compra && !compra.items.length ? compra.total : '',
    pagoMedio: 'transferencia',
  }));
  const [items, setItems] = useState(() => (compra?.items.length ? compra.items.map(i => ({ ...i })) : [itemVacio()]));
  const [enviando, setEnviando] = useState(false);
  const cambiar = c => setF(x => ({ ...x, ...c }));
  const cambiarItem = (n, c) => setItems(xs => xs.map((x, i) => (i === n ? { ...x, ...c } : x)));
  const validos = items.filter(i => i.nombre.trim() && Number(i.cantidad) > 0);
  const totalItems = Math.round(validos.reduce((a, i) => a + Number(i.cantidad) * (Number(i.costo) || 0), 0) * 100) / 100;
  const total = f.conDetalle ? totalItems : Number(f.total) || 0;
  // Con una forma de pago se paga entera al registrarla; "Queda a deber" la deja pendiente
  // (los pagos parciales se cargan después con "Registrar pago").
  const debe = f.pagoMedio === DEBE;

  const enviar = async () => {
    if (!(total > 0)) return avisar({ ok: false, tipo: 'warning', mensaje: f.conDetalle ? 'Cargá Al Menos Un Producto Con Cantidad Y Costo' : 'Falta Completar "Total"' });
    setEnviando(true);
    try {
      const body = {
        proveedor: f.proveedor, fecha: f.fecha, comprobante: f.comprobante, moneda: f.moneda, vencimiento: (editando || debe) ? f.vencimiento || null : null, notas: f.notas,
        items: f.conDetalle ? validos.map(i => ({ nombre: i.nombre.trim(), cantidad: Number(i.cantidad), costo: Number(i.costo) || 0 })) : [],
        total: f.conDetalle ? null : total,
        pagoMonto: editando || debe ? null : total,
        pagoMedio: debe ? null : f.pagoMedio,
      };
      const r = editando
        ? await api(`/clientes/${clienteId}/caja/compras/${compra.id}`, { method: 'PUT', body })
        : await api(`/clientes/${clienteId}/caja/compras`, { method: 'POST', body });
      avisar(r);
      onGuardado();
      onCerrar();
    } catch (err) {
      avisar(err);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal open wide onClose={enviando ? undefined : onCerrar} className="caja-modal compra-modal">
      <Form onSubmit={enviar}>
        <header className="caja-modal-cabeza">
          <span className="caja-modal-icono" aria-hidden="true"><Icon name="shoppingBag" /></span>
          <div>
            <h3>{editando ? 'Editar compra' : 'Nueva compra de mercadería'}</h3>
            <p>Qué compraste, a quién y cómo le pagaste.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onCerrar} aria-label="Cerrar" disabled={enviando}><Icon name="x" /></button>
        </header>

        <div className="caja-campos-3">
          <label>
            Proveedor
            <input type="text" required maxLength={120} list="caja-proveedores" autoFocus value={f.proveedor} onChange={e => cambiar({ proveedor: e.target.value })} placeholder="¿A quién le compraste?" />
            <datalist id="caja-proveedores">{proveedores.map(p => <option key={p} value={p} />)}</datalist>
          </label>
          <label>
            Fecha
            <input type="date" required value={f.fecha} onChange={e => cambiar({ fecha: e.target.value })} />
          </label>
          <label>
            Factura o remito <span className="field-hint">(opcional)</span>
            <input type="text" maxLength={60} value={f.comprobante} onChange={e => cambiar({ comprobante: e.target.value })} placeholder="Ej: A-0001-00012345" />
          </label>
        </div>

        <div className="compra-modal-barra">
          <Segmento etiqueta="Cómo cargarla" chico valor={f.conDetalle ? 'detalle' : 'total'} onCambiar={v => cambiar({ conDetalle: v === 'detalle' })}
                    opciones={[{ valor: 'detalle', texto: 'Producto por producto', icono: 'list' }, { valor: 'total', texto: 'Solo el total', icono: 'receipt' }]} />
          <Segmento etiqueta="Moneda" chico valor={f.moneda} onCambiar={moneda => cambiar({ moneda })} opciones={MONEDAS} />
        </div>

        {f.conDetalle ? (
          <div className="compra-editor">
            <div className="compra-editor-fila is-cabeza" aria-hidden="true"><span>Producto</span><span>Cantidad</span><span>Costo unitario</span><span>Subtotal</span><span /></div>
            {items.map((it, n) => (
              <div className="compra-editor-fila" key={n}>
                <input type="text" maxLength={120} list="caja-productos" value={it.nombre} placeholder="Ej: Remera negra M" aria-label="Producto" onChange={e => cambiarItem(n, { nombre: e.target.value })} />
                <input type="number" min="0" step="any" inputMode="decimal" value={it.cantidad} placeholder="0" aria-label="Cantidad" onChange={e => cambiarItem(n, { cantidad: e.target.value })} />
                <input type="number" min="0" step="0.01" inputMode="decimal" value={it.costo} placeholder="0" aria-label="Costo unitario" onChange={e => cambiarItem(n, { costo: e.target.value })} />
                <span className="compra-editor-sub">{plataEn((Number(it.cantidad) || 0) * (Number(it.costo) || 0), f.moneda)}</span>
                <button type="button" className="icon-btn" aria-label="Sacar" title="Sacar" disabled={items.length === 1} onClick={() => setItems(xs => xs.filter((_, i) => i !== n))}><Icon name="x" /></button>
              </div>
            ))}
            <datalist id="caja-productos">{productos.map(p => <option key={p} value={p} />)}</datalist>
            <button type="button" className="caja-link" onClick={() => setItems(xs => [...xs, itemVacio()])}><Icon name="plus" /> Agregar producto</button>
          </div>
        ) : (
          <label className="caja-monto-campo">
            Total
            <span className="caja-monto-input">
              <b>{simbolo(f.moneda)}</b>
              <input type="number" min="0.01" step="0.01" inputMode="decimal" required value={f.total} onChange={e => cambiar({ total: e.target.value })} placeholder="0" aria-label="Total" />
            </span>
          </label>
        )}

        <div className="compra-cierre">
          <div className="compra-cierre-pago">
            {!editando && (
              <CampoMedio medios={medios} valor={f.pagoMedio} onCambiar={pagoMedio => cambiar({ pagoMedio })} rotulo="Forma de pago"
                          extras={[{ valor: DEBE, texto: 'Queda a deber', detalle: 'La pagás más adelante', icono: 'clock' }]} />
            )}
            {(editando || debe) && (
              <label className="caja-campo">
                <span className="caja-rotulo">Pagar antes del <span className="field-hint">(opcional)</span></span>
                <input type="date" aria-label="Pagar antes del" value={f.vencimiento} min={f.fecha} onChange={e => cambiar({ vencimiento: e.target.value })} />
              </label>
            )}
          </div>
          <div className={`compra-total ${debe ? 'is-debe' : ''}`}>
            <span>{debe && <Icon name="clock" />}{debe ? 'Queda a deber' : editando ? 'Total de la compra' : 'Total pagado'}</span>
            <strong>{plataEn(total, f.moneda)}</strong>
          </div>
        </div>
        <label>
          OBS <span className="field-hint">(opcional)</span>
          <textarea rows={2} maxLength={500} value={f.notas} onChange={e => cambiar({ notas: e.target.value })} placeholder="Ej: número de factura, quién la recibió…" />
        </label>

        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onCerrar} disabled={enviando}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={enviando}>
            {enviando ? <span className="spinner-sm" /> : <Icon name="check" />} {editando ? 'Guardar cambios' : 'Registrar compra'}
          </button>
        </div>
      </Form>
    </Modal>
  );
}

function PagoModal({ clienteId, compra, medios, onCerrar, onGuardado }) {
  const avisar = useAvisar();
  const [f, setF] = useState({ monto: compra.saldo, fecha: hoyIso(), medio: 'transferencia', notas: '' });
  const [enviando, setEnviando] = useState(false);
  const enviar = async () => {
    setEnviando(true);
    try {
      avisar(await api(`/clientes/${clienteId}/caja/compras/${compra.id}/pagos`, { method: 'POST', body: f }));
      onGuardado();
      onCerrar();
    } catch (err) {
      avisar(err);
    } finally {
      setEnviando(false);
    }
  };
  const resta = compra.saldo - (Number(f.monto) || 0);
  return (
    <Modal open wide onClose={enviando ? undefined : onCerrar} className="caja-modal caja-modal-mov es-egreso">
      <Form onSubmit={enviar}>
        <header className="caja-modal-cabeza">
          <span className="caja-modal-icono" aria-hidden="true"><Icon name="wallet" /></span>
          <div>
            <h3>Pago a {compra.proveedor}</h3>
            <p>Le debés {plataEn(compra.saldo, compra.moneda)} de la compra del {fechaLarga(compra.fecha)}.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onCerrar} aria-label="Cerrar" disabled={enviando}><Icon name="x" /></button>
        </header>
        <div className="caja-monto">
          <label className="caja-monto-campo">
            <span>Monto</span>
            <span className="caja-monto-input">
              <b>{simbolo(compra.moneda)}</b>
              <input type="number" min="0.01" max={compra.saldo} step="0.01" inputMode="decimal" required autoFocus aria-label="Monto"
                     value={f.monto} onChange={e => setF(x => ({ ...x, monto: e.target.value }))} />
            </span>
          </label>
          <button type="button" className="caja-link" onClick={() => setF(x => ({ ...x, monto: compra.saldo }))}>Pagar todo</button>
        </div>
        {resta > 0.009 && <p className="caja-nota"><Icon name="clock" /> Después de este pago vas a deber {plataEn(resta, compra.moneda)}.</p>}
        <div className="caja-form-grilla is-dos">
          <label className="caja-campo">
            <span className="caja-rotulo">Fecha</span>
            <input type="date" required aria-label="Fecha" value={f.fecha} onChange={e => setF(x => ({ ...x, fecha: e.target.value }))} />
          </label>
          <CampoMedio medios={medios} valor={f.medio} onCambiar={medio => setF(x => ({ ...x, medio }))} rotulo="¿Cómo le pagaste?" />
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onCerrar} disabled={enviando}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={enviando}>{enviando ? <span className="spinner-sm" /> : <Icon name="check" />} Registrar pago</button>
        </div>
      </Form>
    </Modal>
  );
}
