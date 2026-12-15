const crypto = require('crypto');
const forge = require('node-forge');
const QRCode = require('qrcode');
const { ejecutar, sql } = require('./db');
const { cifrar, descifrar } = require('./cryptoService');
const afip = require('./afipService');
const { conNombres, idsPorNombre } = require('./chatService');

// Facturación electrónica de las ventas del Cliente a ARCA (docs/FUNCIONES.md ›
// Facturas). Misma lógica que ServicioFacturacion de AguirreSRL (una factura por
// venta, Pendiente antes de pedir el CAE, recuperación con FECompConsultar,
// reintento por 10016, Nota de Crédito contra la factura), con la configuración y
// el certificado de cada Cliente.

const CONDICION_EMISOR = { RI: 'Responsable Inscripto', MONO: 'Monotributo', EX: 'IVA Exento' };
// CondicionIVAReceptorId de ARCA (las que se usan para vender).
const CONDICIONES_RECEPTOR = [
  { id: 5, nombre: 'Consumidor Final' },
  { id: 1, nombre: 'Responsable Inscripto' },
  { id: 6, nombre: 'Monotributo' },
  { id: 13, nombre: 'Monotributista Social' },
  { id: 4, nombre: 'IVA Exento' },
  { id: 7, nombre: 'Sujeto No Categorizado' },
  { id: 15, nombre: 'IVA No Alcanzado' },
];
const DOCUMENTOS = [{ id: 99, nombre: 'Sin identificar' }, { id: 96, nombre: 'DNI' }, { id: 80, nombre: 'CUIT' }, { id: 86, nombre: 'CUIL' }];
const ALICUOTAS = { 0: 3, 2.5: 9, 5: 8, 10.5: 4, 21: 5, 27: 6 };
// Desde este total una factura a consumidor final tiene que identificar al comprador
// (RG 5700/2025: $10.000.000). Se puede cambiar sin deploy de código con ARCA_LIMITE_CF.
const LIMITE_CF_ANONIMO = Number(process.env.ARCA_LIMITE_CF) || 10000000;

const soloNumeros = v => String(v ?? '').replace(/\D/g, '');
const numeroComprobante = (pv, n) => `${String(pv).padStart(5, '0')}-${String(n).padStart(8, '0')}`;
const hoyArgentina = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const redondear = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

function cuitValido(cuit) {
  const c = soloNumeros(cuit);
  if (c.length !== 11) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const suma = pesos.reduce((s, p, i) => s + p * Number(c[i]), 0);
  let dv = 11 - (suma % 11);
  if (dv === 11) dv = 0;
  if (dv === 10) dv = 9;
  return dv === Number(c[10]);
}

function nombreComprobante(tipo, letra) {
  return `${tipo === 'NotaDeCredito' ? 'Nota de Crédito' : 'Factura'} ${letra}`;
}

// ── Configuración ───────────────────────────────────────────────────────────

async function leerConfigCruda(clienteId) {
  const r = await ejecutar('dbo.usp_Portal_FacturacionConfigObtener', { clienteId: [sql.Int, clienteId] });
  return r.recordset[0] || null;
}

function certificadoInfo(pem) {
  const cert = forge.pki.certificateFromPem(pem);
  const attr = n => cert.subject.getField(n)?.value || null;
  return {
    sujeto: [attr('CN'), attr('O')].filter(Boolean).join(' · ') || 'Certificado de ARCA',
    serie: attr('serialName') || cert.subject.attributes.find(a => a.type === '2.5.4.5')?.value || null,
    vence: cert.validity.notAfter,
    emisor: cert.issuer.getField('CN')?.value || null,
    cert,
  };
}

// Lo que ve la pantalla (nunca la clave ni el certificado).
function configPublica(f) {
  const dias = f?.certVence ? Math.floor((new Date(f.certVence).getTime() - Date.now()) / 86400000) : null;
  return {
    razonSocial: f?.razonSocial || '',
    cuit: f?.cuit || soloNumeros(f?.cuitCliente) || '',
    puntoVenta: f?.puntoVenta || null,
    entorno: f?.entorno || 'Homologacion',
    condicionIva: f?.condicionIva || 'MONO',
    concepto: f?.concepto || 1,
    alicuotaIva: f?.alicuotaIva != null ? Number(f.alicuotaIva) : 21,
    habilitada: Boolean(f?.habilitada),
    certificado: f?.certificado ? { sujeto: f.certSujeto, vence: f.certVence, dias } : null,
    csrPendiente: Boolean(f?.csrPendiente),
    // ryu = factura con el certificado de Ryu Hub (el Cliente le delega el servicio); propio = subió el suyo.
    modo: f?.certificado ? 'propio' : 'ryu',
    ryu: afip.plataforma(),
    actualizado: f?.actualizado || null,
    actualizadoPor: f?.actualizadoPor || null,
  };
}

async function obtenerConfig(clienteId) {
  return configPublica(await leerConfigCruda(clienteId));
}

