import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api } from '../lib/api.js';

// Página pública del seguimiento de un pedido: el link que le llega al comprador
// por WhatsApp y mail ({portal}/seguimiento/{token}). Sin login. Sale a nombre de
// la tienda, con la paleta de los mails (laca negra y oro).

const PASOS = [
  ['confirmado', 'Confirmado', 'checkCircle'],
  ['preparando', 'Preparando', 'package'],
  ['despachado', 'Despachado', 'inbox'],
  ['en_camino', 'En camino', 'truck'],
  ['entregado', 'Entregado', 'home'],
];
const RANGO = Object.fromEntries(PASOS.map(([k], i) => [k, i]));

// [título, texto] según la etapa.
function cabecera(s) {
  const empresa = s.empresa || 'la empresa de envíos';
  switch (s.estado) {
    case 'preparando': return ['Estamos preparando tu pedido', 'Lo estamos armando para despacharlo. Te avisamos apenas salga.'];
    case 'despachado': return ['Tu pedido ya fue despachado', `Ya está en manos de ${empresa}. Te avisamos cuando salga a reparto.`];
    case 'en_camino': return ['Tu pedido está en camino', 'Salió a reparto y va camino a tu dirección.'];
    case 'entregado': return ['¡Tu pedido fue entregado!', 'Esperamos que lo disfrutes. Gracias por tu compra.'];
    case 'problema': return ['Hubo un inconveniente con la entrega', 'Escribinos por WhatsApp y lo resolvemos enseguida.'];
    case 'cancelado': return ['Este pedido fue cancelado', 'Si tenés alguna duda, escribinos por WhatsApp.'];
    default: return ['Recibimos tu pedido', 'El pago está confirmado. En breve lo preparamos y te avisamos cada vez que avance.'];
  }
}

// "2026-11-26T19:09:00" (hora local) → { dia: "26/11", hora: "19:09", largo: "jueves 26/11" }.
function partesFecha(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || '');
  if (!m) return { dia: '', hora: '', largo: '' };
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const semana = d.toLocaleDateString('es-AR', { weekday: 'long', timeZone: 'UTC' });
  return { dia: `${m[3]}/${m[2]}`, hora: `${m[4]}:${m[5]}`, largo: `${semana} ${m[3]}/${m[2]}` };
}

function haceCuanto(iso) {
  if (!iso) return '';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  if (min < 48 * 60) return `hace ${Math.round(min / 60)} h`;
  return `hace ${Math.round(min / 1440)} días`;
}

