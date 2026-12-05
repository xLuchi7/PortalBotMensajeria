import { useMemo, useState } from 'react';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import { Contacto, Empty } from './ui.jsx';
import { fechaLarga } from './Periodo.jsx';
import { DIAS, duracion, entero, pct, usd } from './VentasBase.jsx';
import { MapaCalor, franja, mejorFranja, sumaDias, sumaHoras, textoFranja } from './VentasTablero.jsx';
import { plural } from '../lib/format.js';

// Los "Ver todo" del tablero de Ventas que no son una fuente (esos van en
// VentasDetalle.jsx): productos, horarios, clientes del bot y la facturación día
// por día. Sus datos ya vienen en el reporte (`extras` y `totales`), así que se
// filtran y ordenan acá mismo, sin pedir nada. Mismo marco que VentasDetalle
// (clases vr-det-*), y van en la URL igual (?ver=productos&filtro=…).

export const MODALES = ['productos', 'horarios', 'clientes', 'dias'];

const CONF = {
  productos: { titulo: 'Lo que más vendiste', icono: 'package', tono: 'oro' },
  horarios: { titulo: 'Cuándo te compran', icono: 'clock', tono: 'oro' },
  clientes: { titulo: 'Tus clientes de WhatsApp', icono: 'users', tono: 'verde' },
  dias: { titulo: 'Facturación día por día', icono: 'calendar', tono: 'oro' },
};

const CANALES = [['shopify', 'Shopify'], ['tiendanube', 'Tiendanube'], ['mercadolibre', 'Mercado Libre']];
const sinAcentos = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export default function VentasModal({ tipo, data, filtroInicial, texto, onCerrar }) {
  const c = CONF[tipo];
  const x = data.extras && !data.extras.error ? data.extras : null;
  let cuerpo = null;
  if (tipo === 'productos' && x) cuerpo = <ModalProductos productos={x.productos} buscarInicial={filtroInicial} />;
  if (tipo === 'horarios' && x) cuerpo = <ModalHorarios h={x.horarios} modoInicial={filtroInicial === 'bot' ? 'bot' : 'todas'} />;
  if (tipo === 'clientes' && x) cuerpo = <ModalClientes clientes={x.clientes} e={x.embudo} />;
  if (tipo === 'dias' && data.totales?.serie) cuerpo = <ModalDias t={data.totales} />;
  return (
    <Modal open onClose={onCerrar} wide className={`vr-modal is-${c.tono}`}>
      <header className="vr-det-head">
        <span className="vr-det-icono" aria-hidden="true"><Icon name={c.icono} /></span>
        <div className="vr-det-titulo">
          <h3>{c.titulo}</h3>
          <small>Del período elegido: <strong>{texto}</strong></small>
        </div>
        <button type="button" className="icon-btn vr-det-cerrar" onClick={onCerrar} aria-label="Cerrar"><Icon name="x" /></button>
      </header>
      {cuerpo || (
        <div className="vr-det-tabla">
          <Empty icono={c.icono} titulo="No hay datos para mostrar">Probá con otro período.</Empty>
        </div>
      )}
    </Modal>
  );
}

function Resumen({ items }) {
  return <ul className="vr-det-resumen">{items.map(([valor, etiqueta]) => <li key={etiqueta}><strong>{valor}</strong><span>{etiqueta}</span></li>)}</ul>;
}

function Buscador({ valor, onCambio, placeholder }) {
  return (
    <label className="buscador vr-det-buscar">
      <Icon name="search" />
      <input type="search" value={valor} onChange={e => onCambio(e.target.value)} placeholder={placeholder} aria-label="Buscar" />
      {valor && <button type="button" className="buscador-limpiar" onClick={() => onCambio('')} aria-label="Limpiar búsqueda"><Icon name="x" /></button>}
    </label>
  );
}

function Tabla({ columnas, anchos, filas, pie, vacio }) {
  if (!filas.length) return <div className="vr-det-tabla">{vacio}</div>;
  return (
    <div className="vr-det-tabla">
      <table className="vr-det-grilla vr-det-numeros">
        <colgroup>{anchos.map((a, i) => <col key={i} style={{ width: `${a}%` }} />)}</colgroup>
        <thead><tr>{columnas.map((col, i) => <th key={i}>{col}</th>)}</tr></thead>
        <tbody>
          {filas.map(([clave, celdas]) => <tr key={clave}>{celdas.map((celda, j) => <td key={j} data-label={columnas[j] || undefined}>{celda}</td>)}</tr>)}
        </tbody>
        {pie && <tfoot><tr>{pie.map((celda, j) => <td key={j} data-label={j ? columnas[j] : undefined}>{celda}</td>)}</tr></tfoot>}
      </table>
    </div>
  );
}

