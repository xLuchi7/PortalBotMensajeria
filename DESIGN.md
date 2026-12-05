---
name: Ryu Hub
description: El panel de laca donde cada comercio ve y controla lo que su asistente de WhatsApp hace por él.
colors:
  oro: "#e8c36a"
  oro-claro: "#f7e3a6"
  oro-hondo: "#a87d32"
  oro-tinta: "#1b1407"
  bermellon: "#f0583c"
  bermellon-texto: "#ff8a70"
  bermellon-claro: "#ffb4a3"
  laca-marco: "#0b0a0c"
  laca-hoja: "#121013"
  laca-panel: "#17151a"
  laca-tarjeta: "#18161b"
  laca-panel-alto: "#1f1c22"
  laca-flotante: "#1c191f"
  laca-borde: "rgba(255, 236, 200, 0.09)"
  laca-borde-fuerte: "rgba(255, 236, 200, 0.16)"
  laca-texto: "#f5efe4"
  laca-sub: "#b9b0a1"
  laca-muted: "#8f8779"
  marfil: "#d8cfbf"
  oro-apagado: "#a08d66"
  verde-bien: "#86efac"
  celeste-espera: "#7dd3fc"
typography:
  display:
    fontFamily: "Sora, Manrope, system-ui, sans-serif"
    fontSize: "clamp(2.2rem, 3.6vw, 3.6rem)"
    fontWeight: 800
    lineHeight: 1.02
    letterSpacing: "-0.045em"
  headline:
    fontFamily: "Sora, Manrope, system-ui, sans-serif"
    fontSize: "clamp(1.45rem, 2.1vw, 1.9rem)"
    fontWeight: 800
    lineHeight: 1.1
    letterSpacing: "-0.04em"
  seccion:
    fontFamily: "Sora, Manrope, system-ui, sans-serif"
    fontSize: "1.45rem"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "-0.035em"
  title:
    fontFamily: "Sora, Manrope, system-ui, sans-serif"
    fontSize: "0.98rem"
    fontWeight: 700
    letterSpacing: "-0.015em"
  numeral:
    fontFamily: "Sora, Manrope, system-ui, sans-serif"
    fontSize: "clamp(1.6rem, 2.2vw, 2.15rem)"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.045em"
    fontFeature: "tnum"
  body:
    fontFamily: "Manrope, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Manrope, system-ui, sans-serif"
    fontSize: "0.68rem"
    fontWeight: 600
    letterSpacing: "0.14em"
  kanji:
    fontFamily: "'Noto Serif JP', 'Yu Mincho', 'Hiragino Mincho ProN', serif"
    fontWeight: 700
rounded:
  xs: "9px"
  sm: "10px"
  nav: "11px"
  md: "14px"
  lg: "16px"
  modal: "20px"
  xl: "22px"
  pill: "999px"
spacing:
  xs: "0.35rem"
  sm: "0.6rem"
  md: "0.9rem"
  lg: "1.3rem"
  xl: "2.8rem"
