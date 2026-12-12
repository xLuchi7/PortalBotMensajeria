// Mails del seguimiento de un pedido (gracias por la compra + novedades del
// envío). Mismo estilo que el de carritos abandonados (carritoEmail.js): tablas
// y estilos inline, a nombre de la tienda.
const { escapar, rotulo, C, FUENTE, DISPLAY, IMAGEN_SHOPIFY } = require('./carritoEmail');
const { poweredByHtml, poweredByTexto } = require('./marcaEmail');

// Qué dice el mail según la etapa: [asunto, título, título resaltado, texto].
const CONTENIDO = {
  compra: (p) => [
    `¡Gracias por tu compra en ${p.tienda}! Pedido ${p.orderName}`,
    'Recibimos tu', 'pedido',
    'Ya está confirmado el pago. Te vamos a avisar cada vez que tu pedido avance, y lo podés seguir en todo momento desde el botón de abajo.',
  ],
  despachado: (p) => [
    `Tu pedido ${p.orderName} ya fue despachado 📦`,
    'Tu pedido ya fue', 'despachado',
    'Lo entregamos a la empresa de envíos. Desde el botón de abajo podés ver por dónde va.',
  ],
  en_camino: (p) => [
    `Tu pedido ${p.orderName} está en camino 🚚`,
    'Tu pedido está', 'en camino',
    'Salió a reparto y va camino a tu dirección. Desde el botón de abajo podés ver el detalle.',
  ],
  entregado: (p) => [
    `Tu pedido ${p.orderName} fue entregado ✅`,
    '¡Tu pedido fue', 'entregado!',
    'Esperamos que lo disfrutes. Si algo no está bien, respondé este mail y lo resolvemos.',
  ],
};

function filaItem(i, n, ultimo) {
  const imagen = IMAGEN_SHOPIFY.test(i.imagen || '')
    ? `<img src="cid:producto${n}" width="56" height="56" alt="" style="display:block;width:56px;height:56px;object-fit:cover;border-radius:10px;border:1px solid ${C.borde};background-color:#ffffff;">`
    : `<div style="width:56px;height:56px;border-radius:10px;background-color:${C.hundido};border:1px solid ${C.borde};"></div>`;
  const separador = ultimo ? '' : `border-bottom:1px solid ${C.linea};`;
  return `
    <tr>
      <td width="70" style="padding:12px 0;${separador}vertical-align:middle;">${imagen}</td>
      <td style="padding:12px 0;${separador}vertical-align:middle;font-family:${FUENTE};">
        <div style="font-size:15px;font-weight:600;color:${C.texto};line-height:1.35;">${escapar(i.nombre)}</div>
        <div style="font-size:12px;color:${C.muted};margin-top:3px;">${[i.variante ? escapar(i.variante) : null, `Cantidad: ${Number(i.cantidad) || 1}`].filter(Boolean).join(' · ')}</div>
      </td>
    </tr>`;
}

/**
 * etapa: 'compra' | 'despachado' | 'en_camino' | 'entregado'.
 * @returns {{ asunto, html, texto, imagenes }}
 */
