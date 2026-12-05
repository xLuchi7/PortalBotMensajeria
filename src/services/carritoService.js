const { ejecutar, sql } = require('./db');
const { rangoDe, ejecutarConRango } = require('./rangoFechas');
const tareas = require('./tareaService');
const shopify = require('./shopifyClient');
const bot = require('./botService');
const meta = require('./metaService');
const eventos = require('./eventosService');
const clientes = require('./clienteService');
const { armarEmail } = require('./carritoEmail');

// Carritos abandonados de Shopify (checkouts donde la persona dejó sus datos y no
// pagó). Cada 1 hora se copian a CarritosAbandonados y, a las `horasEspera` (23 por
// defecto) de abandonado, se le manda el link de recuperación por mail y por
// WhatsApp, una sola vez (usp_Portal_CarritoReservar lo garantiza). Si después
// compra (el checkout se completa, o hace otra orden con el mismo cliente/email
// dentro de DIAS_ATRIBUCION), queda "recuperado" con el monto: eso es lo que la
// página muestra como plata recuperada.

const PAGE_SIZE = 20;
const REVISION_CADA_MS = 60 * 60 * 1000; // vuelta automática por Cliente (copia + envíos)
const TICK_MS = 5 * 60 * 1000; // cada cuánto se fija a quién le toca
const SYNC_VIEJA_MS = 30 * 60 * 1000; // al abrir la página, se copia de nuevo si pasó más que esto
const HORAS_MAX = 72; // pasado esto sin enviarse, ya no se manda solo (queda "vencido")
const DIAS_PRIMERA_SYNC = 30;
const DIAS_ATRIBUCION = 7;
const MAX_PAGINAS = 100;
const HORA_MS = 60 * 60 * 1000;
const ENVIADO_POR = 'Carrito abandonado';

const FILTROS = ['pendiente', 'enviado', 'recuperado', 'no_enviado', 'compro_solo'];
const PERIODOS = [7, 30, 90];

// Plantilla de WhatsApp que se crea desde el portal (Meta la tiene que aprobar).
// No puede empezar ni terminar con una variable. {{1}} nombre, {{2}} tienda, {{3}} link.
const PLANTILLA = {
  categoria: 'MARKETING',
  cuerpo: '¡Hola {{1}}! 👋 Vimos que dejaste una compra sin terminar en {{2}}.\n\n'
    + 'Te guardamos el carrito tal cual lo dejaste. Podés finalizarla desde este link:\n{{3}}\n\n'
    + 'Si tuviste algún problema o tenés alguna duda, respondé este mensaje y te ayudamos.',
};

function sinProcedure(err) {
  return /Could not find stored procedure/i.test(err?.message || '');
}

// Las fechas de la base están en hora Argentina; mssql las lee como si fueran UTC.
function desdeArgentina(fecha) {
  return fecha ? new Date(new Date(fecha).getTime() + 3 * HORA_MS) : null;
}
// ISO de Shopify (UTC) → "2026-11-28T09:15:00" en hora Argentina, para OPENJSON.
function isoArgentina(iso) {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t - 3 * HORA_MS).toISOString().slice(0, 19) : null;
}

// ── Teléfonos ───────────────────────────────────────────────────────────────

const CODIGO_PAIS = {
  UY: '598', AR: '54', BR: '55', CL: '56', PY: '595', BO: '591', PE: '51', CO: '57', EC: '593', VE: '58',
  MX: '52', US: '1', CA: '1', ES: '34', CR: '506', PA: '507', GT: '502', DO: '1', SV: '503', HN: '504', NI: '505',
};

/**
 * Teléfono como lo cargó la persona en el checkout → número de WhatsApp con
 * código de país (como el userId de los chats). "099 932 522" + UY → 59899932522.
 * null si no se puede armar con seguridad.
 */
function normalizarWhatsapp(telefono, pais) {
  const crudo = String(telefono || '').trim();
  if (!crudo) return null;
  const internacional = crudo.startsWith('+') || crudo.startsWith('00');
  let d = crudo.replace(/\D/g, '');
  if (crudo.startsWith('00')) d = d.slice(2);

  if (!internacional) {
    const codigo = CODIGO_PAIS[pais];
    if (!codigo) return null; // sin país no adivinamos
    const yaTieneCodigo = d.startsWith(codigo) && d.length >= codigo.length + 8;
    if (!yaTieneCodigo) {
      d = d.replace(/^0+/, '');
      // Argentina: "11 15 3210-1982" → sin el 15 (área de 2 a 4 dígitos + 15 + número = 12 dígitos).
      if (codigo === '54' && d.length === 12) {
        for (const area of [2, 3, 4]) {
          if (d.slice(area, area + 2) === '15') { d = d.slice(0, area) + d.slice(area + 2); break; }
        }
      }
      d = codigo + d;
    }
  }
  // Los celulares argentinos en WhatsApp son 549 + área + número.
  if (/^54\d{10}$/.test(d)) d = `549${d.slice(2)}`;
  return /^\d{10,15}$/.test(d) ? d : null;
}

