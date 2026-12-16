import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import { CeldaFecha, Contacto, Empty, ErrorCarga, TablaCargando } from './ui.jsx';
import { useApi } from '../lib/api.js';
import { dolares, fecha, monto, numero, plural } from '../lib/format.js';

// Detalle de cada fuente del reporte de Ventas, en un modal: la lista completa del
// período (con filtros por estado, búsqueda y páginas) sin salir del reporte. Lee
// los mismos endpoints de las pantallas viejas (links-compra, carritos,
// pedidos-shopify, tiendas/pedidos, envios), con ?desde&hasta y ?usd=1: todo en
// dólares, como el reporte. El mini-resumen de arriba sale del reporte mismo
// (`reporte`), así los números coinciden. Columnas con ancho fijo (`anchos`, en %):
// la tabla nunca scrollea de costado; en el celular cada fila es una tarjeta.

const B = (texto, tono) => <span className={`badge badge-sm badge-${tono}`}>{texto}</span>;

const ENVIO_SHOPIFY = {
  FULFILLED: ['Enviado', 'success'], PARTIALLY_FULFILLED: ['Envío parcial', 'info'], IN_PROGRESS: ['Preparando', 'info'],
  PENDING_FULFILLMENT: ['Preparando', 'info'], ON_HOLD: ['En espera', 'warning'], SCHEDULED: ['Programado', 'neutral'], RESTOCKED: ['Devuelto', 'neutral'],
};
const CANAL_SHOPIFY = { web: 'Tienda online', pos: 'Punto de venta', shopify_draft_order: 'Pedido manual', iphone: 'App', android: 'App' };
const ESTADO_TIENDA = {
  pagado: 'success', cerrado: 'success', confirmado: 'info', abierto: 'info', pendiente: 'warning', 'pago parcial': 'warning',
  cancelado: 'danger', cancelando: 'danger', 'devuelto parcial': 'neutral',
};

// En dólares; si el servidor no consiguió la cotización, en su moneda (ARS sin sufijo).
function montoTienda(valor, moneda) {
  if (valor == null) return '-';
  if (moneda === 'USD') return dolares(valor);
  const n = Number(valor).toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return moneda && moneda !== 'ARS' ? `${moneda} ${n}` : `$${n}`;
}
const usd = n => dolares(Number(n) || 0);
// Pago y envío de Tiendanube / Mercado Libre, como los nombra cada plataforma, con el
// color del mapa de DESIGN.md: logrado jade, por cobrar o despachar porcelana,
// cancelado error, el resto plata.
const PAGO_TIENDA = {
  paid: ['Pagado', 'success', 'check'], confirmed: ['Por cobrar', 'info', 'clock'], authorized: ['Autorizado', 'info', 'clock'],
  pending: ['Por cobrar', 'info', 'clock'], payment_required: ['Por cobrar', 'info', 'clock'], payment_in_process: ['Cobrando', 'info', 'clock'],
  partially_paid: ['Pago parcial', 'info', 'clock'], refunded: ['Reembolsado', 'neutral', 'rotateCcw'], voided: ['Anulado', 'danger', 'x'],
  abandoned: ['Abandonado', 'neutral', 'x'],
};
const ENVIO_TIENDA = {
  unpacked: ['Por empaquetar', 'info', 'package'], unshipped: ['Por enviar', 'info', 'package'], unfulfilled: ['Por enviar', 'info', 'package'],
  pending: ['Por enviar', 'info', 'package'], handling: ['Preparando', 'info', 'package'], ready_to_ship: ['Listo para enviar', 'info', 'package'],
  shipped: ['Enviado', 'success', 'truck'], fulfilled: ['Enviado', 'success', 'truck'], delivered: ['Entregado', 'success', 'check'],
  not_delivered: ['No entregado', 'danger', 'x'], cancelled: ['Cancelado', 'neutral', 'x'],
};
const CANCELADA = ['Cancelada', 'danger', 'x'];
const Estado = ([texto, tono, icono]) => <span className={`badge badge-sm badge-${tono} vr-det-estado`}><Icon name={icono} />{texto}</span>;
// Total en dólares y, abajo, lo que se cobró en su moneda.
function TotalTienda({ p }) {
  const original = p.monedaOriginal && p.monedaOriginal !== 'USD' && p.totalOriginal != null
    ? `${montoTienda(p.totalOriginal, p.monedaOriginal)}${p.monedaOriginal === 'ARS' ? ' ARS' : ''}` : null;
  return (
    <div className="links-items">
      <strong>{montoTienda(p.total, p.moneda)}</strong>
      {original && <small>{original}</small>}
    </div>
  );
}
function partesIso(iso) {
  if (!iso) return { dia: '-', hora: '' };
  const d = new Date(iso);
  const o = { timeZone: 'UTC' };
  return {
    dia: d.toLocaleDateString('es-AR', { ...o, day: '2-digit', month: '2-digit', year: 'numeric' }),
    hora: d.toLocaleTimeString('es-AR', { ...o, hour: '2-digit', minute: '2-digit', hour12: false }),
  };
}

