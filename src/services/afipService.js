const forge = require('node-forge');
const { ejecutar, sql } = require('./db');

// ARCA (ex AFIP): login WSAA y factura electrónica WSFEv1. Es el mismo circuito que
// AguirreSRL (Services/Afip: AfipWsaa, AfipWsfe, AfipSoap) pasado a Node, con una
// diferencia: hay dos formas de firmar.
// - Certificado de Ryu Hub (lo normal): uno solo, en variables de entorno, y cada
//   Cliente le delega en ARCA el servicio "Facturación Electrónica" al CUIT de Ryu.
//   El ticket es uno para todos (AfipTicketsPlataforma) y en cada pedido va el CUIT
//   del Cliente como representado (<Auth><Cuit>).
// - Certificado propio del Cliente (FacturacionConfig, cifrado): ticket por Cliente.
// SOAP a mano: son pocos métodos y así el XML que se manda se ve tal cual.

const URLS = {
  wsaa: { Homologacion: 'https://wsaahomo.afip.gov.ar/ws/services/LoginCms', Produccion: 'https://wsaa.afip.gov.ar/ws/services/LoginCms' },
  wsfe: { Homologacion: 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx', Produccion: 'https://servicios1.afip.gov.ar/wsfev1/service.asmx' },
};
const ESPACIO_WSFE = 'http://ar.gov.afip.dif.FEV1/';
const TIMEOUT_MS = 30000;

class AfipError extends Error {
  constructor(mensaje, { sinRespuesta = false, codigos = [] } = {}) {
    super(mensaje);
    this.name = 'AfipError';
    this.sinRespuesta = sinRespuesta; // ARCA pudo haberlo autorizado igual: hay que consultar
    this.codigos = codigos;
  }
}

// ── XML ─────────────────────────────────────────────────────────────────────

const escapar = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const desescapar = v => String(v ?? '').replace(/&(lt|gt|quot|apos|amp|#\d+);/g, (_, e) => (
  e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'quot' ? '"' : e === 'apos' ? "'" : e === 'amp' ? '&' : String.fromCharCode(Number(e.slice(1)))
));

// Contenido del primer <nombre> (con o sin prefijo de namespace); null si no está.
function etiqueta(xml, nombre) {
  const m = new RegExp(`<(?:[\\w-]+:)?${nombre}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${nombre}>`).exec(xml || '');
  return m ? m[1] : null;
}
function etiquetas(xml, nombre) {
  const re = new RegExp(`<(?:[\\w-]+:)?${nombre}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${nombre}>`, 'g');
  return [...String(xml || '').matchAll(re)].map(m => m[1]);
}
const texto = (xml, nombre) => { const v = etiqueta(xml, nombre); return v == null ? null : desescapar(v.trim()); };
const recortar = (t, n) => (String(t || '').length <= n ? String(t || '') : `${String(t).slice(0, n)}…`);

async function soap(url, accion, cuerpo) {
  const sobre = '<?xml version="1.0" encoding="utf-8"?>'
    + '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">'
    + `<soap:Body>${cuerpo}</soap:Body></soap:Envelope>`;
  let r;
  let respuesta;
  try {
    r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `"${accion}"` },
      body: sobre,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    respuesta = await r.text();
  } catch (err) {
    throw new AfipError(`ARCA no respondió: ${err.name === 'TimeoutError' ? 'se agotó el tiempo' : err.message}`, { sinRespuesta: true });
  }
  // Un SOAP Fault (certificado inválido, ya hay un ticket vigente…) se informa con su mensaje.
  const falla = etiqueta(respuesta, 'Fault');
  if (falla != null) throw new AfipError(`ARCA: ${texto(falla, 'faultstring') || recortar(falla, 300)}`);
  if (!/<(?:[\w-]+:)?Envelope/.test(respuesta)) {
    throw new AfipError(`ARCA respondió ${r.status} sin XML: ${recortar(respuesta.replace(/<[^>]+>/g, ' '), 200)}`, { sinRespuesta: r.status >= 500 });
  }
  return respuesta;
}