async function guardarConfig(clienteId, datos, por) {
  await ejecutar('dbo.usp_Portal_FacturacionConfigGuardar', {
    clienteId: [sql.Int, clienteId],
    cuit: [sql.VarChar(11), datos.cuit],
    puntoVenta: [sql.Int, datos.puntoVenta],
    entorno: [sql.VarChar(15), datos.entorno],
    condicionIva: [sql.VarChar(4), datos.condicionIva],
    concepto: [sql.Int, datos.concepto],
    alicuotaIva: [sql.Decimal(5, 2), datos.alicuotaIva],
    habilitada: [sql.Bit, datos.habilitada],
    por: [sql.NVarChar(200), por],
  });
  afip.olvidarTickets(clienteId);
}

// Valida lo que llega del formulario. { ok, datos } | { ok: false, mensaje }
function validarConfig(body) {
  const cuit = soloNumeros(body.cuit);
  const puntoVenta = Number(body.puntoVenta);
  const entorno = body.entorno === 'Produccion' ? 'Produccion' : 'Homologacion';
  const condicionIva = CONDICION_EMISOR[body.condicionIva] ? body.condicionIva : null;
  const concepto = [1, 2, 3].includes(Number(body.concepto)) ? Number(body.concepto) : null;
  const alicuotaIva = Number(body.alicuotaIva);
  if (!cuitValido(cuit)) return { ok: false, mensaje: 'Revisá El CUIT: No Es Válido' };
  if (!Number.isInteger(puntoVenta) || puntoVenta < 1 || puntoVenta > 99998) return { ok: false, mensaje: 'Revisá El Punto De Venta' };
  if (!condicionIva) return { ok: false, mensaje: 'Elegí Tu Condición Frente Al IVA' };
  if (!concepto) return { ok: false, mensaje: 'Elegí Qué Vendés' };
  if (condicionIva === 'RI' && ALICUOTAS[alicuotaIva] == null) return { ok: false, mensaje: 'Elegí La Alícuota De IVA' };
  return {
    ok: true,
    datos: { cuit, puntoVenta, entorno, condicionIva, concepto, alicuotaIva: condicionIva === 'RI' ? alicuotaIva : 0, habilitada: body.habilitada === true },
  };
}

// ── Certificado ─────────────────────────────────────────────────────────────

// Genera la clave privada y el pedido de certificado (CSR) que el Cliente sube en
// ARCA › Administración de Certificados Digitales. La clave queda cifrada acá y
// nunca sale; cuando vuelve con el .crt, se aparean.
async function generarCsr(clienteId, alias, por) {
  const f = await leerConfigCruda(clienteId);
  const cuit = f?.cuit || soloNumeros(f?.cuitCliente);
  if (!cuitValido(cuit)) throw new afip.AfipError('Primero guardá el CUIT en la configuración');
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const clavePem = privateKey.export({ type: 'pkcs1', format: 'pem' });
  const clave = forge.pki.privateKeyFromPem(clavePem);
  const csr = forge.pki.createCertificationRequest();
  csr.publicKey = forge.pki.setRsaPublicKey(clave.n, clave.e);
  csr.setSubject([
    { shortName: 'C', value: 'AR' },
    { shortName: 'O', value: String(f?.razonSocial || 'Ryu Hub').slice(0, 60) },
    { shortName: 'CN', value: alias },
    { type: '2.5.4.5', value: `CUIT ${cuit}` },
  ]);
  csr.sign(clave, forge.md.sha256.create());
  const csrPem = forge.pki.certificationRequestToPem(csr);
  await ejecutar('dbo.usp_Portal_FacturacionCertificadoGuardar', {
    clienteId: [sql.Int, clienteId],
    accion: [sql.VarChar(12), 'csr'],
    clave: [sql.NVarChar(sql.MAX), cifrar(clavePem)],
    csr: [sql.NVarChar(sql.MAX), csrPem],
    por: [sql.NVarChar(200), por],
  });
  afip.olvidarTickets(clienteId);
  return csrPem;
}

async function csrPendiente(clienteId) {
  const f = await leerConfigCruda(clienteId);
  return f?.csrPendiente || null;
}

function aPem(buffer) {
  const t = buffer.toString('utf8');
  if (/-----BEGIN CERTIFICATE-----/.test(t)) return t;
  // .crt en DER (binario)
  const cert = forge.pki.certificateFromAsn1(forge.asn1.fromDer(buffer.toString('binary')));
  return forge.pki.certificateToPem(cert);
}

const mismaClave = (cert, clave) => cert.publicKey.n.equals(clave.n) && cert.publicKey.e.equals(clave.e);

/**
 * Sube el certificado: el .crt de ARCA (con la clave generada acá o un .key propio)
 * o un .pfx/.p12 con su contraseña. Devuelve la config pública.
 */