function primerNombre(nombre) {
  const p = String(nombre || '').trim().split(/\s+/)[0] || '';
  if (!p) return '';
  // "ALBERTO" / "alberto" → "Alberto"; "McDonald" queda como está.
  return p === p.toUpperCase() || p === p.toLowerCase() ? p[0].toUpperCase() + p.slice(1).toLowerCase() : p;
}

// ── Shopify ─────────────────────────────────────────────────────────────────

// Cada consulta de Shopify tiene un tope de costo (1000): con 50 carritos x 8 artículos da ~220.
function queryCarritos(conClientes) {
  return `query Carritos($first: Int!, $after: String, $query: String) {
    abandonedCheckouts(first: $first, after: $after, query: $query, sortKey: ID) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id name abandonedCheckoutUrl createdAt updatedAt completedAt
        totalPriceSet { shopMoney { amount currencyCode } }
        shippingAddress { firstName lastName phone countryCodeV2 }
        billingAddress { firstName lastName phone countryCodeV2 }
        ${conClientes ? 'customer { id firstName lastName defaultEmailAddress { emailAddress } defaultPhoneNumber { phoneNumber } }' : ''}
        lineItems(first: 8) {
          nodes {
            title variantTitle quantity
            image { url(transform: { maxWidth: 200, maxHeight: 200 }) }
            discountedUnitPriceSet { shopMoney { amount } }
          }
        }
      }
    }
  }`;
}

const QUERY_COMPLETADOS = `query Completados($ids: [ID!]!) {
  nodes(ids: $ids) { ... on AbandonedCheckout { id completedAt totalPriceSet { shopMoney { amount } } } }
}`;

const QUERY_ORDENES = `query Ordenes($query: String!) {
  orders(first: 5, query: $query, sortKey: CREATED_AT) {
    nodes { id name createdAt cancelledAt totalPriceSet { shopMoney { amount } } }
  }
}`;

function aFila(n) {
  const envio = n.shippingAddress || {};
  const fact = n.billingAddress || {};
  const cli = n.customer || {};
  const pais = envio.countryCodeV2 || fact.countryCodeV2 || null;
  const telefono = envio.phone || fact.phone || cli.defaultPhoneNumber?.phoneNumber || null;
  const nombre = [envio.firstName || fact.firstName || cli.firstName, envio.lastName || fact.lastName || cli.lastName]
    .filter(Boolean).join(' ').trim();
  const items = (n.lineItems?.nodes || []).map(li => ({
    nombre: li.title || 'Producto',
    variante: li.variantTitle && li.variantTitle !== 'Default Title' ? li.variantTitle : null,
    cantidad: li.quantity,
    precio: Number(li.discountedUnitPriceSet?.shopMoney?.amount ?? 0),
    imagen: li.image?.url || null,
  }));
  const email = cli.defaultEmailAddress?.emailAddress || null;
  return {
    checkoutId: Number(shopify.idNumerico(n.id)),
    nombre: n.name ? String(n.name).slice(0, 50) : null,
    url: n.abandonedCheckoutUrl || null,
    contactoNombre: nombre ? nombre.slice(0, 200) : null,
    email: email ? email.slice(0, 320) : null,
    telefono: telefono ? String(telefono).slice(0, 50) : null,
    whatsapp: normalizarWhatsapp(telefono, pais),
    pais,
    shopifyCustomerId: cli.id ? Number(shopify.idNumerico(cli.id)) : null,
    items,
    unidades: items.reduce((a, i) => a + (Number(i.cantidad) || 0), 0),
    total: Number(n.totalPriceSet?.shopMoney?.amount ?? 0),
    moneda: n.totalPriceSet?.shopMoney?.currencyCode || null,
    creadoEn: isoArgentina(n.createdAt),
    actualizadoEn: isoArgentina(n.updatedAt),
    completadoEn: n.completedAt ? isoArgentina(n.completedAt) : null,
  };
}

function tienePermisoClientes(scopes) {
  return /\b(read|write)_customers\b/.test(scopes || '');
}

// Los scopes guardados son los del primer OAuth (el refresh devuelve los mismos):
// si después se aprueba una versión de la app con permisos nuevos, no se enteran.
// Por eso se le pregunta a Shopify qué permisos tiene el token ahora.
const QUERY_SCOPES = '{ currentAppInstallation { accessScopes { handle } } }';
const SCOPES_CACHE_MS = 10 * 60 * 1000;
const scopesCache = new Map(); // clienteId -> { hasta, scopes }
const conClientesAntes = new Map(); // clienteId -> si la última copia trajo los datos de clientes

