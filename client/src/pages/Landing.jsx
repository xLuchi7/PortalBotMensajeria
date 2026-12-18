import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Guardian from '../components/Guardian.jsx';
import { Fondo } from './Login.jsx';
import { linkContacto } from '../lib/contacto.js';

// Página pública de venta de Ryu Hub, en /landing ("/" es el login mientras Meta revisa
// la app). Misma laca, brasas y guardián del login.
// "Comprar" abre el WhatsApp de Ryu para elegir el plan (VITE_CONTACTO_WHATSAPP); sin
// ese número, lleva al login, que también tiene el "escribinos".
// Sin precios, testimonios ni cifras inventadas (PRODUCT.md › Evidence on Hand): las
// conversaciones de ejemplo son ilustrativas.

const FUNCIONES = [
  ['shoppingBag', 'Vende solo, con stock real', 'Conoce tu catálogo y tu stock, responde como una persona y toma pedidos sin que nadie intervenga.'],
  ['store', 'Conectado a tu tienda', 'Shopify, Tiendanube y Mercado Libre: sincroniza artículos y manda links de compra con seguimiento hasta el pago.'],
  ['headset', 'Te avisa cuando hace falta una persona', 'Si piden hablar con alguien, pausa el chat, te avisa al celular y deja el caso listo para que lo atiendas.'],
  ['layoutDashboard', 'Todo en un solo panel', 'Chats, pedidos, consultas y reclamos en tiempo real, en la compu o en el celu, con tu equipo y sus permisos.'],
  ['sparkles', 'Aprende lo que le enseñás', 'Le cargás cómo responder ante cada situación y lo aplica en todas las conversaciones.'],
  ['megaphone', 'Campañas y Meta Ads', 'Mandá campañas por WhatsApp y seguí tus anuncios y tu rentabilidad desde el mismo lugar.'],
];

const CONECTA = ['WhatsApp', 'Shopify', 'Tiendanube', 'Mercado Libre', 'Mercado Pago', 'Meta Ads', 'Facturas ARCA', 'Claude', 'ChatGPT', 'Gemini'];

const PUNTOS_CHAT = [
  ['zap', 'Contesta al toque', 'De día, de noche y el fin de semana, sin dejar a nadie esperando.'],
  ['package', 'Mira tu stock antes de responder', 'No promete lo que no tenés: consulta tu catálogo en el momento.'],
  ['link', 'Cierra la venta', 'Manda el link de pago y sigue el pedido hasta que se cobra.'],
];

const IAS = ['Claude', 'ChatGPT', 'Gemini', 'Grok', 'Perplexity'];

const PASOS = [
  ['Elegís tu plan', 'Hablamos de tu negocio y armamos el plan que te sirve.'],
  ['Conectamos todo', 'Tu WhatsApp, tu catálogo y tu tienda, con acompañamiento nuestro.'],
  ['Tu asistente atiende', 'Responde, vende y te avisa. Vos mirás todo desde el panel.'],
];

const PREGUNTAS = [
  ['¿Funciona con mi tienda?', 'Se conecta con Shopify, Tiendanube y Mercado Libre y toma de ahí tus artículos y tu stock. Si no tenés tienda online, cargás el catálogo directo en el panel.'],
  ['¿Qué pasa si el asistente no sabe algo?', 'No inventa: pausa ese chat, te avisa y queda listo para que lo atienda alguien de tu equipo. Y si le enseñás cómo responder esa situación, la próxima vez lo resuelve solo.'],
  ['¿Puedo responder yo también?', 'Sí. Desde el panel ves todas las conversaciones en tiempo real y podés escribir vos cuando quieras, desde la compu o el celu, con tu equipo y los permisos de cada uno.'],
  ['¿Tengo que saber de tecnología?', 'No. Lo dejamos andando con vos: conectamos tu WhatsApp, tu catálogo y tu tienda, y te acompañamos en los primeros días.'],
  ['¿Mis datos están seguros?', 'Cada negocio ve solo lo suyo, cada persona entra con su usuario y sus permisos, y nunca vendemos tus datos. Todo el detalle está en la política de privacidad.'],
  ['¿Cuánto cuesta?', 'Armamos el plan según el tamaño de tu negocio y lo que necesitás. Escribinos y te lo pasamos.'],
];

