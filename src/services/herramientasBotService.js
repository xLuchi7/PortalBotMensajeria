const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ejecutar, sql } = require('./db');
const eventos = require('./eventosService');

// Proveedor de herramientas de RyuHub para el bot (Bot_Mensajeria, herramientasService):
// catálogo, pedidos y links de compra de la tienda. El bot pide el manifiesto en
// GET /api/interno/bot/herramientas?clienteId= y cada llamada en
// POST /api/interno/bot/herramientas/:nombre (Bearer BOT_API_TOKEN). Las tablas
// (Articulos, Stock, Pedidos, LinksCompra, Consultas*) son de RyuHub; los usp_Bot_* que
// las usan quedaron en esta base. El bot solo guarda el chat, los reclamos y los eventos.

const PROMPT_TIENDA = fs.readFileSync(path.join(__dirname, '../prompts/tienda.txt'), 'utf8');
const portalAviso = { avisar: (clienteId, tipo, userId) => eventos.emitir(clienteId, tipo, { userId }) };

// ── Definiciones (las que ve Claude) ────────────────────────────────────────
const tools = [
  {
    name: 'buscar_articulos',
    description: 'Busca artículos en el catálogo del cliente por nombre, descripción o código, e informa precio y disponibilidad. Llamala SIEMPRE que te pregunten por un producto puntual, aunque ya hayas buscado algo parecido antes en la conversación, o aunque en un mensaje anterior ya hayas dicho que no tenían ese tipo de producto — esa respuesta anterior puede haber estado mal, no la repitas de memoria: confirmalo de nuevo con esta tool. Nunca respondas sobre stock o catálogo sin llamarla primero. El campo "disponibilidad" es info interna para vos (no se la repitas al cliente tal cual): te dice si hay stock (ej: "3 en stock", o "0 en stock" que significa agotado — avisá que está agotado, no digas que no existe en el catálogo) o si el artículo está siempre disponible sin control de stock (en ese caso ofrecelo con normalidad, sin mencionar la frase "sin control de stock"). El campo "infoNegocio", si viene, es información que el negocio cargó especialmente para vos sobre ese producto (usos, medidas, cuidados, qué responder): usala como contexto confiable al contestar, con tus palabras; si dice "igual que X", es la misma info del artículo X.',
    input_schema: {
      type: 'object',
      properties: {
        texto: { type: 'string', description: 'Palabra clave para buscar, ej: "auriculares"' },
      },
      required: ['texto'],
    },
  },
  {
    name: 'ver_productos_disponibles',
    description: 'Lista los productos que hay para vender AHORA (solo los que tienen stock), con precio. Usala cuando el cliente pide información en general, pregunta qué venden o qué tienen, y en la conversación NO se venía hablando de un producto puntual: en vez de preguntarle sobre qué producto quiere info, mostrale directamente lo disponible. Si pregunta por una línea, marca o categoría (ej. "kids", "iluminación"), pasala en filtro para traer solo esos. Si ya se venía hablando de un producto puntual, no uses esta: usá buscar_articulos para ESE producto. Si el cliente quiere COMPRAR y no dijo qué (tocó «Comprar» en el menú, o escribe "quiero comprar", "quiero hacer un pedido"), usala con paraComprar: true: le llega una foto de cada producto disponible con su descripción, y vos le preguntás qué le interesa y qué cantidad para armarle el pedido.',
    input_schema: {
      type: 'object',
      properties: {
        filtro: { type: 'string', description: 'Opcional: línea, marca o categoría que pidió el cliente, ej: "kids". Vacío = todo lo disponible.' },
        paraComprar: { type: 'boolean', description: 'true si el cliente quiere comprar y no dijo qué producto: le manda una foto (una sola) de cada producto disponible con su descripción.' },
      },
      required: [],
    },
  },
  {
    name: 'enviar_fotos_articulo',
    description: 'Le manda al cliente por WhatsApp las fotos de un artículo (solo sirve si buscar_articulos dijo que tiene fotos > 0). Las fotos le llegan justo ANTES de tu mensaje de texto, así que podés referirte a ellas ("ahí te pasé las fotos"). Usala cuando el cliente pregunta por un producto puntual o pide verlo; si la búsqueda trajo varios, mandá solo las del que le interesa (como mucho 3 artículos por respuesta) y ofrecé las demás. No reenvíes fotos que ya le mandaste en esta conversación salvo que las pida de nuevo.',
    input_schema: {
      type: 'object',
      properties: {
        nombre: { type: 'string', description: 'Nombre exacto del artículo, tal como lo devolvió buscar_articulos' },
      },
      required: ['nombre'],
    },
  },
  {
    name: 'escalar_a_humano',
    description: 'Llamala cuando el cliente necesite ayuda de una persona real del equipo: reclamos, devoluciones, problemas con un pedido, o cualquier cosa que no puedas resolver vos. Deja registro para que el equipo haga seguimiento; después avisale al cliente que alguien se va a poner en contacto, sin decir que sos un bot. Si el reclamo es sobre un pedido y lo identificaste con certeza (por ejemplo con buscar_pedidos_cliente), pasá también su pedidoId — eso lo marca como reclamado para que el equipo lo vea aparte. Si no estás seguro de cuál pedido es, dejá pedidoId sin completar (nunca lo inventes).',
    input_schema: {
      type: 'object',
      properties: {
        motivo: { type: 'string', description: 'Breve resumen de por qué se escala, ej: "reclamo por producto dañado"' },
        pedidoId: { type: 'integer', description: 'Número del pedido al que se refiere el reclamo, SOLO si lo identificaste con certeza. Omitilo si no estás seguro.' },
      },
      required: ['motivo'],
    },
  },
  {
    name: 'crear_pedido',
    description: 'Crea un pedido en el sistema. Llamala ÚNICAMENTE después de que el cliente confirmó explícitamente que quiere el pedido (dijo que sí a tu resumen). Nunca la llames en el mismo mensaje donde recién le proponés el pedido — primero preguntá "¿confirmás el pedido por: ...?" en texto normal, y esperá la respuesta del cliente en su próximo mensaje antes de llamar esta tool.',
    input_schema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          description: 'Artículos del pedido',
          items: {
            type: 'object',
            properties: {
              nombre: { type: 'string', description: 'Nombre exacto del artículo, tal como lo devolvió buscar_articulos' },
              cantidad: { type: 'integer', minimum: 1 },
            },
            required: ['nombre', 'cantidad'],
          },
        },
        notas: { type: 'string', description: 'Notas opcionales del pedido, ej: dirección de entrega si la mencionaron' },
      },
      required: ['items'],
    },
  },
  {
    name: 'buscar_pedidos_cliente',
    description: 'Consulta los pedidos anteriores de ESTE cliente (el que te está escribiendo), con sus artículos, estado y fecha. Dos usos: (1) responder directamente consultas de estado ("¿llegó mi pedido?", "¿en qué está?") sin necesidad de escalar; (2) cuando alguien haga un reclamo y no te haya dado el número, para identificarlo por lo que describe (artículos, fecha) en vez de preguntar el número de una o de asumir cuál es. No sirve para pedidos de otros clientes.',
    input_schema: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
];

