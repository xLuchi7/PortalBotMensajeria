import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from './Icon.jsx';
import CalendarioRango from './CalendarioRango.jsx';

// Filtro de período de las pantallas de "cómo te va" (Dashboard y Ventas): los
// períodos de siempre a la vista y, al lado, el chip de fechas, que muestra el rango
// que se está viendo y contra cuál se compara (todas las variaciones son contra ese).
// Tocarlo abre ayer, 90 días y el calendario para elegir Desde y Hasta.
// El período vive en la URL: ?rango=<preset> o ?desde=AAAA-MM-DD&hasta=AAAA-MM-DD.

// ── Fechas ──────────────────────────────────────────────────────────────────

export const DIAS_SEMANA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
export const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const fechaCorta = iso => { const d = new Date(`${iso}T12:00:00Z`); return `${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`; };
export const fechaLarga = iso => { const d = new Date(`${iso}T12:00:00Z`); return `${DIAS_SEMANA[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`; };
export const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

export function hoyIso() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
export function sumarDias(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const diasEntre = (desde, hasta) => Math.round((new Date(`${hasta}T00:00:00Z`) - new Date(`${desde}T00:00:00Z`)) / 86400000) + 1;

export function rangoDe(clave) {
  const hoy = hoyIso();
  const [a, m] = hoy.split('-').map(Number);
  switch (clave) {
    case 'hoy': return [hoy, hoy];
    case 'ayer': return [sumarDias(hoy, -1), sumarDias(hoy, -1)];
    case '30': return [sumarDias(hoy, -29), hoy];
    case '90': return [sumarDias(hoy, -89), hoy];
    case 'mes': return [`${hoy.slice(0, 8)}01`, hoy];
    case 'mesPasado': {
      const ini = new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 10);
      const fin = new Date(Date.UTC(a, m - 1, 0)).toISOString().slice(0, 10);
      return [ini, fin];
    }
    default: return [sumarDias(hoy, -6), hoy];
  }
}

export const PERIODOS = [['hoy', 'Hoy'], ['7', '7 días'], ['30', '30 días'], ['mes', 'Este mes'], ['mesPasado', 'Mes pasado']];

// "del 3 al 9 de nov", "el lun 4 nov".
export function rangoTexto(r) {
  if (r.desde === r.hasta) return `el ${fechaLarga(r.desde)}`;
  const [a, b] = [new Date(`${r.desde}T12:00:00Z`), new Date(`${r.hasta}T12:00:00Z`)];
  if (a.getUTCMonth() === b.getUTCMonth()) return `del ${a.getUTCDate()} al ${b.getUTCDate()} de ${MESES[b.getUTCMonth()]}`;
  return `del ${fechaCorta(r.desde)} al ${fechaCorta(r.hasta)}`;
}

// El período elegido en palabras, para las frases ("Lo que atendió … en los últimos 7 días").
export function textoPeriodo(preset, desde, hasta) {
  switch (preset) {
    case 'hoy': return 'hoy';
    case 'ayer': return 'ayer';
    case '7': return 'en los últimos 7 días';
    case '30': return 'en los últimos 30 días';
    case '90': return 'en los últimos 90 días';
    case 'mes': return 'en lo que va del mes';
    case 'mesPasado': return 'el mes pasado';
    default: return rangoTexto({ desde, hasta });
  }
}

// "18 – 24 nov" si es el mismo mes; "25 nov – 1 dic" si cruza.
export function rangoCorto(desde, hasta) {
  if (desde === hasta) return fechaLarga(desde);
  if (desde.slice(0, 7) === hasta.slice(0, 7)) return `${Number(desde.slice(8))} – ${fechaCorta(hasta)}`;
  return `${fechaCorta(desde)} – ${fechaCorta(hasta)}`;
}
// El período anterior de la misma duración (contra el que se compara).
export function previoDe(desde, hasta) {
  const n = diasEntre(desde, hasta);
  return { desde: sumarDias(desde, -n), hasta: sumarDias(desde, -1) };
}
export function rangoPrevio(desde, hasta) {
  const p = previoDe(desde, hasta);
  return rangoCorto(p.desde, p.hasta);
}
export const nombrePreset = preset => (PERIODOS.find(([c]) => c === preset)?.[1] || (preset === 'ayer' ? 'Ayer' : preset === '90' ? '90 días' : 'Fechas elegidas'));

