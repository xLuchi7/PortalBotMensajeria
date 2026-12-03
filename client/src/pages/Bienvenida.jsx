import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { ErrorCarga, PageHead, useTitulo } from '../components/ui.jsx';
import { useCliente } from '../components/Layout.jsx';
import { useApi } from '../lib/api.js';
import { useClienteId } from '../lib/auth.jsx';
import { numero } from '../lib/format.js';

// Primeros pasos de un negocio nuevo: cada paso muestra si ya está hecho (dato
// real de GET /onboarding) y lleva a la pantalla donde se hace, en un click.
// Para sumar un paso: agregarlo en GET /clientes/:id/onboarding (api.js) y acá.
const PASOS = {
  whatsapp: {
    icono: 'message',
    titulo: 'Conectá tu WhatsApp',
    texto: 'Tu asistente responde desde tu número de WhatsApp Business. Se conecta con tu cuenta de Facebook, sin trámites.',
    hecho: p => `Conectado${p.detalle ? ` · ${numero(p.detalle)}` : ''}`,
    ir: '/integraciones#whatsapp',
    boton: 'Conectar WhatsApp',
  },
  negocio: {
    icono: 'sparkles',
    titulo: 'Contale al asistente sobre tu negocio',
    texto: 'Horarios, envíos, medios de pago y cómo querés que hable. Con eso responde como vos.',
    hecho: () => 'Listo',
    ir: '/configuracion-ia',
    boton: 'Completar',
  },
  tienda: {
    icono: 'shoppingBag',
    titulo: 'Conectá tu tienda online',
    texto: 'Con Shopify el asistente conoce tu catálogo y stock, manda links de compra y recupera carritos abandonados.',
    hecho: p => `Conectada${p.detalle ? ` · ${p.detalle}` : ''}`,
    error: 'La conexión tiene un problema: volvé a conectarla.',
    ir: '/integraciones',
    boton: 'Conectar tienda',
    opcional: true,
  },
  articulos: {
    icono: 'package',
    titulo: 'Cargá tus productos',
    texto: 'Si no tenés tienda online, subí tu lista de productos y precios (a mano o con un Excel).',
    hecho: p => `${p.detalle} ${p.detalle === 1 ? 'producto' : 'productos'}`,
    ir: '/articulos',
    boton: 'Cargar productos',
  },
  alertas: {
    icono: 'phone',
    titulo: 'Elegí dónde te avisamos',
    texto: 'Un WhatsApp personal donde te avisamos cuando un cliente pide hablar con una persona.',
    hecho: () => 'Listo',
    ir: '/configuracion-ia',
    boton: 'Elegir número',
  },
};

export default function Bienvenida() {
  useTitulo('Primeros pasos');
  const clienteId = useClienteId();
  const { cliente } = useCliente();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/onboarding`);

  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} />;

  const pasos = data?.pasos || [];
  const completos = data?.completos ?? 0;
  const total = data?.total || Object.keys(PASOS).length;
  const pct = Math.round((completos / total) * 100);
  const siguiente = pasos.find(p => !p.hecho && !PASOS[p.clave]?.opcional) || pasos.find(p => !p.hecho);

  return (
    <div className="bienvenida">
      <PageHead icono="sparkles"
        titulo={`¡Hola${cliente?.razonSocial ? `, ${cliente.razonSocial}` : ''}!`}
        sub="Dejá tu asistente andando en unos minutos. Cada paso se hace con un click y lo podés cambiar cuando quieras."
      />

      <div className="card bienvenida-progreso">
        <div className="bienvenida-progreso-texto">
          <strong>{completos === total ? '¡Todo listo!' : `${completos} de ${total} pasos`}</strong>
          <span>{completos === total ? 'Tu asistente ya tiene todo lo que necesita.' : 'Seguí por el que está marcado.'}</span>
        </div>
        <div className="bienvenida-barra" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <i style={{ width: `${pct}%` }} />
        </div>
      </div>

      <ol className="bienvenida-pasos">
        {!data && [0, 1, 2].map(i => <li key={i} className="card bienvenida-paso"><span className="skeleton" style={{ width: '60%' }} /></li>)}
        {pasos.map((p, i) => {
          const def = PASOS[p.clave];
          if (!def) return null;
          const actual = siguiente?.clave === p.clave;
          return (
            <li key={p.clave} className={`card bienvenida-paso ${p.hecho ? 'is-hecho' : ''} ${actual ? 'is-actual' : ''} ${p.error ? 'is-error' : ''}`}>
              <span className="bienvenida-paso-icono">{p.hecho ? <Icon name="check" /> : <Icon name={def.icono} />}</span>
              <div className="bienvenida-paso-texto">
                <small>Paso {i + 1}{def.opcional ? ' · opcional' : ''}</small>
                <strong>{def.titulo}</strong>
                <span>{p.hecho ? def.hecho(p) : p.error ? def.error : def.texto}</span>
              </div>
              <Link to={def.ir} className={`btn ${p.hecho ? 'btn-outline' : actual ? 'btn-primary' : 'btn-outline'} btn-sm`}>
                {p.hecho ? 'Ver' : def.boton} <Icon name="arrowRight" />
              </Link>
            </li>
          );
        })}
      </ol>

      <p className="bienvenida-pie"><Link to="/dashboard">Ir al Dashboard</Link> · Esta guía queda en el Dashboard hasta que completes los pasos.</p>
    </div>
  );
}

// Tarjeta para el Dashboard mientras falten pasos.
export function TarjetaPrimerosPasos({ clienteId }) {
  const { data } = useApi(`/clientes/${clienteId}/onboarding`);
  if (!data || data.completos >= data.total) return null;
  return (
    <Link to="/bienvenida" className="card tarjeta-pasos">
      <span className="tarjeta-pasos-icono"><Icon name="sparkles" /></span>
      <span className="tarjeta-pasos-texto">
        <strong>Terminá de configurar tu asistente</strong>
        <span>{data.completos} de {data.total} pasos listos</span>
      </span>
      <span className="bienvenida-barra tarjeta-pasos-barra"><i style={{ width: `${Math.round((data.completos / data.total) * 100)}%` }} /></span>
      <Icon name="arrowRight" />
    </Link>
  );
}
