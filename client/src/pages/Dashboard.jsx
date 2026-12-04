import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth, useClienteId } from '../lib/auth.jsx';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import Form from '../components/Form.jsx';
import Brasas from '../components/Brasas.jsx';
import CalendarioRango from '../components/CalendarioRango.jsx';
import { Arranque, EnVivo, FraseHoy, SeccionAsistente, SeccionResolver, periodoResumen, saludo } from '../components/Asistente.jsx';
import { usePublicarAvisos } from '../components/Avisos.jsx';
import { TarjetaPrimerosPasos } from './Bienvenida.jsx';
import { useCliente } from '../components/Layout.jsx';
import { CargaRyu, ErrorCarga, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { api, useApi } from '../lib/api.js';
import { TIPOS_EVENTO, useEnVivo } from '../lib/eventos.jsx';
import { CONEXION_UN_CLICK } from '../lib/integraciones.js';

// La pantalla de entrada del Cliente (Inicio y Dashboard en una sola), pensada
// para un paneo rápido. Arriba, la cabecera: saludo, lo que pasó hoy, lo que
// espera al dueño, el período y las fuentes de datos (los avisos de conexiones
// van a la barra de arriba, components/Avisos.jsx). Después el pulso (la fila de
// números clave) y dos secciones: Rentabilidad (Shopify + Meta Ads + Mercado
// Pago + los costos que carga el negocio = cuánto se gana de verdad, en dólares)
// y Tu asistente (components/Asistente.jsx). Con tienda va primero Rentabilidad.
// Datos: GET /clientes/:id/dashboard (el servidor sincroniza en segundo plano y
// avisa con el evento 'pedido') y GET /clientes/:id/inicio?dias=7|30 (el asistente
// se mide en 7 o 30 días; se recarga con cualquier aviso, agrupando 10 s).

// ── Formatos ────────────────────────────────────────────────────────────────

// Todo el Dashboard está en dólares.
const signo = n => (n < 0 ? '−' : '');
const US = 'US$';
function dinero(n) {
  if (n == null || Number.isNaN(n)) return '–';
  const a = Math.abs(n);
  if (a >= 1e6) return `${signo(n)}${US} ${(a / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 2 })} M`;
  return `${signo(n)}${US} ${a.toLocaleString('es-AR', { minimumFractionDigits: a < 1000 ? 2 : 0, maximumFractionDigits: a < 1000 ? 2 : 0 })}`;
}
function dineroCorto(n) {
  const a = Math.abs(n);
  if (a >= 1e6) return `${signo(n)}${US}${(a / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })}M`;
  if (a >= 1e3) return `${signo(n)}${US}${(a / 1e3).toLocaleString('es-AR', { maximumFractionDigits: a >= 1e4 ? 0 : 1 })}k`;
  return `${signo(n)}${US}${Math.round(a)}`;
}
const cotizacionTexto = n => n.toLocaleString('es-AR', { maximumFractionDigits: n >= 100 ? 0 : 2 });
const entero = n => (n == null ? '–' : Math.round(n).toLocaleString('es-AR'));
const enteroCorto = n => (Math.abs(n) >= 1e6 ? `${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })}M` : Math.abs(n) >= 1e4 ? `${Math.round(n / 1e3)}k` : entero(n));
const porc = n => (n == null ? '–' : `${(n * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`);
const veces = n => (n == null ? '–' : `${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}x`);

const DIAS_SEMANA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fechaCorta = iso => { const d = new Date(`${iso}T12:00:00Z`); return `${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`; };
const fechaLarga = iso => { const d = new Date(`${iso}T12:00:00Z`); return `${DIAS_SEMANA[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`; };

function hace(iso) {
  if (!iso) return null;
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} d`;
}

// ── Fechas ──────────────────────────────────────────────────────────────────

function hoyIso() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function sumarDias(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function rangoDe(clave) {
  const hoy = hoyIso();
  const [a, m] = hoy.split('-').map(Number);
  switch (clave) {
    case 'hoy': return [hoy, hoy];
    case 'ayer': return [sumarDias(hoy, -1), sumarDias(hoy, -1)];
    case '30': return [sumarDias(hoy, -29), hoy];
    case '90': return [sumarDias(hoy, -89), hoy];
    case 'mes': return [`${hoy.slice(0, 8)}01`, hoy];
    case 'mesPasado': {
      const ini = new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 10);
      const fin = new Date(Date.UTC(a, m - 1, 0)).toISOString().slice(0, 10);
      return [ini, fin];
    }
    default: return [sumarDias(hoy, -6), hoy];
  }
}
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

// ── Métricas ────────────────────────────────────────────────────────────────
// bueno: si que suba es bueno ('sube'), malo ('baja') o ninguna de las dos (null).
// pp: la variación va en puntos porcentuales (para porcentajes).

const M = {
  ventas: { label: 'Facturación', fmt: dinero, bueno: 'sube', ayuda: 'Lo que cobraste en el período: total de las órdenes (con envío e impuestos) menos reembolsos. No cuenta las canceladas.' },
  ordenes: { label: 'Órdenes', fmt: entero, bueno: 'sube', ayuda: 'Órdenes de tu tienda en el período, sin las canceladas ni las reembolsadas enteras.' },
  inversion: { label: 'Inversión publicitaria', fmt: dinero, bueno: null, ayuda: 'Lo que gastaste en anuncios de Meta (Facebook e Instagram).' },
  ganancia: { label: 'Ganancia', fmt: dinero, bueno: 'sube', ayuda: 'Facturación menos impuestos, costo de productos, envíos, comisiones (las reales de Mercado Pago, si está conectado), publicidad y costos fijos. Lo que te queda en el bolsillo.' },
  margen: { label: 'Margen de ganancia', fmt: porc, bueno: 'sube', pp: true, ayuda: 'Qué parte de cada venta es ganancia (ganancia ÷ facturación).' },
  roas: { label: 'ROAS', fmt: veces, bueno: 'sube', ayuda: 'Facturación ÷ inversión publicitaria: cuánto vendiste por cada US$ 1 en anuncios (todas las ventas, no solo las que Meta se atribuye).' },
  roasEquilibrio: { label: 'ROAS de equilibrio', fmt: veces, bueno: 'baja', ayuda: 'El ROAS mínimo para no perder plata con la publicidad, según tus costos. Si tu ROAS queda por debajo, los anuncios te cuestan más de lo que te dejan.' },
  cpa: { label: 'Costo por orden', fmt: dinero, bueno: 'baja', ayuda: 'Inversión publicitaria ÷ órdenes (CPA): cuánto te cuesta en anuncios conseguir cada venta.' },
  ventasNetas: { label: 'Venta de productos', fmt: dinero, bueno: 'sube', ayuda: 'La facturación sin impuestos ni lo que cobraste de envío: lo que dejaron los productos en sí.' },
  ticket: { label: 'Ticket promedio', fmt: dinero, bueno: 'sube', ayuda: 'Facturación ÷ órdenes: cuánto gasta en promedio cada compra.' },
  unidades: { label: 'Unidades vendidas', fmt: entero, bueno: 'sube', ayuda: 'Productos vendidos (sin los devueltos).' },
  ventasWhatsapp: { label: 'Vendió el bot', fmt: dinero, bueno: 'sube', ayuda: 'Ventas pagadas que salieron de un link de compra del bot de WhatsApp (los links sin comprar o sin pagar no cuentan).' },
  descuentos: { label: 'Descuentos', fmt: dinero, bueno: null, ayuda: 'Descuentos y cupones aplicados en las órdenes.' },
  reembolsado: { label: 'Reembolsos', fmt: dinero, bueno: 'baja', ayuda: 'Plata devuelta a clientes en órdenes del período.' },
  costoProductos: { label: 'Costo de productos', fmt: dinero, bueno: null, ayuda: 'Lo que te costaron los productos vendidos, según el costo cargado en Shopify (o el % por defecto de tus costos).' },
  comisiones: { label: 'Comisiones de pago', fmt: dinero, bueno: 'baja', ayuda: 'Lo que cobran los medios de pago. Con Mercado Pago conectado es lo que te cobró de verdad; el % de Costos se aplica solo a lo que no pasó por Mercado Pago.' },
  costoEnvios: { label: 'Costos de envío', fmt: dinero, bueno: null, ayuda: 'Lo que te cuestan los envíos, según el costo por orden que cargaste en Costos.' },
  canceladas: { label: 'Canceladas', fmt: entero, bueno: 'baja', ayuda: 'Órdenes canceladas en el período (no suman en ningún otro número).' },
  envioCobrado: { label: 'Envío cobrado', fmt: dinero, bueno: null, ayuda: 'Lo que les cobraste de envío a tus clientes (ya está sumado en la facturación). Comparalo con lo que te cuestan los envíos.' },
  impuestos: { label: 'Impuestos', fmt: dinero, bueno: null, ayuda: 'Impuestos incluidos en las órdenes (ya están en la facturación y se restan para la ganancia).' },
  conversionTienda: { label: 'Conversión de la tienda', fmt: porc, bueno: 'sube', pp: true, ayuda: 'Órdenes ÷ clics en tus anuncios: de cada 100 personas que llegan desde un anuncio, cuántas compran. Si el CTR está bien y esto está bajo, el problema está en la tienda (precio, fotos, envío), no en el anuncio.' },
  impresiones: { label: 'Impresiones', fmt: entero, bueno: 'sube', ayuda: 'Veces que se mostraron tus anuncios.' },
  clics: { label: 'Clics', fmt: entero, bueno: 'sube', ayuda: 'Clics en tus anuncios.' },
  ctr: { label: 'CTR', fmt: porc, bueno: 'sube', pp: true, ayuda: 'Clics ÷ impresiones: qué tan atractivos son tus anuncios.' },
  cpc: { label: 'Costo por clic', fmt: dinero, bueno: 'baja', ayuda: 'Inversión ÷ clics.' },
  cpm: { label: 'CPM', fmt: dinero, bueno: 'baja', ayuda: 'Lo que cuesta mostrar tus anuncios 1.000 veces.' },
  comprasMeta: { label: 'Compras según Meta', fmt: entero, bueno: 'sube', ayuda: 'Compras que Meta le atribuye a tus anuncios (con su pixel).' },
  roasMeta: { label: 'ROAS según Meta', fmt: veces, bueno: 'sube', ayuda: 'Valor de las compras que Meta se atribuye ÷ inversión. Suele ser distinto del ROAS real.' },
  conversaciones: { label: 'Conversaciones iniciadas', fmt: entero, bueno: 'sube', ayuda: 'Chats de WhatsApp o Messenger que arrancaron desde un anuncio.' },
  costoConversacion: { label: 'Costo por conversación', fmt: dinero, bueno: 'baja', ayuda: 'Inversión ÷ conversaciones iniciadas desde anuncios.' },
  cobradoMp: { label: 'Cobrado con Mercado Pago', fmt: dinero, bueno: 'sube', ayuda: 'Pagos aprobados en tu cuenta de Mercado Pago (sin lo devuelto).' },
  costoMp: { label: 'Se quedó Mercado Pago', fmt: dinero, bueno: 'baja', ayuda: 'Comisión, costo de cuotas y retenciones: la diferencia entre lo que pagó el cliente y lo que te llegó.' },
  netoMp: { label: 'Te llegó', fmt: dinero, bueno: 'sube', ayuda: 'Lo cobrado menos lo que se quedó Mercado Pago: la plata que entra de verdad a tu cuenta.' },
  comisionMpPct: { label: 'Comisión efectiva', fmt: porc, bueno: 'baja', pp: true, ayuda: 'Qué parte de cada cobro se queda Mercado Pago (se quedó ÷ cobrado). Sube con las cuotas sin interés.' },
  pagosMp: { label: 'Pagos aprobados', fmt: entero, bueno: 'sube', ayuda: 'Cantidad de cobros aprobados en Mercado Pago.' },
  ticketMp: { label: 'Cobro promedio', fmt: dinero, bueno: 'sube', ayuda: 'Cobrado ÷ pagos aprobados.' },
  devueltoMp: { label: 'Devuelto y contracargos', fmt: dinero, bueno: 'baja', ayuda: 'Plata devuelta a compradores o perdida por contracargos en Mercado Pago.' },
  partMp: { label: 'Ventas por Mercado Pago', fmt: porc, bueno: null, pp: true, ayuda: 'Qué parte de tu facturación se cobró con Mercado Pago (cobrado ÷ facturación). El resto pasó por otros medios de pago.' },
};

// Lo principal (facturación, ganancia, margen, ROAS, ROAS de equilibrio, costo
// por orden, vendido por el bot) está en el pulso y en los gráficos de arriba;
// el detalle de cada fuente va en una tarjeta chica con sus 3 números clave
// (`clave`) y "Ver todo" abre el resto con su tabla (?ver=tienda|meta|mp).
const PESTANIAS = [
  { id: 'tienda', titulo: 'Tienda', icono: 'shoppingBag', clave: ['ventasNetas', 'unidades', 'reembolsado'], metricas: ['ventasNetas', 'ticket', 'unidades', 'envioCobrado', 'descuentos', 'reembolsado', 'canceladas', 'impuestos'] },
  { id: 'meta', titulo: 'Meta Ads', icono: 'megaphone', clave: ['ctr', 'cpc', 'costoConversacion'], metricas: ['impresiones', 'clics', 'ctr', 'cpc', 'cpm', 'comprasMeta', 'roasMeta', 'conversaciones', 'costoConversacion', 'conversionTienda'] },
  { id: 'mp', titulo: 'Mercado Pago', icono: 'wallet', clave: ['comisionMpPct', 'cobradoMp', 'netoMp'], metricas: ['cobradoMp', 'costoMp', 'netoMp', 'comisionMpPct', 'pagosMp', 'ticketMp', 'devueltoMp', 'partMp'] },
];

function variacion(m, valor, previo) {
  if (valor == null || previo == null) return null;
  if (m.pp) {
    const d = (valor - previo) * 100;
    if (Math.abs(d) < 0.05) return { texto: '=', tono: 'igual' };
    const bien = m.bueno == null ? null : (d > 0) === (m.bueno === 'sube');
    return { texto: `${d > 0 ? '+' : '−'}${Math.abs(d).toLocaleString('es-AR', { maximumFractionDigits: 1 })} pp`, tono: bien == null ? 'neutro' : bien ? 'bien' : 'mal' };
  }
  if (!previo) return valor ? { texto: 'Nuevo', tono: 'neutro' } : null;
  const pct = ((valor - previo) / Math.abs(previo)) * 100;
  if (Math.abs(pct) < 0.5) return { texto: '=', tono: 'igual' };
  const bien = m.bueno == null ? null : (pct > 0) === (m.bueno === 'sube');
  const n = Math.abs(pct) >= 100 ? Math.round(Math.abs(pct)).toLocaleString('es-AR') : Math.abs(pct).toLocaleString('es-AR', { maximumFractionDigits: 1 });
  return { texto: `${pct > 0 ? '+' : '−'}${n}%`, tono: bien == null ? 'neutro' : bien ? 'bien' : 'mal' };
}

// ── Página ──────────────────────────────────────────────────────────────────

export default function Dashboard() {
  useTitulo('Dashboard');
  const clienteId = useClienteId();
  const [params, setParams] = useSearchParams();
  const avisar = useAvisar();
  const { cliente } = useCliente();
  const base = ''; // links del negocio: sin el Cliente en la URL

  const preset = params.get('rango') || (params.get('desde') ? null : '7');
  const [desdeDef, hastaDef] = rangoDe(preset || '7');
  const desde = !preset && FECHA_RE.test(params.get('desde') || '') ? params.get('desde') : desdeDef;
  const hasta = !preset && FECHA_RE.test(params.get('hasta') || '') ? params.get('hasta') : hastaDef;
  const fuenteAbierta = PESTANIAS.find(p => p.id === params.get('ver')) || null;

  // Un solo período para todo: la plata y el asistente.
  const periodo = textoPeriodo(preset, desde, hasta);

  const { data, error, loading, reload } = useApi(`/clientes/${clienteId}/dashboard?desde=${desde}&hasta=${hasta}`);
  const resumen = useApi(`/clientes/${clienteId}/inicio?desde=${desde}&hasta=${hasta}`);
  useEnVivo(['pedido'], reload);
  useEnVivo(TIPOS_EVENTO, resumen.reload, { esperaMs: 10000 }); // el resumen es pesado: se agrupan los avisos de 10 s

  // Mientras el servidor sincroniza (primera vez, o "Actualizar"), se vuelve a pedir cada unos segundos.
  const sincronizando = Boolean(data?.sincronizando?.shopify || data?.sincronizando?.meta || data?.sincronizando?.mercadoPago);
  const completandoCot = Boolean(data?.cotizacion?.completando);
  useEffect(() => {
    if (!sincronizando && !completandoCot) return undefined;
    const t = setTimeout(reload, sincronizando ? 4000 : 6000);
    return () => clearTimeout(t);
  }, [sincronizando, completandoCot, data, reload]);

  // Vuelta del OAuth de Meta con varias cuentas publicitarias: se abre el selector.
  const elegirCuentaMeta = params.get('meta') === 'elegir';
  const [modal, setModal] = useState(() => (elegirCuentaMeta ? 'meta' : null)); // 'costos' | 'meta' | 'mp' | 'ayuda'
  const [detalle, setDetalle] = useState(null); // clave de la métrica cuyo detalle está abierto

  const cambiar = (cambios) => {
    const nuevos = new URLSearchParams(params);
    for (const [k, v] of Object.entries(cambios)) {
      if (v) nuevos.set(k, v); else nuevos.delete(k);
    }
    setParams(nuevos, { replace: true });
  };
  const elegirPreset = clave => cambiar({ rango: clave === '7' ? '' : clave, desde: '', hasta: '' });
  const elegirFechas = (d, h) => {
    if (!FECHA_RE.test(d) || !FECHA_RE.test(h)) return;
    const [a, b] = d <= h ? [d, h] : [h, d];
    cambiar({ rango: '', desde: a, hasta: b });
  };

  // Los avisos de la barra de arriba abren los formularios con ?abrir=meta|mp|costos.
  const abrirParam = params.get('abrir');
  useEffect(() => {
    if (!abrirParam) return;
    if (['meta', 'mp', 'costos'].includes(abrirParam)) setModal(abrirParam);
    cambiar({ abrir: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abrirParam]);

  const cerrarModal = () => {
    setModal(null);
    if (elegirCuentaMeta) cambiar({ meta: '' });
  };

  const actualizar = async () => {
    try { avisar(await api(`/clientes/${clienteId}/dashboard/actualizar`, { method: 'POST', body: { desde: data?.rango.previoDesde } })); setTimeout(reload, 1500); } catch (err) { avisar(err); }
  };

  usePublicarAvisos(avisosDe(data));

  const sinNada = data && !data.shopify && !data.meta && !data.mercadoPago;
  // Con tienda (o mientras carga) manda la plata; sin tienda, el asistente.
  const abrir = m => () => setModal(m);
  const cabeceraRef = useRef(null);

  const rentabilidad = (
    <section className="ryu-seccion" aria-labelledby="seccion-rentabilidad">
      <div className="ryu-seccion-head">
        <span className="ryu-seccion-sello" aria-hidden="true"><Icon name="barChart" /></span>
        <div className="ryu-seccion-titulo">
          <h2 id="seccion-rentabilidad">Rentabilidad</h2>
          <p>Ventas, publicidad y costos de tu tienda, en dólares.</p>
        </div>
        {!sinNada && <ControlesPlata data={data} onModal={setModal} />}
      </div>

      {error && !data ? <div className="card"><ErrorCarga error={error} onReintentar={reload} /></div>
        : sinNada ? <Bienvenida clienteId={clienteId} onMeta={abrir('meta')} onMp={abrir('mp')} />
        : (
          <div className={`dash-cuerpo ${loading && data ? 'is-recargando' : ''}`}>
            <div className="ryu-grilla ryu-grilla-principal">
              <Grafico data={data} />
              <DondeFue data={data} onCostos={abrir('costos')} />
            </div>
            <div className="ryu-grilla ryu-grilla-tres">
              <Publicidad data={data} onMeta={abrir('meta')} onDetalle={setDetalle} />
              <Conclusiones data={data} />
              <Canales data={data} />
            </div>

            <div className="ryu-grilla ryu-grilla-tres fuentes-detalle">
              {PESTANIAS.map(p => (
                <FuenteResumen key={p.id} p={p} data={data} clienteId={clienteId}
                               onVer={() => cambiar({ ver: p.id })} onConectar={p.id === 'tienda' ? null : abrir(p.id)} />
              ))}
            </div>
          </div>
        )}
    </section>
  );


  return (
    <div className="dash ryu-dash">
      <Cabecera cliente={cliente} resumen={resumen.data} base={base} cabeceraRef={cabeceraRef}>
        <Periodo desde={desde} hasta={hasta} preset={preset} onPreset={elegirPreset} onFechas={elegirFechas} />
        <Fuentes data={data} clienteId={clienteId} sincronizando={sincronizando} onActualizar={actualizar} onModal={setModal} />
      </Cabecera>
      <PeriodoFijo cabeceraRef={cabeceraRef} preset={preset} desde={desde} hasta={hasta} />

      <TarjetaPrimerosPasos clienteId={clienteId} />
      <Arranque arranque={resumen.data?.arranque} clienteId={clienteId} base={base} />

      <Pulso data={data} resumen={resumen.data} periodo={periodo} onDetalle={setDetalle} />

      {/* El mismo orden para todos: la plata, lo que hizo el bot y lo que espera algo de vos. */}
      {rentabilidad}
      <SeccionAsistente data={resumen.data} error={resumen.error} reload={resumen.reload} periodo={periodo} base={base} />
      <SeccionResolver data={resumen.data} error={resumen.error} reload={resumen.reload} periodo={periodo} cliente={cliente} base={base} />

      <Modal open={modal === 'ayuda'} onClose={cerrarModal}>
        {modal === 'ayuda' && <AyudaNumeros onClose={cerrarModal} />}
      </Modal>
      <Modal open={Boolean(detalle && data)} onClose={() => setDetalle(null)} wide className="dash-detalle-modal">
        {detalle && data && <DetalleMetrica clave={detalle} data={data} clienteId={clienteId} onClose={() => setDetalle(null)} />}
      </Modal>
      <Modal open={Boolean(fuenteAbierta && data)} onClose={() => cambiar({ ver: '' })} wide className="fuente-modal">
        {fuenteAbierta && data && (
          <DetalleFuente p={fuenteAbierta} data={data} base={base} onDetalle={setDetalle} onClose={() => cambiar({ ver: '' })} />
        )}
      </Modal>
      <Modal open={modal === 'costos'} onClose={cerrarModal} wide>
        {modal === 'costos' && data && <FormCostos clienteId={clienteId} data={data} onClose={cerrarModal} onGuardado={reload} />}
      </Modal>
      <Modal open={modal === 'meta'} onClose={cerrarModal} wide>
        {modal === 'meta' && <FormMeta clienteId={clienteId} data={data} elegir={elegirCuentaMeta} desde={data?.rango.previoDesde} onClose={cerrarModal} onGuardado={reload} />}
      </Modal>
      <Modal open={modal === 'mp'} onClose={cerrarModal} wide>
        {modal === 'mp' && <FormMp clienteId={clienteId} data={data} onClose={cerrarModal} onGuardado={reload} />}
      </Modal>
    </div>
  );
}

// ── Detalle de una tarjeta ──────────────────────────────────────────────────
// El ícono de info de cada tarjeta abre este modal: cómo sale el número (con
// los totales del período) y los movimientos uno por uno de cada fuente que lo
// forma (GET .../dashboard/detalle?fuente=ordenes|meta|mp).

const FUENTES = {
  ordenes: { label: 'Órdenes de Shopify', icono: 'shoppingBag', conectada: d => Boolean(d.shopify) },
  meta: { label: 'Gasto en Meta Ads', icono: 'megaphone', conectada: d => Boolean(d.meta) },
  mp: { label: 'Pagos de Mercado Pago', icono: 'wallet', conectada: d => Boolean(d.mercadoPago) },
};

// Qué fuentes forman cada métrica, qué columna se resalta y qué filas se muestran primero.
const DETALLE = {
  ventas: { fuentes: ['ordenes'], col: 'ventas' },
  ordenes: { fuentes: ['ordenes'], col: 'estado' },
  ticket: { fuentes: ['ordenes'], col: 'ventas' },
  ventasNetas: { fuentes: ['ordenes'], col: 'ventas' },
  unidades: { fuentes: ['ordenes'], col: 'unidades' },
  ventasWhatsapp: { fuentes: ['ordenes'], col: 'ventas', filtro: o => o.canal === 'whatsapp', filtroLabel: 'Solo ventas del bot' },
  descuentos: { fuentes: ['ordenes'], col: 'descuentos', filtro: o => o.descuentos > 0, filtroLabel: 'Solo con descuento' },
  reembolsado: { fuentes: ['ordenes'], col: 'reembolsado', filtro: o => o.reembolsado > 0, filtroLabel: 'Solo con reembolso' },
  costoProductos: { fuentes: ['ordenes'], col: 'costo' },
  costoEnvios: { fuentes: ['ordenes'], col: 'estado' },
  canceladas: { fuentes: ['ordenes'], col: 'estado', filtro: o => o.estado === 'cancelada', filtroLabel: 'Solo canceladas' },
  envioCobrado: { fuentes: ['ordenes'], col: 'ventas' },
  impuestos: { fuentes: ['ordenes'], col: 'ventas' },
  conversionTienda: { fuentes: ['meta', 'ordenes'], col: 'clics' },
  partMp: { fuentes: ['mp', 'ordenes'], col: 'monto', filtro: p => p.estado === 'approved', filtroLabel: 'Solo aprobados' },
  inversion: { fuentes: ['meta'], col: 'gasto' },
  impresiones: { fuentes: ['meta'], col: 'impresiones' },
  clics: { fuentes: ['meta'], col: 'clics' },
  ctr: { fuentes: ['meta'], col: 'clics' },
  cpc: { fuentes: ['meta'], col: 'gasto' },
  cpm: { fuentes: ['meta'], col: 'impresiones' },
  comprasMeta: { fuentes: ['meta'], col: 'compras' },
  roasMeta: { fuentes: ['meta'], col: 'valorCompras' },
  conversaciones: { fuentes: ['meta'], col: 'conversaciones' },
  costoConversacion: { fuentes: ['meta'], col: 'conversaciones' },
  cobradoMp: { fuentes: ['mp'], col: 'monto', filtro: p => p.estado === 'approved', filtroLabel: 'Solo aprobados' },
  costoMp: { fuentes: ['mp'], col: 'costo', filtro: p => p.estado === 'approved', filtroLabel: 'Solo aprobados' },
  netoMp: { fuentes: ['mp'], col: 'neto', filtro: p => p.estado === 'approved', filtroLabel: 'Solo aprobados' },
  comisionMpPct: { fuentes: ['mp'], col: 'costo', filtro: p => p.estado === 'approved', filtroLabel: 'Solo aprobados' },
  pagosMp: { fuentes: ['mp'], col: 'estado', filtro: p => p.estado === 'approved', filtroLabel: 'Solo aprobados' },
  ticketMp: { fuentes: ['mp'], col: 'monto', filtro: p => p.estado === 'approved', filtroLabel: 'Solo aprobados' },
  devueltoMp: { fuentes: ['mp'], col: 'reembolsado', filtro: p => p.reembolsado > 0 || p.estado === 'refunded' || p.estado === 'charged_back', filtroLabel: 'Solo devoluciones' },
  comisiones: { fuentes: ['mp', 'ordenes'], col: 'costo' },
  ganancia: { fuentes: ['ordenes', 'meta', 'mp'], col: 'ventas' },
  margen: { fuentes: ['ordenes', 'meta', 'mp'], col: 'ventas' },
  roas: { fuentes: ['ordenes', 'meta'], col: 'ventas' },
  roasEquilibrio: { fuentes: ['ordenes', 'mp'], col: 'ventas' },
  cpa: { fuentes: ['meta', 'ordenes'], col: 'gasto' },
};

// Cómo sale el número: líneas [etiqueta, valor] con los totales del período.
function desglose(clave, t, data) {
  const contribucion = t.ventas - t.impuestos - t.costoProductos - t.costoEnvios - t.comisiones;
  const restas = [
    ['Facturación', dinero(t.ventas), 'total'],
    ['− Impuestos', dinero(t.impuestos)],
    ['− Costo de productos', dinero(t.costoProductos)],
    ['− Costos de envío', dinero(t.costoEnvios)],
    ['− Comisiones de pago', dinero(t.comisiones)],
  ];
  switch (clave) {
    case 'ventas': return [['Total de las órdenes', dinero(t.ventas + t.reembolsado)], ['− Reembolsos', dinero(t.reembolsado)], ['= Facturación', dinero(t.ventas), 'total']];
    case 'ordenes': return [
      ['Órdenes que cuentan', entero(t.ordenes), 'total'],
      ['Reembolsadas enteras (no cuentan)', entero(t.reembolsadas)],
      ['Canceladas (no cuentan)', entero(t.canceladas)],
    ];
    case 'ticket': return [['Facturación', dinero(t.ventas)], ['÷ Órdenes', entero(t.ordenes)], ['= Ticket promedio', dinero(t.ticket), 'total']];
    case 'ventasNetas': return [['Facturación', dinero(t.ventas)], ['− Impuestos', dinero(t.impuestos)], ['− Envío cobrado', dinero(t.envioCobrado)], ['= Venta de productos', dinero(t.ventasNetas), 'total']];
    case 'costoEnvios': return [['Órdenes', entero(t.ordenes)], ['× Costo de envío por orden', dinero(data.config.envioPorOrden)], ['= Costos de envío', dinero(t.costoEnvios), 'total']];
    case 'comisiones': return data.mercadoPago
      ? [['Lo que se quedó Mercado Pago', dinero(t.comisionesMp)], ['+ % de Costos sobre lo que no pasó por MP', dinero(t.comisionesOtros)], ['= Comisiones de pago', dinero(t.comisiones), 'total']]
      : [['Facturación', dinero(t.ventas)], ['× Comisión', `${data.config.comisionPct}% + ${dinero(data.config.comisionFija)} por orden`], ['= Comisiones de pago', dinero(t.comisiones), 'total']];
    case 'ganancia': return [...restas, ['− Publicidad', dinero(t.inversion)], ['− Costos fijos (prorrateados)', dinero(t.costosFijos)], ['= Ganancia', dinero(t.ganancia), 'total']];
    case 'margen': return [['Ganancia', dinero(t.ganancia)], ['÷ Facturación', dinero(t.ventas)], ['= Margen', porc(t.margen), 'total']];
    case 'roas': return [['Facturación', dinero(t.ventas)], ['÷ Inversión publicitaria', dinero(t.inversion)], ['= ROAS', veces(t.roas), 'total']];
    case 'roasEquilibrio': return [...restas, ['= Lo que te deja antes de publicidad', dinero(contribucion)], ['ROAS de equilibrio (facturación ÷ eso)', veces(t.roasEquilibrio), 'total']];
    case 'cpa': return [['Inversión publicitaria', dinero(t.inversion)], ['÷ Órdenes', entero(t.ordenes)], ['= Costo por orden', dinero(t.cpa), 'total']];
    case 'ctr': return [['Clics', entero(t.clics)], ['÷ Impresiones', entero(t.impresiones)], ['= CTR', porc(t.ctr), 'total']];
    case 'cpc': return [['Inversión', dinero(t.inversion)], ['÷ Clics', entero(t.clics)], ['= Costo por clic', dinero(t.cpc), 'total']];
    case 'cpm': return [['Inversión', dinero(t.inversion)], ['÷ Impresiones × 1.000', entero(t.impresiones)], ['= CPM', dinero(t.cpm), 'total']];
    case 'roasMeta': return [['Valor de compras según Meta', dinero(t.valorComprasMeta)], ['÷ Inversión', dinero(t.inversion)], ['= ROAS según Meta', veces(t.roasMeta), 'total']];
    case 'costoConversacion': return [['Inversión', dinero(t.inversion)], ['÷ Conversaciones', entero(t.conversaciones)], ['= Costo por conversación', dinero(t.costoConversacion), 'total']];
    case 'netoMp': return [['Cobrado', dinero(t.cobradoMp)], ['− Se quedó Mercado Pago', dinero(t.costoMp)], ['= Te llegó', dinero(t.netoMp), 'total']];
    case 'comisionMpPct': return [['Se quedó Mercado Pago', dinero(t.costoMp)], ['÷ Cobrado', dinero(t.cobradoMp)], ['= Comisión efectiva', porc(t.comisionMpPct), 'total']];
    case 'ticketMp': return [['Cobrado', dinero(t.cobradoMp)], ['÷ Pagos aprobados', entero(t.pagosMp)], ['= Cobro promedio', dinero(t.ticketMp), 'total']];
    case 'conversionTienda': return [['Órdenes', entero(t.ordenes)], ['÷ Clics en anuncios', entero(t.clics)], ['= Conversión de la tienda', porc(t.conversionTienda), 'total']];
    case 'partMp': return [['Cobrado con Mercado Pago', dinero(t.cobradoMp)], ['÷ Facturación', dinero(t.ventas)], ['= Ventas por Mercado Pago', porc(t.partMp), 'total']];
    default: return null;
  }
}

// Ganancia y ROAS de equilibrio son una resta en escalones: se muestran como
// cascada (la facturación entera y cada costo "bajando" desde donde terminó el
// anterior). Pasos: [etiqueta, valor, 'inicio' | 'resta' | 'total', clase extra].
function cascadaDe(clave, t) {
  const costos = [
    ['Impuestos', t.impuestos, 'resta'], ['Costo de productos', t.costoProductos, 'resta'],
    ['Costos de envío', t.costoEnvios, 'resta'], ['Comisiones de pago', t.comisiones, 'resta'],
  ];
  if (clave === 'ganancia') {
    return { pasos: [['Facturación', t.ventas, 'inicio'], ...costos, ['Publicidad', t.inversion, 'resta', 'is-publicidad'],
      ['Costos fijos (prorrateados)', t.costosFijos, 'resta'], [t.ganancia < 0 ? 'Pérdida' : 'Ganancia', t.ganancia, 'total']] };
  }
  if (clave === 'roasEquilibrio') {
    const deja = t.ventas - t.impuestos - t.costoProductos - t.costoEnvios - t.comisiones;
    return {
      pasos: [['Facturación', t.ventas, 'inicio'], ...costos, ['Te deja antes de publicidad', deja, 'total']],
      nota: deja > 0
        ? <>ROAS de equilibrio = facturación ÷ lo que te deja antes de publicidad = <strong>{veces(t.roasEquilibrio)}</strong>. Si tus anuncios venden menos que eso por cada US$ 1, perdés plata.</>
        : <>Con estos costos no queda nada para pagar publicidad: cualquier anuncio te hace perder.</>,
    };
  }
  return null;
}

function Cascada({ pasos, ventas }) {
  let corriendo = 0;
  const filas = pasos.map(([label, valor, tipo, clase]) => {
    let de;
    let a;
    if (tipo === 'inicio') { de = 0; a = valor; corriendo = valor; }
    else if (tipo === 'resta') { de = corriendo - valor; a = corriendo; corriendo -= valor; }
    else { de = Math.min(0, valor); a = Math.max(0, valor); }
    return { label, valor, tipo, clase, de, a };
  });
  const min = Math.min(0, ...filas.map(f => f.de));
  const max = Math.max(0.01, ...filas.map(f => f.a));
  const pos = x => ((x - min) / (max - min)) * 100;
  return (
    <ol className="cascada" aria-label="Cómo se llega al número">
      {filas.map((f, i) => (
        <li key={f.label} className={`cascada-fila is-${f.tipo} ${f.clase || ''} ${f.tipo === 'total' && f.valor < 0 ? 'is-negativo' : ''}`}>
          <span className="cascada-label">{f.tipo === 'resta' ? '− ' : f.tipo === 'total' ? '= ' : ''}{f.label}</span>
          <span className="cascada-pista" aria-hidden="true">
            {min < 0 && <i className="cascada-cero" style={{ left: `${pos(0)}%` }} />}
            <span className="cascada-barra" style={{ left: `${pos(f.de)}%`, width: `${Math.max(0, pos(f.a) - pos(f.de))}%`, animationDelay: `${i * 70}ms` }} />
          </span>
          <strong className="cascada-valor">{dinero(f.tipo === 'resta' ? -f.valor : f.valor)}</strong>
          <small className="cascada-pct">{ventas > 0 ? porc(Math.abs(f.valor) / ventas) : '–'}</small>
        </li>
      ))}
    </ol>
  );
}

function DetalleMetrica({ clave, data, clienteId, onClose }) {
  const m = M[clave];
  const def = DETALLE[clave] || { fuentes: ['ordenes'] };
  const fuentes = def.fuentes.filter(f => FUENTES[f].conectada(data));
  const [fuente, setFuente] = useState(fuentes[0] || null);
  const [soloFiltro, setSoloFiltro] = useState(Boolean(def.filtro));
  const { desde, hasta } = data.rango;
  const t = data.totales.actual;
  const cascada = cascadaDe(clave, t);
  const lineas = cascada ? null : desglose(clave, t, data);
  const periodo = desde === hasta ? fechaLarga(desde) : `${fechaCorta(desde)} – ${fechaCorta(hasta)} ${hasta.slice(0, 4)}`;

  return (
    <div className="dash-detalle-metrica">
      <div className="dash-detalle-head">
        <div>
          <small>{periodo}</small>
          <h3>{m.label}</h3>
        </div>
        <strong className={clave === 'ganancia' && t[clave] < 0 ? 'is-negativo' : ''}>{m.fmt(t[clave])}</strong>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar"><Icon name="x" /></button>
      </div>
      <p className="dash-detalle-ayuda">{m.ayuda}</p>

      {cascada && (
        <div className="dash-detalle-cascada">
          <Cascada pasos={cascada.pasos} ventas={t.ventas} />
          {cascada.nota && <p className="cascada-nota">{cascada.nota}</p>}
        </div>
      )}
      {lineas && (
        <ul className="dash-detalle-cuenta">
          {lineas.map(([label, valor, tipo]) => (
            <li key={label} className={tipo === 'total' ? 'is-total' : ''}><span>{label}</span><strong>{valor}</strong></li>
          ))}
        </ul>
      )}

      {!fuentes.length ? <p className="dash-vacio">No hay movimientos: la fuente de este número no está conectada.</p> : (
        <>
          <div className="dash-detalle-barra">
            {fuentes.length > 1 && (
              <div className="chip-row" role="tablist" aria-label="Movimientos">
                {fuentes.map(f => (
                  <button key={f} type="button" role="tab" aria-selected={fuente === f} className={`chip ${fuente === f ? 'active' : ''}`}
                          onClick={() => setFuente(f)}><Icon name={FUENTES[f].icono} /> {FUENTES[f].label}</button>
                ))}
              </div>
            )}
            {def.filtro && fuente === def.fuentes[0] && (
              <div className="filtro-seg" role="radiogroup" aria-label="Qué movimientos ver">
                <button type="button" role="radio" aria-checked={!soloFiltro} className={soloFiltro ? '' : 'active'} onClick={() => setSoloFiltro(false)}>
                  {!soloFiltro && <Icon name="check" />} Todos
                </button>
                <button type="button" role="radio" aria-checked={soloFiltro} className={soloFiltro ? 'active' : ''} onClick={() => setSoloFiltro(true)}>
                  {soloFiltro && <Icon name="check" />} {def.filtroLabel}
                </button>
              </div>
            )}
          </div>
          <Movimientos key={fuente} fuente={fuente} clienteId={clienteId} desde={desde} hasta={hasta}
                       col={fuente === def.fuentes[0] ? def.col : null}
                       filtro={def.filtro && soloFiltro && fuente === def.fuentes[0] ? def.filtro : null} />
        </>
      )}
    </div>
  );
}

const ESTADO_ORDEN = {
  ok: ['Cuenta', 'success'], parcial: ['Reemb. parcial', 'warning', 'Cuenta, con parte reembolsada'],
  reembolsada: ['Reembolsada', 'danger', 'Reembolsada entera: no cuenta'], cancelada: ['Cancelada', 'neutral', 'Cancelada: no cuenta'],
};
const ESTADO_MP = {
  approved: ['Aprobado', 'success'], pending: ['Pendiente', 'warning'], in_process: ['En proceso', 'warning'], authorized: ['Autorizado', 'info'],
  rejected: ['Rechazado', 'danger'], cancelled: ['Cancelado', 'neutral'], refunded: ['Devuelto', 'danger'], charged_back: ['Contracargo', 'danger'], in_mediation: ['En mediación', 'warning'],
};
const monedaLocal = (n, moneda) => (moneda && moneda !== 'USD' ? `${moneda} ${Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 })}` : null);

function Movimientos({ fuente, clienteId, desde, hasta, col, filtro }) {
  const { data, error, loading, reload } = useApi(`/clientes/${clienteId}/dashboard/detalle?fuente=${fuente}&desde=${desde}&hasta=${hasta}`);
  const [buscar, setBuscar] = useState('');
  const filas = useMemo(() => {
    let lista = data?.movimientos || [];
    if (filtro) lista = lista.filter(filtro);
    const q = buscar.trim().toLowerCase();
    if (q) lista = lista.filter(f => [f.nombre, f.productos, f.campania, f.descripcion, f.medioPago, f.id].some(x => x && String(x).toLowerCase().includes(q)));
    return lista;
  }, [data, filtro, buscar]);

  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} />;
  if (loading && !data) return <div className="dash-cascada-cargando">{[1, 2, 3, 4, 5].map(i => <span key={i} className="skeleton" />)}</div>;
  const suma = k => filas.reduce((a, f) => a + (Number(f[k]) || 0), 0);
  const cls = k => `col-num ${col === k ? 'is-resaltada' : ''}`;
  // Columnas opcionales: solo si es la resaltada o si alguna fila tiene un valor.
  const ver = k => col === k || filas.some(f => Number(f[k]));

  return (
    <>
      <div className="dash-detalle-resumen">
        <span>
          {entero(filas.length)} {filas.length === 1 ? 'movimiento' : 'movimientos'}
          {fuente === 'ordenes' && filas.length > 0 && ` · ${entero(filas.filter(o => o.cuenta).length)} cuentan como orden`}
          {data.total > data.movimientos.length && ` · se muestran los ${entero(data.movimientos.length)} más nuevos de ${entero(data.total)}`}
        </span>
        <input type="search" placeholder="Buscar…" value={buscar} onChange={e => setBuscar(e.target.value)} aria-label="Buscar movimientos" />
      </div>
      {!filas.length ? <p className="dash-vacio">Sin movimientos en el período.</p> : (
        <div className="dash-detalle-tabla">
          <table className="dash-tabla">
            {fuente === 'ordenes' && (
              <>
                <thead><tr>
                  <th className="dash-detalle-flex">Orden</th><th>Fecha</th><th>Estado</th><th className={cls('unidades')}>Unid.</th>
                  {ver('reembolsado') && <th className={cls('reembolsado')}>Reembolso</th>}
                  {ver('descuentos') && <th className={cls('descuentos')}>Desc.</th>}
                  <th className={cls('ventas')}>Facturado</th><th className={cls('costo')}>Costo</th>
                </tr></thead>
                <tbody>
                  {filas.map(o => (
                    <tr key={o.id} className={o.cuenta ? '' : 'is-apagada'}>
                      <td className="dash-detalle-flex">
                        <div className="dash-detalle-titulo"><strong>{o.nombre}</strong>{o.canal === 'whatsapp' && <span className="badge badge-sm badge-success">WhatsApp</span>}</div>
                        {o.productos && <small className="dash-detalle-sub" title={o.productos}>{o.productos}</small>}
                      </td>
                      <td className="dash-detalle-fecha">{fechaCorta(o.fecha)}<small>{o.hora}</small></td>
                      <td><span className={`badge badge-sm badge-${ESTADO_ORDEN[o.estado][1]}`} title={ESTADO_ORDEN[o.estado][2]}>{ESTADO_ORDEN[o.estado][0]}</span></td>
                      <td className={cls('unidades')}>{entero(o.unidades)}</td>
                      {ver('reembolsado') && <td className={cls('reembolsado')}>{o.reembolsado ? dinero(-o.reembolsado) : '–'}</td>}
                      {ver('descuentos') && <td className={cls('descuentos')}>{o.descuentos ? dinero(o.descuentos) : '–'}</td>}
                      <td className={cls('ventas')} title={monedaLocal(o.totalLocal, o.moneda) || undefined}>
                        <strong>{dinero(o.ventas)}</strong>{Math.abs(o.total - o.ventas) >= 0.01 && <small>de {dinero(o.total)}</small>}
                      </td>
                      <td className={cls('costo')} title={o.sinCosto ? 'Tiene productos sin costo cargado' : undefined}>{o.estado === 'cancelada' ? '–' : `${dinero(o.costo)}${o.sinCosto ? '*' : ''}`}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr>
                  <td colSpan={3}>Total</td><td className={cls('unidades')}>{entero(suma('unidades'))}</td>
                  {ver('reembolsado') && <td className={cls('reembolsado')}>{dinero(-suma('reembolsado'))}</td>}
                  {ver('descuentos') && <td className={cls('descuentos')}>{dinero(suma('descuentos'))}</td>}
                  <td className={cls('ventas')}>{dinero(suma('ventas'))}</td><td className={cls('costo')}>{dinero(filas.filter(o => o.estado !== 'cancelada').reduce((a, o) => a + o.costo, 0))}</td>
                </tr></tfoot>
              </>
            )}
            {fuente === 'meta' && (
              <>
                <thead><tr>
                  <th>Día</th><th className="dash-detalle-flex">Campaña</th><th className={cls('gasto')}>Inversión</th>
                  {ver('impresiones') && <th className={cls('impresiones')}>Impr.</th>}
                  {ver('clics') && <th className={cls('clics')}>Clics</th>}
                  {ver('compras') && <th className={cls('compras')}>Compras</th>}
                  {ver('valorCompras') && <th className={cls('valorCompras')}>Valor compras</th>}
                  {ver('conversaciones') && <th className={cls('conversaciones')}>Conv.</th>}
                </tr></thead>
                <tbody>
                  {filas.map(c => (
                    <tr key={`${c.fecha}-${c.campaniaId}`}>
                      <td className="dash-detalle-fecha">{fechaCorta(c.fecha)}</td>
                      <td className="dash-detalle-flex"><span className="dash-detalle-sub is-texto" title={c.campania}>{c.campania}</span></td>
                      <td className={cls('gasto')} title={monedaLocal(c.gastoLocal, c.moneda) || undefined}><strong>{dinero(c.gasto)}</strong></td>
                      {ver('impresiones') && <td className={cls('impresiones')}>{entero(c.impresiones)}</td>}
                      {ver('clics') && <td className={cls('clics')}>{entero(c.clics)}</td>}
                      {ver('compras') && <td className={cls('compras')}>{entero(c.compras)}</td>}
                      {ver('valorCompras') && <td className={cls('valorCompras')}>{dinero(c.valorCompras)}</td>}
                      {ver('conversaciones') && <td className={cls('conversaciones')}>{entero(c.conversaciones)}</td>}
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr>
                  <td colSpan={2}>Total</td><td className={cls('gasto')}>{dinero(suma('gasto'))}</td>
                  {ver('impresiones') && <td className={cls('impresiones')}>{entero(suma('impresiones'))}</td>}
                  {ver('clics') && <td className={cls('clics')}>{entero(suma('clics'))}</td>}
                  {ver('compras') && <td className={cls('compras')}>{entero(suma('compras'))}</td>}
                  {ver('valorCompras') && <td className={cls('valorCompras')}>{dinero(suma('valorCompras'))}</td>}
                  {ver('conversaciones') && <td className={cls('conversaciones')}>{entero(suma('conversaciones'))}</td>}
                </tr></tfoot>
              </>
            )}
            {fuente === 'mp' && (
              <>
                <thead><tr>
                  <th className="dash-detalle-flex">Pago</th><th>Fecha</th><th>Estado</th><th className={cls('monto')}>Monto</th>
                  {ver('reembolsado') && <th className={cls('reembolsado')}>Devuelto</th>}
                  <th className={cls('costo')}>Comisión MP</th><th className={cls('neto')}>Te llegó</th>
                </tr></thead>
                <tbody>
                  {filas.map(p => {
                    const [estado, tono] = ESTADO_MP[p.estado] || [p.estado, 'neutral'];
                    const sub = [p.descripcion, NOMBRE_MEDIO[p.tipoMedio] || p.tipoMedio, p.cuotas > 1 ? `${p.cuotas} cuotas` : null].filter(Boolean).join(' · ');
                    return (
                      <tr key={p.id} className={p.estado === 'approved' ? '' : 'is-apagada'}>
                        <td className="dash-detalle-flex">
                          <div className="dash-detalle-titulo"><strong>#{p.id}</strong></div>
                          {sub && <small className="dash-detalle-sub" title={sub}>{sub}</small>}
                        </td>
                        <td className="dash-detalle-fecha">{fechaCorta(p.fecha)}<small>{p.hora}</small></td>
                        <td><span className={`badge badge-sm badge-${tono}`}>{estado}</span></td>
                        <td className={cls('monto')} title={monedaLocal(p.montoLocal, p.moneda) || undefined}>{dinero(p.monto)}</td>
                        {ver('reembolsado') && <td className={cls('reembolsado')}>{p.reembolsado ? dinero(-p.reembolsado) : '–'}</td>}
                        <td className={cls('costo')}>{dinero(p.costo)}</td>
                        <td className={cls('neto')}><strong>{dinero(p.neto)}</strong></td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot><tr>
                  <td colSpan={3}>Total</td><td className={cls('monto')}>{dinero(suma('monto'))}</td>
                  {ver('reembolsado') && <td className={cls('reembolsado')}>{dinero(-suma('reembolsado'))}</td>}
                  <td className={cls('costo')}>{dinero(suma('costo'))}</td><td className={cls('neto')}>{dinero(suma('neto'))}</td>
                </tr></tfoot>
              </>
            )}
          </table>
        </div>
      )}
    </>
  );
}

// ── Cabecera ────────────────────────────────────────────────────────────────
// Compacta: el sello 竜, el saludo, lo que pasó hoy y el estado en vivo (los
// pendientes ya están en la campanita y en Tu asistente); abajo, el período y las fuentes de datos (los controles de toda
// la pantalla). Fondo de laca con brasas tenues (Brasas.jsx).

function Cabecera({ cliente, resumen, base, cabeceraRef, children }) {
  useAhora(60000); // "escribió hace X min" no queda viejo
  return (
    <section className="cabecera" aria-label="Resumen de hoy" ref={cabeceraRef}>
      {/* El fondo recorta las brasas; la cabecera no, para que el panel de fechas pueda salir. */}
      <div className="cabecera-fondo" aria-hidden="true"><Brasas className="cabecera-brasas" /></div>
      <div className="cabecera-fila">
        <span className="cabecera-sello" lang="ja" aria-hidden="true">竜</span>
        <div className="cabecera-saludo">
          {/* Un solo título: el saludo liviano y el nombre del negocio en oro. */}
          <h1>
            <span className="cabecera-saludo-hola">{saludo()},</span>{' '}
            {cliente ? <span className="cabecera-nombre">{cliente.razonSocial}</span> : <span className="skeleton skeleton-claro" style={{ width: 240 }} />}
          </h1>
          <p className="cabecera-hoy"><FraseHoy cliente={cliente} data={resumen} /></p>
        </div>
        <div className="cabecera-derecha">
          <EnVivo cliente={cliente} data={resumen} base={base} />
        </div>
      </div>
      <div className="cabecera-control">{children}</div>
    </section>
  );
}

// ── Período ─────────────────────────────────────────────────────────────────
// Los períodos de siempre a la vista y, al lado, el chip de fechas: muestra el
// rango que se está viendo y contra cuál se compara (todas las variaciones son
// contra ese). Tocarlo abre ayer, 90 días y fechas a mano.

const PERIODOS = [['hoy', 'Hoy'], ['7', '7 días'], ['30', '30 días'], ['mes', 'Este mes'], ['mesPasado', 'Mes pasado']];

// El período elegido en palabras, para las frases ("Lo que atendió … en los últimos 7 días").
function textoPeriodo(preset, desde, hasta) {
  switch (preset) {
    case 'hoy': return 'hoy';
    case 'ayer': return 'ayer';
    case '7': return 'en los últimos 7 días';
    case '30': return 'en los últimos 30 días';
    case '90': return 'en los últimos 90 días';
    case 'mes': return 'en lo que va del mes';
    case 'mesPasado': return 'el mes pasado';
    default: return rangoTexto({ desde, hasta });
  }
}

// "18 – 24 nov" si es el mismo mes; "25 nov – 1 dic" si cruza.
function rangoCorto(desde, hasta) {
  if (desde === hasta) return fechaLarga(desde);
  if (desde.slice(0, 7) === hasta.slice(0, 7)) return `${Number(desde.slice(8))} – ${fechaCorta(hasta)}`;
  return `${fechaCorta(desde)} – ${fechaCorta(hasta)}`;
}
function rangoPrevio(desde, hasta) {
  const n = Math.round((new Date(`${hasta}T00:00:00Z`) - new Date(`${desde}T00:00:00Z`)) / 86400000) + 1;
  return rangoCorto(sumarDias(desde, -n), sumarDias(desde, -1));
}
const nombrePreset = preset => (PERIODOS.find(([c]) => c === preset)?.[1] || (preset === 'ayer' ? 'Ayer' : preset === '90' ? '90 días' : 'Fechas elegidas'));

function Periodo({ desde, hasta, preset, onPreset, onFechas }) {
  const [abierto, setAbierto] = useState(false);
  const [d, setD] = useState(desde);
  const [h, setH] = useState(hasta);
  const ref = useRef(null);
  useEffect(() => { setD(desde); setH(hasta); }, [desde, hasta]);
  useEffect(() => {
    if (!abierto) return undefined;
    const cerrar = (e) => { if (!ref.current?.contains(e.target)) setAbierto(false); };
    const tecla = (e) => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('mousedown', cerrar);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', cerrar); document.removeEventListener('keydown', tecla); };
  }, [abierto]);
  const otro = !PERIODOS.some(([c]) => c === preset);

  return (
    <div className="periodo" ref={ref}>
      <div className="periodo-opciones" role="radiogroup" aria-label="Período">
        {PERIODOS.map(([clave, label]) => (
          <button key={clave} type="button" role="radio" aria-checked={preset === clave} className={preset === clave ? 'active' : ''}
                  onClick={() => { onPreset(clave); setAbierto(false); }}>{label}</button>
        ))}
      </div>
      <button type="button" className={`periodo-chip ${otro ? 'is-otro' : ''}`} aria-expanded={abierto} onClick={() => setAbierto(a => !a)}
              title="Elegir otras fechas. Cada número se compara con el período anterior de la misma duración.">
        {/* Mismo formato que la píldora fija: ícono en oro, arriba chiquito contra qué
            se compara (en el celular, el nombre del período) y el rango en Sora. */}
        <span className="periodo-chip-icono"><Icon name="calendar" /></span>
        <span className="periodo-chip-texto">
          <small>
            <span className="periodo-chip-nombre">{nombrePreset(preset)}</span>
            <span className="periodo-chip-vs">vs {rangoPrevio(desde, hasta)}</span>
          </small>
          <strong className="periodo-chip-rango">{rangoCorto(desde, hasta)}</strong>
        </span>
        <span className="periodo-chip-flecha"><Icon name="chevronDown" /></span>
      </button>
      {abierto && (
        <div className="dash-fechas-panel periodo-panel">
          {/* En la compu van solo Ayer y 90 días (los de siempre, .es-rapido, ya están
              en las píldoras). En el celular, para no ocupar media pantalla, solo los dos
              más usados (.es-celu); cualquier otro período se elige en el calendario. */}
          <div className="dash-presets">
            {[...PERIODOS.map(([c, l]) => [c, l, true]), ['ayer', 'Ayer'], ['90', 'Últimos 90 días']].map(([clave, label, rapido]) => (
              <button key={clave} type="button" className={`${preset === clave ? 'active' : ''} ${rapido ? 'es-rapido' : ''} ${clave === '7' || clave === '30' ? 'es-celu' : ''}`}
                      onClick={() => { onPreset(clave); setAbierto(false); }}>{label}</button>
            ))}
          </div>
          <CalendarioRango desde={d} hasta={h} max={hoyIso()} onCambiar={(nd, nh) => { setD(nd); setH(nh); }} />
          <div className="periodo-elegido">
            <span className={h ? '' : 'is-falta'}>
              <b>{d ? fechaLarga(d) : '—'}</b> <Icon name="arrowRight" /> {h ? <b>{fechaLarga(h)}</b> : 'elegí el último día'}
            </span>
            <button type="button" className="btn btn-primary" disabled={!d || !h} onClick={() => { onFechas(d, h); setAbierto(false); }}>Ver estas fechas</button>
          </div>
        </div>
      )}
    </div>
  );
}

// Al bajar, el período queda a la vista en una píldora fija (tocarla vuelve arriba).
function PeriodoFijo({ cabeceraRef, preset, desde, hasta }) {
  const [ver, setVer] = useState(false);
  useEffect(() => {
    const el = cabeceraRef.current;
    if (!el) return undefined;
    const io = new IntersectionObserver(([e]) => setVer(!e.isIntersecting), { rootMargin: '-64px 0px 0px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [cabeceraRef]);
  return (
    <button type="button" className={`periodo-fijo ${ver ? 'is-visible' : ''}`} tabIndex={ver ? 0 : -1} aria-hidden={!ver}
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} title="Volver arriba para cambiar el período">
      <span className="periodo-fijo-icono"><Icon name="calendar" /></span>
      <span className="periodo-fijo-texto">
        <small>{nombrePreset(preset) === 'Fechas elegidas' ? 'Viendo' : nombrePreset(preset)}</small>
        <strong>{rangoCorto(desde, hasta)}</strong>
      </span>
      <span className="periodo-fijo-subir"><Icon name="arrowUp" /></span>
    </button>
  );
}

// ── Fuentes de datos ────────────────────────────────────────────────────────
// Cada fuente con su estado (punto verde, bermellón si falla, apagado si no está
// conectada): tocarla abre su configuración. Sin nada conectado no se muestran
// (la invitación a conectar está en Rentabilidad).

function Fuentes({ data, clienteId, sincronizando, onActualizar, onModal }) {
  useAhora(30000);
  if (!data) return <div className="fuentes"><span className="skeleton" style={{ width: 260 }} /></div>;
  const { shopify: s, meta: m, mercadoPago: p } = data;
  if (!s && !m && !p) return null;
  const estado = (conexion, error, trayendo, ultima) => (!conexion ? 'Conectar' : trayendo ? 'trayendo…' : error ? 'con error' : hace(ultima) || 'pendiente');
  const clase = (conexion, error) => `fuente ${!conexion ? 'is-off' : error ? 'is-error' : 'is-on'}`;

  return (
    <div className="fuentes">
      {s ? (
        <Link to="/integraciones" className={clase(s, s.ultimoError)}
              title={s.ultimoError || `${s.nombreTienda || s.shopDomain || 'Tienda'} · ${entero(s.ordenes)} órdenes guardadas`}>
          <i /> Shopify <small>{estado(s, s.ultimoError, data.sincronizando.shopify, s.ultimaSync)}</small>
        </Link>
      ) : (
        <Link to="/integraciones" className={clase(null)}><i /> Shopify <small>Conectar</small></Link>
      )}
      <button type="button" className={clase(m, m?.estado === 'error')} onClick={() => onModal('meta')} title={m?.ultimoError || m?.nombreCuenta || 'Conectar Meta Ads'}>
        <i /> Meta Ads <small>{estado(m, m?.estado === 'error', data.sincronizando.meta, m?.ultimaSync)}</small>
      </button>
      <button type="button" className={clase(p, p?.estado === 'error')} onClick={() => onModal('mp')} title={p?.ultimoError || p?.nickname || 'Conectar Mercado Pago'}>
        <i /> Mercado Pago <small>{estado(p, p?.estado === 'error', data.sincronizando.mercadoPago, p?.ultimaSync)}</small>
      </button>
      <button type="button" className={`fuente-accion fuente-actualizar ${sincronizando ? 'is-girando' : ''}`} onClick={onActualizar} disabled={sincronizando}
              title="Traer lo último de Shopify, Meta y Mercado Pago">
        <Icon name="refresh" /> <span className="fuente-accion-texto">{sincronizando ? 'Actualizando…' : 'Actualizar'}</span>
      </button>
    </div>
  );
}

// Encabezado de Rentabilidad: la cotización, los costos y cómo se calcula (todo es de la plata).
function ControlesPlata({ data, onModal }) {
  const c = data?.cotizacion || {};
  return (
    <div className="controles-plata">
      {c.moneda && c.valor && (
        <span className="fuente is-cotizacion" title={c.fija ? 'Cotización fija (la cargaste en Costos)' : 'Cotización del día: cada día se convierte con la suya'}>
          US$ 1 = {cotizacionTexto(c.valor)} {c.moneda}
        </span>
      )}
      <button type="button" className="fuente-accion" onClick={() => onModal('costos')} title="Lo que Shopify no sabe: envíos, comisiones, costos fijos">
        <Icon name="sliders" /> Costos
      </button>
      <button type="button" className="fuente-accion" onClick={() => onModal('ayuda')} title="Cómo se calcula cada número y de dónde sale">
        <Icon name="info" /> Cómo se calcula
      </button>
    </div>
  );
}

function AyudaNumeros({ onClose }) {
  return (
    <div className="ayuda-numeros">
      <div className="ayuda-numeros-head">
        <h3>¿De dónde salen estos números?</h3>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar"><Icon name="x" /></button>
      </div>
      <p><strong>Ventas y productos</strong> salen de tu tienda de Shopify (las órdenes de todos los canales: web, WhatsApp, punto de venta…). <strong>La inversión en publicidad</strong> sale de tu cuenta publicitaria de Meta y <strong>las comisiones reales</strong>, de tu cuenta de Mercado Pago. Todo se actualiza solo.</p>
      <p><strong>Todo está en dólares.</strong> Lo que se vende en otra moneda se pasa con la cotización de cada día (o con una cotización fija, si la cargás en Costos).</p>
      <p>Para que la <strong>ganancia</strong> sea real, cargá el costo de cada producto en Shopify (campo “Costo por artículo”), conectá Mercado Pago y completá en <strong>Costos</strong> lo que falta: lo que te cuesta cada envío y tus gastos fijos del mes.</p>
      <p><strong>Tu asistente</strong> se mide en el mismo período: conversaciones, respuestas y ventas del bot de esos días.</p>
      <p>Cada número se compara con el período anterior de la misma duración: en verde lo que mejoró, en bermellón lo que empeoró.</p>
    </div>
  );
}

function useAhora(cadaMs) {
  const [, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set(x => x + 1), cadaMs); return () => clearInterval(t); }, [cadaMs]);
}

// Avisos del período para la barra de arriba (components/Avisos.jsx). Los de las
// conexiones también llegan por GET .../avisos; con el mismo id gana este.
function avisosDe(data) {
  if (!data) return [];
  const lista = [];
  if (data.shopify?.ultimoError) {
    lista.push({ id: 'shopifySync', tipo: 'error', icono: 'shoppingBag', titulo: 'Shopify no nos deja traer las órdenes', texto: data.shopify.ultimoError,
      accion: { tipo: 'link', texto: 'Ir a Integraciones', ruta: 'integraciones' } });
  }
  if (data.meta?.estado === 'error') {
    lista.push({ id: 'meta', tipo: 'error', icono: 'megaphone', titulo: 'Meta Ads se desconectó', texto: data.meta.ultimoError || 'No pudimos traer el gasto en anuncios.',
      accion: { tipo: 'boton', texto: 'Reconectar', modal: 'meta' } });
  }
  if (data.mercadoPago?.estado === 'error') {
    lista.push({ id: 'mp', tipo: 'error', icono: 'wallet', titulo: 'Mercado Pago se desconectó', texto: data.mercadoPago.ultimoError || 'No pudimos traer los pagos.',
      accion: { tipo: 'boton', texto: 'Reconectar', modal: 'mp' } });
  }
  if (data.avisos.includes('metaVence')) {
    lista.push({ id: 'metaVence', tipo: 'aviso', icono: 'clock', titulo: 'El acceso a Meta Ads vence pronto', texto: 'Volvé a conectar con Facebook para que no se corte.',
      accion: { tipo: 'boton', texto: 'Reconectar', modal: 'meta' } });
  }
  if (data.avisos.includes('sinCotizacion')) {
    lista.push({ id: 'sinCotizacion', tipo: 'aviso', icono: 'trendingUp', titulo: 'Falta la cotización del dólar',
      texto: `No la conseguimos para ${data.cotizacion.sinCotizacion.join(', ')}: esos montos no están convertidos.`, accion: { tipo: 'boton', texto: 'Cargar cotización', modal: 'costos' } });
  }
  if (data.avisos.includes('sinCosto')) {
    lista.push({ id: 'sinCosto', tipo: 'aviso', icono: 'package', titulo: 'Hay productos vendidos sin costo',
      texto: 'La ganancia está inflada. Cargá el “Costo por artículo” en Shopify o un % de costo por defecto.', accion: { tipo: 'boton', texto: 'Cargar costos', modal: 'costos' } });
  }
  if (data.avisos.includes('historiaCorta')) {
    lista.push({ id: 'historiaCorta', tipo: 'info', icono: 'calendar', titulo: `Tenemos órdenes desde el ${fechaLarga(data.shopify.primeraFecha)}`,
      texto: 'Shopify solo deja ver los últimos 60 días si la app no tiene el permiso read_all_orders. Lo anterior sale en cero.' });
  }
  return lista;
}

// ── Tarjetas ────────────────────────────────────────────────────────────────

// Con `onDetalle` la "i" es un botón que abre los movimientos de la métrica.
// El texto va en el tooltip global (components/Tooltips.jsx, data-ayuda): flota
// sobre la página y no lo corta el borde de la tarjeta.
function Ayuda({ texto, label, onDetalle, disabled }) {
  if (onDetalle) {
    return (
      <button type="button" className="dash-info" disabled={disabled} onClick={onDetalle} aria-label={`Ver el detalle de ${label}`}
              data-ayuda={texto} data-ayuda-pie="Tocá para ver todos los movimientos.">
        <Icon name="info" />
      </button>
    );
  }
  return <span className="dash-info" tabIndex={0} aria-label={texto} data-ayuda={texto}><Icon name="info" /></span>;
}

// Cuenta de un valor al otro cuando llegan datos nuevos (o se cambia el rango).
function useContar(valor) {
  const [mostrado, setMostrado] = useState(valor ?? 0);
  const desde = useRef(0);
  useEffect(() => {
    if (valor == null) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setMostrado(valor); desde.current = valor; return undefined; }
    const inicio = performance.now();
    const origen = desde.current;
    let frame;
    const paso = (t) => {
      const p = Math.min(1, (t - inicio) / 800);
      setMostrado(origen + (valor - origen) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) frame = requestAnimationFrame(paso);
      else desde.current = valor;
    };
    frame = requestAnimationFrame(paso);
    return () => { cancelAnimationFrame(frame); desde.current = valor; };
  }, [valor]);
  return mostrado;
}

// ── Pulso ───────────────────────────────────────────────────────────────────
// La fila de números para el paneo rápido: con tienda, la plata (ganancia primero,
// en oro) más lo que vendió y atendió el asistente; sin tienda, el asistente.

const BOT_SUBE = { bueno: 'sube' };

// Qué tarjetas mostró el pulso la última vez (por Cliente, en este navegador):
// mientras carga se arma igual, así no aparece "Ticket promedio" y después ROAS.
const clavePulso = clienteId => `portal.pulso.${clienteId}`;
function formaGuardada(clienteId) {
  try { return JSON.parse(localStorage.getItem(clavePulso(clienteId))) || {}; } catch { return {}; }
}

function Pulso({ data, resumen, periodo, onDetalle }) {
  const clienteId = useClienteId();
  const navigate = useNavigate();
  const t = data?.totales.actual;
  const pv = data?.totales.previo;
  const guardada = data ? null : formaGuardada(clienteId);
  const conTienda = data ? Boolean(data.shopify) : guardada.tienda ?? true;
  const conAds = data ? Boolean(data.meta) && (t?.inversion ?? 0) > 0 : Boolean(guardada.ads);
  useEffect(() => {
    if (!data) return;
    try { localStorage.setItem(clavePulso(clienteId), JSON.stringify({ tienda: conTienda, ads: conAds })); } catch { /* modo privado */ }
  }, [data, clienteId, conTienda, conAds]);
  const serie = clave => data?.serie.map(s => s[clave] ?? 0);
  const { sinHistoria } = periodoResumen(resumen, periodo);
  const k = resumen?.kpis;
  const dineroBot = resumen?.moneda && resumen.moneda !== 'USD' ? plata : dinero;
  const bot = (clave, col, extra = {}) => ({
    valor: k?.[clave].valor, previo: sinHistoria ? undefined : k?.[clave].previo, m: BOT_SUBE, fmt: entero,
    serie: sinHistoria ? null : resumen?.serie.map(s => s[col]), cargando: !resumen, ...extra,
  });

  let tiles;
  if (conTienda) {
    const rentable = conAds && t?.roasEquilibrio != null && t.roas >= t.roasEquilibrio;
    tiles = [
      { id: 'ganancia', label: 'Ganancia', valor: t?.ganancia, previo: pv?.ganancia, m: M.ganancia, fmt: dinero, serie: serie('ganancia'), destacado: true, detalle: 'ganancia',
        contexto: t && t.ventas > 0 ? `${porc(t.margen)} de margen` : null },
      { id: 'ventas', label: 'Facturación', valor: t?.ventas, previo: pv?.ventas, m: M.ventas, fmt: dinero, serie: serie('ventas'), detalle: 'ventas' },
      conAds
        ? { id: 'roas', label: 'ROAS', valor: t?.roas, previo: pv?.roas, m: M.roas, fmt: veces, serie: serie('roas'), detalle: 'roas', mal: t?.roasEquilibrio != null && !rentable,
            contexto: t?.roasEquilibrio == null ? null : rentable ? 'deja plata' : 'por debajo del equilibrio' }
        : { id: 'ticket', label: 'Ticket promedio', valor: t?.ticket, previo: pv?.ticket, m: M.ticket, fmt: dinero, serie: serie('ticket'), detalle: 'ticket' },
      { id: 'bot', label: 'Vendió el bot', tono: 'venta', valor: t?.ventasWhatsapp, previo: pv?.ventasWhatsapp, m: M.ventasWhatsapp, fmt: dinero, serie: serie('ventasWhatsapp'), detalle: 'ventasWhatsapp',
        contexto: t?.ordenesWhatsapp ? `${entero(t.ordenesWhatsapp)} ${t.ordenesWhatsapp === 1 ? 'venta' : 'ventas'}` : null },
    ].map(x => ({ ...x, cargando: !data }));
    // Lo que el bot dejó armado y no se cobró: sale del resumen del asistente y lleva a Ventas del Bot.
    const sp = resumen?.sinPagar;
    tiles.push({
      id: 'sinPagar', label: 'Casi vendió el bot', tono: 'casi', valor: sp?.monto, previo: sinHistoria || sp?.previo == null ? undefined : sp.previo,
      m: { bueno: null }, fmt: dineroBot, cargando: !resumen,
      contexto: sp?.cantidad ? `${entero(sp.cantidad)} ${sp.cantidad === 1 ? 'link' : 'links'}` : null,
      ayuda: 'Carritos que el bot armó y mandó en el período y todavía no se pagaron (sin comprar o comprados sin pagar). Es plata para recuperar con un mensaje.',
      ir: () => navigate('/ventas-bot?estado=enviado'), pie: 'Tocá para verlos en Ventas del Bot.',
    });
  } else {
    tiles = [
      { id: 'chats', label: 'Conversaciones', destacado: true, ...bot('chats', 'chats') },
      { id: 'respuestas', label: 'Respuestas del bot', ...bot('respuestasBot', 'respuestas') },
      { id: 'nuevos', label: 'Contactos nuevos', ...bot('nuevos', 'nuevos') },
      { id: 'consultas', label: 'Productos consultados', ...bot('consultas', 'consultas') },
      resumen?.conVentas
        ? { id: 'vendido', label: 'Vendió el bot', tono: 'venta', ...bot('vendido', 'vendido', { fmt: dineroBot }) }
        : { id: 'ventas', label: 'Ventas del bot', ...bot('ventas', 'ventas') },
    ];
  }

  return (
    <div className="pulso">
      {tiles.map(x => <Tile key={x.id} {...x} onDetalle={x.ir || (x.detalle && data ? () => onDetalle(x.detalle) : null)} />)}
    </div>
  );
}

// Etiqueta corta, el número con la variación al lado y una franja de tendencia.
// Si abre el detalle, toda la tarjeta es el botón (y ahí sí hay hover). El valor
// del período anterior y la explicación van en el tooltip.
function Tile({ label, valor, previo, m, fmt, serie, contexto, destacado, cargando, onDetalle, mal, detalle, ayuda: ayudaPropia, pie, tono }) {
  const mostrado = useContar(valor);
  const v = !cargando && m && previo !== undefined ? variacion(m, valor, previo) : null;
  const negativo = valor != null && valor < 0;
  const ayuda = [ayudaPropia || (detalle && M[detalle]?.ayuda), previo != null && !cargando ? `Período anterior: ${fmt(previo)}` : null].filter(Boolean).join('\n\n');
  const Raiz = onDetalle ? 'button' : 'div';
  return (
    <Raiz type={onDetalle ? 'button' : undefined} onClick={onDetalle || undefined}
          className={`kpi pulso-tile ${onDetalle ? 'is-click' : ''} ${destacado ? 'kpi-destacado' : ''} ${negativo || mal ? 'is-mal' : ''} ${tono ? `pulso-bot is-${tono}` : ''}`}
          data-ayuda={ayuda || undefined} data-ayuda-pie={onDetalle ? pie || 'Tocá para ver de dónde sale.' : undefined}
          aria-label={onDetalle ? `${label}: ${cargando || valor == null ? 'cargando' : fmt(valor)}. Ver el detalle` : undefined}>
      {/* Las tarjetas del bot llevan su ícono grande de fondo (como el anillo de Ganancia). */}
      {tono && <Icon name={tono === 'casi' ? 'shoppingCart' : 'bot'} className="pulso-marca" />}
      <span className="pulso-label">{label}{onDetalle && <span className="pulso-ver" aria-hidden="true"><span className="pulso-ver-texto">{pie ? 'Ver' : 'Ver detalle'}</span> <Icon name="arrowRight" /></span>}</span>
      {/* La variación siempre en su línea, con el contexto al lado: bases parejas. */}
      <strong className="kpi-valor">{cargando ? <span className="skeleton skeleton-num" /> : valor == null ? '–' : fmt(mostrado)}</strong>
      <span className="pulso-sub">
        {v && (
        <span className={`pulso-delta is-${v.tono}`}>
          {v.tono !== 'igual' && <Icon name="trendingUp" className={v.texto.startsWith('−') ? 'is-abajo' : ''} />}
          {v.tono === 'igual' ? 'sin cambio' : v.texto}
        </span>
      )}
        {contexto && <span className="pulso-contexto">{contexto}</span>}
      </span>
      {serie && serie.length > 1 ? <Sparkline valores={serie} honesta /> : <span className="sparkline sparkline-vacia" />}
    </Raiz>
  );
}

// ── Detalle por fuente ──────────────────────────────────────────────────────

// Una tarjeta por fuente (Tienda, Meta Ads, Mercado Pago) con sus 3 números clave
// y "Ver todo". Sin conectar, invita a conectarla.
function FuenteResumen({ p, data, clienteId, onVer, onConectar }) {
  const conexion = !data ? undefined : p.id === 'tienda' ? data.shopify : p.id === 'meta' ? data.meta : data.mercadoPago;
  const sinConectar = conexion === null;
  return (
    <section className={`card fuente-card ${sinConectar ? 'is-off' : ''}`} aria-labelledby={`fuente-${p.id}`}>
      <div className="fuente-head">
        <span className="fuente-icono" aria-hidden="true"><Icon name={p.icono} /></span>
        <h3 id={`fuente-${p.id}`}>{p.titulo}</h3>
        {!sinConectar && (
          <button type="button" className="fuente-ver" onClick={onVer} disabled={!data}>
            Ver todo <Icon name="arrowRight" />
          </button>
        )}
      </div>
      {sinConectar ? (
        <div className="fuente-off">
          <p>{p.id === 'tienda' ? 'Conectá tu tienda para ver ventas, productos y canales.'
            : p.id === 'meta' ? 'Conectá tus anuncios para ver CTR, costos y campañas.'
            : 'Conectá tu cuenta para ver lo que te cobra cada medio de pago.'}</p>
          {p.id === 'tienda'
            ? <Link className="btn btn-outline btn-sm" to="/integraciones">Conectar Shopify</Link>
            : <button type="button" className="btn btn-outline btn-sm" onClick={onConectar}>Conectar {p.titulo}</button>}
        </div>
      ) : (
        <dl className="fuente-numeros">
          {p.clave.map(c => {
            const m = M[c];
            const valor = data?.totales.actual[c];
            const previo = data?.totales.previo[c];
            const v = data ? variacion(m, valor, previo) : null;
            return (
              <div key={c} data-ayuda={m.ayuda}>
                <dt>{m.label}</dt>
                <dd>
                  {data ? <strong>{m.fmt(valor)}</strong> : <span className="skeleton skeleton-num" />}
                  {v && v.tono !== 'igual' && <span className={`dash-delta is-${v.tono}`}>{v.texto}</span>}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
    </section>
  );
}

const mayusculaInicial = t => t.charAt(0).toUpperCase() + t.slice(1);

// "Ver todo" de una fuente: todas sus métricas y su tabla, en un modal.
function DetalleFuente({ p, data, base, onDetalle, onClose }) {
  const { desde, hasta } = data.rango;
  return (
    <div className="fuente-detalle">
      <div className="fuente-detalle-head">
        <span className="fuente-icono" aria-hidden="true"><Icon name={p.icono} /></span>
        <div>
          <h3>{p.titulo}</h3>
          <small>{mayusculaInicial(rangoTexto({ desde, hasta }))}</small>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar"><Icon name="x" /></button>
      </div>
      <Tarjetas claves={p.metricas} data={data} onDetalle={onDetalle} />
      {p.id === 'tienda' && <Productos data={data} base={base} />}
      {p.id === 'meta' && <Campanias data={data} />}
      {p.id === 'mp' && <MediosMp data={data} />}
    </div>
  );
}

// Tarjetas compactas de cada fuente: nombre, número y variación.
function Tarjetas({ claves, data, onDetalle }) {
  return (
    // Siempre dos filas parejas en la compu (8 → 4 + 4, 10 → 5 + 5).
    <div className="dash-tarjetas" style={{ '--cols': Math.ceil(claves.length / 2) }}>
      {claves.map((clave) => {
        const m = M[clave];
        const valor = data?.totales.actual[clave];
        const previo = data?.totales.previo[clave];
        const v = data ? variacion(m, valor, previo) : null;
        return (
          <div key={clave} className="dash-tarjeta">
            <div className="dash-tarjeta-top">
              <span className="dash-tarjeta-titulo">{m.label}</span>
              <Ayuda texto={m.ayuda} label={m.label} disabled={!data} onDetalle={onDetalle && (() => onDetalle(clave))} />
            </div>
            <div className="dash-tarjeta-valor">
              {data ? <strong>{m.fmt(valor)}</strong> : <span className="skeleton skeleton-num" />}
              {v && <span className={`dash-delta is-${v.tono}`} title={`Período anterior: ${m.fmt(previo)}`}>{v.texto}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Curva suave (Catmull-Rom → Bézier) por los puntos [x, y].
function curva(pts) {
  if (!pts.length) return '';
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1] || pts[i];
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const [x3, y3] = pts[i + 2] || pts[i + 1];
    d += ` C${(x1 + (x2 - x0) / 6).toFixed(1)},${(y1 + (y2 - y0) / 6).toFixed(1)} ${(x2 - (x3 - x1) / 6).toFixed(1)},${(y2 - (y3 - y1) / 6).toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
  }
  return d;
}

