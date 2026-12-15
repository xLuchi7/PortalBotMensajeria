import { useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import Icon from './Icon.jsx';
import { PageHead } from './ui.jsx';

// Cabecera común de la sección Ventas: el título "Ventas" con su bajada y, abajo,
// el menú de pestañas que lleva a cada pantalla (el reporte, lo que vendió el bot,
// los envíos y los carritos abandonados). Cada pantalla sigue en su ruta de siempre
// (/ventas, /ventas-bot, /envios, /carritos-abandonados): los links viejos andan y
// el ítem Ventas del menú queda encendido (subrutas en Layout.jsx).
export const PESTANAS_VENTAS = [
  { ruta: '/ventas', label: 'Ventas', icono: 'trendingUp' },
  { ruta: '/ventas-bot', label: 'Ventas del Bot', icono: 'tagSparkle' },
  { ruta: '/envios', label: 'Envíos', icono: 'truck' },
  { ruta: '/carritos-abandonados', label: 'Carritos Abandonados', icono: 'shoppingCart' },
];

export default function VentasPestanas({ sub, ayuda, children }) {
  // En el celular las pestañas scrollean de costado: la activa siempre a la vista.
  const navRef = useRef(null);
  const { pathname } = useLocation();
  useEffect(() => {
    const nav = navRef.current;
    const activa = nav?.querySelector('.is-activa');
    if (activa && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = activa.offsetLeft - (nav.clientWidth - activa.offsetWidth) / 2;
  }, [pathname]);
  return (
    <div className="ventas-cabecera">
      <PageHead icono="trendingUp" titulo="Ventas" sub={sub} ayuda={ayuda}>{children}</PageHead>
      <nav ref={navRef} className="ventas-pestanas" aria-label="Secciones de Ventas">
        {PESTANAS_VENTAS.map(p => (
          <NavLink key={p.ruta} to={p.ruta} end className={({ isActive }) => `ventas-pestana ${isActive ? 'is-activa' : ''}`}>
            <Icon name={p.icono} />
            <span>{p.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
