import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useMatch } from 'react-router-dom';
import Icon from './Icon.jsx';
import { api } from '../lib/api.js';
import { useToast } from './Toasts.jsx';
import BarraSuperior, { useAsistente, DragonVivo } from './BarraSuperior.jsx';
import { useAuth } from '../lib/auth.jsx';
import { iniciales } from '../lib/format.js';
import { EventosContext, TIPOS_EVENTO, useEnVivo, useFuenteEventos } from '../lib/eventos.jsx';
import { AvisosProvider, useAvisos } from './Avisos.jsx';
import Tooltips from './Tooltips.jsx';

// Un solo menú para admin y cliente: el admin lo ve cuando entra a un Cliente
// puntual, el cliente siempre con el suyo. Para sumar una página, agregala acá
// (y la ruta en App.jsx). `contador` es la clave de GET /contadores que se
// muestra al lado; `alerta` lo pinta de rosado y `tono: 'info'` de celeste.
// `claves` son palabras extra para el buscador de arriba (BarraSuperior.jsx).
const GRUPOS = [
  { titulo: null, items: [
    { ruta: 'dashboard', label: 'Dashboard', icono: 'layoutDashboard', claves: 'inicio resumen hoy asistente ganancia rentabilidad roas ventas meta ads mercado pago' },
  ] },
  { titulo: 'Atención', items: [
    { ruta: 'chats', label: 'Chats', icono: 'messages', contador: 'chats', ayuda: 'esperan tu respuesta', claves: 'mensajes conversaciones whatsapp' },
    { ruta: 'atencion-humana', label: 'Atención Humana', icono: 'headset', contador: 'revision', ayuda: 'piden hablar con una persona', alerta: true, claves: 'persona humano revision pausado' },
    { ruta: 'reclamos', label: 'Reclamos', icono: 'flag', contador: 'escalamientos', ayuda: 'sin resolver', alerta: true, claves: 'escalamientos quejas problemas' },
    { ruta: 'consultas', label: 'Consultas', icono: 'messageQuestion', claves: 'preguntas' },
  ] },
  { titulo: 'Ventas', items: [
    { ruta: 'ventas-bot', label: 'Ventas del Bot', icono: 'tagSparkle', claves: 'links compra carrito shopify ventas' },
    { ruta: 'pedidos-shopify', label: 'Pedidos Shopify', icono: 'shoppingBag', claves: 'ordenes ventas compras' },
    { ruta: 'envios', label: 'Envíos', icono: 'truck', claves: 'seguimiento tracking guia correo despacho entrega' },
    { ruta: 'carritos-abandonados', label: 'Carritos Abandonados', icono: 'shoppingCart', claves: 'checkout recuperar email plantilla' },
    { ruta: 'articulos', label: 'Artículos', icono: 'package', claves: 'productos catalogo stock precios' },
  ] },
  { titulo: 'Configuración', items: [
    { ruta: 'configuracion-ia', label: 'Configuración IA', icono: 'sparkles', claves: 'negocio datos horario telefono alertas aprendizajes enseñar respuestas preguntas' },
    { ruta: 'integraciones', label: 'Integraciones', icono: 'plug', claves: 'shopify conectar' },
  ] },
];
const ITEMS = GRUPOS.flatMap(g => g.items);
const ADMIN = [
  { to: '/clientes', label: 'Clientes', icono: 'store', claves: 'negocios comercios alta' },
  { to: '/usuarios', label: 'Usuarios', icono: 'users', claves: 'cuentas accesos' },
  { to: '/logs', label: 'Logs', icono: 'terminal', claves: 'errores registros' },
];

// En el celular el menú pasa a una barra abajo: estas cuatro y "Más" con el resto.
const TABBAR = ['dashboard', 'chats', 'ventas-bot', 'articulos'];

const CLAVE_FIJO = 'portal.menuFijo';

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

// Revisión humana: cuando aparece un chat nuevo en revisión avisa con un toast
// (el título de la pestaña no lo muestra: los pendientes están en la barra de arriba).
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
}

