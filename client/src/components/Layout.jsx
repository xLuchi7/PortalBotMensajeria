import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import { api } from '../lib/api.js';
import { useAvisar, useToast } from './Toasts.jsx';
import BarraSuperior, { useAsistente, DragonVivo } from './BarraSuperior.jsx';
import { useAuth } from '../lib/auth.jsx';
import { iniciales } from '../lib/format.js';
import { urlLogo } from '../lib/imagen.js';
import { EventosContext, TIPOS_EVENTO, useEnVivo, useFuenteEventos } from '../lib/eventos.jsx';
import { AvisosProvider, useAvisos } from './Avisos.jsx';
import Tooltips from './Tooltips.jsx';
import { useEscalaPantalla } from '../lib/escala.js';
import { moduloDePantalla, nivelDe, puedeVerPantalla, primeraPantalla, VER, TOTAL } from '../lib/permisos.js';

// Un solo menú para admin y cliente: el admin lo ve con el Cliente que eligió
// (selector arriba del menú), el cliente siempre con el suyo. Las rutas no
// llevan el Cliente (/chats, no /clientes/3/chats): ver useClienteId(). Para sumar una página, agregala acá
// (y la ruta en App.jsx). `contador` es la clave de GET /contadores que se
// muestra al lado; `alerta` lo pinta de rosado y `tono: 'info'` de celeste.
// `claves` son palabras extra para el buscador de arriba (BarraSuperior.jsx).
const GRUPOS = [
  { titulo: null, items: [
    { ruta: 'dashboard', label: 'Dashboard', icono: 'layoutDashboard', claves: 'inicio resumen hoy asistente ganancia rentabilidad roas ventas meta ads mercado pago' },
  ] },
  { titulo: 'Atención', icono: 'inbox', items: [
    { ruta: 'chats', label: 'Chats', icono: 'messages', contador: 'chats', ayuda: 'esperan tu respuesta', claves: 'mensajes conversaciones whatsapp' },
    { ruta: 'atencion-humana', label: 'Atención Humana', icono: 'headset', contador: 'revision', ayuda: 'piden hablar con una persona', alerta: true, claves: 'persona humano revision pausado' },
    { ruta: 'reclamos', label: 'Reclamos', icono: 'flag', contador: 'escalamientos', ayuda: 'sin resolver', alerta: true, claves: 'escalamientos quejas problemas' },
    { ruta: 'consultas', label: 'Consultas', icono: 'messageQuestion', claves: 'preguntas' },
  ] },
  { titulo: 'Ventas', icono: 'ventas', items: [
    // Reporte de todo lo vendido. Las pantallas de detalle (Ventas del Bot, Pedidos
    // Shopify, Tiendanube y ML, Envíos, Carritos) salieron del menú: se abren desde
    // "Ver detalle" del reporte y, estando en ellas, el ítem Ventas queda encendido.
    { ruta: 'ventas', label: 'Ventas', icono: 'trendingUp', subrutas: ['ventas-bot', 'pedidos-shopify', 'tiendas', 'envios', 'carritos-abandonados'],
      claves: 'reporte resumen bot links compra pedidos shopify ordenes tiendanube mercado libre ml envios seguimiento carritos abandonados recuperar' },
    { ruta: 'facturas', label: 'Facturas', icono: 'receipt', subrutas: ['facturas/configuracion'],
      claves: 'facturar factura electronica arca afip cae comprobantes nota de credito anular masivo' },
    { ruta: 'articulos', label: 'Artículos', icono: 'package', claves: 'productos catalogo stock precios' },
  ] },
  { titulo: 'Caja', icono: 'caja', items: [
    { ruta: 'caja', label: 'Flujo de Caja', icono: 'caja', claves: 'caja flujo gastos ingresos egresos plata saldo resultado finanzas contabilidad' },
    { ruta: 'caja/compras', label: 'Compras', icono: 'shoppingBag', claves: 'compras mercaderia proveedores stock deuda facturas de compra' },
    { ruta: 'caja/mensuales', label: 'Gastos Mensuales', icono: 'repeat', claves: 'gastos fijos mensuales alquiler sueldos servicios vencimientos pagar' },
  ] },
  { titulo: 'Publicidad', icono: 'difusion', items: [
    { ruta: 'meta-ads', label: 'Campañas Meta', icono: 'target', claves: 'meta ads facebook instagram anuncios publicidad gestor presupuesto pausar roas' },
    { ruta: 'meta-ads/lanzar', label: 'Lanzador', icono: 'rocket', claves: 'meta ads facebook instagram anuncios publicidad lanzar subir crear campaña' },
    { ruta: 'meta-ads/creativos', label: 'Creativos', icono: 'image', claves: 'meta ads facebook instagram anuncios imagenes videos vista previa biblioteca' },
    // Oculta del menú y del buscador por la revisión de Meta; la pantalla sigue andando
    // en /experiencia-web (se llega desde la tarjeta de Clarity en Integraciones).
    { ruta: 'experiencia-web', oculto: true, label: 'Experiencia Web', icono: 'mousePointer', claves: 'clarity microsoft friccion grabaciones mapa de calor rage clicks visitas tienda web comportamiento' },
  ] },
  { titulo: 'Configuración', icono: 'ajustes', items: [
    { ruta: 'configuracion', label: 'Configuración', icono: 'settings', claves: 'logo negocio marca imagen ajustes' },
    { ruta: 'configuracion-ia', label: 'Configuración IA', icono: 'sparkles', claves: 'negocio datos horario telefono alertas aprendizajes enseñar respuestas preguntas' },
    { ruta: 'configuracion-wsp', label: 'Configuración WSP', icono: 'messages', claves: 'whatsapp wsp menu bienvenida saludo opciones derivacion plantillas formularios' },
    { ruta: 'integraciones', label: 'Integraciones', icono: 'plug', claves: 'claude chatgpt gemini grok perplexity asistente ia mcp shopify conectar meta ads facebook mercado pago token whatsapp mail email tiendanube mercado libre tiktok google' },
    { ruta: 'plantillas', label: 'Plantillas', icono: 'fileText', claves: 'whatsapp mensajes meta aprobacion' },
    { ruta: 'campanias', label: 'Campañas', icono: 'megaphone', claves: 'envio masivo difusion marketing' },
    { ruta: 'formularios', label: 'Formularios', icono: 'list', contador: 'formularios', ayuda: 'respuestas sin atender', claves: 'flows whatsapp encuesta datos respuestas' },
    { ruta: 'saldo', label: 'Saldo de IA', icono: 'wallet', claves: 'tokens creditos recargar recarga consumo mercado pago claude asistente plata' },
    { ruta: 'usuarios', label: 'Usuarios', icono: 'users', claves: 'equipo perfiles permisos roles vendedor asistente accesos invitar' },
  ] },
];
const ITEMS = GRUPOS.flatMap(g => g.items);

