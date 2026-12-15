import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import { api } from '../lib/api.js';
import { useAvisar } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { dolares, fecha, iniciales, plata } from '../lib/format.js';
import { urlFoto } from '../lib/imagen.js';
import { ListaAvisos } from './Avisos.jsx';
import AlertasImportantes from './AlertasImportantes.jsx';
import { ESTADO_SALDO, diasRestantes, marcaAviso, nivelSaldo, textoDias } from '../lib/saldo.js';
import { useAuth } from '../lib/auth.jsx';
import { nivelDe, puedeVerPantalla, VER, EDITAR } from '../lib/permisos.js';

// Barra de arriba de todas las pantallas: busca (Ctrl+K), estado del
// asistente con su interruptor, pendientes y menú del usuario. En el celular
// también lleva la marca y el negocio (el menú lateral se oculta).

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

// Prender / apagar el asistente. Apagarlo pide confirmación porque deja de
// responder a todos los chats.
export function useAsistente(cliente, setCliente, clienteId) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const [guardando, setGuardando] = useState(false);
  const on = cliente?.botActivo !== false;

  const alternar = useCallback(async () => {
    if (!cliente || guardando) return;
    const activo = !on;
    if (!activo) {
      const ok = await confirmar({
        titulo: '¿Apagar el asistente?',
        mensaje: 'Deja de responder a todos tus chats. Los mensajes se siguen guardando y los ves en Chats.',
        boton: 'Apagar',
      });
      if (!ok) return;
    }
    setGuardando(true);
    try {
      const r = await api(`/clientes/${clienteId}/negocio/bot`, { method: 'POST', body: { activo } });
      setCliente(c => ({ ...c, botActivo: r.activo }));
      avisar(r);
    } catch (err) { avisar(err); }
    setGuardando(false);
  }, [cliente, guardando, on, confirmar, clienteId, setCliente, avisar]);

  return { listo: Boolean(cliente), on, guardando, alternar };
}

// Desplegable simple: se cierra al tocar afuera o con Escape.
function useDesplegable() {
  const ref = useRef(null);
  const [abierto, setAbierto] = useState(false);
  useEffect(() => {
    if (!abierto) return undefined;
    const afuera = e => {
      if (ref.current?.contains(e.target)) return;
      setAbierto(false);
    };
    const tecla = e => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('mousedown', afuera);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', afuera); document.removeEventListener('keydown', tecla); };
  }, [abierto]);
  return { ref, abierto, setAbierto };
}

// El dragón de la marca, vivo: una luz lo recorre y el ojo bermellón respira
// (mismo ciclo que el brillo de "Ryu Hub" y la firma 竜 en styles.css).
export function DragonVivo({ className = '' }) {
  return (
    <span className={`dragon-vivo ${className}`} aria-hidden="true">
      <img src="/brand/ryu-dragon-medio.svg" alt="" width="34" height="34" />
      <img className="dragon-vivo-luz" src="/brand/ryu-dragon-medio.svg" alt="" width="34" height="34" />
      <span className="dragon-vivo-ojo" />
    </span>
  );
}

export default function BarraSuperior({ secciones, clienteId, base, cliente, nombreNegocio, asistente, saldo, contadores, avisos = [], usuario, esAdmin, logout, pathname, fuente }) {
  const [buscandoCelu, setBuscandoCelu] = useState(false);
  const campana = useDesplegable();
  useEffect(() => { setBuscandoCelu(false); }, [pathname]);

  // Sin línea de borde: la barra se despega del contenido con una sombra solo
  // cuando hay algo pasando por debajo.
  const [despegada, setDespegada] = useState(false);
  useEffect(() => {
    const mirar = () => setDespegada(window.scrollY > 4);
    mirar();
    window.addEventListener('scroll', mirar, { passive: true });
    return () => window.removeEventListener('scroll', mirar);
  }, []);

  return (
    <header className={`barra-sup ${buscandoCelu ? 'is-buscando' : ''} ${despegada ? 'is-despegada' : ''}`}>
      <Link to="/" className="barra-marca" aria-label="Ryu Hub, ir al inicio">
        <DragonVivo />
      </Link>
      {clienteId && (
        <LinkNegocio base={base} nombreNegocio={nombreNegocio} />
      )}

      <Buscador secciones={secciones} clienteId={clienteId} base={base} asistente={clienteId ? asistente : null}
                pathname={pathname} celu={buscandoCelu} cerrarCelu={() => setBuscandoCelu(false)} />

      <div className="barra-acciones">
        {/* Celu: una pastilla que ocupa el lugar libre y abre el buscador a todo el ancho. */}
        <button type="button" className="barra-buscar-celu" onClick={() => setBuscandoCelu(true)}>
          <Icon name="search" />
          <span>Buscar…</span>
        </button>
        {/* Una cápsula con el estado del negocio (alertas, saldo, asistente), un
            filete y lo personal (campana, usuario). */}
        <div className="barra-dock">
          {clienteId && (
            <div className="barra-estado">
              <AlertasImportantes clienteId={clienteId} base={base} avisos={avisos} fuente={fuente} pathname={pathname} />
              <Saldo saldo={saldo} base={base} />
              <Asistente asistente={asistente} cargando={!cliente} />
            </div>
          )}
          {clienteId && <span className="barra-separador" aria-hidden="true" />}
          {clienteId && <Pendientes base={base} contadores={contadores} avisos={avisos} pathname={pathname} desplegable={campana} />}
          <MenuUsuario usuario={usuario} esAdmin={esAdmin} logout={logout} pathname={pathname}
                       base={base} clienteId={clienteId} nombreNegocio={nombreNegocio} />
        </div>
      </div>
    </header>
  );
}

