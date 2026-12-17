import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import { numero } from '../lib/format.js';

// Piezas chicas que se repiten en todas las páginas.

// Título de la pestaña del navegador: "Ryu Hub | Pantalla".
export const tituloPagina = titulo => (titulo ? `Ryu Hub | ${titulo}` : 'Ryu Hub');

export function useTitulo(titulo) {
  useEffect(() => { document.title = tituloPagina(titulo); }, [titulo]);
}

export function paginaDe(params, param = 'page') {
  return Math.max(1, parseInt(params.get(param), 10) || 1);
}

// Encabezado de cada pantalla: el sello con el ícono de la sección (el mismo
// del menú), el título y la bajada, con la estela de oro abajo. `icono` va siempre.
// `ayuda` ({ titulo, contenido }): un botón al lado de la bajada que abre la
// explicación en un modal chico (en vez del desplegable de PageHelp).
export function PageHead({ titulo, sub, icono, ayuda, className = '', children }) {
  return (
    <div className={`page-head ${className}`}>
      <div className="page-head-titulo">
        {icono && <span className="page-sello" aria-hidden="true"><Icon name={icono} /></span>}
        <div>
          <h1>{titulo}</h1>
          {(sub || ayuda) && (
            <div className="page-sub-fila">
              {sub && <p className="page-sub">{sub}</p>}
              {ayuda && <AyudaBoton titulo={ayuda.titulo}>{ayuda.contenido}</AyudaBoton>}
            </div>
          )}
        </div>
      </div>
      {children && <div className="page-actions">{children}</div>}
    </div>
  );
}

