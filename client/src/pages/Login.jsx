import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Form from '../components/Form.jsx';
import Guardian from '../components/Guardian.jsx';
import { CargaRyu } from '../components/ui.jsx';
import { inicioDe, useAuth } from '../lib/auth.jsx';
import { linkContacto } from '../lib/contacto.js';
import { rgbDe } from '../lib/paleta.js';

// Fondo: laca negra con el dibujo de olas japonesas (seigaiha) casi apagado (CSS)
// y, en este canvas, brasas que flotan de abajo hacia arriba (las que salen por arriba
// vuelven a entrar por abajo). Cada brasa enciende las olas que tiene cerca:
// se pinta una máscara de luz (halos de las brasas + una franja que barre cada 9 s +
// el mouse) y se le aplica una versión brillante del dibujo con 'source-in'.
// Al enfocar, escribir o ingresar, `pulsoRef.current(fuerza)` hace brillar la laca
// alrededor de la tarjeta y suelta brasas desde abajo.
// Se anima igual para todos: a pedido de ellos, no se tiene en cuenta "reducir
// movimiento" del sistema (en Windows, las animaciones apagadas).
const MAX_BRASAS = 120;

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

export function Fondo({ anclaRef, pulsoRef }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const luz = document.createElement('canvas');
    const lctx = luz.getContext('2d');
    const conMouse = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    // Brasas de oro y del sello; el halo es sombra (negro), no un color de la paleta.
    const oro = sprite(64, rgbDe('--oro'));
    const roja = sprite(64, rgbDe('--sello'));
    const halo = sprite(128, '0, 0, 0');
    const dibujo = seigaiha(`rgba(${rgbDe('--oro-claro')}, 0.85)`);
    let w = 0, h = 0, patron = null, brasas = [], cuadro = 0, mouse = null, tarjeta = null, antes = 0;
    const destellos = [];

    const nueva = (alAzar, desde) => ({
      x: desde ? desde.x + (Math.random() - 0.5) * desde.ancho : Math.random() * w,
      y: desde ? desde.y : alAzar ? Math.random() * h : h + 20 + Math.random() * 60,
      r: 0.7 + Math.random() * 1.7,
      v: (16 + Math.random() * 30) * (desde ? 1.6 : 1), // px por segundo hacia arriba
      vaiven: 10 + Math.random() * 22,                   // px por segundo de lado a lado
      periodo: 2600 + Math.random() * 3600,
      fase: Math.random() * 6.3,
      intensidad: 0.6 + Math.random() * 0.4,
      roja: Math.random() < 0.22,
    });

    const medir = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = canvas.getBoundingClientRect();
      w = r.width; h = r.height;
      for (const c of [canvas, luz]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      patron = lctx.createPattern(dibujo, 'repeat');
      brasas = Array.from({ length: Math.min(MAX_BRASAS, Math.round((w * h) / 12000)) }, () => nueva(true));
      const a = anclaRef.current?.getBoundingClientRect();
      tarjeta = a ? { x: a.left - r.left + a.width / 2, y: a.top - r.top + a.height / 2, ancho: a.width, alto: a.height } : null;
    };

    // Las brasas titilan; aparecen al entrar por abajo y se apagan al salir por arriba.
    const brillo = (b, t) => {
      const borde = Math.max(0, Math.min(1, (h + 20 - b.y) / 120, (b.y + 20) / 140));
      return borde * b.intensidad * (0.7 + 0.3 * Math.sin(t / 240 + b.fase * 3));
    };
    const ponerHalo = (x, y, radio, alfa) => {
      lctx.globalAlpha = Math.min(1, alfa);
      lctx.drawImage(halo, x - radio, y - radio, radio * 2, radio * 2);
    };

    const dibujar = (t) => {
      const dt = antes ? Math.min(0.05, (t - antes) / 1000) : 0;
      const viento = Math.sin(t / 9000) * 4;
      for (const b of brasas) {
        b.y -= b.v * dt;
        b.x += (Math.sin(t / b.periodo + b.fase) * b.vaiven + viento) * dt;
        if (b.x < -20) b.x += w + 40; else if (b.x > w + 20) b.x -= w + 40;
        if (b.y < -20) Object.assign(b, nueva(false));
      }
      antes = t;

      // Máscara de luz sobre la laca.
      lctx.globalCompositeOperation = 'source-over';
      lctx.globalAlpha = 1;
      lctx.clearRect(0, 0, w, h);
      for (const b of brasas) {
        const a = brillo(b, t);
        if (a > 0.06 && b.r > 1.4) ponerHalo(b.x, b.y, 26 + b.r * 14, a * 0.55); // solo las más grandes dan luz
      }
      {
        const p = ((t / 9000) % 1) * 1.6 - 0.3; // franja que barre cada 9 s
        const bx = p * w;
        const g = lctx.createLinearGradient(bx - w * 0.18, 0, bx + w * 0.18, 0);
        g.addColorStop(0, 'rgba(0, 0, 0, 0)');
        g.addColorStop(0.5, 'rgba(0, 0, 0, 0.38)');
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        lctx.globalAlpha = 1;
        lctx.fillStyle = g;
        lctx.fillRect(0, 0, w, h);
      }
      if (mouse) ponerHalo(mouse.x, mouse.y, 160, 0.85);
      for (let i = destellos.length - 1; i >= 0; i--) {
        const d = destellos[i];
        const p = (t - d.t0) / 1400;
        if (p >= 1 || !tarjeta) { destellos.splice(i, 1); continue; }
        ponerHalo(tarjeta.x, tarjeta.y, Math.max(tarjeta.ancho, tarjeta.alto) * (0.75 + p * 0.5), d.fuerza * (1 - p) ** 2);
      }
      lctx.globalAlpha = 1;
      lctx.globalCompositeOperation = 'source-in';
      lctx.fillStyle = patron;
      lctx.fillRect(0, 0, w, h);

      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(luz, 0, 0, w, h);
      for (const b of brasas) {
        const a = brillo(b, t);
        if (a <= 0.02) continue;
        const tam = b.r * 10;
        ctx.globalAlpha = a;
        ctx.drawImage(b.roja ? roja : oro, b.x - tam / 2, b.y - tam / 2, tam, tam);
      }
      ctx.globalAlpha = 1;
    };

    const loop = (t) => { dibujar(t); cuadro = requestAnimationFrame(loop); };
    const arrancar = () => {
      cancelAnimationFrame(cuadro);
      antes = 0;
      if (!document.hidden) cuadro = requestAnimationFrame(loop);
    };

    medir();
    arrancar();

    pulsoRef.current = (fuerza) => {
      destellos.push({ t0: performance.now(), fuerza });
      if (tarjeta) {
        const desde = { x: tarjeta.x, y: tarjeta.y + tarjeta.alto / 2, ancho: tarjeta.ancho };
        const n = Math.round(fuerza * 10);
        for (let i = 0; i < n && brasas.length; i++) brasas[Math.floor(Math.random() * brasas.length)] = nueva(false, desde);
      }
    };

    const alMover = (e) => {
      const r = canvas.getBoundingClientRect();
      mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const alSalir = () => { mouse = null; };
    if (conMouse) {
      window.addEventListener('pointermove', alMover);
      document.documentElement.addEventListener('pointerleave', alSalir);
    }
    const observador = new ResizeObserver(medir);
    observador.observe(canvas);
    if (anclaRef.current) observador.observe(anclaRef.current);
    document.addEventListener('visibilitychange', arrancar);

    return () => {
      cancelAnimationFrame(cuadro);
      observador.disconnect();
      document.removeEventListener('visibilitychange', arrancar);
      window.removeEventListener('pointermove', alMover);
      document.documentElement.removeEventListener('pointerleave', alSalir);
      pulsoRef.current = null;
    };
  }, [anclaRef, pulsoRef]);

  return <canvas ref={canvasRef} className="login-fondo" aria-hidden="true" />;
}