// `honesta`: la escala arranca en 0 (o en el mínimo negativo), así una variación
// chica no se dibuja como una montaña. Sin eso, base en el mínimo (para ver la
// tendencia en CTR, ROAS, etc.).
function Sparkline({ valores, honesta = false }) {
  const max = Math.max(...valores);
  const min = honesta ? Math.min(0, ...valores) : Math.min(...valores);
  if (valores.length < 2 || max === min) return <span className="sparkline sparkline-vacia" />;
  const paso = 100 / (valores.length - 1);
  const d = curva(valores.map((v, i) => [i * paso, 6 + (1 - (v - min) / (max - min)) * 26]));
  return (
    <svg className="sparkline" viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true">
      <path d={`${d} L100,36 L0,36 Z`} className="sparkline-area" />
      <path d={d} className="sparkline-linea" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

// ── Gráfico combinado ───────────────────────────────────────────────────────
// Barras (facturación u órdenes) + líneas (ganancia, publicidad, ROAS) en el
// mismo eje. Arriba, cada serie con su total y cómo le fue contra el período
// anterior; adentro, el promedio por día y el mejor día marcado.

const VISTAS_GRAFICO = {
  plata: {
    label: 'Plata', titulo: 'Ventas, ganancia y publicidad', fmt: dinero, eje: dineroCorto,
    series: [
      { clave: 'ventas', label: 'Facturación', tipo: 'barra', color: 'var(--oro)' },
      { clave: 'ganancia', label: 'Ganancia', tipo: 'linea', color: '#86efac', area: true },
      { clave: 'inversion', label: 'Publicidad', tipo: 'linea', color: 'var(--bermellon)', punteada: true, conMeta: true },
    ],
  },
  ordenes: {
    label: 'Órdenes', titulo: 'Órdenes por día', fmt: entero, eje: enteroCorto,
    series: [
      { clave: 'ordenes', label: 'Órdenes', tipo: 'barra', color: 'var(--oro)' },
      { clave: 'ordenesWhatsapp', label: 'Del bot', tipo: 'barra', color: '#86efac', dentro: true },
    ],
  },
};

function useTamano() {
  const ref = useRef(null);
  const [tam, setTam] = useState({ ancho: 0, alto: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const medir = () => setTam({ ancho: Math.floor(el.clientWidth), alto: Math.floor(el.clientHeight) });
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    medir();
    return () => ro.disconnect();
  }, []);
  return [ref, tam.ancho, tam.alto];
}

// Paso "redondo" (1, 2, 2,5, 5 × 10^n) para las líneas del eje.
function pasoLindo(rango, lineas = 4) {
  const crudo = rango / lineas || 1;
  const pot = Math.pow(10, Math.floor(Math.log10(crudo)));
  const f = crudo / pot;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pot;
}

function Grafico({ data }) {
  const [elegida, setElegida] = useState('plata');
  const [hover, setHover] = useState(null);
  const [ref, ancho, altoArea] = useTamano();
  const vistas = Object.entries(VISTAS_GRAFICO).filter(([, v]) => !v.conMeta || data?.meta);
  const vista = vistas.some(([k]) => k === elegida) ? elegida : 'plata';
  const v = VISTAS_GRAFICO[vista];
  const serie = data?.serie || [];
  const series = v.series.filter(s => !s.conMeta || data?.meta);

  const ALTO = Math.max(260, altoArea), IZQ = 56, DER = 14, ARRIBA = 30, ABAJO = 28;
  const anchoPlot = Math.max(0, ancho - IZQ - DER);
  const altoPlot = ALTO - ARRIBA - ABAJO;
  const n = serie.length;
  const valores = serie.flatMap(p => series.map(s => p[s.clave]).filter(x => x != null && Number.isFinite(x)));
  const maxV = Math.max(0, ...valores);
  const minV = Math.min(0, ...valores);
  const paso = pasoLindo(maxV - minV || 1);
  const tope = Math.max(paso, Math.ceil((maxV * 1.08) / paso) * paso);
  const piso = Math.floor(minV / paso) * paso;
  const lineas = [];
  for (let k = piso; k <= tope + paso / 2; k += paso) lineas.push(Math.round(k * 1e6) / 1e6);
  const banda = n ? anchoPlot / n : anchoPlot;
  const cx = i => IZQ + banda * (i + 0.5);
  const y = val => ARRIBA + altoPlot - ((val - piso) / (tope - piso || 1)) * altoPlot;
  const ancha = Math.max(3, Math.min(30, banda * 0.58));
  const cadaCuanto = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(anchoPlot / 62))));

  // La serie principal (la primera): promedio y mejor día.
  const principal = series[0];
  const vals = serie.map(p => p[principal.clave]).filter(x => x != null);
  const promedio = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  const mejor = vals.length > 1 ? serie.reduce((b, p, i) => ((p[principal.clave] ?? -Infinity) > (serie[b][principal.clave] ?? -Infinity) ? i : b), 0) : null;

  const puntos = clave => serie.map((p, i) => (p[clave] == null || !Number.isFinite(p[clave]) ? null : [cx(i), y(p[clave])]));
  const tramos = clave => {
    const salida = [];
    let actual = [];
    for (const pt of puntos(clave)) { if (pt) actual.push(pt); else if (actual.length) { salida.push(actual); actual = []; } }
    if (actual.length) salida.push(actual);
    return salida;
  };
  const barra = (x, ancho2, valor) => {
    const y0 = y(Math.max(0, piso)), y1 = y(valor);
    const arriba = Math.min(y0, y1), alto = Math.abs(y0 - y1);
    const r = Math.min(5, ancho2 / 2, alto);
    if (alto <= 0) return '';
    if (valor < 0) return `M${x},${arriba} H${x + ancho2} V${arriba + alto - r} Q${x + ancho2},${arriba + alto} ${x + ancho2 - r},${arriba + alto} H${x + r} Q${x},${arriba + alto} ${x},${arriba + alto - r} Z`;
    return `M${x},${arriba + alto} V${arriba + r} Q${x},${arriba} ${x + r},${arriba} H${x + ancho2 - r} Q${x + ancho2},${arriba} ${x + ancho2},${arriba + r} V${arriba + alto} Z`;
  };

  const mover = (e) => {
    if (!n) return;
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((e.clientX - r.left - IZQ) / banda);
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  return (
    <section className="card gc">
      <div className="gc-head">
        <div>
          <h3>{v.titulo}</h3>
          <span className="gc-sub">Por día{promedio != null && n > 1 ? <> · <span className="gc-prom">promedio {v.eje(promedio)} por día</span></> : null}</span>
        </div>
        <div className="tabs-mini" role="tablist" aria-label="Qué mostrar">
          {vistas.map(([clave, x]) => (
            <button key={clave} type="button" role="tab" aria-selected={vista === clave} className={vista === clave ? 'active' : ''}
                    onClick={() => { setElegida(clave); setHover(null); }}>{x.label}</button>
          ))}
        </div>
      </div>

      <ul className="gc-leyenda">
        {series.map(s => (
          <li key={s.clave} style={{ '--c': s.color }}>
            <i className={`gc-marca is-${s.tipo} ${s.punteada ? 'is-punteada' : ''}`} />
            <span>{s.label}</span>
          </li>
        ))}
      </ul>

      <div className="gc-area" ref={ref} onMouseMove={mover} onMouseLeave={() => setHover(null)}>
        {ancho > 0 && data && n > 0 && (
          <svg key={vista} width={ancho} height={ALTO} role="img" aria-label={`${v.titulo} por día`}>
            <defs>
              <linearGradient id="gc-oro" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f7e3a6" />
                <stop offset="100%" stopColor="#a87d32" stopOpacity="0.85" />
              </linearGradient>
              <linearGradient id="gc-oro-hover" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fff1c9" />
                <stop offset="100%" stopColor="#e8c36a" />
              </linearGradient>
              {series.filter(s => s.area).map(s => (
                <linearGradient key={s.clave} id={`gc-area-${s.clave}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={s.color} stopOpacity="0.28" />
                  <stop offset="100%" stopColor={s.color} stopOpacity="0" />
                </linearGradient>
              ))}
            </defs>

            {hover != null && <rect x={IZQ + banda * hover} y={ARRIBA - 8} width={banda} height={altoPlot + 8} rx="8" className="gc-columna" />}

            {lineas.map(k => (
              <g key={k}>
                <line x1={IZQ} x2={ancho - DER} y1={y(k)} y2={y(k)} className={k === 0 ? 'grafico-base' : 'grafico-grilla'} />
                <text x={IZQ - 10} y={y(k)} dy="0.32em" textAnchor="end" className="grafico-eje">{v.eje(k)}</text>
              </g>
            ))}
            {serie.map((p, i) => ((n - 1 - i) % cadaCuanto === 0) && (
              <text key={p.fecha} x={cx(i)} y={ALTO - 8} textAnchor="middle" className={`grafico-eje ${i === n - 1 && p.fecha === hoyIso() ? 'is-hoy' : ''}`}>
                {i === n - 1 && p.fecha === hoyIso() ? 'Hoy' : fechaCorta(p.fecha)}
              </text>
            ))}

            {/* Barras */}
            {series.filter(s => s.tipo === 'barra').map(s => serie.map((p, i) => {
              const val = p[s.clave];
              if (!val) return null;
              const w = s.dentro ? ancha * 0.42 : ancha;
              return (
                <path key={`${s.clave}-${p.fecha}`} d={barra(cx(i) - w / 2, w, val)}
                      className={`gc-barra ${s.dentro ? 'is-dentro' : ''} ${hover === i ? 'is-hover' : ''} ${hover != null && hover !== i ? 'is-dim' : ''}`}
                      style={{ animationDelay: `${Math.min(i, 40) * 18}ms`, fill: s.dentro ? s.color : undefined }} />
              );
            }))}

            {/* Promedio de la serie principal */}
            {promedio != null && n > 1 && (
              <g className="gc-promedio">
                <line x1={IZQ} x2={ancho - DER} y1={y(promedio)} y2={y(promedio)} />
              </g>
            )}

            {/* Líneas (con área si corresponde) */}
            {series.filter(s => s.tipo === 'linea').map(s => tramos(s.clave).map((pts, j) => (
              <g key={`${s.clave}-${j}`}>
                {s.area && pts.length > 1 && (
                  <path d={`${curva(pts)} L${pts[pts.length - 1][0]},${y(Math.max(0, piso))} L${pts[0][0]},${y(Math.max(0, piso))} Z`} fill={`url(#gc-area-${s.clave})`} className="gc-area-relleno" />
                )}
                <path d={curva(pts)} fill="none" stroke={s.color} strokeWidth={s.punteada ? 2 : 2.5} strokeLinecap="round" strokeLinejoin="round"
                      strokeDasharray={s.punteada ? '5 6' : undefined} pathLength={s.punteada ? undefined : 1}
                      className={`gc-linea ${s.punteada ? 'is-punteada' : 'is-trazo'}`} style={{ '--brillo': s.color }} />
              </g>
            )))}

            {/* Mejor día */}
            {mejor != null && serie[mejor][principal.clave] > 0 && (
              <g className="gc-mejor" transform={`translate(${cx(mejor)}, ${y(serie[mejor][principal.clave]) - 10})`}>
                <circle r="3.5" cy="0" />
                <text y="-8" textAnchor="middle">Mejor día</text>
              </g>
            )}

            {hover != null && series.filter(s => s.tipo === 'linea').map(s => serie[hover][s.clave] != null && Number.isFinite(serie[hover][s.clave]) && (
              <circle key={s.clave} cx={cx(hover)} cy={y(serie[hover][s.clave])} r="5" fill={s.color} className="gc-punto" />
            ))}
          </svg>
        )}
        {!data && <div className="dash-grafico-cargando"><CargaRyu /></div>}
        {data && hover != null && serie[hover] && (
          <div className="dash-tooltip gc-tooltip" style={{ left: Math.min(Math.max(cx(hover), 115), ancho - 115) }}>
            <small>{fechaLarga(serie[hover].fecha)}</small>
            {series.map(s => (
              <div key={s.clave}><i style={{ background: s.color }} /> {s.label}<strong>{v.fmt(serie[hover][s.clave])}</strong></div>
            ))}
            {vista === 'plata' && serie[hover].ventas > 0 && (
              <div className="gc-tooltip-extra">Margen del día<strong>{porc(serie[hover].ganancia / serie[hover].ventas)}</strong></div>
            )}
          </div>
        )}
      </div>

      <table className="sr-only">
        <caption>{v.titulo} por día</caption>
        <thead><tr><th>Día</th>{series.map(s => <th key={s.clave}>{s.label}</th>)}</tr></thead>
        <tbody>{serie.map(p => <tr key={p.fecha}><th>{p.fecha}</th>{series.map(s => <td key={s.clave}>{v.fmt(p[s.clave])}</td>)}</tr>)}</tbody>
      </table>
    </section>
  );
}

