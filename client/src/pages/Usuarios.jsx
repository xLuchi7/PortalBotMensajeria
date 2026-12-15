import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { CargaFlotante, Empty, ErrorCarga, PageHead, Pagination, TarjetaKpi, paginaDe, useTitulo } from '../components/ui.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { api, useApi } from '../lib/api.js';
import { iniciales } from '../lib/format.js';
import { useAuth } from '../lib/auth.jsx';

const mil = n => Number(n || 0).toLocaleString('es-AR');

// Quién entra al portal (solo admin), como fichas (las mismas de Clientes):
// primero los administradores y después cada negocio por nombre.
export default function Usuarios() {
  useTitulo('Usuarios');
  const [params] = useSearchParams();
  const { data, error, cambiando, reload } = useApi(`/usuarios?page=${paginaDe(params)}`);
  const { usuario: yo } = useAuth();
  const confirmar = useConfirm();
  const avisar = useAvisar();
  const navigate = useNavigate();

  const borrar = async (u) => {
    const ok = await confirmar({ titulo: '¿Borrar usuario?', mensaje: `¿Borrar el usuario «${u.email}»? No se puede deshacer.`, boton: 'Borrar' });
    if (!ok) return;
    try { avisar(await api(`/usuarios/${u.id}`, { method: 'DELETE' })); reload(); } catch (err) { avisar(err); }
  };

  const rows = ordenar(data?.rows ?? []);
  // Las cuentas por tipo salen de la página: si hay más de una, se aclara.
  const varias = data?.totalPages > 1;
  const admins = rows.filter(u => u.rol === 'admin').length;
  const sinActivar = rows.filter(u => u.activo && u.pendiente).length;
  const negocios = new Set(rows.filter(u => u.rol !== 'admin').map(u => u.clienteId ?? u.razonSocial)).size;

  return (
    <>
      <PageHead icono="users" titulo="Usuarios" sub={<>Quién puede entrar al portal. Un usuario del <strong>negocio</strong> solo ve el suyo; un <strong>administrador</strong> ve todos.</>}>
        <Link to="/admin/usuarios/nuevo" className="btn btn-primary"><Icon name="userPlus" /> Nuevo usuario</Link>
      </PageHead>

      <div className="adm-resumen adm-resumen-4">
        <TarjetaKpi icono="users" valor={data && mil(data.total)} texto={data?.total === 1 ? 'usuario' : 'usuarios'} detalle="Con acceso al portal" />
        <TarjetaKpi icono="key" tono="plata" valor={data && mil(admins)} texto={admins === 1 ? 'administrador' : 'administradores'}
                    detalle={varias ? 'En esta página' : 'Ven todos los negocios'} cero={!admins} />
        <TarjetaKpi icono="store" tono="jade" valor={data && mil(negocios)} texto={negocios === 1 ? 'negocio con equipo' : 'negocios con equipo'}
                    detalle={varias ? 'En esta página' : 'Tienen al menos un usuario'} cero={!negocios} />
        <TarjetaKpi icono="mail" tono={sinActivar ? 'oro' : 'apagado'} valor={data && mil(sinActivar)} texto="sin activar"
                    detalle={sinActivar ? 'Todavía no usaron el link de la invitación' : 'Todos activaron su cuenta'} cero={!sinActivar} />
      </div>

      <section className="adm-zona" aria-label="Usuarios">
        <CargaFlotante enTarjeta visible={cambiando} titulo="Buscando los usuarios" />
        {error && !data ? <div className="card"><ErrorCarga error={error} onReintentar={reload} /></div>
          : !data ? <div className="cli-grilla" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map(i => <FichaCargando key={i} i={i} />)}</div>
          : !rows.length ? <div className="card"><Empty icono="users" titulo="Sin usuarios">No hay usuarios cargados.</Empty></div>
          : (
            <>
              <div className="cli-grilla">
                {rows.map(u => <Ficha key={u.id} u={u} esYo={u.id === yo.id} onBorrar={borrar} onEditar={() => navigate(`/admin/usuarios/${u.id}/editar`)} />)}
              </div>
              <Pagination page={data.page} totalPages={data.totalPages} total={data.total} pageSize={data.pageSize} unidad="usuarios" />
            </>
          )}
      </section>
    </>
  );
}

