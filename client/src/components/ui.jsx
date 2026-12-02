import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Icon from './Icon.jsx';
import { numero } from '../lib/format.js';

// Piezas chicas que se repiten en todas las páginas.

// Título de la pestaña del navegador: "Ryu Hub | Pantalla".
export const tituloPagina = titulo => (titulo ? `Ryu Hub | ${titulo}` : 'Ryu Hub');

export function useTitulo(titulo) {
  useEffect(() => { document.title = tituloPagina(titulo); }, [titulo]);
}

export function paginaDe(params) {
  return Math.max(1, parseInt(params.get('page'), 10) || 1);
}

export function PageHead({ titulo, sub, children }) {
  return (
    <div className="page-head">
      <div>
        <h1>{titulo}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {children && <div className="page-actions">{children}</div>}
    </div>
  );
}

export function PageHelp({ titulo, children }) {
  return (
    <details className="page-help">
      <summary><Icon name="info" /> {titulo}</summary>
      <div>{children}</div>
    </details>
  );
}

export function Stats({ children }) {
  return <div className="stats">{children}</div>;
}

export function Stat({ icono, tono = 'primary', valor, texto, alerta, cargando }) {
  return (
    <div className={`stat ${alerta ? `stat-alert-${alerta}` : ''}`}>
      <span className={`stat-icon tone-${tono}`}><Icon name={icono} /></span>
      <div>
        <strong>{cargando ? <span className="skeleton skeleton-num" /> : valor}</strong>
        <span>{texto}</span>
      </div>
    </div>
  );
}

export function Empty({ icono, titulo, children }) {
  return (
    <div className="empty-state">
      <Icon name={icono} />
      {titulo && <h3>{titulo}</h3>}
      {children && <p>{children}</p>}
    </div>
  );
}

