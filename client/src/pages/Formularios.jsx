import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Form from '../components/Form.jsx';
import Modal from '../components/Modal.jsx';
import { CargaFlotante, CeldaFecha, Contacto, Empty, ErrorCarga, PageHead, PageHelp, Pagination, TablaCargando, paginaDe, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { useClienteId } from '../lib/auth.jsx';
import { api, useApi } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';

// Formularios de WhatsApp (Meta los llama "Flows"): el cliente toca un botón en
// el chat y completa un formulario sin salir de WhatsApp. Se arman acá con
// campos simples; el portal los convierte y los crea en su cuenta de Meta.
// Ver docs/FUNCIONES.md › Formularios de WhatsApp.

const ESTADO = {
  DRAFT: ['Borrador', 'badge-pendiente'],
  PUBLISHED: ['Publicado', 'badge-activo'],
  DEPRECATED: ['Dado de baja', 'badge-neutral'],
  BLOCKED: ['Bloqueado por Meta', 'badge-inactivo'],
  THROTTLED: ['Limitado por Meta', 'badge-pendiente'],
};

const CATEGORIAS = [
  ['contacto', 'Contacto'],
  ['soporte', 'Reclamos y soporte'],
  ['ventas', 'Ventas y presupuestos'],
  ['encuesta', 'Encuesta'],
  ['turnos', 'Turnos y reservas'],
  ['registro', 'Registro'],
  ['otro', 'Otro'],
];

// Largo máximo del nombre de cada campo (límites de Meta) y si lleva opciones.
const TIPOS = {
  texto: { label: 'Texto corto', max: 20 },
  parrafo: { label: 'Texto largo', max: 20 },
  email: { label: 'Email', max: 20 },
  telefono: { label: 'Teléfono', max: 20 },
  numero: { label: 'Número', max: 20 },
  fecha: { label: 'Fecha', max: 40 },
  lista: { label: 'Lista desplegable', max: 20, opciones: true },
  eleccion: { label: 'Elegir una opción', max: 30, opciones: true },
  varias: { label: 'Elegir varias', max: 30, opciones: true },
};

const c = (tipo, etiqueta, requerido = true, opciones) => ({ tipo, etiqueta, requerido, ...(opciones ? { opciones } : {}) });

const MODELOS = [
  {
    clave: 'contacto', icono: 'mail', titulo: 'Pedido de contacto', texto: 'Nombre, mail y la consulta para responderle después.',
    datos: {
      nombre: 'Contacto', categoria: 'contacto', titulo: 'Dejanos tus datos', intro: 'Completá tus datos y te respondemos a la brevedad.',
      mensaje: '¡Hola! Para ayudarte mejor, dejanos tus datos acá 👇', botonAbrir: 'Completar', botonEnviar: 'Enviar',
      campos: [c('texto', 'Nombre'), c('email', 'Email', false), c('parrafo', 'Tu consulta')],
    },
  },
  {
    clave: 'reclamo', icono: 'alertTriangle', titulo: 'Reclamo o cambio', texto: 'Número de pedido, motivo y qué pasó.',
    datos: {
      nombre: 'Reclamo', categoria: 'soporte', titulo: 'Contanos qué pasó', intro: 'Con estos datos lo revisamos y te respondemos por acá.',
      mensaje: 'Lamentamos el inconveniente. Completá este formulario y lo resolvemos 👇', botonAbrir: 'Hacer el reclamo', botonEnviar: 'Enviar reclamo',
      campos: [c('texto', 'Número de pedido'), c('lista', 'Motivo', true, ['Llegó dañado', 'Llegó otro producto', 'No llegó', 'Quiero cambiarlo', 'Otro']), c('parrafo', 'Contanos qué pasó')],
    },
  },
  {
    clave: 'envio', icono: 'truck', titulo: 'Datos de envío', texto: 'La dirección completa para despachar un pedido.',
    datos: {
      nombre: 'Datos de envío', categoria: 'otro', titulo: 'Datos de envío', intro: 'Completá a dónde te mandamos el pedido.',
      mensaje: 'Para despachar tu pedido necesitamos estos datos 👇', botonAbrir: 'Cargar datos', botonEnviar: 'Confirmar datos',
      campos: [c('texto', 'Nombre y apellido'), c('texto', 'DNI'), c('texto', 'Dirección'), c('texto', 'Ciudad'), c('texto', 'Provincia'), c('texto', 'Código postal'), c('telefono', 'Teléfono', false)],
    },
  },
  {
    clave: 'presupuesto', icono: 'wallet', titulo: 'Pedir presupuesto', texto: 'Qué necesita, cuánto y para cuándo.',
    datos: {
      nombre: 'Presupuesto', categoria: 'ventas', titulo: 'Pedí tu presupuesto', intro: 'Contanos qué necesitás y te pasamos el precio.',
      mensaje: '¡Genial! Completá esto y te armamos el presupuesto 👇', botonAbrir: 'Pedir presupuesto', botonEnviar: 'Enviar',
      campos: [c('texto', 'Nombre'), c('parrafo', '¿Qué necesitás?'), c('numero', 'Cantidad', false), c('fecha', '¿Para cuándo lo necesitás?', false)],
    },
  },
  {
    clave: 'encuesta', icono: 'checkCircle', titulo: 'Encuesta', texto: 'Cómo lo atendieron y si los recomendaría.',
    datos: {
      nombre: 'Encuesta de satisfacción', categoria: 'encuesta', titulo: '¿Cómo te fue?', intro: 'Son dos preguntas y nos ayudan un montón.',
      mensaje: '¡Gracias por tu compra! ¿Nos contás cómo te fue? 👇', botonAbrir: 'Responder', botonEnviar: 'Enviar',
      campos: [c('eleccion', '¿Cómo te atendimos?', true, ['Excelente', 'Bien', 'Regular', 'Mal']), c('eleccion', '¿Nos recomendarías?', true, ['Sí', 'Tal vez', 'No']), c('parrafo', 'Comentarios', false)],
    },
  },
  {
    clave: 'turno', icono: 'calendar', titulo: 'Reservar turno', texto: 'Día y horario que prefiere.',
    datos: {
      nombre: 'Turno', categoria: 'turnos', titulo: 'Reservá tu turno', intro: 'Elegí el día y el horario. Te confirmamos por acá.',
      mensaje: 'Elegí cuándo te queda bien 👇', botonAbrir: 'Elegir turno', botonEnviar: 'Pedir turno',
      campos: [c('texto', 'Nombre'), c('fecha', 'Día'), c('lista', 'Horario', true, ['Mañana', 'Tarde', 'Noche']), c('parrafo', 'Comentarios', false)],
    },
  },
  {
    clave: 'blanco', icono: 'edit', titulo: 'En blanco', texto: 'Armalo desde cero.',
    datos: {
      nombre: '', categoria: 'otro', titulo: '', intro: '', mensaje: 'Completá este formulario 👇', botonAbrir: 'Completar', botonEnviar: 'Enviar',
      campos: [c('texto', '')],
    },
  },
];

const copia = d => JSON.parse(JSON.stringify(d));

// '2026-12-02T10:21:00' (hora Argentina, sin zona) → { dia, hora }.
function fechaDe(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(String(iso || ''));
  return m ? { dia: `${m[3]}/${m[2]}/${m[1]}`, hora: m[4] } : { dia: '', hora: '' };
}

export default function Formularios() {
  useTitulo('Formularios');
  const clienteId = useClienteId();
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const [params, setParams] = useSearchParams();
  const ver = params.get('ver') === 'respuestas' ? 'respuestas' : 'formularios';
  const { data, error, loading, reload } = useApi(`/clientes/${clienteId}/whatsapp/formularios`);
  const [editor, setEditor] = useState(null); // null | 'galeria' | { flowId?, datos }
  useEnVivo(['formulario'], reload);

  const formularios = data?.formularios || [];

  const cambiarVista = (v, flowId) => {
    const p = new URLSearchParams();
    if (v === 'respuestas') p.set('ver', 'respuestas');
    if (flowId) p.set('formulario', flowId);
    setParams(p);
  };

  const publicar = async (f) => {
    const ok = await confirmar({
      titulo: '¿Publicar formulario?',
      mensaje: `«${f.nombre}» queda listo para mandar. Una vez publicado ya no se puede cambiar (sí duplicarlo y editar la copia).`,
      boton: 'Publicar',
    });
    if (!ok) return;
    try { avisar(await api(`/clientes/${clienteId}/whatsapp/formularios/${f.flowId}/publicar`, { method: 'POST' })); } catch (err) { avisar(err); }
    reload();
  };

  const quitar = async (f) => {
    const borrador = f.estado === 'DRAFT';
    const ok = await confirmar({
      titulo: borrador ? '¿Borrar formulario?' : '¿Dar de baja el formulario?',
      mensaje: borrador
        ? `Se borra «${f.nombre}» de tu cuenta de WhatsApp.`
        : `«${f.nombre}» deja de poder mandarse (las respuestas que ya llegaron quedan). Meta no deja volver a publicarlo.`,
      boton: borrador ? 'Borrar' : 'Dar de baja',
    });
    if (!ok) return;
    try { avisar(await api(`/clientes/${clienteId}/whatsapp/formularios/${f.flowId}`, { method: 'DELETE' })); } catch (err) { avisar(err); }
    reload();
  };

  // La ventana se abre antes de pedir el link: si se abre después, el navegador la bloquea.
  const vistaPrevia = async (f) => {
    const ventana = window.open('', '_blank');
    try {
      const { url } = await api(`/clientes/${clienteId}/whatsapp/formularios/${f.flowId}/vista-previa`);
      if (ventana) ventana.location.href = url; else window.location.href = url;
    } catch (err) {
      ventana?.close();
      avisar(err);
    }
  };

  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} />;

  return (
    <>
      <PageHead icono="list" titulo="Formularios de WhatsApp" sub="Tus clientes completan datos sin salir del chat: un reclamo, una dirección de envío, un turno o una encuesta.">
        {data?.conectado && (
          <>
            <button type="button" className="btn btn-outline" onClick={reload} disabled={loading}><Icon name="refresh" /> Actualizar</button>
            <button type="button" className="btn btn-primary" onClick={() => setEditor('galeria')}><Icon name="plus" /> Nuevo formulario</button>
          </>
        )}
      </PageHead>

      <PageHelp titulo="¿Cómo funcionan los formularios?">
        <ul>
          <li>Armás el formulario con los campos que necesites y lo <strong>publicás</strong>. Publicado ya no se puede cambiar: si querés cambiarlo, lo duplicás.</li>
          <li>Lo mandás desde un chat (botón <strong>Formulario</strong>, dentro de las 24 h desde el último mensaje del cliente) o como botón de una <Link to="/plantillas">plantilla</Link>.</li>
          <li>El cliente lo completa adentro de WhatsApp. Las respuestas quedan acá y en el chat, y el bot le contesta.</li>
        </ul>
      </PageHelp>

      {!data ? (
        <div className="card plantillas-seccion"><span className="skeleton" style={{ width: '60%' }} /><br /><span className="skeleton" style={{ width: '40%', marginTop: '0.6rem' }} /></div>
      ) : !data.conectado ? (
        <div className="card plantillas-seccion">
          <Empty icono="list" titulo="Primero conectá tu WhatsApp">
            Los formularios viven en tu cuenta de WhatsApp Business. <Link to="/integraciones#whatsapp">Conectala en un click</Link>.
          </Empty>
        </div>
      ) : (
        <>
          {data.error && <div className="alert alert-warning">{data.error}</div>}
          <div className="links-toolbar">
            <div className="segmentado" role="radiogroup" aria-label="Ver">
              <button type="button" role="radio" aria-checked={ver === 'formularios'} className={ver === 'formularios' ? 'active' : ''} onClick={() => cambiarVista('formularios')}>Formularios</button>
              <button type="button" role="radio" aria-checked={ver === 'respuestas'} className={ver === 'respuestas' ? 'active' : ''} onClick={() => cambiarVista('respuestas')}>Respuestas</button>
            </div>
          </div>

          {ver === 'respuestas' ? (
            <Respuestas clienteId={clienteId} formularios={formularios} />
          ) : formularios.length === 0 ? (
            <div className="card plantillas-seccion">
              <Empty icono="list" titulo="Todavía no tenés formularios">
                Empezá con un modelo (reclamo, datos de envío, turno, encuesta) y adaptalo a tu negocio.
              </Empty>
            </div>
          ) : (
            <section className="card plantillas-seccion">
              <div className="plantillas-grid">
                {formularios.map(f => (
                  <TarjetaFormulario key={f.flowId} f={f}
                                     onEditar={() => setEditor({ flowId: f.flowId, datos: copia(f.definicion) })}
                                     onDuplicar={() => setEditor({ datos: { ...copia(f.definicion), nombre: `${f.definicion.nombre} (copia)`.slice(0, 60) } })}
                                     onPublicar={() => publicar(f)}
                                     onVistaPrevia={() => vistaPrevia(f)}
                                     onRespuestas={() => cambiarVista('respuestas', f.flowId)}
                                     onQuitar={() => quitar(f)} />
                ))}
              </div>
            </section>
          )}
        </>
      )}

      <Modal open={Boolean(editor)} onClose={() => setEditor(null)} wide>
        {editor === 'galeria' ? (
          <Galeria onElegir={m => setEditor({ datos: copia(m.datos) })} onCerrar={() => setEditor(null)} />
        ) : editor ? (
          <Editor clienteId={clienteId} flowId={editor.flowId} inicial={editor.datos}
                  onVolver={editor.flowId ? () => setEditor(null) : () => setEditor('galeria')}
                  onGuardado={() => { setEditor(null); reload(); }} />
        ) : null}
      </Modal>
    </>
  );
}

