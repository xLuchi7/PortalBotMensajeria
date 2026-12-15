import { useState } from 'react';
import Icon from './Icon.jsx';

// Calendario de rango en laca (reemplaza al <input type="date"> nativo, cuyo
// desplegable dibuja el sistema y no se puede estilizar). Primer toque = desde,
// segundo = hasta (si es anterior, pasa a ser el nuevo desde); mientras falta el
// hasta, el rango se previsualiza al pasar el mouse. Fechas 'AAAA-MM-DD'.
// Semanas de lunes a domingo; no se puede elegir después de `max` ni antes de `min` (opcional).

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const partes = s => { const [a, m, d] = s.split('-').map(Number); return [a, m - 1, d]; };

export default function CalendarioRango({ desde, hasta, max, min = null, onCambiar }) {
  // Abre en el mes del "desde": así se ve dónde arranca el rango (el "hasta" suele ser hoy).
  const [mes, setMes] = useState(() => { const [a, m] = partes(desde || hasta || max); return [a, m]; });
  const [hover, setHover] = useState(null);
  const [a, m] = mes;
  const eligiendoFin = Boolean(desde && !hasta);

  // 6 semanas fijas: el panel no salta de alto al cambiar de mes.
  const primero = new Date(Date.UTC(a, m, 1));
  const corrimiento = (primero.getUTCDay() + 6) % 7; // lunes = 0
  const dias = Array.from({ length: 42 }, (_, i) => {
    const f = new Date(Date.UTC(a, m, 1 - corrimiento + i));
    return { iso: f.toISOString().slice(0, 10), dia: f.getUTCDate(), delMes: f.getUTCMonth() === m };
  });

  const fin = hasta || (eligiendoFin && hover && hover >= desde ? hover : null);
  const mover = n => setMes(([x, y]) => { const f = new Date(Date.UTC(x, y + n, 1)); return [f.getUTCFullYear(), f.getUTCMonth()]; });
  const [maxA, maxM] = partes(max);
  const hayProximo = a < maxA || (a === maxA && m < maxM);
  const [minA, minM] = min ? partes(min) : [-Infinity, 0];
  const hayAnterior = a > minA || (a === minA && m > minM);

  const elegir = (dia) => {
    if (!eligiendoFin || dia < desde) onCambiar(dia, null);
    else onCambiar(desde, dia);
  };

  return (
    <div className="cal" onMouseLeave={() => setHover(null)}>
      <div className="cal-head">
        <button type="button" className="cal-nav" onClick={() => mover(-1)} disabled={!hayAnterior} aria-label="Mes anterior"><Icon name="arrowLeft" /></button>
        <strong aria-live="polite">{MESES[m]} {a}</strong>
        <button type="button" className="cal-nav" onClick={() => mover(1)} disabled={!hayProximo} aria-label="Mes siguiente"><Icon name="arrowRight" /></button>
      </div>
      <div className="cal-grilla" role="grid" aria-label={`${MESES[m]} ${a}`}>
        {DIAS.map((d, i) => <span key={i} className="cal-dow" aria-hidden="true">{d}</span>)}
        {dias.map(d => {
          const deshabilitado = d.iso > max || Boolean(min && d.iso < min);
          const esDesde = d.iso === desde;
          const esHasta = d.iso === fin;
          const adentro = desde && fin && d.iso > desde && d.iso < fin;
          const [da, dm, dd] = partes(d.iso);
          return (
            <button key={d.iso} type="button" disabled={deshabilitado}
                    className={`cal-dia ${d.delMes ? '' : 'is-fuera'} ${esDesde ? 'is-desde' : ''} ${esHasta ? 'is-hasta' : ''} ${adentro ? 'is-rango' : ''} ${desde && fin && desde !== fin && (esDesde || esHasta) ? 'is-punta' : ''} ${d.iso === max ? 'is-hoy' : ''}`}
                    aria-pressed={esDesde || esHasta} aria-label={`${dd} de ${MESES[dm]} de ${da}`}
                    onMouseEnter={() => setHover(d.iso)} onFocus={() => setHover(d.iso)} onClick={() => elegir(d.iso)}>
              <span>{d.dia}</span>
            </button>
          );
        })}
      </div>
      <p className="cal-ayuda">{eligiendoFin ? 'Ahora tocá el último día.' : 'Tocá el primer día del período.'}</p>
    </div>
  );
}