// Filas grises mientras carga la primera vez (en vez de una pantalla en blanco).
export function TablaCargando({ filas = 6, columnas = 5 }) {
  return (
    <div className="table-wrap">
      <table>
        <tbody>
          {Array.from({ length: filas }, (_, i) => (
            <tr key={i}>
              {Array.from({ length: columnas }, (_, j) => (
                <td key={j}><span className="skeleton" style={{ width: `${45 + ((i * 7 + j * 13) % 45)}%` }} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Mensajes genéricos de api.js: no suman nada como detalle.
const GENERICOS = ['Ocurrió Un Error, Probá De Nuevo', 'Sin Conexión Con El Servidor, Probá De Nuevo'];

function tipoDeError(status) {
  if (status === 0) return {
    clase: 'offline', icono: 'wifiOff', marca: 'Sin conexión', titulo: 'Se cortó la conexión',
    texto: 'No pudimos hablar con el servidor. Revisá tu internet: apenas vuelva, reintentamos solo.',
  };
  if (status === 403) return {
    clase: 'permiso', icono: 'lock', marca: 'Sin permiso', titulo: 'No tenés acceso a esto',
    texto: 'Tu usuario no tiene permiso para ver esta parte. Si te parece un error, pedile acceso a quien administra el portal.',
  };
  if (status === 404) return {
    clase: 'falta', icono: 'search', marca: 'No encontrado', titulo: 'No encontramos lo que buscás',
    texto: 'Puede que lo hayan borrado o que el link esté mal.',
  };
  if (status >= 500) return {
    clase: 'servidor', icono: 'alertTriangle', marca: `Error ${status}`, titulo: 'No pudimos cargar esto',
    texto: 'Algo falló de nuestro lado. Probá de nuevo en unos segundos; si sigue pasando, avisanos.',
  };
  return {
    clase: 'servidor', icono: 'alertTriangle', marca: status ? `Error ${status}` : 'Error', titulo: 'No pudimos cargar esto',
    texto: 'Probá de nuevo en unos segundos.',
  };
}

// Estado de error de una carga: dentro de una .card se integra; suelto (formularios,
// modales, secciones) arma su propio panel. Se achica solo según el ancho que tenga.
export function ErrorCarga({ error, onReintentar, compacto = false }) {
  const status = error?.status ?? 500;
  const t = tipoDeError(status);
  const detalle = error?.message && !GENERICOS.includes(error.message) ? error.message : null;

  // Sin conexión: cuando el navegador vuelve a estar online, reintenta solo.
  useEffect(() => {
    if (status !== 0 || !onReintentar) return undefined;
    window.addEventListener('online', onReintentar);
    return () => window.removeEventListener('online', onReintentar);
  }, [status, onReintentar]);

  const reintentable = onReintentar && status !== 403 && status !== 404;
  return (
    <div className={`error-carga is-${t.clase} ${compacto ? 'is-franja' : ''}`} role="alert">
      <div className="error-carga-cuerpo">
        <span className="error-carga-sello"><Icon name={t.icono} /></span>
        <span className="error-carga-marca">{t.marca}</span>
        <h3>{t.titulo}</h3>
        <p>{t.texto}</p>
        {detalle && <p className="error-carga-detalle"><Icon name="info" /> <span>{detalle}</span></p>}
        <div className="error-carga-acciones">
          {reintentable && <button type="button" className="btn btn-primary" onClick={onReintentar}><Icon name="refresh" /> Reintentar</button>}
          {!reintentable && <Link to="/" className="btn btn-primary"><Icon name="home" /> Ir al inicio</Link>}
          {status === 0 && <button type="button" className="btn btn-outline" onClick={() => window.location.reload()}>Recargar la página</button>}
        </div>
      </div>
    </div>
  );
}

// Paginado con ?page= en la URL (conserva el resto de los parámetros).
export function Pagination({ page, totalPages, compacto = false }) {
  const [params, setParams] = useSearchParams();
  const ir = (p, { scroll = true } = {}) => {
    const nuevos = new URLSearchParams(params);
    if (p > 1) nuevos.set('page', p); else nuevos.delete('page');
    setParams(nuevos, { replace: !scroll });
    if (scroll) window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  // Página que quedó más allá del final (ej. se atendieron los chats de la última
  // página): se vuelve sola a la última que existe, en vez de quedar vacía y sin paginador.
  const pasada = page > 1 && page > totalPages;
  useEffect(() => {
    if (pasada) ir(Math.max(1, totalPages), { scroll: false });
  }, [pasada]); // eslint-disable-line react-hooks/exhaustive-deps
  if (totalPages <= 1 || pasada) return null;
  return (
    <div className={compacto ? 'inbox-pagination' : 'pagination'}>
      <button type="button" className="btn btn-outline" disabled={page <= 1} onClick={() => ir(page - 1)}>
        &larr;{compacto ? '' : ' Anterior'}
      </button>
      <span className="pagination-info">{compacto ? `${page} / ${totalPages}` : `Página ${page} de ${totalPages}`}</span>
      <button type="button" className="btn btn-outline" disabled={page >= totalPages} onClick={() => ir(page + 1)}>
        {compacto ? '' : 'Siguiente '}&rarr;
      </button>
    </div>
  );
}

// Número (o nombre + número) que abre el chat de esa persona.
export function Contacto({ clienteId, userId, nombre }) {
  return (
    <Link className="contacto" to={`/clientes/${clienteId}/chats?chat=${encodeURIComponent(userId)}`} title="Abrir el chat">
      <Icon name="message" />
      {nombre
        ? <span className="contacto-texto"><strong>{nombre}</strong><small>{numero(userId)}</small></span>
        : numero(userId)}
    </Link>
  );
}

export function CeldaFecha({ dia, hora }) {
  return <div className="cell-fecha"><span>{dia}</span><small>{hora}</small></div>;
}

export function Breadcrumb({ to, children }) {
  return (
    <div className="breadcrumb">
      <Link to={to}><Icon name="arrowLeft" /> {children}</Link>
    </div>
  );
}
