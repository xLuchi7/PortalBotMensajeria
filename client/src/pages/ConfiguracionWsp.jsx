import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Desplegable from '../components/Desplegable.jsx';
import { Burbuja, Telefono } from '../components/PlantillaVista.jsx';
import { useCliente } from '../components/Layout.jsx';
import { ErrorCarga, PageHead, tituloPagina } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { useAuth, useClienteId } from '../lib/auth.jsx';
import { api, useApi } from '../lib/api.js';
import { nivelDe, puedeVerPantalla, EDITAR } from '../lib/permisos.js';
import Plantillas from './Plantillas.jsx';
import Formularios from './Formularios.jsx';

// Configuración WSP (como la de AguirreSRL, pensada para una tienda online): cuatro solapas.
// Menú de bienvenida (Clientes.menuBienvenida, lo manda el bot: Bot_Mensajeria menuService), Plantillas y
// Formularios (las pantallas de siempre, embebidas sin cambios) y Mensaje de derivación (Clientes.mensajeDerivacion).
// Ver docs/FUNCIONES.md › Configuración WSP.

const SOLAPAS = [
  { clave: 'menu', texto: 'Menú de bienvenida', icono: 'list', sub: 'Lo primero que recibe el cliente cuando escribe: el saludo y la lista de opciones.' },
  { clave: 'plantillas', texto: 'Plantillas', icono: 'fileText', sub: 'Mensajes armados para escribirle vos primero al cliente: avisos y promociones. WhatsApp los revisa antes de poder usarlos.' },
  { clave: 'formularios', texto: 'Formularios', icono: 'grid', sub: 'Pantallitas que el cliente completa sin salir del chat: una consulta, un cambio, una dirección de envío o una encuesta.' },
  { clave: 'derivacion', texto: 'Mensaje de derivación', icono: 'headset', sub: 'Lo que el asistente le dice al cliente cuando le pasa la charla a una persona del equipo.' },
];

// Lo que pasa al tocar una opción (mismas acciones que entiende el bot; las de pasajes no se ofrecen).
const ACCIONES = [
  { valor: 'bot', texto: 'La responde el asistente', detalle: 'Toma la opción como consulta y contesta con tu catálogo, tus pedidos y lo que sabe del negocio.' },
  { valor: 'texto', texto: 'Responde un texto fijo', detalle: 'Siempre el mismo mensaje, sin pasar por el asistente.' },
  { valor: 'escribir', texto: 'Espera que escriba', detalle: 'No responde nada: el cliente escribe su consulta y la contesta el asistente.' },
  { valor: 'humano', texto: 'La pasa a una persona', detalle: 'Le avisa al equipo y el chat queda en Atención Humana.' },
];
const ACCION_PASAJES = { compra: 'Compra online (pasajes)', mi_pasaje: 'Mi pasaje (pasajes)', confirmar_fecha: 'Confirmar fecha (pasajes)' };
const TIPOS_HUMANO = [
  { valor: 'pide_persona', texto: 'Quiere hablar con alguien' },
  { valor: 'reclamo', texto: 'Es un reclamo o un cambio' },
  { valor: 'accion_equipo', texto: 'El equipo tiene que hacer algo' },
];
const EMOJIS = ['👋', '😊', '🙌', '✨', '🛒', '🛍️', '📦', '⚠️', '🚚', '💳', '🔄', '🎁', '🏷️', '💬', '🙋', '⭐', '👇', '❤️'];
const LIMITE = { texto: 1000, boton: 20, pie: 60, titulo: 24, descripcion: 72, respuesta: 1000, opciones: 10 };

