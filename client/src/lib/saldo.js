// Cuentas del Saldo de IA que comparten la pastilla de la barra (BarraSuperior.jsx)
// y la pantalla /saldo (Saldo.jsx). `s` es la respuesta de GET /clientes/:id/saldo.

// Estado → [nombre corto, frase]. El tono sale de la clase is-<estado> en styles.css.
export const ESTADO_SALDO = {
  ok: ['Saldo al día', 'El asistente responde normalmente.'],
  bajo: ['Queda poco', 'Recargá para que el asistente no se corte.'],
  agotado: ['Se terminó', 'El asistente no responde: los chats nuevos pasan a Atención Humana hasta que recargues.'],
  sin_cobro: ['Sin cobro', 'El cobro todavía no está activo: el asistente responde igual.'],
};

// Lo que cuesta una respuesta, en promedio de los últimos 30 días.
export function costoPorRespuesta(s) {
  return s?.respuestas30 ? s.consumo30Usd / s.respuestas30 : 0;
}

// Cuántos días alcanza el saldo al ritmo de los últimos 30 días (null sin consumo).
export function diasRestantes(s) {
  const porDia = (s?.consumo30Usd || 0) / 30;
  if (!s || porDia <= 0 || s.saldoUsd <= 0) return null;
  return s.saldoUsd / porDia;
}

// "~12 días", "menos de 1 día", "más de 1 año".
export function textoDias(dias) {
  if (dias == null) return null;
  if (dias < 1) return 'menos de 1 día';
  if (dias > 365) return 'más de 1 año';
  const n = Math.round(dias);
  return `~${n.toLocaleString('es-AR')} ${n === 1 ? 'día' : 'días'}`;
}

// Cuántas respuestas más se pagan con `usd` (null sin historial).
export function respuestasCon(s, usd) {
  const c = costoPorRespuesta(s);
  return c > 0 && usd > 0 ? Math.floor(usd / c) : null;
}

// % de la batería: llena = 4 veces el aviso de saldo bajo (o US$ 20 sin aviso).
// La marca del aviso queda en el 25%.
export function nivelSaldo(s) {
  if (!s || s.saldoUsd <= 0) return 0;
  const lleno = s.avisoUsd > 0 ? s.avisoUsd * 4 : 20;
  return Math.min(100, Math.max(4, (s.saldoUsd / lleno) * 100));
}
export function marcaAviso(s) {
  return s?.avisoUsd > 0 ? 25 : null;
}