function Items({ items, unidades }) {
  if (!items?.length) return <span className="field-hint">-</span>;
  const p = items[0];
  return (
    <div className="links-items" title={items.map(i => `${i.cantidad}x ${i.nombre}`).join('\n')}>
      <span>{p.cantidad}x {p.nombre}</span>
      {items.length > 1 && <small>y {items.length - 1} más{unidades ? ` · ${unidades} ${plural(unidades, 'unidad', 'unidades')}` : ''}</small>}
    </div>
  );
}

// Cada fuente: título, ícono, tono, cómo pedir la página, sus filtros y su tabla.
const FUENTES = {
  bot: {
    titulo: 'Ventas del bot', icono: 'tagSparkle', tono: 'verde', conRango: true,
    url: ({ page, filtro, desde, hasta }) => `/links-compra?${new URLSearchParams({ page, desde, hasta, ...(filtro ? { estado: filtro } : {}) })}`,
    filtros: r => [['', 'Todos', r.links], ['enviado', 'Sin comprar', r.sinComprar], ['comprado', 'Pago pendiente', r.comprados - r.pagados], ['pagado', 'Pagadas', r.pagados], ['cancelado', 'Canceladas', r.cancelados]],
    resumen: (d) => {
      const r = d.resumen;
      return [[monto(r.montoPagado, d.moneda), 'vendido'], [r.pagados, plural(r.pagados, 'venta pagada', 'ventas pagadas')], [monto(r.montoSinComprar, d.moneda), 'en intenciones sin comprar']];
    },
    filas: d => d.rows,
    columnas: ['Enviado', 'Cliente', 'Artículos', 'Total', 'Estado', 'Shopify'],
    anchos: [12, 22, 28, 13, 13, 12],
    fila: (l, d, clienteId) => {
      const estados = { enviado: ['Sin comprar', 'neutral'], comprado: ['Pago pendiente', 'warning'], pagado: ['Pagada', 'success'], cancelado: ['Cancelada', 'danger'] };
      const [t, tono] = estados[l.estado] || [l.estado, 'neutral'];
      const id = l.shopifyOrderId ? String(l.shopifyOrderId).split('/').pop() : null;
      return [
        <CeldaFecha key="f" {...fecha(l.fecha)} />,
        <Contacto key="c" clienteId={clienteId} userId={l.userId} nombre={l.contactoNombre} />,
        <Items key="i" items={l.items} unidades={l.unidades} />,
        <strong key="t">{monto(l.totalCompra ?? l.total, d.moneda)}</strong>,
        <span key="e">{B(t, tono)}</span>,
        id && d.shopDomain
          ? <a key="s" href={`https://${d.shopDomain}/admin/orders/${id}`} target="_blank" rel="noopener noreferrer" className="vr-det-link">{l.shopifyOrderName || 'Ver'} <Icon name="externalLink" /></a>
          : <span key="s" className="field-hint">{l.shopifyOrderName || '-'}</span>,
      ];
    },
  },
  carritos: {
    titulo: 'Carritos abandonados', icono: 'shoppingCart', tono: 'rosa', conRango: true, buscar: 'Buscar por nombre, email, teléfono o producto…', claveBuscar: 'buscar',
    url: ({ page, filtro, desde, hasta, q }) => `/carritos?${new URLSearchParams({ page, desde, hasta, usd: 1, ...(filtro ? { estado: filtro } : {}), ...(q ? { buscar: q } : {}) })}`,
    filtros: r => [['', 'Todos', r.abandonados + r.compraronSolos], ['pendiente', 'Esperando', r.pendientes], ['enviado', 'Link enviado', r.sinComprar], ['recuperado', 'Recuperados', r.recuperados], ['no_enviado', 'No enviados', r.noEnviados], ['compro_solo', 'Compraron solos', r.compraronSolos]],
    resumen: (d, rep) => {
      const r = rep?.resumen || d.resumen;
      return [[usd(r.montoRecuperado), 'recuperado'], [r.recuperados, plural(r.recuperados, 'carrito recuperado', 'carritos recuperados')], [usd(r.montoAbandonado), 'en carritos abandonados']];
    },
    filas: d => d.rows,
    columnas: ['Abandonado', 'Cliente', 'Artículos', 'Total', 'Estado', 'Link'],
    anchos: [12, 24, 29, 13, 13, 9],
    fila: (c, d) => {
      const estados = {
        pendiente: ['Esperando', 'neutral'], enviando: ['Enviando', 'info'], enviado: ['Link enviado', 'info'], recuperado: ['Recuperado', 'success'],
        compro_solo: ['Compró solo', 'neutral'], sin_contacto: ['Sin contacto', 'warning'], vencido: ['No enviado', 'neutral'], error: ['Error', 'danger'],
      };
      const [t, tono] = estados[c.estado] || [c.estado, 'neutral'];
      const contacto = c.email || (c.whatsapp ? numero(c.whatsapp) : c.telefono);
      const canal = (icono, nombre, est) => (
        <span key={nombre} className={`carrito-canal ${est === 'enviado' ? 'is-ok' : est === 'error' ? 'is-mal' : 'is-off'}`} title={`${nombre}: ${est === 'enviado' ? 'Enviado' : est === 'error' ? 'Falló' : 'No se mandó'}`}><Icon name={icono} /></span>
      );
      return [
        <CeldaFecha key="f" {...partesIso(c.creadoEn)} />,
        <div key="c" className="contacto-texto carrito-contacto"><strong>{c.contactoNombre || 'Sin nombre'}</strong><small>{contacto || 'Sin email ni teléfono'}</small></div>,
        <Items key="i" items={c.items} unidades={c.unidades} />,
        <strong key="t">{monto(c.estado === 'recuperado' ? c.recuperadoTotal ?? c.total : c.total, d.moneda)}</strong>,
        <span key="e">{B(t, tono)}</span>,
        <div key="l" className="carrito-canales">{canal('message', 'WhatsApp', c.whatsappEstado)}{canal('mail', 'Mail', c.emailEstado)}</div>,
      ];
    },
    pie: <Link to="/carritos-abandonados" className="vr-det-pie-link"><Icon name="settings" /> Configurar la recuperación de carritos</Link>,
  },
  shopify: {
    titulo: 'Pedidos de Shopify', icono: 'receipt', tono: 'oro', conRango: true, buscar: 'Buscar por número de pedido o producto…', claveBuscar: 'q',
    url: ({ page, filtro, desde, hasta, q }) => `/pedidos-shopify?${new URLSearchParams({ page, desde, hasta, usd: 1, ...(filtro ? { estado: filtro } : {}), ...(q ? { q } : {}) })}`,
    filtros: r => [['', 'Todos', r.pedidos], ['pagado', 'Pagados', r.pagados], ['pendiente', 'Pago pendiente', r.pendientes], ['cancelado', 'Cancelados', r.cancelados], ['bot', 'Del bot', r.delBot]],
    resumen: (d, rep) => {
      const r = rep?.resumen || d.resumen;
      const validos = Math.max(1, r.pedidos - r.cancelados);
      return [[usd(r.facturado), 'facturado'], [r.pedidos, plural(r.pedidos, 'pedido')], [usd(r.facturado / validos), 'compra promedio']];
    },
    filas: d => d.rows,
    columnas: ['Pedido', 'Fecha', 'Productos', 'Origen', 'Total', 'Pago', 'Envío'],
    anchos: [11, 11, 26, 18, 12, 11, 11],
    fila: (p, d, clienteId) => {
      const estados = { pagado: ['Pagado', 'success'], pendiente: ['Pago pendiente', 'warning'], cancelado: ['Cancelado', 'danger'] };
      const [t, tono] = estados[p.estado] || [p.estado, 'neutral'];
      const envio = p.estado !== 'cancelado' ? ENVIO_SHOPIFY[p.estadoEnvio] : null;
      return [
        d.shopDomain
          ? <a key="n" href={`https://${d.shopDomain}/admin/orders/${p.id}`} target="_blank" rel="noopener noreferrer" className="vr-det-link"><strong>{p.nombre}</strong> <Icon name="externalLink" /></a>
          : <strong key="n">{p.nombre}</strong>,
        <CeldaFecha key="f" {...fecha(p.fecha)} />,
        <Items key="i" items={p.items} unidades={p.unidades} />,
        p.linkId
          ? <div key="o" className="vr-det-origen">{B('Del bot', 'info')}{p.userId && <Contacto clienteId={clienteId} userId={p.userId} nombre={p.contactoNombre} />}</div>
          : <span key="o" className="field-hint">{CANAL_SHOPIFY[p.canal] || p.canal || '-'}</span>,
        <strong key="t">{monto(p.estado === 'cancelado' ? p.total : p.total - p.reembolsado, d.moneda)}</strong>,
        <span key="e">{B(t, tono)}</span>,
        envio ? <span key="v">{B(envio[0], envio[1])}</span> : <span key="v" className="field-hint">{p.estado === 'cancelado' ? '-' : 'Sin enviar'}</span>,
      ];
    },
  },
  tiendanube: {
    titulo: 'Ventas de Tiendanube', icono: 'shoppingBag', tono: 'azul', conRango: true, plataforma: 'tiendanube',
  },
  mercadolibre: {
    titulo: 'Ventas de Mercado Libre', icono: 'store', tono: 'magenta', conRango: true, plataforma: 'mercadolibre',
    pie: <Link to="/tiendas?ver=preguntas" className="vr-det-pie-link"><Icon name="messageQuestion" /> Responder preguntas de Mercado Libre</Link>,
  },
  envios: {
    titulo: 'Seguimiento de envíos', icono: 'truck', tono: 'celeste', conRango: false, buscar: 'Buscar por pedido, guía, nombre, teléfono o email…', claveBuscar: 'buscar',
    url: ({ page, filtro, q }) => `/envios?${new URLSearchParams({ page, usd: 1, ...(filtro ? { estado: filtro } : {}), ...(q ? { buscar: q } : {}) })}`,
    filtros: r => [['', 'Todos', r.total], ['preparando', 'Por despachar', r.preparando], ['en_camino', 'En camino', r.enCamino], ['entregado', 'Entregados', r.entregados], ['problema', 'Con problema', r.problemas], ['cancelado', 'Cancelados', r.cancelados]],
    resumen: (d) => {
      const r = d.resumen;
      return [[r.preparando, 'por despachar'], [r.enCamino, 'en camino'], [r.entregados, plural(r.entregados, 'entregado', 'entregados')]];
    },
    filas: d => d.rows,
    columnas: ['Pagado', 'Cliente', 'Pedido', 'Envío', 'Estado', ''],
    anchos: [12, 24, 24, 25, 11, 4],
    fila: (s, d) => {
      const estados = {
        confirmado: ['Confirmado', 'neutral'], preparando: ['Preparando', 'warning'], despachado: ['Despachado', 'info'], en_camino: ['En camino', 'info'],
        entregado: ['Entregado', 'success'], problema: ['Con problema', 'danger'], cancelado: ['Cancelado', 'neutral'],
      };
      const [t, tono] = estados[s.estado] || [s.estado, 'neutral'];
      return [
        <CeldaFecha key="f" dia={s.fechaPago?.split(' ')[0] || ''} hora={s.fechaPago?.split(' ')[1] || ''} />,
        <div key="c" className="contacto-texto carrito-contacto"><strong>{s.nombre || 'Sin nombre'}</strong><small>{s.userId ? numero(s.userId) : s.email || '-'}</small></div>,
        <div key="p" className="links-items"><span><strong>{s.orderName || '-'}</strong>{s.total != null ? ` · ${monto(s.total, d.moneda)}` : ''}</span><small>{s.items?.[0] ? `${s.items[0].cantidad}x ${s.items[0].nombre}` : ''}</small></div>,
        <div key="g" className="links-items"><span>{s.guia ? <>{s.empresa || 'Guía'} <strong>{s.guia}</strong></> : <span className="field-hint">Sin guía todavía</span>}</span><small>{s.ultimoEvento || s.localidad || ''}</small></div>,
        <span key="e">{B(t, tono)}</span>,
        s.link ? <a key="l" href={s.link} target="_blank" rel="noopener noreferrer" className="icon-btn" title="Abrir el seguimiento que ve el cliente"><Icon name="externalLink" /></a> : <span key="l" />,
      ];
    },
    pie: <Link to="/envios" className="vr-det-pie-link"><Icon name="settings" /> Configurar los avisos de seguimiento</Link>,
  },
};

