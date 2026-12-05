import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import { fechaLarga } from './Periodo.jsx';
import { dolares } from '../lib/format.js';

// Piezas comunes del tablero de Ventas (pages/Ventas.jsx, VentasTablero.jsx y
// VentasModales.jsx): formatos, el número que sube, la variación contra el
// período anterior, las curvas, y los marcos de sección y de tarjeta.

export const pct = (parte, total) => (total ? Math.round((parte / total) * 100) : 0);
export const entero = n => Math.round(Number(n) || 0).toLocaleString('es-AR');
export const usd = n => dolares(Number(n) || 0);

export const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

// Eje del gráfico: "1,5 k", "2 M".
export function usdCorto(n) {
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M`;
  if (a >= 1e3) return `${(n / 1e3).toLocaleString('es-AR', { maximumFractionDigits: 1 })} k`;
  return entero(n);
}

// 47 → "47 min", 95 → "1 h 35 min", 3000 → "2 días".
export function duracion(min) {
  if (min == null) return null;
  if (min < 1) return 'menos de 1 min';
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  return `${Math.round(min / 1440)} días`;
}

export function hace(iso) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} d`;
}

// El número sube desde 0 (o desde el valor anterior) en un instante: llama la atención
// sin demorar la lectura. Se anima también con "reducir movimiento" (decisión de ellos).
function useContador(valor, ms = 900) {
  const [v, setV] = useState(0);
  const desdeRef = useRef(0);
  useEffect(() => {
    const fin = Number(valor) || 0;
    const ini = desdeRef.current;
    if (ini === fin) { setV(fin); return undefined; }
    let raf;
    const t0 = performance.now();
    const paso = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      const e = 1 - (1 - k) ** 3;
      setV(ini + (fin - ini) * e);
      if (k < 1) raf = requestAnimationFrame(paso);
      else desdeRef.current = fin;
    };
    raf = requestAnimationFrame(paso);
    return () => { cancelAnimationFrame(raf); desdeRef.current = fin; };
  }, [valor, ms]);
  return v;
}

export function Numero({ valor, formato = entero }) {
  const v = useContador(valor);
  const fin = Number(valor) || 0;
  // Mientras sube, sin decimales que bailen; al llegar, el formato completo.
  return <>{formato(Math.abs(v - fin) < 1e-6 ? fin : Math.round(v))}</>;
}

// Variación contra el período anterior: verde si mejoró, bermellón si empeoró.
// `plano`: solo el texto con su flechita (las fichas de arriba, como el pulso del Dashboard).
export function Delta({ actual, previo, vs, bueno = 'sube', chico = false, plano = false }) {
  if (previo == null || actual == null) return null;
  const ayuda = vs ? `Contra ${vs}` : undefined;
  const clases = `vr-delta ${chico ? 'is-chico' : ''} ${plano ? 'is-plano' : ''}`;
  if (!previo) {
    if (!actual) return null;
    return <span className={`${clases} is-bien`} data-ayuda={ayuda}>Nuevo</span>;
  }
  const p = ((actual - previo) / Math.abs(previo)) * 100;
  if (Math.abs(p) < 0.5) return <span className={`${clases} is-igual`} data-ayuda={ayuda}>{plano ? 'sin cambio' : '='}</span>;
  const n = Math.abs(p) >= 100 ? Math.round(Math.abs(p)).toLocaleString('es-AR') : Math.abs(p).toLocaleString('es-AR', { maximumFractionDigits: 1 });
  const tono = (p > 0) === (bueno === 'sube') ? 'bien' : 'mal';
  return (
    <span className={`${clases} is-${tono} ${p > 0 ? 'is-sube' : 'is-baja'}`} data-ayuda={ayuda}>
      <Icon name={plano ? 'trendingUp' : 'arrowUp'} />{plano ? `${p > 0 ? '+' : '−'}${n}%` : `${n}%`}
    </span>
  );
}

