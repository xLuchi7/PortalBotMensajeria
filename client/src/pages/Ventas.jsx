import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useClienteId } from '../lib/auth.jsx';
import Icon from '../components/Icon.jsx';
import { CargaFlotante, CargaRyu, Empty, ErrorCarga, PageHead, useTitulo } from '../components/ui.jsx';
import { MESES, Periodo, PeriodoFijo, fechaLarga, rangoPrevio, usePeriodo } from '../components/Periodo.jsx';
import VentasDetalle from '../components/VentasDetalle.jsx';
import VentasModal, { MODALES } from '../components/VentasModales.jsx';
import {
  Delta, Destacado, FallaSeccion, MiniCurva, Nota, Numero, Reparto, Seccion, Tarjeta, Tendencia, curva, entero, hace, pct, usd, usdCorto,
} from '../components/VentasBase.jsx';
import { BandaBot, ClientesBot, Envios, Horarios, Origen, PorCobrar, Productos } from '../components/VentasTablero.jsx';
import { useApi } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';
import { plural } from '../lib/format.js';

// Tablero de Ventas: todo lo que vende el negocio en el período elegido (mismo
// filtro que el Dashboard, components/Periodo.jsx), TODO en dólares. Arriba el
// pulso; después la facturación por día al lado de de dónde vino cada dólar y la
// plata por cobrar; el vendedor por WhatsApp (el bot) con sus clientes y los
// carritos; qué se vende y cuándo; cada tienda; pedidos y envíos. Cada número se
// compara con el período anterior de la misma duración y cada "Ver" abre un modal
// (VentasDetalle.jsx para las fuentes, VentasModales.jsx para lo demás) sin salir.
// Una parte aparece solo si esa fuente está conectada.
// Datos: GET /clientes/:id/ventas?desde&hasta (ventasService). Ver docs/FUNCIONES.md › Ventas.

// Canales del gráfico, en el orden de apilado de la paleta validada (styles.css › --canal-*).
const CANALES = [['tiendanube', 'Tiendanube'], ['shopify', 'Shopify'], ['mercadolibre', 'Mercado Libre']];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const AYUDA = {
  titulo: '¿Qué muestra este reporte?',
  contenido: (
    <>
      <p>Junta en una pantalla todo lo que vendés: tus tiendas (Shopify y, si las tenés conectadas, Tiendanube y Mercado Libre), lo que vendió tu asistente por WhatsApp con link de compra y lo que recuperaste de los carritos abandonados.</p>
      <p><strong>Todo está en dólares</strong>: cada venta se pasa con la cotización del día en que se hizo (o con la cotización fija que cargaste en los costos del Dashboard).</p>
      <p>Elegí el período arriba (o tus propias fechas, Desde y Hasta). Cada número se compara con el <strong>período anterior de la misma duración</strong>: verde es que mejoró.</p>
      <p>Tocá <strong>Ver detalle</strong> o <strong>Ver todos</strong>, una parte de una barra o un paso del camino del bot para ver la lista completa, ya filtrada. Solo aparece lo que tenés conectado en <Link to="/integraciones">Integraciones</Link>.</p>
    </>
  ),
};

// ── Página ──────────────────────────────────────────────────────────────────

