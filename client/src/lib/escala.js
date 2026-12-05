import { useLayoutEffect } from 'react';

// Pantallas grandes: el portal está pensado para ~1600 px de ancho (menú + .main
// de 1480 px). En un monitor más grande no queda hueco a los costados:
// 1. Se agranda todo con `zoom` en <html> (como el zoom del navegador):
//    ventana / ZOOM_ANCHO×ZOOM_ALTO. Full HD queda en 1, 2K en 1,25, 4K en 1,9.
//    (Con 1600/860 era más grande: Full HD 1,1, 2K 1,5, 4K 2.)
// 2. .main se ensancha con lo que sobra, hasta dejar AIRE a cada lado (--main-max),
//    como mucho MAIN_MAXIMO.
// 3. Si ni así se llena (ultrawide), el zoom sube un poco más, sin bajar de
//    ALTO_MINIMO px de alto "de diseño" para que no quede todo gigante y sin aire.
//
// Lo que hay que saber del zoom (Chrome/Edge 128+, Firefox 126+):
// - vh/vw también se agrandan: en el CSS del portal van divididos por var(--zoom).
// - getBoundingClientRect, clientX/Y, innerWidth/innerHeight y scrollY vienen en
//   píxeles de pantalla; para ubicar algo con style.left/top/height hay que
//   dividirlos por zoom() (lo hacen Tooltips, SelectorEstado, Chats y el Dashboard).
// - offsetWidth, clientWidth y ResizeObserver ya vienen en píxeles del diseño.

// Desde qué tamaño de ventana se agranda (zoom = ventana / esto).
const ZOOM_ANCHO = 2000;
const ZOOM_ALTO = 1020;
const MAXIMO = 2;
const PASO = 0.05;
const ALTO_MINIMO = 860;
// Ancho de .main: el de siempre, y hasta cuánto se estira con lo que sobra.
const MAIN_BASE = 1480;
const MAIN_MAXIMO = 2200;
const MENU = 72; // menú contraído
const AIRE = 24; // lo que queda libre a cada lado de .main

const soportado = () => typeof Element !== 'undefined' && 'currentCSSZoom' in Element.prototype;

export function zoom() {
  return parseFloat(document.documentElement.style.getPropertyValue('--zoom')) || 1;
}

function calcular() {
  const w = window.innerWidth, h = window.innerHeight;
  const base = Math.min(w / ZOOM_ANCHO, h / ZOOM_ALTO, MAXIMO);
  // Lo que haría falta para llenar el ancho con .main al máximo (solo pesa en ultrawide).
  const llenar = Math.min(w / (MENU + MAIN_MAXIMO + 2 * AIRE), h / ALTO_MINIMO, MAXIMO);
  const z = Math.floor(Math.max(base, llenar) / PASO) * PASO;
  return z >= 1 + PASO ? Math.round(z * 100) / 100 : 1;
}

function aplicar() {
  const html = document.documentElement;
  const z = calcular();
  // Ancho útil en píxeles del diseño (sin la barra de scroll), con el zoom nuevo.
  const util = html.getBoundingClientRect().width / z;
  const main = Math.round(Math.min(MAIN_MAXIMO, util - MENU - 2 * AIRE));
  if (main > MAIN_BASE) html.style.setProperty('--main-max', `${main}px`);
  else html.style.removeProperty('--main-max');
  if (z === zoom()) return;
  if (z === 1) {
    html.style.removeProperty('zoom');
    html.style.removeProperty('--zoom');
  } else {
    html.style.zoom = String(z);
    html.style.setProperty('--zoom', String(z));
  }
  // Los que se miden en un resize (alto de la bandeja de Chats, menús abiertos)
  // pueden haber corrido antes que esto: que vuelvan a medir con el zoom nuevo.
  window.dispatchEvent(new Event('resize'));
}

// Solo adentro del portal (Layout): el login y las páginas públicas van sin escala.
export function useEscalaPantalla() {
  useLayoutEffect(() => {
    if (!soportado()) return undefined;
    aplicar();
    window.addEventListener('resize', aplicar);
    return () => {
      window.removeEventListener('resize', aplicar);
      for (const p of ['zoom', '--zoom', '--main-max']) document.documentElement.style.removeProperty(p);
    };
  }, []);
}