// ── A dónde fue cada dólar ──────────────────────────────────────────────────
// Dona con lo que se llevó cada costo y lo que quedó. La publicidad va en
// bermellón (la plata que sale a buscar ventas); la ganancia, en oro.

function rangoTexto(r) {
  if (r.desde === r.hasta) return `el ${fechaLarga(r.desde)}`;
  const [a, b] = [new Date(`${r.desde}T12:00:00Z`), new Date(`${r.hasta}T12:00:00Z`)];
  if (a.getUTCMonth() === b.getUTCMonth()) return `del ${a.getUTCDate()} al ${b.getUTCDate()} de ${MESES[b.getUTCMonth()]}`;
  return `del ${fechaCorta(r.desde)} al ${fechaCorta(r.hasta)}`;
}

function DondeFue({ data, onCostos }) {
  const [activo, setActivo] = useState(null);
  const t = data?.totales.actual;
  if (!t) return <section className="card dona-card"><div className="dash-cascada-cargando">{[1, 2, 3, 4].map(i => <span key={i} className="skeleton" />)}</div></section>;

  const pierde = t.ganancia < 0;
  const partes = [
    { id: 'productos', label: 'Costo de productos', valor: t.costoProductos },
    { id: 'publicidad', label: 'Publicidad', valor: t.inversion, clase: 'is-bermellon' },
    { id: 'impuestos', label: 'Impuestos', valor: t.impuestos },
    ...(data.mercadoPago
      ? [{ id: 'mp', label: 'Mercado Pago', valor: t.comisionesMp }, { id: 'comisiones', label: 'Otras comisiones', valor: t.comisionesOtros }]
      : [{ id: 'comisiones', label: 'Comisiones de pago', valor: t.comisiones }]),
    { id: 'envios', label: 'Envíos', valor: t.costoEnvios },
    { id: 'fijos', label: 'Costos fijos', valor: t.costosFijos },
  ].filter(c => c.valor >= 0.005).map((c, i) => ({ ...c, clase: c.clase || `tono-${i}` }));
  if (!pierde && t.ganancia > 0) partes.push({ id: 'ganancia', label: 'Ganancia', valor: t.ganancia, clase: 'is-ganancia' });
  const total = partes.reduce((a, c) => a + c.valor, 0) || 1;
  const de = n => (t.ventas > 0 ? porc(n / t.ventas) : '–');

  const R = 92, GROSOR = 22, HUECO = partes.length > 1 ? 0.7 : 0;
  let acumulado = 0;
  const arcos = partes.map(c => {
    const largo = (c.valor / total) * 100;
    const arco = { ...c, inicio: acumulado, largo: Math.max(0.2, largo - HUECO) };
    acumulado += largo;
    return arco;
  });
  const sel = partes.find(c => c.id === activo);
  // La etiqueta del centro en hasta dos renglones, para que no pise el anillo.
  const titulo = sel ? sel.label : pierde ? 'Perdiste' : 'Te quedó';
  const corte = titulo.length > 13 ? titulo.indexOf(' ', Math.floor(titulo.length / 2) - 3) : -1;
  const etiqueta = corte > 0 ? [titulo.slice(0, corte), titulo.slice(corte + 1)] : [titulo];
  const marcar = id => ({ onMouseEnter: () => setActivo(id), onMouseLeave: () => setActivo(null), onFocus: () => setActivo(id), onBlur: () => setActivo(null) });

  return (
    <section className={`card dona-card ${pierde ? 'is-perdida' : ''}`}>
      <div className="gc-head">
        <div>
          <h3>A dónde fue cada dólar</h3>
          <span className="gc-sub">{t.ventas > 0 ? <>De cada dólar que facturaste (<strong>{dinero(t.ventas)}</strong>)</> : 'Sin ventas en el período'}</span>
        </div>
        <button type="button" className="gc-boton" onClick={onCostos}><Icon name="sliders" /> Ajustar costos</button>
      </div>

      {t.ventas <= 0 ? <p className="dash-vacio">Cuando entren órdenes vas a ver acá cuánto te queda de cada venta.</p> : (
        <div className="dona">
          <svg viewBox="0 0 220 220" className="dona-svg" role="img"
               aria-label={`${partes.map(c => `${c.label} ${dinero(c.valor)}`).join(', ')}${pierde ? `; pérdida ${dinero(-t.ganancia)}` : ''}.`}>
            <circle cx="110" cy="110" r={R} className="dona-pista" strokeWidth={GROSOR} />
            {arcos.map(c => (
              <circle key={c.id} cx="110" cy="110" r={R} pathLength="100" className={`dona-arco ${c.clase} ${activo && activo !== c.id ? 'is-dim' : ''} ${activo === c.id ? 'is-activo' : ''}`}
                      strokeWidth={activo === c.id ? GROSOR + 6 : GROSOR} strokeDasharray={`${c.largo} ${100 - c.largo}`} strokeDashoffset={-c.inicio}
                      transform="rotate(-90 110 110)" {...marcar(c.id)} />
            ))}
            <text x="110" y={etiqueta.length > 1 ? 78 : 88} textAnchor="middle" className="dona-etiqueta">
              {etiqueta.map((l, i) => <tspan key={i} x="110" dy={i ? 12 : 0}>{l}</tspan>)}
            </text>
            {/* Siempre la misma lectura: qué es, el % de lo facturado y la plata (en reposo, lo que te quedó). */}
            <text x="110" y="122" textAnchor="middle" className={`dona-valor ${sel ? sel.clase : pierde ? 'is-mal' : 'is-ganancia'}`}>
              {sel ? de(sel.valor) : de(Math.abs(t.ganancia))}
            </text>
            <text x="110" y="148" textAnchor="middle" className={`dona-detalle ${sel ? '' : pierde ? 'is-mal' : 'is-ganancia'}`}>
              {sel ? dinero(sel.valor) : dinero(Math.abs(t.ganancia))}
            </text>
          </svg>
          <ul className="dona-leyenda">
            {partes.map(c => (
              <li key={c.id} className={`${activo === c.id ? 'is-activo' : ''} ${activo && activo !== c.id ? 'is-dim' : ''} ${c.id === 'ganancia' ? 'is-ganancia' : ''}`} tabIndex={0} {...marcar(c.id)}>
                <i className={c.clase} />
                <span>{c.label}</span>
                <strong>{dinero(c.valor)}</strong>
                <small>{de(c.valor)}</small>
              </li>
            ))}
            {pierde && (
              <li className="is-perdida-fila"><i className="is-bermellon" /><span>Pérdida</span><strong>{dinero(t.ganancia)}</strong><small>{de(-t.ganancia)}</small></li>
            )}
          </ul>
        </div>
      )}
    </section>
  );
}

