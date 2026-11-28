import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Form from '../components/Form.jsx';
import { inicioDe, useAuth } from '../lib/auth.jsx';

// Fondo: la trama de puntos del portal a pantalla completa. Cada tanto una
// onda de luz sale de la tarjeta del formulario y recorre la trama, y unas
// estelas viajan por las líneas hasta la tarjeta. Al enfocar un campo,
// escribir o ingresar sale un pulso nuevo (`pulsoRef.current(fuerza)`).
// Con "reducir movimiento" queda quieta, con un anillo fijo.
const PASO = 28;
const LAVANDA = '196, 181, 253';

function Trama({ anclaRef, pulsoRef }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const quieta = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ondas = [];
    const estelas = [];
    let w = 0, h = 0, cx = 0, cy = 0, radio = 0, borde = null, vertical = false;
    let cuadro = 0, ultimaOnda = 0, ultimaEstela = 0;
    // La trama quieta se dibuja una sola vez en `fondo`; en cada cuadro solo
    // se pintan encima los puntos que toca alguna onda (luz por punto).
    let fondo = null, cols = 0, filas = 0, luz = new Float32Array(0);
    const tocados = [];

    const medir = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = canvas.getBoundingClientRect();
      w = r.width; h = r.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      cols = Math.ceil(w / PASO);
      filas = Math.ceil(h / PASO);
      luz = new Float32Array(cols * filas);
      fondo = document.createElement('canvas');
      fondo.width = canvas.width;
      fondo.height = canvas.height;
      const f = fondo.getContext('2d');
      f.setTransform(dpr, 0, 0, dpr, 0, 0);
      f.fillStyle = 'rgba(255, 255, 255, 0.13)';
      f.beginPath();
      for (let fi = 0; fi < filas; fi++) {
        for (let ci = 0; ci < cols; ci++) {
          const x = PASO / 2 + ci * PASO, y = PASO / 2 + fi * PASO;
          f.moveTo(x + 1.3, y);
          f.arc(x, y, 1.3, 0, Math.PI * 2);
        }
      }
      f.fill();

      const a = anclaRef.current?.getBoundingClientRect();
      if (!a) return;
      borde = { izq: a.left - r.left, arriba: a.top - r.top, ancho: a.width, alto: a.height };
      cx = borde.izq + a.width / 2;
      cy = borde.arriba + a.height / 2;
      radio = Math.max(a.width, a.height) / 2;
      // Con la tarjeta a la derecha las estelas llegan desde la izquierda;
      // con la tarjeta abajo (celular, tablet) bajan desde arriba.
      vertical = borde.izq < w * 0.35;
      // El brillo violeta del fondo (CSS) se centra en la tarjeta.
      canvas.parentElement?.style.setProperty('--brillo', `${Math.round(cx)}px ${Math.round(cy)}px`);
    };

    const onda = (fuerza, t = performance.now()) => {
      ondas.push({ t0: t, fuerza });
      if (ondas.length > 8) ondas.shift();
    };

    const nuevaEstela = (t) => {
      if (!borde) return;
      // Viajan por una línea de la trama elegida en toda la pantalla y
      // terminan a la altura de la tarjeta (o se van por el borde si no la cruzan).
      if (vertical) {
        const x = PASO / 2 + PASO * Math.floor(Math.random() * cols);
        const cruza = x > borde.izq && x < borde.izq + borde.ancho;
        estelas.push({ x, y: -60, fin: cruza ? borde.arriba : h + 300, dx: 0, dy: 1, t0: t, vel: 200 + Math.random() * 110, largo: 160 + Math.random() * 120, cruza });
      } else {
        const y = PASO / 2 + PASO * Math.floor(Math.random() * filas);
        const cruza = y > borde.arriba && y < borde.arriba + borde.alto;
        estelas.push({ x: -60, y, fin: cruza ? borde.izq : w + 300, dx: 1, dy: 0, t0: t, vel: 260 + Math.random() * 140, largo: 220 + Math.random() * 140, cruza });
      }
    };

    // Suma luz a los puntos dentro de la banda de un anillo, recorriendo solo
    // las filas y columnas que el anillo cruza. `plano` da una banda pareja
    // (los anillos fijos); sin él la luz cae hacia los bordes (las ondas).
    const BANDA = 46;
    const iluminar = (r, intensidad, banda = BANDA, plano = false) => {
      const ext = r + banda, int = Math.max(0, r - banda);
      const f0 = Math.max(0, Math.floor((cy - ext) / PASO));
      const f1 = Math.min(filas - 1, Math.ceil((cy + ext) / PASO));
      for (let fi = f0; fi <= f1; fi++) {
        const y = PASO / 2 + fi * PASO, dy = y - cy;
        const he = ext * ext - dy * dy;
        if (he < 0) continue;
        const xe = Math.sqrt(he);
        const hi = int * int - dy * dy;
        const xi = hi > 0 ? Math.sqrt(hi) : 0;
        const a0 = Math.max(0, Math.ceil((cx - xe - PASO / 2) / PASO));
        const a1 = Math.min(cols - 1, Math.floor((cx - xi - PASO / 2) / PASO));
        const b0 = Math.max(a1 + 1, Math.ceil((cx + xi - PASO / 2) / PASO));
        const b1 = Math.min(cols - 1, Math.floor((cx + xe - PASO / 2) / PASO));
        for (const [c0, c1] of [[a0, a1], [b0, b1]]) {
          for (let ci = c0; ci <= c1; ci++) {
            const x = PASO / 2 + ci * PASO;
            const dist = Math.abs(Math.hypot(x - cx, dy) - r);
            if (dist >= banda) continue;
            const k = fi * cols + ci;
            if (luz[k] === 0) tocados.push(k);
            luz[k] += intensidad * (plano ? 1 - (dist / banda) ** 4 : (1 - dist / banda) ** 2);
          }
        }
      }
    };

    const dibujar = (t) => {
      ctx.clearRect(0, 0, w, h);
      if (fondo) ctx.drawImage(fondo, 0, 0, w, h);

      // Dos anillos fijos alrededor de la tarjeta, que respiran despacio.
      const respiro = quieta ? 0 : Math.sin(t / 1100);
      iluminar(radio + 50, 0.85 + 0.15 * respiro, 34, true);
      iluminar(radio + 215, 0.42 + 0.12 * Math.sin(t / 1100 + 1.6) * (quieta ? 0 : 1), 26, true);
      if (!quieta) {
        for (const o of ondas) {
          const p = (t - o.t0) / 4200;
          if (p >= 1) continue;
          const avance = 1 - Math.pow(2, -10 * p); // ease-out exponencial
          iluminar(radio * 0.8 + avance * Math.max(w, h) * 0.75, o.fuerza * (1 - p));
        }
      }
      for (const k of tocados) {
        const l = Math.min(luz[k], 1);
        luz[k] = 0;
        if (l <= 0.04) continue;
        const x = PASO / 2 + (k % cols) * PASO, y = PASO / 2 + Math.floor(k / cols) * PASO;
        ctx.fillStyle = `rgba(${LAVANDA}, ${0.16 + l * 0.84})`;
        ctx.beginPath();
        ctx.arc(x, y, 1.4 + l * 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
      tocados.length = 0;

      for (let i = estelas.length - 1; i >= 0; i--) {
        const e = estelas[i];
        const recorrido = ((t - e.t0) / 1000) * e.vel;
        const hx = e.dx ? Math.min(e.x + recorrido, e.fin) : e.x;
        const hy = e.dy ? Math.min(e.y + recorrido, e.fin) : e.y;
        const largo = e.largo;
        const g = ctx.createLinearGradient(hx - e.dx * largo, hy - e.dy * largo, hx, hy);
        g.addColorStop(0, 'rgba(161, 143, 255, 0)');
        g.addColorStop(0.7, 'rgba(161, 143, 255, 0.75)');
        g.addColorStop(1, 'rgba(255, 255, 255, 1)');
        ctx.save();
        ctx.strokeStyle = g;
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.shadowColor = 'rgba(139, 125, 255, 0.9)';
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.moveTo(hx - e.dx * largo, hy - e.dy * largo);
        ctx.lineTo(hx, hy);
        ctx.stroke();
        ctx.restore();
        if ((e.dx && hx >= e.fin) || (e.dy && hy >= e.fin)) {
          estelas.splice(i, 1);
          if (e.cruza) onda(0.32, t); // llegó a la tarjeta: un pulso chico
        }
      }
    };

    const loop = (t) => {
      if (t - ultimaOnda > 4200) { onda(0.55, t); ultimaOnda = t; }
      // Apilado (celular/tablet) casi todas las estelas llegan a la tarjeta:
      // se espacian más para que los pulsos no se sientan cargados.
      if (t - ultimaEstela > (vertical ? 1500 : 850)) { nuevaEstela(t); ultimaEstela = t; }
      dibujar(t);
      cuadro = requestAnimationFrame(loop);
    };

    const arrancar = () => {
      cancelAnimationFrame(cuadro);
      if (quieta) { dibujar(performance.now()); return; }
      if (!document.hidden) cuadro = requestAnimationFrame(loop);
    };

    medir();
    const inicio = performance.now();
    onda(1, inicio);
    ultimaOnda = inicio;
    // Apenas carga ya hay estelas a mitad de camino (en "reducir movimiento"
    // quedan quietas, como en un dibujo).
    for (const atras of [450, 1100, 1700]) nuevaEstela(inicio - atras);
    ultimaEstela = inicio;
    arrancar();

    pulsoRef.current = (fuerza) => { if (!quieta) onda(fuerza); };

    const alCambiarTamano = () => { medir(); if (quieta) dibujar(performance.now()); };
    const observador = new ResizeObserver(alCambiarTamano);
    observador.observe(canvas);
    if (anclaRef.current) observador.observe(anclaRef.current);
    document.addEventListener('visibilitychange', arrancar);

    return () => {
      cancelAnimationFrame(cuadro);
      observador.disconnect();
      document.removeEventListener('visibilitychange', arrancar);
      pulsoRef.current = null;
    };
  }, [anclaRef, pulsoRef]);

  return <canvas ref={canvasRef} className="login-trama" aria-hidden="true" />;
}