// Lo que el asistente hace mientras tanto: en el estado de arriba se escribe en vivo,
// letra por letra, se queda un rato, se borra y sigue con la próxima.
const TAREAS = [['message', 'Respondiendo consultas'], ['shoppingBag', 'Tomando pedidos'], ['users', 'Atento a tus clientes']];
const MOLDE = TAREAS.reduce((a, [, t]) => (t.length > a.length ? t : a), '');

function Tareas() {
  const [{ i, n, fase }, setEstado] = useState({ i: 0, n: 0, fase: 'escribe' });
  const texto = TAREAS[i][1];

  useEffect(() => {
    let espera;
    if (fase === 'escribe') {
      espera = setTimeout(() => setEstado((e) => (e.n < texto.length ? { ...e, n: e.n + 1 } : { ...e, fase: 'quieto' })),
        n < texto.length ? 45 + Math.random() * 55 : 0);
    } else if (fase === 'quieto') {
      espera = setTimeout(() => setEstado((e) => ({ ...e, fase: 'borra' })), 2600);
    } else {
      espera = setTimeout(() => setEstado((e) => (e.n > 0 ? { ...e, n: e.n - 1 } : { i: (e.i + 1) % TAREAS.length, n: 0, fase: 'escribe' })),
        n > 0 ? 22 : 260);
    }
    return () => clearTimeout(espera);
  }, [fase, n, texto]);

  return (
    <span className="login-ocupado" aria-hidden="true">
      <span className="login-tarea-icono" key={i}><Icon name={TAREAS[i][0]} /></span>
      <span className="login-tarea">
        <span className="login-tarea-molde">{MOLDE}</span>
        <span className="login-tarea-texto">{texto.slice(0, n)}</span>
      </span>
    </span>
  );
}

