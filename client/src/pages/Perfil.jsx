import Icon from '../components/Icon.jsx';
import { PageHead, useTitulo } from '../components/ui.jsx';
import SubirImagen from '../components/SubirImagen.jsx';
import { useAuth } from '../lib/auth.jsx';
import { iniciales } from '../lib/format.js';
import { urlFoto } from '../lib/imagen.js';

// Perfil del usuario logueado (admin o del negocio). Por ahora, su foto: se ve
// arriba a la derecha, en la barra. Acá se irán sumando más datos de la cuenta.
export default function Perfil() {
  useTitulo('Mi Perfil');
  const { usuario, actualizarUsuario } = useAuth();
  const esAdmin = usuario.rol === 'admin';

  return (
    <>
      <PageHead icono="user" titulo="Mi Perfil" sub="Tus datos de acceso al portal. Lo que cambies acá es solo tuyo, no del negocio." />

      <div className="ajustes-grilla">
        <section className="card ajuste-card">
          <header className="ajuste-cabeza">
            <span className="ajuste-icono"><Icon name="camera" /></span>
            <div>
              <h3>Tu foto</h3>
              <p>Se ve arriba a la derecha, en tu cuenta.</p>
            </div>
          </header>
          <SubirImagen
            ruta="/perfil/foto"
            nombre="tu foto"
            redonda
            url={urlFoto(usuario.fotoVersion)}
            vacio={<span className="subir-imagen-iniciales">{iniciales(usuario.email)}</span>}
            alCambiar={r => actualizarUsuario({ fotoVersion: r.fotoVersion ?? null })}
          />
        </section>

        <aside className="card ajuste-card">
          <header className="ajuste-cabeza">
            <span className="ajuste-icono"><Icon name="key" /></span>
            <div>
              <h3>Tu cuenta</h3>
              <p>Con estos datos entrás al portal.</p>
            </div>
          </header>
          <dl className="ajuste-datos">
            <div><dt>Email</dt><dd>{usuario.email}</dd></div>
            <div><dt>Rol</dt><dd><span className={`usuario-rol ${esAdmin ? 'is-admin' : ''}`}>{esAdmin ? 'Administrador' : 'Usuario del negocio'}</span></dd></div>
            {!esAdmin && usuario.razonSocial && <div><dt>Negocio</dt><dd>{usuario.razonSocial}</dd></div>}
          </dl>
        </aside>
      </div>
    </>
  );
}