// Tiendanube y Mercado Libre comparten tabla (tiendas/pedidos, de a 25, sin filtros de estado).
for (const clave of ['tiendanube', 'mercadolibre']) {
  Object.assign(FUENTES[clave], {
    url: ({ page, desde, hasta }) => `/tiendas/pedidos?${new URLSearchParams({ pagina: page, plataforma: FUENTES[clave].plataforma, desde, hasta, usd: 1 })}`,
    resumen: (d, rep) => {
      if (rep) return [[usd(rep.monto), 'vendido (sin canceladas)'], [rep.ventas, plural(rep.ventas, 'venta')], [usd(rep.ventas ? rep.monto / rep.ventas : 0), 'compra promedio']];
      const r = (d.resumen || []).filter(x => !x.plataforma || x.plataforma === FUENTES[clave].plataforma);
      const ventas = r.reduce((a, x) => a + x.pedidos, 0);
      return [[r.map(x => montoTienda(x.monto, x.moneda)).join(' + ') || '$0', 'vendido (sin canceladas)'], [ventas, plural(ventas, 'venta')]];
    },
    filas: d => d.pedidos,
    totalPaginas: d => Math.max(1, Math.ceil((d.total || 0) / 25)),
    columnas: ['Venta', 'Fecha', 'Comprador', 'Productos', 'Total', 'Pago', 'Envío'],
    anchos: [9, 11, 17, 24, 12, 13, 14],
    fila: (p, d) => {
      const numero = `#${String(p.numero ?? '').replace(/^#/, '')}`;
      const admin = clave === 'tiendanube' && /^https:\/\//.test(d.tiendaUrl || '') && p.pedidoId ? `${d.tiendaUrl.replace(/\/+$/, '')}/admin/orders/${p.pedidoId}` : null;
      const cancelada = p.estado === 'cancelado' || p.estadoPago === 'cancelled';
      const pago = cancelada ? CANCELADA : PAGO_TIENDA[p.estadoPago];
      const envio = cancelada ? null : ENVIO_TIENDA[p.estadoEnvio];
      return [
        admin
          ? <a key="n" href={admin} target="_blank" rel="noopener noreferrer" className="vr-det-link" title="Abrir la venta en Tiendanube"><strong>{numero}</strong> <Icon name="externalLink" /></a>
          : <strong key="n">{numero}</strong>,
        <CeldaFecha key="f" {...partesIso(p.fecha)} />,
        <div key="c" className="contacto-texto carrito-contacto"><strong>{p.comprador || '-'}</strong>{p.telefono && <small>{p.telefono}</small>}</div>,
        <Items key="i" items={p.items} />,
        <TotalTienda key="t" p={p} />,
        <span key="p">{pago ? Estado(pago) : p.estado ? B(p.estado.charAt(0).toUpperCase() + p.estado.slice(1), ESTADO_TIENDA[p.estado] || 'neutral') : '-'}</span>,
        envio ? <span key="v">{Estado(envio)}</span> : <span key="v" className="field-hint">{cancelada ? '-' : 'Sin envío'}</span>,
      ];
    },
  });
}

