import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import { api } from '../lib/api.js';
import { useAvisar, useToast } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { useAuth } from '../lib/auth.jsx';
import { iniciales, numero } from '../lib/format.js';
import { EventosContext, TIPOS_EVENTO, useEnVivo, useFuenteEventos } from '../lib/eventos.jsx';

// Un solo menú para admin y cliente: el admin lo ve con el Cliente que eligió
// (selector arriba del menú), el cliente siempre con el suyo. Las rutas no
// llevan el Cliente (/chats, no /clientes/3/chats): ver useClienteId(). Para sumar una página, agregala acá
// (y la ruta en App.jsx). `contador` es la clave de GET /contadores que se
// muestra al lado; `alerta` lo pinta de rojo.
const GRUPOS = [
  { titulo: null, items: [
    { ruta: 'inicio', label: 'Inicio', icono: 'home' },
    { ruta: 'dashboard', label: 'Dashboard', icono: 'barChart' },
  ] },
  { titulo: 'Atención', items: [
    { ruta: 'chats', label: 'Chats', icono: 'message', contador: 'chats', ayuda: 'esperan tu respuesta' },
    { ruta: 'atencion-humana', label: 'Atención Humana', icono: 'user', contador: 'revision', ayuda: 'piden hablar con una persona', alerta: true },
    { ruta: 'reclamos', label: 'Reclamos', icono: 'alertTriangle', contador: 'escalamientos', ayuda: 'sin resolver', alerta: true },
    { ruta: 'consultas', label: 'Consultas', icono: 'search' },
  ] },
  { titulo: 'Ventas', items: [
    { ruta: 'ventas-bot', label: 'Ventas del Bot', icono: 'bot' },
    { ruta: 'pedidos-shopify', label: 'Pedidos Shopify', icono: 'shoppingBag' },
    { ruta: 'tiendas', label: 'Tiendanube y ML', icono: 'trendingUp' },
    { ruta: 'envios', label: 'Envíos', icono: 'truck' },
    { ruta: 'carritos-abandonados', label: 'Carritos Abandonados', icono: 'shoppingCart' },
    { ruta: 'articulos', label: 'Artículos', icono: 'package' },
  ] },
  { titulo: 'Configuración', items: [
    { ruta: 'configuracion-ia', label: 'Configuración IA', icono: 'sparkles' },
    { ruta: 'integraciones', label: 'Integraciones', icono: 'plug' },
    { ruta: 'plantillas', label: 'Plantillas', icono: 'fileText' },
    { ruta: 'campanias', label: 'Campañas', icono: 'megaphone' },
    { ruta: 'formularios', label: 'Formularios', icono: 'list' },
  ] },
];
const ITEMS = GRUPOS.flatMap(g => g.items);

// En el celular el menú pasa a una barra abajo: estas cuatro y "Más" con el resto.
const TABBAR = ['inicio', 'chats', 'ventas-bot', 'articulos'];

const CLAVE_COMPACTO = 'portal.menuCompacto';

// Datos del Cliente que se está viendo (nombre y estado del bot): los usan el
// menú y varias páginas. setCliente permite actualizarlo sin volver a pedirlo
// (por ejemplo al prender o apagar el bot en Configuración IA).
const ClienteContext = createContext({ cliente: null, setCliente: () => {}, recargarCliente: () => {} });

export function useCliente() {
  return useContext(ClienteContext);
}

// Números al lado de Chats, Reclamos y Pedidos (y los chats en revisión
// humana). Se piden al entrar, al cambiar de página y cada vez que el servidor
// avisa que algo cambió (lib/eventos.jsx).
function useContadores(clienteId, pathname, fuente) {
  const [contadores, setContadores] = useState(null);
  const actual = useRef(clienteId);
  actual.current = clienteId;
  // Si salen dos pedidos seguidos, solo vale la respuesta del último (una más
  // vieja que llega tarde no pisa los números nuevos).
  const secuencia = useRef(0);
  const pedir = useCallback(async () => {
    if (!clienteId) return;
    const mio = ++secuencia.current;
    try {
      const c = await api(`/clientes/${clienteId}/contadores`);
      if (actual.current === clienteId && mio === secuencia.current) setContadores({ ...c, clienteId });
    } catch { /* sin red: se reintenta con el próximo aviso */ }
  }, [clienteId]);
  useEffect(() => {
    if (!clienteId) { setContadores(null); return; }
    pedir();
  }, [clienteId, pathname, pedir]);
  // Al cambiar de Cliente (admin), los números del anterior no se muestran.
  useEffect(() => { setContadores(null); }, [clienteId]);
  useEnVivo(TIPOS_EVENTO, pedir, { fuente });
  return contadores;
}

