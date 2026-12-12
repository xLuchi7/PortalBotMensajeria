# Portal_Mensajeria

Panel web multi-cliente del bot de WhatsApp (`../Bot_Mensajeria`). Node 22 + Express 5 (API JSON `/api`), React 19 + Router 7 + Vite (`client/`), Azure SQL con `mssql`. Deploy Railway desde `main`. Sin tests. Dev: `npm run dev` (:3100) + `npm run dev:client` (:5173).

**Antes de tocar una función, leer SOLO su sección de `docs/FUNCIONES.md`** (`grep -n '^## '` + `Read` con offset/limit; nunca entero). Ahí también: cargas/loaders, mapa de servicios y front, env vars. Shopify: `docs/SHOPIFY.md`.

## Reglas
- **SQL**: nunca `.sql` en el repo ni ejecutar DDL/DML; todo al final de `D:\SQL Scripts\Bot_Mensajeria.sql` (skill `sql-cambio`). Si el código lee columnas nuevas: avisar **correr el SQL antes de deployar**. Todo en procedures `dbo.usp_Portal_<Accion>` vía `ejecutar()` de `src/services/db.js` (sin `.query()` ni `sql.Transaction`). Una columna: `usp_Portal_ClienteCampoSet @campo`, `usp_Portal_ShopifyConexionCambiar @accion`.
- **Base compartida con el bot**: no renombrar/borrar columnas que use; busca artículos por `nombre` exacto con `activo = 1`.
- **AguirreSRL** (Cliente 4, `pasajes`) no usa el portal pero `../AguirreSRL` (`ControladorWhatsAppIA.cs`) llama a los `usp_Portal_*` de chats, humano solicitado, aprendizajes y `ClienteCampoSet/Obtener`: si cambiás sus parámetros/columnas, revisalo. Su CSS no se sincroniza.
- **Multi-tenant**: API bajo `/api/clientes/:clienteId/...` con `requireAuth` + `resolveClienteAccess`, todo filtra por `clienteId`, `requireAdmin` para admin. Ruta nueva → `REGLAS` de `permisoService.js`; pantalla nueva → `MODULO_DE_PANTALLA` de `client/src/lib/permisos.js`. URLs del front sin Cliente (`/chats`, admin `/admin/*`); id con `useClienteId()`. Nunca links `/clientes/${id}/...`.
- **Fechas**: columnas nuevas `DATEADD(HOUR, -3, GETDATE())`. Tablas viejas (`Mensajes`, `Pedidos`, `Escalamientos`, `Chats`) en UTC, se convierten con `Clientes.zonaHoraria`.
- **Pantallas**: `<PageHead icono titulo sub>` con el ícono del menú (`GRUPOS`/`ADMIN` de `Layout.jsx`). Cargas: esqueleto si se conoce la forma, si no `<CargaRyu />`, nunca los dos; esperas por filtros/período con datos viejos: `<CargaFlotante>`; `spinner-sm` solo en botones (detalle en FUNCIONES "Cargas"). Actualización en vivo: `useEnVivo`, nunca `setInterval`. Pantallas grandes: `vh`/`vw` / `var(--zoom)` y coordenadas / `zoom()` (`lib/escala.js`).
- **Estilos**: un solo `client/src/styles.css`, tema noche paleta Laca; solo variables, sin colores fijos; errores en `--danger`/`--rosado`.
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
