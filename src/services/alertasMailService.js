const config = require('../config');
const { ejecutarBot, sql } = require('./db');
const tareas = require('./tareaService');
const bot = require('./botService');
const logs = require('./logService');
const ventas = require('./ventasService');
const { hoyArgentina, sumarDias } = require('./rangoFechas');
const { escapar, C, FUENTE } = require('./carritoEmail');

// Alertas por mail a los admins de cada Cliente (Configuración IA › Alertas por mail): hasta 4 mails y cada
// alerta se prende o se apaga. Tabla AlertasMail (la comparte AguirreSRL: sus Clientes 'pasajes' los avisa él,
// acá se saltean). Salen por el bot (/portal/email). Ver docs/FUNCIONES.md › Alertas por mail.
// - Saldo de IA bajo (< avisoUsd, default US$ 5), en 0 y bot cortado (24 h en negativo): UNA vez por bajada
//   (avisado* vuelve a 0 cuando el saldo sube). Recarga acreditada: al momento (saldoService.avisarAcreditada).
// - Reporte semanal (lunes desde las 8, semana anterior) y mensual (día 1, mes anterior) con ventasService.reporte:
//   contra el período anterior y el promedio de los anteriores. Recién cargado no manda el período ya cerrado.

const MAXIMO_MAILS = 4;
const TICK_MS = 15 * 60 * 1000;
const HORA_REPORTES = 8;
const ES_MAIL = /^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]{2,}$/;
const ALERTAS = ['saldoBajo', 'saldoAgotado', 'botCortado', 'recargaAcreditada', 'reporteSemanal', 'reporteMensual'];

const num = v => Number(v) || 0;
const si = v => Number(v) === 1 || v === true;
// Las fechas de la tabla son días de Argentina guardados a las 00:00.
const diaDe = v => (v ? new Date(v).toISOString().slice(0, 10) : null);
const fechaDe = dia => new Date(`${dia}T00:00:00Z`);

// "a@x.com; b@y.com" → lista sin repetidos, o null si alguno es inválido.
function parsearMails(texto) {
  const lista = [];
  for (const parte of String(texto || '').split(/[;,\s]+/)) {
    const mail = parte.trim().toLowerCase();
    if (!mail) continue;
    if (mail.length > 200 || !ES_MAIL.test(mail)) return null;
    if (!lista.includes(mail)) lista.push(mail);
  }
  return lista;
}

// ── Portal ──────────────────────────────────────────────────────────────────

async function leer(clienteId) {
  const r = await ejecutarBot('dbo.usp_Portal_AlertasMailObtener', { clienteId: [sql.Int, clienteId] });
  return r.recordset[0] || null;
}

async function obtener(clienteId) {
  const f = await leer(clienteId);
  return {
    mails: parsearMails(f?.mails) || [],
    ...Object.fromEntries(ALERTAS.map(a => [a, f ? si(f[a]) : true])),
    avisoUsd: num(f?.avisoUsd) || 5,
    maximoMails: MAXIMO_MAILS,
    // Clientes de pasajes: las manda AguirreSRL.
    externo: f?.tipoNegocio === 'pasajes',
  };
}

async function guardar(clienteId, { mails, alertas, email }) {
  await ejecutarBot('dbo.usp_Portal_AlertasMailGuardar', {
    clienteId: [sql.Int, clienteId],
    mails: [sql.NVarChar(1000), mails.join(';')],
    ...Object.fromEntries(ALERTAS.map(a => [a, [sql.Int, alertas[a] ? 1 : 0]])),
    modificadoPor: [sql.NVarChar(255), String(email || '').slice(0, 255)],
  });
}

async function marcar(clienteId, cambios) {
  await ejecutarBot('dbo.usp_Portal_AlertasMailMarcar', {
    clienteId: [sql.Int, clienteId],
    avisadoSaldoBajo: [sql.Int, cambios.bajo ?? null],
    avisadoSaldoAgotado: [sql.Int, cambios.agotado ?? null],
    avisadoBotCortado: [sql.Int, cambios.cortado ?? null],
    ultimoSemanal: [sql.DateTime, cambios.semanal ? fechaDe(cambios.semanal) : null],
    ultimoMensual: [sql.DateTime, cambios.mensual ? fechaDe(cambios.mensual) : null],
  });
}

