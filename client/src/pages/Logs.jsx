import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Desplegable from '../components/Desplegable.jsx';
import CalendarioRango from '../components/CalendarioRango.jsx';
import { FECHA_RE, fechaLarga, hoyIso, rangoCorto, rangoDe, rangoTexto, sumarDias } from '../components/Periodo.jsx';
import { CargaFlotante, Empty, ErrorCarga, PageHead, Pagination, TablaCargando, TarjetaKpi, useTitulo, BotonActualizar } from '../components/ui.jsx';
import { useApi } from '../lib/api.js';
import { numero, query } from '../lib/format.js';

const NIVELES = { info: 'Info', warn: 'Aviso', error: 'Error' };
// Período: de entrada solo hoy (la tabla tiene miles de filas por día). ?rango=ayer|7 o ?desde=&hasta=.
const RANGOS = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['7', '7 días']];
const nombreRango = r => (r === '7' ? 'Últimos 7 días' : RANGOS.find(([k]) => k === r)?.[1] || 'Fechas elegidas');
const textoRango = (r, desde, hasta) => (r === 'hoy' ? 'Hoy' : r === 'ayer' ? 'Ayer' : r === '7' ? 'En los últimos 7 días'
  : rangoTexto({ desde, hasta }).replace(/^./, c => c.toUpperCase()));
const ORIGENES = { bot: 'Bot', portal: 'Portal' };

const miles = n => Number(n || 0).toLocaleString('es-AR');
// USD con los decimales que hagan falta: una llamada de Haiku cuesta fracciones de centavo.
const usd = n => {
  const v = Number(n || 0);
  if (!v) return 'US$ 0';
  return `US$ ${v.toLocaleString('es-AR', { minimumFractionDigits: v < 0.01 ? 6 : 4, maximumFractionDigits: v < 0.01 ? 6 : 4 })}`;
};
// Para las tarjetas: sin tantos decimales salvo que sea muy poco.
const usdCorto = n => {
  const v = Number(n || 0);
  if (!v) return 'US$ 0';
  return `US$ ${v.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 4 : 2 })}`;
};
const ms = n => (n == null ? null : n < 1000 ? `${n} ms` : `${(n / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} s`);
// "07/12/2026, 10:21:04" (o "2026-12-07 10:21:04") → día y hora por separado.
const partirFecha = f => {
  const m = /^(.+?)[,\sT]+(\d{1,2}:\d{2}(?::\d{2})?)/.exec(String(f || ''));
  return m ? { dia: m[1], hora: m[2] } : { dia: f, hora: '' };
};

