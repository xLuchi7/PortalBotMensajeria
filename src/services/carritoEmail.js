// Mail de recuperación de un carrito abandonado de Shopify. Tablas y estilos
// inline: es lo único que Gmail/Outlook/Apple Mail muestran igual. Lleva la
// identidad del sistema (la del Login: laca negra, oro y un toque bermellón),
// pero sale a nombre de la tienda: arriba va el nombre de la tienda, no el del portal.

function escapar(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function plata(valor) {
  const n = Math.round(Number(valor || 0) * 100) / 100;
  const decimales = Number.isInteger(n) ? 0 : 2;
  return '$' + n.toLocaleString('es-AR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}

const { poweredByHtml, poweredByTexto } = require('./marcaEmail');

const FUENTE = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const DISPLAY = "'Sora', 'Manrope', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

// Paleta del Login (styles.css, .login-shell).
const C = {
  laca: '#0b0a0c',
  tarjeta: '#17151a',
  hundido: '#100f12',
  borde: '#3a3226',      // oro al 28% sobre la laca, ya mezclado (Outlook no entiende rgba)
  linea: '#2a2620',
  texto: '#f5efe4',
  sub: '#b9b0a1',
  muted: '#8f8779',
  oro: '#e8c36a',
  oroClaro: '#f7e3a6',
  oroOscuro: '#d3a64e',
  tinta: '#1b1407',
  bermellon: '#f0583c',
};

// Las fotos van incrustadas en el mail (cid:) y no como link a Shopify: Gmail
// oculta las imágenes externas de remitentes nuevos. Solo las del CDN de Shopify
// (el bot solo adjunta esas).
const IMAGEN_SHOPIFY = /^https:\/\/cdn\.shopify\.com\//i;

function filaItem(i, n, ultimo) {
  const imagen = IMAGEN_SHOPIFY.test(i.imagen || '')
    ? `<img src="cid:producto${n}" width="68" height="68" alt="" style="display:block;width:68px;height:68px;object-fit:cover;border-radius:12px;border:1px solid ${C.borde};background-color:#ffffff;">`
    : `<div style="width:68px;height:68px;border-radius:12px;background-color:${C.hundido};border:1px solid ${C.borde};"></div>`;
  const separador = ultimo ? '' : `border-bottom:1px solid ${C.linea};`;
  return `
    <tr>
      <td width="84" style="padding:14px 0;${separador}vertical-align:middle;">${imagen}</td>
      <td style="padding:14px 14px 14px 0;${separador}vertical-align:middle;font-family:${FUENTE};">
        <div style="font-size:15px;font-weight:600;color:${C.texto};line-height:1.35;">${escapar(i.nombre)}</div>
        ${i.variante ? `<div style="font-size:13px;color:${C.sub};margin-top:3px;">${escapar(i.variante)}</div>` : ''}
        <div style="font-size:12px;color:${C.muted};margin-top:3px;letter-spacing:0.02em;">Cantidad: ${Number(i.cantidad) || 1}</div>
      </td>
      <td align="right" style="padding:14px 0;${separador}vertical-align:middle;font-family:${FUENTE};font-size:15px;font-weight:600;color:${C.texto};white-space:nowrap;">
        ${plata(Number(i.precio) * (Number(i.cantidad) || 1))}
      </td>
    </tr>`;
}

// Título con líneas de oro a los costados (como "Accedé al sistema" del Login).
function rotulo(texto) {
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr>
        <td width="40%" style="vertical-align:middle;"><div style="height:1px;line-height:1px;font-size:1px;background-color:${C.borde};">&nbsp;</div></td>
        <td style="padding:0 14px;white-space:nowrap;font-family:${FUENTE};font-size:11px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:${C.oro};">${texto}</td>
        <td width="40%" style="vertical-align:middle;"><div style="height:1px;line-height:1px;font-size:1px;background-color:${C.borde};">&nbsp;</div></td>
      </tr>
    </table>`;
}

/**
 * @returns {{ asunto: string, html: string, texto: string, imagenes: { cid: string, url: string }[] }}
 */
function armarEmail({ tienda, nombre, items = [], total, url }) {
  const saludo = nombre ? `¡Hola, ${escapar(nombre)}!` : '¡Hola!';
  const asunto = `${nombre ? `${nombre}, te` : 'Te'} guardamos tu carrito en ${tienda} 🛒`;
  const urlSegura = escapar(url);
  const visibles = items.slice(0, 10);

  const html = `<!DOCTYPE html>
<html lang="es">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="dark">
    <meta name="supported-color-schemes" content="dark">
    <title>${escapar(asunto)}</title>
    <style>
      :root { color-scheme: dark; supported-color-schemes: dark; }
      @media (max-width: 520px) {
        .pad { padding-left: 22px !important; padding-right: 22px !important; }
        .titulo { font-size: 25px !important; }
        .boton a { display: block !important; }
      }
    </style>
  </head>
  <body style="margin:0;padding:0;background-color:${C.laca};" bgcolor="${C.laca}">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Tu compra en ${escapar(tienda)} quedó a un paso. La guardamos tal cual la dejaste.</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.laca}" style="background-color:${C.laca};">
      <tr>
        <td align="center" style="padding:40px 12px 32px;">

          <!-- Marca de la tienda -->
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;">
            <tr>
              <td align="center" style="padding:0 0 22px;font-family:${DISPLAY};font-size:20px;font-weight:800;letter-spacing:-0.03em;color:${C.oro};">
                ${escapar(tienda)}<span style="color:${C.bermellon};">.</span>
              </td>
            </tr>
          </table>

          <!-- Tarjeta -->
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.tarjeta}" style="max-width:540px;background-color:${C.tarjeta};border:1px solid ${C.borde};border-radius:22px;overflow:hidden;">
            <tr>
              <td style="height:3px;line-height:3px;font-size:3px;background-color:${C.oro};background-image:linear-gradient(90deg, ${C.tarjeta}, ${C.oro} 30%, ${C.oroClaro} 50%, ${C.oro} 70%, ${C.tarjeta});">&nbsp;</td>
            </tr>
            <tr>
              <td class="pad" style="padding:38px 40px 6px;font-family:${FUENTE};">
                <div style="font-size:15px;color:${C.sub};letter-spacing:-0.01em;">${saludo}</div>
                <div class="titulo" style="margin-top:8px;font-family:${DISPLAY};font-size:29px;font-weight:800;line-height:1.18;letter-spacing:-0.035em;color:${C.texto};">
                  Tu carrito te está <span style="color:${C.oro};">esperando</span>
                </div>
                <p style="margin:16px 0 0;font-size:15px;line-height:1.6;color:${C.sub};">
                  Guardamos todo tal cual lo dejaste. Cuando quieras, terminás la compra en un minuto.
                </p>
              </td>
            </tr>

            <tr>
              <td class="pad" style="padding:30px 40px 4px;">${rotulo('Tu selección')}</td>
            </tr>
            <tr>
              <td class="pad" style="padding:6px 40px 0;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  ${visibles.map((i, n) => filaItem(i, n, n === visibles.length - 1 && items.length <= 10)).join('')}
                  ${items.length > 10 ? `<tr><td colspan="3" style="padding:12px 0;font-family:${FUENTE};font-size:13px;color:${C.muted};">y ${items.length - 10} productos más</td></tr>` : ''}
                </table>
              </td>
            </tr>

            <tr>
              <td class="pad" style="padding:18px 40px 0;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.hundido}" style="background-color:${C.hundido};border:1px solid ${C.linea};border-radius:14px;">
                  <tr>
                    <td style="padding:16px 20px;font-family:${FUENTE};font-size:12px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:${C.sub};">Total</td>
                    <td align="right" style="padding:16px 20px;font-family:${DISPLAY};font-size:22px;font-weight:800;letter-spacing:-0.02em;color:${C.oro};white-space:nowrap;">${plata(total)}</td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td class="pad" align="center" style="padding:30px 40px 6px;">
                <table role="presentation" class="boton" width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td align="center" bgcolor="${C.oro}" style="border-radius:14px;background-color:${C.oro};background-image:linear-gradient(180deg, ${C.oroClaro}, ${C.oro} 55%, ${C.oroOscuro});">
                      <a href="${urlSegura}" target="_blank" style="display:block;padding:17px 28px;font-family:${FUENTE};font-size:16px;font-weight:700;color:${C.tinta};text-decoration:none;border-radius:14px;letter-spacing:-0.01em;">Finalizar mi compra &nbsp;&rarr;</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td class="pad" style="padding:14px 40px 34px;font-family:${FUENTE};font-size:12px;line-height:1.55;color:${C.muted};text-align:center;">
                ¿El botón no anda? Copiá este link en tu navegador:<br>
                <a href="${urlSegura}" style="color:${C.sub};word-break:break-all;">${urlSegura}</a>
              </td>
            </tr>

            <tr>
              <td class="pad" bgcolor="${C.hundido}" style="padding:22px 40px;background-color:${C.hundido};border-top:1px solid ${C.linea};font-family:${FUENTE};font-size:12px;line-height:1.6;color:${C.muted};text-align:center;">
                ¿Tenés alguna duda? <span style="color:${C.sub};">Respondé este mail</span> y te ayudamos.<br>
                Te escribimos porque empezaste una compra en ${escapar(tienda)}. Si ya la terminaste o no te interesa, ignorá este mensaje.
              </td>
            </tr>
          </table>

          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;">
            <tr>
              <td align="center" style="padding:22px 0 0;font-family:${FUENTE};font-size:11px;letter-spacing:0.08em;color:${C.muted};">
                ${escapar(tienda)} &nbsp;<span style="color:${C.bermellon};">&bull;</span>&nbsp; Gracias por elegirnos
              </td>
            </tr>
          </table>
          ${poweredByHtml({ color: C.muted, fuente: FUENTE })}

        </td>
      </tr>
    </table>
  </body>
</html>`;

  const texto = [
    `${nombre ? `¡Hola, ${nombre}!` : '¡Hola!'} Tu carrito en ${tienda} te está esperando.`,
    'Guardamos todo tal cual lo dejaste:',
    '',
    ...visibles.map(i => `- ${i.cantidad}x ${i.nombre}${i.variante ? ` (${i.variante})` : ''}`),
    '',
    `Total: ${plata(total)}`,
    '',
    `Terminá tu compra acá: ${url}`,
    '',
    '¿Dudas? Respondé este mail y te ayudamos.',
    '',
    poweredByTexto,
  ].join('\n');

  const imagenes = visibles
    .map((i, n) => ({ cid: `producto${n}`, url: i.imagen }))
    .filter(x => IMAGEN_SHOPIFY.test(x.url || ''));

  return { asunto, html, texto, imagenes };
}

module.exports = { armarEmail, escapar, rotulo, C, FUENTE, DISPLAY, IMAGEN_SHOPIFY };
