import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useClienteId } from '../lib/auth.jsx';
import AprendizajeForm from './AprendizajeForm.jsx';
import Icon from './Icon.jsx';
import { ErrorCarga } from './ui.jsx';
import { iniciales, plata, plural, tono } from '../lib/format.js';

// Lo que hizo el asistente por el negocio (antes era la página de Inicio; ahora
// vive dentro del Dashboard). Los datos vienen de GET /clientes/:id/inicio?dias=7|30
// y los pide Dashboard.jsx. Acá están la sección "Tu asistente" (lo que hizo,
// gráfico, lo que necesita atención y lo que te piden y no tenés), el checklist
// de arranque y las piezas de la cabecera (frase de hoy y estado en vivo).

const DIAS_SEMANA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MINUTOS_POR_RESPUESTA = 1; // estimación conservadora para "tiempo ahorrado"

const entero = n => Math.round(n).toLocaleString('es-AR');
const pct = (x, dec = 1) => `${(x * 100).toLocaleString('es-AR', { maximumFractionDigits: x * 100 >= 10 ? 0 : dec })}%`;

// Métricas que pueden ir en las tarjetas y en el gráfico. `serie` es la columna
// de la serie diaria que se usa para el mini-gráfico y las barras.
const METRICAS = {
  chats: { label: 'Conversaciones', corto: 'Chats', icono: 'message', serie: 'chats', formato: entero, eje: entero,
           ayuda: 'Personas distintas que escribieron en el período.' },
  respuestasBot: { label: 'Respuestas del bot', corto: 'Respuestas', icono: 'bot', serie: 'respuestas', formato: entero, eje: entero,
                   ayuda: 'Mensajes que el bot contestó solo, sin que intervengas.' },
  // Ventas del bot: la plata en las barras y la cantidad (`cantidad`) en el encabezado y el hover.
  vendido: { label: 'Ventas del bot', corto: 'Ventas', icono: 'wallet', serie: 'vendido', cantidad: 'ventas', formato: n => dineroUsd(n), eje: n => compacto(n),
             ayuda: 'Plata que entró por las ventas pagadas con el link del bot. Los links sin comprar no cuentan.' },
  nuevos: { label: 'Contactos nuevos', icono: 'userPlus', serie: 'nuevos', formato: entero, eje: entero,
            ayuda: 'Números que le escribieron a tu negocio por primera vez.' },
  consultas: { label: 'Productos consultados', corto: 'Consultas', icono: 'search', serie: 'consultas', formato: entero, eje: entero,
               ayuda: 'Veces que alguien preguntó por un producto de tu catálogo.' },
};

// Período del resumen en palabras. Si el asistente arrancó dentro del período no
// hay período anterior con qué comparar: se ocultan las variaciones y los
// mini-gráficos, y el gráfico empieza el día que arrancó.
// `periodo`: el período elegido en palabras ("en los últimos 7 días", "hoy"…). Si el
// servidor no pudo usar el rango (falta el SQL del 2026-12-01) dice sus 7 o 30 días.
export function periodoResumen(data, periodo) {
  const desde = data?.desde || null;
  const sinHistoria = !!data && (!desde || desde >= data.serie[0].dia);
  const recorte = sinHistoria && desde ? desde : null;
  const propio = data && !data.rango ? `en los últimos ${data.dias} días` : periodo;
  const texto = recorte ? `desde el ${etiquetaDia(recorte, false)}` : propio;
  return { sinHistoria, recorte, desde, texto };
}

// ── Sección "Tu asistente" ──────────────────────────────────────────────────
// Arriba, lo que vendió (o a cuántos atendió) junto al gráfico por día; abajo, en
// una tira, el trabajo que hizo. Lo que pide acción va en "Para resolver".

export function SeccionAsistente({ data, error, reload, periodo: periodoElegido, base }) {
  const { sinHistoria, recorte, desde, texto: periodo } = periodoResumen(data, periodoElegido);
  // Con ventas del bot (links de compra), el gráfico arranca en lo vendido por día.
  const metricasGrafico = data && data.conVentas ? ['vendido', 'chats', 'respuestasBot'] : ['chats', 'respuestasBot', 'consultas'];

  return (
    <section className="ryu-seccion" aria-labelledby="seccion-asistente">
      <div className="ryu-seccion-head">
        <span className="ryu-seccion-sello" aria-hidden="true"><Icon name="bot" /></span>
        <div className="ryu-seccion-titulo">
          <h2 id="seccion-asistente">Tu asistente</h2>
          <p>
            {sinHistoria && desde
              ? <>Arrancó el <strong>{etiquetaDia(desde, false)}</strong>: las comparaciones aparecen cuando haya un período anterior.</>
              : data && !data.rango ? <>Lo que atendió y vendió <strong>{periodo}</strong>.</> : <>Lo que atendió y vendió por vos.</>}
          </p>
        </div>
      </div>

      {error && !data ? <div className="card"><ErrorCarga error={error} onReintentar={reload} /></div> : (
        <>
          <div className="ryu-grilla asist-grilla">
            <Logros data={data} periodo={periodo} comparar={!sinHistoria} base={base} />
            <Grafico serie={data ? (recorte ? data.serie.filter(s => s.dia >= recorte) : data.serie) : null}
                     periodo={periodo} metricas={metricasGrafico} inicial="vendido" kpis={data?.kpis} moneda={data?.moneda} />
          </div>
          <Trabajo data={data} />
        </>
      )}
    </section>
  );
}

