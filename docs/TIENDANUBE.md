# App pública de Tiendanube

Una sola app de Ryu Hub en el Partners Portal sirve para todos los Clientes. Código: `src/services/tiendanubeService.js`, `src/services/instalacionService.js`, `src/routes/tiendas.js`, `client/src/components/TiendasConexion.jsx`. Detalle técnico: `docs/FUNCIONES.md` › Tiendanube y Mercado Libre.

## Dos formas de conectar
1. **Desde el portal**: Integraciones → tarjeta Tiendanube → Conectar → acepta en Tiendanube → vuelve conectado (el `state` ata el Cliente).
2. **Desde el App Store de Tiendanube**: el comerciante instala → Tiendanube vuelve a la Redirect URL sin `state` → el portal canjea el acceso, pide login si hace falta y muestra **"Terminá de conectar Tiendanube"** en Integraciones: un botón y listo.

## Alta de la app (una vez)
1. Cuenta en https://partners.tiendanube.com → Aplicaciones → Crear aplicación → tipo **App Store** (para probar alcanza "Para sus clientes"/borrador).
2. Datos básicos: nombre `Ryu Hub`, URL del sitio, mail de soporte.
3. **URL de redirección después de la instalación**: `{APP_URL}/tiendanube/callback`.
4. **Permisos**: Productos (lectura **y escritura**: el portal edita nombre, precio, stock y fotos), Pedidos (lectura), Clientes (lectura). Nada más. Los permisos quedan fijos en el token al instalar: si se cambian, la tienda tiene que desinstalar la app y volver a conectar (en Integraciones sale "Conectar Tiendanube").
5. **Webhooks de privacidad (LGPD)** — cada uno en su ruta: `{APP_URL}/tiendanube/webhooks/store/redact`, `/customers/redact`, `/customers/data_request` (también acepta todo en `{APP_URL}/tiendanube/webhooks` con el evento en el cuerpo) (los dos redact borran nombre/teléfono/email del comprador de `TiendaPedidos`; store/redact además borra la conexión). Los de productos/pedidos/desinstalación los registra el portal solo al conectar.
6. **Lista de IPs permitidas**: las IPs de salida fijas de Railway (Settings → Networking → Static Outbound IPs). Desde la PC no se puede llamar a la API de Tiendanube: se prueba en producción.
7. Copiar **ID de la app** y **Client secret** → Railway: `TIENDANUBE_APP_ID`, `TIENDANUBE_CLIENT_SECRET`, `TIENDANUBE_USER_AGENT` = `Ryu Hub (mail de soporte)`. `APP_URL` tiene que estar (https).

## Qué hace en el portal
- **Artículos**: con "Sumar mis productos a Artículos" prendido, cada variante es un artículo (`tiendaOrigenId` = `productoId:varianteId`). La cabecera muestra la tienda y "Sincronizar con Tiendanube" (si no hay Shopify).
- **Editar** (`/articulos/:id/editar`): nombre, código, precio, descripción, stock y fotos se guardan en Tiendanube y se vuelven a leer. Activar/desactivar sigue bloqueado.
- **Ventas** en `/tiendas` y en el detalle de Ventas (`VentasDetalle`): pago y envío como los nombra Tiendanube, link a la venta en su admin (`tiendaUrl`) y el total en dólares con lo cobrado en pesos abajo (`totalOriginal`).

## Probar
Tienda demo **Tienda Demo Ryu Hub** (`tiendademoryuhub.mitiendanube.com`), conectada al Cliente 1 "Ryu Hub Demo". Instalar desde `https://www.tiendanube.com/apps/{APP_ID}/authorize` → loguearse en el portal → "Conectar" → ver productos en Artículos y ventas en `/tiendas`. Cambiar un precio en Tiendanube: llega por webhook; cambiarlo en el portal: se ve en la tienda.

## Homologación (para salir en el App Store)
Datos de publicación: URL de configuraciones `{APP_URL}/integraciones`, privacidad `{APP_URL}/privacidad`, soporte `{APP_URL}/soporte`, mail `ryuhub.support@gmail.com`, handle `ryu-hub`.
Tiendanube revisa la app antes de publicarla: instalación sin pedir la URL de la tienda (ya cumple), política de privacidad (`{APP_URL}/privacidad`, pública; mail de contacto con `VITE_CONTACTO_EMAIL`, si no el de soporte), soporte (`{APP_URL}/soporte`: mail `emailSoporte` de `lib/contacto.js` y preguntas frecuentes), video o guía de uso, cuenta de prueba en el portal para el revisor. No hace falta una tienda real: el revisor usa su propia tienda de prueba. Su usuario va en un **Cliente aparte** ("Revisión Tiendanube") sin tienda conectada, porque cada Cliente tiene una sola conexión de Tiendanube y la del Cliente Demo se usa para el video. Si piden que sea **app integrada** (dentro del admin con Nexo) es un trabajo aparte: hoy la app es externa (abre el portal).
