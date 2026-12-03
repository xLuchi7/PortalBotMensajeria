// SDK de JavaScript de Facebook, solo para el Embedded Signup de WhatsApp
// (botón "Conectar WhatsApp"). Se carga una vez y recién cuando hace falta.
// Ver docs/FUNCIONES.md › WhatsApp en un click.

let cargando = null;

export function cargarFacebook({ appId, version }) {
  if (window.FB) return Promise.resolve(window.FB);
  if (cargando) return cargando;
  cargando = new Promise((resolve, reject) => {
    window.fbAsyncInit = () => {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version });
      resolve(window.FB);
    };
    const s = document.createElement('script');
    s.src = 'https://connect.facebook.net/es_LA/sdk.js';
    s.async = true;
    s.defer = true;
    s.crossOrigin = 'anonymous';
    s.onerror = () => {
      cargando = null;
      s.remove();
      reject(new Error('No Se Pudo Cargar Facebook: Revisá Que No Lo Bloquee Una Extensión Del Navegador'));
    };
    document.body.appendChild(s);
  });
  return cargando;
}

const esDeFacebook = (origen) => {
  try {
    const host = new URL(origen).hostname;
    return host === 'facebook.com' || host.endsWith('.facebook.com');
  } catch {
    return false;
  }
};

// Abre el Embedded Signup. Tiene que llamarse directo desde el clic (si no, el
// navegador bloquea el popup), con el SDK ya cargado.
// Resuelve { code, wabaId, phoneNumberId } o rechaza con un Error con mensaje para el toast.
// Meta manda el code (callback de FB.login) y los ids (postMessage) por separado
// y en cualquier orden: se esperan los dos.
export function embeddedSignup({ configId, coexistencia = false }) {
  const FB = window.FB;
  if (!FB) return Promise.reject(new Error('Facebook Todavía Está Cargando: Probá De Nuevo En Unos Segundos'));

  return new Promise((resolve, reject) => {
    let code = null;
    let ids = null;
    let terminado = false;
    let espera = null;

    const fin = (err, valor) => {
      if (terminado) return;
      terminado = true;
      window.removeEventListener('message', alMensaje);
      clearTimeout(espera);
      if (err) reject(err);
      else resolve(valor);
    };
    const intentar = () => {
      if (code && ids) fin(null, { code, ...ids });
    };

    function alMensaje(ev) {
      if (!esDeFacebook(ev.origin)) return;
      let data;
      try { data = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data; } catch { return; }
      if (data?.type !== 'WA_EMBEDDED_SIGNUP') return;
      const d = data.data || {};
      if (data.event === 'FINISH' || data.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING') {
        ids = { wabaId: d.waba_id, phoneNumberId: d.phone_number_id };
        if (!ids.phoneNumberId) return fin(new Error('No Elegiste Un Número: Volvé A Conectar Y Agregá Tu Número De WhatsApp'));
        intentar();
      } else if (data.event === 'FINISH_ONLY_WABA') {
        fin(new Error('Se Creó Tu Cuenta, Pero Falta El Número: Volvé A Conectar Y Agregá Tu Número De WhatsApp'));
      } else if (data.event === 'CANCEL') {
        fin(Object.assign(new Error(d.error_message ? `Meta Avisó: ${d.error_message}` : 'Cerraste La Ventana Antes De Terminar'), { cancelado: !d.error_message }));
      } else if (data.event === 'ERROR') {
        fin(new Error(`Meta Avisó Un Error: ${d.error_message || 'probá de nuevo'}`));
      }
    }
    window.addEventListener('message', alMensaje);

    FB.login((respuesta) => {
      if (respuesta?.authResponse?.code) {
        code = respuesta.authResponse.code;
        intentar();
        // El postMessage puede llegar un instante después del callback.
        if (!ids) espera = setTimeout(() => fin(new Error('Meta No Nos Pasó Tu Número: Probá De Nuevo')), 8000);
      } else if (!terminado) {
        // Ventana cerrada sin terminar: el postMessage CANCEL (si llega) trae más detalle.
        espera = setTimeout(() => fin(Object.assign(new Error('Cerraste La Ventana Antes De Terminar'), { cancelado: true })), 1500);
      }
    }, {
      config_id: configId,
      response_type: 'code',
      override_default_response_type: true,
      extras: {
        setup: {},
        sessionInfoVersion: '3',
        ...(coexistencia ? { featureType: 'whatsapp_business_app_onboarding' } : {}),
      },
    });
  });
}
