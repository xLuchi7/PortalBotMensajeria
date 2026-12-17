const { ejecutar, ejecutarBot, sql } = require('./db');
const { conNombres } = require('./chatService');
const shopify = require('./shopifyClient');
const linksCompra = require('./linkCompraService');
const carritos = require('./carritoService');
const pedidosShopify = require('./pedidoShopifyService');
const seguimientos = require('./seguimientoService');
const tiendas = require('./tiendaService');
const dolares = require('./dolaresService');
const { rangoDe, previoDe, sumarDias, hoyArgentina } = require('./rangoFechas');

// Reporte de Ventas (/ventas): un tablero de todo lo que vende el negocio en un
// rango Desde/Hasta, armado con los resúmenes de cada fuente (Ventas del Bot,
// Carritos, Pedidos Shopify, Tiendanube, Mercado Libre, Envíos) + series por día
// (usp_Portal_VentasSerie) para los gráficos y la comparación con el período
// anterior de la misma duración. TODO en dólares: cada día con su cotización
// (dolaresService). Cada sección viene solo si el Cliente tiene esa fuente
// conectada; si una falla, las otras salen igual. El detalle (las filas) lo pide
// el front a los listados de cada pantalla con ?usd=1.

// La que se cae trae { error } y el resto del reporte sigue.
async function seccion(fn) {
  try {
    return await fn();
  } catch (err) {
    console.warn('[ventas] Sección del reporte falló:', err.message);
    return { error: 'No se pudo cargar esta parte del reporte' };
  }
}

const num = v => Number(v || 0);
const redondear = n => Math.round(n * 100) / 100;
const sumar = serie => redondear(serie.reduce((a, p) => a + p.valor, 0));

// Todos los días del rango, de a uno (para que los gráficos no salteen días sin ventas).
function diasDe({ desde, hasta }) {
  const out = [];
  for (let d = desde; d <= hasta; d = sumarDias(d, 1)) out.push(d);
  return out;
}

// ── Series por día ──────────────────────────────────────────────────────────

const faltaProcedure = err => /Could not find stored procedure/i.test(err?.message || '');
let avisoSerie = false;

// { bot, carritos, shopify, tiendas } con las filas por día de `desde` a `rango.hasta`, o null sin el SQL.
async function leerSeries(clienteId, rango, desde) {
  try {
    const r = await ejecutar('dbo.usp_Portal_VentasSerie', {
      clienteId: [sql.Int, clienteId],
      desde: [sql.Date, desde],
      hasta: [sql.Date, rango.hasta],
    });
    const [bot = [], carr = [], shop = [], tnd = []] = r.recordsets;
    return { bot, carritos: carr, shopify: shop, tiendas: tnd };
  } catch (err) {
    if (!faltaProcedure(err)) throw err;
    if (!avisoSerie) { avisoSerie = true; console.warn('[ventas] Falta correr el SQL del 2026-12-04 (usp_Portal_VentasSerie): el reporte sale sin gráficos ni comparación.'); }
    return null;
  }
}

// Una serie del rango (con ceros), el total del período anterior y su serie día por
// día (`anterior[i]` es el día i del período anterior: la línea fantasma del gráfico),
// a partir de filas { dia, ... }.
function serieDe(filas, rango, previo, valor) {
  const porDia = new Map();
  for (const f of filas) {
    if (f.dia < previo.desde || f.dia > rango.hasta) continue;
    const v = valor(f);
    if (v == null) continue;
    porDia.set(f.dia, (porDia.get(f.dia) || 0) + v);
  }
  const anterior = diasDe(previo).map(dia => redondear(porDia.get(dia) || 0));
  return {
    serie: diasDe(rango).map(dia => ({ dia, valor: redondear(porDia.get(dia) || 0) })),
    previo: redondear(anterior.reduce((a, v) => a + v, 0)),
    anterior,
  };
}

// Cuántos dólares vale 1 unidad local en el período: el promedio pesado por lo que
// se vendió cada día (con la serie), o la cotización del último día. Sirve para
// pasar los totales que vienen sumados (resúmenes de los listados).
function factorPeriodo(conv, rango, filas, valor, moneda) {
  let local = 0;
  let usd = 0;
  for (const f of filas || []) {
    if (f.dia < rango.desde || f.dia > rango.hasta) continue;
    const v = num(valor(f));
    const k = conv.porDolar(moneda ?? f.moneda, f.dia);
    if (!v || !k) continue;
    local += v;
    usd += v / k;
  }
  if (local > 0) return usd / local;
  const k = conv.porDolar(moneda, rango.hasta);
  return k ? 1 / k : null;
}
const enUsd = (valor, factor) => (valor == null || factor == null ? null : redondear(num(valor) * factor));