export default function Ventas() {
  useTitulo('Ventas');
  const clienteId = useClienteId();
  const periodo = usePeriodo('30');
  const { desde, hasta, preset } = periodo;
  const [params, setParams] = useSearchParams();
  const { data, error, loading, cambiando, reload } = useApi(`/clientes/${clienteId}/ventas?desde=${desde}&hasta=${hasta}`);
  // Compras, links y carritos avisan 'pedido'; Tiendanube y Mercado Libre, 'tienda'.
  useEnVivo(['pedido', 'tienda'], reload);
  const controlRef = useRef(null);

  const s = data?.secciones;
  // Mientras se copian los carritos de Shopify, se vuelve a pedir (como Carritos).
  const sincronizando = Boolean(s?.carritos?.sincronizando);
  useEffect(() => {
    if (!sincronizando) return undefined;
    const t = setTimeout(reload, 4000);
    return () => clearTimeout(t);
  }, [sincronizando, data, reload]);

  // El detalle abierto va en la URL (?ver=bot&filtro=enviado): Atrás lo cierra.
  const ver = params.get('ver');
  const abrir = (fuente, filtro = '') => {
    const nuevos = new URLSearchParams(params);
    nuevos.set('ver', fuente);
    if (filtro) nuevos.set('filtro', filtro); else nuevos.delete('filtro');
    setParams(nuevos);
  };
  const cerrar = () => {
    const nuevos = new URLSearchParams(params);
    nuevos.delete('ver');
    nuevos.delete('filtro');
    setParams(nuevos, { replace: true });
  };

  const texto = periodo.texto;
  const ctx = { abrir, vs: rangoPrevio(desde, hasta), texto };
  const t = data?.totales;
  const x = data?.extras;
  const ex = x && !x.error ? x : null;
  const hayAsistente = Boolean(s?.bot || s?.carritos);
  const tiendas = s ? ['shopify', 'tiendanube', 'mercadolibre'].filter(k => s[k]) : [];
  const nada = data && !hayAsistente && !tiendas.length && !s?.envios;
  const conGrafico = Boolean(t?.serie && t.serie.length > 1);
  const conVentasExtra = ex && (ex.productos.length > 0 || ex.horarios.pedidos.some(f => f.some(Boolean)));

  return (
    <div className="ventas-reporte">
      <PageHead icono="trendingUp" titulo="Ventas" ayuda={AYUDA}
                sub="Todo lo que vendiste, en dólares: tus tiendas, lo que vendió tu asistente y lo que falta cobrar." />
      <div className="vr-control" ref={controlRef}>
        <Periodo desde={desde} hasta={hasta} preset={preset} onPreset={periodo.elegirPreset} onFechas={periodo.elegirFechas} />
      </div>
      <PeriodoFijo cabeceraRef={controlRef} preset={preset} desde={desde} hasta={hasta} />
      <CargaFlotante visible={cambiando} detalle={periodo.texto} />

      {data?.sinCotizacion?.length > 0 && (
        <div className="alert alert-warning">No conseguimos la cotización del dólar para {data.sinCotizacion.join(', ')}: esas ventas no se suman hasta que esté.</div>
      )}

      {error && !data ? <div className="card"><ErrorCarga error={error} onReintentar={reload} /></div>
        : !data ? <ReporteCargando />
        : nada ? (
          <div className="card">
            <Empty icono="store" titulo="Conectá tu tienda para ver tus ventas">
              Cuando conectes Shopify, Tiendanube o Mercado Libre en <Link to="/integraciones">Integraciones</Link>, acá vas a ver lo que vendió tu asistente y cada una de tus tiendas.
            </Empty>
          </div>
        ) : (
          <div className={`vr-cuerpo ${cambiando ? 'is-cambiando' : loading ? 'is-recargando' : ''}`}>
            <Kpis t={t} s={s} ex={ex} ctx={ctx} />

            {t && (conGrafico ? (
              <div className="vr-fila vr-fila-grafico">
                <GraficoVentas t={t} ctx={ctx} />
                <div className="vr-columna">
                  <Origen t={t} ctx={ctx} />
                  {(s.bot || ex) && <PorCobrar s={s} x={ex?.porCobrar} ctx={ctx} />}
                </div>
              </div>
            ) : (
              // Sin la serie por día (falta usp_Portal_VentasSerie): las dos tarjetas lado a lado.
              <div className={`vr-fila ${s.bot || ex ? 'vr-fila-dos' : ''}`}>
                <Origen t={t} ctx={ctx} />
                {(s.bot || ex) && <PorCobrar s={s} x={ex?.porCobrar} ctx={ctx} />}
              </div>
            ))}

            {hayAsistente && (
              <Seccion id="vr-asistente" icono="bot" titulo="Tu asistente vende" sub={<>Lo que vendió por WhatsApp, a quién y lo que rescató de las compras que quedaron a medias, <strong>{texto}</strong>.</>}>
                {s.bot && <BandaBot b={s.bot} sh={s.shopify} e={ex?.embudo} delBot={ex?.horarios.delBot} t={t} ctx={ctx} />}
                {(s.carritos || ex) && (
                  <div className={`vr-fila ${s.carritos && ex ? 'vr-fila-dos' : ''}`}>
                    {s.carritos && <Carritos c={s.carritos} ctx={ctx} />}
                    {ex && s.bot && <ClientesBot clientes={ex.clientes} e={ex.embudo} ctx={ctx} />}
                  </div>
                )}
              </Seccion>
            )}

            {(conVentasExtra || x?.error) && (
              <Seccion id="vr-productos" icono="sparkles" titulo="Qué se vende y cuándo" sub={<>Tus productos estrella y los días y horas en que más te compran, <strong>{texto}</strong>.</>}>
                {x?.error ? <FallaSeccion icono="package" titulo="Productos y horarios" /> : (
                  <div className="vr-fila vr-fila-productos">
                    <Productos productos={ex.productos} ctx={ctx} />
                    <Horarios h={ex.horarios} ctx={ctx} />
                  </div>
                )}
              </Seccion>
            )}

            {tiendas.length > 0 && (
              <Seccion id="vr-tiendas" icono="ventas" titulo="Tus tiendas" sub={<>Lo que entró por cada canal de venta, <strong>{texto}</strong>.</>}>
                <div className={`vr-fila vr-fila-tiendas ${tiendas.length === 1 ? 'is-una' : ''}`} style={{ '--n': tiendas.length }}>
                  {tiendas.map(k => <Tienda key={k} clave={k} x={s[k]} carritos={s.carritos} productos={ex?.productos} ctx={ctx} />)}
                </div>
              </Seccion>
            )}

            {s.envios && (
              <Seccion id="vr-envios" icono="truck" titulo="Envíos" sub="Por dónde van las compras que cerró tu asistente: así están hoy, no depende del período.">
                <Envios e={s.envios} ctx={ctx} />
              </Seccion>
            )}
          </div>
        )}

      {ver && data && (MODALES.includes(ver)
        ? <VentasModal tipo={ver} data={data} filtroInicial={params.get('filtro') || ''} texto={texto} onCerrar={cerrar} />
        : <VentasDetalle clienteId={clienteId} fuente={ver} filtroInicial={params.get('filtro') || ''} reporte={s?.[ver]}
                         desde={desde} hasta={hasta} texto={texto} onCerrar={cerrar} />)}
    </div>
  );
}

// ── Números de arriba ───────────────────────────────────────────────────────