function LinkNegocio({ base, nombreNegocio }) {
  const { permisos } = useAuth();
  const to = puedeVerPantalla(permisos, 'configuracion-ia') ? `${base}/configuracion-ia` : '/';
  return <Link to={to} className="barra-negocio">{nombreNegocio || 'Cargando…'}</Link>;
}

// ── Saldo de IA ─────────────────────────────────────────────────────────────

// Billetera + monto con su batería abajo (llena = 4 veces el aviso de saldo bajo).
// Pasando el mouse (o con el foco) se abre el detalle: lo que alcanza, a qué ritmo y
// el aviso. Tocarla lleva a /saldo (docs/FUNCIONES.md › Saldo de IA).
function Saldo({ saldo, base }) {
  const { permisos } = useAuth();
  if (!saldo) return null;
  const puedeVer = puedeVerPantalla(permisos, 'saldo');
  const [nombre, nota] = ESTADO_SALDO[saldo.estado] || ESTADO_SALDO.ok;
  const nivel = nivelSaldo(saldo);
  const dias = textoDias(diasRestantes(saldo));
  const monto = dolares(Math.max(saldo.saldoUsd, 0));
  const label = `Saldo de IA: ${dolares(saldo.saldoUsd)}. ${nombre}`;
  const contenido = (
    <>
      <Icon name="wallet" />
      <span className="barra-saldo-cuerpo">
        <strong>{monto}</strong>
        {saldo.estado !== 'sin_cobro' && <span className="barra-saldo-nivel" aria-hidden="true"><i style={{ width: `${nivel}%` }} /></span>}
      </span>
    </>
  );
  return (
    <div className="barra-saldo-item">
      {puedeVer
        ? <Link to={`${base}/saldo`} className={`barra-saldo is-${saldo.estado}`} aria-label={label}>{contenido}</Link>
        : <span className={`barra-saldo is-${saldo.estado}`} tabIndex={0} aria-label={label}>{contenido}</span>}
      <div className={`barra-saldo-panel is-${saldo.estado}`} role="tooltip">
        <div className="barra-saldo-panel-cabeza">
          <span>Saldo de IA</span>
          <span className="barra-saldo-panel-chip">{nombre}</span>
        </div>
        <strong className="barra-saldo-panel-monto">{dolares(saldo.saldoUsd)}</strong>
        {saldo.estado !== 'sin_cobro' && (
          <span className="barra-saldo-panel-nivel" aria-hidden="true">
            <i style={{ width: `${nivel}%` }} />
            {marcaAviso(saldo) != null && <b style={{ left: `${marcaAviso(saldo)}%` }} />}
          </span>
        )}
        <p className="barra-saldo-panel-nota">{nota}</p>
        <ul className="barra-saldo-panel-datos">
          {saldo.respuestasRestantes != null && <li><span>Alcanza para</span><strong>~{saldo.respuestasRestantes.toLocaleString('es-AR')} respuestas</strong></li>}
          {dias && <li><span>Al ritmo de los últimos 30 días</span><strong>{dias}</strong></li>}
          <li><span>Gastado hoy</span><strong>{dolares(saldo.consumoHoyUsd)}</strong></li>
          {saldo.avisoUsd > 0 && <li><span>Aviso de saldo bajo</span><strong>{dolares(saldo.avisoUsd)}</strong></li>}
        </ul>
        {puedeVer
          ? <Link to={`${base}/saldo`} className="barra-saldo-panel-boton">Ver detalle y recargar <Icon name="arrowRight" /></Link>
          : <p className="barra-saldo-panel-pie">Para recargar, avisale a quien administra la cuenta.</p>}
      </div>
    </div>
  );
}

// ── Asistente ───────────────────────────────────────────────────────────────

function Asistente({ asistente, cargando }) {
  const { on, guardando, alternar } = asistente;
  // Prender o apagar el bot es de Configuración IA (editar); si no, solo se ve el estado.
  const { permisos } = useAuth();
  const puede = nivelDe(permisos, 'ia') >= EDITAR;
  const estado = cargando ? 'is-cargando' : on ? 'is-on' : 'is-off';
  const texto = cargando ? 'Cargando…' : guardando ? 'Guardando…' : on ? 'Asistente' : 'Asistente apagado';
  return (
    <button type="button" role="switch" aria-checked={on} className={`barra-asistente ${estado} ${puede ? '' : 'is-solo-ver'}`}
            disabled={cargando || guardando || !puede} onClick={alternar}
            aria-label={on ? 'Asistente respondiendo. Apagar el asistente' : 'Asistente apagado. Prender el asistente'}
            title={!puede ? 'Tu perfil no puede prender ni apagar el asistente' : on ? 'Tocá para apagar el asistente' : 'Tocá para prender el asistente'}>
      <span className="barra-asistente-icono" aria-hidden="true"><Icon name="bot" /></span>
      <span className="barra-asistente-texto">{texto}</span>
      <span className="barra-asistente-switch" aria-hidden="true"><i /></span>
    </button>
  );
}