components:
  button-primary:
    backgroundColor: "{colors.oro}"
    textColor: "{colors.oro-tinta}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "0.6rem 1.1rem"
  button-outline:
    backgroundColor: "rgba(255, 255, 255, 0.04)"
    textColor: "{colors.laca-texto}"
    rounded: "{rounded.sm}"
    padding: "0.6rem 1.1rem"
  button-outline-hover:
    backgroundColor: "rgba(232, 195, 106, 0.14)"
    textColor: "{colors.laca-texto}"
  input:
    backgroundColor: "rgba(255, 255, 255, 0.05)"
    textColor: "{colors.laca-texto}"
    rounded: "{rounded.sm}"
    padding: "0.65rem 0.8rem"
  card:
    backgroundColor: "{colors.laca-tarjeta}"
    textColor: "{colors.laca-texto}"
    rounded: "{rounded.md}"
    padding: "1.15rem 1.25rem"
  kpi-destacado:
    backgroundColor: "{colors.oro}"
    textColor: "{colors.oro-tinta}"
    rounded: "{rounded.md}"
  nav-item:
    textColor: "{colors.laca-sub}"
    rounded: "{rounded.nav}"
    padding: "0.5rem 0.75rem"
    height: "40px"
  nav-item-active:
    backgroundColor: "rgba(232, 195, 106, 0.1)"
    textColor: "{colors.oro-claro}"
  badge:
    rounded: "{rounded.pill}"
    padding: "0.3rem 0.8rem"
  badge-error:
    backgroundColor: "rgba(240, 88, 60, 0.14)"
    textColor: "{colors.bermellon-texto}"
  tooltip:
    backgroundColor: "{colors.laca-flotante}"
    textColor: "{colors.laca-texto}"
    rounded: "{rounded.nav}"
    padding: "0.55rem 0.75rem"
  modal:
    backgroundColor: "{colors.laca-panel}"
    textColor: "{colors.laca-texto}"
    rounded: "{rounded.modal}"
    padding: "1.6rem"
---

# Design System: Ryu Hub

## Overview

**Creative North Star: "La laca y el sello"**

Ryu Hub es una pieza de laca japonesa: un negro cálido y profundo, pulido, donde lo valioso se lee en oro y la firma va en bermellón, como el sello hanko al pie de un documento. La marca es un dragón (竜) que cuida el negocio del comercio; no aparece como ilustración en cada pantalla, sino como material: las olas seigaiha tenues al pie del menú, las brasas que encienden las olas en el Login y en la cabecera del Dashboard, el 竜 en bermellón como sello. El comercio tiene que sentir que entra a un lugar propio, premium y de confianza, que le trabaja.

Todo el sistema es oscuro. El marco (menú lateral + barra de arriba) es una sola pieza de laca sin líneas entre sí, y el contenido es una hoja un punto más clara con la esquina de arriba a la izquierda redonda. Sobre esa hoja, los paneles son superficies de laca con un velo de luz arriba y un borde casi invisible de tono cálido. La densidad es de pantalla de trabajo: se lee de un paneo, los números grandes van en Sora y el resto en Manrope, y el color fuerte aparece poco y con motivo.

El mundo se movió de un violeta sobre blanco ("La vidriera de noche") a Laca. Se rechazaron explícitamente: lo todo gris ("demasiado sobrio", "de planilla"), lo multicolor por sección, las superficies blancas, la luz que sigue al mouse (molestaba en los botones), las franjas de aviso que ocupan espacio y el ámbar como "por confirmar" (se confundía con el oro).

**Key Characteristics:**
- Negro cálido de laca, nunca negro puro ni grises fríos.
- Oro para lo valioso y lo activo; bermellón para la firma de marca y para los errores.
- Sora para títulos y números; Manrope para todo lo demás; Noto Serif JP solo para el 竜.
- Paneles con velo de luz arriba y borde cálido translúcido; profundidad por sombra oscura, brillo de oro solo en lo lleno.
- Animación viva en la marca (Login, dragón del menú, cabecera): se anima igual con "reducir movimiento", por decisión del negocio.
- El menú lateral (abrir y cerrar con el mouse, "Dejar abierto") también se anima igual con "reducir movimiento": el portal se usa en Windows con las animaciones apagadas, que lo activa.

## Colors

Una laca de tres capas de negro cálido, un acento de oro con su tinta y un bermellón de sello; los estados usan tonos claros sobre velos translúcidos.