// La misma pantalla de entrada (fondo, marca, dragón y tarjeta) para activar
// la cuenta y recuperar la contraseña. `alerta` pone al guardián en rojo.
export function MarcoAcceso({ titulo, subtitulo, alerta = false, children }) {
  const tarjetaRef = useRef(null);
  const pulsoRef = useRef(null);
  const guardianRef = useRef(null);
  useEffect(() => {
    const raiz = document.documentElement;
    const previo = raiz.style.colorScheme;
    raiz.style.colorScheme = 'dark';
    return () => { raiz.style.colorScheme = previo; };
  }, []);
  const pulso = (fuerza) => { pulsoRef.current?.(fuerza); guardianRef.current?.(fuerza); };

  return (
    <div className="login-shell" onFocus={() => pulso(0.55)}>
      <Fondo anclaRef={tarjetaRef} pulsoRef={pulsoRef} />
      <header className="login-marca" aria-label="Ryu Hub">
        <img src="/brand/ryu-dragon-medio.svg" alt="" width="40" height="40" />
        <span className="login-palabra" aria-hidden="true"><b>Ryu</b><i>Hub</i></span>
        <span className="login-kanji" lang="ja" aria-hidden="true">竜</span>
      </header>
      <section className="login-heroe">
        <Guardian className="login-guardian" reaccionRef={guardianRef} alerta={alerta} />
        <p className="login-bienvenida">
          Todo tu negocio,<br />
          <span>en una sola mirada.</span>
        </p>
      </section>
      <main className="login-tarjeta" ref={tarjetaRef}>
        <h1 className="login-title">
          <span className="login-title-pre">{titulo}</span>
          <span className="login-title-marca">
            <img className="login-title-logo" src="/brand/ryu-dragon-medio.svg" alt="" width="36" height="36" />
            <span className="login-palabra"><b>Ryu</b><i>Hub</i></span>
            <span className="login-kanji" lang="ja" aria-hidden="true">竜</span>
          </span>
        </h1>
        {subtitulo && <p className="login-subtitle">{subtitulo}</p>}
        {children}
      </main>
      <footer className="login-pie">© {new Date().getFullYear()} Ryu Hub</footer>
    </div>
  );
}

