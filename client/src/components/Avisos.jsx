import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import { api } from '../lib/api.js';

// Avisos importantes (una conexión caída, un acceso que vence, datos que faltan)
// adentro de la campanita de la barra de arriba, arriba de los pendientes: si hay
// un error la campanita se pone bermellón y late.
// Vienen de dos lados: GET /clientes/:id/avisos (las conexiones, en todas las
// pantallas) y los que publica la página abierta con usePublicarAvisos (el
// Dashboard suma los que dependen del período). Mismo id: gana el de la página.
// Cada aviso: { id, tipo: 'error'|'aviso'|'info', icono, titulo, texto,
//   accion?: { tipo: 'boton', texto, modal } | { tipo: 'link', texto, ruta } }.
// Un 'boton' abre ese formulario del Dashboard (?abrir=modal); un 'link' navega.

const AvisosContext = createContext({ publicar: () => {} });
const ORDEN = { error: 0, aviso: 1, info: 2 };

export function useAvisos(clienteId, pathname) {
  const [globales, setGlobales] = useState([]);
  const [dePagina, setDePagina] = useState([]);
  useEffect(() => {
    if (!clienteId) { setGlobales([]); return undefined; }
    let vivo = true;
    api(`/clientes/${clienteId}/avisos`).then(r => { if (vivo) setGlobales(r.avisos || []); }).catch(() => {});
    return () => { vivo = false; };
  }, [clienteId, pathname]);
  const publicar = useCallback(lista => setDePagina(lista || []), []);
  const avisos = useMemo(() => {
    const ids = new Set(dePagina.map(a => a.id));
    return [...dePagina, ...globales.filter(a => !ids.has(a.id))].sort((a, b) => ORDEN[a.tipo] - ORDEN[b.tipo]);
  }, [globales, dePagina]);
  return { avisos, contexto: useMemo(() => ({ publicar }), [publicar]) };
}

export const AvisosProvider = AvisosContext.Provider;

// La página publica sus avisos mientras está abierta (y los saca al irse).
export function usePublicarAvisos(lista) {
  const { publicar } = useContext(AvisosContext);
  const clave = JSON.stringify(lista || []);
  useEffect(() => { publicar(JSON.parse(clave)); }, [clave, publicar]);
  useEffect(() => () => publicar([]), [publicar]);
}

// Los avisos van adentro de la campanita (panel de Pendientes en BarraSuperior.jsx),
// arriba de lo pendiente. Cada fila es su acción: un 'boton' abre ese formulario
// del Dashboard (?abrir=modal) y un 'link' navega.
const TONO = { error: 'alerta', aviso: '', info: 'info' };

export function ListaAvisos({ avisos, base, cerrar }) {
  const navigate = useNavigate();
  return (
    <ul className="pendientes-lista">
      {avisos.map(a => {
        const contenido = (
          <>
            <span className="pendiente-icono"><Icon name={a.icono || 'alertTriangle'} /></span>
            <span className="pendiente-texto">
              <strong>{a.titulo}</strong>
              <small className="aviso-texto-largo">{a.texto}</small>
              {a.accion && <span className="pendiente-accion">{a.accion.texto} <Icon name="arrowRight" /></span>}
            </span>
          </>
        );
        const clase = `pendiente is-aviso ${TONO[a.tipo] ? `is-${TONO[a.tipo]}` : ''}`;
        return (
          <li key={a.id}>
            {a.accion?.tipo === 'link' ? (
              <Link to={`${base}/${a.accion.ruta}`} className={clase} onClick={cerrar}>{contenido}</Link>
            ) : a.accion?.tipo === 'boton' ? (
              <button type="button" className={clase} onClick={() => { cerrar(); navigate(`${base}/dashboard?abrir=${a.accion.modal}`); }}>{contenido}</button>
            ) : (
              <div className={clase}>{contenido}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