async function scopesVivos(clienteId, cfg) {
  // Recién reconectada (el OAuth guarda los scopes nuevos): no hace falta preguntar.
  if (tienePermisoClientes(cfg.scopes)) return cfg.scopes;
  const c = scopesCache.get(clienteId);
  if (c && c.hasta > Date.now()) return c.scopes;
  try {
    const d = await shopify.graphql(clienteId, QUERY_SCOPES);
    const scopes = (d.currentAppInstallation?.accessScopes || []).map(s => s.handle).join(',');
    scopesCache.set(clienteId, { hasta: Date.now() + SCOPES_CACHE_MS, scopes });
    return scopes;
  } catch (err) {
    if (err instanceof shopify.ShopifyAuthError) throw err;
    return cfg.scopes;
  }
}

function esAccesoDenegado(err) {
  return /access.?denied|protected customer data|not approved to access|ACCESS_DENIED/i.test(String(err?.message || err || ''));
}

function mensajeError(err) {
  const m = String(err?.message || err || 'Error desconocido');
  if (esAccesoDenegado(m)) {
    return 'Shopify no deja leer los datos de los clientes de los carritos. En la configuración de la app de Shopify (Dev Dashboard → Versiones → Protected customer data) pedí acceso a nombre, email, teléfono y dirección, y volvé a conectar la tienda.';
  }
  if (err instanceof shopify.ShopifyAuthError) return m;
  return `No se pudieron leer los carritos de Shopify: ${m}`.slice(0, 1000);
}

async function guardarCarritos(clienteId, filas) {
  await ejecutar('dbo.usp_Portal_CarritosGuardar', {
    clienteId: [sql.Int, clienteId],
    carritos: [sql.NVarChar(sql.MAX), JSON.stringify(filas)],
  });
}

// Copia de Shopify los carritos que cambiaron desde la última vez.
async function sincronizar(clienteId, cfg) {
  let conClientes = tienePermisoClientes(await scopesVivos(clienteId, cfg));
  // Recién llega el permiso de clientes (o primera vuelta desde el deploy): se
  // vuelve a copiar todo el período para completar el email de los carritos viejos.
  const completar = conClientes && conClientesAntes.get(clienteId) !== true;
  const desde = !completar && cfg.cursorSync && Number.isFinite(Date.parse(cfg.cursorSync))
    ? new Date(Date.parse(cfg.cursorSync) - HORA_MS)
    : new Date(Date.now() - DIAS_PRIMERA_SYNC * 24 * HORA_MS);
  const query = `updated_at:>='${desde.toISOString()}'`;

  let after = null;
  let cursor = cfg.cursorSync || null;
  let copiados = 0;
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    let data;
    try {
      data = await shopify.graphql(clienteId, queryCarritos(conClientes), { first: 50, after, query });
    } catch (err) {
      // Tiene el scope pero no el acceso a "Protected customer data": se copia sin email.
      if (!conClientes || !esAccesoDenegado(err)) throw err;
      console.warn(`[carritos] Cliente ${clienteId}: Shopify no deja leer los clientes (${err.message}); sigo sin email.`);
      conClientes = false;
      scopesCache.set(clienteId, { hasta: Date.now() + SCOPES_CACHE_MS, scopes: '' });
      data = await shopify.graphql(clienteId, queryCarritos(false), { first: 50, after, query });
    }
    const con = data.abandonedCheckouts;
    const filas = con.nodes.map(aFila).filter(f => f.checkoutId && f.creadoEn);
    if (filas.length) await guardarCarritos(clienteId, filas);
    copiados += filas.length;
    for (const n of con.nodes) {
      if (!cursor || Date.parse(n.updatedAt) > Date.parse(cursor)) cursor = n.updatedAt;
    }
    if (!con.pageInfo.hasNextPage) break;
    after = con.pageInfo.endCursor;
  }
  conClientesAntes.set(clienteId, conClientes);
  await revisarCompras(clienteId);
  return { cursor, copiados };
}

// Una orden no cancelada del mismo cliente (o email) desde `desde`. null si no hay.
async function buscarOrden(clienteId, { shopifyCustomerId, email }, desde) {
  const quien = shopifyCustomerId ? `customer_id:${shopifyCustomerId}`
    : email ? `email:"${String(email).replace(/["\\\s]/g, '')}"` : null;
  if (!quien) return null;
  const data = await shopify.graphql(clienteId, QUERY_ORDENES, { query: `${quien} created_at:>='${desde.toISOString()}'` });
  const orden = (data.orders?.nodes || []).find(o => !o.cancelledAt && Date.parse(o.createdAt) >= desde.getTime());
  return orden || null;
}

function marcarCompra(clienteId, id, { estado, fecha, total = null, orden = null, ordenId = null }) {
  return ejecutar('dbo.usp_Portal_CarritoMarcarCompra', {
    clienteId: [sql.Int, clienteId],
    id: [sql.Int, id],
    estado: [sql.NVarChar(20), estado],
    fecha: [sql.DateTime2, new Date(Date.parse(fecha) - 3 * HORA_MS)],
    total: [sql.Decimal(18, 2), total],
    orden: [sql.NVarChar(50), orden ? String(orden).slice(0, 50) : null],
    ordenId: [sql.BigInt, ordenId],
  });
}

