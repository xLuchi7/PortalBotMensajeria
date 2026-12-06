import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useClienteId } from '../lib/auth.jsx';
import Icon from '../components/Icon.jsx';
import AprendizajeForm from '../components/AprendizajeForm.jsx';
import { MasBuscado } from '../components/Asistente.jsx';
import { CargaFlotante, Empty, ErrorCarga, PageHead, Pagination, Stat, Stats, paginaDe, useTitulo } from '../components/ui.jsx';
import { useApi } from '../lib/api.js';
import { fecha, numero, plural, query } from '../lib/format.js';

// Consultas: qué buscan los clientes y quién preguntó por su pedido. Arriba, lo
// que sirve para decidir (lo más buscado y lo que te piden y no tenés); abajo, la
// actividad día por día. Una búsqueda es una fila aunque el bot haya encontrado
// varios artículos (los procedures las juntan).

const PERIODOS = [[7, '7 días'], [30, '30 días'], [90, '90 días'], [0, 'Todo']];
const TIPOS = [
  ['', 'Todo'],
  ['articulo', 'Productos'],
  ['noEsta', 'No están'],
  ['sinStock', 'Sin stock'],
  ['pedido', 'Pedidos'],
];
const ESTADO_PEDIDO = { pendiente: 'Pendiente', confirmado: 'Confirmado', entregado: 'Entregado', cancelado: 'Cancelado', reclamado: 'Reclamado', solucionado: 'Solucionado' };

export default function Consultas() {
  useTitulo('Consultas');
  const clienteId = useClienteId();
  const rutaApi = `/clientes/${clienteId}`;
  const base = ''; // links del negocio: sin el Cliente en la URL
  const [params, setParams] = useSearchParams();
  const dias = params.get('dias') === null ? 30 : Number(params.get('dias')) || 0;
  const tipo = params.get('tipo') || '';
  const q = params.get('q') || '';
  const [ensenar, setEnsenar] = useState(null);
  const actividadRef = useRef(null);

  const resumen = useApi(`${rutaApi}/consultas/resumen?dias=${dias}`);
  const act = useApi(`${rutaApi}/consultas${query({ dias, tipo, q, page: paginaDe(params) > 1 ? paginaDe(params) : '' })}`);
  const r = resumen.data;
  const n = r?.numeros;
  const periodo = dias ? `en los últimos ${dias} días` : 'desde que empezó';

  // Cambia parámetros conservando el resto; cualquier filtro vuelve a la página 1.
  const cambiar = (cambios) => {
    const nuevos = new URLSearchParams(params);
    Object.entries({ ...cambios, page: '' }).forEach(([k, v]) => (v !== '' && v != null ? nuevos.set(k, v) : nuevos.delete(k)));
    setParams(nuevos, { replace: true });
  };
  const verTermino = (texto) => {
    cambiar({ q: texto, tipo: '' });
    actividadRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <>
      <PageHead icono="messageQuestion" titulo="Consultas"
                sub="Qué buscan tus clientes y quién preguntó por su pedido. Ideal para detectar productos que te faltan.">
        <div className="segmentado" role="radiogroup" aria-label="Período">
          {PERIODOS.map(([d, label]) => (
            <button key={label} type="button" role="radio" aria-checked={dias === d} className={dias === d ? 'active' : ''}
                    onClick={() => cambiar({ dias: d === 30 ? '' : String(d) })}>
              {label}
            </button>
          ))}
        </div>
      </PageHead>
      <CargaFlotante visible={resumen.cambiando} detalle={periodo} />

      {resumen.error && !r ? <ErrorCarga error={resumen.error} onReintentar={resumen.reload} /> : (
        <>
          <Stats>
            <Stat icono="search" valor={n?.busquedas} cargando={!n}
                  texto={n ? `${plural(n.busquedas, 'búsqueda')} de ${n.personas} ${plural(n.personas, 'persona')}` : 'búsquedas'} />
            <Stat icono="messageQuestion" tono="warning" valor={n?.noEncontradas} cargando={!n}
                  texto="no encontraron lo que buscaban" alerta={n?.noEncontradas ? 'warning' : null} />
            <Stat icono="package" tono="danger" valor={n?.sinStock} cargando={!n} texto="lo encontraron sin stock" />
            <Stat icono="truck" tono="info" valor={n?.pedidos} cargando={!n}
                  texto={n ? `${plural(n.pedidos, 'consulta')} por un pedido` : 'consultas por un pedido'} />
          </Stats>

          <div className="ryu-grilla consultas-grilla">
            <LoMasBuscado datos={r?.masBuscado} cargando={!r} periodo={periodo} onVer={verTermino} />
            <MasBuscado datos={r?.perdidas} cargando={!r} periodo={periodo} base={base} conPie={false} />
          </div>
        </>
      )}

      <section ref={actividadRef} className={`card consultas-actividad ${act.loading && act.data && !act.cambiando ? 'is-loading' : ''}`} aria-labelledby="consultas-actividad">
        <CargaFlotante enTarjeta visible={act.cambiando && !resumen.cambiando} titulo="Buscando las consultas" />
        <div className="consultas-actividad-head">
          <div>
            <h2 id="consultas-actividad">Actividad</h2>
            <p>Cada búsqueda y cada consulta por un pedido, de la más nueva a la más vieja.</p>
          </div>
          <Buscador valor={q} onBuscar={v => cambiar({ q: v })} />
        </div>
        <div className="segmentado consultas-tipos" role="radiogroup" aria-label="Qué mostrar">
          {TIPOS.map(([t, label]) => (
            <button key={label} type="button" role="radio" aria-checked={tipo === t} className={tipo === t ? 'active' : ''}
                    onClick={() => cambiar({ tipo: t })}>
              {label}
            </button>
          ))}
        </div>

        {act.error && !act.data ? <ErrorCarga error={act.error} onReintentar={act.reload} />
          : !act.data ? <ActividadCargando />
          : !act.data.rows.length ? (
            q || tipo ? (
              <Empty icono="search" titulo="No hay nada con ese filtro">
                Probá con otra palabra o <button type="button" className="link-boton" onClick={() => cambiar({ q: '', tipo: '' })}>mirá todo</button>.
              </Empty>
            ) : (
              <Empty icono="messageQuestion" titulo={`Nadie consultó nada ${periodo}`}>
                Cada vez que alguien busque un producto o pregunte por su pedido, lo vas a ver acá.
              </Empty>
            )
          ) : (
            <>
              <Actividad filas={act.data.rows} base={base} onEnsenar={texto => setEnsenar({ pregunta: `Si preguntan por “${texto}”` })} />
              <Pagination page={act.data.page} totalPages={act.data.totalPages} total={act.data.total}
                          pageSize={act.data.pageSize} unidad="consultas" ancla={actividadRef} />
            </>
          )}
      </section>

      <AprendizajeForm clienteId={clienteId} inicial={ensenar} onClose={() => setEnsenar(null)} />
    </>
  );
}

