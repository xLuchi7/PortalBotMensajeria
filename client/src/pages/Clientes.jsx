import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Modal from '../components/Modal.jsx';
import LinkInvitacion from '../components/LinkInvitacion.jsx';
import { useAuth, useClienteId } from '../lib/auth.jsx';
import Icon from '../components/Icon.jsx';
import { CargaFlotante, Empty, ErrorCarga, PageHead, Pagination, TarjetaKpi, paginaDe, useTitulo } from '../components/ui.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { api, useApi } from '../lib/api.js';
import { iniciales, numero } from '../lib/format.js';

const mil = n => Number(n || 0).toLocaleString('es-AR');
// 20123456789 → 20-12345678-9 (CUIT argentino). Otros documentos (RUT, etc.) quedan como vienen.
const cuit = c => (/^\d{11}$/.test(String(c)) ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : c);

// Los negocios que usan Ryu (solo admin), como fichas: son pocos y cada uno se
// reconoce de un vistazo. El que está elegido en la sesión lleva el filo de oro.
export default function Clientes() {
  useTitulo('Clientes');
  const [params] = useSearchParams();
  const page = paginaDe(params);
  const { data, error, cambiando, reload } = useApi(`/clientes?page=${page}`);
  const confirmar = useConfirm();
  const avisar = useAvisar();
  const { elegirCliente } = useAuth();
  const clienteActivo = useClienteId();
  const navigate = useNavigate();
  const [invitacion, setInvitacion] = useState(null);

  // Entrar a un negocio: queda elegido en la sesión y se va a su Dashboard (/dashboard, sin id en la URL).
  const entrar = async (c, e) => {
    e?.preventDefault();
    try { await elegirCliente(c.id); navigate('/dashboard'); } catch (err) { avisar(err); }
  };

  // Manda (o vuelve a mandar) el mail para que el dueño active su cuenta o
  // cambie la contraseña. El link también se muestra para copiarlo.
  const invitar = async (c) => {
    try {
      const r = await api(`/clientes/${c.id}/invitacion`, { method: 'POST' });
      avisar(r);
      setInvitacion({ ...r, razonSocial: c.razonSocial });
    } catch (err) { avisar(err); }
  };

  const desactivar = async (c) => {
    const ok = await confirmar({
      titulo: '¿Desactivar cliente?',
      mensaje: `¿Desactivar a «${c.razonSocial}»? Deja de poder usar el bot y el portal, pero no se borra su historial.`,
      boton: 'Desactivar',
    });
    if (!ok) return;
    try { avisar(await api(`/clientes/${c.id}/desactivar`, { method: 'POST' })); reload(); } catch (err) { avisar(err); }
  };

  const activar = async (c) => {
    try { avisar(await api(`/clientes/${c.id}/activar`, { method: 'POST' })); reload(); } catch (err) { avisar(err); }
  };

  const total = data?.total ?? 0;
  const activos = data?.activos ?? 0;
  const inactivos = total - activos;

  return (
    <>
      <PageHead icono="store" titulo="Clientes" sub="Los negocios que usan el bot. Entrá a cualquiera para ver sus chats, pedidos y configuración.">
        <Link to="/admin/clientes/nuevo" className="btn btn-primary"><Icon name="plus" /> Nuevo cliente</Link>
      </PageHead>

      <div className="adm-resumen">
        <TarjetaKpi icono="store" valor={data && mil(total)} texto={total === 1 ? 'negocio' : 'negocios'}
                    detalle="Cargados en Ryu" />
        <TarjetaKpi icono="checkCircle" tono="jade" valor={data && mil(activos)} texto={activos === 1 ? 'activo' : 'activos'}
                    detalle={total ? `El ${Math.round((activos / total) * 100)}% usa el bot y el portal` : 'Todavía ninguno'}
                    barra={data && total ? activos / total : null} cero={!activos} />
        <TarjetaKpi icono="power" tono="apagado" valor={data && mil(inactivos)} texto={inactivos === 1 ? 'inactivo' : 'inactivos'}
                    detalle="Sin bot ni portal; conservan su historial" cero={!inactivos} />
      </div>

      <section className="adm-zona" aria-label="Negocios">
        <CargaFlotante enTarjeta visible={cambiando} titulo="Buscando los clientes" />
        {error && !data ? <div className="card"><ErrorCarga error={error} onReintentar={reload} /></div>
          : !data ? <div className="cli-grilla" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map(i => <FichaCargando key={i} i={i} />)}</div>
          : !data.rows.length ? (
            <div className="card">
              <Empty icono="store" titulo="Todavía no hay clientes">Cargá el primero con «Nuevo cliente»: le llega un mail al dueño para activar su cuenta.</Empty>
            </div>
          ) : (
            <>
              <div className="cli-grilla">
                {data.rows.map(c => (
                  <Ficha key={c.id} c={c} elegido={c.id === clienteActivo}
                         onEntrar={entrar} onInvitar={invitar} onDesactivar={desactivar} onActivar={activar} />
                ))}
              </div>
              <Pagination page={data.page} totalPages={data.totalPages} total={data.total} pageSize={data.pageSize} unidad="clientes" />
            </>
          )}
      </section>

      <Modal open={Boolean(invitacion)} onClose={() => setInvitacion(null)}>
        {invitacion && <LinkInvitacion invitacion={invitacion} onClose={() => setInvitacion(null)} />}
      </Modal>
    </>
  );
}

