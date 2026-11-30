import { useEffect, useRef } from 'react';
import dragon from '../assets/guardian.webp';

// El guardián del login: el dragón pintado (assets/guardian.webp: lo generan colorear.mjs +
// rasterizar.js en .impeccable/mocks/guardian a partir del dibujo del usuario).
// Encima: una copia más brillante que lo recorre (destello), la luz de la perla, el brillo
// de los ojos y brasas que suben desde la perla y las llamas de la cola.
// Está atento al login: `reaccionRef.current(fuerza)` le enciende los ojos y la perla
// (al escribir, al ingresar) y `alerta` lo pone en guardia (error de ingreso).
// Las posiciones son % de la imagen.
const PERLA = { left: '50.8%', top: '53.1%' };
const OJOS = [{ left: '45.1%', top: '19.9%' }, { left: '53%', top: '19.9%' }];

// Brasas: [x %, y %, deriva (cqi), duración (s), demora (s), tamaño]
const BRASAS = [
  [50, 55, -4, 5.2, 0, 1], [47, 50, 3, 6.1, 1.8, 0.8], [54, 52, 5, 5.6, 3.4, 0.9], [51, 58, -6, 6.6, 4.6, 0.7],
  [36, 86, -5, 6.4, 0.6, 1], [42, 89, 4, 5.8, 2.2, 0.8], [30, 90, -3, 7, 3.6, 0.9], [48, 84, 6, 6.2, 5.1, 0.7],
  [56, 88, -2, 5.4, 1.2, 0.9], [26, 84, 5, 7.2, 4.2, 0.8],
  [9, 56, -4, 6.8, 2.8, 0.7], [76, 47, 4, 6, 0.3, 0.8], [18, 70, 3, 7.4, 5.6, 0.6], [80, 62, -3, 6.6, 3.9, 0.7],
];

export default function Guardian({ className = '', reaccionRef, alerta = false }) {
  const luzRef = useRef(null);
  const ojosRef = useRef([]);

  useEffect(() => {
    if (!reaccionRef) return;
    reaccionRef.current = (fuerza = 0.5) => {
      const k = Math.min(1, fuerza);
      ojosRef.current.forEach((el) => el?.animate(
        [{ transform: `scale(${1 + 0.9 * k})`, filter: `brightness(${1 + k})` }, { transform: 'scale(1)', filter: 'brightness(1)' }],
        { duration: 500 + 700 * k, easing: 'cubic-bezier(.2,.7,.3,1)' },
      ));
      luzRef.current?.animate(
        [{ transform: 'scale(0.8)', opacity: 0 }, { transform: `scale(${1 + 0.5 * k})`, opacity: 0.35 + 0.65 * k, offset: 0.2 }, { transform: 'scale(1.1)', opacity: 0 }],
        { duration: 800 + 1000 * k, easing: 'ease-out' },
      );
    };
    return () => { reaccionRef.current = null; };
  }, [reaccionRef]);

  return (
    <div className={`guardian ${alerta ? 'guardian-alerta' : ''} ${className}`} aria-hidden="true">
      <img className="guardian-capa guardian-cuerpo" src={dragon} alt="" />
      <img className="guardian-capa guardian-destello" src={dragon} alt="" />
      <span className="guardian-luz" style={PERLA} />
      <span className="guardian-luz guardian-luz-extra" style={PERLA} ref={luzRef} />
      {OJOS.map((pos, i) => (
        <span key={i} className="guardian-ojo" style={pos}>
          <span ref={(el) => { ojosRef.current[i] = el; }} />
        </span>
      ))}
      {BRASAS.map(([x, y, deriva, dur, demora, tam], i) => (
        <span
          key={i}
          className="guardian-brasa"
          style={{ left: `${x}%`, top: `${y}%`, '--deriva': `${deriva}cqi`, '--tam': tam, animationDuration: `${dur}s`, animationDelay: `${-demora}s` }}
        />
      ))}
    </div>
  );
}