// "A este ritmo, diciembre cierra en US$ X" (con el período hasta hoy y 3 días o más del mes).
function Proyeccion({ p }) {
  if (!p || p.dias < 3 || !p.llevas) return null;
  const mes = MESES_LARGOS[Number(p.mes.slice(5, 7)) - 1];
  const anterior = MESES_LARGOS[(Number(p.mes.slice(5, 7)) + 10) % 12];
  return (
    <span className="vr-kpi-proy" data-ayuda={`Llevás ${usd(p.llevas)} en ${p.dias} ${plural(p.dias, 'día')} de ${mes}: a ese ritmo diario, el mes cierra en ${usd(p.proyectado)}.${p.mesAnterior ? ` En ${anterior} facturaste ${usd(p.mesAnterior)}.` : ''}`}>
      <Icon name="target" />
      <span>A este ritmo, {mes} cierra en <b>{usd(p.proyectado)}</b>
        {p.mesAnterior > 0 && <Delta actual={p.proyectado} previo={p.mesAnterior} vs={`todo ${anterior}`} chico />}
      </span>
    </span>
  );
}

// El pulso de Ventas, como el del Dashboard: Facturación en oro lleno (lo que más
// importa, con la proyección del mes) y al lado pedidos, ticket, lo del bot y lo
// recuperado de carritos, cada una con su número, la variación, una línea de
// contexto y su curva al pie. Las del bot y carritos abren su detalle.
function Kpis({ t, s, ex, ctx }) {
  const b = s.bot?.resumen && !s.bot.error ? s.bot : null;
  const c = s.carritos?.resumen && !s.carritos.error ? s.carritos : null;
  const cmp = t?.comparar;
  const dias = t?.serie;
  const canales = t ? t.origen.filter(o => o.monto > 0).length : 0;
  // Ticket de cada día (los días sin pedidos repiten el anterior, para que la curva no se caiga a cero).
  let ultimo = 0;
  const ticketDia = dias?.map((d) => {
    const fac = d.shopify + d.tiendanube + d.mercadolibre;
    if (d.pedidos > 0) ultimo = fac / d.pedidos;
    return { dia: d.dia, valor: ultimo };
  });
  // Productos vendidos (de usp_Portal_VentasExtras): dan contexto a pedidos y compra promedio.
  const unidades = ex?.productos?.length ? ex.productos.reduce((a, p) => a + p.unidades, 0) : 0;
  const porCompra = unidades && t?.pedidos ? (unidades / t.pedidos).toLocaleString('es-AR', { maximumFractionDigits: 1 }) : null;
  const conDias = Boolean(t?.serie && t.serie.length > 1);
  const montoBot = Number(b?.resumen.montoPagado) || 0;
  const montoCarritos = Number(c?.resumen.montoRecuperado) || 0;
  const fichas = [
    t && { clave: 'facturacion', label: 'Facturación', hero: true, valor: t.facturado, formato: usd,
      delta: cmp && [cmp.actual.facturado, cmp.previo.facturado],
      contexto: `${entero(t.pedidos)} ${plural(t.pedidos, 'pedido')}${canales > 1 ? ` en ${canales} canales` : ''}`,
      extra: <Proyeccion p={t.proyeccion} />,
      serie: dias?.map(d => ({ dia: d.dia, valor: d.shopify + d.tiendanube + d.mercadolibre })), abrir: conDias && 'dias',
      ayuda: 'Todo lo que facturaron tus tiendas en el período, en dólares, sin los pedidos cancelados.' },
    t && { clave: 'pedidos', label: 'Pedidos', valor: t.pedidos, formato: entero,
      delta: cmp && [cmp.actual.pedidos, cmp.previo.pedidos],
      contexto: unidades ? `${entero(unidades)} ${plural(unidades, 'producto vendido', 'productos vendidos')}` : 'sin los cancelados',
      serie: dias?.map(d => ({ dia: d.dia, valor: d.pedidos })), abrir: conDias && 'dias', ayuda: 'Pedidos de todas tus tiendas en el período, sin los cancelados.' },
    t && { clave: 'ticket', label: 'Compra promedio', valor: t.ticket, formato: usd,
      delta: cmp && [cmp.actual.ticket, cmp.previo.ticket], contexto: porCompra ? `${porCompra} ${porCompra === '1' ? 'producto' : 'productos'} por compra` : 'por pedido',
      serie: ticketDia, ayuda: 'Lo que gasta, en promedio, cada compra: la facturación dividida por los pedidos. Subirla (combos, envío gratis desde cierto monto, que el bot ofrezca algo más) es la forma más barata de vender más.' },
    b && { clave: 'bot', label: 'Vendió el bot', valor: montoBot, formato: usd, marca: 'bot', tono: 'verde', abrir: 'bot',
      delta: b.serie && [montoBot, b.serie.previo],
      contexto: `${b.resumen.pagados} ${plural(b.resumen.pagados, 'venta')}${t?.facturado ? ` · ${pct(montoBot, t.facturado)}% del total` : ''}`,
      serie: b.serie?.serie },
    c && { clave: 'carritos', label: 'Recuperaste', valor: montoCarritos, formato: usd, marca: 'shoppingCart', tono: 'rosa', abrir: 'carritos',
      delta: c.serie && [montoCarritos, c.serie.previo],
      contexto: `${c.resumen.recuperados} de ${c.resumen.abandonados} ${plural(c.resumen.abandonados, 'carrito')}`,
      serie: c.serie?.serie },
  ].filter(Boolean);

  return (
    <div className="vr-kpis" style={{ '--n': fichas.length - (t ? 1 : 0) }}>
      {fichas.map((f, i) => {
        const Raiz = f.abrir ? 'button' : 'div';
        return (
          <Raiz key={f.clave} type={f.abrir ? 'button' : undefined} onClick={f.abrir ? () => ctx.abrir(f.abrir) : undefined}
                className={`vr-kpi ${f.hero ? 'is-hero' : ''} ${f.tono ? `is-${f.tono}` : ''} ${f.abrir ? 'is-click' : ''}`} style={{ '--i': i }}
                data-ayuda={f.ayuda} data-ayuda-pie={f.abrir ? (f.abrir === 'dias' ? 'Tocá para verlo día por día.' : 'Tocá para ver el detalle.') : undefined}>
            {f.marca && <Icon name={f.marca} className="vr-kpi-marca" />}
            <span className="vr-kpi-label">
              {f.label}
              {f.abrir && <span className="vr-kpi-ver" aria-hidden="true">Ver <Icon name="arrowRight" /></span>}
            </span>
            <strong className="vr-kpi-valor"><Numero valor={f.valor} formato={f.formato} /></strong>
            <span className="vr-kpi-sub">
              {f.delta && <Delta actual={f.delta[0]} previo={f.delta[1]} vs={ctx.vs} plano />}
              <span className="vr-kpi-contexto">{f.contexto}</span>
            </span>
            {f.extra}
            {f.serie ? <MiniCurva serie={f.serie} /> : <span className="vr-kpi-curva is-vacia" />}
          </Raiz>
        );
      })}
    </div>
  );
}