// Links enviados que todavía no compraron: ¿se completó el checkout o hizo otra
// orden después del link? → recuperado.
async function revisarCompras(clienteId) {
  const r = await ejecutar('dbo.usp_Portal_CarritosEnviadosAbiertos', {
    clienteId: [sql.Int, clienteId],
    dias: [sql.Int, DIAS_ATRIBUCION],
  });
  const abiertos = r.recordset;
  for (let i = 0; i < abiertos.length; i += 50) {
    const tanda = abiertos.slice(i, i + 50);
    const data = await shopify.graphql(clienteId, QUERY_COMPLETADOS, { ids: tanda.map(c => shopify.gid('AbandonedCheckout', c.checkoutId)) });
    const porId = new Map((data.nodes || []).filter(Boolean).map(n => [Number(shopify.idNumerico(n.id)), n]));
    for (const c of tanda) {
      const n = porId.get(Number(c.checkoutId));
      if (n?.completedAt) {
        await marcarCompra(clienteId, c.id, { estado: 'recuperado', fecha: n.completedAt, total: Number(n.totalPriceSet?.shopMoney?.amount ?? c.total) });
        continue;
      }
      const orden = await buscarOrden(clienteId, c, desdeArgentina(c.enviadoEn)).catch(() => null);
      if (orden) {
        await marcarCompra(clienteId, c.id, {
          estado: 'recuperado', fecha: orden.createdAt, total: Number(orden.totalPriceSet?.shopMoney?.amount ?? c.total),
          orden: orden.name, ordenId: Number(shopify.idNumerico(orden.id)),
        });
      }
    }
  }
}

// ── Envío del link ──────────────────────────────────────────────────────────

function detalleError(r) {
  const porCodigo = {
    email_sin_configurar: 'El envío de mails no está configurado (GMAIL_USER / GMAIL_APP_PASSWORD en el bot).',
    email_cupo_diario: 'Se llegó al tope de mails del día de esa cuenta de Gmail: sigue mañana.',
    email_invalido: 'El email no es válido.',
    sin_numero: 'El número de WhatsApp del negocio todavía no está activo en el bot.',
    cliente_inexistente: 'El Cliente está inactivo.',
    no_autorizado: 'El bot no autorizó al portal (revisá BOT_API_TOKEN).',
    sin_conexion: 'No se pudo contactar al bot.',
    desconocido: 'El bot no reconoció el pedido (¿está actualizado?).',
  };
  if (plantillaNoLista(r)) return 'La plantilla de WhatsApp todavía no está aprobada por Meta (o no existe con ese nombre e idioma).';
  return String(r.detalle || porCodigo[r.error] || r.mensaje || r.error || 'Error desconocido').slice(0, 300);
}

// Meta rechazó porque la plantilla no existe, no está aprobada o está pausada:
// no es culpa del carrito, se puede reintentar cuando la aprueben.
function plantillaNoLista(r) {
  return r?.error === 'plantilla_error' && /\b(132000|132001|132015|132016)\b|does not exist|not approved|paused|disabled/i.test(r.detalle || '');
}

function textoPlantilla(parametros) {
  return PLANTILLA.cuerpo.replace(/\{\{(\d)\}\}/g, (_, n) => parametros[Number(n) - 1] ?? '');
}

async function esNumeroDelNegocio(clienteId, whatsapp) {
  const cli = await clientes.obtenerCliente(clienteId).catch(() => null);
  const propio = String(cli?.telefono || '').replace(/\D/g, '');
  const sin9 = n => n.replace(/^549/, '54');
  return Boolean(propio) && sin9(propio) === sin9(String(whatsapp));
}

function nombreTienda(cfg) {
  return cfg.nombreTienda || cfg.razonSocial || 'nuestra tienda';
}

// Canal de un reenvío: lo que salió ahora manda; si ahora no salió, queda lo de antes.
function canalReenvio(ahora, antes) {
  if (ahora === 'enviado' || antes === 'enviado') return 'enviado';
  return ahora && ahora !== 'omitido' ? ahora : antes || ahora;
}

/**
 * Manda el link de un carrito. Nunca dos veces solo: si el carrito ya se envió,
 * lo tomó otro proceso o ya compró, devuelve { estado: 'no_disponible' }.
 * manual: botón "Enviar link ahora" del portal. Vale también para vencidos, con
 * error, sin contacto y para reenviar uno ya enviado; `canales` ({ email, whatsapp })
 * elige por dónde sale (si no, los canales activos de la configuración).
 */
