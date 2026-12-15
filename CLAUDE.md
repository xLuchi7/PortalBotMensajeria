# Portal_Mensajeria

Panel web multi-cliente del bot de WhatsApp (`../Bot_Mensajeria`). Node 22 + Express 5 (API JSON `/api`), React 19 + Router 7 + Vite (`client/`), Azure SQL con `mssql`. Deploy Railway desde `main`. Sin tests. Dev: `npm run dev` (:3100) + `npm run dev:client` (:5173).

**Antes de tocar una función, leer SOLO su sección de `docs/FUNCIONES.md`** (`grep -n '^## '` + `Read` con offset/limit; nunca entero). Ahí también: cargas/loaders, mapa de servicios y front, env vars. Shopify: `docs/SHOPIFY.md`.

## Reglas
- **Dos bases** (`docs/SEPARACION_BASES.md`): `RyuHub` (producto: usuarios, tiendas, catálogo, pedidos, links, envíos, facturas, Meta Ads) con `ejecutar()`; `BotMensajeria` (núcleo WhatsApp IA: chats, mensajes, `ChatEventos`, aprendizajes, reclamos, flows, campañas, plantillas, saldo, mail, logs) solo con `ejecutarBot()` (pasarela del bot). Sin JOIN entre bases: se junta en JS (nombres de chat con `chatService.conNombres`/`idsPorNombre`). `Clientes` está en las dos con el mismo id: cambios con `escribirEnLasDos`.
- **SQL**: nunca `.sql` en el repo ni ejecutar DDL/DML; va al final de `D:\SQL Scripts\RyuHub.sql` o `D:\SQL Scripts\Bot_Mensajeria.sql` según la base (skill `sql-cambio`). Si el código lee columnas nuevas: avisar **correr el SQL antes de deployar**. Todo en procedures `dbo.usp_Portal_<Accion>` (sin `.query()` ni `sql.Transaction`). Una columna: `usp_Portal_ClienteCampoSet @campo`, `usp_Portal_ShopifyConexionCambiar @accion`.
- **El bot no sabe de negocios**: catálogo, pedidos y links son herramientas que RyuHub le sirve en `/api/interno/bot/*` (`herramientasBotService.js`, prompt `src/prompts/tienda.txt`). No renombrar/borrar columnas del núcleo que use el bot.
- **AguirreSRL** (Cliente 4, `pasajes`) todavía lee `BotMensajeria` directo (`ControladorWhatsAppIA.cs` y sus servicios: chats, humano solicitado, aprendizajes, saldo, `ClienteCampoSet/Obtener`): si cambiás esos procedures, revisalo. Ya tiene el módulo embebido de RyuHub (`embebidoService.js`). Su CSS no se sincroniza.
- **Multi-tenant**: API bajo `/api/clientes/:clienteId/...` con `requireAuth` + `resolveClienteAccess`, todo filtra por `clienteId`, `requireAdmin` para admin. Ruta nueva → `REGLAS` de `permisoService.js`; pantalla nueva → `MODULO_DE_PANTALLA` de `client/src/lib/permisos.js`. URLs del front sin Cliente (`/chats`, admin `/admin/*`); id con `useClienteId()`. Nunca links `/clientes/${id}/...`.
- **Fechas**: columnas nuevas `DATEADD(HOUR, -3, GETDATE())`. Tablas viejas (`Mensajes`, `Pedidos`, `Escalamientos`, `Chats`) en UTC, se convierten con `Clientes.zonaHoraria`.
- **Pantallas**: `<PageHead icono titulo sub>` con el ícono del menú (`GRUPOS`/`ADMIN` de `Layout.jsx`). Cargas: esqueleto si se conoce la forma, si no `<CargaRyu />`, nunca los dos; esperas por filtros/período con datos viejos: `<CargaFlotante>`; `spinner-sm` solo en botones (detalle en FUNCIONES "Cargas"). Actualización en vivo: `useEnVivo`, nunca `setInterval`. Pantallas grandes: `vh`/`vw` / `var(--zoom)` y coordenadas / `zoom()` (`lib/escala.js`).
- **Estilos**: un solo `client/src/styles.css`, tema noche paleta Laca. **Antes de pintar nada, mirar la tabla "Qué color para qué" de `DESIGN.md`** (urgente/error `--estado-error`/`--estado-error-texto`, pendiente velo de oro, bermellón solo sello). Solo `var(--…)` del `:root` Laca: **nada de hex, `rgb()` ni `rgba()` de color** (blanco/negro translúcido solo para velos y sombras; el color con `color-mix(in srgb, var(--rol) N%, transparent)`). No existen `--verde`, `--celeste`, `--azul`, `--rosado`, `--violeta`: un `var()` sin definir no da error, deja la regla sin color. Sin Tailwind (`#86efac`, `#7dd3fc`, `#f59e0b`…): jade/porcelana/oro de la paleta. Dentro de `.main`/`.modal` los nombres viejos (`--success`, `--info`, `--danger`, `--warning`, `--text*`, `--card`, `--border*`, `--primary*`) ya apuntan a los roles Laca, pero **fuera de ellos (Landing, login, páginas sueltas) valen colores del tema claro**: ahí usá los roles (`--estado-*`, `--laca-*`, `--accion`). Chequeo: `grep -nE "#[0-9a-fA-F]{3,8}|rgba?\\(" ` sobre lo que tocaste, y `.claude/skills/impeccable/scripts/impeccable.cmd detect <archivo>` (`design-system-color` = color fuera de la paleta).
- **UI** en rioplatense (voseo). Toasts Title Case: API `{ ok, tipo, mensaje }` con `ok`/`aviso`/`falla` de `api.js`; front `useAvisar()`. `setFlash` solo para redirects OAuth.
- Sin dependencias nuevas salvo necesidad real.
- **Comportamientos del bot** ("ante X, decí Y") → `INSERT` idempotente en `Aprendizajes` (`IF NOT EXISTS ... pregunta LIKE`, `creadoPor = N'Configuración inicial'`) en `Bot_Mensajeria.sql`. No tocar prompt ni `contextoNegocio`.
- **Commits** solo si se pide, en inglés, sin preguntar: `git fetch` → commit en `luchi` → push → `main`: `merge --ff-only origin/main` + `merge --no-ff luchi` → push → `luchi`: `merge --ff-only main` + push. Terminar en `luchi`.

