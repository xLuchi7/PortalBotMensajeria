import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { Marca } from './Landing.jsx';
import { emailSoporte } from '../lib/contacto.js';

// Soporte público (/soporte): la URL de soporte que piden Shopify y Tiendanube para
// publicar la app. Las respuestas tienen que coincidir con lo que hace el sistema.

const PREGUNTAS = [
  {
    p: '¿Cómo conecto mi tienda?',
    r: (
      <>
        Instalá Ryu Hub desde la tienda de aplicaciones de Tiendanube o Shopify, o entrá a Ryu Hub y andá
        a <strong>Integraciones</strong>, a la tarjeta de tu tienda. Te va a pedir que inicies sesión en
        Ryu Hub y que aceptes los permisos. Al volver, tu catálogo empieza a sincronizarse solo.
      </>
    ),
  },
  {
    p: '¿Necesito una cuenta de Ryu Hub?',
    r: <>Sí. Ryu Hub funciona con un plan contratado: si todavía no tenés cuenta, escribinos y te ayudamos a empezar.</>,
  },
  {
    p: '¿Qué hace Ryu Hub con mis productos?',
    r: (
      <>
        Los trae a <strong>Artículos</strong> para que el asistente de WhatsApp los ofrezca con su precio,
        stock y fotos al día. Con Tiendanube también podés editar nombre, precio, stock y fotos desde Ryu
        Hub: los cambios se guardan en tu tienda.
      </>
    ),
  },
  {
    p: 'Mi catálogo no se ve igual que en mi tienda',
    r: (
      <>
        En <strong>Artículos</strong> tocá <strong>Sincronizar</strong>: en unos minutos se actualiza todo.
        Si sigue igual, escribinos con el nombre de tu tienda y el producto que no coincide.
      </>
    ),
  },
  {
    p: '¿Cómo desconecto mi tienda?',
    r: (
      <>
        Desde <strong>Integraciones</strong> en Ryu Hub, o desinstalando la aplicación desde el panel de tu
        tienda. El asistente deja de ofrecer esos productos y la tienda queda desconectada.
      </>
    ),
  },
  {
    p: '¿Qué datos usan y cómo pido que los borren?',
    r: (
      <>
        Lo explicamos en la <Link to="/privacidad">política de privacidad</Link>. Para pedir acceso o
        borrado de tus datos, escribinos al mail de soporte.
      </>
    ),
  },
];

export default function Soporte() {
  useEffect(() => { document.title = 'Soporte | Ryu Hub'; }, []);
  useEffect(() => {
    const raiz = document.documentElement;
    const previo = raiz.style.colorScheme;
    raiz.style.colorScheme = 'dark';
    window.scrollTo(0, 0);
    return () => { raiz.style.colorScheme = previo; };
  }, []);

  return (
    <div className="landing">
      <header className="landing-barra">
        <Link to="/" className="legal-inicio" aria-label="Ir al inicio de Ryu Hub"><Marca /></Link>
        <nav className="landing-nav">
          <Link to="/login" className="landing-ingresar">Ingresar</Link>
        </nav>
      </header>

      <article className="legal">
        <h1>Soporte</h1>
        <p className="legal-fecha">¿Algo no anda o tenés una duda? Estamos para ayudarte.</p>

        <section className="soporte-contacto" aria-labelledby="soporte-escribinos">
          <span className="soporte-contacto-icono"><Icon name="mail" /></span>
          <div>
            <h2 id="soporte-escribinos">Escribinos</h2>
            <p>Contanos qué pasó y el nombre de tu negocio o tienda. Te respondemos por mail.</p>
            <a className="soporte-mail" href={`mailto:${emailSoporte}`}>{emailSoporte}</a>
          </div>
        </section>

        <h2>Preguntas frecuentes</h2>
        <div className="soporte-faq">
          {PREGUNTAS.map(({ p, r }) => (
            <details key={p}>
              <summary>{p}<Icon name="chevronDown" /></summary>
              <p>{r}</p>
            </details>
          ))}
        </div>
      </article>

      <footer className="landing-pie">
        <Marca />
        <span className="landing-pie-links">
          <Link to="/privacidad">Política de privacidad</Link>
          <span>© {new Date().getFullYear()} Ryu Hub</span>
        </span>
      </footer>
    </div>
  );
}
