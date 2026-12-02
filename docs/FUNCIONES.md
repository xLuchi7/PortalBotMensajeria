# Funciones del portal (detalle)

Leer la sección que toque antes de cambiar esa función.

## Tiempo real (SSE, sin polling)
Cada pestaña abre `EventSource` a `GET /api/clientes/:id/eventos` (`eventosService`, en memoria: una sola instancia). Avisan el bot (`POST /api/interno/eventos`, `Bearer BOT_API_TOKEN`, desde su `portalAvisoService`) y el portal (middleware en `api.js` para POST de chats/escalamientos/humano-solicitado/pedidos y webhooks de pedidos de Shopify). Tipos: `mensaje`, `chat`, `revision`, `escalamiento`, `pedido`. Los eventos solo dicen "cambió X": `useEnVivo(tipos, recargar)` de `lib/eventos.jsx` (conexión en `Layout.jsx`) vuelve a pedir los endpoints de siempre; respaldo cada 60 s si la conexión cae y refresco al volver a la pestaña. Pantalla nueva que se actualice sola: `useEnVivo`, no `setInterval`. `alCambiar` recibe eventos agrupados (ej. `chat` con `userId`). `contadores`, resumen de Inicio y huella pasan por `cacheCorto` (3 s por Cliente, se invalida en cada `eventos.emitir`). El `EventSource` se cierra en `pagehide`.

## Estado del chat
Se calcula en `usp_Portal_ChatsListar` / `usp_Portal_ChatObtener` (`estadoAuto`, misma regla en los dos) solo con la conversación en curso (mensajes sin silencio de 3 h, `@minutosConversacion`): a las 3 h vuelve a Solo Consulta (un reclamo sin resolver sigue). `Chats.estadoManual` (lápiz del header, `EstadoChat.jsx`, `POST .../chats/:userId/estado`) lo pisa solo esa conversación (los procedures devuelven `estadoManual` NULL al vencer). Humano Solicitado siempre gana. La huella (`usp_Portal_ChatsHuella`) incluye `activos` y la bandeja la consulta cada minuto. Lo usa AguirreSRL: cambiar los dos.

## Revisión humana / Reclamos
El bot pausa el chat (`Chats.botActivo = 0`, `revisionHumana = 1`) si piden una persona o insultan y avisa a `Clientes.telefonoAlertas`. Portal: estado `revision` en `chatService`, `revision`/`revisionChats` en `/contadores` (franja roja + toast + título en `Layout.jsx`). **Atención Humana** (`/atencion-humana` = `<Chats modo="humano">`, lista de `GET .../humano-solicitado`). `Escalamientos` en la UI = **Reclamos** (`/reclamos` = `<Chats modo="reclamos">`, `GET .../reclamos-bandeja`, `usp_Portal_ReclamosBandeja`). Pendiente (`revisionHumana = 1`) / Atendido (`revisionHumanaAtendidaEn/Por`), procedures `usp_Portal_HumanoSolicitado*`. Pasa a Atendido al responder desde el portal o el celular (coexistencia, `smb_message_echoes`), al reactivar el bot o a mano (`POST .../humano-solicitado/:userId/estado` o `.../revision/atender`). Reactivar el bot (`usp_Portal_ChatBotSet`) guarda `Chats.historialDesdeId`: el bot solo le pasa a Claude los mensajes posteriores.

## Aprendizajes
Sección de `/configuracion-ia` (`aprendizajeService`, tabla `Aprendizajes`): pares pregunta → respuesta, a mano o con "Enseñarle esto al bot" en `Chats.jsx` (modal `AprendizajeForm.jsx`). El bot los suma al final del system prompt (`usp_Bot_AprendizajesActivos`, orden por id por la caché). Tope 50 activos. El bot no aprende solo.

## Horario del bot
Configuración IA, `PUT .../negocio/horario`, `usp_Portal_ClienteHorarioBot(Set)`, `Clientes.horarioBotDesde/Hasta` en hora Argentina (NULL = 24 hs). Fuera de horario el bot guarda y no responde; a la apertura responde lo pendiente (`horarioService` del bot).

## Ventas del Bot (links de compra)
`/ventas-bot` (`linkCompraService`, tabla `LinksCompra`, interruptor `ShopifyConexiones.linkCompra`): con Shopify el bot usa la tool `enviar_link_compra` (no `crear_pedido`) y manda el cart permalink con token (`attributes[whatsapp]` + `ref=wa-<token>`); el link lo arma el código, no Claude. Los webhooks de órdenes lo vinculan (`usp_Portal_LinkCompraVincular`): `enviado` → `comprado` → `pagado` | `cancelado`. No son `Pedidos`. **Solo cuenta como venta un link `pagado`**; `enviado` = "Sin comprar". Ver `docs/SHOPIFY.md`.