// Revisión humana: cuando aparece un chat nuevo en revisión avisa con un toast,
// y mientras haya alguno el título de la pestaña lo muestra (se ve aunque estés
// en otra pestaña).
function useAvisoRevision(contadores) {
  const toast = useToast();
  const anterior = useRef(null);
  const n = contadores?.revision || 0;
  useEffect(() => {
    if (contadores == null) return;
    // Cambió el Cliente que se está viendo: no es "un chat nuevo", es otro negocio.
    if (anterior.current?.clienteId !== contadores.clienteId) {
      anterior.current = { clienteId: contadores.clienteId, n };
      return;
    }
    if (n > anterior.current.n) {
      const nuevos = n - anterior.current.n;
      toast('warning', nuevos === 1 ? 'Un Chat Pidió Hablar Con Una Persona' : `${nuevos} Chats Pidieron Hablar Con Una Persona`);
    }
    anterior.current.n = n;
  }, [contadores, n, toast]);
  useEffect(() => {
    const limpio = document.title.replace(/^\(\d+\) ⚠ /, '');
    document.title = n ? `(${n}) ⚠ ${limpio}` : limpio;
  });
}

// Menú angosto (solo íconos). Se recuerda en este navegador.
function useCompacto() {
  const [compacto, setCompacto] = useState(() => {
    try { return localStorage.getItem(CLAVE_COMPACTO) === '1'; } catch { return false; }
  });
  const alternar = () => setCompacto(c => {
    try { localStorage.setItem(CLAVE_COMPACTO, c ? '0' : '1'); } catch { /* modo privado */ }
    return !c;
  });
  return [compacto, alternar];
}

// El número va con key={n}: al cambiar se vuelve a montar y hace el "pop".
function Contador({ n, alerta, ayuda, className = 'sidebar-contador' }) {
  if (!n) return null;
  return (
    <span key={n} className={`${className} ${alerta ? 'is-alerta' : ''}`} title={ayuda ? `${n} ${ayuda}` : undefined}>
      {n > 99 ? '99+' : n}
    </span>
  );
}