// El período de la URL. `porDefecto`: el preset cuando no hay nada elegido
// (no se escribe en la URL, así el link limpio es el de siempre).
export function usePeriodo(porDefecto = '7') {
  const [params, setParams] = useSearchParams();
  const preset = params.get('rango') || (params.get('desde') ? null : porDefecto);
  const [desdeDef, hastaDef] = rangoDe(preset || porDefecto);
  const desde = !preset && FECHA_RE.test(params.get('desde') || '') ? params.get('desde') : desdeDef;
  const hasta = !preset && FECHA_RE.test(params.get('hasta') || '') ? params.get('hasta') : hastaDef;
  const cambiar = (cambios) => {
    const nuevos = new URLSearchParams(params);
    for (const [k, v] of Object.entries(cambios)) {
      if (v) nuevos.set(k, v); else nuevos.delete(k);
    }
    setParams(nuevos, { replace: true });
  };
  return {
    preset, desde, hasta,
    texto: textoPeriodo(preset, desde, hasta),
    elegirPreset: clave => cambiar({ rango: clave === porDefecto ? '' : clave, desde: '', hasta: '' }),
    elegirFechas: (d, h) => {
      if (!FECHA_RE.test(d) || !FECHA_RE.test(h)) return;
      const [a, b] = d <= h ? [d, h] : [h, d];
      cambiar({ rango: '', desde: a, hasta: b });
    },
  };
}

export function Periodo({ desde, hasta, preset, onPreset, onFechas }) {
  const [abierto, setAbierto] = useState(false);
  const [d, setD] = useState(desde);
  const [h, setH] = useState(hasta);
  const ref = useRef(null);
  useEffect(() => { setD(desde); setH(hasta); }, [desde, hasta]);
  useEffect(() => {
    if (!abierto) return undefined;
    const cerrar = (e) => { if (!ref.current?.contains(e.target)) setAbierto(false); };
    const tecla = (e) => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('mousedown', cerrar);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', cerrar); document.removeEventListener('keydown', tecla); };
  }, [abierto]);
  const otro = !PERIODOS.some(([c]) => c === preset);

  return (
    <div className="periodo" ref={ref}>
      <div className="periodo-opciones" role="radiogroup" aria-label="Período">
        {PERIODOS.map(([clave, label]) => (
          <button key={clave} type="button" role="radio" aria-checked={preset === clave} className={preset === clave ? 'active' : ''}
                  onClick={() => { onPreset(clave); setAbierto(false); }}>{label}</button>
        ))}
      </div>
      <button type="button" className={`periodo-chip ${otro ? 'is-otro' : ''}`} aria-expanded={abierto} onClick={() => setAbierto(a => !a)}
              title="Elegir otras fechas. Cada número se compara con el período anterior de la misma duración.">
        {/* Mismo formato que la píldora fija: ícono en oro, arriba chiquito contra qué
            se compara (en el celular, el nombre del período) y el rango en Sora. */}
        <span className="periodo-chip-icono"><Icon name="calendar" /></span>
        <span className="periodo-chip-texto">
          <small>
            <span className="periodo-chip-nombre">{nombrePreset(preset)}</span>
            <span className="periodo-chip-vs">vs {rangoPrevio(desde, hasta)}</span>
          </small>
          <strong className="periodo-chip-rango">{rangoCorto(desde, hasta)}</strong>
        </span>
        <span className="periodo-chip-flecha"><Icon name="chevronDown" /></span>
      </button>
      {abierto && (
        <div className="dash-fechas-panel periodo-panel">
          {/* En la compu van solo Ayer y 90 días (los de siempre, .es-rapido, ya están
              en las píldoras). En el celular, para no ocupar media pantalla, solo los dos
              más usados (.es-celu); cualquier otro período se elige en el calendario. */}
          <div className="dash-presets">
            {[...PERIODOS.map(([c, l]) => [c, l, true]), ['ayer', 'Ayer'], ['90', 'Últimos 90 días']].map(([clave, label, rapido]) => (
              <button key={clave} type="button" className={`${preset === clave ? 'active' : ''} ${rapido ? 'es-rapido' : ''} ${clave === '7' || clave === '30' ? 'es-celu' : ''}`}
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

// Al bajar, el período queda a la vista en una píldora fija (tocarla vuelve arriba).
export function PeriodoFijo({ cabeceraRef, preset, desde, hasta }) {
  const [ver, setVer] = useState(false);
  useEffect(() => {
    const el = cabeceraRef.current;
    if (!el) return undefined;
    const io = new IntersectionObserver(([e]) => setVer(!e.isIntersecting), { rootMargin: '-64px 0px 0px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [cabeceraRef]);
  return (
    <button type="button" className={`periodo-fijo ${ver ? 'is-visible' : ''}`} tabIndex={ver ? 0 : -1} aria-hidden={!ver}
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} title="Volver arriba para cambiar el período">
      <span className="periodo-fijo-icono"><Icon name="calendar" /></span>
      <span className="periodo-fijo-texto">
        <small>{nombrePreset(preset) === 'Fechas elegidas' ? 'Viendo' : nombrePreset(preset)}</small>
        <strong>{rangoCorto(desde, hasta)}</strong>
      </span>
      <span className="periodo-fijo-subir"><Icon name="arrowUp" /></span>
    </button>
  );
}
