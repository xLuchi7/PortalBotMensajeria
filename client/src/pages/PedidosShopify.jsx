import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useClienteId } from '../lib/auth.jsx';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import { CargaFlotante, CeldaFecha, Contacto, Empty, ErrorCarga, PageHead, PageHelp, Pagination, Stat, Stats, TablaCargando, paginaDe, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { api, useApi } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';
import { fecha, plata, plural } from '../lib/format.js';

// Histórico de solo lectura de las órdenes de la tienda de Shopify (todos los
// canales). Sale de la copia que arma el Dashboard, que se actualiza sola cada
// 1 h y con cada orden nueva que avisa Shopify.

// Estado del pedido: [texto, tono del badge, explicación].
const ESTADO = {
  pagado: ['Pagado', 'success', 'Shopify lo marca como pagado'],
  pendiente: ['Pago pendiente', 'warning', 'Todavía no figura el pago en Shopify'],
  cancelado: ['Cancelado', 'danger', 'Cancelado o reembolsado entero'],
};
const ENVIO = {
  FULFILLED: ['Enviado', 'success'],
  PARTIALLY_FULFILLED: ['Envío parcial', 'info'],
  IN_PROGRESS: ['Preparando', 'info'],
  PENDING_FULFILLMENT: ['Preparando', 'info'],
  ON_HOLD: ['En espera', 'warning'],
  SCHEDULED: ['Programado', 'neutral'],
  RESTOCKED: ['Devuelto', 'neutral'],
};
const CANAL = { web: 'Tienda online', pos: 'Punto de venta', shopify_draft_order: 'Pedido manual', iphone: 'App', android: 'App' };
const PERIODOS = [[7, '7 días'], [30, '30 días'], [90, '90 días'], [365, '1 año'], [null, 'Todo']];
const FILTROS = [['', 'Todos'], ['pagado', 'Pagados'], ['pendiente', 'Pago pendiente'], ['cancelado', 'Cancelados'], ['bot', 'Del bot']];

function hace(iso) {
  if (!iso) return null;
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} d`;
}

export default function PedidosShopify() {
  useTitulo('Pedidos Shopify');
  const clienteId = useClienteId();
  const [params, setParams] = useSearchParams();
  const avisar = useAvisar();
  const estado = FILTROS.some(([v]) => v && v === params.get('estado')) ? params.get('estado') : '';
  const dias = ['7', '30', '90', '365'].includes(params.get('dias')) ? Number(params.get('dias')) : 30;
  const sinPeriodo = params.get('dias') === 'todo';
  const q = params.get('q') || '';
  const query = new URLSearchParams({ page: paginaDe(params), ...(sinPeriodo ? {} : { dias }), ...(estado ? { estado } : {}), ...(q ? { q } : {}) });
  const { data, error, loading, cambiando, cambiaEn, reload } = useApi(`/clientes/${clienteId}/pedidos-shopify?${query}`);
  // Al terminar cada copia de órdenes (cada 1 h, webhooks o "Actualizar") el servidor avisa 'pedido'.
  useEnVivo(['pedido'], reload);
  const [busqueda, setBusqueda] = useState(q);
  // Si la búsqueda llega por la URL (buscador de arriba), se refleja en el campo.
  useEffect(() => { setBusqueda(b => (b.trim() === q ? b : q)); }, [q]);
  const [detalle, setDetalle] = useState(null);
  const [actualizando, setActualizando] = useState(false);
  // ?ver=<id> (desde el buscador de arriba) abre el detalle de ese pedido.
  const ver = params.get('ver');
  useEffect(() => {
    const p = ver && data?.rows?.find(r => String(r.id) === ver);
    if (p) setDetalle(p);
  }, [ver, data]);
  const cerrarDetalle = () => { setDetalle(null); if (ver) cambiar({ ver: '' }, true); };

  useEffect(() => {
    if (busqueda.trim() === q) return;
    const t = setTimeout(() => cambiar({ q: busqueda.trim() }, true), 300);
    return () => clearTimeout(t);
  }, [busqueda]); // eslint-disable-line react-hooks/exhaustive-deps

  function cambiar(cambios, reemplazar = false) {
    const nuevos = new URLSearchParams(params);
    for (const [k, v] of Object.entries(cambios)) {
      if (v) nuevos.set(k, v); else nuevos.delete(k);
    }
    nuevos.delete('page');
    setParams(nuevos, { replace: reemplazar });
  }

  const actualizar = async () => {
    setActualizando(true);
    try {
      avisar(await api(`/clientes/${clienteId}/pedidos-shopify/actualizar`, { method: 'POST' }));
    } catch (err) {
      avisar(err);
    } finally {
      setTimeout(() => setActualizando(false), 4000);
    }
  };

  const r = data?.resumen;
  const periodo = sinPeriodo ? 'en total' : `en los últimos ${dias} días`;
  const filtrando = Boolean(estado || q);

  return (
    <>
      <PageHead icono="receipt" titulo="Pedidos Shopify" sub="Todas las ventas de tu tienda, de cualquier canal. Se actualiza solo cada hora.">
        {data?.conectado && (
          <button type="button" className="btn btn-outline" onClick={actualizar} disabled={actualizando}>
            <Icon name="refresh" /> {actualizando ? 'Actualizando…' : 'Actualizar ahora'}
          </button>
        )}
      </PageHead>
      <CargaFlotante visible={cambiaEn('dias')} detalle={periodo} />
      <PageHelp titulo="¿De dónde salen estos pedidos?">
        <p>Son los pedidos de tu tienda de Shopify: los de la web, el punto de venta, los manuales y los que llegaron por el bot. Es solo para consultar: el pago, el despacho y los cambios se hacen en Shopify, como siempre.</p>
        <p>Los que tienen la etiqueta <strong>Del bot</strong> salieron de un link de compra que mandó tu asistente por WhatsApp. Los ves con más detalle en <Link to={`/ventas-bot`}>Ventas del Bot</Link>.</p>
      </PageHelp>

      {data && !data.conectado && (
        <div className="alert alert-info">Para ver tus pedidos, conectá tu tienda de Shopify en <Link to={`/integraciones`}>Integraciones</Link>.</div>
      )}
      {data?.sync?.error && (
        <div className="alert alert-warning">La última actualización con Shopify falló: {data.sync.error}</div>
      )}

      <div className="links-toolbar pedidos-shopify-toolbar">
        {data?.sync?.ultimaSync && <span className="field-hint">Actualizado {hace(data.sync.ultimaSync)}</span>}
        <div className="segmentado" role="radiogroup" aria-label="Período">
          {PERIODOS.map(([d, label]) => {
            const activo = d ? !sinPeriodo && dias === d : sinPeriodo;
            return (
              <button key={label} type="button" role="radio" aria-checked={activo} className={activo ? 'active' : ''}
                      onClick={() => cambiar({ dias: d ? (d === 30 ? '' : String(d)) : 'todo' })}>
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <Stats>
        <Stat icono="truck" valor={r?.pedidos} texto={`${plural(r?.pedidos, 'pedido')} ${periodo}`} cargando={!r} />
        <Stat icono="wallet" tono="success" valor={r && plata(r.facturado)} texto={r?.pedidos ? `facturado · ticket promedio ${plata(Math.round(r.facturado / Math.max(1, r.pedidos - r.cancelados)))}` : 'facturado'} cargando={!r} />
        <Stat icono="package" tono="info" valor={r?.unidades} texto={plural(r?.unidades, 'unidad vendida', 'unidades vendidas')} cargando={!r} />
        <Stat icono="bot" tono="primary" valor={r?.delBot} texto={r?.facturadoBot ? `${plural(r.delBot, 'vino', 'vinieron')} del bot · ${plata(r.facturadoBot)} pagados` : `${plural(r?.delBot, 'vino', 'vinieron')} del bot`} cargando={!r} />
      </Stats>

      <div className={`card ${loading && data && !cambiando ? 'is-loading' : ''}`}>
        <CargaFlotante enTarjeta visible={cambiando && !cambiaEn('dias')} titulo="Buscando tus pedidos" />
        <div className="tabla-toolbar">
          <label className="buscador">
            <Icon name="search" />
            <input type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)}
                   placeholder="Buscar por número de pedido o producto…" aria-label="Buscar pedidos" />
            {busqueda && <button type="button" className="buscador-limpiar" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda"><Icon name="x" /></button>}
          </label>
          <div className="tabs-mini" role="tablist" aria-label="Filtrar por estado">
            {FILTROS.map(([valor, texto]) => {
              const n = r ? { '': r.pedidos, pagado: r.pagados, pendiente: r.pendientes, cancelado: r.cancelados, bot: r.delBot }[valor] : null;
              return (
                <button key={valor} type="button" role="tab" aria-selected={estado === valor} className={estado === valor ? 'active' : ''}
                        onClick={() => cambiar({ estado: valor })}>
                  {texto}{n != null && <span className="tabs-mini-n"> {n}</span>}
                </button>
              );
            })}
          </div>
        </div>

        {error && !data ? <ErrorCarga error={error} onReintentar={reload} />
          : !data ? <TablaCargando columnas={7} />
          : !data.rows.length ? (
            <Empty icono="truck" titulo={filtrando ? 'No hay pedidos con este filtro' : 'Todavía no hay pedidos en este período'}>
              {filtrando ? 'Probá con otra búsqueda, estado o período.'
                : data.conectado ? 'Cuando entre una venta en tu tienda la vas a ver acá (se actualiza cada hora).' : null}
            </Empty>
          ) : (
            <>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Pedido</th><th className="col-fecha">Fecha</th><th>Productos</th><th>Origen</th>
                      <th className="col-num">Total</th><th className="col-center">Pago</th><th className="col-center">Envío</th><th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map(p => (
                      <tr key={p.id}>
                        <td><NumeroPedido pedido={p} shopDomain={data.shopDomain} /></td>
                        <td className="col-fecha"><CeldaFecha {...fecha(p.fecha)} /></td>
                        <td><ResumenItems items={p.items} unidades={p.unidades} /></td>
                        <td><Origen pedido={p} clienteId={clienteId} /></td>
                        <td className="col-num">
                          <strong>{plata(p.estado === 'cancelado' ? p.total : p.total - p.reembolsado)}</strong>
                          {p.reembolsado > 0 && p.estado !== 'cancelado' && <small className="links-total-link">reembolsado {plata(p.reembolsado)}</small>}
                        </td>
                        <td className="col-center"><EstadoPedido estado={p.estado} /></td>
                        <td className="col-center"><EstadoEnvio pedido={p} /></td>
                        <td>
                          <button type="button" className="icon-btn" title="Ver detalle" onClick={() => setDetalle(p)}><Icon name="eye" /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={data.page} totalPages={data.totalPages} />
            </>
          )}
      </div>

      {detalle && <DetallePedido pedido={detalle} clienteId={clienteId} shopDomain={data?.shopDomain} onCerrar={cerrarDetalle} />}
    </>
  );
}

function NumeroPedido({ pedido: p, shopDomain }) {
  const nombre = p.nombre || `#${p.id}`;
  if (!shopDomain) return <strong>{nombre}</strong>;
  return (
    <a className="pedido-shopify-link" href={`https://${shopDomain}/admin/orders/${p.id}`} target="_blank" rel="noopener noreferrer" title="Ver en Shopify">
      {nombre}<Icon name="externalLink" />
    </a>
  );
}