// ── Productos ───────────────────────────────────────────────────────────────

function ModalProductos({ productos, buscarInicial }) {
  const [busqueda, setBusqueda] = useState(buscarInicial || '');
  const [canal, setCanal] = useState('');
  const [orden, setOrden] = useState('monto');
  const valor = p => (canal === 'bot' ? p.montoBot : canal ? p.canales[canal] || 0 : p.monto);
  const chips = [['', 'Todos', productos.length], ['bot', 'Los vendió el bot', productos.filter(p => p.montoBot > 0).length],
    ...CANALES.map(([k, n]) => [k, n, productos.filter(p => p.canales[k] > 0).length]).filter(ch => ch[2] > 0)];
  const q = sinAcentos(busqueda.trim());
  const filas = productos
    .filter(p => !canal || valor(p) > 0)
    .filter(p => !q || sinAcentos(p.nombre).includes(q))
    .sort((a, b) => (orden === 'unidades' ? b.unidades - a.unidades : valor(b) - valor(a)));
  const total = productos.reduce((a, p) => a + p.monto, 0);
  const unidades = productos.reduce((a, p) => a + p.unidades, 0);
  const bot = productos.reduce((a, p) => a + p.montoBot, 0);
  return (
    <>
      <Resumen items={[[usd(total), 'facturado en productos'], [entero(unidades), plural(unidades, 'unidad vendida', 'unidades vendidas')], [usd(bot), 'lo vendió el bot']]} />
      <div className="vr-det-barra">
        <div className="chip-row vr-det-filtros">
          {chips.map(([clave, label, n]) => (
            <button key={clave || 'todos'} type="button" className={`chip ${canal === clave ? 'active' : ''}`} onClick={() => setCanal(clave)}>{label} <span>{n}</span></button>
          ))}
        </div>
        <Buscador valor={busqueda} onCambio={setBusqueda} placeholder="Buscar un producto" />
      </div>
      <div className="vr-seg vr-det-orden" role="group" aria-label="Ordenar por">
        <button type="button" className={orden === 'monto' ? 'is-activo' : ''} aria-pressed={orden === 'monto'} onClick={() => setOrden('monto')}>Por facturación</button>
        <button type="button" className={orden === 'unidades' ? 'is-activo' : ''} aria-pressed={orden === 'unidades'} onClick={() => setOrden('unidades')}>Por unidades</button>
      </div>
      <Tabla
        columnas={['#', 'Producto', 'Unidades', 'Pedidos', canal === 'bot' ? 'Del bot' : 'Facturado', 'Del bot', '% del total']}
        anchos={[6, 37, 11, 10, 14, 12, 10]}
        filas={filas.map((p, i) => [p.nombre, [
          <span key="r" className="vr-det-rank">{i + 1}</span>,
          <strong key="n" className="vr-det-producto">{p.nombre}</strong>,
          entero(p.unidades),
          entero(p.pedidos),
          <strong key="m">{usd(valor(p))}</strong>,
          p.montoBot > 0 ? <span key="b" className="vr-det-bot"><Icon name="bot" /> {usd(p.montoBot)}</span> : <span key="b" className="field-hint">-</span>,
          `${pct(valor(p), canal === 'bot' ? bot : total)}%`,
        ]])}
        vacio={<Empty icono="package" titulo="No hay productos con este filtro">Probá con otra búsqueda o canal.</Empty>}
      />
      <footer className="vr-det-pie"><span className="field-hint">Los montos son lo que se cobró por cada producto, en dólares, sin los pedidos cancelados.</span></footer>
    </>
  );
}

// ── Horarios ────────────────────────────────────────────────────────────────

