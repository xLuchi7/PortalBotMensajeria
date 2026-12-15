import { Fragment, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import { DIAS, Delta, Destacado, FallaSeccion, Nota, Numero, Reparto, Tarjeta, duracion, entero, pct, usd, usdCorto } from './VentasBase.jsx';
import { iniciales, numero, plural } from '../lib/format.js';

// Las tarjetas del tablero de Ventas (pages/Ventas.jsx): el vendedor por WhatsApp
// (la banda del bot), sus clientes, lo que más se vende, cuándo te compran, la
// plata por cobrar, de dónde vino cada dólar y cómo están pedidos y envíos.
// Los datos nuevos (productos, horarios, embudo, clientes, por cobrar) vienen en
// `extras` del reporte (usp_Portal_VentasExtras); sin el SQL, esas partes no salen.

// ── Horarios (los usa también el modal) ─────────────────────────────────────

export const sumaDias = m => m.map(f => f.reduce((a, v) => a + v, 0));
export const sumaHoras = m => Array.from({ length: 24 }, (_, h) => m.reduce((a, f) => a + f[h], 0));
const diaPlural = d => (d >= 5 ? `${DIAS[d].toLowerCase()}s` : DIAS[d].toLowerCase());
const hasta = h => (h >= 24 ? 'medianoche' : `${h} h`);
export const franja = (h, largo = 1) => (h + largo >= 24 ? `de ${h} h a medianoche` : `de ${h} a ${hasta(h + largo)}`);

// La franja de 3 horas con más compras de toda la semana.
export function mejorFranja(m) {
  let mejor = null;
  for (let d = 0; d < 7; d++) {
    for (let h = 0; h <= 21; h++) {
      const v = m[d][h] + m[d][h + 1] + m[d][h + 2];
      if (!mejor || v > mejor.v) mejor = { d, h, v };
    }
  }
  return mejor?.v ? mejor : null;
}
export const textoFranja = f => `los ${diaPlural(f.d)} ${franja(f.h, 3)}`;

// Mapa de calor día × hora: cada celda se enciende según cuánto se vendió. Al pasar
// el mouse, el pie dice qué día, qué hora y cuánto (en vez de un globo encima).
export function MapaCalor({ matriz, unidad, grande = false, pie }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...matriz.flat());
  const h = hover && { d: hover[0], h: hover[1], v: matriz[hover[0]][hover[1]] };
  return (
    <div className={`vr-calor ${grande ? 'is-grande' : ''}`}>
      <div className="vr-calor-grilla" role="img" onMouseLeave={() => setHover(null)}
           aria-label={`${unidad[1]} por día y hora${pie ? `: ${typeof pie === 'string' ? pie : ''}` : ''}`}>
        {matriz.map((fila, d) => (
          <Fragment key={d}>
            <span className="vr-calor-dia" aria-hidden="true">{grande ? DIAS[d].slice(0, 3) : DIAS[d][0]}</span>
            {fila.map((v, hr) => (
              <i key={hr} className={`${v ? '' : 'is-cero'} ${v / max >= 0.75 ? 'is-alto' : ''} ${hover && hover[0] === d && hover[1] === hr ? 'is-hover' : ''}`}
                 style={{ '--v': (v / max).toFixed(3) }} onMouseEnter={() => setHover([d, hr])} />
            ))}
          </Fragment>
        ))}
        <span aria-hidden="true" />
        {Array.from({ length: 24 }, (_, hr) => (
          <small key={hr} className="vr-calor-hora" aria-hidden="true">{hr % (grande ? 3 : 6) === 0 ? hr : ''}</small>
        ))}
      </div>
      <p className="vr-calor-pie" aria-live="polite">
        {h ? <><strong>{DIAS[h.d]} {franja(h.h)}</strong> · {h.v} {plural(h.v, unidad[0], unidad[1])}</> : pie}
      </p>
    </div>
  );
}

// ── El flujo: una cinta que se angosta de un paso al otro ───────────────────