// ── Secciones ───────────────────────────────────────────────────────────────

// Las ventas del bot ya vienen en dólares de linkCompraService (como Ventas del Bot y el Dashboard).
async function bot(clienteId, rango, previo, series) {
  const [l, cfg] = await Promise.all([linksCompra.listar(clienteId, { page: 1, pageSize: 1, ...rango }), linksCompra.leerConfig(clienteId)]);
  let serie = null;
  if (series) {
    const rows = series.bot.map(f => ({ fecha: `${f.dia.slice(8, 10)}/${f.dia.slice(5, 7)}/${f.dia.slice(0, 4)}`, total: num(f.montoPagado) }));
    await linksCompra.enDolares(clienteId, null, rows);
    const filas = series.bot.map((f, i) => ({ ...f, montoPagado: rows[i].total }));
    const plata = serieDe(filas, rango, previo, f => num(f.montoPagado));
    const ventas = serieDe(series.bot, rango, previo, f => num(f.pagados));
    serie = { ...plata, ventas: ventas.serie, ventasPrevio: ventas.previo };
  }
  return { activo: cfg ? cfg.activo : null, moneda: l.moneda, resumen: l.resumen, serie };
}

async function carritosAbandonados(clienteId, rango, previo, series, conv) {
  const cfg = await carritos.leerConfig(clienteId);
  if (!cfg?.conectado) return null;
  carritos.refrescarSiHaceFalta(clienteId, cfg);
  const l = await carritos.listar(clienteId, { page: 1, pageSize: 1, ...rango });
  const factor = factorPeriodo(conv, rango, series?.carritos, f => f.montoRecuperado, conv.base);
  const resumen = { ...l.resumen };
  for (const k of Object.keys(resumen)) if (/^monto/i.test(k)) resumen[k] = enUsd(resumen[k], factor) ?? 0;
  let serie = null;
  if (series) {
    const plata = serieDe(series.carritos, rango, previo, f => conv.usd(num(f.montoRecuperado), conv.base, f.dia));
    const recuperados = serieDe(series.carritos, rango, previo, f => num(f.recuperados));
    serie = { ...plata, recuperadosPrevio: recuperados.previo };
  }
  return { activo: cfg.activo, sincronizando: carritos.sincronizando(clienteId), resumen, serie };
}

async function tiendaShopify(clienteId, rango, previo, series, conexion, conv) {
  const l = await pedidosShopify.listar(clienteId, { page: 1, pageSize: 1, ...rango });
  const factor = factorPeriodo(conv, rango, series?.shopify, f => f.facturado, conv.base);
  const resumen = { ...l.resumen, facturado: enUsd(l.resumen.facturado, factor) ?? 0, facturadoBot: enUsd(l.resumen.facturadoBot, factor) ?? 0 };
  let serie = null;
  if (series) {
    const plata = serieDe(series.shopify, rango, previo, f => conv.usd(num(f.facturado), conv.base, f.dia));
    const pedidos = serieDe(series.shopify, rango, previo, f => num(f.pedidos));
    serie = { ...plata, pedidos: pedidos.serie, pedidosPrevio: pedidos.previo };
  }
  return { shopDomain: conexion.shopDomain, resumen, sync: l.sync, serie };
}

async function envios(clienteId) {
  const cfg = await seguimientos.leerConfig(clienteId);
  if (!cfg?.conectado) return null;
  const l = await seguimientos.listar(clienteId, { page: 1 });
  // Los últimos envíos, para el tablero (lo justo: quién, qué pedido y por dónde va).
  const ultimos = l.rows.filter(s => s.estado !== 'cancelado').slice(0, 4).map(s => ({
    id: s.id, nombre: s.nombre, userId: s.userId, orderName: s.orderName, estado: s.estado,
    empresa: s.empresa, ultimoEvento: s.ultimoEvento, ultimoEventoEn: s.ultimoEventoEn || s.fechaPago, localidad: s.localidad,
  }));
  return { activo: cfg.activo, resumen: l.resumen, ultimos };
}