function TarjetaFormulario({ f, onEditar, onDuplicar, onPublicar, onVistaPrevia, onRespuestas, onQuitar }) {
  const estado = ESTADO[f.estado] || [f.estado, 'badge-neutral'];
  const d = f.definicion;
  return (
    <article className="plantilla">
      <div className="plantilla-head">
        <div>
          <strong>{f.nombre}</strong>
          <span>{d ? `${d.campos.length} ${d.campos.length === 1 ? 'campo' : 'campos'}` : 'Armado fuera de Ryu Hub'}{f.respuestas ? ` · ${f.respuestas} ${f.respuestas === 1 ? 'respuesta' : 'respuestas'}` : ''}</span>
        </div>
        <span className={`badge ${estado[1]}`}>{estado[0]}</span>
      </div>
      {d && (
        <div className="plantilla-burbuja">
          <p>{d.mensaje}</p>
        </div>
      )}
      {d && <div className="plantilla-botones"><span><Icon name="list" />{d.botonAbrir}</span></div>}
      {f.errores?.length > 0 && (
        <ul className="plantilla-motivo formulario-errores">{f.errores.slice(0, 3).map((e, i) => <li key={i}>{e}</li>)}</ul>
      )}
      <div className="plantilla-acciones formulario-acciones">
        {f.estado === 'DRAFT' && d && <button type="button" className="btn btn-outline btn-sm" onClick={onEditar}><Icon name="edit" /> Editar</button>}
        {f.estado === 'DRAFT' && !f.errores?.length && <button type="button" className="btn btn-primary btn-sm" onClick={onPublicar}><Icon name="send" /> Publicar</button>}
        {d && <button type="button" className="btn btn-outline btn-sm" onClick={onDuplicar}><Icon name="copy" /> Duplicar</button>}
        {f.estado !== 'DEPRECATED' && <button type="button" className="btn btn-outline btn-sm" onClick={onVistaPrevia}><Icon name="eye" /> Probar</button>}
        {f.respuestas > 0 && <button type="button" className="btn btn-outline btn-sm" onClick={onRespuestas}><Icon name="inbox" /> Respuestas</button>}
        {f.estado !== 'DEPRECATED' && (
          <button type="button" className="btn btn-danger-outline btn-sm" onClick={onQuitar}>
            <Icon name="trash" /> {f.estado === 'DRAFT' ? 'Borrar' : 'Dar de baja'}
          </button>
        )}
      </div>
    </article>
  );
}