// Pie de todas las pantallas: la firma de Ryu Hub (dragón + 竜) y el año.
function PieRyu() {
  return (
    <footer className="pie-ryu">
      <span className="pie-ryu-marca">
        <img src="/brand/ryu-dragon-medio.svg" alt="" width="18" height="18" />
        <span>Powered by <b>Ryu</b><i>Hub</i></span>
        <span className="pie-ryu-kanji" lang="ja" aria-hidden="true">竜</span>
      </span>
      <span className="pie-ryu-sep" aria-hidden="true">·</span>
      <span>© {new Date().getFullYear()} Ryu Hub</span>
    </footer>
  );
}
// Un ítem queda encendido también en sus `subrutas` (las pantallas de detalle que abre).
const enSubruta = (i, pathname) => (i.subrutas || []).some(r => pathname === `/${r}` || pathname.startsWith(`/${r}/`));
const claseNav = (i, pathname) => ({ isActive }) => (isActive || enSubruta(i, pathname) ? 'active' : undefined);
const ADMIN = [
  { to: '/admin/clientes', label: 'Clientes', icono: 'store', claves: 'negocios comercios alta' },
  { to: '/admin/usuarios', label: 'Usuarios', icono: 'users', claves: 'cuentas accesos' },
  { to: '/admin/logs', label: 'Logs', icono: 'terminal', claves: 'errores registros' },
];