// Tiendanube o Mercado Libre: ventas del rango (sin canceladas), en dólares.
async function otraTienda(clienteId, plataforma, rango, previo, series, conexion, conv) {
  const [l, preguntas] = await Promise.all([
    tiendas.listarPedidos(clienteId, { plataforma, pagina: 1, porPagina: 1, ...rango }),
    plataforma === 'mercadolibre' ? tiendas.listarPreguntas(clienteId, { pendientes: true, pagina: 1, porPagina: 1 }).catch(() => null) : null,
  ]);
  const propias = l.resumen.filter(r => !r.plataforma || r.plataforma === plataforma);
  const filas = series ? series.tiendas.filter(f => f.plataforma === plataforma) : null;
  let monto = 0;
  for (const r of propias) {
    const moneda = (r.moneda || 'ARS').toUpperCase();
    const factor = factorPeriodo(conv, rango, filas?.filter(f => (f.moneda || 'ARS').toUpperCase() === moneda), f => f.monto, moneda);
    monto += enUsd(r.monto, factor) ?? 0;
  }
  let serie = null;
  if (filas) {
    const plata = serieDe(filas, rango, previo, f => conv.usd(num(f.monto), f.moneda || 'ARS', f.dia));
    const ventas = serieDe(filas, rango, previo, f => num(f.pedidos));
    serie = { ...plata, ventas: ventas.serie, ventasPrevio: ventas.previo };
  }
  return {
    nombre: tiendas.NOMBRES[plataforma],
    cuenta: conexion.nombre || null,
    url: conexion.url || null,
    estado: conexion.estado,
    aviso: conexion.estado === 'error' ? conexion.ultimoError || 'La conexión tiene un problema' : null,
    ventas: propias.reduce((a, r) => a + num(r.pedidos), 0),
    monto: redondear(monto),
    serie,
    preguntasSinResponder: preguntas ? preguntas.pendientes : null,
  };
}

// ── Totales del tablero ─────────────────────────────────────────────────────

// Lo que facturó el negocio entre todas las tiendas (Shopify ya incluye lo del bot
// y lo de los carritos recuperados), de dónde vino cada dólar y la serie por día y
// por canal. Las ventas del bot son pedidos de Shopify: en el reparto se separan.
function totales(sec, rango) {
  const ok = x => (x && !x.error ? x : null);
  const sh = ok(sec.shopify);
  const tn = ok(sec.tiendanube);
  const ml = ok(sec.mercadolibre);
  if (!sh && !tn && !ml) return null;

  const r = sh?.resumen;
  const bot = r ? Math.min(num(r.facturadoBot), num(r.facturado)) : 0;
  const origen = [
    sh && { clave: 'bot', nombre: 'Tu asistente (bot)', monto: redondear(bot), pedidos: num(r.delBot) },
    sh && { clave: 'shopify', nombre: 'Shopify', monto: redondear(num(r.facturado) - bot), pedidos: Math.max(0, num(r.pedidos) - num(r.cancelados) - num(r.delBot)) },
    tn && { clave: 'tiendanube', nombre: 'Tiendanube', monto: tn.monto, pedidos: tn.ventas },
    ml && { clave: 'mercadolibre', nombre: 'Mercado Libre', monto: ml.monto, pedidos: ml.ventas },
  ].filter(Boolean);

  const facturado = redondear(origen.reduce((a, o) => a + o.monto, 0));
  const pedidos = origen.reduce((a, o) => a + o.pedidos, 0);

  // Serie por canal (en USD): Shopify entero (con lo del bot adentro), Tiendanube y ML.
  const conSerie = [sh, tn, ml].filter(Boolean).every(x => x.serie);
  let serie = null;
  let comparar = null;
  if (conSerie) {
    serie = diasDe(rango).map((dia, i) => ({
      dia,
      shopify: sh ? sh.serie.serie[i].valor : 0,
      tiendanube: tn ? tn.serie.serie[i].valor : 0,
      mercadolibre: ml ? ml.serie.serie[i].valor : 0,
      bot: ok(sec.bot)?.serie ? sec.bot.serie.serie[i].valor : null,
      pedidos: (sh ? sh.serie.pedidos[i].valor : 0) + (tn ? tn.serie.ventas[i].valor : 0) + (ml ? ml.serie.ventas[i].valor : 0),
      // El mismo día del período anterior (la línea fantasma del gráfico).
      anterior: redondear((sh ? sh.serie.anterior[i] : 0) + (tn ? tn.serie.anterior[i] : 0) + (ml ? ml.serie.anterior[i] : 0)),
    }));
    // La variación se calcula serie contra serie (misma cuenta en los dos períodos).
    const fac = redondear(serie.reduce((a, d) => a + d.shopify + d.tiendanube + d.mercadolibre, 0));
    const ped = (sh ? sumar(sh.serie.pedidos) : 0) + (tn ? sumar(tn.serie.ventas) : 0) + (ml ? sumar(ml.serie.ventas) : 0);
    const facPrevio = redondear((sh ? sh.serie.previo : 0) + (tn ? tn.serie.previo : 0) + (ml ? ml.serie.previo : 0));
    const pedPrevio = (sh ? num(sh.serie.pedidosPrevio) : 0) + (tn ? tn.serie.ventasPrevio : 0) + (ml ? ml.serie.ventasPrevio : 0);
    comparar = {
      actual: { facturado: fac, pedidos: ped, ticket: ped ? redondear(fac / ped) : null },
      previo: { facturado: facPrevio, pedidos: pedPrevio, ticket: pedPrevio ? redondear(facPrevio / pedPrevio) : null },
    };
  }

  return {
    facturado,
    pedidos,
    ticket: pedidos ? redondear(facturado / pedidos) : 0,
    origen,
    serie,
    comparar,
  };
}