function Galeria({ onElegir, onCerrar }) {
  return (
    <>
      <h3>Nuevo formulario</h3>
      <p className="field-hint" style={{ marginTop: '-0.5rem' }}>Elegí un modelo para empezar. Después lo cambiás como quieras.</p>
      <div className="plantillas-galeria">
        {MODELOS.map(m => (
          <button key={m.clave} type="button" className="plantillas-modelo" onClick={() => onElegir(m)}>
            <Icon name={m.icono} />
            <strong>{m.titulo}</strong>
            <span>{m.texto}</span>
          </button>
        ))}
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-outline" onClick={onCerrar}>Cancelar</button>
      </div>
    </>
  );
}

function Editor({ clienteId, flowId, inicial, onVolver, onGuardado }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const [f, setF] = useState(inicial);
  const [enviando, setEnviando] = useState(false);
  const cambiar = (campo, valor) => setF(x => ({ ...x, [campo]: valor }));
  const cambiarCampo = (i, campo, valor) => setF(x => ({ ...x, campos: x.campos.map((k, j) => (j === i ? { ...k, [campo]: valor } : k)) }));
  const mover = (i, d) => setF(x => {
    const campos = [...x.campos];
    [campos[i], campos[i + d]] = [campos[i + d], campos[i]];
    return { ...x, campos };
  });
  const cambiarTipo = (i, tipo) => setF(x => ({
    ...x,
    campos: x.campos.map((k, j) => (j !== i ? k : {
      ...k, tipo, etiqueta: k.etiqueta.slice(0, TIPOS[tipo].max),
      opciones: TIPOS[tipo].opciones ? (k.opciones?.length ? k.opciones : ['Opción 1', 'Opción 2']) : undefined,
    })),
  }));

  const guardar = async (publicar) => {
    if (publicar) {
      const ok = await confirmar({
        titulo: '¿Guardar y publicar?',
        mensaje: 'Publicado queda listo para mandar, pero ya no se puede cambiar (sí duplicarlo).',
        boton: 'Publicar',
      });
      if (!ok) return;
    }
    setEnviando(true);
    try {
      const body = { ...f, campos: f.campos.map(k => (TIPOS[k.tipo].opciones ? { ...k, opciones: (k.opciones || []).map(o => o.trim()).filter(Boolean) } : k)), publicar };
      const r = await api(flowId ? `/clientes/${clienteId}/whatsapp/formularios/${flowId}` : `/clientes/${clienteId}/whatsapp/formularios`, {
        method: flowId ? 'PUT' : 'POST',
        body,
      });
      avisar(r);
      onGuardado();
    } catch (err) {
      avisar(err);
      setEnviando(false);
    }
  };

  return (
    <Form onSubmit={e => guardar(e.nativeEvent?.submitter?.dataset.publicar === 'si')}>
      <h3>{flowId ? 'Editar formulario' : 'Nuevo formulario'}</h3>
      <div className="plantilla-editor">
        <div>
          <label>Nombre <span className="field-hint">(para reconocerlo vos; no lo ve el cliente)</span>
            <input type="text" required maxLength={60} value={f.nombre} onChange={e => cambiar('nombre', e.target.value)} />
          </label>
          <label>Para qué es
            <select value={f.categoria} onChange={e => cambiar('categoria', e.target.value)}>
              {CATEGORIAS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </label>
          <label>Título <span className="field-hint">(arriba del formulario)</span>
            <input type="text" required maxLength={30} value={f.titulo} onChange={e => cambiar('titulo', e.target.value)} />
          </label>
          <label>Introducción <span className="field-hint">(opcional)</span>
            <textarea rows={2} maxLength={500} value={f.intro} onChange={e => cambiar('intro', e.target.value)} />
          </label>

          <div className="formulario-campos">
            <span className="field-hint">Campos ({f.campos.length}/15)</span>
            {f.campos.map((k, i) => (
              <div key={i} className="formulario-campo">
                <div className="formulario-campo-fila">
                  <select value={k.tipo} onChange={e => cambiarTipo(i, e.target.value)} aria-label={`Tipo del campo ${i + 1}`}>
                    {Object.entries(TIPOS).map(([v, t]) => <option key={v} value={v}>{t.label}</option>)}
                  </select>
                  <input type="text" required maxLength={TIPOS[k.tipo].max} placeholder="Nombre del campo" value={k.etiqueta}
                         aria-label={`Nombre del campo ${i + 1}`} onChange={e => cambiarCampo(i, 'etiqueta', e.target.value)} />
                  <button type="button" className="icon-btn" aria-label="Subir" disabled={i === 0} onClick={() => mover(i, -1)}><Icon name="arrowUp" /></button>
                  <button type="button" className="icon-btn" aria-label="Quitar campo" disabled={f.campos.length === 1}
                          onClick={() => setF(x => ({ ...x, campos: x.campos.filter((_, j) => j !== i) }))}><Icon name="x" /></button>
                </div>
                {TIPOS[k.tipo].opciones && (
                  <label className="formulario-opciones">Opciones <span className="field-hint">(una por renglón, hasta 30 letras cada una)</span>
                    <textarea rows={3} value={(k.opciones || []).join('\n')} aria-label={`Opciones del campo ${i + 1}`}
                              onChange={e => cambiarCampo(i, 'opciones', e.target.value.split('\n'))} />
                  </label>
                )}
                <label className="check-row">
                  <input type="checkbox" checked={k.requerido} onChange={e => cambiarCampo(i, 'requerido', e.target.checked)} />
                  <span>Obligatorio</span>
                </label>
              </div>
            ))}
            {f.campos.length < 15 && (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setF(x => ({ ...x, campos: [...x.campos, c('texto', '')] }))}>
                <Icon name="plus" /> Agregar campo
              </button>
            )}
          </div>

          <label>Botón para enviar
            <input type="text" required maxLength={35} value={f.botonEnviar} onChange={e => cambiar('botonEnviar', e.target.value)} />
          </label>
          <label>Mensaje con el que se manda
            <textarea rows={2} required maxLength={1024} value={f.mensaje} onChange={e => cambiar('mensaje', e.target.value)} />
          </label>
          <label>Botón para abrirlo
            <input type="text" required maxLength={20} value={f.botonAbrir} onChange={e => cambiar('botonAbrir', e.target.value)} />
          </label>
        </div>

        <div className="plantilla-preview">
          <span className="field-hint">En el chat</span>
          <div className="plantilla-chat">
            <div className="plantilla-burbuja"><p>{f.mensaje || '…'}</p></div>
            <div className="plantilla-botones"><span><Icon name="list" />{f.botonAbrir || 'Completar'}</span></div>
          </div>
          <span className="field-hint">Al tocar el botón</span>
          <VistaFormulario f={f} />
        </div>
      </div>

      <div className="modal-actions">
        <button type="button" className="btn btn-outline" onClick={onVolver} disabled={enviando}><Icon name="arrowLeft" /> {flowId ? 'Cancelar' : 'Modelos'}</button>
        <button type="submit" className="btn btn-outline" disabled={enviando}><Icon name="save" /> Guardar borrador</button>
        <button type="submit" data-publicar="si" className="btn btn-primary" disabled={enviando}>
          {enviando ? <><span className="spinner spinner-sm" /> Guardando…</> : <><Icon name="send" /> Guardar y publicar</>}
        </button>
      </div>
    </Form>
  );
}