// Venta por link de compra (Shopify): reemplaza a crear_pedido. El link lo agrega el
// código al final del mensaje, Claude nunca escribe la URL (podría cambiarle algo).
const toolLinkCompra = {
  name: 'enviar_link_compra',
  description: 'Genera el link de compra de la tienda online con el carrito ya armado y se lo manda al cliente para que complete sus datos de envío y pague. Llamala ÚNICAMENTE después de que el cliente confirmó explícitamente el pedido (dijo que sí a tu resumen). Nunca la llames en el mismo mensaje donde recién le proponés el pedido. El link se agrega solo al final de tu mensaje: no escribas ninguna URL vos.',
  input_schema: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        description: 'Artículos que confirmó el cliente',
        items: {
          type: 'object',
          properties: {
            nombre: { type: 'string', description: 'Nombre exacto del artículo, tal como lo devolvió buscar_articulos' },
            cantidad: { type: 'integer', minimum: 1 },
          },
          required: ['nombre', 'cantidad'],
        },
      },
    },
    required: ['items'],
  },
};
const toolsLinkCompra = tools.map(t => (t.name === 'crear_pedido' ? toolLinkCompra : t));

// Reemplaza la sección "Cómo tomar pedidos" de base.txt cuando el negocio vende por link.
const PEDIDOS_POR_LINK = `Cómo tomar pedidos (este negocio vende con link de compra de su tienda online):
- Cuando el cliente quiera comprar algo, primero armá el pedido usando datos reales de buscar_articulos (nunca inventes precios).
- Antes de mandar nada, resumilo en un mensaje de texto normal y pedí confirmación explícita: por ejemplo "¿Te armo el pedido con: 2x Auriculares Bluetooth ($50.000)? Total: $50.000 más el envío". NO llames a ninguna tool en este mensaje.
- Recién en tu SIGUIENTE respuesta, si el cliente confirmó que sí, llamá a enviar_link_compra con los artículos y cantidades exactas que confirmó. Si pidió cambios, volvé a resumir y pedir confirmación antes.
- El link se agrega solo al final de tu mensaje: NO escribas ninguna URL ni inventes links. Escribí un mensaje corto diciendo que le dejás el link con su pedido ya cargado, donde completa sus datos de envío y paga, y que el pedido queda confirmado cuando termina la compra ahí.
- No le pidas dirección, nombre ni datos de pago por WhatsApp: todo eso lo completa en el link.
- Si enviar_link_compra devuelve un error (por ejemplo, no hay stock suficiente), explicaselo con naturalidad y ofrecé alternativas — no digas que le mandaste el link si no fue así.
- Si el cliente quiere cambiar algo después de recibir el link, armá el pedido de nuevo, confirmalo y mandá un link nuevo.
- Si el cliente dice que el link no le funciona o tiene problemas para pagar, pasá el caso a alguien del equipo con escalar_a_humano.
- Nunca digas que un pedido quedó confirmado o pagado: eso pasa recién cuando completa la compra en el link.`;

function seccionPedidosPorLink(prompt) {
  const inicio = prompt.indexOf('Cómo tomar pedidos:');
  const fin = prompt.indexOf('Consultas de estado de un pedido:');
  if (inicio === -1 || fin <= inicio) return `${prompt}\n\n${PEDIDOS_POR_LINK}`;
  return `${prompt.slice(0, inicio)}${PEDIDOS_POR_LINK}\n\n${prompt.slice(fin)}`;
}

// ── Catálogo ────────────────────────────────────────────────────────────────

// Búsqueda naive de singular en español, palabra por palabra (no la frase
// entera), para que "parlantes bluetooth" matchee contra "Parlante". Los
// plurales en "-es" pierden las dos letras ("solares" -> "solar", "leds" ->
// "led"): con solo sacar la "s" quedaba "solare" y no matcheaba "Estaca Solar".
// Recortar de más no pierde resultados (es un LIKE '%palabra%'): "calles" ->
// "call" sigue matcheando "Calle".
function singularizar(palabra) {
  const p = palabra.toLowerCase();
  if (p.length > 4 && p.endsWith('es')) return palabra.slice(0, -2);
  if (p.length > 3 && p.endsWith('s')) return palabra.slice(0, -1);
  return palabra;
}

// Cada palabra tiene que aparecer en algún lado (nombre, descripción, código,
// marca, tipo, categoría, etiquetas o colecciones), pero las palabras entre sí
// no tienen que estar en el mismo campo ni en orden (usp_Bot_ArticulosBuscar).
// Tope de resultados por búsqueda: sin esto, "a" devolvía todo el catálogo (tokens
// de más y una fila de ConsultasArticulo por artículo).
const MAX_RESULTADOS = 15;

