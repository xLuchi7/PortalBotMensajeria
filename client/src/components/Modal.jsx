import { useEffect, useRef } from 'react';

// Con un modal abierto la página de atrás no scrollea: solo el modal, si tiene
// para scrollear. Se cuenta cuántos hay abiertos (puede haber uno encima de otro).
// El hueco de la barra de scroll queda reservado para que la página no salte.
let abiertos = 0;
function bloquearScroll() {
  abiertos += 1;
  if (abiertos > 1) return;
  const html = document.documentElement;
  html.style.scrollbarGutter = 'stable';
  html.style.overflow = 'hidden';
}
function liberarScroll() {
  abiertos = Math.max(0, abiertos - 1);
  if (abiertos) return;
  const html = document.documentElement;
  html.style.overflow = '';
  html.style.scrollbarGutter = '';
}

// <dialog> nativo (mismo estilo .modal de siempre) controlado por `open`.
// Escape o tocar afuera llaman a onClose.
export default function Modal({ open, onClose, wide = false, children, className = '' }) {
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    bloquearScroll();
    return liberarScroll;
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`modal ${wide ? 'modal-wide' : ''} ${className}`.trim()}
      onCancel={e => { e.preventDefault(); onClose?.(); }}
      onMouseDown={e => {
        // Solo si el clic cae en el fondo oscuro, no en el padding del cuadro.
        if (e.target !== ref.current) return;
        const r = ref.current.getBoundingClientRect();
        const afuera = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        if (afuera) onClose?.();
      }}
    >
      {open && children}
    </dialog>
  );
}