function AyudaBoton({ titulo, children }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <button type="button" className="ayuda-boton" onClick={() => setAbierta(true)}>
        <Icon name="info" /> {titulo}
      </button>
      <Modal open={abierta} onClose={() => setAbierta(false)} className="modal-ayuda">
        <header className="modal-ayuda-head">
          <span className="modal-ayuda-icono" aria-hidden="true"><Icon name="info" /></span>
          <h3>{titulo}</h3>
          <button type="button" className="icon-btn" onClick={() => setAbierta(false)} aria-label="Cerrar"><Icon name="x" /></button>
        </header>
        <div className="modal-ayuda-cuerpo">{children}</div>
        <div className="modal-actions"><button type="button" className="btn btn-primary" onClick={() => setAbierta(false)}>Entendido</button></div>
      </Modal>
    </>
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

// Tarjeta de resumen de arriba (la de Artículos, para Clientes, Usuarios y Logs):
// el número grande, qué es y una línea con lo que significa. `valor` null = cargando.
// `barra` (0 a 1) dibuja la proporción al pie. Tonos: oro, jade, plata, apagado, bermellon.
export function TarjetaKpi({ icono, tono = 'oro', valor, texto, detalle, barra, alerta = false, cero = false }) {
  const cargando = valor == null || valor === false;
  return (
    <div className={`art-kpi tono-${tono} ${alerta ? 'is-alerta' : ''} ${cero ? 'is-cero' : ''}`}>
      <span className="art-kpi-icono" aria-hidden="true"><Icon name={icono} /></span>
      <span className="art-kpi-cuerpo">
        <strong>{cargando ? <span className="skeleton skeleton-num" /> : valor}</strong>
        <span className="art-kpi-texto">{texto}</span>
        {detalle !== undefined && <small>{cargando ? ' ' : detalle}</small>}
      </span>
      {barra != null && barra !== false && (
        <span className="art-kpi-barra" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, barra * 100))}%` }} /></span>
      )}
    </div>
  );
}

// Botón Actualizar de las pantallas: el ícono gira mientras recarga.
export function BotonActualizar({ onClick, cargando = false, texto = 'Actualizar', className = '' }) {
  return (
    <button type="button" className={`btn btn-outline btn-actualizar ${cargando ? 'is-girando' : ''} ${className}`} onClick={onClick} disabled={cargando}>
      <Icon name="refresh" /> {cargando ? 'Actualizando…' : texto}
    </button>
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

// Cargando, con la marca: el dragón en sombra y una luz que lo recorre de la cola
// a la cabeza; al llegar se le enciende el ojo. Va donde antes había una ruedita;
// si se sabe qué forma tiene lo que viene (tablas, listas), mejor un esqueleto.
// `chico`: en línea con el texto. `grande`: pantalla entera.
export function CargaRyu({ texto, chico = false, grande = false, className = '' }) {
  return (
    <span className={`carga-ryu ${chico ? 'is-chico' : ''} ${grande ? 'is-grande' : ''} ${className}`} role="status">
      <span className="carga-ryu-dragon" aria-hidden="true">
        <img src="/brand/ryu-dragon-medio.svg" alt="" />
        <img className="carga-ryu-luz" src="/brand/ryu-dragon-medio.svg" alt="" />
        <span className="carga-ryu-ojo" />
      </span>
      {texto ? <span className="carga-ryu-texto">{texto}</span> : <span className="sr-only">Cargando…</span>}
    </span>
  );
}

// Esperas de algo que el usuario tocó (otro período, filtro, búsqueda, página) con
// los datos viejos todavía en pantalla (`cambiando` de useApi): un velo y el dragón.
// Sin `enTarjeta`, la pantalla entera (lo que rehace toda la vista: el período); con
// `enTarjeta`, solo sobre la tarjeta donde va (tablas). No tapa los clics.
// `detalle`: el período en palabras ("en los últimos 30 días"), va abajo, chico.
export function CargaFlotante({ visible, titulo = 'Juntando tus números', detalle, enTarjeta = false }) {
  if (!visible) return null;
  return (
    <div className={`carga-flotante ${enTarjeta ? 'is-tarjeta' : ''}`}>
      <div className="carga-flotante-caja">
        <CargaRyu grande />
        <p className="carga-flotante-titulo">{titulo}</p>
        {detalle && <p className="carga-flotante-detalle">{detalle.charAt(0).toUpperCase() + detalle.slice(1)}</p>}
      </div>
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

// Números a mostrar: siempre 7 lugares (si hay más de 7 páginas), así las flechas
// no saltan de lugar al avanzar. '…' marca un hueco.
function ventanaDe(actual, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  if (actual <= 4) return [1, 2, 3, 4, 5, '…', total];
  if (actual >= total - 3) return [1, '…', total - 4, total - 3, total - 2, total - 1, total];
  return [1, '…', actual - 1, actual, actual + 1, '…', total];
}

// "5 / 11" del paginador angosto: al tocarlo se escribe la página a la que ir.
function SaltoPagina({ actual, totalPages, onIr }) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState('');
  const input = useRef(null);
  useEffect(() => { if (editando) input.current?.select(); }, [editando]);
  const confirmar = () => {
    const n = parseInt(valor, 10);
    setEditando(false);
    if (n >= 1 && n <= totalPages && n !== actual) onIr(n);
  };
  if (editando) {
    return (
      <span className="paginador-salto is-editando">
        <input ref={input} type="text" inputMode="numeric" aria-label={`Ir a la página (1 a ${totalPages})`}
               value={valor} onChange={e => setValor(e.target.value.replace(/\D/g, '').slice(0, 4))}
               onBlur={confirmar}
               onKeyDown={e => {
                 if (e.key === 'Enter') { e.preventDefault(); confirmar(); }
                 if (e.key === 'Escape') setEditando(false);
               }} />
        <span className="paginador-salto-de">/ {totalPages}</span>
      </span>
    );
  }
  return (
    <button type="button" className="paginador-salto" title="Ir a una página"
            onClick={() => { setValor(String(actual)); setEditando(true); }}>
      <strong key={actual}>{actual}</strong>
      <span className="paginador-salto-de">/ {totalPages}</span>
    </button>
  );
}

// Paginado con ?page= en la URL (conserva el resto de los parámetros). Al cambiar
// de página sube al principio; con `ancla` (un ref), al principio de ese bloque.
// Con `total` y `pageSize` muestra "41–60 de 214" (y `unidad`, ej. "consultas").
// Se acomoda al ancho de su bloque (container query): números en uno ancho,
// "‹ 5 / 11 ›" en uno angosto.
// `param`: otro nombre en la URL cuando hay dos tablas paginadas en la misma pantalla.
export function Pagination({ page, totalPages, total, pageSize, unidad, ancla, param = 'page' }) {
  const [params, setParams] = useSearchParams();
  const ir = (p, { scroll = true } = {}) => {
    const nuevos = new URLSearchParams(params);
    if (p > 1) nuevos.set(param, p); else nuevos.delete(param);
    setParams(nuevos, { replace: !scroll });
    if (scroll && ancla?.current) ancla.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else if (scroll) window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  // Página que quedó más allá del final (ej. se atendieron los chats de la última
  // página): se vuelve sola a la última que existe, en vez de quedar vacía y sin paginador.
  const pasada = page > 1 && page > totalPages;
  useEffect(() => {
    if (pasada) ir(Math.max(1, totalPages), { scroll: false });
  }, [pasada]); // eslint-disable-line react-hooks/exhaustive-deps
  if (totalPages <= 1 || pasada) return null;
  // La pedida se marca enseguida, sin esperar a que lleguen los datos.
  const actual = Math.min(Math.max(1, paginaDe(params, param)), totalPages);
  const mil = n => n.toLocaleString('es-AR');
  const rango = total > 0 && pageSize > 0 && (
    <p className="paginador-rango">
      <strong>{mil((page - 1) * pageSize + 1)}–{mil(Math.min(page * pageSize, total))}</strong>
      {' '}de {mil(total)}{unidad ? ` ${unidad}` : ''}
    </p>
  );
  return (
    <nav className="paginador" aria-label="Paginado">
      <div className="paginador-in">
        {rango}
        <div className="paginador-control">
          <button type="button" className="paginador-flecha" title="Anterior" disabled={actual <= 1} onClick={() => ir(actual - 1)}>
            <Icon name="chevronLeft" />
          </button>
          <ol className="paginador-numeros">
            {ventanaDe(actual, totalPages).map((n, i) => (
              <li key={n === '…' ? `h${i}` : n}>
                {n === '…' ? <span className="paginador-hueco" aria-hidden="true">…</span> : (
                  <button type="button" className={`paginador-num${n === actual ? ' is-actual' : ''}`}
                          aria-current={n === actual ? 'page' : undefined} aria-label={`Página ${n}`}
                          onClick={() => n !== actual && ir(n)}>
                    {n}
                  </button>
                )}
              </li>
            ))}
          </ol>
          <SaltoPagina actual={actual} totalPages={totalPages} onIr={ir} />
          <button type="button" className="paginador-flecha" title="Siguiente" disabled={actual >= totalPages} onClick={() => ir(actual + 1)}>
            <Icon name="chevronRight" />
          </button>
        </div>
      </div>
    </nav>
  );
}

// Número (o nombre + número) que abre el chat de esa persona.
export function Contacto({ clienteId, userId, nombre }) {
  return (
    <Link className="contacto" to={`/chats?chat=${encodeURIComponent(userId)}`} title="Abrir el chat">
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