export function ErrorAcceso({ titulo, error }) {
  if (!error) return null;
  return (
    <div className="login-error" role="alert">
      <span className="login-error-icono"><Icon name="alert" /></span>
      <span className="login-error-texto"><b>{titulo}</b><span>{error}</span></span>
    </div>
  );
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
  const guardianRef = useRef(null);
  const ultimoPulso = useRef(0);
  // En el celular no se enfoca solo: el teclado taparía la pantalla de entrada.
  const [enfocar] = useState(() => window.matchMedia('(min-width: 761px)').matches);

  useEffect(() => { document.title = 'Ryu Hub | Ingresar'; }, []);
  // La pantalla ya es oscura: avisarlo en <html> para que el modo oscuro forzado de
  // algunos navegadores de celular no la repinte (el resto del portal todavía es claro).
  useEffect(() => {
    const raiz = document.documentElement;
    const previo = raiz.style.colorScheme;
    raiz.style.colorScheme = 'dark';
    return () => { raiz.style.colorScheme = previo; };
  }, []);

  // Ya logueado (o recién logueado): si venía de un link puntual (ej. un chat)
  // vuelve ahí; si no, a su inicio.
  if (usuario) {
    const desde = location.state?.desde;
    // Solo rutas internas; un usuario del negocio nunca vuelve a Administración.
    const puedeVolver = typeof desde === 'string' && desde.startsWith('/') && !desde.startsWith('//') && desde !== '/'
      && (usuario.rol === 'admin' || !desde.startsWith('/admin'));
    return <Navigate to={puedeVolver ? desde : inicioDe(usuario, shopifyPendiente)} replace />;
  }

  // El fondo y el guardián reaccionan juntos (al enfocar, al escribir, al ingresar)
  const pulso = (fuerza) => { pulsoRef.current?.(fuerza); guardianRef.current?.(fuerza); };

  const alEscribir = () => {
    if (error) setError(null);
    const ahora = performance.now();
    if (ahora - ultimoPulso.current > 450) { ultimoPulso.current = ahora; pulso(0.3); }
  };

  const enviar = async (e) => {
    const datos = new FormData(e.currentTarget);
    setEnviando(true);
    setError(null);
    pulso(1);
    try {
      await login(datos.get('usuario'), datos.get('password'));
    } catch (err) {
      setError(err.message);
      setEnviando(false);
    }
  };

  const revisarMayusculas = (e) => setMayusculas(e.getModifierState?.('CapsLock') ?? false);

  return (
    <div className="login-shell">
      <Fondo anclaRef={tarjetaRef} pulsoRef={pulsoRef} />

      <Link to="/" className="login-marca" aria-label="Ryu Hub, ir al inicio">
        <img src="/brand/ryu-dragon-medio.svg" alt="" width="40" height="40" />
        <span className="login-palabra" aria-hidden="true"><b>Ryu</b><i>Hub</i></span>
        <span className="login-kanji" lang="ja" aria-hidden="true">竜</span>
      </Link>

      <div className="login-estado">
        <span className="login-latido" aria-hidden="true" />
        <b>Asistente en línea</b>
        <Tareas />
      </div>

      <section className="login-heroe">
        <Guardian className="login-guardian" reaccionRef={guardianRef} alerta={!!error} ingresando={enviando} />
        <p className="login-bienvenida">
          Todo tu negocio,<br />
          <span>en una sola mirada.</span>
        </p>
      </section>

      <main className="login-tarjeta" ref={tarjetaRef}>
        <h1 className="login-title">
          <span className="login-title-pre">Bienvenido a</span>
          <span className="login-title-marca">
            <img className="login-title-logo" src="/brand/ryu-dragon-medio.svg" alt="" width="36" height="36" />
            <span className="login-palabra"><b>Ryu</b><i>Hub</i></span>
            <span className="login-kanji" lang="ja" aria-hidden="true">竜</span>
          </span>
        </h1>
        <p className="login-subtitle">Accedé al sistema</p>

        {error && (
          <div className="login-error" role="alert">
            <span className="login-error-icono"><Icon name="alert" /></span>
            <span className="login-error-texto">
              <b>No pudimos ingresar</b>
              <span>{error}</span>
            </span>
          </div>
        )}

        <Form onSubmit={enviar} onInput={alEscribir} onFocus={() => pulso(0.55)}>
          <label>
            Usuario
            <div className="input-icon-wrap">
              <span className="input-icon"><Icon name="user" /></span>
              <input type="text" name="usuario" required autoFocus={enfocar} autoComplete="username" autoCapitalize="none" spellCheck={false}
                     placeholder="tu usuario (o tu email)" maxLength={200} />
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
          <button type="submit" className="btn login-btn" disabled={enviando}>
            {enviando ? <CargaRyu chico texto="Ingresando…" className="carga-ryu-en-oro" /> : <>Ingresar <Icon name="arrowLeft" className="login-btn-flecha" /></>}
          </button>
        </Form>

        <p className="login-ayuda"><Link to="/recuperar">¿Te olvidaste la contraseña?</Link></p>
        {linkContacto && (
          <p className="login-ayuda login-contacto">
            ¿Todavía no tenés cuenta? <a href={linkContacto} target="_blank" rel="noopener noreferrer">Escribinos y elegí tu plan</a>
          </p>
        )}
      </main>

      <footer className="login-pie">© {new Date().getFullYear()} Ryu Hub</footer>
    </div>
  );
}