async function subirCertificado(clienteId, { crt, key, pfx, password }, por) {
  let certPem;
  let clavePem = null;
  try {
    if (pfx) {
      const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(pfx.toString('binary')), password || '');
      const certBag = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag]?.[0];
      const keyBag = (p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || [])[0]
        || (p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || [])[0];
      if (!certBag || !keyBag) throw new Error('el .pfx no trae el certificado y la clave');
      certPem = forge.pki.certificateToPem(certBag.cert);
      clavePem = forge.pki.privateKeyToPem(keyBag.key);
    } else {
      certPem = aPem(crt);
      if (key) clavePem = forge.pki.privateKeyToPem(forge.pki.privateKeyFromPem(key.toString('utf8')));
    }
  } catch (err) {
    throw new afip.AfipError(/Invalid password|MAC/i.test(err.message) ? 'La contraseña del .pfx no es correcta' : `No pudimos leer el archivo: ${err.message}`);
  }

  const info = certificadoInfo(certPem);
  const f = await leerConfigCruda(clienteId);
  if (!clavePem) {
    if (!f?.clave) throw new afip.AfipError('Falta la clave privada: generá el pedido acá o subí también el .key');
    clavePem = descifrar(f.clave);
  }
  if (!mismaClave(info.cert, forge.pki.privateKeyFromPem(clavePem))) {
    throw new afip.AfipError('Ese certificado no corresponde a la clave: subí el .crt que ARCA generó con el último pedido');
  }
  if (info.vence.getTime() < Date.now()) throw new afip.AfipError('Ese certificado ya venció: generá uno nuevo en ARCA');
  const cuitCert = soloNumeros(info.serie);
  if (f?.cuit && cuitCert && cuitCert !== f.cuit) throw new afip.AfipError(`El certificado es del CUIT ${cuitCert}, no del ${f.cuit} de la configuración`);

  await ejecutar('dbo.usp_Portal_FacturacionCertificadoGuardar', {
    clienteId: [sql.Int, clienteId],
    accion: [sql.VarChar(12), 'certificado'],
    certificado: [sql.NVarChar(sql.MAX), cifrar(certPem)],
    clave: [sql.NVarChar(sql.MAX), cifrar(clavePem)],
    sujeto: [sql.NVarChar(300), info.sujeto.slice(0, 300)],
    vence: [sql.DateTime2, info.vence],
    por: [sql.NVarChar(200), por],
  });
  afip.olvidarTickets(clienteId);
  return obtenerConfig(clienteId);
}

async function borrarCertificado(clienteId, por) {
  await ejecutar('dbo.usp_Portal_FacturacionCertificadoGuardar', {
    clienteId: [sql.Int, clienteId], accion: [sql.VarChar(12), 'borrar'], por: [sql.NVarChar(200), por],
  });
  afip.olvidarTickets(clienteId);
}

// Configuración completa para emitir (con el certificado descifrado). Tira AfipError si falta algo.
async function configParaEmitir(clienteId, { exigirHabilitada = true } = {}) {
  const f = await leerConfigCruda(clienteId);
  if (!f?.cuit || !f?.puntoVenta) throw new afip.AfipError('Completá la configuración de facturación (CUIT y punto de venta)');
  if (exigirHabilitada && !f.habilitada) throw new afip.AfipError('La facturación está apagada: prendela en Configuración');
  const entorno = f.entorno === 'Produccion' ? 'Produccion' : 'Homologacion';
  let credenciales;
  if (f.certificado && f.clave) {
    // Certificado propio del Cliente.
    try {
      credenciales = { certificadoPem: descifrar(f.certificado), clavePem: descifrar(f.clave) };
    } catch {
      throw new afip.AfipError('No se pudo leer el certificado guardado: volvé a subirlo');
    }
  } else {
    // Lo normal: el de Ryu Hub, con el CUIT del Cliente como representado.
    credenciales = afip.credencialesPlataforma(entorno);
    if (!credenciales) {
      throw new afip.AfipError(`Ryu Hub todavía no tiene activa la facturación de ${entorno === 'Produccion' ? 'producción' : 'prueba'}: escribinos y lo resolvemos`);
    }
  }
  return {
    clienteId,
    cuit: f.cuit,
    puntoVenta: f.puntoVenta,
    entorno,
    condicionIva: f.condicionIva,
    concepto: f.concepto,
    alicuotaIva: Number(f.alicuotaIva),
    credenciales,
  };
}

// Estado del servicio: configuración, certificado, servidores de ARCA y login.
async function estado(clienteId) {
  const config = await obtenerConfig(clienteId);
  const r = { config, servidores: null, login: null };
  try {
    const s = await afip.dummy(config.entorno);
    r.servidores = { ok: s.app === 'OK' && s.base === 'OK' && s.autenticacion === 'OK', ...s };
  } catch (err) {
    r.servidores = { ok: false, error: err.message };
  }
  if (config.cuit && config.puntoVenta) {
    try {
      const cfg = await configParaEmitir(clienteId, { exigirHabilitada: false });
      const t = await afip.ticket(clienteId, cfg.entorno, cfg.credenciales);
      const ultimo = await afip.ultimoAutorizado(cfg.entorno, t, cfg.cuit, cfg.puntoVenta, codigoFactura(cfg.condicionIva, 'B'));
      r.login = { ok: true, hasta: t.expiraUtc, ultimo, modo: config.modo };
    } catch (err) {
      r.login = { ok: false, error: err.message };
    }
  }
  return r;
}

// ── Armado del comprobante ──────────────────────────────────────────────────

function codigoFactura(condicionEmisor, letra) {
  if (condicionEmisor !== 'RI') return 11;
  return letra === 'A' ? 1 : 6;
}
const codigoNota = letra => (letra === 'A' ? 3 : letra === 'B' ? 8 : 13);

