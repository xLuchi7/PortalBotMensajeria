import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Guardian from '../components/Guardian.jsx';
import { Fondo } from './Login.jsx';
import { linkContacto } from '../lib/contacto.js';

// Página pública de ryuhub.net (en "/" para quien no inició sesión; el que ya entró
// va directo a su panel, ver Raiz en App.jsx). Misma laca, brasas y guardián del login.
// "Comprar" lleva a /login: ahí ingresa el que ya tiene cuenta y el que no, nos contacta.
// Sin precios, testimonios ni cifras inventadas (PRODUCT.md › Evidence on Hand).

const FUNCIONES = [
  ['shoppingBag', 'Vende solo, con stock real', 'Conoce tu catálogo y tu stock, responde como una persona y toma pedidos sin que nadie intervenga.'],
  ['store', 'Conectado a tu tienda', 'Shopify, Tiendanube y Mercado Libre: sincroniza artículos y manda links de compra con seguimiento hasta el pago.'],
  ['headset', 'Te avisa cuando hace falta una persona', 'Si piden hablar con alguien, pausa el chat, te avisa al celular y deja el caso listo para que lo atiendas.'],
  ['layoutDashboard', 'Todo en un solo panel', 'Chats, pedidos, consultas y reclamos en tiempo real, en la compu o en el celu, con tu equipo y sus permisos.'],
  ['sparkles', 'Aprende lo que le enseñás', 'Le cargás cómo responder ante cada situación y lo aplica en todas las conversaciones.'],
  ['megaphone', 'Campañas y Meta Ads', 'Mandá campañas por WhatsApp y seguí tus anuncios y tu rentabilidad desde el mismo lugar.'],
];

const PASOS = [
  ['Elegís tu plan', 'Hablamos de tu negocio y armamos el plan que te sirve.'],
  ['Conectamos todo', 'Tu WhatsApp, tu catálogo y tu tienda, con acompañamiento nuestro.'],
  ['Tu asistente atiende', 'Responde, vende y te avisa. Vos mirás todo desde el panel.'],
];

function Comprar({ grande = false }) {
  return (
    <Link to="/login" className={`landing-comprar${grande ? ' landing-comprar-grande' : ''}`}>
      Comprar <Icon name="arrowRight" />
    </Link>
  );
}

export function Marca() {
  return (
    <span className="login-marca landing-marca" aria-label="Ryu Hub">
      <img src="/brand/ryu-dragon-medio.svg" alt="" width="40" height="40" />
      <span className="login-palabra" aria-hidden="true"><b>Ryu</b><i>Hub</i></span>
      <span className="login-kanji" lang="ja" aria-hidden="true">竜</span>
    </span>
  );
}

export default function Landing() {
  const heroeRef = useRef(null);
  const pulsoRef = useRef(null);
  const guardianRef = useRef(null);

  useEffect(() => { document.title = 'Ryu Hub | Tu asistente de ventas por WhatsApp'; }, []);
  useEffect(() => {
    const raiz = document.documentElement;
    const previo = raiz.style.colorScheme;
    raiz.style.colorScheme = 'dark';
    return () => { raiz.style.colorScheme = previo; };
  }, []);

  const pulso = (fuerza) => { pulsoRef.current?.(fuerza); guardianRef.current?.(fuerza); };

  return (
    <div className="landing">
      <Fondo anclaRef={heroeRef} pulsoRef={pulsoRef} />

      <header className="landing-barra">
        <Marca />
        <nav className="landing-nav">
          <a href="#funciones">Qué hace</a>
          <a href="#como">Cómo funciona</a>
          <Link to="/login" className="landing-ingresar">Ingresar</Link>
          <Comprar />
        </nav>
      </header>

      <section className="landing-heroe" ref={heroeRef}>
        <div className="landing-heroe-texto">
          <span className="landing-kicker"><span className="login-latido" aria-hidden="true" /> Asistente de ventas por WhatsApp con IA</span>
          <h1>Tu negocio atiende y vende por WhatsApp, <span>las 24 horas.</span></h1>
          <p>
            Un asistente que conoce tu catálogo y tu stock, responde como una persona, toma pedidos
            y te avisa cuando hace falta alguien de tu equipo.
          </p>
          <div className="landing-acciones" onPointerEnter={() => pulso(0.6)}>
            <Comprar grande />
            <a href="#funciones" className="landing-secundario">Ver qué hace</a>
          </div>
        </div>
        <Guardian className="landing-guardian" reaccionRef={guardianRef} />
      </section>

      <section className="landing-seccion" id="funciones">
        <h2>Todo lo que tu asistente <span>hace por vos</span></h2>
        <div className="landing-funciones">
          {FUNCIONES.map(([icono, titulo, texto]) => (
            <article key={titulo} className="landing-funcion">
              <span className="landing-funcion-icono"><Icon name={icono} /></span>
              <h3>{titulo}</h3>
              <p>{texto}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="landing-seccion" id="como">
        <h2>Empezar es <span>simple</span></h2>
        <ol className="landing-pasos">
          {PASOS.map(([titulo, texto], i) => (
            <li key={titulo}>
              <span className="landing-paso-num">{i + 1}</span>
              <h3>{titulo}</h3>
              <p>{texto}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="landing-cierre">
        <h2>Planes a la medida <span>de tu negocio</span></h2>
        <p>Pocos clientes, trato directo y un asistente que trabaja por vos. Elegí tu plan y empezamos.</p>
        <div className="landing-acciones">
          <Comprar grande />
          {linkContacto && <a href={linkContacto} target="_blank" rel="noopener noreferrer" className="landing-secundario"><Icon name="message" /> Hablar con nosotros</a>}
        </div>
      </section>

      <footer className="landing-pie">
        <Marca />
        <span className="landing-pie-links">
          <Link to="/soporte">Soporte</Link>
          <Link to="/privacidad">Política de privacidad</Link>
          <span>© {new Date().getFullYear()} Ryu Hub</span>
        </span>
      </footer>
    </div>
  );
}
