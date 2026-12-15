const crypto = require('crypto');
const config = require('../config');
const { ejecutarBot, sql } = require('./db');
const { cifrar } = require('./cryptoService');
const meta = require('./metaService');
const carritos = require('./carritoService');
const seguimientos = require('./seguimientoService');

// WhatsApp de cada Cliente conectado desde el portal con el Embedded Signup de
// Meta (botón "Conectar WhatsApp"): canje del código por el token del negocio,
// suscripción de la WABA, registro del número y plantillas del sistema creadas
// solas. Ver docs/FUNCIONES.md › WhatsApp en un click.

const IDIOMA = 'es_AR';
const ES_ID = /^\d{5,30}$/;

// Plantillas que usa el portal/bot. Se crean solas al conectar (Meta las revisa;
// suelen aprobarse en minutos). Nombres = los defaults de CarritosConfig /
// SeguimientoConfig, así no hay que configurar nada.
function plantillasSistema(cliente, baseUrl) {
  const tienda = cliente?.razonSocial || 'Mi Tienda';
  const P = seguimientos.PLANTILLAS;
  return [
    {
      clave: 'alerta',
      nombre: 'alerta_revision',
      titulo: 'Aviso de atención humana',
      uso: 'Te avisa a tu WhatsApp personal cuando un cliente pide hablar con una persona (aunque hayan pasado más de 24 h).',
      categoria: 'UTILITY',
      cuerpo: '⚠️ Atención humana: el cliente {{1}} {{2}}.\n\nEl asistente quedó pausado en ese chat. Respondele desde el portal y volvé a activarlo cuando termines.',
      ejemplos: ['+5491122334455', 'pidió hablar con una persona'],
    },
    {
      clave: 'carrito',
      nombre: 'carrito_abandonado',
      titulo: 'Carrito abandonado',
      uso: 'Le recuerda al comprador que dejó una compra sin terminar en tu tienda.',
      categoria: carritos.PLANTILLA.categoria,
      cuerpo: carritos.PLANTILLA.cuerpo,
      ejemplos: ['María', tienda, 'https://mitienda.com/checkouts/ejemplo/recover'],
    },
    {
      clave: 'compra',
      nombre: 'compra_confirmada',
      titulo: 'Compra confirmada',
      uso: 'Gracias por la compra + link para seguir el envío.',
      categoria: P.compra.categoria,
      cuerpo: P.compra.cuerpo,
      ejemplos: P.compra.ejemplos(tienda, `${baseUrl}/seguimiento/Ab12Cd34Ef56Gh78Ij90Kl12`),
    },
    {
      clave: 'novedad',
      nombre: 'novedad_envio',
      titulo: 'Novedad del envío',
      uso: 'Avisa cuando el pedido se despacha, está en camino o se entregó.',
      categoria: P.novedad.categoria,
      cuerpo: P.novedad.cuerpo,
      ejemplos: P.novedad.ejemplos(tienda, `${baseUrl}/seguimiento/Ab12Cd34Ef56Gh78Ij90Kl12`),
    },
  ];
}

async function leer(clienteId) {
  const r = await ejecutarBot('dbo.usp_Portal_WhatsAppConexionObtener', { clienteId: [sql.Int, clienteId] });
  return r.recordset[0] ?? null;
}

// Lo que ve la pantalla (nunca el token).
async function estado(clienteId) {
  const c = await leer(clienteId);
  const conexion = c?.phoneNumberId || c?.wabaId ? {
    telefono: c.telefono || null,
    nombreVerificado: c.nombreVerificado || null,
    wabaId: c.wabaId || null,
    estado: c.propia ? c.estado : 'conectado',
    calidad: c.calidad || null,
    ultimoError: c.ultimoError || null,
    propia: Boolean(c.propia),
    coexistencia: Boolean(c.coexistencia),
    conectadoEn: c.conectadoEn || null,
  } : null;
  return {
    configurado: meta.signupConfigurado(),
    appId: config.meta.appId || null,
    configId: config.meta.whatsappConfigId || null,
    apiVersion: config.meta.apiVersion,
    // Sin TOKEN_ENC_KEY (la misma en el bot) el bot no puede leer el token propio y usa el global.
    faltaClave: !config.shopify.tokenEncKey,
    conexion,
  };
}

class ErrorConexion extends Error {}

