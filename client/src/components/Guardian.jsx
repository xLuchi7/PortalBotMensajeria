import { useEffect, useRef } from 'react';
import dragon from '../assets/guardian.webp';

// El guardián del login: el dragón pintado (assets/guardian.webp: lo generan colorear.mjs +
// rasterizar.js en .impeccable/mocks/guardian a partir del dibujo del usuario).
// Encima: una copia más brillante que lo recorre (destello), la luz de la perla, el brillo
// de los ojos y brasas que suben desde la perla y las llamas de la cola.
// Todo eso flota junto (.guardian-vuelo); el aura de atrás queda quieta y respira al
// compás: se expande cuando el dragón baja y se achica y apaga cuando sube.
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

// Al ingresar (`ingresando`) toma impulso hacia arriba y se enciende, y se queda ahí
// mientras se espera la respuesta. Si falla (`alerta`), cae, se echa para atrás con un
// sacudón corto y vuelve a flotar; si no, baja suave. Se anima la caja (.guardian), así
// se suma al flotar de .guardian-vuelo sin cortarlo.
const ARRIBA = { translate: '0 -5%', scale: '1', filter: 'brightness(1.2)' };
const QUIETO = { translate: '0 0', scale: '1', filter: 'brightness(1)' };

export default function Guardian({ className = '', reaccionRef, alerta = false, ingresando = false }) {
  const luzRef = useRef(null);
  const ojosRef = useRef([]);
  const cajaRef = useRef(null);
  const vueloRef = useRef(null);

  useEffect(() => {
    const caja = cajaRef.current;
    if (!caja) return;
    if (ingresando) {
      vueloRef.current = caja.animate([QUIETO, ARRIBA], { duration: 550, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' });
      return;
    }
    if (!vueloRef.current) return;
    // Baja desde donde esté (la respuesta puede llegar antes de que termine de subir).
    const { translate, scale, filter } = getComputedStyle(caja);
    const desde = { translate: translate === 'none' ? '0 0' : translate, scale: scale === 'none' ? '1' : scale, filter: filter === 'none' ? 'brightness(1)' : filter };
    vueloRef.current.cancel();
    vueloRef.current = null;
    if (alerta) {
      caja.animate([
        desde,
        { translate: '0 1.5%', scale: '0.97', filter: 'brightness(1)', offset: 0.3 },
        { translate: '-1.6% 1.4%', offset: 0.45 },
        { translate: '1.4% 1.1%', offset: 0.6 },
        { translate: '-0.7% 0.6%', scale: '0.98', offset: 0.75 },
        QUIETO,
      ], { duration: 900, easing: 'ease-out' });
    } else {
      caja.animate([desde, QUIETO], { duration: 450, easing: 'ease-in-out' });
    }
  }, [ingresando, alerta]);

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
    <div className={`guardian ${alerta ? 'guardian-alerta' : ''} ${className}`} ref={cajaRef} aria-hidden="true">
      <span className="guardian-aura" />
      <div className="guardian-vuelo">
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
    </div>
  );
}