// ── Sección "Para resolver" ─────────────────────────────────────────────────
// Lo que espera algo de vos: chats sin responder, reclamos y compras sin pagar,
// y lo que te piden y no tenés (para reponer o enseñarle al bot).

export function SeccionResolver({ data, error, reload, periodo: periodoElegido, cliente, base }) {
  const { texto: periodo } = periodoResumen(data, periodoElegido);
  return (
    <section className="ryu-seccion" aria-labelledby="seccion-resolver">
      <div className="ryu-seccion-head">
        <span className="ryu-seccion-sello" aria-hidden="true"><Icon name="inbox" /></span>
        <div className="ryu-seccion-titulo">
          <h2 id="seccion-resolver">Para resolver</h2>
          <p>Lo que espera una respuesta tuya y lo que te piden y no tenés.</p>
        </div>
      </div>
      {error && !data ? <div className="card"><ErrorCarga error={error} onReintentar={reload} /></div> : (
        <div className="ryu-grilla resolver-grilla">
          <Atencion atencion={data?.atencion} base={base} botApagado={cliente?.botActivo === false} moneda={data?.moneda} />
          <MasBuscado datos={data?.masBuscado} cargando={!data} periodo={periodo} base={base} />
        </div>
      )}
    </section>
  );
}

// ── Piezas de la cabecera ────────────────────────────────────────────────────

export function saludo() {
  const h = new Date().getHours();
  if (h >= 5 && h < 13) return 'Buen día';
  if (h >= 13 && h < 20) return 'Buenas tardes';
  return 'Buenas noches';
}

export function duracion(min) {
  if (min < 60) return `${Math.round(min)} min`;
  const h = min / 60;
  return `${h < 10 ? h.toLocaleString('es-AR', { maximumFractionDigits: 1 }) : Math.round(h)} h`;
}

function segundos(s) {
  if (s < 60) return `${Math.max(1, s)} seg`;
  return `${Math.round(s / 60)} min`;
}

// Porcentaje de mensajes que llegaron de noche (21 a 9 hs) o en domingo.
function fueraDeHorario(calor) {
  let total = 0;
  let fuera = 0;
  calor.forEach((fila, dow) => fila.forEach((n, h) => {
    total += n;
    if (dow === 6 || h < 9 || h >= 21) fuera += n;
  }));
  return total >= 10 ? Math.round((fuera / total) * 100) : null;
}

// Lo que pasó hoy, en una frase.
export function FraseHoy({ cliente, data }) {
  const hoy = data?.hoy;
  if (!hoy) return <span className="skeleton skeleton-claro" style={{ width: '60%' }} />;
  if (cliente?.botActivo === false) return <>Tu asistente está <strong>apagado</strong>: nadie está recibiendo respuestas automáticas.</>;
  if (hoy.respuestasBot > 0) return <>Hoy tu asistente respondió <strong>{hoy.respuestasBot} {plural(hoy.respuestasBot, 'mensaje')}</strong> en <strong>{hoy.chats} {plural(hoy.chats, 'chat')}</strong>.</>;
  if (hoy.chats > 0) return <>Hoy te escribieron en <strong>{hoy.chats} {plural(hoy.chats, 'chat')}</strong>.</>;
  return <>Todavía no hubo mensajes hoy. Tu asistente está listo para atender.</>;
}

// Estado del asistente: una luz que gira por el borde (como en el Login) y lo
// último que pasó. Apagado, en rosado y lleva a Configuración IA.
export function EnVivo({ cliente, data, base }) {
  if (cliente?.botActivo === false) {
    return (
      <Link to={`${base}/configuracion-ia`} className="cab-vivo is-apagado">
        <i aria-hidden="true" /> Asistente apagado <small>Prenderlo</small>
      </Link>
    );
  }
  const ultimo = data?.ultimoMensaje;
  if (!ultimo) return <span className="cab-vivo"><i aria-hidden="true" /> Asistente en línea</span>;
  return (
    <Link to={`${base}/chats?chat=${encodeURIComponent(ultimo.userId)}`} className="cab-vivo">
      <i aria-hidden="true" /> <span className="cab-vivo-label">En vivo</span> <span className="cab-vivo-sep" aria-hidden="true" />
      <span className="cab-vivo-texto"><strong>{ultimo.nombre || ultimo.numero}</strong> escribió {hace(ultimo.fecha)}</span>
    </Link>
  );
}