// Todo lo que registran el bot y el portal en la tabla Logs (solo admin). Las
// fechas ya vienen en hora de Argentina. Se borran solos a los 7 días.
export default function Logs() {
  useTitulo('Logs');
  const [params, setParams] = useSearchParams();
  const filtros = {
    origen: params.get('origen') || '',
    nivel: params.get('nivel') || '',
    clienteId: params.get('clienteId') || '',
    evento: params.get('evento') || '',
    q: params.get('q') || '',
    page: params.get('page') || '',
  };
  // El período: un preset (hoy por defecto, no va en la URL) o Desde/Hasta elegidos.
  const desdeUrl = params.get('desde') || '';
  const hastaUrl = params.get('hasta') || '';
  const conFechas = FECHA_RE.test(desdeUrl) && FECHA_RE.test(hastaUrl);
  const rango = conFechas ? null : (RANGOS.some(([k]) => k === params.get('rango')) ? params.get('rango') : 'hoy');
  const [desde, hasta] = conFechas ? [desdeUrl, hastaUrl] : rangoDe(rango);
  const { data, error, loading, cambiando, reload } = useApi(`/logs${query({ ...filtros, desde, hasta })}`);
  const clientes = useApi('/usuarios/clientes-activos');
  const tablaRef = useRef(null);
  const [busqueda, setBusqueda] = useState(filtros.q);
  useEffect(() => { setBusqueda(b => (b.trim() === filtros.q ? b : filtros.q)); }, [filtros.q]);

  const cambiar = (cambios, { reemplazar = false } = {}) => {
    const nuevos = new URLSearchParams(params);
    Object.entries({ ...cambios, page: '' }).forEach(([k, v]) => (v ? nuevos.set(k, v) : nuevos.delete(k)));
    setParams(nuevos, { replace: reemplazar });
  };

  // La búsqueda va a la URL (?q=) con un respiro, así no se pide en cada tecla.
  useEffect(() => {
    if (busqueda.trim() === filtros.q) return;
    const t = setTimeout(() => cambiar({ q: busqueda.trim() }, { reemplazar: true }), 400);
    return () => clearTimeout(t);
  }, [busqueda]); // eslint-disable-line react-hooks/exhaustive-deps

  const activos = [filtros.origen, filtros.nivel, filtros.clienteId, filtros.evento, filtros.q, rango !== 'hoy'].filter(Boolean).length;
  const filtrando = Boolean(filtros.origen || filtros.nivel || filtros.clienteId || filtros.evento || filtros.q);
  const limpiar = () => { setBusqueda(''); setParams(new URLSearchParams()); };
  const elegirRango = r => cambiar({ rango: r === 'hoy' ? '' : r, desde: '', hasta: '' });
  const elegirFechas = (d, h) => cambiar({ rango: '', desde: d, hasta: h });
  const dias = data?.diasRetencion ?? 7;

  const t = data?.totales;
  const cacheados = t ? t.cacheLecturaTokens : 0;
  const tokensEntrada = t ? t.inputTokens + t.cacheLecturaTokens + t.cacheEscrituraTokens : 0;
  const alcance = `${textoRango(rango, desde, hasta)}${filtrando ? ', con filtros' : ''}`;

  return (
    <>
      <PageHead icono="terminal" titulo="Logs" sub={`Todo lo que pasa en el bot y en el portal, en hora de Argentina. Se guardan ${data?.diasRetencion ?? 7} días y después se borran solos.`}>
        <BotonActualizar onClick={reload} cargando={loading} />
      </PageHead>

      <div className="adm-resumen adm-resumen-4">
        <TarjetaKpi icono="wallet" valor={data && usdCorto(t.costoUsd)} texto="gastado en Claude" detalle={alcance} />
        <TarjetaKpi icono="arrowUp" tono="plata" valor={data && miles(tokensEntrada)} texto="tokens de entrada"
                    detalle={tokensEntrada ? `${Math.round((cacheados / tokensEntrada) * 100)}% leído de caché` : 'Sin llamadas a Claude'}
                    barra={data && tokensEntrada ? cacheados / tokensEntrada : null} cero={!tokensEntrada} />
        <TarjetaKpi icono="send" tono="jade" valor={data && miles(t.outputTokens)} texto="tokens de salida" detalle="Respuestas y razonamiento" cero={!t?.outputTokens} />
        <TarjetaKpi icono="list" tono="apagado" valor={data && miles(data.total)} texto={data?.total === 1 ? 'registro' : 'registros'} detalle={alcance} cero={!data?.total} />
      </div>

      <section ref={tablaRef} className={`card logs-card ${loading && data && !cambiando ? 'is-loading' : ''}`} aria-label="Registros">
        <CargaFlotante enTarjeta visible={cambiando} titulo="Buscando los registros" />
        <div className="tabla-toolbar logs-toolbar">
          <label className="buscador">
            <Icon name="search" />
            <input type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar texto, número, email o modelo…" aria-label="Buscar en los logs" />
            {busqueda && <button type="button" className="buscador-limpiar" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda"><Icon name="x" /></button>}
          </label>
          <Segmentado etiqueta="Nivel" valor={filtros.nivel} opciones={NIVELES} todos="Todos" onCambiar={v => cambiar({ nivel: v })} tonos />
          <Segmentado etiqueta="Origen" valor={filtros.origen} opciones={ORIGENES} todos="Todo" onCambiar={v => cambiar({ origen: v })} />
          <div className="logs-selects">
            <Fechas rango={rango} desde={desde} hasta={hasta} dias={dias} onRango={elegirRango} onFechas={elegirFechas} />
            <Desplegable etiqueta="Evento" todos="Todos" icono="flag" className="es-codigo" valor={filtros.evento} onCambiar={v => cambiar({ evento: v })}
                         opciones={[...new Set([...(data?.eventos || []), filtros.evento].filter(Boolean))].map(ev => ({ valor: ev, texto: ev }))} />
            <Desplegable etiqueta="Cliente" todos="Todos" icono="store" valor={filtros.clienteId} onCambiar={v => cambiar({ clienteId: v })}
                         opciones={(clientes.data?.clientes || []).map(c => ({ valor: String(c.id), texto: c.razonSocial }))} />
          </div>
          {activos > 0 && (
            <button type="button" className="logs-limpiar" onClick={limpiar} title="Volver a hoy, sin filtros">
              <span className="logs-limpiar-n">{activos}</span> Limpiar filtros <Icon name="x" />
            </button>
          )}
        </div>

        {error && !data ? <ErrorCarga error={error} onReintentar={reload} />
          : !data ? <TablaCargando columnas={5} filas={10} />
          : !data.rows.length ? (
            <Empty icono="list" titulo="Sin registros">
              {activos
                ? <>No hay logs que coincidan con el filtro. <button type="button" className="link-boton" onClick={limpiar}>Volver a hoy sin filtros</button>.</>
                : 'Todavía no se registró nada.'}
            </Empty>
          ) : (
            <>
              <div className="table-wrap">
                <table className="tabla-logs">
                  <thead>
                    <tr><th className="col-fecha">Cuándo</th><th>Evento</th><th>Quién</th><th>Claude / duración</th><th>Detalle</th></tr>
                  </thead>
                  <tbody>
                    {data.rows.map(l => {
                      const f = partirFecha(l.fecha);
                      return (
                        <tr key={l.id} className={`log-${l.nivel}`}>
                          <td className="col-fecha">
                            <span className="log-cuando">
                              <strong>{f.hora}</strong>
                              <small>{f.dia}</small>
                            </span>
                          </td>
                          <td>
                            <div className="log-que">
                              <button type="button" className="log-evento" title="Filtrar por este evento" onClick={() => cambiar({ evento: l.evento })}>{l.evento}</button>
                              <span className="log-marcas">
                                {l.nivel !== 'info' && <span className={`log-nivel log-nivel-${l.nivel}`}><Icon name={l.nivel === 'error' ? 'alertTriangle' : 'alert'} />{NIVELES[l.nivel] || l.nivel}</span>}
                                <span className={`log-origen is-${l.origen}`}>{ORIGENES[l.origen] || l.origen}</span>
                              </span>
                            </div>
                          </td>
                          <td>
                            <div className="log-quien">
                              {l.razonSocial && <span>{l.razonSocial}</span>}
                              {l.userId && <small>{numero(l.userId)}</small>}
                              {l.usuario && <small>{l.usuario}</small>}
                              {!l.razonSocial && !l.userId && !l.usuario && <span className="muted">Sistema</span>}
                            </div>
                          </td>
                          <td><Consumo l={l} /></td>
                          <td className="log-detalle"><Detalle texto={l.detalle} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination page={data.page} totalPages={data.totalPages} total={data.total} pageSize={data.pageSize} unidad="registros" ancla={tablaRef} />
            </>
          )}
      </section>
    </>
  );
}

// Chip de fechas: Hoy, Ayer, los 7 días que se guardan o un rango del calendario
// (solo dentro de esos días: lo anterior ya se borró).
function Fechas({ rango, desde, hasta, dias, onRango, onFechas }) {
  const [abierto, setAbierto] = useState(false);
  const [d, setD] = useState(desde);
  const [h, setH] = useState(hasta);
  const ref = useRef(null);
  useEffect(() => { setD(desde); setH(hasta); }, [desde, hasta, abierto]);
  useEffect(() => {
    if (!abierto) return undefined;
    const cerrar = (e) => { if (!ref.current?.contains(e.target)) setAbierto(false); };
    const tecla = (e) => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('mousedown', cerrar);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', cerrar); document.removeEventListener('keydown', tecla); };
  }, [abierto]);
  const hoy = hoyIso();

  return (
    <div className={`desplegable logs-fechas ${abierto ? 'is-abierto' : ''} ${rango !== 'hoy' ? 'is-elegido' : ''}`} ref={ref}>
      <button type="button" className="desplegable-boton" aria-expanded={abierto} aria-haspopup="dialog" onClick={() => setAbierto(a => !a)}>
        <Icon name="calendar" />
        <span className="desplegable-texto">
          <small>{nombreRango(rango)}</small>
          <strong>{rangoCorto(desde, hasta)}</strong>
        </span>
        <Icon name="chevronDown" className="desplegable-flecha" />
      </button>
      {abierto && (
        <div className="desplegable-panel logs-fechas-panel" role="dialog" aria-label="Elegir fechas">
          <div className="logs-fechas-rapidos" role="radiogroup" aria-label="Período">
            {RANGOS.map(([k, l]) => (
              <button key={k} type="button" role="radio" aria-checked={rango === k} className={rango === k ? 'active' : ''}
                      onClick={() => { setAbierto(false); if (rango !== k) onRango(k); }}>{l}</button>
            ))}
          </div>
          <CalendarioRango desde={d} hasta={h} max={hoy} min={sumarDias(hoy, -(dias - 1))} onCambiar={(nd, nh) => { setD(nd); setH(nh); }} />
          <div className="periodo-elegido">
            <span className={h ? '' : 'is-falta'}>
              <b>{d ? fechaLarga(d) : '—'}</b> <Icon name="arrowRight" /> {h ? <b>{fechaLarga(h)}</b> : 'elegí el último día'}
            </span>
            <button type="button" className="btn btn-primary" disabled={!d || !h} onClick={() => { setAbierto(false); onFechas(d, h); }}>Ver estas fechas</button>
          </div>
          <p className="logs-fechas-nota">Los registros se guardan {dias} días.</p>
        </div>
      )}
    </div>
  );
}

// Filtro de pocas opciones fijas como botones pegados (el elegido en oro).
function Segmentado({ etiqueta, valor, opciones, todos, onCambiar, tonos = false }) {
  return (
    <div className="segmentado logs-seg" role="radiogroup" aria-label={etiqueta}>
      {[['', todos], ...Object.entries(opciones)].map(([k, v]) => (
        <button key={k || 'todos'} type="button" role="radio" aria-checked={valor === k}
                className={`${valor === k ? 'active' : ''} ${tonos && k ? `is-${k}` : ''}`} onClick={() => valor !== k && onCambiar(k)}>
          {tonos && k && <i aria-hidden="true" />}{v}
        </button>
      ))}
    </div>
  );
}

// Modelo, tokens y costo (solo en las llamadas a Claude) y cuánto tardó.
function Consumo({ l }) {
  const hayTokens = l.inputTokens != null || l.outputTokens != null;
  if (!l.modelo && !hayTokens && l.duracionMs == null) return <span className="muted">—</span>;
  return (
    <div className="log-consumo">
      {(l.modelo || l.costoUsd != null) && (
        <span className="log-consumo-linea">
          {l.modelo && <code>{l.modelo}</code>}
          {l.costoUsd != null && <strong>{usd(l.costoUsd)}</strong>}
        </span>
      )}
      {hayTokens && (
        <small title="Entrada sin caché · leída de caché · escrita en caché → salida (incluye razonamiento)">
          {miles(l.inputTokens)} + {miles(l.cacheLecturaTokens)} caché + {miles(l.cacheEscrituraTokens)} esc. → {miles(l.outputTokens)}
        </small>
      )}
      {l.duracionMs != null && <small className="log-duracion"><Icon name="clock" /> {ms(l.duracionMs)}</small>}
    </div>
  );
}

// Detalle corto en una línea; si es largo (o JSON), se expande al tocarlo.
function Detalle({ texto }) {
  if (!texto) return <span className="muted">—</span>;
  let lindo = texto;
  try { const obj = JSON.parse(texto); if (obj && typeof obj === 'object') lindo = JSON.stringify(obj, null, 2); } catch { /* texto plano */ }
  if (lindo.length <= 140 && !lindo.includes('\n')) return <span>{lindo}</span>;
  return (
    <details>
      <summary>{texto.slice(0, 120)}{texto.length > 120 ? '…' : ''}</summary>
      <pre>{lindo}</pre>
    </details>
  );
}