// ── Publicidad ──────────────────────────────────────────────────────────────
// El veredicto (el ROAS) está en el pulso; acá, el porqué: cuánto invertiste,
// cuánto te cuesta cada orden y cómo vino el retorno día por día contra la línea
// de equilibrio (por debajo, la zona en bermellón: la publicidad cuesta más de lo que deja).

function Publicidad({ data, onMeta, onDetalle }) {
  const t = data?.totales.actual;
  if (!t) return <section className="card publicidad"><div className="dash-cascada-cargando">{[1, 2, 3].map(i => <span key={i} className="skeleton" />)}</div></section>;
  const conAds = Boolean(data.meta) && t.inversion > 0;

  if (!conAds) {
    return (
      <section className="card publicidad is-vacio">
        <h3>Publicidad</h3>
        <div className="retorno-vacio">
          <span><Icon name="megaphone" /></span>
          <p>{data.meta ? 'No hubo gasto en anuncios en este período.' : 'Conectá Meta Ads y te decimos si tus anuncios dejan plata o te la cuestan.'}</p>
          {!data.meta && <button type="button" className="btn btn-primary btn-sm" onClick={onMeta}>Conectar Meta Ads</button>}
        </div>
      </section>
    );
  }

  const eq = t.roasEquilibrio;
  const rentable = eq != null && t.roas >= eq;
  const dias = data.serie.map(p => p.roas).map(v => (v != null && Number.isFinite(v) ? v : null));
  const conDato = dias.filter(v => v != null);
  const tope = Math.max(eq || 0, ...conDato, 0.01) * 1.15;
  const n = dias.length;
  const x = i => (n <= 1 ? 50 : (i / (n - 1)) * 100);
  const y = v => 4 + (1 - v / tope) * 34;
  const puntos = dias.map((v, i) => (v == null ? null : [x(i), y(v)])).filter(Boolean);
  const linea = curva(puntos);
  const diasDebajo = eq != null ? conDato.filter(v => v < eq).length : 0;

  return (
    <section className={`card publicidad ${rentable ? '' : 'is-mal'}`}>
      <div className="publicidad-head">
        <h3>Publicidad</h3>
        <span className={`retorno-estado ${eq == null ? '' : rentable ? 'is-bien' : 'is-mal'}`}>
          {eq == null ? 'Sin margen para anuncios' : rentable ? 'Deja plata' : 'Por debajo del equilibrio'}
        </span>
        <Ayuda texto={M.inversion.ayuda} label="Publicidad" onDetalle={() => onDetalle('inversion')} />
      </div>
      <dl className="publicidad-datos">
        <div><dt>Invertiste</dt><dd>{dinero(t.inversion)}</dd></div>
        <div><dt>Por cada orden</dt><dd>{dinero(t.cpa)}</dd></div>
        {t.conversaciones > 0
          ? <div><dt>Por conversación</dt><dd>{dinero(t.costoConversacion)}</dd></div>
          : <div><dt>Clics</dt><dd>{entero(t.clics)}</dd></div>}
      </dl>
      <div className="publicidad-grafico">
        <span className="publicidad-grafico-titulo">Retorno por día</span>
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" role="img"
             aria-label={eq != null ? `Retorno por día contra el equilibrio de ${veces(eq)}: ${diasDebajo} de ${conDato.length} días por debajo.` : 'Retorno por día.'}>
          <defs>
            <linearGradient id="publicidad-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#e8c36a" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#e8c36a" stopOpacity="0" />
            </linearGradient>
          </defs>
          {eq != null && <rect x="0" y={y(eq)} width="100" height={40 - y(eq)} className="publicidad-zona" />}
          {puntos.length > 1 && <path d={`${linea} L${puntos[puntos.length - 1][0]},40 L${puntos[0][0]},40 Z`} fill="url(#publicidad-area)" />}
          {eq != null && <line x1="0" x2="100" y1={y(eq)} y2={y(eq)} className="publicidad-equilibrio" vectorEffect="non-scaling-stroke" />}
          {puntos.length > 1 && <path d={linea} className="publicidad-linea" vectorEffect="non-scaling-stroke" />}
        </svg>
        {eq != null && (
          <span className="publicidad-leyenda">
            <i /> equilibrio {veces(eq)} · {diasDebajo ? `${diasDebajo} ${diasDebajo === 1 ? 'día' : 'días'} por debajo` : 'todos los días por encima'}
          </span>
        )}
      </div>
    </section>
  );
}

