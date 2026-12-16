import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Marca } from './Landing.jsx';
import { emailContacto, linkWhatsApp } from '../lib/contacto.js';

// Política de privacidad pública (/privacidad), la que piden Shopify y Tiendanube para
// publicar la app. Tiene que coincidir con lo que hace el sistema: si se suma un
// proveedor o un dato nuevo, actualizar el texto y ACTUALIZADA.
// Los webhooks de privacidad están en shopifyWebhookService y tiendanubeService.

const ACTUALIZADA = '14 de diciembre de 2026';

function Contacto() {
  if (!emailContacto && !linkWhatsApp) return <>por los canales de contacto de Ryu Hub</>;
  return (
    <>
      {emailContacto && <>a <a href={`mailto:${emailContacto}`}>{emailContacto}</a></>}
      {emailContacto && linkWhatsApp && ' o '}
      {linkWhatsApp && <>por <a href={linkWhatsApp} target="_blank" rel="noopener noreferrer">WhatsApp</a></>}
    </>
  );
}

export default function Privacidad() {
  useEffect(() => { document.title = 'Política de privacidad | Ryu Hub'; }, []);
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
        <h1>Política de privacidad</h1>
        <p className="legal-fecha">Última actualización: {ACTUALIZADA}</p>

        <p>
          Ryu Hub es un asistente de ventas por WhatsApp con inteligencia artificial y un panel web para
          administrarlo. Esta política explica qué datos tratamos, para qué, con quién los compartimos y
          qué derechos tenés. Aplica al sitio, al panel y a nuestras integraciones con Shopify,
          Tiendanube y Mercado Libre.
        </p>

        <h2>1. Quiénes somos y qué rol tenemos</h2>
        <p>
          Respecto de los datos de los negocios que contratan Ryu Hub y de sus usuarios del panel, somos
          <strong> responsables</strong> del tratamiento. Respecto de los datos de los clientes de esos
          negocios (las personas que les escriben por WhatsApp o les compran en sus tiendas), actuamos
          como <strong>encargados</strong>: los tratamos por cuenta y según las instrucciones del negocio,
          que es el responsable frente a sus clientes.
        </p>

        <h2>2. Qué datos tratamos</h2>
        <ul>
          <li><strong>Cuenta del panel:</strong> nombre, email, contraseña (guardada solo como hash, nunca en texto), permisos y un registro de la actividad en el panel.</li>
          <li><strong>Datos del negocio:</strong> catálogo, precios, stock, configuración del asistente, plantillas y campañas.</li>
          <li><strong>Conversaciones de WhatsApp:</strong> número de teléfono y nombre de perfil de quien escribe, los mensajes y archivos que se intercambian, y los pedidos, consultas o reclamos que surgen de esas conversaciones.</li>
          <li><strong>Tiendas conectadas:</strong> productos, variantes, precios y stock; y de los pedidos, número, estado, importe, artículos y los datos de contacto del comprador (nombre, teléfono y email). No accedemos a datos de tarjetas ni de medios de pago.</li>
          <li><strong>Mercado Libre:</strong> publicaciones, ventas y las preguntas de compradores que el negocio responde desde el panel.</li>
          <li><strong>Datos técnicos:</strong> una cookie de sesión necesaria para mantenerte conectado. No usamos cookies de publicidad ni de seguimiento de terceros.</li>
        </ul>

        <h2>3. Para qué los usamos</h2>
        <ul>
          <li>Responder automáticamente a los clientes del negocio, tomar pedidos y generar links de pago y seguimiento.</li>
          <li>Mantener sincronizados el catálogo, el stock y los pedidos entre las tiendas conectadas y el asistente.</li>
          <li>Mostrarle al negocio sus chats, pedidos, ventas y reportes, y avisarle cuando un cliente pide hablar con una persona.</li>
          <li>Enviar los mensajes y mails que el negocio configura (por ejemplo, recordatorios de carritos abandonados).</li>
          <li>Dar soporte, mantener la seguridad del servicio y cumplir obligaciones legales.</li>
        </ul>
        <p>No vendemos datos personales ni los usamos para publicidad propia o de terceros.</p>

        <h2>4. Integraciones con Shopify y Tiendanube</h2>
        <p>
          Cuando un negocio conecta su tienda, Ryu Hub accede solo a los permisos que la tienda autoriza
          (productos, inventario, pedidos y clientes, en modo lectura; en Shopify, además, crear pedidos
          que se toman por WhatsApp). Los tokens de acceso se guardan cifrados. Atendemos los pedidos de
          privacidad que envían las plataformas:
        </p>
        <ul>
          <li><strong>Pedido de datos de un cliente</strong> (<code>customers/data_request</code>): lo registramos y le entregamos al negocio los datos que tengamos de esa persona.</li>
          <li><strong>Borrado de un cliente</strong> (<code>customers/redact</code>): eliminamos su nombre, teléfono y email de los pedidos sincronizados.</li>
          <li><strong>Borrado de la tienda</strong> (<code>store/redact</code> / <code>shop/redact</code>): eliminamos la conexión y sus tokens, y los datos personales de los compradores de esa tienda.</li>
        </ul>
        <p>Si el negocio desinstala la app, dejamos de recibir y de pedir datos a la tienda.</p>

        <h2>5. Con quién compartimos los datos</h2>
        <p>Usamos proveedores que tratan datos por cuenta nuestra, solo para prestar el servicio:</p>
        <ul>
          <li><strong>Meta</strong> (WhatsApp Business Platform y, si el negocio lo conecta, Meta Ads): envío y recepción de mensajes.</li>
          <li><strong>Anthropic</strong> (Claude): el modelo de inteligencia artificial que redacta las respuestas. Recibe el contenido de las conversaciones necesario para responder.</li>
          <li><strong>Microsoft Azure</strong>: base de datos y almacenamiento de archivos.</li>
          <li><strong>Railway</strong>: servidores donde corre el sistema.</li>
          <li><strong>Google</strong> (Gmail): envío de mails.</li>
          <li><strong>Mercado Pago</strong>: cobros de los negocios y recargas de saldo.</li>
          <li><strong>Shopify, Tiendanube y Mercado Libre</strong>: solo cuando el negocio conecta su cuenta.</li>
        </ul>
        <p>
          Algunos de estos proveedores procesan datos fuera de Argentina. Elegimos proveedores con
          medidas de seguridad y compromisos de confidencialidad adecuados. También podemos compartir
          datos si una autoridad competente lo exige por ley.
        </p>

        <h2>6. Cuánto tiempo los guardamos</h2>
        <p>
          Guardamos los datos mientras el negocio tenga su cuenta activa y lo necesite para el servicio.
          Cuando un negocio se da de baja o nos pide borrar su información, eliminamos o anonimizamos sus
          datos y los de sus clientes, salvo lo que debamos conservar por obligación legal.
        </p>

        <h2>7. Seguridad</h2>
        <p>
          Todo el tráfico viaja cifrado (HTTPS). Las contraseñas se guardan con hash, los tokens de las
          integraciones se guardan cifrados y el acceso al panel está separado por negocio y por permisos
          de cada usuario.
        </p>

        <h2>8. Tus derechos</h2>
        <p>
          Podés pedir acceso, rectificación, actualización o supresión de tus datos, y oponerte a su
          tratamiento, escribiéndonos <Contacto />. Si sos cliente de un negocio que usa Ryu Hub, también
          podés dirigirte a ese negocio, que es el responsable de tus datos; nosotros lo asistimos para
          responderte.
        </p>
        <p>
          En Argentina, la Agencia de Acceso a la Información Pública, en su carácter de órgano de control
          de la Ley 25.326, tiene la atribución de atender las denuncias y reclamos que se interpongan con
          relación al incumplimiento de las normas sobre protección de datos personales. Si estás en otro
          país (por ejemplo, Brasil o la Unión Europea), tenés además los derechos que te da tu legislación
          (LGPD, GDPR).
        </p>

        <h2>9. Cambios</h2>
        <p>
          Si cambiamos esta política, publicamos la nueva versión acá con su fecha. Si el cambio es
          importante, se lo avisamos a los negocios por el panel o por mail.
        </p>

        <h2>10. Contacto</h2>
        <p>Por cualquier consulta sobre privacidad, escribinos <Contacto />.</p>
      </article>

      <footer className="landing-pie">
        <Marca />
        <span className="landing-pie-links">
          <Link to="/soporte">Soporte</Link>
          <span>© {new Date().getFullYear()} Ryu Hub</span>
        </span>
      </footer>
    </div>
  );
}