export default function VentasDetalle({ clienteId, fuente, filtroInicial = '', reporte = null, desde, hasta, texto, onCerrar }) {
  const f = FUENTES[fuente];
  const [filtro, setFiltro] = useState(filtroInicial);
  const [page, setPage] = useState(1);
  const [busqueda, setBusqueda] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { setFiltro(filtroInicial); setPage(1); }, [filtroInicial, fuente]);
  useEffect(() => {
    const t = setTimeout(() => { setQ(busqueda.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [busqueda]);

  const { data, error, loading, reload } = useApi(f ? `/clientes/${clienteId}${f.url({ page, filtro, desde, hasta, q })}` : null);
  if (!f) return null;
  const filas = data ? f.filas(data) || [] : [];
  const totalPaginas = data ? (f.totalPaginas ? f.totalPaginas(data) : data.totalPages || 1) : 1;
  const r = data?.resumen;

  return (
    <Modal open onClose={onCerrar} wide className={`vr-modal is-${f.tono}`}>
      <header className="vr-det-head">
        <span className="vr-det-icono" aria-hidden="true"><Icon name={f.icono} /></span>
        <div className="vr-det-titulo">
          <h3>{f.titulo}</h3>
          <small>{f.conRango ? <>Del período elegido: <strong>{texto}</strong></> : 'Cómo están hoy'}</small>
        </div>
        <button type="button" className="icon-btn vr-det-cerrar" onClick={onCerrar} aria-label="Cerrar"><Icon name="x" /></button>
      </header>

      {data && f.resumen && (
        <ul className="vr-det-resumen">
          {f.resumen(data, reporte && !reporte.error ? reporte : null).map(([valor, etiqueta]) => <li key={etiqueta}><strong>{valor}</strong><span>{etiqueta}</span></li>)}
        </ul>
      )}

      {(f.filtros || f.buscar) && (
        <div className="vr-det-barra">
          {f.filtros && (
            <div className="chip-row vr-det-filtros">
              {(r && !Array.isArray(r) ? f.filtros(r) : f.filtros({})).map(([clave, label, n]) => (
                <button key={clave || 'todos'} type="button" className={`chip ${filtro === clave ? 'active' : ''}`} onClick={() => { setFiltro(clave); setPage(1); }}>
                  {label} <span>{n ?? '·'}</span>
                </button>
              ))}
            </div>
          )}
          {f.buscar && (
            <label className="buscador vr-det-buscar">
              <Icon name="search" />
              <input type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder={f.buscar} aria-label="Buscar" />
              {busqueda && <button type="button" className="buscador-limpiar" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda"><Icon name="x" /></button>}
            </label>
          )}
        </div>
      )}

      <div className={`vr-det-tabla ${loading && data ? 'is-loading' : ''}`}>
        {error && !data ? <ErrorCarga error={error} onReintentar={reload} compacto />
          : !data ? <TablaCargando filas={6} columnas={f.columnas.length} />
          : !filas.length ? (
            <Empty icono={f.icono} titulo={q || filtro ? 'No hay nada con este filtro' : 'No hay movimientos en este período'}>
              {q || filtro ? 'Probá con otra búsqueda o estado.' : 'Probá con un período más largo.'}
            </Empty>
          ) : (
            <table className="vr-det-grilla">
              <colgroup>{f.anchos.map((a, i) => <col key={i} style={{ width: `${a}%` }} />)}</colgroup>
              <thead><tr>{f.columnas.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
              <tbody>
                {filas.map((x, i) => (
                  <tr key={x.id ?? i}>{f.fila(x, data, clienteId).map((celda, j) => <td key={j} data-label={f.columnas[j] || undefined}>{celda}</td>)}</tr>
                ))}
              </tbody>
            </table>
          )}
      </div>

      <footer className="vr-det-pie">
        {f.pie || <span />}
        {totalPaginas > 1 && (
          <div className="vr-det-paginas">
            <button type="button" className="icon-btn" disabled={page <= 1} onClick={() => setPage(p => p - 1)} aria-label="Página anterior"><Icon name="chevronLeft" /></button>
            <span>Página <strong>{page}</strong> de {totalPaginas}</span>
            <button type="button" className="icon-btn" disabled={page >= totalPaginas} onClick={() => setPage(p => p + 1)} aria-label="Página siguiente"><Icon name="chevronRight" /></button>
          </div>
        )}
      </footer>
    </Modal>
  );
}
