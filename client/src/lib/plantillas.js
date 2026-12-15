// Plantillas de WhatsApp: estados, modelos y las reglas de Meta que el asistente
// (components/PlantillaAsistente.jsx) chequea en vivo. El servidor las vuelve a
// validar en whatsappService.validarPlantilla.

export const ESTADO = {
  APPROVED: { texto: 'Aprobada', tono: 'ok', grupo: 'aprobadas' },
  PENDING: { texto: 'En revisión', tono: 'espera', grupo: 'revision' },
  IN_APPEAL: { texto: 'En apelación', tono: 'espera', grupo: 'revision' },
  REJECTED: { texto: 'Rechazada', tono: 'mal', grupo: 'corregir' },
  PAUSED: { texto: 'Pausada', tono: 'pausa', grupo: 'corregir' },
  DISABLED: { texto: 'Deshabilitada', tono: 'mal', grupo: 'corregir' },
};

export const CATEGORIA = { MARKETING: 'Para vender', UTILITY: 'Para avisar', AUTHENTICATION: 'Códigos de verificación' };

// Por qué Meta la frenó y qué hacer, en criollo.
const MOTIVO = {
  INVALID_FORMAT: 'El formato no es válido. Revisá los datos y sus ejemplos.',
  ABUSIVE_CONTENT: 'Meta consideró que el contenido no está permitido. Probá con un texto más neutro.',
  TAG_CONTENT_MISMATCH: 'La categoría no coincide con el mensaje: si vende o promociona algo, va como «Para vender».',
  PROMOTIONAL: 'Es promocional: va como «Para vender».',
  INCORRECT_CATEGORY: 'La categoría no coincide con el mensaje. Probá con la otra.',
  CATEGORY_NOT_AVAILABLE: 'Esa categoría no está disponible para tu cuenta. Probá con la otra.',
  SCAM: 'Meta lo marcó como posible estafa. Evitá links acortados y promesas exageradas.',
};

export function motivoDe(p) {
  if (p.estado === 'PAUSED') return 'Meta la pausó porque varias personas la reportaron o bloquearon. Revisá el texto y mandala solo a quien te conoce.';
  if (p.estado === 'DISABLED') return 'Meta la deshabilitó por reportes. Hacé una nueva con otro texto.';
  return MOTIVO[p.motivo] || 'Meta no la aprobó. Cambiá el texto o la categoría y mandala de nuevo.';
}

// Datos que se pueden meter en el mensaje con un click (se mandan como {{n}}).
export const DATOS = [
  { etiqueta: 'Nombre del cliente', ejemplo: 'María', icono: 'user' },
  { etiqueta: 'Número de pedido', ejemplo: '#1024', icono: 'package' },
  { etiqueta: 'Fecha', ejemplo: 'viernes 12/12', icono: 'calendar' },
  { etiqueta: 'Monto', ejemplo: '$15.000', icono: 'wallet' },
  { etiqueta: 'Link', ejemplo: 'https://mitienda.com/promo', icono: 'link' },
];

const BAJA = { tipo: 'QUICK_REPLY', texto: 'Dejar de recibir' };