function armarEmail({ etapa, tienda, nombre, orderName, items = [], url, empresa, guia }) {
  const [asunto, titulo, resaltado, cuerpo] = (CONTENIDO[etapa] || CONTENIDO.compra)({ tienda, orderName });
  const saludo = nombre ? `¡Hola, ${escapar(nombre)}!` : '¡Hola!';
  const urlSegura = escapar(url);
  const visibles = items.slice(0, 8);
  const envioTexto = guia ? `${empresa ? `${empresa} · ` : ''}Guía ${guia}` : null;
  const envio = envioTexto ? escapar(envioTexto) : null;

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
      }
    </style>
  </head>
  <body style="margin:0;padding:0;background-color:${C.laca};" bgcolor="${C.laca}">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapar(cuerpo)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.laca}" style="background-color:${C.laca};">
      <tr>
        <td align="center" style="padding:40px 12px 32px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;">
            <tr>
              <td align="center" style="padding:0 0 22px;font-family:${DISPLAY};font-size:20px;font-weight:800;letter-spacing:-0.03em;color:${C.oro};">
                ${escapar(tienda)}<span style="color:${C.bermellon};">.</span>
              </td>
            </tr>
          </table>

          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.tarjeta}" style="max-width:540px;background-color:${C.tarjeta};border:1px solid ${C.borde};border-radius:22px;overflow:hidden;">
            <tr>
              <td style="height:3px;line-height:3px;font-size:3px;background-color:${C.oro};background-image:linear-gradient(90deg, ${C.tarjeta}, ${C.oro} 30%, ${C.oroClaro} 50%, ${C.oro} 70%, ${C.tarjeta});">&nbsp;</td>
            </tr>
            <tr>
              <td class="pad" style="padding:38px 40px 6px;font-family:${FUENTE};">
                <div style="font-size:15px;color:${C.sub};">${saludo}</div>
                <div class="titulo" style="margin-top:8px;font-family:${DISPLAY};font-size:29px;font-weight:800;line-height:1.18;letter-spacing:-0.035em;color:${C.texto};">
                  ${escapar(titulo)} <span style="color:${C.oro};">${escapar(resaltado)}</span>
                </div>
                <p style="margin:16px 0 0;font-size:15px;line-height:1.6;color:${C.sub};">${escapar(cuerpo)}</p>
              </td>
            </tr>

            <tr>
              <td class="pad" style="padding:24px 40px 0;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.hundido}" style="background-color:${C.hundido};border:1px solid ${C.linea};border-radius:14px;">
                  <tr>
                    <td style="padding:14px 20px;font-family:${FUENTE};font-size:12px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:${C.sub};">Pedido</td>
                    <td align="right" style="padding:14px 20px;font-family:${DISPLAY};font-size:19px;font-weight:800;color:${C.oro};white-space:nowrap;">${escapar(orderName)}</td>
                  </tr>
                  ${envio ? `<tr><td colspan="2" style="padding:0 20px 14px;font-family:${FUENTE};font-size:13px;color:${C.muted};">${envio}</td></tr>` : ''}
                </table>
              </td>
            </tr>

            ${visibles.length ? `
            <tr><td class="pad" style="padding:26px 40px 4px;">${rotulo('Tu compra')}</td></tr>
            <tr>
              <td class="pad" style="padding:4px 40px 0;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  ${visibles.map((i, n) => filaItem(i, n, n === visibles.length - 1)).join('')}
                </table>
              </td>
            </tr>` : ''}

            <tr>
              <td class="pad" align="center" style="padding:28px 40px 6px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td align="center" bgcolor="${C.oro}" style="border-radius:14px;background-color:${C.oro};background-image:linear-gradient(180deg, ${C.oroClaro}, ${C.oro} 55%, ${C.oroOscuro});">
                      <a href="${urlSegura}" target="_blank" style="display:block;padding:17px 28px;font-family:${FUENTE};font-size:16px;font-weight:700;color:${C.tinta};text-decoration:none;border-radius:14px;">Seguir mi pedido &nbsp;&rarr;</a>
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
                ¿Tenés alguna duda? <span style="color:${C.sub};">Respondé este mail</span> y te ayudamos.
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
    nombre ? `¡Hola, ${nombre}!` : '¡Hola!',
    `${titulo} ${resaltado} (${orderName}).`,
    cuerpo,
    envioTexto,
    '',
    `Seguí tu pedido acá: ${url}`,
    '',
    '¿Dudas? Respondé este mail y te ayudamos.',
    '',
    poweredByTexto,
  ].filter(x => x !== null).join('\n');

  const imagenes = visibles
    .map((i, n) => ({ cid: `producto${n}`, url: i.imagen }))
    .filter(x => IMAGEN_SHOPIFY.test(x.url || ''));

  return { asunto, html, texto, imagenes };
}

module.exports = { armarEmail };