async function enviarCarrito(clienteId, id, cfg, { manual = false, usuario = null, canales = null } = {}) {
  const r = await ejecutar('dbo.usp_Portal_CarritoReservar', {
    clienteId: [sql.Int, clienteId],
    id: [sql.Int, id],
    manual: [sql.Bit, manual ? 1 : 0],
  });
  const c = r.recordset[0];
  if (!c) return { estado: 'no_disponible' };
  const porEmail = manual && canales ? Boolean(canales.email) : cfg.email;
  const porWhatsapp = manual && canales ? Boolean(canales.whatsapp) : cfg.whatsapp;
  const reenvio = c.estadoAntes === 'enviado';

  const cerrar = (estado, { emailEstado = null, whatsappEstado = null, detalle = null, enviadoEn = null, enviadoPor = usuario } = {}) => ejecutar('dbo.usp_Portal_CarritoEnvioCerrar', {
    clienteId: [sql.Int, clienteId],
    id: [sql.Int, id],
    estado: [sql.NVarChar(20), estado],
    emailEstado: [sql.NVarChar(20), emailEstado],
    whatsappEstado: [sql.NVarChar(20), whatsappEstado],
    detalle: [sql.NVarChar(1000), detalle ? String(detalle).slice(0, 1000) : null],
    enviadoPor: [sql.NVarChar(255), enviadoPor],
    enviadoEn: [sql.DateTime2, enviadoEn],
  });
  // Un reenvío que no salió deja el carrito como estaba (enviado, con su fecha y sus canales).
  const restaurar = detalle => cerrar('enviado', {
    emailEstado: c.emailAntes, whatsappEstado: c.whatsappAntes, detalle, enviadoEn: c.enviadoAntes, enviadoPor: c.enviadoPorAntes,
  });

  try {
    // ¿Compró por otro lado mientras tanto (otro carrito, otra pestaña)? Entonces no se le escribe.
    // En un reenvío, una compra posterior al primer link es un carrito recuperado.
    const desde = reenvio && c.enviadoAntes ? desdeArgentina(c.enviadoAntes) : desdeArgentina(c.creadoEn);
    const orden = await buscarOrden(clienteId, c, desde).catch(() => null);
    if (orden) {
      const datosOrden = { fecha: orden.createdAt, orden: orden.name, ordenId: Number(shopify.idNumerico(orden.id)) };
      if (reenvio) {
        await restaurar(c.envioDetalleAntes);
        await marcarCompra(clienteId, id, { estado: 'recuperado', total: Number(orden.totalPriceSet?.shopMoney?.amount ?? c.total), ...datosOrden });
        return { estado: 'recuperado' };
      }
      await marcarCompra(clienteId, id, { estado: 'compro_solo', ...datosOrden });
      return { estado: 'compro_solo' };
    }
    if (!c.url) {
      if (reenvio) await restaurar(c.envioDetalleAntes);
      else await cerrar('error', { detalle: 'Shopify no devolvió el link de recuperación de este carrito.' });
      return { estado: 'error', detalle: 'Shopify no devolvió el link de recuperación de este carrito.' };
    }

    let items = [];
    try { items = JSON.parse(c.items || '[]'); } catch { /* sin detalle */ }
    const tienda = nombreTienda(cfg);
    const nombre = primerNombre(c.contactoNombre);
    const detalles = [];
    let emailEstado = 'omitido';
    let whatsappEstado = 'omitido';
    let esperaPlantilla = false;

    if (porEmail) {
      if (!c.email) detalles.push('Sin email en Shopify');
      else {
        const m = armarEmail({ tienda, nombre, items, total: c.total, url: c.url });
        const e = await bot.enviarEmail({ clienteId, para: c.email, asunto: m.asunto, html: m.html, texto: m.texto, imagenes: m.imagenes, remitente: tienda, responderA: cfg.clienteEmail });
        emailEstado = e.ok ? 'enviado' : 'error';
        if (!e.ok) detalles.push(`Mail: ${detalleError(e)}`);
      }
    }
    if (porWhatsapp) {
      if (!c.whatsapp) detalles.push('Sin teléfono válido para WhatsApp');
      // WhatsApp no deja que un número se mande un mensaje a sí mismo (Meta responde "(#100) Invalid parameter").
      else if (await esNumeroDelNegocio(clienteId, c.whatsapp)) detalles.push('El teléfono del carrito es el mismo WhatsApp del negocio');
      else {
        const parametros = [nombre || 'de nuevo', tienda, c.url].map(p => String(p).replace(/\s*\n\s*/g, ' '));
        const w = await bot.enviarPlantilla({
          clienteId, userId: c.whatsapp, plantilla: cfg.plantilla, idioma: cfg.idioma, parametros,
          texto: textoPlantilla(parametros), enviadoPor: usuario || ENVIADO_POR, nuevoChat: true,
        });
        whatsappEstado = w.ok ? 'enviado' : 'error';
        esperaPlantilla = plantillaNoLista(w);
        if (!w.ok) detalles.push(`WhatsApp: ${detalleError(w)}`);
      }
    }

    const detalle = detalles.join(' · ') || null;
    const salio = emailEstado === 'enviado' || whatsappEstado === 'enviado';

    if (reenvio) {
      if (salio) {
        await cerrar('enviado', {
          emailEstado: canalReenvio(emailEstado, c.emailAntes), whatsappEstado: canalReenvio(whatsappEstado, c.whatsappAntes), detalle,
        });
      } else {
        await restaurar(detalle);
      }
      const estado = salio ? 'enviado' : esperaPlantilla ? 'pendiente' : detalles.length ? 'error' : 'sin_contacto';
      console.log(`[carritos] Reenvío del carrito ${c.nombre || id} (cliente ${clienteId}): ${estado} (mail ${emailEstado}, WhatsApp ${whatsappEstado}).`);
      return { estado, emailEstado, whatsappEstado, detalle, reenvio: true };
    }

    // Sin ningún envío porque la plantilla todavía no está aprobada (y el mail no
    // falló): vuelve a "esperando" y sale solo en la próxima revisión.
    const estado = salio ? 'enviado'
      : esperaPlantilla && emailEstado !== 'error' ? 'pendiente'
      : emailEstado === 'error' || whatsappEstado === 'error' ? 'error'
      : 'sin_contacto';
    if (estado === 'pendiente') { emailEstado = null; whatsappEstado = null; }
    // Un envío manual que no intentó nada (ej. el canal elegido no tiene dato) deja
    // el carrito como estaba: uno que esperaba su envío automático lo sigue esperando.
    if (manual && estado === 'sin_contacto') {
      await cerrar(c.estadoAntes, { emailEstado: c.emailAntes, whatsappEstado: c.whatsappAntes, detalle, enviadoPor: c.enviadoPorAntes });
      return { estado, emailEstado, whatsappEstado, detalle };
    }
    await cerrar(estado, { emailEstado, whatsappEstado, detalle });
    console.log(`[carritos] Carrito ${c.nombre || id} (cliente ${clienteId}): ${estado} (mail ${emailEstado}, WhatsApp ${whatsappEstado}).`);
    return { estado, emailEstado, whatsappEstado, detalle };
  } catch (err) {
    console.error(`[carritos] Error mandando el carrito ${id} (cliente ${clienteId}):`, err.message);
    if (reenvio) await restaurar(`Error: ${err.message}`).catch(() => {});
    else await cerrar('error', { detalle: `Error: ${err.message}` }).catch(() => {});
    return { estado: 'error', detalle: err.message };
  }
}