// La cinta (SVG estirado a lo ancho): en cada columna su alto es lo que quedó en
// ese paso; entre columna y columna baja con una curva suave. Va de oro (la
// charla) a jade (la plata cobrada).
function cinta(valores) {
  const n = valores.length;
  const max = Math.max(...valores, 1);
  const c = 50;
  // Raíz: la caída se ve, pero los últimos pasos no quedan en un hilo.
  const h = valores.map(v => Math.max(7, Math.sqrt(v / max) * 44));
  const ancho = 1000 / n;
  const t = ancho * 0.42;
  let arriba = `M0,${c - h[0]}`;
  for (let i = 1; i < n; i++) {
    const x = i * ancho;
    arriba += ` L${x - t},${c - h[i - 1]} C${x},${c - h[i - 1]} ${x},${c - h[i]} ${x + t},${c - h[i]}`;
  }
  arriba += ` L1000,${c - h[n - 1]} L1000,${c + h[n - 1]}`;
  let abajo = '';
  for (let i = n - 1; i >= 1; i--) {
    const x = i * ancho;
    abajo += ` L${x + t},${c + h[i]} C${x},${c + h[i]} ${x},${c + h[i - 1]} ${x - t},${c + h[i - 1]}`;
  }
  return `${arriba}${abajo} L0,${c + h[0]} Z`;
}