### Primary
- **Oro** (#e8c36a): el acento único. Lo activo (ítem del menú, pestaña elegida, preset del período), el botón principal, las barras y líneas de gráficos, los focos (`outline` de 2px). Lleno solo en una pieza por pantalla (el primer número del pulso, el botón principal).
- **Oro Claro** (#f7e3a6): el oro como texto sobre laca: títulos de tarjeta en hover, montos destacados (la ganancia en la dona), links dentro de modales, texto de pastillas de aviso. Es también el extremo luminoso de los degradés de oro.
- **Oro Hondo** (#a87d32): el extremo oscuro de los degradés de oro y el color de los resplandores (sombras de oro, velo arriba del fondo).
- **Tinta de Oro** (#1b1407): el texto sobre cualquier superficie llena de oro (botón principal, KPI destacado, total de atención). Nunca blanco sobre oro.

### Secondary
- **Bermellón** (#f0583c): el sello. El 竜 del menú y del Login, el ojo del dragón, la Publicidad en la dona y en la cascada de ganancia, y **todo error** (borde, ícono, barra de la card de error).
- **Bermellón Texto** (#ff8a70): el bermellón legible como texto chico sobre laca (pérdida en el pulso, badge de cancelado, motivo de reclamo, salir de la sesión).
- **Bermellón Claro** (#ffb4a3): el avatar de tono bermellón y detalles del Login.

### Neutral
- **Laca Marco** (#0b0a0c): menú lateral, barra de arriba, fondo del Login y del 竜.
- **Laca Hoja** (#121013): el fondo del contenido, con un resplandor de oro arriba a la derecha y un toque de bermellón abajo a la izquierda (radiales al 9% y 3,5%).
- **Laca Panel** (#17151a) / **Laca Tarjeta** (#18161b) / **Laca Panel Alto** (#1f1c22): modales, tarjetas del Dashboard y superficies elevadas (opciones de select, paneles de la barra).
- **Laca Flotante** (#1c191f): tooltips y encabezado/total fijos de las tablas de detalle (opacos: lo que pasa por debajo no se ve).
- **Laca Borde** (rgba(255, 236, 200, 0.09)) y **Laca Borde Fuerte** (rgba(255, 236, 200, 0.16)): bordes cálidos de paneles y campos.
- **Laca Texto** (#f5efe4): texto principal, marfil cálido. **Laca Sub** (#b9b0a1): texto secundario y del menú. **Laca Muted** (#8f8779): ayudas y subtítulos. **Marfil** (#d8cfbf): detalles del Login. **Oro Apagado** (#a08d66): los rótulos de grupo del menú.

### Estados
- **Verde Bien** (#86efac) sobre rgba(134, 239, 172, 0.12): entregado, resuelto, conectado, ventas del bot, "Todo al día".
- **Celeste Espera** (#7dd3fc) sobre rgba(125, 211, 252, 0.14): por confirmar, en proceso, intenciones de compra.
- **Oro** sobre rgba(232, 195, 106, 0.13): pendiente, "queda poco".
- **Bermellón Texto** sobre rgba(240, 88, 60, 0.14): urgente, cancelado, error.

### Named Rules
**The Gold Is Value Rule.** El oro marca lo que vale: el dato importante, lo activo, la acción principal. Si todo brilla en oro, nada vale; lleno, una sola pieza por pantalla.

**The Seal Rule.** El bermellón es el sello de la marca y la voz de los errores. No se usa como decoración ni para "resaltar": si aparece, es la firma (竜, dragón) o algo salió mal o cuesta plata (publicidad, pérdida).

**The No Amber Rule.** "Por confirmar" y "en proceso" van en celeste, nunca en ámbar ni naranja: el ámbar se confunde con el oro.

## Typography

**Display Font:** Sora (con Manrope y system-ui de respaldo)
**Body Font:** Manrope (con system-ui, -apple-system, Segoe UI)
**Firma:** Noto Serif JP, cargada solo para el carácter 竜

**Character:** Sora es la letra de la marca: geométrica, firme, con tracking apretado en los pesos 700–800; le da a los números el peso de un tablero. Manrope es cálida y muy legible en tamaños chicos, para leer rápido en celular.

### Hierarchy
- **Display** (800, clamp(2.2rem, 3.6vw, 3.6rem), 1.02, -0.045em): la frase del Login ("Todo tu negocio, en una sola mirada."), con la palabra clave en oro.
- **Headline** (800, clamp(1.45rem, 2.1vw, 1.9rem), 1.1, -0.04em): el saludo de la cabecera del Dashboard, un solo h1 con "Buenas tardes," en peso 500 y color sub, y el nombre del negocio en oro claro.
- **Sección** (800, 1.45rem, 1.15, -0.035em): títulos de sección (Rentabilidad, Tu asistente) y el h1 de cada página (1.6rem).
- **Title** (700, 0.98rem, -0.015em): títulos de tarjeta; pasan a oro claro en hover.
- **Numeral** (700, clamp(1.6rem, 2.2vw, 2.15rem), 1.05, -0.045em, cifras tabulares): números del pulso, KPIs, centro de la dona (32px), montos de la cascada.
- **Body** (400, 15px, 1.5): todo el texto corrido; ayudas largas a un máximo de 720–820px.
- **Label** (600, 0.68rem, 0.14em, MAYÚSCULAS): solo los rótulos de grupo del menú lateral, en oro apagado.

### Named Rules
**The Sora Speaks Numbers Rule.** Todo número grande nuevo (tarjeta, KPI, total) va en Sora con cifras tabulares: se suma a la lista de selectores al principio de styles.css.

**The No Kicker Rule.** Nada de rótulo chico en mayúsculas arriba de un título. Si hace falta contexto, va en el título mismo o en el subtítulo de abajo.

## Layout

El shell es una grilla de dos columnas: menú lateral de 248px (colapsable) y una columna con la barra de arriba (64px) y el contenido. El contenido (`.main`) tiene un máximo de 1480px y padding de 1.75rem 2.75rem 3rem.

El Dashboard se lee de arriba hacia abajo en un paneo: cabecera compacta (sello, saludo, frase de hoy, en vivo, bandeja de pendientes, período y fuentes), el pulso (un número principal de 1.5fr y cuatro de 1fr) y las secciones Rentabilidad y Tu asistente, separadas por 2.8rem, cada una con su encabezado (sello cuadrado de 42px + título + filete de oro que se apaga hacia la derecha). Las grillas de tarjetas usan gap de 1rem: principal 1.75fr / 1fr, de a tres, y de a dos (1fr / 1.15fr) al final.

Puntos de quiebre: 1180px (la barra de arriba se compacta), 1100px (el pulso se reacomoda), 900px (grillas a una columna, menú oculto), 760px (celular: período en un solo chip a todo el ancho, fuentes compactas, tablas como fichas, modales a 1.25rem de padding), 640px y 480px (el nombre del negocio sale de la barra). El celular es tan importante como la compu: se verifica a 360, 390, 430 y 768px sin scroll horizontal.

**The No Ellipsis Rule.** Ningún texto importante se corta con "…": se reacomoda en dos renglones, se achica con container queries o pasa a su propio renglón (con el texto entero en tooltip si es largo).

## Elevation & Depth

Profundidad por capas de laca y sombras oscuras largas, no por bordes duros. Cada panel tiene un velo de luz arriba (linear-gradient de rgba(255,255,255,0.045) a transparente en 120px) y un filo de luz interior de 1px. El brillo de oro se reserva para lo lleno y para el hover.

### Shadow Vocabulary
- **Panel** (`box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05), 0 18px 40px -22px rgba(0, 0, 0, 0.85)`): toda tarjeta en reposo.
- **Panel tomando luz** (`box-shadow: inset 0 1px 0 rgba(247, 227, 166, 0.1), 0 22px 44px -24px rgba(0, 0, 0, 0.95), 0 18px 40px -28px rgba(232, 195, 106, 0.32)`): hover de tarjetas del Dashboard, junto con el borde a rgba(232, 195, 106, 0.26).
- **Oro lleno** (`box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5), 0 24px 50px -22px rgba(232, 195, 106, 0.7)`): KPI destacado y botón principal.
- **Modal** (`box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 40px 90px -30px rgba(0, 0, 0, 0.9), 0 0 60px -20px rgba(168, 125, 50, 0.45)`): con fondo rgba(6, 5, 7, 0.74) y blur de 6px detrás.
- **Flotante** (`box-shadow: 0 16px 36px -12px rgba(0, 0, 0, 0.85), 0 0 0 1px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 236, 200, 0.06)`): tooltips y paneles de la barra de arriba.

### Named Rules
**The Light Not Lift Rule.** Una tarjeta que no se puede tocar no se levanta ni cambia el cursor en hover: toma luz (borde a oro, sombra más honda, título en oro claro). Solo lo clickeable se desplaza.

**The Opaque Sticky Rule.** Lo que queda fijo sobre contenido que scrollea (encabezado y Total de tablas, barra superior) es opaco; nunca translúcido.

## Shapes

Esquinas generosas y consistentes, sin ángulos rectos en superficies. Botones y campos en 10px, ítems del menú y tooltips en 11px, tarjetas en 14px (16px en las del asistente), modales en 20px (18px en celular) y la tarjeta del Login en 22px. El sello de sección es un cuadrado de 13px de radio. Pastillas, badges y chips de período van en píldora (999px).

Motivos recurrentes: olas seigaiha (círculos concéntricos de oro al 7,5% en una trama de 64×32) al pie del menú y como fondo de la cabecera; filetes de oro que se apagan hacia un costado en lugar de líneas divisorias plenas; ninguna barrita de color lateral para marcar activo o error.

## Components

### Buttons
Firmes y cálidos; el principal es una pieza de oro.
- **Shape:** curva suave (10px).
- **Primary:** degradé vertical de oro claro a oro, tinta de oro, peso 600–700, padding 0.6rem 1.1rem, con brillo interior arriba y sombra de oro. En hover se aclara (brightness 1.06).
- **Outline:** fondo rgba(255,255,255,0.04), borde fuerte cálido, texto laca; en hover, velo de oro al 14% y borde de oro al 55%.
- **Ícono:** 34×34, radio 9px, texto muted; en hover blanco sobre rgba(255,255,255,0.08).
- **Focus:** contorno de 2px en oro (o anillo de oro al 32%).

### Chips y pastillas
- **Período / segmentados:** contenedor rgba(255,255,255,0.05) con filo interior; la opción activa lleva degradé de oro translúcido, filo de oro claro y texto blanco u oro claro.
- **Badges de estado:** píldora con velo translúcido del tono y texto en el tono claro (ver Estados).
- **Bandeja de pendientes (cabecera):** un solo panel partido por filetes; cada pendiente es número grande en Sora en su tono + frase en dos renglones + flecha.

### Cards / Containers
- **Corner Style:** 14px (16px en las tarjetas del asistente).
- **Background:** Laca Tarjeta con velo de luz arriba.
- **Shadow Strategy:** Panel en reposo, Panel tomando luz en hover (ver Elevation).
- **Border:** 1px de Laca Borde.
- **Internal Padding:** 1.15rem 1.25rem en grillas del Dashboard; 1.45rem 1.55rem en tarjetas sueltas.

### Inputs / Fields
- **Style:** fondo rgba(255,255,255,0.05), borde Laca Borde Fuerte, radio 10px, padding 0.65rem 0.8rem.
- **Focus:** borde de oro y anillo de oro translúcido; en modales el hover ya entibia el borde a oro al 45%.
- **Error:** siempre en bermellón (borde, ícono en círculo bermellón con halo, título + detalle).
- **Fechas:** nunca el `<input type="date">` nativo; se usa el calendario de rango propio (semana de lunes a domingo, días fuera de rango apagados, rango en velo de oro, puntas llenas de oro).

### Navigation
- **Menú lateral:** Laca Marco con olas seigaiha al pie. Ítems de 40px de alto, radio 11px, Manrope 500 0.88rem en Laca Sub; hover con velo cálido al 4% y el ícono crece a 1.1. **Activo:** luz de oro que nace del ícono (radial al 20%) sobre un velo de oro, filo fino de oro y texto oro claro 600, sin barrita lateral.
- **Marca:** dragón + "Ryu Hub" + 竜 en bermellón; el ciclo de 7s cruza una luz por el dragón, enciende "Ryu" y "Hub" y prende la firma.
- **Barra de arriba:** 64px, misma laca que el menú, sin línea entre ellos. Buscador (Ctrl+K), avisos, interruptor del asistente, campana en oro y usuario, separados por filetes.
- **Celular:** el menú se oculta y la barra lleva marca + negocio (el nombre sale por debajo de 480px).

### Encabezado de pantalla
Toda pantalla abre con `<PageHead icono titulo sub>` (`ui.jsx`): a la izquierda el sello de la sección (46px, radio 14px, velo de oro con halo, el **mismo ícono que tiene en el menú**), al lado el título (Sora 800) y la bajada; las acciones a la derecha; abajo, la estela de oro que se desvanece hacia la derecha (igual que las secciones del Dashboard). En celular el sello baja a 38px y se alinea arriba. Nunca un título suelto sin sello.

### Bandeja (Chats, Atención Humana, Reclamos)
Un solo panel de laca: filtros arriba (buscador, segmentado "quién responde", chips de estado quietos que toman el velo y el filo de su tono al elegirlos), la lista a la izquierda y la conversación a la derecha. Cada chat es una fila, no una tarjeta: el abierto lleva velo y filo de oro; el que espera respuesta, punto de oro y texto más fuerte; el bot pausado, "Bot pausado" en bermellón texto; los mensajes sin leer, cuenta en píldora de velo de oro (Sora) al final del renglón y nombre en negrita. La lista se carga sola al bajar; al final, una línea apagada dice cuántos son. Lo que hay que saber del chat (humano solicitado, reclamos, atendido, bot apagado) va en notas apoyadas arriba del hilo, no en franjas. Mensajes: cliente en laca alta, bot con velo de oro, tu equipo con velo verde. Sin chat abierto, el sello de la sección y un panel de laca con lo que se puede hacer (opciones, no pasos: sin números): tres renglones con filetes que arrancan después del ícono; el bot en oro, atenderlo vos en bermellón, responder en celeste. Estilos en la sección "Bandeja" al final de styles.css.

### Carga Ryu
El loader de la marca (`CargaRyu` en `ui.jsx`): el dragón en sombra (17%) y una luz de oro con estela que lo recorre en contra del reloj, de la cola a la cabeza, en 1.5 s; cuando pasa por la cabeza se enciende el ojo bermellón. Tres tamaños: chico (24px, en línea con el texto), normal (48px, adentro de una card) y grande (76px, pantalla entera). Aparece con 120 ms de demora para no parpadear. Regla: esqueleto cuando se sabe qué forma tiene lo que viene (tablas, listas, KPIs, la conversación); Carga Ryu cuando no (pantalla entera, gráficos, "cargando más", esperas de servicios de afuera con un texto que diga qué se espera). Nunca los dos juntos: si una carga con esqueleto tarda mucho, lo que se agrega es un texto, no el dragón encima. Los botones con "Guardando…" siguen con la ruedita chica.

### Selector de estado
En vez del <select> nativo (`SelectorEstado.jsx`): píldora en el tono del estado (velo 13%, filo 34%, ícono + nombre + flecha), que abre un menú de laca como los paneles de la barra de arriba: cada opción con su ícono en tono, el nombre y una línea de ayuda; la actual con velo de su tono y tilde. Teclado: flechas, Inicio/Fin, Esc. Un estado final (ej. Resuelto) es la misma píldora quieta (`EstadoFijo`). Hoy en los reclamos del chat; los <select> de estado que queden (Pedidos) pasan a este.

### Tooltips
Laca flotante con filo de oro al 28%, radio 11px, Manrope 500 0.78rem, flecha a juego, entrada de 0.14s. Reemplazan al `title` nativo en todo el portal (adentro de un `<dialog>` queda el nativo).

### Modales
Laca Panel con resplandor de oro hondo arriba a la derecha, borde blanco al 9%, radio 20px, padding 1.6rem, título blanco 700 1.2rem, acciones separadas por un filete. Las tablas de detalle tienen encabezado y Total fijos y opacos.

### Gráficos
- **Series:** oro (principal), laca muted (secundaria), verde (tercera); publicidad y costos que duelen en bermellón.
- **Barras y líneas:** degradé de oro con resplandor (drop-shadow de oro al 45%), más intenso en hover.
- **Dona "a dónde fue cada dólar":** el centro siempre dice "Te quedó / % / monto", con el monto en oro claro (bermellón si es pérdida).
- **Cascada de ganancia:** la facturación arranca entera; cada costo baja desde donde terminó el anterior; Publicidad en bermellón; el resultado cierra en oro.

### Firma: el Guardián y las brasas
El Login lleva al guardián (dragón dorado y bermellón, imagen WebP) con ojos y perla que reaccionan al escribir, y un fondo de olas seigaiha casi apagadas que las brasas flotantes revelan al pasar. La cabecera del Dashboard repite ese mundo en calmo (`Brasas.jsx`). No se usan en otras pantallas.

## Do's and Don'ts

### Do:
- **Do** usar el oro (#e8c36a) para lo activo y lo valioso, y llenar de oro como mucho una pieza por pantalla, siempre con Tinta de Oro (#1b1407) encima.
- **Do** mostrar todo error en bermellón (#f0583c para borde e ícono, #ff8a70 para texto sobre laca).
- **Do** poner los números grandes en Sora con cifras tabulares.
- **Do** dar hover de luz a las tarjetas no clickeables (borde a oro al 26%, sombra más honda, título en oro claro) sin moverlas.
- **Do** pulir cada pantalla que se toque: todas ya van en Laca (`.tema-noche` en todo el portal), pero las que no son el Dashboard llevan `.vista-laca`, una capa de arreglos genéricos al final de styles.css que pisa los colores fijos viejos (blancos, violeta #5b4cf0). Al rediseñar una vista, sus reglas salen de esa capa y pasan a su sección. Es deuda del rediseño, no un tema alternativo.
- **Do** verificar en 360, 390, 768 y 1440px sin scroll horizontal ni textos cortados.
- **Do** animar la marca (Login, dragón del menú, cabecera) igual con `prefers-reduced-motion`, por decisión del negocio.

### Don't:
- **Don't** usar superficies blancas, grises fríos, negro puro (#000) ni blanco puro para texto largo.
- **Don't** volver al violeta (#5b4cf0) ni a la versión todo gris ("demasiado sobria") ni a un color distinto por sección.
- **Don't** usar ámbar o naranja para "por confirmar": va en celeste (#7dd3fc).
- **Don't** usar el bermellón como decoración o para resaltar algo bueno.
- **Don't** poner luz que siga al mouse ni franjas de luz periódicas en pantallas de trabajo.
- **Don't** agregar franjas de aviso que ocupen espacio: los avisos van al botón de avisos de la barra de arriba.
- **Don't** marcar activo o error con una barrita de color a un costado.
- **Don't** poner un rótulo chico en mayúsculas arriba de los títulos, ni texto con degradé fuera del logo.
- **Don't** cortar textos importantes con "…".
- **Don't** usar el `<input type="date">` nativo ni el `title` nativo fuera de los `<dialog>`.
