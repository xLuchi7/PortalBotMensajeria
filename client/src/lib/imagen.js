// Foto del usuario (Perfil) y logo del negocio (Configuración).
// Antes de subirlas se achican acá a 256 px: pesan poco en la base y se ven
// nítidas en los avatares (que miden hasta 44 px, 88 px en pantallas retina).

const LADO = 256;
const ACEPTADOS = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const MAX_ORIGINAL = 15 * 1024 * 1024;

// La versión (fecha de la última carga) va en la URL: si cambia, el navegador la vuelve a pedir.
export const urlFoto = version => (version ? `/api/perfil/foto?v=${encodeURIComponent(version)}` : null);
export const urlLogo = (clienteId, version) => (clienteId && version ? `/api/clientes/${clienteId}/logo?v=${encodeURIComponent(version)}` : null);

function cargar(archivo) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No Se Pudo Leer La Imagen')); };
    img.src = url;
  });
}

function aBlob(canvas, tipo) {
  return new Promise(resolve => canvas.toBlob(resolve, tipo, 0.9));
}

/**
 * Achica la imagen a 256 px. `recortar`: la foto se recorta al cuadrado del centro
 * (se ve redonda); el logo entra entero, con fondo transparente.
 * Tira un Error con un mensaje para el toast si el archivo no sirve.
 */
export async function achicarImagen(archivo, { recortar = false } = {}) {
  if (!archivo || !ACEPTADOS.includes(archivo.type)) throw new Error('Elegí Una Imagen PNG, JPG O WebP');
  if (archivo.size > MAX_ORIGINAL) throw new Error('La Imagen Pesa Más De 15 MB');
  const img = await cargar(archivo);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) throw new Error('No Se Pudo Leer La Imagen');

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (recortar) {
    const lado = Math.min(w, h);
    canvas.width = canvas.height = Math.min(LADO, lado);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (w - lado) / 2, (h - lado) / 2, lado, lado, 0, 0, canvas.width, canvas.height);
  } else {
    const escala = Math.min(1, LADO / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * escala));
    canvas.height = Math.max(1, Math.round(h * escala));
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  }
  // WebP si el navegador lo sabe generar (Safari viejo devuelve PNG).
  let blob = await aBlob(canvas, 'image/webp');
  if (!blob || blob.type !== 'image/webp') blob = await aBlob(canvas, 'image/png');
  if (!blob) throw new Error('No Se Pudo Procesar La Imagen');
  return blob;
}
