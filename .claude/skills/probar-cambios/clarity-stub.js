// Microsoft Clarity en memoria: procedures usp_Portal_Clarity* y la Data Export API
// falsa (www.clarity.ms/export-data) por global.fetch. Lo carga fake-server.js.
// Cliente 1: conectado (proyecto "demo1234") con 20 días de fotos. Cliente 2: sin conectar.
// Token con "malo" → 401; con "limite" → 429; cualquier otro de 20+ caracteres anda.
// GET :3199 no hace falta; la cuenta de llamadas a la API está en global.__clarityLlamadas.
module.exports = function clarityStub({ spFalsos }) {
  const { cifrar } = require(require('path').resolve(process.argv[2], 'src/services/cryptoService'));
  const filas = arr => ({ recordset: arr, recordsets: [arr], rowsAffected: [arr.length] });
  const iso = d => d.toISOString().slice(0, 10);
  const conexiones = new Map();
  const diario = [];

  const PAGINAS = ['tienda.com/', 'tienda.com/productos/lampara-nordica', 'tienda.com/carrito', 'tienda.com/checkout', 'tienda.com/colecciones/living', 'tienda.com/contacto'];
  const fila = (dimension, valor, ses, extra = {}) => ({
    dimension, valor, sesiones: ses, sesionesBot: Math.round(ses * 0.05), usuarios: Math.round(ses * 0.8), paginasPorSesion: 2.1, scrollProm: 55,
    tiempoTotalSeg: ses * 90, tiempoActivoSeg: ses * 45, conDeadClick: Math.round(ses * 0.03), conRageClick: Math.round(ses * 0.01),
    conQuickback: Math.round(ses * 0.04), conExcessiveScroll: 0, conScriptError: 0, conErrorClick: Math.round(ses * 0.005), ...extra,
  });
  const ayer = new Date(Date.now() - 3 * 3600 * 1000 - 86400000);
  for (let i = 0; i < 20; i++) {
    const f = iso(new Date(ayer.getTime() - i * 86400000));
    const base = 300 + ((i * 37) % 120);
    for (const [j, p] of PAGINAS.entries()) {
      const ses = Math.round(base / (j + 1));
      // El checkout traba: muchos clics de bronca y sin respuesta.
      diario.push({ clienteId: 1, fecha: f, dias: 1, ...fila('URL', p, ses, p.endsWith('checkout') ? { conRageClick: Math.round(ses * 0.18), conDeadClick: Math.round(ses * 0.12), scrollProm: 30 } : {}) });
    }
    diario.push({ clienteId: 1, fecha: f, dias: 1, ...fila('Device', 'Mobile', Math.round(base * 0.7)) });
    diario.push({ clienteId: 1, fecha: f, dias: 1, ...fila('Device', 'PC', Math.round(base * 0.3), { conRageClick: Math.round(base * 0.3 * 0.002) }) });
    for (const [c, k] of [['Paid search', 0.2], ['Social', 0.45], ['Direct', 0.25], ['Organic search', 0.1]]) {
      diario.push({ clienteId: 1, fecha: f, dias: 1, ...fila('Channel', c, Math.round(base * k)) });
    }
  }
  conexiones.set(1, { clienteId: 1, tokenEnc: cifrar('token-falso-de-clarity-123456'), proyectoId: 'demo1234', estado: 'activa', ultimoError: null, ultimaFecha: new Date(`${iso(ayer)}T00:00:00Z`), ultimaSync: new Date(), fechaAlta: new Date() });

  spFalsos['dbo.usp_Portal_ClarityConexionObtener'] = p => filas(conexiones.has(p.clienteId) ? [conexiones.get(p.clienteId)] : []);
  spFalsos['dbo.usp_Portal_ClarityConexionesActivas'] = () => filas([...conexiones.values()].filter(c => c.estado !== 'invalida'));
  spFalsos['dbo.usp_Portal_ClarityConexionGuardar'] = p => {
    conexiones.set(p.clienteId, { clienteId: p.clienteId, tokenEnc: p.tokenEnc, proyectoId: p.proyectoId, estado: 'activa', ultimoError: null, ultimaFecha: null, ultimaSync: null, fechaAlta: new Date() });
    return filas([]);
  };
  spFalsos['dbo.usp_Portal_ClarityConexionCambiar'] = p => {
    if (p.accion === 'desconectar') conexiones.delete(p.clienteId);
    else if (conexiones.has(p.clienteId)) Object.assign(conexiones.get(p.clienteId), { estado: p.accion, ultimoError: p.ultimoError, ultimaSync: new Date() });
    return filas([]);
  };
  spFalsos['dbo.usp_Portal_ClarityDiarioGuardar'] = p => {
    const fecha = typeof p.fecha === 'string' ? p.fecha : iso(p.fecha);
    for (let i = diario.length - 1; i >= 0; i--) if (diario[i].clienteId === p.clienteId && diario[i].fecha === fecha) diario.splice(i, 1);
    for (const f of JSON.parse(p.filas)) diario.push({ clienteId: p.clienteId, fecha, dias: p.dias, ...f });
    const c = conexiones.get(p.clienteId);
    if (c) Object.assign(c, { ultimaFecha: new Date(`${fecha}T00:00:00Z`), ultimaSync: new Date(), estado: 'activa', ultimoError: null });
    return filas([]);
  };

  const sum = (arr, k) => arr.reduce((a, f) => a + (f[k] || 0), 0);
  const scroll = arr => { const con = arr.filter(f => f.scrollProm != null); const w = sum(con, 'sesiones'); return w ? con.reduce((a, f) => a + f.scrollProm * f.sesiones, 0) / w : null; };
  const senales = arr => sum(arr, 'conDeadClick') + sum(arr, 'conRageClick') + sum(arr, 'conQuickback') + sum(arr, 'conErrorClick');
  const SUMAS = ['sesiones', 'sesionesBot', 'tiempoTotalSeg', 'tiempoActivoSeg', 'conDeadClick', 'conRageClick', 'conQuickback', 'conExcessiveScroll', 'conScriptError', 'conErrorClick'];
  const agrupar = (arr, clave) => { const m = new Map(); for (const f of arr) { if (!m.has(f[clave])) m.set(f[clave], []); m.get(f[clave]).push(f); } return m; };

  spFalsos['dbo.usp_Portal_ClarityResumen'] = p => {
    const desde = typeof p.desde === 'string' ? p.desde : iso(p.desde);
    const hasta = typeof p.hasta === 'string' ? p.hasta : iso(p.hasta);
    const del = diario.filter(f => f.clienteId === p.clienteId && f.fecha >= desde && f.fecha <= hasta);
    const dev = del.filter(f => f.dimension === 'Device');
    const fechas = [...new Set(dev.map(f => f.fecha))].sort();
    const tot = [{ fotos: fechas.length, primera: fechas[0] || null, ultima: fechas[fechas.length - 1] || null, scrollProm: scroll(dev), ...Object.fromEntries(SUMAS.map(k => [k, dev.length ? sum(dev, k) : null])) }];
    const urls = [...agrupar(del.filter(f => f.dimension === 'URL'), 'valor')].map(([valor, a]) => ({ valor, scrollProm: scroll(a), ...Object.fromEntries(SUMAS.map(k => [k, sum(a, k)])) }))
      .sort((a, b) => b.sesiones - a.sesiones).slice(0, 200);
    const cortes = ['Channel', 'Device'].flatMap(d => [...agrupar(del.filter(f => f.dimension === d), 'valor')]
      .map(([valor, a]) => ({ dimension: d, valor, sesiones: sum(a, 'sesiones'), senales: senales(a) })).sort((a, b) => b.sesiones - a.sesiones));
    const porDia = fechas.map(f => { const a = dev.filter(x => x.fecha === f); return { fecha: f, dias: Math.max(...a.map(x => x.dias)), sesiones: sum(a, 'sesiones'), senales: senales(a) }; });
    return { recordset: tot, recordsets: [tot, urls, cortes, porDia], rowsAffected: [1] };
  };

  // Data Export API falsa.
  global.__clarityLlamadas = 0;
  const previo = global.fetch;
  global.fetch = async (url, init = {}) => {
    const u = String(url);
    if (!u.startsWith('https://www.clarity.ms/export-data/')) return previo(url, init);
    global.__clarityLlamadas++;
    const token = String(init.headers?.Authorization || '').replace(/^Bearer /, '');
    if (token.includes('malo')) return new Response('{"message":"Unauthorized"}', { status: 401, headers: { 'Content-Type': 'application/json' } });
    if (token.includes('limite')) return new Response('{"message":"Exceeded daily limit"}', { status: 429, headers: { 'Content-Type': 'application/json' } });
    const corte = new URL(u).searchParams.get('dimension1');
    const clave = corte === 'URL' ? 'Url' : corte || 'Total';
    const valores = corte === 'URL' ? ['https://otra.com/', 'https://otra.com/producto?utm_source=ig', 'https://otra.com/producto'] : corte === 'Device' ? ['Mobile', 'PC'] : ['Social', 'Direct'];
    const info = fn => valores.map((v, i) => ({ ...fn(i), [clave]: v }));
    const datos = [
      { metricName: 'Traffic', information: info(i => ({ totalSessionCount: String(80 - i * 20), totalBotSessionCount: '2', distinctUserCount: String(70 - i * 20), pagesPerSessionPercentage: 1.8 })) },
      { metricName: 'ScrollDepth', information: info(i => ({ averageScrollDepth: 40 + i * 10 })) },
      { metricName: 'EngagementTime', information: info(i => ({ totalTime: String(4000 - i * 500), activeTime: String(2000 - i * 300) })) },
      { metricName: 'RageClickCount', information: info(i => ({ sessionsCount: String(80 - i * 20), sessionsWithMetricPercentage: i === 1 ? 25 : 2, subTotal: '5' })) },
      { metricName: 'DeadClickCount', information: info(i => ({ sessionsCount: String(80 - i * 20), sessionsWithMetricPercentage: 5, subTotal: '3' })) },
    ];
    return new Response(JSON.stringify(datos), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
};
