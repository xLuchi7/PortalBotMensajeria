import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import Desplegable from './Desplegable.jsx';
import Modal from './Modal.jsx';
import { useAvisar } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { Burbuja, Telefono } from './PlantillaVista.jsx';
import { api } from '../lib/api.js';
import {
  BLANCO, LIMITES, MODELOS, TIPOS, copia, cuantasPreguntas, nombreLibre, nuevaPregunta,
  paraGuardar, problemasMensaje, problemasPreguntas,
} from '../lib/formularios.js';

// Asistente para armar un formulario de WhatsApp, con el mismo esqueleto que el de
// plantillas (PlantillaAsistente): un paso por pantalla y el celular al costado.
// Modelo → Preguntas → Cómo le llega → Revisar (probar, guardar o publicar).
// inicial: null (arranca eligiendo modelo) o { flowId?, datos } (editar un borrador
// o duplicar, arranca en las preguntas). existentes: [{ flowId, nombre }] de la cuenta.

const PASOS = [
  { clave: 'modelo', titulo: 'Modelo' },
  { clave: 'preguntas', titulo: 'Preguntas' },
  { clave: 'mensaje', titulo: 'Cómo le llega' },
  { clave: 'revisar', titulo: 'Revisar' },
];

// El celular arranca en la pantalla que se está editando (se puede cambiar a mano).
const PANTALLA = { modelo: 'hoja', preguntas: 'hoja', mensaje: 'chat', revisar: 'chat' };