// ── WSAA (login) ────────────────────────────────────────────────────────────

// Hora de Argentina con offset (-03:00), como la pide el TRA.
function isoArgentina(fecha) {
  const local = new Date(fecha.getTime() - 3 * 3600 * 1000);
  return `${local.toISOString().slice(0, 19)}-03:00`;
}

// Firma el pedido de acceso (TRA) en CMS/PKCS#7 con el certificado del Cliente.
function firmarTra(servicio, { certificadoPem, clavePem }) {
  const ahora = new Date();
  const tra = '<?xml version="1.0" encoding="UTF-8"?>'
    + '<loginTicketRequest version="1.0"><header>'
    + `<uniqueId>${Math.floor(ahora.getTime() / 1000)}</uniqueId>`
    + `<generationTime>${isoArgentina(new Date(ahora.getTime() - 10 * 60000))}</generationTime>`
    + `<expirationTime>${isoArgentina(new Date(ahora.getTime() + 10 * 60000))}</expirationTime>`
    + `</header><service>${servicio}</service></loginTicketRequest>`;

  const certificado = forge.pki.certificateFromPem(certificadoPem);
  const clave = forge.pki.privateKeyFromPem(clavePem);
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(tra, 'utf8');
  p7.addCertificate(certificado);
  p7.addSigner({
    key: clave,
    certificate: certificado,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: ahora },
    ],
  });
  p7.sign();
  return forge.util.encode64(forge.asn1.toDer(p7.toAsn1()).getBytes());
}

// ── Certificado de Ryu Hub ──────────────────────────────────────────────────

// Un PEM en una variable de entorno: tal cual, con "\n" escritos, o en base64.
function pemDeEnv(nombre) {
  const v = String(process.env[nombre] || '').trim();
  if (!v) return null;
  if (v.includes('-----BEGIN')) return v.replace(/\\n/g, '\n');
  const d = Buffer.from(v, 'base64').toString('utf8');
  return d.includes('-----BEGIN') ? d : null;
}

const SUFIJO_ENTORNO = { Produccion: '', Homologacion: '_HOMO' };
const cuitPlataforma = () => String(process.env.ARCA_CUIT || '').replace(/\D/g, '');
const nombrePlataforma = () => process.env.ARCA_RAZON_SOCIAL || 'Ryu Hub';

// { certificadoPem, clavePem, plataforma: true } o null si Ryu no cargó el de ese entorno.
function credencialesPlataforma(entorno) {
  const sufijo = SUFIJO_ENTORNO[entorno] ?? '_HOMO';
  const certificadoPem = pemDeEnv(`ARCA_CERT${sufijo}`);
  const clavePem = pemDeEnv(`ARCA_KEY${sufijo}`);
  return certificadoPem && clavePem ? { certificadoPem, clavePem, plataforma: true } : null;
}

// Lo que la pantalla y la guía muestran del certificado de Ryu (nunca el PEM).
function plataforma() {
  return {
    cuit: cuitPlataforma(),
    razonSocial: nombrePlataforma(),
    entornos: { Homologacion: Boolean(credencialesPlataforma('Homologacion')), Produccion: Boolean(credencialesPlataforma('Produccion')) },
  };
}

// Con el ticket de Ryu, ARCA contesta 600 ("ValidacionDeToken: No aparecio CUIT en
// lista de relaciones") cuando el Cliente todavía no le delegó el servicio: en vez
// del texto de ARCA se explica qué falta hacer.
function revisarDelegacion(t, errs) {
  if (!t?.plataforma) return;
  if (!errs.some(e => e.codigo === '600' || /lista de relaciones|representad/i.test(e.mensaje))) return;
  const cuit = cuitPlataforma();
  if (t.entorno === 'Homologacion') {
    throw new AfipError(`En el entorno de prueba de ARCA no hay delegación por web: pedile a ${nombrePlataforma()} que habilite tu CUIT para pruebas, o pasá directo a Producción`, { codigos: errs.map(e => e.codigo) });
  }
  throw new AfipError(`Tu CUIT todavía no le delegó a ${nombrePlataforma()}${cuit ? ` (CUIT ${cuit})` : ''} el servicio «Facturación Electrónica» en ARCA. Seguí la guía de Configuración ARCA y volvé a probar.`, { codigos: errs.map(e => e.codigo) });
}

