import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Form from '../components/Form.jsx';
import Modal from '../components/Modal.jsx';
import { Empty, ErrorCarga, PageHead, PageHelp, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { useClienteId } from '../lib/auth.jsx';
import { api, useApi } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';

// Plantillas de WhatsApp del Cliente (los mensajes que el negocio puede mandar
// primero, fuera de la ventana de 24 h). Se leen y crean directo en su cuenta de
// Meta (WABA). Ver docs/FUNCIONES.md › WhatsApp en un click.

const ESTADO = {
  APPROVED: ['Aprobada', 'badge-activo'],
  PENDING: ['En revisión', 'badge-pendiente'],
  IN_APPEAL: ['En revisión', 'badge-pendiente'],
  REJECTED: ['Rechazada', 'badge-inactivo'],
  PAUSED: ['Pausada', 'badge-pendiente'],
  DISABLED: ['Deshabilitada', 'badge-inactivo'],
};

const CATEGORIA = { MARKETING: 'Marketing', UTILITY: 'Utilidad', AUTHENTICATION: 'Autenticación' };

// Motivos de rechazo de Meta, en criollo.
const MOTIVO = {
  INVALID_FORMAT: 'El formato no es válido (revisá las variables y los ejemplos).',
  ABUSIVE_CONTENT: 'Meta consideró que el contenido no está permitido.',
  TAG_CONTENT_MISMATCH: 'La categoría no coincide con el mensaje: si vende o promociona, va como Marketing.',
  PROMOTIONAL: 'Es promocional: creala como Marketing.',
  INCORRECT_CATEGORY: 'La categoría no coincide con el mensaje.',
  SCAM: 'Meta lo marcó como posible estafa.',
};

// Puntos de partida de la galería. Las variables nunca al principio ni al final
// (Meta las rechaza) y con un ejemplo cada una.
const MODELOS = [
  {
    clave: 'promo', icono: 'megaphone', titulo: 'Promoción', texto: 'Un descuento o una oferta por tiempo limitado.',
    datos: {
      nombre: 'promo_descuento', categoria: 'MARKETING',
      cuerpo: '¡Hola {{1}}! 🎉 Esta semana tenés {{2}} de descuento en toda la tienda. ¿Querés que te mostremos lo nuevo?',
      ejemplos: ['María', '20%'], botones: [{ tipo: 'QUICK_REPLY', texto: 'Quiero ver' }],
    },
  },
  {
    clave: 'novedad', icono: 'sparkles', titulo: 'Lanzamiento', texto: 'Contale a tus clientes que llegó algo nuevo.',
    datos: {
      nombre: 'lanzamiento', categoria: 'MARKETING',
      cuerpo: '¡Hola {{1}}! Llegó {{2}} a la tienda y pensamos que te puede gustar. Respondé este mensaje y te contamos todo.',
      ejemplos: ['María', 'la nueva colección de invierno'], botones: [],
    },
  },
  {
    clave: 'volver', icono: 'userPlus', titulo: 'Te extrañamos', texto: 'Para clientes que hace rato no compran.',
    datos: {
      nombre: 'te_extranamos', categoria: 'MARKETING',
      cuerpo: '¡Hola {{1}}! Hace un tiempo que no te vemos por acá. Tenemos novedades que te pueden gustar: respondé este mensaje y te mostramos.',
      ejemplos: ['María'], botones: [{ tipo: 'QUICK_REPLY', texto: 'Mostrame' }],
    },
  },
  {
    clave: 'pago', icono: 'wallet', titulo: 'Recordatorio de pago', texto: 'Un pedido que quedó sin pagar.',
    datos: {
      nombre: 'recordatorio_pago', categoria: 'UTILITY',
      cuerpo: 'Hola {{1}}, tu pedido {{2}} sigue pendiente de pago. Si ya lo pagaste, no hace falta que hagas nada.',
      ejemplos: ['María', '#1024'], botones: [],
    },
  },
  {
    clave: 'blanco', icono: 'edit', titulo: 'En blanco', texto: 'Escribila desde cero.',
    datos: { nombre: '', categoria: 'MARKETING', cuerpo: '', ejemplos: [], botones: [] },
  },
];

const variablesDe = cuerpo => [...new Set([...String(cuerpo).matchAll(/\{\{(\d+)\}\}/g)].map(m => Number(m[1])))].sort((a, b) => a - b);

export default function Plantillas() {
  useTitulo('Plantillas');
  const clienteId = useClienteId();
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const { data, error, loading, reload } = useApi(`/clientes/${clienteId}/whatsapp/plantillas`);
  const [nueva, setNueva] = useState(null); // null | 'galeria' | datos del formulario
  const [creandoSistema, setCreandoSistema] = useState(false);
  // Meta aprobó o rechazó una plantilla (el bot reenvía el aviso): se refresca sola.
  useEnVivo(['plantilla'], reload);

  const plantillas = useMemo(() => data?.plantillas || [], [data]);
  const sistema = data?.sistema || [];
  const nombresSistema = new Set(sistema.map(s => s.nombre));
  const propias = plantillas.filter(p => !nombresSistema.has(p.nombre));
  const faltanSistema = data?.conectado && !data.error && sistema.some(s => !plantillas.some(p => p.nombre === s.nombre));

  const crearSistema = async () => {
    setCreandoSistema(true);
    try { avisar(await api(`/clientes/${clienteId}/whatsapp/plantillas/sistema`, { method: 'POST' })); } catch (err) { avisar(err); }
    setCreandoSistema(false);
    reload();
  };

  const borrar = async (p) => {
    const ok = await confirmar({
      titulo: '¿Borrar plantilla?',
      mensaje: `Se borra «${p.nombre}» de tu cuenta de WhatsApp. Meta no deja volver a usar ese nombre por 4 semanas.`,
      boton: 'Borrar',
    });
    if (!ok) return;
    try { avisar(await api(`/clientes/${clienteId}/whatsapp/plantillas/${encodeURIComponent(p.nombre)}`, { method: 'DELETE' })); } catch (err) { avisar(err); }
    reload();
  };

  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} />;

  return (
    <>
      <PageHead icono="fileText" titulo="Plantillas de WhatsApp" sub="Los mensajes que tu negocio puede mandar primero, por ejemplo una promo o un aviso de compra. Meta las revisa antes de que se puedan usar.">
        {data?.conectado && (
          <>
            <button type="button" className="btn btn-outline" onClick={reload} disabled={loading}><Icon name="refresh" /> Actualizar</button>
            <button type="button" className="btn btn-primary" onClick={() => setNueva('galeria')}><Icon name="plus" /> Nueva plantilla</button>
          </>
        )}
      </PageHead>

      <PageHelp titulo="¿Cómo funcionan las plantillas?">
        <ul>
          <li>Cuando un cliente te escribe, el bot le responde libremente durante 24 h. Para escribirle <strong>vos primero</strong> (o pasadas las 24 h), WhatsApp exige una plantilla aprobada.</li>
          <li><strong>Utilidad</strong>: avisos de algo que el cliente hizo (su compra, su envío, un pago). <strong>Marketing</strong>: promos, novedades y todo lo que busque vender. Meta cobra distinto cada una.</li>
          <li>Las <strong>variables</strong> <code>{'{{1}}'}</code>, <code>{'{{2}}'}</code> se reemplazan al mandar (el nombre del cliente, un link…). Meta pide un ejemplo de cada una.</li>
          <li>La revisión suele tardar minutos. Tocá <strong>Actualizar</strong> para ver el estado.</li>
        </ul>
      </PageHelp>

      {!data ? (
        <div className="card plantillas-seccion"><span className="skeleton" style={{ width: '60%' }} /><br /><span className="skeleton" style={{ width: '40%', marginTop: '0.6rem' }} /></div>
      ) : !data.conectado ? (
        <div className="card plantillas-seccion">
          <Empty icono="message" titulo="Primero conectá tu WhatsApp">
            Las plantillas viven en tu cuenta de WhatsApp Business. <Link to="/integraciones#whatsapp">Conectala en un click</Link> y creamos solas las que usa el sistema.
          </Empty>
        </div>
      ) : (
        <>
          {data.error && <div className="alert alert-warning">{data.error}</div>}

          <section className="card plantillas-seccion">
            <div className="plantillas-seccion-head">
              <div>
                <h2>Del sistema</h2>
                <p>Las usa el portal para avisos automáticos. Se crearon solas al conectar tu WhatsApp.</p>
              </div>
              {faltanSistema && (
                <button type="button" className="btn btn-primary btn-sm" onClick={crearSistema} disabled={creandoSistema}>
                  {creandoSistema ? <><span className="spinner spinner-sm" /> Creando…</> : <><Icon name="plus" /> Crear las que faltan</>}
                </button>
              )}
            </div>
            <div className="plantillas-grid">
              {sistema.map((s) => {
                const p = plantillas.find(x => x.nombre === s.nombre);
                return <TarjetaPlantilla key={s.nombre} p={p || { nombre: s.nombre, cuerpo: s.cuerpo, categoria: s.categoria }} titulo={s.titulo} uso={s.uso} falta={!p} />;
              })}
            </div>
          </section>

          <section className="card plantillas-seccion">
            <div className="plantillas-seccion-head">
              <div>
                <h2>Tus plantillas</h2>
                <p>Promos, novedades y avisos propios.</p>
              </div>
            </div>
            {propias.length === 0 ? (
              <Empty icono="fileText" titulo="Todavía no creaste plantillas">
                Empezá con un modelo (promo, lanzamiento, recordatorio) y adaptalo a tu negocio.
              </Empty>
            ) : (
              <div className="plantillas-grid">
                {propias.map(p => <TarjetaPlantilla key={`${p.nombre}-${p.idioma}`} p={p} onBorrar={() => borrar(p)} />)}
              </div>
            )}
          </section>
        </>
      )}

      <Modal open={Boolean(nueva)} onClose={() => setNueva(null)} wide>
        {nueva === 'galeria' ? (
          <Galeria onElegir={m => setNueva({ ...m.datos, ejemplos: [...m.datos.ejemplos], botones: m.datos.botones.map(b => ({ ...b })) })} onCerrar={() => setNueva(null)} />
        ) : nueva ? (
          <Editor clienteId={clienteId} inicial={nueva} onVolver={() => setNueva('galeria')}
                  onCreada={() => { setNueva(null); reload(); }} />
        ) : null}
      </Modal>
    </>
  );
}