// ── Pendientes ──────────────────────────────────────────────────────────────

const PENDIENTES = [
  { clave: 'revision', ruta: 'atencion-humana', icono: 'headset', titulo: 'Atención Humana', uno: 'Un chat pide hablar con una persona', varios: 'chats piden hablar con una persona', tono: '' },
  { clave: 'escalamientos', ruta: 'reclamos', icono: 'flag', titulo: 'Reclamos', uno: 'Un reclamo sin resolver', varios: 'reclamos sin resolver', tono: '' },
  { clave: 'pedidos', ruta: 'pedidos', icono: 'receipt', titulo: 'Pedidos', uno: 'Un pedido por confirmar', varios: 'pedidos por confirmar', tono: 'info' },
  { clave: 'chats', ruta: 'chats', icono: 'messages', titulo: 'Chats', uno: 'Un chat espera tu respuesta', varios: 'chats esperan tu respuesta', tono: '' },
];

// La campanita junta los avisos (conexiones caídas, datos que faltan: Avisos.jsx)
// y lo que te espera en los chats. El número va en velo de oro; en error si hay
// un problema de conexión.
function Pendientes({ base, contadores, avisos = [], pathname, desplegable }) {
  const { ref, abierto, setAbierto } = desplegable;
  useEffect(() => { setAbierto(false); }, [pathname, setAbierto]);
  const { permisos } = useAuth();
  const filas = PENDIENTES.filter(p => puedeVerPantalla(permisos, p.ruta)).map(p => ({ ...p, n: contadores?.[p.clave] || 0 })).filter(p => p.n > 0);
  const pendientes = filas.reduce((s, p) => s + p.n, 0);
  const total = pendientes + avisos.length;
  const problema = avisos.some(a => a.tipo === 'error');
  const cerrar = () => setAbierto(false);

  // La campana suena una vez cuando entra algo nuevo.
  const previo = useRef(total);
  const [sonando, setSonando] = useState(false);
  useEffect(() => {
    if (total > previo.current) setSonando(true);
    previo.current = total;
  }, [total]);

  return (
    <div className="barra-desplegable" ref={ref}>
      <button type="button" className={`barra-boton barra-campana ${abierto ? 'is-abierto' : ''} ${sonando ? 'is-sonando' : ''} ${problema ? 'is-problema' : ''}`}
              onClick={() => setAbierto(a => !a)} onAnimationEnd={e => { if (e.animationName === 'campana-sonar') setSonando(false); }}
              aria-haspopup="true" aria-expanded={abierto}
              aria-label={total ? `Avisos y pendientes: ${total}${problema ? ', hay problemas' : ''}` : 'Pendientes: nada te espera'}>
        <Icon name="bell" />
        {total > 0 && <span key={total} className={`barra-boton-numero ${problema ? 'is-alerta' : ''}`} aria-hidden="true">{total > 99 ? '99+' : total}</span>}
      </button>
      {abierto && (
        <div className="barra-panel barra-panel-pendientes">
          <div className="barra-panel-cabeza">
            <strong>Lo que te espera</strong>
            <span className={`barra-panel-total ${problema ? 'is-alerta' : ''}`}>{total ? `${total > 99 ? '99+' : total} ${total === 1 ? 'pendiente' : 'pendientes'}` : 'Al día'}</span>
          </div>
          {avisos.length > 0 && (
            <>
              <div className="pendientes-titulo">{problema ? 'Problemas' : 'Avisos'}</div>
              <ListaAvisos avisos={avisos} base={base} cerrar={cerrar} />
              {filas.length > 0 && <div className="pendientes-titulo">En tus chats</div>}
            </>
          )}
          {filas.length ? (
            <ul className="pendientes-lista">
              {filas.map(p => (
                <li key={p.clave}>
                  <Link to={`${base}/${p.ruta}`} className={`pendiente ${p.tono ? `is-${p.tono}` : ''}`}>
                    <span className="pendiente-icono"><Icon name={p.icono} /></span>
                    <span className="pendiente-texto">
                      <strong>{p.titulo}</strong>
                      <small>{p.n === 1 ? p.uno : `${p.n} ${p.varios}`}</small>
                    </span>
                    <span className="pendiente-numero">{p.n > 99 ? '99+' : p.n}</span>
                    <Icon name="arrowRight" className="pendiente-flecha" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : !avisos.length && (
            <div className="pendientes-vacio">
              <span className="pendiente-icono"><Icon name="checkCircle" /></span>
              <span className="pendiente-texto">
                <strong>Estás al día</strong>
                <small>Nada te espera. El asistente se ocupa de tus chats.</small>
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Usuario ─────────────────────────────────────────────────────────────────

function MenuUsuario({ usuario, esAdmin, logout, pathname, base, clienteId, nombreNegocio }) {
  const { ref, abierto, setAbierto } = useDesplegable();
  useEffect(() => { setAbierto(false); }, [pathname, setAbierto]);
  return (
    <div className="barra-desplegable" ref={ref}>
      <button type="button" className={`barra-usuario ${abierto ? 'is-abierto' : ''}`} onClick={() => setAbierto(a => !a)}
              aria-haspopup="true" aria-expanded={abierto} aria-label={`Tu cuenta: ${usuario.nombre || usuario.usuario || usuario.email}`}>
        <Avatar usuario={usuario} />
      </button>
      {abierto && (
        <div className="barra-panel barra-panel-usuario">
          <div className="barra-panel-cabeza usuario-cabeza">
            <Avatar usuario={usuario} grande />
            <span>
              <strong title={usuario.email}>{usuario.nombre || usuario.usuario || usuario.email}</strong>
              <span className={`usuario-rol ${esAdmin ? 'is-admin' : ''}`}>
                {esAdmin ? 'Administrador' : nombreNegocio ? `Equipo de ${nombreNegocio}` : 'Usuario del negocio'}
              </span>
            </span>
          </div>
          {!usuario.embebido && (
            <Link to="/perfil" className="usuario-opcion">
              <Icon name="user" /> Mi perfil
            </Link>
          )}
          {clienteId && !usuario.embebido && (
            <Link to={`${base}/configuracion`} className="usuario-opcion">
              <Icon name="settings" /> Configuración
            </Link>
          )}
          {clienteId && (
            <Link to={`${base}/configuracion-ia`} className="usuario-opcion">
              <Icon name="briefcase" /> Mi negocio
            </Link>
          )}
          {/* Módulo embebido: la sesión la abre y la cierra el sistema propio. */}
          {!usuario.embebido && (
            <button type="button" className="usuario-opcion usuario-salir" onClick={logout}>
              <Icon name="logOut" /> Salir
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// La foto del usuario (Perfil) o, si no cargó ninguna, sus iniciales.
function Avatar({ usuario, grande = false }) {
  const foto = urlFoto(usuario.fotoVersion);
  return (
    <span className={`barra-avatar ${grande ? 'is-grande' : ''} ${foto ? 'con-foto' : ''}`}>
      {foto ? <img src={foto} alt="" /> : iniciales(usuario.nombre || usuario.email)}
    </span>
  );
}

// ── Buscador ────────────────────────────────────────────────────────────────

// Sin tildes ni mayúsculas, letra por letra (así las posiciones coinciden con
// el texto original para resaltar lo que se encontró).
function normalizar(texto) {
  return [...String(texto || '')].map(c => c.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().charAt(0) || c).join('');
}

function Resaltar({ texto, q }) {
  const t = String(texto || '');
  const n = normalizar(q.trim());
  if (!n) return t;
  const i = normalizar(t).indexOf(n);
  if (i < 0) return t;
  return <>{t.slice(0, i)}<mark>{t.slice(i, i + n.length)}</mark>{t.slice(i + n.length)}</>;
}

// Dónde buscar. "Todo" trae unos pocos de cada cosa; un filtro trae más de una.
const ALCANCES = [
  { id: 'todo', label: 'Todo' },
  { id: 'chats', label: 'Chats', icono: 'messages', datos: true },
  { id: 'pedidos', label: 'Pedidos', icono: 'receipt', datos: true },
  { id: 'articulos', label: 'Artículos', icono: 'package', datos: true },
  { id: 'secciones', label: 'Secciones', icono: 'grid' },
];
const POR_GRUPO = { todo: 4, filtro: 8 };

const ESTADO_PEDIDO = { pagado: ['Pagado', 'bien'], pendiente: ['Pago pendiente', 'info'], cancelado: ['Cancelado', 'alerta'] };

// Lo último que se abrió desde el buscador, por negocio (solo en este navegador).
const claveRecientes = clienteId => `ryu.buscador.recientes.${clienteId || 'admin'}`;
function leerRecientes(clienteId) {
  try { return JSON.parse(localStorage.getItem(claveRecientes(clienteId))) || []; } catch { return []; }
}
function guardarReciente(clienteId, item) {
  try {
    const { key, label, detalle, icono, avatar, foto, to } = item;
    const lista = [{ key, label, detalle, icono, avatar, foto, to }, ...leerRecientes(clienteId).filter(r => r.key !== key)];
    localStorage.setItem(claveRecientes(clienteId), JSON.stringify(lista.slice(0, 5)));
  } catch { /* sin almacenamiento: no pasa nada */ }
}

function resumenItems(items) {
  if (!items?.length) return null;
  const primeros = items.slice(0, 2).map(i => `${i.cantidad > 1 ? `${i.cantidad} × ` : ''}${i.nombre}`).join(', ');
  return items.length > 2 ? `${primeros} y ${items.length - 2} más` : primeros;
}

function Buscador({ secciones, clienteId, base, asistente, pathname, celu, cerrarCelu }) {
  const navigate = useNavigate();
  const avisar = useAvisar();
  const id = useId();
  const raiz = useRef(null);
  const input = useRef(null);
  const [q, setQ] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const [elegido, setElegido] = useState('todo');
  const [recientes, setRecientes] = useState(() => leerRecientes(clienteId));
  const [datos, setDatos] = useState({ clave: '', chats: null, pedidos: null, articulos: null, cargando: false, error: false });
  const secuencia = useRef(0);
  const termino = q.trim();
  // "#1024" busca directo en pedidos.
  // Solo busca donde el perfil puede ver (chats, ventas, artículos).
  const { permisos } = useAuth();
  const habilitado = {
    chats: nivelDe(permisos, 'chats') >= VER,
    pedidos: nivelDe(permisos, 'ventas') >= VER,
    articulos: nivelDe(permisos, 'articulos') >= VER,
  };
  const pedidoDirecto = termino.startsWith('#') && habilitado.pedidos;
  const alcance = clienteId ? (pedidoDirecto ? 'pedidos' : elegido) : 'secciones';
  const alcances = clienteId ? ALCANCES.filter(a => !a.datos || habilitado[a.id]) : [];
  const buscaDatos = Boolean(clienteId) && termino.length >= 2 && alcance !== 'secciones';
  const claveDatos = `${alcance}|${termino}`;

  useEffect(() => { setRecientes(leerRecientes(clienteId)); setElegido('todo'); }, [clienteId]);

  // Ctrl+K / ⌘K o "/" desde cualquier lado.
  useEffect(() => {
    const tecla = e => {
      const enCampo = e.target.closest?.('input, textarea, select, [contenteditable="true"]');
      if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      } else if (e.key === '/' && !enCampo && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, []);

  useEffect(() => { if (celu) input.current?.focus(); }, [celu]);
  useEffect(() => { setAbierto(false); setQ(''); setElegido('todo'); }, [pathname]);

  useEffect(() => {
    if (!abierto) return undefined;
    const afuera = e => { if (raiz.current && !raiz.current.contains(e.target)) { setAbierto(false); cerrarCelu(); } };
    document.addEventListener('mousedown', afuera);
    return () => document.removeEventListener('mousedown', afuera);
  }, [abierto, cerrarCelu]);

  // Chats, pedidos y artículos con los ?q= de cada pantalla, con un respiro para
  // no pedir en cada tecla. Solo vale la respuesta de la última búsqueda.
  useEffect(() => {
    if (!buscaDatos) { setDatos({ clave: '', chats: null, pedidos: null, articulos: null, cargando: false, error: false }); return undefined; }
    const mio = ++secuencia.current;
    setDatos(d => ({ ...d, cargando: true }));
    const t = setTimeout(async () => {
      const qs = `q=${encodeURIComponent(termino)}`;
      const quiere = tipo => habilitado[tipo] && (alcance === 'todo' || alcance === tipo);
      const pedir = (tipo, url) => (quiere(tipo) ? api(url) : Promise.resolve(null));
      const [chats, pedidos, articulos] = await Promise.allSettled([
        pedir('chats', `/clientes/${clienteId}/chats?${qs}`),
        pedir('pedidos', `/clientes/${clienteId}/pedidos-shopify?${qs}`),
        pedir('articulos', `/clientes/${clienteId}/articulos?${qs}`),
      ]);
      if (mio !== secuencia.current) return;
      const valor = (r, total) => (r.status === 'fulfilled' && r.value ? { rows: r.value.rows || [], total: total(r.value) } : null);
      const resultados = [chats, pedidos, articulos];
      setDatos({
        clave: `${alcance}|${termino}`,
        chats: valor(chats, v => v.total ?? v.rows?.length ?? 0),
        pedidos: valor(pedidos, v => v.total ?? v.rows?.length ?? 0),
        articulos: valor(articulos, v => v.filtrados ?? v.rows?.length ?? 0),
        cargando: false,
        error: resultados.every(r => r.status === 'rejected' || !r.value) && resultados.some(r => r.status === 'rejected'),
      });
    }, 220);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termino, alcance, buscaDatos, clienteId, habilitado.chats, habilitado.pedidos, habilitado.articulos]);

  const acciones = useMemo(() => {
    if (!clienteId) return [];
    const lista = [];
    if (asistente?.listo && nivelDe(permisos, 'ia') >= EDITAR) lista.push({
      key: 'accion-asistente', icono: 'power',
      label: asistente.on ? 'Apagar el asistente' : 'Prender el asistente',
      detalle: asistente.on ? 'Deja de responder los chats' : 'Vuelve a responder los chats',
      claves: 'bot asistente prender apagar pausar encender',
      run: () => asistente.alternar(),
    });
    const ventas = nivelDe(permisos, 'ventas');
    if (ventas >= EDITAR) lista.push(
      { key: 'accion-actualizar-pedidos', icono: 'refresh', label: 'Traer los pedidos nuevos de Shopify', detalle: 'Actualiza la lista sin esperar a la próxima hora',
        claves: 'actualizar sincronizar pedidos ordenes shopify',
        run: async () => {
          try { avisar(await api(`/clientes/${clienteId}/pedidos-shopify/actualizar`, { method: 'POST' })); } catch (err) { avisar(err); }
        } },
    );
    if (ventas >= VER) lista.push(
      { key: 'accion-pedidos-pendientes', icono: 'clock', label: 'Pedidos con el pago pendiente', detalle: 'Pedidos Shopify',
        claves: 'pedidos pago pendiente cobrar deben', to: `${base}/pedidos-shopify?estado=pendiente&dias=todo` },
      { key: 'accion-pedidos-bot', icono: 'tagSparkle', label: 'Pedidos que vendió el bot', detalle: 'Pedidos Shopify',
        claves: 'pedidos bot ventas link compra', to: `${base}/pedidos-shopify?estado=bot&dias=todo` },
    );
    if (habilitado.articulos) lista.push(
      { key: 'accion-agotados', icono: 'package', label: 'Artículos agotados', detalle: 'Artículos',
        claves: 'articulos agotados sin stock reponer', to: `${base}/articulos?estado=agotados` },
    );
    return lista;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteId, asistente, base, avisar, permisos]);

  // Grupos en el orden en que se muestran; la lista plana es para las flechas.
  const grupos = useMemo(() => {
    const n = normalizar(termino);
    const coincide = (...textos) => !n || textos.some(t => normalizar(t).includes(n));
    const limite = alcance === 'todo' ? POR_GRUPO.todo : POR_GRUPO.filtro;
    const lista = [];
    const despues = [];
    const verTodos = (cuantos, mostrados, nombre, to) => (cuantos > mostrados ? [{
      key: `ver-${nombre}`, icono: 'arrowRight', verTodos: true,
      label: `Ver ${cuantos === 1 ? 'el resultado' : `los ${cuantos} resultados`} en ${nombre}`, to,
    }] : []);

    if (alcance === 'todo' || alcance === 'secciones') {
      const secs = secciones.filter(s => coincide(s.label, s.claves, s.grupo))
        .map(s => ({ key: `sec-${s.to}`, icono: s.icono, label: s.label, detalle: s.grupo, to: s.to }));
      const accs = acciones.filter(a => coincide(a.label, a.claves));
      if (!n && recientes.length && alcance === 'todo') lista.push({ titulo: 'Recientes', items: recientes.map(r => ({ ...r, key: `rec-${r.key}`, reciente: r.key })) });
      if (!n) {
        if (accs.length) lista.push({ titulo: 'Acciones', items: accs });
        if (secs.length) lista.push({ titulo: 'Secciones', items: secs });
      } else {
        // Las secciones que se llaman así van primero; las que coinciden por una
        // palabra clave y las acciones, después de chats, pedidos y artículos.
        const porNombre = secs.filter(s => normalizar(s.label).includes(n));
        const porClave = secs.filter(s => !porNombre.includes(s));
        const enTodo = alcance === 'todo';
        if (porNombre.length) lista.push({ titulo: 'Secciones', items: enTodo ? porNombre.slice(0, 3) : porNombre });
        if (accs.length) despues.push({ titulo: 'Acciones', items: accs.slice(0, enTodo ? 3 : 8) });
        if (porClave.length) despues.push({ titulo: porNombre.length ? 'Otras secciones' : 'Secciones', items: enTodo ? porClave.slice(0, 3) : porClave });
      }
    }

    if (buscaDatos && datos.clave === claveDatos) {
      const qs = encodeURIComponent(termino);
      if (datos.chats?.rows.length) {
        const filas = datos.chats.rows.slice(0, limite);
        lista.push({ titulo: 'Chats', items: [...filas.map(c => ({
          key: `chat-${c.userId}`,
          avatar: iniciales(c.nombreVisible || c.numero),
          label: c.nombreVisible || c.numero,
          detalle: [c.nombreVisible ? c.numero : null, c.ultimoMensaje].filter(Boolean).join(' · '),
          chip: c.estadoInfo ? [c.estadoInfo.label, c.estado === 'revision' || c.estado === 'reclamo' ? 'alerta' : c.estado === 'pedido' ? 'bien' : ''] : null,
          meta: c.fechaCorta,
          to: `${base}/chats?chat=${encodeURIComponent(c.userId)}`,
        })), ...verTodos(datos.chats.total, filas.length, 'Chats', `${base}/chats?q=${qs}`)] });
      }
      if (datos.pedidos?.rows.length) {
        const filas = datos.pedidos.rows.slice(0, limite);
        lista.push({ titulo: 'Pedidos', items: [...filas.map(p => {
          const nombre = p.nombre || `#${p.id}`;
          return {
            key: `ped-${p.id}`,
            icono: p.linkId ? 'tagSparkle' : 'receipt',
            label: p.contactoNombre ? `${nombre} · ${p.contactoNombre}` : nombre,
            detalle: [p.fecha ? fecha(p.fecha).dia : null, resumenItems(p.items)].filter(Boolean).join(' · '),
            chip: ESTADO_PEDIDO[p.estado] || null,
            meta: plata(p.estado === 'cancelado' ? p.total : p.total - (p.reembolsado || 0)),
            to: `${base}/pedidos-shopify?dias=todo&q=${encodeURIComponent(nombre)}&ver=${p.id}`,
          };
        }), ...verTodos(datos.pedidos.total, filas.length, 'Pedidos Shopify', `${base}/pedidos-shopify?dias=todo&q=${qs}`)] });
      }
      if (datos.articulos?.rows.length) {
        const filas = datos.articulos.rows.slice(0, limite);
        lista.push({ titulo: 'Artículos', items: [...filas.map(a => {
          const inactivo = a.activo === false || a.activo === 0;
          const sinStock = Number(a.stock) <= 0;
          return {
            key: `art-${a.id}`,
            foto: a.imagenes?.[0] || null,
            icono: 'package',
            label: a.nombre,
            detalle: [a.codigo, a.marca].filter(Boolean).join(' · ') || null,
            chip: inactivo ? ['Inactivo', ''] : sinStock ? ['Sin stock', 'alerta'] : [`Stock ${a.stock}`, ''],
            meta: plata(a.precio),
            to: `${base}/articulos?ver=${a.id}`,
          };
        }), ...verTodos(datos.articulos.total, filas.length, 'Artículos', `${base}/articulos?q=${qs}`)] });
      }
    }
    return [...lista, ...despues];
  }, [termino, alcance, secciones, acciones, recientes, buscaDatos, datos, claveDatos, base]);

  const planos = useMemo(() => grupos.flatMap(g => g.items), [grupos]);
  useEffect(() => { setActivo(0); }, [termino, alcance]);
  useEffect(() => { if (activo >= planos.length) setActivo(Math.max(0, planos.length - 1)); }, [planos.length, activo]);

  // La opción activa siempre a la vista cuando se mueve con las flechas.
  const lista = useRef(null);
  useEffect(() => {
    lista.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [activo]);

  const cerrar = () => { setAbierto(false); setQ(''); setElegido('todo'); input.current?.blur(); cerrarCelu(); };
  // Shift+Enter, Ctrl/⌘+clic o la rueda del mouse abren el resultado en otra
  // pestaña y dejan el buscador abierto (para abrir varios seguidos).
  const ejecutar = (item, otraPestana = false) => {
    if (!item) return;
    if (item.to && !item.verTodos && !item.run) {
      guardarReciente(clienteId, item.reciente ? { ...item, key: item.reciente } : item);
      setRecientes(leerRecientes(clienteId));
    }
    if (otraPestana && item.to && !item.run) {
      window.open(item.to, '_blank', 'noopener');
      return;
    }
    cerrar();
    if (item.run) item.run(); else navigate(item.to);
  };
  const conModificador = e => e.shiftKey || e.ctrlKey || e.metaKey;
  const olvidarRecientes = () => {
    try { localStorage.removeItem(claveRecientes(clienteId)); } catch { /* nada */ }
    setRecientes([]);
    input.current?.focus();
  };
  const moverAlcance = paso => {
    const i = alcances.findIndex(a => a.id === elegido);
    setElegido(alcances[(i + paso + alcances.length) % alcances.length].id);
  };

  const teclas = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAbierto(true); setActivo(a => (planos.length ? (a + 1) % planos.length : 0)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActivo(a => (planos.length ? (a - 1 + planos.length) % planos.length : 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); ejecutar(planos[activo], conModificador(e)); }
    else if (e.key === 'Escape') { e.preventDefault(); cerrar(); }
    else if (e.key === 'Tab' && abierto && alcances.length) { e.preventDefault(); moverAlcance(e.shiftKey ? -1 : 1); }
  };

  const idOpcion = i => `${id}-op-${i}`;
  const buscando = buscaDatos && (datos.cargando || datos.clave !== claveDatos);
  const datosAlcance = ALCANCES.find(a => a.id === alcance);
  const dondeBusca = alcance === 'todo' ? 'chats, pedidos y artículos' : datosAlcance?.label.toLowerCase();
  let indice = -1;

  return (
    <div className={`busca ${abierto ? 'is-abierto' : ''}`} ref={raiz}>
      <label className="busca-campo">
        <Icon name="search" className="busca-lupa" />
        <input ref={input} type="text" value={q} spellCheck="false" autoComplete="off"
               placeholder={clienteId ? 'Buscar chats, pedidos, artículos…' : 'Buscar secciones'}
               role="combobox" aria-expanded={abierto} aria-controls={`${id}-lista`} aria-autocomplete="list"
               aria-activedescendant={abierto && planos.length ? idOpcion(activo) : undefined}
               aria-label="Buscar en Ryu Hub"
               onChange={e => { setQ(e.target.value); setAbierto(true); }}
               onFocus={() => setAbierto(true)} onKeyDown={teclas} />
        {buscando && <span className="busca-girando" aria-hidden="true" />}
        <span className="busca-atajo" aria-hidden="true"><kbd>{MAC ? '⌘' : 'Ctrl'}</kbd><kbd>K</kbd></span>
        <button type="button" className="busca-cerrar-celu" aria-label="Cerrar búsqueda" onClick={cerrar}>
          <Icon name="x" />
        </button>
      </label>

      {abierto && (
        <div className="busca-panel">
          {alcances.length > 0 && (
            <div className="busca-alcances" role="radiogroup" aria-label="Dónde buscar">
              {alcances.map(a => (
                <button key={a.id} type="button" role="radio" aria-checked={alcance === a.id} tabIndex={-1}
                        className={`busca-alcance ${alcance === a.id ? 'is-activo' : ''}`}
                        onMouseDown={e => e.preventDefault()} onClick={() => setElegido(a.id)}>
                  {a.icono && <Icon name={a.icono} />}{a.label}
                  {buscaDatos && datos.clave === claveDatos && a.datos && datos[a.id] && <span className="busca-alcance-n">{datos[a.id].total > 99 ? '99+' : datos[a.id].total}</span>}
                </button>
              ))}
            </div>
          )}
          <div className="busca-lista" id={`${id}-lista`} role="listbox" aria-label="Resultados" ref={lista}>
            {grupos.map(g => (
              <div key={g.titulo} role="group" aria-labelledby={`${id}-${g.titulo}`} className="busca-grupo">
                <div className="busca-grupo-titulo" id={`${id}-${g.titulo}`}>
                  {g.titulo}
                  {g.titulo === 'Recientes' && (
                    <button type="button" className="busca-olvidar" tabIndex={-1} onMouseDown={e => e.preventDefault()} onClick={olvidarRecientes}>Borrar</button>
                  )}
                </div>
                {g.items.map(item => {
                  indice += 1;
                  const i = indice;
                  const sel = i === activo;
                  return (
                    <div key={item.key} id={idOpcion(i)} role="option" aria-selected={sel}
                         className={`busca-opcion ${sel ? 'is-activa' : ''} ${item.verTodos ? 'is-ver-todos' : ''}`}
                         onMouseMove={() => { if (!sel) setActivo(i); }}
                         onMouseDown={e => e.preventDefault()} onClick={e => ejecutar(item, conModificador(e))}
                         onAuxClick={e => { if (e.button === 1) { e.preventDefault(); ejecutar(item, true); } }}>
                      {item.avatar ? <span className="busca-avatar">{item.avatar}</span>
                        : item.foto ? <img className="busca-foto" src={item.foto} alt="" loading="lazy" />
                        : <span className="busca-icono"><Icon name={item.icono} /></span>}
                      <span className="busca-texto">
                        <strong><Resaltar texto={item.label} q={termino} /></strong>
                        {item.detalle && <small><Resaltar texto={item.detalle} q={termino} /></small>}
                      </span>
                      {item.chip && <span className={`busca-chip ${item.chip[1] ? `is-${item.chip[1]}` : ''}`}>{item.chip[0]}</span>}
                      {item.meta && <span className="busca-meta">{item.meta}</span>}
                      <Icon name="cornerDownLeft" className="busca-enter" />
                    </div>
                  );
                })}
              </div>
            ))}

            {buscando && !planos.length && <div className="busca-estado">Buscando en {dondeBusca}…</div>}
            {!buscando && termino && !planos.length && (
              <div className="busca-estado">
                <strong>No encontramos nada con «{termino}»{alcance !== 'todo' && clienteId ? ` en ${datosAlcance?.label}` : ''}.</strong>
                {!clienteId ? 'Probá con el nombre de una sección.'
                  : alcance === 'pedidos' ? 'Probá con el número (#1024), un producto o el nombre del cliente.'
                  : alcance === 'articulos' ? 'Probá con el nombre, el código, la marca o una etiqueta.'
                  : alcance === 'chats' ? 'Probá con el nombre o el teléfono.'
                  : 'Probá con un nombre, un teléfono, un número de pedido (#1024) o un producto.'}
              </div>
            )}
            {!buscando && datos.error && <div className="busca-estado is-error">No pudimos buscar en {dondeBusca}. Probá de nuevo en un momento.</div>}
            {clienteId && termino.length === 1 && alcance !== 'secciones' && <div className="busca-estado">Escribí una letra más para buscar en {dondeBusca}.</div>}
            {clienteId && !termino && alcance !== 'todo' && alcance !== 'secciones' && (
              <div className="busca-estado">
                <strong>Buscar en {datosAlcance?.label}</strong>
                {alcance === 'pedidos' ? 'Escribí el número (#1024), un producto o el nombre del cliente.'
                  : alcance === 'articulos' ? 'Escribí el nombre, el código, la marca o una etiqueta.'
                  : 'Escribí el nombre o el teléfono.'}
              </div>
            )}
          </div>
          <div className="busca-pie" aria-hidden="true">
            <span><kbd>↑</kbd><kbd>↓</kbd> Moverte</span>
            <span><kbd>Enter</kbd> Abrir</span>
            <span><kbd>Shift</kbd><kbd>Enter</kbd> Otra pestaña</span>
            {alcances.length > 0 && <span><kbd>Tab</kbd> Filtrar</span>}
            <span><kbd>Esc</kbd> Cerrar</span>
            {clienteId && <span className="busca-pie-tip">Tip: <b>#1024</b> Busca un Pedido</span>}
          </div>
        </div>
      )}
    </div>
  );
}
