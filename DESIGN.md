---
name: Portal de Clientes
description: El panel donde cada comercio ve todo lo que su asistente de WhatsApp hace por él.
colors:
  violeta-asistente: "#5b4cf0"
  violeta-hondo: "#4a3bd8"
  violeta-luz: "#7b6bff"
  violeta-profundo: "#4231c9"
  lavanda-brillo: "#a18fff"
  lavanda-encendida: "#c4b5fd"
  violeta-destello: "#8b7dff"
  lavanda-niebla: "#efedff"
  noche-vidriera: "#0b0d1f"
  noche-menu: "#0e1024"
  tinta: "#11142a"
  texto-apagado: "#6b7088"
  texto-suave: "#9a9eb3"
  fondo-dia: "#f5f6fa"
  tarjeta: "#ffffff"
  borde: "#e7e9f0"
  borde-tarjeta: "#eceef4"
  borde-fuerte: "#d9dce6"
  verde-vivo: "#4ade80"
  verde-exito: "#16a34a"
  verde-exito-suave: "#dcfce7"
  ambar-pronto: "#d97706"
  ambar-pronto-suave: "#fef3c7"
  rojo-urgente: "#dc2626"
  rojo-urgente-suave: "#fee2e2"
  azul-info: "#2563eb"
  azul-info-suave: "#dbeafe"
typography:
  display:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "clamp(1.75rem, 2.8vw, 2.45rem)"
    fontWeight: 800
    lineHeight: 1.1
    letterSpacing: "-0.04em"
  bienvenida:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "clamp(2.75rem, 7.9vw - 2.45rem, 4.75rem)"
    fontWeight: 800
    lineHeight: 0.98
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "1.6rem"
    fontWeight: 800
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "1.3rem"
    fontWeight: 700
    letterSpacing: "-0.03em"
  numeral:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "2.35rem"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.045em"
    fontFeature: "tnum"
  body:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "0.7rem"
    fontWeight: 600
    letterSpacing: "0.06em"
rounded:
  xs: "9px"
  sm: "10px"
  md: "14px"
  lg: "16px"
  xl: "22px"
  pill: "999px"
spacing:
  sm: "0.6rem"
  md: "1.1rem"
  lg: "1.4rem"
  xl: "2.4rem"
components:
  button-primary:
    backgroundColor: "{colors.violeta-asistente}"
    textColor: "{colors.tarjeta}"
    rounded: "{rounded.sm}"
    padding: "0.6rem 1.1rem"
  button-primary-hover:
    backgroundColor: "{colors.violeta-hondo}"
    textColor: "{colors.tarjeta}"
  button-outline:
    backgroundColor: "{colors.tarjeta}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.sm}"
    padding: "0.6rem 1.1rem"
  button-outline-hover:
    backgroundColor: "{colors.lavanda-niebla}"
    textColor: "{colors.violeta-asistente}"
  button-accent:
    backgroundColor: "{colors.lavanda-niebla}"
    textColor: "{colors.violeta-hondo}"
    rounded: "{rounded.sm}"
    padding: "0.6rem 1.1rem"
  input:
    backgroundColor: "{colors.tarjeta}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.sm}"
    padding: "0.65rem 0.8rem"
  card:
    backgroundColor: "{colors.tarjeta}"
    rounded: "{rounded.md}"
  kpi:
    backgroundColor: "{colors.tarjeta}"
    typography: "{typography.numeral}"
    rounded: "{rounded.lg}"
    padding: "1.3rem 1.4rem 1.2rem"
  kpi-destacado:
    backgroundColor: "{colors.violeta-asistente}"
    textColor: "{colors.tarjeta}"
    typography: "{typography.numeral}"
    rounded: "{rounded.lg}"
    padding: "1.3rem 1.4rem 1.2rem"
  badge:
    rounded: "{rounded.pill}"
    padding: "0.3rem 0.8rem"
    width: "124px"
  hero:
    backgroundColor: "{colors.noche-vidriera}"
    textColor: "{colors.tarjeta}"
    typography: "{typography.display}"
    rounded: "{rounded.xl}"
    padding: "2.3rem 2.4rem"
  sidebar:
    backgroundColor: "{colors.noche-menu}"
    textColor: "{colors.texto-suave}"
  login:
    backgroundColor: "{colors.noche-menu}"
    textColor: "{colors.tarjeta}"
    typography: "{typography.bienvenida}"
  login-tarjeta:
    backgroundColor: "{colors.tarjeta}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.xl}"
    padding: "2.5rem 2.5rem 2.1rem"
    width: "460px"
