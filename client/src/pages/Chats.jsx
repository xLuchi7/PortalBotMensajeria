import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import BotSwitch from '../components/BotSwitch.jsx';
import EstadoChat from '../components/EstadoChat.jsx';
import SelectorEstado, { EstadoFijo } from '../components/SelectorEstado.jsx';
import AprendizajeForm from '../components/AprendizajeForm.jsx';
import { MenuRespuestasRapidas, RespuestasRapidasModal, filtrarRespuestasRapidas, useRespuestasRapidas } from '../components/RespuestasRapidas.jsx';
import Modal from '../components/Modal.jsx';
import RevisarConIA from '../components/RevisarConIA.jsx';
import { LogoIA, misAsistentes } from '../lib/asistentesIA.jsx';
import { AdjuntoMensaje, AdjuntoPrevio, GrabadorVoz, VisorFoto, prepararArchivo, textoMensaje } from '../components/ChatAdjuntos.jsx';
import { formatoGrabacion } from '../lib/notaVoz.js';
import { CargaFlotante, CargaRyu, PageHead, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { useCliente } from '../components/Layout.jsx';
import { useAuth, useClienteId, usePermiso } from '../lib/auth.jsx';
import { api, useApi } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';
import FiltroFecha, { PERIODO_DEFAULT, periodoDe } from '../components/FiltroFecha.jsx';
import { zoom } from '../lib/escala.js';
import { iniciales, plural, query, tono } from '../lib/format.js';


// La misma bandeja sirve para dos páginas: Chats (todos) y Atención Humana
// (modo="humano": solo los chats que pidieron hablar con una persona, con su
// estado Pendiente / Atendido). La conversación y el envío son los mismos.
const MODOS = {
  chats: {
    titulo: 'Chats',
    sub: 'Todas las conversaciones de tus clientes. Abrí un chat para leerlo, responder vos o pausar el bot.',
    lista: '/chats',
    // Bandeja vacía sin filtros: todavía no hubo nada.
    vacio: ['oro', 'messages', 'Todavía no hay chats', 'Cuando un cliente le escriba al bot por WhatsApp, la conversación aparece acá al instante.'],
  },
  humano: {
    titulo: 'Atención Humana',
    sub: 'Chats donde pidieron hablar con una persona. El bot quedó pausado: leé lo que pasó y respondele desde acá.',
    lista: '/humano-solicitado',
    vacio: ['verde', 'headset', 'Nadie pidió hablar con una persona todavía', 'Cuando pase, el bot se pausa en ese chat y lo vas a ver acá al instante.'],
    estadoDefault: 'pendiente',
    // Sin pendientes (el filtro con el que abre la página).
    alDia: ['Todo al día', 'No hay chats pendientes de atender. Cuando alguien pida hablar con una persona, aparece acá al instante.'],
  },
  reclamos: {
    titulo: 'Reclamos',
    sub: 'Reclamos, devoluciones o pedidos fuera de lo común que registró el bot. Leé el chat, respondele y cambiá el estado de cada reclamo.',
    lista: '/reclamos-bandeja',
    vacio: ['verde', 'flag', 'No hay reclamos todavía', 'Cuando el bot registre un reclamo o una devolución, aparece acá al instante.'],
    estadoDefault: 'pendiente',
    alDia: ['Todo al día', 'No hay reclamos pendientes. Cuando el bot registre uno nuevo, aparece acá al instante.'],
  },
};

const LOTE = 100; // chats por tanda (la primera y cada una al bajar)
const TOPE = 500; // el servidor no manda más que esto de una vez

// Qué mostrar cuando la lista viene vacía: sin nada todavía, al día con los
// pendientes, o un filtro que no encontró nada.
function bandejaVacia({ m, filtros, hayFiltro, resumen, limpiar, verTodos, periodo, verHistorial }) {
  if (!hayFiltro && periodo.preset !== 'todo') {
    return {
      tono: 'oro', icono: 'calendar', titulo: 'No hay nada en estas fechas',
      texto: 'Probá con un período más largo para ver conversaciones anteriores.',
      accion: { texto: 'Ver todo el historial', onClick: verHistorial }, sinPasos: true,
    };
  }
  if (!hayFiltro) {
    const [tono, icono, titulo, texto] = m.vacio;
    return { tono, icono, titulo, texto };
  }
  if (m.alDia && !filtros.q && !filtros.bot && filtros.estado === m.estadoDefault) {
    const [titulo, texto] = m.alDia;
    return {
      tono: 'verde', icono: 'checkCircle', titulo, texto,
      accion: resumen?.total ? { texto: `Ver todos (${resumen.total})`, onClick: verTodos } : null,
    };
  }
  return {
    tono: 'oro', icono: 'search',
    titulo: filtros.q ? `No encontramos “${filtros.q}”` : 'No hay chats con ese filtro',
    texto: filtros.q ? 'Probá con otra parte del nombre o del número, o sacá los filtros.' : 'Probá con otro estado o sacá los filtros para ver todos.',
    accion: { texto: 'Limpiar filtros', onClick: limpiar },
    sinPasos: true,
  };
}

export default function Chats({ modo = 'chats' }) {
  const m = MODOS[modo];
  useTitulo(m.titulo);
  const clienteId = useClienteId();
  const [params, setParams] = useSearchParams();
  const { cliente } = useCliente();
  // "Revisar y aprender": la IA conectada del usuario revisa los chats (RevisarConIA.jsx).
  const puedeIA = usePermiso('claude').ver && modo === 'chats';
  const [revisando, setRevisando] = useState(false);
  // El botón dice con qué IA revisa ("con Claude" + su logo); sin ninguna conectada, "con IA".
  const misIA = misAsistentes(useApi(puedeIA ? `/clientes/${clienteId}/claude` : null).data);
  // Atención Humana y Reclamos abren en "Pendientes": sin ?estado se usa el
  // default, y "Todos" queda explícito en la URL (?estado=todos).
  const TODOS = m.estadoDefault ? 'todos' : '';
  const estadoUrl = params.get('estado');
  const filtros = {
    q: params.get('q') || '',
    estado: estadoUrl === null ? (m.estadoDefault || '') : estadoUrl === 'todos' ? '' : estadoUrl,
    bot: params.get('bot') || '',
  };
  const chatId = params.get('chat') || '';
  const periodo = periodoDe(params.get('rango'), params.get('desde'), params.get('hasta'));

  // La lista se carga de a LOTE chats; al llegar al final se piden LOTE más. Con
  // otros filtros vuelve a arrancar de a LOTE.
  const claveFiltros = `${filtros.q}|${filtros.estado}|${filtros.bot}|${periodo.preset}|${periodo.desde}|${periodo.hasta}`;
  const [lote, setLote] = useState({ clave: claveFiltros, cantidad: LOTE });
  const cantidad = lote.clave === claveFiltros ? lote.cantidad : LOTE;

  const lista = useApi(`/clientes/${clienteId}${m.lista}${query({ ...filtros, desde: periodo.desde, hasta: periodo.hasta, cantidad: cantidad > LOTE ? cantidad : '' })}`);
  const chat = useApi(chatId ? `/clientes/${clienteId}/chats/${encodeURIComponent(chatId)}` : null);
  const datos = lista.data;

  // En Chats, un chat con un reclamo sin resolver muestra el reclamo arriba de la
  // conversación, igual que en Reclamos (se busca por su número en esa bandeja).
  const abierto = chat.data?.chat;
  const conReclamo = modo === 'chats' && abierto?.userId === chatId && abierto.estadoAuto === 'reclamo';
  const reclamosChat = useApi(conReclamo ? `/clientes/${clienteId}/reclamos-bandeja${query({ q: chatId })}` : null);
  const reclamosAbiertos = modo === 'reclamos'
    ? datos?.rows.find(r => r.userId === chatId)?.listaReclamos
    : conReclamo
      ? reclamosChat.data?.rows.find(r => r.userId === chatId)?.listaReclamos?.filter(r => r.estado !== 'resuelto')
      : null;

  // Cambia parámetros de la URL conservando el resto (filtros, chat abierto).
  const cambiar = useCallback((cambios) => {
    const nuevos = new URLSearchParams(params);
    Object.entries(cambios).forEach(([k, v]) => (v ? nuevos.set(k, v) : nuevos.delete(k)));
    setParams(nuevos);
  }, [params, setParams]);

  const nuevos = useTiempoReal({ clienteId, huella: datos?.huella, lista, chat, filas: datos?.rows });

  useEnVivo(['escalamiento', 'pedido'], () => {
    if (modo === 'reclamos') lista.reload();
    else if (conReclamo) { reclamosChat.reload(); chat.reload(); }
  });

  const hayFiltro = filtros.q || filtros.estado || filtros.bot;
  const resumen = datos?.resumen;
  const inboxRef = useAltoInbox(Boolean(datos));
  const vacia = datos && !datos.rows.length
    ? bandejaVacia({ m, filtros, hayFiltro, resumen,
        limpiar: () => cambiar({ q: '', estado: TODOS, bot: '' }),
        verTodos: () => cambiar({ estado: TODOS }), periodo,
        verHistorial: () => cambiar({ rango: 'todo', desde: '', hasta: '' }) })
    : null;
  const total = datos ? (datos.total ?? datos.rows.length) : 0;
  const hayMas = Boolean(datos) && datos.rows.length < total && cantidad < TOPE;
  const cargarMas = () => { if (!lista.loading) setLote({ clave: claveFiltros, cantidad: cantidad + LOTE }); };
  const cargandoMas = lista.loading && datos && datos.rows.length < Math.min(cantidad, total);
  // El chat abierto no cuenta como no leído (el servidor lo marca al pedirlo). Al
  // dejarlo se pone en 0, por si una recarga en vivo lo contó mientras estaba abierto.
  const abrir = (userId) => cambiar({ chat: userId });
  const chatAnterior = useRef(chatId);
  useEffect(() => {
    const anterior = chatAnterior.current;
    chatAnterior.current = chatId;
    if (!anterior || anterior === chatId) return;
    lista.setData(d => d && ({ ...d, rows: d.rows.map(r => (r.userId === anterior && r.noLeidos ? { ...r, noLeidos: 0 } : r)) }));
  }, [chatId]); // eslint-disable-line react-hooks/exhaustive-deps
  // El cliente escribió último: esperan respuesta (atajo del panel sin chat abierto).
  const esperando = datos?.rows.filter(c => c.ultimoRol === 'user') || [];

  return (
    <>
      <PageHead className="bandeja-head" icono={GUIAS[modo].icono} titulo={m.titulo} sub={m.sub} />
      {revisando && <RevisarConIA clienteId={clienteId} onCerrar={() => setRevisando(false)} />}

      {cliente && cliente.botActivo === false && (
        <div className="bot-banner">
          <Icon name="power" />
          <div><strong>El bot está apagado para todos los chats.</strong> Nadie está recibiendo respuestas automáticas.</div>
          <Link to="/configuracion-ia" className="btn btn-outline">Encenderlo en Configuración IA</Link>
        </div>
      )}

      {/* Un solo panel: filtros arriba, la lista a la izquierda y la conversación a la derecha. */}
      <div ref={inboxRef} className={`bandeja ${chatId ? 'has-chat' : ''}`}>
        <Filtros modo={modo} filtros={filtros} resumen={resumen} estados={datos?.estados} cambiar={cambiar}
                 periodo={periodo} onPreset={p => cambiar({ rango: p === PERIODO_DEFAULT ? '' : p, desde: '', hasta: '' })}
                 onFechas={(a, b) => cambiar({ rango: '', desde: a, hasta: b })}
                 todos={TODOS} estadoDefault={m.estadoDefault || ''} />

        {/* Con la lista vacía (y ningún chat abierto) el cuerpo es una sola columna: el aviso + cómo funciona. */}
        <div className={`bandeja-cuerpo ${vacia && !chatId ? 'is-vacia' : ''}`}>
          <aside className="bandeja-lista" aria-label="Conversaciones">
            {puedeIA && (
              <div className="bandeja-revisar-zona">
                <button type="button" className="bandeja-revisar" onClick={() => setRevisando(true)}
                        title={misIA.length ? 'Lee los chats, encuentra dónde el bot respondió mal y te propone qué enseñarle.' : 'Conectá Claude o ChatGPT para que revise los chats y te proponga qué enseñarle al bot.'}>
                  <span className="bandeja-revisar-logos">
                    {misIA.length
                      ? misIA.map(a => <span key={a.clave} className="bandeja-revisar-logo"><LogoIA a={a} /></span>)
                      : <span className="bandeja-revisar-logo"><Icon name="sparkles" /></span>}
                  </span>
                  <strong className="bandeja-revisar-texto">Revisar y aprender con {misIA.length ? misIA.map(a => a.nombre).join(' o ') : 'tu IA'}</strong>
                  <span className="bandeja-revisar-ir">Empezar <Icon name="chevronRight" /></span>
                </button>
              </div>
            )}
            <CargaFlotante enTarjeta visible={lista.cambiando && !cargandoMas} titulo="Buscando los chats" />
            {!datos ? (
              <ListaCargando />
            ) : !datos.rows.length ? null : (
              <div className="bandeja-items" onKeyDown={moverConFlechas}>
                {datos.rows.map(c => (
                  <ItemChat key={c.userId} c={c} activo={chatId === c.userId} nuevo={nuevos.has(c.userId)}
                            onAbrir={() => abrir(c.userId)} />
                ))}
                <FinDeLista hayMas={hayMas} cargando={cargandoMas} onMas={cargarMas}
                            mostrados={datos.rows.length} total={total} tope={datos.rows.length >= TOPE} />
              </div>
            )}
          </aside>

          <section className="conv">
            {chatId ? (
              chat.error && !chat.data ? (
                <div className="bandeja-vacio conv-vacio">
                  <Icon name="inbox" />
                  <p>No encontramos ese chat.</p>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => cambiar({ chat: '' })}>Volver a la lista</button>
                </div>
              ) : !chat.data ? (
                <ConversacionCargando />
              ) : (
                <Conversacion
                  key={chatId}
                  clienteId={clienteId}
                  chat={chat.data.chat}
                  botGeneralApagado={cliente && cliente.botActivo === false}
                  envioHabilitado={datos?.envioHabilitado}
                  adjuntosHabilitados={Boolean(datos?.adjuntosHabilitados)}
                  onCerrar={() => cambiar({ chat: '' })}
                  onCambio={() => { chat.reload(); lista.reload(); }}
                  humano={modo === 'humano' ? datos?.rows.find(r => r.userId === chatId) : null}
                  reclamos={reclamosAbiertos}
                  onReclamo={() => { lista.reload(); if (modo === 'chats') { chat.reload(); reclamosChat.reload(); } }}
                  setChat={fn => chat.setData(d => ({ ...d, chat: fn(d.chat) }))}
                />
              )
            ) : (
              <Guia modo={modo} vacia={vacia} esperando={esperando} onAbrir={abrir} />
            )}
          </section>
        </div>
      </div>
    </>
  );
}

