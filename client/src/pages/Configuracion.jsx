import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { PageHead, useTitulo } from '../components/ui.jsx';
import SubirImagen from '../components/SubirImagen.jsx';
import { useCliente } from '../components/Layout.jsx';
import { useClienteId } from '../lib/auth.jsx';
import { iniciales } from '../lib/format.js';
import { urlLogo } from '../lib/imagen.js';

// Configuración del negocio (lo que no es del asistente: eso va en Configuración IA).
// Por ahora, el logo: se ve en el menú, arriba a la izquierda.
export default function Configuracion() {
  useTitulo('Configuración');
  const clienteId = useClienteId();
  const { cliente, setCliente } = useCliente();
  const nombre = cliente?.razonSocial;
  const logo = urlLogo(clienteId, cliente?.logoVersion);

  return (
    <>
      <PageHead icono="settings" titulo="Configuración" sub={<>Los datos de tu negocio en el portal. Lo que responde el asistente se configura en <Link to="/configuracion-ia">Configuración IA</Link>.</>} />

      <div className="ajustes-grilla">
        <section className="card ajuste-card">
          <header className="ajuste-cabeza">
            <span className="ajuste-icono"><Icon name="store" /></span>
            <div>
              <h3>Logo del negocio</h3>
              <p>Lo ve todo tu equipo en el menú, arriba a la izquierda.</p>
            </div>
          </header>
          <SubirImagen
            ruta={`/clientes/${clienteId}/logo`}
            nombre="el logo"
            url={logo}
            vacio={<span className="subir-imagen-iniciales">{nombre ? iniciales(nombre) : '…'}</span>}
            alCambiar={r => setCliente(c => (c ? { ...c, logoVersion: r.logoVersion ?? null } : c))}
          />
        </section>

        <aside className="card ajuste-card ajuste-muestra">
          <header className="ajuste-cabeza">
            <span className="ajuste-icono"><Icon name="eye" /></span>
            <div>
              <h3>Así se ve en el menú</h3>
              <p>Mejor si es cuadrado y con fondo transparente.</p>
            </div>
          </header>
          <div className="ajuste-muestra-menu">
            <span className={`sidebar-negocio-avatar ${logo ? 'con-logo' : ''}`}>
              {logo ? <img src={logo} alt="" /> : nombre ? iniciales(nombre) : '…'}
            </span>
            <span className="sidebar-negocio-texto">
              <strong>{nombre || 'Tu negocio'}</strong>
              <small>Ver Mi Negocio</small>
            </span>
          </div>
        </aside>
      </div>
    </>
  );
}