// ── Envío ───────────────────────────────────────────────────────────────────

// true si salió al menos a uno. Son avisos de la plataforma: salen del Gmail de Ryu
// (clienteId null al bot), aunque el Cliente tenga su Gmail propio, y no gastan su cupo.
async function enviarATodos(clienteId, mails, mensaje) {
  if (!mensaje) return false;
  let enviados = 0;
  for (const para of mails.slice(0, MAXIMO_MAILS)) {
    const r = await bot.enviarEmail({ clienteId: null, para, remitente: 'Ryu Hub', ...mensaje });
    if (r.ok) enviados++;
    else logs.warn('alerta_mail_error', { clienteId, detalle: { para, asunto: mensaje.asunto, error: r.error } });
  }
  return enviados > 0;
}

const url = ruta => (config.appUrl ? `${config.appUrl}${ruta}` : '');
const usd = v => `US$ ${num(v).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function plantilla({ negocio, titulo, intro, cuerpo, boton, enlace }) {
  const btn = enlace ? `<tr><td align="center" style="padding:22px 28px 6px"><a href="${escapar(enlace)}" style="display:inline-block;background:${C.oro};color:${C.tinta};font-family:${FUENTE};font-size:15px;font-weight:700;text-decoration:none;padding:12px 28px;border-radius:999px">${escapar(boton)} &rarr;</a></td></tr>` : '';
  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:${C.laca}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.laca};padding:28px 12px"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:${C.tarjeta};border:1px solid ${C.borde};border-radius:16px">
<tr><td style="padding:22px 28px 6px;font-family:${FUENTE};color:${C.oro};font-size:12px;font-weight:700;letter-spacing:1px">ALERTA · ${escapar(String(negocio || '').toUpperCase())}</td></tr>
<tr><td style="padding:4px 28px 0;font-family:${FUENTE}"><div style="color:${C.texto};font-size:22px;font-weight:700">${titulo}</div><p style="color:${C.sub};font-size:15px;line-height:1.55;margin:10px 0 0">${intro}</p></td></tr>
${cuerpo}${btn}
<tr><td align="center" style="padding:16px 28px 22px;font-family:${FUENTE};color:${C.muted};font-size:12px;line-height:1.5">Te llega porque tu mail está en Configuración IA › Alertas por mail. Ahí podés apagar cada alerta.</td></tr>
</table></td></tr></table></body></html>`;
}

function tarjeta(color, etiqueta, valor, detalle) {
  return `<td valign="top" align="center" style="background:${C.hundido};border:1px solid ${C.linea};border-top:3px solid ${color};border-radius:12px;padding:14px 10px;font-family:${FUENTE}">
<div style="color:${C.muted};font-size:11px;font-weight:700;letter-spacing:.5px">${etiqueta}</div>
<div style="color:${C.texto};font-size:22px;font-weight:700;margin:4px 0">${valor}</div>
<div style="color:${C.sub};font-size:12px;line-height:1.5">${detalle}</div></td>`;
}

const filaTarjetas = celdas => `<tr><td style="padding:16px 28px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${celdas.join('<td width="10"></td>')}</tr></table></td></tr>`;