async function enviarPendientes(clienteId, cfg) {
  if (!cfg.email && !cfg.whatsapp) return 0;
  const r = await ejecutar('dbo.usp_Portal_CarritosParaEnviar', {
    clienteId: [sql.Int, clienteId],
    horasEspera: [sql.Int, cfg.horasEspera],
    horasMax: [sql.Int, Math.max(HORAS_MAX, cfg.horasEspera + 12)],
  });
  let enviados = 0;
  for (const { id } of r.recordset) {
    const res = await enviarCarrito(clienteId, id, cfg);
    if (res.estado === 'enviado') enviados++;
    await new Promise(ok => setTimeout(ok, 400));
  }
  return enviados;
}

// ── Revisión (copia + envíos) ───────────────────────────────────────────────

const enCurso = new Map(); // clienteId -> Promise

/**
 * Copia los carritos de Shopify y, con conEnvios, manda los links que tocan
 * (si la recuperación está activa). Una sola a la vez por Cliente.
 */
function revisar(clienteId, { conEnvios = true } = {}) {
  if (enCurso.has(clienteId)) return enCurso.get(clienteId);
  const p = (async () => {
    const cfg = await leerConfig(clienteId);
    if (!cfg?.conectado) return { omitido: true };
    const conEnviosActivos = conEnvios && cfg.activo;
    let error = null;
    let cursor = null;
    let enviados = 0;
    try {
      ({ cursor } = await sincronizar(clienteId, cfg));
      if (conEnviosActivos) {
        if (!bot.envioHabilitado()) error = 'El portal no puede mandar mensajes: falta configurar BOT_URL y BOT_API_TOKEN.';
        else enviados = await enviarPendientes(clienteId, cfg);
      }
    } catch (err) {
      error = mensajeError(err);
      console.warn(`[carritos] Revisión del cliente ${clienteId} falló:`, err.message);
    }
    await ejecutar('dbo.usp_Portal_CarritosSyncMarcar', {
      clienteId: [sql.Int, clienteId],
      cursor: [sql.NVarChar(40), cursor],
      revision: [sql.Bit, conEnviosActivos ? 1 : 0],
      error: [sql.NVarChar(1000), error],
    });
    eventos.emitir(clienteId, 'pedido');
    return { error, enviados };
  })().finally(() => enCurso.delete(clienteId));
  enCurso.set(clienteId, p);
  return p;
}

function sincronizando(clienteId) {
  return enCurso.has(clienteId);
}