async function login(servicio, entorno, credenciales) {
  const cms = firmarTra(servicio, credenciales);
  const respuesta = await soap(URLS.wsaa[entorno], '',
    `<loginCms xmlns="http://wsaa.view.sua.dvadac.desein.afip.gov"><in0>${cms}</in0></loginCms>`);
  const retorno = texto(respuesta, 'loginCmsReturn');
  if (!retorno) throw new AfipError('El login de ARCA (WSAA) no devolvió el ticket de acceso');
  const vence = texto(retorno, 'expirationTime');
  return {
    token: texto(retorno, 'token') || '',
    sign: texto(retorno, 'sign') || '',
    expiraUtc: vence ? new Date(vence) : new Date(Date.now() + 11 * 3600 * 1000),
  };
}

// Se renueva 10 minutos antes de vencer, para no mandar un ticket que vence en el camino.
const vigente = t => t && new Date(t.expiraUtc).getTime() > Date.now() + 10 * 60000;
const tickets = new Map();
const pidiendo = new Map();

// ARCA no da un ticket nuevo mientras el anterior siga vigente (~12 h): se guarda
// en memoria y en AfipTickets (sobrevive a reinicios y deploys).
// Con el certificado de Ryu el ticket es uno solo para todos los Clientes
// (AfipTicketsPlataforma) y sale marcado con plataforma: true.
async function ticket(clienteId, entorno, credenciales, servicio = 'wsfe') {
  const comun = Boolean(credenciales?.plataforma);
  const clave = comun ? `ryu|${servicio}|${entorno}` : `${clienteId}|${servicio}|${entorno}`;
  if (vigente(tickets.get(clave))) return tickets.get(clave);
  if (pidiendo.has(clave)) return pidiendo.get(clave);
  const promesa = (async () => {
    const leer = async () => {
      const r = comun
        ? await ejecutar('dbo.usp_Portal_AfipTicketPlataformaObtener', { servicio: [sql.VarChar(20), servicio], entorno: [sql.VarChar(15), entorno] })
        : await ejecutar('dbo.usp_Portal_AfipTicketObtener', {
          clienteId: [sql.Int, clienteId], servicio: [sql.VarChar(20), servicio], entorno: [sql.VarChar(15), entorno],
        });
      const t = r.recordset[0];
      return t ? { ...t, plataforma: comun, entorno } : null;
    };
    const guardado = await leer();
    if (vigente(guardado)) return guardado;
    let nuevo;
    try {
      nuevo = await login(servicio, entorno, credenciales);
    } catch (err) {
      // Otro servidor lo pidió recién: se relee la tabla.
      if (/TA valido|alreadyAuthenticated/i.test(err.message)) {
        const otra = await leer();
        if (vigente(otra)) return otra;
        throw new AfipError('ARCA ya entregó un ticket que no quedó guardado: hay que esperar a que venza (hasta 12 horas) para pedir otro');
      }
      throw err;
    }
    const datos = {
      servicio: [sql.VarChar(20), servicio], entorno: [sql.VarChar(15), entorno],
      token: [sql.NVarChar(sql.MAX), nuevo.token], sign: [sql.NVarChar(sql.MAX), nuevo.sign], expiraUtc: [sql.DateTime2, nuevo.expiraUtc],
    };
    if (comun) await ejecutar('dbo.usp_Portal_AfipTicketPlataformaGuardar', datos);
    else await ejecutar('dbo.usp_Portal_AfipTicketGuardar', { clienteId: [sql.Int, clienteId], ...datos });
    console.log(`[afip] Ticket nuevo de ${servicio} (${entorno}) ${comun ? 'de Ryu Hub' : `para el Cliente ${clienteId}`} hasta ${nuevo.expiraUtc.toISOString()}`);
    return { ...nuevo, plataforma: comun, entorno };
  })();
  pidiendo.set(clave, promesa);
  try {
    const t = await promesa;
    tickets.set(clave, t);
    return t;
  } finally {
    pidiendo.delete(clave);
  }
}