// El menú viene contraído (solo íconos) y se despliega encima del contenido al
// pasar el mouse. El botón del pie lo deja fijo abierto; se recuerda en este navegador.
function useCompacto() {
  const [compacto, setCompacto] = useState(() => {
    try { return localStorage.getItem(CLAVE_FIJO) !== '1'; } catch { return true; }
  });
  const alternar = () => setCompacto(c => {
    try { localStorage.setItem(CLAVE_FIJO, c ? '1' : '0'); } catch { /* modo privado */ }
    return !c;
  });
  return [compacto, alternar];
}

// El número va con key={n}: al cambiar se vuelve a montar y hace el "pop".
function Contador({ n, alerta, tono, ayuda, className = 'sidebar-contador' }) {
  if (!n) return null;
  return (
    <span key={n} className={`${className} ${alerta ? 'is-alerta' : tono ? `is-${tono}` : ''}`} title={ayuda ? `${n} ${ayuda}` : undefined}>
      {n > 99 ? '99+' : n}
    </span>
  );
}

export default function Layout() {
  const { usuario, logout } = useAuth();
  const location = useLocation();
  const match = useMatch('/clientes/:clienteId/*');
  const idEnRuta = match ? parseInt(match.params.clienteId, 10) || null : null;
  const esAdmin = usuario.rol === 'admin';
  const clienteId = esAdmin ? idEnRuta : usuario.clienteId;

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
  const asistente = useAsistente(cliente, setCliente, clienteId);
  // Los chats que piden una persona ya están en la campanita como Atención Humana.
  const { avisos, contexto: avisosContexto } = useAvisos(clienteId, location.pathname);

  // Un usuario cliente solo entra a su propio negocio.
  if (!esAdmin && idEnRuta && idEnRuta !== usuario.clienteId) return <Navigate to="/" replace />;

  const enAdmin = esAdmin && !idEnRuta;
  const base = clienteId ? `/clientes/${clienteId}` : null;
  // Todo el portal va "de noche" (paleta Laca, sección "Tema noche" de styles.css).
  // El Dashboard tiene su diseño propio; el resto lleva además `vista-laca`, con los
  // arreglos de los colores fijos que quedaban de la paleta vieja.
  const esDashboard = Boolean(base) && /^\/clientes\/\d+\/(inicio|dashboard)\/?$/.test(location.pathname);
  // `contador` puede ser una clave o varias (se suman).
  const numero = i => (i.contador && contadores ? [].concat(i.contador).reduce((s, k) => s + (contadores[k] || 0), 0) : 0);
  const nombreNegocio = cliente?.razonSocial || (esAdmin ? null : usuario.razonSocial);
  // Lo que encuentra el buscador de arriba (además de chats y artículos).
  const secciones = [
    ...(base ? GRUPOS.flatMap(g => g.items.map(i => ({ ...i, to: `${base}/${i.ruta}`, grupo: g.titulo || 'Principal' }))) : []),
    ...(esAdmin ? ADMIN.map(i => ({ ...i, grupo: 'Administración' })) : []),
  ];

  return (
    <ClienteContext.Provider value={{ cliente, setCliente, recargarCliente }}>
      <div className={`app-shell ${compacto ? 'is-compacto' : ''} ${clienteId ? 'con-tabbar' : ''} tema-noche ${esDashboard ? '' : 'vista-laca'}`}>
        {/* La firma va fija arriba a la izquierda, como parte de la barra de arriba:
            no se mueve al contraer o desplegar el menú. */}
        <Link to="/" className="marco-marca" aria-label="Ryu Hub, ir al inicio">
          <DragonVivo className="sidebar-dragon" />
          <span className="sidebar-palabra" aria-hidden="true"><b>Ryu</b><i>Hub</i></span>
          <span className="sidebar-kanji" lang="ja" aria-hidden="true">竜</span>
        </Link>

        <aside className={`sidebar ${clienteId ? 'con-cliente' : ''}`}>

          {/* El negocio que se está viendo (el estado del asistente va en la barra de arriba). */}
          {clienteId && (
            <div className="sidebar-negocio">
              <Link to={`${base}/configuracion-ia`} className="sidebar-negocio-link"
                    aria-label={`${nombreNegocio || 'Tu negocio'} · Ver Configuración IA`}>
                <span className="sidebar-negocio-avatar">
                  {nombreNegocio ? iniciales(nombreNegocio) : '…'}
                </span>
                <span className="sidebar-negocio-texto">
                  <strong>{nombreNegocio || 'Cargando…'}</strong>
                  <small>{esAdmin ? 'Negocio que estás viendo' : 'Ver Mi Negocio'}</small>
                </span>
              </Link>
              {esAdmin && (
                <Link to="/clientes" className="sidebar-negocio-salir" title="Volver a la lista de clientes" aria-label="Volver a la lista de clientes">
                  <Icon name="x" />
                </Link>
              )}
            </div>
          )}

          {esAdmin && (
            <div className="sidebar-admin">
              <div className="sidebar-section">Administración</div>
              <nav className="sidebar-nav" aria-label="Administración">
                {ADMIN.map(i => (
                  <NavLink key={i.to} to={i.to} end={i.to === '/clientes'}
                           className={i.to === '/clientes' ? () => (enAdmin && location.pathname.startsWith('/clientes') ? 'active' : '') : undefined}>
                    <span className="sidebar-icono"><Icon name={i.icono} /></span><span className="label">{i.label}</span>
                  </NavLink>
                ))}
              </nav>
            </div>
          )}

          {clienteId && GRUPOS.map(g => (
            <div key={g.titulo || 'principal'} className="sidebar-grupo">
              {g.titulo && <div className="sidebar-section">{g.titulo}</div>}
              <nav className="sidebar-nav" aria-label={g.titulo || 'Principal'}>
                {g.items.map(i => {
                  const n = numero(i);
                  return (
                    <NavLink key={i.ruta} to={`${base}/${i.ruta}`} aria-label={n ? `${i.label} · ${n} ${i.ayuda}` : undefined}>
                      <span className="sidebar-icono">
                        <Icon name={i.icono} />
                        {n > 0 && <span className={`sidebar-punto ${i.alerta ? 'is-alerta' : i.tono ? `is-${i.tono}` : ''}`} />}
                      </span>
                      <span className="label">{i.label}</span>
                      <Contador n={n} alerta={i.alerta} tono={i.tono} ayuda={i.ayuda} />
                    </NavLink>
                  );
                })}
              </nav>
            </div>
          ))}

          <button type="button" className="sidebar-colapsar" onClick={alternarCompacto} aria-pressed={!compacto}
            data-ayuda={compacto ? 'El menú queda abierto siempre' : 'El menú se contrae y se abre al pasar el mouse'}>
            <span className="sidebar-colapsar-icono"><Icon name="panelLeft" /></span>
            <span className="sidebar-colapsar-texto">Dejar abierto</span>
            <span className="sidebar-colapsar-switch" aria-hidden="true" />
          </button>
        </aside>

        <div className="app-columna">
          <BarraSuperior secciones={secciones} clienteId={clienteId} base={base} cliente={cliente} nombreNegocio={nombreNegocio}
                         asistente={asistente} contadores={contadores} avisos={avisos} usuario={usuario} esAdmin={esAdmin}
                         logout={logout} pathname={location.pathname} />
          <main className="main" key={location.pathname}>
            <EventosContext.Provider value={fuenteEventos}><AvisosProvider value={avisosContexto}><Outlet /></AvisosProvider></EventosContext.Provider>
          </main>
        </div>

        <Tooltips />

        {clienteId && (
          <BarraCelular base={base} numero={numero} pathname={location.pathname}
                        masAbierto={masAbierto} setMasAbierto={setMasAbierto} esAdmin={esAdmin} logout={logout} />
        )}
      </div>
    </ClienteContext.Provider>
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
                <Contador n={numero(i)} alerta={i.alerta} tono={i.tono} className="tabbar-contador" />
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
                  <Contador n={numero(i)} alerta={i.alerta} tono={i.tono} />
                </NavLink>
              ))}
              {esAdmin && (
                <NavLink to="/clientes" end>
                  <Icon name="store" />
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