// Receptor del body: { docTipo, docNumero, condicionIva, nombre }. Por defecto consumidor final anónimo.
function normalizarReceptor(r = {}, nombrePorDefecto = null) {
  const docTipo = DOCUMENTOS.some(d => d.id === Number(r.docTipo)) ? Number(r.docTipo) : 99;
  const docNumero = docTipo === 99 ? '0' : soloNumeros(r.docNumero).slice(0, 11);
  const condicionIva = CONDICIONES_RECEPTOR.some(c => c.id === Number(r.condicionIva)) ? Number(r.condicionIva) : 5;
  const nombre = String(r.nombre || nombrePorDefecto || '').trim().slice(0, 200) || (docTipo === 99 ? 'Consumidor Final' : '');
  return { docTipo, docNumero, condicionIva, nombre };
}

/**
 * Letra, importes y si se puede emitir. Emisor RI: A al Responsable Inscripto y al
 * Monotributista (con CUIT), B al resto. Monotributo / Exento: C, sin IVA.
 */
function armarDatos(cfg, total, receptor) {
  const d = { letra: 'C', codigo: 11, error: '' };
  const conFacturaA = [1, 6, 13].includes(receptor.condicionIva);
  if (cfg.condicionIva === 'RI') {
    d.letra = conFacturaA ? 'A' : 'B';
    d.codigo = codigoFactura('RI', d.letra);
  }
  if (d.letra === 'A' && (receptor.docTipo !== 80 || !cuitValido(receptor.docNumero))) {
    d.error = 'Para hacerle Factura A hay que cargar el CUIT del comprador';
  }
  if (receptor.docTipo === 80 && !cuitValido(receptor.docNumero)) d.error = 'El CUIT del comprador no es válido';
  if ((receptor.docTipo === 96) && !/^\d{7,8}$/.test(receptor.docNumero)) d.error = 'El DNI del comprador no es válido';
  if (receptor.docTipo === 99 && total >= LIMITE_CF_ANONIMO) {
    d.error = `Desde $${LIMITE_CF_ANONIMO.toLocaleString('es-AR')} ARCA pide identificar al comprador: cargale DNI o CUIT`;
  }
  if (cfg.condicionIva === 'RI') {
    const neto = redondear(total / (1 + cfg.alicuotaIva / 100));
    Object.assign(d, { neto, iva: redondear(total - neto), alicuotaIva: cfg.alicuotaIva, idAlicuotaIva: ALICUOTAS[cfg.alicuotaIva] });
  } else {
    Object.assign(d, { neto: redondear(total), iva: 0, alicuotaIva: 0, idAlicuotaIva: null });
  }
  return d;
}

async function leerVenta(clienteId, fuente, ref) {
  const r = await ejecutar('dbo.usp_Portal_FacturaVenta', {
    clienteId: [sql.Int, clienteId], fuente: [sql.VarChar(20), fuente], ref: [sql.NVarChar(60), ref],
  });
  const venta = r.recordsets[0]?.[0] || null;
  if (venta?.userId) await conNombres(clienteId, [venta], 'comprador');
  return { venta, comprobantes: r.recordsets[1] || [] };
}

function problemaVenta(venta) {
  if (!venta) return 'No encontramos esa venta';
  if (venta.cancelada) return 'La venta está cancelada';
  if ((venta.moneda || 'ARS') !== 'ARS') return `La venta es en ${venta.moneda}: por ahora solo se facturan ventas en pesos`;
  if (!(Number(venta.total) > 0)) return 'La venta no tiene importe para facturar';
  return '';
}

// Lo que muestra el modal antes de emitir.
async function previa(clienteId, fuente, ref, receptorBody) {
  const cfg = await configParaEmitir(clienteId, { exigirHabilitada: false });
  const { venta, comprobantes } = await leerVenta(clienteId, fuente, ref);
  const problema = problemaVenta(venta);
  const receptor = normalizarReceptor(receptorBody, venta?.comprador);
  const total = redondear(venta?.total || 0);
  const d = armarDatos(cfg, total, receptor);
  return {
    venta: venta && { fuente: venta.fuente, ref: venta.ref, numero: venta.numero, fecha: venta.fecha, total, moneda: venta.moneda, comprador: venta.comprador },
    receptor,
    comprobante: { nombre: nombreComprobante('Factura', d.letra), letra: d.letra, neto: d.neto, iva: d.iva, alicuotaIva: d.alicuotaIva, total },
    entorno: cfg.entorno,
    puntoVenta: cfg.puntoVenta,
    error: problema || d.error,
    comprobantes: comprobantes.map(filaPublica),
  };
}

// ── Emisión ─────────────────────────────────────────────────────────────────

// Un pedido de número a la vez por Cliente + punto de venta + tipo (el número es el último autorizado + 1).
const colas = new Map();
async function enCola(clave, fn) {
  const anterior = colas.get(clave) || Promise.resolve();
  let soltar;
  const actual = new Promise(r => { soltar = r; });
  colas.set(clave, anterior.then(() => actual));
  await anterior;
  try {
    return await fn();
  } finally {
    soltar();
    if (colas.get(clave) === actual) colas.delete(clave);
  }
}

