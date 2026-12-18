// Asistentes de IA que se conectan al portal por MCP (tarjeta "Asistentes de IA" de
// Integraciones, components/AsistentesIAConexion.jsx). Todos usan el mismo
// servidor (`{APP_URL}/mcp`, OAuth propio con registro dinámico).
//
// - `abrir`: la pantalla de esa IA donde se agrega un conector personalizado. El
//   botón "Conectar X" del modal copia la dirección y abre esa pantalla.
// - `pasos`: lo que hay que hacer en la IA después de abrirla. `{ pegar: true }`
//   marca el paso donde se pega la dirección (ahí el modal la muestra con Copiar).
//   El primero (Conectar), el de Permitir en Ryu Hub y el de usarlo los agrega el modal.
// - `captura` (en cada paso y en `usarCaptura`): el dibujo de esa pantalla con lo que
//   hay que tocar resaltado (components/CapturaIA.jsx). No es una foto de la IA: si
//   cambian un botón de nombre, se corrige el texto acá.
// - `directorio`: cuando Ryu Hub esté publicado en el directorio de esa IA (como
//   Firecrawl en claude.ai/directory/connectors/firecrawl), poner acá el link de la
//   ficha: el botón la abre directo y los pasos se reducen a Conectar → Permitir.
// - `apps`: cómo se presenta esa IA al registrarse (`client_name`, en minúsculas):
//   con eso la conexión se pinta en su botón (verde = conectada).
//   Ver docs/FUNCIONES.md › Asistentes de IA.
//
// Las pantallas de cada IA cambian seguido: si un cliente no encuentra un botón,
// revisar acá. Claude verificado 2026-12-17; el resto sale de guías públicas.

import Icon from '../components/Icon.jsx';

export const DIRECCION = 'url'; // en `campos`: ahí va la dirección de Ryu Hub
// En `chat`: un chat nuevo de esa IA con el pedido ya escrito ({texto}). Sin {texto}, la IA
// no lo acepta en el link: se abre el chat y el pedido queda copiado para pegarlo
// ("Revisar y aprender" de Chats, components/RevisarConIA.jsx).

