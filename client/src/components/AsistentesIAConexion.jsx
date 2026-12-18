import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import CapturaIA from './CapturaIA.jsx';
import { ErrorCarga } from './ui.jsx';
import { useAvisar, useToast } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { api, useApi } from '../lib/api.js';
import { ASISTENTES, Inicial, asistenteDeApp, copiarYa } from '../lib/asistentesIA.jsx';

// Tarjeta "Asistentes de IA" de Integraciones: el conector MCP para Claude,
// ChatGPT, Gemini, Grok, Perplexity o cualquier IA compatible. Un botón por IA:
// sin conectar abre el paso a paso (una pantalla por paso, con el dibujo de lo que
// se ve, components/CapturaIA.jsx); el primero, "Conectar X", copia la dirección y
// abre la pantalla de esa IA donde se pega (o su ficha del directorio, si ya
// estamos publicados ahí). La IA abre /autorizar y queda conectada con el usuario y
// el perfil de quien autorizó. Al volver a la pestaña se refrescan las conexiones
// y, si apareció una nueva, se avisa y se cierra el modal.
// Conectada, el botón se pone verde y abre el detalle (fecha, último uso, Desconectar).
// Ver docs/FUNCIONES.md › Asistentes de IA (MCP).

// Las fechas vienen en hora de Argentina guardadas como UTC (igual que el resto).
function fechaHora(v) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString('es-AR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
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

// Paso a paso, una pantalla por paso con el dibujo de lo que se ve en ese momento:
// Conectar (copia y abre la IA) → los pasos en la IA → Permitir en Ryu Hub → usarlo.
function ModalConectar({ asistente: a, url, onCerrar }) {
  const toast = useToast();
  const [paso, setPaso] = useState(0);
  const [abierto, setAbierto] = useState(false);
  const otra = a.clave === 'otra';
  const nombre = otra ? 'tu IA' : a.nombre;
  const abre = Boolean(a.abrir || a.directorio);
  const textoBoton = abre ? `Conectar ${a.nombre}` : 'Copiar dirección';

  const conectar = () => {
    if (a.directorio) {
      window.open(a.directorio, '_blank', 'noopener');
    } else {
      const copio = copiarYa(url);
      if (a.abrir) window.open(a.abrir, '_blank', 'noopener');
      toast(copio ? 'success' : 'warning', copio ? 'Dirección Copiada' : 'No Se Pudo Copiar: Usá El Botón Copiar');
    }
    setAbierto(true);
    setPaso(1);
  };

  const pasos = [
    {
      titulo: abre ? `Abrí ${a.nombre}` : 'Copiá la dirección',
      texto: abre
        ? <>Tocá <strong>{textoBoton}</strong> acá abajo: {a.directorio ? '' : <>copiamos la dirección de Ryu Hub y </>}abrimos {a.nombre} en otra pestaña. Dejá esta abierta: volvés acá cuando termines.</>
        : <>Tocá <strong>Copiar dirección</strong> acá abajo: es lo que vas a pegar en tu IA.</>,
      captura: { tipo: 'conectar' },
      nota: a.nota,
    },
    ...(a.directorio
      ? [{ titulo: 'Conectá', texto: <>En la ficha de Ryu Hub tocá <strong>Conectar</strong>.</> }]
      : a.pasos.map(p => ({ titulo: p.pegar ? 'Pegá la dirección' : `Buscá dónde agregarlo en ${nombre}`, ...p }))),
    {
      titulo: 'Permití el acceso',
      texto: <>{otra ? 'Tu IA' : a.nombre} abre una pantalla de Ryu Hub (si no iniciaste sesión, te pide entrar). Tocá <strong>Permitir</strong> y listo: queda conectado con tu usuario.</>,
      captura: { tipo: 'permitir' },
      aviso: a.directorio ? null : a.aviso,
    },
    ...(a.usar ? [{ titulo: '¡Listo! Ahora usalo', texto: a.usar, captura: a.usarCaptura, ejemplos: true }] : []),
  ];
  const p = pasos[paso];
  const ultimo = paso === pasos.length - 1;

  return (
    <Modal open onClose={onCerrar} className="asistente-modal">
      <header className="asistente-modal-cabeza">
        <Inicial a={a} grande />
        <div>
          <h3>Conectar {otra ? 'otra IA' : a.nombre}</h3>
          <p>Se hace una sola vez y tarda un minuto.</p>
        </div>
      </header>

      <nav className="asistente-progreso" aria-label="Pasos">
        {pasos.map((x, i) => (
          <button
            key={x.titulo}
            type="button"
            className={i === paso ? 'is-actual' : i < paso ? 'is-hecho' : ''}
            onClick={() => setPaso(i)}
            aria-current={i === paso ? 'step' : undefined}
            aria-label={`Paso ${i + 1}: ${x.titulo}`}
          >
            <span>{i < paso ? <Icon name="check" /> : i + 1}</span>
          </button>
        ))}
      </nav>

      <div className="asistente-paso" key={paso}>
        <CapturaIA captura={p.captura} asistente={a} url={url} />
        <div className="asistente-paso-texto">
          <span className="asistente-paso-num">Paso {paso + 1} de {pasos.length}</span>
          <h4>{p.titulo}</h4>
          <p>{p.texto}</p>
          {p.pegar && <Direccion url={url} />}
          {paso > 0 && !ultimo && a.abrir && (
            <button type="button" className="asistente-reabrir" onClick={() => window.open(a.abrir, '_blank', 'noopener')}>
              <Icon name="externalLink" /> ¿Cerraste {a.nombre}? Abrilo de nuevo
            </button>
          )}
          {p.aviso && <div className="asistente-modal-aviso"><Icon name="info" /><p>{p.aviso}</p></div>}
          {p.nota && <p className="field-hint">{p.nota}</p>}
          {p.ejemplos && (
            <ul className="asistente-ejemplos-mini">{EJEMPLOS.slice(0, 2).map(e => <li key={e}>«{e}»</li>)}</ul>
          )}
        </div>
      </div>

      <div className="modal-actions">
        {paso === 0
          ? <button type="button" className="btn btn-outline" onClick={onCerrar}>Cancelar</button>
          : <button type="button" className="btn btn-outline" onClick={() => setPaso(paso - 1)}><Icon name="arrowLeft" /> Atrás</button>}
        {paso === 0 && abierto && (
          <button type="button" className="btn btn-outline" onClick={() => setPaso(1)}>Seguir</button>
        )}
        {paso === 0 ? (
          <button type="button" className="btn btn-primary" onClick={conectar} autoFocus>
            <Icon name={abre ? 'externalLink' : 'copy'} /> {abierto && a.abrir ? `Abrir ${a.nombre} de nuevo` : textoBoton}
          </button>
        ) : ultimo ? (
          <button type="button" className="btn btn-primary" onClick={onCerrar} autoFocus><Icon name="check" /> Listo</button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={() => setPaso(paso + 1)} autoFocus>Siguiente <Icon name="arrowRight" /></button>
        )}
      </div>
    </Modal>
  );
}

// Una IA ya conectada: quién, desde cuándo, último uso, desconectar o sumar la propia.
function ModalConectado({ asistente: a, conexiones, todas, cortando, onDesconectar, onConectar, onCerrar }) {
  const mia = conexiones.some(c => c.mia);
  return (
    <Modal open onClose={onCerrar} className="asistente-modal">
      <header className="asistente-modal-cabeza">
        <Inicial a={a} grande conectado={mia} />
        <div>
          <h3>{a.clave === 'otra' ? 'Otras IA' : a.nombre}{mia ? ' conectado' : ''}</h3>
          <p>{mia ? 'Ya podés preguntarle por tu negocio.' : 'Lo conectó alguien de tu equipo.'}</p>
        </div>
      </header>

      <ul className="asistente-conexiones">
        {conexiones.map(c => (
          <li key={c.id} className={c.mia ? 'is-mia' : ''}>
            <span className="asistente-conexion-luz" aria-hidden="true" />
            <span className="asistente-conexion-texto">
              <strong>{c.nombreApp || 'Asistente de IA'}{todas && <span className="muted"> · {c.mia ? 'vos' : c.email}</span>}</strong>
              <small>Conectado el {fechaHora(c.fechaAlta)}{c.ultimoUso ? ` · Último uso ${fechaHora(c.ultimoUso)}` : ' · Todavía sin usar'}</small>
            </span>
            <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => onDesconectar(c)} disabled={cortando === c.id}>
              {cortando === c.id ? <><span className="spinner spinner-sm" /> Desconectando…</> : 'Desconectar'}
            </button>
          </li>
        ))}
      </ul>

      {mia && a.usar && <p className="asistente-modal-usar"><strong>Para usarlo:</strong> {a.usar}</p>}

      <div className="modal-actions">
        <button type="button" className="btn btn-outline" onClick={onConectar}>{mia ? 'Ver el paso a paso' : 'Conectar el mío'}</button>
        <button type="button" className="btn btn-primary" onClick={onCerrar} autoFocus>Cerrar</button>
      </div>
    </Modal>
  );
}

