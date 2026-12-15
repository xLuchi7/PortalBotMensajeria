import { useEffect, useRef } from 'react';
import { rgbDe } from '../lib/paleta.js';

// Fondo vivo de la cabecera del Dashboard: el mundo del Login, en calmo. Brasas
// que flotan hacia arriba sobre la laca y encienden apenas el dibujo de olas
// (seigaiha) a su paso: se pinta una máscara de luz con los halos de las brasas y
// se le aplica el dibujo con 'source-in' (como en Login.jsx, que queda aparte
// porque está cerrado). Sin luz del mouse ni franja que barre (a pedido: tapaban
// los botones y distraían). Se anima para todos, como la marca y el Login, y se
// pausa cuando no se ve (fuera de pantalla o pestaña oculta).
const MAX_BRASAS = 40;

function sprite(tam, color) {
  const c = document.createElement('canvas');
  c.width = c.height = tam;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(tam / 2, tam / 2, 0, tam / 2, tam / 2, tam / 2);
  g.addColorStop(0, `rgba(${color}, 1)`);
  g.addColorStop(1, `rgba(${color}, 0)`);
  x.fillStyle = g;
  x.fillRect(0, 0, tam, tam);
  return c;
}

function seigaiha(color) {
  const c = document.createElement('canvas');
  c.width = 96; c.height = 48;
  const x = c.getContext('2d');
  x.strokeStyle = color;
  x.lineWidth = 1;
  for (const [cx, cy] of [[48, 48], [0, 24], [96, 24], [0, 72], [96, 72]]) {
    for (const r of [47, 37, 27, 17]) { x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke(); }
  }
  return c;
}

export default function Brasas({ className = '' }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const luz = document.createElement('canvas');
    const lctx = luz.getContext('2d');
    // Brasas de oro y del sello; el halo es sombra (negro), no un color de la paleta.
    const tOro = rgbDe('--oro'), tOroClaro = rgbDe('--oro-claro'), tSello = rgbDe('--sello'), tSelloClaro = rgbDe('--bermellon-claro');
    const oro = sprite(64, tOro);
    const roja = sprite(64, tSello);
    const halo = sprite(128, '0, 0, 0');
    const dibujo = seigaiha(`rgba(${tOroClaro}, 0.75)`);
    let w = 0, h = 0, patron = null, brasas = [], cuadro = 0, antes = 0;
    let visible = true;

    const nueva = alAzar => ({
      x: Math.random() * w,
      y: alAzar ? Math.random() * h : h + 10 + Math.random() * 40,
      r: 0.6 + Math.random() * 1.6,
      v: 10 + Math.random() * 22,
      vaiven: 8 + Math.random() * 18,
      periodo: 2600 + Math.random() * 3600,
      fase: Math.random() * 6.3,
      intensidad: 0.55 + Math.random() * 0.45,
      roja: Math.random() < 0.25,
    });

    const medir = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = canvas.getBoundingClientRect();
      w = r.width; h = r.height;
      if (!w || !h) return;
      for (const c of [canvas, luz]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      patron = lctx.createPattern(dibujo, 'repeat');
      brasas = Array.from({ length: Math.min(MAX_BRASAS, Math.round((w * h) / 12000)) }, () => nueva(true));
    };

    const brillo = (b, t) => {
      const borde = Math.max(0, Math.min(1, (h + 10 - b.y) / 80, (b.y + 10) / 90));
      return borde * b.intensidad * (0.7 + 0.3 * Math.sin(t / 240 + b.fase * 3));
    };
    const ponerHalo = (x, y, radio, alfa) => {
      lctx.globalAlpha = Math.min(1, alfa);
      lctx.drawImage(halo, x - radio, y - radio, radio * 2, radio * 2);
    };

    const dibujar = (t) => {
      cuadro = requestAnimationFrame(dibujar);
      if (!visible || !patron) { antes = t; return; }
      const dt = antes ? Math.min(0.05, (t - antes) / 1000) : 0;
      antes = t;
      const viento = Math.sin(t / 9000) * 4;
      for (const b of brasas) {
        b.y -= b.v * dt;
        b.x += (Math.sin(t / b.periodo + b.fase) * b.vaiven + viento) * dt;
        if (b.x < -20) b.x += w + 40; else if (b.x > w + 20) b.x -= w + 40;
        if (b.y < -20) Object.assign(b, nueva(false));
      }

      lctx.globalCompositeOperation = 'source-over';
      lctx.globalAlpha = 1;
      lctx.clearRect(0, 0, w, h);
      for (const b of brasas) {
        const a = brillo(b, t);
        if (a > 0.06 && b.r > 1.35) ponerHalo(b.x, b.y, 20 + b.r * 11, a * 0.4);
      }
      lctx.globalAlpha = 1;
      lctx.globalCompositeOperation = 'source-in';
      lctx.fillStyle = patron;
      lctx.fillRect(0, 0, w, h);

      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(luz, 0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      for (const b of brasas) {
        const a = brillo(b, t);
        if (a <= 0.02) continue;
        const tam = b.r * 7;
        ctx.globalAlpha = a;
        ctx.drawImage(b.roja ? roja : oro, b.x - tam / 2, b.y - tam / 2, tam, tam);
        ctx.globalAlpha = Math.min(1, a * 1.2);
        ctx.fillStyle = b.roja ? `rgb(${tSelloClaro})` : `rgb(${tOroClaro})`;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    };

    const ro = new ResizeObserver(medir);
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting && !document.hidden; });
    io.observe(canvas);
    const alCambiarPestania = () => { visible = !document.hidden; };
    document.addEventListener('visibilitychange', alCambiarPestania);
    medir();
    cuadro = requestAnimationFrame(dibujar);

    return () => {
      cancelAnimationFrame(cuadro);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', alCambiarPestania);
    };
  }, []);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
