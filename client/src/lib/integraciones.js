// Integraciones: por ahora cada Cliente conecta a mano con sus propias
// credenciales (Shopify con su app, Meta Ads con ID + token, Mercado Pago con su
// Access Token). La conexión en un click (OAuth con NUESTRAS apps: Facebook,
// Mercado Pago, Shopify Partners, Tiendanube, Mercado Libre, WhatsApp Embedded
// Signup) ya está programada pero apagada: se prende acá cuando las apps estén
// aprobadas. Ver docs/FUNCIONES.md › Integraciones.
export const CONEXION_UN_CLICK = false;

// Meta Ads por separado: el botón "Conectar con Facebook" aparece junto a la
// carga a mano (no la reemplaza), para grabar el video de App Review y para que
// lo usen quienes tengan rol en la app mientras Meta no apruebe el acceso avanzado.
export const META_ADS_UN_CLICK = true;

// Tiendanube en un click (app pública de partners.tiendanube.com): su tarjeta se ve
// aunque CONEXION_UN_CLICK siga apagado. Sin TIENDANUBE_APP_ID/SECRET en el servidor
// dice que todavía no está disponible.
export const TIENDANUBE_UN_CLICK = true;

// Tarjetas "Próximamente" de Integraciones (solo visuales). Las que ya tienen
// código (WhatsApp, Tiendanube, Mercado Libre, Mail) usan sus componentes
// (WhatsAppConexion, TiendasConexion, EmailConexion) cuando se prendan.
export const PROXIMAMENTE = [
  { clave: 'whatsapp', nombre: 'WhatsApp en un click', icono: 'phone', texto: 'Conectá tu número de WhatsApp Business sin ayuda, directo desde acá.' },
  ...(TIENDANUBE_UN_CLICK ? [] : [{ clave: 'tiendanube', nombre: 'Tiendanube', icono: 'store', texto: 'Tu catálogo, stock y ventas de Tiendanube, para que el bot venda con eso.' }]),
  { clave: 'mercadolibre', nombre: 'Mercado Libre', icono: 'package', texto: 'Ventas y preguntas de tus publicaciones, todo en un mismo lugar.' },
  { clave: 'tiktok', nombre: 'TikTok Ads', icono: 'megaphone', texto: 'Cuánto gastás en TikTok y cuánto vendés con esos anuncios.' },
  { clave: 'google', nombre: 'Google Ads', icono: 'search', texto: 'El gasto y los resultados de tus campañas de Google en el Dashboard.' },
  { clave: 'woocommerce', nombre: 'WooCommerce', icono: 'shoppingCart', texto: 'Si tu tienda es WordPress: catálogo, stock y pedidos sincronizados.' },
  { clave: 'mail', nombre: 'Mail propio', icono: 'mail', texto: 'Que los mails a tus clientes salgan desde tu propia cuenta de Gmail.' },
];
