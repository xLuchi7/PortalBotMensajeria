// El canvas no entiende var(--…): esto lee un token de la paleta (styles.css, :root)
// y lo devuelve como "r, g, b", listo para rgba(). Así las brasas del Login y de la
// cabecera usan los mismos colores que el resto (si cambia el sello, cambian ellas).
export function rgbDe(token) {
  const valor = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillStyle = valor;
  const leido = ctx.fillStyle; // '#rrggbb' (o rgba(…) si tenía transparencia)
  if (leido.startsWith('#')) return [1, 3, 5].map(i => parseInt(leido.slice(i, i + 2), 16)).join(', ');
  return (leido.match(/[\d.]+/g) || ['0', '0', '0']).slice(0, 3).join(', ');
}