function olvidarTickets(clienteId) {
  for (const k of tickets.keys()) if (k.startsWith(`${clienteId}|`)) tickets.delete(k);
}

// ── WSFEv1 ──────────────────────────────────────────────────────────────────

const auth = (t, cuit) => `<Auth><Token>${escapar(t.token)}</Token><Sign>${escapar(t.sign)}</Sign><Cuit>${cuit}</Cuit></Auth>`;
const importe = n => Number(n).toFixed(2);
const yyyymmdd = fecha => String(fecha).slice(0, 10).replace(/-/g, '');
const deYyyymmdd = v => (/^\d{8}$/.test(v || '') ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : null);

function wsfe(entorno, metodo, contenido) {
  return soap(URLS.wsfe[entorno], ESPACIO_WSFE + metodo, `<${metodo} xmlns="${ESPACIO_WSFE}">${contenido}</${metodo}>`);
}

function errores(xml, contenedor, item) {
  const lista = etiqueta(xml, contenedor);
  if (lista == null) return [];
  return etiquetas(lista, item).map(x => ({ codigo: texto(x, 'Code') || '', mensaje: texto(x, 'Msg') || '' }));
}

// Estado de los servidores de ARCA (no necesita certificado).
async function dummy(entorno) {
  const r = await wsfe(entorno, 'FEDummy', '');
  return { app: texto(r, 'AppServer'), base: texto(r, 'DbServer'), autenticacion: texto(r, 'AuthServer') };
}

async function ultimoAutorizado(entorno, t, cuit, puntoVenta, codigo) {
  const r = await wsfe(entorno, 'FECompUltimoAutorizado', `${auth(t, cuit)}<PtoVta>${puntoVenta}</PtoVta><CbteTipo>${codigo}</CbteTipo>`);
  const errs = errores(r, 'Errors', 'Err');
  revisarDelegacion(t, errs);
  if (errs.length) throw new AfipError(`ARCA (último comprobante): ${errs.map(e => `${e.codigo} ${e.mensaje}`).join(' | ')}`, { codigos: errs.map(e => e.codigo) });
  return Number(texto(r, 'CbteNro') || 0);
}

/**
 * Pide el CAE de un comprobante. El orden de los elementos es el del WSDL (es una
 * secuencia: otro orden se rechaza). Factura C (monotributo/exento): sin IVA.
 * @returns {{ aprobado, cae, caeVence, codigos, errores, observaciones, mensajes }}
 */