export const ASISTENTES = [
  {
    clave: 'claude',
    nombre: 'Claude',
    de: 'Anthropic',
    logo: 'm4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z',
    apps: ['claude', 'anthropic'],
    abrir: 'https://claude.ai/customize/connectors',
    chat: 'https://claude.ai/new?q={texto}',
    directorio: null,
    pasos: [
      {
        texto: <>En la pantalla de <strong>Conectores</strong> de Claude, arriba a la derecha tocá <strong>Agregar</strong> y elegí <strong>Conector personalizado</strong>.</>,
        captura: { tipo: 'menu', url: 'claude.ai/customize/connectors', lado: ['Estilos', 'Habilidades', 'Conectores'], ladoActivo: 2, titulo: 'Conectores', boton: 'Agregar', opciones: ['Explorar conectores', 'Conector personalizado'], elegida: 1 },
      },
      {
        texto: <>En <strong>URL del servidor</strong> pegá la dirección (<kbd>Ctrl</kbd>+<kbd>V</kbd>, en el celu mantené apretado y <strong>Pegar</strong>) y tocá <strong>Continuar</strong>. El nombre lo pone solo.</>,
        pegar: true,
        captura: { tipo: 'form', url: 'claude.ai/customize/connectors', titulo: 'Agregar conector personalizado', campos: [{ label: 'URL del servidor', valor: DIRECCION }], boton: 'Continuar' },
      },
    ],
    aviso: <>Antes de Permitir, Claude puede decir que <strong>Anthropic no verificó este conector</strong>: es normal, aparece con todo lo que todavía no está en su directorio. Tocá <strong>Continuar</strong> igual.</>,
    nota: 'Con el plan gratis de Claude entra un solo conector personalizado. En Claude Team o Enterprise lo agrega quien administra la organización.',
    usar: <>En un chat nuevo de Claude tocá <strong>+</strong> › <strong>Conectores</strong> y prendé <strong>Ryu Hub</strong>. Después preguntale lo que quieras.</>,
    usarCaptura: { tipo: 'usar', url: 'claude.ai/new', menu: 'Conectores' },
  },
  {
    clave: 'chatgpt',
    nombre: 'ChatGPT',
    de: 'OpenAI',
    logo: 'M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z',
    apps: ['chatgpt', 'openai'],
    abrir: 'https://chatgpt.com/plugins',
    chat: 'https://chatgpt.com/?q={texto}',
    directorio: null,
    pasos: [
      {
        texto: <>Tocá <strong>+</strong> (o <strong>Agregar</strong>) y elegí <strong>Servidor MCP personalizado</strong>.</>,
        captura: { tipo: 'menu', url: 'chatgpt.com/plugins', lado: ['General', 'Apps', 'Seguridad'], ladoActivo: 1, titulo: 'Apps', boton: '+ Agregar', opciones: ['Explorar apps', 'Servidor MCP personalizado'], elegida: 1 },
      },
      {
        texto: <>De nombre poné <strong>Ryu Hub</strong>, pegá la dirección (<kbd>Ctrl</kbd>+<kbd>V</kbd>), en autenticación elegí <strong>OAuth</strong> y tocá <strong>Crear</strong>.</>,
        pegar: true,
        captura: { tipo: 'form', url: 'chatgpt.com/plugins', titulo: 'Nuevo servidor MCP', campos: [{ label: 'Nombre', valor: 'Ryu Hub' }, { label: 'URL', valor: DIRECCION }, { label: 'Autenticación', valor: 'OAuth' }], boton: 'Crear' },
      },
    ],
    aviso: <>ChatGPT puede avisar que la app no está verificada: es normal para conectores propios.</>,
    nota: 'Según tu plan, ChatGPT puede pedirte prender el Modo desarrollador (Configuración › Apps) antes de dejarte agregarlo.',
    usar: <>En un chat nuevo tocá <strong>+</strong> y elegí <strong>Ryu Hub</strong>.</>,
    usarCaptura: { tipo: 'usar', url: 'chatgpt.com', menu: 'Apps' },
  },
  {
    clave: 'gemini',
    nombre: 'Gemini',
    de: 'Google',
    logo: 'M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81',
    apps: ['gemini', 'google'],
    abrir: 'https://gemini.google.com/',
    chat: 'https://gemini.google.com/app',
    directorio: null,
    pasos: [
      {
        texto: <>Abrí <strong>Configuración y ayuda</strong> › <strong>Apps conectadas</strong> y tocá <strong>Agregar una app personalizada</strong>.</>,
        captura: { tipo: 'menu', url: 'gemini.google.com', lado: ['Actividad', 'Apps conectadas', 'Tema'], ladoActivo: 1, titulo: 'Apps conectadas', boton: 'Agregar una app personalizada' },
      },
      {
        texto: <>De nombre poné <strong>Ryu Hub</strong>, pegá la dirección (<kbd>Ctrl</kbd>+<kbd>V</kbd>) y tocá <strong>Guardar</strong>.</>,
        pegar: true,
        captura: { tipo: 'form', url: 'gemini.google.com', titulo: 'App personalizada', campos: [{ label: 'Nombre', valor: 'Ryu Hub' }, { label: 'URL', valor: DIRECCION }], boton: 'Guardar' },
      },
    ],
    nota: 'Google lo está habilitando de a poco (planes AI Pro y Ultra, algunos países). Si no ves la opción, todavía no llegó a tu cuenta.',
    usar: <>Pedile a Gemini lo que necesites mencionando <strong>@Ryu Hub</strong>.</>,
    usarCaptura: { tipo: 'usar', url: 'gemini.google.com', texto: '@Ryu Hub ¿cuánto vendí hoy?' },
  },
  {
    clave: 'grok',
    nombre: 'Grok',
    de: 'xAI',
    logo: 'M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z',
    apps: ['grok', 'xai'],
    abrir: 'https://grok.com/connectors',
    chat: 'https://grok.com/?q={texto}',
    directorio: null,
    pasos: [
      {
        texto: <>Tocá <strong>Nuevo conector</strong> y elegí <strong>Personalizado</strong>.</>,
        captura: { tipo: 'menu', url: 'grok.com/connectors', lado: ['Cuenta', 'Conectores'], ladoActivo: 1, titulo: 'Conectores', boton: 'Nuevo conector', opciones: ['Del directorio', 'Personalizado'], elegida: 1 },
      },
      {
        texto: <>De nombre poné <strong>Ryu Hub</strong>, pegá la dirección (<kbd>Ctrl</kbd>+<kbd>V</kbd>) y tocá <strong>Guardar</strong>.</>,
        pegar: true,
        captura: { tipo: 'form', url: 'grok.com/connectors', titulo: 'Conector personalizado', campos: [{ label: 'Nombre', valor: 'Ryu Hub' }, { label: 'URL', valor: DIRECCION }], boton: 'Guardar' },
      },
    ],
    nota: 'En Grok Business o Enterprise lo agrega quien administra el equipo.',
    usar: <>En un chat nuevo prendé el conector <strong>Ryu Hub</strong>.</>,
    usarCaptura: { tipo: 'usar', url: 'grok.com', menu: 'Conectores' },
  },
  {
    clave: 'perplexity',
    nombre: 'Perplexity',
    de: 'Perplexity',
    logo: 'M22.3977 7.0896h-2.3106V.0676l-7.5094 6.3542V.1577h-1.1554v6.1966L4.4904 0v7.0896H1.6023v10.3976h2.8882V24l6.932-6.3591v6.2005h1.1554v-6.0469l6.9318 6.1807v-6.4879h2.8882V7.0896zm-3.4657-4.531v4.531h-5.355l5.355-4.531zm-13.2862.0676 4.8691 4.4634H5.6458V2.6262zM2.7576 16.332V8.245h7.8476l-6.1149 6.1147v1.9723H2.7576zm2.8882 5.0404v-3.8852h.0001v-2.6488l5.7763-5.7764v7.0111l-5.7764 5.2993zm12.7086.0248-5.7766-5.1509V9.0618l5.7766 5.7766v6.5588zm2.8882-5.0652h-1.733v-1.9723L13.3948 8.245h7.8478v8.087z',
    apps: ['perplexity'],
    abrir: 'https://www.perplexity.ai/account/connectors',
    chat: 'https://www.perplexity.ai/search?q={texto}',
    directorio: null,
    pasos: [
      {
        texto: <>Tocá <strong>Agregar conector</strong> y elegí <strong>Personalizado</strong> (o <strong>MCP remoto</strong>).</>,
        captura: { tipo: 'menu', url: 'perplexity.ai/account/connectors', lado: ['Cuenta', 'Conectores'], ladoActivo: 1, titulo: 'Conectores', boton: 'Agregar conector', opciones: ['Del directorio', 'Personalizado'], elegida: 1 },
      },
      {
        texto: <>De nombre poné <strong>Ryu Hub</strong>, pegá la dirección (<kbd>Ctrl</kbd>+<kbd>V</kbd>), autenticación <strong>OAuth</strong>, y tocá <strong>Guardar</strong>.</>,
        pegar: true,
        captura: { tipo: 'form', url: 'perplexity.ai/account/connectors', titulo: 'Conector personalizado', campos: [{ label: 'Nombre', valor: 'Ryu Hub' }, { label: 'URL', valor: DIRECCION }, { label: 'Autenticación', valor: 'OAuth' }], boton: 'Guardar' },
      },
    ],
    nota: 'Los conectores personalizados están en los planes Pro y Max.',
    usar: <>En una búsqueda nueva prendé <strong>Ryu Hub</strong> en las fuentes.</>,
    usarCaptura: { tipo: 'usar', url: 'perplexity.ai', menu: 'Fuentes' },
  },
  {
    clave: 'otra',
    nombre: 'Otra IA',
    de: 'Cursor, VS Code, Le Chat…',
    apps: [],
    abrir: null,
    directorio: null,
    pasos: [
      {
        texto: <>En la configuración de tu IA buscá <strong>Conectores</strong>, <strong>MCP</strong> o <strong>Apps personalizadas</strong> y agregá uno nuevo de tipo <strong>remoto / HTTP</strong>.</>,
        captura: { tipo: 'menu', url: 'Configuración', lado: ['General', 'MCP'], ladoActivo: 1, titulo: 'Servidores MCP', boton: 'Agregar', opciones: ['Local (comando)', 'Remoto (HTTP)'], elegida: 1 },
      },
      {
        texto: <>Pegá la dirección (<kbd>Ctrl</kbd>+<kbd>V</kbd>) y guardá.</>,
        pegar: true,
        captura: { tipo: 'form', url: 'Configuración', titulo: 'Servidor remoto', campos: [{ label: 'Nombre', valor: 'Ryu Hub' }, { label: 'URL', valor: DIRECCION }], boton: 'Guardar' },
      },
    ],
    nota: 'Sirve cualquier app compatible con MCP remoto y OAuth.',
  },
];

