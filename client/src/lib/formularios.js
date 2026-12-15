// Formularios de WhatsApp (Meta los llama "Flows"): modelos, tipos de pregunta y
// las mismas reglas que valida flowService.validar, para avisar antes de ir a Meta.
// Lo usan /formularios y su asistente (FormularioAsistente).

// Estado del Flow en Meta → texto y tono de la pastilla (.pl-estado).
export const ESTADO = {
  DRAFT: { texto: 'Borrador', tono: 'pausa' },
  PUBLISHED: { texto: 'Publicado', tono: 'ok' },
  DEPRECATED: { texto: 'Dado de baja', tono: 'nada' },
  BLOCKED: { texto: 'Bloqueado por Meta', tono: 'mal' },
  THROTTLED: { texto: 'Limitado por Meta', tono: 'espera' },
};

// Largo máximo del nombre de cada pregunta (límites de Meta) y cuántas opciones lleva.
export const TIPOS = {
  texto: { label: 'Texto corto', icono: 'edit', max: 20 },
  parrafo: { label: 'Texto largo', icono: 'fileText', max: 20 },
  email: { label: 'Mail', icono: 'mail', max: 20 },
  telefono: { label: 'Teléfono', icono: 'phone', max: 20 },
  numero: { label: 'Número', icono: 'barChart', max: 20 },
  fecha: { label: 'Fecha', icono: 'calendar', max: 40 },
  lista: { label: 'Lista desplegable', icono: 'chevronDown', max: 20, opciones: 200 },
  eleccion: { label: 'Una opción', icono: 'checkCircle', max: 30, opciones: 20 },
  varias: { label: 'Varias opciones', icono: 'check', max: 30, opciones: 20 },
};

export const LIMITES = { nombre: 60, titulo: 30, intro: 500, botonEnviar: 35, mensaje: 1024, botonAbrir: 20, opcion: 30, campos: 15 };

const c = (tipo, etiqueta, requerido = true, opciones) => ({ tipo, etiqueta, requerido, ...(opciones ? { opciones } : {}) });

export const MODELOS = [
  {
    clave: 'contacto', icono: 'mail', titulo: 'Pedido de contacto', texto: 'Nombre, mail y la consulta para responderle después.',
    datos: {
      nombre: 'Contacto', categoria: 'contacto', titulo: 'Dejanos tus datos', intro: 'Completá tus datos y te respondemos a la brevedad.',
      mensaje: '¡Hola! Para ayudarte mejor, dejanos tus datos acá 👇', botonAbrir: 'Completar', botonEnviar: 'Enviar',
      campos: [c('texto', 'Nombre'), c('email', 'Mail', false), c('parrafo', 'Tu consulta')],
    },
  },
  {
    clave: 'reclamo', icono: 'alertTriangle', titulo: 'Reclamo o cambio', texto: 'Número de pedido, motivo y qué pasó.',
    datos: {
      nombre: 'Reclamo', categoria: 'soporte', reclamo: true, titulo: 'Contanos qué pasó', intro: 'Con estos datos lo revisamos y te respondemos por acá.',
      mensaje: 'Lamentamos el inconveniente. Completá este formulario y lo resolvemos 👇', botonAbrir: 'Hacer el reclamo', botonEnviar: 'Enviar reclamo',
      campos: [c('texto', 'Número de pedido'), c('lista', 'Motivo', true, ['Llegó dañado', 'Llegó otro producto', 'No llegó', 'Quiero cambiarlo', 'Otro']), c('parrafo', 'Contanos qué pasó')],
    },
  },
  {
    clave: 'envio', icono: 'truck', titulo: 'Datos de envío', texto: 'La dirección completa para despachar un pedido.',
    datos: {
      nombre: 'Datos de envío', categoria: 'otro', titulo: 'Datos de envío', intro: 'Completá a dónde te mandamos el pedido.',
      mensaje: 'Para despachar tu pedido necesitamos estos datos 👇', botonAbrir: 'Cargar datos', botonEnviar: 'Confirmar datos',
      campos: [c('texto', 'Nombre y apellido'), c('texto', 'DNI'), c('texto', 'Dirección'), c('texto', 'Ciudad'), c('texto', 'Provincia'), c('texto', 'Código postal'), c('telefono', 'Teléfono', false)],
    },
  },
  {
    clave: 'presupuesto', icono: 'wallet', titulo: 'Pedir presupuesto', texto: 'Qué necesita, cuánto y para cuándo.',
    datos: {
      nombre: 'Presupuesto', categoria: 'ventas', titulo: 'Pedí tu presupuesto', intro: 'Contanos qué necesitás y te pasamos el precio.',
      mensaje: '¡Genial! Completá esto y te armamos el presupuesto 👇', botonAbrir: 'Pedir presupuesto', botonEnviar: 'Enviar',
      campos: [c('texto', 'Nombre'), c('parrafo', '¿Qué necesitás?'), c('numero', 'Cantidad', false), c('fecha', '¿Para cuándo lo necesitás?', false)],
    },
  },
  {
    clave: 'encuesta', icono: 'checkCircle', titulo: 'Encuesta', texto: 'Cómo lo atendieron y si los recomendaría.',
    datos: {
      nombre: 'Encuesta de satisfacción', categoria: 'encuesta', titulo: '¿Cómo te fue?', intro: 'Son dos preguntas y nos ayudan un montón.',
      mensaje: '¡Gracias por tu compra! ¿Nos contás cómo te fue? 👇', botonAbrir: 'Responder', botonEnviar: 'Enviar',
      campos: [c('eleccion', '¿Cómo te atendimos?', true, ['Excelente', 'Bien', 'Regular', 'Mal']), c('eleccion', '¿Nos recomendarías?', true, ['Sí', 'Tal vez', 'No']), c('parrafo', 'Comentarios', false)],
    },
  },
  {
    clave: 'turno', icono: 'calendar', titulo: 'Reservar turno', texto: 'Día y horario que prefiere.',
    datos: {
      nombre: 'Turno', categoria: 'turnos', titulo: 'Reservá tu turno', intro: 'Elegí el día y el horario. Te confirmamos por acá.',
      mensaje: 'Elegí cuándo te queda bien 👇', botonAbrir: 'Elegir turno', botonEnviar: 'Pedir turno',
      campos: [c('texto', 'Nombre'), c('fecha', 'Día'), c('lista', 'Horario', true, ['Mañana', 'Tarde', 'Noche']), c('parrafo', 'Comentarios', false)],
    },
  },
];

