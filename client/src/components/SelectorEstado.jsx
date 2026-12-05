import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon.jsx';
import { zoom } from '../lib/escala.js';

// Para cambiar un estado, en vez del <select> nativo: una píldora en el tono del
// estado actual que abre un menú de laca con cada opción (su ícono, su tono y una
// línea de ayuda). El menú va al <body> con position: fixed, así no lo corta un
// contenedor con scroll (por ejemplo, las notas arriba del chat); si abajo no
// entra, se abre hacia arriba.
// opciones: [{ valor, label, tono: 'rojo'|'celeste'|'verde'|'oro'|'gris', icono, ayuda?, separado? }]
// (separado: una línea antes de esa opción). Opcionales: mostrar (lo que dice la
// píldora, si no es la opción elegida), pie (nota al final del menú), titulo
// (tooltip de la píldora), alinear 'izq' (el menú arranca en el borde izquierdo).
export default function SelectorEstado({ opciones, valor, onCambiar, etiqueta, className = '', mostrar, pie, titulo, alinear = 'der', deshabilitado = false }) {
  const [abierto, setAbierto] = useState(false);
  const [pos, setPos] = useState(null);
  const boton = useRef(null);
  const menu = useRef(null);
  const id = useId();
  const actual = mostrar || opciones.find(o => o.valor === valor) || opciones[0];

  const cerrar = (enfocar = false) => {
    setAbierto(false);
    setPos(null);
    // Después de que el menú se desmonte (si no, al sacarlo el foco cae al <body>).
    if (enfocar) requestAnimationFrame(() => boton.current?.focus());
  };

  useLayoutEffect(() => {
    if (!abierto || !menu.current || !boton.current) return;
    // Todo en píxeles del diseño: el rect y la ventana vienen en los de pantalla (lib/escala.js).
    const z = zoom();
    const b = boton.current.getBoundingClientRect();
    const r = { top: b.top / z, bottom: b.bottom / z, left: b.left / z, right: b.right / z };
    const altoVentana = window.innerHeight / z, anchoVentana = window.innerWidth / z;
    const alto = menu.current.offsetHeight;
    const ancho = menu.current.offsetWidth;
    const arriba = altoVentana - r.bottom < alto + 12 && r.top > alto + 12;
    setPos({
      top: arriba ? r.top - alto - 6 : r.bottom + 6,
      left: Math.max(8, Math.min(alinear === 'izq' ? r.left : r.right - ancho, anchoVentana - ancho - 8)),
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
              title={titulo} disabled={deshabilitado}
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
             className={`selector-estado-menu ${pos?.arriba ? 'is-arriba' : ''} ${alinear === 'izq' ? 'is-izq' : ''}`}
             style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: 'hidden' }}>
          {opciones.map(o => (
            <Fragment key={o.valor}>
              {o.separado && <div className="selector-estado-sep" role="separator" />}
              <button type="button" role="menuitemradio" aria-checked={o.valor === valor}
                      className={`selector-estado-op tono-${o.tono}`} onClick={() => elegir(o)}>
                <span className="selector-estado-op-icono"><Icon name={o.icono} /></span>
                <span className="selector-estado-op-texto">
                  <strong>{o.label}</strong>
                  {o.ayuda && <small>{o.ayuda}</small>}
                </span>
                <Icon name="check" className="selector-estado-op-check" />
              </button>
            </Fragment>
          ))}
          {pie && <div className="selector-estado-pie">{pie}</div>}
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
