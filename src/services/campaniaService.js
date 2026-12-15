const { ejecutar, ejecutarBot, sql } = require('./db');
const meta = require('./metaService');
const whatsapp = require('./whatsappService');
const bot = require('./botService');
const eventos = require('./eventosService');
const { conLease, enParalelo } = require('./tareaService');

// Campañas de WhatsApp: un mensaje con plantilla aprobada a muchos contactos a la
// vez (todos, los que escribieron hace poco, los que compraron o una lista pegada),
// ya o programado. Nunca a quien pidió la baja (escribió BAJA: lo maneja el bot).
// La tarea de envío corre cada minuto (una instancia, con lease), manda de a
// lotes por el bot (/portal/plantilla) y respeta el límite diario de Meta del
// número. Las métricas (entregado, leído, respondió) las actualiza el bot con los
// avisos de estado de WhatsApp. Ver docs/FUNCIONES.md › Campañas.

const MAX_DESTINATARIOS = 10000;
const LOTE = 150;               // por campaña y por vuelta (1 min)
const PARALELO = 5;             // envíos simultáneos al bot
const MARGEN_LIMITE = 0.9;      // se deja un 10% del límite diario para lo demás (carritos, avisos)
const MAX_DIAS_PROGRAMAR = 60;
const AUDIENCIAS = ['todos', 'recientes', 'compradores', 'numeros'];

class ErrorCampania extends Error {}

let sinTablas = false;
const faltaSql = err => /Could not find stored procedure|Invalid object name/i.test(err.message);

