import { useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { ErrorCarga } from './ui.jsx';
import { useAvisar, useToast } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { api, useApi } from '../lib/api.js';
import { ASISTENTES } from '../lib/asistentesIA.jsx';

// Tarjeta "Asistentes de IA" de Integraciones: el conector MCP para Claude,
// ChatGPT, Gemini, Grok, Perplexity o cualquier IA compatible. Un botón por IA:
// copia la dirección y abre la pantalla de esa IA donde se pega (o su ficha del
// directorio, si ya estamos publicados ahí). La IA abre /autorizar y queda
// conectada con el usuario y el perfil de quien autorizó. Cada uno ve y corta sus
// conexiones; quien edita Integraciones, las de todos.
// Ver docs/FUNCIONES.md › Asistentes de IA (MCP).

// Las fechas vienen en hora de Argentina guardadas como UTC (igual que el resto).
function fechaHora(v) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString('es-AR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

// Copia en el mismo click, antes de abrir la otra pestaña: después la página pierde
// el foco y el portapapeles del navegador ya no deja escribir.
function copiarYa(texto) {
  const t = document.createElement('textarea');
  t.value = texto;
  t.setAttribute('readonly', '');
  t.style.position = 'fixed';
  t.style.opacity = '0';
  document.body.appendChild(t);
  t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  t.remove();
  return ok;
}

const EJEMPLOS = [
  '¿Cuánto vendí esta semana comparado con la anterior?',
  '¿Qué chats están esperando que alguien les responda?',
  'Resumime los reclamos pendientes y qué pidió cada cliente',
  '¿Qué productos me preguntan más y cuáles no tienen stock?',
];

export default function AsistentesIAConexion({ clienteId }) {
  const avisar = useAvisar();
  const toast = useToast();
  const confirmar = useConfirm();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/claude`);
  const [elegido, setElegido] = useState(null); // clave de ASISTENTES
  const [copiado, setCopiado] = useState(false);
  const [cortando, setCortando] = useState(null);
  const guiaRef = useRef(null);

  const conexiones = data?.conexiones || [];
  const mias = conexiones.filter(c => c.mia);
  const sinPermiso = data && data.nivel < 1;
  const asistente = ASISTENTES.find(a => a.clave === elegido);

  const marcarCopiado = () => { setCopiado(true); setTimeout(() => setCopiado(false), 1800); };

  const copiar = () => {
    if (!copiarYa(data.url)) { toast('warning', 'No Se Pudo Copiar: Seleccionala A Mano'); return; }
    toast('success', 'Dirección Copiada');
    marcarCopiado();
  };

  const conectar = a => {
    setElegido(a.clave);
    if (a.directorio) {
      window.open(a.directorio, '_blank', 'noopener');
    } else {
      if (copiarYa(data.url)) { toast('success', 'Dirección Copiada: Pegala En ' + a.nombre); marcarCopiado(); }
      if (a.abrir) window.open(a.abrir, '_blank', 'noopener');
    }
    requestAnimationFrame(() => guiaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  };

  const desconectar = async c => {
    const app = c.nombreApp || 'el asistente';
    const ok = await confirmar({
      titulo: `Desconectar ${c.nombreApp || 'asistente'}`,
      mensaje: c.mia ? `${app} deja de poder consultar el portal. Para volver a usarlo, conectalo de nuevo desde acá.` : `Se corta la conexión de ${c.email}. La puede volver a hacer cuando quiera (si su perfil lo permite).`,
      boton: 'Desconectar',
    });
    if (!ok) return;
    setCortando(c.id);
    try { avisar(await api(`/clientes/${clienteId}/claude/${c.id}/desconectar`, { method: 'POST' })); reload(); } catch (err) { avisar(err); }
    setCortando(null);
  };

  return (
    <div className="card integracion-card asistentes-card" id="asistentes">
      <div className="integracion-head">
        <div className="integracion-logo"><Icon name="sparkles" /></div>
        <div>
          <h2>Asistentes de IA</h2>
          <p>Conectá Claude, ChatGPT, Gemini o Grok y preguntales por tus ventas, chats, pedidos y reclamos, con los datos reales de tu negocio</p>
        </div>
        {data && !data.sinSql && (
          <span className={`badge ${mias.length ? 'badge-activo' : 'badge-neutral'}`}>{mias.length ? 'Conectado' : 'Sin conectar'}</span>
        )}
      </div>

      {error && !data ? <ErrorCarga error={error} onReintentar={reload} compacto />
        : !data ? <div style={{ padding: '1rem 0' }}><span className="skeleton" style={{ width: '70%' }} /><br /><span className="skeleton" style={{ width: '45%', marginTop: '0.6rem' }} /></div>
          : data.sinSql ? <div className="alert alert-warning">Falta correr el SQL del conector de asistentes de IA.</div>
            : (
              <div className="asistentes-cuerpo">
                <div className="asistentes-principal">
                  {sinPermiso ? (
                    <div className="alert alert-info">Tu perfil no tiene permiso para conectar asistentes de IA. Pedíselo a quien administra los usuarios de tu negocio (Configuración › Usuarios).</div>
                  ) : (
                    <>
                      <span className="campo-titulo">¿Cuál usás? Tocalo para conectarlo</span>
                      <div className="asistentes-botones" role="group" aria-label="Asistentes de IA">
                        {ASISTENTES.map(a => (
                          <button
                            key={a.clave}
                            type="button"
                            className={`asistente-boton ${elegido === a.clave ? 'is-elegido' : ''}`}
                            onClick={() => conectar(a)}
                            aria-pressed={elegido === a.clave}
                          >
                            <span className="asistente-inicial" aria-hidden="true">{a.clave === 'otra' ? <Icon name="plug" /> : a.nombre[0]}</span>
                            <span className="asistente-texto">
                              <strong>{a.nombre}</strong>
                              <small>{a.de}</small>
                            </span>
                            {(a.abrir || a.directorio) && <Icon name="externalLink" className="asistente-abrir" />}
                          </button>
                        ))}
                      </div>

                      {asistente ? (
                        <div className="asistentes-guia" ref={guiaRef} aria-live="polite">
                          {asistente.directorio ? (
                            <p className="asistentes-guia-titulo">Abrimos Ryu Hub en {asistente.nombre}: tocá <strong>Conectar</strong> y después <strong>Permitir</strong>.</p>
                          ) : (
                            <>
                              <p className="asistentes-guia-titulo">
                                {asistente.abrir
                                  ? <>Ya copiamos la dirección y abrimos <strong>{asistente.nombre}</strong> en otra pestaña. Ahí:</>
                                  : <>Copiá la dirección y seguí estos pasos en tu app:</>}
                              </p>
                              <ol className="asistentes-pasos">{asistente.pasos.map((p, i) => <li key={i}>{p}</li>)}</ol>
                              {asistente.abrir && (
                                <p className="field-hint">
                                  ¿No se abrió? <a href={asistente.abrir} target="_blank" rel="noopener noreferrer">Abrir {asistente.nombre}</a>
                                </p>
                              )}
                            </>
                          )}
                          {asistente.nota && <p className="field-hint">{asistente.nota}</p>}
                        </div>
                      ) : (
                        <p className="field-hint">Copiamos la dirección y te abrimos la pantalla justa de esa IA: solo pegás, tocás <strong>Permitir</strong> y listo.</p>
                      )}

                      <div className="asistentes-url">
                        <span className="asistentes-url-label">Dirección del conector</span>
                        <code>{data.url}</code>
                        <button type="button" className={`btn btn-outline btn-sm ${copiado ? 'is-copiado' : ''}`} onClick={copiar}>
                          <Icon name={copiado ? 'check' : 'copy'} /> {copiado ? 'Copiada' : 'Copiar'}
                        </button>
                      </div>
                    </>
                  )}
                </div>

                <div className="asistentes-lado">
                  <div className="asistentes-seguridad">
                    <Icon name="lock" />
                    <p>
                      La IA entra <strong>con tu usuario y tu perfil</strong>: ve solo las secciones que vos ves.
                      {data.nivel >= 2
                        ? ' Puede hacer cambios donde vos podés editar (por ejemplo responder un chat), siempre preguntándote antes.'
                        : data.nivel === 1 ? ' Con tu perfil solo puede consultar: no cambia nada.' : ''}
                    </p>
                  </div>
                  {!sinPermiso && (
                    <div className="asistentes-ejemplos">
                      <span className="campo-titulo">Probá preguntarle</span>
                      <ul>{EJEMPLOS.map(e => <li key={e}>«{e}»</li>)}</ul>
                    </div>
                  )}
                </div>

                {conexiones.length > 0 && (
                  <div className="asistentes-conexiones">
                    <span className="campo-titulo">{data.todas ? 'Conexiones de tu negocio' : 'Tus conexiones'}</span>
                    <ul>
                      {conexiones.map(c => (
                        <li key={c.id}>
                          <span className="asistentes-conexion-icono"><Icon name="sparkles" /></span>
                          <span className="asistentes-conexion-texto">
                            <strong>{c.nombreApp || 'Asistente de IA'}{data.todas && <span className="muted"> · {c.mia ? 'vos' : c.email}</span>}</strong>
                            <small>Conectado el {fechaHora(c.fechaAlta)}{c.ultimoUso ? ` · Último uso ${fechaHora(c.ultimoUso)}` : ' · Todavía sin usar'}</small>
                          </span>
                          <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => desconectar(c)} disabled={cortando === c.id}>
                            {cortando === c.id ? <><span className="spinner spinner-sm" /> Desconectando…</> : 'Desconectar'}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
    </div>
  );
}