// ── Tiempo real ─────────────────────────────────────────────────────────────
// El servidor avisa cuando hay novedades (lib/eventos.jsx); se confirma con la
// huella (una query chiquita) y, si cambió, recarga la lista y el chat abierto. Devuelve los chats que cambiaron
// para resaltarlos.
function useTiempoReal({ clienteId, huella, lista, chat, filas }) {
  const huellaRef = useRef(huella);
  const anteriores = useRef(null);
  const [nuevos, setNuevos] = useState(() => new Set());
  const recargar = useRef(null);
  recargar.current = () => { lista.reload(); if (chat.data || chat.loading) chat.reload(); };

  useEffect(() => { if (huella) huellaRef.current = huella; }, [huella]);

  // Compara la lista nueva con la anterior para saber qué chats cambiaron.
  useEffect(() => {
    if (!filas) return;
    const antes = anteriores.current;
    anteriores.current = new Map(filas.map(f => [f.userId, f.ultId]));
    if (!antes) return;
    const cambiados = filas.filter(f => antes.get(f.userId) !== f.ultId);
    if (!cambiados.length) return;
    setNuevos(new Set(cambiados.map(f => f.userId)));
    const t = setTimeout(() => setNuevos(new Set()), 2600);
    return () => clearTimeout(t);
  }, [filas]);

  // Cuando el servidor avisa (o al volver a la pestaña), confirma con la huella
  // que de verdad cambió algo antes de recargar. Los avisos "chat" (alguien cambió
  // el nombre, el estado o el bot de un chat desde el portal) no mueven la huella:
  // esos recargan directo.
  const confirmarHuella = useRef(null);
  confirmarHuella.current = async () => {
    try {
      const r = await api(`/clientes/${clienteId}/chats/novedades`);
      if (huellaRef.current && r.huella !== huellaRef.current) {
        huellaRef.current = r.huella;
        recargar.current();
      }
    } catch {
      // Sin red: se reintenta con el próximo aviso.
    }
  };
  useEnVivo(['mensaje', 'chat', 'revision'], async (eventos) => {
    if (eventos.some(e => e.tipo === 'chat')) { recargar.current(); return; }
    await confirmarHuella.current();
  });

  // A las 3 h del último mensaje el chat pasa solo a Solo Consulta (sin aviso del
  // bot): con la pestaña a la vista se confirma con la huella cada minuto.
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) confirmarHuella.current(); }, 60000);
    return () => clearInterval(t);
  }, []);


  return nuevos;
}