function Comprar({ grande = false, children = 'Comprar' }) {
  const clase = `landing-comprar${grande ? ' landing-comprar-grande' : ''}`;
  const contenido = <>{children} <Icon name="arrowRight" /></>;
  return linkContacto
    ? <a href={linkContacto} target="_blank" rel="noopener noreferrer" className={clase}>{contenido}</a>
    : <Link to="/login" className={clase}>{contenido}</Link>;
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

// Las secciones aparecen al entrar en pantalla (sin animación si el sistema la pide reducida).
function useRevelar(raizRef) {
  useEffect(() => {
    const piezas = raizRef.current?.querySelectorAll('.landing-revela') || [];
    if (!('IntersectionObserver' in window)) { piezas.forEach(p => p.classList.add('is-visible')); return undefined; }
    const obs = new IntersectionObserver(entradas => {
      entradas.forEach(e => { if (e.isIntersecting) { e.target.classList.add('is-visible'); obs.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    piezas.forEach(p => obs.observe(p));
    return () => obs.disconnect();
  }, [raizRef]);
}

function Telefono() {
  return (
    <figure className="landing-telefono" aria-label="Conversación de ejemplo por WhatsApp">
      <div className="landing-telefono-cabeza">
        <img src="/brand/ryu-dragon-medio.svg" alt="" width="30" height="30" />
        <span><strong>Tu negocio</strong><small><span className="login-latido" aria-hidden="true" /> en línea</small></span>
      </div>
      <div className="landing-telefono-chat">
        <p className="landing-burbuja is-cliente">Hola! ¿Tienen la campera negra en talle M?</p>
        <p className="landing-burbuja">¡Hola! Sí, en M nos quedan pocas 🙌 ¿Te paso el link para comprarla?</p>
        <p className="landing-burbuja is-cliente">Dale, porfa</p>
        <div className="landing-burbuja landing-burbuja-link">
          <span className="landing-burbuja-pago"><Icon name="shoppingBag" /> Campera negra · talle M</span>
          <span>Te dejo el link de pago. Apenas se acredite te aviso y coordinamos el envío.</span>
        </div>
        <span className="landing-evento"><Icon name="checkCircle" /> Pedido confirmado</span>
      </div>
      <figcaption>Conversación de ejemplo</figcaption>
    </figure>
  );
}

function ChatIA() {
  return (
    <figure className="landing-ia-chat" aria-label="Ejemplo de pregunta a un asistente de IA conectado a Ryu Hub">
      <p className="landing-burbuja is-cliente">¿Qué chats están esperando respuesta y qué reclamos quedan abiertos?</p>
      <div className="landing-ia-herramienta"><img src="/brand/ryu-dragon-medio.svg" alt="" width="16" height="16" /> Consultando Ryu Hub…</div>
      <div className="landing-burbuja landing-ia-respuesta">
        <span>Te armé el resumen:</span>
        <ul>
          <li><Icon name="messages" /> Los chats que esperan, del más viejo al más nuevo</li>
          <li><Icon name="flag" /> Cada reclamo abierto con lo que pidió el cliente</li>
          <li><Icon name="send" /> ¿Querés que le responda a alguno?</li>
        </ul>
      </div>
      <figcaption>Conversación de ejemplo</figcaption>
    </figure>
  );
}

export default function Landing() {
  const raizRef = useRef(null);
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
  useRevelar(raizRef);

  const pulso = (fuerza) => { pulsoRef.current?.(fuerza); guardianRef.current?.(fuerza); };

  return (
    <div className="landing" ref={raizRef}>
      <Fondo anclaRef={heroeRef} pulsoRef={pulsoRef} />

      <header className="landing-barra">
        <Marca />
        <nav className="landing-nav">
          <a href="#funciones">Qué hace</a>
          <a href="#ia">Con tu IA</a>
          <a href="#preguntas">Preguntas</a>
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
            <Comprar grande>Quiero mi asistente</Comprar>
            <a href="#atiende" className="landing-secundario">Ver cómo atiende</a>
          </div>
          <ul className="landing-sellos">
            <li><Icon name="shieldCheck" /> WhatsApp Business oficial</li>
            <li><Icon name="store" /> Conectado a tu tienda</li>
            <li><Icon name="headset" /> Te acompañamos</li>
          </ul>
        </div>
        <Guardian className="landing-guardian" reaccionRef={guardianRef} />
      </section>

      <section className="landing-conecta landing-revela" aria-label="Se conecta con">
        <span>Se conecta con</span>
        <div className="landing-cinta">
          <div className="landing-cinta-pista">
            {[...CONECTA, ...CONECTA].map((n, i) => <span key={i} aria-hidden={i >= CONECTA.length || undefined}>{n}</span>)}
          </div>
        </div>
      </section>

      <section className="landing-seccion landing-atiende landing-revela" id="atiende">
        <div className="landing-atiende-texto">
          <span className="landing-etiqueta">Así atiende</span>
          <h2>Como tu mejor vendedor, <span>pero sin horario</span></h2>
          <ul className="landing-puntos">
            {PUNTOS_CHAT.map(([icono, titulo, texto]) => (
              <li key={titulo}>
                <span className="landing-funcion-icono"><Icon name={icono} /></span>
                <span><strong>{titulo}</strong>{texto}</span>
              </li>
            ))}
          </ul>
        </div>
        <Telefono />
      </section>

      <section className="landing-seccion landing-revela" id="funciones">
        <span className="landing-etiqueta">Qué hace</span>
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

      <section className="landing-seccion landing-ia landing-revela" id="ia">
        <ChatIA />
        <div className="landing-ia-texto">
          <span className="landing-etiqueta">Nuevo</span>
          <h2>Preguntale a tu IA <span>por tu negocio</span></h2>
          <p>
            Conectá Ryu Hub a la IA que ya usás y preguntale por tus ventas, tus chats, tus pedidos
            y tus reclamos, con los datos reales. Entra con tu usuario: ve solo lo que vos ves y
            te pregunta antes de cambiar algo.
          </p>
          <ul className="landing-ias">{IAS.map(n => <li key={n}><span aria-hidden="true">{n[0]}</span>{n}</li>)}</ul>
        </div>
      </section>

      <section className="landing-seccion landing-revela" id="como">
        <span className="landing-etiqueta">Cómo empezar</span>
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

      <section className="landing-seccion landing-preguntas landing-revela" id="preguntas">
        <span className="landing-etiqueta">Preguntas</span>
        <h2>Lo que nos <span>suelen preguntar</span></h2>
        <div className="landing-faq">
          {PREGUNTAS.map(([pregunta, respuesta]) => (
            <details key={pregunta}>
              <summary>{pregunta}<Icon name="plus" /></summary>
              <p>
                {respuesta}
                {pregunta.includes('seguros') && <> <Link to="/privacidad">Ver la política</Link>.</>}
              </p>
            </details>
          ))}
        </div>
      </section>

      <section className="landing-cierre landing-revela">
        <h2>Planes a la medida <span>de tu negocio</span></h2>
        <p>Pocos clientes, trato directo y un asistente que trabaja por vos. Elegí tu plan y empezamos.</p>
        <div className="landing-acciones" onPointerEnter={() => pulso(0.6)}>
          <Comprar grande />
          {linkContacto
            ? <Link to="/login" className="landing-secundario"><Icon name="user" /> Ya tengo cuenta</Link>
            : null}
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