## Pedidos Shopify
`/pedidos-shopify` (`pedidoShopifyService`, `usp_Portal_PedidosShopifyListar`): solo lectura de `ShopifyOrdenes` con `estadoEnvio`, marcando las de links del bot. `dashboardService.iniciarSyncPeriodica` copia incremental cada 1 h. `/pedidos` (tabla `Pedidos`, `crear_pedido`) quedó fuera del menú; Inicio no la lee.

## Dashboard
`/dashboard` (`dashboardService` + `metaAdsService`), rentabilidad tipo Escalafy, **todo en USD**.
- Órdenes Shopify → `ShopifyOrdenes`/`ShopifyOrdenItems` (con `unitCost`; sin costo usa `Articulos.costo` actual). Primera vez 1 año atrás, después incremental por `updatedAt` (cursor `ShopifyOrdenesSync`); webhooks `orders/*` → `programarSync`.
- Meta Ads por campaña y día → `MetaAdsDiario` (token cifrado en `MetaAdsConexiones`; sin token usa `WHATSAPP_ACCESS_TOKEN`).
- Costos extra en `DashboardConfig` (montos en USD). Lectura con `usp_Portal_DashboardDatos`; métricas (ganancia, ROAS, ROAS de equilibrio…) en `dashboardService.calcular`. Una orden cuenta si no está cancelada ni reembolsada entera (`reembolsado >= total`).
- Info de cada tarjeta: `DetalleMetrica` + `GET .../dashboard/detalle?fuente=ordenes|meta|mp` (`usp_Portal_DashboardDetalle`; mapa en `DETALLE` de `Dashboard.jsx`).
- Syncs en segundo plano al abrir; la página re-pide cada 4 s mientras `sincronizando`.
- Cotización: `cotizacionService` (currency-api en jsDelivr) → `CotizacionesDolar` (global); `DashboardConfig.cotizacionUsd` la fija.
- Mercado Pago (`mercadoPagoService`): `/v1/payments/search` por `date_last_updated` con cursor → `MercadoPagoPagos` (`costo` = monto − neto). Con MP la comisión es real y el % de Costos solo va a lo que no pasó por MP.
- OAuth: `POST .../meta-ads/oauth` y `.../mercadopago/oauth` devuelven la URL (state de `oauthStateService`), vuelven a `/meta/callback` y `/mercadopago/callback` (`routes/conexiones.js`, `setFlash`). Meta con varias cuentas: token cifrado en `session.metaPendiente` y selector (`?meta=elegir`). Sin variables de OAuth: carga manual.

## Carritos abandonados
`/carritos-abandonados` (`carritoService` + `carritoEmail`, tablas `CarritosAbandonados`/`CarritosConfig`).
- `iniciarRevisionPeriodica`: tick 5 min, vuelta completa cada 1 h por Cliente con `CarritosConfig.activo` (el botón "Revisar y enviar ahora" corre la misma vuelta). Copia `abandonedCheckouts` incremental por `updatedAt` (cursor `CarritosConfig.cursorSync`).
- A las `horasEspera` (23 default; máx 72 hs → `vencido`) manda `abandonedCheckoutUrl` **una sola vez** (`usp_Portal_CarritoReservar` → `enviando`): mail vía bot (`POST /portal/email`, Gmail del bot o el propio si está en `GMAIL_CUENTAS_CLIENTES`) y WhatsApp vía bot (`/portal/plantilla`, `nuevoChat: true`, plantilla `carrito_abandonado` creada desde la página con `metaService.crearPlantilla`). Plantilla no aprobada y nada enviado → vuelve a `pendiente`.
- Antes de mandar busca orden del mismo cliente/email (→ `compro_solo`). Recuperado = checkout completado u orden dentro de 7 días del link. Teléfonos con `normalizarWhatsapp(tel, país)`. Al número del propio negocio no se manda WhatsApp (Meta da `(#100)`).
- El email necesita scope `read_customers` (leído en vivo con `currentAppInstallation.accessScopes`); cuando aparece, la copia rehace 30 días. Desde enero 2027 Shopify exige *Protected customer data* para `abandonedCheckoutUrl`.
- **Envío manual** (detalle del carrito, `POST .../carritos/:id/enviar` con `canales: ['email','whatsapp']`): elige canal aunque esté apagado en la config, vale para pendiente/vencido/error/sin contacto y **reenvío** de uno `enviado` (con confirmación). `CarritoReservar` devuelve cómo estaba (`estadoAntes`, `enviadoAntes`, canales): un reenvío que no sale restaura el carrito (`CarritoEnvioCerrar @enviadoEn`); uno que sale combina canales. Si compró después del primer link → `recuperado`.