const marcar = (clienteId, id, { numero, fecha, resultado, cae = null, caeVence = null, mensaje = null }) => ejecutar('dbo.usp_Portal_FacturaResultado', {
  clienteId: [sql.Int, clienteId],
  id: [sql.Int, id],
  numero: [sql.Int, numero],
  fecha: [sql.Date, fecha],
  resultado: [sql.VarChar(12), resultado],
  cae: [sql.VarChar(20), cae],
  caeVence: [sql.Date, caeVence],
  mensaje: [sql.NVarChar(1000), mensaje ? String(mensaje).slice(0, 1000) : null],
});

const aprobado = (id, tipo, letra, pv, numero, cae, mensaje = '') => ({
  resultado: 'aprobada', id, cae, mensaje,
  comprobante: `${nombreComprobante(tipo, letra)} ${numeroComprobante(pv, numero)}`,
});

// Una Pendiente: si ARCA la tiene (mismo importe y documento) queda Aprobada; si no, Rechazada (devuelve null).
async function recuperar(cfg, p) {
  const fechaHoy = hoyArgentina();
  if (!(p.numero > 0) || p.entorno !== cfg.entorno) {
    await marcar(cfg.clienteId, p.id, { numero: p.numero, fecha: p.fecha || fechaHoy, resultado: 'Rechazada', mensaje: 'Pendiente descartada: no llegó a ARCA' });
    return null;
  }
  const t = await afip.ticket(cfg.clienteId, cfg.entorno, cfg.credenciales);
  const c = await afip.consultar(cfg.entorno, t, cfg.cuit, p.puntoVenta, p.codigo, p.numero);
  if (c && c.cae && redondear(c.importeTotal) === redondear(p.importeTotal) && c.docNumero.replace(/^0+/, '') === String(p.docNumero).replace(/^0+/, '')) {
    await marcar(cfg.clienteId, p.id, { numero: p.numero, fecha: c.fecha || p.fecha, resultado: 'Aprobada', cae: c.cae, caeVence: c.caeVence, mensaje: 'Recuperada con FECompConsultar' });
    return aprobado(p.id, p.tipo, p.letra, p.puntoVenta, p.numero, c.cae, 'Estaba autorizada en ARCA');
  }
  await marcar(cfg.clienteId, p.id, { numero: p.numero, fecha: p.fecha || fechaHoy, resultado: 'Rechazada', mensaje: 'Pendiente descartada: ARCA no la autorizó' });
  return null;
}

async function emitirComprobante(cfg, comp, meta) {
  return enCola(`${cfg.clienteId}|${cfg.puntoVenta}|${comp.codigo}`, async () => {
    const t = await afip.ticket(cfg.clienteId, cfg.entorno, cfg.credenciales);
    let id = 0;
    let respuesta = null;
    // Segundo intento solo si otro servidor usó el mismo número (10016: no correlativo).
    for (let intento = 1; intento <= 2; intento++) {
      comp.numero = (await afip.ultimoAutorizado(cfg.entorno, t, cfg.cuit, cfg.puntoVenta, comp.codigo)) + 1;
      comp.fecha = hoyArgentina();
      if (!id) {
        try {
          const r = await ejecutar('dbo.usp_Portal_FacturaInsertar', {
            clienteId: [sql.Int, cfg.clienteId],
            fuente: [sql.VarChar(20), meta.fuente],
            ventaRef: [sql.NVarChar(60), meta.ref],
            ventaNumero: [sql.NVarChar(60), meta.numero || null],
            tipo: [sql.VarChar(15), meta.tipo],
            codigo: [sql.Int, comp.codigo],
            letra: [sql.Char(1), comp.letra],
            puntoVenta: [sql.Int, cfg.puntoVenta],
            numero: [sql.Int, comp.numero],
            fecha: [sql.Date, comp.fecha],
            importeTotal: [sql.Decimal(18, 2), comp.importeTotal],
            importeNeto: [sql.Decimal(18, 2), comp.importeNeto],
            importeIva: [sql.Decimal(18, 2), comp.importeIva],
            alicuotaIva: [sql.Decimal(5, 2), comp.alicuotaIva],
            concepto: [sql.Int, comp.concepto],
            docTipo: [sql.Int, comp.docTipo],
            docNumero: [sql.VarChar(20), comp.docNumero],
            condicionIvaReceptor: [sql.Int, comp.condicionIvaReceptor],
            receptor: [sql.NVarChar(200), meta.receptor || null],
            entorno: [sql.VarChar(15), cfg.entorno],
            facturaAsociadaId: [sql.Int, meta.facturaAsociadaId || null],
            usuario: [sql.NVarChar(200), meta.usuario || null],
          });
          id = r.recordset[0].id;
        } catch (err) {
          if (err.number === 2627 || err.number === 2601) return { resultado: 'rechazada', mensaje: 'Esa venta ya se está facturando: actualizá la pantalla' };
          throw err;
        }
      } else {
        await marcar(cfg.clienteId, id, { numero: comp.numero, fecha: comp.fecha, resultado: 'Pendiente' });
      }

      try {
        respuesta = await afip.solicitarCae(cfg.entorno, t, cfg.cuit, comp);
      } catch (err) {
        if (!(err instanceof afip.AfipError) || !err.sinRespuesta) {
          await marcar(cfg.clienteId, id, { numero: comp.numero, fecha: comp.fecha, resultado: 'Rechazada', mensaje: err.message });
          return { resultado: 'rechazada', id, mensaje: err.message };
        }
        // Sin respuesta: ARCA pudo haberla autorizado igual. Se consulta ese número.
        console.warn(`[facturas] ARCA no respondió el CAE del comprobante ${id}: ${err.message}`);
        let c = null;
        try { c = await afip.consultar(cfg.entorno, t, cfg.cuit, cfg.puntoVenta, comp.codigo, comp.numero); } catch { /* queda pendiente */ }
        if (c && c.cae && redondear(c.importeTotal) === redondear(comp.importeTotal)) {
          await marcar(cfg.clienteId, id, { numero: comp.numero, fecha: comp.fecha, resultado: 'Aprobada', cae: c.cae, caeVence: c.caeVence, mensaje: 'Recuperada con FECompConsultar' });
          return aprobado(id, meta.tipo, comp.letra, cfg.puntoVenta, comp.numero, c.cae);
        }
        await marcar(cfg.clienteId, id, { numero: comp.numero, fecha: comp.fecha, resultado: 'Pendiente', mensaje: `ARCA no respondió: ${err.message}` });
        return { resultado: 'pendiente', id, mensaje: 'ARCA no respondió. Quedó pendiente: reintentalo en unos minutos' };
      }

      if (respuesta.aprobado) {
        await marcar(cfg.clienteId, id, { numero: comp.numero, fecha: comp.fecha, resultado: 'Aprobada', cae: respuesta.cae, caeVence: respuesta.caeVence, mensaje: respuesta.observaciones.join(' | ') || null });
        return aprobado(id, meta.tipo, comp.letra, cfg.puntoVenta, comp.numero, respuesta.cae, respuesta.observaciones.join(' | '));
      }
      if (!respuesta.codigos.includes('10016')) break;
    }
    const motivo = respuesta?.mensajes || 'Sin detalle';
    await marcar(cfg.clienteId, id, { numero: comp.numero, fecha: comp.fecha, resultado: 'Rechazada', mensaje: motivo });
    console.warn(`[facturas] ARCA rechazó el comprobante ${id} (Cliente ${cfg.clienteId}): ${motivo}`);
    return { resultado: 'rechazada', id, mensaje: `ARCA lo rechazó: ${motivo}` };
  });
}