export default function AsistentesIAConexion({ clienteId }) {
  const avisar = useAvisar();
  const toast = useToast();
  const confirmar = useConfirm();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/claude`);
  const [elegido, setElegido] = useState(null); // { clave, vista: 'conectar' | 'detalle' }
  const [cortando, setCortando] = useState(null);
  const misAntes = useRef(null); // cuántas conexiones mías había al abrir el paso a paso

  const conexiones = data?.conexiones || [];
  const mias = conexiones.filter(c => c.mia);
  const sinPermiso = data && data.nivel < 1;
  const asistente = ASISTENTES.find(a => a.clave === elegido?.clave);
  const deIA = clave => conexiones.filter(c => asistenteDeApp(c.nombreApp) === clave);
  const conectando = elegido?.vista === 'conectar';

  // Con el paso a paso abierto, al volver a esta pestaña (después de Permitir) se refresca.
  useEffect(() => {
    if (!conectando) return undefined;
    const alVolver = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [conectando, reload]);

  // Apareció una conexión nueva mía: listo.
  useEffect(() => {
    if (!conectando || misAntes.current == null || mias.length <= misAntes.current) return;
    const nueva = mias.reduce((a, b) => (new Date(b.fechaAlta) > new Date(a.fechaAlta) ? b : a));
    toast('success', `${nueva.nombreApp || 'Asistente De IA'} Conectado`);
    setElegido(null);
  }, [conectando, mias, toast]);

  const abrirConectar = clave => { misAntes.current = mias.length; setElegido({ clave, vista: 'conectar' }); };
  const abrir = a => (deIA(a.clave).length ? setElegido({ clave: a.clave, vista: 'detalle' }) : abrirConectar(a.clave));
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
    try {
      avisar(await api(`/clientes/${clienteId}/claude/${c.id}/desconectar`, { method: 'POST' }));
      if (deIA(asistenteDeApp(c.nombreApp)).length <= 1) setElegido(null);
      reload();
    } catch (err) { avisar(err); }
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
                      <span className="campo-titulo">{mias.length ? 'Tus asistentes' : '¿Cuál usás? Tocalo y te guiamos paso a paso'}</span>
                      <div className="asistentes-botones" role="group" aria-label="Asistentes de IA">
                        {ASISTENTES.map(a => {
                          const suyas = deIA(a.clave);
                          const mia = suyas.find(c => c.mia);
                          const equipo = suyas.filter(c => !c.mia).length;
                          const nombres = a.clave === 'otra' && mia ? [...new Set(suyas.filter(c => c.mia).map(c => c.nombreApp).filter(Boolean))].join(', ') : '';
                          return (
                            <button key={a.clave} type="button" className={`asistente-boton ${mia ? 'is-conectado' : ''}`} onClick={() => abrir(a)}>
                              <Inicial a={a} conectado={Boolean(mia)} />
                              <span className="asistente-texto">
                                <strong>{a.nombre}</strong>
                                {mia
                                  ? <small className="asistente-estado"><span className="asistente-luz" aria-hidden="true" /> Conectado{nombres ? ` · ${nombres}` : ''}</small>
                                  : equipo ? <small>{equipo === 1 ? '1 del equipo' : `${equipo} del equipo`}</small>
                                    : <small>{a.de}</small>}
                              </span>
                              {!mia && <Icon name="chevronRight" className="asistente-abrir" />}
                            </button>
                          );
                        })}
                      </div>
                      <p className="field-hint">
                        {mias.length
                          ? <>Tocá uno verde para ver cuándo lo usaste o desconectarlo.</>
                          : <>Es una sola vez: copiás una dirección, la pegás en tu IA y tocás <strong>Permitir</strong>.</>}
                      </p>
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
              </div>
            )}

      {asistente && data && conectando && <ModalConectar asistente={asistente} url={data.url} onCerrar={cerrarModal} />}
      {asistente && data && elegido?.vista === 'detalle' && (
        <ModalConectado
          asistente={asistente}
          conexiones={deIA(asistente.clave)}
          todas={data.todas}
          cortando={cortando}
          onDesconectar={desconectar}
          onConectar={() => abrirConectar(asistente.clave)}
          onCerrar={cerrarModal}
        />
      )}
    </div>
  );
}