// Link a un chat nuevo de esa IA con `texto` escrito (si la IA lo acepta). null = no tiene.
export function linkChat(a, texto) {
  if (!a?.chat) return null;
  return a.chat.replace('{texto}', encodeURIComponent(texto));
}

// Copia en el mismo click, antes de abrir la otra pestaña: después la página pierde
// el foco y el portapapeles del navegador ya no deja escribir.
export function copiarYa(texto) {
  const t = document.createElement('textarea');
  t.value = texto;
  t.setAttribute('readonly', '');
  t.style.position = 'fixed';
  t.style.opacity = '0';
  // Dentro del <dialog> abierto, si no el modal se queda con el foco y no copia.
  (document.querySelector('dialog[open]') || document.body).appendChild(t);
  t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  t.remove();
  return ok;
}

// Logo de la IA (`logo`: path de Simple Icons, CC0, en 24×24), del color del texto.
export function LogoIA({ a, className = 'logo-ia' }) {
  if (!a?.logo) return null;
  return <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d={a.logo} /></svg>;
}

// Logo (o inicial) de la IA en su botón (verde = conectada).
export function Inicial({ a, grande = false, conectado = false }) {
  return (
    <span className={`asistente-inicial ${grande ? 'is-grande' : ''} ${conectado ? 'is-conectado' : ''}`.trim()} aria-hidden="true">
      {a.clave === 'otra' ? <Icon name="plug" /> : a.logo ? <LogoIA a={a} /> : a.nombre[0]}
    </span>
  );
}

// Las IA que conectó el propio usuario (GET /claude), en el orden de ASISTENTES.
export function misAsistentes(data) {
  const mias = (data?.conexiones || []).filter(c => c.mia);
  return ASISTENTES.filter(a => mias.some(c => asistenteDeApp(c.nombreApp) === a.clave));
}

// A qué botón va cada conexión, por el nombre con el que se registró la IA.
export function asistenteDeApp(nombreApp) {
  const n = String(nombreApp || '').toLowerCase();
  return (ASISTENTES.find(a => a.apps.some(p => n.includes(p))) || ASISTENTES[ASISTENTES.length - 1]).clave;
}