// En la PC la bandeja ocupa justo lo que queda de pantalla debajo de los filtros
// (sin scroll de la página); en el celular crece con el contenido.
function useAltoInbox(listo) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const ajustar = () => {
      const el = ref.current;
      if (!el) return;
      if (window.innerWidth <= 900) { el.style.height = ''; return; }
      // En píxeles del diseño: rect, scroll y ventana vienen en los de pantalla (lib/escala.js).
      const z = zoom();
      const arriba = (el.getBoundingClientRect().top + window.scrollY) / z;
      el.style.height = `${Math.max(540, window.innerHeight / z - arriba - 24)}px`;
    };
    ajustar();
    window.addEventListener('resize', ajustar);
    return () => window.removeEventListener('resize', ajustar);
  }, [listo]);
  return ref;
}

// ── Filtros ─────────────────────────────────────────────────────────────────

// Ícono de cada estado (de Chats, Atención Humana y Reclamos) en los filtros.
const ICONO_ESTADO = {
  revision: 'user',
  reclamo: 'alertTriangle',
  compro: 'checkCircle',
  pedido: 'link',
  intencion: 'shoppingCart',
  consulta: 'message',
  pendiente: 'clock',
  atendido: 'check',
  en_proceso: 'refresh',
  resuelto: 'checkCircle',
};

// Qué significa cada estado (tooltip del filtro).
const AYUDA_ESTADO = {
  revision: 'Pidió hablar con una persona: el bot quedó pausado.',
  reclamo: 'Tiene un reclamo sin resolver.',
  compro: 'Compró con el link del bot.',
  pedido: 'El bot le mandó el link de compra y todavía no compró.',
  intencion: 'Consultó productos que tenés y puede comprar.',
  consulta: 'Preguntó algo, sin intención de compra por ahora.',
};

// Arriba del panel: buscador + quién responde (solo en Chats) y, abajo, el estado
// del chat con su tono y cantidad (los que están en 0 quedan atenuados). En
// Atención Humana y Reclamos entra todo en una fila.
function Filtros({ modo, filtros, resumen, estados, cambiar, todos, estadoDefault, periodo, onPreset, onFechas }) {
  const hayFiltro = filtros.q || filtros.bot || filtros.estado !== estadoDefault;
  const activos = resumen ? Math.max(0, resumen.total - (resumen.pausados || 0)) : null;
  const quien = [
    ['', 'messages', 'Todos', resumen?.total],
    ['activo', 'bot', 'Responde el bot', activos],
    ['pausado', 'pause', 'Bot pausado', resumen?.pausados],
  ];
  const chips = (
    <div className="bandeja-estados" role="group" aria-label={modo === 'chats' ? 'Estado del chat' : 'Estado'}>
      <button type="button" className={`bandeja-estado tono-todos ${!filtros.estado ? 'is-on' : ''}`} aria-pressed={!filtros.estado}
              onClick={() => cambiar({ estado: todos })}>
        <Icon name="grid" /> Todos <span className="bandeja-num">{resumen ? resumen.total : '·'}</span>
      </button>
      {Object.entries(estados || {}).map(([clave, e]) => {
        const activo = filtros.estado === clave;
        const n = resumen?.[clave] ?? 0;
        return (
          <button key={clave} type="button" title={AYUDA_ESTADO[clave]} aria-pressed={activo}
                  className={`bandeja-estado tono-${clave} ${activo ? 'is-on' : ''} ${resumen && !n && !activo ? 'is-cero' : ''}`}
                  onClick={() => cambiar({ estado: activo ? todos : clave })}>
            {ICONO_ESTADO[clave] && <Icon name={ICONO_ESTADO[clave]} />} {e.label} <span className="bandeja-num">{resumen ? n : '·'}</span>
          </button>
        );
      })}
    </div>
  );
  return (
    <div className="bandeja-barra">
      <div className="bandeja-fila">
        <Buscador valor={filtros.q} onBuscar={q => cambiar({ q })} />
        <FiltroFecha periodo={periodo} onPreset={onPreset} onFechas={onFechas} />
        {modo === 'chats' ? (
          <div className="bandeja-quien" role="radiogroup" aria-label="Quién responde">
            {quien.map(([valor, icono, texto, n]) => (
              <button key={texto} type="button" role="radio" aria-checked={filtros.bot === valor}
                      className={`bandeja-quien-op quien-${valor || 'todos'} ${filtros.bot === valor ? 'is-on' : ''}`}
                      onClick={() => cambiar({ bot: valor })}>
                <Icon name={icono} /> {texto} <span className="bandeja-num">{n ?? '·'}</span>
              </button>
            ))}
          </div>
        ) : chips}
        {hayFiltro && (
          <button type="button" className="bandeja-limpiar" onClick={() => cambiar({ q: '', estado: '', bot: '' })}>
            <Icon name="x" /> Limpiar filtros
          </button>
        )}
      </div>
      {modo === 'chats' && chips}
    </div>
  );
}

// ── Lista ───────────────────────────────────────────────────────────────────

// Busca mientras escribís (con una pausa corta), y también con Enter.
function Buscador({ valor, onBuscar }) {
  const [texto, setTexto] = useState(valor);
  const onBuscarRef = useRef(onBuscar);
  onBuscarRef.current = onBuscar;
  useEffect(() => { setTexto(valor); }, [valor]);
  useEffect(() => {
    if (texto === valor) return undefined;
    const t = setTimeout(() => onBuscarRef.current(texto.trim()), 250);
    return () => clearTimeout(t);
  }, [texto, valor]);
  return (
    <form className="bandeja-buscar" onSubmit={e => { e.preventDefault(); onBuscar(texto.trim()); }} role="search">
      <Icon name="search" />
      <input type="search" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Buscar por nombre o número" autoComplete="off" aria-label="Buscar chats" />
    </form>
  );
}

function Avatar({ userId, nombre, grande = false }) {
  return (
    <div className={`chat-avatar ${grande ? 'chat-avatar-lg' : ''} tono-${tono(userId)}`}>
      {nombre ? iniciales(nombre) : <Icon name="user" />}
    </div>
  );
}

// Panel vacío: cómo se usa cada bandeja, en tres pasos. El sello lleva el
// ícono de la sección en el menú.
const GUIAS = {
  chats: {
    icono: 'messages',
    texto: 'Vas a ver toda la conversación y vas a poder decidir quién responde.',
    pasos: [
      ['oro', 'bot', 'El bot responde solo', 'Mientras está activo, contesta cada mensaje de ese número.'],
      ['rojo', 'pause', 'Pausalo para atender vos', 'Con el interruptor de arriba del chat. Los chats pausados se marcan en rojo.'],
      ['celeste', 'send', 'Respondé desde acá', 'WhatsApp deja escribirle hasta 24 hs después de su último mensaje.'],
    ],
  },
  humano: {
    icono: 'headset',
    texto: 'Vas a ver toda la conversación para entender qué pasó antes de responder.',
    pasos: [
      ['rojo', 'pause', 'El bot se pausó solo', 'Cuando piden una persona (o insultan) le dice que espere y deja de contestar en ese chat.'],
      ['celeste', 'send', 'Respondé desde acá', 'Al mandarle un mensaje, el chat pasa a Atendido solo.'],
      ['oro', 'bot', 'Reactivá el bot al terminar', 'Con el interruptor de arriba del chat. También lo da por atendido.'],
    ],
  },
  reclamos: {
    icono: 'flag',
    texto: 'Arriba del chat vas a ver sus reclamos, y abajo toda la conversación para entender qué pasó.',
    pasos: [
      ['rojo', 'alertTriangle', 'Leé el reclamo', 'El bot lo registró con un resumen del motivo.'],
      ['celeste', 'send', 'Respondé desde acá', 'Si querés atenderlo vos, pausá el bot en ese chat.'],
      ['verde', 'check', 'Cambiá el estado', 'Pendiente, En proceso o Resuelto (final). Si el reclamo es de un pedido, al marcar el pedido Solucionado se resuelve solo.'],
    ],
  },
};