// % _ [ dentro de un LIKE son comodines: se escapan para buscarlos como texto.
const escaparLike = p => p.replace(/[[%_]/g, c => `[${c}]`);

// Devuelve los artículos (hasta MAX_RESULTADOS, los más relevantes primero) y
// `hayMas` si quedaron otros afuera.
async function buscarArticulos(clienteId, texto) {
  const palabras = String(texto || '').trim().split(/\s+/).filter(Boolean).slice(0, 8).map(singularizar).map(escaparLike);
  if (!palabras.length) return Object.assign([], { hayMas: false });

  const params = {
    clienteId: [sql.Int, clienteId],
    palabras: [sql.NVarChar(sql.MAX), JSON.stringify(palabras)],
    max: [sql.Int, MAX_RESULTADOS],
  };
  let result;
  try {
    result = await ejecutar('dbo.usp_Bot_ArticulosBuscar', params);
  } catch (err) {
    // Procedure viejo (todavía no se corrió el SQL nuevo): sin @max.
    if (!/too many arguments/i.test(err.message)) throw err;
    delete params.max;
    result = await ejecutar('dbo.usp_Bot_ArticulosBuscar', params);
  }

  const filas = result.recordset;
  const articulos = filas.slice(0, MAX_RESULTADOS).map(({ imagenes, opciones, ...row }) => ({
    ...row,
    opciones: parsearOpciones(opciones),
    imagenes: parsearImagenes(imagenes),
  }));
  return Object.assign(articulos, { hayMas: filas.length > MAX_RESULTADOS });
}

// Lo que hay para vender ahora (activo y con stock, o sin control de stock), para
// cuando el cliente pide "info" en general. Usa el mismo procedure de búsqueda:
// sin filtro se manda una palabra vacía (LIKE '%%' matchea todo); con filtro
// (ej. "kids") se buscan esas palabras. Los agotados nunca se devuelven.
const MAX_CATALOGO = 60;
async function listarDisponibles(clienteId, filtro) {
  const palabras = String(filtro || '').trim().split(/\s+/).filter(Boolean).slice(0, 8).map(singularizar).map(escaparLike);
  const result = await ejecutar('dbo.usp_Bot_ArticulosBuscar', {
    clienteId: [sql.Int, clienteId],
    palabras: [sql.NVarChar(sql.MAX), JSON.stringify(palabras.length ? palabras : [''])],
    max: [sql.Int, MAX_CATALOGO],
  });
  return result.recordset
    .filter(r => !r.usaStock || Number(r.cantidad) > 0)
    .map(({ imagenes, opciones, ...row }) => ({ ...row, opciones: parsearOpciones(opciones), imagenes: parsearImagenes(imagenes) }));
}

// Articulos.opciones: [{ nombre: "Talle", valor: "38" }] → "Talle: 38"
function parsearOpciones(valor) {
  try {
    const opciones = JSON.parse(valor || '[]');
    return Array.isArray(opciones) ? opciones.map(o => `${o.nombre}: ${o.valor}`).join(', ') : '';
  } catch {
    return '';
  }
}

// Articulos.imagenes es un JSON array de URLs públicas (hoy las carga el sync de
// Shopify del Portal, ya en JPG porque WhatsApp no acepta WebP).
function parsearImagenes(valor) {
  try {
    const urls = JSON.parse(valor || '[]');
    return Array.isArray(urls) ? urls.filter(u => typeof u === 'string' && u.startsWith('https://')) : [];
  } catch {
    return [];
  }
}

// Mismo criterio que crear_pedido: nombre exacto y activo.
async function obtenerFotos(clienteId, nombre) {
  const result = await ejecutar('dbo.usp_Bot_ArticuloFotos', {
    clienteId: [sql.Int, clienteId],
    nombre: [sql.NVarChar(200), String(nombre).slice(0, 200)],
  });
  const row = result.recordset[0];
  return row ? { nombre: row.nombre, imagenes: parsearImagenes(row.imagenes) } : null;
}

// Registra qué se buscó y si hubo resultados, para poder analizar demanda de productos después.
// stockAlConsultar guarda el stock que había en ese momento (NULL si el artículo no usa
// stock) — así el Portal puede mostrar qué se buscó estando agotado.
async function registrarConsulta(clienteId, userId, texto, rows) {
  const resultados = rows.map(r => ({ articuloId: r.articuloId, stock: r.usaStock ? r.cantidad : null }));
  await ejecutar('dbo.usp_Bot_ConsultaArticuloRegistrar', {
    clienteId: [sql.Int, clienteId],
    userId: [sql.NVarChar(100), userId],
    texto: [sql.NVarChar(200), String(texto).slice(0, 200)],
    resultados: [sql.NVarChar(sql.MAX), JSON.stringify(resultados)],
  });
}


// ── Pedidos ─────────────────────────────────────────────────────────────────

/**
 * Valida y crea el Pedido con sus DetallePedidos en una sola transacción
 * (usp_Bot_PedidoCrear: si algo falla, ROLLBACK y no queda nada a medias).
 * @param {number} clienteId
 * @param {string} userId
 * @param {Array<{nombre: string, cantidad: number}>} items
 * @param {string|null} notas
 * @returns {Promise<{ok: true, pedidoId: number, total: number, items: object[]} | {ok: false, errores: string[]}>}
 */
const MAX_ITEMS = 30;
const MAX_CANTIDAD = 100;
const MAX_NOTAS = 500; // Pedidos.notas es NVARCHAR(500)
const DUPLICADO_MS = 10 * 60 * 1000;

// Lo que manda Claude no se usa tal cual: una conversación manipulada ("pedí -5",
// "pedí 1e12") no tiene que llegar a la base. Devuelve { items } o { errores }.
function validarItems(items) {
  if (!Array.isArray(items) || !items.length) return { errores: ['El pedido no tiene artículos.'] };
  if (items.length > MAX_ITEMS) return { errores: [`Un pedido puede tener hasta ${MAX_ITEMS} artículos distintos.`] };
  const errores = [];
  const limpios = items.map((i, n) => {
    const nombre = typeof i?.nombre === 'string' ? i.nombre.trim().slice(0, 200) : '';
    const cantidad = Number(i?.cantidad);
    if (!nombre) errores.push(`Al artículo ${n + 1} le falta el nombre.`);
    if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > MAX_CANTIDAD) {
      errores.push(`La cantidad de "${nombre || `artículo ${n + 1}`}" tiene que ser un número entero entre 1 y ${MAX_CANTIDAD}.`);
    }
    return { nombre, cantidad };
  });
  if (errores.length) return { errores };

  // El mismo artículo en dos líneas se junta en una (sumando cantidades): así el
  // stock se valida por el total y el pedido no queda con renglones repetidos.
  const porNombre = new Map();
  for (const i of limpios) {
    const clave = i.nombre.toLowerCase();
    const previo = porNombre.get(clave);
    if (previo) previo.cantidad += i.cantidad;
    else porNombre.set(clave, { ...i });
  }
  const juntos = [...porNombre.values()];
  const pasado = juntos.find(i => i.cantidad > MAX_CANTIDAD);
  if (pasado) return { errores: [`La cantidad total de "${pasado.nombre}" no puede pasar de ${MAX_CANTIDAD}.`] };
  return { items: juntos };
}