function TarjetaPlantilla({ p, titulo, uso, falta, onBorrar }) {
  const estado = ESTADO[p.estado];
  return (
    <article className="plantilla">
      <div className="plantilla-head">
        <div>
          <strong>{titulo || p.nombre}</strong>
          <span>{titulo ? p.nombre : CATEGORIA[p.categoria] || p.categoria}</span>
        </div>
        {falta ? <span className="badge badge-neutral">Falta crear</span>
          : estado ? <span className={`badge ${estado[1]}`}>{estado[0]}</span>
          : <span className="badge badge-neutral">{p.estado}</span>}
      </div>
      {uso && <p className="plantilla-uso">{uso}</p>}
      <div className="plantilla-burbuja">
        {p.encabezado && <strong>{p.encabezado}</strong>}
        <Resaltado texto={p.cuerpo} />
        {p.pie && <small>{p.pie}</small>}
      </div>
      {p.botones?.length > 0 && (
        <div className="plantilla-botones">{p.botones.map((b, i) => <span key={i}><IconoBoton tipo={b.tipo} />{b.texto}</span>)}</div>
      )}
      {p.estado === 'REJECTED' && (
        <p className="plantilla-motivo">{MOTIVO[p.motivo] || 'Meta no la aprobó. Probá cambiar el texto o la categoría y creala con otro nombre.'}</p>
      )}
      {onBorrar && (
        <div className="plantilla-acciones">
          <button type="button" className="btn btn-danger-outline btn-sm" onClick={onBorrar}><Icon name="trash" /> Borrar</button>
        </div>
      )}
    </article>
  );
}

