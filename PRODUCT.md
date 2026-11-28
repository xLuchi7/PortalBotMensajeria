# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Comercios (por ahora pocos, con trato directo) que atienden a sus clientes por WhatsApp con un asistente de IA. Quién entra al portal depende del comercio: en algunos solo el dueño, que mira cómo le va, configura el negocio y a veces responde; en otros un equipo (dueño + empleados) que responde chats, confirma pedidos y resuelve reclamos, muchas veces desde el celular. El portal tiene que servir igual de bien a los dos casos, en compu y en celu.

Audiencia interna: el administrador (rol `admin`, el equipo que vende el producto) entra a cualquier comercio, da de alta Clientes y usuarios, y ve los logs. Los usuarios del comercio (rol `cliente`) solo ven el suyo y entran con el email y la contraseña que les da el administrador.

## Product Purpose

Que el comercio vea y controle todo lo que su asistente de WhatsApp hace por él: los chats y lo que respondió, los pedidos que tomó, las consultas, los reclamos y los chats donde pidieron una persona, el catálogo y stock que el asistente usa para vender, y las integraciones. El Inicio muestra cómo le fue (mensajes, pedidos, tiempos, lo que espera respuesta). Éxito: el comercio confía en el asistente lo suficiente para dejarlo atender solo, interviene solo cuando hace falta y siente que el producto le trabaja.

## Positioning

Frente a los bots de WhatsApp de autoservicio (ManyChat, Cliengo y similares):

- **Vende solo, con stock real**: conoce el catálogo y el stock del comercio, responde como una persona y toma pedidos sin que nadie intervenga.
- **Se conecta a Shopify**: sincroniza artículos, manda links de compra con seguimiento hasta el pago y alimenta un dashboard de rentabilidad (Shopify + Meta Ads + Mercado Pago).
- **Avisa cuando hace falta una persona**: pausa el chat si piden hablar con alguien o insultan, avisa al celular del negocio y deja el caso en Atención Humana hasta que alguien lo atienda.
- **Atención cercana, servicio a medida**: pocos clientes, cada uno con trato directo con el equipo; no es una plataforma de autoservicio.

## Operating Context

- Mismo link y mismo deploy para todos los comercios; cada uno ve solo lo suyo.
- El asistente responde por la API oficial de WhatsApp (ventana de 24 h para responder) y el negocio puede contestar desde el portal o desde su propio celular (coexistencia).
- El asistente puede tener horario: fuera de horario guarda y responde a la apertura.
- El comercio le enseña al asistente pares pregunta → respuesta (Aprendizajes); el asistente no aprende solo de los chats.
- El portal se actualiza en tiempo real (chats, pedidos, reclamos) y muestra contadores de lo pendiente.
- Aguirre SRL (venta de pasajes) no usa este portal: tiene el mismo módulo dentro de su propio sistema, con un CSS copiado de este.

## Capabilities and Constraints

- Secciones: Inicio, Chats, Atención Humana, Reclamos, Pedidos, Consultas, Artículos (con importación desde Excel), Links de compra, Aprendizajes, Dashboard de rentabilidad (en USD), Mi Negocio (datos, horario del asistente, teléfono de alertas), Integraciones (Shopify, Meta Ads, Mercado Pago). Solo admin: Clientes, Usuarios, Logs.
- Terminología fija: "Escalamientos" se llaman **Reclamos** en la UI; los chats pausados por pedido de persona son **Atención Humana** (estados Pendiente / Atendido).
- Copy en español rioplatense con voseo. Toasts en Title Case.
- Sin dependencias nuevas salvo necesidad real.
- Abierto: el nombre del producto ("Portal de Clientes" es provisorio).

## Brand Commitments

- Nombre provisorio: **Portal de Clientes**.
- Voz: cercana, rioplatense, con voseo; habla de "tu asistente" y "tus clientes".
- Objetivo explícito del equipo: como son pocos clientes y el producto va a ser muy bueno, el portal tiene que **llamar mucho la atención visualmente** y transmitir calidad.

## Evidence on Hand

- No hay todavía testimonios, casos ni números publicables; el equipo espera tenerlos muy pronto. Hasta que se confirmen, no inventar testimonios, logos de clientes, métricas ni cifras de resultados.
- La conversación de ejemplo del login (campera negra, pedido #1042) es ilustrativa, no un caso real.

## Product Principles

1. **Lo que espera al comercio va primero**: chats sin responder, personas pedidas, reclamos abiertos y pedidos por confirmar tienen que verse antes que cualquier métrica.
2. **Mostrar que el asistente trabaja**: cada pantalla deja claro qué resolvió solo, para que el comercio confíe en dejarlo atender.
3. **Igual de bien en compu y en celu**: el que responde rápido desde el celular es tan usuario como el dueño frente a la compu.
4. **Cercano, no de autoservicio**: lenguaje y tono de un servicio a medida, nunca de plataforma genérica.
5. **Nada inventado**: sin números ni pruebas sociales que no existan.
