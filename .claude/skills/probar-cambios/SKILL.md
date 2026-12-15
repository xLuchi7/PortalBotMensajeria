---
name: probar-cambios
description: Use to verify a change in Portal_Mensajeria without touching the production database: running the React frontend in Chrome against an in-memory fake backend, testing services against a fake DB, mocking Shopify, or smoke-testing the API.
---

# Verificar cambios

No hay tests en el repo y la `.env` apunta a la base de **producción**: nunca escribir en ella. Los scripts de prueba van en el scratchpad (no en el repo), con la ruta del repo como argumento, y se escriben con el Write tool (los heredocs con comillas fallan en este Git Bash).

## Portal completo en el navegador (lo más útil)

En esta carpeta hay dos archivos listos:

- `fake-server.js` levanta el `index.js` real con **todos los servicios de datos reemplazados por versiones en memoria**, vía `require.cache`. Hay dos clientes (1 con Shopify conectado, 2 sin app) y dos usuarios: `admin@test.com`/`admin` y `cliente@test.com`/`cliente`. Escucha en :3197, y en :3198 expone `GET /inject?cliente=1&user=598...&texto=...`, que simula un mensaje entrante para probar el tiempo real. Si agregás funciones a un servicio, sumalas al stub correspondiente.
- `dash-stub.js`: datos del Dashboard (cliente 1 con Shopify + Meta, cliente 2 sin nada); copialo junto con `fake-server.js`.
- `e2e.js` recorre todas las pantallas en Chrome headless (puppeteer-core + el Chrome instalado en `C:/Program Files/Google/Chrome/Application/chrome.exe`). Imprime `OK`/`FAIL` por paso, los errores de consola y los HTTP ≥ 400, y guarda capturas en `shots/`. Mirá las capturas con Read para revisar lo visual.

- Adjuntos del chat (prendidos, `ADJUNTOS_ACTIVOS=1`): el chat `5491132101982` del Cliente 1 trae una foto PNG (adjunto 501), un PDF (502) y una nota de voz sin archivo. `blobService` es un Blob en memoria: `GET /api/clientes/1/adjuntos/:id` redirige a `/__blob/<ruta>` (lo sirve el mismo puerto, con Range) y lo que se manda queda ahí.
- `e2e-rutas.js` (Chrome) y `api-cuentas.js` (API): URLs sin Cliente (`/dashboard`, selector del admin, links viejos `/clientes/:id/*`), alta por invitación, activar cuenta, recuperar contraseña y `/bienvenida`. El fake-server guarda el último link de invitación en `GET :3198/ultimo-link`. Corrélos con el fake-server recién levantado (cambian datos).
- `e2e-whatsapp.js` (Chrome, con un SDK de Facebook falso por request interception que simula el popup y el postMessage) y `api-whatsapp.js` (API): Conectar WhatsApp, plantillas del sistema, crear/validar/borrar plantillas. El fake-server tiene el Cliente 1 conectado "por Ryu" y el 2 sin WhatsApp.
- `e2e-mail.js` (API + Chrome): tarjeta Mail, asistente "Usar mi Gmail" (la contraseña `abcdabcdabcdabcd` anda, cualquier otra la rechaza el bot falso) y volver al de Ryu.
- `e2e-formularios.js` (Chrome) y `api-formularios.js` (API): Formularios de WhatsApp (asistente Modelo → Preguntas → Cómo le llega → Revisar, publicar, duplicar, mandar desde el chat, respuestas en vivo, botón de formulario en una plantilla, celular).
- `e2e-fase56.js` (Chrome): tarjetas Tiendanube/Mercado Libre en Integraciones, `/tiendas` (ventas y responder preguntas de ML; una respuesta con `@` o `http` la rechaza el ML falso), `/campanias` (crear programada y "ahora", detalle con envío fallido —un número que termina en `999` no existe—, pausar, cancelar, bajas). El Cliente 1 tiene ML conectado y la plantilla `promo_mes` aprobada; el envío de campañas y los ticks de entregado/leído (cada 2 s) son en memoria.
- `meta-stub.js` (lo carga `fake-server.js`; copialo junto): procs de Meta Ads en memoria + Graph API falsa por `global.fetch`. Cliente 1 con la cuenta `act_1234567890` (ARS) y todos los permisos, Cliente 2 sin Meta. Un creativo con "falla" en el nombre lo rechaza Meta; el objeto `555555` es de otra cuenta. `GET :3199/graph-log` lista las llamadas a Graph (`?limpiar=1`). `api-meta.js` (API: conexión, creativos, imagen y video por partes, vista previa, lanzar nueva/existente, reintento parcial, gestor, aislamiento entre Clientes) y `e2e-meta.js` (Chrome: Creativos, Lanzador, Campañas, tarjeta de Integraciones; responde las vistas previas de facebook.com con un HTML falso).
- `equipo-stub.js` (lo carga `fake-server.js`; copialo junto): usuarios y perfiles de cada Cliente y Claude (OAuth + MCP) en memoria. El Cliente 1 trae el perfil **Vendedor** y el usuario `vendedor@test.com`/`vendedor123` con ese perfil. `api-equipo.js` (API: perfiles, invitar, anti-escalada, último acceso total, permisos por ruta, OAuth completo con PKCE, herramientas del MCP según el perfil, refresh, revocar) y `e2e-equipo.js` (Chrome: /usuarios, editor de perfiles, tarjeta Claude, pantalla /autorizar, menú y "Sin acceso" del vendedor, chips de solo lectura). Corrélos con el fake-server recién levantado.
- `saldo-stub.js` (lo carga `fake-server.js`; copialo junto): Saldo de IA en memoria + Mercado Pago falso. Cliente 1 con cobro activo y US$ 3,20 (saldo bajo); la preferencia vuelve directo a `/saldo` con el pago aprobado y US$ 13 sale rechazado. `api-saldo.js` (API: permisos, recarga, verificar sin duplicar, webhook, rechazo, admin) y `e2e-saldo.js` (Chrome: pastilla de la barra, /saldo, recarga, celu, panel del admin). Con el fake-server recién levantado.
- `servicios/test-fase4.js`, `test-fase5.js`, `test-fase6.js`, `test-shopify-publica.js`: servicios con DB y APIs falsas (lease de tareas, reintento de DB, Tiendanube/ML con OAuth, webhooks firmados y renovación de token, campañas con límite por tier y errores de Meta). `node servicios/test-fase5.js "D:/Mis Proyectos/Portal_Mensajeria"`; imprimen `OK`/`FAIL`.

