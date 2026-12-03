# Funciones del portal (detalle)

Leer la sección que toque antes de cambiar esa función.

## Tiempo real (SSE, sin polling)
Cada pestaña abre `EventSource` a `GET /api/clientes/:id/eventos` (`eventosService`, en memoria: una sola instancia). Avisan el bot (`POST /api/interno/eventos`, `Bearer BOT_API_TOKEN`, desde su `portalAvisoService`) y el portal (middleware en `api.js` para POST de chats/escalamientos/humano-solicitado/pedidos y webhooks de pedidos de Shopify). Tipos: `mensaje`, `chat`, `revision`, `escalamiento`, `pedido`. Los eventos solo dicen "cambió X": `useEnVivo(tipos, recargar)` de `lib/eventos.jsx` (conexión en `Layout.jsx`) vuelve a pedir los endpoints de siempre; respaldo cada 60 s si la conexión cae y refresco al volver a la pestaña. Pantalla nueva que se actualice sola: `useEnVivo`, no `setInterval`. `alCambiar` recibe eventos agrupados (ej. `chat` con `userId`). `contadores`, resumen del asistente (`/inicio`) y huella pasan por `cacheCorto` (3 s por Cliente, se invalida en cada `eventos.emitir`). El `EventSource` se cierra en `pagehide`.

## Estado del chat
Se calcula en `usp_Portal_ChatsListar` / `usp_Portal_ChatObtener` (`estadoAuto`, misma regla en los dos) solo con la conversación en curso (mensajes sin silencio de 3 h, `@minutosConversacion`): a las 3 h vuelve a Solo Consulta (un reclamo sin resolver sigue). `Chats.estadoManual` (lápiz del header, `EstadoChat.jsx`, `POST .../chats/:userId/estado`) lo pisa solo esa conversación (los procedures devuelven `estadoManual` NULL al vencer). Humano Solicitado siempre gana. La huella (`usp_Portal_ChatsHuella`) incluye `activos` y la bandeja la consulta cada minuto. Lo usa AguirreSRL: cambiar los dos.

## Bandeja: carga continua y no leídos
Las tres bandejas (`Chats.jsx`) cargan de a 25 y, al llegar al final de la lista (IntersectionObserver en `FinDeLista`), piden `?cantidad=50, 75…` (tope 500, `loteDe` en `api.js`); el `?page=` sigue andando para quien lo use. Cambiar filtros vuelve a 25. **No leídos** por usuario del portal: tabla `ChatsVistos` (`usuarioId, clienteId, userId, ultimoMensajeId`). `usp_Portal_ChatsNoLeidos` cuenta los mensajes `role = 'user'` posteriores a lo visto (hasta 100); la fila con `userId = ''` es el punto de partida, así que la primera vez todo arranca leído. Pedir un chat (`GET .../chats/:userId`) lo marca visto (`usp_Portal_ChatVistoMarcar`). Si los procedures no existen, la bandeja sale igual sin contadores (`conNoLeidos`).

## Consultas
`Consultas.jsx`: qué buscan los clientes y quién preguntó por su pedido, por período (`?dias=7|30|90|0`, 30 por defecto). El bot guarda en `ConsultasArticulo` **una fila por artículo encontrado** en cada búsqueda (misma `fechaConsulta`): los procedures agrupan por `userId + texto + fechaConsulta` y cuentan búsquedas, no filas. `ConsultasPedido` se junta por persona, pedido y día. `GET .../consultas/resumen` → `usp_Portal_ConsultasResumen` (números, lo más buscado por personas distintas y "Lo que te piden y no tenés", mismo criterio y misma tarjeta `MasBuscado` del Dashboard). `GET .../consultas?dias&tipo&q&page` → `usp_Portal_ConsultasActividad` (tipo: articulo, noEsta, sinStock, pedido). `stockAlConsultar` NULL = no lleva stock (cuenta como que hay).

