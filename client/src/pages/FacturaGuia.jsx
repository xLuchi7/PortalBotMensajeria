import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { CargaRyu, ErrorCarga, useTitulo } from '../components/ui.jsx';
import { useApi } from '../lib/api.js';
import { useClienteId } from '../lib/auth.jsx';

// Guía para que un negocio empiece a facturar con el certificado de Ryu Hub:
// delegar "Facturación Electrónica" en ARCA, crear el punto de venta y configurar
// el portal. Se imprime o se guarda en PDF como las facturas (usa .factura-hoja,
// así al imprimir solo sale la hoja).

const formatoCuit = c => (String(c || '').length === 11 ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : c || '');

export default function FacturaGuia() {
  useTitulo('Guía para facturar con ARCA');
  const clienteId = useClienteId();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/facturas/config`);
  const ryu = data?.config?.ryu;

  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} />;
  if (!data) return <CargaRyu grande texto="Armando la guía…" />;
  const nombre = ryu?.razonSocial || 'Ryu Hub';
  const cuit = ryu?.cuit ? formatoCuit(ryu.cuit) : '(pedinos el CUIT de Ryu Hub)';

  return (
    <div className="factura-imprimir">
      <div className="factura-imprimir-acciones no-imprimir">
        <Link to="/facturas?ver=config" className="btn btn-outline"><Icon name="arrowLeft" /> Volver</Link>
        <button type="button" className="btn btn-primary" onClick={() => window.print()}><Icon name="printer" /> Imprimir o guardar PDF</button>
      </div>

      <article className="factura-hoja guia-arca">
        <header className="guia-arca-cabeza">
          <h1>Cómo empezar a facturar con {nombre}</h1>
          <p>Factura electrónica de ARCA para tus ventas, sin certificados ni programas. Son 3 pasos y se hacen una sola vez (unos 10 minutos).</p>
        </header>

        <section>
          <h2>Antes de empezar</h2>
          <ul>
            <li>Tu <strong>CUIT</strong> y tu <strong>clave fiscal nivel 3</strong> (o la de quien administre la empresa).</li>
            <li>Estar inscripto en <strong>Monotributo</strong> o como <strong>Responsable Inscripto</strong> / Exento.</li>
            <li>El CUIT de {nombre}, que vas a autorizar: <strong className="guia-arca-dato">{cuit}</strong></li>
          </ul>
        </section>

        <section>
          <h2><span className="guia-arca-num">1</span> Autorizá a {nombre} a facturar por vos</h2>
          <p>Le das permiso a {nombre} para pedir el CAE de tus comprobantes. Solo sirve para emitir facturas electrónicas: no ve ni toca nada más de tu cuenta, y lo podés quitar cuando quieras.</p>
          <ol>
            <li>Entrá a <strong>arca.gob.ar</strong> › <em>Iniciar sesión</em> con tu CUIT y clave fiscal.</li>
            <li>En el buscador de servicios escribí <strong>Administrador de Relaciones de Clave Fiscal</strong> y abrilo.</li>
            <li>Si representás a una empresa, elegí la empresa (la que va a facturar).</li>
            <li>Tocá <strong>Nueva relación</strong>.</li>
            <li>En <em>Servicio</em> tocá <strong>Buscar</strong> › <strong>ARCA</strong> › <strong>WebServices</strong> › <strong>Facturación Electrónica</strong>.</li>
            <li>En <em>Representante</em> tocá <strong>Buscar</strong>, escribí el CUIT <strong className="guia-arca-dato">{cuit}</strong> y confirmá que aparece <strong>{nombre}</strong>.</li>
            <li>Tocá <strong>Confirmar</strong>. Listo: no hace falta imprimir el formulario que te ofrece.</li>
          </ol>
        </section>

        <section>
          <h2><span className="guia-arca-num">2</span> Creá un punto de venta para facturar desde {nombre}</h2>
          <p>Las facturas que emite un sistema van en un punto de venta propio, distinto del que uses en el facturador de ARCA o en una controladora fiscal.</p>
          <ol>
            <li>En ARCA buscá <strong>Administración de puntos de venta y domicilios</strong> y abrilo.</li>
            <li>Elegí tu nombre o el de la empresa › <strong>A/B/M de Puntos de venta</strong> › <strong>Agregar</strong>.</li>
            <li>Número: uno que no estés usando (por ejemplo, el siguiente al último que tengas).</li>
            <li>Sistema:
              <ul>
                <li>Monotributo: <strong>Factura Electrónica - Monotributo - Web Services</strong>.</li>
                <li>Responsable Inscripto o Exento: <strong>RECE para aplicativo y web services</strong>.</li>
              </ul>
            </li>
            <li>Elegí el domicilio, tocá <strong>Aceptar</strong> y anotá el número del punto de venta.</li>
          </ol>
        </section>

        <section>
          <h2><span className="guia-arca-num">3</span> Configurá el portal</h2>
          <ol>
            <li>En el portal entrá a <strong>Facturas</strong> › <strong>Configuración ARCA</strong>.</li>
            <li>Cargá tu <strong>CUIT</strong>, el <strong>punto de venta</strong> del paso 2, tu <strong>condición frente al IVA</strong> y <strong>qué vendés</strong> (si sos Responsable Inscripto, también la alícuota de IVA). Tocá <strong>Guardar datos</strong>.</li>
            <li>Tocá <strong>Pasar a Producción</strong> (las facturas tienen validez fiscal).</li>
            <li>Tocá <strong>Probar la conexión</strong>. Tiene que decir <em>«ARCA autoriza a {nombre} a facturar por tu CUIT»</em>.</li>
            <li>Prendé el interruptor de <strong>Facturación</strong>. Desde <em>Por facturar</em> emitís de a una o todas juntas; cada factura sale con su CAE y su QR para imprimir o mandar.</li>
          </ol>
        </section>

        <section>
          <h2>Si algo no anda</h2>
          <dl className="guia-arca-problemas">
            <dt>«Tu CUIT todavía no le delegó a {nombre}…»</dt>
            <dd>Falta el paso 1, o se hizo con otro CUIT (por ejemplo, el personal en vez del de la empresa). Revisalo en el Administrador de Relaciones: tiene que figurar «Facturación Electrónica» con {nombre} como representante. A veces ARCA tarda unos minutos.</dd>
            <dt>Error de punto de venta (no existe o no está habilitado)</dt>
            <dd>El número cargado no es el del paso 2, o el punto de venta no es de tipo Web Services. Creá uno nuevo con el sistema correcto.</dd>
            <dt>«Para hacerle Factura A hay que cargar el CUIT del comprador»</dt>
            <dd>Si sos Responsable Inscripto y le vendés a otro inscripto o monotributista, cargá su CUIT al facturar.</dd>
            <dt>¿Y si quiero dejar de usar {nombre}?</dt>
            <dd>En el Administrador de Relaciones elegí la relación «Facturación Electrónica» con {nombre} y tocá <em>Revocar</em>. Las facturas ya emitidas siguen siendo válidas.</dd>
          </dl>
        </section>

        <footer className="guia-arca-pie">Powered by {nombre} · Las facturas se emiten a tu nombre y con tu CUIT; {nombre} solo hace el pedido a ARCA.</footer>
      </article>
    </div>
  );
}
