import { useEffect, useId, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { zoom } from '../lib/escala.js';

// Desplegable en laca (reemplaza al <select> nativo en los filtros: su lista la
// dibuja el sistema y no se puede estilizar). Un botón con el ícono, qué filtra y
// lo elegido; abre una lista con la opción "todos" arriba. Con muchas opciones
// trae un buscador adentro. Teclado: flechas, Enter, Escape y escribir para buscar.
// Suelto en un <form>: `name` y `defaultValue` (sin `valor` ni `onCambiar`).
// opciones: [{ valor, texto, detalle?, icono? }]; valor '' = "todos" (texto en `todos`).
// Como campo de formulario (`campo`): sin "todos" ni rótulo arriba, del ancho del
// lugar, con `placeholder` mientras no hay nada elegido; si no entra abajo, abre
// para arriba.
export default function Desplegable({ valor, defaultValue, name, opciones, onCambiar, etiqueta, todos, icono, placeholder = 'Elegí…', campo = false, buscarDesde = campo ? 15 : 8, className = '', disabled = false }) {
  // Controlado (`valor` + `onCambiar`) o suelto en un <form> (`name` + `defaultValue`, con un input oculto).
  const [interno, setInterno] = useState(defaultValue ?? '');
  const actual = valor !== undefined ? valor : interno;
  const [abierto, setAbierto] = useState(false);
  const [arriba, setArriba] = useState(false);
  const [altoMax, setAltoMax] = useState(null);
  const panelRef = useRef(null);
  const [filtro, setFiltro] = useState('');
  const [foco, setFoco] = useState(0);
  const ref = useRef(null);
  const listaRef = useRef(null);
  const buscadorRef = useRef(null);
  const botonRef = useRef(null);
  const id = useId();

  const conBuscador = opciones.length >= buscarDesde;
  const f = filtro.trim().toLowerCase();
  const visibles = [...(campo ? [] : [{ valor: '', texto: todos }]), ...opciones].filter(o => !f || (o.valor && o.texto.toLowerCase().includes(f)));
  const elegida = opciones.find(o => String(o.valor) === String(actual));

  useEffect(() => {
    if (!abierto) return undefined;
    const cerrar = (e) => { if (!ref.current?.contains(e.target)) setAbierto(false); };
    document.addEventListener('mousedown', cerrar);
    return () => document.removeEventListener('mousedown', cerrar);
  }, [abierto]);

  // Al abrir: foco en la elegida (o en el buscador) y la lista corrida hasta ella.
  useEffect(() => {
    if (!abierto) { setFiltro(''); setArriba(false); setAltoMax(null); return; }
    const i = Math.max(0, visibles.findIndex(o => String(o.valor) === String(actual ?? '')));
    setFoco(i);
    if (conBuscador) buscadorRef.current?.focus();
    else listaRef.current?.focus();
    requestAnimationFrame(() => {
      // ¿Entra abajo? Se mide contra la ventana y contra el contenedor con scroll más cercano (un modal, un paso).
      // Si no entra en ningún lado, va donde hay más lugar y la lista se achica a ese espacio.
      const panel = panelRef.current;
      if (panel && ref.current) {
        let techo = 0;
        let piso = window.innerHeight;
        for (let el = ref.current.parentElement; el; el = el.parentElement) {
          if (/(auto|scroll|hidden)/.test(getComputedStyle(el).overflowY)) {
            const r = el.getBoundingClientRect();
            techo = Math.max(techo, r.top);
            piso = Math.min(piso, r.bottom);
            break;
          }
        }
        const b = ref.current.getBoundingClientRect();
        const alto = panel.getBoundingClientRect().height;
        const abajo = piso - b.bottom - 14;
        const encima = b.top - techo - 14;
        if (alto > abajo) {
          const hacia = encima > abajo;
          if (hacia) setArriba(true);
          const lugar = hacia ? encima : abajo;
          const lista = listaRef.current;
          if (alto > lugar && lista) setAltoMax(Math.max(120, lista.getBoundingClientRect().height - (alto - lugar)) / zoom());
        }
      }
      listaRef.current?.querySelector(`[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest' });
    });
  }, [abierto]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setFoco(0); }, [filtro]);

  const elegir = (o) => {
    setAbierto(false);
    botonRef.current?.focus();
    if (String(o.valor) !== String(actual ?? '')) { const v = o.valor === '' ? '' : String(o.valor); setInterno(v); onCambiar?.(v); }
  };

  const tecla = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); setAbierto(false); botonRef.current?.focus(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = Math.min(visibles.length - 1, Math.max(0, foco + (e.key === 'ArrowDown' ? 1 : -1)));
      setFoco(n);
      listaRef.current?.querySelector(`[data-i="${n}"]`)?.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (e.key === 'Enter') { e.preventDefault(); if (visibles[foco]) elegir(visibles[foco]); }
  };

  return (
    <div className={`desplegable ${campo ? 'es-campo' : ''} ${abierto ? 'is-abierto' : ''} ${elegida ? 'is-elegido' : ''} ${arriba ? 'hacia-arriba' : ''} ${className}`} ref={ref}>
      {name && <input type="hidden" name={name} value={actual ?? ''} />}
      <button type="button" ref={botonRef} className="desplegable-boton" disabled={disabled} aria-haspopup="listbox" aria-expanded={abierto}
              aria-label={`${etiqueta}: ${elegida ? elegida.texto : campo ? placeholder : todos}`} onClick={() => setAbierto(a => !a)}
              onKeyDown={e => { if (!abierto && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setAbierto(true); } }}>
        {(elegida?.icono || icono) && <Icon name={elegida?.icono || icono} />}
        <span className="desplegable-texto">
          {!campo && <small>{etiqueta}</small>}
          <strong className={!elegida && campo ? 'is-placeholder' : ''}>{elegida ? elegida.texto : campo ? placeholder : todos}</strong>
        </span>
        <Icon name="chevronDown" className="desplegable-flecha" />
      </button>
      {abierto && (
        <div className="desplegable-panel" ref={panelRef} onKeyDown={tecla}>
          {conBuscador && (
            <label className="desplegable-buscar">
              <Icon name="search" />
              <input ref={buscadorRef} type="text" value={filtro} onChange={e => setFiltro(e.target.value)}
                     placeholder={`Buscar ${etiqueta.toLowerCase()}…`} aria-label={`Buscar ${etiqueta.toLowerCase()}`}
                     aria-controls={id} aria-activedescendant={visibles[foco] ? `${id}-${foco}` : undefined} />
            </label>
          )}
          <ul className="desplegable-lista" role="listbox" id={id} ref={listaRef} tabIndex={conBuscador ? -1 : 0} aria-label={etiqueta}
              style={altoMax ? { maxHeight: `${altoMax}px` } : undefined}
              aria-activedescendant={visibles[foco] ? `${id}-${foco}` : undefined}>
            {visibles.map((o, i) => {
              const sel = String(o.valor) === String(actual ?? '');
              return (
                <li key={o.valor === '' ? '__todos' : o.valor} id={`${id}-${i}`} data-i={i} role="option" aria-selected={sel}
                    className={`${sel ? 'is-sel' : ''} ${i === foco ? 'is-foco' : ''} ${o.valor === '' ? 'is-todos' : ''}`}
                    onMouseMove={() => { if (foco !== i) setFoco(i); }} onMouseDown={e => e.preventDefault()} onClick={() => elegir(o)}>
                  {o.icono && <Icon name={o.icono} className="desplegable-op-icono" />}
                  <span className="desplegable-op">
                    {o.texto}
                    {o.detalle && <small>{o.detalle}</small>}
                  </span>
                  {sel && <Icon name="check" className="desplegable-tilde" />}
                </li>
              );
            })}
            {!visibles.length && <li className="desplegable-vacio">No hay nada con «{filtro.trim()}».</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
