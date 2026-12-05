import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { zoom } from '../lib/escala.js';

// Tooltips de laca para todo el portal: reemplaza el cartelito nativo de `title`
// (y muestra los `data-ayuda` de las tarjetas). Flota sobre la página con
// position: fixed, así no lo corta el borde de ninguna tarjeta.
// Al pasar el mouse por un elemento con `title`, el texto pasa a `data-ayuda` (para
// que no salga también el del navegador); si el elemento no tenía nombre
// accesible, queda como aria-label. `data-ayuda-pie` suma una segunda línea.
// Adentro de un <dialog> (modales) el tooltip se dibuja dentro del dialog: el modal
// va en la capa superior y, desde el body, lo taparía. Solo con mouse (en el
// celular no hay hover).

const SELECTOR = '[title], [data-ayuda]';

export default function Tooltips() {
  const [tip, setTip] = useState(null); // { texto, pie, x, y, abajo, en }
  const actual = useRef(null);
  const espera = useRef(null);
  const caja = useRef(null);
  const [desvio, setDesvio] = useState(0);

  useEffect(() => {
    const preparar = (el) => {
      const t = el.getAttribute('title');
      if (!t) return;
      el.setAttribute('data-ayuda', t);
      el.removeAttribute('title');
      if (!el.getAttribute('aria-label') && !el.textContent.trim()) el.setAttribute('aria-label', t);
    };
    const mostrar = (el) => {
      const texto = el.getAttribute('data-ayuda');
      if (!texto || !el.isConnected) return;
      // Medidas en píxeles de pantalla; el tooltip se ubica en los del diseño (ver lib/escala.js).
      const z = zoom();
      const r = el.getBoundingClientRect();
      const abajo = r.top / z < 110;
      // En un modal va adentro del dialog; si el dialog transforma (animación), el
      // position: fixed se mide desde él y no desde la pantalla.
      const dlg = el.closest('dialog');
      let dx = 0, dy = 0;
      if (dlg && getComputedStyle(dlg).transform !== 'none') {
        const d = dlg.getBoundingClientRect();
        dx = d.left / z; dy = d.top / z;
      }
      setTip({ texto, pie: el.getAttribute('data-ayuda-pie'), x: (r.left + r.width / 2) / z - dx, y: (abajo ? r.bottom / z + 10 : r.top / z - 10) - dy, abajo, en: dlg || null });
    };
    const ocultar = () => {
      clearTimeout(espera.current);
      actual.current = null;
      setTip(null);
    };
    const buscar = (target) => {
      const el = target?.closest?.(SELECTOR);
      if (!el || el.closest('.tooltip-ryu')) return null;
      return el;
    };
    const sobre = (e) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      const el = buscar(e.target);
      if (!el) { if (actual.current && !actual.current.contains(e.target)) ocultar(); return; }
      if (el === actual.current) return;
      preparar(el);
      actual.current = el;
      clearTimeout(espera.current);
      setTip(null);
      espera.current = setTimeout(() => mostrar(el), 260);
    };
    const fuera = (e) => {
      if (!actual.current) return;
      if (e.relatedTarget && actual.current.contains(e.relatedTarget)) return;
      ocultar();
    };
    const foco = (e) => {
      const el = buscar(e.target);
      if (!el || !e.target.matches?.(':focus-visible')) return;
      preparar(el);
      actual.current = el;
      mostrar(el);
    };
    document.addEventListener('pointerover', sobre);
    document.addEventListener('pointerout', fuera);
    document.addEventListener('pointerdown', ocultar);
    document.addEventListener('focusin', foco);
    document.addEventListener('focusout', ocultar);
    window.addEventListener('scroll', ocultar, true);
    window.addEventListener('blur', ocultar);
    return () => {
      clearTimeout(espera.current);
      document.removeEventListener('pointerover', sobre);
      document.removeEventListener('pointerout', fuera);
      document.removeEventListener('pointerdown', ocultar);
      document.removeEventListener('focusin', foco);
      document.removeEventListener('focusout', ocultar);
      window.removeEventListener('scroll', ocultar, true);
      window.removeEventListener('blur', ocultar);
    };
  }, []);

  // Que no se salga de la pantalla por los costados.
  useLayoutEffect(() => {
    if (!tip || !caja.current) { setDesvio(0); return; }
    const ancho = caja.current.offsetWidth;
    const pantalla = window.innerWidth / zoom();
    const margen = 10;
    const izq = tip.x - ancho / 2;
    const der = tip.x + ancho / 2;
    setDesvio(izq < margen ? margen - izq : der > pantalla - margen ? pantalla - margen - der : 0);
  }, [tip]);

  if (!tip) return null;
  return createPortal(
    <div ref={caja} className={`tooltip-ryu ${tip.abajo ? 'is-abajo' : ''}`} role="tooltip"
         style={{ left: tip.x + desvio, top: tip.y, '--flecha': `${-desvio}px` }}>
      {tip.texto}
      {tip.pie && <small>{tip.pie}</small>}
    </div>,
    tip.en?.isConnected ? tip.en : document.body,
  );
}