// En el celular el menú pasa a una barra abajo: estas cuatro y "Más" con el resto.
const TABBAR = ['dashboard', 'chats', 'ventas', 'articulos'];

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
  useEnVivo([...TIPOS_EVENTO, 'formulario'], pedir, { fuente });
  return contadores;
}

// Revisión humana: cuando aparece un chat nuevo en revisión avisa con un toast
// (el título de la pestaña no lo muestra: los pendientes están en la barra de arriba).
// Saldo de IA para la pastilla de la barra (docs/FUNCIONES.md › Saldo de IA). Cada
// respuesta del bot lo baja: se vuelve a pedir con los avisos de mensaje (agrupados
// cada 5 s) y al acreditarse una recarga.
function useSaldo(clienteId, fuente) {
  const [saldo, setSaldo] = useState(null);
  const actual = useRef(clienteId);
  actual.current = clienteId;
  const pedir = useCallback(async () => {
    if (!clienteId) return;
    try {
      const s = await api(`/clientes/${clienteId}/saldo`);
      if (actual.current === clienteId) setSaldo(s);
    } catch { /* sin red o sin las tablas todavía: no se muestra */ }
  }, [clienteId]);
  useEffect(() => { setSaldo(null); pedir(); }, [pedir]);
  useEnVivo(['mensaje', 'saldo'], pedir, { fuente, esperaMs: 5000 });
  return saldo;
}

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
// Fijarlo o soltarlo es una View Transition: el contenido se acomoda de una vez al
// ancho nuevo y lo que se ve deslizarse es una foto (sin reacomodar textos y gráficos
// en cada cuadro, que era lo que se veía a los tirones). `moviendo` sostiene el menú
// desplegado mientras dura (durante la transición el navegador no ve el mouse encima)
// y hasta que el mouse se mueva, así no parpadea al soltarlo con el mouse encima.
// Va también con "reducir movimiento" (Windows con las animaciones apagadas lo activa
// y así se usa el portal): sin esto el contenido saltaba de golpe. Sin View
// Transitions anima el grid con CSS, como antes.
function useCompacto() {
  const [compacto, setCompacto] = useState(() => {
    try { return localStorage.getItem(CLAVE_FIJO) !== '1'; } catch { return true; }
  });
  const [moviendo, setMoviendo] = useState(false);
  const cambiar = () => setCompacto(c => {
    try { localStorage.setItem(CLAVE_FIJO, c ? '1' : '0'); } catch { /* modo privado */ }
    return !c;
  });
  const alternar = () => {
    if (!document.startViewTransition) { cambiar(); return; }
    // Para que el CSS sepa hacia dónde se corre el contenido (ver ::view-transition-new(contenido)).
    const raiz = document.documentElement;
    raiz.dataset.menuMueve = compacto ? 'fijar' : 'soltar';
    const vt = document.startViewTransition(() => flushSync(() => { setMoviendo(true); cambiar(); }));
    vt.finished.finally(() => {
      delete raiz.dataset.menuMueve;
      window.addEventListener('pointermove', () => setMoviendo(false), { once: true });
    });
  };
  return [compacto, alternar, moviendo];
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

// ── Grupos plegables del menú ───────────────────────────────────────────────

// Cada título (Atención, Ventas…) abre y cierra su grupo, y hay uno solo abierto a
// la vez (abrir otro cierra el anterior). El abierto se recuerda en este navegador; el
// grupo de la pantalla en la que está se abre solo al llegar (si después lo cierra,
// se respeta hasta que cambie de pantalla).
const CLAVE_GRUPO = 'portal.menuGrupo';
const GRUPO_INICIAL = 'Atención';

function grupoDe(pathname) {
  if (pathname.startsWith('/admin')) return 'Administración';
  const g = GRUPOS.find(x => x.items.some(i => [i.ruta, ...(i.subrutas || [])].some(r => pathname === `/${r}` || pathname.startsWith(`/${r}/`))));
  return g?.titulo || null;
}

// `cambio`: se pasó de un grupo abierto a otro. Durante ese momento el anterior se
// cierra rápido y recién después se abre el nuevo (clase `menu-cambiando` del menú),
// así lo de abajo sube una sola vez, suave, antes de que se despliegue lo nuevo.
function useGrupoAbierto(activo) {
  const [abierto, setAbierto] = useState(() => {
    try { const g = localStorage.getItem(CLAVE_GRUPO); return g === null ? GRUPO_INICIAL : g; } catch { return GRUPO_INICIAL; }
  });
  const [cambio, setCambio] = useState(false);
  const actual = useRef(abierto);
  const reloj = useRef(null);
  const elegir = useCallback(titulo => {
    const previo = actual.current;
    if (previo === titulo) return;
    actual.current = titulo;
    if (previo && titulo) {
      setCambio(true);
      clearTimeout(reloj.current);
      reloj.current = setTimeout(() => setCambio(false), 1200);
    }
    setAbierto(titulo);
    try { localStorage.setItem(CLAVE_GRUPO, titulo || ''); } catch { /* modo privado */ }
  }, []);
  useEffect(() => () => clearTimeout(reloj.current), []);
  useEffect(() => { if (activo) elegir(activo); }, [activo, elegir]);
  return { abierto, cambio, alternar: titulo => elegir(titulo === actual.current ? '' : titulo) };
}

// Un grupo del menú. Cerrado, el título muestra la suma de sus contadores para que
// los pendientes (reclamos, atención humana) no queden escondidos. Con el menú
// contraído se ven solo los padres: el título es su ícono, igual que una página, con
// el puntito si tiene pendientes, y el del grupo de la pantalla actual (`actual`)
// brilla como la página activa.
function GrupoMenu({ titulo, icono, items, grupos, actual = false, numero = () => 0, plegable = true, fila = 0 }) {
  const { pathname } = useLocation();
  const id = `menu-grupo-${(titulo || 'principal').normalize('NFD').replace(/[^\w]/g, '').toLowerCase()}`;
  const abierto = !titulo || !plegable || grupos.abierto === titulo;
  const conNumero = items.map(i => ({ i, n: numero(i) })).filter(x => x.n > 0);
  const total = conNumero.reduce((s, x) => s + x.n, 0);
  const alerta = conNumero.some(x => x.i.alerta);
  const tono = !alerta && conNumero.find(x => x.i.tono)?.i.tono;
  const aviso = total > 0 ? (alerta ? 'is-alerta' : tono ? `is-${tono}` : '') : null;
  const conTitulo = Boolean(titulo && plegable);

  return (
    <div className={`sidebar-grupo ${abierto ? 'is-abierto' : ''} ${conTitulo ? 'con-titulo' : ''}`} style={{ '--fila': fila }}>
      {titulo && (plegable ? (
        <button type="button" className={`sidebar-section is-plegable ${actual ? 'is-actual' : ''}`} aria-expanded={abierto} aria-controls={id}
                onClick={() => grupos.alternar(titulo)}>
          {icono && (
            <span className="sidebar-section-icono" aria-hidden="true">
              <span className="sidebar-icono">
                <Icon name={icono} />
                {aviso !== null && <span className={`sidebar-punto ${aviso}`} />}
              </span>
            </span>
          )}
          <span className="sidebar-section-texto">{titulo}</span>
          <span className="sidebar-section-cola">
            {!abierto && <Contador n={total} alerta={alerta} tono={tono} ayuda="pendientes" className="sidebar-contador sidebar-section-contador" />}
            <Icon name="chevronDown" className="sidebar-section-flecha" />
          </span>
        </button>
      ) : <div className="sidebar-section">{titulo}</div>)}
      <div className="sidebar-grupo-cuerpo" id={id} style={{ '--n': items.length }}>
        <nav className="sidebar-nav" aria-label={titulo || 'Principal'} inert={!abierto}>
          {items.map((i, idx) => {
            const n = numero(i);
            return (
              <NavLink key={i.clave} to={i.to} end={i.end} className={claseNav(i, pathname)} style={{ '--i': idx }} aria-label={n ? `${i.label} · ${n} ${i.ayuda}` : undefined}>
                {conTitulo && <span className="sidebar-nodo" />}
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
    </div>
  );
}

export default function Layout() {
  const { usuario, logout, clienteId, permisos, refrescarSesion } = useAuth();
  const location = useLocation();
  const esAdmin = usuario.rol === 'admin';
  useEscalaPantalla();

  const [cliente, setCliente] = useState(null);
  const recargarCliente = useCallback(() => {
    if (!clienteId) return;
    api(`/clientes/${clienteId}`).then(d => setCliente(d.cliente)).catch(() => {});
  }, [clienteId]);

  useEffect(() => {
    setCliente(c => (c && c.id === clienteId ? c : null));
    recargarCliente();
  }, [clienteId, recargarCliente]);

  const [compacto, alternarCompacto, menuMoviendo] = useCompacto();
  const grupoActual = grupoDe(location.pathname);
  const grupos = useGrupoAbierto(grupoActual);
  const [masAbierto, setMasAbierto] = useState(false);

  // Al cambiar de página, arriba de todo (como cuando se recargaba) y se cierra "Más".
  useEffect(() => { window.scrollTo(0, 0); setMasAbierto(false); }, [location.pathname]);

  const fuenteEventos = useFuenteEventos(clienteId);
  // Cambiaron perfiles o usuarios del negocio: el menú y los permisos se ponen al día.
  useEffect(() => fuenteEventos?.suscribir(e => { if (e.tipo === 'permisos') refrescarSesion(); }), [fuenteEventos, refrescarSesion]);
  const contadores = useContadores(clienteId, location.pathname, fuenteEventos);
  // El toast de "pidió hablar con una persona" solo a quien ve Atención Humana.
  useAvisoRevision(puedeVerPantalla(permisos, 'atencion-humana') ? contadores : null);
  const asistente = useAsistente(cliente, setCliente, clienteId);
  const saldo = useSaldo(clienteId, fuenteEventos);
  // Los chats que piden una persona ya están en la campanita como Atención Humana.
  const { avisos, contexto: avisosContexto } = useAvisos(clienteId, location.pathname);

  // Las rutas del negocio no llevan el Cliente (/chats): `base` queda vacío y los
  // links se arman igual (`${base}/chats`). Si hay o no Cliente lo dice clienteId.
  const base = '';
  // Todo el portal va "de noche" (paleta Laca, sección "Tema noche" de styles.css).
  // El Dashboard tiene su diseño propio; el resto lleva además `vista-laca`, con los
  // arreglos de los colores fijos que quedaban de la paleta vieja.
  const esDashboard = Boolean(clienteId) && /^\/(inicio|dashboard)\/?$/.test(location.pathname);
  // `contador` puede ser una clave o varias (se suman).
  const numero = i => (i.contador && contadores ? [].concat(i.contador).reduce((s, k) => s + (contadores[k] || 0), 0) : 0);
  const nombreNegocio = cliente?.razonSocial || (esAdmin ? null : usuario.razonSocial);
  // Logo del negocio (Configuración): solo cuando ya se sabe que es el de este Cliente.
  const logo = cliente?.id === clienteId ? urlLogo(clienteId, cliente.logoVersion) : null;
  // Solo las secciones que el perfil del usuario puede ver (lib/permisos.js).
  const visible = i => !i.oculto && puedeVerPantalla(permisos, i.ruta);
  const gruposVisibles = GRUPOS.map(g => ({ ...g, items: g.items.filter(visible) })).filter(g => g.items.length);
  const itemsDe = g => g.items.map(i => ({ ...i, clave: i.ruta, to: `${base}/${i.ruta}`, end: i.ruta === 'meta-ads' || i.ruta === 'caja' }));
  // Pantalla de solo lectura: el perfil la puede ver pero no cambiar.
  const moduloActual = clienteId ? moduloDePantalla(location.pathname) : null;
  const soloLectura = Boolean(moduloActual && moduloActual !== TOTAL && nivelDe(permisos, moduloActual) === VER);
  // Lo que encuentra el buscador de arriba (además de chats y artículos).
  const secciones = [
    ...(clienteId ? gruposVisibles.flatMap(g => g.items.map(i => ({ ...i, to: `${base}/${i.ruta}`, grupo: g.titulo || 'Principal' }))) : []),
    ...(esAdmin ? ADMIN.map(i => ({ ...i, grupo: 'Administración' })) : []),
  ];

  return (
    <ClienteContext.Provider value={{ cliente, setCliente, recargarCliente }}>
      <div className={`app-shell ${compacto ? 'is-compacto' : ''} ${menuMoviendo ? 'menu-moviendo' : ''} ${clienteId ? 'con-tabbar' : ''} ${usuario.embebido ? 'es-embebido' : ''} tema-noche ${esDashboard ? '' : 'vista-laca'}`}>
        {/* La firma va fija arriba a la izquierda, como parte de la barra de arriba:
            no se mueve al contraer o desplegar el menú. */}
        <Link to="/" className="marco-marca" aria-label="Ryu Hub, ir al inicio">
          <DragonVivo className="sidebar-dragon" />
          <span className="sidebar-palabra" aria-hidden="true"><b>Ryu</b><i>Hub</i></span>
          <span className="sidebar-kanji" lang="ja" aria-hidden="true">竜</span>
        </Link>

        <aside className={`sidebar ${clienteId ? 'con-cliente' : ''} ${grupos.cambio ? 'menu-cambiando' : ''}`}>

          {/* El negocio que se está viendo (el estado del asistente va en la barra de arriba). */}
          {clienteId && (
            <div className="sidebar-negocio">
              <Link to={visible({ ruta: 'configuracion-ia' }) ? `${base}/configuracion-ia` : primeraPantalla(permisos)} className="sidebar-negocio-link"
                    aria-label={`${nombreNegocio || 'Tu negocio'} · Ver Configuración IA`}>
                <span className={`sidebar-negocio-avatar ${logo ? 'con-logo' : ''}`}>
                  {logo ? <img src={logo} alt="" /> : nombreNegocio ? iniciales(nombreNegocio) : '…'}
                </span>
                <span className="sidebar-negocio-texto">
                  <strong>{nombreNegocio || 'Cargando…'}</strong>
                  <small>{esAdmin ? 'Negocio que estás viendo' : usuario.perfilNombre || 'Ver Mi Negocio'}</small>
                </span>
              </Link>
              {esAdmin && <SelectorCliente clienteId={clienteId} />}
            </div>
          )}
          {esAdmin && !clienteId && (
            <div className="sidebar-negocio">
              <Link to="/admin/clientes" className="sidebar-negocio-link" aria-label="Elegí un cliente">
                <span className="sidebar-negocio-avatar"><Icon name="store" /></span>
                <span className="sidebar-negocio-texto"><strong>Elegí un cliente</strong><small>Negocio</small></span>
              </Link>
              <SelectorCliente clienteId={null} />
            </div>
          )}

          {/* Orden: Dashboard (el grupo sin título) arriba de todo, después Administración
              (solo Ryu) y los grupos del negocio. Sin negocio elegido, Administración es
              lo único que hay, así que no se pliega. */}
          {clienteId && gruposVisibles.filter(g => !g.titulo).map(g => (
            <GrupoMenu key="principal" titulo={null} grupos={grupos} numero={numero} items={itemsDe(g)} fila={1} />
          ))}

          {esAdmin && (
            <GrupoMenu titulo="Administración" icono="key" actual={grupoActual === 'Administración'} plegable={Boolean(clienteId)} grupos={grupos}
                       items={ADMIN.map(i => ({ ...i, clave: i.to }))} fila={2} />
          )}

          {clienteId && gruposVisibles.filter(g => g.titulo).map((g, idx) => (
            <GrupoMenu key={g.titulo} titulo={g.titulo} icono={g.icono} actual={grupoActual === g.titulo} grupos={grupos} numero={numero} items={itemsDe(g)}
                       fila={(esAdmin ? 3 : 2) + idx} />
          ))}

          <button type="button" className="sidebar-colapsar" onClick={alternarCompacto} aria-pressed={!compacto} style={{ '--fila': 8 }}
            data-ayuda={compacto ? 'El menú queda abierto siempre' : 'El menú se contrae y se abre al pasar el mouse'}>
            <span className="sidebar-colapsar-icono"><Icon name="panelLeft" /></span>
            <span className="sidebar-colapsar-texto">Dejar abierto</span>
            <span className="sidebar-colapsar-switch" aria-hidden="true" />
          </button>
        </aside>
        {/* Sombra e hilo de oro del borde del menú cuando flota (ver .sidebar-filo). Va
            justo después del menú: el CSS lo sigue con `.sidebar + .sidebar-filo`. */}
        <span className="sidebar-filo" aria-hidden="true" />

        <div className="app-columna">
          <BarraSuperior secciones={secciones} clienteId={clienteId} base={base} cliente={cliente} nombreNegocio={nombreNegocio}
                         asistente={asistente} saldo={saldo} contadores={contadores} avisos={avisos} usuario={usuario} esAdmin={esAdmin}
                         logout={logout} pathname={location.pathname} fuente={fuenteEventos} />
          {/* Con key: al cambiar de página o de Cliente (admin) la pantalla arranca de cero. */}
          <main className="main" key={`${location.pathname}|${clienteId ?? ''}`}>
            {soloLectura && (
              <div className="chip-solo-lectura" data-ayuda="Tu perfil puede ver esta sección pero no cambiar nada. Si necesitás más, pedíselo a quien administra los usuarios.">
                <Icon name="eye" /> Solo lectura
              </div>
            )}
            <EventosContext.Provider value={fuenteEventos}><AvisosProvider value={avisosContexto}><Outlet /></AvisosProvider></EventosContext.Provider>
          </main>
          <PieRyu />
        </div>

        <Tooltips />

        {clienteId && (
          <BarraCelular base={base} numero={numero} pathname={location.pathname} visible={visible}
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
      // Desde Administración (o desde un artículo puntual) se va al Dashboard del
      // negocio; en cualquier otra pantalla se queda, ahora con el otro Cliente.
      if (location.pathname.startsWith('/admin') || location.pathname.startsWith('/articulos/')) navigate('/dashboard');
    } catch (err) { avisar(err); }
  };

  const filtro = q.trim().toLowerCase();
  const visibles = (lista || []).filter(c => !filtro || (c.razonSocial || '').toLowerCase().includes(filtro));

  return (
    <div className="selector-cliente" ref={caja}>
      <button type="button" className="sidebar-negocio-salir" onClick={() => setAbierto(a => !a)}
              title="Cambiar de cliente" aria-label="Cambiar de cliente" aria-expanded={abierto}>
        <Icon name="chevronDown" />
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

// ── Celular: barra inferior y hoja "Más" ────────────────────────────────────

function BarraCelular({ base, numero, pathname, visible, masAbierto, setMasAbierto, esAdmin, logout }) {
  const tabbar = TABBAR.filter(ruta => visible({ ruta }));
  const resto = ITEMS.filter(i => !tabbar.includes(i.ruta) && visible(i));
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
        {tabbar.map(ruta => {
          const i = ITEMS.find(x => x.ruta === ruta);
          return (
            <NavLink key={ruta} to={`${base}/${ruta}`} className={claseNav(i, pathname)}>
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
                <NavLink key={i.ruta} to={`${base}/${i.ruta}`} end={i.ruta === 'meta-ads'}>
                  <Icon name={i.icono} />
                  {i.label}
                  <Contador n={numero(i)} alerta={i.alerta} tono={i.tono} />
                </NavLink>
              ))}
              {esAdmin && (
                <NavLink to="/admin/clientes">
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
