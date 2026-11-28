---
version: 1
slug: "client-src-pages-login-jsx"
primary_target: "client/src/pages/Login.jsx"
related_targets: []
---

# Login

Scope: `client/src/pages/Login.jsx` + sección Login de `client/src/styles.css`. Mode: operate (la tarea es ingresar), con impacto de primera vez.

Audiencia: comercios que ya son clientes, entrando por primera vez (muchas veces desde el celular, con el link que les pasa el equipo) y después muy de vez en cuando. Tarea: email + contraseña → Ingresar. Debe sentir "esto es de otro nivel" por calidad de pieza, sin explicar ni vender nada (el login anterior se sentía un anuncio: título comercial, demos de chat/pedido, métrica +18 %, chips de funciones; todo eso sale).

Restricciones: misma lógica de login (errores, Bloq Mayús, ver contraseña, redirección `desde`), sin dependencias nuevas, respetar `prefers-reduced-motion`, celular igual de importante que la compu.

## Direction contract

THESIS: La trama de puntos del portal ocupa toda la noche y es el material del login: ondas de luz recorren la trama y desembocan en la tarjeta del formulario. Rechaza el split de venta (título comercial + demos + chips + métricas inventadas).

OWN-WORLD: Noche Menú (#0e1024) a pantalla completa; trama de puntos cada 28px en blanco al 14%; puntos encendidos en lavanda (#c4b5fd) y estelas violetas (#a18fff→blanco); brillo violeta radial detrás de la tarjeta; tarjeta de día blanca de 22px con halo violeta; Inter 800 con tracking apretado; botón principal en el degradé violeta del sistema.

STORY: El cliente entiende que entra a un lugar propio y cuidado, cree que el producto es de otro nivel, escribe su email y contraseña e ingresa.

FIRST VIEWPORT: Compu: sello de marca arriba a la izquierda; bienvenida en dos líneas (~76px) a la izquierda, centrada en vertical; tarjeta blanca de 460px a la derecha, centrada en vertical, con Ingresar adentro; ondas concéntricas de puntos encendidos alrededor de la tarjeta. Celular (390×844): noche arriba con sello y bienvenida (~40px) sobre la trama; tarjeta abajo a todo el ancho; Ingresar visible sin scroll. Signature move: ondas de luz nacen en la tarjeta y viajan hacia afuera por la trama (canvas); al enfocar un campo o escribir sale un pulso nuevo; al ingresar, una onda más fuerte. Motion: ease-out exponencial, contenido visible desde el inicio; reduced-motion = trama quieta con un anillo fijo.

FORM: Trama viva, posición 6 de mi lista ordenada; seed:5b713b5dd1c76ce2.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
