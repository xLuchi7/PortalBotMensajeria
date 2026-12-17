// Perfiles y permisos de los usuarios de cada Cliente (docs/FUNCIONES.md › Usuarios y perfiles).
//
// Un perfil guarda un nivel por sección: 0 sin acceso, 1 ver, 2 editar. Los
// permisos de un usuario son un objeto { chats: 2, ventas: 1, ... } o null, que
// significa ACCESO TOTAL (el admin de Ryu, el dueño del negocio y los usuarios
// sin perfil). La API controla cada pedido con reglaDeRuta() (api.js) y el MCP
// de Claude con puede() en cada herramienta: el front solo esconde lo que no se puede.

const NADA = 0;
const VER = 1;
const EDITAR = 2;

// El orden y los grupos son los del menú (Layout.jsx). `soloVer`: la sección no
// tiene nada para cambiar. `niveles`: nombres propios de cada nivel.
const MODULOS = [
  { clave: 'dashboard', grupo: 'Principal', label: 'Dashboard', icono: 'layoutDashboard',
    ver: 'Ver ventas, ganancia y los números del negocio', editar: 'Cargar costos y actualizar los datos' },
  { clave: 'chats', grupo: 'Atención', label: 'Chats y Atención Humana', icono: 'messages',
    ver: 'Leer las conversaciones', editar: 'Responder, pausar el bot en un chat y cambiar estados' },
  { clave: 'reclamos', grupo: 'Atención', label: 'Reclamos', icono: 'flag',
    ver: 'Ver los reclamos y sus conversaciones', editar: 'Responder y cambiar el estado de los reclamos' },
  { clave: 'consultas', grupo: 'Atención', label: 'Consultas', icono: 'messageQuestion', soloVer: true,
    ver: 'Ver qué preguntan los clientes' },
  { clave: 'ventas', grupo: 'Ventas', label: 'Ventas', icono: 'trendingUp',
    ver: 'Ver ventas, pedidos, envíos y carritos', editar: 'Mandar avisos y recordatorios, cargar guías y responder preguntas' },
  { clave: 'facturas', grupo: 'Ventas', label: 'Facturas (ARCA)', icono: 'receipt',
    ver: 'Ver las facturas emitidas y descargarlas', editar: 'Facturar ventas, anularlas y configurar ARCA' },
  { clave: 'articulos', grupo: 'Ventas', label: 'Artículos', icono: 'package',
    ver: 'Ver el catálogo, precios y stock', editar: 'Crear, editar, importar y cambiar stock' },
  { clave: 'caja', grupo: 'Caja', label: 'Caja', icono: 'caja',
    ver: 'Ver el flujo de caja, las compras de mercadería y los gastos mensuales', editar: 'Cargar y borrar gastos, ingresos, compras y pagos' },
  { clave: 'metaAds', grupo: 'Publicidad', label: 'Meta Ads', icono: 'target',
    ver: 'Ver campañas, resultados y creativos', editar: 'Lanzar, pausar, cambiar presupuestos y subir creativos' },
  { clave: 'experienciaWeb', grupo: 'Publicidad', label: 'Experiencia Web (Clarity)', icono: 'mousePointer', soloVer: true,
    ver: 'Ver cómo se mueven los visitantes en la tienda y en qué páginas se traban' },
  { clave: 'configuracion', grupo: 'Configuración', label: 'Configuración', icono: 'settings',
    ver: 'Ver la configuración del negocio', editar: 'Cambiar el logo del negocio' },
  { clave: 'ia', grupo: 'Configuración', label: 'Configuración IA', icono: 'sparkles',
    ver: 'Ver los datos del negocio y lo que aprendió el bot', editar: 'Cambiar datos, horario, aprendizajes y prender o apagar el bot' },
  { clave: 'integraciones', grupo: 'Configuración', label: 'Integraciones', icono: 'plug',
    ver: 'Ver qué está conectado', editar: 'Conectar y desconectar Shopify, Meta, Mercado Pago, avisos y más' },
  { clave: 'plantillas', grupo: 'Configuración', label: 'Plantillas', icono: 'fileText',
    ver: 'Ver las plantillas de WhatsApp', editar: 'Crear y borrar plantillas' },
  { clave: 'campanias', grupo: 'Configuración', label: 'Campañas', icono: 'megaphone',
    ver: 'Ver los envíos masivos', editar: 'Crear, mandar y frenar envíos masivos' },
  { clave: 'formularios', grupo: 'Configuración', label: 'Formularios', icono: 'list',
    ver: 'Ver formularios y respuestas', editar: 'Crear, publicar y borrar formularios' },
  { clave: 'usuarios', grupo: 'Configuración', label: 'Usuarios y perfiles', icono: 'users',
    ver: 'Ver quién tiene acceso al portal', editar: 'Invitar usuarios y armar perfiles (nunca con más permisos que los suyos)' },
  { clave: 'saldo', grupo: 'Configuración', label: 'Saldo de IA', icono: 'wallet',
    ver: 'Ver el saldo, las recargas y el consumo del asistente', editar: 'Recargar saldo con Mercado Pago' },
  { clave: 'claude', grupo: 'Asistentes de IA', label: 'Asistentes de IA (Claude, ChatGPT, Gemini…)', icono: 'sparkles',
    niveles: ['Sin acceso', 'Consultar', 'Consultar y actuar'],
    ver: 'Conectar su asistente de IA para consultar los datos de las secciones que puede ver',
    editar: 'Además, que la IA haga cambios donde puede editar (responder chats, cambiar estados)' },
];
const CLAVES = MODULOS.map(m => m.clave);
const MAXIMO = Object.fromEntries(MODULOS.map(m => [m.clave, m.soloVer ? VER : EDITAR]));

