module.exports = {
  port: process.env.PORT || 3100,
  sessionSecret: process.env.SESSION_SECRET,
  sessionCookie: 'portal.sid',
  // Railway inyecta estas variables en todos sus servicios; en la PC no existen.
  produccion: process.env.NODE_ENV === 'production' || Boolean(process.env.RAILWAY_ENVIRONMENT
    || process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_PROJECT_ID || process.env.RAILWAY_SERVICE_ID),
  // Opcional. URL pública del portal, sin "/" final. Si no está, se usa el
  // dominio desde el que el admin cargó las credenciales de Shopify.
  appUrl: (process.env.APP_URL || '').replace(/\/+$/, ''),
  db: {
    server: process.env.DB_SERVER,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    port: parseInt(process.env.DB_PORT || '1433', 10),
  },
  // Para suscribir automáticamente el WABA de un Cliente nuevo (ver
  // services/metaService.js). whatsappToken es el mismo token de Tech Provider
  // que usa Bot_Mensajeria (WHATSAPP_ACCESS_TOKEN); businessId es el ID del
  // Business Portfolio del Tech Provider (el que comparte las WABAs de los clientes).
  meta: {
    whatsappToken: process.env.WHATSAPP_ACCESS_TOKEN,
    businessId: process.env.META_BUSINESS_ID,
    apiVersion: process.env.META_API_VERSION || 'v25.0',
    // Opcionales: botón "Conectar con Facebook" del Dashboard (OAuth para leer
    // Meta Ads). Sin esto queda solo la carga manual de cuenta + token.
    // META_ADS_CONFIG_ID: configuración de "Facebook Login for Business" (si la app usa eso en vez de scopes).
    appId: process.env.META_APP_ID,
    appSecret: process.env.META_APP_SECRET,
    adsConfigId: process.env.META_ADS_CONFIG_ID,
    // Botón "Conectar WhatsApp" (Embedded Signup): la configuración de "Facebook
    // Login for Business" de tipo WhatsApp Embedded Signup (App Dashboard › Facebook
    // Login for Business › Configurations). Necesita también META_APP_ID y META_APP_SECRET.
    whatsappConfigId: process.env.META_WHATSAPP_CONFIG_ID,
  },
  // Opcionales: botón "Conectar con Mercado Pago" (OAuth de una app de
  // developers.mercadopago.com). Sin esto queda la carga manual del Access Token.
  mercadoPago: {
    clientId: process.env.MP_CLIENT_ID,
    clientSecret: process.env.MP_CLIENT_SECRET,
    authUrl: process.env.MP_AUTH_URL || 'https://auth.mercadopago.com/authorization',
  },
  // Saldo de IA (pantalla /saldo): las recargas se cobran con Checkout Pro en la
  // cuenta de Mercado Pago de Ryu (Access Token de producción). Sin esto, el botón
  // Recargar no aparece y el admin carga saldo a mano. Ver docs/FUNCIONES.md › Saldo de IA.
  saldo: {
    mpToken: process.env.MP_SALDO_ACCESS_TOKEN,
    // Public Key de la MISMA cuenta (es pública, va al navegador): con esto aparece
    // "Tarjeta" en el modal de pago (Card Payment Brick, se cobra con /v1/payments).
    mpPublicKey: (process.env.MP_SALDO_PUBLIC_KEY || '').trim(),
  },
  // Opcionales: Tiendanube (app de partners.tiendanube.com) y Mercado Libre (app de
  // developers.mercadolibre.com.ar). Sin esto la tarjeta de Integraciones dice que
  // todavía no está disponible. Ver docs/FUNCIONES.md › Tiendanube y Mercado Libre.
  tiendanube: {
    appId: process.env.TIENDANUBE_APP_ID,
    clientSecret: process.env.TIENDANUBE_CLIENT_SECRET,
    // Tiendanube exige un User-Agent "NombreApp (mail de contacto)".
    userAgent: process.env.TIENDANUBE_USER_AGENT || 'Ryu Hub (ryuhub.noreply@gmail.com)',
    apiVersion: process.env.TIENDANUBE_API_VERSION || '2025-03',
  },
  mercadoLibre: {
    clientId: process.env.ML_CLIENT_ID,
    clientSecret: process.env.ML_CLIENT_SECRET,
    authUrl: process.env.ML_AUTH_URL || 'https://auth.mercadolibre.com.ar/authorization',
  },
  shopify: {
    // Opcional: Client ID / secret de la app PÚBLICA de Shopify (distribución pública,
    // unlisted). Si están, es la app general: cada Cliente conecta su tienda con un
    // clic, sin el asistente de admin (ver shopifyAppService.asegurarAppGeneral).
    clientId: process.env.SHOPIFY_CLIENT_ID,
    clientSecret: process.env.SHOPIFY_CLIENT_SECRET,
    apiVersion: process.env.SHOPIFY_API_VERSION || '2026-10',
    // read_customers: el email y el teléfono de los carritos abandonados.
    scopes: process.env.SHOPIFY_SCOPES || 'read_products,read_inventory,read_orders,write_orders,read_customers',
    // Opcional (32 bytes hex). Si no está, la clave se deriva de SESSION_SECRET.
    tokenEncKey: process.env.TOKEN_ENC_KEY,
  },
  // Para responder chats a mano: el Portal le pide a Bot_Mensajeria que mande el
  // mensaje (el token de WhatsApp vive solo en el bot). BOT_API_TOKEN tiene que
  // ser igual al PORTAL_API_TOKEN del bot. Sin esto, la caja para escribir no aparece.
  bot: {
    url: (process.env.BOT_URL || '').replace(/\/+$/, ''),
    apiToken: process.env.BOT_API_TOKEN,
  },
  // Fotos, audios y documentos en el chat: "Próximamente" hasta pasar los archivos a
  // Azure Blob Storage. Prenderlo (=1) junto con el ADJUNTOS_ACTIVOS del bot.
  adjuntosActivos: process.env.ADJUNTOS_ACTIVOS === '1',
  // Los mismos valores que el bot (AZURE_STORAGE_CONNECTION_STRING con AccountKey).
  adjuntos: {
    blobConexion: process.env.AZURE_STORAGE_CONNECTION_STRING || '',
    blobContenedor: process.env.AZURE_STORAGE_CONTENEDOR || 'adjuntos',
  },
};