export default function FormularioAsistente({ clienteId, inicial = null, existentes, negocio, onCerrar, onGuardado }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const [f, setF] = useState(inicial?.datos || null);
  const [modelo, setModelo] = useState(null);
  const [flowId, setFlowId] = useState(inicial?.flowId || null);
  const [paso, setPaso] = useState(inicial ? 'preguntas' : 'modelo');
  const [visitados, setVisitados] = useState(() => new Set(inicial ? PASOS.map(p => p.clave) : ['modelo']));
  const [sinGuardar, setSinGuardar] = useState(false); // hay cambios desde que se abrió o se guardó
  const [vistaModelo, setVistaModelo] = useState(MODELOS[0]);
  const [pantalla, setPantalla] = useState(null); // null = la del paso
  const [activa, setActiva] = useState(null); // pregunta en edición (se resalta en el celular)
  const [enviando, setEnviando] = useState(null); // 'borrador' | 'probar' | 'publicar'
  const [errorEnvio, setErrorEnvio] = useState(null);
  const [erroresMeta, setErroresMeta] = useState(inicial?.errores || []);
  const [publicado, setPublicado] = useState(false);

  // Nombres de los otros formularios (este, una vez guardado, no cuenta).
  const usados = useMemo(() => new Set(existentes.filter(x => x.flowId !== flowId).map(x => String(x.nombre).toLowerCase())), [existentes, flowId]);
  const idx = PASOS.findIndex(p => p.clave === paso);
  const nombreUsado = Boolean(f && usados.has(f.nombre.trim().toLowerCase()));
  const bloqueo = {
    modelo: f ? null : 'Elegí un modelo para empezar.',
    preguntas: f ? problemasPreguntas(f)[0]?.texto || null : null,
    mensaje: f ? problemasMensaje(f) : null,
    revisar: !f ? null : !f.nombre.trim() ? 'Ponele un nombre.' : nombreUsado ? 'Ya tenés un formulario con ese nombre.' : null,
  };
  const bloqueado = PASOS.find(p => bloqueo[p.clave]);

  const editar = cambio => {
    setF(x => (typeof cambio === 'function' ? cambio(x) : { ...x, ...cambio }));
    setSinGuardar(true);
    setErrorEnvio(null);
  };

  const ir = (clave) => {
    setVisitados(v => new Set(v).add(clave));
    setPaso(clave);
    setPantalla(null);
    setActiva(null);
    setErrorEnvio(null);
  };

  const elegir = async (m) => {
    const mismo = modelo === m.clave;
    if (f && !mismo && sinGuardar && !(await confirmar({
      titulo: '¿Empezar con otro modelo?', mensaje: 'Se pierde lo que cambiaste en este formulario.', boton: 'Cambiar de modelo', peligro: false,
    }))) return;
    if (!mismo) {
      setF({ ...copia(m.datos), nombre: nombreLibre(m.datos.nombre, usados) });
      setModelo(m.clave);
      setSinGuardar(false);
    }
    setVisitados(v => new Set(v).add('preguntas'));
    ir('preguntas');
  };

  const cerrar = async () => {
    if (!publicado && sinGuardar && !(await confirmar({ titulo: '¿Salir sin guardar?', mensaje: 'Se pierde lo que armaste en este formulario.', boton: 'Salir sin guardar' }))) return;
    onCerrar();
  };

  // borrador: guarda y cierra · probar: guarda (si hace falta) y abre la vista de Meta
  // · publicar: guarda y publica. Si Meta marca errores, quedan acá a la vista.
  const guardar = async (modo) => {
    if (modo === 'publicar' && !(await confirmar({
      titulo: '¿Publicar el formulario?',
      mensaje: `«${f.nombre.trim()}» queda listo para mandar. Publicado ya no se puede cambiar: si después querés cambiarlo, lo duplicás.`,
      boton: 'Publicar', peligro: false,
    }))) return;
    // La ventana se abre antes de pedir el link: si se abre después, el navegador la bloquea.
    const ventana = modo === 'probar' ? window.open('', '_blank') : null;
    setEnviando(modo);
    setErrorEnvio(null);
    try {
      let id = flowId;
      let r = null;
      if (modo !== 'probar' || sinGuardar || !id) {
        r = await api(id ? `/clientes/${clienteId}/whatsapp/formularios/${id}` : `/clientes/${clienteId}/whatsapp/formularios`, {
          method: id ? 'PUT' : 'POST',
          body: paraGuardar(f, modo === 'publicar'),
        });
        id = r.flowId || id;
        setFlowId(id);
        setSinGuardar(false);
        setErroresMeta(r.errores || []);
        onGuardado?.();
      }
      if (r?.errores?.length) {
        ventana?.close();
        avisar(r);
      } else if (modo === 'probar') {
        const { url } = await api(`/clientes/${clienteId}/whatsapp/formularios/${id}/vista-previa`);
        if (ventana) ventana.location.href = url; else window.open(url, '_blank', 'noopener');
      } else if (modo === 'publicar') {
        setPublicado(true);
      } else {
        avisar(r);
        onCerrar();
        return;
      }
    } catch (err) {
      ventana?.close();
      setErrorEnvio(err.message);
      avisar(err);
    }
    setEnviando(null);
  };

  const verPantalla = pantalla || PANTALLA[paso];
  const vista = paso === 'modelo' ? vistaModelo.datos : f;
  const siguiente = PASOS[idx + 1];
  const falta = bloqueo[paso];
  const titulo = flowId && !inicial?.duplicado ? 'Editar formulario' : 'Nuevo formulario';

  return (
    <Modal open onClose={cerrar} className="modal-plantilla">
      <div className="pa">
        <header className="pa-head">
          <div className="pa-head-fila">
            <h2 className="pa-head-titulo">{publicado ? 'Formulario publicado' : titulo}</h2>
            <button type="button" className="icon-btn" onClick={cerrar} aria-label="Cerrar"><Icon name="x" /></button>
          </div>
          {!publicado && (
            <ol className="pa-pasos" aria-label="Pasos">
              {PASOS.map((p, i) => {
                const hecho = i < idx;
                const puede = i !== idx && visitados.has(p.clave) && (i < idx || PASOS.slice(0, i).every(q => !bloqueo[q.clave]));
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
          )}
        </header>

        {publicado ? (
          <Listo nombre={f.nombre.trim()} paraPlantilla={{ flowId, nombre: f.nombre.trim(), mensaje: f.mensaje, boton: f.botonAbrir }} onCerrar={onCerrar} />
        ) : (
          <div className="pa-cuerpo">
            <div className="pa-paso" key={paso}>
              {paso === 'modelo' && <PasoModelo actual={modelo} onVer={setVistaModelo} onElegir={elegir} />}
              {paso === 'preguntas' && f && <PasoPreguntas f={f} editar={editar} activa={activa} onActivar={setActiva} />}
              {paso === 'mensaje' && f && <PasoMensaje f={f} editar={editar} />}
              {paso === 'revisar' && f && (
                <PasoRevisar f={f} editar={editar} usados={usados} nombreUsado={nombreUsado} guardado={Boolean(flowId) && !sinGuardar}
                             enviando={enviando} bloqueado={bloqueado} onProbar={() => guardar('probar')} erroresMeta={erroresMeta} error={errorEnvio}
                             onCorregir={() => ir('preguntas')} />
              )}
            </div>
            <aside className="pa-vista" aria-label="Vista previa">
              <div className="fa-vista-cambiar" role="group" aria-label="Qué ver en el celular">
                <button type="button" className={verPantalla === 'chat' ? 'is-activo' : ''} aria-pressed={verPantalla === 'chat'} onClick={() => setPantalla('chat')}>
                  <Icon name="messages" /> En el chat
                </button>
                <button type="button" className={verPantalla === 'hoja' ? 'is-activo' : ''} aria-pressed={verPantalla === 'hoja'} onClick={() => setPantalla('hoja')}>
                  <Icon name="list" /> Formulario abierto
                </button>
              </div>
              {vista && (
                <Telefono negocio={negocio} encima={verPantalla === 'hoja' ? <HojaFormulario f={vista} negocio={negocio} activa={activa} /> : null}>
                  <Burbuja p={{ cuerpo: vista.mensaje, botones: [{ tipo: 'FLOW', texto: vista.botonAbrir || 'Completar' }] }} vacio="El mensaje va a aparecer acá" />
                </Telefono>
              )}
              {paso === 'modelo' && <p className="fa-vista-nota">Ejemplo: {vistaModelo.titulo}</p>}
            </aside>
          </div>
        )}

        {!publicado && (
          <footer className={`pa-pie ${paso === 'revisar' ? 'fa-pie-revisar' : ''}`}>
            <button type="button" className="btn btn-outline" onClick={idx === 0 ? cerrar : () => ir(PASOS[idx - 1].clave)} disabled={Boolean(enviando)}
                    aria-label={idx === 0 ? undefined : 'Atrás'}>
              {idx === 0 ? 'Cancelar' : <><Icon name="arrowLeft" /> <span className="fa-largo">Atrás</span></>}
            </button>
            {falta && paso !== 'modelo' && <span className="pa-pie-falta" role="status">{falta}</span>}
            {paso === 'revisar' ? (
              <>
                <button type="button" className={`btn btn-outline ${falta ? '' : 'pa-pie-empuja'}`} onClick={() => guardar('borrador')} disabled={Boolean(enviando || bloqueado)}>
                  {enviando === 'borrador' ? <><span className="spinner spinner-sm" /> Guardando…</> : <><Icon name="save" /> <span className="fa-largo">Guardar borrador</span><span className="fa-corto">Guardar</span></>}
                </button>
                <button type="button" className="btn btn-primary" onClick={() => guardar('publicar')} disabled={Boolean(enviando || bloqueado)}>
                  {enviando === 'publicar' ? <><span className="spinner spinner-sm" /> Publicando…</> : <><Icon name="send" /> Publicar</>}
                </button>
              </>
            ) : (paso !== 'modelo' || f) && (
              <button type="button" className="btn btn-primary" onClick={() => ir(siguiente.clave)} disabled={Boolean(falta)}>
                Siguiente: {siguiente.titulo.toLowerCase()} <Icon name="arrowRight" />
              </button>
            )}
          </footer>
        )}
      </div>
    </Modal>
  );
}

// ── Paso 1: modelo ──────────────────────────────────────────────────────────

function PasoModelo({ actual, onVer, onElegir }) {
  return (
    <>
      <h3 className="pa-titulo">¿Qué querés que te completen?</h3>
      <p className="pa-bajada">Elegí un modelo y en el paso siguiente lo adaptás a tu negocio.</p>
      <div className="pa-modelos">
        {[...MODELOS, BLANCO].map(m => (
          <button key={m.clave} type="button" className={`pa-modelo ${m.clave === 'blanco' ? 'is-blanco' : ''} ${actual === m.clave ? 'is-elegido' : ''}`}
                  onMouseEnter={() => onVer(m)} onFocus={() => onVer(m)} onClick={() => onElegir(m)}>
            <span className="pa-modelo-icono"><Icon name={m.icono} /></span>
            <strong>{m.titulo}</strong>
            <span>{m.texto}</span>
          </button>
        ))}
      </div>
    </>
  );
}

// En pantallas angostas el celular queda abajo de todo: un atajo para ir a verlo.
function VerVista() {
  return (
    <button type="button" className="fa-ver-vista" onClick={e => e.currentTarget.closest('.pa-cuerpo')?.querySelector('.pa-vista')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
      <Icon name="eye" /> Ver cómo le queda
    </button>
  );
}

// ── Paso 2: las preguntas ───────────────────────────────────────────────────

function Cuenta({ valor, max }) {
  const n = String(valor || '').length;
  return <small className={`fa-cuenta ${n > max ? 'is-mal' : n >= max - 2 ? 'is-cerca' : ''}`}>{n}/{max}</small>;
}

function PasoPreguntas({ f, editar, activa, onActivar }) {
  const [conIntro, setConIntro] = useState(Boolean(f.intro));
  const [enfocar, setEnfocar] = useState(null); // selector de lo que recién se agregó
  const lista = useRef(null);
  const problemas = problemasPreguntas(f);

  useEffect(() => {
    if (!enfocar) return;
    lista.current?.querySelector(enfocar)?.focus();
    setEnfocar(null);
  }, [enfocar]);

  const cambiarPregunta = (i, cambio) => editar(x => ({ ...x, campos: x.campos.map((k, j) => (j === i ? { ...k, ...cambio } : k)) }));
  const mover = (i, d) => {
    editar(x => {
      const campos = [...x.campos];
      [campos[i], campos[i + d]] = [campos[i + d], campos[i]];
      return { ...x, campos };
    });
    onActivar(i + d);
    setEnfocar(`[data-pregunta="${i + d}"] .fa-mover-${d < 0 ? 'subir' : 'bajar'}`);
  };
  const quitar = i => { editar(x => ({ ...x, campos: x.campos.filter((_, j) => j !== i) })); onActivar(null); };
  const agregar = () => {
    editar(x => ({ ...x, campos: [...x.campos, nuevaPregunta()] }));
    onActivar(f.campos.length);
    setEnfocar(`[data-pregunta="${f.campos.length}"] .fa-pregunta-nombre input`);
  };
  const cambiarTipo = (i, tipo) => {
    const k = f.campos[i];
    cambiarPregunta(i, { tipo, ...(TIPOS[tipo].opciones && !(k.opciones || []).some(o => o.trim()) ? { opciones: ['Opción 1', 'Opción 2'] } : {}) });
  };

  return (
    <>
      <h3 className="pa-titulo">Armá las preguntas</h3>
      <p className="pa-bajada">Lo que tu cliente completa sin salir de WhatsApp.</p>
      <VerVista />

      <div className="fa-arriba">
        <label className="fa-campo">
          <span className="pa-extra-head"><strong>Título</strong><Cuenta valor={f.titulo} max={LIMITES.titulo} /></span>
          <input type="text" value={f.titulo} maxLength={LIMITES.titulo} placeholder="Ej: Contanos qué pasó" onChange={e => editar({ titulo: e.target.value })} />
        </label>
        {conIntro ? (
          <div className="pa-extra">
            <label className="fa-campo">
              <span className="pa-extra-head"><strong>Introducción</strong><Cuenta valor={f.intro} max={LIMITES.intro} /></span>
              <textarea rows={2} value={f.intro} maxLength={LIMITES.intro} autoFocus={!f.intro} placeholder="Ej: Con estos datos lo revisamos y te respondemos por acá."
                        onChange={e => editar({ intro: e.target.value })} />
            </label>
            <button type="button" className="icon-btn danger" aria-label="Quitar la introducción" title="Quitar la introducción"
                    onClick={() => { editar({ intro: '' }); setConIntro(false); }}><Icon name="trash" /></button>
          </div>
        ) : (
          <button type="button" className="pa-extra-agregar" onClick={() => setConIntro(true)}>
            <Icon name="plus" /><span><strong>Agregar una introducción</strong><small>Un texto corto arriba de las preguntas.</small></span>
          </button>
        )}
      </div>

      <ol className="fa-preguntas" ref={lista}>
        {f.campos.map((k, i) => (
          <Pregunta key={i} k={k} i={i} total={f.campos.length} activa={activa === i}
                    problema={problemas.find(p => p.i === i)?.texto}
                    onActivar={() => onActivar(i)} onCambiar={c => cambiarPregunta(i, c)} onTipo={t => cambiarTipo(i, t)}
                    onMover={d => mover(i, d)} onQuitar={() => quitar(i)} />
        ))}
      </ol>
      {f.campos.length < LIMITES.campos ? (
        <button type="button" className="pa-extra-agregar fa-agregar" onClick={agregar}>
          <Icon name="plus" /><span><strong>Agregar pregunta</strong><small>{f.campos.length} de {LIMITES.campos}</small></span>
        </button>
      ) : <p className="pa-nota">Llegaste al máximo: {LIMITES.campos} preguntas.</p>}

      <label className="fa-campo fa-final">
        <span className="pa-extra-head"><strong>Botón para enviar</strong><Cuenta valor={f.botonEnviar} max={LIMITES.botonEnviar} /></span>
        <input type="text" value={f.botonEnviar} maxLength={LIMITES.botonEnviar} placeholder="Enviar" onChange={e => editar({ botonEnviar: e.target.value })} />
      </label>
    </>
  );
}

function Pregunta({ k, i, total, activa, problema, onActivar, onCambiar, onTipo, onMover, onQuitar }) {
  const t = TIPOS[k.tipo];
  const nombre = k.etiqueta.trim() || `pregunta ${i + 1}`;
  // "Escribí la pregunta" ya lo dice el pie; acá solo lo que no se ve a simple vista.
  const mostrar = problema && !/^Escribí la pregunta/.test(problema);
  return (
    <li className={`fa-pregunta ${activa ? 'is-activa' : ''} ${mostrar ? 'is-mal' : ''}`} data-pregunta={i} onFocus={onActivar} onClick={onActivar}>
      <div className="fa-pregunta-fila">
        <span className="fa-pregunta-n" aria-hidden="true">{i + 1}</span>
        <label className="fa-pregunta-nombre">
          <input type="text" value={k.etiqueta} maxLength={t.max} placeholder="Escribí la pregunta" aria-label={`Pregunta ${i + 1}`}
                 aria-invalid={mostrar || undefined} onChange={e => onCambiar({ etiqueta: e.target.value })} />
          <Cuenta valor={k.etiqueta} max={t.max} />
        </label>
      </div>
      <div className="fa-pregunta-ajustes">
        <div className="fa-tipo">
          <span aria-hidden="true">Tipo</span>
          <Desplegable campo valor={k.tipo} onCambiar={onTipo} etiqueta={`Tipo de la ${nombre}`}
                       opciones={Object.entries(TIPOS).map(([v, x]) => ({ valor: v, texto: x.label, icono: x.icono }))} />
        </div>
        <label className="fa-obligatoria meta-check">
          <input type="checkbox" checked={k.requerido} onChange={e => onCambiar({ requerido: e.target.checked })} />
          <span>Obligatoria</span>
        </label>
        <span className="fa-pregunta-acciones">
          <button type="button" className="icon-btn fa-mover-subir" disabled={i === 0} onClick={() => onMover(-1)}
                  aria-label={`Subir «${nombre}»`} title="Subir"><Icon name="arrowUp" /></button>
          <button type="button" className="icon-btn fa-mover-bajar" disabled={i === total - 1} onClick={() => onMover(1)}
                  aria-label={`Bajar «${nombre}»`} title="Bajar"><Icon name="arrowUp" /></button>
          <button type="button" className="icon-btn danger" disabled={total === 1} onClick={onQuitar}
                  aria-label={`Quitar «${nombre}»`} title="Quitar pregunta"><Icon name="trash" /></button>
        </span>
      </div>
      {t.opciones && <Opciones k={k} i={i} onCambiar={onCambiar} />}
      {mostrar && <p className="fa-pregunta-mal"><Icon name="alertTriangle" /><span>{problema}</span></p>}
    </li>
  );
}

function Opciones({ k, i, onCambiar }) {
  const ops = k.opciones?.length ? k.opciones : [''];
  const max = TIPOS[k.tipo].opciones;
  const ref = useRef(null);
  const [enfocar, setEnfocar] = useState(null);
  useEffect(() => {
    if (enfocar == null) return;
    ref.current?.querySelectorAll('input')[enfocar]?.focus();
    setEnfocar(null);
  }, [enfocar]);

  const cambiar = (j, v) => onCambiar({ opciones: ops.map((o, x) => (x === j ? v : o)) });
  const sumar = (despues) => {
    if (ops.length >= max) return;
    onCambiar({ opciones: [...ops.slice(0, despues + 1), '', ...ops.slice(despues + 1)] });
    setEnfocar(despues + 1);
  };
  const quitar = (j) => { onCambiar({ opciones: ops.filter((_, x) => x !== j) }); setEnfocar(Math.max(0, j - 1)); };
  const marca = k.tipo === 'varias' ? 'is-cuadrado' : k.tipo === 'lista' ? 'is-lista' : '';

  return (
    <div className="fa-opciones" ref={ref}>
      <ul>
        {ops.map((o, j) => (
          <li key={j}>
            <i className={`fa-opcion-marca ${marca}`} aria-hidden="true" />
            <input type="text" value={o} maxLength={LIMITES.opcion} placeholder={`Opción ${j + 1}`} aria-label={`Opción ${j + 1} de la pregunta ${i + 1}`}
                   onChange={e => cambiar(j, e.target.value)}
                   onKeyDown={e => {
                     if (e.key === 'Enter') { e.preventDefault(); sumar(j); }
                     if (e.key === 'Backspace' && !o && ops.length > 1) { e.preventDefault(); quitar(j); }
                   }} />
            <button type="button" className="icon-btn" disabled={ops.length <= 1} onClick={() => quitar(j)}
                    aria-label={`Quitar «${o || `opción ${j + 1}`}»`} title="Quitar opción"><Icon name="x" /></button>
          </li>
        ))}
      </ul>
      {ops.length < max && (
        <button type="button" className="fa-opcion-agregar" onClick={() => sumar(ops.length - 1)}>
          <Icon name="plus" /> Agregar opción <small>o Enter</small>
        </button>
      )}
    </div>
  );
}

// ── Paso 3: cómo le llega ───────────────────────────────────────────────────

function PasoMensaje({ f, editar }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [f.mensaje]);
  return (
    <>
      <h3 className="pa-titulo">Cómo le llega</h3>
      <p className="pa-bajada">En el chat le llega este mensaje con un botón. Al tocarlo se abre el formulario.</p>
      <VerVista />
      <label className="fa-campo">
        <span className="pa-extra-head"><strong>Mensaje</strong><Cuenta valor={f.mensaje} max={LIMITES.mensaje} /></span>
        <textarea ref={ref} className="fa-mensaje" rows={3} value={f.mensaje} maxLength={LIMITES.mensaje} autoFocus
                  placeholder="Ej: Completá este formulario y lo resolvemos 👇" onChange={e => editar({ mensaje: e.target.value })} />
      </label>
      <label className="fa-campo">
        <span className="pa-extra-head"><strong>Botón que lo abre</strong><Cuenta valor={f.botonAbrir} max={LIMITES.botonAbrir} /></span>
        <input type="text" value={f.botonAbrir} maxLength={LIMITES.botonAbrir} placeholder="Completar" onChange={e => editar({ botonAbrir: e.target.value })} />
      </label>
      <p className="pa-nota">Lo mandás desde un chat (botón <strong>Formulario</strong>) o como botón de una plantilla.</p>
    </>
  );
}

// ── Paso 4: revisar ─────────────────────────────────────────────────────────

function PasoRevisar({ f, editar, usados, nombreUsado, guardado, enviando, bloqueado, onProbar, erroresMeta, error, onCorregir }) {
  const obligatorias = f.campos.filter(k => k.requerido).length;
  return (
    <>
      <h3 className="pa-titulo">Revisá y guardalo</h3>
      <p className="pa-bajada">Probalo como lo va a ver tu cliente antes de publicarlo. Publicado ya no se puede cambiar (sí duplicarlo).</p>

      <label className="fa-campo">
        <span className="pa-extra-head"><strong>Nombre</strong><small>Solo lo ves vos, para encontrarlo.</small></span>
        <span className="pa-nombre-campo">
          <input type="text" value={f.nombre} maxLength={LIMITES.nombre} autoComplete="off" aria-invalid={nombreUsado || undefined}
                 onChange={e => editar({ nombre: e.target.value })} />
          {f.nombre.trim() && (
            nombreUsado
              ? <span className="pa-nombre-estado is-mal"><Icon name="x" /> Ya existe</span>
              : <span className="pa-nombre-estado is-ok"><Icon name="check" /> Disponible</span>
          )}
        </span>
        {nombreUsado && (
          <button type="button" className="pa-nombre-usar" onClick={() => editar({ nombre: nombreLibre(f.nombre, usados) })}>
            Usar «{nombreLibre(f.nombre, usados)}»
          </button>
        )}
      </label>

      <p className="fa-resumen">
        <Icon name="list" />
        <span>{cuantasPreguntas(f.campos.length)}{obligatorias === f.campos.length ? ', todas obligatorias' : obligatorias ? `, ${obligatorias} obligatoria${obligatorias === 1 ? '' : 's'}` : ', ninguna obligatoria'}.</span>
      </p>

      <div className={`fa-opcion ${f.reclamo ? 'is-on' : ''}`}>
        <span className="fa-probar-icono"><Icon name="flag" /></span>
        <span className="fa-probar-texto">
          <strong>Cada respuesta abre un reclamo</strong>
          <small>{f.reclamo ? 'Aparece en Reclamos para que lo sigas hasta resolverlo.' : 'Las respuestas quedan en Formularios › Respuestas.'}</small>
        </span>
        <button type="button" role="switch" aria-checked={f.reclamo === true} className="mini-switch"
                aria-label={`${f.reclamo ? 'No abrir' : 'Abrir'} un reclamo con cada respuesta`} onClick={() => editar({ reclamo: !f.reclamo })}>
          <span />
        </button>
      </div>

      <div className="fa-probar">
        <span className="fa-probar-icono"><Icon name="phone" /></span>
        <span className="fa-probar-texto">
          <strong>Probalo antes de publicarlo</strong>
          <small>{guardado ? 'Ya está guardado como borrador. Abrilo de nuevo cuando quieras.' : 'Lo guardamos como borrador y se abre tal cual lo va a ver tu cliente.'}</small>
        </span>
        <button type="button" className="btn btn-outline" onClick={onProbar} disabled={Boolean(enviando || bloqueado)}>
          {enviando === 'probar' ? <><span className="spinner spinner-sm" /> Abriendo…</> : <><Icon name="eye" /> Probar</>}
        </button>
      </div>

      {erroresMeta.length > 0 && (
        <div className="pa-motivo">
          <Icon name="alertTriangle" />
          <span>
            <strong>Meta no lo deja publicar todavía:</strong>
            <ul className="fa-errores">{erroresMeta.slice(0, 4).map((e, i) => <li key={i}>{e}</li>)}</ul>
            Corregilo en las <button type="button" className="fa-link" onClick={onCorregir}>preguntas</button> y volvé a guardar.
          </span>
        </div>
      )}
      {error && <div className="pa-motivo"><Icon name="alertTriangle" /><span>{error}</span></div>}
    </>
  );
}

// ── Listo ───────────────────────────────────────────────────────────────────

function Listo({ nombre, paraPlantilla, onCerrar }) {
  return (
    <div className="pa-listo">
      <span className="pa-listo-sello"><Icon name="checkCircle" /></span>
      <h3>¡Publicado! Ya lo podés mandar</h3>
      <p>«{nombre}» está listo. Mandáselo a tus clientes de dos formas:</p>
      <div className="fa-formas">
        <Link to="/chats" className="fa-forma" onClick={onCerrar}>
          <span className="pl-modelo-icono"><Icon name="messages" /></span>
          <span><strong>Desde un chat</strong><small>En la conversación, tocá <b>Formulario</b>. Sirve dentro de las 24 h desde su último mensaje.</small></span>
        </Link>
        <Link to="/plantillas" state={{ formulario: paraPlantilla }} className="fa-forma" onClick={onCerrar}>
          <span className="pl-modelo-icono"><Icon name="fileText" /></span>
          <span><strong>Con una plantilla</strong><small>Para escribirle primero o mandárselo a muchos. Te la dejamos armada con este mensaje y el botón.</small></span>
        </Link>
      </div>
      <div className="pa-listo-acciones">
        <button type="button" className="btn btn-primary" onClick={onCerrar} autoFocus>Listo</button>
      </div>
    </div>
  );
}

// ── El formulario abierto en el celular ─────────────────────────────────────

function HojaFormulario({ f, negocio, activa }) {
  const ref = useRef(null);
  useEffect(() => {
    if (activa == null) return;
    // Solo dentro del celular: scrollIntoView movería también el modal (en celu el
    // celular queda abajo y la pantalla saltaría mientras escribís).
    const c = ref.current;
    const el = c?.querySelector(`[data-campo="${activa}"]`);
    if (!el) return;
    const arriba = el.offsetTop - 8;
    const abajo = el.offsetTop + el.offsetHeight + 8 - c.clientHeight;
    if (arriba < c.scrollTop) c.scrollTo({ top: arriba, behavior: 'smooth' });
    else if (abajo > c.scrollTop) c.scrollTo({ top: abajo, behavior: 'smooth' });
  }, [activa]);
  return (
    <div className="wsp-hoja">
      <div className="wsp-hoja-barra">
        <Icon name="x" />
        <strong>{f.titulo || 'Título del formulario'}</strong>
      </div>
      <div className="wsp-hoja-cuerpo" ref={ref}>
        {f.intro && <p className="wsp-hoja-intro">{f.intro}</p>}
        {f.campos.map((k, i) => <CampoVista key={i} k={k} i={i} activa={activa === i} />)}
      </div>
      <div className="wsp-hoja-pie">
        <span className="wsp-hoja-boton">{f.botonEnviar || 'Enviar'}</span>
        <small>Lo gestiona {negocio || 'tu negocio'}</small>
      </div>
    </div>
  );
}

function CampoVista({ k, i, activa }) {
  const nombre = k.etiqueta.trim() || `Pregunta ${i + 1}`;
  const opcional = k.requerido ? '' : ' (opcional)';
  const clase = `wsp-campo ${activa ? 'is-activa' : ''}`;
  if (k.tipo === 'eleccion' || k.tipo === 'varias') {
    const ops = (k.opciones || []).filter(o => o.trim());
    return (
      <div className={clase} data-campo={i}>
        <span className="wsp-campo-grupo">{nombre}{opcional}</span>
        <ul className="wsp-campo-opciones">
          {(ops.length ? ops : ['Opción 1', 'Opción 2']).map((o, j) => <li key={j}><i className={k.tipo === 'varias' ? 'is-cuadrado' : ''} />{o}</li>)}
        </ul>
      </div>
    );
  }
  const icono = k.tipo === 'fecha' ? 'calendar' : k.tipo === 'lista' ? 'chevronDown' : null;
  return (
    <div className={clase} data-campo={i}>
      <span className={`wsp-campo-caja ${k.tipo === 'parrafo' ? 'is-alta' : ''}`}>
        <span>{nombre}{opcional}</span>
        {icono && <Icon name={icono} />}
      </span>
    </div>
  );
}