## Envíos (seguimiento de las compras del bot)
`/envios` (`seguimientoService`, `marcoPostalService`, `seguimientoEmail`; tablas `Seguimientos`, `SeguimientoAvisos`, `SeguimientoConfig`). Una fila por compra del bot **pagada** (`LinksCompra`), con `token` propio.
- **Link público** `{APP_URL o ShopifyApps.appUrl}/seguimiento/{token}` (`Seguimiento.jsx`, `GET /api/publico/seguimiento/:token`, antes de `requireAuth`, límite 30/min por IP). Solo datos del envío y primer nombre. Si la última consulta tiene > 10 min, refresca (Shopify + Marco Postal, máx 8 s) antes de responder.
- **Marco Postal** no tiene API pública: se usa el JSON que arma su página (`GET https://marcopostal.epresis.com/seguimiento/{guía}`, sin captcha). Guía: la de Shopify (tracking con empresa "Marco Postal", link de epresis, o número suelto que MP reconozca) o cargada a mano en el detalle (`guiaManual`, se valida contra MP).
- Etapas `confirmado → preparando → despachado → en_camino → entregado` (+ `problema`, `cancelado`); nunca retrocede. Con eventos de MP mandan ellos (Shopify marca fulfilled al armar); sin eventos, el fulfillment de Shopify.
- Avisos (WhatsApp + mail, cada uno con su switch): al pagar "gracias + link" (cubre la etapa actual), después uno por etapa avisable (despachado, en camino, entregado), **una vez** (`avisado` + `usp_Portal_SeguimientoAvisoReservar` atómico). WhatsApp: texto común en la ventana de 24 h; si no, plantillas `compra_confirmada` / `novedad_envio` (UTILITY, se crean desde la página). Plantilla en revisión o bot caído → se libera para reintentar (hasta 3 días). Compras pagadas antes de activar → `silencioso` (sin avisos solos; botón "Enviar link de seguimiento" a mano). Con el seguimiento activo, los avisos viejos de pago/envío de `avisoService` no salen para links.
- Se actualiza por webhook `orders/*` (`linkCompraService` → `desdeWebhook`), revisión cada 1 h (`iniciarRevisionPeriodica`, crea faltantes de 30 días, lee órdenes por GraphQL de a 50 y consulta MP) y el link público. Un servidor local no manda avisos automáticos (como las tareas periódicas).

## Alta de Cliente (Meta)
`metaService`: busca la WABA entre las compartidas con el Tech Provider (`GET /{businessId}/client_whatsapp_business_accounts?fields=id,phone_numbers{display_phone_number}`, match por teléfono; también al cambiarlo) y la suscribe (`POST /{wabaId}/subscribed_apps`). Si falla, no se crea el Cliente (tiene que haber hecho el Embedded Signup antes).

## Logs
`logService`: tabla `Logs` compartida con el bot (cola en memoria + insert por lotes, captura `console.warn/error`, purga > 7 días). `api.js` loguea toda request no-GET, GET con error o > 1 s, login/logout. Página `/logs` solo admin.

## Variables de entorno
Obligatorias: `SESSION_SECRET`, `DB_SERVER`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_PORT`, `PORT`, `WHATSAPP_ACCESS_TOKEN` (Tech Provider, mismo del bot), `META_BUSINESS_ID`.
Opcionales: `APP_URL`, `TOKEN_ENC_KEY`, `SHOPIFY_API_VERSION`, `SHOPIFY_SCOPES`, `META_API_VERSION` (default `v25.0`), `META_APP_ID` + `META_APP_SECRET` (+ `META_ADS_CONFIG_ID`) para OAuth de Meta Ads (redirect `{APP_URL}/meta/callback`, `ads_read`), `MP_CLIENT_ID` + `MP_CLIENT_SECRET` (redirect `{APP_URL}/mercadopago/callback`), `BOT_URL` + `BOT_API_TOKEN` (`POST {BOT_URL}/portal/enviar`; igual al `PORTAL_API_TOKEN` del bot, que necesita `PORTAL_URL`). Credenciales de Shopify en la tabla `ShopifyApps`. Cambiar `SESSION_SECRET` invalida los tokens de Shopify.
