import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import Desplegable from './Desplegable.jsx';
import Modal from './Modal.jsx';
import { useAvisar } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { Burbuja, Telefono } from './PlantillaVista.jsx';
import { api, useApi } from '../lib/api.js';
import {
  DATOS, GRUPOS, MODELOS, contexto, desdeModelo, humanizar, nombreNatural, normalizar,
  problemasBotones, problemasMensaje, sugerirNombre, variablesDe,
} from '../lib/plantillas.js';

// Asistente para crear una plantilla de WhatsApp, de a un paso por pantalla y con
// la vista previa del celular siempre al costado:
// Tipo (modelo) → Mensaje → Ejemplos (solo si tiene datos) → Botones → Revisar.
// inicial: null (arranca eligiendo modelo) o un formulario ya armado (Duplicar o
// Corregir, arranca en el mensaje). usados: nombres que ya existen en la WABA.

const EMOJIS = ['😊', '😉', '🙌', '👋', '🎉', '✨', '🔥', '❤️', '👉', '✅', '📦', '🚚', '🛍️', '🎁', '💳', '📅', '⏰', '📍', '⭐', '💬', '🙏', '👀', '💥', '🏷️'];

const TIPO_BOTON = {
  QUICK_REPLY: { icono: 'cornerDownLeft', texto: 'Respuesta rápida', detalle: 'Tu cliente te contesta con un toque.' },
  URL: { icono: 'externalLink', texto: 'Link', detalle: 'Abre tu web o tu tienda.' },
  FLOW: { icono: 'list', texto: 'Formulario', detalle: 'Pide datos sin salir de WhatsApp. Va solo.' },
};

const blanco = categoria => ({ clave: 'blanco', categoria, titulo: 'En blanco', nombre: '', cuerpo: '', datos: [], botones: [] });