function ResumenItems({ items, unidades }) {
  if (!items?.length) return <span className="field-hint">-</span>;
  const primero = items[0];
  return (
    <div className="links-items" title={items.map(i => `${i.cantidad}x ${i.nombre}`).join('\n')}>
      <span>{primero.cantidad}x {primero.nombre}</span>
      {items.length > 1 && <small>y {items.length - 1} más · {unidades} {plural(unidades, 'unidad', 'unidades')}</small>}
    </div>
  );
}

function Origen({ pedido: p, clienteId }) {
  if (p.linkId) {
    return (
      <div className="pedido-origen">
        <span className="badge badge-sm badge-bot" title="Salió de un link de compra que mandó el bot por WhatsApp"><Icon name="bot" /> Del bot</span>
        <Contacto clienteId={clienteId} userId={p.userId} nombre={p.contactoNombre} />
      </div>
    );
  }
  return <span className="field-hint">{CANAL[p.canal] || p.canal || 'Tienda'}</span>;
}

function EstadoPedido({ estado }) {
  const [texto, tono, ayuda] = ESTADO[estado] || [estado, 'neutral', ''];
  return <span className={`badge badge-${tono}`} title={ayuda}>{texto}</span>;
}

function EstadoEnvio({ pedido: p }) {
  if (p.estado === 'cancelado') return <span className="field-hint">-</span>;
  const [texto, tono] = ENVIO[p.estadoEnvio] || (p.estadoEnvio ? ['Sin enviar', 'neutral'] : [null]);
  if (!texto) return <span className="field-hint">-</span>;
  return <span className={`badge badge-sm badge-${tono}`}>{texto}</span>;
}

