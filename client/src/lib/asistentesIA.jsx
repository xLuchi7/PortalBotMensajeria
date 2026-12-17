// Asistentes de IA que se conectan al portal por MCP (tarjeta "Asistentes de IA" de
// Integraciones, components/AsistentesIAConexion.jsx). Todos usan el mismo
// servidor (`{APP_URL}/mcp`, OAuth propio con registro dinámico).
//
// - `abrir`: la pantalla de esa IA donde se agrega un conector personalizado. El
//   botón copia la dirección y abre esa pantalla; `pasos` es lo que queda por hacer ahí.
// - `directorio`: cuando Ryu Hub esté publicado en el directorio de esa IA (como
//   Firecrawl en claude.ai/directory/connectors/firecrawl), poner acá el link de la
//   ficha: el botón pasa a ser de un click (abre la ficha → Conectar → Permitir).
//   Ver docs/FUNCIONES.md › Asistentes de IA.
//
// Las rutas de los menús las cambian seguido: revisarlas si un cliente no las encuentra.

export const ASISTENTES = [
  {
    clave: 'claude',
    nombre: 'Claude',
    de: 'Anthropic',
    abrir: 'https://claude.ai/customize/connectors',
    directorio: null,
    pasos: [
      <>Tocá <strong>+ Agregar</strong> › <strong>Agregar conector personalizado</strong>.</>,
      <>Nombre: <strong>Ryu Hub</strong>. En la dirección pegá con <strong>Ctrl+V</strong> y tocá <strong>Agregar</strong>.</>,
      <>Tocá <strong>Conectar</strong>: se abre Ryu Hub y elegís <strong>Permitir</strong>.</>,
    ],
    nota: 'Con el plan gratis entra un solo conector personalizado. En Claude Team o Enterprise lo agrega quien administra la organización.',
  },
  {
    clave: 'chatgpt',
    nombre: 'ChatGPT',
    de: 'OpenAI',
    abrir: 'https://chatgpt.com/plugins',
    directorio: null,
    pasos: [
      <>Tocá <strong>+</strong> › <strong>Agregar servidor MCP personalizado</strong>.</>,
      <>Nombre: <strong>Ryu Hub</strong>. Pegá la dirección con <strong>Ctrl+V</strong>, autenticación <strong>OAuth</strong>, y creálo.</>,
      <>Se abre Ryu Hub: elegís <strong>Permitir</strong> y listo.</>,
    ],
    nota: 'Según tu plan, ChatGPT puede pedirte prender el Modo desarrollador (Configuración › Apps) antes de dejarte agregarlo.',
  },
  {
    clave: 'gemini',
    nombre: 'Gemini',
    de: 'Google',
    abrir: 'https://gemini.google.com/',
    directorio: null,
    pasos: [
      <>Abrí <strong>Configuración y ayuda</strong> › <strong>Apps conectadas</strong> › <strong>Agregar una app personalizada</strong>.</>,
      <>Nombre: <strong>Ryu Hub</strong>. Pegá la dirección con <strong>Ctrl+V</strong> y guardá.</>,
      <>Se abre Ryu Hub: elegís <strong>Permitir</strong> y listo.</>,
    ],
    nota: 'Google lo está habilitando de a poco (planes AI Pro y Ultra, algunos países). Si no ves la opción, todavía no llegó a tu cuenta.',
  },
  {
    clave: 'grok',
    nombre: 'Grok',
    de: 'xAI',
    abrir: 'https://grok.com/connectors',
    directorio: null,
    pasos: [
      <>Tocá <strong>Nuevo conector</strong> › <strong>Personalizado</strong>.</>,
      <>Nombre: <strong>Ryu Hub</strong>. Pegá la dirección con <strong>Ctrl+V</strong> y guardá.</>,
      <>Se abre Ryu Hub: elegís <strong>Permitir</strong> y listo.</>,
    ],
    nota: 'En Grok Business o Enterprise lo agrega quien administra el equipo.',
  },
  {
    clave: 'perplexity',
    nombre: 'Perplexity',
    de: 'Perplexity',
    abrir: 'https://www.perplexity.ai/account/connectors',
    directorio: null,
    pasos: [
      <>Tocá <strong>Agregar conector</strong> › <strong>Personalizado</strong> (o <strong>MCP remoto</strong>).</>,
      <>Nombre: <strong>Ryu Hub</strong>. Pegá la dirección con <strong>Ctrl+V</strong>, autenticación <strong>OAuth</strong>, y guardá.</>,
      <>Se abre Ryu Hub: elegís <strong>Permitir</strong> y listo.</>,
    ],
    nota: 'Los conectores personalizados están en los planes Pro y Max.',
  },
  {
    clave: 'otra',
    nombre: 'Otra IA',
    de: 'Cursor, VS Code, Le Chat…',
    abrir: null,
    directorio: null,
    pasos: [
      <>Buscá en su configuración la parte de <strong>conectores</strong>, <strong>MCP</strong> o <strong>apps personalizadas</strong>.</>,
      <>Agregá uno nuevo de tipo <strong>remoto / HTTP</strong> y pegá la dirección con <strong>Ctrl+V</strong>.</>,
      <>Cuando se abra Ryu Hub, elegís <strong>Permitir</strong>.</>,
    ],
    nota: 'Sirve cualquier app compatible con MCP remoto y OAuth.',
  },
];