/**
 * Factura una venta. Nunca dos por venta: si ya tiene una aprobada la devuelve; si
 * quedó una pendiente, primero pregunta a ARCA si la autorizó.
 * @returns {{ resultado: 'aprobada'|'rechazada'|'pendiente', id?, comprobante?, cae?, mensaje }}
 */
async function facturarVenta(clienteId, { fuente, ref, receptor: receptorBody }, usuario) {
  try {
    const cfg = await configParaEmitir(clienteId);
    const { venta, comprobantes } = await leerVenta(clienteId, fuente, ref);
    const facturas = comprobantes.filter(c => c.tipo === 'Factura');
    const ya = facturas.find(c => c.resultado === 'Aprobada');
    if (ya) return aprobado(ya.id, ya.tipo, ya.letra, ya.puntoVenta, ya.numero, ya.cae, 'La venta ya estaba facturada');
    for (const p of facturas.filter(c => c.resultado === 'Pendiente')) {
      const r = await recuperar(cfg, p);
      if (r) return r;
    }
    const problema = problemaVenta(venta);
    if (problema) return { resultado: 'rechazada', mensaje: problema };

    const receptor = normalizarReceptor(receptorBody, venta.comprador);
    const total = redondear(venta.total);
    const d = armarDatos(cfg, total, receptor);
    if (d.error) return { resultado: 'rechazada', mensaje: d.error };
    return await emitirComprobante(cfg, {
      codigo: d.codigo, letra: d.letra, concepto: cfg.concepto,
      docTipo: receptor.docTipo, docNumero: receptor.docNumero, condicionIvaReceptor: receptor.condicionIva,
      importeTotal: total, importeNeto: d.neto, importeIva: d.iva, alicuotaIva: d.alicuotaIva, idAlicuotaIva: d.idAlicuotaIva,
    }, { tipo: 'Factura', fuente: venta.fuente, ref: venta.ref, numero: venta.numero, receptor: receptor.nombre, usuario });
  } catch (err) {
    if (err instanceof afip.AfipError) return { resultado: 'pendiente', mensaje: err.message };
    throw err;
  }
}