function Ficha({ c, elegido, onEntrar, onInvitar, onDesactivar, onActivar }) {
  return (
    <article className={`cli-ficha ${c.activo ? '' : 'is-off'} ${elegido ? 'is-elegido' : ''}`}>
      <header className="cli-cabeza">
        <span className="cli-sello" aria-hidden="true">{iniciales(c.razonSocial)}</span>
        <div className="cli-titulo">
          <h3>
            {c.activo
              ? <Link to="/dashboard" onClick={e => onEntrar(c, e)} title={`Entrar a ${c.razonSocial}`}>{c.razonSocial}</Link>
              : c.razonSocial}
          </h3>
          <div className="cli-marcas">
            <span className={`adm-estado ${c.activo ? 'is-on' : 'is-off'}`}><i aria-hidden="true" />{c.activo ? 'Activo' : 'Inactivo'}</span>
            {elegido && <span className="cli-aca"><Icon name="eye" /> Lo estás viendo</span>}
          </div>
        </div>
        <div className="cli-acciones">
          {c.activo && <button type="button" className="icon-btn" title="Mandar invitación al dueño" onClick={() => onInvitar(c)}><Icon name="mail" /></button>}
          <Link to={`/admin/clientes/${c.id}/editar`} className="icon-btn" title="Editar"><Icon name="edit" /></Link>
          {c.activo
            ? <button type="button" className="icon-btn danger" title="Desactivar" onClick={() => onDesactivar(c)}><Icon name="power" /></button>
            : <button type="button" className="icon-btn icon-btn-ok" title="Reactivar" onClick={() => onActivar(c)}><Icon name="power" /></button>}
        </div>
      </header>

      <dl className="cli-datos">
        <div>
          <dt><Icon name="phone" /> WhatsApp</dt>
          <dd>{c.telefono ? <span className="cli-num">{numero(c.telefono)}</span> : <span className="cli-falta">Sin conectar</span>}</dd>
        </div>
        <div>
          <dt><Icon name="mail" /> Email</dt>
          <dd>{c.email || <span className="cli-falta">Sin email</span>}</dd>
        </div>
        <div>
          <dt><Icon name="fileText" /> CUIT</dt>
          <dd className="cli-num">{cuit(c.cuit) || <span className="cli-falta">—</span>}</dd>
        </div>
      </dl>

      <footer className="cli-pie">
        {c.activo
          ? <button type="button" className="btn cli-entrar" onClick={() => onEntrar(c)}>{elegido ? 'Volver a su panel' : 'Entrar al negocio'} <Icon name="arrowRight" /></button>
          : <p>Desactivado: no usa el bot ni el portal. Reactivalo con <Icon name="power" />.</p>}
      </footer>
    </article>
  );
}

function FichaCargando({ i }) {
  return (
    <div className="cli-ficha is-cargando">
      <div className="cli-cabeza">
        <span className="skeleton cli-sello" />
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
