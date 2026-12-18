import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import CalendarioRango from './CalendarioRango.jsx';
import { FECHA_RE, fechaLarga, hoyIso, rangoCorto, rangoDe } from './Periodo.jsx';

// Período de las bandejas (Chats, Atención Humana, Reclamos): sin comparar contra
// otro período, a diferencia del Dashboard. Vive en la URL: ?rango=hoy|7|90|todo o
// ?desde=AAAA-MM-DD&hasta=AAAA-MM-DD; sin nada son los últimos 30 días.

export const PERIODO_DEFAULT = '30';
const PRESETS = [['hoy', 'Hoy'], ['7', '7 días'], ['30', '30 días'], ['90', '90 días'], ['todo', 'Todo el historial']];

// { preset, desde, hasta }: desde/hasta null = sin filtro (preset "todo").
export function periodoDe(rango, desdeUrl, hastaUrl) {
  if (!rango && FECHA_RE.test(desdeUrl || '') && FECHA_RE.test(hastaUrl || '')) {
    return { preset: null, desde: desdeUrl, hasta: hastaUrl };
  }
  const preset = PRESETS.some(([c]) => c === rango) ? rango : PERIODO_DEFAULT;
  if (preset === 'todo') return { preset, desde: null, hasta: null };
  const [desde, hasta] = rangoDe(preset);
  return { preset, desde, hasta };
}

const etiqueta = p => (p.preset ? PRESETS.find(([c]) => c === p.preset)[1] : rangoCorto(p.desde, p.hasta));

export default function FiltroFecha({ periodo, onPreset, onFechas }) {
  const [abierto, setAbierto] = useState(false);
  const [d, setD] = useState(periodo.desde || '');
  const [h, setH] = useState(periodo.hasta || '');
  const ref = useRef(null);
  useEffect(() => { setD(periodo.desde || ''); setH(periodo.hasta || ''); }, [periodo.desde, periodo.hasta]);
  useEffect(() => {
    if (!abierto) return undefined;
    const cerrar = e => { if (!ref.current?.contains(e.target)) setAbierto(false); };
    const tecla = e => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('mousedown', cerrar);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', cerrar); document.removeEventListener('keydown', tecla); };
  }, [abierto]);

  return (
    <div className="filtro-fecha" ref={ref}>
      <button type="button" className={`filtro-fecha-chip ${periodo.preset === 'todo' ? '' : 'is-on'}`} aria-expanded={abierto}
              onClick={() => setAbierto(a => !a)} title="Elegí de qué fechas ver los chats. Lo que espera respuesta se ve siempre.">
        <Icon name="calendar" /> {etiqueta(periodo)} <Icon name="chevronDown" />
      </button>
      {abierto && (
        <div className="dash-fechas-panel filtro-fecha-panel">
          <div className="dash-presets">
            {PRESETS.map(([clave, label]) => (
              <button key={clave} type="button" className={periodo.preset === clave ? 'active' : ''}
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
