import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import { useAvisar } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { Burbuja, Telefono } from './PlantillaVista.jsx';
import { CargaRyu } from './ui.jsx';
import { api, useApi } from '../lib/api.js';
import { plural } from '../lib/format.js';
import { contexto, etiquetaDe, grupoDe, humanizar } from '../lib/plantillas.js';

// Asistente para armar una campaña, con el mismo esqueleto que el de plantillas y
// formularios (pasos arriba, el celular al costado):
// Mensaje (plantilla aprobada) → Datos (solo si tiene {{n}}) → A quién → Revisar.
// plantillaInicial: nombre de una plantilla para arrancar con ella elegida
// (el botón «Mandar» de Plantillas). onCreada(id) al guardarla.

const AUDIENCIAS = [
  { tipo: 'todos', icono: 'users', titulo: 'Todos', texto: 'Los que te escribieron alguna vez por WhatsApp.' },
  { tipo: 'recientes', icono: 'clock', titulo: 'Los recientes', texto: 'Los que te escribieron en los últimos días.' },
  { tipo: 'compradores', icono: 'shoppingCart', titulo: 'Los que compraron', texto: 'Los que te compraron por el bot.' },
  { tipo: 'numeros', icono: 'list', titulo: 'Una lista', texto: 'Pegás los números a mano.' },
];
const NOMBRE_EJEMPLO = 'María';
const clave = p => `${p.nombre}|${p.idioma}`;
const numero = n => Number(n || 0).toLocaleString('es-AR');

// Hora Argentina dentro de 1 h, redondeada, para "programar".
function enUnaHora() {
  const d = new Date(Date.now() - 3 * 3600e3 + 3600e3);
  d.setUTCMinutes(0, 0, 0);
  return d.toISOString().slice(0, 16);
}
const hoyCorto = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(5, 10).split('-').reverse().join('/');
const fechaLinda = iso => {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(iso || '');
  return m ? `el ${m[3]}/${m[2]} a las ${m[4]} h` : '';
};

// Cada {{n}}: el nombre del contacto (con un respaldo) o un texto fijo.
function variablesIniciales(p) {
  return Array.from({ length: p.variables || 0 }, (_, i) => {
    const etiqueta = etiquetaDe(p.cuerpo, i + 1, p.ejemplos?.[i]);
    const esNombre = etiqueta === 'Nombre del cliente' || (!etiqueta && i === 0);
    return esNombre ? { tipo: 'nombre', valor: 'cliente' } : { tipo: 'texto', valor: '' };
  });
}