// ── Lo que hizo tu asistente ────────────────────────────────────────────────

// La vidriera del bot: lo que vendió (o, si todavía no vende con links, a cuántas
// personas atendió), con el ticket, la comparación y el camino del chat a la venta.
function Logros({ data, periodo, comparar, base }) {
  if (!data) {
    return (
      <section className="card logros-hero" aria-busy="true">
        <span className="skeleton" style={{ width: '45%' }} /><span className="skeleton skeleton-num" /><span className="skeleton" style={{ width: '70%' }} />
      </section>
    );
  }

  const k = data.kpis;
  const e = data.embudo;
  const vende = data.conVentas;
  const ventas = k.ventas.valor;

  // Variación de lo vendido (o de las personas atendidas) contra el período anterior.
  const principal = vende ? k.vendido : k.chats;
  const previo = comparar ? principal.previo : null;
  const cambio = previo > 0 ? (principal.valor - previo) / previo : null;

  return (
    <section className={`card logros-hero ${vende ? 'is-vende' : ''}`} aria-labelledby="logros-titulo">
      <Icon name="bot" className="logros-marca" />
      <h3 id="logros-titulo">{vende ? <>Lo que te vendió tu asistente</> : <>A cuántos atendió tu asistente</>}</h3>
      <strong className="logros-monto">{vende ? dineroUsd(k.vendido.valor, data.moneda) : entero(k.chats.valor)}</strong>
      <p className="logros-bajada">
        {vende
          ? ventas > 0
            ? <>en <strong>{ventas} {plural(ventas, 'venta pagada', 'ventas pagadas')}</strong> con el link del bot, {periodo}{ventas > 1 ? <> · <strong>{dineroUsd(k.vendido.valor / ventas, data.moneda)}</strong> por venta</> : null}.</>
            : <>Todavía no hubo ventas pagadas con el link del bot {periodo}.</>
          : <>{plural(k.chats.valor, 'persona le escribió', 'personas le escribieron')} {periodo} y les respondió sin que tengas que estar.</>}
      </p>
      {cambio != null && Math.abs(cambio) >= 0.005 && (
        <span className={`logros-cambio is-${cambio > 0 ? 'sube' : 'baja'}`}>
          <Icon name="trendingUp" /> {cambio > 0 ? '+' : '−'}{pct(Math.abs(cambio))} vs. el período anterior
        </span>
      )}

      {vende && e && <Camino e={e} />}
      {!vende && (
        <Link to={`${base}/integraciones`} className="logros-nota is-invita">
          <Icon name="shoppingCart" /> Con tu tienda conectada, el bot también te vende: arma el carrito y manda el link
          <Icon name="arrowRight" />
        </Link>
      )}
    </section>
  );
}

// El trabajo que te sacó de encima, en una tira debajo de la vidriera.
function Trabajo({ data }) {
  if (!data) {
    return <ul className="card logros-tira" aria-busy="true">{[0, 1, 2, 3].map(i => <li key={i} className="logros-dato"><span className="skeleton" style={{ width: '70%' }} /></li>)}</ul>;
  }
  const k = data.kpis;
  const respuestas = k.respuestasBot.valor;
  const fuera = fueraDeHorario(data.calor);
  const datos = [
    data.conVentas
      ? { clave: 'chats', icono: 'message', valor: entero(k.chats.valor), texto: plural(k.chats.valor, 'persona atendida', 'personas atendidas'),
          pie: k.nuevos.valor > 0 ? `${entero(k.nuevos.valor)} ${plural(k.nuevos.valor, 'escribió', 'escribieron')} por primera vez` : null }
      : { clave: 'consultas', icono: 'search', valor: entero(k.consultas.valor), texto: plural(k.consultas.valor, 'producto consultado', 'productos consultados'),
          pie: 'Le contestó precio y stock sin que lo busques' },
    { clave: 'respuestas', icono: 'bot', valor: entero(respuestas), texto: plural(respuestas, 'respuesta sin vos', 'respuestas sin vos'),
      pie: respuestas > 0 ? `≈ ${duracion(respuestas * MINUTOS_POR_RESPUESTA)} de atención que te ahorró` : null,
      ayuda: `El tiempo es un estimado de ${MINUTOS_POR_RESPUESTA} minuto por cada respuesta que el bot dio solo.` },
    data.velocidad && { clave: 'velocidad', icono: 'clock', valor: segundos(data.velocidad.segundos), texto: 'para contestar',
      pie: 'Tiempo típico, a cualquier hora', ayuda: 'La mediana entre que el cliente escribe y el bot le contesta.' },
    fuera != null && { clave: 'noche', icono: 'moon', valor: `${fuera}%`, texto: 'de noche o en domingo',
      pie: 'Mensajes que atendió mientras descansabas', ayuda: 'Mensajes de clientes que llegaron entre las 21 y las 9 hs, o en domingo.' },
  ].filter(Boolean);

  return (
    <ul className="card logros-tira" style={{ '--n': datos.length }} aria-label="El trabajo que hizo tu asistente">
      {datos.map(d => (
        <li key={d.clave} className={`logros-dato dato-${d.clave}`} data-ayuda={d.ayuda}>
          <span className="logros-dato-icono" aria-hidden="true"><Icon name={d.icono} /></span>
          <span className="logros-dato-cuerpo">
            <strong className="logros-dato-num">{d.valor}</strong>
            <span className="logros-dato-texto">{d.texto}</span>
            {d.pie && <small>{d.pie}</small>}
          </span>
        </li>
      ))}
    </ul>
  );
}

