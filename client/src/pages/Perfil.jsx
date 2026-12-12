import { useState } from 'react';
import Icon from '../components/Icon.jsx';
import Form from '../components/Form.jsx';
import { PageHead, useTitulo } from '../components/ui.jsx';
import SubirImagen from '../components/SubirImagen.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { iniciales } from '../lib/format.js';
import { urlFoto } from '../lib/imagen.js';

// Perfil del usuario logueado (admin o del negocio): su foto (arriba a la derecha,
// en la barra, y en la lista de Usuarios del negocio) y su nombre visible.
export default function Perfil() {
  useTitulo('Mi Perfil');
  const { usuario, actualizarUsuario } = useAuth();
  const avisar = useAvisar();
  const esAdmin = usuario.rol === 'admin';
  const [nombre, setNombre] = useState(usuario.nombre || '');
  const [guardando, setGuardando] = useState(false);

  const guardarNombre = async () => {
    if (guardando) return;
    setGuardando(true);
    try {
      const r = await api('/perfil/nombre', { method: 'PUT', body: { nombre } });
      avisar(r);
      actualizarUsuario({ nombre: r.nombre });
    } catch (err) { avisar(err); }
    setGuardando(false);
  };

  return (
    <>
      <PageHead icono="user" titulo="Mi Perfil" sub="Tus datos de acceso al portal. Lo que cambies acá es solo tuyo, no del negocio." />

      <div className="ajustes-grilla">
        <section className="card ajuste-card">
          <header className="ajuste-cabeza">
            <span className="ajuste-icono"><Icon name="camera" /></span>
            <div>
              <h3>Tu foto</h3>
              <p>Se ve arriba a la derecha y en la lista de usuarios de tu negocio.</p>
            </div>
          </header>
          <SubirImagen
            ruta="/perfil/foto"
            nombre="tu foto"
            redonda
            url={urlFoto(usuario.fotoVersion)}
            vacio={<span className="subir-imagen-iniciales">{iniciales(usuario.nombre || usuario.email)}</span>}
            alCambiar={r => actualizarUsuario({ fotoVersion: r.fotoVersion ?? null })}
          />
          <Form onSubmit={guardarNombre} className="perfil-nombre">
            <label>
              Tu nombre
              <div className="perfil-nombre-fila">
                <input required maxLength={100} value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Cómo te ve tu equipo" />
                <button type="submit" className="btn btn-primary" disabled={guardando || !nombre.trim() || nombre.trim() === (usuario.nombre || '')}>
                  {guardando ? <><span className="spinner spinner-sm" /> Guardando…</> : 'Guardar'}
                </button>
              </div>
            </label>
          </Form>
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
            {usuario.usuario && <div><dt>Usuario</dt><dd><code>{usuario.usuario}</code></dd></div>}
            <div><dt>Email</dt><dd>{usuario.email}</dd></div>
            <div><dt>Rol</dt><dd><span className={`usuario-rol ${esAdmin ? 'is-admin' : ''}`}>{esAdmin ? 'Administrador' : 'Usuario del negocio'}</span></dd></div>
            {!esAdmin && usuario.razonSocial && <div><dt>Negocio</dt><dd>{usuario.razonSocial}</dd></div>}
          </dl>
        </aside>
      </div>
    </>
  );
}