// Puntos de partida. Los datos nunca al principio ni al final (Meta las rechaza).
// datos: [etiqueta, ejemplo] por cada {{n}}, en orden.
export const MODELOS = [
  {
    clave: 'promo', categoria: 'MARKETING', icono: 'megaphone', titulo: 'Promoción', texto: 'Un descuento u oferta por tiempo limitado.',
    cuerpo: '¡Hola {{1}}! 🎉 Esta semana tenés *{{2}} de descuento* en toda la tienda. ¿Querés que te mostremos lo nuevo?',
    datos: [['Nombre del cliente', 'María'], ['Descuento', '20%']],
    botones: [{ tipo: 'QUICK_REPLY', texto: 'Quiero ver' }, BAJA],
  },
  {
    clave: 'lanzamiento', categoria: 'MARKETING', icono: 'sparkles', titulo: 'Lanzamiento', texto: 'Contá que llegó algo nuevo.',
    cuerpo: '¡Hola {{1}}! Llegó {{2}} y pensamos que te puede gustar ✨ Respondé este mensaje y te contamos todo.',
    datos: [['Nombre del cliente', 'María'], ['Novedad', 'la nueva colección de invierno']],
    botones: [{ tipo: 'QUICK_REPLY', texto: 'Contame más' }, BAJA],
  },
  {
    clave: 'volver', categoria: 'MARKETING', icono: 'userPlus', titulo: 'Te extrañamos', texto: 'Para clientes que hace rato no compran.',
    cuerpo: '¡Hola {{1}}! Hace un tiempo que no te vemos por acá 👋 Tenemos novedades que te pueden gustar: respondé este mensaje y te mostramos.',
    datos: [['Nombre del cliente', 'María']],
    botones: [{ tipo: 'QUICK_REPLY', texto: 'Mostrame' }, BAJA],
  },
  {
    clave: 'fecha', categoria: 'MARKETING', icono: 'calendar', titulo: 'Fecha especial', texto: 'Día de la Madre, Navidad, Black Friday…',
    cuerpo: '¡Hola {{1}}! Se viene {{2}} 🎁 Tenemos regalos para todos los gustos. ¿Te ayudamos a elegir?',
    datos: [['Nombre del cliente', 'María'], ['Fecha', 'el Día de la Madre']],
    botones: [{ tipo: 'QUICK_REPLY', texto: 'Quiero ideas' }, BAJA],
  },
  {
    clave: 'pago', categoria: 'UTILITY', icono: 'wallet', titulo: 'Recordatorio de pago', texto: 'Un pedido que quedó sin pagar.',
    cuerpo: 'Hola {{1}}, tu pedido {{2}} sigue pendiente de pago. Si ya lo pagaste, no hace falta que hagas nada.',
    datos: [['Nombre del cliente', 'María'], ['Número de pedido', '#1024']],
    botones: [],
  },
  {
    clave: 'retiro', categoria: 'UTILITY', icono: 'package', titulo: 'Pedido listo', texto: 'Avisá que ya pueden pasar a retirarlo.',
    cuerpo: 'Hola {{1}}, ¡tu pedido {{2}} ya está listo para retirar! Te esperamos en {{3}} de lunes a viernes de 9 a 18 hs.',
    datos: [['Nombre del cliente', 'María'], ['Número de pedido', '#1024'], ['Dirección', 'Av. Corrientes 1234']],
    botones: [],
  },
  {
    clave: 'turno', categoria: 'UTILITY', icono: 'clock', titulo: 'Recordatorio de turno', texto: 'Un turno o una reserva que se acerca.',
    cuerpo: 'Hola {{1}}, te recordamos tu turno del {{2}} a las {{3}} hs. Si no podés venir, respondé este mensaje y lo cambiamos.',
    datos: [['Nombre del cliente', 'María'], ['Fecha', 'viernes 12/12'], ['Hora', '10:30']],
    botones: [{ tipo: 'QUICK_REPLY', texto: 'Confirmo' }, { tipo: 'QUICK_REPLY', texto: 'Necesito cambiarlo' }],
  },
];

// costo: tarifa de Meta por mensaje entregado en Argentina (jul 2025, en dólares).
// Es orientativa: si Meta la cambia, se actualiza acá.
export const GRUPOS = [
  { categoria: 'MARKETING', titulo: 'Para vender', texto: 'Promos, novedades y todo lo que busque vender.', icono: 'megaphone', precio: 0.06, costo: 'Cerca de US$ 0,06 por mensaje.' },
  { categoria: 'UTILITY', titulo: 'Para avisar', texto: 'Algo puntual de una compra, un pago o un turno del cliente.', icono: 'bell', precio: 0.03, costo: 'Cerca de US$ 0,03 por mensaje. Gratis si te escribió en las últimas 24 h.' },
];

export const grupoDe = categoria => GRUPOS.find(g => g.categoria === categoria) || null;

