# Separación de bases: BotMensajeria (núcleo WhatsApp IA) y RyuHub (producto)

Desde el 2026-12-14 cada base tiene un dueño:

| Base | La usa | Qué tiene |
|---|---|---|
| `BotMensajeria` | Solo el bot (`Bot_Mensajeria`) | Núcleo WhatsApp IA: `Clientes` (config del bot), chats, mensajes, adjuntos, `ChatEventos`, aprendizajes, reclamos y revisión humana, Flows, campañas, plantillas, saldo de IA, mail y alertas, logs, `ConsultasPasaje` |
| `RyuHub` | Solo el portal | Producto: `Clientes` (mismo id, espejo + `limiteUsuarios`), usuarios y perfiles, tiendas (Shopify, Tiendanube, ML), catálogo, pedidos, links de compra, carritos, envíos, facturas ARCA, Meta Ads, MCP, dashboard |

## Cómo se hablan

- **Portal → núcleo**: `ejecutarBot()` (`src/services/db.js`) llama `POST {BOT_URL}/portal/proc` con `BOT_API_TOKEN`; el bot ejecuta el `usp_Portal_*` en su base. Mismo formato que `ejecutar()`. Los `usp_Bot_*` no se pueden llamar.
- **Datos combinados**: Azure SQL no cruza bases. Lo que antes era un JOIN se junta en JS:
  - Nombre del contacto en pedidos, links, envíos, facturas y consultas: `chatService.conNombres()` (`usp_Portal_ChatsNombres`). Buscar por nombre: `idsPorNombre()` → `@userIdsNombre`.
  - Inicio: `usp_Portal_InicioResumenChat` (bot) + `usp_Portal_InicioResumen` (RyuHub); contadores y alertas suman `usp_Portal_PedidosPendientesContar`.
  - Ventas: `usp_Portal_VentasExtras` (RyuHub, RS6 = pagos) → `usp_Portal_VentasChat` (bot).
  - Onboarding y checklist: `usp_Portal_NucleoResumen` (bot).
- **Estado del chat** (Compró, Link Enviado, Intención): tabla `ChatEventos` del bot. La escriben el bot (respuesta `evento` de una herramienta) y el portal (`usp_Portal_ChatEventoRegistrar` cuando un link se compra o paga).
- **Alta de Cliente**: `usp_Portal_ClienteCrear` en el bot da el id; `usp_Portal_ClienteAlta @id` crea la misma fila en RyuHub (ahí `Clientes.id` no es IDENTITY). Los cambios de Cliente van a las dos (`escribirEnLasDos`).
- **Herramientas del bot**: el bot no sabe de catálogos ni pasajes. Por Cliente elige un proveedor (`Bot_Mensajeria/src/services/herramientasService.js`):
  - Sistema propio (`Clientes.apiExternaUrl` + `apiExternaToken`): `GET {url}/herramientas` (manifiesto) y `POST {url}/herramientas/{nombre}`.
  - Clientes de RyuHub: lo mismo contra `{PORTAL_URL}/api/interno/bot` (`src/services/herramientasBotService.js`, prompt `src/prompts/tienda.txt`).
  - Perfil `pasajes` (AguirreSRL): adaptador local `pasajesService` hasta que su sistema publique el manifiesto.
- **Módulo embebido** (`src/services/embebidoService.js`): un sistema propio pide `POST /api/externo/embebido/link` (Bearer = su `apiExternaToken`) y abre `/embebido?t=` en un iframe; la sesión solo ve su Cliente y las secciones del núcleo. Orígenes permitidos: `EMBEBIDO_ORIGENES`.

## Corte (una sola vez)

Ya está corrido en `BotMensajeria` (aditivo, no rompe lo que está en producción): bloques A, B, C y D de `D:\SQL Scripts\Bot_Mensajeria.sql` (2026-12-14).

1. Avisar a LUMA: unos minutos sin pedidos nuevos por el bot.
2. Si hay bloques pendientes de `Bot_Mensajeria.sql` que tocan tablas de RyuHub (por ejemplo `usp_Portal_TiendaPedidosAnonimizar`), correrlos antes en `BotMensajeria`, así viajan en la copia.
3. En `master`:
   ```sql
   DROP DATABASE RyuHub;
   CREATE DATABASE RyuHub AS COPY OF BotMensajeria (SERVICE_OBJECTIVE = 'Basic');
   -- esperar: SELECT name, state_desc FROM sys.databases WHERE name = 'RyuHub';  (ONLINE)
   ```
4. En `RyuHub`: correr `D:\SQL Scripts\RyuHub.sql` entero (idempotente).
5. Railway, portal: `DB_NAME=RyuHub`, `EMBEBIDO_ORIGENES=https://<dominio de AguirreSRL>`. Deploy del portal y del bot (`main`). El bot ya tiene `PORTAL_URL` y `PORTAL_API_TOKEN`.
6. Probar: Inicio, Chats, Ventas, Pedidos; por WhatsApp a LUMA: "qué tienen?" (lista de productos), pedir fotos, armar un link de compra.
7. Filas escritas por el código viejo entre el paso 3 y el 5 quedan solo en `BotMensajeria`. Compararlas en cada base y pasar a mano las que falten:
   ```sql
   SELECT MAX(id) FROM dbo.LinksCompra; SELECT MAX(id) FROM dbo.Pedidos; SELECT MAX(id) FROM dbo.ConsultasArticulo;
   ```
8. Con todo andando (uno o dos días): correr en `BotMensajeria` el último bloque de `Bot_Mensajeria.sql` ("PASO FINAL DEL CORTE"). Borra de la base del bot las tablas, vistas y procedures de RyuHub.
9. AguirreSRL: `RyuHubUrl` en Railway y deploy. Probar el menú **WhatsApp IA (RyuHub)**.

**Volver atrás** (antes del paso 8): deploy anterior del portal y del bot con `DB_NAME=BotMensajeria`. Lo que se haya escrito en RyuHub mientras tanto hay que pasarlo a mano.

## Lo que falta (después de validar el módulo embebido en AguirreSRL)

- AguirreSRL sigue leyendo la base del bot por connection string (`ConnectionStrings__BotMensajeria`) en su módulo WhatsApp IA y en sus servicios (`SaldoIA`, `AlertasMail`, `AvisosWhatsApp`, `EnvioWhatsApp`, `MetaWhatsApp`, `VentasAbandonadasService`, `VentasWebServicio`).
  - Funciona: ninguno de esos procedures usa tablas de RyuHub.
  - Para sacarlo hay que:
    - reemplazar sus pantallas por el módulo embebido;
    - pasar los envíos y avisos a la API del bot con su token;
    - dejar de acreditar saldo desde su Mercado Pago (las recargas se hacen en el módulo).
- AguirreSRL publica su manifiesto de herramientas (`/api/bot/herramientas`). Después se borran del bot `pasajesService`, `prompts/pasajes.txt` y `tipoNegocio`.