function DetallePedido({ pedido: p, clienteId, shopDomain, onCerrar }) {
  return (
    <Modal open onClose={onCerrar} wide>
      <h3>Pedido {p.nombre || `#${p.id}`}</h3>
      <div className="pedido-shopify">
        <div className="pedido-shopify-datos">
          <div><span>Fecha</span><strong>{p.fecha}</strong></div>
          <div><span>Pago</span><strong>{(ESTADO[p.estado] || [p.estado])[0]}</strong></div>
          {p.estado !== 'cancelado' && ENVIO[p.estadoEnvio] && <div><span>Envío</span><strong>{ENVIO[p.estadoEnvio][0]}</strong></div>}
          <div><span>Origen</span><strong>{p.linkId ? 'Bot de WhatsApp' : CANAL[p.canal] || p.canal || 'Tienda'}</strong></div>
          <div><span>Total</span><strong>{plata(p.total)}{p.moneda ? ` ${p.moneda}` : ''}</strong></div>
          {p.reembolsado > 0 && <div><span>Reembolsado</span><strong>{plata(p.reembolsado)}</strong></div>}
        </div>
      </div>
      <div className="table-wrap" style={{ marginBottom: '1rem' }}>
        <table>
          <thead>
            <tr><th>Producto</th><th className="col-center">Cantidad</th><th className="col-num">Total</th></tr>
          </thead>
          <tbody>
            {(p.items || []).map((i, n) => (
              <tr key={n}>
                <td>{i.nombre}</td>
                <td className="col-center">{i.cantidad}</td>
                <td className="col-num">{plata(i.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="field-hint">El total del pedido incluye envío, impuestos y descuentos; el de cada producto es lo que se cobró por esa línea.</p>
      <div className="modal-actions">
        {p.linkId && <Link className="btn btn-outline" to={`/chats?chat=${encodeURIComponent(p.userId)}`}><Icon name="message" /> Ver chat</Link>}
        {shopDomain && <a className="btn btn-outline" href={`https://${shopDomain}/admin/orders/${p.id}`} target="_blank" rel="noopener noreferrer"><Icon name="externalLink" /> Abrir en Shopify</a>}
        <button type="button" className="btn btn-primary" onClick={onCerrar}>Cerrar</button>
      </div>
    </Modal>
  );
}