// Si se puede mandar desde Campañas (mismo criterio que campaniaService.motivoNoApta).
export function sirveParaCampania(p) {
  return p.estado === 'APPROVED' && p.categoria !== 'AUTHENTICATION'
    && (!p.formatoEncabezado || p.formatoEncabezado === 'TEXT') && !/\{\{/.test(p.encabezado || '')
    && !(p.botones || []).some(b => (b.tipo === 'URL' && /\{\{/.test(b.url || '')) || b.tipo === 'COPY_CODE' || b.tipo === 'OTP');
}

// Formulario del asistente. datos[i] = { etiqueta, ejemplo } del {{i+1}}.
export function desdeModelo(m, usados) {
  return {
    categoria: m.categoria,
    ...nombreNatural(m.clave === 'blanco' ? 'Mi plantilla' : m.titulo, usados),
    nombreTocado: false,
    cuerpo: m.cuerpo || '',
    datos: (m.datos || []).map(([etiqueta, ejemplo]) => ({ etiqueta, ejemplo })),
    encabezado: '',
    pie: '',
    botones: (m.botones || []).map(b => ({ ...b })),
    origen: { modelo: m.clave, titulo: m.titulo },
  };
}

// Motivos de rechazo que se arreglan cambiando la categoría.
const A_MARKETING = new Set(['TAG_CONTENT_MISMATCH', 'PROMOTIONAL']);
const A_LA_OTRA = new Set(['INCORRECT_CATEGORY', 'CATEGORY_NOT_AVAILABLE']);

// Copia de una plantilla que ya existe (Duplicar o Corregir una rechazada). Al
// corregir un rechazo por categoría, ya la deja en la que corresponde.
export function desdePlantilla(p, usados, corregir = false) {
  const n = variablesDe(p.cuerpo).length;
  const base = String(p.nombre || 'mi_plantilla').replace(/_\d+$/, '');
  const actual = p.categoria === 'UTILITY' ? 'UTILITY' : 'MARKETING';
  let categoria = actual;
  if (corregir && A_MARKETING.has(p.motivo)) categoria = 'MARKETING';
  if (corregir && A_LA_OTRA.has(p.motivo)) categoria = actual === 'MARKETING' ? 'UTILITY' : 'MARKETING';
  return {
    categoria,
    ...nombreNatural(humanizar(base), usados),
    nombreTocado: false,
    cuerpo: p.cuerpo || '',
    datos: Array.from({ length: n }, (_, i) => ({ etiqueta: etiquetaDe(p.cuerpo, i + 1, p.ejemplos?.[i]), ejemplo: p.ejemplos?.[i] || '' })),
    encabezado: p.encabezado || '',
    pie: p.pie || '',
    botones: (p.botones || []).filter(b => ['QUICK_REPLY', 'URL', 'FLOW'].includes(b.tipo)).slice(0, 3).map(b => ({ ...b })),
    origen: {
      copiaDe: p.nombre,
      motivo: corregir ? motivoDe(p) : null,
      categoriaCambiada: categoria !== actual ? grupoDe(categoria).titulo : null,
    },
  };
}

// Meta no guarda qué es cada {{n}}: se adivina por el ejemplo y lo que dice antes.
export function etiquetaDe(cuerpo, n, ejemplo = '') {
  const texto = String(cuerpo || '');
  const ej = String(ejemplo || '').trim();
  const modelo = MODELOS.find(m => m.cuerpo === texto);
  if (modelo?.datos[n - 1]) return modelo.datos[n - 1][0];
  const conocido = DATOS.find(d => d.ejemplo === ej);
  if (conocido) return conocido.etiqueta;
  const i = texto.indexOf(`{{${n}}}`);
  const antes = i < 0 ? '' : texto.slice(Math.max(0, i - 30), i).toLowerCase();
  if (/hola[\s,!]*$/.test(antes)) return 'Nombre del cliente';
  if (/pedido\s*(n[°º.]?\s*|#\s*)?$/.test(antes)) return 'Número de pedido';
  if (/^https?:\/\//i.test(ej)) return 'Link';
  if (/^\$\s?\d/.test(ej)) return 'Monto';
  if (/^\d{1,2}:\d{2}/.test(ej)) return 'Hora';
  if (/\d{1,2}\/\d{1,2}/.test(ej)) return 'Fecha';
  return '';
}

// El pedazo del mensaje alrededor del dato, para saber qué va ahí.
export function contexto(cuerpo, n) {
  const marca = `{{${n}}}`;
  const i = cuerpo.indexOf(marca);
  if (i < 0) return null;
  let a = Math.max(0, i - 34);
  let b = Math.min(cuerpo.length, i + marca.length + 34);
  if (a > 0) a = cuerpo.indexOf(' ', a) + 1 || a;
  if (b < cuerpo.length) b = cuerpo.lastIndexOf(' ', b) > i + marca.length ? cuerpo.lastIndexOf(' ', b) : b;
  return { antes: `${a > 0 ? '…' : ''}${cuerpo.slice(a, i)}`.replace(/\n/g, ' '), despues: `${cuerpo.slice(i + marca.length, b)}${b < cuerpo.length ? '…' : ''}`.replace(/\n/g, ' ') };
}

export const variablesDe = cuerpo => [...new Set([...String(cuerpo || '').matchAll(/\{\{(\d+)\}\}/g)].map(m => Number(m[1])))].sort((a, b) => a - b);

// Renumera los datos por orden de aparición ({{1}} el primero que se lee) y
// reacomoda etiquetas y ejemplos. Los datos que ya no están en el texto se van.
export function normalizar(f) {
  const orden = [...new Set([...String(f.cuerpo).matchAll(/\{\{(\d+)\}\}/g)].map(m => Number(m[1])))];
  const nuevo = new Map(orden.map((n, i) => [n, i + 1]));
  const cuerpo = f.cuerpo.replace(/\{\{(\d+)\}\}/g, (_, n) => `{{${nuevo.get(Number(n))}}}`);
  const datos = orden.map(n => f.datos[n - 1] || { etiqueta: '', ejemplo: '' });
  if (cuerpo === f.cuerpo && datos.length === f.datos.length && datos.every((d, i) => d === f.datos[i])) return f;
  return { ...f, cuerpo, datos };
}

// Problemas del mensaje. grave = no deja seguir (Meta la rechazaría seguro).
export function problemasMensaje(cuerpo) {
  const t = String(cuerpo || '').trim();
  const out = [];
  if (!t) return [{ texto: 'Escribí el mensaje.', grave: true }];
  if (t.length > 1024) out.push({ texto: `Es muy largo: puede tener hasta 1024 caracteres (tiene ${t.length}).`, grave: true });
  if (/^\{\{\d+\}\}/.test(t)) out.push({ texto: 'No puede empezar con un dato: sumá una palabra antes, por ejemplo «Hola».', grave: true });
  if (/\{\{\d+\}\}[\s.!?¡¿]*$/.test(t)) out.push({ texto: 'No puede terminar con un dato: sumá unas palabras después.', grave: true });
  const vars = variablesDe(t);
  if (vars.some((n, i) => n !== i + 1)) out.push({ texto: 'Los datos tienen que ir numerados 1, 2, 3…', grave: true, ordenar: true });
  const palabras = t.replace(/\{\{\d+\}\}/g, ' ').split(/\s+/).filter(Boolean).length;
  if (vars.length && palabras < vars.length * 3) out.push({ texto: 'Tiene muchos datos para lo corto que es y Meta suele rechazarlas así. Sumá un poco más de texto.' });
  return out;
}

export function problemasBotones(botones) {
  const out = [];
  const textos = new Set();
  botones.forEach((b, i) => {
    const n = botones.length > 1 ? ` ${i + 1}` : '';
    const texto = String(b.texto || '').trim();
    if (!texto) out.push(`Escribí el texto del botón${n}.`);
    else if (texto.length > 25) out.push(`El botón${n} puede tener hasta 25 letras.`);
    else if (textos.has(texto.toLowerCase())) out.push('Hay dos botones con el mismo texto.');
    textos.add(texto.toLowerCase());
    if (b.tipo === 'URL' && !/^https:\/\/\S+\.\S+$/i.test(String(b.url || '').trim())) out.push(`El link del botón${n} tiene que empezar con https://`);
    if (b.tipo === 'FLOW' && !b.flowId) out.push('Elegí qué formulario abre el botón.');
  });
  return out;
}

const VACIAS = new Set(['hola', 'buenas', 'buen', 'buenos', 'dia', 'dias', 'que', 'de', 'del', 'la', 'el', 'en', 'y', 'a', 'tu', 'te', 'tus', 'los', 'las', 'un', 'una', 'por', 'para', 'con', 'ya', 'es', 'se', 'lo', 'al']);

export function slug(texto) {
  return String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50);
}

// Nombre interno a partir del mensaje: las primeras palabras con sentido.
export function sugerirNombre(cuerpo) {
  const palabras = slug(String(cuerpo || '').replace(/\{\{\d+\}\}/g, ' ')).split('_').filter(p => p && !VACIAS.has(p) && !/^\d+$/.test(p));
  return palabras.slice(0, 3).join('_') || 'mi_plantilla';
}

export function nombreLibre(base, usados) {
  const b = slug(base) || 'mi_plantilla';
  if (!usados?.has(b)) return b;
  for (let i = 2; ; i++) if (!usados.has(`${b}_${i}`)) return `${b}_${i}`;
}

// El nombre se escribe como uno quiere («Te extrañamos») y a Meta va como
// te_extranamos. Si ya existe, suma un número a los dos: «Te extrañamos 2».
export function nombreNatural(titulo, usados) {
  const t = String(titulo || '').replace(/\s+/g, ' ').trim();
  const base = slug(t);
  if (!base) return { titulo: t, nombre: '' };
  const nombre = nombreLibre(base, usados);
  const extra = nombre.slice(base.length).replace(/_/g, ' ');
  return { titulo: t + extra, nombre };
}

// promo_descuento → "Promo descuento"
export function humanizar(nombre) {
  const t = String(nombre || '').replace(/_/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}