export default function Layout() {
  const { usuario, logout, clienteId } = useAuth();
  const location = useLocation();
  const esAdmin = usuario.rol === 'admin';

  const [cliente, setCliente] = useState(null);
  const recargarCliente = useCallback(() => {
    if (!clienteId) return;
    api(`/clientes/${clienteId}`).then(d => setCliente(d.cliente)).catch(() => {});
  }, [clienteId]);

  useEffect(() => {
    setCliente(c => (c && c.id === clienteId ? c : null));
    recargarCliente();
  }, [clienteId, recargarCliente]);

  const [compacto, alternarCompacto] = useCompacto();
  const [masAbierto, setMasAbierto] = useState(false);

  // Al cambiar de página, arriba de todo (como cuando se recargaba) y se cierra "Más".
  useEffect(() => { window.scrollTo(0, 0); setMasAbierto(false); }, [location.pathname]);

  const fuenteEventos = useFuenteEventos(clienteId);
  const contadores = useContadores(clienteId, location.pathname, fuenteEventos);
  useAvisoRevision(contadores);

  const base = '';
  // `contador` puede ser una clave o varias (se suman).
  const numero = i => (i.contador && contadores ? [].concat(i.contador).reduce((s, k) => s + (contadores[k] || 0), 0) : 0);
  const nombreNegocio = cliente?.razonSocial || (esAdmin ? null : usuario.razonSocial);

  return (
    <ClienteContext.Provider value={{ cliente, setCliente, recargarCliente }}>
      <div className={`app-shell ${compacto ? 'is-compacto' : ''} ${clienteId ? 'con-tabbar' : ''}`}>
        <aside className={`sidebar ${clienteId ? 'con-cliente' : ''}`}>
          <Link to="/" className="sidebar-brand" data-tip="Portal de Clientes">
            <span className="brand-mark"><Icon name="bot" /></span>
            <span className="brand-text"><strong>Portal de Clientes</strong><small>Tu asistente de ventas</small></span>
          </Link>

          {/* El negocio que se está viendo y, debajo, el widget con el estado del bot. */}
          {clienteId && (
            <div className="sidebar-negocio">
              <Link to={`${base}/configuracion-ia`} className="sidebar-negocio-link"
                    data-tip={nombreNegocio || 'Tu negocio'}
                    title={compacto ? undefined : `${nombreNegocio || 'Tu negocio'} · Ver Configuración IA`}>
                <span className="sidebar-negocio-avatar">
                  {nombreNegocio ? iniciales(nombreNegocio) : '…'}
                </span>
                <span className="sidebar-negocio-texto">
                  <small>{esAdmin ? 'Negocio' : 'Tu negocio'}</small>
                  <strong>{nombreNegocio || 'Cargando…'}</strong>
                </span>
              </Link>
              {esAdmin && <SelectorCliente clienteId={clienteId} />}
            </div>
          )}
          {esAdmin && !clienteId && (
            <div className="sidebar-negocio">
              <Link to="/admin/clientes" className="sidebar-negocio-link" data-tip="Elegí un cliente">
                <span className="sidebar-negocio-avatar"><Icon name="briefcase" /></span>
                <span className="sidebar-negocio-texto"><small>Negocio</small><strong>Elegí un cliente</strong></span>
              </Link>
              <SelectorCliente clienteId={null} />
            </div>
          )}

          {clienteId && <WidgetBot cliente={cliente} setCliente={setCliente} clienteId={clienteId} />}

          {clienteId && GRUPOS.map(g => (
            <div key={g.titulo || 'principal'} className="sidebar-grupo">
              {g.titulo && <div className="sidebar-section">{g.titulo}</div>}
              <nav className="sidebar-nav">
                {g.items.map(i => {
                  const n = numero(i);
                  return (
                    <NavLink key={i.ruta} to={`${base}/${i.ruta}`} data-tip={n ? `${i.label} · ${n} ${i.ayuda}` : i.label}>
                      <span className="sidebar-icono">
                        <Icon name={i.icono} />
                        {n > 0 && <span className={`sidebar-punto ${i.alerta ? 'is-alerta' : ''}`} />}
                      </span>
                      <span className="label">{i.label}</span>
                      <Contador n={n} alerta={i.alerta} ayuda={i.ayuda} />
                    </NavLink>
                  );
                })}
              </nav>
            </div>
          ))}

          {/* Administración (solo Ryu): debajo del menú del negocio, para que no se mezclen. */}
          {esAdmin && (
            <div className="sidebar-admin">
              <div className="sidebar-section">Administración</div>
              <nav className="sidebar-nav">
                <NavLink to="/admin/clientes" data-tip="Clientes">
                  <span className="sidebar-icono"><Icon name="briefcase" /></span><span className="label">Clientes</span>
                </NavLink>
                <NavLink to="/admin/usuarios" data-tip="Usuarios">
                  <span className="sidebar-icono"><Icon name="users" /></span><span className="label">Usuarios</span>
                </NavLink>
                <NavLink to="/admin/logs" data-tip="Logs">
                  <span className="sidebar-icono"><Icon name="list" /></span><span className="label">Logs</span>
                </NavLink>
              </nav>
            </div>
          )}

          <button type="button" className="sidebar-colapsar" onClick={alternarCompacto}
                  data-tip="Expandir menú" aria-label={compacto ? 'Expandir menú' : 'Contraer menú'} aria-pressed={compacto}>
            <Icon name="panelLeft" /><span>Contraer menú</span>
          </button>

          <div className="sidebar-footer">
            <span className="avatar">{iniciales(usuario.email)}</span>
            <div className="sidebar-user">
              <strong>{usuario.email}</strong>
              <span>{esAdmin ? 'Administrador' : 'Usuario del negocio'}</span>
            </div>
            <button type="button" className="btn-logout" data-tip="Salir" aria-label="Salir" onClick={logout}>
              <Icon name="logOut" />
            </button>
          </div>
        </aside>

        {/* Con key: al cambiar de página o de Cliente (admin) la pantalla arranca de cero. */}
        <main className="main" key={`${location.pathname}|${clienteId ?? ''}`}>
          {clienteId && <AvisoRevision base={base} contadores={contadores} />}
          <EventosContext.Provider value={fuenteEventos}><Outlet /></EventosContext.Provider>
        </main>

        {clienteId && (
          <BarraCelular base={base} numero={numero} pathname={location.pathname}
                        masAbierto={masAbierto} setMasAbierto={setMasAbierto} esAdmin={esAdmin} logout={logout} />
        )}
      </div>
    </ClienteContext.Provider>
  );
}