function IconoBoton({ tipo }) {
  if (tipo === 'URL') return <Icon name="externalLink" />;
  if (tipo === 'FLOW') return <Icon name="list" />;
  return null;
}

// Muestra el texto con las variables {{n}} (o sus ejemplos) resaltadas.
function Resaltado({ texto, ejemplos }) {
  const partes = String(texto || '').split(/(\{\{\d+\}\})/g);
  return (
    <p>
      {partes.map((parte, i) => {
        const m = parte.match(/^\{\{(\d+)\}\}$/);
        if (!m) return parte;
        const ejemplo = ejemplos?.[Number(m[1]) - 1];
        return <mark key={i}>{ejemplo || parte}</mark>;
      })}
    </p>
  );
}

function Galeria({ onElegir, onCerrar }) {
  return (
    <>
      <h3>Nueva plantilla</h3>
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

function Editor({ clienteId, inicial, onVolver, onCreada }) {
  const avisar = useAvisar();
  const [f, setF] = useState(inicial);
  const [enviando, setEnviando] = useState(false);
  const cuerpoRef = useRef(null);
  const { data: pub } = useApi(`/clientes/${clienteId}/whatsapp/formularios/publicados`);
  const formularios = pub?.formularios || [];
  const conFormulario = f.botones.some(b => b.tipo === 'FLOW');
  const vars = variablesDe(f.cuerpo);
  const cambiar = (campo, valor) => setF(x => ({ ...x, [campo]: valor }));

  const agregarVariable = () => {
    const n = (vars[vars.length - 1] || 0) + 1;
    const el = cuerpoRef.current;
    const pos = el ? el.selectionStart : f.cuerpo.length;
    cambiar('cuerpo', `${f.cuerpo.slice(0, pos)}{{${n}}}${f.cuerpo.slice(pos)}`);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const fin = pos + `{{${n}}}`.length;
      el.setSelectionRange(fin, fin);
    });
  };

  const cambiarBoton = (i, campo, valor) => setF(x => ({ ...x, botones: x.botones.map((b, j) => (j === i ? { ...b, [campo]: valor } : b)) }));

  const enviar = async () => {
    setEnviando(true);
    try {
      const r = await api(`/clientes/${clienteId}/whatsapp/plantillas`, {
        method: 'POST',
        body: { ...f, ejemplos: vars.map((_, i) => f.ejemplos[i] || ''), idioma: 'es_AR' },
      });
      avisar(r);
      onCreada();
    } catch (err) {
      avisar(err);
      setEnviando(false);
    }
  };

  return (
    <Form onSubmit={enviar}>
      <h3>Nueva plantilla</h3>
      <div className="plantilla-editor">
        <div>
          <label>Nombre <span className="field-hint">(minúsculas y guiones bajos; no lo ve el cliente)</span>
            <input type="text" required maxLength={60} pattern="[a-z0-9_]+" value={f.nombre} autoComplete="off" spellCheck="false"
                   onChange={e => cambiar('nombre', e.target.value.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, ''))} />
          </label>
          <label>Tipo
            <select value={f.categoria} onChange={e => cambiar('categoria', e.target.value)}>
              <option value="MARKETING">Marketing (promos, novedades, ventas)</option>
              <option value="UTILITY">Utilidad (avisos de una compra, pago o envío)</option>
            </select>
          </label>
          <label>Título <span className="field-hint">(opcional, en negrita arriba)</span>
            <input type="text" maxLength={60} value={f.encabezado || ''} onChange={e => cambiar('encabezado', e.target.value)} />
          </label>
          <label>Mensaje
            <textarea ref={cuerpoRef} required rows={5} maxLength={1024} value={f.cuerpo} onChange={e => cambiar('cuerpo', e.target.value)} />
          </label>
          <div className="plantilla-variables">
            <button type="button" className="btn btn-outline btn-sm" onClick={agregarVariable}><Icon name="plus" /> Agregar variable</button>
            <span className="field-hint">{f.cuerpo.length}/1024 · No puede empezar ni terminar con una variable.</span>
          </div>
          {vars.map((n, i) => (
            <label key={n}>{`Ejemplo para {{${n}}}`}
              <input type="text" required maxLength={200} value={f.ejemplos[i] || ''}
                     placeholder={i === 0 ? 'Ej: María' : 'Ej: 20%'}
                     onChange={e => setF(x => { const ej = [...x.ejemplos]; ej[i] = e.target.value; return { ...x, ejemplos: ej }; })} />
            </label>
          ))}
          <label>Pie <span className="field-hint">(opcional, texto chico abajo)</span>
            <input type="text" maxLength={60} value={f.pie || ''} onChange={e => cambiar('pie', e.target.value)} />
          </label>

          <div className="plantilla-botones-form">
            <span className="field-hint">Botones (opcional, hasta 3). El de formulario va solo.</span>
            {f.botones.map((b, i) => (
              <div key={i} className="plantilla-boton-fila">
                <select value={b.tipo} onChange={e => cambiarBoton(i, 'tipo', e.target.value)} aria-label="Tipo de botón">
                  <option value="QUICK_REPLY">Respuesta</option>
                  <option value="URL">Link</option>
                  {(formularios.length > 0 || b.tipo === 'FLOW') && f.botones.length === 1 && <option value="FLOW">Formulario</option>}
                </select>
                <input type="text" required maxLength={25} placeholder="Texto del botón" value={b.texto} aria-label="Texto del botón"
                       onChange={e => cambiarBoton(i, 'texto', e.target.value)} />
                {b.tipo === 'URL' && (
                  <input type="url" required placeholder="https://mitienda.com" value={b.url || ''} aria-label="Link del botón"
                         onChange={e => cambiarBoton(i, 'url', e.target.value)} />
                )}
                {b.tipo === 'FLOW' && (
                  <select required className="plantilla-boton-flow" value={b.flowId || ''} aria-label="Formulario que abre" onChange={e => cambiarBoton(i, 'flowId', e.target.value)}>
                    <option value="">Elegí el formulario…</option>
                    {formularios.map(x => <option key={x.flowId} value={x.flowId}>{x.nombre}</option>)}
                  </select>
                )}
                <button type="button" className="icon-btn" aria-label="Quitar botón"
                        onClick={() => setF(x => ({ ...x, botones: x.botones.filter((_, j) => j !== i) }))}><Icon name="x" /></button>
              </div>
            ))}
            {f.botones.length < 3 && !conFormulario && (
              <button type="button" className="btn btn-outline btn-sm"
                      onClick={() => setF(x => ({ ...x, botones: [...x.botones, { tipo: 'QUICK_REPLY', texto: '' }] }))}>
                <Icon name="plus" /> Agregar botón
              </button>
            )}
          </div>
        </div>

        <div className="plantilla-preview">
          <span className="field-hint">Así lo ve tu cliente</span>
          <div className="plantilla-chat">
            <div className="plantilla-burbuja">
              {f.encabezado && <strong>{f.encabezado}</strong>}
              {f.cuerpo ? <Resaltado texto={f.cuerpo} ejemplos={f.ejemplos} /> : <p className="field-hint">Escribí el mensaje…</p>}
              {f.pie && <small>{f.pie}</small>}
            </div>
            {f.botones.filter(b => b.texto).length > 0 && (
              <div className="plantilla-botones">
                {f.botones.filter(b => b.texto).map((b, i) => <span key={i}><IconoBoton tipo={b.tipo} />{b.texto}</span>)}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="modal-actions">
        <button type="button" className="btn btn-outline" onClick={onVolver} disabled={enviando}><Icon name="arrowLeft" /> Modelos</button>
        <button type="submit" className="btn btn-primary" disabled={enviando}>
          {enviando ? <><span className="spinner spinner-sm" /> Enviando…</> : <><Icon name="send" /> Mandar a revisión</>}
        </button>
      </div>
    </Form>
  );
}