export default function PlantillaAsistente({ clienteId, inicial = null, usados, negocio, onCerrar, onCreada }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const [f, setF] = useState(inicial);
  const [paso, setPaso] = useState(inicial ? 'mensaje' : 'elegir');
  const [visitados, setVisitados] = useState(() => new Set(inicial ? ['elegir', 'mensaje'] : ['elegir']));
  const [tocado, setTocado] = useState(false);
  const [vistaModelo, setVistaModelo] = useState(MODELOS[0]);
  const [enviando, setEnviando] = useState(false);
  const [errorEnvio, setErrorEnvio] = useState(null);
  const [resultado, setResultado] = useState(null);
  const { data: pub } = useApi(`/clientes/${clienteId}/whatsapp/formularios/publicados`);
  const formularios = pub?.formularios || [];

  const vars = variablesDe(f?.cuerpo);
  const pasos = [
    { clave: 'elegir', titulo: 'Tipo' },
    { clave: 'mensaje', titulo: 'Mensaje' },
    ...(vars.length ? [{ clave: 'ejemplos', titulo: 'Ejemplos' }] : []),
    { clave: 'botones', titulo: 'Botones' },
    { clave: 'enviar', titulo: 'Revisar' },
  ];
  const idx = Math.max(0, pasos.findIndex(p => p.clave === paso));

  // Lo que falta en cada paso para poder seguir (null = listo).
  const faltanEjemplos = f ? vars.filter(n => !String(f.datos[n - 1]?.ejemplo || '').trim()).length : 0;
  const problemasExtras = f ? [
    ...problemasBotones(f.botones),
    ...(f.encabezado.length > 60 ? ['El título puede tener hasta 60 letras.'] : []),
    ...(/\{\{/.test(f.encabezado) ? ['El título no puede llevar datos.'] : []),
    ...(f.pie.length > 60 ? ['El pie puede tener hasta 60 letras.'] : []),
  ] : [];
  const nombreUsado = Boolean(f?.nombre && usados.has(f.nombre));
  const bloqueo = {
    elegir: f ? null : 'Elegí un modelo para empezar.',
    mensaje: f ? problemasMensaje(f.cuerpo).find(p => p.grave)?.texto || null : null,
    ejemplos: faltanEjemplos ? `Falta el ejemplo de ${faltanEjemplos === 1 ? 'un dato' : `${faltanEjemplos} datos`}.` : null,
    botones: problemasExtras[0] || null,
    enviar: !f ? null : !f.nombre ? (f.titulo?.trim() ? 'El nombre tiene que tener alguna letra o número.' : 'Ponele un nombre.') : nombreUsado ? 'Ya tenés una plantilla con ese nombre.' : null,
  };

  // Solo cuenta como cambio si algo cambió (normalizar al salir del texto no).
  const editar = (cambio) => setF((x) => {
    const y = typeof cambio === 'function' ? cambio(x) : { ...x, ...cambio };
    if (y !== x) setTocado(true);
    return y;
  });

  const ir = (clave) => {
    if (f && clave !== 'elegir') {
      setF((x) => {
        const y = normalizar(x);
        // En blanco: el nombre sale del mensaje, mientras no lo haya cambiado a mano.
        if (clave === 'enviar' && !y.nombreTocado && y.origen?.modelo === 'blanco') return { ...y, ...nombreNatural(humanizar(sugerirNombre(y.cuerpo)), usados) };
        return y;
      });
    }
    // Saltar adelante (Corregir → Revisar) deja recorrer los pasos del medio.
    setVisitados(v => new Set([...v, ...pasos.slice(0, pasos.findIndex(p => p.clave === clave) + 1).map(p => p.clave)]));
    setPaso(clave);
    setErrorEnvio(null);
  };
  const listoParaRevisar = Boolean(f) && pasos.every(p => p.clave === 'enviar' || !bloqueo[p.clave]);

  const elegir = async (m) => {
    const mismo = f?.origen?.modelo === m.clave && (m.clave !== 'blanco' || f.categoria === m.categoria);
    if (f && !mismo && tocado && !(await confirmar({
      titulo: '¿Empezar con otro modelo?', mensaje: 'Se pierde lo que cambiaste en el mensaje actual.', boton: 'Cambiar de modelo', peligro: false,
    }))) return;
    if (!mismo) { setF(desdeModelo(m, usados)); setTocado(false); }
    setVisitados(new Set(['elegir', 'mensaje']));
    setPaso('mensaje');
  };

  const cerrar = async () => {
    if (!resultado && tocado && !(await confirmar({ titulo: '¿Salir sin mandarla?', mensaje: 'Se pierde la plantilla que estás armando.', boton: 'Salir' }))) return;
    onCerrar();
  };

  const enviar = async () => {
    const y = normalizar(f);
    setEnviando(true);
    setErrorEnvio(null);
    try {
      const r = await api(`/clientes/${clienteId}/whatsapp/plantillas`, {
        method: 'POST',
        body: {
          nombre: y.nombre, categoria: y.categoria, idioma: 'es_AR', cuerpo: y.cuerpo, ejemplos: y.datos.map(d => d.ejemplo),
          encabezado: y.encabezado, pie: y.pie, botones: y.botones,
        },
      });
      setResultado({ estado: r.plantilla?.estado, nombre: y.nombre, titulo: y.titulo || humanizar(y.nombre) });
      onCreada?.();
    } catch (err) {
      setErrorEnvio(err.message);
      avisar(err);
    }
    setEnviando(false);
  };

  const otra = () => {
    setF(null); setTocado(false); setResultado(null); setPaso('elegir'); setVisitados(new Set(['elegir']));
  };

  // Vista previa: en el primer paso, el modelo que está bajo el mouse.
  const vista = paso === 'elegir'
    ? { p: vistaModelo, ejemplos: vistaModelo.datos.map(d => d[1]) }
    : { p: f, ejemplos: f?.datos.map(d => d.ejemplo), etiquetas: f?.datos.map(d => d.etiqueta) };

  const siguiente = pasos[idx + 1];
  const falta = bloqueo[paso];
  const titulo = f?.origen?.copiaDe ? `Nueva versión de «${humanizar(f.origen.copiaDe)}»` : 'Nueva plantilla';

  return (
    <Modal open onClose={cerrar} className="modal-plantilla">
      <div className="pa">
        <header className="pa-head">
          <div className="pa-head-fila">
            <h2>{resultado ? 'Plantilla enviada' : titulo}</h2>
            <button type="button" className="icon-btn" onClick={cerrar} aria-label="Cerrar"><Icon name="x" /></button>
          </div>
          {!resultado && (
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
          )}
        </header>

        {resultado ? (
          <Listo resultado={resultado} onOtra={otra} onCerrar={onCerrar} />
        ) : (
          <div className="pa-cuerpo">
            <div className="pa-paso" key={paso}>
              {paso === 'elegir' && <PasoElegir actual={f?.origen} onVer={setVistaModelo} onElegir={elegir} />}
              {paso === 'mensaje' && f && <PasoMensaje f={f} editar={editar} onRevisar={listoParaRevisar ? () => ir('enviar') : null} />}
              {paso === 'ejemplos' && f && <PasoEjemplos f={f} vars={vars} editar={editar} />}
              {paso === 'botones' && f && <PasoBotones f={f} editar={editar} formularios={formularios} problemas={problemasExtras} />}
              {paso === 'enviar' && f && <PasoEnviar f={f} editar={editar} usados={usados} nombreUsado={nombreUsado} error={errorEnvio} />}
            </div>
            <aside className="pa-vista" aria-label="Vista previa">
              <span className="pa-vista-titulo"><Icon name="eye" /> Así le llega a tu cliente</span>
              <Telefono negocio={negocio}>
                {vista.p && <Burbuja p={vista.p} ejemplos={vista.ejemplos} etiquetas={vista.etiquetas} />}
              </Telefono>
            </aside>
          </div>
        )}

        {!resultado && (
          <footer className="pa-pie">
            <button type="button" className="btn btn-outline" onClick={idx === 0 ? cerrar : () => ir(pasos[idx - 1].clave)} disabled={enviando}>
              {idx === 0 ? 'Cancelar' : <><Icon name="arrowLeft" /> Atrás</>}
            </button>
            {falta && paso !== 'elegir' && <span className="pa-pie-falta">{falta}</span>}
            {paso === 'enviar' ? (
              <button type="button" className="btn btn-primary" onClick={enviar} disabled={enviando || Boolean(falta)}>
                {enviando ? <><span className="spinner spinner-sm" /> Mandando…</> : <><Icon name="send" /> Mandar a revisión</>}
              </button>
            ) : (paso !== 'elegir' || f) && (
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

// ── Paso 1: qué querés mandar ───────────────────────────────────────────────

function PasoElegir({ actual, onVer, onElegir }) {
  return (
    <>
      <h3 className="pa-titulo">¿Qué querés mandar?</h3>
      <p className="pa-bajada">Elegí un modelo y en el paso siguiente lo adaptás a tu negocio.</p>
      {GRUPOS.map(g => (
        <section key={g.categoria} className="pa-grupo">
          <div className="pa-grupo-head">
            <strong>{g.titulo}</strong>
            <span>{g.texto}</span>
          </div>
          <div className="pa-modelos">
            {MODELOS.filter(m => m.categoria === g.categoria).map(m => (
              <button key={m.clave} type="button" className={`pa-modelo ${actual?.modelo === m.clave ? 'is-elegido' : ''}`}
                      onMouseEnter={() => onVer(m)} onFocus={() => onVer(m)} onClick={() => onElegir(m)}>
                <span className="pa-modelo-icono"><Icon name={m.icono} /></span>
                <strong>{m.titulo}</strong>
                <span>{m.texto}</span>
              </button>
            ))}
            <button type="button" className="pa-modelo is-blanco" onMouseEnter={() => onVer(blanco(g.categoria))} onFocus={() => onVer(blanco(g.categoria))}
                    onClick={() => onElegir(blanco(g.categoria))}>
              <span className="pa-modelo-icono"><Icon name="edit" /></span>
              <strong>En blanco</strong>
              <span>Escribila desde cero.</span>
            </button>
          </div>
        </section>
      ))}
    </>
  );
}

// ── Paso 2: el mensaje ──────────────────────────────────────────────────────

const LETRA = /[\p{L}\p{N}]/u;

function PasoMensaje({ f, editar, onRevisar }) {
  const ref = useRef(null);
  const vars = variablesDe(f.cuerpo);
  const problemas = f.cuerpo.trim() ? problemasMensaje(f.cuerpo) : [];

  // El textarea crece con el texto (sin scroll propio, así el resaltado de atrás
  // queda siempre alineado).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [f.cuerpo]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  const ponerCursor = (a, b = a) => requestAnimationFrame(() => { ref.current?.focus(); ref.current?.setSelectionRange(a, b); });

  // Mete texto donde está el cursor. dato = { etiqueta, ejemplo } agrega {{n}}.
  const insertar = (texto, dato) => {
    const el = ref.current;
    const valor = el ? el.value : f.cuerpo;
    const ini = el ? el.selectionStart : valor.length;
    const fin = el ? el.selectionEnd : ini;
    let token = texto;
    const datos = [...f.datos];
    if (dato) {
      const n = Math.max(0, ...variablesDe(valor)) + 1;
      token = `{{${n}}}`;
      datos[n - 1] = { ...dato };
      if (ini > 0 && LETRA.test(valor[ini - 1])) token = ` ${token}`;
      if (LETRA.test(valor[fin] || '')) token = `${token} `;
    }
    editar(x => normalizar({ ...x, cuerpo: valor.slice(0, ini) + token + valor.slice(fin), datos }));
    ponerCursor(ini + token.length);
  };

  // *negrita*, _cursiva_, ~tachado~ sobre lo elegido (sin los espacios de las puntas).
  const envolver = (marca) => {
    const el = ref.current;
    if (!el) return;
    let { selectionStart: a, selectionEnd: b } = el;
    const valor = el.value;
    while (a < b && /\s/.test(valor[a])) a++;
    while (b > a && /\s/.test(valor[b - 1])) b--;
    const elegido = valor.slice(a, b);
    editar({ cuerpo: valor.slice(0, a) + marca + elegido + marca + valor.slice(b) });
    if (elegido) ponerCursor(a + marca.length, b + marca.length);
    else ponerCursor(a + marca.length);
  };

  const quitarDato = (n) => {
    const cuerpo = f.cuerpo.split(`{{${n}}}`).join('').replace(/[ \t]{2,}/g, ' ').replace(/ ([,.!?])/g, '$1');
    editar(x => normalizar({ ...x, cuerpo }));
  };

  const sinFoco = e => e.preventDefault(); // los botones de la barra no le sacan el foco al texto

  return (
    <>
      <h3 className="pa-titulo">Escribí el mensaje</h3>
      <p className="pa-bajada">Así le va a llegar a tu cliente. Con <strong>Insertar dato</strong> lo personalizás: cada uno se completa solo al mandarlo.</p>
      {f.origen?.motivo && (
        <div className="pa-motivo">
          <Icon name="alertTriangle" />
          <span>
            <strong>Por qué Meta la rechazó:</strong> {f.origen.motivo}
            {f.origen.categoriaCambiada && <> Ya la pasamos a <strong>«{f.origen.categoriaCambiada}»</strong>: si el texto está bien, mandala así.</>}
          </span>
          {f.origen.categoriaCambiada && onRevisar && (
            <button type="button" className="btn btn-outline btn-sm" onClick={onRevisar}>Revisar y mandar <Icon name="arrowRight" /></button>
          )}
        </div>
      )}

      <div className="pa-editor">
        <div className="pa-barra" role="toolbar" aria-label="Formato del mensaje">
          <button type="button" className="pa-barra-btn" onMouseDown={sinFoco} onClick={() => envolver('*')} title="Negrita" aria-label="Negrita"><b>B</b></button>
          <button type="button" className="pa-barra-btn" onMouseDown={sinFoco} onClick={() => envolver('_')} title="Cursiva" aria-label="Cursiva"><i>I</i></button>
          <button type="button" className="pa-barra-btn" onMouseDown={sinFoco} onClick={() => envolver('~')} title="Tachado" aria-label="Tachado"><s>S</s></button>
          <span className="pa-barra-sep" />
          <Pop etiqueta={<span className="pa-emoji-btn">😊</span>} titulo="Emoji" className="pa-barra-btn">
            {cerrar => (
              <div className="pa-emojis">
                {EMOJIS.map(e => <button key={e} type="button" onMouseDown={sinFoco} onClick={() => { insertar(e); cerrar(); }}>{e}</button>)}
              </div>
            )}
          </Pop>
          <Pop etiqueta={<><Icon name="plus" /> Insertar dato</>} titulo="Insertar un dato que cambia en cada envío" className="pa-barra-dato">
            {cerrar => (
              <div className="pa-datos-menu">
                {DATOS.map(d => (
                  <button key={d.etiqueta} type="button" onMouseDown={sinFoco} onClick={() => { insertar('', { etiqueta: d.etiqueta, ejemplo: d.ejemplo }); cerrar(); }}>
                    <Icon name={d.icono} /><span>{d.etiqueta}<small>Ej: {d.ejemplo}</small></span>
                  </button>
                ))}
                <button type="button" onMouseDown={sinFoco} onClick={() => { insertar('', { etiqueta: '', ejemplo: '' }); cerrar(); }}>
                  <Icon name="plus" /><span>Otro dato<small>Lo describís en el paso de ejemplos</small></span>
                </button>
              </div>
            )}
          </Pop>
          <span className={`pa-barra-cuenta ${f.cuerpo.length > 1024 ? 'is-mal' : ''}`}>{f.cuerpo.length}/1024</span>
        </div>
        <div className="pa-texto">
          <div className="pa-texto-fondo" aria-hidden="true">
            {f.cuerpo.split(/(\{\{\d+\}\})/g).map((t, i) => (i % 2 ? <mark key={i}>{t}</mark> : <span key={i}>{t}</span>))}
            {'\n'}
          </div>
          <textarea ref={ref} value={f.cuerpo} maxLength={1100} spellCheck="true" aria-label="Mensaje"
                    placeholder="Ej: ¡Hola! Esta semana tenés 20% de descuento en toda la tienda. ¿Querés que te mostremos lo nuevo?"
                    onChange={e => editar({ cuerpo: e.target.value })}
                    onBlur={() => editar(x => normalizar(x))} />
        </div>
      </div>

      {vars.length > 0 ? (
        <div className="pa-datos">
          <span>Datos que se completan solos:</span>
          {vars.map(n => (
            <span key={n} className="pa-dato-chip">
              <code>{`{{${n}}}`}</code>{f.datos[n - 1]?.etiqueta || `Dato ${n}`}
              <button type="button" onClick={() => quitarDato(n)} aria-label={`Quitar ${f.datos[n - 1]?.etiqueta || `dato ${n}`}`} title="Quitar del mensaje"><Icon name="x" /></button>
            </span>
          ))}
        </div>
      ) : f.cuerpo.trim() ? (
        <p className="pa-tip"><Icon name="sparkles" /> Tip: sumá el nombre del cliente con <strong>Insertar dato</strong>. Los mensajes con su nombre se responden más.</p>
      ) : null}

      {problemas.length > 0 ? (
        <ul className="pa-checks">
          {problemas.map(p => (
            <li key={p.texto} className={p.grave ? 'is-mal' : 'is-aviso'}>
              <Icon name="alertTriangle" /><span>{p.texto}</span>
              {p.ordenar && <button type="button" className="btn btn-outline btn-sm" onClick={() => editar(x => normalizar(x))}>Ordenar</button>}
            </li>
          ))}
        </ul>
      ) : f.cuerpo.trim() ? (
        <ul className="pa-checks">
          <li className="is-ok"><Icon name="checkCircle" /><span>{f.origen?.motivo ? 'Pasa los controles básicos. Meta la vuelve a revisar al mandarla.' : 'Cumple las reglas de Meta.'}</span></li>
        </ul>
      ) : null}
    </>
  );
}

// Botón que abre un panel chico (emojis, datos). children(cerrar).
function Pop({ etiqueta, titulo, className = '', children }) {
  const [abierto, setAbierto] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!abierto) return undefined;
    const afuera = (e) => { if (!ref.current?.contains(e.target)) setAbierto(false); };
    // Escape cierra el panel, no el modal.
    const tecla = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAbierto(false); } };
    document.addEventListener('mousedown', afuera);
    document.addEventListener('keydown', tecla, true);
    return () => { document.removeEventListener('mousedown', afuera); document.removeEventListener('keydown', tecla, true); };
  }, [abierto]);
  return (
    <div className="pa-pop" ref={ref}>
      <button type="button" className={`${className} ${abierto ? 'is-abierto' : ''}`} title={titulo} aria-expanded={abierto}
              onMouseDown={e => e.preventDefault()} onClick={() => setAbierto(a => !a)}>{etiqueta}</button>
      {abierto && <div className="pa-pop-panel">{children(() => setAbierto(false))}</div>}
    </div>
  );
}

// ── Paso 3: ejemplos de cada dato ───────────────────────────────────────────

function PasoEjemplos({ f, vars, editar }) {
  const cambiar = (n, valor) => editar(x => {
    const datos = [...x.datos];
    datos[n - 1] = { ...(datos[n - 1] || { etiqueta: '' }), ejemplo: valor };
    return { ...x, datos };
  });
  return (
    <>
      <h3 className="pa-titulo">Completá los ejemplos</h3>
      <p className="pa-bajada">Meta revisa el mensaje con estos ejemplos para aprobarlo. Tus clientes no los ven: al mandarla, cada dato se cambia por el real.</p>
      <div className="pa-ejemplos">
        {vars.map((n, i) => {
          const d = f.datos[n - 1] || {};
          const c = contexto(f.cuerpo, n);
          const sugerido = DATOS.find(x => x.etiqueta === d.etiqueta)?.ejemplo;
          return (
            <label key={n} className="pa-ejemplo">
              <span className="pa-ejemplo-head"><code>{`{{${n}}}`}</code><strong>{d.etiqueta || `Dato ${n}`}</strong></span>
              {c && <span className="pa-ejemplo-contexto">{c.antes}<mark>{d.ejemplo || `{{${n}}}`}</mark>{c.despues}</span>}
              <input type="text" value={d.ejemplo || ''} maxLength={200} autoFocus={i === 0} autoComplete="off"
                     placeholder={sugerido ? `Ej: ${sugerido}` : 'Escribí un ejemplo real'}
                     onChange={e => cambiar(n, e.target.value)} />
            </label>
          );
        })}
      </div>
    </>
  );
}

// ── Paso 4: botones, título y pie ───────────────────────────────────────────

function PasoBotones({ f, editar, formularios, problemas }) {
  const conFormulario = f.botones.some(b => b.tipo === 'FLOW');
  const lleno = f.botones.length >= 3 || conFormulario;
  const tieneBaja = f.botones.some(b => /dejar de recibir|baja/i.test(b.texto || ''));
  const [conTitulo, setConTitulo] = useState(Boolean(f.encabezado));
  const [conPie, setConPie] = useState(Boolean(f.pie));

  const agregar = (tipo, texto = '') => editar(x => ({ ...x, botones: tipo === 'FLOW' ? [{ tipo, texto: texto || 'Completar', flowId: formularios[0]?.flowId || '' }] : [...x.botones, { tipo, texto }] }));
  const cambiar = (i, campo, valor) => editar(x => ({ ...x, botones: x.botones.map((b, j) => (j === i ? { ...b, [campo]: valor } : b)) }));
  const quitar = i => editar(x => ({ ...x, botones: x.botones.filter((_, j) => j !== i) }));

  return (
    <>
      <h3 className="pa-titulo">Botones y detalles</h3>
      <p className="pa-bajada">Todo esto es opcional. Los botones hacen que te respondan con un toque.</p>

      {f.botones.length > 0 && (
        <div className="pa-botones">
          {f.botones.map((b, i) => {
            const t = TIPO_BOTON[b.tipo] || TIPO_BOTON.QUICK_REPLY;
            return (
              <div key={i} className="pa-boton">
                <span className="pa-boton-tipo"><Icon name={t.icono} />{t.texto}</span>
                <div className="pa-boton-campos">
                  <input type="text" value={b.texto} maxLength={25} placeholder="Texto del botón" aria-label="Texto del botón" autoFocus={!b.texto}
                         onChange={e => cambiar(i, 'texto', e.target.value)} />
                  {b.tipo === 'URL' && (
                    <input type="url" value={b.url || ''} placeholder="https://mitienda.com" aria-label="Link que abre" onChange={e => cambiar(i, 'url', e.target.value.trim())} />
                  )}
                  {b.tipo === 'FLOW' && (
                    <Desplegable campo valor={b.flowId || ''} onCambiar={v => cambiar(i, 'flowId', v)} etiqueta="Formulario que abre"
                                 placeholder="Elegí el formulario…" opciones={formularios.map(x => ({ valor: x.flowId, texto: x.nombre, icono: 'list' }))} />
                  )}
                </div>
                <span className="pa-boton-cuenta">{String(b.texto || '').length}/25</span>
                <button type="button" className="icon-btn danger" onClick={() => quitar(i)} aria-label="Quitar botón" title="Quitar botón"><Icon name="trash" /></button>
              </div>
            );
          })}
        </div>
      )}

      {!lleno && (
        <div className="pa-agregar">
          {Object.entries(TIPO_BOTON).map(([tipo, t]) => {
            const traba = tipo !== 'FLOW' ? null
              : !formularios.length ? 'Primero publicá un formulario en Formularios.'
              : f.botones.length ? 'Va solo: para usarlo, quitá los otros botones.' : null;
            return (
              <button key={tipo} type="button" className="pa-agregar-op" onClick={() => agregar(tipo)} disabled={Boolean(traba)}>
                <Icon name={t.icono} />
                <span><strong>{f.botones.length && !traba ? '+ ' : ''}{t.texto}</strong><small>{traba || t.detalle}</small></span>
              </button>
            );
          })}
        </div>
      )}
      {lleno && <p className="pa-nota">{conFormulario ? 'El botón de formulario va solo: WhatsApp no deja sumarle otros.' : 'Llegaste al máximo: 3 botones.'}</p>}

      {f.categoria === 'MARKETING' && !tieneBaja && !lleno && (
        <button type="button" className="pa-sugerencia" onClick={() => agregar('QUICK_REPLY', 'Dejar de recibir')}>
          <Icon name="plus" />
          <span><strong>Sumar «Dejar de recibir»</strong><small>Quien lo toca no recibe más campañas. Baja los reportes de spam y cuida tu número.</small></span>
        </button>
      )}

      <div className="pa-extras">
        <Extra activo={conTitulo} onActivar={setConTitulo} titulo="Título" detalle="Una línea en negrita arriba del mensaje."
               valor={f.encabezado} onCambiar={v => editar({ encabezado: v })} placeholder="Ej: ¡Ofertas de la semana!" />
        <Extra activo={conPie} onActivar={setConPie} titulo="Pie" detalle="Texto chico y gris al final."
               valor={f.pie} onCambiar={v => editar({ pie: v })} placeholder="Ej: Respondé BAJA para no recibir más" />
      </div>

      {problemas.length > 0 && f.botones.every(b => b.texto) && (
        <ul className="pa-checks">{problemas.map(p => <li key={p} className="is-mal"><Icon name="alertTriangle" /><span>{p}</span></li>)}</ul>
      )}
    </>
  );
}

function Extra({ activo, onActivar, titulo, detalle, valor, onCambiar, placeholder }) {
  if (!activo) {
    return (
      <button type="button" className="pa-extra-agregar" onClick={() => onActivar(true)}>
        <Icon name="plus" /><span><strong>Agregar {titulo.toLowerCase()}</strong><small>{detalle}</small></span>
      </button>
    );
  }
  return (
    <div className="pa-extra">
      <label>
        <span className="pa-extra-head"><strong>{titulo}</strong><small>{valor.length}/60</small></span>
        <input type="text" value={valor} maxLength={60} placeholder={placeholder} autoFocus={!valor} onChange={e => onCambiar(e.target.value)} />
      </label>
      <button type="button" className="icon-btn danger" aria-label={`Quitar ${titulo.toLowerCase()}`} title={`Quitar ${titulo.toLowerCase()}`}
              onClick={() => { onCambiar(''); onActivar(false); }}><Icon name="trash" /></button>
    </div>
  );
}

// ── Paso 5: tipo, nombre y mandar ───────────────────────────────────────────

function PasoEnviar({ f, editar, usados, nombreUsado, error }) {
  const vars = variablesDe(f.cuerpo);
  const titulo = f.titulo ?? humanizar(f.nombre);
  const libre = nombreUsado ? nombreNatural(titulo, usados) : null;
  return (
    <>
      <h3 className="pa-titulo">Revisá y mandala</h3>
      <p className="pa-bajada">Meta la revisa antes de que la puedas usar. Suele tardar unos minutos.</p>

      <fieldset className="pa-categorias">
        <legend>¿Para qué es?</legend>
        {GRUPOS.map(g => (
          <label key={g.categoria} className={`pa-cat ${f.categoria === g.categoria ? 'is-elegida' : ''}`}>
            <input type="radio" name="categoria" value={g.categoria} checked={f.categoria === g.categoria} onChange={() => editar({ categoria: g.categoria })} />
            <Icon name={g.icono} />
            <span><strong>{g.titulo}</strong><small>{g.texto}</small><small className="pa-cat-costo">{g.costo}</small></span>
          </label>
        ))}
      </fieldset>
      <p className="pa-nota">Si el mensaje promociona algo, Meta la pasa a «Para vender» aunque elijas «Para avisar». El costo es aproximado y lo cobra Meta.</p>

      <label className="pa-nombre">
        <span className="pa-extra-head"><strong>Nombre</strong><small>Solo lo ves vos, para encontrarla.</small></span>
        <span className="pa-nombre-campo">
          <input type="text" value={titulo} maxLength={50} autoComplete="off"
                 onChange={e => editar({ ...nombreNatural(e.target.value, null), titulo: e.target.value, nombreTocado: true })} />
          {f.nombre && (
            nombreUsado
              ? <span className="pa-nombre-estado is-mal"><Icon name="x" /> Ya existe</span>
              : <span className="pa-nombre-estado is-ok"><Icon name="check" /> Disponible</span>
          )}
        </span>
        {libre && (
          <button type="button" className="pa-nombre-usar" onClick={() => editar({ ...libre, nombreTocado: true })}>
            Usar «{libre.titulo}»
          </button>
        )}
      </label>

      <ul className="pa-resumen">
        {(f.encabezado || f.pie) && <li><Icon name="checkCircle" />Mensaje {f.encabezado && f.pie ? 'con título y pie' : f.encabezado ? 'con título' : 'con pie'}</li>}
        <li><Icon name="checkCircle" />{vars.length ? `${vars.length} ${vars.length === 1 ? 'dato' : 'datos'} con su ejemplo` : 'Sin datos personalizados'}</li>
        <li><Icon name="checkCircle" />{f.botones.length ? `${f.botones.length} ${f.botones.length === 1 ? 'botón' : 'botones'}` : 'Sin botones'}</li>
      </ul>

      {error && <div className="pa-motivo"><Icon name="alertTriangle" /><span>{error}</span></div>}
    </>
  );
}

// ── Listo ───────────────────────────────────────────────────────────────────

function Listo({ resultado, onOtra, onCerrar }) {
  const mandar = `/campanias?plantilla=${encodeURIComponent(resultado.nombre)}`;
  const aprobada = resultado.estado === 'APPROVED';
  return (
    <div className="pa-listo">
      <span className="pa-listo-sello"><Icon name={aprobada ? 'checkCircle' : 'send'} /></span>
      <h3>{aprobada ? '¡Ya está aprobada!' : '¡Listo! Meta la está revisando'}</h3>
      <p>
        {aprobada
          ? <>«{resultado.titulo}» ya se puede usar.</>
          : <>Suele tardar unos minutos (a veces hasta 24 h). El estado de «{resultado.titulo}» se actualiza solo en tu lista.</>}
      </p>
      {!aprobada && <p>Cuando esté aprobada, mandásela a tus clientes desde <Link to="/campanias" onClick={onCerrar}>Campañas</Link>.</p>}
      <div className="pa-listo-acciones">
        <button type="button" className="btn btn-outline" onClick={onOtra}><Icon name="plus" /> Crear otra</button>
        {aprobada
          ? <Link to={mandar} className="btn btn-primary" onClick={onCerrar}><Icon name="megaphone" /> Mandarla</Link>
          : <button type="button" className="btn btn-primary" onClick={onCerrar} autoFocus>Listo</button>}
      </div>
    </div>
  );
}
