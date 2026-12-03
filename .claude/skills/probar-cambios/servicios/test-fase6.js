// Fase 6: campañas del portal con DB, Meta y bot falsos.
const ROOT = process.argv[2] || 'D:/Mis Proyectos/Portal_Mensajeria';
const path = require('path');
process.env.SESSION_SECRET = 'x'.repeat(40);
process.env.BOT_URL = 'https://bot.test';
process.env.BOT_API_TOKEN = 'tok';
let ok = true;
const check = (c, m, x) => { console.log(c ? 'OK  ' : 'FAIL', m, c ? '' : JSON.stringify(x ?? '')); if (!c) ok = false; };
const stub = (rel, exports) => { const id = require.resolve(path.join(ROOT, rel)); require.cache[id] = { id, filename: id, loaded: true, exports }; };

// ── DB falsa ──
const chats = [
  { userId: '5491100000001', nombre: 'Ana María' },
  { userId: '5491100000002', nombre: null },
  { userId: '5491100000003', nombre: 'Beto' },
];
const bajas = new Set(['5491100000003']);
let campanias = [];
let envios = [];
let enviados24 = 0;
const ahoraAR = () => new Date(Date.now() - 3 * 3600e3);
const ejecutar = async (proc, params = {}) => {
  const p = Object.fromEntries(Object.entries(params).map(([k, [, v]]) => [k, v]));
  switch (proc) {
    case 'dbo.usp_Portal_CampaniaAudiencia': {
      let lista = p.tipo === 'numeros' ? JSON.parse(p.numeros).map(u => ({ userId: u, nombre: chats.find(c => c.userId === u)?.nombre ?? null })) : chats;
      const nb = lista.filter(l => bajas.has(l.userId)).length;
      if (p.soloContar) return { recordset: [{ destinatarios: lista.length - nb, bajas: nb }] };
      return { recordsets: [lista.filter(l => !bajas.has(l.userId)), [{ bajas: nb }]] };
    }
    case 'dbo.usp_Portal_CampaniaEnviados24h': return { recordset: [{ enviados: enviados24 }] };
    case 'dbo.usp_Portal_CampaniaCrear': {
      const id = campanias.length + 1;
      campanias.push({ id, clienteId: p.clienteId, nombre: p.nombre, plantilla: p.plantilla, idioma: p.idioma, cuerpo: p.cuerpo, variables: p.variables, estado: 'programada', programadaPara: p.programadaPara, iniciadaEn: null, ultimoError: null });
      for (const d of JSON.parse(p.destinatarios)) if (!bajas.has(d.userId)) envios.push({ id: envios.length + 1, campaniaId: id, clienteId: p.clienteId, userId: d.userId, nombre: d.nombre, estado: 'pendiente' });
      return { recordset: [{ id, total: envios.filter(e => e.campaniaId === id).length }] };
    }
    case 'dbo.usp_Portal_CampaniaAccion': {
      const c = campanias.find(x => x.id === p.id && x.clienteId === p.clienteId);
      if (!c) return { recordset: [] };
      const pend = envios.some(e => e.campaniaId === c.id && ['pendiente', 'enviando'].includes(e.estado));
      if (p.accion === 'pausar' && ['programada', 'enviando'].includes(c.estado)) { c.estado = 'pausada'; c.ultimoError = p.error; }
      if (p.accion === 'reanudar' && c.estado === 'pausada') { c.estado = c.iniciadaEn ? 'enviando' : 'programada'; c.ultimoError = null; }
      if (p.accion === 'cancelar' && ['programada', 'enviando', 'pausada'].includes(c.estado)) { c.estado = 'cancelada'; envios.filter(e => e.campaniaId === c.id && e.estado === 'pendiente').forEach(e => { e.estado = 'omitido'; }); }
      if (p.accion === 'iniciar' && c.estado === 'programada') { c.estado = 'enviando'; c.iniciadaEn = new Date(); }
      if (p.accion === 'terminar' && c.estado === 'enviando' && !pend) c.estado = 'terminada';
      if (p.accion === 'error') c.ultimoError = p.error;
      return { recordset: [{ estado: c.estado }] };
    }
    case 'dbo.usp_Portal_CampaniasParaEnviar':
      return { recordset: campanias.filter(c => c.estado === 'enviando' || (c.estado === 'programada' && c.programadaPara <= ahoraAR())) };
    case 'dbo.usp_Portal_CampaniaEnviosTomar': {
      envios.filter(e => e.campaniaId === p.campaniaId && e.estado === 'pendiente' && bajas.has(e.userId)).forEach(e => { e.estado = 'omitido'; });
      const lote = envios.filter(e => e.campaniaId === p.campaniaId && e.estado === 'pendiente').slice(0, p.cantidad);
      lote.forEach(e => { e.estado = 'enviando'; });
      return { recordset: lote.map(e => ({ id: e.id, userId: e.userId, nombre: e.nombre })) };
    }
    case 'dbo.usp_Portal_CampaniaEnvioMarcar': {
      const e = envios.find(x => x.id === p.id && x.estado === 'enviando');
      if (e) { e.estado = p.estado; e.waMessageId = p.waMessageId; e.error = p.error; if (p.estado === 'enviado') enviados24++; }
      return { recordset: [] };
    }
    case 'dbo.usp_Tarea_Tomar': return { recordset: [{ tomada: true }] };
    default: throw new Error('proc inesperado ' + proc);
  }
};
stub('src/services/db.js', { sql: require(ROOT + '/node_modules/mssql'), ejecutar, getPool: async () => ({}) });
const emitidos = [];
stub('src/services/eventosService.js', { emitir: (c, t) => emitidos.push(t), TIPOS: new Set() });
const plantillas = [
  { nombre: 'promo', idioma: 'es_AR', estado: 'APPROVED', categoria: 'MARKETING', formatoEncabezado: null, encabezado: null, cuerpo: 'Hola {{1}}, tenemos {{2}} de descuento', botones: [{ tipo: 'QUICK_REPLY', texto: 'Dejar de recibir' }] },
  { nombre: 'con_foto', idioma: 'es_AR', estado: 'APPROVED', categoria: 'MARKETING', formatoEncabezado: 'IMAGE', cuerpo: 'Mirá' , botones: [] },
  { nombre: 'pendiente', idioma: 'es_AR', estado: 'PENDING', categoria: 'MARKETING', cuerpo: 'x', botones: [] },
  { nombre: 'link_var', idioma: 'es_AR', estado: 'APPROVED', categoria: 'MARKETING', cuerpo: 'x', botones: [{ tipo: 'URL', url: 'https://a.com/{{1}}' }] },
];
let tier = 'TIER_250';
stub('src/services/metaService.js', { listarPlantillas: async () => plantillas, limiteDiario: async () => ({ valor: { TIER_250: 250, TIER_UNLIMITED: Infinity, TIER_50: 50 }[tier], tier }) });
stub('src/services/whatsappService.js', { leer: async () => ({ wabaId: 'w1', phoneNumberId: 'p1' }) });
const enviosBot = [];
let respuestaBot = () => ({ ok: true, waMessageId: `wamid.${enviosBot.length}` });
stub('src/services/botService.js', { envioHabilitado: () => true, enviarPlantilla: async (x) => { enviosBot.push(x); return respuestaBot(x); } });