## Revisión humana / Reclamos
El bot pausa el chat (`Chats.botActivo = 0`, `revisionHumana = 1`) si piden una persona o insultan y avisa a `Clientes.telefonoAlertas`. Portal: estado `revision` en `chatService`, `revision`/`revisionChats` en `/contadores` (Atención Humana en la campanita de la barra de arriba + toast en `Layout.jsx`; el título de la pestaña no lo muestra). **Atención Humana** (`/atencion-humana` = `<Chats modo="humano">`, lista de `GET .../humano-solicitado`). `Escalamientos` en la UI = **Reclamos** (`/reclamos` = `<Chats modo="reclamos">`, `GET .../reclamos-bandeja`, `usp_Portal_ReclamosBandeja`). Pendiente (`revisionHumana = 1`) / Atendido (`revisionHumanaAtendidaEn/Por`), procedures `usp_Portal_HumanoSolicitado*`. Pasa a Atendido al responder desde el portal o el celular (coexistencia, `smb_message_echoes`), al reactivar el bot o a mano (`POST .../humano-solicitado/:userId/estado` o `.../revision/atender`). Reactivar el bot (`usp_Portal_ChatBotSet`) guarda `Chats.historialDesdeId`: el bot solo le pasa a Claude los mensajes posteriores.

## Aprendizajes
Sección de `/configuracion-ia` (`aprendizajeService`, tabla `Aprendizajes`): pares pregunta → respuesta, a mano o con "Enseñarle esto al bot" en `Chats.jsx` (modal `AprendizajeForm.jsx`). El bot los suma al final del system prompt (`usp_Bot_AprendizajesActivos`, orden por id por la caché). Tope 50 activos. El bot no aprende solo.

## Horario del bot
Configuración IA, `PUT .../negocio/horario`, `usp_Portal_ClienteHorarioBot(Set)`, `Clientes.horarioBotDesde/Hasta` en hora Argentina (NULL = 24 hs). Fuera de horario el bot guarda y no responde; a la apertura responde lo pendiente (`horarioService` del bot).

## Ventas del Bot (links de compra)
`/ventas-bot` (`linkCompraService`, tabla `LinksCompra`, interruptor `ShopifyConexiones.linkCompra`): con Shopify el bot usa la tool `enviar_link_compra` (no `crear_pedido`) y manda el cart permalink con token (`attributes[whatsapp]` + `ref=wa-<token>`); el link lo arma el código, no Claude. Los webhooks de órdenes lo vinculan (`usp_Portal_LinkCompraVincular`): `enviado` → `comprado` → `pagado` | `cancelado`. No son `Pedidos`. **Solo cuenta como venta un link `pagado`**; `enviado` = "Sin comprar". Ver `docs/SHOPIFY.md`.

## Pedidos Shopify
`/pedidos-shopify` (`pedidoShopifyService`, `usp_Portal_PedidosShopifyListar`): solo lectura de `ShopifyOrdenes` con `estadoEnvio`, marcando las de links del bot. `dashboardService.iniciarSyncPeriodica` copia incremental cada 1 h. `/pedidos` (tabla `Pedidos`, `crear_pedido`) quedó fuera del menú; el resumen del asistente no la lee. Abre el detalle con `?ver=<id>`.

## Dashboard (pantalla de entrada)
`/dashboard`; `/inicio` redirige ahí y es a donde entra el cliente al loguearse. Inicio y Dashboard son una sola página (`pages/Dashboard.jsx`, tema noche en Laca) para un paneo rápido:
- **Cabecera** compacta: sello 竜, saludo, frase de hoy, en vivo; abajo el período y las fuentes de datos (abren su configuración). Fondo `components/Brasas.jsx`. Los pendientes no van ahí (están en la campanita y en Tu asistente).
- **Pulso** (con tienda): Ganancia, Facturación, ROAS (Ticket promedio sin publicidad), Vendió el bot (verde) y Casi vendió el bot (celeste; `sinPagar`: links del período sin pagar, lleva a Ventas del Bot). Mientras carga usa la forma guardada en `localStorage` `portal.pulso.<id>`.
- Tres secciones, mismo orden para todos: **Rentabilidad** (gráfico combinado con promedio y mejor día, dona "a dónde fue cada dólar", medidor de ROAS, conclusiones, canales y una tarjeta por fuente —Tienda, Meta Ads, Mercado Pago— con "Ver todo" en modal, `?ver=tienda|meta|mp`), **Tu asistente** (`components/Asistente.jsx`: `Logros` con lo vendido por links pagados + camino chat → link → pago, gráfico por día y `Trabajo`) y **Para resolver** (`SeccionResolver`: Necesita tu atención + Lo que te piden y no tenés; `GET .../inicio?desde&hasta`, `usp_Portal_InicioResumen/Extras` con `@desde/@hasta`; si el SQL no se corrió, `inicioService` vuelve a 7/30 días).
- **Un solo filtro de período para todo** (`components/CalendarioRango.jsx`). Con un modal abierto la página no scrollea (`Modal.jsx`).