export default function CampaniaAsistente({ clienteId, plantillaInicial = '', negocio, onCerrar, onCreada }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/campanias/plantillas`);
  const [f, setF] = useState({ nombre: '', plantilla: '', variables: [], audiencia: { tipo: 'todos', dias: 30, numeros: '' }, cuando: 'ahora', fecha: enUnaHora() });
  const [paso, setPaso] = useState('plantilla');
  const [visitados, setVisitados] = useState(() => new Set(['plantilla']));
  const [tocado, setTocado] = useState(false);
  const [vistaClave, setVistaClave] = useState('');
  const [previa, setPrevia] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const plantillas = useMemo(() => data?.plantillas || [], [data]);
  const aptas = plantillas.filter(p => !p.noApta);
  const elegida = plantillas.find(p => clave(p) === f.plantilla) || null;
  const etiquetas = elegida ? Array.from({ length: elegida.variables || 0 }, (_, i) => etiquetaDe(elegida.cuerpo, i + 1, elegida.ejemplos?.[i])) : [];

  const pasos = [
    { clave: 'plantilla', titulo: 'Mensaje' },
    ...(elegida?.variables ? [{ clave: 'datos', titulo: 'Datos' }] : []),
    { clave: 'audiencia', titulo: 'A quién' },
    { clave: 'revisar', titulo: 'Revisar' },
  ];
  const idx = Math.max(0, pasos.findIndex(p => p.clave === paso));

  const editar = (cambio) => { setTocado(true); setF(x => ({ ...x, ...(typeof cambio === 'function' ? cambio(x) : cambio) })); };
  const cambiarVar = (i, cambios) => editar(x => ({ variables: x.variables.map((v, j) => (j === i ? { ...v, ...cambios } : v)) }));
  const cambiarAud = cambios => editar(x => ({ audiencia: { ...x.audiencia, ...cambios } }));

  const ir = (c) => {
    setVisitados(v => new Set([...v, ...pasos.slice(0, pasos.findIndex(p => p.clave === c) + 1).map(p => p.clave)]));
    setPaso(c);
  };

  const elegir = (p, seguir = true) => {
    const mismo = f.plantilla === clave(p);
    if (!mismo) {
      editar({
        plantilla: clave(p),
        variables: variablesIniciales(p),
        nombre: f.nombre && tocado ? f.nombre : `${humanizar(p.nombre)} · ${hoyCorto()}`,
      });
    }
    if (seguir) {
      setVisitados(new Set(['plantilla', p.variables ? 'datos' : 'audiencia']));
      setPaso(p.variables ? 'datos' : 'audiencia');
    }
  };

  // Desde «Mandar» en Plantillas: arranca con esa plantilla elegida.
  useEffect(() => {
    if (!plantillaInicial || f.plantilla || !data) return;
    const p = aptas.find(x => x.nombre === plantillaInicial);
    if (p) elegir(p);
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  // A cuántos les llega (con un respiro mientras se escribe).
  const claveAud = JSON.stringify(f.audiencia);
  useEffect(() => {
    let vivo = true;
    setPrevia(null);
    const t = setTimeout(() => {
      api(`/clientes/${clienteId}/campanias/previa`, { method: 'POST', body: { audiencia: f.audiencia } })
        .then(r => { if (vivo) setPrevia(r); })
        .catch(() => { if (vivo) setPrevia({ error: true }); });
    }, 400);
    return () => { vivo = false; clearTimeout(t); };
  }, [claveAud, clienteId]); // eslint-disable-line react-hooks/exhaustive-deps

  const diasMal = f.audiencia.tipo === 'recientes' && !(Number(f.audiencia.dias) >= 1 && Number(f.audiencia.dias) <= 365);
  const faltaDato = f.variables.findIndex(v => v.tipo === 'texto' && !v.valor.trim());
  const bloqueo = {
    plantilla: elegida ? null : 'Elegí el mensaje.',
    datos: faltaDato >= 0 ? `Escribí qué va en «${etiquetas[faltaDato] || `Dato ${faltaDato + 1}`}».` : null,
    audiencia: diasMal ? 'Los días van de 1 a 365.'
      : !previa ? 'Calculando a cuántos les llega…'
      : previa.error ? 'No pudimos calcular a cuántos les llega. Probá de nuevo.'
      : !previa.destinatarios ? (f.audiencia.tipo === 'numeros' ? 'Pegá al menos un número válido, con código de país.' : 'No hay contactos con este filtro.') : null,
    revisar: !f.nombre.trim() ? 'Ponele un nombre.' : f.cuando === 'programar' && !f.fecha ? 'Elegí cuándo sale.' : null,
  };
  const falta = bloqueo[paso];
  const siguiente = pasos[idx + 1];

  const cerrar = async () => {
    if (tocado && !(await confirmar({ titulo: '¿Salir sin mandarla?', mensaje: 'Se pierde la campaña que estás armando.', boton: 'Salir' }))) return;
    onCerrar();
  };

  const enviar = async () => {
    const n = previa?.destinatarios || 0;
    const ahora = f.cuando === 'ahora';
    const ok = await confirmar({
      titulo: ahora ? `¿Mandar la campaña a ${numero(n)} ${plural(n, 'contacto')}?` : '¿Programar la campaña?',
      mensaje: ahora
        ? `Empieza a salir en este momento${previa?.dias > 1 ? ` y termina en unos ${previa.dias} días por el límite diario de WhatsApp` : ''}. La podés pausar o cancelar desde su tarjeta.`
        : `Sale ${fechaLinda(f.fecha)} (hora Argentina). Hasta entonces la podés cancelar.`,
      boton: ahora ? 'Mandar' : 'Programar',
      peligro: false,
    });
    if (!ok) return;
    setEnviando(true);
    try {
      const r = await api(`/clientes/${clienteId}/campanias`, {
        method: 'POST',
        body: {
          nombre: f.nombre.trim(), plantilla: elegida.nombre, idioma: elegida.idioma, variables: f.variables,
          audiencia: f.audiencia, cuando: ahora ? 'ahora' : f.fecha,
        },
      });
      avisar(r);
      onCreada(r.id);
    } catch (err) { avisar(err); }
    setEnviando(false);
  };

  // Vista previa: en el primer paso, la plantilla bajo el mouse; después, la elegida
  // con los datos como le van a llegar.
  const vista = paso === 'plantilla' ? (plantillas.find(p => clave(p) === vistaClave) || elegida || aptas[0]) : elegida;
  const ejemplos = vista && vista === elegida
    ? f.variables.map((v, i) => (v.tipo === 'nombre' ? NOMBRE_EJEMPLO : v.valor.trim() || elegida.ejemplos?.[i] || ''))
    : vista?.ejemplos;

  return (
    <Modal open onClose={cerrar} className="modal-plantilla">
      <div className="pa">
        <header className="pa-head">
          <div className="pa-head-fila">
            <h2>Nueva campaña</h2>
            <button type="button" className="icon-btn" onClick={cerrar} aria-label="Cerrar"><Icon name="x" /></button>
          </div>
          <ol className="pa-pasos" aria-label="Pasos">
            {pasos.map((p, i) => {
              const hecho = i < idx;
              const puede = i !== idx && visitados.has(p.clave) && (i < idx || pasos.slice(0, i).every(q => !bloqueo[q.clave]));
              return (
                <li key={p.clave} className={`${i === idx ? 'is-actual' : ''} ${hecho ? 'is-hecho' : ''}`} aria-current={i === idx ? 'step' : undefined}>
                  <button type="button" disabled={!puede} onClick={() => ir(p.clave)}>
                    <span className="pa-pasos-n">{hecho ? <Icon name="check" /> : i + 1}</span>
                    <span className="pa-pasos-t">{p.titulo}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </header>

        <div className="pa-cuerpo">
          <div className="pa-paso" key={paso}>
            {error && !data ? (
              <div className="pa-motivo"><Icon name="alertTriangle" /><span>No pudimos leer tus plantillas. <button type="button" className="fa-link" onClick={reload}>Reintentar</button></span></div>
            ) : !data ? (
              <CargaRyu texto="Buscando tus plantillas…" />
            ) : !data.conectado ? (
              <SinWhatsApp onCerrar={onCerrar} />
            ) : (
              <>
                {paso === 'plantilla' && <PasoPlantilla plantillas={plantillas} aptas={aptas} elegida={elegida} aviso={data.error} onVer={p => setVistaClave(clave(p))} onElegir={elegir} onCerrar={onCerrar} />}
                {paso === 'datos' && elegida && <PasoDatos p={elegida} variables={f.variables} etiquetas={etiquetas} onCambiar={cambiarVar} />}
                {paso === 'audiencia' && <PasoAudiencia audiencia={f.audiencia} previa={previa} diasMal={diasMal} onCambiar={cambiarAud} />}
                {paso === 'revisar' && elegida && <PasoRevisar f={f} p={elegida} previa={previa} editar={editar} />}
              </>
            )}
          </div>
          <aside className="pa-vista" aria-label="Vista previa">
            <span className="pa-vista-titulo"><Icon name="eye" /> Así le llega a cada contacto</span>
            <Telefono negocio={negocio}>
              {vista && <Burbuja p={vista} ejemplos={ejemplos} etiquetas={vista === elegida ? etiquetas : undefined} />}
            </Telefono>
          </aside>
        </div>

        <footer className="pa-pie">
          <button type="button" className="btn btn-outline" onClick={idx === 0 ? cerrar : () => ir(pasos[idx - 1].clave)} disabled={enviando}>
            {idx === 0 ? 'Cancelar' : <><Icon name="arrowLeft" /> Atrás</>}
          </button>
          {falta && paso !== 'plantilla' && <span className="pa-pie-falta">{falta}</span>}
          {paso === 'revisar' ? (
            <button type="button" className="btn btn-primary" onClick={enviar} disabled={enviando || Boolean(falta)}>
              {enviando ? <><span className="spinner spinner-sm" /> Guardando…</>
                : f.cuando === 'ahora' ? <><Icon name="send" /> Mandar a {numero(previa?.destinatarios || 0)}</> : <><Icon name="calendar" /> Programar</>}
            </button>
          ) : elegida && siguiente && (
            <button type="button" className="btn btn-primary" onClick={() => ir(siguiente.clave)} disabled={Boolean(falta)}>
              Siguiente: {siguiente.titulo.toLowerCase()} <Icon name="arrowRight" />
            </button>
          )}
        </footer>
      </div>
    </Modal>
  );
}

function SinWhatsApp({ onCerrar }) {
  return (
    <div className="pa-vacio">
      <span className="pl-modelo-icono"><Icon name="message" /></span>
      <h3 className="pa-titulo">Primero conectá tu WhatsApp</h3>
      <p className="pa-bajada">Las campañas salen de tu número. <Link to="/integraciones#whatsapp" onClick={onCerrar}>Conectalo en un click</Link>.</p>
    </div>
  );
}

// ── Paso 1: qué mensaje ─────────────────────────────────────────────────────

function PasoPlantilla({ plantillas, aptas, elegida, aviso, onVer, onElegir, onCerrar }) {
  const noAptas = plantillas.filter(p => p.noApta);
  return (
    <>
      <h3 className="pa-titulo">¿Qué mensaje mandás?</h3>
      <p className="pa-bajada">Elegí una de tus plantillas aprobadas. En el celular ves cómo le llega a cada contacto.</p>
      {aviso && <div className="pa-motivo"><Icon name="alertTriangle" /><span>{aviso}</span></div>}
      {aptas.length === 0 ? (
        <div className="pa-vacio">
          <span className="pl-modelo-icono"><Icon name="fileText" /></span>
          <h3 className="pa-titulo">No tenés plantillas para mandar</h3>
          <p className="pa-bajada">Las campañas salen con una plantilla que Meta ya aprobó. Creá una (sale en minutos) y volvé.</p>
          <Link to="/plantillas" className="btn btn-primary" onClick={onCerrar}><Icon name="plus" /> Crear una plantilla</Link>
        </div>
      ) : (
        <div className="pa-modelos ca-plantillas">
          {aptas.map(p => {
            const g = grupoDe(p.categoria);
            return (
              <button key={clave(p)} type="button" className={`pa-modelo ${elegida && clave(elegida) === clave(p) ? 'is-elegido' : ''}`}
                      onMouseEnter={() => onVer(p)} onFocus={() => onVer(p)} onClick={() => onElegir(p)}>
                <span className="pa-modelo-icono"><Icon name={g?.icono || 'message'} /></span>
                <strong>{humanizar(p.nombre)}</strong>
                <span className="ca-plantilla-texto">{String(p.cuerpo || '').replace(/\{\{\s*(\d+)\s*\}\}/g, (m, n) => p.ejemplos?.[n - 1] || '…')}</span>
                <small className="ca-plantilla-tipo">{g?.titulo || 'Plantilla'}{p.idioma && !/^es/.test(p.idioma) ? ` · ${p.idioma}` : ''}</small>
              </button>
            );
          })}
        </div>
      )}
      {noAptas.length > 0 && (
        <details className="ca-no-aptas">
          <summary>{noAptas.length} {plural(noAptas.length, 'plantilla no sirve', 'plantillas no sirven')} para campañas</summary>
          <ul>{noAptas.map(p => <li key={clave(p)}><strong>{humanizar(p.nombre)}</strong> {p.noApta.toLowerCase()}.</li>)}</ul>
        </details>
      )}
    </>
  );
}

// ── Paso 2: los datos de cada {{n}} ─────────────────────────────────────────

const muestra = (v, ejemplo) => (!v ? ejemplo : v.tipo === 'nombre' ? NOMBRE_EJEMPLO : v.valor.trim() || ejemplo);

function PasoDatos({ p, variables, etiquetas, onCambiar }) {
  return (
    <>
      <h3 className="pa-titulo">Completá los datos</h3>
      <p className="pa-bajada">Lo que cambia en cada mensaje. Puede ir el nombre de cada contacto o un texto igual para todos.</p>
      <div className="pa-ejemplos">
        {variables.map((v, i) => {
          const n = i + 1;
          // Los otros datos, ya con lo que van a decir, para que el contexto se lea de corrido.
          const cuerpo = String(p.cuerpo || '').replace(/\{\{\s*(\d+)\s*\}\}/g, (m, k) => (Number(k) === n ? `{{${n}}}` : muestra(variables[k - 1], p.ejemplos?.[k - 1]) || m));
          const c = contexto(cuerpo, n);
          const nombre = etiquetas[i] || `Dato ${n}`;
          return (
            <div key={n} className="pa-ejemplo">
              <span className="pa-ejemplo-head"><code>{`{{${n}}}`}</code><strong>{nombre}</strong></span>
              {c && <span className="pa-ejemplo-contexto">{c.antes}<mark>{v.tipo === 'nombre' ? NOMBRE_EJEMPLO : v.valor || nombre}</mark>{c.despues}</span>}
              <div className="fa-vista-cambiar ca-dato-tipo" role="radiogroup" aria-label={`Qué va en ${nombre}`}>
                <button type="button" role="radio" aria-checked={v.tipo === 'nombre'} className={v.tipo === 'nombre' ? 'is-activo' : ''}
                        onClick={() => onCambiar(i, { tipo: 'nombre', valor: 'cliente' })}><Icon name="user" /> El nombre de cada uno</button>
                <button type="button" role="radio" aria-checked={v.tipo === 'texto'} className={v.tipo === 'texto' ? 'is-activo' : ''}
                        onClick={() => onCambiar(i, { tipo: 'texto', valor: '' })}><Icon name="edit" /> Un texto fijo</button>
              </div>
              {v.tipo === 'nombre' ? (
                <label className="ca-dato-campo">
                  <small>Si no sabemos su nombre, va:</small>
                  <input type="text" value={v.valor} maxLength={60} onChange={e => onCambiar(i, { valor: e.target.value })} aria-label={`Respaldo de ${nombre}`} />
                </label>
              ) : (
                <input type="text" value={v.valor} maxLength={200} autoFocus aria-label={nombre}
                       placeholder={p.ejemplos?.[i] ? `Ej: ${p.ejemplos[i]}` : 'Escribilo igual para todos'}
                       onChange={e => onCambiar(i, { valor: e.target.value })} />
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

// ── Paso 3: a quién ─────────────────────────────────────────────────────────

function PasoAudiencia({ audiencia, previa, diasMal, onCambiar }) {
  return (
    <>
      <h3 className="pa-titulo">¿A quién le llega?</h3>
      <p className="pa-bajada">Nunca le llega a quien pidió la baja. Cuando te responden, el bot atiende como siempre.</p>
      <fieldset className="pa-categorias ca-audiencias">
        <legend className="sr-only">Audiencia</legend>
        {AUDIENCIAS.map(a => (
          <label key={a.tipo} className={`pa-cat ${audiencia.tipo === a.tipo ? 'is-elegida' : ''}`}>
            <input type="radio" name="audiencia" value={a.tipo} checked={audiencia.tipo === a.tipo} onChange={() => onCambiar({ tipo: a.tipo })} />
            <Icon name={a.icono} />
            <span><strong>{a.titulo}</strong><small>{a.texto}</small></span>
          </label>
        ))}
      </fieldset>

      {audiencia.tipo === 'recientes' && (
        <label className="ca-dias">
          <span>Los que te escribieron en los últimos</span>
          <input type="number" min={1} max={365} value={audiencia.dias} onChange={e => onCambiar({ dias: e.target.value })} aria-invalid={diasMal || undefined} aria-label="Días" />
          <span>días</span>
        </label>
      )}
      {audiencia.tipo === 'numeros' && (
        <label className="ca-numeros">
          <span className="pa-extra-head"><strong>Números</strong><small>Uno por línea, con código de país.</small></span>
          <textarea rows={5} value={audiencia.numeros} onChange={e => onCambiar({ numeros: e.target.value })} aria-label="Números"
                    placeholder={'5491122334455\n5493511234567'} />
        </label>
      )}

      <div className="ca-alcance" aria-live="polite">
        {!previa || diasMal ? (
          <CargaRyu chico texto="Contando…" />
        ) : previa.error ? (
          <span className="ca-alcance-detalle">No pudimos contarlos. Probá de nuevo en un rato.</span>
        ) : (
          <>
            <span className="ca-alcance-n">{numero(previa.destinatarios)}</span>
            <span className="ca-alcance-texto">
              <strong>{plural(previa.destinatarios, 'contacto recibe', 'contactos reciben')} el mensaje</strong>
              <span className="ca-alcance-detalle">
                {[
                  previa.bajas > 0 && `${numero(previa.bajas)} ${plural(previa.bajas, 'pidió', 'pidieron')} la baja y no se ${plural(previa.bajas, 'le', 'les')} manda`,
                  previa.invalidos > 0 && `${numero(previa.invalidos)} ${plural(previa.invalidos, 'número inválido', 'números inválidos')}`,
                  previa.dias > 1 && `Por el límite diario de WhatsApp (${numero(previa.limiteDiario)} por día) tarda unos ${previa.dias} días`,
                ].filter(Boolean).join(' · ') || 'Sale entero en el mismo día.'}
              </span>
            </span>
          </>
        )}
      </div>
    </>
  );
}

// ── Paso 4: nombre, cuándo y mandar ─────────────────────────────────────────

function PasoRevisar({ f, p, previa, editar }) {
  const g = grupoDe(p.categoria);
  const n = previa?.destinatarios || 0;
  const costo = g?.precio ? n * g.precio : null;
  const conBaja = (p.botones || []).some(b => /dejar de recibir|baja/i.test(b.texto || ''));
  return (
    <>
      <h3 className="pa-titulo">Revisá y mandala</h3>
      <p className="pa-bajada">Cuando sale, la seguís desde su tarjeta: entregados, leídos y quién respondió.</p>

      <label className="pa-nombre">
        <span className="pa-extra-head"><strong>Nombre</strong><small>Solo lo ves vos, para encontrarla.</small></span>
        <span className="pa-nombre-campo"><input type="text" value={f.nombre} maxLength={100} onChange={e => editar({ nombre: e.target.value })} /></span>
      </label>

      <fieldset className="pa-categorias">
        <legend>¿Cuándo sale?</legend>
        <label className={`pa-cat ${f.cuando === 'ahora' ? 'is-elegida' : ''}`}>
          <input type="radio" name="cuando" checked={f.cuando === 'ahora'} onChange={() => editar({ cuando: 'ahora' })} />
          <Icon name="send" />
          <span><strong>Ahora</strong><small>Empieza a salir apenas la confirmás.</small></span>
        </label>
        <label className={`pa-cat ${f.cuando === 'programar' ? 'is-elegida' : ''}`}>
          <input type="radio" name="cuando" checked={f.cuando === 'programar'} onChange={() => editar({ cuando: 'programar' })} />
          <Icon name="calendar" />
          <span><strong>Programarla</strong><small>Elegís el día y la hora.</small></span>
        </label>
      </fieldset>
      {f.cuando === 'programar' && (
        <label className="ca-fecha">
          <span>Sale el</span>
          <input type="datetime-local" value={f.fecha} onChange={e => editar({ fecha: e.target.value })} aria-label="Día y hora (Argentina)" />
          <small>Hora Argentina.</small>
        </label>
      )}

      <ul className="pa-resumen">
        <li><Icon name="fileText" />Mensaje: «{humanizar(p.nombre)}» ({g?.titulo?.toLowerCase() || 'plantilla'})</li>
        <li><Icon name="users" />{numero(n)} {plural(n, 'contacto', 'contactos')}{previa?.dias > 1 ? `, en unos ${previa.dias} días` : ''}</li>
        {costo != null && <li><Icon name="wallet" />Cerca de US$ {costo.toLocaleString('es-AR', { maximumFractionDigits: costo < 10 ? 2 : 0 })} en total, lo cobra Meta</li>}
      </ul>
      {p.categoria === 'MARKETING' && !conBaja && (
        <p className="pa-nota">Tip: la próxima, sumale a la plantilla un botón «Dejar de recibir». Quien lo toca queda de baja solo y baja los reportes de spam.</p>
      )}
    </>
  );
}