---

# Design System: Portal de Clientes

## Overview

**Creative North Star: "La vidriera de noche"**

El portal es una vidriera iluminada de noche. Los marcos oscuros (el login, el menú lateral y el hero del Inicio) son la vidriera. El hero del Inicio tiene fondo casi negro con una aurora violeta, una trama de puntos que aparece de a poco y vidrio esmerilado. El login es la noche del menú a pantalla completa: una trama de puntos viva, recorrida por ondas de luz, y un brillo violeta detrás de una tarjeta de día blanca que hace de fuente de luz. Ahí se exhibe lo que el asistente hizo solo. Adentro está el mostrador: un espacio de trabajo claro, de tarjetas blancas con bordes suaves y mucho aire, donde el comercio lee, responde y confirma sin ruido.

La sensación buscada es **llamativa, tecnológica y cálida**. Llamativa, porque el portal tiene que impresionar de entrada: degradés, brillo y vidrio en los marcos, un número protagonista lleno de violeta. Tecnológica, porque hay latidos de "en vivo", contadores que saltan cuando cambian y la precisión de los números tabulares. Cálida, porque el violeta tira a lavanda, los textos hablan de "tu asistente" y nada se siente frío ni de planilla.

El equilibrio se encontró iterando y es la parte más frágil del sistema: **base sobria y pocos momentos de color fuerte**. Ya se probó la versión toda gris ("demasiado sobria") y la versión multicolor, y ninguna de las dos funcionó.

**Key Characteristics:**
- Dos climas: noche para la marca y lo que impresiona, día para trabajar.
- Un solo acento, el violeta. El rojo y el ámbar quedan reservados para lo urgente.
- Pocos momentos de color fuerte por pantalla: un KPI lleno, barras con degradé, pastillas de urgencia.
- Los números mandan: grandes, ajustados y tabulares.
- Movimiento vivo pero corto: hover que levanta, latidos, contadores que hacen "pop".

## Colors

Una familia violeta-lavanda sobre neutros fríos casi azulados, con semáforo (verde, ámbar, rojo) solo para estados.

### Primary
- **Violeta Asistente** (violeta-asistente): el color de la marca y de la acción. Lo usan el botón principal, los links, el foco, el ícono de cada KPI y el ítem activo del menú. Es el centro de todos los degradés.
- **Violeta Hondo** (violeta-hondo): hover y estado presionado del violeta, y texto sobre lavanda.
- **Violeta Luz → Violeta Profundo** (violeta-luz → violeta-profundo): los extremos del degradé del KPI destacado (140°). El botón principal usa una versión más corta del mismo degradé (180°).
- **Lavanda Brillo** (lavanda-brillo): el tope del degradé de las barras del gráfico y los brillos sobre fondo oscuro. En el login es la cola de las estelas que viajan por la trama.
- **Lavanda Encendida** (lavanda-encendida): la luz sobre noche. Es el color de los puntos de la trama del login cuando los toca una onda, de la segunda línea de la bienvenida y de los íconos del vidrio del hero. Solo sobre fondo oscuro.
- **Violeta Destello** (violeta-destello): el violeta claro que brilla sobre noche. Lo usan el punto de aviso del menú compacto, el arranque del degradé de los avatares y del sello del login, y la selección de texto sobre el login.
- **Lavanda Niebla** (lavanda-niebla): fondos suaves de acento, como el chip del ícono, el botón acento, el hover de botones e íconos y la ayuda de página.