// Nota de Crédito por el total de una factura aprobada (la anula: la venta se puede volver a facturar).
async function anular(clienteId, facturaId, usuario) {
  try {
    const cfg = await configParaEmitir(clienteId);
    const f = await obtenerFila(clienteId, facturaId);
    if (!f || f.tipo !== 'Factura') return { resultado: 'rechazada', mensaje: 'No encontramos esa factura' };
    if (f.resultado === 'Anulada') return { resultado: 'rechazada', mensaje: 'Esa factura ya está anulada' };
    if (f.resultado !== 'Aprobada') return { resultado: 'rechazada', mensaje: 'Solo se anula una factura aprobada' };
    if (f.puntoVenta !== cfg.puntoVenta || f.entorno !== cfg.entorno) {
      return { resultado: 'rechazada', mensaje: 'La factura es de otro punto de venta o entorno: anulala desde ARCA' };
    }
    const { comprobantes } = await leerVenta(clienteId, f.fuente, f.ventaRef);
    const notas = comprobantes.filter(c => c.tipo === 'NotaDeCredito' && c.facturaAsociadaId === f.id);
    const yaNota = notas.find(c => c.resultado === 'Aprobada');
    if (yaNota) return aprobado(yaNota.id, yaNota.tipo, yaNota.letra, yaNota.puntoVenta, yaNota.numero, yaNota.cae, 'Ya estaba anulada');
    for (const p of notas.filter(c => c.resultado === 'Pendiente')) {
      const r = await recuperar(cfg, p);
      if (r) return r;
    }
    return await emitirComprobante(cfg, {
      codigo: codigoNota(f.letra), letra: f.letra, concepto: f.concepto,
      docTipo: f.docTipo, docNumero: f.docNumero, condicionIvaReceptor: f.condicionIvaReceptor,
      importeTotal: Number(f.importeTotal), importeNeto: Number(f.importeNeto), importeIva: Number(f.importeIva),
      alicuotaIva: Number(f.alicuotaIva), idAlicuotaIva: Number(f.importeIva) > 0 ? ALICUOTAS[Number(f.alicuotaIva)] : null,
      asociado: { codigo: f.codigo, puntoVenta: f.puntoVenta, numero: f.numero, fecha: new Date(f.fecha).toISOString().slice(0, 10) },
    }, { tipo: 'NotaDeCredito', fuente: f.fuente, ref: f.ventaRef, numero: f.ventaNumero, receptor: f.receptor, facturaAsociadaId: f.id, usuario });
  } catch (err) {
    if (err instanceof afip.AfipError) return { resultado: 'pendiente', mensaje: err.message };
    throw err;
  }
}

// Reintento desde la lista: vuelve a facturar la venta o a emitir la nota de crédito.
async function reintentar(clienteId, id, usuario) {
  const f = await obtenerFila(clienteId, id);
  if (!f) return { resultado: 'rechazada', mensaje: 'No encontramos ese comprobante' };
  if (f.tipo === 'NotaDeCredito') return anular(clienteId, f.facturaAsociadaId, usuario);
  return facturarVenta(clienteId, {
    fuente: f.fuente, ref: f.ventaRef,
    receptor: { docTipo: f.docTipo, docNumero: f.docNumero, condicionIva: f.condicionIvaReceptor, nombre: f.receptor },
  }, usuario);
}

// ── Listados y comprobante ──────────────────────────────────────────────────

function filaPublica(f) {
  return {
    id: f.id,
    fuente: f.fuente,
    ventaRef: f.ventaRef,
    ventaNumero: f.ventaNumero,
    tipo: f.tipo,
    nombre: nombreComprobante(f.tipo, f.letra),
    letra: f.letra,
    numero: f.numero > 0 ? numeroComprobante(f.puntoVenta, f.numero) : null,
    fecha: f.fecha,
    importeTotal: Number(f.importeTotal),
    importeNeto: Number(f.importeNeto),
    importeIva: Number(f.importeIva),
    receptor: f.receptor,
    docTipo: f.docTipo,
    docNumero: f.docNumero,
    cae: f.cae,
    caeVence: f.caeVence,
    resultado: f.resultado,
    mensaje: f.mensaje,
    entorno: f.entorno,
    facturaAsociadaId: f.facturaAsociadaId,
    usuario: f.usuario,
    fechaAlta: f.fechaAlta,
  };
}

async function obtenerFila(clienteId, id) {
  const r = await ejecutar('dbo.usp_Portal_FacturaObtener', { clienteId: [sql.Int, clienteId], id: [sql.Int, id] });
  return r.recordset[0] || null;
}

const PAGINA = 25;

async function listarVentas(clienteId, { desde, hasta, fuente, estado, q, page = 1 }) {
  const r = await ejecutar('dbo.usp_Portal_FacturasVentas', {
    clienteId: [sql.Int, clienteId],
    desde: [sql.Date, desde],
    hasta: [sql.Date, hasta],
    fuente: [sql.VarChar(20), fuente || null],
    estado: [sql.VarChar(12), estado || null],
    q: [sql.NVarChar(100), q || null],
    userIdsNombre: [sql.NVarChar(sql.MAX), await idsPorNombre(clienteId, q)],
    offset: [sql.Int, (page - 1) * PAGINA],
    pageSize: [sql.Int, PAGINA],
  });
  await conNombres(clienteId, r.recordsets[1], 'comprador');
  const total = r.recordsets[0][0]?.total || 0;
  const res = r.recordsets[2]?.[0] || {};
  return {
    rows: r.recordsets[1].map(v => ({
      fuente: v.fuente, ref: v.ref, numero: v.numero, fecha: v.fecha, total: Number(v.total), moneda: v.moneda, comprador: v.comprador, estado: v.estado,
      factura: v.facturaId ? {
        id: v.facturaId, resultado: v.facturaResultado, mensaje: v.facturaMensaje, cae: v.cae,
        numero: v.facturaNumero > 0 ? `${v.letra} ${numeroComprobante(v.puntoVenta, v.facturaNumero)}` : null,
      } : null,
      facturable: (v.moneda || 'ARS') === 'ARS' && Number(v.total) > 0 && !['Aprobada', 'Pendiente'].includes(v.facturaResultado),
    })),
    total, page, pageSize: PAGINA, totalPages: Math.max(1, Math.ceil(total / PAGINA)),
    resumen: {
      facturadas: res.facturadas || 0, sinFactura: res.sinFactura || 0,
      montoSinFactura: Number(res.montoSinFactura || 0), montoFacturado: Number(res.montoFacturado || 0),
    },
  };
}

