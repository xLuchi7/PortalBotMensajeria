function wrap(inner) {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

// Relleno suave (duotono) de los íconos del menú: va debajo del trazo y se
// intensifica cuando el ítem está activo (.icon .duo en styles.css).
function duo(el) {
  return el.replace(/^<(\w+)/, '<$1 class="duo" fill="currentColor" stroke="none" opacity="0.16"');
}

export default {
  image: wrap('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>'),

  message: wrap('<path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/>'),

  alertTriangle: wrap(
    '<path d="M12 2 22.5 21H1.5Z"/><line x1="12" y1="9.5" x2="12" y2="14"/><circle cx="12" cy="17.3" r="0.9" fill="currentColor" stroke="none"/>'
  ),

  truck: wrap(
    duo('<path d="M4.5 5H12a2 2 0 0 1 2 2v10H3.5a1 1 0 0 1-1-1V7a2 2 0 0 1 2-2Z"/>') +
    '<path d="M14 17V7a2 2 0 0 0-2-2H4.5a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1H5"/><path d="M15 17H9"/><path d="M19 17h1.5a1 1 0 0 0 1-1v-3.3a1 1 0 0 0-.2-.6l-2.6-3.5a1.5 1.5 0 0 0-1.2-.6H14"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>'
  ),

  briefcase: wrap(
    '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="2" y1="13" x2="22" y2="13"/>'
  ),

  users: wrap(
    duo('<circle cx="9" cy="8" r="3.3"/>') +
    '<circle cx="9" cy="8" r="3.3"/><path d="M2.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5"/><circle cx="17.5" cy="8.8" r="2.7"/><path d="M15.8 13.7c2.7.6 4.7 3 4.7 6.3"/>'
  ),

  plus: wrap('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>'),

  edit: wrap(
    '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4.5 1L4.5 14.5Z"/>'
  ),

  trash: wrap(
    '<path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>'
  ),

  eye: wrap('<path d="M1 12S5 5 12 5s11 7 11 7-4 7-11 7-11-7-11-7Z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: wrap('<path d="M9.9 5.2A10.4 10.4 0 0 1 12 5c7 0 11 7 11 7a18.5 18.5 0 0 1-2.6 3.6"/><path d="M6.6 6.6C3.3 8.6 1 12 1 12s4 7 11 7a10.6 10.6 0 0 0 5.4-1.4"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><line x1="2" y1="2" x2="22" y2="22"/>'),
  alert: wrap('<circle cx="12" cy="12" r="9.5"/><line x1="12" y1="7.5" x2="12" y2="13"/><circle cx="12" cy="16.6" r="0.9" fill="currentColor" stroke="none"/>'),
  arrowUp: wrap('<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>'),

  logOut: wrap(
    '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>'
  ),

  arrowLeft: wrap('<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>'),

  inbox: wrap(
    '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.4 5.6 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.4-6.4A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.8 1.6Z"/>'
  ),

  bot: wrap(
    duo('<rect x="4" y="7.5" width="16" height="12" rx="3.5"/>') +
    '<rect x="4" y="7.5" width="16" height="12" rx="3.5"/><path d="M12 7.5V5"/><circle cx="12" cy="3.6" r="1.2" fill="currentColor" stroke="none"/><path d="M9 12.5v1.5M15 12.5v1.5"/><path d="M2 12.5v2.5M22 12.5v2.5"/>'
  ),

  refresh: wrap('<path d="M3 12a9 9 0 1 0 3-6.7"/><polyline points="3 4 3 9 8 9"/>'),

  package: wrap(
    duo('<path d="M3.5 7.5 12 12v9l-8.5-4.5Z"/>') +
    '<path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5Z"/><path d="M3.5 7.5 12 12l8.5-4.5"/><path d="M12 12v9"/><path d="m7.75 5.25 8.5 4.5"/>'
  ),

  save: wrap(
    '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/>'
  ),

  wifiOff: wrap('<line x1="2" y1="2" x2="22" y2="22"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M2 8.82a15 15 0 0 1 4.17-2.65"/><path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76"/><path d="M16.85 11.25a10 10 0 0 1 2.22 1.68"/><path d="M5 13a10 10 0 0 1 5.24-2.76"/><line x1="12" y1="20" x2="12.01" y2="20"/>'),
  search: wrap('<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.5" y2="16.5"/>'),

  upload: wrap(
    '<path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/><polyline points="8 8 12 4 16 8"/><line x1="12" y1="4" x2="12" y2="15"/>'
  ),

  check: wrap('<polyline points="20 6 9 17 4 12"/>'),

  fileText: wrap(
    '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>'
  ),

  mail: wrap(
    '<path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/><polyline points="2 6 12 13 22 6"/>'
  ),

  lock: wrap(
    '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'
  ),

  x: wrap('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'),

  plug: wrap(
    duo('<path d="M6 7.5h12V11a6 6 0 0 1-12 0Z"/>') +
    '<path d="M9 7.5V3"/><path d="M15 7.5V3"/><path d="M6 7.5h12V11a6 6 0 0 1-12 0Z"/><path d="M12 17v4.5"/>'
  ),

  shoppingCart: wrap(duo('<path d="M6.3 7.5h14.2l-1.7 6.6a1.5 1.5 0 0 1-1.4 1.1H9.1a1.5 1.5 0 0 1-1.5-1.2Z"/>') + '<path d="M2.5 3.5h2.2a1 1 0 0 1 1 .8L7.6 14a1.5 1.5 0 0 0 1.5 1.2h8.3a1.5 1.5 0 0 0 1.4-1.1l1.7-6.6H6.3"/><circle cx="9.5" cy="19.5" r="1.5"/><circle cx="17" cy="19.5" r="1.5"/>'),

  // Pedidos: ticket de la orden con el borde de abajo cortado (no confundir con
  // truck, que es Envíos, ni con shoppingBag, que es la tienda).
  shieldCheck: wrap('<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>'),
  building: wrap('<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M9 21v-4h6v4M8 7h2M14 7h2M8 11h2M14 11h2"/>'),
  printer: wrap('<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>'),
  flask: wrap('<path d="M9 3h6M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3"/><path d="M7.5 15h9"/>'),
  zap: wrap('<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>'),
  rotateCcw: wrap('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'),
  activity: wrap('<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>'),
  receipt: wrap(
    duo('<path d="M6 2.75h12a1 1 0 0 1 1 1V21l-2.33-1.5L14.33 21 12 19.5 9.67 21 7.33 19.5 5 21V3.75a1 1 0 0 1 1-1Z"/>') +
    '<path d="M6 2.75h12a1 1 0 0 1 1 1V21l-2.33-1.5L14.33 21 12 19.5 9.67 21 7.33 19.5 5 21V3.75a1 1 0 0 1 1-1Z"/><path d="M8.75 7.5h6.5"/><path d="M8.75 11h6.5"/><path d="M8.75 14.5h3.5"/>'
  ),

  shoppingBag: wrap(
    duo('<path d="M5.5 7.5h13l-.9 11.6a2 2 0 0 1-2 1.9H8.4a2 2 0 0 1-2-1.9Z"/>') +
    '<path d="M5.5 7.5h13l-.9 11.6a2 2 0 0 1-2 1.9H8.4a2 2 0 0 1-2-1.9Z"/><path d="M9 10.5V7a3 3 0 0 1 6 0v3.5"/>'
  ),

  externalLink: wrap(
    '<path d="M14 4h6v6"/><line x1="20" y1="4" x2="11" y2="13"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'
  ),
  copy: wrap(
    '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>'
  ),
  key: wrap(
    '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.8-9.8"/><path d="m17 6 3 3"/><path d="m14.5 8.5 2 2"/>'
  ),
  power: wrap('<path d="M18.4 6.6a9 9 0 1 1-12.8 0"/><line x1="12" y1="2" x2="12" y2="12"/>'),
  settings: wrap('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>'),
  camera: wrap('<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>'),
  user: wrap('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
  info: wrap('<circle cx="12" cy="12" r="9.5"/><line x1="12" y1="11" x2="12" y2="16.5"/><circle cx="12" cy="7.6" r="0.9" fill="currentColor" stroke="none"/>'),
  clock: wrap('<circle cx="12" cy="12" r="9.5"/><polyline points="12 6.5 12 12 15.5 14"/>'),
  caja: wrap('<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9.5h.01M18 14.5h.01"/>'),
  ingreso: wrap('<path d="M17 7 7 17"/><path d="M17 17H7V7"/>'),
  egreso: wrap('<path d="M7 17 17 7"/><path d="M7 7h10v10"/>'),
  repeat: wrap('<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>'),
  wallet: wrap('<rect x="2.5" y="5.5" width="19" height="14" rx="2.5"/><path d="M2.5 9.5h19"/><circle cx="16.5" cy="14.5" r="1.2" fill="currentColor" stroke="none"/>'),
  sparkles: wrap(duo('<path d="M10.5 3Q11.4 9.1 17.5 10 11.4 10.9 10.5 17 9.6 10.9 3.5 10 9.6 9.1 10.5 3Z"/>') + '<path d="M10.5 3Q11.4 9.1 17.5 10 11.4 10.9 10.5 17 9.6 10.9 3.5 10 9.6 9.1 10.5 3Z"/><path d="M18 15Q18.4 17.6 21 18 18.4 18.4 18 21 17.6 18.4 15 18 17.6 17.6 18 15Z"/>'),
  link: wrap('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'),
  send: wrap('<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4Z"/>'),
  pause: wrap('<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>'),
  home: wrap('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9v10.5a1.5 1.5 0 0 0 1.5 1.5H10v-6h4v6h3.5a1.5 1.5 0 0 0 1.5-1.5V9"/>'),
  trendingUp: wrap('<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>'),
  arrowRight: wrap('<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>'),
  userPlus: wrap('<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1"/><path d="M19 8v6M16 11h6"/>'),
  checkCircle: wrap('<circle cx="12" cy="12" r="9.5"/><path d="m8 12.5 2.8 2.8L16.5 9.5"/>'),
  // Menú lateral: la columna izquierda rellena y una flecha (.flecha) que el CSS gira.
  panelLeft: wrap(duo('<path d="M5.5 4h4v16h-4A2.5 2.5 0 0 1 3 17.5v-11A2.5 2.5 0 0 1 5.5 4Z"/>') + '<rect x="3" y="4" width="18" height="16" rx="2.5"/><line x1="9.5" y1="4" x2="9.5" y2="20"/><path class="flecha" d="m16 9.5-2.5 2.5 2.5 2.5"/>'),
  grid: wrap('<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>'),
  moon: wrap('<path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11Z"/>'),
  list: wrap('<line x1="9" y1="6" x2="20" y2="6"/><line x1="9" y1="12" x2="20" y2="12"/><line x1="9" y1="18" x2="20" y2="18"/><circle cx="4.5" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1" fill="currentColor" stroke="none"/>'),
  barChart: wrap('<path d="M3 3v18h18"/><rect x="7" y="12" width="3" height="6" rx="1"/><rect x="12" y="8" width="3" height="10" rx="1"/><rect x="17" y="5" width="3" height="13" rx="1"/>'),
  sliders: wrap('<line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="9" cy="6" r="2" style="fill:var(--papel)"/><circle cx="15" cy="12" r="2" style="fill:var(--papel)"/><circle cx="8" cy="18" r="2" style="fill:var(--papel)"/>'),
  // Meta Ads: gestor de campañas (diana) y lanzador (cohete).
  // Puntero con ondas de clic: Experiencia Web (Clarity).
  mousePointer: wrap(
    duo('<path d="M9 9l5 12 1.8-5.2L21 14Z"/>') +
    '<path d="M9 9l5 12 1.8-5.2L21 14Z"/><path d="M7.2 2.2 8 5.1"/><path d="M5.1 8 2.2 7.2"/><path d="M14 4.1 12 6.2"/><path d="M6.2 12 4.1 14"/>'
  ),

  target: wrap(
    duo('<circle cx="12" cy="12" r="9"/>') +
    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.2"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><path d="m15.5 8.5 4-4M17 4.5h2.5V7"/>'
  ),

  rocket: wrap(
    duo('<path d="M12 2.5c3.3 2 5 5.4 5 9.2V16H7v-4.3c0-3.8 1.7-7.2 5-9.2Z"/>') +
    '<path d="M12 2.5c3.3 2 5 5.4 5 9.2V16H7v-4.3c0-3.8 1.7-7.2 5-9.2Z"/><circle cx="12" cy="9.5" r="1.8"/><path d="M7 12.5 4.5 15v3.5L7 16M17 12.5l2.5 2.5v3.5L17 16"/><path d="M10 19.5c.4 1 1.1 2 2 2s1.6-1 2-2"/>'
  ),

  megaphone: wrap('<path d="M3 11v2a1 1 0 0 0 1 1h3l5 4V6L7 10H4a1 1 0 0 0-1 1Z"/><path d="M16 8.5a5 5 0 0 1 0 7"/><path d="M19 5.5a9 9 0 0 1 0 13"/>'),

  // Grupo Ventas del menú: billete de dólar grande con una sola ala chica que asoma
  // por la esquina de arriba (shoppingBag queda para la tienda / Shopify). El billete
  // y el $ mandan; el $ y el ala van con trazo más fino para que no se empasten a 18px.
  ventas: wrap(
    '<g transform="translate(-.6 1.2) rotate(-12 13 12)">' +
    duo('<rect x="8.5" y="9" width="14" height="9.5" rx="1.6"/>') +
    '<rect x="8.5" y="9" width="14" height="9.5" rx="1.6"/>' +
    '<g stroke-width="1.6"><path d="M17.2 11.85c-.4-.55-1-.85-1.7-.85-1 0-1.7.55-1.7 1.2 0 1.7 3.4.9 3.4 2.6 0 .75-.75 1.3-1.75 1.3-.8 0-1.45-.3-1.85-.85M15.5 10v1M15.5 16.1v1"/>' +
    '<path d="M12 9C11.6 6.3 9.4 4.2 5.6 3.6c.4 1.1 1 2 1.9 2.6-.9.1-1.8 0-2.6-.3.8 1.4 2.1 2.4 3.6 3.1"/></g></g>'
  ),

  // Grupos del menú contraído (GrupoMenu): Publicidad y Configuración, distintos de
  // los íconos de sus páginas (megaphone es Campañas, settings es Configuración).
  difusion: wrap('<circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49"/><path d="M7.76 16.24a6 6 0 0 1 0-8.49"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M4.93 19.07a10 10 0 0 1 0-14.14"/>'),
  ajustes: wrap('<line x1="21" y1="4" x2="14" y2="4"/><line x1="10" y1="4" x2="3" y2="4"/><line x1="21" y1="12" x2="12" y2="12"/><line x1="8" y1="12" x2="3" y2="12"/><line x1="21" y1="20" x2="16" y2="20"/><line x1="12" y1="20" x2="3" y2="20"/><line x1="14" y1="2" x2="14" y2="6"/><line x1="8" y1="10" x2="8" y2="14"/><line x1="16" y1="18" x2="16" y2="22"/>'),
  calendar: wrap('<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><line x1="3" y1="9.5" x2="21" y2="9.5"/><line x1="8" y1="2.5" x2="8" y2="6.5"/><line x1="16" y1="2.5" x2="16" y2="6.5"/>'),
  phone: wrap('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/>'),
  bell: wrap('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>'),
  chevronDown: wrap('<path d="m6 9 6 6 6-6"/>'),
  chevronLeft: wrap('<path d="m15 6-6 6 6 6"/>'),
  chevronRight: wrap('<path d="m9 6 6 6-6 6"/>'),
  cornerDownLeft: wrap('<path d="M20 4v7a4 4 0 0 1-4 4H4"/><path d="m9 10-5 5 5 5"/>'),
  // Menú: tablero, conversaciones, atención humana, reclamos, consultas, local, consola.
  layoutDashboard: wrap(duo('<rect x="3" y="3" width="7.5" height="9" rx="2"/>') + '<rect x="3" y="3" width="7.5" height="9" rx="2"/><rect x="13.5" y="3" width="7.5" height="5" rx="2"/><rect x="13.5" y="11" width="7.5" height="10" rx="2"/><rect x="3" y="15" width="7.5" height="6" rx="2"/>'),
  messages: wrap(duo('<path d="M15 10a2 2 0 0 1-2 2H7.5L4 15V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2Z"/>') + '<path d="M15 10a2 2 0 0 1-2 2H7.5L4 15V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2Z"/><path d="M18.5 8h.5a2 2 0 0 1 2 2v11l-3.5-3H11a2 2 0 0 1-2-2v-1"/>'),
  headset: wrap(duo('<rect x="2.75" y="12.5" width="4.25" height="6.5" rx="2"/>') + duo('<rect x="17" y="12.5" width="4.25" height="6.5" rx="2"/>') + '<path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2"/><rect x="2.75" y="12.5" width="4.25" height="6.5" rx="2"/><rect x="17" y="12.5" width="4.25" height="6.5" rx="2"/><path d="M19.25 19v.25A2.75 2.75 0 0 1 16.5 22h-3"/>'),
  flag: wrap(duo('<path d="M5 4.5c4-2.5 7 2.5 14 0v9c-7 2.5-10-2.5-14 0Z"/>') + '<path d="M5 21V3.5"/><path d="M5 4.5c4-2.5 7 2.5 14 0v9c-7 2.5-10-2.5-14 0"/>'),
  messageQuestion: wrap(duo('<path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.6L3.5 20.5l1.1-5.9A8.5 8.5 0 1 1 21 11.5Z"/>') + '<path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.6L3.5 20.5l1.1-5.9A8.5 8.5 0 1 1 21 11.5Z"/><path d="M10.3 9.6a2.3 2.3 0 1 1 3.4 2c-.8.4-1.2 1-1.2 1.6"/><circle cx="12.5" cy="15.8" r="0.95" fill="currentColor" stroke="none"/>'),
  store: wrap(duo('<path d="M3 9 5 3.5h14L21 9Z"/>') + '<path d="M3 9 5 3.5h14L21 9"/><path d="M3 9a2.25 2.25 0 0 0 4.5 0 2.25 2.25 0 0 0 4.5 0 2.25 2.25 0 0 0 4.5 0 2.25 2.25 0 0 0 4.5 0"/><path d="M4.5 12.5v7a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-7"/><path d="M10 21v-4a2 2 0 0 1 4 0v4"/>'),
  terminal: wrap(duo('<rect x="3" y="4" width="18" height="16" rx="2.5"/>') + '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="m7.5 9.5 3 2.5-3 2.5"/><path d="M13 15h4"/>'),
  // Chat: adjuntar, nota de voz, descargar, archivo.
  paperclip: wrap('<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>'),
  mic: wrap('<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1"/><path d="M12 18v4"/><path d="M8 22h8"/>'),
  download: wrap('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>'),
  file: wrap('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>'),
  // Ventas del bot: etiqueta de precio + chispa de IA.
  tagSparkle: wrap(duo('<path d="M4.65 3h5.61q.88 0 1.54.66l8.14 8.14q1.1 1.1 0 2.2L14 19.94q-1.1 1.1-2.2 0L3.66 11.8Q3 11.14 3 10.26V4.65Q3 3 4.65 3Z"/>') + '<path d="M4.65 3h5.61q.88 0 1.54.66l8.14 8.14q1.1 1.1 0 2.2L14 19.94q-1.1 1.1-2.2 0L3.66 11.8Q3 11.14 3 10.26V4.65Q3 3 4.65 3Z"/><circle cx="7.6" cy="7.6" r="1.35" fill="currentColor" stroke="none"/><path d="M19 2Q19.35 4.4 21.75 4.75 19.35 5.1 19 7.5 18.65 5.1 16.25 4.75 18.65 4.4 19 2Z"/>'),
};