function ModalHorarios({ h, modoInicial }) {
  const [modo, setModo] = useState(h.delBot.ventas ? modoInicial : 'todas');
  const matriz = modo === 'bot' ? h.bot : h.pedidos;
  const dias = sumaDias(matriz);
  const horas = sumaHoras(matriz);
  const total = dias.reduce((a, v) => a + v, 0);
  const maxDia = Math.max(1, ...dias);
  const maxHora = Math.max(1, ...horas);
  const mejor = mejorFranja(matriz);
  const horaTop = horas.indexOf(Math.max(...horas));
  const finde = dias[5] + dias[6];
  const unidad = modo === 'bot' ? ['venta', 'ventas'] : ['pedido', 'pedidos'];
  const fuera = h.delBot.fuera;
  return (
    <>
      <Resumen items={[
        [entero(total), `${plural(total, unidad[0], unidad[1])} en el período`],
        [mejor ? textoFranja(mejor) : '-', 'tu mejor momento'],
        [`${pct(finde, total)}%`, 'el fin de semana'],
      ]} />
      {h.delBot.ventas > 0 && (
        <div className="vr-seg" role="group" aria-label="Qué ventas mostrar">
          <button type="button" className={modo === 'todas' ? 'is-activo' : ''} aria-pressed={modo === 'todas'} onClick={() => setModo('todas')}>Todas las ventas</button>
          <button type="button" className={modo === 'bot' ? 'is-activo is-verde' : ''} aria-pressed={modo === 'bot'} onClick={() => setModo('bot')}><Icon name="bot" /> Las del bot</button>
        </div>
      )}
      <div className={`vr-horarios-modal ${modo === 'bot' ? 'is-verde' : 'is-oro'}`}>
        <MapaCalor grande matriz={matriz} unidad={unidad} pie="Pasá el mouse por una hora para ver cuánto se vendió." />
        <div className="vr-horarios-sumas">
          <section>
            <h4>Por día de la semana</h4>
            <ul className="vr-barras-dias">
              {dias.map((v, d) => (
                <li key={d}>
                  <span>{DIAS[d]}</span>
                  <span className="vr-barra-h" aria-hidden="true"><i style={{ width: `${(v / maxDia) * 100}%` }} /></span>
                  <strong>{entero(v)}</strong>
                  <small>{pct(v, total)}%</small>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h4>Por hora del día</h4>
            <div className="vr-barras-horas" role="img" aria-label={`El pico es ${franja(horaTop)}`}>
              {horas.map((v, hr) => (
                <span key={hr} className={hr === horaTop && v ? 'is-pico' : ''} data-ayuda={`${franja(hr)}: ${v} ${plural(v, unidad[0], unidad[1])}`}>
                  <i style={{ height: `${Math.max(v ? 4 : 0, (v / maxHora) * 100)}%` }} />
                </span>
              ))}
            </div>
            <div className="vr-barras-horas-eje" aria-hidden="true">{[0, 6, 12, 18, 23].map(hr => <small key={hr}>{hr} h</small>)}</div>
            <ul className="vr-horarios-claves">
              {total > 0 && <li><Icon name="clock" /><span>La hora pico es <strong>{franja(horaTop)}</strong>.</span></li>}
              {modo === 'bot' && fuera.ventas > 0 && <li><Icon name="moon" /><span><strong>{fuera.ventas} de {h.delBot.ventas}</strong> ventas del bot ({usd(fuera.monto)}) fueron de noche o el fin de semana, cuando nadie atiende.</span></li>}
              {modo === 'todas' && total > 0 && <li><Icon name="megaphone" /><span>Si hacés publicidad, concentrá el presupuesto {mejor ? textoFranja(mejor) : 'en tu mejor momento'}.</span></li>}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}

// ── Clientes del bot ────────────────────────────────────────────────────────

function ModalClientes({ clientes, e }) {
  const [busqueda, setBusqueda] = useState('');
  const [filtro, setFiltro] = useState('');
  const q = sinAcentos(busqueda.trim());
  const qDigitos = busqueda.replace(/\D/g, '');
  const volvieron = clientes.filter(c => c.comprasAntes > 0 || c.compras > 1);
  const filas = clientes
    .filter(c => !filtro || (filtro === 'volvieron' ? c.comprasAntes > 0 || c.compras > 1 : !c.comprasAntes && c.compras === 1))
    .filter(c => !q || sinAcentos(c.nombre).includes(q) || (qDigitos && c.userId.includes(qDigitos)));
  const total = clientes.reduce((a, c) => a + c.monto, 0);
  return (
    <>
      <Resumen items={[[entero(e?.pagaron ?? clientes.length), plural(e?.pagaron ?? clientes.length, 'persona compró', 'personas compraron')], [usd(total), 'entre todas'], [usd(clientes.length ? total / clientes.length : 0), 'por persona, en promedio']]} />
      <div className="vr-det-barra">
        <div className="chip-row vr-det-filtros">
          {[['', 'Todos', clientes.length], ['volvieron', 'Volvieron a comprar', volvieron.length], ['nuevos', 'Primera compra', clientes.length - volvieron.length]].map(([clave, label, n]) => (
            <button key={clave || 'todos'} type="button" className={`chip ${filtro === clave ? 'active' : ''}`} onClick={() => setFiltro(clave)}>{label} <span>{n}</span></button>
          ))}
        </div>
        <Buscador valor={busqueda} onCambio={setBusqueda} placeholder="Buscar por nombre o número" />
      </div>
      <Tabla
        columnas={['Cliente', 'Compras', 'Compras anteriores', 'Última compra', 'Total']}
        anchos={[38, 13, 18, 16, 15]}
        filas={filas.map(c => [c.userId, [
          <Contacto key="c" userId={c.userId} nombre={c.nombre} />,
          entero(c.compras),
          c.comprasAntes ? <span key="a" className="vr-chip is-verde">{c.comprasAntes} antes</span> : <span key="a" className="vr-chip">Primera vez</span>,
          c.ultima ? fechaLarga(c.ultima) : '-',
          <strong key="t">{usd(c.monto)}</strong>,
        ]])}
        vacio={<Empty icono="users" titulo="No hay clientes con este filtro">Probá con otra búsqueda.</Empty>}
      />
      <footer className="vr-det-pie"><span className="field-hint">Tocá un cliente para abrir su chat.{clientes.length >= 100 ? ' Se muestran los 100 que más compraron.' : ''}</span></footer>
    </>
  );
}

// ── Facturación día por día ─────────────────────────────────────────────────

function ModalDias({ t }) {
  const canales = CANALES.filter(([k]) => t.origen.some(o => o.clave === k || (k === 'shopify' && o.clave === 'bot')));
  const conBot = t.serie[0].bot != null && t.origen.some(o => o.clave === 'bot');
  const [soloConVentas, setSoloConVentas] = useState(false);
  const dias = useMemo(() => [...t.serie].reverse().map(d => ({ ...d, total: d.shopify + d.tiendanube + d.mercadolibre })), [t.serie]);
  const filas = soloConVentas ? dias.filter(d => d.total > 0) : dias;
  const suma = k => dias.reduce((a, d) => a + (d[k] || 0), 0);
  const total = suma('total');
  const mejor = dias.reduce((m, d) => (d.total > m.total ? d : m), dias[0]);
  const conVentas = dias.filter(d => d.total > 0).length;
  const columnas = ['Día', ...canales.map(([k, n]) => n), 'Total', ...(conBot ? ['Del bot'] : []), 'Pedidos', 'Anterior'];
  const ancho = 78 / (columnas.length - 1);
  return (
    <>
      <Resumen items={[[usd(total), 'facturado'], [usd(dias.length ? total / dias.length : 0), 'por día, en promedio'], [mejor?.total ? `${fechaLarga(mejor.dia)}` : '-', mejor?.total ? `tu mejor día (${usd(mejor.total)})` : 'tu mejor día']]} />
      <div className="vr-det-barra">
        <div className="chip-row vr-det-filtros">
          <button type="button" className={`chip ${!soloConVentas ? 'active' : ''}`} onClick={() => setSoloConVentas(false)}>Todos los días <span>{dias.length}</span></button>
          <button type="button" className={`chip ${soloConVentas ? 'active' : ''}`} onClick={() => setSoloConVentas(true)}>Con ventas <span>{conVentas}</span></button>
        </div>
      </div>
      <Tabla
        columnas={columnas}
        anchos={[100 - ancho * (columnas.length - 1), ...Array(columnas.length - 1).fill(ancho)]}
        filas={filas.map(d => [d.dia, [
          <span key="d" className={d.dia === mejor?.dia && d.total ? 'vr-det-mejor' : ''}>{fechaLarga(d.dia)}{d.dia === mejor?.dia && d.total ? <small> Mejor día</small> : null}</span>,
          ...canales.map(([k]) => (d[k] ? usd(d[k]) : <span key={k} className="field-hint">-</span>)),
          <strong key="t">{usd(d.total)}</strong>,
          ...(conBot ? [d.bot ? <span key="b" className="vr-det-bot"><Icon name="bot" /> {usd(d.bot)}</span> : <span key="b" className="field-hint">-</span>] : []),
          entero(d.pedidos),
          <span key="a" className="field-hint">{usd(d.anterior)}</span>,
        ]])}
        pie={['Total', ...canales.map(([k]) => usd(suma(k))), <strong key="t">{usd(total)}</strong>, ...(conBot ? [usd(suma('bot'))] : []), entero(suma('pedidos')), usd(suma('anterior'))]}
        vacio={<Empty icono="calendar" titulo="No hubo ventas en este período">Probá con un período más largo.</Empty>}
      />
      <footer className="vr-det-pie"><span className="field-hint">"Período anterior" es lo que facturaste el día equivalente del período anterior ({duracion(dias.length * 1440)} antes).</span></footer>
    </>
  );
}