async function listarComprobantes(clienteId, { desde, hasta, resultado, q, page = 1 }) {
  const r = await ejecutar('dbo.usp_Portal_FacturasListar', {
    clienteId: [sql.Int, clienteId],
    desde: [sql.Date, desde],
    hasta: [sql.Date, hasta],
    resultado: [sql.VarChar(12), resultado || null],
    q: [sql.NVarChar(100), q || null],
    offset: [sql.Int, (page - 1) * PAGINA],
    pageSize: [sql.Int, PAGINA],
  });
  const total = r.recordsets[0][0]?.total || 0;
  const res = r.recordsets[2]?.[0] || {};
  return {
    rows: r.recordsets[1].map(filaPublica),
    total, page, pageSize: PAGINA, totalPages: Math.max(1, Math.ceil(total / PAGINA)),
    resumen: { neto: Number(res.neto || 0), facturas: res.facturas || 0, notas: res.notas || 0, conProblemas: res.conProblemas || 0 },
  };
}

// QR de ARCA del comprobante (RG 4892): https://www.afip.gob.ar/fe/qr/?p= + JSON en base64.
function urlQr(f) {
  const datos = {
    ver: 1,
    fecha: new Date(f.fecha).toISOString().slice(0, 10),
    cuit: Number(soloNumeros(f.cuit)),
    ptoVta: f.puntoVenta,
    tipoCmp: f.codigo,
    nroCmp: f.numero,
    importe: Number(f.importeTotal),
    moneda: 'PES',
    ctz: 1,
    tipoDocRec: f.docTipo,
    nroDocRec: Number(soloNumeros(f.docNumero) || 0),
    tipoCodAut: 'E',
    codAut: Number(soloNumeros(f.cae) || 0),
  };
  return `https://www.afip.gob.ar/fe/qr/?p=${Buffer.from(JSON.stringify(datos)).toString('base64')}`;
}

// Datos para imprimir el comprobante (con el QR en SVG).
async function comprobante(clienteId, id) {
  const f = await obtenerFila(clienteId, id);
  if (!f) return null;
  const publica = filaPublica(f);
  const aprobada = ['Aprobada', 'Anulada'].includes(f.resultado) && f.cae;
  const qrUrl = aprobada ? urlQr(f) : null;
  return {
    ...publica,
    codigo: f.codigo,
    concepto: f.concepto,
    alicuotaIva: Number(f.alicuotaIva),
    condicionIvaReceptor: CONDICIONES_RECEPTOR.find(c => c.id === f.condicionIvaReceptor)?.nombre || 'Consumidor Final',
    documento: DOCUMENTOS.find(d => d.id === f.docTipo)?.nombre || '',
    emisor: { razonSocial: f.razonSocial, cuit: f.cuit, condicionIva: CONDICION_EMISOR[f.condicionIvaEmisor] || '' },
    asociada: f.facturaAsociadaId ? `${nombreComprobante('Factura', f.asociadaLetra)} ${numeroComprobante(f.asociadaPuntoVenta, f.asociadaNumero)}` : null,
    qrUrl,
    qrSvg: qrUrl ? await QRCode.toString(qrUrl, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }) : null,
  };
}

const catalogos = () => ({
  condicionesEmisor: Object.entries(CONDICION_EMISOR).map(([id, nombre]) => ({ id, nombre })),
  condicionesReceptor: CONDICIONES_RECEPTOR,
  documentos: DOCUMENTOS,
  alicuotas: Object.keys(ALICUOTAS).map(Number).sort((a, b) => a - b),
  limiteConsumidorFinal: LIMITE_CF_ANONIMO,
});

const sinSql = err => /Could not find stored procedure 'dbo\.usp_Portal_(Factura|Facturacion|AfipTicket)|Invalid object name 'dbo\.(Facturas|FacturacionConfig|AfipTickets)'/i.test(err?.message || '');

module.exports = {
  obtenerConfig, guardarConfig, validarConfig, generarCsr, csrPendiente, subirCertificado, borrarCertificado, estado,
  previa, facturarVenta, anular, reintentar, listarVentas, listarComprobantes, comprobante, catalogos, cuitValido, sinSql,
  AfipError: afip.AfipError,
};