export const BLANCO = {
  clave: 'blanco', icono: 'edit', titulo: 'En blanco', texto: 'Armalo desde cero.',
  datos: {
    nombre: '', categoria: 'otro', titulo: '', intro: '', mensaje: 'Completá este formulario 👇', botonAbrir: 'Completar', botonEnviar: 'Enviar',
    campos: [c('texto', '')],
  },
};

export const copia = d => JSON.parse(JSON.stringify(d));
export const nuevaPregunta = () => c('texto', '');

// Un nombre que no esté usado: "Reclamo", "Reclamo 2", "Reclamo 3"…
export function nombreLibre(base, usados) {
  const limpio = String(base || '').trim().slice(0, LIMITES.nombre);
  if (!limpio) return '';
  const tomado = n => usados.has(n.toLowerCase());
  if (!tomado(limpio)) return limpio;
  for (let i = 2; i < 100; i++) {
    const n = `${limpio.slice(0, LIMITES.nombre - String(i).length - 1)} ${i}`;
    if (!tomado(n)) return n;
  }
  return limpio;
}

const largo = v => String(v ?? '').replace(/\s+/g, ' ').trim().length;
const opcionesDe = k => (k.opciones || []).map(o => String(o).trim()).filter(Boolean);

// Lo que falta en las preguntas para poder seguir. Devuelve [{ i?, texto }] (i = pregunta).
export function problemasPreguntas(f) {
  const out = [];
  if (!largo(f.titulo)) out.push({ campo: 'titulo', texto: 'Escribí el título del formulario.' });
  else if (largo(f.titulo) > LIMITES.titulo) out.push({ campo: 'titulo', texto: `El título puede tener hasta ${LIMITES.titulo} letras.` });
  if (String(f.intro || '').trim().length > LIMITES.intro) out.push({ campo: 'intro', texto: `La introducción puede tener hasta ${LIMITES.intro} letras.` });
  const vistos = new Set();
  f.campos.forEach((k, i) => {
    const t = TIPOS[k.tipo];
    const n = i + 1;
    const nombre = String(k.etiqueta || '').replace(/\s+/g, ' ').trim();
    if (!nombre) out.push({ i, texto: `Escribí la pregunta ${n}.` });
    else if (nombre.length > t.max) out.push({ i, texto: `La pregunta ${n} puede tener hasta ${t.max} letras.` });
    else if (vistos.has(nombre.toLowerCase())) out.push({ i, texto: `Hay dos preguntas que dicen «${nombre}».` });
    vistos.add(nombre.toLowerCase());
    if (t.opciones) {
      const ops = opcionesDe(k);
      if (ops.length < 2) out.push({ i, texto: `La pregunta ${n} necesita al menos 2 opciones.` });
      else if (ops.length > t.opciones) out.push({ i, texto: `La pregunta ${n} puede tener hasta ${t.opciones} opciones.` });
      else if (ops.some(o => o.length > LIMITES.opcion)) out.push({ i, texto: `Cada opción puede tener hasta ${LIMITES.opcion} letras.` });
      else if (new Set(ops.map(o => o.toLowerCase())).size !== ops.length) out.push({ i, texto: `Hay opciones repetidas en la pregunta ${n}.` });
    }
  });
  if (!f.campos.length) out.push({ texto: 'Agregá al menos una pregunta.' });
  if (largo(f.botonEnviar) > LIMITES.botonEnviar) out.push({ campo: 'botonEnviar', texto: `El botón para enviar puede tener hasta ${LIMITES.botonEnviar} letras.` });
  return out;
}

export function problemasMensaje(f) {
  if (!String(f.mensaje || '').trim()) return 'Escribí el mensaje que acompaña al formulario.';
  if (String(f.mensaje).trim().length > LIMITES.mensaje) return `El mensaje puede tener hasta ${LIMITES.mensaje} letras.`;
  if (!largo(f.botonAbrir)) return 'Escribí el texto del botón que lo abre.';
  if (largo(f.botonAbrir) > LIMITES.botonAbrir) return `El botón para abrirlo puede tener hasta ${LIMITES.botonAbrir} letras.`;
  return null;
}

// Lo que se manda a la API: las opciones limpias (sin renglones vacíos).
export function paraGuardar(f, publicar) {
  return { ...f, campos: f.campos.map(k => (TIPOS[k.tipo].opciones ? { ...k, opciones: opcionesDe(k) } : k)), publicar };
}

export const cuantasPreguntas = n => `${n} ${n === 1 ? 'pregunta' : 'preguntas'}`;