export default function Seguimiento() {
  const { token } = useParams();
  const [estado, setEstado] = useState({ cargando: true, s: null, error: null });
  const [actualizando, setActualizando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await api(`/publico/seguimiento/${encodeURIComponent(token)}`);
      setEstado({ cargando: false, s: r.seguimiento, error: null });
    } catch (err) {
      setEstado(e => ({ cargando: false, s: e.s, error: e.s ? null : err }));
    }
  }, [token]);

  useEffect(() => { cargar(); }, [cargar]);

  // Al volver a la pestaña (ej. desde WhatsApp), se trae lo último.
  useEffect(() => {
    const alVolver = () => { if (document.visibilityState === 'visible') cargar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [cargar]);

  // La página es oscura: que el modo oscuro forzado del navegador no la repinte.
  useEffect(() => {
    const html = document.documentElement;
    const antes = html.style.colorScheme;
    html.style.colorScheme = 'dark';
    return () => { html.style.colorScheme = antes; };
  }, []);

  const s = estado.s;
  useEffect(() => {
    document.title = s ? `Pedido ${s.orderName || ''} · ${s.tienda}` : 'Seguimiento de tu pedido';
  }, [s]);

  const actualizar = async () => {
    setActualizando(true);
    await cargar();
    setActualizando(false);
  };

  if (estado.cargando) {
    return <div className="seg-shell"><div className="seg-cargando"><span className="spinner" /> Buscando tu pedido…</div></div>;
  }
  if (!s) {
    const noExiste = estado.error?.status === 404;
    return (
      <div className="seg-shell">
        <main className="seg-main">
          <section className="seg-card seg-vacio">
            <Icon name={noExiste ? 'search' : 'alertTriangle'} />
            <h1>{noExiste ? 'No encontramos este seguimiento' : 'No pudimos cargar tu pedido'}</h1>
            <p>{noExiste ? 'Revisá que el link esté completo, tal cual te llegó por WhatsApp o mail.' : 'Probá de nuevo en un momento.'}</p>
            {!noExiste && <button type="button" className="seg-boton" onClick={actualizar} disabled={actualizando}>Reintentar</button>}
          </section>
        </main>
      </div>
    );
  }

  const [titulo, texto] = cabecera(s);
  const cerrado = s.estado === 'cancelado';
  // Hasta dónde llegó (con un problema, lo último que se sabe de Marco Postal).
  const alcanzado = RANGO[s.estado] ?? Math.max(1, ...s.eventos.map(e => RANGO[e.etapa] ?? 0));
  const progreso = cerrado ? 0 : (alcanzado / (PASOS.length - 1)) * 100;
  const whatsapp = s.whatsappTienda
    ? `https://wa.me/${s.whatsappTienda}?text=${encodeURIComponent(`Hola! Te escribo por mi pedido ${s.orderName || ''}`.trim())}`
    : null;

  return (
    <div className="seg-shell">
      <header className="seg-marca">{s.tienda}<span>.</span></header>

      <main className="seg-main">
        <section className={`seg-card seg-hero is-${s.estado}`}>
          <div className="seg-hero-top">
            <span className="seg-pedido">Pedido <strong>{s.orderName || '-'}</strong></span>
            {s.fechaPago && <span className="seg-fecha">Pagado el {s.fechaPago.split(' ')[0]}</span>}
          </div>
          {s.nombre && <p className="seg-saludo">¡Hola, {s.nombre}!</p>}
          <h1>{titulo}</h1>
          <p className="seg-texto">{texto}</p>

          {!cerrado && (
            <ol className="seg-pasos" style={{ '--progreso': `${progreso}%` }} aria-label="Estado del pedido">
              {PASOS.map(([clave, label, icono], i) => {
                const hecho = i <= alcanzado;
                const actual = i === alcanzado;
                return (
                  <li key={clave} className={`${hecho ? 'is-hecho' : ''} ${actual ? 'is-actual' : ''} ${actual && s.estado === 'problema' ? 'is-problema' : ''}`}
                      aria-current={actual ? 'step' : undefined}>
                    <span className="seg-paso-icono"><Icon name={hecho && !actual ? 'check' : icono} /></span>
                    <span className="seg-paso-label">{label}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {(s.guia || s.empresa || s.localidad) && (
          <section className="seg-card seg-envio">
            <div>
              <span className="seg-rotulo">Envío</span>
              <strong>{s.empresa || 'Empresa de envíos'}</strong>
              {s.guia && <small>Guía {s.guia}</small>}
            </div>
            {s.localidad && (
              <div>
                <span className="seg-rotulo">Destino</span>
                <strong>{s.localidad}</strong>
              </div>
            )}
            {s.urlEmpresa && (
              <a className="seg-link" href={s.urlEmpresa} target="_blank" rel="noopener noreferrer">
                Ver en {s.empresa || 'la empresa de envíos'} <Icon name="externalLink" />
              </a>
            )}
          </section>
        )}

        <section className="seg-card">
          <div className="seg-card-head">
            <h2>Recorrido</h2>
            <button type="button" className="seg-actualizar" onClick={actualizar} disabled={actualizando} title="Actualizar">
              <Icon name="refresh" /> {actualizando ? 'Actualizando…' : s.actualizado ? `Actualizado ${haceCuanto(s.actualizado)}` : 'Actualizar'}
            </button>
          </div>
          <ol className="seg-linea">
            {s.eventos.map((e, i) => {
              const f = partesFecha(e.fecha);
              return (
                <li key={`${e.fecha}-${i}`} className={`${i === 0 ? 'is-ultimo' : ''} ${e.etapa === 'problema' ? 'is-problema' : ''}`}>
                  <div className="seg-linea-fecha"><strong>{f.dia}</strong><small>{f.hora}</small></div>
                  <div className="seg-linea-cuerpo">
                    <strong>{e.titulo}</strong>
                    {(e.sucursal || e.detalle) && <small>{[e.sucursal && `Sucursal ${e.sucursal}`, e.detalle].filter(Boolean).join(' · ')}</small>}
                  </div>
                </li>
              );
            })}
            {s.fechaPago && (
              <li className={s.eventos.length ? '' : 'is-ultimo'}>
                <div className="seg-linea-fecha"><strong>{s.fechaPago.slice(0, 5)}</strong><small>{s.fechaPago.split(' ')[1]}</small></div>
                <div className="seg-linea-cuerpo"><strong>Pago confirmado</strong><small>Recibimos tu compra</small></div>
              </li>
            )}
          </ol>
          {!s.eventos.length && !cerrado && s.estado !== 'entregado' && (
            <p className="seg-nota">Cuando la empresa de envíos reciba tu paquete, vas a ver acá cada paso del recorrido.</p>
          )}
        </section>

        {s.items.length > 0 && (
          <section className="seg-card">
            <h2>Tu compra</h2>
            <ul className="seg-items">
              {s.items.map((i, n) => (
                <li key={n}>
                  {i.imagen ? <img src={i.imagen} alt="" loading="lazy" /> : <span className="seg-item-sin"><Icon name="package" /></span>}
                  <div>
                    <strong>{i.nombre}</strong>
                    <small>{[i.variante, `Cantidad: ${i.cantidad}`].filter(Boolean).join(' · ')}</small>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {whatsapp && (
          <a className="seg-boton seg-whatsapp" href={whatsapp} target="_blank" rel="noopener noreferrer">
            <Icon name="message" /> ¿Dudas con tu pedido? Escribinos
          </a>
        )}
      </main>

      <footer className="seg-pie">{s.tienda} <span>•</span> Gracias por elegirnos</footer>
    </div>
  );
}