// Freno a pedidos duplicados: el mismo pedido (mismos artículos y cantidades) del
// mismo número en los últimos 10 minutos no se vuelve a crear (ej. el cliente
// confirma dos veces: "sí" y "dale").
const ultimos = new Map(); // `${clienteId}|${userId}` -> { firma, en, pedidoId }
function firmaDe(items) {
  return items.map(i => `${i.nombre.toLowerCase()}×${i.cantidad}`).sort().join('|');
}

async function crearPedido(clienteId, userId, items, notas) {
  const validacion = validarItems(items);
  if (validacion.errores) return { ok: false, errores: validacion.errores };

  const clave = `${clienteId}|${userId}`;
  const firma = firmaDe(validacion.items);
  const anterior = ultimos.get(clave);
  if (anterior && anterior.firma === firma && Date.now() - anterior.en < DUPLICADO_MS) {
    return { ok: false, duplicado: true, errores: [`Este mismo pedido ya se creó hace unos minutos (pedido #${anterior.pedidoId}). No lo crees de nuevo: confirmale al cliente el pedido #${anterior.pedidoId}.`] };
  }

  const result = await ejecutar('dbo.usp_Bot_PedidoCrear', {
    clienteId: [sql.Int, clienteId],
    userId: [sql.NVarChar(100), userId],
    items: [sql.NVarChar(sql.MAX), JSON.stringify(validacion.items)],
    notas: [sql.NVarChar(sql.MAX), typeof notas === 'string' && notas.trim() ? notas.trim().slice(0, MAX_NOTAS) : null],
  });

  const [errores = [], pedido = [], detalle = []] = result.recordsets;
  if (errores.length) return { ok: false, errores: errores.map(e => e.mensaje) };
  ultimos.set(clave, { firma, en: Date.now(), pedidoId: pedido[0].pedidoId });
  if (ultimos.size > 5000) ultimos.delete(ultimos.keys().next().value);
  portalAviso.avisar(clienteId, 'pedido', userId);
  return { ok: true, pedidoId: pedido[0].pedidoId, total: Number(pedido[0].total), items: detalle };
}

// ¿Ese pedido es de este número? El pedidoId lo manda Claude: sin esto, alguien
// podía reclamar un pedido ajeno diciendo un número cualquiera.
async function esDelCliente(clienteId, userId, pedidoId) {
  if (!Number.isInteger(pedidoId) || pedidoId < 1) return false;
  const propios = await buscarPedidosCliente(clienteId, userId);
  return propios.some(p => p.pedidoId === pedidoId);
}

// Pedidos anteriores de este cliente puntual (no de otros), para que Claude pueda
// identificar a cuál se refiere un reclamo sin tener que confiar solo en lo que
// recuerda de la conversación actual.
async function buscarPedidosCliente(clienteId, userId) {
  const result = await ejecutar('dbo.usp_Bot_PedidosDeCliente', {
    clienteId: [sql.Int, clienteId],
    userId: [sql.NVarChar(100), userId],
  });

  const pedidos = new Map();
  for (const row of result.recordset) {
    if (!pedidos.has(row.pedidoId)) {
      pedidos.set(row.pedidoId, { pedidoId: row.pedidoId, estado: row.estado, total: row.total, fecha: row.fecha, items: [] });
    }
    pedidos.get(row.pedidoId).items.push({ nombre: row.nombre, cantidad: row.cantidad });
  }
  return [...pedidos.values()];
}

// Registra que este cliente consultó el estado de sus pedidos (uno por pedido
// encontrado; si no tiene, uno con pedidoId NULL).
async function registrarConsultaPedido(clienteId, userId, pedidosEncontrados) {
  await ejecutar('dbo.usp_Bot_ConsultaPedidoRegistrar', {
    clienteId: [sql.Int, clienteId],
    userId: [sql.NVarChar(100), userId],
    pedidoIds: [sql.NVarChar(sql.MAX), JSON.stringify(pedidosEncontrados.map(p => p.pedidoId))],
  });
}

// Si el pedido reclamado está "entregado", lo pasa a "reclamado" — el Portal solo
// devuelve Stock al marcarlo "solucionado", y eso solo tiene sentido si el Stock ya
// se había descontado (eso pasa recién al entregar).
// userId: el procedure además exige que el pedido sea de ese número.
async function marcarComoReclamado(clienteId, pedidoId, userId) {
  const params = {
    clienteId: [sql.Int, clienteId],
    pedidoId: [sql.Int, pedidoId],
    userId: [sql.NVarChar(100), userId],
  };
  let result;
  try {
    result = await ejecutar('dbo.usp_Bot_PedidoMarcarReclamado', params);
  } catch (err) {
    // Procedure viejo (todavía no se corrió el SQL nuevo): sin @userId (igual ya se validó en esDelCliente).
    if (!/too many arguments/i.test(err.message)) throw err;
    delete params.userId;
    result = await ejecutar('dbo.usp_Bot_PedidoMarcarReclamado', params);
  }
  const cambio = (result.recordset[0]?.cambiados ?? 0) > 0;
  if (cambio) portalAviso.avisar(clienteId, 'pedido');
  return cambio;
}