// ── Selector de Cliente (admin) ─────────────────────────────────────────────

// Al lado del nombre del negocio: el admin busca y cambia de Cliente sin pasar
// por la lista. El elegido queda en su sesión (POST /admin/cliente-activo).
function SelectorCliente({ clienteId }) {
  const { elegirCliente } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const avisar = useAvisar();
  const [abierto, setAbierto] = useState(false);
  const [lista, setLista] = useState(null);
  const [q, setQ] = useState('');
  const caja = useRef(null);

  useEffect(() => {
    if (!abierto) return undefined;
    if (!lista) {
      api('/usuarios/clientes-activos')
        .then(d => setLista(d.clientes || []))
        .catch(err => { avisar(err); setAbierto(false); });
    }
    const fuera = e => { if (caja.current && !caja.current.contains(e.target)) setAbierto(false); };
    const esc = e => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('mousedown', fuera);
    window.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fuera); window.removeEventListener('keydown', esc); };
  }, [abierto, lista, avisar]);

  const elegir = async id => {
    setAbierto(false);
    setQ('');
    if (id === clienteId) return;
    try {
      await elegirCliente(id);
      // Desde Administración (o desde un artículo puntual) se va al Inicio del
      // negocio; en cualquier otra pantalla se queda, ahora con el otro Cliente.
      if (location.pathname.startsWith('/admin') || location.pathname.startsWith('/articulos/')) navigate('/inicio');
    } catch (err) { avisar(err); }
  };

  const filtro = q.trim().toLowerCase();
  const visibles = (lista || []).filter(c => !filtro || (c.razonSocial || '').toLowerCase().includes(filtro));

  return (
    <div className="selector-cliente" ref={caja}>
      <button type="button" className="sidebar-negocio-salir" onClick={() => setAbierto(a => !a)}
              title="Cambiar de cliente" aria-label="Cambiar de cliente" aria-expanded={abierto}>
        <Icon name="refresh" />
      </button>
      {abierto && (
        <div className="selector-cliente-menu" role="dialog" aria-label="Elegir cliente">
          <input className="form-control" autoFocus placeholder="Buscar cliente…" value={q}
                 onChange={e => setQ(e.target.value)}
                 onKeyDown={e => { if (e.key === 'Enter' && visibles[0]) elegir(visibles[0].id); }} />
          <div className="selector-cliente-lista">
            {!lista && <span className="selector-cliente-vacio">Cargando…</span>}
            {lista && !visibles.length && <span className="selector-cliente-vacio">Sin resultados</span>}
            {visibles.map(c => (
              <button type="button" key={c.id} className={c.id === clienteId ? 'is-activo' : ''} onClick={() => elegir(c.id)}>
                <span className="selector-cliente-avatar">{iniciales(c.razonSocial || '?')}</span>
                <span className="selector-cliente-nombre">{c.razonSocial}</span>
              </button>
            ))}
          </div>
          <Link to="/admin/clientes" className="selector-cliente-todos" onClick={() => setAbierto(false)}>Ver todos los clientes</Link>
        </div>
      )}
    </div>
  );
}

// ── Widget del bot ──────────────────────────────────────────────────────────

// Abajo del menú: estado del asistente con un interruptor para prenderlo o
// apagarlo sin ir a Configuración IA. Apagarlo pide confirmación porque deja de
// responder a todos los chats.
function WidgetBot({ cliente, setCliente, clienteId }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const [guardando, setGuardando] = useState(false);
  const on = cliente?.botActivo !== false;

  const alternar = async () => {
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
  };

  const estado = !cliente ? 'is-cargando' : on ? 'is-on' : 'is-off';
  const tip = !cliente ? 'Asistente' : on ? 'Asistente respondiendo · tocá para apagar' : 'Asistente apagado · tocá para prender';

  return (
    <div className={`widget-bot ${estado}`}>
      <div className="widget-bot-cabeza">
        <span className="widget-bot-icono"><Icon name="bot" /></span>
        <span className="widget-bot-texto">
          <strong>Asistente IA</strong>
          <small><i className="widget-bot-dot" aria-hidden="true" />{!cliente ? 'Cargando…' : on ? 'Respondiendo' : 'Apagado'}</small>
        </span>
      </div>
      <button type="button" className="widget-bot-boton" role="switch" aria-checked={on}
              aria-label={on ? 'Apagar el asistente' : 'Prender el asistente'} data-tip={tip}
              disabled={!cliente || guardando} onClick={alternar}>
        <span className="widget-bot-boton-icono"><Icon name="power" /></span>
        <span className="widget-bot-boton-texto">{guardando ? 'Guardando…' : on ? 'Apagar' : 'Encender'}</span>
        <span className="widget-bot-switch" aria-hidden="true"><i /></span>
      </button>
    </div>
  );
}