// Sin chat abierto. Con la lista vacía, arriba va por qué está vacía (y qué
// hacer); si hay chats esperando respuesta, un atajo al más reciente.
function Guia({ modo, vacia, esperando, onAbrir }) {
  const g = GUIAS[modo];
  const n = esperando.length;
  return (
    <div className={`conv-guia ${vacia ? `is-vacia tono-${vacia.tono}` : ''}`}>
      <span className="conv-guia-sello" aria-hidden="true"><Icon name={vacia ? vacia.icono : g.icono} /></span>
      <h2>{vacia ? vacia.titulo : 'Elegí un chat de la lista'}</h2>
      <p>{vacia ? vacia.texto : g.texto}</p>
      {vacia?.accion && (
        <button type="button" className="btn btn-outline conv-guia-accion" onClick={vacia.accion.onClick}>{vacia.accion.texto}</button>
      )}
      {!vacia && n > 0 && (
        <button type="button" className="conv-guia-espera" onClick={() => onAbrir(esperando[0].userId)}>
          <span className="bandeja-item-reloj" aria-hidden="true"><Icon name="clock" /></span>
          <span>
            <strong>{n} {n === 1 ? 'chat espera' : 'chats esperan'} tu respuesta</strong>
            <small>Abrir el más reciente: {esperando[0].nombreVisible || esperando[0].numero}</small>
          </span>
          <Icon name="arrowRight" />
        </button>
      )}
      {vacia && !vacia.sinPasos && <h3 className="conv-guia-subtitulo">Cómo funciona</h3>}
      {!vacia?.sinPasos && <ul className="conv-guia-pasos">
        {g.pasos.map(([tono, icono, titulo, detalle]) => (
          <li key={titulo} className={`tono-${tono}`}>
            <span className="conv-guia-icono"><Icon name={icono} /></span>
            <span className="conv-guia-texto"><strong>{titulo}</strong><small>{detalle}</small></span>
          </li>
        ))}
      </ul>}
    </div>
  );
}

const ESTADOS_RECLAMO = [
  { valor: 'pendiente', label: 'Pendiente', tono: 'oro', icono: 'clock', ayuda: 'Nadie lo tomó todavía.' },
  { valor: 'en_proceso', label: 'En proceso', tono: 'celeste', icono: 'refresh', ayuda: 'Alguien del equipo lo está viendo.' },
  { valor: 'resuelto', label: 'Resuelto', tono: 'verde', icono: 'check', ayuda: 'Es final: después no se puede cambiar.' },
];

// Un chat, un reclamo: si el bot registró varios, se muestran juntos (el último
// arriba, los anteriores al desplegar) con un solo estado que los cambia a todos.
// Resuelto es final: pide confirmación.
function ReclamoDelChat({ clienteId, reclamos, onCambio }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const [estados, setEstados] = useState({});
  const orden = [...reclamos].sort((a, b) => Number(b.id) - Number(a.id));
  const estadoDe = r => estados[r.id] || r.estado;
  const abiertos = orden.filter(r => estadoDe(r) !== 'resuelto');
  const lista = abiertos.length ? abiertos : orden;
  const [principal, ...anteriores] = lista;
  const estado = !abiertos.length ? 'resuelto' : abiertos.some(r => estadoDe(r) === 'pendiente') ? 'pendiente' : 'en_proceso';
  const tono = estado === 'resuelto' ? 'verde' : estado === 'en_proceso' ? 'celeste' : 'rojo';

  const cambiar = async (nuevo) => {
    if (nuevo === 'resuelto') {
      const ok = await confirmar({
        titulo: '¿Marcar como resuelto?',
        mensaje: 'Resuelto es un estado final: después no se puede cambiar.',
        boton: 'Marcar resuelto',
        peligro: false,
      });
      if (!ok) return;
    }
    setEstados(e => ({ ...e, ...Object.fromEntries(abiertos.map(r => [r.id, nuevo])) }));
    const res = await Promise.allSettled(abiertos.map(r =>
      api(`/clientes/${clienteId}/escalamientos/${r.id}/estado`, { method: 'POST', body: { estado: nuevo } })));
    const falla = res.find(x => x.status === 'rejected');
    if (falla) {
      avisar(falla.reason);
      setEstados({});
    } else avisar(res[0].value);
    onCambio();
  };

  return (
    <NotaCaso tono={tono} icono={estado === 'resuelto' ? 'check' : estado === 'en_proceso' ? 'refresh' : 'flag'}
              titulo="Reclamo" fecha={principal.fecha?.slice(0, 17)}
              extra={anteriores.length > 0 ? `${anteriores.length} ${plural(anteriores.length, 'anterior', 'anteriores')}` : null}
              accion={estado === 'resuelto' ? (
                <EstadoFijo opcion={ESTADOS_RECLAMO[2]} titulo="Resuelto es final: ya no se puede cambiar" />
              ) : (
                <SelectorEstado opciones={ESTADOS_RECLAMO} valor={estado} etiqueta="Estado del reclamo" onCambiar={cambiar} />
              )}>
      <p>{principal.motivo}</p>
      {anteriores.map(r => (
        <p key={r.id} className="conv-caso-previo">
          {r.motivo}{r.fecha && <span className="conv-nota-fecha"> · {r.fecha.slice(0, 17)}</span>}
        </p>
      ))}
    </NotaCaso>
  );
}

// Nota de caso arriba del hilo (humano solicitado, reclamo): una fila con el título,
// la fecha y la acción; el motivo completo se despliega abajo (nunca cortado).
function NotaCaso({ tono, icono, titulo, fecha, extra, accion, children }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <div className={`conv-nota conv-caso tono-${tono}`}>
      <div className="conv-caso-fila">
        <span className="conv-nota-icono"><Icon name={icono} /></span>
        <strong className="conv-caso-titulo">{titulo}</strong>
        <button type="button" className="conv-caso-ver" aria-expanded={abierta} onClick={() => setAbierta(v => !v)}>
          {fecha && <span className="conv-nota-fecha">{fecha}</span>}
          {extra && <span className="conv-caso-extra">+{extra}</span>}
          <span className="conv-caso-detalle">{abierta ? 'Ocultar motivo' : 'Ver motivo'}</span>
          <Icon name="chevronDown" />
        </button>
        <div className="conv-caso-accion">{accion}</div>
      </div>
      {abierta && <div className="conv-caso-texto">{children}</div>}
    </div>
  );
}

