// Permisos del perfil del usuario (los mismos niveles que src/services/permisoService.js):
// 0 sin acceso, 1 ver, 2 editar. `permisos` null = acceso total (admin, dueño).
// El servidor es el que manda (cada endpoint controla su permiso): acá solo se
// esconde del menú lo que no puede ver y se avisa cuando una pantalla es de solo lectura.

export const NADA = 0;
export const VER = 1;
export const EDITAR = 2;

export const nivelDe = (permisos, modulo) => (permisos == null ? EDITAR : permisos[modulo] || NADA);

// Sección de cada pantalla del negocio (primer tramo de la URL). TOTAL: solo con acceso total.
export const TOTAL = '*';
const MODULO_DE_PANTALLA = {
  dashboard: 'dashboard',
  inicio: 'dashboard',
  chats: 'chats',
  'atencion-humana': 'chats',
  reclamos: 'reclamos',
  consultas: 'consultas',
  ventas: 'ventas',
  'ventas-bot': 'ventas',
  'pedidos-shopify': 'ventas',
  pedidos: 'ventas',
  tiendas: 'ventas',
  envios: 'ventas',
  'carritos-abandonados': 'ventas',
  facturas: 'facturas',
  articulos: 'articulos',
  caja: 'caja',
  'meta-ads': 'metaAds',
  'experiencia-web': 'experienciaWeb',
  configuracion: 'configuracion',
  'configuracion-ia': 'ia',
  'configuracion-wsp': 'ia',
  integraciones: 'integraciones',
  plantillas: 'plantillas',
  campanias: 'campanias',
  formularios: 'formularios',
  usuarios: 'usuarios',
  saldo: 'saldo',
  bienvenida: TOTAL,
};

// '/meta-ads/lanzar' → 'metaAds'; null si la pantalla no es de una sección (perfil, admin).
export function moduloDePantalla(ruta) {
  const tramo = String(ruta || '').replace(/^\/+/, '').split(/[/?#]/)[0];
  return MODULO_DE_PANTALLA[tramo] ?? null;
}

export function puedeVerPantalla(permisos, ruta) {
  const modulo = moduloDePantalla(ruta);
  if (!modulo) return true;
  if (modulo === TOTAL) return permisos == null;
  // Integraciones también la abre quien solo puede conectar asistentes de IA (ve únicamente esa tarjeta).
  if (modulo === 'integraciones') return nivelDe(permisos, 'integraciones') >= VER || nivelDe(permisos, 'claude') >= VER;
  return nivelDe(permisos, modulo) >= VER;
}

// Primera pantalla del menú que puede ver (para el inicio de un perfil sin Dashboard).
const ORDEN = ['dashboard', 'chats', 'atencion-humana', 'reclamos', 'consultas', 'ventas', 'facturas', 'articulos', 'caja', 'meta-ads', 'experiencia-web',
  'configuracion-ia', 'integraciones', 'plantillas', 'campanias', 'formularios', 'usuarios', 'saldo', 'configuracion'];
export function primeraPantalla(permisos) {
  const ruta = ORDEN.find(r => puedeVerPantalla(permisos, r));
  return ruta ? `/${ruta}` : '/perfil';
}