// ── Lo que suma el tablero (usp_Portal_VentasExtras) ────────────────────────

// Horario comercial: de lunes a viernes, de 9 a 19 h. Lo demás (noches y fines de
// semana) es lo que el bot vendió "mientras dormías".
const fueraDeHorario = (dow, hora) => dow >= 5 || hora < 9 || hora >= 19;
let avisoExtras = false;

// Productos, horarios, el bot de punta a punta, sus clientes y lo que falta cobrar,
// todo en dólares. null si todavía no se corrió el SQL (el front no muestra esas partes).
async function extras(clienteId, rango, series, conv) {
  let r;
  try {
    r = await ejecutar('dbo.usp_Portal_VentasExtras', {
      clienteId: [sql.Int, clienteId],
      desde: [sql.Date, rango.desde],
      hasta: [sql.Date, rango.hasta],
    });
  } catch (err) {
    if (!faltaProcedure(err)) throw err;
    if (!avisoExtras) { avisoExtras = true; console.warn('[ventas] Falta correr el SQL del 2026-12-04 (usp_Portal_VentasExtras): el reporte sale sin productos, horarios ni clientes.'); }
    return null;
  }
  const [prods = [], horas = [], horasBot = [], [embTienda = {}] = [], clis = [], [cobrar = {}] = [], pagos = []] = r.recordsets;
  // Chats del período y minutos del primer mensaje al pago: base del bot (con los pagos de RyuHub).
  const fechaJson = d => (d ? new Date(d).toISOString().slice(0, 23) : null);
  const [chat] = await Promise.all([
    ejecutarBot('dbo.usp_Portal_VentasChat', {
      clienteId: [sql.Int, clienteId],
      desde: [sql.Date, rango.desde],
      hasta: [sql.Date, rango.hasta],
      pagos: [sql.NVarChar(sql.MAX), JSON.stringify(pagos.map(p => ({ userId: p.userId, fecha: fechaJson(p.fecha), pago: fechaJson(p.pago) })))],
    }).then(x => x.recordset[0] || {}),
    conNombres(clienteId, clis, 'nombre'),
  ]);
  const emb = { ...embTienda, chats: chat.chats, chatsPrevio: chat.chatsPrevio, minutosChatPago: chat.minutosChatPago };

  // Dólares por unidad de cada plataforma y moneda en el período (pesado por lo que se vendió cada día).
  const factores = new Map();
  const factor = (plataforma, moneda) => {
    const m = String(moneda || (plataforma === 'shopify' ? conv.base : 'ARS')).toUpperCase();
    const k = `${plataforma}|${m}`;
    if (!factores.has(k)) {
      const shop = plataforma === 'shopify';
      const filas = shop ? series?.shopify : series?.tiendas?.filter(f => f.plataforma === plataforma && String(f.moneda || 'ARS').toUpperCase() === m);
      factores.set(k, factorPeriodo(conv, rango, filas, shop ? f => f.facturado : f => f.monto, m));
    }
    return factores.get(k);
  };

  // Productos: el mismo nombre en varias tiendas se junta, con lo de cada canal aparte.
  const porNombre = new Map();
  for (const p of prods) {
    const f = factor(p.plataforma, p.moneda);
    if (f == null) continue;
    const nombre = String(p.nombre).trim();
    const clave = nombre.toLowerCase();
    const x = porNombre.get(clave) || { nombre, unidades: 0, pedidos: 0, monto: 0, unidadesBot: 0, montoBot: 0, canales: {} };
    const monto = num(p.monto) * f;
    x.unidades += num(p.unidades);
    x.pedidos += num(p.pedidos);
    x.monto += monto;
    x.unidadesBot += num(p.unidadesBot);
    x.montoBot += num(p.montoBot) * f;
    x.canales[p.plataforma] = (x.canales[p.plataforma] || 0) + monto;
    porNombre.set(clave, x);
  }
  const productos = [...porNombre.values()]
    .map(x => ({ ...x, monto: redondear(x.monto), montoBot: redondear(x.montoBot), canales: Object.fromEntries(Object.entries(x.canales).map(([k, v]) => [k, redondear(v)])) }))
    .sort((a, b) => b.monto - a.monto || b.unidades - a.unidades)
    .slice(0, 200);

  // Horarios: pedidos de todas las tiendas y ventas del bot por día (0 = lunes) y hora.
  const matriz = () => Array.from({ length: 7 }, () => Array(24).fill(0));
  const pedidos = matriz();
  const bot = matriz();
  for (const h of horas) if (pedidos[h.dow]?.[h.hora] != null) pedidos[h.dow][h.hora] += num(h.pedidos);
  const delBot = { ventas: 0, monto: 0, fuera: { ventas: 0, monto: 0 } };
  for (const h of horasBot) {
    if (bot[h.dow]?.[h.hora] == null) continue;
    const ventas = num(h.ventas);
    const monto = num(h.monto) * (factor('shopify', h.moneda) ?? 0);
    bot[h.dow][h.hora] += ventas;
    delBot.ventas += ventas;
    delBot.monto += monto;
    if (fueraDeHorario(h.dow, h.hora)) { delBot.fuera.ventas += ventas; delBot.fuera.monto += monto; }
  }
  delBot.monto = redondear(delBot.monto);
  delBot.fuera.monto = redondear(delBot.fuera.monto);

  const minutos = v => (v == null ? null : Math.round(Number(v)));
  const fShop = factor('shopify', conv.base);
  return {
    productos,
    horarios: { pedidos, bot, delBot },
    embudo: {
      chats: num(emb.chats), chatsPrevio: num(emb.chatsPrevio), conCarrito: num(emb.conCarrito), compraron: num(emb.compraron),
      pagaron: num(emb.pagaron), pagaronPrevio: num(emb.pagaronPrevio), volvieron: num(emb.volvieron),
      minutosLinkPago: minutos(emb.minutosLinkPago), minutosChatPago: minutos(emb.minutosChatPago),
    },
    clientes: clis.map(c => ({
      userId: c.userId, nombre: c.nombre || null, compras: num(c.compras), monto: enUsd(c.monto, factor('shopify', c.moneda)) ?? 0,
      ultima: c.ultima, comprasAntes: num(c.comprasAntes),
    })),
    porCobrar: {
      pedidosPendientes: num(cobrar.pedidosPendientes), montoPedidosPendientes: enUsd(cobrar.montoPedidosPendientes, fShop) ?? 0,
      carritosSinRecuperar: num(cobrar.carritosSinRecuperar), montoCarritosSinRecuperar: enUsd(cobrar.montoCarritosSinRecuperar, fShop) ?? 0,
    },
  };
}