export function Flujo({ pasos, nombre }) {
  const id = useId().replace(/:/g, '');
  const n = pasos.length;
  return (
    <ol className="vr-flujo" style={{ '--n': n }} aria-label={nombre}>
      <svg className="vr-flujo-cinta" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={`vrf-${id}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" style={{ stopColor: 'var(--oro)', stopOpacity: 0.55 }} />
            <stop offset="50%" style={{ stopColor: 'var(--oro)', stopOpacity: 0.8 }} />
            <stop offset="100%" style={{ stopColor: 'var(--estado-bien)' }} />
          </linearGradient>
          <linearGradient id={`vrf-luz-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fff" stopOpacity="0.22" />
            <stop offset="50%" stopColor="#fff" stopOpacity="0" />
            <stop offset="100%" stopColor="#000" stopOpacity="0.3" />
          </linearGradient>
        </defs>
        <path d={cinta(pasos.map(p => p.valor))} fill={`url(#vrf-${id})`} />
        <path d={cinta(pasos.map(p => p.valor))} fill={`url(#vrf-luz-${id})`} />
      </svg>
      {pasos.map((p, i) => {
        const tasa = i > 0 ? pct(p.valor, pasos[i - 1].valor) : null;
        const contenido = (
          <>
            <span className="vr-flujo-valor"><Numero valor={p.valor} /></span>
            <span className="vr-flujo-label">{p.label}</span>
          </>
        );
        return (
          <li key={p.clave} className={i === n - 1 ? 'is-final' : ''} style={{ '--i': i, '--p': n > 1 ? i / (n - 1) : 1 }}>
            {p.to
              ? <Link to={p.to} className="vr-flujo-paso" data-ayuda={p.ayuda}>{contenido}</Link>
              : <button type="button" className="vr-flujo-paso" onClick={p.onClick} disabled={!p.onClick} data-ayuda={p.ayuda}>{contenido}</button>}
            {tasa != null && (
              <span className="vr-flujo-tasa" data-ayuda={`${tasa}% de los que ${pasos[i - 1].label.toLowerCase()}`}>
                <Icon name="chevronRight" />{tasa}%
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

// ── Tu vendedor por WhatsApp ────────────────────────────────────────────────

// La pieza principal del asistente: cuánto vendió y qué parte del total, lo que
// vendió fuera de horario, el camino de la persona que escribe hasta que paga, y
// tres datos (ticket contra el resto, cuánto tarda una venta, quiénes volvieron).
export function BandaBot({ b, sh, e, delBot, t, ctx }) {
  const ver = filtro => ctx.abrir('bot', filtro);
  if (b.error) return <FallaSeccion icono="bot" titulo="Tu vendedor por WhatsApp" onDetalle={() => ver()} />;
  const r = b.resumen;
  const monto = Number(r.montoPagado) || 0;
  const parte = t?.facturado ? pct(monto, t.facturado) : null;
  const fuera = delBot?.fuera;

  // El camino en personas (con el SQL nuevo) o en links (sin él).
  const pasos = e
    ? [
      { clave: 'chats', label: 'Te escribieron', valor: e.chats, to: '/chats', ayuda: 'Personas que le escribieron por WhatsApp en el período.' },
      { clave: 'carrito', label: 'Les armó un carrito', valor: e.conCarrito, filtro: '', ayuda: 'Personas a las que el bot les mandó un link de compra.' },
      { clave: 'compraron', label: 'Compraron', valor: e.compraron, filtro: 'comprado', ayuda: 'Personas que hicieron el pedido con ese link.' },
      { clave: 'pagaron', label: 'Pagaron', valor: e.pagaron, filtro: 'pagado', tono: 'verde', ayuda: 'Personas que pagaron: estas son las ventas del bot.' },
    ]
    : [
      { clave: 'carrito', label: 'Carritos que armó', valor: r.links, filtro: '' },
      { clave: 'compraron', label: 'Compraron', valor: r.comprados, filtro: 'comprado' },
      { clave: 'pagaron', label: 'Pagaron', valor: r.pagados, filtro: 'pagado', tono: 'verde' },
    ];
  const inicio = pasos[0].valor;
  const final = pasos[pasos.length - 1].valor;

  // Ticket del bot contra el del resto de la tienda.
  const ticketBot = r.pagados ? monto / r.pagados : null;
  const sr = sh && !sh.error ? sh.resumen : null;
  const pedidosResto = sr ? Math.max(0, sr.pedidos - sr.cancelados - sr.delBot) : 0;
  const ticketResto = sr && pedidosResto ? (Number(sr.facturado) - Number(sr.facturadoBot)) / pedidosResto : null;

  const datos = [
    ticketBot != null && {
      clave: 'ticket', icono: 'tagSparkle', etiqueta: 'Compra promedio del bot', valor: usd(ticketBot),
      detalle: ticketResto ? <>contra {usd(ticketResto)} del resto <Delta actual={ticketBot} previo={ticketResto} chico /></> : 'por venta pagada',
    },
    e?.minutosChatPago != null && {
      clave: 'tiempo', icono: 'clock', etiqueta: 'Del primer mensaje al pago', valor: duracion(e.minutosChatPago),
      detalle: e.minutosLinkPago != null ? `y ${duracion(e.minutosLinkPago)} desde que recibe el link` : 'lo que tarda una venta típica',
      ayuda: 'La mitad de las ventas del bot se cerró en menos de este tiempo.',
    },
    e && e.pagaron > 0 && {
      clave: 'volvieron', icono: 'refresh', etiqueta: 'Volvieron a comprar', valor: `${e.volvieron} ${plural(e.volvieron, 'persona', 'personas')}`,
      detalle: `de ${e.pagaron} que ${plural(e.pagaron, 'compró', 'compraron')} por WhatsApp`,
      ayuda: 'Personas que pagaron en el período y ya habían comprado por el bot (o compraron más de una vez).',
    },
  ].filter(Boolean);

  return (
    <article className={`card vr-card vr-banda is-verde ${monto > 0 ? 'is-vende' : ''}`}>
      <header className="vr-card-head">
        <span className="vr-card-icono" aria-hidden="true"><Icon name="messages" /></span>
        <div className="vr-card-titulo">
          <h3>Tu vendedor por WhatsApp</h3>
          <small>Lo que vendió tu asistente con links de compra, de la primera charla al pago</small>
        </div>
        <button type="button" className="btn btn-outline btn-sm vr-ver" onClick={() => ver()}>Ver ventas <Icon name="arrowRight" /></button>
      </header>

      <div className="vr-banda-cuerpo">
        <div className="vr-banda-monto">
          <Destacado etiqueta={`Vendió ${ctx.texto}`} valor={monto}
                     delta={b.serie && <Delta actual={monto} previo={b.serie.previo} vs={ctx.vs} />}
                     bajada={r.pagados > 0
                       ? <><strong>{r.pagados} {plural(r.pagados, 'venta pagada', 'ventas pagadas')}</strong>{parte ? <> · <strong>{parte}%</strong> de todo lo que facturaste</> : null}</>
                       : r.links ? <>Armó <strong>{r.links} {plural(r.links, 'carrito')}</strong> y todavía no se pagó ninguno.</>
                       : <>Todavía no mandó links de compra en este período.</>} />
          {fuera?.ventas > 0 && (
            <div className="vr-dormias" data-ayuda="Fuera del horario comercial: de lunes a viernes antes de las 9 o después de las 19, y los fines de semana.">
              <span className="vr-dormias-icono" aria-hidden="true"><Icon name="moon" /></span>
              <span>
                <strong><Numero valor={fuera.monto} formato={usd} /> mientras dormías</strong>
                <small>{fuera.ventas} de {delBot.ventas} {plural(delBot.ventas, 'venta fue', 'ventas fueron')} de noche o el fin de semana</small>
              </span>
            </div>
          )}
        </div>

        {inicio > 0 ? (
          <div className="vr-camino">
            <Flujo pasos={pasos.map(p => ({ ...p, onClick: p.to ? null : () => ver(p.filtro) }))} nombre="De la primera charla al pago" />
            <p className="vr-camino-resumen">
              {e
                ? <>De cada <strong>100 personas</strong> que le escribieron, <strong>{final ? Math.max(1, Math.round((final / inicio) * 100)) : 0}</strong> terminaron pagando.</>
                : <>De cada <strong>100 carritos</strong> que armó, <strong>{Math.round((final / inicio) * 100)}</strong> se pagaron.</>}
            </p>
          </div>
        ) : (
          <div className="vr-camino is-vacio"><p className="vr-vacio">Cuando el bot mande links de compra, acá vas a ver el camino de cada venta.</p></div>
        )}

        {datos.length > 0 && (
          <ul className="vr-banda-datos">
            {datos.map(d => (
              <li key={d.clave} data-ayuda={d.ayuda}>
                <span className="vr-banda-dato-icono" aria-hidden="true"><Icon name={d.icono} /></span>
                <span className="vr-banda-dato-texto">
                  <small>{d.etiqueta}</small>
                  <strong>{d.valor}</strong>
                  <span>{d.detalle}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {b.activo === false && (
        <div className="vr-notas">
          <Nota to="/integraciones" icono="alertTriangle" tono="is-aviso">La venta por link está apagada: el bot no manda links de compra. Activala en Integraciones</Nota>
        </div>
      )}
    </article>
  );
}

// ── Tus clientes de WhatsApp ────────────────────────────────────────────────

export function ClientesBot({ clientes, e, ctx }) {
  const top = clientes.slice(0, 5);
  const nuevos = clientes.filter(c => !c.comprasAntes).length;
  const volvieron = e?.volvieron ?? clientes.length - nuevos;
  const [mejor, ...resto] = top;
  const max = mejor?.monto || 1;
  const caras = clientes.slice(0, 5);
  const nombre = c => c.nombre || numero(c.userId);
  const avatar = (c, i, clase = '') => (
    <span className={`vr-avatar tono-${i % 3} ${clase}`} aria-hidden="true">{c.nombre ? iniciales(c.nombre) : <Icon name="user" />}</span>
  );
  const chip = c => (c.comprasAntes ? <span className="vr-chip is-verde">Volvió</span> : <span className="vr-chip">Nueva</span>);
  return (
    <Tarjeta icono="users" titulo="Tus clientes de WhatsApp" sub="Los que le compraron al bot en el período" tono="verde"
             onDetalle={clientes.length ? () => ctx.abrir('clientes') : undefined} ver="Ver todos" className="vr-clientes-card">
      {clientes.length ? (
        <>
          <div className="vr-clientes-pulso">
            <span className="vr-caras" aria-hidden="true">
              {caras.map((c, i) => <Fragment key={c.userId}>{avatar(c, i)}</Fragment>)}
              {clientes.length > caras.length && <span className="vr-avatar vr-caras-mas">+{clientes.length - caras.length}</span>}
            </span>
            <p>
              <strong>{entero(e?.pagaron ?? clientes.length)} {plural(e?.pagaron ?? clientes.length, 'persona', 'personas')}</strong> te compraron por WhatsApp:
              {' '}<b className="is-nuevas">{entero(nuevos)} {plural(nuevos, 'nueva', 'nuevas')}</b>
              {' '}y <b className="is-volvieron">{entero(volvieron)} {plural(volvieron, 'volvió', 'volvieron')}</b>.
            </p>
          </div>

          <Link to={`/chats?chat=${encodeURIComponent(mejor.userId)}`} className="vr-cliente-mejor" data-ayuda="Abrir el chat">
            <span className="vr-anillo" aria-hidden="true">{avatar(mejor, 0)}</span>
            <span className="vr-cliente-texto">
              <small><Icon name="sparkles" /> Tu mejor cliente</small>
              <strong>{nombre(mejor)}</strong>
              <span>{mejor.compras} {plural(mejor.compras, 'compra', 'compras')}{mejor.comprasAntes ? ` · ${mejor.comprasAntes} antes` : ''}</span>
            </span>
            <span className="vr-cliente-mejor-monto">
              <strong>{usd(mejor.monto)}</strong>
              {chip(mejor)}
            </span>
          </Link>

          {resto.length > 0 && (
            <ol className="vr-clientes" start={2}>
              {resto.map((c, i) => (
                <li key={c.userId} style={{ '--w-n': Math.max(0.04, c.monto / max), '--i': i }}>
                  <Link to={`/chats?chat=${encodeURIComponent(c.userId)}`} className="vr-cliente" data-ayuda="Abrir el chat">
                    {avatar(c, i + 1)}
                    <span className="vr-cliente-texto">
                      <strong>{nombre(c)}</strong>
                      <small>{c.compras} {plural(c.compras, 'compra', 'compras')}{c.comprasAntes ? ` · ${c.comprasAntes} antes` : ''}</small>
                    </span>
                    {chip(c)}
                    <strong className="vr-cliente-monto">{usd(c.monto)}</strong>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </>
      ) : <p className="vr-vacio">Nadie le compró al bot en este período todavía.</p>}
    </Tarjeta>
  );
}

// ── Lo que más vendiste ─────────────────────────────────────────────────────

export function Productos({ productos, ctx }) {
  const top = productos.slice(0, 6);
  const max = Math.max(...top.map(p => p.monto), 1);
  const unidades = productos.reduce((a, p) => a + p.unidades, 0);
  return (
    <Tarjeta icono="package" titulo="Lo que más vendiste" sub={productos.length ? `${entero(unidades)} ${plural(unidades, 'unidad', 'unidades')} de ${productos.length} ${plural(productos.length, 'producto')}, en todas tus tiendas` : 'En todas tus tiendas'}
             onDetalle={productos.length ? () => ctx.abrir('productos') : undefined} ver="Ver todos" className="vr-productos-card">
      {top.length ? (
        <ol className="vr-productos">
          {top.map((p, i) => (
            <li key={p.nombre} style={{ '--i': i }}>
              <button type="button" className="vr-producto" onClick={() => ctx.abrir('productos', p.nombre)}>
                <span className="vr-producto-rank">{i + 1}</span>
                <span className="vr-producto-cuerpo">
                  <span className="vr-producto-top">
                    <span className="vr-producto-nombre">{p.nombre}</span>
                    <strong>{usd(p.monto)}</strong>
                  </span>
                  <span className="vr-producto-barra" aria-hidden="true">
                    <i style={{ width: `${Math.max(2, (p.monto / max) * 100)}%` }}>
                      {p.montoBot > 0 && <b style={{ width: `${Math.max(4, pct(p.montoBot, p.monto))}%` }} />}
                    </i>
                  </span>
                  <span className="vr-producto-meta">
                    {entero(p.unidades)} {plural(p.unidades, 'unidad', 'unidades')} · {entero(p.pedidos)} {plural(p.pedidos, 'pedido')}
                    {p.montoBot > 0 && <span className="vr-producto-bot"><Icon name="bot" /> {pct(p.montoBot, p.monto)}% por el bot</span>}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      ) : <p className="vr-vacio">Sin productos vendidos en este período.</p>}
    </Tarjeta>
  );
}

// ── Cuándo te compran ───────────────────────────────────────────────────────

export function Horarios({ h, ctx }) {
  const conBot = h.delBot.ventas > 0;
  const [modo, setModo] = useState('todas');
  const matriz = modo === 'bot' ? h.bot : h.pedidos;
  const dias = sumaDias(matriz);
  const total = dias.reduce((a, v) => a + v, 0);
  const mejor = mejorFranja(matriz);
  const diaTop = dias.indexOf(Math.max(...dias));
  const pie = mejor
    ? <>Tu mejor momento: <strong>{textoFranja(mejor)}</strong>{total ? <> · el {DIAS[diaTop].toLowerCase()} se llevó el <strong>{pct(dias[diaTop], total)}%</strong></> : null}</>
    : 'Sin compras en este período.';
  return (
    <Tarjeta icono="calendar" titulo="Cuándo te compran" sub={modo === 'bot' ? 'Ventas del bot por día y hora' : 'Pedidos de todas tus tiendas por día y hora'}
             tono={modo === 'bot' ? 'verde' : 'oro'} onDetalle={total ? () => ctx.abrir('horarios', modo === 'bot' ? 'bot' : '') : undefined} className="vr-horarios">
      {conBot && (
        <div className="vr-seg" role="group" aria-label="Qué ventas mostrar">
          <button type="button" className={modo === 'todas' ? 'is-activo' : ''} aria-pressed={modo === 'todas'} onClick={() => setModo('todas')}>Todas las ventas</button>
          <button type="button" className={modo === 'bot' ? 'is-activo is-verde' : ''} aria-pressed={modo === 'bot'} onClick={() => setModo('bot')}><Icon name="bot" /> Las del bot</button>
        </div>
      )}
      <MapaCalor matriz={matriz} unidad={modo === 'bot' ? ['venta', 'ventas'] : ['pedido', 'pedidos']} pie={pie} />
      {total > 0 && (
        <div className="vr-semana">
          <span className="vr-semana-titulo">Por día de la semana</span>
          <ul className="vr-semana-dias">
            {dias.map((v, d) => (
              <li key={d} className={d === diaTop ? 'is-top' : ''} data-ayuda={`${DIAS[d]}: ${v} ${plural(v, modo === 'bot' ? 'venta' : 'pedido', modo === 'bot' ? 'ventas' : 'pedidos')}`}>
                <span className="vr-semana-barra" aria-hidden="true"><i style={{ height: `${Math.max(v ? 6 : 0, (v / Math.max(...dias)) * 100)}%` }} /></span>
                <strong>{pct(v, total)}%</strong>
                <small>{DIAS[d].slice(0, 3)}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Tarjeta>
  );
}

// ── Plata por cobrar ────────────────────────────────────────────────────────

// Lo que quedó a medio camino, junto: cada fila abre la lista para actuar.
export function PorCobrar({ s, x, ctx }) {
  const r = s.bot && !s.bot.error ? s.bot.resumen : null;
  const ml = s.mercadolibre && !s.mercadolibre.error ? s.mercadolibre : null;
  const filas = [
    r && r.sinComprar > 0 && { clave: 'intenciones', icono: 'shoppingCart', texto: `${r.sinComprar} ${plural(r.sinComprar, 'persona recibió', 'personas recibieron')} el link del bot y no compró`, monto: Number(r.montoSinComprar) || 0, abrir: ['bot', 'enviado'] },
    r && r.comprados - r.pagados > 0 && { clave: 'sinPagar', icono: 'clock', texto: `${r.comprados - r.pagados} ${plural(r.comprados - r.pagados, 'compra del bot espera', 'compras del bot esperan')} el pago`, monto: Number(r.montoPendiente) || 0, abrir: ['bot', 'comprado'] },
    x?.carritosSinRecuperar > 0 && { clave: 'carritos', icono: 'shoppingBag', texto: `${x.carritosSinRecuperar} ${plural(x.carritosSinRecuperar, 'carrito abandonado', 'carritos abandonados')} sin recuperar`, monto: x.montoCarritosSinRecuperar, abrir: ['carritos', ''] },
    x?.pedidosPendientes > 0 && { clave: 'pedidos', icono: 'receipt', texto: `${x.pedidosPendientes} ${plural(x.pedidosPendientes, 'pedido de la tienda espera', 'pedidos de la tienda esperan')} el pago`, monto: x.montoPedidosPendientes, abrir: ['shopify', 'pendiente'] },
  ].filter(Boolean);
  const total = filas.reduce((a, f) => a + f.monto, 0);
  const preguntas = ml?.preguntasSinResponder || 0;
  return (
    <section className="card vr-card vr-cobrar is-celeste" aria-labelledby="vr-cobrar-titulo">
      <header className="vr-card-head">
        <span className="vr-card-icono" aria-hidden="true"><Icon name="wallet" /></span>
        <div className="vr-card-titulo">
          <h3 id="vr-cobrar-titulo">Plata por cobrar</h3>
          <small>Ventas que quedaron a mitad de camino</small>
        </div>
      </header>
      {filas.length ? (
        <>
          <p className="vr-cobrar-total"><strong><Numero valor={total} formato={usd} /></strong> que todavía podés recuperar</p>
          <ul className="vr-cobrar-lista">
            {filas.map(f => (
              <li key={f.clave}>
                <button type="button" onClick={() => ctx.abrir(...f.abrir)}>
                  <Icon name={f.icono} className="vr-cobrar-icono" />
                  <span>{f.texto}</span>
                  <strong>{usd(f.monto)}</strong>
                  <Icon name="chevronRight" className="vr-nota-flecha" />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="vr-cobrar-ok"><Icon name="checkCircle" /> Todo lo que se vendió en este período está cobrado.</p>
      )}
      {preguntas > 0 && (
        <Nota to="/tiendas?ver=preguntas" icono="messageQuestion" tono="is-aviso">{preguntas} {plural(preguntas, 'pregunta', 'preguntas')} sin responder en Mercado Libre: una respuesta rápida vende</Nota>
      )}
    </section>
  );
}

// ── De dónde vino cada dólar ────────────────────────────────────────────────

const FUENTE_CANAL = { bot: ['bot', 'pagado'], shopify: ['shopify', ''], tiendanube: ['tiendanube', ''], mercadolibre: ['mercadolibre', ''] };
const ICONO_CANAL = { bot: 'bot', shopify: 'receipt', tiendanube: 'shoppingBag', mercadolibre: 'store' };

export function Origen({ t, ctx }) {
  const partes = t.origen.map(o => ({
    clave: o.clave, label: o.clave === 'shopify' && t.origen.some(x => x.clave === 'bot') ? 'Shopify (sin el bot)' : o.nombre,
    valor: o.monto, clase: `canal-${o.clave}`, icono: ICONO_CANAL[o.clave], sub: `${entero(o.pedidos)} ${plural(o.pedidos, 'pedido')}`,
  }));
  return (
    <section className="card vr-card vr-origen is-oro" aria-labelledby="vr-origen-titulo">
      <header className="vr-card-head">
        <span className="vr-card-icono" aria-hidden="true"><Icon name="barChart" /></span>
        <div className="vr-card-titulo">
          <h3 id="vr-origen-titulo">De dónde vino cada dólar</h3>
          <small>US$ {usdCorto(t.facturado)} facturados, por canal</small>
        </div>
      </header>
      {t.facturado > 0
        ? <Reparto nombre="Facturación por canal" partes={partes} formato={usd} onParte={p => ctx.abrir(...FUENTE_CANAL[p.clave])} />
        : <p className="vr-vacio">Sin ventas en este período.</p>}
    </section>
  );
}

// ── Pedidos y envíos ────────────────────────────────────────────────────────

// Los envíos: un riel por despachar → en camino → entregado (cada parada con
// cuántos hay hoy) y al costado los últimos movimientos.
const ESTADO_ENVIO = {
  confirmado: ['Por despachar', 'celeste'], preparando: ['Por despachar', 'celeste'],
  despachado: ['En camino', 'oro'], en_camino: ['En camino', 'oro'],
  entregado: ['Entregado', 'verde'], problema: ['Con un problema', 'rojo'],
};
const diaHora = f => (f ? f.slice(0, 5) + (f.length > 11 ? ` · ${f.slice(11, 16)}` : '') : null);

export function Envios({ e, ctx }) {
  const ver = filtro => ctx.abrir('envios', filtro);
  if (e.error) return <FallaSeccion icono="send" titulo="Seguimiento de envíos" onDetalle={() => ver()} />;
  const r = e.resumen;
  const paradas = [
    { clave: 'preparando', label: 'Por despachar', valor: r.preparando || 0, icono: 'package', tono: 'celeste' },
    { clave: 'en_camino', label: 'En camino', valor: r.enCamino || 0, icono: 'truck', tono: 'oro' },
    { clave: 'entregado', label: 'Entregados', valor: r.entregados || 0, icono: 'checkCircle', tono: 'verde' },
  ];
  const total = paradas.reduce((a, x) => a + x.valor, 0) + (r.problemas || 0);
  const ultimos = e.ultimos || [];
  // Hasta dónde se enciende el riel: la última parada que tiene algún envío.
  const hastaDonde = paradas.reduce((a, x, i) => (x.valor > 0 ? i : a), -1);
  return (
    <Tarjeta icono="send" titulo="Seguimiento de las compras del bot" sub={total ? `${entero(total)} ${plural(total, 'envío', 'envíos')} en seguimiento` : 'Todavía no hay envíos'} tono="oro" onDetalle={() => ver()} className="vr-envios">
      {total > 0 ? (
        <div className={`vr-envios-cuerpo ${ultimos.length ? '' : 'is-solo'}`}>
          <div className="vr-envios-riel-caja">
            <p className="vr-envios-frase">
              {r.entregados > 0
                ? <><strong>{entero(r.entregados)}</strong> {plural(r.entregados, 'llegó', 'llegaron')} a destino y <strong>{entero((r.preparando || 0) + (r.enCamino || 0))}</strong> {plural((r.preparando || 0) + (r.enCamino || 0), 'sigue', 'siguen')} en marcha.</>
                : <><strong>{entero((r.preparando || 0) + (r.enCamino || 0))}</strong> {plural((r.preparando || 0) + (r.enCamino || 0), 'envío en marcha', 'envíos en marcha')}; todavía ninguno llegó.</>}
            </p>
            <ol className="vr-riel" style={{ '--hasta': Math.max(0, hastaDonde) / (paradas.length - 1) }}>
              {paradas.map((x, i) => (
                <li key={x.clave} className={`is-${x.tono} ${x.valor ? 'is-con' : ''} ${i <= hastaDonde ? 'is-encendida' : ''}`} style={{ '--i': i }}>
                  <button type="button" onClick={() => ver(x.clave)} disabled={!x.valor} data-ayuda={x.valor ? `Ver ${x.label.toLowerCase()}` : undefined}>
                    <span className="vr-riel-nodo" aria-hidden="true"><Icon name={x.icono} /></span>
                    <strong>{entero(x.valor)}</strong>
                    <span>{x.label}</span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
          {ultimos.length > 0 && (
            <div className="vr-envios-ultimos">
              <small className="vr-tienda-rotulo">Últimos movimientos</small>
              <ul>
                {ultimos.map(u => {
                  const [estado, tono] = ESTADO_ENVIO[u.estado] || ['En seguimiento', 'celeste'];
                  return (
                    <li key={u.id}>
                      <span className="vr-avatar tono-0" aria-hidden="true">{iniciales(u.nombre || u.userId || '?')}</span>
                      <span className="vr-envio-texto">
                        <strong>{u.nombre || (u.userId ? `+${u.userId}` : 'Sin nombre')}</strong>
                        <small>{[u.orderName, u.ultimoEvento || u.empresa, u.localidad].filter(Boolean).join(' · ')}</small>
                      </span>
                      <span className="vr-envio-estado">
                        <span className={`vr-chip is-${tono}`}>{estado}</span>
                        {u.ultimoEventoEn && <small>{diaHora(u.ultimoEventoEn)}</small>}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <p className="vr-vacio">Cuando tu asistente venda algo con envío, acá vas a ver por dónde va cada paquete.</p>
      )}
      <div className="vr-notas">
        {r.problemas > 0 && <Nota onClick={() => ver('problema')} icono="alertTriangle" tono="is-error">{r.problemas} {plural(r.problemas, 'envío tiene', 'envíos tienen')} un problema con la entrega: revisalos</Nota>}
        {!e.activo && <Nota to="/envios" icono="info" tono="is-aviso">Los avisos de seguimiento están apagados: el cliente no recibe novedades de su envío</Nota>}
      </div>
    </Tarjeta>
  );
}