async function solicitarCae(entorno, t, cuit, c) {
  const fecha = yyyymmdd(c.fecha);
  const conIva = c.importeIva > 0 || c.idAlicuotaIva;
  let d = '<FECAEDetRequest>';
  d += `<Concepto>${c.concepto}</Concepto>`;
  d += `<DocTipo>${c.docTipo}</DocTipo><DocNro>${c.docNumero}</DocNro>`;
  d += `<CbteDesde>${c.numero}</CbteDesde><CbteHasta>${c.numero}</CbteHasta>`;
  d += `<CbteFch>${fecha}</CbteFch>`;
  d += `<ImpTotal>${importe(c.importeTotal)}</ImpTotal><ImpTotConc>0</ImpTotConc>`;
  d += `<ImpNeto>${importe(c.importeNeto)}</ImpNeto><ImpOpEx>0</ImpOpEx><ImpTrib>0</ImpTrib>`;
  d += `<ImpIVA>${importe(c.importeIva)}</ImpIVA>`;
  // Servicios (2) o productos y servicios (3): fechas del servicio y vencimiento del pago.
  if (c.concepto !== 1) d += `<FchServDesde>${fecha}</FchServDesde><FchServHasta>${fecha}</FchServHasta><FchVtoPago>${fecha}</FchVtoPago>`;
  d += '<MonId>PES</MonId><MonCotiz>1</MonCotiz><CanMisMonExt>N</CanMisMonExt>';
  d += `<CondicionIVAReceptorId>${c.condicionIvaReceptor}</CondicionIVAReceptorId>`;
  if (c.asociado) {
    d += '<CbtesAsoc><CbteAsoc>'
      + `<Tipo>${c.asociado.codigo}</Tipo><PtoVta>${c.asociado.puntoVenta}</PtoVta><Nro>${c.asociado.numero}</Nro>`
      + `<Cuit>${cuit}</Cuit><CbteFch>${yyyymmdd(c.asociado.fecha)}</CbteFch>`
      + '</CbteAsoc></CbtesAsoc>';
  }
  if (conIva) {
    d += `<Iva><AlicIva><Id>${c.idAlicuotaIva}</Id><BaseImp>${importe(c.importeNeto)}</BaseImp><Importe>${importe(c.importeIva)}</Importe></AlicIva></Iva>`;
  }
  d += '</FECAEDetRequest>';

  const r = await wsfe(entorno, 'FECAESolicitar', `${auth(t, cuit)}<FeCAEReq><FeCabReq><CantReg>1</CantReg><PtoVta>${c.puntoVenta}</PtoVta>`
    + `<CbteTipo>${c.codigo}</CbteTipo></FeCabReq><FeDetReq>${d}</FeDetReq></FeCAEReq>`);

  const errs = errores(r, 'Errors', 'Err');
  revisarDelegacion(t, errs);
  const det = etiqueta(r, 'FECAEDetResponse');
  const obs = det == null ? [] : errores(det, 'Observaciones', 'Obs');
  const cae = det == null ? '' : texto(det, 'CAE') || '';
  const resultado = {
    aprobado: det != null && texto(det, 'Resultado') === 'A' && Boolean(cae),
    cae,
    caeVence: det == null ? null : deYyyymmdd(texto(det, 'CAEFchVto')),
    codigos: [...errs, ...obs].map(e => e.codigo),
    errores: errs.map(e => `${e.codigo} ${e.mensaje}`),
    observaciones: obs.map(e => `${e.codigo} ${e.mensaje}`),
  };
  resultado.mensajes = [...resultado.errores, ...resultado.observaciones].join(' | ');
  return resultado;
}

// null = ARCA no tiene ese comprobante (602: nunca se autorizó).
async function consultar(entorno, t, cuit, puntoVenta, codigo, numero) {
  const r = await wsfe(entorno, 'FECompConsultar', `${auth(t, cuit)}<FeCompConsReq><CbteTipo>${codigo}</CbteTipo>`
    + `<CbteNro>${numero}</CbteNro><PtoVta>${puntoVenta}</PtoVta></FeCompConsReq>`);
  const res = etiqueta(r, 'ResultGet');
  if (res == null) {
    const errs = errores(r, 'Errors', 'Err');
    revisarDelegacion(t, errs);
    if (!errs.length || errs.some(e => e.codigo === '602')) return null;
    throw new AfipError(`ARCA (consulta): ${errs.map(e => `${e.codigo} ${e.mensaje}`).join(' | ')}`);
  }
  return {
    cae: texto(res, 'CodAutorizacion') || '',
    caeVence: deYyyymmdd(texto(res, 'FchVto')),
    importeTotal: Number(texto(res, 'ImpTotal') || 0),
    docNumero: texto(res, 'DocNro') || '',
    resultado: texto(res, 'Resultado') || '',
    fecha: deYyyymmdd(texto(res, 'CbteFch')),
  };
}

module.exports = { AfipError, login, ticket, olvidarTickets, credencialesPlataforma, plataforma, dummy, ultimoAutorizado, solicitarCae, consultar, URLS };