// Al abrir la página: si la última copia es vieja, se actualiza en segundo plano (sin envíos).
function refrescarSiHaceFalta(clienteId, cfg) {
  if (!cfg?.conectado || enCurso.has(clienteId)) return;
  const ultima = cfg.ultimaSync ? desdeArgentina(cfg.ultimaSync).getTime() : 0;
  if (Date.now() - ultima > SYNC_VIEJA_MS) revisar(clienteId, { conEnvios: false }).catch(() => {});
}

// Con varias instancias del portal la vuelta la corre una sola, y de a
// TAREAS_PARALELO Clientes a la vez (tareaService).
async function vueltaPeriodica() {
  let clientes;
  try {
    clientes = (await ejecutar('dbo.usp_Portal_CarritosPorRevisar')).recordset;
  } catch (err) {
    if (!sinProcedure(err)) console.error('[carritos] Chequeo periódico falló:', err.message);
    return;
  }
  // Margen de un tick: si no, con ticks de 5 min la correría cada 65 min.
  const tocan = clientes.filter(c => Date.now() - (c.ultimaRevision ? desdeArgentina(c.ultimaRevision).getTime() : 0) >= REVISION_CADA_MS - TICK_MS);
  await tareas.enParalelo(tocan, tareas.PARALELO, c =>
    revisar(c.clienteId, { conEnvios: true }).catch(err => console.error(`[carritos] Cliente ${c.clienteId}:`, err.message)));
}

function iniciarRevisionPeriodica() {
  let corriendo = false; // si una vuelta tarda más que el tick, no se superponen
  const tick = async () => {
    if (corriendo) return;
    corriendo = true;
    try {
      await tareas.conLease('carritos', (TICK_MS * 0.9) / 1000, vueltaPeriodica);
    } finally {
      corriendo = false;
    }
  };
  setTimeout(tick, 60 * 1000).unref();
  setInterval(tick, TICK_MS).unref();
}

// ── Config y listado ────────────────────────────────────────────────────────

// null si todavía no se corrió el SQL.
async function leerConfig(clienteId) {
  let r;
  try {
    r = await ejecutar('dbo.usp_Portal_CarritosConfigObtener', { clienteId: [sql.Int, clienteId] });
  } catch (err) {
    if (sinProcedure(err)) return null;
    throw err;
  }
  const f = r.recordset[0];
  if (!f) return null;
  return {
    conectado: Boolean(f.conectado),
    shopDomain: f.shopDomain,
    nombreTienda: f.nombreTienda,
    razonSocial: f.razonSocial,
    clienteEmail: f.clienteEmail,
    wabaId: f.wabaId,
    scopes: [f.scopes, scopesCache.get(clienteId)?.scopes].filter(Boolean).join(','),
    activo: Boolean(f.activo),
    email: Boolean(f.email),
    whatsapp: Boolean(f.whatsapp),
    horasEspera: f.horasEspera,
    plantilla: f.plantilla,
    idioma: f.idioma,
    cursorSync: f.cursorSync,
    ultimaSync: f.ultimaSync,
    ultimaRevision: f.ultimaRevision,
    ultimoError: f.ultimoError,
  };
}

// Lo que ve el navegador (sin scopes, WABA ni email interno).
function configPublica(cfg) {
  if (!cfg) return null;
  const iso = d => (d ? desdeArgentina(d).toISOString() : null);
  return {
    conectado: cfg.conectado,
    shopDomain: cfg.shopDomain,
    tienda: nombreTienda(cfg),
    activo: cfg.activo,
    email: cfg.email,
    whatsapp: cfg.whatsapp,
    horasEspera: cfg.horasEspera,
    plantilla: cfg.plantilla,
    idioma: cfg.idioma,
    permisoClientes: tienePermisoClientes(cfg.scopes),
    ultimaSync: iso(cfg.ultimaSync),
    ultimaRevision: iso(cfg.ultimaRevision),
    proximaRevision: cfg.activo
      ? new Date(Math.max(Date.now(), (cfg.ultimaRevision ? desdeArgentina(cfg.ultimaRevision).getTime() : Date.now()) + REVISION_CADA_MS)).toISOString()
      : null,
    ultimoError: cfg.ultimoError,
    tieneWaba: Boolean(cfg.wabaId),
  };
}

function limpiarConfig(entrada, actual) {
  const horas = parseInt(entrada.horasEspera, 10);
  const plantilla = String(entrada.plantilla ?? actual.plantilla).trim().toLowerCase();
  const idioma = String(entrada.idioma ?? actual.idioma).trim();
  return {
    activo: entrada.activo === true,
    email: entrada.email !== false,
    whatsapp: entrada.whatsapp !== false,
    horasEspera: Number.isInteger(horas) && horas >= 1 && horas <= 72 ? horas : actual.horasEspera,
    plantilla: /^[a-z0-9_]{1,512}$/.test(plantilla) ? plantilla : actual.plantilla,
    idioma: /^[a-z]{2}(_[A-Z]{2})?$/.test(idioma) ? idioma : actual.idioma,
  };
}