(async () => {
  const s = require(ROOT + '/src/services/campaniaService.js');
  const { plantillas: aptas } = await s.plantillasAptas(1);
  check(aptas.find(p => p.nombre === 'promo').variables === 2 && !aptas.find(p => p.nombre === 'promo').noApta, 'plantilla apta con 2 variables');
  check(/foto/.test(aptas.find(p => p.nombre === 'con_foto').noApta) && /aprobada/.test(aptas.find(p => p.nombre === 'pendiente').noApta) && /variable/.test(aptas.find(p => p.nombre === 'link_var').noApta), 'no aptas con el motivo');

  const base = { nombre: 'Black Friday', plantilla: 'promo', idioma: 'es_AR', variables: [{ tipo: 'nombre', valor: 'amigo' }, { tipo: 'texto', valor: '20%' }], audiencia: { tipo: 'todos' }, cuando: 'ahora' };
  check(s.validar({ ...base, nombre: '' }, aptas).error, 'sin nombre: error');
  check(/No Sirve/.test(s.validar({ ...base, plantilla: 'con_foto' }, aptas).error), 'plantilla no apta: error');
  check(/\{\{2\}\}/.test(s.validar({ ...base, variables: [{ tipo: 'nombre' }, { tipo: 'texto', valor: ' ' }] }, aptas).error), 'variable vacía: error');
  check(s.validar({ ...base, audiencia: { tipo: 'recientes', dias: 0 } }, aptas).error, 'días inválidos: error');
  check(/Número/.test(s.validar({ ...base, audiencia: { tipo: 'numeros', numeros: 'hola, 123' } }, aptas).error), 'números inválidos: error');
  check(/Pasó/.test(s.validar({ ...base, cuando: '2020-01-01T10:00' }, aptas).error), 'fecha pasada: error');
  check(/60 Días/.test(s.validar({ ...base, cuando: '2099-01-01T10:00' }, aptas).error), 'fecha muy lejana: error');
  const v = s.validar({ ...base, variables: [{ tipo: 'nombre', valor: '' }, { tipo: 'texto', valor: '20%' }] }, aptas);
  check(v.datos && v.datos.variables[0].valor === 'cliente', 'nombre sin respaldo: "cliente"', v);
  const n = s.numerosDe('+54 9 11 0000-0001\n5491100000002, 12');
  check(n.validos.length === 2 && n.invalidos === 1, 'numerosDe limpia y cuenta inválidos', n);
  check(s.fechaArgentina('2026-12-05T10:30').toISOString() === '2026-12-05T10:30:00.000Z', 'fecha Argentina tal cual');
  check(JSON.stringify(s.parametrosPara([{ tipo: 'nombre', valor: 'amigo' }, { tipo: 'texto', valor: '20%' }], 'Ana María')) === '["Ana","20%"]', 'parámetros: primer nombre');
  check(s.parametrosPara([{ tipo: 'nombre', valor: 'amigo' }], null)[0] === 'amigo', 'sin nombre: el respaldo');
  check(s.textoPara('Hola {{1}}, {{2}}', ['Ana', '20%']) === 'Hola Ana, 20%', 'texto para el chat');

  // Previa
  const pr = await s.previa(1, { audiencia: { tipo: 'todos' } });
  check(pr.destinatarios === 2 && pr.bajas === 1 && pr.limiteDiario === 250 && pr.dias === 1, 'previa: destinatarios sin bajas y límite', pr);
  enviados24 = 224;
  const pr2 = await s.previa(1, { audiencia: { tipo: 'todos' } });
  check(pr2.dias === 2, 'casi sin cupo: tarda 2 días', pr2);
  enviados24 = 0;

  // Crear y enviar
  const c1 = await s.crear(1, s.validar(base, aptas).datos, 'ana@test.com');
  check(c1.total === 2, 'campaña creada sin los de baja', c1);
  await new Promise(r => setTimeout(r, 20)); // el envío inmediato
  await s.vuelta();
  const ce = campanias[0];
  check(ce.estado === 'terminada' && enviosBot.length === 2, 'se mandó todo y terminó', { estado: ce.estado, n: enviosBot.length });
  const e1 = enviosBot.find(x => x.userId === '5491100000001');
  check(JSON.stringify(e1.parametros) === '["Ana","20%"]' && e1.texto === 'Hola Ana, tenemos 20% de descuento' && e1.nuevoChat && e1.campania, 'parámetros y texto por contacto', e1);
  check(envios.every(e => e.estado === 'enviado' && e.waMessageId), 'envíos marcados con waMessageId');
  check(emitidos.includes('campania') && emitidos.includes('mensaje'), 'avisa campania y mensaje (una vez por lote)');

  // Programada a futuro: no sale
  const fut = new Date(Date.now() - 3 * 3600e3 + 3600e3).toISOString().slice(0, 16);
  await s.crear(1, s.validar({ ...base, nombre: 'Futura', cuando: fut }, aptas).datos, 'x');
  const antes = enviosBot.length;
  await s.vuelta();
  check(enviosBot.length === antes && campanias[1].estado === 'programada', 'programada a futuro: espera');
  check(await s.accion(1, 2, 'cancelar') === 'cancelada' && envios.filter(e => e.campaniaId === 2).every(e => e.estado === 'omitido'), 'cancelar: omite los pendientes');

  // Límite diario: 50 por día con margen 90% = 45
  tier = 'TIER_50';
  chats.push(...Array.from({ length: 60 }, (_, i) => ({ userId: `54911222${String(i).padStart(5, '0')}`, nombre: `C${i}` })));
  enviados24 = 0;
  await s.crear(1, s.validar({ ...base, nombre: 'Grande' }, aptas).datos, 'x');
  await new Promise(r => setTimeout(r, 30));
  await s.vuelta();
  const c3 = campanias[2];
  const salieron = envios.filter(e => e.campaniaId === 3 && e.estado === 'enviado').length;
  check(salieron === 45 && c3.estado === 'enviando', 'respeta el límite diario de Meta (45 de 62)', { salieron, estado: c3.estado });
  await s.vuelta();
  check(/límite diario/.test(c3.ultimoError) && envios.filter(e => e.campaniaId === 3 && e.estado === 'enviado').length === 45, 'sin cupo: espera a mañana con aviso', c3.ultimoError);

  // Errores: contacto que falla, plantilla pausada, bot caído
  tier = 'TIER_UNLIMITED';
  enviados24 = 0;
  respuestaBot = (x) => (x.userId.endsWith('00001') ? { ok: false, error: 'plantilla_error', detalle: '(#131026) Message undeliverable' } : { ok: true, waMessageId: 'w' });
  await s.vuelta();
  check(c3.estado === 'terminada', 'con cupo: termina', c3.estado);
  chats.splice(3);
  await s.crear(1, s.validar({ ...base, nombre: 'Errores' }, aptas).datos, 'x');
  await new Promise(r => setTimeout(r, 30));
  await s.vuelta();
  const e4 = envios.filter(e => e.campaniaId === 4);
  check(e4.find(e => e.userId.endsWith('00001')).estado === 'fallido' && /131026/.test(e4.find(e => e.userId.endsWith('00001')).error), 'contacto que falla: fallido con motivo');

  respuestaBot = () => ({ ok: false, error: 'plantilla_error', detalle: '(#132015) Template is paused' });
  await s.crear(1, s.validar({ ...base, nombre: 'Pausada' }, aptas).datos, 'x');
  await new Promise(r => setTimeout(r, 30));
  await s.vuelta();
  const c5 = campanias[4];
  check(c5.estado === 'pausada' && /plantilla/i.test(c5.ultimoError) && envios.filter(e => e.campaniaId === 5).every(e => e.estado === 'pendiente'), 'plantilla pausada por Meta: pausa la campaña sin perder envíos', c5);

  respuestaBot = () => ({ ok: false, error: 'sin_conexion' });
  await s.accion(1, 5, 'reanudar');
  await s.vuelta();
  check(c5.estado === 'enviando' && /bot/.test(c5.ultimoError) && envios.filter(e => e.campaniaId === 5).every(e => e.estado === 'pendiente'), 'bot caído: reintenta sin marcar fallidos', c5);
  respuestaBot = () => ({ ok: true, waMessageId: 'z' });
  await s.vuelta();
  check(c5.estado === 'terminada', 'vuelve el bot: termina');

  // Baja entre que se creó y se envía
  await s.crear(1, s.validar({ ...base, nombre: 'Baja en el medio' }, aptas).datos, 'x');
  bajas.add('5491100000001');
  await new Promise(r => setTimeout(r, 30));
  await s.vuelta();
  check(envios.find(e => e.campaniaId === 6 && e.userId === '5491100000001').estado === 'omitido', 'pidió la baja después de creada: no se le manda');

  console.log(ok ? 'TODO OK' : 'HAY FALLAS');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
