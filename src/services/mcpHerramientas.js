const permisos = require('./permisoService');
const chats = require('./chatService');
const escalamientos = require('./escalamientoService');
const articulos = require('./articuloService');
const consultas = require('./consultaService');
const dashboard = require('./dashboardService');
const inicio = require('./inicioService');
const ventas = require('./ventasService');
const linksCompra = require('./linkCompraService');
const pedidosShopify = require('./pedidoShopifyService');
const carritos = require('./carritoService');
const seguimientos = require('./seguimientoService');
const bot = require('./botService');
const eventos = require('./eventosService');

// Herramientas del conector MCP (Claude). Cada una pide una sección (`modulos`,
// alcanza con una) y un nivel: VER para consultar, EDITAR para cambiar algo; y
// además el permiso "claude" del perfil en ese mismo nivel. Claude solo ve las
// herramientas que el usuario puede usar, y se controla otra vez al ejecutarlas.
// Usan los mismos servicios que la API del portal: siempre filtradas por clienteId.

const { VER, EDITAR } = permisos;

// ── Ayudas ──────────────────────────────────────────────────────────────────

class ErrorHerramienta extends Error {}

const MAX_LISTA = 60;
// Respuesta liviana para Claude: fechas en ISO, números redondeados, sin vacíos
// ni campos de pantalla (clases CSS), listas largas recortadas.
function compactar(v, nivel = 0) {
  if (v == null) return undefined;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : v.toISOString();
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) / 100 : undefined;
  if (typeof v !== 'object') return v;
  if (nivel > 8) return undefined;
  if (Array.isArray(v)) {
    const lista = v.slice(0, MAX_LISTA).map(x => compactar(x, nivel + 1)).filter(x => x !== undefined);
    if (v.length > MAX_LISTA) lista.push(`… y ${v.length - MAX_LISTA} más (pedí la página siguiente o achicá el período)`);
    return lista;
  }
  const limpio = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === 'clase' || k === 'huella' || k === 'hoyLocal' || k === 'ultimaFechaLocal') continue;
    const c = compactar(x, nivel + 1);
    if (c !== undefined && c !== '') limpio[k] = c;
  }
  return limpio;
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const hoyArgentina = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const restarDias = (fecha, n) => new Date(Date.parse(`${fecha}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

// Período pedido (YYYY-MM-DD) o los últimos 30 días; tope de un año.
function periodo(args) {
  const hasta = FECHA.test(String(args.hasta || '')) ? args.hasta : hoyArgentina();
  const desde = FECHA.test(String(args.desde || '')) ? args.desde : restarDias(hasta, 29);
  if (desde > hasta) throw new ErrorHerramienta('"desde" tiene que ser anterior a "hasta".');
  if (dashboard.diasEntre(desde, hasta) > 366) throw new ErrorHerramienta('El período puede ser de hasta un año.');
  return { desde, hasta };
}

const pagina = args => Math.min(500, Math.max(1, parseInt(args.pagina, 10) || 1));
const textoArg = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
function userIdDe(args) {
  const id = textoArg(args.userId, 100);
  if (!id) throw new ErrorHerramienta('Falta "userId" (el número del chat, como lo devuelve listar_chats).');
  return id;
}

const propPeriodo = {
  desde: { type: 'string', description: 'Fecha inicial YYYY-MM-DD (hora de Argentina). Por defecto, hace 30 días.' },
  hasta: { type: 'string', description: 'Fecha final YYYY-MM-DD, incluida. Por defecto, hoy.' },
};
const propPagina = { pagina: { type: 'integer', minimum: 1, description: 'Página (de 20 o 25 filas). Por defecto 1.' } };

// ── Herramientas ────────────────────────────────────────────────────────────

const HERRAMIENTAS = [
  {
    name: 'mi_acceso',
    title: 'Mi acceso',
    description: 'Con qué negocio y usuario está conectado Claude, su perfil y qué secciones puede ver o editar. Usala si no sabés qué podés consultar.',
    modulos: null,
    inputSchema: { type: 'object', properties: {} },
    async ejecutar(ctx) {
      const secciones = permisos.MODULOS.map(m => ({
        seccion: m.label,
        nivel: ['sin acceso', 'ver', 'editar'][permisos.nivel(ctx.permisos, m.clave)],
      }));
      return {
        negocio: ctx.razonSocial,
        usuario: ctx.email,
        perfil: ctx.permisos == null ? 'Acceso total' : ctx.perfilNombre,
        secciones,
        herramientas: disponibles(ctx).map(t => t.name),
      };
    },
  },
  {
    name: 'resumen_asistente',
    title: 'Resumen del asistente',
    description: 'Lo que hizo el bot de WhatsApp en el período: conversaciones, mensajes, ventas por link, pedidos de persona, reclamos, comparado con el período anterior.',
    modulos: ['dashboard'],
    inputSchema: { type: 'object', properties: { ...propPeriodo } },
    async ejecutar(ctx, args) {
      return inicio.resumen(ctx.clienteId, periodo(args));
    },
  },
  {
    name: 'tablero_negocio',
    title: 'Tablero del negocio',
    description: 'Números del Dashboard: ventas, órdenes, ticket promedio, ganancia estimada, gasto y ROAS de Meta Ads, comisiones de Mercado Pago, productos y campañas más vendidas.',
    modulos: ['dashboard'],
    inputSchema: { type: 'object', properties: { ...propPeriodo } },
    async ejecutar(ctx, args) {
      return dashboard.datos(ctx.clienteId, periodo(args));
    },
  },
  {
    name: 'reporte_ventas',
    title: 'Reporte de ventas',
    description: 'Reporte de ventas de todas las fuentes conectadas (Shopify, ventas del bot, Tiendanube, Mercado Libre), en dólares.',
    modulos: ['ventas'],
    inputSchema: { type: 'object', properties: { ...propPeriodo } },
    async ejecutar(ctx, args) {
      return ventas.reporte(ctx.clienteId, periodo(args));
    },
  },
  {
    name: 'ventas_del_bot',
    title: 'Ventas del bot',
    description: 'Links de compra que mandó el bot por WhatsApp y en qué quedaron (enviado, comprado, pagado, cancelado).',
    modulos: ['ventas'],
    inputSchema: { type: 'object', properties: { ...propPeriodo, estado: { type: 'string', enum: ['enviado', 'comprado', 'pagado', 'cancelado'] }, ...propPagina } },
    async ejecutar(ctx, args) {
      return linksCompra.listar(ctx.clienteId, { ...periodo(args), page: pagina(args), estado: args.estado || null });
    },
  },
  {
    name: 'pedidos_shopify',
    title: 'Pedidos de Shopify',
    description: 'Pedidos de la tienda de Shopify. Se puede buscar por cliente, número de orden o producto.',
    modulos: ['ventas'],
    inputSchema: { type: 'object', properties: { ...propPeriodo, estado: { type: 'string', enum: ['pagado', 'pendiente', 'cancelado', 'bot'] }, buscar: { type: 'string' }, ...propPagina } },
    async ejecutar(ctx, args) {
      return pedidosShopify.listar(ctx.clienteId, { ...periodo(args), page: pagina(args), estado: args.estado || '', buscar: textoArg(args.buscar, 100) || null });
    },
  },
  {
    name: 'carritos_abandonados',
    title: 'Carritos abandonados',
    description: 'Carritos de Shopify que no terminaron la compra, si se les mandó el recordatorio y si se recuperaron.',
    modulos: ['ventas'],
    inputSchema: { type: 'object', properties: { ...propPeriodo, estado: { type: 'string' }, buscar: { type: 'string' }, ...propPagina } },
    async ejecutar(ctx, args) {
      if (!(await carritos.leerConfig(ctx.clienteId))) throw new ErrorHerramienta('Los carritos abandonados todavía no están activos en este negocio.');
      return carritos.listar(ctx.clienteId, { ...periodo(args), page: pagina(args), estado: args.estado || null, buscar: textoArg(args.buscar, 100) || null });
    },
  },
  {
    name: 'envios',
    title: 'Envíos',
    description: 'Seguimiento de las compras: si se despacharon, número de guía y estado del envío.',
    modulos: ['ventas'],
    inputSchema: { type: 'object', properties: { estado: { type: 'string' }, buscar: { type: 'string' }, ...propPagina } },
    async ejecutar(ctx, args) {
      if (!(await seguimientos.leerConfig(ctx.clienteId))) throw new ErrorHerramienta('El seguimiento de envíos todavía no está activo en este negocio.');
      return seguimientos.listar(ctx.clienteId, { page: pagina(args), estado: args.estado || null, buscar: textoArg(args.buscar, 100) || null });
    },
  },
  {
    name: 'listar_chats',
    title: 'Chats de WhatsApp',
    description: 'Bandeja de conversaciones de WhatsApp: último mensaje, estado (humano solicitado, reclamo, compró, link enviado, intención de compra, consulta) y si el bot está respondiendo. Devuelve el userId de cada chat para usar en ver_chat.',
    modulos: ['chats'],
    inputSchema: {
      type: 'object',
      properties: {
        buscar: { type: 'string', description: 'Nombre o número.' },
        estado: { type: 'string', enum: Object.keys(chats.ESTADOS) },
        bot: { type: 'string', enum: ['activo', 'pausado'] },
        ...propPagina,
      },
    },
    async ejecutar(ctx, args) {
      const r = await chats.listarChats(ctx.clienteId, { page: pagina(args), q: textoArg(args.buscar, 50), estado: args.estado, bot: args.bot });
      return { ...r, rows: r.rows.map(c => ({ ...c, estado: c.estadoInfo?.label ?? c.estado, estadoInfo: undefined })) };
    },
  },
  {
    name: 'ver_chat',
    title: 'Ver un chat',
    description: 'Conversación completa de un chat de WhatsApp (últimos 300 mensajes) con su estado. role "user" = el cliente; "assistant" = el bot o una persona del negocio (enviadoPor).',
    modulos: ['chats', 'reclamos'],
    inputSchema: { type: 'object', properties: { userId: { type: 'string', description: 'El userId que devuelve listar_chats.' } }, required: ['userId'] },
    async ejecutar(ctx, args) {
      const chat = await chats.obtenerChat(ctx.clienteId, userIdDe(args));
      if (!chat) throw new ErrorHerramienta('No hay un chat con ese userId en este negocio.');
      return { ...chat, estado: chat.estadoInfo?.label ?? chat.estado, estadoInfo: undefined, estadoAutoInfo: undefined };
    },
  },
  {
    name: 'atencion_humana',
    title: 'Atención humana',
    description: 'Chats donde el cliente pidió hablar con una persona (el bot se pausó solo).',
    modulos: ['chats'],
    inputSchema: { type: 'object', properties: { estado: { type: 'string', enum: ['pendiente', 'atendido'] }, buscar: { type: 'string' }, ...propPagina } },
    async ejecutar(ctx, args) {
      return chats.listarHumanoSolicitado(ctx.clienteId, { page: pagina(args), estado: args.estado, q: textoArg(args.buscar, 50) });
    },
  },
  {
    name: 'listar_reclamos',
    title: 'Reclamos',
    description: 'Chats con reclamos y cada reclamo con su id, motivo y estado (pendiente, en_proceso, resuelto).',
    modulos: ['reclamos'],
    inputSchema: { type: 'object', properties: { estado: { type: 'string', enum: escalamientos.ESTADOS }, buscar: { type: 'string' }, ...propPagina } },
    async ejecutar(ctx, args) {
      return chats.listarReclamosBandeja(ctx.clienteId, { page: pagina(args), estado: args.estado, q: textoArg(args.buscar, 50) });
    },
  },
  {
    name: 'consultas_clientes',
    title: 'Consultas de los clientes',
    description: 'Qué preguntan los clientes por WhatsApp: temas y productos más consultados y la actividad reciente.',
    modulos: ['consultas'],
    inputSchema: { type: 'object', properties: { dias: { type: 'integer', enum: [7, 30, 90] }, buscar: { type: 'string' }, ...propPagina } },
    async ejecutar(ctx, args) {
      const dias = [7, 30, 90].includes(Number(args.dias)) ? Number(args.dias) : 30;
      const [resumen, actividad] = await Promise.all([
        consultas.resumen(ctx.clienteId, dias),
        consultas.actividad(ctx.clienteId, { dias, q: textoArg(args.buscar, 50), page: pagina(args) }),
      ]);
      return { dias, resumen, actividad };
    },
  },
  {
    name: 'buscar_articulos',
    title: 'Artículos',
    description: 'Catálogo que ofrece el bot: nombre, precio, stock y si está activo. Busca por palabras en cualquier campo.',
    modulos: ['articulos'],
    inputSchema: { type: 'object', properties: { buscar: { type: 'string' }, estado: { type: 'string', enum: ['activos', 'inactivos', 'agotados', 'sinFoto'] }, ...propPagina } },
    async ejecutar(ctx, args) {
      const r = await articulos.listarArticulos(ctx.clienteId, { page: pagina(args), q: textoArg(args.buscar, 100), estado: args.estado || '' });
      return { ...r, rows: r.rows.map(({ imagenes, ...a }) => ({ ...a, fotos: imagenes.length })) };
    },
  },

  // ── Acciones (perfil con "editar" en la sección y Claude en "Consultar y actuar") ──
  {
    name: 'responder_chat',
    title: 'Responder un chat',
    description: 'Manda un mensaje de texto por WhatsApp al cliente de ese chat, en nombre del negocio. Pausa el bot en ese chat (para que no conteste encima) y, si había pedido una persona, lo marca atendido. WhatsApp solo deja mandar texto libre hasta 24 h después del último mensaje del cliente. Confirmá el texto con el usuario antes de mandarlo.',
    modulos: ['chats', 'reclamos'],
    nivel: EDITAR,
    annotations: { destructiveHint: false, openWorldHint: true },
    inputSchema: { type: 'object', properties: { userId: { type: 'string' }, texto: { type: 'string', maxLength: 4096 } }, required: ['userId', 'texto'] },
    async ejecutar(ctx, args) {
      const userId = userIdDe(args);
      const texto = textoArg(args.texto, 4097);
      if (!texto) throw new ErrorHerramienta('Falta el texto del mensaje.');
      if (texto.length > 4096) throw new ErrorHerramienta('El mensaje es demasiado largo (máximo 4096 caracteres).');
      const chat = await chats.obtenerChat(ctx.clienteId, userId);
      if (!chat) throw new ErrorHerramienta('No hay un chat con ese userId en este negocio.');
      const por = `${ctx.email} (Claude)`.slice(0, 255);
      const r = await bot.enviarMensaje({ clienteId: ctx.clienteId, userId, texto, enviadoPor: por });
      if (!r.ok) throw new ErrorHerramienta(r.mensaje || 'No se pudo mandar el mensaje.');
      if (chat.botActivo) await chats.setBotChat(ctx.clienteId, userId, false, por);
      if (chat.revisionHumana) await chats.atenderRevision(ctx.clienteId, userId, por);
      eventos.emitir(ctx.clienteId, 'chat', { userId });
      return { enviado: true, botPausado: Boolean(chat.botActivo) };
    },
  },
  {
    name: 'bot_en_chat',
    title: 'Pausar o reactivar el bot en un chat',
    description: 'Pausa (activo=false) o reactiva (activo=true) el bot en un chat puntual. Reactivar da por atendido un pedido de persona.',
    modulos: ['chats', 'reclamos'],
    nivel: EDITAR,
    annotations: { destructiveHint: false, idempotentHint: true },
    inputSchema: { type: 'object', properties: { userId: { type: 'string' }, activo: { type: 'boolean' } }, required: ['userId', 'activo'] },
    async ejecutar(ctx, args) {
      const userId = userIdDe(args);
      if (typeof args.activo !== 'boolean') throw new ErrorHerramienta('"activo" tiene que ser true o false.');
      const por = `${ctx.email} (Claude)`.slice(0, 255);
      if (args.activo) await chats.atenderRevision(ctx.clienteId, userId, por);
      const listo = await chats.setBotChat(ctx.clienteId, userId, args.activo, por);
      if (!listo) throw new ErrorHerramienta('No hay un chat con ese userId en este negocio.');
      eventos.emitir(ctx.clienteId, 'chat', { userId });
      return { botActivo: args.activo };
    },
  },
  {
    name: 'marcar_humano_atendido',
    title: 'Marcar atención humana como atendida',
    description: 'Saca un chat de "Atención humana" (pendiente → atendido) sin reactivar el bot.',
    modulos: ['chats'],
    nivel: EDITAR,
    annotations: { destructiveHint: false, idempotentHint: true },
    inputSchema: { type: 'object', properties: { userId: { type: 'string' } }, required: ['userId'] },
    async ejecutar(ctx, args) {
      const userId = userIdDe(args);
      const listo = await chats.setEstadoHumano(ctx.clienteId, userId, 'atendido', `${ctx.email} (Claude)`.slice(0, 255));
      if (!listo) throw new ErrorHerramienta('Ese chat no tenía un pedido de persona pendiente.');
      eventos.emitir(ctx.clienteId, 'revision', { userId });
      return { atendido: true };
    },
  },
  {
    name: 'cambiar_estado_reclamo',
    title: 'Cambiar el estado de un reclamo',
    description: 'Pasa un reclamo a en_proceso o resuelto (un reclamo resuelto ya no se puede cambiar). El id sale de listar_reclamos.',
    modulos: ['reclamos'],
    nivel: EDITAR,
    annotations: { destructiveHint: false, idempotentHint: true },
    inputSchema: { type: 'object', properties: { id: { type: 'integer' }, estado: { type: 'string', enum: escalamientos.ESTADOS } }, required: ['id', 'estado'] },
    async ejecutar(ctx, args) {
      const id = parseInt(args.id, 10);
      if (!Number.isInteger(id) || id < 1) throw new ErrorHerramienta('"id" inválido.');
      if (!escalamientos.ESTADOS.includes(args.estado)) throw new ErrorHerramienta(`"estado" tiene que ser uno de: ${escalamientos.ESTADOS.join(', ')}.`);
      const r = await escalamientos.actualizarEstado(id, ctx.clienteId, args.estado);
      if (r === 'no_existe') throw new ErrorHerramienta('No hay un reclamo con ese id en este negocio.');
      if (r === 'final') throw new ErrorHerramienta('Ese reclamo ya está resuelto y no se puede cambiar.');
      if (r !== 'ok') throw new ErrorHerramienta('Estado inválido.');
      eventos.emitir(ctx.clienteId, 'escalamiento');
      return { id, estado: args.estado };
    },
  },
];

const nivelDe = t => t.nivel ?? VER;

// ¿El usuario de la conexión puede usar esta herramienta ahora?
function habilitada(ctx, t) {
  if (permisos.nivel(ctx.permisos, 'claude') < nivelDe(t)) return false;
  return !t.modulos || permisos.puede(ctx.permisos, t.modulos, nivelDe(t));
}

const disponibles = ctx => HERRAMIENTAS.filter(t => habilitada(ctx, t));

// Para tools/list.
function listar(ctx) {
  return disponibles(ctx).map(t => ({
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: { title: t.title, readOnlyHint: nivelDe(t) === VER, ...(t.annotations || {}) },
  }));
}

// Para tools/call: devuelve el `result` de MCP (los errores de uso van con isError).
async function llamar(ctx, nombre, args = {}) {
  const t = HERRAMIENTAS.find(x => x.name === nombre);
  if (!t) return { desconocida: true };
  const texto = s => ({ content: [{ type: 'text', text: s }], isError: true });
  if (!habilitada(ctx, t)) {
    return texto(nivelDe(t) === EDITAR
      ? 'El perfil de este usuario no permite que Claude haga este cambio. Lo puede habilitar quien administra los usuarios del negocio (Usuarios › Perfiles).'
      : 'El perfil de este usuario no tiene acceso a esta sección.');
  }
  try {
    const datos = await t.ejecutar(ctx, args && typeof args === 'object' ? args : {});
    return { content: [{ type: 'text', text: JSON.stringify(compactar(datos) ?? {}) }] };
  } catch (err) {
    if (err instanceof ErrorHerramienta) return texto(err.message);
    throw err;
  }
}

module.exports = { HERRAMIENTAS, listar, llamar, compactar };