Pasos:
1. Copiá los dos archivos a una carpeta del scratchpad y corré `npm init -y && npm i puppeteer-core` ahí, no en el repo.
2. En el repo, `npm run build` (el servidor sirve `client/dist`).
3. `node fake-server.js "D:/Mis Proyectos/Portal_Mensajeria" &` y después `node e2e.js`.
4. Para reiniciar el server, buscá el PID con `netstat -ano | grep :3197` y cortalo con `taskkill //PID <pid> //F`.

Tené en cuenta:
- Con el login por formulario y la contraseña `cliente`, Chrome muestra el aviso de "contraseña filtrada", que bloquea el mouse en el navegador de prueba. Para ese usuario logueate con `fetch('/api/login')` (con el header `X-Requested-With: portal`, que la API exige en todo lo que no sea GET) y después `page.goto`.
- Los toasts (arriba a la derecha) pueden tapar botones: cerralos con un clic antes de hacer clic ahí.
- Los `<th>` se muestran en mayúsculas por CSS, así que compará `innerText` sin distinguir mayúsculas.

## API sola

Con el `fake-server.js` levantado: `curl -s -c c.txt -b c.txt -H 'Content-Type: application/json' -H 'X-Requested-With: portal' -X POST -d '{"email":"admin@test.com","password":"admin"}' localhost:3197/api/login` y después las rutas `/api/...` con la misma cookie.

## Servicios (SQL) con DB falsa

Para probar el SQL de un servicio, reemplazá `db.js` antes de requerirlo:
```js
const path = require('path'); const realSql = require(root + '/node_modules/mssql');
const req = () => { const inputs = {}; const r = { input(k, t, v) { inputs[k] = v === undefined ? t : v; return r; },
  async query(q) { if (/FROM Tabla/.test(q)) return { recordset: [/* filas */] }; return { recordset: [], rowsAffected: [1] }; } }; return r; };
require.cache[path.resolve(root, 'src/services/db.js')] = { id: 'db', filename: 'db', loaded: true,
  exports: { sql: realSql, getPool: async () => ({ request: req }) } };
```
Para Shopify, reemplazá `global.fetch` y respondé según la URL o el body. Seteá `process.env.SESSION_SECRET` antes de requerir (lo usa el cifrado).

## Contra la base real

Solo lectura: `npm run build`, después `PORT=3197 timeout 15 node index.js &`, y `curl` a rutas GET nada más.