// Administradores primero; después por negocio y por email.
function ordenar(rows) {
  return [...rows].sort((a, b) => ((b.rol === 'admin') - (a.rol === 'admin'))
    || (a.razonSocial || '').localeCompare(b.razonSocial || '', 'es')
    || a.email.localeCompare(b.email, 'es'));
}

function Ficha({ u, esYo, onBorrar, onEditar }) {
  const admin = u.rol === 'admin';
  const estado = !u.activo ? 'off' : u.pendiente ? 'pendiente' : 'on';
  return (
    <article className={`cli-ficha usr-ficha ${estado === 'off' ? 'is-off' : ''} ${esYo ? 'is-elegido' : ''}`}>
      <header className="cli-cabeza">
        <span className={`cli-sello usr-sello ${admin ? 'is-admin' : ''}`} aria-hidden="true">{iniciales(u.email)}</span>
        <div className="cli-titulo">
          <h3><Link to={`/admin/usuarios/${u.id}/editar`} title="Editar usuario">{u.email}</Link></h3>
          <div className="cli-marcas">
            <span className={`adm-estado is-${estado}`}><i aria-hidden="true" />{estado === 'on' ? 'Activo' : estado === 'pendiente' ? 'Sin activar' : 'Inactivo'}</span>
            {esYo && <span className="cli-aca"><Icon name="user" /> Sos vos</span>}
          </div>
        </div>
        <div className="cli-acciones">
          {!esYo && <button type="button" className="icon-btn danger" title="Borrar" onClick={() => onBorrar(u)}><Icon name="trash" /></button>}
        </div>
      </header>

      <dl className="cli-datos">
        <div>
          <dt><Icon name={admin ? 'key' : 'store'} /> Rol</dt>
          <dd><span className={`usr-rol ${admin ? 'is-admin' : ''}`}>{admin ? 'Administrador' : 'Del negocio'}</span></dd>
        </div>
        <div>
          <dt><Icon name="briefcase" /> Negocio</dt>
          <dd>{admin ? <span className="cli-falta">Todos</span> : (u.razonSocial || <span className="cli-falta">Sin negocio</span>)}</dd>
        </div>
        <div>
          <dt><Icon name="lock" /> Cuenta</dt>
          <dd>{estado === 'on' ? 'Activada' : estado === 'pendiente' ? <span className="usr-espera">Esperando la invitación</span> : <span className="cli-falta">Desactivada</span>}</dd>
        </div>
      </dl>

      <footer className="cli-pie">
        <button type="button" className="btn cli-entrar" onClick={onEditar}>Editar usuario <Icon name="arrowRight" /></button>
      </footer>
    </article>
  );
}

function FichaCargando({ i }) {
  return (
    <div className="cli-ficha is-cargando">
      <div className="cli-cabeza">
        <span className="skeleton cli-sello usr-sello" />
        <div className="cli-titulo">
          <span className="skeleton" style={{ display: 'block', width: `${50 + ((i * 17) % 35)}%`, height: '1.05em' }} />
          <span className="skeleton" style={{ display: 'block', width: '4.5rem', height: '0.8em', marginTop: '0.5rem' }} />
        </div>
      </div>
      <div className="cli-datos">
        {[0, 1, 2].map(j => <span key={j} className="skeleton" style={{ display: 'block', width: `${55 + ((i + j * 13) % 35)}%`, height: '0.85em', margin: '0.45rem 0' }} />)}
      </div>
      <div className="cli-pie"><span className="skeleton" style={{ display: 'block', width: '100%', height: '2.4rem', borderRadius: 10 }} /></div>
    </div>
  );
}
