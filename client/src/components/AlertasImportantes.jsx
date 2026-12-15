import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import { api } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';

// ALERTAS IMPORTANTES de la barra de arriba (como en AguirreSRL): lo que está
// esperando que una persona lo atienda — chats que piden una persona, reclamos sin
// resolver y pedidos por confirmar — más los problemas de conexión (Avisos).
// Estados del botón (styles.css, "Alertas importantes"):
// - is-sin: gris, nada para hacer
// - is-con: bermellón fijo con un latido suave (hay cosas esperando)
// - is-nueva: se tiñe y late un par de veces = entró algo que este usuario todavía
//   no vio (sin sonido ni "(N)" en la pestaña). Abrir el panel las marca vistas.
// Lo visto se guarda en localStorage por Cliente y se sincroniza entre pestañas.
// Se recarga con los eventos en vivo (useEnVivo), nunca con setInterval.

const TIPOS = ['revision', 'escalamiento', 'pedido', 'chat'];
const MAX_VISTAS = 300;
const claveVistas = clienteId => `portal.alertasVistas.${clienteId}`;
const claveChat = c => `c:${c.userId}|${c.fecha || ''}`;
const claveReclamo = r => `r:${r.id}`;

function leerVistas(clienteId) {
  try { return new Set(JSON.parse(localStorage.getItem(claveVistas(clienteId)) || '[]')); } catch { return new Set(); }
}
function guardarVistas(clienteId, set) {
  try { localStorage.setItem(claveVistas(clienteId), JSON.stringify([...set].slice(-MAX_VISTAS))); } catch { /* modo privado */ }
}

// "hace 5 min" (las fechas vienen en UTC desde Chats/Escalamientos).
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

