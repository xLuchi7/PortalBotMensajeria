import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import { ErrorCarga } from './ui.jsx';
import { useAvisar, useToast } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { api, useApi } from '../lib/api.js';
import { ASISTENTES } from '../lib/asistentesIA.jsx';

// Tarjeta "Asistentes de IA" de Integraciones: el conector MCP para Claude,
// ChatGPT, Gemini, Grok, Perplexity o cualquier IA compatible. Cada botón abre un
// modal con el paso a paso y "Conectar X", que copia la dirección y abre la
// pantalla de esa IA donde se pega (o su ficha del directorio, si ya estamos
// publicados ahí). La IA abre /autorizar y queda conectada con el usuario y el
// perfil de quien autorizó. Al volver a la pestaña se refrescan las conexiones y,
// si apareció una nueva, se avisa y se cierra el modal.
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
  // Dentro del <dialog> abierto, si no el modal se queda con el foco y no copia.
  (document.querySelector('dialog[open]') || document.body).appendChild(t);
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

function Direccion({ url }) {
  const toast = useToast();
  const [copiado, setCopiado] = useState(false);
  const copiar = () => {
    if (!copiarYa(url)) { toast('warning', 'No Se Pudo Copiar: Seleccionala A Mano'); return; }
    toast('success', 'Dirección Copiada');
    setCopiado(true);
    setTimeout(() => setCopiado(false), 1800);
  };
  return (
    <div className="asistentes-url">
      <code>{url}</code>
      <button type="button" className={`btn btn-outline btn-sm ${copiado ? 'is-copiado' : ''}`} onClick={copiar}>
        <Icon name={copiado ? 'check' : 'copy'} /> {copiado ? 'Copiada' : 'Copiar'}
      </button>
    </div>
  );
}

function ModalConectar({ asistente: a, url, onCerrar }) {
  const toast = useToast();
  const [abierto, setAbierto] = useState(false);

  const conectar = () => {
    if (a.directorio) {
      window.open(a.directorio, '_blank', 'noopener');
    } else {
      const copio = copiarYa(url);
      if (a.abrir) window.open(a.abrir, '_blank', 'noopener');
      toast(copio ? 'success' : 'warning', copio ? 'Dirección Copiada' : 'No Se Pudo Copiar: Usá El Botón Copiar');
    }
    setAbierto(true);
  };

  // Paso 1 (este botón) + los de la IA + Permitir.
  const pasosIA = a.directorio
    ? [{ texto: <>En la ficha de Ryu Hub tocá <strong>Conectar</strong>.</> }]
    : a.pasos;
  const textoBoton = a.abrir || a.directorio ? `Conectar ${a.nombre}` : 'Copiar dirección';

  return (
    <Modal open onClose={onCerrar} className="asistente-modal">
      <header className="asistente-modal-cabeza">
        <span className="asistente-inicial is-grande" aria-hidden="true">{a.clave === 'otra' ? <Icon name="plug" /> : a.nombre[0]}</span>
        <div>
          <h3>Conectar {a.clave === 'otra' ? 'otra IA' : a.nombre}</h3>
          <p>Se hace una sola vez y tarda un minuto.</p>
        </div>
      </header>

      <ol className="asistente-modal-pasos">
        <li className={abierto ? 'is-hecho' : ''}>
          {a.abrir || a.directorio
            ? <>Tocá <strong>{textoBoton}</strong> acá abajo: {a.directorio ? '' : 'copiamos la dirección de Ryu Hub y '}abrimos {a.nombre} en otra pestaña.</>
            : <>Tocá <strong>Copiar dirección</strong> acá abajo.</>}
        </li>
        {pasosIA.map((p, i) => (
          <li key={i}>
            {p.texto}
            {p.pegar && <Direccion url={url} />}
          </li>
        ))}
        <li>Se abre Ryu Hub: tocá <strong>Permitir</strong>. ¡Listo!</li>
      </ol>

      {a.aviso && !a.directorio && (
        <div className="asistente-modal-aviso"><Icon name="info" /><p>{a.aviso}</p></div>
      )}
      {a.usar && <p className="asistente-modal-usar"><strong>Para usarlo:</strong> {a.usar}</p>}
      {a.nota && <p className="field-hint">{a.nota}</p>}

      <div className="modal-actions">
        <button type="button" className="btn btn-outline" onClick={onCerrar}>{abierto ? 'Ya lo conecté' : 'Cancelar'}</button>
        <button type="button" className="btn btn-primary" onClick={conectar} autoFocus>
          {abierto && (a.abrir || a.directorio)
            ? <><Icon name="externalLink" /> Abrir {a.nombre} de nuevo</>
            : <>{a.abrir || a.directorio ? <Icon name="externalLink" /> : <Icon name="copy" />} {textoBoton}</>}
        </button>
      </div>
    </Modal>
  );
}

export default function AsistentesIAConexion({ clienteId }) {
  const avisar = useAvisar();
  const toast = useToast();
  const confirmar = useConfirm();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/claude`);
  const [elegido, setElegido] = useState(null); // clave de ASISTENTES con el modal abierto
  const [cortando, setCortando] = useState(null);
  const misAntes = useRef(null); // cuántas conexiones mías había al abrir el modal

  const conexiones = data?.conexiones || [];
  const mias = conexiones.filter(c => c.mia);
  const sinPermiso = data && data.nivel < 1;
  const asistente = ASISTENTES.find(a => a.clave === elegido);

  // Con el modal abierto, al volver a esta pestaña (después de Permitir) se refresca.
  useEffect(() => {
    if (!elegido) return undefined;
    const alVolver = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [elegido, reload]);

  // Apareció una conexión nueva mía: listo.
  useEffect(() => {
    if (!elegido || misAntes.current == null || mias.length <= misAntes.current) return;
    const nueva = mias.reduce((a, b) => (new Date(b.fechaAlta) > new Date(a.fechaAlta) ? b : a));
    toast('success', `${nueva.nombreApp || 'Asistente De IA'} Conectado`);
    setElegido(null);
  }, [elegido, mias, asistente, toast]);

  const abrirModal = a => { misAntes.current = mias.length; setElegido(a.clave); };
  const cerrarModal = () => { setElegido(null); reload(); };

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
                      <span className="campo-titulo">¿Cuál usás? Tocalo y te guiamos</span>
                      <div className="asistentes-botones" role="group" aria-label="Asistentes de IA">
                        {ASISTENTES.map(a => (
                          <button key={a.clave} type="button" className="asistente-boton" onClick={() => abrirModal(a)}>
                            <span className="asistente-inicial" aria-hidden="true">{a.clave === 'otra' ? <Icon name="plug" /> : a.nombre[0]}</span>
                            <span className="asistente-texto">
                              <strong>{a.nombre}</strong>
                              <small>{a.de}</small>
                            </span>
                            <Icon name="chevronRight" className="asistente-abrir" />
                          </button>
                        ))}
                      </div>
                      <p className="field-hint">Es una sola vez: copiás una dirección, la pegás en tu IA y tocás <strong>Permitir</strong>.</p>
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

      {asistente && data && <ModalConectar asistente={asistente} url={data.url} onCerrar={cerrarModal} />}
    </div>
  );
}