export default function Login() {
  const { usuario, shopifyPendiente, login } = useAuth();
  const location = useLocation();
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [verPassword, setVerPassword] = useState(false);
  const [mayusculas, setMayusculas] = useState(false);
  const tarjetaRef = useRef(null);
  const pulsoRef = useRef(null);
  const ultimoPulso = useRef(0);
  // En el celular no se enfoca solo: el teclado taparía la pantalla de entrada.
  const [enfocar] = useState(() => window.matchMedia('(min-width: 761px)').matches);

  useEffect(() => { document.title = 'Ingresar — Portal de Clientes'; }, []);

  // Ya logueado (o recién logueado): si venía de un link puntual (ej. un chat)
  // vuelve ahí; si no, a su inicio.
  if (usuario) {
    const desde = location.state?.desde;
    const puedeVolver = desde && desde !== '/' && (usuario.rol === 'admin' || desde.startsWith(`/clientes/${usuario.clienteId}/`));
    return <Navigate to={puedeVolver ? desde : inicioDe(usuario, shopifyPendiente)} replace />;
  }

  const pulso = (fuerza) => pulsoRef.current?.(fuerza);

  const alEscribir = () => {
    if (error) setError(null);
    const ahora = performance.now();
    if (ahora - ultimoPulso.current > 450) { ultimoPulso.current = ahora; pulso(0.28); }
  };

  const enviar = async (e) => {
    const datos = new FormData(e.currentTarget);
    setEnviando(true);
    setError(null);
    pulso(1.1);
    try {
      await login(datos.get('email'), datos.get('password'));
    } catch (err) {
      setError(err.message);
      setEnviando(false);
    }
  };

  const revisarMayusculas = (e) => setMayusculas(e.getModifierState?.('CapsLock') ?? false);

  return (
    <div className="login-shell">
      <Trama anclaRef={tarjetaRef} pulsoRef={pulsoRef} />

      <header className="login-sello">
        <span className="login-logo"><Icon name="bot" /></span>
        Portal de Clientes
      </header>

      <p className="login-bienvenida">
        Todo tu negocio,<br />
        <span>en una sola puerta.</span>
      </p>

      <main className="login-tarjeta" ref={tarjetaRef}>
        <h1 className="login-title">Ingresá a tu cuenta</h1>
        <p className="login-subtitle">Con el email y la contraseña que te dimos.</p>

        {error && (
          <div className="login-error" role="alert">
            <Icon name="alert" />
            <span>{error}</span>
          </div>
        )}

        <Form onSubmit={enviar} onInput={alEscribir} onFocus={() => pulso(0.6)}>
          <label>
            Email
            <div className="input-icon-wrap">
              <span className="input-icon"><Icon name="mail" /></span>
              <input type="email" name="email" required autoFocus={enfocar} autoComplete="username" placeholder="vos@tunegocio.com" />
            </div>
          </label>
          <label>
            Contraseña
            <div className="input-icon-wrap">
              <span className="input-icon"><Icon name="lock" /></span>
              <input type={verPassword ? 'text' : 'password'} name="password" required autoComplete="current-password"
                     onKeyDown={revisarMayusculas} onKeyUp={revisarMayusculas} onBlur={() => setMayusculas(false)} />
              <button type="button" className="input-ver" onClick={() => setVerPassword(v => !v)}
                      title={verPassword ? 'Ocultar contraseña' : 'Ver contraseña'} aria-label={verPassword ? 'Ocultar contraseña' : 'Ver contraseña'}>
                <Icon name={verPassword ? 'eyeOff' : 'eye'} />
              </button>
            </div>
          </label>
          {mayusculas && (
            <div className="login-mayusculas"><Icon name="arrowUp" /> Bloq Mayús está activado</div>
          )}
          <button type="submit" className="btn btn-primary login-btn" disabled={enviando}>
            {enviando ? <><span className="spinner spinner-sm" /> Ingresando…</> : <>Ingresar <Icon name="arrowLeft" className="login-btn-flecha" /></>}
          </button>
        </Form>

        <p className="login-ayuda">¿Te olvidaste la contraseña? Avisanos y te la restablecemos.</p>
      </main>

      <footer className="login-pie">© {new Date().getFullYear()} Portal de Clientes</footer>
    </div>
  );
}