// Curva suave que pasa por cada punto (Catmull-Rom, la misma del Dashboard).
export function curva(pts) {
  if (!pts.length) return '';
  // Los puntos de control no salen del rango de los datos: la curva nunca baja de cero.
  const ys = pts.map(q => q[1]);
  const y = v => Math.min(Math.max(...ys), Math.max(Math.min(...ys), v)).toFixed(2);
  let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1] || pts[i];
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const [x3, y3] = pts[i + 2] || pts[i + 1];
    d += ` C${(x1 + (x2 - x0) / 6).toFixed(2)},${y(y1 + (y2 - y0) / 6)} ${(x2 - (x3 - x1) / 6).toFixed(2)},${y(y2 - (y3 - y1) / 6)} ${x2.toFixed(2)},${y2.toFixed(2)}`;
  }
  return d;
}

// Curva del período, con el valor de cada día al pasar el mouse.
export function Tendencia({ serie, formato, tono = 'oro', alto = 64, nombre }) {
  const id = useId().replace(/:/g, '');
  const [hover, setHover] = useState(null);
  if (!serie || serie.length < 2) return null;
  const n = serie.length;
  const max = Math.max(...serie.map(p => p.valor), 0);
  const pts = serie.map((p, i) => [(i / (n - 1)) * 100, max ? 38 - (p.valor / max) * 32 : 38]);
  const linea = curva(pts);
  const mover = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))));
  };
  const total = serie.reduce((a, p) => a + p.valor, 0);
  const h = hover != null ? serie[hover] : null;
  return (
    <div className={`vr-tendencia is-${tono}`} style={{ '--alto': `${alto}px` }} onMouseMove={mover} onMouseLeave={() => setHover(null)}
         role="img" aria-label={`${nombre}: ${formato(total)} en ${n} días`}>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={`vrt-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" className="vr-tendencia-stop-a" />
            <stop offset="100%" className="vr-tendencia-stop-b" />
          </linearGradient>
        </defs>
        <path d={`${linea} L100,40 L0,40 Z`} fill={`url(#vrt-${id})`} />
        <path d={linea} className="vr-tendencia-linea" vectorEffect="non-scaling-stroke" />
      </svg>
      {h && (
        <>
          <span className="vr-tendencia-cursor" style={{ left: `${pts[hover][0]}%` }} />
          <span className="vr-tendencia-punto" style={{ left: `${pts[hover][0]}%`, top: `${(pts[hover][1] / 40) * 100}%` }} />
          <span className="vr-tendencia-tip" style={{ left: `${Math.min(84, Math.max(16, pts[hover][0]))}%` }}>
            <b>{formato(h.valor)}</b><small>{fechaLarga(h.dia)}</small>
          </span>
        </>
      )}
    </div>
  );
}

// Curva chiquita del pie de cada ficha (decorativa: el valor está en el texto).
// Con muchos días, promedia de a 3 para que muestre la tendencia y no el ruido.
export function MiniCurva({ serie }) {
  const n = serie.length;
  const valores = n > 14
    ? serie.map((_, i) => { const v = serie.slice(Math.max(0, i - 1), i + 2); return v.reduce((a, p) => a + p.valor, 0) / v.length; })
    : serie.map(p => p.valor);
  const max = Math.max(...valores, 0);
  if (!max || n < 2) return <span className="vr-kpi-curva is-vacia" />;
  const linea = curva(valores.map((v, i) => [(i / (n - 1)) * 100, 34 - (v / max) * 28]));
  return (
    <svg className="vr-kpi-curva" viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true">
      <path d={`${linea} L100,36 L0,36 Z`} className="vr-kpi-curva-area" />
      <path d={linea} className="vr-kpi-curva-linea" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Seccion({ id, icono, titulo, sub, children }) {
  return (
    <section className="vr-seccion" id={id} aria-labelledby={`${id}-titulo`}>
      <div className="vr-seccion-head">
        <span className="vr-seccion-sello" aria-hidden="true"><Icon name={icono} /></span>
        <div className="vr-seccion-titulo">
          <h2 id={`${id}-titulo`}>{titulo}</h2>
          <p>{sub}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

// `ver`: el texto del botón del detalle ("Ver detalle", "Ver todos").
export function Tarjeta({ icono, titulo, sub, tono = 'oro', onDetalle, ver = 'Ver detalle', className = '', children }) {
  return (
    <article className={`card vr-card is-${tono} ${className}`}>
      <header className="vr-card-head">
        <span className="vr-card-icono" aria-hidden="true"><Icon name={icono} /></span>
        <div className="vr-card-titulo">
          <h3>{titulo}</h3>
          {sub && <small>{sub}</small>}
        </div>
        {onDetalle && <button type="button" className="btn btn-outline btn-sm vr-ver" onClick={onDetalle}>{ver} <Icon name="arrowRight" /></button>}
      </header>
      {children}
    </article>
  );
}

// Una parte que no cargó no tira abajo el resto del reporte.
export function FallaSeccion({ icono, titulo, onDetalle }) {
  return (
    <Tarjeta icono={icono} titulo={titulo} onDetalle={onDetalle}>
      <div className="alert alert-error">No se pudo cargar esta parte del reporte. Probá de nuevo en un rato{onDetalle ? ' o abrí el detalle' : ''}.</div>
    </Tarjeta>
  );
}

// El número que importa de cada tarjeta: etiqueta, monto que sube, variación y bajada.
export function Destacado({ etiqueta, valor, formato = usd, delta, bajada, chico = false }) {
  return (
    <div className={`vr-destacado ${chico ? 'is-chico' : ''}`}>
      <span className="vr-etiqueta">{etiqueta}</span>
      <div className="vr-monto-fila">
        <strong className="vr-monto"><Numero valor={valor} formato={formato} /></strong>
        {delta}
      </div>
      {bajada && <p className="vr-bajada">{bajada}</p>}
    </div>
  );
}

export function Nota({ onClick, to, icono = 'arrowRight', tono = '', children }) {
  const cuerpo = <><Icon name={icono} /><span>{children}</span><Icon name="chevronRight" className="vr-nota-flecha" /></>;
  if (to) return <Link to={to} className={`vr-nota ${tono}`}>{cuerpo}</Link>;
  return <button type="button" className={`vr-nota ${tono}`} onClick={onClick}>{cuerpo}</button>;
}

// Reparto en una barra partida (canales, estados): la barra arriba y una fila por
// parte con su monto y su %. Tocar una fila abre su detalle. Las clases de cada
// parte (`canal-*`, `vr-t-*`) dan el color (--canal-c).
export function Reparto({ partes, formato = entero, onParte, nombre }) {
  const total = partes.reduce((a, p) => a + p.valor, 0);
  if (!total) return null;
  return (
    <div className="vr-reparto">
      <div className="vr-reparto-barra" role="img" aria-label={`${nombre}: ${partes.map(p => `${p.label} ${formato(p.valor)} (${pct(p.valor, total)}%)`).join(', ')}`}>
        {partes.filter(p => p.valor > 0).map((p, i) => <span key={p.clave} className={p.clase} style={{ flexGrow: p.valor, '--i': i }} />)}
      </div>
      <ul className="vr-reparto-lista">
        {partes.map(p => (
          <li key={p.clave} className={p.clase}>
            <button type="button" onClick={() => onParte?.(p)} disabled={!p.valor || !onParte}>
              {p.icono ? <Icon name={p.icono} className="vr-reparto-icono" /> : <i aria-hidden="true" />}
              <span className="vr-reparto-nombre">{p.label}{p.sub && <small>{p.sub}</small>}</span>
              <strong>{formato(p.valor)}</strong>
              <small className="vr-reparto-pct">{pct(p.valor, total)}%</small>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