// ── Links de compra (Shopify) ───────────────────────────────────────────────

// Venta por link de compra (Clientes con Shopify conectado y la opción activa en
// Integraciones del Portal): cuando el cliente confirma, en vez de crear un Pedido
// el bot le manda un link al checkout de la tienda con el carrito ya armado
// (cart permalink: https://{tienda}.myshopify.com/cart/{variante}:{cantidad},...).
// La persona completa sus datos y paga en Shopify. El link lleva un token
// (attributes[whatsapp] y ref) que vuelve en la orden: el Portal lo usa para
// vincular la compra con el link (tabla LinksCompra: enviado → comprado → pagado).

const CONFIG_CACHE_MS = 30 * 1000;

// Se lee en cada respuesta: 30 s por Cliente. Sin el SQL nuevo (no existe el
// procedure) o sin Shopify conectado → null, y el bot sigue con crear_pedido.
const configs = new Map(); // clienteId -> { datos, hasta }
let sinProcedure = false;
async function getConfig(clienteId) {
  if (sinProcedure) return null;
  const guardado = configs.get(clienteId);
  if (guardado && guardado.hasta > Date.now()) return guardado.datos;
  let datos = null;
  try {
    const r = await ejecutar('dbo.usp_Bot_LinkCompraConfig', { clienteId: [sql.Int, clienteId] });
    const fila = r.recordset[0];
    const dominio = String(fila?.shopDomain || '').trim().toLowerCase();
    if (fila?.activo && /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(dominio)) datos = { shopDomain: dominio };
  } catch (err) {
    if (/Could not find stored procedure/i.test(err.message)) {
      sinProcedure = true;
      return null;
    }
    // Si la base falla justo acá, mejor seguir con el flujo de siempre que no responder.
    console.error(`[link-compra] No se pudo leer la configuración del cliente ${clienteId}:`, err.message);
    return null;
  }
  configs.set(clienteId, { datos, hasta: Date.now() + CONFIG_CACHE_MS });
  return datos;
}

// "gid://shopify/ProductVariant/123" → "123".
function idVariante(gid) {
  const m = /(\d+)\s*$/.exec(String(gid || ''));
  return m ? m[1] : null;
}

function armarUrl(shopDomain, lineas, token) {
  const carrito = lineas.map(l => `${l.variante}:${l.cantidad}`).join(',');
  const params = new URLSearchParams({ 'attributes[whatsapp]': token, ref: `wa-${token}` });
  return `https://${shopDomain}/cart/${carrito}?${params.toString()}`;
}

function redondear(n) {
  return Math.round(Number(n) * 100) / 100;
}

// Mismo carrito del mismo número en los últimos 10 minutos → se reusa el link
// (ej. el cliente confirma dos veces: "sí" y "dale").
const ultimosLinks = new Map(); // `${clienteId}|${userId}` -> { firma, en, resultado }

/**
 * @returns {Promise<{ok: true, id: number, url: string, total: number, items: object[], repetido?: boolean} | {ok: false, errores: string[]}>}
 */
async function crearLink(clienteId, userId, config, items) {
  const validacion = validarItems(items);
  if (validacion.errores) return { ok: false, errores: validacion.errores };

  const clave = `${clienteId}|${userId}`;
  const firma = firmaDe(validacion.items);
  const anterior = ultimosLinks.get(clave);
  if (anterior && anterior.firma === firma && Date.now() - anterior.en < DUPLICADO_MS) {
    return { ...anterior.resultado, repetido: true };
  }

  const r = await ejecutar('dbo.usp_Bot_LinkCompraArticulos', {
    clienteId: [sql.Int, clienteId],
    items: [sql.NVarChar(sql.MAX), JSON.stringify(validacion.items)],
  });

  const errores = [];
  const lineas = [];
  for (const f of r.recordset) {
    const nombre = f.nombre || f.nombrePedido;
    if (!f.articuloId) {
      errores.push(`No se encontró el artículo "${f.nombrePedido}" en el catálogo. Usá el nombre exacto que devolvió buscar_articulos.`);
      continue;
    }
    const variante = idVariante(f.shopifyVariantId);
    if (!variante) {
      errores.push(`"${nombre}" no se puede comprar por la tienda online. Ofrecé los demás artículos por link, o pasá el caso a alguien del equipo (escalar_a_humano) para este artículo.`);
      continue;
    }
    if (f.usaStock && Number(f.stock) < f.cantidad) {
      errores.push(Number(f.stock) > 0
        ? `No hay stock suficiente de "${nombre}" (pedido: ${f.cantidad}, disponible: ${f.stock}).`
        : `"${nombre}" está agotado.`);
      continue;
    }
    lineas.push({ articuloId: f.articuloId, nombre, cantidad: f.cantidad, precio: Number(f.precio) || 0, variante });
  }
  if (r.recordset.length !== validacion.items.length) errores.push('No se pudieron leer todos los artículos del pedido.');
  if (errores.length) return { ok: false, errores };

  const token = crypto.randomBytes(12).toString('base64url');
  const url = armarUrl(config.shopDomain, lineas, token);
  const total = redondear(lineas.reduce((s, l) => s + l.precio * l.cantidad, 0));
  const unidades = lineas.reduce((s, l) => s + l.cantidad, 0);
  const detalle = lineas.map(({ variante, ...l }) => l);

  const creado = await ejecutar('dbo.usp_Bot_LinkCompraCrear', {
    clienteId: [sql.Int, clienteId],
    userId: [sql.NVarChar(100), userId],
    token: [sql.VarChar(40), token],
    url: [sql.NVarChar(2000), url],
    items: [sql.NVarChar(sql.MAX), JSON.stringify(detalle)],
    unidades: [sql.Int, unidades],
    total: [sql.Decimal(18, 2), total],
  });

  const resultado = { ok: true, id: creado.recordset[0].id, url, total, items: detalle };
  ultimosLinks.set(clave, { firma, en: Date.now(), resultado });
  if (ultimosLinks.size > 5000) ultimosLinks.delete(ultimosLinks.keys().next().value);
  portalAviso.avisar(clienteId, 'pedido', userId);
  return resultado;
}

