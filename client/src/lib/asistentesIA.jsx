// Asistentes de IA que se conectan al portal por MCP (tarjeta "Asistentes de IA" de
// Integraciones, components/AsistentesIAConexion.jsx). Todos usan el mismo
// servidor (`{APP_URL}/mcp`, OAuth propio con registro dinámico).
//
// - `abrir`: la pantalla de esa IA donde se agrega un conector personalizado. El
//   botón "Conectar X" del modal copia la dirección y abre esa pantalla.
// - `pasos`: lo que hay que hacer en la IA después de abrirla. `{ pegar: true }`
//   marca el paso donde se pega la dirección (ahí el modal la muestra con Copiar).
//   El último paso ("Permitir" en Ryu Hub) lo agrega el modal.
// - `directorio`: cuando Ryu Hub esté publicado en el directorio de esa IA (como
//   Firecrawl en claude.ai/directory/connectors/firecrawl), poner acá el link de la
//   ficha: el botón la abre directo y los pasos se reducen a Conectar → Permitir.
//   Ver docs/FUNCIONES.md › Asistentes de IA.
//
// Las pantallas de cada IA cambian seguido: si un cliente no encuentra un botón,
// revisar acá. Claude verificado 2026-12-17; el resto sale de guías públicas.

export const ASISTENTES = [
  {
    clave: 'claude',
    nombre: 'Claude',
    de: 'Anthropic',
    abrir: 'https://claude.ai/customize/connectors',
    directorio: null,
    pasos: [
      { texto: <>Arriba a la derecha tocá <strong>Agregar</strong> y elegí <strong>Conector personalizado</strong>.</> },
      { texto: <>En <strong>URL del servidor</strong> pegá la dirección (<kbd>Ctrl</kbd>+<kbd>V</kbd>) y tocá <strong>Continuar</strong>.</>, pegar: true },
    ],
    aviso: <>Claude va a decir que <strong>Anthropic no verificó este conector</strong>: es normal, aparece con todo lo que todavía no está en su directorio. Por eso tampoco vas a encontrar Ryu Hub en el buscador.</>,
    nota: 'Con el plan gratis de Claude entra un solo conector personalizado. En Claude Team o Enterprise lo agrega quien administra la organización.',
    usar: <>En un chat nuevo de Claude tocá <strong>+</strong> › <strong>Conectores</strong> y prendé <strong>Ryu Hub</strong>.</>,
  },
  {
    clave: 'chatgpt',
    nombre: 'ChatGPT',
    de: 'OpenAI',
    abrir: 'https://chatgpt.com/plugins',
    directorio: null,
    pasos: [
      { texto: <>Tocá <strong>+</strong> (o <strong>Agregar</strong>) y elegí <strong>Servidor MCP personalizado</strong>.</> },
      { texto: <>Ponele de nombre <strong>Ryu Hub</strong>, pegá la dirección (<kbd>Ctrl</kbd>+<kbd>V</kbd>), elegí autenticación <strong>OAuth</strong> y creálo.</>, pegar: true },
    ],
    aviso: <>ChatGPT puede avisar que la app no está verificada: es normal para conectores propios.</>,
    nota: 'Según tu plan, ChatGPT puede pedirte prender el Modo desarrollador (Configuración › Apps) antes de dejarte agregarlo.',
    usar: <>En un chat nuevo tocá <strong>+</strong> y elegí <strong>Ryu Hub</strong>.</>,
  },
  {
    clave: 'gemini',
    nombre: 'Gemini',
    de: 'Google',
    abrir: 'https://gemini.google.com/',
    directorio: null,
    pasos: [
      { texto: <>Abrí <strong>Configuración y ayuda</strong> › <strong>Apps conectadas</strong> › <strong>Agregar una app personalizada</strong>.</> },
      { texto: <>Ponele de nombre <strong>Ryu Hub</strong>, pegá la dirección (<kbd>Ctrl</kbd>+<kbd>V</kbd>) y guardá.</>, pegar: true },
    ],
    nota: 'Google lo está habilitando de a poco (planes AI Pro y Ultra, algunos países). Si no ves la opción, todavía no llegó a tu cuenta.',
    usar: <>Pedile a Gemini lo que necesites mencionando <strong>Ryu Hub</strong>.</>,
  },
  {
    clave: 'grok',
    nombre: 'Grok',
    de: 'xAI',
    abrir: 'https://grok.com/connectors',
    directorio: null,
    pasos: [
      { texto: <>Tocá <strong>Nuevo conector</strong> y elegí <strong>Personalizado</strong>.</> },
      { texto: <>Ponele de nombre <strong>Ryu Hub</strong>, pegá la dirección (<kbd>Ctrl</kbd>+<kbd>V</kbd>) y guardá.</>, pegar: true },
    ],
    nota: 'En Grok Business o Enterprise lo agrega quien administra el equipo.',
    usar: <>En un chat nuevo prendé el conector <strong>Ryu Hub</strong>.</>,
  },
  {
    clave: 'perplexity',
    nombre: 'Perplexity',
    de: 'Perplexity',
    abrir: 'https://www.perplexity.ai/account/connectors',
    directorio: null,
    pasos: [
      { texto: <>Tocá <strong>Agregar conector</strong> y elegí <strong>Personalizado</strong> (o <strong>MCP remoto</strong>).</> },
      { texto: <>Ponele de nombre <strong>Ryu Hub</strong>, pegá la dirección (<kbd>Ctrl</kbd>+<kbd>V</kbd>), autenticación <strong>OAuth</strong>, y guardá.</>, pegar: true },
    ],
    nota: 'Los conectores personalizados están en los planes Pro y Max.',
    usar: <>En una búsqueda nueva prendé <strong>Ryu Hub</strong> en las fuentes.</>,
  },
  {
    clave: 'otra',
    nombre: 'Otra IA',
    de: 'Cursor, VS Code, Le Chat…',
    abrir: null,
    directorio: null,
    pasos: [
      { texto: <>En la configuración de tu IA buscá <strong>Conectores</strong>, <strong>MCP</strong> o <strong>Apps personalizadas</strong>.</> },
      { texto: <>Agregá uno nuevo de tipo <strong>remoto / HTTP</strong> y pegá la dirección (<kbd>Ctrl</kbd>+<kbd>V</kbd>).</>, pegar: true },
    ],
    nota: 'Sirve cualquier app compatible con MCP remoto y OAuth.',
  },
];