// ── Conclusiones automáticas ────────────────────────────────────────────────

function Conclusiones({ data }) {
  const items = useMemo(() => {
    if (!data) return null;
    const { actual: a, previo: p } = data.totales;
    const lista = [];
    const cambio = (x, y) => (y ? ((x - y) / Math.abs(y)) * 100 : null);

    // La variación de la facturación, la ganancia y lo que vendió el bot ya están en
    // el pulso: acá va lo que no se ve en otro lado (o qué hacer con eso).
    if (a.inversion > 0 && a.roas != null && a.roasEquilibrio != null) {
      // Si deja plata ya lo dice la vidriera; acá solo va el aviso con qué hacer.
      if (a.roas < a.roasEquilibrio) {
        lista.push({ tono: 'mal', texto: <>Tu ROAS (<strong>{veces(a.roas)}</strong>) está por debajo del de equilibrio (<strong>{veces(a.roasEquilibrio)}</strong>): con estos costos, la publicidad cuesta más de lo que deja. Revisá las campañas que menos venden.</> });
      }
    }
    if (a.ordenesWhatsapp > 0 && a.ticket > 0) {
      const ticketBot = a.ventasWhatsapp / a.ordenesWhatsapp;
      const dif = ((ticketBot - a.ticket) / a.ticket) * 100;
      if (Math.abs(dif) >= 10) {
        lista.push({ tono: dif > 0 ? 'bien' : 'neutro', texto: <>Quien compra por el bot gasta <strong>{dinero(ticketBot)}</strong> por compra: {Math.abs(Math.round(dif))}% {dif > 0 ? 'más' : 'menos'} que el promedio de la tienda.</> });
      }
    }
    const ct = cambio(a.ticket ?? 0, p.ticket ?? 0);
    if (ct != null && Math.abs(ct) >= 8 && a.ordenes >= 3) {
      lista.push({ tono: ct > 0 ? 'bien' : 'mal', texto: <>El ticket promedio {ct > 0 ? 'subió' : 'bajó'} a <strong>{dinero(a.ticket)}</strong> ({ct > 0 ? '+' : '−'}{Math.abs(Math.round(ct))}%).</> });
    }
    const top = data.productos[0];
    if (top && a.ventas > 0) {
      lista.push({ tono: 'neutro', texto: <>Tu producto estrella fue <strong>{top.titulo}</strong>: {entero(top.unidades)} {top.unidades === 1 ? 'unidad' : 'unidades'} y {porc(top.ventas / a.ventas)} de las ventas.</> });
    }
    if (a.cobradoMp > 0 && a.comisionMpPct != null) {
      lista.push({ tono: 'neutro', texto: <>Mercado Pago se quedó con <strong>{dinero(a.costoMp)}</strong>: el <strong>{porc(a.comisionMpPct)}</strong> de lo que cobraste por ahí.</> });
    }
    if (a.ganancia < 0 && a.ventas > 0) {
      lista.push({ tono: 'mal', texto: <>En este período <strong>perdiste {dinero(-a.ganancia)}</strong>. Mirá en “A dónde fue cada dólar” qué costo pesa más.</> });
    }
    return lista.slice(0, 5);
  }, [data]);

  return (
    <section className="card dash-conclusiones">
      <h3><Icon name="sparkles" /> Lo que tenés que saber</h3>
      {!items ? (
        <div className="dash-cascada-cargando">{[1, 2, 3].map(i => <span key={i} className="skeleton" />)}</div>
      ) : !items.length ? (
        <p className="dash-vacio">Nada fuera de lo normal en este período.</p>
      ) : (
        <ul>{items.map((it, i) => <li key={i} className={`is-${it.tono}`}>{it.texto}</li>)}</ul>
      )}
    </section>
  );
}

