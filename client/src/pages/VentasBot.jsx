import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useClienteId } from '../lib/auth.jsx';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import { CargaFlotante, CeldaFecha, Contacto, Empty, ErrorCarga, PageHelp, Pagination, Stat, Stats, TablaCargando, paginaDe, useTitulo } from '../components/ui.jsx';
import VentasPestanas from '../components/VentasPestanas.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { api, useApi } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';
import { fecha, monto, plural } from '../lib/format.js';

// Ventas del bot: cada link de compra que mandó el asistente. Solo cuenta como
// venta cuando está pagado; "Sin comprar" es una intención de compra.

// Estado del link: [texto, tono del badge, explicación].
const ESTADO = {
  enviado: ['Sin comprar', 'neutral', 'Intención de compra: el bot mandó el link y la persona todavía no compró'],
  comprado: ['Pago pendiente', 'warning', 'Hizo la compra en la tienda y falta el pago (todavía no cuenta como venta)'],
  pagado: ['Venta pagada', 'success', 'Venta del bot: compra pagada en la tienda'],
  cancelado: ['Cancelado', 'danger', 'La orden se canceló en Shopify'],
};
const ENVIO = { parcial: 'Despacho parcial', despachado: 'Despachado', entregado: 'Recibido' };
const PERIODOS = [[7, '7 días'], [30, '30 días'], [90, '90 días'], [null, 'Todo']];

function porcentaje(parte, total) {
  return total ? `${Math.round((parte / total) * 100)}%` : '-';
}