const nuevoId = () => `op${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// Menú de una tienda online (ropa, deco, hogar): lo que más pregunta quien compra por WhatsApp.
// Envíos, pagos y productos los contesta el asistente con lo que sabe del negocio (nada de datos inventados en un texto fijo).
function modeloTienda(negocio) {
  return {
    activo: true,
    texto: `¡Hola, {saludo}! 👋 Te damos la bienvenida a *${negocio || 'nuestra tienda'}* 🛍️\n\nElegí en qué te ayudamos o escribinos tu consulta 👇`,
    boton: 'Ver opciones',
    pie: 'Escribí MENU para volver a verlo',
    opciones: [
      // Comprar: el asistente manda una foto de cada producto disponible con su descripción y arma el pedido
      // (ver_productos_disponibles con paraComprar, herramientasBotService); después, el link de compra.
      { id: 'comprar', titulo: '🛒 Comprar', descripcion: 'Realizar compra', accion: 'bot', respuesta: '', tipo: 'pide_persona' },
      { id: 'pedido', titulo: '📦 Seguir mi pedido', descripcion: 'Dónde está mi compra', accion: 'bot', respuesta: '', tipo: 'pide_persona' },
      { id: 'envios', titulo: '🚚 Envíos y retiros', descripcion: 'Zonas, costos y tiempos de entrega', accion: 'bot', respuesta: '', tipo: 'pide_persona' },
      { id: 'pagos', titulo: '💳 Formas de pago', descripcion: 'Tarjetas, transferencia y cuotas', accion: 'bot', respuesta: '', tipo: 'pide_persona' },
      // WhatsApp corta el título en 24 caracteres (el emoji cuenta 2 o 3): por eso no va «Devoluciones y reclamos» entero.
      { id: 'reclamos', titulo: '⚠️ Devolución y reclamo', descripcion: 'Devoluciones, reclamos o un producto fallado', accion: 'humano', tipo: 'reclamo',
        respuesta: '¡Te ayudamos con eso! 🙌 Contanos tu número de pedido y qué pasó; alguien del equipo te escribe por acá en breve.' },
      { id: 'consulta', titulo: '💬 Consultame', descripcion: 'Cualquier cosa, te respondo al toque', accion: 'texto', tipo: 'pide_persona',
        respuesta: '¡Dale! 😊 Contame qué necesitás y te ayudo.' },
    ],
  };
}

const MENU_VACIO = { activo: false, texto: '', boton: 'Ver opciones', pie: '', opciones: [] };
const DERIVACION_MODELO = '¡Gracias, {nombre}! 🙌 Ya le pasamos tu consulta a {usuario}, que te escribe por acá en un ratito para terminar tu compra.';

function saludoDeAhora() {
  const h = new Date().getHours();
  return h >= 5 && h < 12 ? 'buen día' : h >= 12 && h < 20 ? 'buenas tardes' : 'buenas noches';
}

export default function ConfiguracionWsp() {
  const clienteId = useClienteId();
  const { permisos } = useAuth();
  const [solapa, setSolapa] = useState(() => {
    const s = new URLSearchParams(window.location.search).get('solapa');
    return SOLAPAS.some(x => x.clave === s) ? s : 'menu';
  });
  const actual = SOLAPAS.find(s => s.clave === solapa);
  const puedeEditar = nivelDe(permisos, 'ia') >= EDITAR;
  const { data, error, reload } = useApi(`/clientes/${clienteId}/wsp-config`);

  // Plantillas y Formularios ponen su título al montarse: el de esta pantalla manda (corre después).
  useEffect(() => { document.title = tituloPagina(`Configuración WSP · ${actual.texto}`); }, [actual]);

  return (
    <>
      <PageHead icono="messages" titulo="Configuración WhatsApp" sub={actual.sub} />

      <nav className="cw-solapas" role="tablist" aria-label="Secciones de la configuración de WhatsApp">
        {SOLAPAS.map(s => (
          <button key={s.clave} type="button" role="tab" aria-selected={solapa === s.clave}
                  className={`cw-solapa ${solapa === s.clave ? 'is-activa' : ''}`} onClick={() => setSolapa(s.clave)}>
            <Icon name={s.icono} /> {s.texto}
          </button>
        ))}
      </nav>

      <div className="cw-panel" role="tabpanel">
        {solapa === 'menu' && (
          error && !data ? <ErrorCarga error={error} onReintentar={reload} />
            : <PanelMenu data={data} clienteId={clienteId} puedeEditar={puedeEditar} onGuardado={reload} />
        )}
        {solapa === 'plantillas' && (
          puedeVerPantalla(permisos, 'plantillas')
            ? <div className="cw-embebido"><Plantillas /></div>
            : <SinPermiso que="las plantillas" />
        )}
        {solapa === 'formularios' && (
          puedeVerPantalla(permisos, 'formularios')
            ? <div className="cw-embebido"><Formularios /></div>
            : <SinPermiso que="los formularios" />
        )}
        {solapa === 'derivacion' && (
          error && !data ? <ErrorCarga error={error} onReintentar={reload} />
            : <PanelDerivacion data={data} clienteId={clienteId} puedeEditar={puedeEditar} onGuardado={reload} />
        )}
      </div>
    </>
  );
}

function SinPermiso({ que }) {
  return <div className="alert alert-info"><Icon name="lock" /> Tu perfil no tiene acceso a {que}. Pedíselo a quien administra el portal.</div>;
}

// ── Menú de bienvenida ──────────────────────────────────────────────────────
function PanelMenu({ data, clienteId, puedeEditar, onGuardado }) {
  const { cliente } = useCliente();
  const negocio = cliente?.razonSocial;
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const guardado = useMemo(() => (data ? { ...MENU_VACIO, ...(data.menu || {}) } : null), [data]);
  const [menu, setMenu] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [vista, setVista] = useState('saludo'); // saludo | lista
  const [abierta, setAbierta] = useState(null); // id de la opción que se está editando
  const [verEditor, setVerEditor] = useState(false); // con el menú apagado, armarlo sin prenderlo
  const textoRef = useRef(null);

  useEffect(() => { if (guardado) setMenu(guardado); }, [guardado]);

  if (!menu) {
    return (
      <div className="cw-menu-layout">
        <div className="card cw-tarjeta"><span className="skeleton" style={{ width: '60%' }} /><span className="skeleton" style={{ width: '90%' }} /></div>
        <div className="card cw-tarjeta"><span className="skeleton" style={{ width: '40%' }} /></div>
      </div>
    );
  }

  const sucio = JSON.stringify(menu) !== JSON.stringify(guardado);
  const vacio = !guardado.opciones.length && !guardado.texto;
  const cambiar = cambios => setMenu(m => ({ ...m, ...cambios }));
  const cambiarOpcion = (id, cambios) => setMenu(m => ({ ...m, opciones: m.opciones.map(o => (o.id === id ? { ...o, ...cambios } : o)) }));
  const mover = (i, d) => setMenu(m => {
    const op = [...m.opciones];
    [op[i], op[i + d]] = [op[i + d], op[i]];
    return { ...m, opciones: op };
  });
  const quitar = async o => {
    if (!(await confirmar({ titulo: '¿Quitar la opción?', mensaje: `«${o.titulo || 'Sin título'}» deja de aparecer en la lista cuando guardes.`, boton: 'Quitar' }))) return;
    setMenu(m => ({ ...m, opciones: m.opciones.filter(x => x.id !== o.id) }));
  };
  const agregar = () => {
    const id = nuevoId();
    setMenu(m => ({ ...m, opciones: [...m.opciones, { id, titulo: '', descripcion: '', accion: 'bot', respuesta: '', tipo: 'pide_persona' }] }));
    setAbierta(id);
    setVista('lista');
  };

  const guardar = async siguiente => {
    setGuardando(true);
    try {
      const r = await api(`/clientes/${clienteId}/wsp-config/menu`, { method: 'PUT', body: { menu: siguiente } });
      avisar(r);
      onGuardado();
    } catch (err) {
      avisar(err);
    } finally {
      setGuardando(false);
    }
  };

  // El interruptor guarda solo. Prenderlo por primera vez arranca con el menú de tienda.
  const alternar = () => {
    if (menu.activo) return guardar({ ...menu, activo: false });
    const base = menu.opciones.length && menu.texto ? menu : modeloTienda(negocio);
    setMenu({ ...base, activo: true });
    return guardar({ ...base, activo: true });
  };

  const usarModelo = async () => {
    if (menu.opciones.length && !(await confirmar({ titulo: '¿Usar el menú de tienda?', mensaje: 'Reemplaza el saludo y las opciones por las de una tienda online. Lo ves antes de guardar.', boton: 'Usar el modelo' }))) return;
    setMenu(m => ({ ...modeloTienda(negocio), activo: m.activo }));
  };

  const insertar = valor => {
    const el = textoRef.current;
    const t = menu.texto;
    const ini = el ? el.selectionStart : t.length;
    const fin = el ? el.selectionEnd : t.length;
    const nuevo = valor === '*' ? `${t.slice(0, ini)}*${t.slice(ini, fin) || 'texto'}*${t.slice(fin)}` : t.slice(0, ini) + valor + t.slice(fin);
    cambiar({ texto: nuevo.slice(0, LIMITE.texto) });
    requestAnimationFrame(() => { el?.focus(); const p = ini + valor.length; el?.setSelectionRange(p, p); });
  };

  const editorVisible = menu.activo || verEditor;

  return (
    <div className="cw-menu">
      <div className={`card cw-estado ${menu.activo ? 'is-on' : 'is-off'}`}>
        <span className="cw-estado-icono"><Icon name={menu.activo ? 'list' : 'messages'} /></span>
        <div className="cw-estado-texto">
          <strong>{menu.activo ? 'El menú de bienvenida está prendido' : 'El menú de bienvenida está apagado'}</strong>
          <small>
            {menu.activo
              ? 'Cuando alguien saluda o escribe por primera vez, recibe tu saludo con el botón para ver las opciones. Si arranca preguntando por un producto, el asistente le contesta directo.'
              : 'El asistente arranca a responder como lo haría una persona del equipo: lee lo que escribe el cliente y le contesta, sin lista de opciones.'}
          </small>
        </div>
        <span className="cw-estado-switch">
          <span>{menu.activo ? 'Prendido' : 'Apagado'}</span>
          <button type="button" role="switch" aria-checked={menu.activo} className="mini-switch" disabled={!puedeEditar || guardando}
                  aria-label={menu.activo ? 'Apagar el menú de bienvenida' : 'Prender el menú de bienvenida'} onClick={alternar}>
            <span />
          </button>
        </span>
      </div>

      {!menu.activo && (
        <div className="cw-menu-layout">
          <div className="card cw-tarjeta cw-humano">
            <h3><Icon name="messages" /> Sin menú, la charla es natural</h3>
            <ul>
              <li>El primer mensaje del cliente lo contesta el asistente directamente, con el tono de tu negocio.</li>
              <li>Si pregunta por un producto, le muestra precio y stock de tu catálogo; si pregunta por su compra, busca el pedido.</li>
              <li>Cuando hace falta una persona (un reclamo, un cambio, algo que no sabe), lo pasa a Atención Humana.</li>
            </ul>
            <p className="field-hint">Te conviene el menú si muchos clientes escriben solo «hola» y no saben qué preguntar: los ordena desde el primer mensaje.</p>
            {!verEditor && (
              <button type="button" className="btn btn-outline" onClick={() => { if (vacio) setMenu(m => ({ ...modeloTienda(negocio), activo: m.activo })); setVerEditor(true); }}>
                <Icon name="edit" /> {vacio ? 'Armar el menú sin prenderlo' : 'Ver y cambiar el menú'}
              </button>
            )}
          </div>
          {!verEditor && (
            <aside className="cw-vista">
              <Telefono negocio={negocio}>
                <div className="cw-msj-cliente">Hola! tienen el vestido lino en talle M? 😊</div>
                <Burbuja p={{ cuerpo: `¡Hola, ${saludoDeAhora()}! 😊 Sí, el *Vestido Lino* lo tenemos en talle M, en crudo y negro. ¿Querés que te pase el link para comprarlo?` }} />
              </Telefono>
              <p className="cw-vista-nota">Ejemplo: así responde el asistente sin menú.</p>
            </aside>
          )}
        </div>
      )}

      {editorVisible && (
        <div className="cw-menu-layout">
          <div className="cw-editor">
            <section className="card cw-tarjeta" onMouseEnter={() => setVista('saludo')}>
              <header className="cw-tarjeta-head">
                <span className="cw-paso">1</span>
                <div><h3>El saludo</h3><p>Lo primero que recibe el cliente cuando escribe.</p></div>
              </header>
              <label htmlFor="cw-texto">Mensaje</label>
              <div className="cw-barra-texto">
                <button type="button" className="btn btn-outline btn-sm" onMouseDown={e => e.preventDefault()} onClick={() => insertar('{saludo}')} disabled={!puedeEditar}
                        title="Se cambia por «buen día», «buenas tardes» o «buenas noches» según la hora"><Icon name="clock" /> Saludo según la hora</button>
                <button type="button" className="btn btn-outline btn-sm" onMouseDown={e => e.preventDefault()} onClick={() => insertar('*')} disabled={!puedeEditar}
                        title="Marcá unas palabras y tocá acá para ponerlas en negrita"><b>B</b> Negrita</button>
                <span className="cw-emojis">
                  {EMOJIS.map(e => <button key={e} type="button" onMouseDown={ev => ev.preventDefault()} onClick={() => insertar(e)} disabled={!puedeEditar} aria-label={`Poner ${e}`}>{e}</button>)}
                </span>
              </div>
              <textarea id="cw-texto" ref={textoRef} rows={5} maxLength={LIMITE.texto} value={menu.texto} disabled={!puedeEditar}
                        onChange={e => cambiar({ texto: e.target.value })} placeholder="¡Hola, {saludo}! 👋 ¿En qué te ayudamos?" />
              <small className="field-hint cw-quedan">{LIMITE.texto - menu.texto.length} caracteres libres</small>
              <div className="cw-fila-2">
                <div>
                  <label htmlFor="cw-boton">Botón que abre la lista</label>
                  <input id="cw-boton" type="text" maxLength={LIMITE.boton} value={menu.boton} disabled={!puedeEditar} placeholder="Ver opciones"
                         onChange={e => cambiar({ boton: e.target.value })} onFocus={() => setVista('saludo')} />
                </div>
                <div>
                  <label htmlFor="cw-pie">Texto chiquito de abajo <span className="field-hint">(opcional)</span></label>
                  <input id="cw-pie" type="text" maxLength={LIMITE.pie} value={menu.pie} disabled={!puedeEditar} placeholder="Escribí MENU para volver a verlo"
                         onChange={e => cambiar({ pie: e.target.value })} />
                </div>
              </div>
            </section>

            <section className="card cw-tarjeta" onMouseEnter={() => setVista('lista')}>
              <header className="cw-tarjeta-head">
                <span className="cw-paso">2</span>
                <div>
                  <h3>Las opciones <span className="cw-cuenta">{menu.opciones.length} de {LIMITE.opciones}</span></h3>
                  <p>Tocá una para cambiarla. WhatsApp muestra hasta 10.</p>
                </div>
              </header>
              {!menu.opciones.length && <p className="field-hint">Todavía no hay opciones: agregá una o usá el menú de tienda.</p>}
              <ol className="cw-opciones">
                {menu.opciones.map((o, i) => (
                  <Opcion key={o.id} o={o} i={i} total={menu.opciones.length} abierta={abierta === o.id} puedeEditar={puedeEditar}
                          onAbrir={() => { setAbierta(abierta === o.id ? null : o.id); setVista('lista'); }}
                          onCambiar={c => cambiarOpcion(o.id, c)} onMover={d => mover(i, d)} onQuitar={() => quitar(o)} />
                ))}
              </ol>
              <div className="cw-opciones-pie">
                <button type="button" className="btn btn-outline" onClick={agregar} disabled={!puedeEditar || menu.opciones.length >= LIMITE.opciones}>
                  <Icon name="plus" /> Agregar una opción
                </button>
                <button type="button" className="btn cw-link" onClick={usarModelo} disabled={!puedeEditar}><Icon name="shoppingBag" /> Usar el menú de tienda</button>
              </div>
            </section>
          </div>

          <aside className="cw-vista">
            <div className="tabs-mini" role="tablist" aria-label="Qué mostrar en el celular">
              <button type="button" className={vista === 'saludo' ? 'active' : ''} onClick={() => setVista('saludo')}>El saludo</button>
              <button type="button" className={vista === 'lista' ? 'active' : ''} onClick={() => setVista('lista')}>La lista</button>
            </div>
            <Telefono negocio={negocio} encima={vista === 'lista' ? <HojaLista menu={menu} abierta={abierta} onElegir={id => setAbierta(id)} /> : null}>
              <div className="cw-msj-cliente">Hola!</div>
              <Burbuja p={{ cuerpo: menu.texto.split('{saludo}').join(saludoDeAhora()), pie: menu.pie, botones: [{ tipo: 'FLOW', texto: menu.boton || 'Ver opciones' }] }}
                       vacio="Tu saludo va a aparecer acá" />
            </Telefono>
            <p className="cw-vista-nota">{vista === 'lista' ? 'La lista se abre al tocar el botón. Tocá una fila para cambiarla.' : 'Así le llega el saludo al cliente.'}</p>
          </aside>
        </div>
      )}

      {editorVisible && sucio && puedeEditar && (
        <div className="cw-guardar" role="status">
          <Icon name="alert" />
          <div className="cw-guardar-texto">
            <strong>Tenés cambios sin guardar</strong>
            <small>{menu.activo ? 'Los clientes los ven recién cuando tocás Guardar cambios.' : 'El menú queda guardado apagado: prendelo cuando quieras.'}</small>
          </div>
          <button type="button" className="btn btn-outline" onClick={() => setMenu(guardado)} disabled={guardando}>Deshacer</button>
          <button type="button" className="btn btn-primary" onClick={() => guardar(menu)} disabled={guardando}>
            {guardando ? <span className="spinner-sm" /> : <Icon name="save" />} Guardar cambios
          </button>
        </div>
      )}
    </div>
  );
}

function Opcion({ o, i, total, abierta, puedeEditar, onAbrir, onCambiar, onMover, onQuitar }) {
  const accion = ACCIONES.find(a => a.valor === o.accion);
  const opcionesAccion = accion ? ACCIONES : [...ACCIONES, { valor: o.accion, texto: ACCION_PASAJES[o.accion] || o.accion }];
  const faltaRespuesta = o.accion === 'texto' && !o.respuesta.trim();
  return (
    <li className={`cw-opcion ${abierta ? 'is-abierta' : ''} ${!o.titulo.trim() || faltaRespuesta ? 'is-incompleta' : ''}`}>
      <div className="cw-opcion-fila">
        <button type="button" className="cw-opcion-resumen" onClick={onAbrir} aria-expanded={abierta}>
          <span className="cw-opcion-n">{i + 1}</span>
          <span className="cw-opcion-textos">
            <strong>{o.titulo || 'Opción sin título'}</strong>
            <small>{accion?.texto || ACCION_PASAJES[o.accion] || o.accion}{o.descripcion ? ` · ${o.descripcion}` : ''}</small>
          </span>
          <Icon name="chevronDown" />
        </button>
        {puedeEditar && (
          <span className="cw-opcion-acciones">
            <button type="button" className="icon-btn" onClick={() => onMover(-1)} disabled={i === 0} aria-label="Subir"><Icon name="arrowUp" /></button>
            <button type="button" className="icon-btn cw-abajo" onClick={() => onMover(1)} disabled={i === total - 1} aria-label="Bajar"><Icon name="arrowUp" /></button>
            <button type="button" className="icon-btn" onClick={onQuitar} aria-label="Quitar"><Icon name="trash" /></button>
          </span>
        )}
      </div>
      {abierta && (
        <div className="cw-opcion-cuerpo">
          <div className="cw-fila-2">
            <div>
              <label>Título <span className="field-hint">({LIMITE.titulo - o.titulo.length} libres)</span></label>
              <input type="text" maxLength={LIMITE.titulo} value={o.titulo} disabled={!puedeEditar} placeholder="🛍️ Ver productos" autoFocus={!o.titulo}
                     onChange={e => onCambiar({ titulo: e.target.value })} />
            </div>
            <div>
              <label>Descripción <span className="field-hint">(opcional)</span></label>
              <input type="text" maxLength={LIMITE.descripcion} value={o.descripcion} disabled={!puedeEditar} placeholder="Catálogo, precios y stock"
                     onChange={e => onCambiar({ descripcion: e.target.value })} />
            </div>
          </div>
          <label>Qué pasa cuando la toca</label>
          <Desplegable campo valor={o.accion} opciones={opcionesAccion} onCambiar={v => onCambiar({ accion: v })} disabled={!puedeEditar} />
          {accion && <small className="field-hint">{accion.detalle}</small>}
          {o.accion === 'humano' && (
            <>
              <label>Qué le avisa al equipo</label>
              <Desplegable campo valor={o.tipo} opciones={TIPOS_HUMANO} onCambiar={v => onCambiar({ tipo: v })} disabled={!puedeEditar} />
            </>
          )}
          {(o.accion === 'texto' || o.accion === 'humano') && (
            <>
              <label>{o.accion === 'texto' ? 'Respuesta' : 'Mensaje para el cliente'} {o.accion === 'humano' && <span className="field-hint">(opcional)</span>}</label>
              <textarea rows={3} maxLength={LIMITE.respuesta} value={o.respuesta} disabled={!puedeEditar}
                        placeholder={o.accion === 'texto' ? 'Lo que le contestás siempre que toca esta opción' : 'Ya le avisamos al equipo, te escriben en un ratito 🙌'}
                        onChange={e => onCambiar({ respuesta: e.target.value })} />
              {faltaRespuesta && <small className="cw-falta">Falta la respuesta.</small>}
            </>
          )}
        </div>
      )}
    </li>
  );
}

// La lista que sube desde abajo en WhatsApp al tocar el botón.
function HojaLista({ menu, abierta, onElegir }) {
  return (
    <div className="wsp-hoja">
      <div className="wsp-hoja-barra"><Icon name="x" /><strong>{menu.boton || 'Ver opciones'}</strong><span /></div>
      <div className="wsp-hoja-cuerpo">
        {!menu.opciones.length && <p className="wsp-hoja-intro">Las opciones van a aparecer acá.</p>}
        {menu.opciones.map(o => (
          <button key={o.id} type="button" className={`cw-hoja-fila ${abierta === o.id ? 'is-activa' : ''}`} onClick={() => onElegir(o.id)}>
            <span>
              <strong>{o.titulo || 'Opción sin título'}</strong>
              {o.descripcion && <small>{o.descripcion}</small>}
            </span>
            <i aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Mensaje de derivación ───────────────────────────────────────────────────
const VARIABLES_DERIVACION = [
  { valor: '{nombre}', texto: 'Nombre del cliente', ejemplo: 'Sofía' },
  { valor: '{usuario}', texto: 'Quién lo atiende', ejemplo: 'Martina' },
];

function PanelDerivacion({ data, clienteId, puedeEditar, onGuardado }) {
  const { cliente } = useCliente();
  const avisar = useAvisar();
  const [texto, setTexto] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const ref = useRef(null);
  const original = data?.mensajeDerivacion ?? null;
  useEffect(() => { if (original != null) setTexto(original); }, [original]);

  if (texto == null) return <div className="card cw-tarjeta"><span className="skeleton" style={{ width: '70%' }} /><span className="skeleton" style={{ width: '50%' }} /></div>;

  const sucio = texto !== original;
  const insertar = v => {
    const el = ref.current;
    const ini = el ? el.selectionStart : texto.length;
    const fin = el ? el.selectionEnd : texto.length;
    setTexto((texto.slice(0, ini) + v + texto.slice(fin)).slice(0, 1000));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(ini + v.length, ini + v.length); });
  };
  const ejemplo = VARIABLES_DERIVACION.reduce((t, v) => t.split(v.valor).join(v.ejemplo), texto || DERIVACION_MODELO);

  const guardar = async e => {
    e.preventDefault();
    setGuardando(true);
    try {
      avisar(await api(`/clientes/${clienteId}/wsp-config/derivacion`, { method: 'PUT', body: { mensaje: texto } }));
      onGuardado();
    } catch (err) {
      avisar(err);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="cw-menu-layout">
      <form className="card cw-tarjeta" onSubmit={guardar}>
        <header className="cw-tarjeta-head">
          <span className="cw-paso"><Icon name="headset" /></span>
          <div><h3>Cuando el asistente pasa la charla a alguien</h3><p>Por ejemplo para cerrar una venta, coordinar un pago o resolver un cambio.</p></div>
        </header>
        <label htmlFor="cw-derivacion">Mensaje</label>
        <div className="cw-barra-texto">
          {VARIABLES_DERIVACION.map(v => (
            <button key={v.valor} type="button" className="btn btn-outline btn-sm" onMouseDown={e => e.preventDefault()} onClick={() => insertar(v.valor)} disabled={!puedeEditar}>
              <Icon name="plus" /> {v.texto}
            </button>
          ))}
        </div>
        <textarea id="cw-derivacion" ref={ref} rows={5} maxLength={1000} value={texto} disabled={!puedeEditar}
                  placeholder={DERIVACION_MODELO} onChange={e => setTexto(e.target.value)} />
        <small className="field-hint">Vacío = el asistente usa su mensaje de siempre. {'{nombre}'} y {'{usuario}'} se completan solos.</small>
        <div className="cw-form-pie">
          {!texto && <button type="button" className="btn cw-link" onClick={() => setTexto(DERIVACION_MODELO)} disabled={!puedeEditar}>Usar el ejemplo</button>}
          {sucio && <button type="button" className="btn btn-outline" onClick={() => setTexto(original)} disabled={guardando}>Deshacer</button>}
          <button type="submit" className="btn btn-primary" disabled={!puedeEditar || !sucio || guardando}>
            {guardando ? <span className="spinner-sm" /> : <Icon name="save" />} Guardar
          </button>
        </div>
      </form>
      <aside className="cw-vista">
        <Telefono negocio={cliente?.razonSocial}>
          <div className="cw-msj-cliente">Dale, lo quiero! ¿Cómo pago?</div>
          <Burbuja p={{ cuerpo: ejemplo }} />
        </Telefono>
        <p className="cw-vista-nota">{texto ? 'Con datos de ejemplo.' : 'Así quedaría con el ejemplo.'}</p>
      </aside>
    </div>
  );
}