// Flechas arriba/abajo pasan de un chat al otro en la lista (Enter lo abre).
function moverConFlechas(e) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const items = [...e.currentTarget.querySelectorAll('.bandeja-item')];
  const i = items.indexOf(document.activeElement);
  if (i < 0) return;
  e.preventDefault();
  items[Math.min(items.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
}

// Una fila por chat. Lo que pide atención: el cliente escribió último (punto
// de oro y texto más fuerte) y el bot pausado (en rojo, abajo).
function ItemChat({ c, activo, nuevo, onAbrir }) {
  const quien = c.ultimoRol === 'user' ? null : c.ultimoEsError ? 'Error:' : c.ultimoEnviadoPor ? 'Vos:' : 'Bot:';
  const espera = c.ultimoRol === 'user';
  const sinLeer = activo ? 0 : (c.noLeidos || 0);
  return (
    <button type="button" onClick={onAbrir} aria-current={activo ? 'true' : undefined}
            className={`bandeja-item ${activo ? 'is-on' : ''} ${c.botActivo ? '' : 'is-pausado'} ${nuevo && !activo ? 'is-nuevo' : ''} ${espera ? 'is-espera' : ''} ${sinLeer ? 'is-sin-leer' : ''}`}>
      <Avatar userId={c.userId} nombre={c.nombreVisible} />
      <span className="bandeja-item-cuerpo">
        <span className="bandeja-item-top">
          <span className="bandeja-item-nombre">{c.nombreVisible || c.numero}</span>
          <span className="bandeja-item-hora">
            {espera && !sinLeer && <span className="bandeja-item-reloj" title="El cliente escribió último"><Icon name="clock" /></span>}
            {c.fechaCorta}
          </span>
        </span>
        <span className="bandeja-item-linea">
          <span className={`bandeja-item-preview ${c.ultimoEsError ? 'is-error' : ''}`}>
            {quien && <span className="bandeja-item-quien">{quien}</span>} {c.ultimoMensaje}
          </span>
          {sinLeer > 0 && (
            <span className="bandeja-item-sin-leer" title={`${sinLeer} ${sinLeer === 1 ? 'mensaje' : 'mensajes'} sin leer`}>{sinLeer > 99 ? '99+' : sinLeer}</span>
          )}
        </span>
        <span className="bandeja-item-meta">
          <span className={`tag ${c.estadoInfo.clase}`}>{ICONO_ESTADO[c.estado] && <Icon name={ICONO_ESTADO[c.estado]} />}{c.estadoInfo.label}</span>
          {!c.botActivo && <span className="bandeja-item-pausado"><Icon name="pause" /> Bot pausado</span>}
        </span>
      </span>
    </button>
  );
}

// Al pie de la lista: al verse, pide los siguientes. Si no hay más, lo dice
// (solo cuando ya se cargó más de un lote, para no ensuciar listas cortas).
function FinDeLista({ hayMas, cargando, onMas, mostrados, total, tope }) {
  const ref = useRef(null);
  const onMasRef = useRef(onMas);
  onMasRef.current = onMas;
  useEffect(() => {
    if (!hayMas || !ref.current) return undefined;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) onMasRef.current(); }, { rootMargin: '240px 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [hayMas, mostrados]);

  if (hayMas || cargando) {
    return (
      <div ref={ref} className="bandeja-fin">
        {cargando ? <CargaRyu chico texto="Cargando más chats…" />
          : <button type="button" className="bandeja-fin-mas" onClick={onMas}>Ver más chats</button>}
      </div>
    );
  }
  if (tope) return <div className="bandeja-fin">Se muestran los {mostrados} más recientes. Buscá por nombre o número para encontrar otros.</div>;
  if (total > LOTE) return <div className="bandeja-fin is-total"><span><strong>{total}</strong> chats en total</span></div>;
  return null;
}

function ListaCargando() {
  return (
    <div className="bandeja-items" aria-busy="true">
      {Array.from({ length: 7 }, (_, i) => (
        <div key={i} className="bandeja-item is-cargando">
          <span className="chat-avatar skeleton-circle" />
          <span className="bandeja-item-cuerpo">
            <span className="skeleton" style={{ width: `${45 + (i % 3) * 12}%` }} />
            <span className="skeleton" style={{ width: '82%' }} />
          </span>
        </div>
      ))}
    </div>
  );
}

function ConversacionCargando() {
  return (
    <div className="conv-hilo" aria-busy="true">
      {[60, 45, 70, 35].map((w, i) => (
        <div key={i} className={`msj ${i % 2 ? 'msj-bot' : 'msj-cliente'} is-cargando`} style={{ width: `${w}%` }}>
          <span className="skeleton" style={{ width: '90%' }} />
        </div>
      ))}
    </div>
  );
}

// ── Conversación ────────────────────────────────────────────────────────────

function Conversacion({ clienteId, chat, botGeneralApagado, envioHabilitado, adjuntosHabilitados, onCerrar, onCambio, setChat, humano, reclamos, onReclamo }) {
  const { usuario } = useAuth();
  const avisar = useAvisar();
  const [guardandoBot, setGuardandoBot] = useState(false);
  const [ensenar, setEnsenar] = useState(null);
  const [soltado, setSoltado] = useState(null); // archivo que se arrastró a la conversación
  const base = `/clientes/${clienteId}/chats/${encodeURIComponent(chat.userId)}`;
  // Responder, pausar el bot y cambiar estados: editar en Chats o en Reclamos (perfil).
  const permisoChats = usePermiso('chats');
  const permisoReclamos = usePermiso('reclamos');
  const puedeResponder = permisoChats.editar || permisoReclamos.editar;
  const puedeEnsenar = usePermiso('ia').editar;
  const puedeEnviar = puedeResponder && envioHabilitado && chat.ventanaAbierta && adjuntosHabilitados;

  const cambiarBot = async (activo) => {
    setGuardandoBot(true);
    try {
      const r = await api(`${base}/bot`, { method: 'POST', body: { activo } });
      setChat(c => ({ ...c, botActivo: r.activo, botPausaIndefinida: false, botActualizadoPor: usuario.email, botActualizadoEn: null }));
      avisar(r);
      onCambio();
    } catch (err) { avisar(err); }
    setGuardandoBot(false);
  };

  // Pausa indefinida: el bot queda pausado y nada automático lo vuelve a prender
  // (en AguirreSRL se reactiva solo tras 1 h sin mensajes). Solo se levanta a mano.
  const cambiarIndefinida = async (indefinida) => {
    setGuardandoBot(true);
    try {
      const r = await api(`${base}/bot`, { method: 'POST', body: { indefinida } });
      setChat(c => ({ ...c, botActivo: false, botPausaIndefinida: r.indefinida, botActualizadoPor: usuario.email, botActualizadoEn: null }));
      avisar(r);
      onCambio();
    } catch (err) { avisar(err); }
    setGuardandoBot(false);
  };

  // Saca el chat de "Revisión Humana" sin reactivar el bot.
  const marcarAtendido = async () => {
    try {
      avisar(await api(`${base}/revision/atender`, { method: 'POST' }));
      setChat(c => ({ ...c, revisionHumana: false }));
      onCambio();
    } catch (err) { avisar(err); }
  };

  // Atención Humana: un chat ya atendido se puede volver a abrir.
  const volverAPendiente = async () => {
    try {
      avisar(await api(`/clientes/${clienteId}/humano-solicitado/${encodeURIComponent(chat.userId)}/estado`, { method: 'POST', body: { estado: 'pendiente' } }));
      setChat(c => ({ ...c, revisionHumana: true }));
      onCambio();
    } catch (err) { avisar(err); }
  };

  const ayudaBot = chat.botActivo
    ? 'El bot contesta solo cada mensaje de este número. Pausalo si querés atenderlo vos.'
    : `El bot no le contesta nada a este número hasta que lo actives.${chat.botPausaIndefinida ? ' Pausa indefinida: no se reactiva solo.' : ''} Los mensajes nuevos se siguen viendo acá.${chat.botActualizadoEn ? ` Pausado el ${chat.botActualizadoEn}${chat.botActualizadoPor ? ` por ${chat.botActualizadoPor}` : ''}.` : ''}`;

  const hayNotas = botGeneralApagado || chat.revisionHumana || reclamos?.length > 0 || (humano && !chat.revisionHumana);

  return (
    <>
      <header className="conv-head">
        <button type="button" className="icon-btn conv-volver" aria-label="Volver a los chats" onClick={onCerrar}><Icon name="arrowLeft" /></button>
        <Avatar userId={chat.userId} nombre={chat.nombreVisible} grande />
        <div className="conv-info">
          <NombreContacto base={base} chat={chat} setChat={setChat} onCambio={onCambio} />
          <span className="conv-sub">
            {chat.nombreVisible && <span className="conv-tel">{chat.numero}</span>}
            {chat.nombre && chat.nombrePerfil && chat.nombre !== chat.nombrePerfil && (
              <span title="Nombre de su perfil de WhatsApp">“{chat.nombrePerfil}”</span>
            )}
            <span>{chat.cantidad} {plural(chat.cantidad, 'mensaje')}</span>
            <span className="conv-estado"><EstadoChat base={base} chat={chat} setChat={setChat} onCambio={onCambio} soloVer={!puedeResponder} /></span>
          </span>
        </div>
        <div className="conv-bot">
          <BotSwitch
            compacto
            activo={chat.botActivo}
            onToggle={cambiarBot}
            guardando={guardandoBot}
            titulo={{ on: 'Bot respondiendo', off: 'Bot pausado' }}
            texto={{ on: 'Contesta automáticamente', off: chat.botPausaIndefinida ? 'Hasta que lo actives' : 'Respondés vos' }}
            ayuda={ayudaBot}
            bloqueado={!puedeResponder}
          />
          {puedeResponder && (
            <label className={`conv-bot-indefinida meta-check ${chat.botPausaIndefinida ? 'is-on' : ''}`}
              title="El bot queda pausado en este chat y no se reactiva solo: solo vuelve cuando lo actives a mano.">
              <input type="checkbox" checked={Boolean(chat.botPausaIndefinida)} disabled={guardandoBot}
                onChange={e => cambiarIndefinida(e.target.checked)} />
              Pausa indefinida
            </label>
          )}
        </div>
      </header>

      {/* Lo que hay que saber antes de leer: notas apoyadas arriba de la conversación. */}
      {hayNotas && (
        <div className="conv-notas">
          {botGeneralApagado && (
            <div className="conv-nota tono-rojo">
              <span className="conv-nota-icono"><Icon name="power" /></span>
              <div className="conv-nota-texto">
                <strong>El bot está apagado en general</strong>
                <span>No responde en ningún chat, tampoco en este.</span>
              </div>
              {puedeEnsenar && <Link to="/configuracion-ia" className="btn btn-sm btn-outline">Encenderlo</Link>}
            </div>
          )}
          {chat.revisionHumana && (
            <NotaCaso tono="rojo" icono="headset" titulo="Humano solicitado" fecha={chat.revisionHumanaFecha}
                      accion={puedeResponder && (
                        <>
                          {!chat.botActivo && (
                            <button type="button" className="btn btn-sm btn-primary" onClick={() => cambiarBot(true)} disabled={guardandoBot}
                                    title="Lo da por atendido y el bot vuelve a contestar en este chat">
                              {guardandoBot ? <CargaRyu chico /> : <Icon name="bot" />} Listo, que siga el bot
                            </button>
                          )}
                          <button type="button" className="btn btn-sm btn-outline" onClick={marcarAtendido} disabled={guardandoBot}
                                  title="Lo da por atendido y el bot sigue pausado: seguís respondiendo vos">
                            <Icon name="user" /> Atendido, sigo yo
                          </button>
                        </>
                      )}>
              <p>{chat.revisionHumanaMotivo || 'Pidió hablar con una persona.'}</p>
            </NotaCaso>
          )}
          {reclamos?.length > 0 && <ReclamoDelChat clienteId={clienteId} reclamos={reclamos} onCambio={onReclamo} />}
          {humano && !chat.revisionHumana && (
            <div className="conv-nota tono-verde" role="status">
              <span className="conv-nota-icono"><Icon name="check" /></span>
              <div className="conv-nota-texto">
                <strong>Atendido</strong>
                <span>
                  {humano.motivo || 'Pidió hablar con una persona.'}
                  {(humano.atendidaPor || humano.atendidaEn) && <> · Lo atendió {humano.atendidaPor || 'tu equipo'}{humano.atendidaEn && ` el ${humano.atendidaEn.slice(0, 17)}`}</>}
                </span>
              </div>
              {puedeResponder && <button type="button" className="btn btn-sm btn-outline" onClick={volverAPendiente}><Icon name="refresh" /> Volver a pendiente</button>}
            </div>
          )}
        </div>
      )}

      <Hilo mensajes={chat.mensajes} miEmail={usuario.email} clienteId={clienteId}
            onSoltar={puedeEnviar ? setSoltado : null}
            onEnsenar={puedeEnsenar ? (pregunta, respuesta) => setEnsenar({ pregunta, respuesta, origenUserId: chat.userId }) : null} />
      <AprendizajeForm clienteId={clienteId} inicial={ensenar} onClose={() => setEnsenar(null)} />

      {!puedeResponder ? (
        <ComposerOff icono="eye" titulo="Solo lectura" texto="Tu perfil puede leer esta conversación, pero no responder." />
      ) : !envioHabilitado ? (
        <ComposerOff icono="lock" titulo="Responder desde el portal no está activo"
                     texto={usuario.rol === 'admin'
                       ? 'Falta configurar BOT_URL y BOT_API_TOKEN en el portal.'
                       : 'Escribinos y lo dejamos andando para tu cuenta.'} />
      ) : !chat.ventanaAbierta ? (
        <ComposerOff tono="espera" icono="clock" titulo="Pasaron más de 24 horas desde su último mensaje"
                     texto="WhatsApp solo deja escribirle a quien te escribió hace menos de un día. Apenas te vuelva a escribir, vas a poder responderle desde acá. Mientras tanto, podés leer todo el chat." />
      ) : (
        <Composer key={chat.userId} base={base} chat={chat} onEnviado={onCambio} adjuntos={adjuntosHabilitados}
                  soltado={soltado} onSoltadoUsado={() => setSoltado(null)} />
      )}
    </>
  );
}

// Lugar del campo de respuesta cuando no se puede escribir: qué pasa y qué esperar.
function ComposerOff({ icono, titulo, texto, tono = '' }) {
  return (
    <div className={`conv-composer-off ${tono ? `tono-${tono}` : ''}`} role="status">
      <span className="conv-composer-off-icono"><Icon name={icono} /></span>
      <div><strong>{titulo}</strong><span>{texto}</span></div>
    </div>
  );
}

// El nombre del contacto se toca para cambiarlo: se edita en el lugar, con la
// misma letra del título. Enter guarda, Esc cancela (está en el tooltip de cada
// botón); si tiene uno propio, se puede volver al de su perfil de WhatsApp.
function NombreContacto({ base, chat, setChat, onCambio }) {
  const avisar = useAvisar();
  const [editando, setEditando] = useState(false);
  const [nombre, setNombre] = useState('');
  const [guardando, setGuardando] = useState(false);
  const input = useRef(null);
  const actual = chat.nombre || chat.nombrePerfil || '';

  useEffect(() => { if (editando) { input.current?.focus(); input.current?.select(); } }, [editando]);

  const abrir = () => { setNombre(actual); setEditando(true); };

  const guardar = async (valor) => {
    const limpio = valor.trim();
    // Sin cambios (o el mismo de WhatsApp que ya se veía): no hay nada que guardar.
    if (limpio === (chat.nombre || '') || (!chat.nombre && limpio === (chat.nombrePerfil || ''))) { setEditando(false); return; }
    setGuardando(true);
    try {
      const r = await api(`${base}/nombre`, { method: 'POST', body: { nombre: limpio } });
      avisar(r);
      setChat(c => ({ ...c, nombre: r.nombre || null, nombreVisible: r.nombre || c.nombrePerfil || null }));
      setEditando(false);
      onCambio();
    } catch (err) { avisar(err); }
    setGuardando(false);
  };

  if (!editando) {
    const tieneNombre = Boolean(chat.nombreVisible);
    return (
      <div className="conv-nombre">
        <button type="button" className="conv-nombre-btn" onClick={abrir}
                title={chat.nombre ? 'Cambiar el nombre' : tieneNombre ? 'Ponerle otro nombre (el de ahora es el de su WhatsApp)' : 'Ponerle un nombre'}>
          <strong>{chat.nombreVisible || chat.numero}</strong>
          <span className="conv-nombre-lapiz"><Icon name="edit" /></span>
        </button>
      </div>
    );
  }
  return (
    <form className="conv-nombre-form" onSubmit={e => { e.preventDefault(); guardar(nombre); }}
          onKeyDown={e => { if (e.key === 'Escape' && !guardando) { e.stopPropagation(); setEditando(false); } }}>
      <div className="conv-nombre-campo">
        <input ref={input} type="text" maxLength={100} value={nombre} onChange={e => setNombre(e.target.value)} disabled={guardando}
               placeholder="Ej: Juan de Palermo" aria-label="Nombre del contacto" size={Math.max(10, Math.min(nombre.length + 1, 34))} />
        <button type="submit" className="conv-nombre-ok" disabled={guardando} title="Guardar (Enter)" aria-label="Guardar">
          {guardando ? <CargaRyu chico /> : <Icon name="check" />}
        </button>
        <button type="button" className="conv-nombre-no" onClick={() => setEditando(false)} disabled={guardando} title="Cancelar (Esc)" aria-label="Cancelar">
          <Icon name="x" />
        </button>
      </div>
      {chat.nombre && chat.nombrePerfil && chat.nombre !== chat.nombrePerfil && (
        <button type="button" className="conv-nombre-perfil" onClick={() => guardar('')} disabled={guardando}>
          Volver al de WhatsApp: “{chat.nombrePerfil}”
        </button>
      )}
    </form>
  );
}

// Lo que preguntó el cliente antes de la respuesta `i`: sus mensajes seguidos
// más cercanos hacia atrás, para precargar "Enseñarle esto al bot".
function preguntaAntes(mensajes, i) {
  let j = i - 1;
  while (j >= 0 && mensajes[j].role !== 'user') j--;
  const partes = [];
  while (j >= 0 && mensajes[j].role === 'user') partes.unshift(mensajes[j--].content);
  return partes.join(' ').slice(0, 300);
}

// Conversación: arranca abajo de todo, como en WhatsApp. Si llega un mensaje y
// estabas abajo, baja sola; si subiste a leer algo viejo, no te mueve.
function Hilo({ mensajes, miEmail, clienteId, onEnsenar, onSoltar }) {
  const ref = useRef(null);
  const estabaAbajo = useRef(true);
  const [hayNuevosAbajo, setHayNuevosAbajo] = useState(false);
  const [foto, setFoto] = useState(null);
  const [arrastrando, setArrastrando] = useState(false);
  const cerrarFoto = useCallback(() => setFoto(null), []);
  // Una foto o un video que termina de cargar agranda el hilo: si estabas abajo, sigue abajo.
  const alCargarMedia = () => {
    const el = ref.current;
    if (el && estabaAbajo.current) el.scrollTop = el.scrollHeight;
  };
  const conArchivos = e => Array.from(e.dataTransfer?.types || []).includes('Files');
  const arrastre = onSoltar ? {
    onDragOver: e => { if (conArchivos(e)) { e.preventDefault(); setArrastrando(true); } },
    onDragLeave: e => { if (!e.currentTarget.contains(e.relatedTarget)) setArrastrando(false); },
    onDrop: e => {
      if (!conArchivos(e)) return;
      e.preventDefault();
      setArrastrando(false);
      const archivo = e.dataTransfer.files?.[0];
      if (archivo) onSoltar(archivo);
    },
  } : {};
  const ultimoId = mensajes.length ? mensajes[mensajes.length - 1].id : null;
  const ultimoIdPrevio = useRef(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const primeraVez = ultimoIdPrevio.current === null;
    const llegoAlgo = !primeraVez && ultimoId !== ultimoIdPrevio.current;
    ultimoIdPrevio.current = ultimoId;
    if (primeraVez || estabaAbajo.current) {
      el.scrollTop = el.scrollHeight;
      setHayNuevosAbajo(false);
    } else if (llegoAlgo) {
      setHayNuevosAbajo(true);
    }
  }, [ultimoId]);

  const alScrollear = () => {
    const el = ref.current;
    estabaAbajo.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    if (estabaAbajo.current) setHayNuevosAbajo(false);
  };

  const bajar = () => {
    const el = ref.current;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setHayNuevosAbajo(false);
  };

  let diaAnterior = null;
  return (
    <div className={`conv-hilo-wrap ${arrastrando ? 'is-soltando' : ''}`} {...arrastre}>
      {arrastrando && <div className="adj-soltar"><Icon name="paperclip" /> Soltá el archivo para mandarlo</div>}
      <VisorFoto foto={foto} onCerrar={cerrarFoto} />
      <div className="conv-hilo" ref={ref} onScroll={alScrollear}>
        {mensajes.map((m, i) => {
          const separador = m.dia !== diaAnterior;
          diaAnterior = m.dia;
          const clase = m.role === 'user' ? 'msj-cliente' : m.enviadoPor ? 'msj-humano' : 'msj-bot';
          return (
            <Fragment key={m.id}>
              {separador && <div className="conv-dia"><span>{m.dia}</span></div>}
              <div className={`msj ${clase} ${m.esError ? 'msj-error' : ''} ${m.adjuntoId ? `msj-adjunto msj-adj-${m.adjuntoTipo}` : ''}`}>
                {m.role !== 'user' && m.enviadoPor && (
                  <span className="msj-autor"><Icon name="user" /> {m.enviadoPor === miEmail ? 'Vos' : m.enviadoPor}</span>
                )}
                {m.role !== 'user' && !m.enviadoPor && <span className="msj-autor"><Icon name="bot" /> Bot</span>}
                {m.adjuntoId && (
                  <AdjuntoMensaje m={m} clienteId={clienteId} onCarga={alCargarMedia}
                                  onAbrirFoto={(url, nombre) => setFoto({ url, nombre })} />
                )}
                {textoMensaje(m) && <div className="msj-texto">{textoMensaje(m)}</div>}
                <span className="msj-pie">
                  {m.role !== 'user' && m.enviadoPor && !m.adjuntoId && onEnsenar && (
                    <button type="button" className="msj-ensenar" title="Guardar esta respuesta para que el bot la use con otros clientes"
                            onClick={() => onEnsenar(preguntaAntes(mensajes, i), String(m.content || '').slice(0, 1000))}>
                      <Icon name="sparkles" /> Enseñarle esto al bot
                    </button>
                  )}
                  {m.hora}
                </span>
              </div>
            </Fragment>
          );
        })}
      </div>
      {hayNuevosAbajo && (
        <button type="button" className="conv-nuevos" onClick={bajar}>Mensajes nuevos <Icon name="chevronDown" /></button>
      )}
    </div>
  );
}

// Botón para mandar un formulario de WhatsApp publicado (ver Formularios.jsx).
// La lista se pide recién al abrir (cada consulta va a Meta).
function EnviarFormulario({ base, onEnviado }) {
  const avisar = useAvisar();
  const [abierto, setAbierto] = useState(false);
  const [lista, setLista] = useState(null);
  const [enviando, setEnviando] = useState(null);
  const rutaFormularios = `${base.split('/chats/')[0]}/whatsapp/formularios/publicados`;

  const abrir = async () => {
    setAbierto(true);
    setLista(null);
    try { setLista((await api(rutaFormularios)).formularios || []); } catch (err) { avisar(err); setAbierto(false); }
  };

  const mandar = async (flowId) => {
    setEnviando(flowId);
    try {
      avisar(await api(`${base}/formulario`, { method: 'POST', body: { flowId } }));
      setAbierto(false);
      onEnviado();
    } catch (err) { avisar(err); }
    setEnviando(null);
  };

  return (
    <>
      <button type="button" className="compo-formulario" onClick={abrir} title="Mandar un formulario de WhatsApp">
        <Icon name="list" /> <span className="chat-composer-formulario">Formulario</span>
      </button>
      <Modal open={abierto} onClose={() => setAbierto(false)}>
        <h3>Mandar un formulario</h3>
        <p className="form-intro">Le llega como un botón en el chat: la persona completa los datos sin salir de WhatsApp y la respuesta te vuelve acá.</p>
        {!lista ? <CargaRyu chico texto="Buscando tus formularios…" />
          : lista.length === 0 ? (
            <div className="form-vacio">
              <ol className="form-pasos">
                <li><span>1</span> Armás el formulario una sola vez, con las preguntas que necesites.</li>
                <li><span>2</span> Lo mandás desde cualquier chat con un toque.</li>
                <li><span>3</span> Lo que responde queda en el chat y en Formularios.</li>
              </ol>
              <div className="form-ejemplos" aria-label="Ejemplos">
                <span><Icon name="flag" /> Reclamo <small>abre el reclamo solo</small></span>
                <span><Icon name="truck" /> Datos de envío</span>
                <span><Icon name="calendar" /> Turno</span>
              </div>
              <Link to="/formularios" className="btn btn-primary form-crear" onClick={() => setAbierto(false)}>
                <Icon name="plus" /> Crear mi primer formulario
              </Link>
            </div>
          ) : (
            <>
              <div className="chat-formularios">
                {lista.map(x => (
                  <button key={x.flowId} type="button" className="form-opcion" disabled={Boolean(enviando)} onClick={() => mandar(x.flowId)}>
                    <span className="form-opcion-nombre">{x.nombre}</span>
                    <span className="form-opcion-accion">
                      {enviando === x.flowId ? <CargaRyu chico /> : <Icon name="send" />} Mandar
                    </span>
                  </button>
                ))}
              </div>
              <Link to="/formularios" className="form-otro" onClick={() => setAbierto(false)}>Armar otro formulario</Link>
            </>
          )}
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={() => setAbierto(false)}>Cerrar</button>
        </div>
      </Modal>
    </>
  );
}

// 1500 min -> "1 d 1 h", 90 -> "1 h 30 min", 40 -> "40 min".
function tiempoRestante(min) {
  const h = Math.floor(min / 60);
  return h ? `${h} h ${min % 60} min` : `${min} min`;
}

// Caja para responder: Enter envía, Shift+Enter baja de línea, crece con el texto.
// Como en WhatsApp: clip para adjuntar (o pegar / arrastrar un archivo), el texto
// va como epígrafe, y con el campo vacío el micrófono graba una nota de voz.
// adjuntos = false: "Próximamente" (ADJUNTOS_ACTIVOS apagado): el clip y el micrófono se ven pero solo avisan.
function Composer({ base, chat, onEnviado, adjuntos, soltado, onSoltadoUsado }) {
  const avisar = useAvisar();
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [adjunto, setAdjunto] = useState(null);
  const [grabando, setGrabando] = useState(false);
  const area = useRef(null);
  const selector = useRef(null);
  const puedeGrabar = adjuntos && Boolean(navigator.mediaDevices?.getUserMedia && formatoGrabacion());
  const proximamente = () => avisar({ ok: true, tipo: 'warning', mensaje: 'Próximamente: Fotos, Audios Y Documentos Desde El Chat' });
  // Respuestas rápidas: "/" + atajo al principio (sin espacios) abre el menú, como en WhatsApp Business.
  const rutaCliente = base.split('/chats/')[0];
  const rapidas = useRespuestasRapidas(rutaCliente);
  const [indiceRapida, setIndiceRapida] = useState(0);
  const [menuRapidasCerrado, setMenuRapidasCerrado] = useState(false);
  const [administrarRapidas, setAdministrarRapidas] = useState(false);
  const filtroRapida = /^\/(\S*)$/.exec(texto)?.[1];
  const menuRapidas = filtroRapida !== undefined && !menuRapidasCerrado && !adjunto;
  const opcionesRapidas = menuRapidas && rapidas.lista ? filtrarRespuestasRapidas(rapidas.lista, filtroRapida) : [];
  const { cargar: cargarRapidas } = rapidas;

  useEffect(() => { if (menuRapidas) cargarRapidas(); }, [menuRapidas, cargarRapidas]);
  useEffect(() => { setIndiceRapida(0); }, [filtroRapida]);

  const usarRapida = (r) => {
    setTexto(r.mensaje);
    requestAnimationFrame(() => {
      const el = area.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  };

  // Con el menú abierto las flechas eligen, Enter / Tab usan la respuesta y Escape lo cierra. true = la tecla era del menú.
  const teclaMenuRapidas = (e) => {
    if (!menuRapidas) return false;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMenuRapidasCerrado(true); return true; }
    if (!opcionesRapidas.length) return false;
    if (e.key === 'ArrowDown') { e.preventDefault(); setIndiceRapida(i => (i + 1) % opcionesRapidas.length); return true; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setIndiceRapida(i => (i - 1 + opcionesRapidas.length) % opcionesRapidas.length); return true; }
    if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
      e.preventDefault();
      usarRapida(opcionesRapidas[Math.min(indiceRapida, opcionesRapidas.length - 1)]);
      return true;
    }
    return false;
  };

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [texto]);

  // La vista previa usa una URL del navegador: se libera al cambiarla o al salir.
  useEffect(() => () => { if (adjunto) URL.revokeObjectURL(adjunto.url); }, [adjunto]);

  const elegir = async (file) => {
    if (!file) return;
    try {
      setAdjunto(await prepararArchivo(file));
      area.current?.focus();
    } catch (err) {
      avisar({ ok: false, tipo: 'warning', mensaje: err.message });
    }
  };

  useEffect(() => {
    if (!soltado) return;
    elegir(soltado);
    onSoltadoUsado();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soltado]);

  const mandarArchivo = async (archivo, { caption = '', notaVoz = false } = {}) => {
    const datos = new FormData();
    datos.append('archivo', archivo, archivo.name);
    if (caption) datos.append('texto', caption);
    if (notaVoz) datos.append('notaVoz', '1');
    return api(`${base}/adjunto`, { method: 'POST', body: datos });
  };

  const enviar = async (e) => {
    e?.preventDefault();
    if ((!texto.trim() && !adjunto) || enviando) return;
    setEnviando(true);
    try {
      if (adjunto) {
        // El audio no lleva epígrafe en WhatsApp: el texto sale después, en otro mensaje.
        const conEpigrafe = adjunto.tipo !== 'audio';
        avisar(await mandarArchivo(adjunto.archivo, { caption: conEpigrafe ? texto.trim().slice(0, 1024) : '' }));
        setAdjunto(null);
        if (!conEpigrafe && texto.trim()) await api(`${base}/enviar`, { method: 'POST', body: { texto } });
      } else {
        avisar(await api(`${base}/enviar`, { method: 'POST', body: { texto } }));
      }
      setTexto('');
      onEnviado();
    } catch (err) { avisar(err); }
    setEnviando(false);
    area.current?.focus();
  };

  const enviarNotaVoz = async (archivo) => {
    setGrabando(false);
    setEnviando(true);
    try {
      avisar(await mandarArchivo(archivo, { notaVoz: true }));
      onEnviado();
    } catch (err) { avisar(err); }
    setEnviando(false);
  };

  // Pegar una captura o un archivo copiado.
  const alPegar = (e) => {
    const archivo = Array.from(e.clipboardData?.files || [])[0];
    if (!archivo) return;
    e.preventDefault();
    if (adjuntos) elegir(archivo);
    else proximamente();
  };

  if (grabando) {
    return (
      <div className="conv-composer">
        <GrabadorVoz onListo={enviarNotaVoz} onCancelar={() => setGrabando(false)}
                     onError={(mensaje) => { setGrabando(false); avisar({ ok: false, tipo: 'warning', mensaje }); }} />
      </div>
    );
  }

  const vacio = !texto.trim() && !adjunto;
  const largoMax = adjunto && adjunto.tipo !== 'audio' ? 1024 : 4096;

  return (
    <form className="conv-composer" onSubmit={enviar}>
      {adjunto && <AdjuntoPrevio adjunto={adjunto} onQuitar={() => setAdjunto(null)} />}
      <div className="adj-campo compo-caja">
        {adjuntos ? (
          <button type="button" className="icon-btn adj-clip" title="Adjuntar foto, video, audio o documento (o pegalo / arrastralo)"
                  onClick={() => selector.current?.click()} disabled={enviando}>
            <Icon name="paperclip" />
          </button>
        ) : (
          <button type="button" className="icon-btn adj-clip is-pronto" aria-disabled="true" onClick={proximamente}
                  title="Próximamente: mandar fotos, videos, audios, notas de voz y documentos">
            <Icon name="paperclip" /><span className="adj-pronto">Pronto</span>
          </button>
        )}
        {adjuntos && <input ref={selector} type="file" style={{ display: 'none' }} tabIndex={-1} onChange={e => { elegir(e.target.files?.[0]); e.target.value = ''; }} />}
        {menuRapidas && (
          <MenuRespuestasRapidas opciones={opcionesRapidas} indice={indiceRapida} cargando={!rapidas.lista}
                                 onElegir={usarRapida} onAdministrar={() => setAdministrarRapidas(true)} />
        )}
        <textarea
          ref={area}
          rows={1}
          maxLength={largoMax}
          value={texto}
          onChange={e => { setTexto(e.target.value); setMenuRapidasCerrado(false); }}
          onPaste={alPegar}
          onBlur={() => setMenuRapidasCerrado(true)}
          onFocus={() => setMenuRapidasCerrado(false)}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing || teclaMenuRapidas(e)) return;
            if (e.key === 'Enter' && !e.shiftKey) enviar(e);
          }}
          placeholder={adjunto ? (adjunto.tipo === 'audio' ? 'Escribí un mensaje (opcional)…' : 'Agregá un epígrafe (opcional)…') : 'Escribí tu respuesta…'}
          aria-label="Tu respuesta"
          title="Enter envía · Shift + Enter baja de línea"
        />
        <button type="button" className="compo-formulario" onClick={() => { rapidas.cargar(); setAdministrarRapidas(true); }}
                title="Respuestas rápidas: escribí / en la respuesta para usarlas">
          <Icon name="zap" /> <span className="chat-composer-formulario">Rápidas</span>
        </button>
        <RespuestasRapidasModal open={administrarRapidas} onClose={() => { setAdministrarRapidas(false); area.current?.focus(); }}
                                rutaCliente={rutaCliente} lista={rapidas.lista} onCambio={rapidas.recargar} />
        <EnviarFormulario base={base} onEnviado={onEnviado} />
      </div>
      {vacio && puedeGrabar && !enviando ? (
        <button type="button" className="btn btn-outline compo-accion es-mic" onClick={() => setGrabando(true)}
                title="Grabar una nota de voz" aria-label="Grabar una nota de voz">
          <Icon name="mic" />
        </button>
      ) : (
        <button type="submit" className="btn btn-primary compo-accion" disabled={enviando || vacio}
                title="Enviar (Enter)" aria-label="Enviar">
          {enviando ? <CargaRyu chico /> : <Icon name="send" />}
        </button>
      )}
      <div className="conv-composer-hint">
        <span className={`conv-ventana ${chat.ventanaRestante < 120 ? 'es-poco' : ''}`}
              title="WhatsApp solo deja escribirle a una persona hasta 24 hs después de su último mensaje. Si se pasa, tiene que volver a escribir.">
          <Icon name="clock" /> Te quedan <strong>{tiempoRestante(chat.ventanaRestante)}</strong> para responderle
        </span>
        {chat.botActivo && <span>Al enviar, el bot se pausa en este chat</span>}
      </div>
    </form>
  );
}
