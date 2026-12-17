import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useClienteId } from '../lib/auth.jsx';
import Icon from '../components/Icon.jsx';
import { fechaCorta, fechaLarga, sumarDias, hoyIso } from '../components/Periodo.jsx';
import { CargaFlotante, Empty, ErrorCarga, PageHead, Stat, Stats, TablaCargando, useTitulo } from '../components/ui.jsx';
import { useApi } from '../lib/api.js';
import { plural, query } from '../lib/format.js';

// Experiencia Web: qué tan cómoda es la tienda para los visitantes, con lo que
// mide Microsoft Clarity (docs/FUNCIONES.md › Microsoft Clarity). RyuHub guarda una
// foto por día (la API de Clarity solo da las últimas 24 h): se ven los días ya
// guardados hasta ayer. Las grabaciones y mapas de calor se abren en Clarity.

const PERIODOS = [[7, '7 días'], [30, '30 días'], [90, '90 días']];
const SENALES = [
  { clave: 'rage', label: 'Clics de bronca', ayuda: 'Varios clics seguidos en el mismo lugar: algo no responde o no se entiende.' },
  { clave: 'dead', label: 'Clics sin respuesta', ayuda: 'Clics en algo que parece un botón o link y no hace nada.' },
  { clave: 'quickback', label: 'Vuelven enseguida', ayuda: 'Entran a una página y vuelven atrás al toque: no era lo que esperaban.' },
  { clave: 'errores', label: 'Errores', ayuda: 'Errores de la página o clics que terminan en un error.' },
];

