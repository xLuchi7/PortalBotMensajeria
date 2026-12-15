import { useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import { useAvisar } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { useAuth } from '../lib/auth.jsx';
import { api, useApi } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';

// Tarjetas "Tiendanube" y "Mercado Libre" de Integraciones: un botón que manda a la
// plataforma a aceptar los permisos y vuelve conectado. Ver docs/FUNCIONES.md ›
// Tiendanube y Mercado Libre.

const ESTADO = {
  activa: ['Conectado', 'badge-activo'],
  error: ['Requiere atención', 'badge-pendiente'],
  desinstalada: ['Desinstalada', 'badge-inactivo'],
};

const TEXTOS = {
  tiendanube: {
    icono: 'shoppingBag',
    descripcion: 'Tu catálogo, stock y ventas de Tiendanube',
    pasos: ['Tocá Conectar', 'Aceptá en Tiendanube', '¡Listo!'],
    catalogo: 'Sumar mis productos a Artículos (el bot los ofrece por WhatsApp)',
    variables: ['TIENDANUBE_APP_ID', 'TIENDANUBE_CLIENT_SECRET'],
  },
  mercadolibre: {
    icono: 'package',
    descripcion: 'Ventas y preguntas de tus publicaciones de Mercado Libre',
    pasos: ['Tocá Conectar', 'Aceptá en Mercado Libre', '¡Listo!'],
    catalogo: 'Sumar mis publicaciones a Artículos (el bot las ofrece por WhatsApp)',
    variables: ['ML_CLIENT_ID', 'ML_CLIENT_SECRET'],
  },
};

function fechaCorta(v) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString('es-AR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

// plataformas: cuáles mostrar (sin pasarlo, todas).
export default function TiendasConexion({ clienteId, plataformas = null }) {
  const { data, error, reload } = useApi(`/clientes/${clienteId}/tiendas`);
  useEnVivo(['tienda'], reload);
  if (error && !data) {
    return (
      <div className="card integracion-card">
        <div className="alert alert-warning">No pudimos ver tus tiendas. <button type="button" className="link-btn" onClick={reload}>Reintentar</button></div>
      </div>
    );
  }
  if (!data) return null;
  return (
    <div className="tiendas-grid">
      {data.plataformas.filter(p => !plataformas || plataformas.includes(p.plataforma)).map(p => <TarjetaTienda key={p.plataforma} clienteId={clienteId} p={p} onCambio={reload} />)}
    </div>
  );
}

function TarjetaTienda({ clienteId, p, onCambio }) {
  const { usuario } = useAuth();
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const [ocupado, setOcupado] = useState('');
  const t = TEXTOS[p.plataforma];
  const c = p.conexion;
  const conectado = c && c.estado !== 'desinstalada';

  const accion = async (clave, fn) => {
    setOcupado(clave);
    try { await fn(); } catch (err) { avisar(err); }
    setOcupado('');
  };

  const conectar = () => accion('conectar', async () => {
    const r = await api(`/clientes/${clienteId}/tiendas/${p.plataforma}/conectar`, { method: 'POST' });
    window.location.href = r.redirect;
    await new Promise(() => {}); // se queda "Abriendo…" hasta que el navegador se va
  });
  const sincronizar = () => accion('sync', async () => {
    avisar(await api(`/clientes/${clienteId}/tiendas/${p.plataforma}/sincronizar`, { method: 'POST' }));
  });
  const cambiarCatalogo = activo => accion('catalogo', async () => {
    if (!activo && !(await confirmar({
      titulo: 'Sacar los productos de Artículos',
      mensaje: `El bot deja de ofrecer los productos de ${p.nombre}. Las ventas y preguntas se siguen viendo.`,
      boton: 'Sacar',
      peligro: false,
    }))) return;
    avisar(await api(`/clientes/${clienteId}/tiendas/${p.plataforma}/catalogo`, { method: 'PUT', body: { activo } }));
    onCambio();
  });
  const desconectar = () => accion('desconectar', async () => {
    if (!(await confirmar({
      titulo: `Desconectar ${p.nombre}`,
      mensaje: 'Se dejan de traer ventas y novedades, y sus productos pasan a inactivos en Artículos. Podés volver a conectar cuando quieras.',
      boton: 'Desconectar',
      peligro: true,
    }))) return;
    avisar(await api(`/clientes/${clienteId}/tiendas/${p.plataforma}/desconectar`, { method: 'POST' }));
    onCambio();
  });

  return (
    <div className="card integracion-card" id={p.plataforma}>
      <div className="integracion-head">
        <div className="integracion-logo"><Icon name={t.icono} /></div>
        <div>
          <h2>{p.nombre}</h2>
          <p>{conectado ? c.nombre : t.descripcion}</p>
        </div>
        {c && ESTADO[c.estado] && <span className={`badge ${ESTADO[c.estado][1]}`}>{ESTADO[c.estado][0]}</span>}
      </div>

      {!p.disponible && !conectado ? (
        <div className="alert alert-info">
          {usuario.rol === 'admin'
            ? <>Falta configurar la app en el servidor: <code>{t.variables[0]}</code> y <code>{t.variables[1]}</code>.</>
            : <>La conexión con {p.nombre} se está habilitando. Te avisamos apenas esté lista.</>}
        </div>
      ) : !conectado ? (
        <>
          {c?.estado === 'desinstalada' && <div className="alert alert-warning">La app se desinstaló desde {p.nombre}. Volvé a conectar para seguir.</div>}
          <ol className="pasos-conexion">
            {t.pasos.map((paso, i) => <li key={paso} className={i === 0 ? 'activo' : ''}><span>{i + 1}</span>{paso}</li>)}
          </ol>
          <div className="integracion-actions">
            <button type="button" className="btn btn-primary" onClick={conectar} disabled={Boolean(ocupado)}>
              {ocupado === 'conectar' ? <><span className="spinner spinner-sm" /> Abriendo {p.nombre}…</> : <><Icon name="plug" /> Conectar {p.nombre}</>}
            </button>
          </div>
        </>
      ) : (
        <>
          {c.estado === 'error' && c.ultimoError && <div className="alert alert-warning">{c.ultimoError}</div>}
          <ul className="tienda-datos">
            {c.url && <li><a href={c.url} target="_blank" rel="noopener noreferrer"><Icon name="externalLink" /> Ver {p.plataforma === 'mercadolibre' ? 'perfil' : 'tienda'}</a></li>}
            <li><Icon name="clock" /> {c.ultimaSync ? `Catálogo al día: ${fechaCorta(c.ultimaSync)}` : 'Trayendo el catálogo…'}</li>
          </ul>
          <label className="check-row">
            <input type="checkbox" checked={c.catalogo} disabled={ocupado === 'catalogo'} onChange={e => cambiarCatalogo(e.target.checked)} />
            <span>{t.catalogo}</span>
          </label>
          <div className="integracion-actions" style={{ marginTop: '1rem' }}>
            <Link to={p.plataforma === 'mercadolibre' ? '/tiendas?ver=preguntas' : '/tiendas'} className="btn btn-outline">
              <Icon name={p.plataforma === 'mercadolibre' ? 'message' : 'shoppingCart'} /> {p.plataforma === 'mercadolibre' ? 'Ventas y preguntas' : 'Ver ventas'}
            </Link>
            <button type="button" className="btn btn-outline" onClick={sincronizar} disabled={Boolean(ocupado)}>
              <Icon name="refresh" /> {ocupado === 'sync' ? 'Sincronizando…' : 'Sincronizar ahora'}
            </button>
            {c.estado === 'error' && (
              <button type="button" className="btn btn-outline" onClick={conectar} disabled={Boolean(ocupado)}><Icon name="plug" /> Reconectar</button>
            )}
            <button type="button" className="btn btn-danger-outline" onClick={desconectar} disabled={Boolean(ocupado)}>Desconectar</button>
          </div>
        </>
      )}
    </div>
  );
}