export default function VentasBot() {
  useTitulo('Ventas del Bot');
  const clienteId = useClienteId();
  const [params, setParams] = useSearchParams();
  const estado = ESTADO[params.get('estado')] ? params.get('estado') : '';
  const dias = ['7', '30', '90'].includes(params.get('dias')) ? Number(params.get('dias')) : null;
  const query = new URLSearchParams({ page: paginaDe(params), ...(estado ? { estado } : {}), ...(dias ? { dias } : {}) });
  const { data, error, loading, cambiando, cambiaEn, reload } = useApi(`/clientes/${clienteId}/links-compra?${query}`);
  // Links nuevos del bot y compras que llegan de Shopify (lib/eventos.jsx).
  useEnVivo(['pedido'], reload);
  const [detalle, setDetalle] = useState(null);

  const cambiar = (cambios) => {
    const nuevos = new URLSearchParams(params);
    for (const [k, v] of Object.entries(cambios)) {
      if (v) nuevos.set(k, v); else nuevos.delete(k);
    }
    nuevos.delete('page');
    setParams(nuevos, { replace: true });
  };

  const r = data?.resumen;
  const dinero = n => monto(n, data?.moneda);
  const sinShopify = data && !data.config;
  const periodo = dias ? `en los últimos ${dias} días` : 'en total';

  return (
    <>
      <VentasPestanas sub="Lo que vendió tu asistente por WhatsApp: carritos que armó él solo y que el cliente pagó en tu tienda." />
      <CargaFlotante visible={cambiaEn('dias')} detalle={periodo} />
      <PageHelp titulo="¿Qué cuenta como venta?">
        <p>Cuando un cliente decide qué quiere por WhatsApp, el bot le manda un link a tu tienda de Shopify con el carrito <strong>ya armado</strong>. Ahí completa sus datos de envío y paga, sin tener que buscar los productos.</p>
        <p>Cada link queda acá como <strong>Sin comprar</strong>: es una <strong>intención de compra</strong>, alguien que llegó a armar el carrito con el bot. Cuando la persona compra, Shopify nos avisa y pasa a <strong>Pago pendiente</strong> o directo a <strong>Venta pagada</strong>. <strong>Solo las pagadas cuentan como venta del bot.</strong> Si cancelás la orden en Shopify, acá queda <strong>Cancelado</strong>.</p>
        <p>La venta por link se prende y se apaga en <Link to={`/integraciones`}>Integraciones</Link>. El despacho y el seguimiento se manejan en Shopify, como cualquier venta de tu tienda.</p>
      </PageHelp>

      {sinShopify && (
        <div className="alert alert-info">Para vender con link de compra, conectá tu tienda de Shopify en <Link to={`/integraciones`}>Integraciones</Link>.</div>
      )}
      {data?.config && !data.config.activo && (
        <div className="alert alert-warning">La venta por link está apagada: el bot no está mandando links de compra. Activala en <Link to={`/integraciones`}>Integraciones</Link>.</div>
      )}

      <div className="links-toolbar">
        <div className="segmentado" role="radiogroup" aria-label="Período">
          {PERIODOS.map(([d, label]) => (
            <button key={label} type="button" role="radio" aria-checked={dias === d} className={dias === d ? 'active' : ''}
                    onClick={() => cambiar({ dias: d ? String(d) : '' })}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <Resultado resumen={r} periodo={periodo} moneda={data?.moneda} />

      <Stats>
        <Stat icono="wallet" tono="success" valor={r && dinero(r.montoPagado)} texto={`vendido por el bot ${periodo}`} cargando={!r} />
        <Stat icono="checkCircle" tono="success" valor={r?.pagados}
              texto={r?.pagados ? `${plural(r.pagados, 'venta pagada', 'ventas pagadas')} · ticket ${dinero(r.montoPagado / r.pagados)}` : 'ventas pagadas'} cargando={!r} />
        <Stat icono="shoppingCart" tono="warning" valor={r?.sinComprar}
              texto={r?.sinComprar ? `${plural(r.sinComprar, 'intención', 'intenciones')} de compra · ${dinero(r.montoSinComprar)} en carritos` : 'intenciones de compra'} cargando={!r} />
        <Stat icono="trendingUp" valor={r && porcentaje(r.pagados, r.links)} texto="de los carritos del bot terminaron en venta" cargando={!r} />
      </Stats>

      <div className="chip-row links-filtros">
        <button type="button" className={`chip ${!estado ? 'active' : ''}`} onClick={() => cambiar({ estado: '' })}>
          Todos <span>{r ? r.links : '·'}</span>
        </button>
        {Object.entries(ESTADO).map(([clave, [label]]) => {
          const n = r ? { enviado: r.sinComprar, comprado: r.comprados - r.pagados, pagado: r.pagados, cancelado: r.cancelados }[clave] : null;
          return (
            <button key={clave} type="button" className={`chip ${estado === clave ? 'active' : ''}`}
                    onClick={() => cambiar({ estado: estado === clave ? '' : clave })}>
              {label} <span>{n ?? '·'}</span>
            </button>
          );
        })}
      </div>

      <div className={`card ${loading && data && !cambiando ? 'is-loading' : ''}`}>
        <CargaFlotante enTarjeta visible={cambiando && !cambiaEn('dias')} titulo="Buscando las ventas" />
        {error && !data ? <ErrorCarga error={error} onReintentar={reload} />
          : !data ? <TablaCargando columnas={6} />
          : !data.rows.length ? (
            <Empty icono="bot" titulo={estado || dias ? 'No hay ventas con este filtro' : 'Todavía no hay ventas del bot'}>
              {estado || dias ? 'Probá con otro período o estado.' : 'Cuando un cliente decida qué quiere por WhatsApp, el bot le va a mandar el link de tu tienda con el carrito armado y lo vas a ver acá.'}
            </Empty>
          ) : (
            <>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th className="col-id">#</th><th className="col-fecha">Enviado</th><th>Cliente</th><th>Artículos</th>
                      <th className="col-num">Total</th><th className="col-center">Estado</th><th className="col-center">Shopify</th><th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map(l => (
                      <tr key={l.id}>
                        <td className="cell-id">#{l.id}</td>
                        <td className="col-fecha"><CeldaFecha {...fecha(l.fecha)} /></td>
                        <td><Contacto clienteId={clienteId} userId={l.userId} nombre={l.contactoNombre} /></td>
                        <td><ResumenItems items={l.items} unidades={l.unidades} /></td>
                        <td className="col-num">
                          <strong>{dinero(l.totalCompra ?? l.total)}</strong>
                          {l.totalCompra != null && Number(l.totalCompra) !== Number(l.total) && (
                            <small className="links-total-link" title="Total de los productos que mandó el bot (sin envío ni descuentos)">link: {dinero(l.total)}</small>
                          )}
                        </td>
                        <td className="col-center"><EstadoLink link={l} /></td>
                        <td className="col-center"><OrdenShopify link={l} shopDomain={data.shopDomain} /></td>
                        <td>
                          <button type="button" className="icon-btn" title="Ver detalle" onClick={() => setDetalle(l)}><Icon name="eye" /></button>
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

      {detalle && <DetalleLink link={detalle} clienteId={clienteId} moneda={data?.moneda} onCerrar={() => setDetalle(null)} />}
    </>
  );
}

// Lo que hizo el bot en el período, contado en criollo, con el embudo
// carritos armados → compraron → pagaron.
function Resultado({ resumen: r, periodo, moneda }) {
  const dinero = n => monto(n, moneda);
  if (!r || !r.links) return null;
  const pasos = [
    { label: 'Carritos que armó el bot', valor: r.links, icono: 'shoppingCart' },
    { label: 'Compraron', valor: r.comprados, icono: 'shoppingBag' },
    { label: 'Pagaron (ventas)', valor: r.pagados, icono: 'checkCircle' },
  ];
  return (
    <section className="card ventas-bot-resultado">
      <div className="ventas-bot-frase">
        <span className="ventas-bot-icono"><Icon name="sparkles" /></span>
        <p>
          {r.pagados > 0
            ? <>Tu asistente te trajo <strong>{dinero(r.montoPagado)}</strong> en <strong>{r.pagados} {plural(r.pagados, 'venta pagada', 'ventas pagadas')}</strong> {periodo}{r.clientesPagaron > 1 ? <>, de <strong>{r.clientesPagaron} clientes</strong></> : null}, atendiendo él solo por WhatsApp.</>
            : <>Tu asistente armó <strong>{r.links} {plural(r.links, 'carrito')}</strong> {periodo}. Todavía no se pagó ninguno: cuando pase, lo vas a ver acá.</>}
          {r.sinComprar > 0 && <> Hay <strong>{r.sinComprar} {plural(r.sinComprar, 'intención', 'intenciones')} de compra</strong> por {dinero(r.montoSinComprar)}: gente que recibió el link y todavía no compró.</>}
          {r.montoPendiente > 0 && <> Y {dinero(r.montoPendiente)} en compras que esperan el pago.</>}
        </p>
      </div>
      <ol className="embudo">
        {pasos.map((p, i) => (
          <li key={p.label}>
            <div className="embudo-top">
              <span><Icon name={p.icono} /> {p.label}</span>
              <strong>{p.valor}{i > 0 && <small> · {porcentaje(p.valor, r.links)}</small>}</strong>
            </div>
            <div className="embudo-barra"><i className={`embudo-${i}`} style={{ width: `${Math.max(2, (p.valor / r.links) * 100)}%` }} /></div>
          </li>
        ))}
      </ol>
    </section>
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

function EstadoLink({ link: l }) {
  const [texto, tono, ayuda] = ESTADO[l.estado] || [l.estado, 'neutral', ''];
  return <span className={`badge badge-${tono}`} title={ayuda}>{texto}</span>;
}

function OrdenShopify({ link: l, shopDomain }) {
  if (!l.shopifyOrderId) return <span className="field-hint">-</span>;
  const id = String(l.shopifyOrderId).split('/').pop();
  const envio = l.estado !== 'cancelado' ? ENVIO[l.shopifyEnvio] : null;
  return (
    <div className="shopify-cell">
      {shopDomain ? (
        <a href={`https://${shopDomain}/admin/orders/${id}`} target="_blank" rel="noopener noreferrer" title="Ver en Shopify">
          {l.shopifyOrderName || 'Ver'}<Icon name="externalLink" />
        </a>
      ) : <span>{l.shopifyOrderName || '-'}</span>}
      {envio && <div className="shopify-etiquetas"><span className="badge badge-sm badge-info">{envio}</span></div>}
    </div>
  );
}

function DetalleLink({ link: l, clienteId, moneda, onCerrar }) {
  const dinero = n => monto(n, l.moneda || moneda);
  const avisar = useAvisar();
  let acumulado = 0;
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(l.url);
      avisar({ tipo: 'success', mensaje: 'Link Copiado' });
    } catch {
      avisar({ tipo: 'warning', mensaje: 'No Se Pudo Copiar El Link' });
    }
  };
  return (
    <Modal open onClose={onCerrar} wide>
      <h3>Link de compra #{l.id}</h3>
      <div className="pedido-shopify">
        <div className="pedido-shopify-datos">
          <div><span>Estado</span><strong>{(ESTADO[l.estado] || [l.estado])[0]}</strong></div>
          <div><span>Enviado</span><strong>{l.fecha}</strong></div>
          {l.fechaCompra && <div><span>Compra</span><strong>{l.fechaCompra}</strong></div>}
          {l.fechaPago && <div><span>Pago</span><strong>{l.fechaPago}</strong></div>}
          {l.shopifyOrderName && <div><span>Pedido en Shopify</span><strong>{l.shopifyOrderName}</strong></div>}
          {l.totalCompra != null && <div><span>Total cobrado</span><strong>{dinero(l.totalCompra)}</strong>{l.monedaOriginal && l.monedaOriginal !== 'USD' && <small className="field-hint">convertido desde {l.monedaOriginal}</small>}</div>}
        </div>
      </div>
      <div className="table-wrap" style={{ marginBottom: '1rem' }}>
        <table>
          <thead>
            <tr><th>Artículo</th><th className="col-center">Cantidad</th><th>Precio unitario</th><th>Subtotal</th><th>Total</th></tr>
          </thead>
          <tbody>
            {(l.items || []).map((i, n) => {
              const subtotal = Number(i.precio) * Number(i.cantidad);
              acumulado += subtotal;
              return (
                <tr key={n}>
                  <td>{i.nombre}</td>
                  <td className="col-center">{i.cantidad}</td>
                  <td>{dinero(i.precio)}</td>
                  <td>{dinero(subtotal)}</td>
                  <td>{dinero(acumulado)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="field-hint">Precios del momento en que el bot mandó el link (sin envío). Lo que se cobró de verdad es el total del pedido en Shopify.</p>
      <div className="links-url">
        <code>{l.url}</code>
        <button type="button" className="icon-btn" title="Copiar link" onClick={copiar}><Icon name="copy" /></button>
      </div>
      <div className="modal-actions">
        <Link className="btn btn-outline" to={`/chats?chat=${encodeURIComponent(l.userId)}`}><Icon name="message" /> Ver chat</Link>
        <button type="button" className="btn btn-primary" onClick={onCerrar}>Cerrar</button>
      </div>
    </Modal>
  );
}