const num = n => Number(n || 0).toLocaleString('es-AR');
const decimal = n => Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 1 });
function duracion(seg) {
  const s = Math.round(Number(seg) || 0);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
}
const sinEsquema = url => String(url || '').replace(/^https?:\/\//, '');

export default function ExperienciaWeb() {
  useTitulo('Experiencia Web');
  const clienteId = useClienteId();
  const [params, setParams] = useSearchParams();
  const dias = PERIODOS.some(([d]) => d === Number(params.get('dias'))) ? Number(params.get('dias')) : 30;
  const hasta = sumarDias(hoyIso(), -1);
  const desde = sumarDias(hasta, -(dias - 1));
  const { data, error, reload, cambiando } = useApi(`/clientes/${clienteId}/clarity/resumen${query({ desde, hasta })}`);
  const [orden, setOrden] = useState('friccion');

  const t = data?.totales;
  const conexion = data?.conexion;
  const proyecto = conexion?.proyectoId ? `https://clarity.microsoft.com/projects/view/${conexion.proyectoId}` : null;
  const cambiarDias = d => {
    const nuevos = new URLSearchParams(params);
    if (d === 30) nuevos.delete('dias'); else nuevos.set('dias', String(d));
    setParams(nuevos, { replace: true });
  };

  return (
    <>
      <PageHead icono="mousePointer" titulo="Experiencia Web"
                sub="Cómo se mueven los visitantes en tu tienda y en qué páginas se traban. Los datos son de Microsoft Clarity.">
        <div className="segmentado" role="radiogroup" aria-label="Período">
          {PERIODOS.map(([d, label]) => (
            <button key={d} type="button" role="radio" aria-checked={dias === d} className={dias === d ? 'active' : ''} onClick={() => cambiarDias(d)}>
              {label}
            </button>
          ))}
        </div>
        {proyecto && (
          <a className="btn btn-outline" href={`${proyecto}/impressions`} target="_blank" rel="noopener noreferrer">
            <Icon name="externalLink" /> Ver grabaciones
          </a>
        )}
      </PageHead>
      <CargaFlotante visible={cambiando} detalle={`los últimos ${dias} días`} />

      {error && !data ? <ErrorCarga error={error} onReintentar={reload} />
        : !data ? <Cargando />
        : !conexion && !t.fotos ? (
          <div className="card">
            <Empty icono="mousePointer" titulo="Conectá Microsoft Clarity">
              Clarity es gratis: graba cómo navegan los visitantes de tu tienda y te marca dónde se traban.
              Instalalo en tu tienda y conectalo desde <Link to="/integraciones#clarity">Integraciones</Link>.
            </Empty>
          </div>
        ) : (
          <>
            {conexion && conexion.estado !== 'activa' && conexion.ultimoError && (
              <div className="alert alert-error">
                <Icon name="alert" /> {conexion.ultimoError} <Link to="/integraciones#clarity">Revisar la conexión</Link>
              </div>
            )}
            {!conexion && (
              <div className="alert alert-info">Clarity está desconectado: ves lo que se guardó hasta {t.ultima ? fechaLarga(t.ultima) : 'que se desconectó'}.</div>
            )}

            {!t.fotos ? (
              <div className="card">
                <Empty icono="clock" titulo="Todavía no hay datos de este período">
                  {conexion?.ultimaFecha
                    ? 'Probá con un período más largo.'
                    : 'Estamos trayendo la primera foto de Clarity. Si recién lo instalaste en la tienda, los datos aparecen a medida que entran visitas.'}
                </Empty>
              </div>
            ) : (
              <div className={`xw-cuerpo ${cambiando ? 'is-cambiando' : ''}`}>
                <Stats>
                  <Stat icono="users" valor={num(t.sesiones)}
                        texto={t.sesionesBot ? `visitas (${num(t.sesionesBot)} de robots)` : plural(t.sesiones, 'visita')} />
                  <Stat icono="alertTriangle" tono="danger" valor={decimal(t.friccion)} texto="señales de fricción cada 100 visitas" />
                  <Stat icono="arrowUp" tono="info" valor={t.scrollProm == null ? '—' : `${Math.round(t.scrollProm)} %`} texto="de la página bajan en promedio" />
                  <Stat icono="clock" tono="success" valor={duracion(t.tiempoActivoProm)} texto="activos por visita" />
                </Stats>
                {t.fotos < dias && (
                  <p className="xw-nota muted">
                    {t.fotos === 1 ? 'Hay 1 día guardado' : `Hay ${t.fotos} días guardados`} en este período, desde el {fechaLarga(t.primera)}: la historia se arma desde que se conectó Clarity.
                  </p>
                )}

                <div className="ryu-grilla ryu-grilla-principal">
                  <Paginas paginas={data.paginas} promedio={t.friccion} orden={orden} onOrden={setOrden} piso={data.piso} proyecto={proyecto} />
                  <Senales totales={t} />
                </div>

                <div className="ryu-grilla ryu-grilla-tres">
                  <PorDia dias={data.porDia} />
                  <Corte titulo="Por dispositivo" filas={data.dispositivos} promedio={t.friccion} />
                  <Corte titulo="Por canal" filas={data.canales} promedio={t.friccion} />
                </div>
              </div>
            )}
          </>
        )}
    </>
  );
}

function Cargando() {
  return (
    <>
      <Stats>
        {[0, 1, 2, 3].map(i => <Stat key={i} icono="mousePointer" cargando texto=" " />)}
      </Stats>
      <div className="card"><TablaCargando filas={8} columnas={5} /></div>
    </>
  );
}

// Fricción de una fila contra la de toda la tienda: el doble o más, marcada.
const esAlta = (f, promedio) => promedio > 0 && f >= promedio * 2 && f >= 5;

function Friccion({ valor, promedio }) {
  const alta = esAlta(valor, promedio);
  return (
    <span className={`xw-friccion ${alta ? 'is-alta' : ''}`} title={alta ? 'Más del doble que el promedio de tu tienda' : undefined}>
      {alta && <Icon name="alertTriangle" />}
      {decimal(valor)}
      {alta && <span className="sr-only"> (alta)</span>}
    </span>
  );
}

function Paginas({ paginas, promedio, orden, onOrden, piso, proyecto }) {
  const filas = [...paginas]
    .sort((a, b) => (orden === 'friccion' ? b.friccion - a.friccion || b.sesiones - a.sesiones : b.sesiones - a.sesiones))
    .slice(0, 15);
  return (
    <section className="card xw-paginas" aria-labelledby="xw-paginas">
      <div className="xw-card-head">
        <div>
          <h2 id="xw-paginas">{orden === 'friccion' ? 'Páginas con más fricción' : 'Páginas más visitadas'}</h2>
          <p className="muted">Señales cada 100 visitas. Solo páginas con {piso} visitas o más.</p>
        </div>
        <div className="segmentado" role="radiogroup" aria-label="Ordenar páginas">
          {[['friccion', 'Más fricción'], ['sesiones', 'Más visitadas']].map(([o, label]) => (
            <button key={o} type="button" role="radio" aria-checked={orden === o} className={orden === o ? 'active' : ''} onClick={() => onOrden(o)}>{label}</button>
          ))}
        </div>
      </div>
      {!filas.length ? (
        <Empty icono="fileText" titulo="Todavía hay pocas visitas por página">Cuando cada página junte unas visitas más, vas a ver cuáles traban a la gente.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="xw-tabla">
            <thead>
              <tr>
                <th>Página</th>
                <th className="col-num">Visitas</th>
                <th className="col-num">Fricción</th>
                <th className="col-num" title={SENALES[0].ayuda}>Bronca</th>
                <th className="col-num" title={SENALES[1].ayuda}>Sin resp.</th>
                <th className="col-num" title={SENALES[2].ayuda}>Vuelven</th>
                <th className="col-num">Scroll</th>
              </tr>
            </thead>
            <tbody>
              {filas.map(p => (
                <tr key={p.url}>
                  <td className="xw-url">
                    <a href={`https://${p.url}`} target="_blank" rel="noopener noreferrer" title="Abrir la página">{sinEsquema(p.url)}</a>
                  </td>
                  <td className="col-num">{num(p.sesiones)}</td>
                  <td className="col-num"><Friccion valor={p.friccion} promedio={promedio} /></td>
                  <td className="col-num">{decimal(p.rage)}</td>
                  <td className="col-num">{decimal(p.dead)}</td>
                  <td className="col-num">{decimal(p.quickback)}</td>
                  <td className="col-num">{p.scrollProm == null ? '—' : `${Math.round(p.scrollProm)} %`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {proyecto && (
        <p className="xw-pie">
          Para ver qué pasó, mirá las grabaciones de esa página en{' '}
          <a href={`${proyecto}/impressions`} target="_blank" rel="noopener noreferrer">Clarity</a> o su{' '}
          <a href={`${proyecto}/heatmaps`} target="_blank" rel="noopener noreferrer">mapa de calor</a>.
        </p>
      )}
    </section>
  );
}

function Senales({ totales }) {
  const max = Math.max(...SENALES.map(s => totales[s.clave] || 0), 1);
  return (
    <section className="card xw-senales" aria-labelledby="xw-senales">
      <h2 id="xw-senales">Dónde se traban</h2>
      <p className="muted">De cada 100 visitas, cuántas tuvieron cada señal.</p>
      <ul className="xw-barras">
        {SENALES.map(s => (
          <li key={s.clave} title={s.ayuda}>
            <span className="xw-barras-nombre">{s.label}<small>{s.ayuda}</small></span>
            <span className="xw-barras-valor">{decimal(totales[s.clave])}</span>
            <span className="xw-barras-barra"><i style={{ width: `${((totales[s.clave] || 0) / max) * 100}%` }} /></span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Corte({ titulo, filas, promedio }) {
  const max = Math.max(...filas.map(f => f.sesiones), 1);
  return (
    <section className="card xw-corte">
      <h2>{titulo}</h2>
      {!filas.length ? <p className="muted">Sin datos en este período.</p> : (
        <ul className="xw-barras">
          {filas.slice(0, 6).map(f => (
            <li key={f.valor} title={`${num(f.sesiones)} ${plural(f.sesiones, 'visita')} · ${decimal(f.friccion)} señales cada 100`}>
              <span className="xw-barras-nombre">{f.valor}</span>
              <span className="xw-barras-valor">
                {num(f.sesiones)} <small>{plural(f.sesiones, 'visita')} ·</small> <Friccion valor={f.friccion} promedio={promedio} /> <small>fricción</small>
              </span>
              <span className="xw-barras-barra"><i style={{ width: `${(f.sesiones / max) * 100}%` }} /></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PorDia({ dias }) {
  const max = Math.max(...dias.map(d => d.sesiones), 1);
  return (
    <section className="card xw-dias">
      <h2>Visitas por día</h2>
      {!dias.length ? <p className="muted">Sin datos en este período.</p> : (
        <>
          <div className="xw-columnas" role="img" aria-label={`Visitas por día, de ${fechaCorta(dias[0].fecha)} a ${fechaCorta(dias[dias.length - 1].fecha)}`}>
            {dias.map(d => (
              <span key={d.fecha} className="xw-columna"
                    title={`${fechaLarga(d.fecha)}${d.dias > 1 ? ` (junta ${d.dias} días)` : ''}: ${num(d.sesiones)} ${plural(d.sesiones, 'visita')} · ${decimal(d.friccion)} señales cada 100`}>
                <i style={{ height: `${Math.max(2, (d.sesiones / max) * 100)}%` }} />
              </span>
            ))}
          </div>
          <div className="xw-columnas-eje muted">
            <span>{fechaCorta(dias[0].fecha)}</span>
            <span>{fechaCorta(dias[dias.length - 1].fecha)}</span>
          </div>
          <table className="sr-only">
            <thead><tr><th>Día</th><th>Visitas</th><th>Fricción cada 100</th></tr></thead>
            <tbody>{dias.map(d => <tr key={d.fecha}><td>{fechaLarga(d.fecha)}</td><td>{d.sesiones}</td><td>{decimal(d.friccion)}</td></tr>)}</tbody>
          </table>
        </>
      )}
    </section>
  );
}