// ── Lo más buscado ──────────────────────────────────────────────────────────
// Por personas distintas (si alguien busca lo mismo cinco veces, cuenta una).
// Tocar un término filtra la actividad por esa palabra.
const RESULTADO = {
  hay: ['verde', 'Lo tenés'],
  sinStock: ['rosado', 'Sin stock'],
  noEsta: ['gris', 'No está en tu catálogo'],
};

function LoMasBuscado({ datos, cargando, periodo, onVer }) {
  const items = datos?.items || [];
  const max = Math.max(1, ...items.map(i => i.personas));
  return (
    <section className="card inicio-card buscado-card consultas-top">
      <div className="inicio-card-head">
        <div>
          <h3>Lo más buscado</h3>
          <span className="inicio-card-sub">Lo que más personas buscaron {periodo}</span>
        </div>
        {datos?.terminos > 0 && (
          <span className="buscado-total"><strong>{datos.terminos}</strong> {plural(datos.terminos, 'palabra distinta', 'palabras distintas')}</span>
        )}
      </div>
      {cargando ? (
        <div className="buscado-lista">{[0, 1, 2, 3].map(i => <span key={i} className="skeleton" style={{ width: `${85 - i * 14}%`, height: '1.2em', display: 'block', margin: '0.55rem 0' }} />)}</div>
      ) : !items.length ? (
        <div className="buscado-vacio">
          <span><Icon name="search" /></span>
          <p><strong>Todavía no buscaron productos {periodo}.</strong> Cuando el bot busque algo en tu catálogo, aparece acá.</p>
        </div>
      ) : (
        <ol className="buscado-lista">
          {items.map(i => {
            const [tonoRes, etiqueta] = RESULTADO[i.resultado] || RESULTADO.hay;
            return (
              <li key={i.texto}>
                <button type="button" className="buscado-nombre consultas-termino" onClick={() => onVer(i.texto)}
                        title="Ver quién lo buscó">
                  “{i.texto}”
                </button>
                <span className="buscado-meta">
                  <span className={`buscado-etiqueta tono-${tonoRes}`}>{etiqueta}</span>
                </span>
                <span className="buscado-barra"><span style={{ width: `${(i.personas / max) * 100}%` }} /></span>
                <strong className="buscado-veces">{i.personas}</strong>
                <small className="buscado-detalle">
                  {plural(i.personas, 'persona')}{i.veces > i.personas ? ` · ${i.veces} veces` : ''}
                </small>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

// ── Actividad ───────────────────────────────────────────────────────────────

// "02/12/2026" → "Hoy", "Ayer", "Lunes 30/11" o "30/11/2025" si es de otro año.
function nombreDia(dia) {
  const [d, m, a] = dia.split('/').map(Number);
  if (!d) return dia;
  const f = new Date(a, m - 1, d);
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const dif = Math.round((hoy - f) / 86400000);
  if (dif === 0) return 'Hoy';
  if (dif === 1) return 'Ayer';
  const corto = `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
  if (dif > 1 && dif < 7) return `${f.toLocaleDateString('es-AR', { weekday: 'long' }).replace(/^./, c => c.toUpperCase())} ${corto}`;
  return a === hoy.getFullYear() ? corto : dia;
}

function Actividad({ filas, base, onEnsenar }) {
  // Agrupadas por día, en el orden en que vienen (de la más nueva a la más vieja).
  const dias = [];
  filas.forEach((c, i) => {
    const { dia, hora } = fecha(c.fecha);
    if (!dias.length || dias[dias.length - 1].dia !== dia) dias.push({ dia, filas: [] });
    dias[dias.length - 1].filas.push({ ...c, hora, clave: `${c.tipo}-${c.userId}-${c.fecha}-${i}` });
  });
  return (
    <div className="consultas-dias">
      {dias.map(d => (
        <section key={d.dia} className="consultas-dia">
          <h3 className="consultas-dia-titulo">{nombreDia(d.dia)}</h3>
          <ul className="consultas-lista">
            {d.filas.map(c => <FilaActividad key={c.clave} c={c} base={base} onEnsenar={onEnsenar} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}

function FilaActividad({ c, base, onEnsenar }) {
  const quien = (
    <Link to={`${base}/chats?chat=${encodeURIComponent(c.userId)}`} className="consultas-quien" title="Abrir el chat">
      {c.contactoNombre || numero(c.userId)}
    </Link>
  );

  if (c.tipo === 'pedido') {
    return (
      <li className="consultas-fila tono-celeste">
        <span className="consultas-hora">{c.hora}</span>
        <span className="consultas-icono"><Icon name="truck" /></span>
        <div className="consultas-texto">
          <p>{quien} preguntó por su pedido{c.veces > 1 ? <span className="consultas-veces"> · {c.veces} veces</span> : null}</p>
          {c.pedidoId && <small>Pedido #{c.pedidoId}</small>}
        </div>
        {c.pedidoEstado && <span className={`badge badge-${c.pedidoEstado}`}>{ESTADO_PEDIDO[c.pedidoEstado] || c.pedidoEstado}</span>}
      </li>
    );
  }

  const noEsta = c.encontrados === 0;
  const sinStock = !noEsta && c.sinStock === c.encontrados;
  const tonoFila = noEsta ? 'gris' : sinStock ? 'rosado' : 'oro';
  return (
    <li className={`consultas-fila tono-${tonoFila}`}>
      <span className="consultas-hora">{c.hora}</span>
      <span className="consultas-icono"><Icon name="search" /></span>
      <div className="consultas-texto">
        <p>{quien} buscó <strong className="consultas-buscado">“{c.texto}”</strong></p>
        {noEsta ? (
          <small>No está en tu catálogo.</small>
        ) : c.articulos.length === 1 ? (
          <small>Encontró <span className="consultas-articulo">{c.articulos[0]}</span>{sinStock ? ', sin stock.' : '.'}</small>
        ) : (
          <small title={c.articulos.join('\n')}>
            Encontró {c.encontrados} artículos{c.sinStock > 0 ? ` (${c.sinStock} sin stock)` : ''}: {c.articulos.slice(0, 2).join(', ')}{c.articulos.length > 2 ? ` y ${c.articulos.length - 2} más.` : '.'}
          </small>
        )}
      </div>
      {noEsta ? (
        <button type="button" className="buscado-accion" onClick={() => onEnsenar(c.texto)}>
          <Icon name="sparkles" /> Enseñale al bot
        </button>
      ) : sinStock && c.articuloId ? (
        <Link to={`${base}/articulos?ver=${c.articuloId}`} className="buscado-accion"><Icon name="package" /> Ver artículo</Link>
      ) : null}
    </li>
  );
}

function ActividadCargando() {
  return (
    <div className="consultas-dias" aria-hidden="true">
      <span className="skeleton consultas-dia-titulo" style={{ width: 60, height: '0.9em', display: 'block' }} />
      <ul className="consultas-lista">
        {[0, 1, 2, 3, 4].map(i => (
          <li key={i} className="consultas-fila">
            <span className="skeleton" style={{ width: 36, height: '0.8em' }} />
            <span className="skeleton consultas-icono" />
            <div className="consultas-texto">
              <span className="skeleton" style={{ width: `${70 - i * 8}%`, height: '0.95em', display: 'block' }} />
              <span className="skeleton" style={{ width: `${50 - i * 5}%`, height: '0.8em', display: 'block', marginTop: 6 }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Buscador de la actividad: busca al dejar de escribir (o con Enter).
function Buscador({ valor, onBuscar }) {
  const [texto, setTexto] = useState(valor);
  useEffect(() => { setTexto(valor); }, [valor]);
  useEffect(() => {
    if (texto === valor) return undefined;
    const t = setTimeout(() => onBuscar(texto.trim()), 350);
    return () => clearTimeout(t);
  }, [texto]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <label className="consultas-buscar">
      <Icon name="search" />
      <input type="search" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Buscar por palabra, nombre o número"
             aria-label="Buscar en la actividad" onKeyDown={e => { if (e.key === 'Enter') onBuscar(texto.trim()); }} />
    </label>
  );
}
