import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import { api } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';

// ALERTAS de la barra de arriba: solo Atención Humana, los chats que pidieron hablar
// con una persona (lo único que necesita a alguien ya). Reclamos, problemas de
// conexión y lo demás van en la campana (Pendientes en BarraSuperior.jsx).
// Tono: urgente (`estado-error`). Estados del botón (styles.css, "Alertas"):
// - is-sin: gris, nadie espera
// - is-con: ícono y número en error, quieto
// - is-nueva: se tiñe y late tres veces = entró alguien que este usuario todavía
//   no vio (sin sonido ni "(N)" en la pestaña). Abrir el panel los marca vistos.
// Lo visto se guarda en localStorage por Cliente y se sincroniza entre pestañas.
// Se recarga con los eventos en vivo (useEnVivo), nunca con setInterval.

const TIPOS = ['revision', 'chat'];
const MAX_VISTAS = 300;
const claveVistas = clienteId => `portal.alertasVistas.${clienteId}`;
const claveChat = c => `c:${c.userId}|${c.fecha || ''}`;

function leerVistas(clienteId) {
  try { return new Set(JSON.parse(localStorage.getItem(claveVistas(clienteId)) || '[]')); } catch { return new Set(); }
}
function guardarVistas(clienteId, set) {
  try { localStorage.setItem(claveVistas(clienteId), JSON.stringify([...set].slice(-MAX_VISTAS))); } catch { /* modo privado */ }
}

// "hace 5 min" (las fechas vienen en UTC desde Chats).
function hace(fecha) {
  if (!fecha) return '';
  const min = Math.max(0, Math.round((Date.now() - new Date(fecha).getTime()) / 60000));
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return `hace ${d} ${d === 1 ? 'día' : 'días'}`;
}

