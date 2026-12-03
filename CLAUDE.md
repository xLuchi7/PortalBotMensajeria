# Portal_Mensajeria

Panel web multi-cliente del bot de WhatsApp (`../Bot_Mensajeria`): cada Cliente (comercio) ve sus chats, artículos, pedidos, reclamos e integraciones. Un deploy (Railway, desde `main`: `npm run build` + `npm start`). Sin tests.

Stack: Node 22 + Express 5 (API JSON en `/api`), React 19 + React Router 7 con Vite (`client/`, `client/dist` no se commitea), Azure SQL con `mssql` (sin ORM), sesiones en tabla `Sesiones`. Dev: `npm run dev` (:3100) + `npm run dev:client` (:5173).

**Detalle de cada función (tiempo real, estado del chat, reclamos, dashboard, carritos, ventas del bot, alta e invitaciones, WhatsApp en un click, mail de cada Cliente, env vars): `docs/FUNCIONES.md`. Leer la sección antes de tocar esa función.** Shopify: `docs/SHOPIFY.md`.

## Reglas
- **SQL**: nunca `.sql` en el repo ni ejecutar DDL/DML. Todo va al final de `D:\SQL Scripts\Bot_Mensajeria.sql` (skill `sql-cambio`). Si el código lee columnas nuevas: avisar **correr el SQL antes de deployar**.
- **Todo SQL en stored procedures** `dbo.usp_Portal_<Accion>`, llamados con `ejecutar('dbo.usp_...', { p: [sql.Tipo, v] })` (`src/services/db.js`). No hay `.query()` ni `sql.Transaction` en `src/`. Cambios de una columna: `usp_Portal_ClienteCampoSet @campo`, `usp_Portal_ShopifyConexionCambiar @accion`.
- **Base compartida con el bot**: no renombrar/borrar columnas que use; el bot busca artículos por `nombre` exacto con `activo = 1`.
- **AguirreSRL** (Cliente 4, `tipoNegocio = 'pasajes'`) no usa el portal: su módulo (`../AguirreSRL`, `ControladorWhatsAppIA.cs`) llama a los mismos `usp_Portal_*` de chats, humano solicitado, aprendizajes y `ClienteCampoSet/Obtener`. Si cambiás parámetros/columnas de esos, revisá ese controlador. Su CSS (`wwwroot/css/WhatsAppIA/WhatsAppIA.css`) es propio, con el estilo de Aguirre: no se sincroniza con `styles.css`.
- **Multi-tenant**: la API de datos va bajo `/api/clientes/:clienteId/...` con `requireAuth` + `resolveClienteAccess`; toda query filtra por `clienteId`; `requireAdmin` para lo de admin. Las **URLs del front no llevan el Cliente** (`/dashboard`, `/chats`; admin en `/admin/*`): el id sale de `useClienteId()` (admin: `session.clienteActivo`). Nunca armar links `/clientes/${id}/...` (ver "URLs y Cliente activo" en `docs/FUNCIONES.md`).
- **Fechas**: columnas nuevas en hora Argentina `DATEADD(HOUR, -3, GETDATE())`. Tablas viejas (`Mensajes`, `Pedidos`, `Escalamientos`, `Chats`…) en UTC, se convierten con `Clientes.zonaHoraria`. `Logs.fecha` ya es Argentina.
- **UI** en español rioplatense (voseo). Toasts en Title Case: API responde `{ ok, tipo, mensaje }` con `ok`/`aviso`/`falla` de `api.js`; el front usa `useAvisar()`. `setFlash` solo para redirects de OAuth/Shopify.
- Sin dependencias nuevas salvo necesidad real (`fetch`/`crypto` nativos).
- **Comportamientos del bot** ("ante X, decí/hacé Y") → fila de `Aprendizajes` del Cliente: `INSERT` idempotente (`IF NOT EXISTS ... pregunta LIKE`) en `Bot_Mensajeria.sql`, `creadoPor = N'Configuración inicial'`. No tocar el prompt del bot ni `contextoNegocio`.
- **Commits** solo si el usuario pide, en inglés, flujo completo sin preguntar: `git fetch` → commit en `luchi` → push → `main`: `merge --ff-only origin/main` + `merge --no-ff luchi` → push → `luchi`: `merge --ff-only main` + push. Terminar en `luchi`.

## Seguridad (no romper)
- CSRF: todo no-GET en `/api` exige `X-Requested-With` (lo pone `api()` de `client/src/lib/api.js`; nunca `fetch` directo) y rechaza `Sec-Fetch-Site` ajeno. Solo JSON. `/api/interno/eventos` usa Bearer del bot.
- `requireAuth` revalida cada 30 s (`usp_Portal_SesionValidar`). Tras cambiar usuarios/Clientes: `invalidar()` + `eventos.cerrarUsuario/cerrarCliente`.
- Login: bcrypt 12, mínimo 10 caracteres, `limiteService` por IP y email.
- Recurso externo nuevo → sumarlo a la CSP de `index.js`. Webhooks Shopify: firma de la app de esa conexión. `router.param('id')`: enteros.

## Mapa
- `index.js`: el orden importa. `shopifyRoutes.webhookRouter` antes de parsers/sesión (body crudo) → estáticos → `express.json` → sesión → `/api` → `/shopify` → fallback a `client/dist/index.html`.
- `src/routes/api.js`: toda la API. `shopify.js`: webhooks + OAuth. `conexiones.js`: callbacks Meta/MP. `tiendas.js`: webhooks y OAuth de Tiendanube/Mercado Libre (el webhook router va antes de los parsers, como Shopify).
- `src/services/`: uno por tabla/feature (`chatService`, `articuloService`, `metaService` + `whatsappService` (Embedded Signup, plantillas), `flowService` (formularios), `campaniaService`, `tiendaService` + `tiendanubeService` + `mercadoLibreService` + `tiendasSyncService`, `tareaService` (lease de tareas periódicas), `emailConfigService`, `invitacionService`, `shopify*`, `dashboardService`, `carritoService`, `eventosService`, `logService`, `cryptoService`…).
- `client/src/`: `App.jsx` (rutas, `<Privada admin>`, `<ConCliente>`, redirects de links viejos), `lib/auth.jsx` (`useAuth`, `useClienteId`, `elegirCliente`), `pages/` (una por pantalla), `components/Layout.jsx` (menú `GRUPOS`, `useCliente()`), `components/ui.jsx` (`PageHead`, `PageHelp`, `Stats`, `Empty`, `TablaCargando`, `ErrorCarga`, `Pagination`, `useTitulo`), `Toasts.jsx`, `Confirm.jsx`, `Modal.jsx`, `Form.jsx`, `lib/` (`api.js`, `eventos.jsx` con `useEnVivo`, `format.js`, `icons.js`).
- `client/src/styles.css`: un solo CSS con secciones `/* ── Nombre ── */` y variables en `:root`.
- Pantalla que se actualiza sola: `useEnVivo`, nunca `setInterval` (ver tiempo real en `docs/FUNCIONES.md`).

## Cómo trabajar
- Leer lo mínimo: `Grep` para ubicar, `Read` con `offset/limit`; no releer.
- Verificar sin tocar la base real: skill `probar-cambios`. Página nueva: skill `nueva-pagina`.
- Respuestas cortas, en español.