function mailSaldo(tipo, f) {
  const textos = {
    cortado: ['El bot dejó de responder: sin saldo de IA', 'El bot dejó de responder',
      'Pasaron 24 hs con el saldo de IA en 0 o menos y el bot <strong>ya no les contesta a tus clientes</strong>: los chats pasan a Atención Humana. Recargá y vuelve a responder al instante.', C.bermellon],
    agotado: ['Se terminó el saldo de IA', 'Se terminó el saldo de IA',
      'El saldo llegó a US$ 0. El bot <strong>sigue respondiendo 24 hs</strong> (queda en negativo) y después deja de contestar hasta que recargues.', C.bermellon],
    bajo: [`Saldo de IA bajo: quedan ${usd(f.saldoUsd)}`, 'Queda poco saldo de IA',
      `El saldo bajó de ${usd(f.avisoUsd)}. Cuando llegue a 0 el bot sigue 24 hs y después deja de responder. Te conviene recargar.`, C.oro],
  };
  const [asunto, titulo, intro, color] = textos[tipo];
  return {
    asunto,
    html: plantilla({ negocio: f.razonSocial, titulo, intro, cuerpo: filaTarjetas([tarjeta(color, 'SALDO ACTUAL', usd(f.saldoUsd), 'de IA')]), boton: 'Recargar saldo', enlace: url('/saldo') }),
    texto: `${titulo}\n\nSaldo actual: ${usd(f.saldoUsd)}\n${url('/saldo')}`,
  };
}