// Termina el Embedded Signup. code: el de FB.login (dura 30 s); wabaId y
// phoneNumberId: los que manda Meta por postMessage al terminar.
// coexistencia: el número sigue usándose en la app WhatsApp Business (no se registra).
async function conectar(clienteId, { code, wabaId, phoneNumberId, coexistencia = false }, { usuario, cliente, baseUrl }) {
  if (typeof code !== 'string' || code.length < 10 || code.length > 2000) throw new ErrorConexion('Meta No Devolvió El Permiso: Probá De Nuevo');
  if (!ES_ID.test(String(wabaId)) || !ES_ID.test(String(phoneNumberId))) throw new ErrorConexion('Faltan Los Datos De Tu Número: Elegí Un Número En La Ventana De Meta');

  let token;
  try {
    token = await meta.canjearCodigoSignup(code);
  } catch (err) {
    console.warn('[whatsapp] Canje del código falló:', err.message);
    throw new ErrorConexion('Meta Rechazó La Conexión (El Permiso Vence En 30 Segundos): Probá De Nuevo');
  }

  // Con el token del negocio: si no ve el número, el código no es de esta cuenta.
  let numero;
  try {
    numero = await meta.datosNumero(phoneNumberId, token);
  } catch (err) {
    console.warn('[whatsapp] No se pudo leer el número:', err.message);
    throw new ErrorConexion('No Pudimos Leer Tu Número De WhatsApp: Probá De Nuevo');
  }
  try {
    await meta.suscribirWaba(wabaId, token);
  } catch (err) {
    console.warn('[whatsapp] Suscripción falló:', err.message);
    throw new ErrorConexion('Meta No Nos Dejó Recibir Tus Mensajes: Probá De Nuevo');
  }

  // Registro en la Cloud API (no para coexistencia: el número sigue en la app).
  let estadoConexion = 'conectado';
  let ultimoError = null;
  let pin = null;
  if (!coexistencia) {
    pin = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    try {
      await meta.registrarNumero(phoneNumberId, pin, token);
    } catch (err) {
      console.warn('[whatsapp] Registro del número falló:', err.message);
      estadoConexion = 'pendiente';
      ultimoError = String(err.message).slice(0, 1000);
      pin = null;
    }
  }

  const telefono = String(numero.display_phone_number || '').replace(/\D/g, '').slice(0, 20) || null;
  try {
    await ejecutarBot('dbo.usp_Portal_WhatsAppConexionGuardar', {
      clienteId: [sql.Int, clienteId],
      wabaId: [sql.NVarChar(50), String(wabaId)],
      phoneNumberId: [sql.NVarChar(50), String(phoneNumberId)],
      telefono: [sql.NVarChar(20), telefono],
      nombreVerificado: [sql.NVarChar(200), numero.verified_name ? String(numero.verified_name).slice(0, 200) : null],
      tokenEnc: [sql.NVarChar(1000), cifrar(token)],
      pinEnc: [sql.NVarChar(200), pin ? cifrar(pin) : null],
      estado: [sql.NVarChar(20), estadoConexion],
      calidad: [sql.NVarChar(20), numero.quality_rating || null],
      ultimoError: [sql.NVarChar(1000), ultimoError],
      coexistencia: [sql.Bit, Boolean(coexistencia)],
      conectadoPor: [sql.NVarChar(200), usuario || null],
    });
  } catch (err) {
    if (err.number === 50001) throw new ErrorConexion('Ese Número Ya Está Conectado A Otro Negocio');
    if (err.number === 50002) throw new ErrorConexion('Ese Teléfono Ya Está Cargado En Otro Negocio');
    throw err;
  }
  meta.olvidarToken(wabaId);

  // Las plantillas del sistema, en segundo plano (Meta tarda en revisarlas).
  crearPlantillasSistema(clienteId, { cliente, baseUrl, wabaId: String(wabaId) })
    .catch(err => console.error('[whatsapp] Plantillas del sistema:', err.message));

  return { estado: estadoConexion, telefono, ultimoError };
}

// Crea las plantillas del sistema que falten en la WABA. Devuelve { creadas, fallidas }.
async function crearPlantillasSistema(clienteId, { cliente, baseUrl, wabaId }) {
  const waba = wabaId || (await leer(clienteId))?.wabaId;
  if (!waba) throw new ErrorConexion('Primero Conectá Tu WhatsApp');
  const existentes = new Set((await meta.listarPlantillas(waba)).map(t => t.nombre));
  const creadas = [];
  const fallidas = [];
  for (const p of plantillasSistema(cliente, baseUrl)) {
    if (!existentes.has(p.nombre)) {
      try {
        await meta.crearPlantilla(waba, { nombre: p.nombre, idioma: IDIOMA, categoria: p.categoria, cuerpo: p.cuerpo, ejemplos: p.ejemplos });
        creadas.push(p.nombre);
      } catch (err) {
        fallidas.push({ nombre: p.nombre, error: err.message });
        continue;
      }
    }
    if (p.clave === 'alerta') {
      await ejecutarBot('dbo.usp_Portal_WhatsAppConexionAlerta', {
        clienteId: [sql.Int, clienteId], plantilla: [sql.NVarChar(512), p.nombre], idioma: [sql.NVarChar(10), IDIOMA],
      }).catch(err => console.error('[whatsapp] No se pudo guardar la plantilla de alertas:', err.message));
    }
  }
  if (fallidas.length) console.warn(`[whatsapp] Cliente ${clienteId}: no se crearon ${fallidas.map(f => `${f.nombre} (${f.error})`).join(', ')}`);
  return { creadas, fallidas };
}