// ── Aviso de revisión humana ────────────────────────────────────────────────

// Franja arriba de cada página mientras haya chats donde el bot se pausó porque
// pidieron una persona o insultaron. Con uno solo lleva directo a ese chat.
function AvisoRevision({ base, contadores }) {
  const n = contadores?.revision || 0;
  if (!n) return null;
  const chats = contadores.revisionChats || [];
  const unico = n === 1 && chats[0];
  const destino = unico ? `${base}/atencion-humana?chat=${encodeURIComponent(chats[0].userId)}` : `${base}/atencion-humana`;
  return (
    <div className="aviso-revision" role="alert">
      <span className="aviso-revision-icono"><Icon name="alertTriangle" /></span>
      <div className="aviso-revision-texto">
        <strong>{n === 1 ? 'Un chat pidió hablar con una persona' : `${n} chats pidieron hablar con una persona`}</strong>
        <span>
          {unico
            ? `${chats[0].nombre || numero(chats[0].userId)}: ${chats[0].motivo || 'pidió hablar con una persona'}. El bot está pausado ahí.`
            : 'Pidieron hablar con una persona o insultaron. El bot está pausado en esos chats.'}
        </span>
      </div>
      <Link to={destino} className="btn btn-sm aviso-revision-btn">{unico ? 'Ir al chat' : 'Ver chats'} <Icon name="arrowRight" /></Link>
    </div>
  );
}

// ── Celular: barra inferior y hoja "Más" ────────────────────────────────────

function BarraCelular({ base, numero, pathname, masAbierto, setMasAbierto, esAdmin, logout }) {
  const resto = ITEMS.filter(i => !TABBAR.includes(i.ruta));
  const masActivo = resto.some(i => pathname.startsWith(`${base}/${i.ruta}`));
  const alertaMas = resto.some(i => numero(i) > 0);

  useEffect(() => {
    if (!masAbierto) return undefined;
    const cerrar = e => { if (e.key === 'Escape') setMasAbierto(false); };
    window.addEventListener('keydown', cerrar);
    return () => window.removeEventListener('keydown', cerrar);
  }, [masAbierto, setMasAbierto]);

  return (
    <>
      <nav className="tabbar" aria-label="Menú principal">
        {TABBAR.map(ruta => {
          const i = ITEMS.find(x => x.ruta === ruta);
          return (
            <NavLink key={ruta} to={`${base}/${ruta}`}>
              <span className="tabbar-icono">
                <Icon name={i.icono} />
                <Contador n={numero(i)} alerta={i.alerta} className="tabbar-contador" />
              </span>
              <span>{i.label}</span>
            </NavLink>
          );
        })}
        <button type="button" className={masActivo || masAbierto ? 'active' : ''} onClick={() => setMasAbierto(true)}
                aria-haspopup="dialog" aria-expanded={masAbierto}>
          <span className="tabbar-icono">
            <Icon name="grid" />
            {alertaMas && <span className="tabbar-punto" />}
          </span>
          <span>Más</span>
        </button>
      </nav>

      {masAbierto && (
        <>
          <div className="hoja-fondo" onClick={() => setMasAbierto(false)} />
          <div className="hoja" role="dialog" aria-label="Más secciones">
            <span className="hoja-agarre" />
            <div className="hoja-grilla">
              {resto.map(i => (
                <NavLink key={i.ruta} to={`${base}/${i.ruta}`}>
                  <Icon name={i.icono} />
                  {i.label}
                  <Contador n={numero(i)} alerta={i.alerta} />
                </NavLink>
              ))}
              {esAdmin && (
                <NavLink to="/admin/clientes">
                  <Icon name="briefcase" />
                  Clientes
                </NavLink>
              )}
            </div>
            <button type="button" className="hoja-salir" onClick={logout}>
              <Icon name="logOut" /> Salir
            </button>
          </div>
        </>
      )}
    </>
  );
}