// ── Facturación por día ─────────────────────────────────────────────────────

// Escala del eje: 1, 2 o 5 × 10^k, para que las rayas caigan en números redondos.
function pasoLindo(max, lineas = 4) {
  const crudo = Math.max(1, max) / lineas;
  const base = 10 ** Math.floor(Math.log10(crudo));
  const paso = [1, 2, 5, 10].map(m => m * base).find(p => p >= crudo) || base * 10;
  return Math.max(1, Math.round(paso));
}

function inicioSemana(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

// Con muchos días, las barras se juntan por semana (hasta ~6 meses) o por mes.
function agrupar(serie) {
  const n = serie.length;
  const modo = n <= 62 ? 'dia' : n <= 190 ? 'semana' : 'mes';
  const grupos = [];
  for (const d of serie) {
    const clave = modo === 'dia' ? d.dia : modo === 'semana' ? inicioSemana(d.dia) : d.dia.slice(0, 7);
    let g = grupos[grupos.length - 1];
    if (!g || g.clave !== clave) {
      g = { clave, desde: d.dia, hasta: d.dia, shopify: 0, tiendanube: 0, mercadolibre: 0, bot: 0, anterior: 0 };
      grupos.push(g);
    }
    g.hasta = d.dia;
    for (const k of ['shopify', 'tiendanube', 'mercadolibre', 'bot', 'anterior']) g[k] += d[k] || 0;
  }
  for (const g of grupos) g.total = g.shopify + g.tiendanube + g.mercadolibre;
  return { modo, grupos };
}

const etiquetaX = (g, modo) => (modo === 'mes' ? MESES[Number(g.clave.slice(5, 7)) - 1] : `${Number(g.desde.slice(8))}/${Number(g.desde.slice(5, 7))}`);
function tituloGrupo(g, modo) {
  if (modo === 'dia') return fechaLarga(g.desde);
  if (modo === 'semana') return `Semana del ${fechaLarga(g.desde)}`;
  return `${MESES[Number(g.clave.slice(5, 7)) - 1]} ${g.clave.slice(0, 4)}`;
}

// Barras apiladas por tienda (en dólares), la línea verde de lo que vendió el bot
// (que ya está adentro de Shopify) y la línea punteada del período anterior, para
// ver la diferencia sin leer porcentajes. Leyenda con el total de cada una y el
// detalle del día al pasar el mouse; "Ver día por día" abre la tabla.
function GraficoVentas({ t, ctx }) {
  const [hover, setHover] = useState(null);
  const enOrigen = clave => t.origen.some(o => o.clave === clave || (clave === 'shopify' && o.clave === 'bot'));
  const canales = CANALES.filter(([k]) => enOrigen(k));
  const conBot = t.serie[0].bot != null && t.origen.some(o => o.clave === 'bot');
  const conAnterior = t.serie.some(d => d.anterior > 0);
  const { modo, grupos } = agrupar(t.serie);
  const n = grupos.length;
  const paso = pasoLindo(Math.max(...grupos.map(g => Math.max(g.total, g.bot, conAnterior ? g.anterior : 0)), 1));
  const tope = paso * 4;
  const cada = Math.max(1, Math.ceil(n / 8));
  const total = grupos.reduce((a, g) => a + g.total, 0);
  const mejor = grupos.reduce((m, g, i) => (g.total > grupos[m].total ? i : m), 0);
  const sumaDe = k => grupos.reduce((a, g) => a + g[k], 0);
  const punto = (g, i, k) => [((i + 0.5) / n) * 100, 100 - (g[k] / tope) * 100];
  const lineaBot = conBot ? curva(grupos.map((g, i) => punto(g, i, 'bot'))) : null;
  const lineaAnterior = conAnterior ? curva(grupos.map((g, i) => punto(g, i, 'anterior'))) : null;
  const titulo = modo === 'dia' ? 'Facturación por día' : modo === 'semana' ? 'Facturación por semana' : 'Facturación por mes';
  const h = hover != null ? grupos[hover] : null;

  return (
    <section className="card vr-grafico" aria-labelledby="vr-grafico-titulo">
      <header className="vr-grafico-head">
        <div>
          <h3 id="vr-grafico-titulo">{titulo}</h3>
          <p>
            <strong className="vr-grafico-total"><Numero valor={total} formato={usd} /></strong> {ctx.texto}
            {grupos[mejor].total > 0 && <span className="vr-grafico-mejor"> · {modo === 'dia' ? 'mejor día' : modo === 'semana' ? 'mejor semana' : 'mejor mes'}: {tituloGrupo(grupos[mejor], modo)} ({usd(grupos[mejor].total)})</span>}
          </p>
        </div>
        <button type="button" className="btn btn-outline btn-sm vr-ver" onClick={() => ctx.abrir('dias')}>Ver día por día <Icon name="arrowRight" /></button>
      </header>
      <ul className="vr-grafico-leyenda">
        {canales.map(([k, nombre]) => (
          <li key={k} className={`canal-${k}`}><i aria-hidden="true" />{nombre}<strong>{usd(sumaDe(k))}</strong></li>
        ))}
        {conBot && <li className="canal-bot is-linea" data-ayuda="Ya está sumado dentro de Shopify"><i aria-hidden="true" />Vendió el bot<strong>{usd(sumaDe('bot'))}</strong></li>}
        {conAnterior && <li className="is-anterior" data-ayuda={`Lo que facturaste ${ctx.vs}, día por día`}><i aria-hidden="true" />Período anterior<strong>{usd(sumaDe('anterior'))}</strong></li>}
      </ul>
      <div className="vr-grafico-cuerpo" onMouseLeave={() => setHover(null)}>
        <div className="vr-grafico-eje" aria-hidden="true">
          {[4, 3, 2, 1, 0].map(k => <span key={k} style={{ bottom: `${(k / 4) * 100}%` }}>{`US$${k ? usdCorto(paso * k) : '0'}`}</span>)}
        </div>
        <div className="vr-grafico-plot" style={{ '--n': n }} role="img"
             aria-label={`${titulo} ${ctx.texto}, en dólares: ${canales.map(([k, nombre]) => `${nombre} ${usd(sumaDe(k))}`).join(', ')}`}>
          {[1, 2, 3, 4].map(k => <i key={k} className="vr-grafico-raya" style={{ bottom: `${(k / 4) * 100}%` }} aria-hidden="true" />)}
          {grupos.map((g, i) => (
            <div key={g.clave} className={`vr-grafico-col ${hover === i ? 'is-hover' : ''} ${hover != null && hover !== i ? 'is-atenuada' : ''} ${i === mejor && g.total > 0 ? 'is-mejor' : ''}`}
                 onMouseEnter={() => setHover(i)}>
              {i === mejor && g.total > 0 && (
                <span className={`vr-grafico-mejor-marca ${i < 2 ? 'is-inicio' : i > n - 3 ? 'is-fin' : ''}`} style={{ bottom: `${(g.total / tope) * 100}%` }} aria-hidden="true">
                  {modo === 'dia' ? 'Mejor día' : modo === 'semana' ? 'Mejor semana' : 'Mejor mes'}
                </span>
              )}
              <div className="vr-grafico-pila" style={{ height: `${(g.total / tope) * 100}%`, '--i': i }}>
                {canales.map(([k]) => g[k] > 0 && <span key={k} className={`canal-${k}`} style={{ flexGrow: g[k] }} />)}
              </div>
              {(i % cada === 0 || i === n - 1) && <small className="vr-grafico-x">{etiquetaX(g, modo)}</small>}
            </div>
          ))}
          {lineaAnterior && (
            <svg className="vr-grafico-anterior" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path d={lineaAnterior} vectorEffect="non-scaling-stroke" />
            </svg>
          )}
          {lineaBot && (
            <svg className="vr-grafico-bot" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path d={lineaBot} vectorEffect="non-scaling-stroke" />
            </svg>
          )}
          {h && conBot && h.bot > 0 && (
            <span className="vr-grafico-punto" style={{ left: `${((hover + 0.5) / n) * 100}%`, bottom: `${(h.bot / tope) * 100}%` }} aria-hidden="true" />
          )}
          {h && (
            // Al costado de la columna (a la derecha en la primera mitad), sin taparla.
            <div className={`vr-grafico-tip ${hover >= n / 2 ? 'is-izq' : ''}`} style={{ left: `${((hover + (hover >= n / 2 ? 0 : 1)) / n) * 100}%` }}>
              <b>{tituloGrupo(h, modo)}</b>
              {canales.map(([k, nombre]) => <span key={k} className={`canal-${k}`}><i aria-hidden="true" />{nombre}<strong>{usd(h[k])}</strong></span>)}
              <span className="vr-grafico-tip-total">Total<strong>{usd(h.total)}</strong></span>
              {conBot && <span className="canal-bot is-linea"><i aria-hidden="true" />De eso, el bot<strong>{usd(h.bot)}</strong></span>}
              {conAnterior && <span className="is-anterior"><i aria-hidden="true" />Período anterior<strong>{usd(h.anterior)}</strong></span>}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

// ── Carritos abandonados ────────────────────────────────────────────────────

// Embudo de tres pasos: cada barra proporcional al primero, con el % que llegó.
// Los carritos abandonados en una dona: recuperados en oro rosa (con brillo), los que
// recibieron el link en plata (en espera) y el resto en gris. Al centro, el % recuperado;
// al pasar por una parte (o su fila) muestra esa parte. Tocarla abre el detalle filtrado.
function Rescate({ r, monto, onParte }) {
  const [activa, setActiva] = useState(null);
  const total = r.abandonados || 0;
  if (!total) return null;
  const recuperados = r.recuperados || 0;
  const conLink = Math.max(0, (r.enviados || 0) - recuperados);
  const sinLink = Math.max(0, total - recuperados - conLink);
  const partes = [
    { clave: 'recuperado', clase: 'is-rec', valor: recuperados, texto: plural(recuperados, 'recuperado', 'recuperados'), extra: recuperados ? usd(monto) : null },
    { clave: 'enviado', clase: 'is-link', valor: conLink, texto: plural(conLink, 'recibió el link', 'recibieron el link') },
    { clave: 'sin', clase: 'is-sin', valor: sinLink, texto: plural(sinLink, 'no recibió el link', 'no recibieron el link') },
  ];
  // Cada parte con un mínimo visible (6%) y un hueco entre parte y parte.
  const visibles = partes.filter(p => p.valor > 0);
  const hueco = visibles.length > 1 ? 1.4 : 0;
  const crudas = visibles.map(p => Math.max(6, (p.valor / total) * 100));
  const escala = 100 / crudas.reduce((x, v) => x + v, 0);
  let acumulado = 0;
  const arcos = visibles.map((p, i) => {
    const f = crudas[i] * escala;
    const arco = { ...p, largo: Math.max(0.5, f - hueco), desde: acumulado + hueco / 2 };
    acumulado += f;
    return arco;
  });
  const sel = partes.find(p => p.clave === activa);
  const abrir = clave => onParte(clave === 'sin' ? '' : clave);
  return (
    <div className="vr-rescate">
      <div className={`vr-rescate-dona ${sel ? 'con-activa' : ''}`}>
        <svg viewBox="0 0 200 200" role="img"
             aria-label={`${total} carritos abandonados: ${recuperados} recuperados, ${conLink} con el link enviado y ${sinLink} sin link`}>
          <defs>
            <linearGradient id="vr-rosa-metal" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" style={{ stopColor: 'var(--oro-rosa-claro)' }} />
              <stop offset="55%" style={{ stopColor: 'var(--oro-rosa)' }} />
              <stop offset="100%" style={{ stopColor: 'var(--oro-rosa-hondo)' }} />
            </linearGradient>
          </defs>
          <circle className="vr-dona-pista" cx="100" cy="100" r="80" />
          {arcos.map((a, i) => (
            <circle key={a.clave} className={`vr-dona-arco ${a.clase} ${activa === a.clave ? 'is-activa' : ''}`} cx="100" cy="100" r="80"
                    pathLength="100" transform="rotate(-90 100 100)"
                    style={{ strokeDasharray: `${a.largo} ${100 - a.largo}`, strokeDashoffset: -a.desde, '--i': i }}
                    onMouseEnter={() => setActiva(a.clave)} onMouseLeave={() => setActiva(null)} onClick={() => abrir(a.clave)} />
          ))}
        </svg>
        <div className="vr-rescate-centro" aria-hidden="true">
          {sel ? (
            <>
              <strong className={sel.clase}>{entero(sel.valor)}</strong>
              <span>{sel.texto}</span>
              <small>{pct(sel.valor, total)}% de {entero(total)}</small>
            </>
          ) : (
            <>
              <strong className="is-rec">{pct(recuperados, total)}%</strong>
              <span>{plural(recuperados, 'recuperado', 'recuperados')}</span>
              <small>{entero(recuperados)} de {entero(total)} carritos</small>
            </>
          )}
        </div>
      </div>
      <ul className="vr-rescate-leyenda">
        {partes.map(p => (
          <li key={p.clave} className={`${p.clase} ${activa === p.clave ? 'is-activa' : ''}`}>
            <button type="button" onClick={() => abrir(p.clave)} disabled={!p.valor}
                    onMouseEnter={() => setActiva(p.valor ? p.clave : null)} onMouseLeave={() => setActiva(null)}>
              <i aria-hidden="true" />
              <strong>{entero(p.valor)}</strong>
              <span>{p.texto}</span>
              {p.extra && <b>{p.extra}</b>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Carritos({ c, ctx }) {
  const ver = filtro => ctx.abrir('carritos', filtro);
  if (c.error) return <FallaSeccion icono="shoppingCart" titulo="Carritos abandonados" onDetalle={() => ver()} />;
  const r = c.resumen;
  const recupera = r.recuperados > 0;
  const monto = Number(r.montoRecuperado) || 0;
  return (
    <Tarjeta icono="shoppingCart" titulo="Carritos abandonados" sub="Compras que quedaron sin pagar en Shopify" tono="rosa" onDetalle={() => ver()} className={`vr-hero ${recupera ? 'is-vende' : ''}`}>
      <Destacado chico etiqueta={`Recuperaste ${ctx.texto}`} valor={monto}
                 delta={c.serie && <Delta actual={monto} previo={c.serie.previo} vs={ctx.vs} />}
                 bajada={recupera
                   ? <><strong>{r.recuperados} {plural(r.recuperados, 'carrito recuperado', 'carritos recuperados')}</strong>{r.enviados ? <> · {pct(r.recuperados, r.enviados)}% de los links que mandamos</> : null}</>
                   : r.abandonados ? <>Quedaron <strong>{usd(r.montoAbandonado)}</strong> en {r.abandonados} {plural(r.abandonados, 'carrito abandonado', 'carritos abandonados')}.</>
                   : <>No hubo carritos abandonados en este período.</>} />
      {c.sincronizando && <CargaRyu chico texto="Trayendo carritos de Shopify…" />}
      <Rescate r={r} monto={monto} onParte={ver} />
      {(r.pendientes > 0 || r.compraronSolos > 0) && (
        <div className="vr-fichitas">
          {r.pendientes > 0 && (
            <button type="button" className="vr-fichita is-celeste" onClick={() => ver('pendiente')}>
              <span className="vr-fichita-icono" aria-hidden="true"><Icon name="clock" /></span>
              <strong>{entero(r.pendientes)}</strong>
              <span>{plural(r.pendientes, 'espera su link', 'esperan su link')}</span>
              <small>{plural(r.pendientes, 'Todavía no se lo mandamos', 'Todavía no se los mandamos')}</small>
              <Icon name="arrowRight" className="vr-fichita-flecha" />
            </button>
          )}
          {r.compraronSolos > 0 && (
            <button type="button" className="vr-fichita is-verde" onClick={() => ver('compro_solo')}>
              <span className="vr-fichita-icono" aria-hidden="true"><Icon name="checkCircle" /></span>
              <strong>{entero(r.compraronSolos)}</strong>
              <span>{plural(r.compraronSolos, 'compró solo', 'compraron solos')}</span>
              <small>{plural(r.compraronSolos, 'Volvió sin que le mandemos nada', 'Volvieron sin que les mandemos nada')}</small>
              <Icon name="arrowRight" className="vr-fichita-flecha" />
            </button>
          )}
        </div>
      )}
      {!c.activo && (
        <div className="vr-notas">
          <Nota to="/carritos-abandonados" icono="alertTriangle" tono="is-aviso">La recuperación automática está apagada: prendela para mandar los links solos</Nota>
        </div>
      )}
    </Tarjeta>
  );
}

// ── Cada tienda ─────────────────────────────────────────────────────────────

const TIENDA = {
  shopify: { nombre: 'Shopify', icono: 'receipt', tono: 'oro' },
  tiendanube: { nombre: 'Tiendanube', icono: 'shoppingBag', tono: 'azul' },
  mercadolibre: { nombre: 'Mercado Libre', icono: 'store', tono: 'magenta' },
};

// Una tarjeta por tienda en tres zonas: los números (y lo más vendido ahí), la
// curva por día, y de dónde vinieron los pedidos + cómo quedaron (Shopify). Con
// una sola tienda va a lo ancho; con varias, las zonas se apilan.
function Tienda({ clave, x, carritos, productos, ctx }) {
  const cfg = TIENDA[clave];
  const ver = () => ctx.abrir(clave);
  if (x.error) return <FallaSeccion icono={cfg.icono} titulo={cfg.nombre} onDetalle={ver} />;
  const shopify = clave === 'shopify';
  const r = x.resumen;
  const monto = shopify ? Number(r.facturado) || 0 : x.monto;
  const ventas = shopify ? Math.max(0, r.pedidos - r.cancelados) : x.ventas;
  const ventasPrevio = shopify ? x.serie?.pedidosPrevio : x.serie?.ventasPrevio;
  const ventasSerie = shopify ? x.serie?.pedidos : x.serie?.ventas;
  const sub = shopify
    ? (x.sync?.ultimaSync ? `Todos los canales · actualizado ${hace(x.sync.ultimaSync)}` : 'Todos los canales')
    : x.cuenta;
  const conCurva = x.serie?.serie?.length > 1;
  const estrellas = (productos || []).filter(p => p.canales?.[clave] > 0)
    .sort((a, b) => b.canales[clave] - a.canales[clave]).slice(0, 3);

  // De dónde vinieron los pedidos de Shopify: el bot, los carritos que recuperamos y el resto.
  const bot = shopify ? Number(r.facturadoBot) || 0 : 0;
  const recuperado = shopify && carritos && !carritos.error ? Math.min(Number(carritos.resumen.montoRecuperado) || 0, Math.max(0, monto - bot)) : 0;
  const origen = shopify && monto > 0 ? [
    { clave: 'bot', label: 'Los vendió tu asistente', valor: bot, clase: 'vr-t-verde', icono: 'bot', abrir: ['shopify', 'bot'] },
    { clave: 'carritos', label: 'Carritos que recuperamos', valor: recuperado, clase: 'vr-t-rosa', icono: 'shoppingCart', abrir: ['carritos', 'recuperado'] },
    { clave: 'directo', label: 'Directo en la tienda', valor: Math.max(0, monto - bot - recuperado), clase: 'vr-t-oro', icono: 'store', abrir: ['shopify', ''] },
  ].filter(p => p.valor > 0) : [];
  const estados = shopify && r.pedidos > 0 ? [
    { clave: 'pagado', label: 'Pagados', valor: r.pagados || 0, tono: 'verde' },
    { clave: 'pendiente', label: 'Esperan el pago', valor: r.pendientes || 0, tono: 'celeste' },
    { clave: 'cancelado', label: 'Cancelados', valor: r.cancelados || 0, tono: 'rojo' },
  ] : [];

  return (
    <Tarjeta icono={cfg.icono} titulo={x.nombre || cfg.nombre} sub={sub} tono={cfg.tono} onDetalle={ver} className="vr-tienda">
      {shopify && x.sync?.error && <div className="alert alert-warning">La última actualización con Shopify falló: {x.sync.error}</div>}
      {x.aviso && <div className="alert alert-error">{x.aviso} <Link to="/integraciones">Revisar la conexión</Link></div>}
      <div className="vr-tienda-cuerpo">
        <div className="vr-tienda-numeros">
          <Destacado chico etiqueta="Facturaste" valor={monto}
                     delta={x.serie && <Delta actual={monto} previo={x.serie.previo} vs={ctx.vs} />}
                     bajada={<>
                       <strong>{entero(ventas)} {plural(ventas, shopify ? 'pedido' : 'venta')}</strong>
                       {ventasSerie && <> <Delta actual={ventasSerie.reduce((a, p) => a + p.valor, 0)} previo={ventasPrevio} vs={ctx.vs} chico /></>}
                       {ventas > 0 && <> · compra promedio {usd(monto / ventas)}</>}
                     </>} />
          {estrellas.length > 0 && (
            <div className="vr-tienda-estrellas">
              <small>Lo que más salió acá</small>
              <ol>
                {estrellas.map((p, i) => (
                  <li key={p.nombre}>
                    <button type="button" onClick={() => ctx.abrir('productos', p.nombre)} data-ayuda={p.nombre}>
                      <span className="vr-tienda-puesto">{i + 1}</span>
                      <span className="vr-tienda-producto">{p.nombre}</span>
                      <strong>{usd(p.canales[clave])}</strong>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>

        {(conCurva || estados.length > 0) && <div className="vr-tienda-curva">
          {conCurva && (
            <div>
              <small className="vr-tienda-rotulo">Facturado por día</small>
              <Tendencia serie={x.serie.serie} formato={usd} tono={cfg.tono} alto={120} nombre={`Facturado en ${cfg.nombre} por día`} />
            </div>
          )}
          {estados.length > 0 && (
            <div className="vr-tienda-estados">
              <small className="vr-tienda-rotulo">Cómo quedaron los pedidos</small>
              <ul>
                {estados.map(e => (
                  <li key={e.clave} className={`is-${e.tono}`}>
                    <button type="button" onClick={() => ctx.abrir('shopify', e.clave)} disabled={!e.valor}>
                      <strong>{entero(e.valor)}</strong>
                      <span>{e.label}</span>
                      <small>{pct(e.valor, r.pedidos)}%</small>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>}

        {origen.length > 0 && (
          <div className="vr-tienda-origen">
            <small className="vr-tienda-rotulo">De dónde vinieron</small>
            <Reparto nombre={`Facturación de ${cfg.nombre} por origen`} partes={origen} formato={usd} onParte={p => ctx.abrir(...p.abrir)} />
            {bot + recuperado > 0 && (
              <p className="vr-tienda-frase">
                <Icon name="sparkles" />
                <span>Tu asistente {recuperado > 0 ? 'y los carritos recuperados trajeron' : 'trajo'} <strong>{pct(bot + recuperado, monto)}%</strong> de lo que facturó {cfg.nombre}: <strong>{usd(bot + recuperado)}</strong> que sin el bot no estaban.</span>
              </p>
            )}
          </div>
        )}
      </div>
      {x.preguntasSinResponder > 0 && (
        <Nota to="/tiendas?ver=preguntas" icono="messageQuestion" tono="is-aviso">{x.preguntasSinResponder} {plural(x.preguntasSinResponder, 'pregunta', 'preguntas')} sin responder en tus publicaciones</Nota>
      )}
    </Tarjeta>
  );
}

// Mientras carga la primera vez: la forma del tablero (pulso, gráfico, columna y la banda del bot).
function ReporteCargando() {
  return (
    <div className="vr-cuerpo" aria-busy="true">
      <div className="vr-kpis" style={{ '--n': 4 }}>
        {[0, 1, 2, 3, 4].map(i => (
          <div key={i} className={`vr-kpi ${i ? '' : 'is-hero'}`}>
            <span className="skeleton" style={{ width: '45%' }} />
            <span className="skeleton skeleton-num" />
            <span className="skeleton" style={{ width: '70%', marginTop: '0.4rem' }} />
            <span className="vr-kpi-curva is-vacia" style={{ height: '2.6rem' }} />
          </div>
        ))}
      </div>
      <div className="vr-fila vr-fila-grafico">
        <div className="card vr-grafico vr-cargando"><span className="skeleton" style={{ width: '30%' }} /><span className="skeleton vr-skeleton-grafico" /></div>
        <div className="vr-columna">
          <div className="card vr-card vr-cargando"><span className="skeleton" style={{ width: '55%' }} /><span className="skeleton" style={{ height: '14px' }} /><span className="skeleton" style={{ width: '80%' }} /><span className="skeleton" style={{ width: '70%' }} /></div>
          <div className="card vr-card vr-cargando"><span className="skeleton" style={{ width: '45%' }} /><span className="skeleton skeleton-num" /><span className="skeleton" style={{ width: '85%' }} /></div>
        </div>
      </div>
      <div className="card vr-card vr-cargando vr-banda"><span className="skeleton" style={{ width: '25%' }} /><span className="skeleton vr-skeleton-banda" /></div>
    </div>
  );
}