export default function AlertasImportantes({ clienteId, base, avisos = [], fuente, pathname }) {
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

  const problemas = avisos.filter(a => a.tipo === 'error');
  const chats = datos?.chats || [];
  const reclamos = datos?.reclamos || [];
  const tot = datos?.totales || { chats: 0, reclamos: 0, pedidos: 0 };
  const claves = useMemo(() => [...chats.map(claveChat), ...reclamos.map(claveReclamo)], [chats, reclamos]);
  const sinVer = claves.filter(c => !vistas.has(c));
  const cantidad = tot.chats + tot.reclamos + tot.pedidos + problemas.length;
  const estado = sinVer.length ? 'nueva' : cantidad ? 'con' : 'sin';

  // Lo que estaba sin ver en la última carga: sigue marcado "Nueva" en el panel aunque se abra.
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
  const etiqueta = cantidad ? `${cantidad} ${cantidad === 1 ? 'alerta importante' : 'alertas importantes'}` : 'Sin alertas importantes';
  const cerrar = () => setAbierto(false);

  return (
    <div className="alertas-imp" ref={ref}>
      <button type="button" className={`alertas-imp-boton is-${estado} ${problemas.length ? 'is-problema' : ''} ${abierto ? 'is-abierto' : ''}`} onClick={abrir}
              aria-haspopup="true" aria-expanded={abierto} aria-label={etiqueta} title={etiqueta}>
        <span className="alertas-imp-icono" aria-hidden="true"><Icon name={cantidad ? 'alertTriangle' : 'shieldCheck'} /></span>
        <span className="alertas-imp-texto">{cantidad ? 'Alertas' : 'Sin alertas'}</span>
        {cantidad > 0 && <span key={cantidad} className="alertas-imp-numero">{cantidad > 99 ? '99+' : cantidad}</span>}
      </button>

      {abierto && (
        <div className="barra-panel alertas-imp-panel" role="dialog" aria-label="Alertas importantes">
          <div className="alertas-imp-cabeza">
            <span className={`alertas-imp-sello is-${estado} ${problemas.length ? 'is-problema' : ''}`}><Icon name={cantidad ? 'alertTriangle' : 'shieldCheck'} /></span>
            <div>
              <strong>Alertas importantes</strong>
              <small>{cantidad ? 'Esto está esperando que alguien lo atienda' : 'Todo en orden'}</small>
            </div>
          </div>

          {!cantidad ? (
            <div className="alertas-imp-vacio">
              <Icon name="checkCircle" />
              <p>No hay chats, reclamos ni problemas esperando. El asistente se ocupa.</p>
            </div>
          ) : (
            <div className="alertas-imp-cuerpo">
              {problemas.length > 0 && (
                <>
                  <div className="alertas-imp-seccion"><span>Problemas de conexión</span><b>{problemas.length}</b></div>
                  {problemas.map(a => (
                    <Link key={a.id} className="alertas-imp-fila is-problema" onClick={cerrar}
                          to={a.accion?.tipo === 'link' ? `${base}/${a.accion.ruta}` : a.accion?.tipo === 'boton' ? `${base}/dashboard?abrir=${a.accion.modal}` : `${base}/integraciones`}>
                      <span className="alertas-imp-fila-icono"><Icon name={a.icono || 'alertTriangle'} /></span>
                      <span className="alertas-imp-fila-cuerpo"><strong>{a.titulo}</strong>{a.texto && <span>{a.texto}</span>}</span>
                    </Link>
                  ))}
                </>
              )}

              {chats.length > 0 && (
                <>
                  <div className="alertas-imp-seccion"><span>Chats que piden una persona</span><b>{tot.chats}</b></div>
                  {chats.map(c => {
                    const nueva = !vistas.has(claveChat(c)) || sinVerAntes.current?.has(claveChat(c));
                    return (
                      <Link key={claveChat(c)} to={`${base}/atencion-humana?chat=${encodeURIComponent(c.userId)}`} className={`alertas-imp-fila ${nueva ? 'is-nueva' : ''}`} onClick={cerrar}>
                        <span className="alertas-imp-fila-icono"><Icon name="headset" /></span>
                        <span className="alertas-imp-fila-cuerpo">
                          <strong>{c.nombre || numeroChat(c.userId)}</strong>
                          <span title={c.motivo || undefined}>{limpiarMotivo(c.motivo) || 'Pidió hablar con una persona'}</span>
                          <em>{hace(c.fecha)}</em>
                        </span>
                        {nueva && <span className="alertas-imp-chip">Nueva</span>}
                      </Link>
                    );
                  })}
                  {tot.chats > chats.length && <div className="alertas-imp-resto">Y {tot.chats - chats.length} chats más esperando</div>}
                </>
              )}

              {reclamos.length > 0 && (
                <>
                  <div className="alertas-imp-seccion"><span>Reclamos sin resolver</span><b>{tot.reclamos}</b></div>
                  {reclamos.map(r => {
                    const nueva = !vistas.has(claveReclamo(r)) || sinVerAntes.current?.has(claveReclamo(r));
                    return (
                      <Link key={r.id} to={`${base}/reclamos`} className={`alertas-imp-fila ${nueva ? 'is-nueva' : ''}`} onClick={cerrar}>
                        <span className="alertas-imp-fila-icono"><Icon name="flag" /></span>
                        <span className="alertas-imp-fila-cuerpo">
                          <strong>{r.nombre || numeroChat(r.userId)}{r.pedidoId ? <small> · pedido #{r.pedidoId}</small> : null}</strong>
                          <span title={r.motivo || undefined}>{limpiarMotivo(r.motivo)}</span>
                          <em>{hace(r.fecha)}</em>
                        </span>
                        {nueva && <span className="alertas-imp-chip">Nuevo</span>}
                      </Link>
                    );
                  })}
                  {tot.reclamos > reclamos.length && <div className="alertas-imp-resto">Y {tot.reclamos - reclamos.length} reclamos más</div>}
                </>
              )}

              {tot.pedidos > 0 && (
                <>
                  <div className="alertas-imp-seccion"><span>Pedidos por confirmar</span><b>{tot.pedidos}</b></div>
                  <Link to={`${base}/pedidos`} className="alertas-imp-fila is-espera" onClick={cerrar}>
                    <span className="alertas-imp-fila-icono"><Icon name="receipt" /></span>
                    <span className="alertas-imp-fila-cuerpo">
                      <strong>{tot.pedidos === 1 ? 'Un pedido por confirmar' : `${tot.pedidos} pedidos por confirmar`}</strong>
                      <span>El asistente los tomó y esperan que los confirmes</span>
                    </span>
                  </Link>
                </>
              )}
            </div>
          )}

          <div className="alertas-imp-pie">
            {tot.chats > 0 && <Link to={`${base}/atencion-humana`} onClick={cerrar}><Icon name="headset" /> Atención Humana</Link>}
            {tot.reclamos > 0 && <Link to={`${base}/reclamos`} onClick={cerrar}><Icon name="flag" /> Reclamos</Link>}
            {!tot.chats && !tot.reclamos && <Link to={`${base}/chats`} onClick={cerrar}><Icon name="messages" /> Ir a Chats</Link>}
          </div>
        </div>
      )}
    </div>
  );
}