const ESTADO_TEXTO = {
  enviado: 'link enviado, todavía no completó la compra',
  comprado: 'compra hecha en la tienda, pago pendiente',
  pagado: 'compra pagada',
  cancelado: 'compra cancelada',
};
const ENVIO_TEXTO = { sin_enviar: 'sin despachar', parcial: 'despachado en parte', despachado: 'despachado', entregado: 'entregado' };

// Compras por link de este número, resumidas para Claude (buscar_pedidos_cliente).
async function comprasDeCliente(clienteId, userId) {
  if (sinProcedure) return [];
  const r = await ejecutar('dbo.usp_Bot_LinkCompraDeCliente', {
    clienteId: [sql.Int, clienteId],
    userId: [sql.NVarChar(100), userId],
  });
  return r.recordset.map((f) => {
    let items = [];
    try { items = JSON.parse(f.items).map(i => ({ nombre: i.nombre, cantidad: i.cantidad })); } catch { /* sin detalle */ }
    return {
      fecha: f.fecha,
      estado: ESTADO_TEXTO[f.estado] || f.estado,
      ...(f.shopifyOrderName ? { pedidoTienda: f.shopifyOrderName } : {}),
      ...(f.shopifyEnvio && f.estado !== 'cancelado' ? { envio: ENVIO_TEXTO[f.shopifyEnvio] || f.shopifyEnvio } : {}),
      total: Number(f.totalCompra ?? f.total),
      items,
    };
  });
}


// ── Respuestas para el bot ──────────────────────────────────────────────────
// Artículos como los ve Claude: sin el id interno ni los campos crudos de stock (la
// disponibilidad va resumida en un solo campo legible). Con Shopify la descripción
// llega completa y se repite en cada talle/color del mismo producto: se recorta.
// infoBot (metacampo custom.info_bot de Shopify) es lo que el negocio escribió para
// el bot: va más largo, y solo en el primer artículo que lo trae (las otras
// variantes del producto lo referencian).
function resumirArticulos(rows, { descripcion: maxDescripcion = 400, infoNegocio: maxInfo = 2000 } = {}) {
  const corto = (texto, max) => (texto.length > max ? `${texto.slice(0, max)}…` : texto);
  const infoVista = new Map();
  return rows.map(({ articuloId, usaStock, cantidad, imagenes, descripcion, infoBot, precioComparacion, marca, opciones, ...resto }) => ({
    ...resto,
    ...(descripcion ? { descripcion: corto(descripcion, maxDescripcion) } : {}),
    ...(infoBot ? (infoVista.has(infoBot)
      ? { infoNegocio: `igual que "${infoVista.get(infoBot)}"` }
      : (infoVista.set(infoBot, resto.nombre), { infoNegocio: corto(infoBot, maxInfo) })) : {}),
    ...(precioComparacion && precioComparacion > resto.precio ? { precioAntes: precioComparacion } : {}),
    ...(marca ? { marca } : {}),
    ...(opciones ? { opciones } : {}),
    disponibilidad: usaStock ? `${cantidad} en stock` : 'siempre disponible (sin control de stock)',
    fotos: imagenes.length,
  }));
}

// Tope de fotos por respuesta, para no inundar el chat.
const MAX_FOTOS_POR_RESPUESTA = 8;
const MAX_FOTOS_POR_ARTICULO = 5;

// Moneda de los precios del catálogo: la de la tienda (o la de los links de compra). Si falla, pesos.
const SIMBOLO_MONEDA = { USD: 'US$', EUR: '€', BRL: 'R$' };
async function simboloCatalogo(clienteId) {
  try {
    const f = (await ejecutar('dbo.usp_Portal_MonedaTiendaObtener', { clienteId: [sql.Int, clienteId] })).recordset?.[0] || {};
    const m = String(f.monedaTienda || f.monedaLinks || '').toUpperCase();
    return SIMBOLO_MONEDA[m] || '$';
  } catch {
    return '$';
  }
}