// Del chat a la venta, en tres paradas con la tasa entre cada una.
function Camino({ e }) {
  const paradas = [
    { clave: 'chats', valor: e.chats, texto: plural(e.chats, 'escribió', 'escribieron') },
    { clave: 'link', valor: e.conLink, texto: plural(e.conLink, 'recibió el link', 'recibieron el link'), tasa: e.tasaLink },
    { clave: 'pago', valor: e.pagaron, texto: plural(e.pagaron, 'pagó', 'pagaron'), tasa: e.tasaCompra },
  ];
  return (
    <div className="camino">
      <p className="camino-titulo">
        Del chat a la venta
        {e.tasaTotal != null && <span><strong>{pct(e.tasaTotal)}</strong> de conversión</span>}
      </p>
      <ol aria-label="Del chat a la venta">
        {paradas.map(p => (
          <li key={p.clave} className={`camino-parada parada-${p.clave}`}>
            {p.tasa !== undefined && (
              <span className="camino-tasa" aria-label={p.tasa != null ? `${pct(p.tasa)} pasa a la siguiente` : undefined}>
                <Icon name="arrowRight" /> {p.tasa != null ? pct(p.tasa) : '—'}
              </span>
            )}
            <strong>{entero(p.valor)}</strong>
            <small>{p.texto}</small>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ── Gráfico ─────────────────────────────────────────────────────────────────

// "$48.900" → "$49k" para las etiquetas del eje.
// Montos en dólares (como Rentabilidad); si el servidor no pudo convertir, en la moneda de la tienda.
function dineroUsd(n, moneda = 'USD') {
  if (n == null) return '–';
  if (moneda !== 'USD') return plata(n);
  const a = Math.abs(n);
  const cifra = a.toLocaleString('es-AR', { minimumFractionDigits: a < 1000 ? 2 : 0, maximumFractionDigits: a < 1000 ? 2 : 0 });
  return (n < 0 ? '−' : '') + 'US$ ' + cifra;
}

function compacto(n, moneda = 'USD') {
  const s = moneda === 'USD' ? 'US$' : '$';
  if (n >= 1e6) return s + (n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 }) + 'M';
  if (n >= 1e3) return s + Math.round(n / 1e3).toLocaleString('es-AR') + 'k';
  return s + Math.round(n);
}

// Paso "redondo" entre líneas del eje (1, 2, 5 × 10^n), nunca menor a 1: así los
// conteos quedan en enteros (0, 10, 20, 30, 40) y no en 12,5 o 37,5.
function pasoLindo(max, lineas = 4) {
  const crudo = Math.max(1, max / lineas);
  const pot = Math.pow(10, Math.floor(Math.log10(crudo)));
  const f = crudo / pot;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pot;
}

function etiquetaDia(iso, esHoy, largo = false) {
  const d = new Date(`${iso}T12:00:00Z`);
  if (esHoy && !largo) return 'Hoy';
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return largo ? `${esHoy ? 'Hoy' : DIAS_SEMANA[d.getUTCDay()]} ${dd}/${mm}` : `${dd}/${mm}`;
}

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
  return [ref, tam];
}

function Grafico({ serie, periodo, metricas, kpis, moneda, inicial = 'chats' }) {
  const [elegida, setElegida] = useState(inicial);
  const clave = metricas.includes(elegida) ? elegida : metricas[0];
  const [hover, setHover] = useState(null);
  const [ref, { ancho, alto }] = useTamano();
  const m = clave === 'vendido' ? { ...METRICAS.vendido, formato: n => dineroUsd(n, moneda), eje: n => compacto(n, moneda) } : METRICAS[clave];

  const ALTO = Math.max(220, alto);
  const IZQ = 44;
  const ABAJO = 26;
  const ARRIBA = 22;
  const altoPlot = ALTO - ABAJO - ARRIBA;
  const anchoPlot = Math.max(0, ancho - IZQ - 4);

  const valores = serie ? serie.map(s => s[m.serie]) : [];
  const max = Math.max(0, ...valores);
  const paso = pasoLindo(max);
  const tope = paso * 4;
  const n = valores.length || 7;
  const pocos = n <= 10; // con pocos días va la etiqueta de cada uno
  const banda = anchoPlot / n;
  const barra = Math.max(3, Math.min(36, banda - Math.max(2, banda * 0.38)));
  const y = v => ARRIBA + altoPlot - (v / tope) * altoPlot;
  const suma = valores.reduce((a, b) => a + b, 0);
  // Conversaciones: el total son personas distintas (no la suma de cada día, que
  // cuenta dos veces a quien escribió dos días).
  const total = clave === 'chats' && kpis ? kpis.chats.valor : clave === 'respuestasBot' && kpis ? kpis.respuestasBot.valor : suma;
  const cadaCuanto = pocos ? 1 : ancho < 560 ? 7 : 5;

  return (
    <section className="card inicio-card grafico-card">
      <div className="inicio-card-head">
        <div>
          <h3>{m.label} por día</h3>
          <span className="inicio-card-sub">
            {serie ? <><strong>{m.formato(total)}</strong> {clave === 'chats' ? plural(total, 'persona distinta', 'personas distintas')
              : m.cantidad && kpis ? <>en <strong>{kpis.ventas.valor}</strong> {plural(kpis.ventas.valor, 'venta pagada', 'ventas pagadas')}</> : 'en total'}{suma > 0 && serie.length > 1 ? <> · <span className="gc-prom">promedio {m.eje(suma / serie.length)} por día</span></> : null}</> : 'Cargando…'}
          </span>
        </div>
        <div className="tabs-mini" role="tablist" aria-label="Qué mostrar">
          {metricas.map(c => (
            <button key={c} type="button" role="tab" aria-selected={clave === c}
                    className={clave === c ? 'active' : ''} onClick={() => { setElegida(c); setHover(null); }}>
              {METRICAS[c].corto || METRICAS[c].label}
            </button>
          ))}
        </div>
      </div>

      <div className="grafico" ref={ref} onMouseLeave={() => setHover(null)}>
        {ancho > 0 && (
          <svg width={ancho} height={ALTO} role="img" aria-label={`${m.label} por día, ${periodo}`}>
            <defs>
              <linearGradient id="grafico-degrade" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" style={{ stopColor: 'var(--oro-claro)' }} />
                <stop offset="100%" style={{ stopColor: 'var(--oro-hondo)' }} />
              </linearGradient>
            </defs>
            {[0, 1, 2, 3, 4].map(i => (
              <g key={i}>
                <line x1={IZQ} x2={ancho} y1={y(paso * i)} y2={y(paso * i)} className={i === 0 ? 'grafico-base' : 'grafico-grilla'} />
                <text x={IZQ - 8} y={y(paso * i)} dy="0.32em" textAnchor="end" className="grafico-eje">{m.eje(paso * i)}</text>
              </g>
            ))}

            {/* Promedio por día: una línea punteada para ver qué días estuvieron arriba. */}
            {serie && suma > 0 && serie.length > 1 && (
              <g className="grafico-promedio">
                <line x1={IZQ} x2={ancho} y1={y(suma / serie.length)} y2={y(suma / serie.length)} />
              </g>
            )}

            {serie && serie.map((s, i) => {
              const v = s[m.serie];
              const x = IZQ + i * banda + (banda - barra) / 2;
              const altoBarra = Math.max(0, y(0) - y(v));
              const r = Math.min(4, barra / 2, altoBarra);
              const esHoy = i === serie.length - 1;
              const mostrarEtiqueta = pocos || esHoy || (serie.length - 1 - i) % cadaCuanto === 0;
              return (
                <g key={`${clave}-${s.dia}`} className={`grafico-barra ${hover === i ? 'is-hover' : ''} ${hover != null && hover !== i ? 'is-dim' : ''} ${esHoy ? 'is-hoy' : ''}`}>
                  {altoBarra > 0 && (
                    <path style={{ animationDelay: `${i * (pocos ? 40 : 12)}ms` }}
                          d={`M${x},${y(0)} V${y(v) + r} Q${x},${y(v)} ${x + r},${y(v)} H${x + barra - r} Q${x + barra},${y(v)} ${x + barra},${y(v) + r} V${y(0)} Z`} />
                  )}
                  {pocos && v > 0 && (
                    <text x={x + barra / 2} y={y(v) - 8} textAnchor="middle" className="grafico-valor"
                          style={{ animationDelay: `${300 + i * 40}ms` }}>{m.eje(v)}</text>
                  )}
                  {mostrarEtiqueta && (
                    <text x={x + barra / 2} y={ALTO - 6} textAnchor="middle" className={`grafico-eje ${esHoy ? 'is-hoy' : ''}`}>{etiquetaDia(s.dia, esHoy)}</text>
                  )}
                  {/* Zona invisible más grande que la barra para que el hover sea fácil. */}
                  <rect x={IZQ + i * banda} y={ARRIBA} width={banda} height={altoPlot} fill="transparent"
                        onMouseEnter={() => setHover(i)} />
                </g>
              );
            })}
          </svg>
        )}

        {serie && suma === 0 && (
          <div className="grafico-vacio"><Icon name="trendingUp" /> Sin {m.label.toLowerCase()} en este período</div>
        )}

        {serie && hover != null && (
          <div className="grafico-tooltip"
               style={{ left: Math.min(Math.max(IZQ + hover * banda + banda / 2, 70), ancho - 70), top: y(serie[hover][m.serie]) }}>
            <small>{etiquetaDia(serie[hover].dia, hover === serie.length - 1, true)}</small>
            <strong>{m.formato(serie[hover][m.serie])}</strong>
            {m.cantidad && <small>{serie[hover][m.cantidad]} {plural(serie[hover][m.cantidad], 'venta pagada', 'ventas pagadas')}</small>}
          </div>
        )}
      </div>

      {/* Lo mismo en texto, para lectores de pantalla. */}
      <table className="sr-only">
        <caption>{m.label} por día</caption>
        <tbody>{serie?.map(s => <tr key={s.dia}><th>{s.dia}</th><td>{m.formato(s[m.serie])}</td></tr>)}</tbody>
      </table>
    </section>
  );
}

// ── Necesita tu atención ────────────────────────────────────────────────────

export function hace(iso) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  if (d === 1) return 'ayer';
  if (d < 30) return `hace ${d} días`;
  return `el ${new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' })}`;
}

// "2 h 54 min" (más claro que "2,9 h").
function horasMinutos(min) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

// Cuánto queda para que WhatsApp cierre la ventana de 24 hs de ese chat.
function Queda({ minutos }) {
  const clase = minutos <= 120 ? 'is-urgente' : minutos <= 360 ? 'is-pronto' : '';
  return (
    <span className={`queda ${clase}`}>
      <Icon name={clase === 'is-urgente' ? 'alertTriangle' : 'clock'} />quedan {horasMinutos(Math.max(1, minutos))}
    </span>
  );
}

function Avatar({ item }) {
  return (
    <span className={`chat-avatar inicio-avatar tono-${tono(item.userId)}`}>
      {item.nombre ? iniciales(item.nombre) : <Icon name="user" />}
    </span>
  );
}

function Atencion({ atencion, base, botApagado, moneda }) {
  if (!atencion) {
    return (
      <section className="card inicio-card atencion-card">
        <div className="inicio-card-head"><h3>Necesita tu atención</h3></div>
        {[0, 1, 2].map(i => <div key={i} className="atencion-grupo"><span className="skeleton" style={{ width: `${70 - i * 12}%` }} /></div>)}
      </section>
    );
  }
  const { sinResponder, reclamos, porCobrar } = atencion;
  const total = sinResponder.total + reclamos.total + porCobrar.total;

  return (
    <section className="card inicio-card atencion-card">
      <div className="inicio-card-head">
        <h3>Necesita tu atención</h3>
        {total > 0 && <span className="atencion-total"><Icon name="clock" />{total}</span>}
      </div>

      {total === 0 ? (
        <div className="atencion-ok">
          <span><Icon name="checkCircle" /></span>
          <strong>Todo al día</strong>
          <p>No hay chats esperando respuesta, reclamos ni compras esperando el pago.</p>
        </div>
      ) : (
        <div className="atencion-lista">
          {sinResponder.total > 0 && (
            <div className="atencion-grupo">
              <Link to={`${base}/chats?bot=pausado`} className="atencion-titulo tono-oro">
                <span className="atencion-icono"><Icon name="message" /></span>
                <span><strong>{sinResponder.total} {plural(sinResponder.total, 'chat')}</strong> {plural(sinResponder.total, 'espera', 'esperan')} tu respuesta</span>
                <span className="atencion-ayuda"
                      title={`${botApagado ? 'El bot está apagado' : 'Tienen el bot pausado'} y el cliente escribió último. Primero los que menos tiempo tienen: WhatsApp deja responder hasta 24 hs después del último mensaje.`}>
                  <Icon name="info" />
                </span>
                <Icon name="arrowRight" className="atencion-flecha" />
              </Link>
              <ul>
                {sinResponder.items.map(i => (
                  <li key={i.userId}>
                    <Link to={`${base}/chats?chat=${encodeURIComponent(i.userId)}`}>
                      <Avatar item={i} />
                      <span className="atencion-item-texto">
                        <strong>{i.nombre || i.numero}</strong>
                        <small>{i.mensaje}</small>
                      </span>
                      <Queda minutos={i.minutosRestantes} />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {reclamos.total > 0 && (
            <div className="atencion-grupo">
              <Link to={`${base}/reclamos`} className="atencion-titulo tono-rojo">
                <span className="atencion-icono"><Icon name="alertTriangle" /></span>
                <span><strong>{reclamos.total} {plural(reclamos.total, 'reclamo abierto', 'reclamos abiertos')}</strong></span>
                <Icon name="arrowRight" className="atencion-flecha" />
              </Link>
              <ul>
                {reclamos.items.map(i => (
                  <li key={i.id}>
                    <Link to={`${base}/chats?chat=${encodeURIComponent(i.userId)}`}>
                      <Avatar item={i} />
                      <span className="atencion-item-texto">
                        <strong>{i.nombre || i.numero}</strong>
                        <small>{i.motivo || 'Sin motivo'}</small>
                      </span>
                      <span className="atencion-hace">{hace(i.fecha)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {porCobrar.total > 0 && (
            <div className="atencion-grupo">
              <Link to={`${base}/ventas-bot?estado=comprado`} className="atencion-titulo tono-celeste">
                <span className="atencion-icono"><Icon name="clock" /></span>
                <span><strong>{porCobrar.total} {plural(porCobrar.total, 'compra')}</strong> del bot {plural(porCobrar.total, 'espera', 'esperan')} el pago</span>
                <span className="atencion-ayuda" title="Compraron con el link del bot y Shopify todavía no registra el pago. Cuentan como venta cuando se paguen.">
                  <Icon name="info" />
                </span>
                <Icon name="arrowRight" className="atencion-flecha" />
              </Link>
              <ul>
                {porCobrar.items.map(i => (
                  <li key={i.id}>
                    <Link to={`${base}/chats?chat=${encodeURIComponent(i.userId)}`}>
                      <Avatar item={i} />
                      <span className="atencion-item-texto">
                        <strong>{i.nombre || i.numero}</strong>
                        <small>{i.orden ? `Pedido ${i.orden}` : 'Compra con link del bot'}</small>
                      </span>
                      <span className="atencion-monto">{dineroUsd(i.monto, moneda)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// ── Checklist de arranque ───────────────────────────────────────────────────

// Lo que le falta configurar al negocio para que el asistente atienda bien. Se
// va sola cuando está todo hecho; también se puede ocultar (queda guardado en
// este navegador, por Cliente).
const claveArranque = clienteId => `portal.arranqueOculto.${clienteId}`;

export function Arranque({ arranque, clienteId, base }) {
  const [oculto, setOculto] = useState(() => {
    try { return localStorage.getItem(claveArranque(clienteId)) === '1'; } catch { return false; }
  });
  if (!arranque || oculto) return null;

  const pasos = [
    { id: 'contexto', hecho: arranque.contexto, icono: 'briefcase', link: `${base}/configuracion-ia`,
      titulo: 'Contale de tu negocio', texto: 'Qué vendés, horarios, envíos y formas de pago.' },
    { id: 'catalogo', hecho: arranque.articulos > 0, icono: 'package', link: `${base}/${arranque.shopify ? 'articulos' : 'integraciones'}`,
      titulo: 'Cargá tu catálogo', texto: arranque.shopify ? 'Traé los productos de tu tienda de Shopify.' : 'Conectá Shopify o subí tus productos con un Excel.' },
    { id: 'alertas', hecho: arranque.telefonoAlertas, icono: 'phone', link: `${base}/configuracion-ia`,
      titulo: 'Sumá un celular para alertas', texto: 'Te avisamos por WhatsApp cuando alguien pide una persona.' },
    { id: 'aprendizajes', hecho: arranque.aprendizajes > 0, icono: 'sparkles', link: `${base}/configuracion-ia#aprendizajes`,
      titulo: 'Enseñale tus respuestas', texto: 'Lo que te preguntan siempre, contestado como vos querés.' },
    { id: 'mensaje', hecho: arranque.primerMensaje, icono: 'message', link: `${base}/chats`,
      titulo: 'Recibí la primera conversación', texto: 'Escribile a tu número de WhatsApp y miralo responder.' },
  ];
  const hechos = pasos.filter(p => p.hecho).length;
  if (hechos === pasos.length) return null;
  const siguiente = pasos.find(p => !p.hecho)?.id;

  const ocultar = () => {
    try { localStorage.setItem(claveArranque(clienteId), '1'); } catch { /* modo privado */ }
    setOculto(true);
  };

  return (
    <section className="arranque" aria-labelledby="arranque-titulo">
      <div className="arranque-head">
        <div>
          <h2 id="arranque-titulo">Dejá tu asistente a punto</h2>
          <p>Te {plural(pasos.length - hechos, 'falta', 'faltan')} <strong>{pasos.length - hechos} {plural(pasos.length - hechos, 'paso', 'pasos')}</strong>. Cuanto más sepa de tu negocio, mejor atiende.</p>
        </div>
        <div className="arranque-progreso" role="progressbar" aria-label="Pasos completados"
             aria-valuemin={0} aria-valuemax={pasos.length} aria-valuenow={hechos}>
          <span className="arranque-cuenta"><strong>{hechos}</strong> de {pasos.length}</span>
          <span className="arranque-tramos">
            {pasos.map((p, i) => <i key={p.id} className={i < hechos ? 'is-hecho' : ''} />)}
          </span>
        </div>
        <button type="button" className="icon-btn arranque-cerrar" onClick={ocultar} title="Ocultar" aria-label="Ocultar los pasos">
          <Icon name="x" />
        </button>
      </div>
      <ol className="arranque-pasos">
        {pasos.map(p => (
          <li key={p.id} className={p.hecho ? 'is-hecho' : p.id === siguiente ? 'is-siguiente' : ''}>
            <Link to={p.link}>
              <span className="arranque-icono"><Icon name={p.hecho ? 'check' : p.icono} /></span>
              <span className="arranque-texto">
                <strong>{p.titulo}</strong>
                <small>{p.hecho ? 'Listo' : p.texto}</small>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

// ── Lo que te piden y no tenés ──────────────────────────────────────────────

// Consultas de productos sin stock o que no están en el catálogo: ventas que se
// perdieron. Sin el procedure en la base (datos === null) la tarjeta no aparece.
// Cada fila trae su acción: lo que no está en el catálogo se le enseña al bot
// (Aprendizaje con la situación ya escrita); lo que no tiene stock abre el artículo.
// También la usa Consultas (sin el pie que lleva a Consultas).
export function MasBuscado({ datos, cargando, periodo, base, conPie = true }) {
  const clienteId = useClienteId();
  const [ensenar, setEnsenar] = useState(null);
  if (!cargando && !datos) return null;
  const items = datos?.items || [];
  const max = Math.max(1, ...items.map(i => i.veces));
  const resto = datos ? datos.productos - items.length : 0;

  return (
    <section className="card inicio-card buscado-card">
      <div className="inicio-card-head">
        <div>
          <h3>Lo que te piden y no tenés</h3>
          <span className="inicio-card-sub">Productos sin stock o que no están en tu catálogo</span>
        </div>
        {datos?.total > 0 && (
          <span className="buscado-total" title="Consultas que no terminaron en venta porque no había el producto">
            <strong>{entero(datos.total)}</strong> {plural(datos.total, 'consulta perdida', 'consultas perdidas')}
          </span>
        )}
      </div>

      {cargando ? (
        <div className="buscado-lista">{[0, 1, 2].map(i => <span key={i} className="skeleton" style={{ width: `${80 - i * 15}%`, height: '1.2em', display: 'block' }} />)}</div>
      ) : !items.length ? (
        <div className="buscado-vacio">
          <span><Icon name="checkCircle" /></span>
          <p><strong>Tenías todo lo que te pidieron.</strong> Nadie preguntó por algo sin stock o fuera de tu catálogo {periodo}.</p>
        </div>
      ) : (
        <>
          <ol className="buscado-lista">
            {items.map(i => {
              const repuesto = i.motivo === 'sinStock' && i.stockActual > 0;
              const etiqueta = i.motivo === 'noEsta' ? 'No está en tu catálogo' : repuesto ? 'Ya tiene stock' : 'Sin stock';
              const tonoEtiqueta = i.motivo === 'noEsta' ? 'gris' : repuesto ? 'verde' : 'rosado';
              return (
                <li key={`${i.motivo}-${i.articuloId ?? i.texto}`}
                    title={`${i.veces} ${plural(i.veces, 'consulta')} de ${i.personas} ${plural(i.personas, 'persona')} · última vez ${hace(i.ultima)}`}>
                  <span className="buscado-nombre">{i.motivo === 'noEsta' ? `“${i.texto}”` : i.texto}</span>
                  <span className="buscado-meta">
                    <span className={`buscado-etiqueta tono-${tonoEtiqueta}`}>{etiqueta}</span>
                    {i.motivo === 'noEsta' ? (
                      <button type="button" className="buscado-accion" onClick={() => setEnsenar({ pregunta: `Si preguntan por “${i.texto}”` })}>
                        <Icon name="sparkles" /> Enseñale al bot
                      </button>
                    ) : i.articuloId ? (
                      <Link to={`${base}/articulos?ver=${i.articuloId}`} className="buscado-accion"><Icon name="package" /> Ver artículo</Link>
                    ) : null}
                  </span>
                  <span className="buscado-barra"><span style={{ width: `${(i.veces / max) * 100}%` }} /></span>
                  <strong className="buscado-veces">{i.veces}</strong>
                  <small className="buscado-detalle">{i.personas} {plural(i.personas, 'persona')}</small>
                </li>
              );
            })}
          </ol>
          {conPie && (
            <Link to={`${base}/consultas`} className="buscado-pie">
              {resto > 0 ? <>Y {resto} {plural(resto, 'producto')} más</> : 'Ver todas las consultas'}
              <Icon name="arrowRight" />
            </Link>
          )}
        </>
      )}
      <AprendizajeForm clienteId={clienteId} inicial={ensenar} onClose={() => setEnsenar(null)} />
    </section>
  );
}