const inicioMes = dia => `${dia.slice(0, 7)}-01`;
const mesAnterior = dia => {
  const d = new Date(`${inicioMes(dia)}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 10);
};

// "A este ritmo cerrás el mes en…" (solo con el período hasta hoy): lo facturado
// del 1 a hoy por el ritmo diario, y el mes anterior entero para comparar.
function proyeccion(series, conv, hoy, conectadas) {
  if (!series) return null;
  const ini = inicioMes(hoy);
  const iniAnt = mesAnterior(hoy);
  let mes = 0;
  let anterior = 0;
  const sumar = (dia, usd) => {
    if (usd == null) return;
    if (dia >= ini && dia <= hoy) mes += usd;
    else if (dia >= iniAnt && dia < ini) anterior += usd;
  };
  if (conectadas.shopify) for (const f of series.shopify) sumar(f.dia, conv.usd(num(f.facturado), conv.base, f.dia));
  for (const f of series.tiendas) if (conectadas[f.plataforma]) sumar(f.dia, conv.usd(num(f.monto), f.moneda || 'ARS', f.dia));
  const dias = Number(hoy.slice(8, 10));
  const diasMes = new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)), 0)).getUTCDate();
  return { mes: hoy.slice(0, 7), dias, diasMes, llevas: redondear(mes), proyectado: redondear((mes / dias) * diasMes), mesAnterior: redondear(anterior) };
}

async function reporte(clienteId, { desde, hasta } = {}) {
  const hoy = hoyArgentina();
  const rango = rangoDe(desde, hasta) || { desde: sumarDias(hoy, -29), hasta: hoy };
  const previo = previoDe(rango);
  // Con el período hasta hoy, las series arrancan a más tardar el 1 del mes anterior (para la proyección).
  const alDia = rango.hasta === hoy;
  const desdeSeries = alDia && mesAnterior(hoy) < previo.desde ? mesAnterior(hoy) : previo.desde;
  const [conexion, conexiones] = await Promise.all([
    shopify.obtenerConexionActiva(clienteId),
    tiendas.listar(clienteId).catch(() => []),
  ]);
  const otra = p => {
    const c = tiendas.publica(conexiones.find(x => x.plataforma === p) ?? null);
    return c && c.estado !== 'desinstalada' ? c : null;
  };
  const tn = otra('tiendanube');
  const ml = otra('mercadolibre');

  const series = conexion || tn || ml ? await leerSeries(clienteId, rango, desdeSeries).catch((err) => {
    console.warn('[ventas] Series por día:', err.message);
    return null;
  }) : null;

  // Monedas que pueden aparecer: la de la tienda, las de las series y ARS (Tiendanube/ML sin moneda).
  const monedas = ['ARS', ...(series?.tiendas || []).map(f => f.moneda)];
  const conv = await dolares.conversor(clienteId, { desde: desdeSeries, hasta: rango.hasta, monedas });

  const [b, ca, sh, en, tnd, mel, ex] = await Promise.all([
    conexion ? seccion(() => bot(clienteId, rango, previo, series)) : null,
    conexion ? seccion(() => carritosAbandonados(clienteId, rango, previo, series, conv)) : null,
    conexion ? seccion(() => tiendaShopify(clienteId, rango, previo, series, conexion, conv)) : null,
    conexion ? seccion(() => envios(clienteId)) : null,
    tn ? seccion(() => otraTienda(clienteId, 'tiendanube', rango, previo, series, tn, conv)) : null,
    ml ? seccion(() => otraTienda(clienteId, 'mercadolibre', rango, previo, series, ml, conv)) : null,
    conexion || tn || ml ? seccion(() => extras(clienteId, rango, series, conv)) : null,
  ]);
  const secciones = { bot: b, carritos: ca, shopify: sh, tiendanube: tnd, mercadolibre: mel, envios: en };
  const t = totales(secciones, rango);
  if (t && alDia) t.proyeccion = proyeccion(series, conv, hoy, { shopify: Boolean(conexion), tiendanube: Boolean(tn), mercadolibre: Boolean(ml) });

  return {
    rango,
    previo,
    moneda: 'USD',
    // Monedas sin cotización: esos montos quedan afuera (no se mezclan con dólares).
    sinCotizacion: [...conv.faltan],
    conSeries: Boolean(series),
    totales: t,
    secciones,
    // Productos, horarios, el embudo y los clientes del bot, y lo que falta cobrar (null sin el SQL; { error } si falló).
    extras: ex,
  };
}

module.exports = { reporte, leerSeries };