## Seguridad (no romper)
- CSRF: no-GET en `/api` exige `X-Requested-With` (lo pone `api()` de `client/src/lib/api.js`; nunca `fetch` directo). `/api/interno/eventos`: Bearer del bot.
- `requireAuth` revalida cada 30 s. Tras cambiar usuarios/Clientes: `invalidar()` + `eventos.cerrarUsuario/cerrarCliente`.
- Login: bcrypt 12, mín. 10 caracteres, `limiteService`. Recurso externo nuevo → CSP de `index.js`. `router.param('id')`: enteros.

## Mapa
- `index.js` (el orden importa): webhooks Shopify/tiendas (body crudo) → estáticos → `mcp.js` (parsea solo) → `express.json` → sesión → `/api` → `/shopify` → fallback `client/dist/index.html`.
- Rutas: `src/routes/api.js` (toda la API), `metaAdsApi.js`, `mcp.js` (Claude), `shopify.js`, `conexiones.js` (Meta/MP), `tiendas.js` (Tiendanube/ML). Servicios: `src/services/<feature>Service.js`.

## Cómo trabajar (ahorrar tokens)
- `Grep` para ubicar, `Read` con `offset/limit`; no releer ni leer archivos enteros grandes (`api.js`, `styles.css`, `FUNCIONES.md`).
- No usar subagentes salvo pedido. Verificar con skill `probar-cambios` solo si el cambio lo amerita. Página nueva: skill `nueva-pagina`.
- Respuestas cortas, en español, sin resumir lo que ya se ve en el diff.
- Front: `components/Desplegable.jsx` en vez de `<select>` nativo. Estilos nuevos solo con roles/tokens de la paleta Laca (`DESIGN.md`), nada de hex ni rgba sueltos.