// El motivo viene a veces con el error crudo de la API ("…del bot: 400 {"type":…}"):
// se muestra solo la frase. El texto entero queda en el tooltip.
const limpiarMotivo = m => String(m || '').replace(/:\s*(\d{3}\s*)?[{[].*$/s, '').trim();

const numeroChat = userId => (/^\d{8,}$/.test(String(userId)) ? `+${userId}` : String(userId || ''));

export default function AlertasImportantes({ clienteId, base, fuente, pathname }) {
  const [datos, setDatos] = useState(null);
  const [vistas, setVistas] = useState(() => leerVistas(clienteId));
  const [abierto, setAbierto] = useState(false);
  const ref = useRef(null);
  const actual = useRef(clienteId);
  actual.current = clienteId;
  const sinVerAntes = useRef(null);

  const pedir = useCallback(async () => {
    if (!clienteId) return;
    try {
      const r = await api(`/clientes/${clienteId}/alertas`);
      if (actual.current === clienteId) setDatos(r);
    } catch { /* sin red: con el próximo aviso */ }
  }, [clienteId]);

  useEffect(() => { setDatos(null); setVistas(leerVistas(clienteId)); sinVerAntes.current = null; pedir(); }, [clienteId, pedir]);
  useEnVivo(TIPOS, pedir, { fuente });

  // Otra pestaña marcó vistas: se sincroniza.
  useEffect(() => {
    const alCambiar = e => { if (e.key === claveVistas(clienteId)) setVistas(leerVistas(clienteId)); };
    window.addEventListener('storage', alCambiar);
    return () => window.removeEventListener('storage', alCambiar);
  }, [clienteId]);

  // Se cierra al cambiar de página, tocar afuera o con Escape.
  useEffect(() => { setAbierto(false); }, [pathname]);
  useEffect(() => {
    if (!abierto) return undefined;
    const afuera = e => { if (!ref.current?.contains(e.target)) setAbierto(false); };
    const tecla = e => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('mousedown', afuera);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', afuera); document.removeEventListener('keydown', tecla); };
  }, [abierto]);

  const chats = datos?.chats || [];
  const cantidad = datos?.totales?.chats || 0;
  const claves = useMemo(() => chats.map(claveChat), [chats]);
  const sinVer = claves.filter(c => !vistas.has(c));
  const estado = sinVer.length ? 'nueva' : cantidad ? 'con' : 'sin';

  // Lo que estaba sin ver en la última carga: sigue marcado "Nuevo" en el panel aunque se abra.
  useEffect(() => {
    if (!datos) return;
    sinVerAntes.current = new Set(sinVer);
  }, [datos]); // eslint-disable-line react-hooks/exhaustive-deps

  const abrir = () => {
    setAbierto(a => !a);
    if (sinVer.length) {
      const nuevas = new Set([...vistas, ...claves]);
      setVistas(nuevas);
      guardarVistas(clienteId, nuevas);
    }
  };

  if (!clienteId) return null;
  const etiqueta = cantidad ? `${cantidad} ${cantidad === 1 ? 'chat pide' : 'chats piden'} hablar con una persona` : 'Nadie pidió hablar con una persona';
  const cerrar = () => setAbierto(false);

  return (
    <div className="alertas-imp" ref={ref}>
      <button type="button" className={`alertas-imp-boton is-${estado} ${abierto ? 'is-abierto' : ''}`} onClick={abrir}
              aria-haspopup="true" aria-expanded={abierto} aria-label={etiqueta} title={etiqueta}>
        <span className="alertas-imp-icono" aria-hidden="true"><Icon name={cantidad ? 'headset' : 'shieldCheck'} /></span>
        <span className="alertas-imp-texto">{cantidad ? 'Alertas' : 'Sin alertas'}</span>
        {cantidad > 0 && <span key={cantidad} className="alertas-imp-numero">{cantidad > 99 ? '99+' : cantidad}</span>}
      </button>

      {abierto && (
        <div className="barra-panel alertas-imp-panel" role="dialog" aria-label="Atención Humana">
          <div className="alertas-imp-cabeza">
            <span className={`alertas-imp-sello is-${estado}`}><Icon name={cantidad ? 'headset' : 'shieldCheck'} /></span>
            <div>
              <strong>Atención Humana</strong>
              <small>{cantidad ? `${cantidad === 1 ? 'Un chat pide' : `${cantidad} chats piden`} hablar con una persona` : 'Nadie está esperando a una persona'}</small>
            </div>
          </div>

          {!cantidad ? (
            <div className="alertas-imp-vacio">
              <Icon name="checkCircle" />
              <p>Nadie pidió hablar con una persona. El asistente se ocupa.</p>
            </div>
          ) : (
            <div className="alertas-imp-cuerpo">
              {chats.map(c => {
                const nuevo = !vistas.has(claveChat(c)) || sinVerAntes.current?.has(claveChat(c));
                return (
                  <Link key={claveChat(c)} to={`${base}/atencion-humana?chat=${encodeURIComponent(c.userId)}`} className={`alertas-imp-fila ${nuevo ? 'is-nueva' : ''}`} onClick={cerrar}>
                    <span className="alertas-imp-fila-icono"><Icon name="user" /></span>
                    <span className="alertas-imp-fila-cuerpo">
                      <strong>{c.nombre || numeroChat(c.userId)}</strong>
                      <span title={c.motivo || undefined}>{limpiarMotivo(c.motivo) || 'Pidió hablar con una persona'}</span>
                      <em>{hace(c.fecha)}</em>
                    </span>
                    {nuevo && <span className="alertas-imp-chip">Nuevo</span>}
                  </Link>
                );
              })}
              {cantidad > chats.length && <div className="alertas-imp-resto">Y {cantidad - chats.length} chats más esperando</div>}
            </div>
          )}

          <div className="alertas-imp-pie">
            <Link to={`${base}/atencion-humana`} onClick={cerrar}><Icon name="headset" /> Ir a Atención Humana</Link>
          </div>
        </div>
      )}
    </div>
  );
}