function mailRecarga(f, montoUsd) {
  return {
    asunto: `Recarga de saldo de IA acreditada: ${usd(montoUsd)}`,
    html: plantilla({
      negocio: f.razonSocial, titulo: 'Recarga acreditada', intro: 'Mercado Pago confirmó el pago y el saldo ya está cargado.',
      cuerpo: filaTarjetas([tarjeta(C.oro, 'RECARGA', usd(montoUsd), 'acreditada'), tarjeta(C.oroClaro, 'SALDO NUEVO', usd(f.saldoUsd), 'disponible')]),
      boton: 'Ver el saldo', enlace: url('/saldo'),
    }),
    texto: `Recarga de saldo de IA acreditada: ${usd(montoUsd)}\nSaldo nuevo: ${usd(f.saldoUsd)}`,
  };
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = dia => `${MESES[Number(dia.slice(5, 7)) - 1]} ${dia.slice(0, 4)}`;
const ddmm = dia => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const inicioSemana = dia => sumarDias(dia, -((fechaDe(dia).getUTCDay() + 6) % 7));
const sumarMeses = (dia, n) => { const d = fechaDe(dia); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };

function variacion(actual, comparado) {
  if (!comparado) return actual ? 'antes no hubo ventas' : 'sin ventas en los dos';
  const pct = Math.round(((actual - comparado) * 100) / comparado);
  const color = pct >= 0 ? C.oro : C.bermellon;
  return `<strong style="color:${color}">${pct >= 0 ? `&#9650; ${pct}% más` : `&#9660; ${-pct}% menos`}</strong>`;
}

// Lo que suma el reporte: facturado total y del bot (USD). null sin tiendas conectadas.
async function totalesDe(clienteId, desde, hasta) {
  const r = await ventas.reporte(clienteId, { desde, hasta });
  const t = r.totales;
  if (!t) return null;
  const delBot = t.origen.find(o => o.clave === 'bot');
  return { facturado: num(t.comparar?.actual.facturado ?? t.facturado), pedidos: num(t.comparar?.actual.pedidos ?? t.pedidos), bot: num(delBot?.monto), pedidosBot: num(delBot?.pedidos), previo: t.comparar?.previo ?? null };
}

// inicioEnCurso = lunes de esta semana / 1 del mes: el reporte es del período anterior. null si no hay ventas para mostrar.
async function mailReporte(f, mensual, inicioEnCurso, prefijo = '') {
  const desde = mensual ? sumarMeses(inicioEnCurso, -1) : sumarDias(inicioEnCurso, -7);
  const hasta = sumarDias(inicioEnCurso, -1);
  const cantidadPrevios = mensual ? 3 : 4;
  const desdePrevios = mensual ? sumarMeses(desde, -cantidadPrevios) : sumarDias(desde, -7 * cantidadPrevios);
  const [actual, previos] = await Promise.all([
    totalesDe(f.clienteId, desde, hasta),
    totalesDe(f.clienteId, desdePrevios, sumarDias(desde, -1)).catch(() => null),
  ]);
  if (!actual) return null;

  const anterior = num(actual.previo?.facturado);
  const promedio = previos ? previos.facturado / cantidadPrevios : null;
  const pctBot = actual.facturado ? Math.round((actual.bot * 100) / actual.facturado) : 0;
  const titulo = mensual ? 'Reporte mensual de ventas' : 'Reporte semanal de ventas';
  const periodo = mensual ? nombreMes(desde) : `Semana del lunes ${ddmm(desde)} al domingo ${ddmm(hasta)}`;
  const frases = [
    `Contra ${mensual ? 'el mes anterior' : 'la semana anterior'} (${usd(anterior)}): ${variacion(actual.facturado, anterior)}.`,
    promedio != null && `Contra el promedio de ${mensual ? 'los 3 meses' : 'las 4 semanas'} anteriores (${usd(promedio)}): ${variacion(actual.facturado, promedio)}.`,
    `Tu asistente vendió ${usd(actual.bot)} en ${actual.pedidosBot} ${actual.pedidosBot === 1 ? 'venta' : 'ventas'}: el ${pctBot}% de lo facturado.`,
  ].filter(Boolean);
  const cuerpo = filaTarjetas([
    tarjeta(C.oro, 'FACTURADO', usd(actual.facturado), `${actual.pedidos} pedidos<br>${variacion(actual.facturado, anterior)}`),
    tarjeta(C.oroClaro, 'VENDIÓ EL BOT', usd(actual.bot), `${actual.pedidosBot} ventas`),
    tarjeta(C.bermellon, 'DEL BOT', `${pctBot}%`, 'de lo facturado'),
  ]) + `<tr><td style="padding:16px 28px 0;font-family:${FUENTE};color:${C.sub};font-size:14px;line-height:1.7">${frases.map(x => `&#9679; ${x}`).join('<br>')}</td></tr>`;

  return {
    asunto: `${prefijo}${titulo}: ${periodo} - ${usd(actual.facturado)}`,
    html: plantilla({ negocio: f.razonSocial, titulo, intro: `${periodo} · todo en dólares`, cuerpo, boton: 'Ver el reporte completo', enlace: url(`/ventas?desde=${desde}&hasta=${hasta}`) }),
    texto: `${titulo} - ${periodo}\n\nFacturado: ${usd(actual.facturado)} (${actual.pedidos} pedidos)\nVendió el bot: ${usd(actual.bot)} (${pctBot}%)\nPeríodo anterior: ${usd(anterior)}`,
  };
}

// ── Revisión periódica ──────────────────────────────────────────────────────

async function revisarSaldo(f, mails) {
  if (!si(f.cobroActivo)) return;
  const saldo = num(f.saldoUsd);
  const aviso = num(f.avisoUsd) || 5;
  let agotado = si(f.avisadoSaldoAgotado);
  let cortado = si(f.avisadoBotCortado);
  const bajo = si(f.avisadoSaldoBajo);

  // El saldo subió: los avisos se rearman para la próxima bajada.
  if (saldo >= aviso) {
    if (bajo || agotado || cortado) await marcar(f.clienteId, { bajo: 0, agotado: 0, cortado: 0 });
    return;
  }
  if (saldo > 0 && (agotado || cortado)) {
    await marcar(f.clienteId, { agotado: 0, cortado: 0 });
    agotado = false;
    cortado = false;
  }

  if (si(f.estaCortado) && si(f.botCortado) && !cortado) {
    if (await enviarATodos(f.clienteId, mails, mailSaldo('cortado', f))) await marcar(f.clienteId, { bajo: 1, agotado: 1, cortado: 1 });
  } else if (saldo <= 0 && si(f.saldoAgotado) && !agotado) {
    if (await enviarATodos(f.clienteId, mails, mailSaldo('agotado', f))) await marcar(f.clienteId, { bajo: 1, agotado: 1 });
  } else if (saldo > 0 && si(f.saldoBajo) && !bajo) {
    if (await enviarATodos(f.clienteId, mails, mailSaldo('bajo', f))) await marcar(f.clienteId, { bajo: 1 });
  }
}

async function revisarReportes(f, mails) {
  if (new Date(Date.now() - 3 * 3600 * 1000).getUTCHours() < HORA_REPORTES) return;
  const hoy = hoyArgentina();
  const lunes = inicioSemana(hoy);
  const primeroMes = `${hoy.slice(0, 7)}-01`;
  const ultimoSemanal = diaDe(f.ultimoSemanal);
  const ultimoMensual = diaDe(f.ultimoMensual);

  // Recién cargado: arranca con el período que viene.
  if (!ultimoSemanal || !ultimoMensual) {
    await marcar(f.clienteId, { semanal: ultimoSemanal ? null : lunes, mensual: ultimoMensual ? null : primeroMes });
    return;
  }
  if (ultimoSemanal < lunes) {
    // Sin tiendas conectadas no hay reporte: igual se da por mandado.
    const msj = si(f.reporteSemanal) ? await mailReporte(f, false, lunes) : null;
    if (!msj || await enviarATodos(f.clienteId, mails, msj)) await marcar(f.clienteId, { semanal: lunes });
  }
  if (ultimoMensual < primeroMes) {
    const msj = si(f.reporteMensual) ? await mailReporte(f, true, primeroMes) : null;
    if (!msj || await enviarATodos(f.clienteId, mails, msj)) await marcar(f.clienteId, { mensual: primeroMes });
  }
}

async function revisar(f) {
  const mails = parsearMails(f.mails) || [];
  if (!mails.length) return;
  await revisarSaldo(f, mails);
  await revisarReportes(f, mails);
}

let sinProcedure = false;

function iniciarRevisionPeriodica() {
  let corriendo = false;
  const vuelta = async () => {
    let lista;
    try {
      lista = (await ejecutarBot('dbo.usp_Portal_AlertasMailPorRevisar')).recordset;
    } catch (err) {
      // Todavía no se corrió el SQL: se avisa una vez.
      if (/Could not find stored procedure/i.test(err.message)) {
        if (!sinProcedure) console.warn('[alertas-mail] Falta correr el SQL de AlertasMail.');
        sinProcedure = true;
      } else console.error('[alertas-mail] Chequeo periódico falló:', err.message);
      return;
    }
    const tocan = lista.filter(f => f.tipoNegocio !== 'pasajes');
    await tareas.enParalelo(tocan, tareas.PARALELO, f =>
      revisar(f).catch(err => console.error(`[alertas-mail] Cliente ${f.clienteId}:`, err.message)));
  };
  const tick = async () => {
    if (corriendo) return;
    corriendo = true;
    try {
      await tareas.conLease('alertas_mail', (TICK_MS * 0.9) / 1000, vuelta);
    } finally {
      corriendo = false;
    }
  };
  setTimeout(tick, 3 * 60 * 1000).unref();
  setInterval(tick, TICK_MS).unref();
}

// Recarga acreditada (saldoService.avisarAcreditada). En segundo plano: nunca demora la acreditación.
function avisarRecarga(clienteId, montoUsd) {
  (async () => {
    const f = await leer(clienteId);
    const mails = parsearMails(f?.mails) || [];
    if (!f || !mails.length || !si(f.recargaAcreditada) || f.tipoNegocio === 'pasajes') return;
    await enviarATodos(clienteId, mails, mailRecarga(f, montoUsd));
  })().catch(err => console.error(`[alertas-mail] Recarga del Cliente ${clienteId}:`, err.message));
}

// Botón "Mandar un reporte de prueba": el de la semana pasada, ya. '' si salió, o el motivo.
async function enviarPrueba(clienteId) {
  const f = await leer(clienteId);
  const mails = parsearMails(f?.mails) || [];
  if (!mails.length) return 'Primero Guardá Al Menos Un Mail';
  const msj = await mailReporte(f, false, inicioSemana(hoyArgentina()), '(Prueba) ');
  if (!msj) return 'Todavía No Hay Ventas Para El Reporte: Conectá Tu Tienda En Integraciones';
  return (await enviarATodos(clienteId, mails, msj)) ? '' : 'No Salió Ningún Mail: Revisá Que Las Direcciones Existan';
}

module.exports = { obtener, guardar, parsearMails, iniciarRevisionPeriodica, avisarRecarga, enviarPrueba, ALERTAS, MAXIMO_MAILS };