// ── Plantillas que sirven para campañas ──
// Se manda solo con variables del cuerpo: nada de encabezados con foto/video/documento
// o con variables, ni botones con partes variables (link dinámico, código de cupón).
function variablesDe(texto) {
  const nums = [...String(texto || '').matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map(m => Number(m[1]));
  return nums.length ? Math.max(...nums) : 0;
}

function motivoNoApta(p) {
  if (p.estado !== 'APPROVED') return 'Todavía no está aprobada por Meta';
  if (p.categoria === 'AUTHENTICATION') return 'Es de códigos de verificación';
  if (p.formatoEncabezado && p.formatoEncabezado !== 'TEXT') return 'Tiene foto, video o documento en el encabezado';
  if (p.encabezado && /\{\{/.test(p.encabezado)) return 'Tiene una variable en el encabezado';
  if ((p.botones || []).some(b => (b.tipo === 'URL' && /\{\{/.test(b.url || '')) || b.tipo === 'COPY_CODE' || b.tipo === 'OTP')) return 'Tiene un botón con una parte variable';
  return null;
}

async function plantillasAptas(clienteId) {
  const c = await whatsapp.leer(clienteId);
  if (!c?.wabaId) return { conectado: false, plantillas: [] };
  const todas = await meta.listarPlantillas(c.wabaId);
  return {
    conectado: true,
    plantillas: todas.map(p => ({ ...p, variables: variablesDe(p.cuerpo), noApta: motivoNoApta(p) })),
  };
}

// ── Validación ──
function numerosDe(texto) {
  const lista = String(texto || '').split(/[\n,;]+/).map(s => s.replace(/\D/g, '')).filter(Boolean);
  const validos = [...new Set(lista.filter(n => n.length >= 8 && n.length <= 15))];
  return { validos, invalidos: lista.length - lista.filter(n => n.length >= 8 && n.length <= 15).length };
}

// "2026-12-05T10:30" (hora Argentina) → Date con esa hora en los campos UTC (así se guarda).
function fechaArgentina(valor) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(valor || ''));
  if (!m) return null;
  const d = new Date(`${valor}:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}
const ahoraArgentina = () => new Date(Date.now() - 3 * 3600 * 1000);

// body: { nombre, plantilla, idioma, variables: [{ tipo, valor }], audiencia: { tipo, dias, numeros }, cuando: 'ahora' | 'AAAA-MM-DDTHH:mm' }
function validar(body, plantillas) {
  const nombre = String(body?.nombre || '').trim();
  if (!nombre || nombre.length > 100) return { error: 'Poné Un Nombre De Hasta 100 Caracteres' };
  const p = plantillas.find(x => x.nombre === body?.plantilla && x.idioma === body?.idioma);
  if (!p) return { error: 'Elegí Una Plantilla' };
  if (p.noApta) return { error: `Esa Plantilla No Sirve Para Campañas: ${p.noApta}` };

  const crudas = Array.isArray(body.variables) ? body.variables : [];
  const variables = [];
  for (let i = 0; i < p.variables; i++) {
    const v = crudas[i] || {};
    if (v.tipo === 'nombre') {
      const respaldo = String(v.valor || '').trim().slice(0, 60);
      variables.push({ tipo: 'nombre', valor: respaldo || 'cliente' });
    } else {
      const valor = String(v.valor || '').trim();
      if (!valor) return { error: `Completá La Variable {{${i + 1}}}` };
      if (valor.length > 200) return { error: `La Variable {{${i + 1}}} Puede Tener Hasta 200 Caracteres` };
      variables.push({ tipo: 'texto', valor });
    }
  }

  const a = body.audiencia || {};
  if (!AUDIENCIAS.includes(a.tipo)) return { error: 'Elegí A Quién Le Llega' };
  const audiencia = { tipo: a.tipo };
  if (a.tipo === 'recientes') {
    const dias = parseInt(a.dias, 10);
    if (!(dias >= 1 && dias <= 365)) return { error: 'Los Días Tienen Que Ser Entre 1 Y 365' };
    audiencia.dias = dias;
  }
  let numeros = null;
  if (a.tipo === 'numeros') {
    numeros = numerosDe(a.numeros).validos;
    if (!numeros.length) return { error: 'Pegá Al Menos Un Número Válido (Con Código De País, Ej. 5491122334455)' };
    if (numeros.length > MAX_DESTINATARIOS) return { error: `Como Máximo ${MAX_DESTINATARIOS} Números Por Campaña` };
  }

  let programadaPara;
  if (body.cuando === 'ahora' || !body.cuando) programadaPara = ahoraArgentina();
  else {
    programadaPara = fechaArgentina(body.cuando);
    if (!programadaPara) return { error: 'Revisá La Fecha Y Hora' };
    const ahora = ahoraArgentina().getTime();
    if (programadaPara.getTime() < ahora - 60 * 1000) return { error: 'La Fecha Ya Pasó' };
    if (programadaPara.getTime() > ahora + MAX_DIAS_PROGRAMAR * 86400000) return { error: `Se Puede Programar Hasta ${MAX_DIAS_PROGRAMAR} Días Para Adelante` };
  }
  return { datos: { nombre, plantilla: p.nombre, idioma: p.idioma, cuerpo: p.cuerpo, variables, audiencia, numeros, programadaPara } };
}

// ── Audiencia ──
async function audiencia(clienteId, { tipo, dias = 30 }, numeros = null, soloContar = false) {
  const r = await ejecutarBot('dbo.usp_Portal_CampaniaAudiencia', {
    clienteId: [sql.Int, clienteId],
    tipo: [sql.NVarChar(20), tipo],
    dias: [sql.Int, dias || 30],
    numeros: [sql.NVarChar(sql.MAX), numeros ? JSON.stringify(numeros) : null],
    soloContar: [sql.Bit, soloContar],
  });
  if (soloContar) return r.recordset[0] ?? { destinatarios: 0, bajas: 0 };
  return { destinatarios: r.recordsets[0], bajas: r.recordsets[1]?.[0]?.bajas ?? 0 };
}

async function enviados24h(clienteId) {
  const r = await ejecutarBot('dbo.usp_Portal_CampaniaEnviados24h', { clienteId: [sql.Int, clienteId] });
  return r.recordset[0]?.enviados ?? 0;
}

async function limiteDe(clienteId) {
  const c = await whatsapp.leer(clienteId);
  if (!c?.wabaId || !c?.phoneNumberId) return { valor: 250, tier: null };
  return meta.limiteDiario(c.wabaId, c.phoneNumberId);
}

// Antes de confirmar: a cuántos les llega y cuánto tarda con el límite de Meta.
async function previa(clienteId, body) {
  const a = body?.audiencia || {};
  if (!AUDIENCIAS.includes(a.tipo)) throw new ErrorCampania('Elegí A Quién Le Llega');
  const numeros = a.tipo === 'numeros' ? numerosDe(a.numeros) : null;
  const dias = parseInt(a.dias, 10) || 30;
  const [cuenta, limite, usados] = await Promise.all([
    numeros && !numeros.validos.length ? { destinatarios: 0, bajas: 0 } : audiencia(clienteId, { tipo: a.tipo, dias }, numeros?.validos, true),
    limiteDe(clienteId),
    enviados24h(clienteId),
  ]);
  const porDia = Number.isFinite(limite.valor) ? Math.floor(limite.valor * MARGEN_LIMITE) : Infinity;
  const hoy = Math.max(0, porDia - usados);
  const restantes = Math.max(0, cuenta.destinatarios - hoy);
  return {
    destinatarios: cuenta.destinatarios,
    bajas: cuenta.bajas,
    invalidos: numeros?.invalidos ?? 0,
    limiteDiario: Number.isFinite(limite.valor) ? limite.valor : null,
    usados24h: usados,
    dias: !Number.isFinite(porDia) || !restantes ? 1 : 1 + Math.ceil(restantes / Math.max(1, porDia)),
  };
}

// ── ABM ──
async function crear(clienteId, datos, usuario) {
  const { destinatarios } = await audiencia(clienteId, datos.audiencia, datos.numeros);
  if (!destinatarios.length) throw new ErrorCampania('No Hay Nadie A Quien Mandarle Con Ese Filtro');
  if (destinatarios.length > MAX_DESTINATARIOS) throw new ErrorCampania(`Como Máximo ${MAX_DESTINATARIOS} Contactos Por Campaña: Achicá El Filtro`);
  const r = await ejecutarBot('dbo.usp_Portal_CampaniaCrear', {
    clienteId: [sql.Int, clienteId],
    nombre: [sql.NVarChar(100), datos.nombre],
    plantilla: [sql.NVarChar(512), datos.plantilla],
    idioma: [sql.NVarChar(20), datos.idioma],
    cuerpo: [sql.NVarChar(2000), (datos.cuerpo || '').slice(0, 2000)],
    variables: [sql.NVarChar(sql.MAX), JSON.stringify(datos.variables)],
    audiencia: [sql.NVarChar(sql.MAX), JSON.stringify(datos.audiencia)],
    programadaPara: [sql.DateTime2, datos.programadaPara],
    creadoPor: [sql.NVarChar(255), usuario || null],
    destinatarios: [sql.NVarChar(sql.MAX), JSON.stringify(destinatarios.map(d => ({ userId: d.userId, nombre: d.nombre || null })))],
  });
  eventos.emitir(clienteId, 'campania');
  // Si es para ya, no se espera a la próxima vuelta de la tarea.
  if (datos.programadaPara.getTime() <= ahoraArgentina().getTime()) setImmediate(() => { vuelta().catch(() => {}); });
  return r.recordset[0];
}

function parsear(f) {
  if (!f) return null;
  const json = (v, def) => { try { return v ? JSON.parse(v) : def; } catch { return def; } };
  return { ...f, variables: json(f.variables, []), audiencia: json(f.audiencia, {}) };
}

async function listar(clienteId) {
  if (sinTablas) return { campanias: [], bajas: 0, sinTablas: true };
  try {
    const r = await ejecutarBot('dbo.usp_Portal_CampaniasListar', { clienteId: [sql.Int, clienteId] });
    return { campanias: r.recordsets[0].map(parsear), bajas: r.recordsets[1]?.[0]?.bajas ?? 0 };
  } catch (err) {
    if (faltaSql(err)) { sinTablas = true; console.warn('[campanias] Falta correr el SQL de Campañas.'); return { campanias: [], bajas: 0, sinTablas: true }; }
    throw err;
  }
}

async function obtener(clienteId, id) {
  const r = await ejecutarBot('dbo.usp_Portal_CampaniaObtener', { clienteId: [sql.Int, clienteId], id: [sql.Int, id] });
  return parsear(r.recordset[0]);
}

async function accion(clienteId, id, nombre, error = null) {
  const r = await ejecutarBot('dbo.usp_Portal_CampaniaAccion', {
    clienteId: [sql.Int, clienteId],
    id: [sql.Int, id],
    accion: [sql.NVarChar(20), nombre],
    error: [sql.NVarChar(500), error ? String(error).slice(0, 500) : null],
  });
  eventos.emitir(clienteId, 'campania');
  return r.recordset[0]?.estado ?? null;
}

async function envios(clienteId, campaniaId, { estado = null, pagina = 1, porPagina = 50 } = {}) {
  const r = await ejecutarBot('dbo.usp_Portal_CampaniaEnviosListar', {
    clienteId: [sql.Int, clienteId],
    campaniaId: [sql.Int, campaniaId],
    estado: [sql.NVarChar(20), estado],
    pagina: [sql.Int, Math.max(1, pagina)],
    porPagina: [sql.Int, porPagina],
  });
  return { envios: r.recordsets[0], total: r.recordsets[1]?.[0]?.total ?? 0 };
}

async function bajas(clienteId) {
  const r = await ejecutarBot('dbo.usp_Portal_ContactosBajaListar', { clienteId: [sql.Int, clienteId] });
  return r.recordset;
}

async function cambiarBaja(clienteId, userId, agregar) {
  await ejecutarBot('dbo.usp_Portal_ContactoBaja', {
    clienteId: [sql.Int, clienteId],
    userId: [sql.NVarChar(100), userId],
    accion: [sql.NVarChar(10), agregar ? 'agregar' : 'quitar'],
    motivo: [sql.NVarChar(200), agregar ? 'Agregado desde el portal' : null],
  });
}

// ── Envío ──
// Parámetros de la plantilla para un contacto: su nombre (el primero) o el texto fijo.
function parametrosPara(variables, nombre) {
  const primerNombre = String(nombre || '').trim().split(/\s+/)[0];
  return variables.map(v => (v.tipo === 'nombre' ? (primerNombre && primerNombre.length <= 60 ? primerNombre : v.valor) : v.valor));
}

function textoPara(cuerpo, parametros) {
  return String(cuerpo || '').replace(/\{\{\s*(\d+)\s*\}\}/g, (m, n) => parametros[Number(n) - 1] ?? m);
}

async function marcarEnvio(id, estado, { waMessageId = null, error = null } = {}) {
  await ejecutarBot('dbo.usp_Portal_CampaniaEnvioMarcar', {
    id: [sql.BigInt, id],
    estado: [sql.NVarChar(20), estado],
    waMessageId: [sql.NVarChar(200), waMessageId],
    error: [sql.NVarChar(500), error ? String(error).slice(0, 500) : null],
  });
}

// Errores del bot que no son del contacto: el envío vuelve a la fila.
const ERRORES_DE_SERVICIO = new Set(['sin_conexion', 'sin_configurar_portal', 'sin_configurar', 'no_autorizado', 'error_interno', 'desconocido']);
// Errores que frenan toda la campaña (pausa con el motivo).
const ERRORES_DE_CAMPANIA = {
  sin_numero: 'Tu WhatsApp no está conectado',
  cliente_inexistente: 'La cuenta está inactiva',
};
// La plantilla dejó de servir (pausada, borrada, deshabilitada por Meta).
const PLANTILLA_CAIDA = /132001|132015|132016|132007|template.*(not exist|paused|disabled)/i;

async function enviarLote(c, cupo) {
  const r = await ejecutarBot('dbo.usp_Portal_CampaniaEnviosTomar', { campaniaId: [sql.Int, c.id], cantidad: [sql.Int, cupo] });
  const lote = r.recordset;
  if (!lote.length) return { enviados: 0, frenar: null };
  const variables = (() => { try { return JSON.parse(c.variables || '[]'); } catch { return []; } })();
  let frenar = null;
  let enviados = 0;
  await enParalelo(lote, PARALELO, async (e) => {
    if (frenar) { await marcarEnvio(e.id, 'pendiente'); return; }
    const parametros = parametrosPara(variables, e.nombre);
    const res = await bot.enviarPlantilla({
      clienteId: c.clienteId,
      userId: e.userId,
      plantilla: c.plantilla,
      idioma: c.idioma,
      parametros,
      texto: textoPara(c.cuerpo, parametros) || `[Campaña ${c.nombre}]`,
      enviadoPor: `Campaña: ${c.nombre}`.slice(0, 255),
      nuevoChat: true,
      campania: true,
    });
    if (res.ok) {
      enviados++;
      await marcarEnvio(e.id, 'enviado', { waMessageId: res.waMessageId });
      return;
    }
    if (ERRORES_DE_CAMPANIA[res.error]) {
      frenar = ERRORES_DE_CAMPANIA[res.error];
      await marcarEnvio(e.id, 'pendiente');
      return;
    }
    if (ERRORES_DE_SERVICIO.has(res.error)) {
      frenar = frenar || 'servicio';
      await marcarEnvio(e.id, 'pendiente');
      return;
    }
    if (res.error === 'plantilla_error' && PLANTILLA_CAIDA.test(res.detalle || '')) {
      frenar = 'Meta pausó o deshabilitó la plantilla. Revisala en Plantillas';
      await marcarEnvio(e.id, 'pendiente');
      return;
    }
    await marcarEnvio(e.id, 'fallido', { error: res.detalle || res.mensaje || res.error });
  });
  return { enviados, frenar };
}

async function procesarCampania(c, cupos) {
  if (c.estado === 'programada') {
    const estado = await accion(c.clienteId, c.id, 'iniciar');
    if (estado !== 'enviando') return;
  }
  if (!cupos.has(c.clienteId)) {
    const [limite, usados] = await Promise.all([limiteDe(c.clienteId), enviados24h(c.clienteId)]);
    const porDia = Number.isFinite(limite.valor) ? Math.floor(limite.valor * MARGEN_LIMITE) : Infinity;
    cupos.set(c.clienteId, Math.max(0, porDia - usados));
  }
  const cupo = Math.min(LOTE, cupos.get(c.clienteId));
  if (cupo <= 0) {
    await accion(c.clienteId, c.id, 'error', 'Se llegó al límite diario de WhatsApp: sigue sola mañana');
    return;
  }
  const { enviados, frenar } = await enviarLote(c, cupo);
  cupos.set(c.clienteId, cupos.get(c.clienteId) - enviados);
  // El bot no avisa por cada mensaje de campaña: los Chats se refrescan una vez por lote.
  if (enviados) eventos.emitir(c.clienteId, 'mensaje');
  if (frenar === 'servicio') {
    await accion(c.clienteId, c.id, 'error', 'No se pudo contactar al bot: se reintenta en un minuto');
  } else if (frenar) {
    await accion(c.clienteId, c.id, 'pausar', frenar);
  } else {
    const estado = await accion(c.clienteId, c.id, 'terminar');
    if (estado === 'enviando') await accion(c.clienteId, c.id, 'error', null);
  }
}

let enVuelta = false;
async function vuelta() {
  if (enVuelta || sinTablas || !bot.envioHabilitado()) return;
  enVuelta = true;
  try {
    await conLease('campanias', 120, async () => {
      const r = await ejecutarBot('dbo.usp_Portal_CampaniasParaEnviar');
      const cupos = new Map(); // clienteId -> cuántos le quedan en esta vuelta
      // De a una campaña por Cliente (comparten el límite) y varios Clientes a la vez.
      const porCliente = new Map();
      for (const c of r.recordset) {
        if (!porCliente.has(c.clienteId)) porCliente.set(c.clienteId, []);
        porCliente.get(c.clienteId).push(c);
      }
      await enParalelo([...porCliente.values()], 3, async (lista) => {
        for (const c of lista) {
          try {
            await procesarCampania(c, cupos);
          } catch (err) {
            console.warn(`[campanias] Campaña ${c.id} (cliente ${c.clienteId}):`, err.message);
          }
        }
      });
    });
  } catch (err) {
    if (faltaSql(err)) sinTablas = true;
    else console.warn('[campanias] Vuelta falló:', err.message);
  } finally {
    enVuelta = false;
  }
}

function iniciarEnvioPeriodico() {
  setTimeout(() => { vuelta(); }, 30 * 1000).unref();
  setInterval(() => { vuelta(); }, 60 * 1000).unref();
}

module.exports = {
  ErrorCampania,
  AUDIENCIAS,
  variablesDe,
  motivoNoApta,
  plantillasAptas,
  numerosDe,
  fechaArgentina,
  validar,
  previa,
  crear,
  listar,
  obtener,
  accion,
  envios,
  bajas,
  cambiarBaja,
  parametrosPara,
  textoPara,
  vuelta,
  iniciarEnvioPeriodico,
};
