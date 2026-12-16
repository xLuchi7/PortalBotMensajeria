// WhatsApp de Ryu para quien quiere contratar un plan (landing y login).
// Se configura con VITE_CONTACTO_WHATSAPP (solo dígitos, con código de país: 5493...);
// es de Vite, así que tiene que estar cargada al momento del build. Vacía: no se muestra.
const numero = String(import.meta.env.VITE_CONTACTO_WHATSAPP || '').replace(/\D/g, '');

export const linkContacto = numero
  ? `https://wa.me/${numero}?text=${encodeURIComponent('Hola! Quiero contratar un plan de Ryu Hub')}`
  : null;

// Mail de soporte de Ryu (página /soporte, la URL de soporte de las apps de Shopify y Tiendanube).
export const emailSoporte = 'ryuhub.support@gmail.com';

// Mail de contacto para privacidad (política de privacidad, revisión de las apps de Shopify
// y Tiendanube). VITE_CONTACTO_EMAIL, también al momento del build; sin ella, el de soporte.
export const emailContacto = String(import.meta.env.VITE_CONTACTO_EMAIL || '').trim() || emailSoporte;
export const linkWhatsApp = numero ? `https://wa.me/${numero}` : null;