// Lo que llega del front o de la base, limpio: todas las claves, niveles válidos.
function normalizar(permisos) {
  const p = permisos && typeof permisos === 'object' ? permisos : {};
  const limpio = {};
  for (const clave of CLAVES) {
    const n = parseInt(p[clave], 10);
    limpio[clave] = Number.isInteger(n) ? Math.min(Math.max(n, NADA), MAXIMO[clave]) : NADA;
  }
  return limpio;
}

// Permisos guardados en Perfiles.permisos (JSON). Sin perfil = null (acceso total).
function desdeJson(perfilId, json) {
  if (perfilId == null) return null;
  try { return normalizar(JSON.parse(json || '{}')); } catch { return normalizar({}); }
}

const nivel = (permisos, modulo) => (permisos == null ? EDITAR : permisos[modulo] || NADA);

// ¿Alcanza con alguno de los módulos?
const puede = (permisos, modulos, minimo = VER) => [].concat(modulos).some(m => nivel(permisos, m) >= minimo);

// ¿`propios` tiene al menos todo lo de `otros`? Nadie da (ni toca) más de lo que tiene.
function cubre(propios, otros) {
  if (propios == null) return true;
  if (otros == null) return false;
  return CLAVES.every(c => nivel(propios, c) >= nivel(otros, c));
}

// ── Qué pide cada endpoint de /api/clientes/:clienteId/... ──────────────────
// `ruta` es lo que sigue al id ('' para el Cliente mismo). Gana la primera regla
// que coincide. LIBRE = cualquier usuario del Cliente. { get, otro }: módulos
// (alcanza con uno) para GET (nivel ver) y para el resto (nivel editar); si falta
// uno de los dos, ese método no está permitido. Lo que no tiene regla, se niega.
const LIBRE = 'libre';
const m = (...modulos) => ({ get: modulos, otro: modulos });

