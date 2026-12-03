import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon.jsx';

// Para cambiar un estado, en vez del <select> nativo: una píldora en el tono del
// estado actual que abre un menú de laca con cada opción (su ícono, su tono y una
// línea de ayuda). El menú va al <body> con position: fixed, así no lo corta un
// contenedor con scroll (por ejemplo, las notas arriba del chat); si abajo no
// entra, se abre hacia arriba.
// opciones: [{ valor, label, tono: 'rojo'|'celeste'|'verde'|'oro', icono, ayuda? }]
export default function SelectorEstado({ opciones, valor, onCambiar, etiqueta, className = '' }) {
  const [abierto, setAbierto] = useState(false);
  const [pos, setPos] = useState(null);
  const boton = useRef(null);
  const menu = useRef(null);
  const id = useId();
  const actual = opciones.find(o => o.valor === valor) || opciones[0];

  const cerrar = (enfocar = false) => {
    setAbierto(false);
    setPos(null);
    // Después de que el menú se desmonte (si no, al sacarlo el foco cae al <body>).
    if (enfocar) requestAnimationFrame(() => boton.current?.focus());
  };

  useLayoutEffect(() => {
    if (!abierto || !menu.current || !boton.current) return;
    const r = boton.current.getBoundingClientRect();
    const alto = menu.current.offsetHeight;
    const ancho = menu.current.offsetWidth;
    const arriba = window.innerHeight - r.bottom < alto + 12 && r.top > alto + 12;
    setPos({
      top: arriba ? r.top - alto - 6 : r.bottom + 6,
      left: Math.max(8, Math.min(r.right - ancho, window.innerWidth - ancho - 8)),
      arriba,
    });
  }, [abierto]);

  // Al abrir, el foco va a la opción actual.
  useEffect(() => {
    if (pos) menu.current?.querySelector('[aria-checked="true"]')?.focus();
  }, [pos]);

  useEffect(() => {
    if (!abierto) return undefined;
    const fuera = e => { if (!menu.current?.contains(e.target) && !boton.current?.contains(e.target)) cerrar(); };
    const tecla = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar(true); } };
    const moverse = e => { if (!menu.current?.contains(e.target)) cerrar(); };
    const achicar = () => cerrar();
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla, true);
    window.addEventListener('scroll', moverse, true);
    window.addEventListener('resize', achicar);
    return () => {
      document.removeEventListener('mousedown', fuera);
      document.removeEventListener('keydown', tecla, true);
      window.removeEventListener('scroll', moverse, true);
      window.removeEventListener('resize', achicar);
    };
  }, [abierto]);

  const elegir = (o) => {
    cerrar(true);
    if (o.valor !== valor) onCambiar(o.valor);
  };

  // Flechas, Inicio y Fin pasan de una opción a otra; Tab cierra.
  const teclas = (e) => {
    const items = [...menu.current.querySelectorAll('[role="menuitemradio"]')];
    const i = items.indexOf(document.activeElement);
    const ir = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }[e.key];
    if (ir !== undefined) {
      e.preventDefault();
      items[(ir + items.length) % items.length].focus();
    } else if (e.key === 'Tab') {
      cerrar();
    }
  };

  return (
    <>
      <button ref={boton} type="button" className={`selector-estado tono-${actual.tono} ${abierto ? 'is-abierto' : ''} ${className}`}
              aria-haspopup="menu" aria-expanded={abierto} aria-controls={abierto ? id : undefined}
              aria-label={`${etiqueta}: ${actual.label}`}
              onClick={() => (abierto ? cerrar() : setAbierto(true))}
              onKeyDown={e => { if (!abierto && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setAbierto(true); } }}>
        <Icon name={actual.icono} />
        <span>{actual.label}</span>
        <Icon name="chevronDown" className="selector-estado-flecha" />
      </button>
      {abierto && createPortal(
        <div ref={menu} id={id} role="menu" aria-label={etiqueta} onKeyDown={teclas}
             className={`selector-estado-menu ${pos?.arriba ? 'is-arriba' : ''}`}
             style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: 'hidden' }}>
          {opciones.map(o => (
            <button key={o.valor} type="button" role="menuitemradio" aria-checked={o.valor === valor}
                    className={`selector-estado-op tono-${o.tono}`} onClick={() => elegir(o)}>
              <span className="selector-estado-op-icono"><Icon name={o.icono} /></span>
              <span className="selector-estado-op-texto">
                <strong>{o.label}</strong>
                {o.ayuda && <small>{o.ayuda}</small>}
              </span>
              <Icon name="check" className="selector-estado-op-check" />
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

// El mismo aspecto que el desplegable, quieto: para un estado que ya no cambia.
export function EstadoFijo({ opcion, titulo }) {
  return (
    <span className={`selector-estado is-fijo tono-${opcion.tono}`} title={titulo}>
      <Icon name={opcion.icono} />
      <span>{opcion.label}</span>
    </span>
  );
}
