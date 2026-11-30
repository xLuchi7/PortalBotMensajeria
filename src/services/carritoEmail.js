// Mail de recuperación de un carrito abandonado de Shopify. Tablas y estilos
// inline: es lo único que Gmail/Outlook/Apple Mail muestran igual. Colores
// neutros porque sale a nombre de la tienda, no del portal.

function escapar(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function plata(valor) {
  const n = Math.round(Number(valor || 0) * 100) / 100;
  const decimales = Number.isInteger(n) ? 0 : 2;
  return '$' + n.toLocaleString('es-AR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}

const FUENTE = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

// Las fotos van incrustadas en el mail (cid:) y no como link a Shopify: Gmail
// oculta las imágenes externas de remitentes nuevos. Solo las del CDN de Shopify
// (el bot solo adjunta esas).
const IMAGEN_SHOPIFY = /^https:\/\/cdn\.shopify\.com\//i;

function filaItem(i, n) {
  const imagen = IMAGEN_SHOPIFY.test(i.imagen || '')
    ? `<img src="cid:producto${n}" width="64" height="64" alt="" style="display:block;width:64px;height:64px;object-fit:cover;border-radius:10px;border:1px solid #ececec;">`
    : '<div style="width:64px;height:64px;border-radius:10px;background:#f3f3f3;"></div>';
  return `
    <tr>
      <td width="76" style="padding:12px 0;border-bottom:1px solid #f0f0f0;vertical-align:middle;">${imagen}</td>
      <td style="padding:12px 12px 12px 0;border-bottom:1px solid #f0f0f0;vertical-align:middle;font-family:${FUENTE};">
        <div style="font-size:15px;font-weight:600;color:#111111;line-height:1.35;">${escapar(i.nombre)}</div>
        ${i.variante ? `<div style="font-size:13px;color:#6b6b6b;margin-top:2px;">${escapar(i.variante)}</div>` : ''}
        <div style="font-size:13px;color:#6b6b6b;margin-top:2px;">Cantidad: ${Number(i.cantidad) || 1}</div>
      </td>
      <td align="right" style="padding:12px 0;border-bottom:1px solid #f0f0f0;vertical-align:middle;font-family:${FUENTE};font-size:15px;font-weight:600;color:#111111;white-space:nowrap;">
        ${plata(Number(i.precio) * (Number(i.cantidad) || 1))}
      </td>
    </tr>`;
}

/**
 * @returns {{ asunto: string, html: string, texto: string, imagenes: { cid: string, url: string }[] }}
 */
function armarEmail({ tienda, nombre, items = [], total, url }) {
  const saludo = nombre ? `¡Hola ${escapar(nombre)}!` : '¡Hola!';
  const asunto = `${nombre ? `${nombre}, te` : 'Te'} guardamos tu carrito en ${tienda} 🛒`;
  const urlSegura = escapar(url);

  const html = `<!DOCTYPE html>
<html lang="es">
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapar(asunto)}</title></head>
  <body style="margin:0;padding:0;background-color:#f5f5f4;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Tu compra en ${escapar(tienda)} quedó a un paso. Terminala cuando quieras.</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f5f5f4;padding:32px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background-color:#ffffff;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:28px 32px 0;font-family:${FUENTE};font-size:18px;font-weight:700;letter-spacing:-0.01em;color:#111111;">${escapar(tienda)}</td>
            </tr>
            <tr>
              <td style="padding:24px 32px 8px;font-family:${FUENTE};">
                <div style="font-size:24px;font-weight:700;line-height:1.25;color:#111111;">${saludo} Te quedó una compra sin terminar</div>
                <p style="margin:12px 0 0;font-size:15px;line-height:1.55;color:#4a4a4a;">Guardamos tu carrito tal cual lo dejaste. Podés terminar la compra en un minuto desde el botón de abajo.</p>
              </td>
            </tr>
            <tr>
              <td style="padding:8px 32px 0;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  ${items.slice(0, 10).map((i, n) => filaItem(i, n)).join('')}
                  ${items.length > 10 ? `<tr><td colspan="3" style="padding:10px 0;font-family:${FUENTE};font-size:13px;color:#6b6b6b;">y ${items.length - 10} productos más</td></tr>` : ''}
                  <tr>
                    <td colspan="2" style="padding:16px 0 0;font-family:${FUENTE};font-size:15px;color:#4a4a4a;">Total</td>
                    <td align="right" style="padding:16px 0 0;font-family:${FUENTE};font-size:18px;font-weight:700;color:#111111;white-space:nowrap;">${plata(total)}</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:28px 32px 8px;">
                <table role="presentation" cellpadding="0" cellspacing="0">
                  <tr>
                    <td align="center" style="border-radius:999px;background-color:#111111;">
                      <a href="${urlSegura}" target="_blank" style="display:inline-block;padding:15px 34px;font-family:${FUENTE};font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:999px;">Finalizar mi compra</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:12px 32px 28px;font-family:${FUENTE};font-size:12px;line-height:1.5;color:#8a8a8a;text-align:center;">
                Si el botón no funciona, copiá este link en tu navegador:<br>
                <a href="${urlSegura}" style="color:#6b6b6b;word-break:break-all;">${urlSegura}</a>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 32px;background-color:#fafafa;font-family:${FUENTE};font-size:12px;line-height:1.5;color:#8a8a8a;">
                Te escribimos porque empezaste una compra en ${escapar(tienda)}. Si ya la terminaste o no te interesa, ignorá este mail. ¿Dudas? Respondé este mail y te ayudamos.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const texto = [
    `${nombre ? `¡Hola ${nombre}!` : '¡Hola!'} Te quedó una compra sin terminar en ${tienda}.`,
    '',
    ...items.slice(0, 10).map(i => `- ${i.cantidad}x ${i.nombre}${i.variante ? ` (${i.variante})` : ''}`),
    '',
    `Total: ${plata(total)}`,
    '',
    `Terminá tu compra acá: ${url}`,
  ].join('\n');

  const imagenes = items.slice(0, 10)
    .map((i, n) => ({ cid: `producto${n}`, url: i.imagen }))
    .filter(x => IMAGEN_SHOPIFY.test(x.url || ''));

  return { asunto, html, texto, imagenes };
}

module.exports = { armarEmail };