### Rentabilidad
`dashboardService` + `metaAdsService`, tipo Escalafy, **todo en USD**.
- Órdenes Shopify → `ShopifyOrdenes`/`ShopifyOrdenItems` (con `unitCost`; sin costo usa `Articulos.costo` actual). Primera vez 1 año atrás, después incremental por `updatedAt` (cursor `ShopifyOrdenesSync`); webhooks `orders/*` → `programarSync`.
- Meta Ads por campaña y día → `MetaAdsDiario` (token cifrado en `MetaAdsConexiones`; sin token usa `WHATSAPP_ACCESS_TOKEN`).
- Costos extra en `DashboardConfig` (montos en USD). Lectura con `usp_Portal_DashboardDatos`; métricas (ganancia, ROAS, ROAS de equilibrio…) en `dashboardService.calcular`. Una orden cuenta si no está cancelada ni reembolsada entera (`reembolsado >= total`).
- Info de cada tarjeta: `DetalleMetrica` + `GET .../dashboard/detalle?fuente=ordenes|meta|mp` (`usp_Portal_DashboardDetalle`; mapa en `DETALLE` de `Dashboard.jsx`).
- Syncs en segundo plano al abrir; la página re-pide cada 4 s mientras `sincronizando`.
- Cotización: `cotizacionService` (currency-api en jsDelivr) → `CotizacionesDolar` (global); `DashboardConfig.cotizacionUsd` la fija.
- Mercado Pago (`mercadoPagoService`): `/v1/payments/search` por `date_last_updated` con cursor → `MercadoPagoPagos` (`costo` = monto − neto). Con MP la comisión es real y el % de Costos solo va a lo que no pasó por MP.
- OAuth: `POST .../meta-ads/oauth` y `.../mercadopago/oauth` devuelven la URL (state de `oauthStateService`), vuelven a `/meta/callback` y `/mercadopago/callback` (`routes/conexiones.js`, `setFlash`). Meta con varias cuentas: token cifrado en `session.metaPendiente` y selector (`?meta=elegir`). Sin variables de OAuth: carga manual.

## Barra de arriba, avisos y tooltips
- `components/BarraSuperior.jsx`: buscador Ctrl+K con filtros (Todo/Chats/Pedidos/Artículos/Secciones, Tab los recorre; `#1024` va directo a pedidos; Shift+Enter, Ctrl+clic o la rueda abren en otra pestaña), recientes en `localStorage` por Cliente, acciones (asistente, traer pedidos, atajos con filtros); resultados vía los `?q=` de `/chats`, `/pedidos-shopify` y `/articulos`. Interruptor del asistente, campanita y menú de usuario. Desde 1024 px el asistente queda en ícono + interruptor; el `Ctrl K` se oculta con container query si el campo mide < 340 px; en el celu el buscador es una pastilla (`.barra-buscar-celu`) que abre a todo el ancho.
- **Avisos** (`components/Avisos.jsx`, `ListaAvisos`): en el panel de la campana, sección "Problemas"/"Avisos" arriba de "En tus chats" (pendientes de `/contadores`). Con un error la campana se pone bermellón y late; el número suma avisos + pendientes. En > 1180 px además la pastilla "N problemas" (`BotonProblemas`) junto al buscador. Cada fila es su acción (botón que abre el formulario del Dashboard con `?abrir=meta|mp|costos`, o link). Fuentes: `GET .../avisos` (`dashboardService.avisosConexiones`) + los que publica la página con `usePublicarAvisos`.
- **Menú lateral** (`Layout.jsx`): contraído (solo íconos), se despliega encima del contenido al pasar el mouse; el botón del pie lo deja fijo (`portal.menuFijo`). La firma (dragón + Ryu Hub + 竜, `.marco-marca`) va fija arriba a la izquierda.
- **Tooltips** (`components/Tooltips.jsx`): reemplaza el `title` nativo por uno de laca flotante (`data-ayuda`, `data-ayuda-pie`); dentro de un `<dialog>` queda el nativo.
- Error de la app: `pages/ErrorApp.jsx`.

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