// ── Tienda ──────────────────────────────────────────────────────────────────

function Productos({ data, base }) {
  const navigate = useNavigate();
  const lista = data?.productos || [];
  const max = Math.max(1, ...lista.map(p => p.ventas));
  return (
    <section className="card dash-tabla-card">
      <div className="dash-card-head"><h3>Productos más vendidos</h3></div>
      {!data ? <div className="dash-cascada-cargando">{[1, 2, 3, 4].map(i => <span key={i} className="skeleton" />)}</div>
        : !lista.length ? <p className="dash-vacio">Sin ventas en el período.</p> : (
          <div className="table-wrap">
            <table className="dash-tabla dash-productos">
              <thead><tr><th>Producto</th><th className="col-num">Unid.</th><th className="col-num">Ventas</th><th className="col-num">Margen</th></tr></thead>
              <tbody>
                {lista.map(p => (
                  <tr key={p.titulo} className="is-click" tabIndex={0} title="Ver en Artículos"
                      onClick={() => navigate(`${base}/articulos?q=${encodeURIComponent(p.titulo)}`)}
                      onKeyDown={e => { if (e.key === 'Enter') navigate(`${base}/articulos?q=${encodeURIComponent(p.titulo)}`); }}>
                    <td>
                      <div className="dash-producto">
                        <span>{p.titulo}</span>
                        <div className="dash-barra is-fina"><span style={{ width: `${(p.ventas / max) * 100}%` }} /></div>
                      </div>
                    </td>
                    <td className="col-num" data-label="Unid.">{entero(p.unidades)}</td>
                    <td className="col-num" data-label="Ventas"><strong>{dinero(p.ventas)}</strong></td>
                    <td className="col-num" data-label="Margen">
                      <span className={`dash-margen ${p.margen != null && p.margen < 0.15 ? 'is-bajo' : ''}`} title={p.costoParcial ? 'Algunas ventas no tienen costo cargado en Shopify' : `Costo: ${dinero(p.costo)}`}>
                        {p.margen == null ? 'Sin costo' : `${porc(p.margen)}${p.costoParcial ? '*' : ''}`}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </section>
  );
}

const NOMBRE_CANAL = {
  whatsapp: 'Ventas del bot (WhatsApp)', web: 'Tienda online', pos: 'Punto de venta', shopify_draft_order: 'Pedido manual',
  iphone: 'App de Shopify', android: 'App de Shopify', instagram: 'Instagram', facebook: 'Facebook', otro: 'Otros',
};

function Canales({ data }) {
  const lista = data?.canales || [];
  const total = lista.reduce((a, c) => a + c.ventas, 0) || 1;
  return (
    <section className="card dash-canales">
      <div className="dash-card-head"><h3>Ventas por canal</h3></div>
      {!data ? <div className="dash-cascada-cargando">{[1, 2, 3].map(i => <span key={i} className="skeleton" />)}</div>
        : !lista.length ? <p className="dash-vacio">Sin ventas en el período.</p> : (
          <ul>
            {lista.map(c => (
              // La mezcla es lo que importa acá: el % a la vista, el monto y las órdenes en el tooltip.
              <li key={c.canal} className={c.canal === 'whatsapp' ? 'is-whatsapp' : ''}
                  title={`${dinero(c.ventas)} · ${entero(c.ordenes)} ${c.ordenes === 1 ? 'orden' : 'órdenes'}`}>
                <div className="dash-cascada-fila">
                  <span>{c.canal === 'whatsapp' && <Icon name="message" />} {NOMBRE_CANAL[c.canal] || c.canal}</span>
                  <strong>{porc(c.ventas / total)}</strong>
                </div>
                <div className="dash-barra"><span style={{ width: `${(c.ventas / total) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}

// ── Meta Ads ────────────────────────────────────────────────────────────────

function Campanias({ data }) {
  const lista = data?.campanias || [];
  return (
    <section className="card dash-tabla-card">
      <div className="dash-card-head"><h3>Campañas del período</h3></div>
      {!data ? <div className="dash-cascada-cargando">{[1, 2, 3].map(i => <span key={i} className="skeleton" />)}</div>
        : !lista.length ? <p className="dash-vacio">Sin gasto en anuncios en el período.</p> : (
          <div className="table-wrap">
            <table className="dash-tabla">
              <thead>
                <tr>
                  <th>Campaña</th><th className="col-num">Inversión</th><th className="col-num">Impresiones</th><th className="col-num">CTR</th>
                  <th className="col-num">Compras</th><th className="col-num">ROAS Meta</th><th className="col-num">Conversaciones</th><th className="col-num">Costo/conv.</th>
                </tr>
              </thead>
              <tbody>
                {lista.map(c => (
                  <tr key={c.id}>
                    <td><span className="dash-campania" title={c.nombre}>{c.nombre}</span></td>
                    <td className="col-num"><strong>{dinero(c.gasto)}</strong></td>
                    <td className="col-num">{entero(c.impresiones)}</td>
                    <td className="col-num">{porc(c.ctr)}</td>
                    <td className="col-num">{entero(c.compras)}</td>
                    <td className="col-num">{veces(c.roas)}</td>
                    <td className="col-num">{entero(c.conversaciones)}</td>
                    <td className="col-num">{c.conversaciones ? dinero(c.costoConversacion) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </section>
  );
}

// ── Mercado Pago ────────────────────────────────────────────────────────────

const NOMBRE_MEDIO = {
  credit_card: 'Tarjeta de crédito', debit_card: 'Tarjeta de débito', account_money: 'Dinero en cuenta', ticket: 'Efectivo (Abitab, Redpagos, Rapipago…)',
  bank_transfer: 'Transferencia', prepaid_card: 'Tarjeta prepaga', digital_currency: 'Mercado Crédito', digital_wallet: 'Billetera digital', atm: 'Cajero', otro: 'Otros',
};

function MediosMp({ data }) {
  const lista = data?.mediosMp || [];
  return (
    <section className="card dash-tabla-card">
      <div className="dash-card-head"><h3>Cuánto te cobra cada medio de pago</h3></div>
      {!data ? <div className="dash-cascada-cargando">{[1, 2, 3].map(i => <span key={i} className="skeleton" />)}</div>
        : !lista.length ? <p className="dash-vacio">Sin cobros en el período.</p> : (
          <div className="table-wrap">
            <table className="dash-tabla">
              <thead><tr><th>Medio de pago</th><th className="col-num">Pagos</th><th className="col-num">Cobrado</th><th className="col-num">Se quedó MP</th><th className="col-num">Comisión</th></tr></thead>
              <tbody>
                {lista.map(m => (
                  <tr key={m.tipo}>
                    <td>{NOMBRE_MEDIO[m.tipo] || m.tipo}</td>
                    <td className="col-num">{entero(m.pagos)}</td>
                    <td className="col-num"><strong>{dinero(m.cobrado)}</strong></td>
                    <td className="col-num">{dinero(m.costo)}</td>
                    <td className="col-num"><span className={`dash-margen ${m.pct != null && m.pct > 0.08 ? 'is-bajo' : ''}`}>{porc(m.pct)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </section>
  );
}

// ── Sin nada conectado ──────────────────────────────────────────────────────

function Bienvenida({ clienteId, onMeta, onMp }) {
  return (
    <div className="card dash-bienvenida">
      <span className="dash-bienvenida-icono"><Icon name="barChart" /></span>
      <h2>Tu tablero de rentabilidad</h2>
      <p>Juntamos las ventas de tu tienda, lo que invertís en publicidad y lo que te cobra Mercado Pago para que sepas, día a día y en dólares, cuánto ganás de verdad.</p>
      <div className="dash-pasos">
        <Link to="/integraciones" className="dash-paso">
          <span>1</span><div><strong>Conectá Shopify</strong><small>Ventas, órdenes y productos</small></div><Icon name="arrowRight" />
        </Link>
        <button type="button" className="dash-paso" onClick={onMeta}>
          <span>2</span><div><strong>Conectá Meta Ads</strong><small>Inversión en Facebook e Instagram</small></div><Icon name="arrowRight" />
        </button>
        <button type="button" className="dash-paso" onClick={onMp}>
          <span>3</span><div><strong>Conectá Mercado Pago</strong><small>Comisiones reales de cada cobro</small></div><Icon name="arrowRight" />
        </button>
      </div>
    </div>
  );
}

// ── Formularios ─────────────────────────────────────────────────────────────

const aTexto = v => (v == null ? '' : String(v));

function FormCostos({ clienteId, data, onClose, onGuardado }) {
  const avisar = useAvisar();
  const c = data.config;
  const [f, setF] = useState({
    comisionFija: aTexto(c.comisionFija), envioPorOrden: aTexto(c.envioPorOrden),
    costoProductoPct: aTexto(c.costoProductoPct), costosFijosMes: aTexto(c.costosFijosMes), cotizacionUsd: aTexto(c.cotizacionUsd),
  });
  const [comisiones, setComisiones] = useState(() => (c.comisiones || []).map(x => ({ titulo: x.titulo, pct: aTexto(x.pct) })));
  const [guardando, setGuardando] = useState(false);
  const campo = k => ({ value: f[k], onChange: e => setF(x => ({ ...x, [k]: e.target.value.replace(',', '.') })), inputMode: 'decimal' });
  const cambiarComision = (i, k, v) => setComisiones(l => l.map((x, j) => (j === i ? { ...x, [k]: k === 'pct' ? v.replace(',', '.') : v } : x)));
  const monedaLocal = data.cotizacion?.moneda;
  const conMp = Boolean(data.mercadoPago);
  const mpActual = data.totales?.actual;
  const mpPrevio = data.totales?.previo;
  const mpPct = mpActual?.comisionMpPct ?? mpPrevio?.comisionMpPct;
  const mpDe = mpActual?.comisionMpPct != null ? mpActual : mpPrevio;
  const mpEsPrevio = mpActual?.comisionMpPct == null && mpPct != null;
  const medios = (data.mediosMp || []).filter(m => m.pct != null);

  const guardar = async () => {
    if (guardando) return;
    setGuardando(true);
    try {
      avisar(await api(`/clientes/${clienteId}/dashboard/config`, { method: 'POST', body: { ...f, comisiones: comisiones.filter(x => x.titulo.trim() || x.pct !== '') } }));
      onGuardado();
      onClose();
    } catch (err) { avisar(err); }
    setGuardando(false);
  };

  return (
    <Form onSubmit={guardar} className="dash-form">
      <h3>Tus costos</h3>
      <p className="dash-form-intro">Lo que Shopify no sabe y hace falta para calcular la ganancia real. <strong>Los montos van en dólares.</strong> Todo es opcional: lo que dejes en 0 no se descuenta.</p>
      <fieldset>
        <legend>Medio de pago</legend>
        {conMp && (
          <div className="dash-comision dash-comision-auto">
            <span className="dash-comision-titulo"><Icon name="check" /> Mercado Pago</span>
            <span className="dash-comision-valor">{mpPct != null ? porc(mpPct) : 'Automática'}</span>
            <small className="field-hint">
              {mpPct != null
                ? <>{mpEsPrevio ? 'Sin cobros en este período; en el anterior' : 'En el período'}, Mercado Pago se quedó con <strong>{dinero(mpDe.costoMp)}</strong> de <strong>{dinero(mpDe.cobradoMp)}</strong> cobrados. No es un % fijo: depende del medio de pago, las cuotas y cuándo acreditás, por eso usamos lo que te cobró de verdad en cada pago.</>
                : 'Todavía no hay cobros de Mercado Pago. Cuando haya, mostramos el % real; no es fijo, depende del medio de pago, las cuotas y cuándo acreditás.'}
            </small>
            {!mpEsPrevio && medios.length > 1 && <small className="field-hint">{medios.map(m => `${m.tipo}: ${porc(m.pct)}`).join(' · ')}</small>}
          </div>
        )}
        {comisiones.map((x, i) => (
          <div className="dash-comision" key={i}>
            <input type="text" maxLength={60} placeholder="Título (ej: Shopify Payments)" aria-label="Título de la comisión" value={x.titulo} onChange={e => cambiarComision(i, 'titulo', e.target.value)} />
            <input type="number" min="0" max="100" step="0.01" inputMode="decimal" placeholder="%" aria-label="Porcentaje" value={x.pct} onChange={e => cambiarComision(i, 'pct', e.target.value)} />
            <button type="button" className="btn btn-outline btn-sm" aria-label="Quitar comisión" onClick={() => setComisiones(l => l.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setComisiones(l => [...l, { titulo: '', pct: '' }])}>+ Agregar comisión</button>
        <p className="field-hint">{conMp ? 'Para lo que cobres por otros medios (se aplica a las ventas que no pasan por Mercado Pago).' : 'Un % sobre cada venta: Mercado Pago, Shopify Payments, etc.'}</p>
        <div className="dash-form-grid">
          <label>Fijo por orden (US$)<input type="number" min="0" step="0.01" placeholder="0" {...campo('comisionFija')} /><span className="field-hint">Si el medio de pago cobra un monto fijo</span></label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Productos y envíos</legend>
        <div className="dash-form-grid">
          <label>Costo de envío por orden (US$)<input type="number" min="0" step="0.01" placeholder="0" {...campo('envioPorOrden')} /><span className="field-hint">Lo que te cobra el correo, en promedio</span></label>
          <label>Costo por defecto (% del precio)<input type="number" min="0" max="100" step="0.1" placeholder="Ej: 40" {...campo('costoProductoPct')} /><span className="field-hint">Para productos sin “Costo por artículo” en Shopify</span></label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Fijos y cotización</legend>
        <div className="dash-form-grid">
          <label>Costos fijos por mes (US$)<input type="number" min="0" step="1" placeholder="0" {...campo('costosFijosMes')} /><span className="field-hint">Sueldos, alquiler, apps… se reparte por día</span></label>
          {monedaLocal && (
            <label>US$ 1 = ¿cuántos {monedaLocal}?<input type="number" min="0" step="0.0001" placeholder={data.cotizacion.valor && !data.cotizacion.fija ? `Automática (hoy ${cotizacionTexto(data.cotizacion.valor)})` : 'Automática'} {...campo('cotizacionUsd')} /><span className="field-hint">Vacío = la cotización de cada día. Cargala solo si querés usar una fija.</span></label>
          )}
        </div>
      </fieldset>
      <div className="modal-actions">
        <button type="button" className="btn btn-outline" onClick={onClose}>Cancelar</button>
        <button type="submit" className="btn btn-primary" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </Form>
  );
}

// Pide la URL de autorización y navega (el servidor arma el state firmado).
async function irAOauth(path, avisar, setYendo) {
  setYendo(true);
  try {
    const r = await api(path, { method: 'POST' });
    window.location.assign(r.url);
  } catch (err) {
    avisar(err);
    setYendo(false);
  }
}

function FormMeta({ clienteId, data, elegir, desde, onClose, onGuardado }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const conectada = data?.meta;
  const oauth = CONEXION_UN_CLICK && data?.oauth?.meta;
  // La conexión es de un click: el ID + token a mano queda solo para el admin (o si falta la app de Meta).
  const { usuario } = useAuth();
  const manual = !oauth || usuario?.rol === 'admin';
  const [cuenta, setCuenta] = useState(conectada ? `act_${conectada.adAccountId}` : '');
  const [token, setToken] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [yendo, setYendo] = useState(false);
  const [detalle, setDetalle] = useState(conectada?.ultimoError || '');
  const pendientes = useApi(elegir ? `/clientes/${clienteId}/meta-ads/pendiente` : null);
  const cuentas = pendientes.data?.cuentas || [];
  const [elegida, setElegida] = useState('');
  useEffect(() => { if (cuentas.length && !elegida) setElegida(cuentas[0].id); }, [cuentas, elegida]);

  const conectar = async (body) => {
    if (guardando) return;
    setGuardando(true);
    setDetalle('');
    try {
      avisar(await api(`/clientes/${clienteId}/meta-ads`, { method: 'POST', body: { ...body, desde } }));
      onGuardado();
      onClose();
    } catch (err) {
      setDetalle(err.data?.detalle || '');
      avisar(err);
    }
    setGuardando(false);
  };

  const desconectar = async () => {
    const si = await confirmar({ titulo: 'Desconectar Meta Ads', mensaje: 'Se borra el gasto en anuncios guardado. Podés volver a conectar la cuenta cuando quieras.', boton: 'Desconectar' });
    if (!si) return;
    try { avisar(await api(`/clientes/${clienteId}/meta-ads/desconectar`, { method: 'POST' })); onGuardado(); onClose(); } catch (err) { avisar(err); }
  };

  // Vuelta del OAuth con varias cuentas: elegir cuál.
  if (elegir) {
    return (
      <Form onSubmit={() => conectar({ adAccountId: elegida, pendiente: true })} className="dash-form">
        <h3>Elegí la cuenta publicitaria</h3>
        <p className="dash-form-intro">Tu usuario de Facebook tiene varias cuentas. ¿De cuál traemos el gasto en anuncios?</p>
        {pendientes.loading && !pendientes.data ? <CargaRyu chico texto="Buscando tus cuentas…" />
          : !cuentas.length ? <div className="alert alert-warning">Pasó mucho tiempo desde que conectaste. Volvé a tocar “Conectar con Facebook”.</div>
          : (
            <div className="dash-cuentas" role="radiogroup">
              {cuentas.map(c => (
                <label key={c.id} className={`dash-cuenta ${elegida === c.id ? 'is-activa' : ''}`}>
                  <input type="radio" name="cuenta" value={c.id} checked={elegida === c.id} onChange={() => setElegida(c.id)} />
                  <span><strong>{c.nombre}</strong><small>act_{c.id} · {c.moneda}{c.negocio ? ` · ${c.negocio}` : ''}{c.activa ? '' : ' · inactiva'}</small></span>
                </label>
              ))}
            </div>
          )}
        {detalle && <div className="alert alert-error">{detalle}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={guardando || !elegida}>{guardando ? 'Conectando…' : 'Conectar esta cuenta'}</button>
        </div>
      </Form>
    );
  }

  return (
    <Form onSubmit={() => conectar({ adAccountId: cuenta, token })} className="dash-form">
      <h3>{conectada ? 'Cuenta de Meta Ads' : 'Conectar Meta Ads'}</h3>
      {conectada && (
        <div className={`dash-meta-estado ${conectada.estado === 'error' ? 'is-error' : ''}`}>
          <strong>{conectada.nombreCuenta || `act_${conectada.adAccountId}`}</strong>
          <span>{conectada.moneda} · {conectada.estado === 'error' ? 'con error' : `actualizado ${hace(conectada.ultimaSync) || 'pendiente'}`}{conectada.tokenExpira ? ` · el acceso vence ${fechaLarga(conectada.tokenExpira.slice(0, 10))}` : ''}</span>
        </div>
      )}
      {oauth && (
        <div className="dash-oauth">
          <button type="button" className="btn btn-primary dash-oauth-boton" disabled={yendo} onClick={() => irAOauth(`/clientes/${clienteId}/meta-ads/oauth`, avisar, setYendo)}>
            <Icon name="megaphone" /> {yendo ? 'Abriendo Facebook…' : conectada ? 'Volver a conectar con Facebook' : 'Conectar con Facebook'}
          </button>
          <span className="field-hint">Entrás con tu usuario de Facebook, aceptás los permisos y listo: sirve también para lanzar anuncios desde Meta Ads.</span>
        </div>
      )}
      {manual && <details className="dash-ayuda-token" open={!oauth}>
        <summary>{oauth ? 'Conectar a mano (ID de cuenta + token)' : 'Datos de la cuenta'}</summary>
        <label>
          ID de la cuenta publicitaria
          <input value={cuenta} onChange={e => setCuenta(e.target.value)} placeholder="act_1234567890" autoComplete="off" />
          <span className="field-hint">Está en el Administrador de anuncios, arriba a la izquierda (o en la URL: <code>act=…</code>).</span>
        </label>
        <label>
          Token de acceso {conectada?.tokenPropio && <span className="field-hint">(dejalo vacío para seguir usando el guardado)</span>}
          <input type="password" value={token} onChange={e => setToken(e.target.value)} placeholder={conectada?.tokenPropio ? '••••••••••••' : 'EAAG…'} autoComplete="off" />
        </label>
        <ol>
          <li>Entrá a <strong>business.facebook.com</strong> → Configuración del negocio → <strong>Usuarios del sistema</strong>.</li>
          <li>Creá un usuario del sistema (o usá uno que ya tengas) y asignale tu <strong>cuenta publicitaria</strong> con permiso para ver el rendimiento.</li>
          <li>Tocá <strong>Generar token</strong>, elegí la app, marcá el permiso <code>ads_read</code> y copiá el token (los de usuario del sistema no vencen).</li>
        </ol>
        <div className="modal-actions is-inline">
          <button type="submit" className="btn btn-outline" disabled={guardando || !cuenta.trim()}>{guardando ? 'Probando conexión…' : 'Conectar con estos datos'}</button>
        </div>
      </details>}
      {detalle && <div className="alert alert-error">{detalle}</div>}
      <div className="modal-actions">
        {conectada && <button type="button" className="btn btn-danger-outline dash-desconectar" onClick={desconectar}>Desconectar</button>}
        <button type="button" className="btn btn-outline" onClick={onClose}>Cerrar</button>
      </div>
    </Form>
  );
}

function FormMp({ clienteId, data, onClose, onGuardado }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const conectada = data?.mercadoPago;
  const oauth = CONEXION_UN_CLICK && data?.oauth?.mercadoPago;
  const [token, setToken] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [yendo, setYendo] = useState(false);
  const [detalle, setDetalle] = useState(conectada?.ultimoError || '');

  const guardar = async () => {
    if (guardando) return;
    setGuardando(true);
    setDetalle('');
    try {
      avisar(await api(`/clientes/${clienteId}/mercadopago`, { method: 'POST', body: { token } }));
      onGuardado();
      onClose();
    } catch (err) {
      setDetalle(err.data?.detalle || '');
      avisar(err);
    }
    setGuardando(false);
  };

  const desconectar = async () => {
    const si = await confirmar({ titulo: 'Desconectar Mercado Pago', mensaje: 'Se borran los pagos guardados y la ganancia vuelve a usar el % de comisión de Costos.', boton: 'Desconectar' });
    if (!si) return;
    try { avisar(await api(`/clientes/${clienteId}/mercadopago/desconectar`, { method: 'POST' })); onGuardado(); onClose(); } catch (err) { avisar(err); }
  };

  return (
    <Form onSubmit={guardar} className="dash-form">
      <h3>{conectada ? 'Cuenta de Mercado Pago' : 'Conectar Mercado Pago'}</h3>
      <p className="dash-form-intro">Solo leemos tus cobros: cuánto pagó cada cliente, cuánto se quedó Mercado Pago y cuánto te llegó. No podemos mover plata ni cobrar nada.</p>
      {conectada && (
        <div className={`dash-meta-estado ${conectada.estado === 'error' ? 'is-error' : ''}`}>
          <strong>{conectada.nickname || conectada.email || 'Cuenta conectada'}</strong>
          <span>
            {entero(conectada.pagos)} pagos{conectada.primeraFecha ? ` desde el ${fechaLarga(conectada.primeraFecha)}` : ''} · {conectada.estado === 'error' ? 'con error' : `actualizado ${hace(conectada.ultimaSync) || 'pendiente'}`}
          </span>
        </div>
      )}
      {oauth && (
        <div className="dash-oauth">
          <button type="button" className="btn btn-primary dash-oauth-boton" disabled={yendo} onClick={() => irAOauth(`/clientes/${clienteId}/mercadopago/oauth`, avisar, setYendo)}>
            <Icon name="wallet" /> {yendo ? 'Abriendo Mercado Pago…' : conectada ? 'Volver a conectar con Mercado Pago' : 'Conectar con Mercado Pago'}
          </button>
          <span className="field-hint">Entrás con tu cuenta de Mercado Pago, autorizás y volvés acá.</span>
        </div>
      )}
      <details className="dash-ayuda-token" open={!oauth}>
        <summary>{oauth ? 'Conectar a mano (Access Token)' : 'Access Token de tu cuenta'}</summary>
        <label>
          Access Token de producción
          <input type="password" value={token} onChange={e => setToken(e.target.value)} placeholder="APP_USR-…" autoComplete="off" />
        </label>
        <ol>
          <li>Entrá a <strong>mercadopago.com.ar/developers</strong> con la cuenta de Mercado Pago del negocio (la que recibe los cobros) y tocá <strong>Integraciones</strong>, arriba a la derecha.</li>
          <li>Tocá <strong>Crear aplicación</strong> → <strong>Crear manualmente</strong> (en el panel de integración).</li>
          <li>En <strong>Elegí una solución para integrar</strong> elegí <strong>Checkout Pro</strong> (no “Plataformas de e-commerce”, aunque vendas con Shopify).</li>
          <li>En <strong>Tipo de API</strong> dejá <strong>Preferences</strong>. Ponele un nombre (ej. “Portal”), aceptá los términos y tocá <strong>Crear aplicación</strong>.</li>
          <li>En la aplicación, andá a <strong>Credenciales</strong> → <strong>Producción</strong> → <strong>Activar ambiente de producción</strong>. Completá el rubro y la web del negocio, aceptá la Declaración de Privacidad y los Términos y tocá <strong>Activar</strong>.</li>
          <li>Con <strong>Producción</strong> seleccionado, copiá el <strong>Access Token</strong> (empieza con <code>APP_USR-</code>) y pegalo acá arriba.</li>
        </ol>
        <p className="field-hint">Da igual cómo cobre tu tienda: el token solo sirve para leer los pagos de la cuenta, no se usa para cobrar.</p>
        <div className="modal-actions is-inline">
          <button type="submit" className="btn btn-outline" disabled={guardando || !token.trim()}>{guardando ? 'Probando conexión…' : 'Conectar con este token'}</button>
        </div>
      </details>
      {detalle && <div className="alert alert-error">{detalle}</div>}
      <div className="modal-actions">
        {conectada && <button type="button" className="btn btn-danger-outline dash-desconectar" onClick={desconectar}>Desconectar</button>}
        <button type="button" className="btn btn-outline" onClick={onClose}>Cerrar</button>
      </div>
    </Form>
  );
}