// Cómo se ve adentro de WhatsApp (aproximado).
function VistaFormulario({ f }) {
  return (
    <div className="formulario-vista">
      <div className="formulario-vista-titulo">{f.titulo || 'Título'}</div>
      <div className="formulario-vista-cuerpo">
        {f.intro && <p>{f.intro}</p>}
        {f.campos.map((k, i) => (
          <div key={i} className="formulario-vista-campo">
            <span>{k.etiqueta || 'Campo'}{!k.requerido && <small> (opcional)</small>}</span>
            {k.tipo === 'eleccion' || k.tipo === 'varias' ? (
              <ul>{(k.opciones || []).filter(o => o.trim()).map((o, j) => <li key={j}><i className={k.tipo === 'varias' ? 'cuadrado' : ''} />{o}</li>)}</ul>
            ) : (
              <div className="formulario-vista-input">
                {k.tipo === 'lista' ? 'Elegí una opción' : k.tipo === 'fecha' ? 'dd/mm/aaaa' : ''}
                {(k.tipo === 'lista' || k.tipo === 'fecha') && <Icon name={k.tipo === 'fecha' ? 'calendar' : 'arrowRight'} />}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="formulario-vista-boton">{f.botonEnviar || 'Enviar'}</div>
    </div>
  );
}

function Respuestas({ clienteId, formularios }) {
  const [params, setParams] = useSearchParams();
  const page = paginaDe(params);
  const flowId = params.get('formulario') || '';
  const q = new URLSearchParams({ pagina: String(page) });
  if (flowId) q.set('flowId', flowId);
  const { data, error, cambiando, reload } = useApi(`/clientes/${clienteId}/whatsapp/formularios-respuestas?${q}`);
  useEnVivo(['formulario'], reload);

  const filtrar = (v) => {
    const p = new URLSearchParams({ ver: 'respuestas' });
    if (v) p.set('formulario', v);
    setParams(p);
  };

  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} />;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.porPagina)) : 1;

  return (
    <section className="card">
      <CargaFlotante enTarjeta visible={cambiando} titulo="Buscando las respuestas" />
      <div className="tabla-toolbar formulario-filtro">
        <select value={flowId} onChange={e => filtrar(e.target.value)} aria-label="Formulario">
          <option value="">Todos los formularios</option>
          {formularios.filter(f => f.definicion).map(f => <option key={f.flowId} value={f.flowId}>{f.nombre}</option>)}
        </select>
        {data && <span className="field-hint">{data.total} {data.total === 1 ? 'respuesta' : 'respuestas'}</span>}
      </div>
      {!data ? <TablaCargando columnas={4} /> : data.filas.length === 0 ? (
        <Empty icono="inbox" titulo="Todavía no hay respuestas">Cuando alguien complete un formulario, aparece acá.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Fecha</th><th>Contacto</th><th>Formulario</th><th>Respuestas</th></tr></thead>
            <tbody>
              {data.filas.map(r => (
                <tr key={r.id}>
                  <td className="col-fecha"><CeldaFecha {...fechaDe(r.fecha)} /></td>
                  <td><Contacto clienteId={clienteId} userId={r.userId} nombre={r.contacto} /></td>
                  <td>{r.formulario}</td>
                  <td>
                    <dl className="formulario-respuesta">
                      {r.campos.map((k, i) => <div key={i}><dt>{k.etiqueta}</dt><dd>{k.valor}</dd></div>)}
                    </dl>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} totalPages={totalPages} />
    </section>
  );
}