async function guardarConfig(clienteId, entrada) {
  const actual = await leerConfig(clienteId);
  if (!actual) throw new Error('Falta correr el SQL de carritos abandonados.');
  const cfg = limpiarConfig(entrada || {}, actual);
  await ejecutar('dbo.usp_Portal_CarritosConfigGuardar', {
    clienteId: [sql.Int, clienteId],
    activo: [sql.Bit, cfg.activo ? 1 : 0],
    email: [sql.Bit, cfg.email ? 1 : 0],
    whatsapp: [sql.Bit, cfg.whatsapp ? 1 : 0],
    horasEspera: [sql.Int, cfg.horasEspera],
    plantilla: [sql.NVarChar(512), cfg.plantilla],
    idioma: [sql.NVarChar(10), cfg.idioma],
  });
  return leerConfig(clienteId);
}

function filtroEstado(v) {
  return FILTROS.includes(v) ? v : null;
}
function filtroDias(v) {
  const n = parseInt(v, 10);
  return PERIODOS.includes(n) ? n : null;
}

// `desde`/`hasta` (AAAA-MM-DD): rango del reporte de Ventas; manda sobre `dias`.
async function listar(clienteId, { page = 1, estado = null, dias = null, buscar = null, desde = null, hasta = null, pageSize = PAGE_SIZE } = {}) {
  const rango = rangoDe(desde, hasta);
  const r = await ejecutarConRango('dbo.usp_Portal_CarritosListar', {
    clienteId: [sql.Int, clienteId],
    page: [sql.Int, page],
    pageSize: [sql.Int, pageSize],
    estado: [sql.NVarChar(20), filtroEstado(estado)],
    dias: [sql.Int, rango ? null : filtroDias(dias)],
    buscar: [sql.NVarChar(100), typeof buscar === 'string' && buscar.trim() ? buscar.trim().slice(0, 100) : null],
  }, rango);
  const resumen = r.recordsets[0][0];
  const rows = r.recordsets[1].map((f) => {
    let items = [];
    try { items = JSON.parse(f.items || '[]'); } catch { /* fila rota: sin detalle */ }
    return { ...f, items };
  });
  return {
    resumen,
    rows,
    page,
    pageSize,
    total: resumen.filtrados,
    totalPages: Math.max(1, Math.ceil(resumen.filtrados / pageSize)),
  };
}

// ── Plantilla de WhatsApp ───────────────────────────────────────────────────

const plantillaCache = new Map(); // clienteId -> { hasta, valor }

async function estadoPlantilla(clienteId, cfg, { fresco = false } = {}) {
  if (!cfg.wabaId) return { disponible: false, motivo: 'Este Cliente no tiene cargada su cuenta de WhatsApp Business (WABA).' };
  if (!meta.envioConfigurado()) return { disponible: false, motivo: 'Falta conectar el WhatsApp del negocio (Integraciones).' };
  const clave = `${cfg.plantilla}|${cfg.idioma}`;
  const c = plantillaCache.get(clienteId);
  if (!fresco && c && c.clave === clave && c.hasta > Date.now()) return c.valor;
  let valor;
  try {
    const t = await meta.estadoPlantilla(cfg.wabaId, cfg.plantilla, cfg.idioma);
    valor = { disponible: true, nombre: cfg.plantilla, existe: Boolean(t), ...(t || {}) };
  } catch (err) {
    valor = { disponible: false, motivo: `No se pudo consultar a Meta: ${err.message}` };
  }
  plantillaCache.set(clienteId, { clave, hasta: Date.now() + 60 * 1000, valor });
  return valor;
}

async function crearPlantilla(clienteId, cfg) {
  if (!cfg.wabaId) throw new Error('Este Cliente no tiene cargada su cuenta de WhatsApp Business (WABA).');
  const r = await meta.crearPlantilla(cfg.wabaId, {
    nombre: cfg.plantilla,
    idioma: cfg.idioma,
    categoria: PLANTILLA.categoria,
    cuerpo: PLANTILLA.cuerpo,
    ejemplos: ['María', nombreTienda(cfg), `https://${cfg.shopDomain || 'mitienda.myshopify.com'}/checkouts/cn/ejemplo/recover`],
  });
  plantillaCache.delete(clienteId);
  return r;
}

module.exports = {
  PLANTILLA,
  textoPlantilla,
  normalizarWhatsapp,
  primerNombre,
  esNumeroDelNegocio,
  revisar,
  sincronizando,
  refrescarSiHaceFalta,
  iniciarRevisionPeriodica,
  enviarCarrito,
  leerConfig,
  configPublica,
  guardarConfig,
  listar,
  estadoPlantilla,
  crearPlantilla,
  HORAS_MAX,
};