### Neutral
- **Noche Vidriera** (noche-vidriera): el fondo del hero del Inicio.
- **Noche Menú** (noche-menu): el fondo del menú lateral, de la barra inferior en el celular y del login a pantalla completa, siempre con un brillo violeta radial.
- **Tinta** (tinta): el texto principal. Es un azul noche, no un negro puro.
- **Texto Apagado / Texto Suave** (texto-apagado, texto-suave): subtítulos y ayudas, y encabezados de tabla y fechas secundarias.
- **Fondo Día** (fondo-dia): el fondo del área de trabajo.
- **Tarjeta** (tarjeta): todas las superficies de trabajo.
- **Borde / Borde Tarjeta / Borde Fuerte** (borde, borde-tarjeta, borde-fuerte): de más suave a más marcado. Borde Tarjeta es el de los KPIs y paneles del Inicio, y Borde Fuerte el de los inputs y el botón outline.

### Estados
- **Verde Vivo** (verde-vivo): solo para el punto que late cuando el asistente está respondiendo.
- **Verde Éxito** (verde-exito, verde-exito-suave): entregado, resuelto, activo.
- **Ámbar Pronto** (ambar-pronto, ambar-pronto-suave): pendiente, o falta poco para que se cierre la ventana de 24 h.
- **Rojo Urgente** (rojo-urgente, rojo-urgente-suave): reclamos abiertos, asistente apagado, ventana a punto de cerrarse, errores.
- **Azul Info** (azul-info, azul-info-suave): estados intermedios como confirmado o en proceso.

### Named Rules
**The One Accent Rule.** El violeta es el único acento de marca. Una sección nueva no trae su propio color: si necesita distinguirse, usa la intensidad del violeta (niebla, sólido, degradé), no otro tono.

**The Earned Red Rule.** El rojo y el ámbar significan "esto te espera". Nunca se usan como decoración ni para categorizar: si algo es rojo, el comercio tiene que hacer algo.

**The Few Loud Moments Rule.** Cada pantalla de trabajo tiene, como mucho, uno o dos elementos de color lleno, como el KPI destacado o el degradé de un gráfico. Todo lo demás es blanco, tinta y borde suave.

## Typography

**Display Font:** Inter (con -apple-system, Segoe UI, sans-serif)
**Body Font:** Inter
**Label/Mono Font:** Inter para etiquetas. ui-monospace / Consolas solo para códigos y SKUs.

**Character:** una sola familia trabajada por peso y tracking. Los títulos van pesados (800) y apretados (-0.02 a -0.045em), para que suenen seguros y modernos. El cuerpo es neutro y cómodo a 15px.