// "Quiero comprar" sin decir qué (opción «Comprar» del menú de bienvenida, Configuración WSP): una sola foto
// por producto disponible, con nombre, precio y descripción en el epígrafe. `nombre` queda limpio (el bot lo
// usa en la nota del historial y para no repetir fotos) y el texto de la foto va en `epigrafe`.
// Las variantes (talle/color) comparten foto: van juntas en un mismo producto, cada una con su precio si difieren.
const MAX_EPIGRAFE = 700;
function vidrieraParaComprar(rows, filtro, fotosTurno, simbolo = '$') {
  const plano = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const grupos = new Map();
  for (const r of rows) {
    const clave = r.imagenes[0] || `sin-foto:${r.nombre}`;
    if (!grupos.has(clave)) grupos.set(clave, { foto: r.imagenes[0] || null, filas: [] });
    grupos.get(clave).filas.push(r);
  }
  const enviadas = fotosTurno.reduce((n, f) => n + (Number(f.cantidad) || 0), 0);
  const lugar = Math.max(0, MAX_FOTOS_POR_RESPUESTA - enviadas);
  const fotos = [];
  const sinFoto = [];
  for (const { foto, filas } of grupos.values()) {
    const [p] = filas;
    if (!foto || fotos.length >= lugar) { sinFoto.push(p.nombre); continue; }
    const plata = v => `${simbolo} ${Number(v || 0).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;
    const precios = filas.map(f => Number(f.precio || 0));
    const mismoPrecio = precios.every(x => x === precios[0]);
    const variantes = filas.filter(f => f.opciones).map(f => (mismoPrecio ? f.opciones : `${f.opciones} (${plata(f.precio)})`));
    const detalle = plano(p.infoBot) || plano(p.descripcion);
    let epigrafe = `*${p.nombre}* · ${mismoPrecio ? plata(p.precio) : `desde ${plata(Math.min(...precios))}`}`;
    if (variantes.length > 1 || (variantes.length && !mismoPrecio)) epigrafe += `\nDisponible en: ${variantes.join(' / ')}`;
    if (detalle) epigrafe += `\n\n${detalle}`;
    if (epigrafe.length > MAX_EPIGRAFE) epigrafe = `${epigrafe.slice(0, MAX_EPIGRAFE - 1)}…`;
    fotos.push({ nombre: p.nombre, epigrafe, urls: [foto] });
  }
  const lista = JSON.stringify(resumirArticulos(rows, { descripcion: 150, infoNegocio: 300 }));
  const instrucciones = fotos.length
    ? `Ya le llegan ${fotos.length === 1 ? '1 foto' : `${fotos.length} fotos`} justo antes de tu mensaje, una por producto, cada una con nombre, precio y descripción. En tu mensaje NO repitas las descripciones ni los precios: cerrá con un mensaje cálido y corto, por ejemplo "Te puedo ofrecer todo esto 🙌 Decime qué te interesa y qué cantidad, y te armo el pedido."${sinFoto.length ? ` Estos productos también están disponibles pero no van con foto: ${sinFoto.join(', ')}; nombralos en una línea.` : ''}`
    : 'Ninguno de estos productos tiene foto: mostráselos en una lista corta con nombre y precio, y cerrá con "Te puedo ofrecer todo esto 🙌 Decime qué te interesa y qué cantidad, y te armo el pedido."';
  return {
    resultado: `${lista}\n(Estos son TODOS los productos con stock${filtro ? ` que coinciden con "${filtro}"` : ''}. ${instrucciones} No ofrezcas nada que no esté en esta lista. Cuando te diga qué producto y qué cantidad quiere, armale el pedido como siempre (link de compra).)`,
    fotos,
    evento: { tipo: 'intencion', origen: 'ver_productos_disponibles' },
  };
}
// El detalle técnico de un error queda en el log; a Claude solo le llega un aviso genérico.
function errorInterno(que, err) {
  console.error(`[herramientas-bot] Error al ${que}:`, err.message);
  return { resultado: `Error: no se pudo ${que} en este momento. Pedile disculpas al cliente y ofrecele que alguien del equipo lo contacte (escalar_a_humano).` };
}

const NOMBRES = new Set([...tools.map(t => t.name), toolLinkCompra.name]);

// Manifiesto del Cliente: prompt de tienda (con venta por link si tiene Shopify activo) y tools.
async function manifiesto(clienteId) {
  const checkout = await getConfig(clienteId);
  return {
    version: 1,
    promptBase: checkout ? seccionPedidosPorLink(PROMPT_TIENDA) : PROMPT_TIENDA,
    herramientas: checkout ? tools.map(t => (t.name === 'crear_pedido' ? toolLinkCompra : t)) : tools,
    temas: { contexto: 'leer la conversación, catálogo, pedidos', tools: 'precios, stock y pedidos' },
  };
}

// turno (lo manda el bot): { pedidoCreado, linkEnviado, opcionMenu, fotos: [{ nombre, cantidad }] }
async function ejecutarHerramienta(clienteId, nombre, { userId, input = {}, turno = {} }) {
  if (!NOMBRES.has(nombre)) return { resultado: `Tool desconocida: ${nombre}` };
  const fotosTurno = Array.isArray(turno.fotos) ? turno.fotos : [];

  if (nombre === 'enviar_fotos_articulo') {
    try {
      const articulo = await obtenerFotos(clienteId, input.nombre);
      if (!articulo) return { resultado: 'No encontré un artículo activo con ese nombre exacto. Usá el nombre tal como lo devolvió buscar_articulos.' };
      if (!articulo.imagenes.length) return { resultado: 'Ese artículo no tiene fotos cargadas. No le prometas fotos al cliente.' };
      if (fotosTurno.some(f => f.nombre === articulo.nombre)) return { resultado: 'Las fotos de ese artículo ya quedaron para enviar en esta respuesta.' };
      const enviadas = fotosTurno.reduce((n, f) => n + (Number(f.cantidad) || 0), 0);
      const urls = articulo.imagenes.slice(0, Math.min(MAX_FOTOS_POR_ARTICULO, Math.max(0, MAX_FOTOS_POR_RESPUESTA - enviadas)));
      if (!urls.length) return { resultado: 'Ya se juntaron muchas fotos en esta respuesta; ofrecele mandar las de este artículo en el próximo mensaje.' };
      return {
        resultado: `Listo: ${urls.length === 1 ? 'la foto le llega' : `las ${urls.length} fotos le llegan`} justo antes de tu mensaje.`,
        fotos: [{ nombre: articulo.nombre, urls }],
      };
    } catch (err) {
      return errorInterno('buscar las fotos', err);
    }
  }

  if (nombre === 'buscar_articulos') {
    try {
      const texto = String(input.texto || '').slice(0, 200); // ConsultasArticulo.textoBuscado es NVARCHAR(200)
      const rows = await buscarArticulos(clienteId, texto);
      await registrarConsulta(clienteId, userId, texto, rows);
      if (!rows.length) return { resultado: 'No se encontraron artículos que coincidan.' };
      const paraClaude = resumirArticulos(rows);
      // Si quedaron resultados afuera, que pida más detalle en vez de inventar que no hay.
      return {
        resultado: rows.hayMas
          ? `${JSON.stringify(paraClaude)}\n(Hay más artículos que coinciden: estos son los ${rows.length} más relevantes. Si no está lo que busca, pedile más detalle —modelo, talle, color— y buscá de nuevo.)`
          : JSON.stringify(paraClaude),
        evento: { tipo: 'intencion', origen: 'buscar_articulos' },
      };
    } catch (err) {
      return errorInterno('consultar el catálogo', err);
    }
  }

  if (nombre === 'ver_productos_disponibles') {
    try {
      const filtro = String(input.filtro || '').slice(0, 100);
      const rows = await listarDisponibles(clienteId, filtro);
      if (!rows.length) {
        return {
          resultado: filtro
            ? `No hay productos disponibles que coincidan con "${filtro}". Probá ver_productos_disponibles sin filtro o buscar_articulos con otras palabras antes de decirle al cliente que no hay.`
            : 'Ahora no hay productos con stock. No ofrezcas nada: decile que por el momento no hay stock y ofrecele avisarle cuando entre.',
        };
      }
      if (input.paraComprar === true) return vidrieraParaComprar(rows, filtro, fotosTurno, await simboloCatalogo(clienteId));
      // Descripción corta: es una lista para elegir, el detalle sale después con buscar_articulos.
      return { resultado: `${JSON.stringify(resumirArticulos(rows, { descripcion: 150, infoNegocio: 300 }))}\n(Estos son TODOS los productos con stock${filtro ? ` que coinciden con "${filtro}"` : ''}. Mostráselos al cliente en una lista corta con nombre y precio —si hay variantes del mismo producto, agrupalas— y preguntale cuál le interesa. No ofrezcas ningún producto que no esté en esta lista.)` };
    } catch (err) {
      return errorInterno('consultar el catálogo', err);
    }
  }

  if (nombre === 'escalar_a_humano') {
    try {
      const motivo = String(input.motivo || '').trim().slice(0, 480) || 'Sin detalle';
      // El pedidoId lo pone Claude: solo se usa si ese pedido es de este número.
      const pedido = Number(input.pedidoId);
      const pedidoId = (await esDelCliente(clienteId, userId, pedido)) ? pedido : null;
      if (input.pedidoId != null && !pedidoId) {
        console.warn(`[herramientas-bot] escalar_a_humano con un pedido que no es de este cliente (${input.pedidoId}): se registra sin pedido.`);
      }
      if (pedidoId) await marcarComoReclamado(clienteId, pedidoId, userId);
      // El reclamo (Escalamientos) lo registra el bot en su base con este pedidoId.
      return { resultado: 'Escalamiento registrado. Avisale al cliente que alguien del equipo se va a contactar pronto.', escalamiento: { motivo, pedidoId } };
    } catch (err) {
      return errorInterno('registrar el reclamo', err);
    }
  }

  if (nombre === 'crear_pedido') {
    // Un solo pedido por respuesta: si Claude pide crear dos, el segundo es casi seguro un duplicado.
    if (turno.pedidoCreado) return { resultado: 'Ya creaste un pedido en esta respuesta: no crees otro. Si el cliente quiere sumar algo, confirmalo con él en el próximo mensaje.' };
    try {
      const r = await crearPedido(clienteId, userId, input.items, input.notas);
      if (!r.ok) return { resultado: `No se pudo crear el pedido:\n${r.errores.join('\n')}` };
      return {
        resultado: `Pedido #${r.pedidoId} creado con éxito. Total: $${r.total}.`,
        marcas: { pedidoCreado: true },
        evento: { tipo: 'compro', origen: 'crear_pedido', clave: `pe:${r.pedidoId}` },
        notificar: { tipo: 'pedido', pedidoId: r.pedidoId, items: r.items, total: r.total },
      };
    } catch (err) {
      return errorInterno('crear el pedido', err);
    }
  }

  if (nombre === 'enviar_link_compra') {
    const checkout = await getConfig(clienteId);
    if (!checkout) return { resultado: 'Tool desconocida: enviar_link_compra' };
    if (turno.linkEnviado) return { resultado: 'Ya generaste el link de compra en esta respuesta: no generes otro. Si el cliente quiere cambiar algo, confirmalo con él en el próximo mensaje.' };
    try {
      const r = await crearLink(clienteId, userId, checkout, input.items);
      if (!r.ok) return { resultado: `No se pudo generar el link:\n${r.errores.join('\n')}` };
      const resumen = r.items.map(i => `${i.cantidad}x ${i.nombre}`).join(', ');
      return {
        resultado: `Link de compra generado (${resumen}; total de productos $${r.total}, sin el envío). El link se agrega automáticamente al final de tu mensaje: NO escribas ninguna URL. Escribí un mensaje corto para acompañarlo.`,
        link: { url: r.url },
        marcas: { pedidoCreado: true },
        ...(r.repetido ? {} : { evento: { tipo: 'pedido', origen: 'enviar_link_compra', clave: `lc:${r.id}:p` } }),
      };
    } catch (err) {
      return errorInterno('generar el link de compra', err);
    }
  }

  if (nombre === 'buscar_pedidos_cliente') {
    try {
      const rows = await buscarPedidosCliente(clienteId, userId);
      await registrarConsultaPedido(clienteId, userId, rows);
      const marcas = { consultoPedidos: true };
      if (await getConfig(clienteId)) {
        // Con venta por link, las compras están en la tienda (LinksCompra), no en Pedidos.
        const compras = await comprasDeCliente(clienteId, userId).catch((err) => {
          console.error('[herramientas-bot] No se pudieron leer las compras por link:', err.message);
          return [];
        });
        if (!rows.length && !compras.length) return { resultado: 'Este cliente no tiene pedidos ni compras registradas.', marcas };
        return { resultado: JSON.stringify({ ...(rows.length ? { pedidos: rows } : {}), ...(compras.length ? { comprasPorLink: compras } : {}) }), marcas };
      }
      return { resultado: rows.length ? JSON.stringify(rows) : 'Este cliente no tiene pedidos registrados.', marcas };
    } catch (err) {
      return errorInterno('consultar los pedidos', err);
    }
  }

  return { resultado: `Tool desconocida: ${nombre}` };
}

module.exports = { manifiesto, ejecutarHerramienta, NOMBRES };
