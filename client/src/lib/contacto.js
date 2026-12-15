// WhatsApp de Ryu para quien quiere contratar un plan (landing y login).
// Se configura con VITE_CONTACTO_WHATSAPP (solo dígitos, con código de país: 5493...);
// es de Vite, así que tiene que estar cargada al momento del build. Vacía: no se muestra.
const numero = String(import.meta.env.VITE_CONTACTO_WHATSAPP || '').replace(/\D/g, '');

export const linkContacto = numero
  ? `https://wa.me/${numero}?text=${encodeURIComponent('Hola! Quiero contratar un plan de Ryu Hub')}`
  : null;

// Mail de contacto para privacidad y soporte (política de privacidad, revisión de las apps
// de Shopify y Tiendanube). VITE_CONTACTO_EMAIL, también al momento del build.
export const emailContacto = String(import.meta.env.VITE_CONTACTO_EMAIL || '').trim() || null;
export const linkWhatsApp = numero ? `https://wa.me/${numero}` : null;