### Hierarchy
- **Display** (800, clamp 1.75–2.45rem, 1.1): el saludo del hero del Inicio. Solo sobre noche.
- **Bienvenida** (800, clamp 2.75–4.75rem, 0.98): la bienvenida del login en dos líneas, la segunda en Lavanda Encendida. Es el tamaño más grande del sistema y existe solo ahí. En tablet baja a clamp 2.6–3.3rem centrada, y en el celular a clamp 1.9–2.6rem alineada a la izquierda. Solo sobre noche.
- **Headline** (800, 1.6rem): el h1 de cada página.
- **Title** (700, 1.3rem): títulos de sección, como "Cómo te fue".
- **Numeral** (700, 2.35rem, 1.05, tabular): el número de cada KPI. Sobre blanco lleva un degradé de tinta a violeta (de #11142a a #3d31b0) y sobre el KPI destacado va en blanco.
- **Body** (400, 15px, 1.5): texto general. Los subtítulos de página van a 0.92rem en Texto Apagado, con un ancho máximo de 720px.
- **Label** (600, 0.7rem, 0.06em, MAYÚSCULAS): encabezados de tabla y rótulos de tarjetas de vidrio (estos últimos a 0.68rem y 0.09em).

### Named Rules
**The Tabular Numbers Rule.** Todo número que se compara o se actualiza (KPIs, contadores, precios, stock, fechas en tablas) va con `font-variant-numeric: tabular-nums`.

**The Tight Headline Rule.** Desde 1.3rem para arriba el tracking siempre es negativo. El cuerpo nunca lleva tracking negativo.

## Layout

Hay un shell de dos columnas: el menú lateral fijo (que puede compactarse a 72px, solo íconos con globitos) y el área de trabajo, con un máximo de 1480px y un padding de 2rem por 2.75rem. Las páginas siguen el patrón encabezado (h1 + subtítulo + acciones a la derecha), luego la ayuda desplegable y después el contenido.

El ritmo del Inicio es generoso. El hero separa 2.4rem del resto y los KPIs van en una grilla de 4 columnas con 1.1rem de separación. Los paneles se apilan con títulos de sección que llevan su propio subtítulo. Las tablas son densas pero respiran: celdas de 0.9rem por 1.3rem.

Responsive:
- **≤1180px y ≤900px:** las grillas se reacomodan.
- **≤760px (celular):** el menú lateral se reduce a la tarjeta del negocio. La navegación pasa a una barra inferior tipo app con 4 pestañas más "Más", que abre una hoja desde abajo. El contenido deja espacio para esa barra y para el área segura del teléfono.
- **≤480px:** últimos ajustes de densidad.

El login no usa el shell: es una grilla propia a pantalla completa. En la compu va el sello arriba a la izquierda, la bienvenida a la izquierda centrada en vertical y la tarjeta de 460px a la derecha. Hasta 1100px se apilan centradas (bienvenida arriba, tarjeta abajo). En el celular la tarjeta va a todo el ancho, con 1rem de margen, e Ingresar queda a la vista sin scrollear.

## Elevation & Depth

El sistema es híbrido: superficies casi planas en reposo, con elevación como respuesta y luz de color en los momentos fuertes. Las tarjetas de trabajo llevan sombras ambientales muy tenues. Lo destacado (botón principal, KPI destacado, hero) proyecta una sombra teñida de violeta o de noche. Sobre la noche, la profundidad sale de capas: aurora desenfocada, trama de puntos y vidrio con `backdrop-filter` en el hero, y brillo radial con trama viva en el login.

### Shadow Vocabulary
- **Reposo** (`box-shadow: 0 1px 2px rgba(17, 20, 42, 0.05)`): stats y KPIs quietos.
- **Tarjeta** (`box-shadow: 0 1px 2px rgba(17, 20, 42, 0.04), 0 6px 20px rgba(17, 20, 42, 0.05)`): tarjetas, tablas y modales.
- **Elevada** (`box-shadow: 0 12px 40px rgba(17, 20, 42, 0.12)`): toasts y popovers.
- **Levante violeta** (`box-shadow: 0 16px 34px -14px rgba(91, 76, 240, 0.3)`): hover de un KPI.
- **Brillo destacado** (`box-shadow: 0 16px 32px -14px rgba(91, 76, 240, 0.65)`): el KPI lleno.
- **Botón principal** (`box-shadow: 0 1px 2px rgba(91, 76, 240, 0.25), 0 6px 16px rgba(91, 76, 240, 0.28)`).
- **Vidriera** (`box-shadow: 0 24px 48px -20px rgba(17, 20, 42, 0.45)`): el hero oscuro.
- **Tarjeta de luz** (`box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.5), 0 0 90px rgba(123, 107, 255, 0.5), 0 30px 70px -24px rgba(91, 76, 240, 0.7), 0 40px 90px -40px rgba(0, 0, 0, 0.8)`): la tarjeta del login sobre la noche. Un filo blanco, un halo violeta parejo alrededor (la tarjeta es la fuente de luz; lo pidió el usuario sobre el boceto), otro corrido hacia abajo y una sombra negra profunda.

### Named Rules
**The Lift On Touch Rule.** Lo que se puede tocar se levanta al pasar el mouse (de -1px a -3px) y gana sombra. Lo que no se toca no se mueve.

**The Colored Light Rule.** Las sombras de color (violeta) son solo para los elementos de color lleno. Una tarjeta blanca del área de trabajo nunca proyecta luz violeta en reposo. La única tarjeta blanca con halo violeta es la del login, porque está sobre la noche y es la fuente de la luz.

## Shapes

Las esquinas son generosas y crecen con la importancia del elemento:
- 9px: botones de ícono y chips pequeños.
- 10px: botones, inputs y avisos.
- 12px: segmentados y chips de ícono grandes.
- 14px: tarjetas y modales.
- 16px: KPIs.
- 18px: vidrio del hero.
- 22px: el hero, la tarjeta del login y la hoja del celular (esta última solo en las esquinas superiores).

Las pastillas (badges, contadores, "queda" de la ventana de 24 h, ayuda de página) son siempre redondas del todo. Los bordes son de 1px y muy suaves. Los acentos estructurales son una barra violeta de 3px a la izquierda (ayuda de página y ítem activo del menú, con brillo) y anillos decorativos dentro del KPI destacado.

## Components

### Buttons
Táctiles y seguros: responden al hover levantándose y al click hundiéndose.
- **Shape:** esquinas suaves (10px). Texto en 600 a 0.88rem, con ícono opcional a 0.5rem de separación.
- **Primary:** degradé vertical de Violeta Luz suave (#6b5df4) a Violeta Asistente, texto blanco y sombra violeta. Es lo único violeta lleno en una barra de acciones.
- **Hover / Focus:** sube 1px y se oscurece hacia Violeta Hondo con más sombra. El foco es un anillo violeta de 3px al 18%. Al presionar baja 1px.
- **Outline:** blanco con Borde Fuerte. En hover se tiñe de Lavanda Niebla con borde y texto violeta.
- **Accent:** Lavanda Niebla con texto Violeta Hondo, para acciones secundarias que igual tienen que verse.
- **Danger outline:** blanco con borde rojo claro y texto rojo, para borrar o desconectar.
- **Icon button:** 34px, transparente. En hover se tiñe de lavanda, o de rojo si la acción destruye algo.

### Chips
- **Badges de estado:** pastillas de 124px de ancho fijo, para que alineen en columnas. Llevan fondo suave del estado y texto oscuro del mismo tono (pendiente en ámbar, confirmado en azul, entregado en verde, cancelado en rojo, neutro en gris). Cuando el estado se puede cambiar, el badge es un select con flecha.
- **Contadores:** neutros en el menú y rojos cuando la sección está marcada como alerta. Hacen "pop" (escala 0.3 → 1.18 → 1) cada vez que cambia el número.
- **Queda (ventana de 24 h):** gris normal, ámbar si falta poco y rojo si es urgente.
- **Segmentado:** riel gris claro de 12px con opciones de 9px. La opción elegida va en blanco con sombra suave.

### Cards / Containers
- **Corner Style:** 14px las tarjetas y 16px los KPIs.
- **Background:** Tarjeta (blanco) sobre Fondo Día.
- **Shadow Strategy:** Reposo o Tarjeta (ver Elevation & Depth). Los KPIs suben 3px con Levante violeta.
- **Border:** 1px en Borde o Borde Tarjeta. En hover el KPI pasa a un borde lavanda (#dcd8fb).
- **Internal Padding:** 1.3–1.4rem. Los encabezados de tarjeta van a 1rem por 1.3rem, con una línea divisoria.

### Inputs / Fields
- **Style:** blanco, borde de 1px en Borde Fuerte y 10px de esquina. La etiqueta va arriba en 600 a 0.85rem.
- **Focus:** el borde pasa a Violeta Asistente con un halo de 4px al 18%.
- **Error / Disabled:** el campo vacío que importa (por ejemplo, stock en 0) va en rojo claro con borde rojo.

### Navigation
- **Menú lateral (noche):** fondo Noche Menú con brillo radial violeta. Arriba, la marca y la tarjeta del negocio con avatar en degradé lila y un punto verde que late, que se vuelve roja si el asistente está apagado. Los ítems llevan ícono, etiqueta y contador, agrupados por sección.
- **Ítem activo:** tinte en degradé violeta, anillo interior y una barra de luz violeta a la izquierda. El hover es un velo blanco al 6%.
- **Compacto:** 72px, solo íconos, con un puntito si hay algo pendiente y globito con el nombre al pasar el mouse.
- **Celular:** barra inferior fija con desenfoque. La pestaña activa lleva una cápsula violeta detrás del ícono y "Más" abre una hoja oscura con grilla de 3 columnas.

### KPI destacado (signature)
El primer KPI de un tablero va lleno: degradé de 140° de Violeta Luz a Violeta Profundo, un brillo blanco radial en la esquina superior derecha, un anillo blanco translúcido gigante que se escapa por la esquina inferior y todo el texto en blanco. Es el número más importante del período y el único color lleno de la fila.

### Hero de vidriera (signature)
Es una tarjeta oscura de 22px con dos auroras violetas desenfocadas que se mueven lento (18 s), una trama de puntos que aparece hacia la derecha y, a la derecha, una tarjeta de vidrio esmerilado con lo que hizo el asistente. Cada ítem lleva un ícono lavanda, un número con degradé de blanco a lavanda y una descripción. Debajo del saludo hay una pastilla "en vivo" con un punto verde que late.

### Login: trama viva (signature)
La noche del login es la trama de puntos del portal a pantalla completa, dibujada en un canvas: un punto redondo de 1.3px cada 28px, en blanco al 13%, pre-dibujado una sola vez. Detrás de la tarjeta hay un brillo violeta radial (Violeta Asistente al 55% que se apaga hacia el 68% del radio), centrado siempre en la tarjeta: el canvas le pasa al CSS su centro real (`--brillo`).
- **Anillos fijos:** dos anillos de puntos encendidos rodean siempre la tarjeta (a su radio + 50px, fuerte, y a + 215px, más suave) y respiran despacio. Son el estado de reposo: la pantalla nunca se ve apagada.
- **Ondas:** cada 4.2s sale de la tarjeta un anillo de luz que recorre la trama con un ease-out exponencial y se apaga mientras avanza. Los puntos que toca se encienden en Lavanda Encendida y crecen hasta unos 2.5px.
- **Estelas:** una estela de 220–360px (160–280px apiladas) viaja por una línea de la trama hacia la tarjeta cada 0.85s (1.5s en tablet y celular), de Lavanda Brillo transparente a una punta blanca con resplandor violeta; al cargar ya hay tres a mitad de camino. Llegan desde la izquierda si la tarjeta está a la derecha, y desde arriba si está abajo. La que llega a la tarjeta le dispara un pulso chico; la que no la cruza se va por el borde.
- **Pulsos:** al enfocar un campo sale un pulso medio, al escribir uno chico (como mucho cada 450ms) y al tocar Ingresar el más fuerte.
- **Tarjeta:** blanca, de 22px y 460px de ancho, con la sombra Tarjeta de luz. Adentro van el título (800, 1.65rem), el subtítulo en Texto Apagado, los campos de 48px con ícono a la izquierda que se pone violeta al enfocar, y el botón principal a todo el ancho (50px) con una flecha que se corre 3px en hover.
- **Bienvenida:** dos líneas en el paso Bienvenida a la izquierda (arriba en tablet y celular), con la segunda en Lavanda Encendida. Arriba, el sello de marca con el logo en degradé desde Violeta Destello.
- **Reduced motion:** la trama queda quieta con los dos anillos encendidos y las tres estelas iniciales congeladas, como un dibujo. No hay ondas, respiración, pulsos ni sacudida del error.

## Do's and Don'ts

### Do:
- **Do** usar el violeta (#5b4cf0) como único acento y variar su intensidad (niebla, sólido, degradé) para jerarquizar.
- **Do** dejar como mucho uno o dos momentos de color lleno por pantalla de trabajo: un KPI destacado, un degradé de gráfico, una pastilla urgente.
- **Do** reservar los marcos de noche (#0b0d1f, #0e1024) para la marca: login, menú, hero. Ahí van la aurora y el vidrio (hero), la trama viva (login) y los brillos.
- **Do** levantar lo tocable en hover (de -1px a -3px) y hundirlo al click, en transiciones de 0.12–0.2s.
- **Do** poner los números grandes, con tracking negativo y tabulares.
- **Do** respetar `prefers-reduced-motion`: sin auroras, latidos, pops ni deslizamientos, y la trama del login quieta con un anillo fijo.

### Don't:
- **Don't** volver a la versión toda gris: el usuario la rechazó por "demasiado sobria".
- **Don't** asignar un color distinto a cada sección o métrica: la versión multicolor también se descartó.
- **Don't** usar rojo o ámbar fuera de estados que piden acción.
- **Don't** llevar aurora, vidrio o fondos oscuros al área de trabajo clara. La noche es el marco, no el contenido.
- **Don't** poner sombras violetas en tarjetas blancas del área de trabajo en reposo.
- **Don't** usar negro puro para texto: Tinta (#11142a) es el más oscuro.