// ── Plantillas propias (página Plantillas) ──────────────────────────────────

const CATEGORIAS = new Set(['MARKETING', 'UTILITY']);
const IDIOMAS = new Set(['es_AR', 'es', 'es_MX', 'es_ES', 'en_US', 'pt_BR']);

// Valida lo que arma el usuario antes de mandarlo a Meta (mensajes claros en vez
// de los errores en inglés de la API). Devuelve { datos } o { error }.
function validarPlantilla(body) {
  const nombre = String(body.nombre || '').trim().toLowerCase().replace(/\s+/g, '_');
  if (!/^[a-z0-9_]{1,60}$/.test(nombre)) return { error: 'El Nombre Va En Minúsculas, Sin Espacios Ni Acentos (Ej: promo_verano)' };
  const categoria = String(body.categoria || '').toUpperCase();
  if (!CATEGORIAS.has(categoria)) return { error: 'Elegí Si Es De Marketing O De Utilidad' };
  const idioma = IDIOMAS.has(body.idioma) ? body.idioma : IDIOMA;
  const cuerpo = String(body.cuerpo || '').trim();
  if (!cuerpo) return { error: 'Escribí El Mensaje' };
  if (cuerpo.length > 1024) return { error: 'El Mensaje Puede Tener Hasta 1024 Caracteres' };
  const vars = [...cuerpo.matchAll(/\{\{(\d+)\}\}/g)].map(m => Number(m[1]));
  const distintas = [...new Set(vars)].sort((a, b) => a - b);
  if (distintas.some((n, i) => n !== i + 1)) return { error: 'Las Variables Van En Orden: {{1}}, {{2}}, {{3}}…' };
  if (/^\s*\{\{\d+\}\}/.test(cuerpo) || /\{\{\d+\}\}[\s.!?]*$/.test(cuerpo)) return { error: 'El Mensaje No Puede Empezar Ni Terminar Con Una Variable' };
  const ejemplos = Array.isArray(body.ejemplos) ? body.ejemplos.map(e => String(e || '').trim().slice(0, 200)) : [];
  if (distintas.length && (ejemplos.length < distintas.length || ejemplos.slice(0, distintas.length).some(e => !e))) {
    return { error: 'Completá Un Ejemplo Para Cada Variable (Meta Los Pide Para Aprobarla)' };
  }
  const encabezado = String(body.encabezado || '').trim();
  if (encabezado.length > 60 || /\{\{/.test(encabezado)) return { error: 'El Título Puede Tener Hasta 60 Caracteres Y Sin Variables' };
  const pie = String(body.pie || '').trim();
  if (pie.length > 60) return { error: 'El Pie Puede Tener Hasta 60 Caracteres' };
  const botones = [];
  for (const b of Array.isArray(body.botones) ? body.botones.slice(0, 3) : []) {
    const texto = String(b?.texto || '').trim();
    if (!texto) continue;
    if (texto.length > 25) return { error: 'El Texto De Cada Botón Puede Tener Hasta 25 Caracteres' };
    if (b.tipo === 'URL') {
      const url = String(b.url || '').trim();
      if (!/^https:\/\/[^\s]+$/i.test(url) || url.length > 2000) return { error: 'El Link Del Botón Tiene Que Empezar Con https://' };
      botones.push({ tipo: 'URL', texto, url });
    } else if (b.tipo === 'FLOW') {
      const flowId = String(b.flowId || '').trim();
      if (!ES_ID.test(flowId)) return { error: 'Elegí El Formulario Que Abre El Botón' };
      botones.push({ tipo: 'FLOW', texto, flowId });
    } else {
      botones.push({ tipo: 'QUICK_REPLY', texto });
    }
  }
  // Meta no deja mezclar el botón de formulario con otros: va solo.
  if (botones.some(b => b.tipo === 'FLOW') && botones.length > 1) return { error: 'El Botón De Formulario Va Solo, Sin Otros Botones' };
  return { datos: { nombre, categoria, idioma, cuerpo, ejemplos: ejemplos.slice(0, distintas.length), encabezado: encabezado || null, pie: pie || null, botones } };
}

// Errores frecuentes de Meta al crear, en criollo.
function mensajeErrorPlantilla(err) {
  const m = String(err.message || '');
  if (/already exists|ya existe|duplicate/i.test(m) || err.subcodigo === 2388023 || err.subcodigo === 2388024) return 'Ya Existe Una Plantilla Con Ese Nombre: Usá Otro';
  if (/being deleted|se está eliminando/i.test(m)) return 'Ese Nombre Se Borró Hace Poco: Meta No Deja Reusarlo Por 4 Semanas, Usá Otro';
  return `Meta Rechazó La Plantilla: ${m.slice(0, 200)}`;
}

module.exports = {
  ErrorConexion,
  estado,
  leer,
  conectar,
  crearPlantillasSistema,
  plantillasSistema,
  validarPlantilla,
  mensajeErrorPlantilla,
  IDIOMA,
};
