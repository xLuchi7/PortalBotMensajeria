const config = require('../config');

// Firma "Powered by Ryu Hub" al pie de los mails que salen del portal (carritos,
// envíos, invitaciones). Va como tabla con estilos en línea (Gmail/Outlook) y el
// logo es texto (竜 sobre bermellón): los clientes de mail no muestran SVG y así
// no depende de una imagen remota bloqueada.

const BERMELLON = '#d2452e';

function poweredByHtml({ color = '#9a9eb3', fuente = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif" } = {}) {
  const marca = `<span style="display:inline-block;width:18px;height:18px;line-height:18px;border-radius:5px;background:${BERMELLON};color:#ffffff;font-size:11px;font-weight:700;text-align:center;vertical-align:middle;">竜</span>`
    + `&nbsp;<span style="vertical-align:middle;">Powered by <strong style="color:${color};font-weight:700;letter-spacing:0.02em;">Ryu Hub</strong></span>`;
  const contenido = config.appUrl
    ? `<a href="${config.appUrl}" style="color:${color};text-decoration:none;">${marca}</a>`
    : marca;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;">
  <tr><td align="center" style="padding:18px 0 4px;font-family:${fuente};font-size:11px;color:${color};">${contenido}</td></tr>
</table>`;
}

const poweredByTexto = '— Powered by Ryu Hub';

module.exports = { poweredByHtml, poweredByTexto };