const REGLAS = [
  // Datos del Cliente para el menú, tiempo real, contadores y avisos de la barra.
  [/^$/, LIBRE],
  [/^\/(eventos|contadores|onboarding)$/, LIBRE],
  // Alertas importantes de la barra: cada parte se filtra por permiso en api.js.
  [/^\/alertas$/, { get: LIBRE }],
  [/^\/avisos$/, { get: LIBRE, otro: ['integraciones'] }],
  [/^\/logo$/, { get: LIBRE, otro: ['configuracion'] }],
  // Conexiones de Claude: cada handler mira si son propias o de otro (api.js).
  [/^\/claude(\/|$)/, LIBRE],

  [/^\/(inicio|dashboard)(\/|$)/, m('dashboard')],
  [/^\/(negocio|aprendizajes)(\/|$)/, m('ia')],
  // Configuración WSP (menú de bienvenida y derivación): es comportamiento del bot, como Configuración IA.
  [/^\/wsp-config(\/|$)/, m('ia')],
  [/^\/(articulos|importar)(\/|$)/, m('articulos')],

  // Chats: la bandeja es de Chats; una conversación la abren Chats y Reclamos.
  [/^\/chats$/, m('chats')],
  [/^\/chats\//, m('chats', 'reclamos')],
  [/^\/adjuntos\//, m('chats', 'reclamos')],
  // Respuestas rápidas: las usa (y las carga) quien responde chats o reclamos.
  [/^\/respuestas-rapidas(\/|$)/, m('chats', 'reclamos')],
  [/^\/humano-solicitado(\/|$)/, m('chats')],
  [/^\/(escalamientos|reclamos-bandeja)(\/|$)/, m('reclamos')],

  [/^\/links-compra\/config$/, m('integraciones')],
  [/^\/(pedidos|ventas|pedidos-shopify|links-compra|carritos|envios|mercadolibre)(\/|$)/, m('ventas')],
  [/^\/tiendas\/pedidos$/, m('ventas')],
  [/^\/tiendas$/, { get: ['ventas', 'integraciones'] }],
  [/^\/tiendas\//, m('integraciones')],

  // Meta Ads: la conexión es de Integraciones (y se ve desde el Dashboard).
  [/^\/meta-ads\/(estado|pendiente|opciones)$/, { get: ['integraciones', 'metaAds', 'dashboard'] }],
  [/^\/meta-ads\/ajustes$/, m('integraciones', 'metaAds')],
  [/^\/meta-ads(\/(oauth|desconectar))?$/, m('integraciones')],
  [/^\/meta-ads\//, m('metaAds')],
  [/^\/mercadopago$/, { get: ['integraciones', 'dashboard'], otro: ['integraciones'] }],
  [/^\/mercadopago\//, m('integraciones')],
  [/^\/clarity\/resumen$/, { get: ['experienciaWeb'] }],
  [/^\/clarity$/, { get: ['integraciones', 'experienciaWeb'], otro: ['integraciones'] }],
  [/^\/clarity\//, m('integraciones')],

  [/^\/consultas(\/|$)/, m('consultas')],
  [/^\/(integraciones|shopify|email|instalacion)(\/|$)/, m('integraciones')],
  [/^\/(campanias|campanias-bajas)(\/|$)/, m('campanias')],
  [/^\/whatsapp\/plantillas(\/|$)/, m('plantillas')],
  [/^\/whatsapp\/formularios\/publicados$/, { get: ['formularios', 'plantillas', 'chats', 'reclamos', 'campanias'] }],
  [/^\/whatsapp\/(formularios|formularios-respuestas)(\/|$)/, m('formularios')],
  [/^\/whatsapp(\/conectar)?$/, m('integraciones')],
  [/^\/equipo(\/|$)/, m('usuarios')],
  [/^\/facturas(\/|$)/, m('facturas')],
  [/^\/caja(\/|$)/, m('caja')],
  // El saldo lo ve cualquiera (barra de arriba); movimientos y recargas, Saldo de IA. Ajuste y config: solo admin.
  [/^\/saldo$/, { get: LIBRE }],
  [/^\/saldo\//, m('saldo')],
];

// null = no permitido; LIBRE; o { modulos, nivel }.
function reglaDeRuta(metodo, ruta) {
  const lectura = metodo === 'GET' || metodo === 'HEAD';
  for (const [patron, regla] of REGLAS) {
    if (!patron.test(ruta)) continue;
    if (regla === LIBRE) return LIBRE;
    const modulos = lectura ? regla.get : regla.otro;
    if (!modulos) return null;
    if (modulos === LIBRE) return LIBRE;
    return { modulos, nivel: lectura ? VER : EDITAR };
  }
  return null;
}

function permitido(permisos, metodo, ruta) {
  if (permisos == null) return true;
  const regla = reglaDeRuta(metodo, ruta);
  if (regla === LIBRE) return true;
  return Boolean(regla) && puede(permisos, regla.modulos, regla.nivel);
}

// Catálogo para el editor de perfiles (sin funciones ni regex).
const catalogo = () => MODULOS.map(({ clave, grupo, label, icono, ver, editar, soloVer, niveles }) => ({
  clave, grupo, label, icono, ver, editar: soloVer ? null : editar, soloVer: Boolean(soloVer), niveles: niveles || null,
}));

module.exports = { NADA, VER, EDITAR, MODULOS, CLAVES, LIBRE, normalizar, desdeJson, nivel, puede, cubre, reglaDeRuta, permitido, catalogo };
