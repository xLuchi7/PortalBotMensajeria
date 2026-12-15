import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useClienteId } from '../lib/auth.jsx';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import { CargaFlotante, CeldaFecha, Empty, ErrorCarga, PageHelp, Pagination, Stat, Stats, TablaCargando, paginaDe, useTitulo } from '../components/ui.jsx';
import VentasPestanas from '../components/VentasPestanas.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { api, useApi } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';
import { fecha, numero, plata, plural } from '../lib/format.js';

// Estado del carrito: [texto, tono del badge, explicación].
const ESTADO = {
  pendiente: ['Esperando', 'neutral', 'Todavía no pasaron las horas de espera: el link sale en la próxima revisión después de eso'],
  enviando: ['Enviando', 'info', 'Se está mandando el link en este momento'],
  enviado: ['Link enviado', 'info', 'Le mandamos el link y todavía no compró'],
  recuperado: ['Recuperado', 'success', 'Compró después de recibir el link'],
  compro_solo: ['Compró solo', 'neutral', 'Terminó la compra sin que le mandemos nada'],
  sin_contacto: ['Sin contacto', 'warning', 'El carrito no tiene email ni un teléfono válido para WhatsApp'],
  vencido: ['No enviado', 'neutral', 'Pasaron más de 72 hs sin que saliera el link. Podés mandarlo a mano'],
  error: ['Error', 'danger', 'No se pudo mandar el link. Mirá el detalle'],
};
// Filtros de la fila de chips (no_enviado junta sin contacto, vencidos y errores).
const FILTROS = [
  ['pendiente', 'Esperando', r => r.pendientes],
  ['enviado', 'Link enviado', r => r.sinComprar],
  ['recuperado', 'Recuperados', r => r.recuperados],
  ['no_enviado', 'No enviados', r => r.noEnviados],
  ['compro_solo', 'Compraron solos', r => r.compraronSolos],
];
const PERIODOS = [[7, '7 días'], [30, '30 días'], [90, '90 días'], [null, 'Todo']];
const HORAS = [1, 3, 6, 12, 23, 24, 48];
// A mano se puede mandar (o reenviar) mientras no haya comprado.
const SE_PUEDE_ENVIAR = ['pendiente', 'vencido', 'error', 'sin_contacto', 'enviado'];

function porcentaje(parte, total) {
  return total ? `${Math.round((parte / total) * 100)}%` : '-';
}

// Las fechas de CarritosAbandonados ya están en hora Argentina (datetime sin zona):
// llegan como ISO con Z, así que se leen con los getters UTC para no correrlas.
function fechaAr(valor) {
  if (!valor) return { dia: '', hora: '' };
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return fecha(valor);
  const p = n => String(n).padStart(2, '0');
  return { dia: `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`, hora: `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}` };
}
const fechaTexto = valor => { const { dia, hora } = fechaAr(valor); return dia ? `${dia} ${hora}` : ''; };

// "hace 2 h" / "en 4 h" desde un ISO.
function relativo(iso) {
  if (!iso) return '';
  const min = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  const abs = Math.abs(min);
  const t = abs < 1 ? 'un momento' : abs < 60 ? `${abs} min` : abs < 48 * 60 ? `${Math.round(abs / 60)} h` : `${Math.round(abs / 1440)} días`;
  return min >= 0 ? `en ${t}` : `hace ${t}`;
}

export default function Carritos() {
  useTitulo('Carritos Abandonados');
  const clienteId = useClienteId();
  const [params, setParams] = useSearchParams();
  const estado = FILTROS.some(([k]) => k === params.get('estado')) ? params.get('estado') : '';
  const dias = ['7', '90'].includes(params.get('dias')) ? Number(params.get('dias')) : params.get('dias') === 'todo' ? null : 30;
  const q = params.get('q') || '';
  const query = new URLSearchParams({ page: paginaDe(params), ...(estado ? { estado } : {}), ...(dias ? { dias } : {}), ...(q ? { buscar: q } : {}) });
  const { data, error, loading, cambiando, cambiaEn, reload, setData } = useApi(`/clientes/${clienteId}/carritos?${query}`);
  useEnVivo(['pedido'], reload);
  const [detalle, setDetalle] = useState(null);
  const [busqueda, setBusqueda] = useState(q);

  useEffect(() => {
    if (busqueda.trim() === q) return undefined;
    const t = setTimeout(() => cambiar({ q: busqueda.trim() }), 300);
    return () => clearTimeout(t);
  }, [busqueda]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mientras se copian los carritos de Shopify, se vuelve a pedir (como el Dashboard).
  useEffect(() => {
    if (!data?.sincronizando) return undefined;
    const t = setTimeout(reload, 4000);
    return () => clearTimeout(t);
  }, [data, reload]);

  const cambiar = (cambios) => {
    const nuevos = new URLSearchParams(params);
    for (const [k, v] of Object.entries(cambios)) {
      if (v) nuevos.set(k, v); else nuevos.delete(k);
    }
    nuevos.delete('page');
    setParams(nuevos, { replace: true });
  };

  const r = data?.resumen;
  const cfg = data?.config;
  const periodo = dias ? `en los últimos ${dias} días` : 'en total';

  return (
    <>
      <VentasPestanas sub="Las compras que quedaron a un paso de pagar en tu tienda, y cuánta plata recuperaste mandándoles el link." />
      <CargaFlotante visible={cambiaEn('dias')} detalle={periodo} />
      <PageHelp titulo="¿Cómo funciona?">
        <p>Cuando alguien completa sus datos en el checkout de tu tienda y no paga, Shopify guarda ese <strong>carrito abandonado</strong>. Cada 1 hora los revisamos solos y, cuando pasaron las horas de espera que elijas (23 hs por defecto), le mandamos <strong>una sola vez</strong> el link para terminar la compra, por mail y por WhatsApp.</p>
        <p>El link abre el checkout con todo lo que había elegido. Si compra en los 7 días siguientes, el carrito pasa a <strong>Recuperado</strong> y suma a la plata recuperada. Si terminó la compra antes de que le escribamos, queda como <strong>Compró solo</strong> y no se le manda nada.</p>
        <p>Por WhatsApp sale con una plantilla aprobada por Meta (la podés crear desde acá). El mail sale con el nombre de tu tienda, y si te responden, la respuesta llega al email de tu negocio.</p>
      </PageHelp>

      {data && !cfg?.conectado && (
        <div className="alert alert-info">Para recuperar carritos, conectá tu tienda de Shopify en <Link to={`/integraciones`}>Integraciones</Link>.</div>
      )}
      {cfg?.conectado && !cfg.permisoClientes && (
        <div className="alert alert-warning">
          Shopify todavía no nos deja ver el <strong>email</strong> de los clientes, así que por ahora los links salen solo por WhatsApp.
          Para sumar el mail, tocá <strong>Reconectar</strong> en <Link to={`/integraciones`}>Integraciones</Link> y en Shopify aceptá el permiso de clientes.
        </div>
      )}
      {cfg?.ultimoError && <div className="alert alert-error">{cfg.ultimoError}</div>}
      {data && !data.envioMensajes && cfg?.activo && (
        <div className="alert alert-warning">El portal todavía no puede mandar mensajes (falta configurar la conexión con el bot). Los carritos se siguen copiando, pero los links no salen.</div>
      )}

      {cfg?.conectado && (
        <Recuperacion clienteId={clienteId} cfg={cfg} sincronizando={data.sincronizando}
                      onCambio={(nueva, extra = {}) => setData(d => ({ ...d, config: nueva, ...extra }))} />
      )}

      {(!data || cfg?.conectado || r?.abandonados > 0 || r?.compraronSolos > 0) && <>
      <div className="links-toolbar">
        <div className="segmentado" role="radiogroup" aria-label="Período">
          {PERIODOS.map(([d, label]) => (
            <button key={label} type="button" role="radio" aria-checked={dias === d} className={dias === d ? 'active' : ''}
                    onClick={() => cambiar({ dias: d === 30 ? '' : d ? String(d) : 'todo' })}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <Embudo resumen={r} periodo={periodo} />

      <Stats>
        <Stat icono="wallet" tono="success" valor={r && plata(r.montoRecuperado)} texto={`recuperados ${periodo}`} cargando={!r} />
        <Stat icono="checkCircle" tono="success" valor={r?.recuperados} texto={`${plural(r?.recuperados, 'carrito recuperado', 'carritos recuperados')}${r?.enviados ? ` · ${porcentaje(r.recuperados, r.enviados)} de los links` : ''}`} cargando={!r} />
        <Stat icono="send" tono="info" valor={r?.enviados} texto={`${plural(r?.enviados, 'link enviado', 'links enviados')}${r ? ` · ${r.porEmail} por mail, ${r.porWhatsapp} por WhatsApp` : ''}`} cargando={!r} />
        <Stat icono="shoppingCart" tono="warning" valor={r && plata(r.montoAbandonado)} texto={`en ${r?.abandonados ?? ''} ${plural(r?.abandonados, 'carrito abandonado', 'carritos abandonados')}`} cargando={!r} />
      </Stats>

      <div className="chip-row links-filtros">
        <button type="button" className={`chip ${!estado ? 'active' : ''}`} onClick={() => cambiar({ estado: '' })}>
          Todos <span>{r ? r.abandonados + r.compraronSolos : '·'}</span>
        </button>
        {FILTROS.map(([clave, label, cuenta]) => (
          <button key={clave} type="button" className={`chip ${estado === clave ? 'active' : ''}`}
                  onClick={() => cambiar({ estado: estado === clave ? '' : clave })}>
            {label} <span>{r ? cuenta(r) : '·'}</span>
          </button>
        ))}
      </div>
      </>}

      <div className={`card ${loading && data && !cambiando ? 'is-loading' : ''}`}>
        <CargaFlotante enTarjeta visible={cambiando && !cambiaEn('dias')} titulo="Buscando los carritos" />
        <div className="tabla-toolbar">
          <label className="buscador">
            <Icon name="search" />
            <input type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)}
                   placeholder="Buscar por nombre, email, teléfono, producto o número de carrito…" aria-label="Buscar carritos" />
            {busqueda && <button type="button" className="buscador-limpiar" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda"><Icon name="x" /></button>}
          </label>
        </div>
        {error && !data ? <ErrorCarga error={error} onReintentar={reload} />
          : !data ? <TablaCargando columnas={7} />
          : !data.rows.length ? (
            <Empty icono="shoppingCart" titulo={q ? 'No hay carritos que coincidan con la búsqueda' : estado ? 'No hay carritos con este filtro' : data.sincronizando ? 'Buscando carritos en Shopify…' : 'No hay carritos abandonados'}>
              {q || estado ? 'Probá con otra búsqueda, período o estado.'
                : data.sincronizando ? 'La primera vez trae los últimos 30 días. Tarda unos segundos.'
                : cfg?.conectado ? 'Cuando alguien deje una compra sin pagar en tu tienda, la vas a ver acá.' : 'Conectá Shopify para empezar.'}
            </Empty>
          ) : (
            <>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th className="col-fecha">Abandonado</th><th>Cliente</th><th>Artículos</th>
                      <th className="col-num">Total</th><th className="col-center">Estado</th><th className="col-center">Envío</th><th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map(c => (
                      <tr key={c.id} className="carrito-fila" onClick={() => setDetalle(c)}>
                        <td className="col-fecha"><CeldaFecha {...fechaAr(c.creadoEn)} /></td>
                        <td><ContactoCarrito carrito={c} /></td>
                        <td><ResumenItems items={c.items} unidades={c.unidades} /></td>
                        <td className="col-num">
                          <strong>{plata(c.estado === 'recuperado' ? c.recuperadoTotal ?? c.total : c.total)}</strong>
                        </td>
                        <td className="col-center"><EstadoCarrito carrito={c} cfg={cfg} /></td>
                        <td className="col-center"><Canales carrito={c} /></td>
                        <td>
                          <button type="button" className="icon-btn" title="Ver detalle" onClick={(e) => { e.stopPropagation(); setDetalle(c); }}><Icon name="eye" /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={data.page} totalPages={data.totalPages} />
            </>
          )}
      </div>

      {detalle && (
        <DetalleCarrito carrito={detalle} cfg={cfg} clienteId={clienteId}
                        onCerrar={() => setDetalle(null)} onEnviado={(cerrar = true) => { if (cerrar) setDetalle(null); reload(); }} />
      )}
    </>
  );
}

// Abandonados → link enviado → recuperados, con el ancho proporcional a los abandonados.
function Embudo({ resumen: r, periodo }) {
  if (!r || !r.abandonados) return null;
  const pasos = [
    ['Abandonados', r.abandonados, plata(r.montoAbandonado), 'neutral'],
    ['Con link enviado', r.enviados, porcentaje(r.enviados, r.abandonados), 'info'],
    ['Recuperados', r.recuperados, plata(r.montoRecuperado), 'success'],
  ];
  return (
    <div className="card carritos-embudo" aria-label={`Embudo de recuperación ${periodo}`}>
      {pasos.map(([texto, n, extra, tono]) => (
        <div key={texto} className={`embudo-paso is-${tono}`}>
          <div className="embudo-cabeza">
            <span>{texto}</span>
            <strong>{n}</strong>
          </div>
          <div className="embudo-barra"><span style={{ width: `${Math.max(2, (n / r.abandonados) * 100)}%` }} /></div>
          <small>{extra}</small>
        </div>
      ))}
    </div>
  );
}

function Recuperacion({ clienteId, cfg, sincronizando, onCambio }) {
  const avisar = useAvisar();
  const [guardando, setGuardando] = useState(false);

  const guardar = async (cambios) => {
    setGuardando(true);
    try {
      const nueva = { activo: cfg.activo, email: cfg.email, whatsapp: cfg.whatsapp, horasEspera: cfg.horasEspera, ...cambios };
      const r = await api(`/clientes/${clienteId}/carritos/config`, { method: 'POST', body: nueva });
      onCambio(r.config);
      avisar(r);
    } catch (err) {
      avisar(err);
    }
    setGuardando(false);
  };

  const [revisando, setRevisando] = useState(false);
  const revisar = async () => {
    setRevisando(true);
    try {
      const r = await api(`/clientes/${clienteId}/carritos/revisar`, { method: 'POST' });
      onCambio(cfg, { sincronizando: true });
      avisar(r);
    } catch (err) {
      avisar(err);
    }
    setRevisando(false);
  };

  return (
    <div className={`card carritos-config ${cfg.activo ? 'is-on' : ''}`}>
      <div className="carritos-config-head">
        <div className="integracion-logo avisos-logo"><Icon name="refresh" /></div>
        <div className="carritos-config-titulo">
          <h2>Recuperación automática</h2>
          <p>
            {cfg.activo
              ? sincronizando
                ? <><span className="spinner spinner-sm" /> Revisando carritos…</>
                : <>Activa · se revisa sola cada 1 hora · próxima {relativo(cfg.proximaRevision)}{cfg.ultimaRevision ? ` · última ${relativo(cfg.ultimaRevision)}` : ''}</>
              : 'Pausada: los carritos se ven acá, pero no se manda ningún link.'}
          </p>
        </div>
        <button type="button" className="btn btn-outline btn-sm" onClick={revisar} disabled={revisando || sincronizando}
                title={cfg.activo
                  ? 'Trae ya los carritos nuevos de Shopify y manda los links que ya cumplieron las horas de espera, sin esperar a la próxima revisión automática.'
                  : 'Trae ya los carritos nuevos de Shopify. Con la recuperación pausada no se manda ningún link.'}>
          {sincronizando
            ? <><span className="spinner spinner-sm" /> Revisando…</>
            : <><Icon name="refresh" /> {cfg.activo ? 'Revisar y enviar ahora' : 'Actualizar desde Shopify'}</>}
        </button>
        <button type="button" role="switch" aria-checked={cfg.activo} aria-label={cfg.activo ? 'Pausar la recuperación' : 'Activar la recuperación'}
                className="mini-switch" disabled={guardando} onClick={() => guardar({ activo: !cfg.activo })}>
          <span />
        </button>
      </div>
      <p className="field-hint">
        {cfg.activo
          ? <>Se revisa solo cada 1 hora. Nadie recibe el link dos veces.</>
          : <>Con la recuperación pausada no se manda ningún link.</>}
      </p>

      <div className="carritos-canales">
        <div className={`aviso-item ${cfg.email ? 'is-on' : ''}`}>
          <div className="aviso-icono"><Icon name="mail" /></div>
          <div className="aviso-cuerpo">
            <div className="aviso-titulo">Por mail</div>
            <div className="aviso-texto">
              Un mail con las fotos de los productos y un botón para terminar la compra, a nombre de <strong>{cfg.tienda}</strong>.
              {!cfg.permisoClientes && <> <span className="carritos-nota">Necesita el permiso de clientes de Shopify.</span></>}
            </div>
          </div>
          <button type="button" role="switch" aria-checked={cfg.email} aria-label={`${cfg.email ? 'Desactivar' : 'Activar'} envío por mail`}
                  className="mini-switch" disabled={guardando} onClick={() => guardar({ email: !cfg.email })}>
            <span />
          </button>
        </div>

        <div className={`aviso-item ${cfg.whatsapp ? 'is-on' : ''}`}>
          <div className="aviso-icono"><Icon name="message" /></div>
          <div className="aviso-cuerpo">
            <div className="aviso-titulo">Por WhatsApp</div>
            <div className="aviso-texto">Desde el número del bot, con una plantilla aprobada por Meta. Si responde, sigue la charla con el bot.</div>
            {cfg.whatsapp && <EstadoPlantilla clienteId={clienteId} cfg={cfg} />}
          </div>
          <button type="button" role="switch" aria-checked={cfg.whatsapp} aria-label={`${cfg.whatsapp ? 'Desactivar' : 'Activar'} envío por WhatsApp`}
                  className="mini-switch" disabled={guardando} onClick={() => guardar({ whatsapp: !cfg.whatsapp })}>
            <span />
          </button>
        </div>
      </div>

      <label className="carritos-espera">
        Mandar el link a las
        <select value={cfg.horasEspera} disabled={guardando} onChange={e => guardar({ horasEspera: Number(e.target.value) })}>
          {[...new Set([...HORAS, cfg.horasEspera])].sort((a, b) => a - b).map(h => <option key={h} value={h}>{h} {plural(h, 'hora', 'horas')}</option>)}
        </select>
        de abandonado el carrito
      </label>
      <p className="field-hint">Se revisa sola cada 1 hora, así que el link sale entre las {cfg.horasEspera} y las {cfg.horasEspera + 1} hs. Los carritos de más de 72 hs ya no se mandan solos.</p>
    </div>
  );
}

const PLANTILLA_ESTADO = {
  APPROVED: ['Aprobada', 'success'],
  PENDING: ['En revisión de Meta', 'warning'],
  IN_APPEAL: ['En apelación', 'warning'],
  REJECTED: ['Rechazada', 'danger'],
  PAUSED: ['Pausada por Meta', 'danger'],
  DISABLED: ['Deshabilitada', 'danger'],
};

function EstadoPlantilla({ clienteId, cfg }) {
  const avisar = useAvisar();
  const { data, setData } = useApi(`/clientes/${clienteId}/carritos/plantilla?p=${cfg.plantilla}&i=${cfg.idioma}`);
  const [creando, setCreando] = useState(false);
  const [verTexto, setVerTexto] = useState(false);

  const crear = async () => {
    setCreando(true);
    try {
      const r = await api(`/clientes/${clienteId}/carritos/plantilla`, { method: 'POST' });
      setData(r.plantilla);
      avisar(r);
    } catch (err) {
      avisar(err);
      if (err.data?.detalle) avisar({ tipo: 'warning', mensaje: err.data.detalle });
    }
    setCreando(false);
  };

  if (!data) return <div className="carritos-plantilla"><span className="spinner spinner-sm" /> Consultando la plantilla…</div>;
  if (!data.disponible) return <div className="carritos-plantilla is-mal"><Icon name="alertTriangle" /> {data.motivo}</div>;
  const [texto, tono] = data.existe ? (PLANTILLA_ESTADO[data.estado] || [data.estado, 'neutral']) : ['No creada', 'warning'];

  return (
    <div className="carritos-plantilla">
      <span>Plantilla <code>{data.nombre}</code></span>
      <span className={`badge badge-sm badge-${tono}`}>{texto}</span>
      {data.motivo && <span className="carritos-nota">Motivo: {data.motivo}</span>}
      {!data.existe && (
        <button type="button" className="btn btn-primary btn-sm" onClick={crear} disabled={creando}>
          {creando ? <><span className="spinner spinner-sm" /> Creando…</> : <><Icon name="plus" /> Crear plantilla</>}
        </button>
      )}
      {data.existe && data.estado !== 'APPROVED' && (
        <button type="button" className="btn btn-outline btn-sm btn-actualizar" onClick={() => api(`/clientes/${clienteId}/carritos/plantilla?fresco=1`).then(setData).catch(avisar)}>
          <Icon name="refresh" /> Actualizar
        </button>
      )}
      <button type="button" className="link-btn" onClick={() => setVerTexto(v => !v)}>{verTexto ? 'Ocultar texto' : 'Ver texto'}</button>
      {verTexto && <pre className="carritos-plantilla-texto">{data.texto}</pre>}
      {!data.existe && <p className="field-hint">Se crea en tu cuenta de WhatsApp con categoría Marketing. Meta la revisa en minutos (a veces hasta 24 hs); hasta que esté aprobada, los links salen solo por mail.</p>}
    </div>
  );
}

function ContactoCarrito({ carrito: c }) {
  const contacto = c.email || (c.whatsapp ? numero(c.whatsapp) : c.telefono);
  return (
    <div className="contacto-texto carrito-contacto">
      <strong>{c.contactoNombre || 'Sin nombre'}</strong>
      <small>{contacto || 'Sin email ni teléfono'}</small>
    </div>
  );
}

function ResumenItems({ items, unidades }) {
  if (!items?.length) return <span className="field-hint">-</span>;
  const primero = items[0];
  return (
    <div className="carrito-items" title={items.map(i => `${i.cantidad}x ${i.nombre}${i.variante ? ` (${i.variante})` : ''}`).join('\n')}>
      {primero.imagen ? <img src={primero.imagen} alt="" loading="lazy" /> : <span className="carrito-items-sin"><Icon name="package" /></span>}
      <div className="links-items">
        <span>{primero.cantidad}x {primero.nombre}</span>
        {items.length > 1 ? <small>y {items.length - 1} más · {unidades} {plural(unidades, 'unidad', 'unidades')}</small>
          : primero.variante ? <small>{primero.variante}</small> : null}
      </div>
    </div>
  );
}

function EstadoCarrito({ carrito: c, cfg }) {
  const [texto, tono, ayuda] = ESTADO[c.estado] || [c.estado, 'neutral', ''];
  let sub = null;
  if (c.estado === 'pendiente' && cfg?.activo) {
    const faltan = cfg.horasEspera * 60 - c.minutosDesde;
    sub = faltan > 0 ? `sale en ~${Math.max(1, Math.round(faltan / 60))} h` : 'sale en la próxima revisión';
  }
  if (c.estado === 'recuperado' && c.recuperadoOrden) sub = c.recuperadoOrden;
  return (
    <div className="carrito-estado">
      <span className={`badge badge-${tono}`} title={ayuda}>{texto}</span>
      {sub && <small>{sub}</small>}
    </div>
  );
}

const CANAL = { enviado: ['is-ok', 'Enviado'], error: ['is-mal', 'Falló'], omitido: ['is-off', 'No se mandó'] };

function Canales({ carrito: c }) {
  if (!c.emailEstado && !c.whatsappEstado) return <span className="field-hint">-</span>;
  return (
    <div className="carrito-canales">
      {[['mail', 'Mail', c.emailEstado], ['message', 'WhatsApp', c.whatsappEstado]].map(([icono, nombre, est]) => {
        const [clase, texto] = CANAL[est] || ['is-off', 'No se mandó'];
        return <span key={nombre} className={`carrito-canal ${clase}`} title={`${nombre}: ${texto}`}><Icon name={icono} /></span>;
      })}
    </div>
  );
}

function DetalleCarrito({ carrito: c, cfg, clienteId, onCerrar, onEnviado }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const [enviando, setEnviando] = useState(false);
  // Por dónde sale el envío manual: arranca con los canales activos que el carrito
  // puede usar (o con todos los que puede, si la configuración no tiene ninguno).
  const tieneEmail = Boolean(c.email);
  const tieneWhatsapp = Boolean(c.whatsapp);
  const [canales, setCanales] = useState(() => {
    const email = tieneEmail && Boolean(cfg?.email);
    const whatsapp = tieneWhatsapp && Boolean(cfg?.whatsapp);
    return email || whatsapp ? { email, whatsapp } : { email: tieneEmail, whatsapp: tieneWhatsapp };
  });
  const reenvio = c.estado === 'enviado';
  // Error del último "Enviar link" de este modal (no se muestran errores guardados de envíos viejos).
  const [errorEnvio, setErrorEnvio] = useState(null);
  const checkoutAdmin = cfg?.shopDomain ? `https://${cfg.shopDomain}/admin/checkouts/${c.checkoutId}` : null;
  const ordenAdmin = cfg?.shopDomain && c.recuperadoOrdenId ? `https://${cfg.shopDomain}/admin/orders/${c.recuperadoOrdenId}` : null;
  const puedeEnviar = SE_PUEDE_ENVIAR.includes(c.estado) && c.url;

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(c.url);
      avisar({ tipo: 'success', mensaje: 'Link Copiado' });
    } catch {
      avisar({ tipo: 'warning', mensaje: 'No Se Pudo Copiar El Link' });
    }
  };
  const enviar = async () => {
    const elegidos = Object.keys(canales).filter(k => canales[k]);
    if (!elegidos.length) return avisar({ tipo: 'warning', mensaje: 'Elegí Al Menos Un Canal' });
    if (reenvio) {
      const si = await confirmar({
        titulo: '¿Reenviar el link?',
        mensaje: `Ya le mandamos el link${c.enviadoEn ? ` el ${fechaTexto(c.enviadoEn)}` : ''}. Lo va a recibir de nuevo por ${elegidos.map(k => (k === 'email' ? 'mail' : 'WhatsApp')).join(' y ')}.`,
        boton: 'Reenviar',
        peligro: false,
      });
      if (!si) return;
    }
    setEnviando(true);
    setErrorEnvio(null);
    try {
      const r = await api(`/clientes/${clienteId}/carritos/${c.id}/enviar`, { method: 'POST', body: { canales: elegidos } });
      avisar(r);
      if (r.estado === 'error') {
        // Queda abierto con el motivo, para poder corregir y reintentar.
        setErrorEnvio(r.detalle || 'No se pudo enviar el link.');
        setEnviando(false);
        onEnviado(false);
        return;
      }
      if (r.detalle) avisar({ tipo: 'warning', mensaje: r.detalle });
      onEnviado();
    } catch (err) {
      avisar(err);
      setEnviando(false);
    }
  };

  const [texto, , ayuda] = ESTADO[c.estado] || [c.estado];
  const pasos = [
    ['Abandonó el carrito', c.creadoEn, true],
    [c.enviadoEn ? `Le mandamos el link${c.enviadoPor ? ` (a mano, ${c.enviadoPor})` : ''}` : 'Link sin enviar', c.enviadoEn, Boolean(c.enviadoEn)],
    [c.estado === 'recuperado' ? `Compró${c.recuperadoOrden ? ` (${c.recuperadoOrden})` : ''}` : c.estado === 'compro_solo' ? 'Compró por su cuenta' : 'Todavía no compró',
      c.recuperadoEn || c.completadoEn, ['recuperado', 'compro_solo'].includes(c.estado)],
  ];

  return (
    <Modal open onClose={onCerrar} wide>
      <h3>Carrito {c.nombre}</h3>
      <p className="carrito-detalle-estado"><strong>{texto}</strong> · {ayuda}</p>

      <ol className="carrito-linea">
        {pasos.map(([t, f, hecho]) => (
          <li key={t} className={hecho ? 'is-hecho' : ''}><span>{t}</span>{f && <small>{fechaTexto(f)}</small>}</li>
        ))}
      </ol>

      <div className="pedido-shopify">
        <div className="pedido-shopify-datos">
          <div><span>Cliente</span><strong>{c.contactoNombre || 'Sin nombre'}</strong></div>
          <div><span>Email</span><strong>{c.email || '-'}</strong></div>
          <div><span>Teléfono</span><strong>{c.whatsapp ? numero(c.whatsapp) : c.telefono || '-'}</strong></div>
          <div><span>Total</span><strong>{plata(c.total)}{c.moneda ? ` ${c.moneda}` : ''}</strong></div>
          {c.estado === 'recuperado' && <div><span>Recuperado</span><strong>{plata(c.recuperadoTotal ?? c.total)}</strong></div>}
        </div>
      </div>

      {errorEnvio && <div className="alert alert-error">{errorEnvio}</div>}

      {puedeEnviar && (
        <fieldset className="carrito-canales-envio">
          <legend>{reenvio ? 'Reenviar el link por' : 'Mandar el link por'}</legend>
          <label className={`check-row ${!tieneWhatsapp ? 'is-off' : ''}`}>
            <input type="checkbox" checked={canales.whatsapp} disabled={!tieneWhatsapp || enviando}
                   onChange={e => setCanales(v => ({ ...v, whatsapp: e.target.checked }))} />
            <span><Icon name="message" /> WhatsApp <small>{tieneWhatsapp ? numero(c.whatsapp) : 'sin teléfono válido'}</small></span>
          </label>
          <label className={`check-row ${!tieneEmail ? 'is-off' : ''}`}>
            <input type="checkbox" checked={canales.email} disabled={!tieneEmail || enviando}
                   onChange={e => setCanales(v => ({ ...v, email: e.target.checked }))} />
            <span><Icon name="mail" /> Mail <small>{tieneEmail ? c.email : 'sin email'}</small></span>
          </label>
        </fieldset>
      )}

      <div className="carrito-detalle-items">
        {(c.items || []).map((i, n) => (
          <div key={n} className="carrito-detalle-item">
            {i.imagen ? <img src={i.imagen} alt="" loading="lazy" /> : <span className="carrito-items-sin"><Icon name="package" /></span>}
            <div>
              <strong>{i.nombre}</strong>
              <small>{[i.variante, `${i.cantidad} ${plural(i.cantidad, 'unidad', 'unidades')}`].filter(Boolean).join(' · ')}</small>
            </div>
            <span>{plata(Number(i.precio) * Number(i.cantidad))}</span>
          </div>
        ))}
      </div>

      {c.url && (
        <div className="links-url">
          <code>{c.url}</code>
          <button type="button" className="icon-btn" title="Copiar link" onClick={copiar}><Icon name="copy" /></button>
        </div>
      )}

      <div className="modal-actions">
        {checkoutAdmin && <a className="btn btn-outline" href={checkoutAdmin} target="_blank" rel="noopener noreferrer"><Icon name="externalLink" /> Ver en Shopify</a>}
        {ordenAdmin && <a className="btn btn-outline" href={ordenAdmin} target="_blank" rel="noopener noreferrer"><Icon name="externalLink" /> Ver pedido</a>}
        {c.whatsappEstado === 'enviado' && (
          <Link className="btn btn-outline" to={`/chats?chat=${encodeURIComponent(c.whatsapp)}`}><Icon name="message" /> Ver chat</Link>
        )}
        {puedeEnviar && (
          <button type="button" className="btn btn-primary" onClick={enviar} disabled={enviando}>
            {enviando ? <><span className="spinner spinner-sm" /> Enviando…</> : <><Icon name="send" /> {reenvio ? 'Reenviar link' : 'Enviar link ahora'}</>}
          </button>
        )}
        {!puedeEnviar && <button type="button" className="btn btn-primary" onClick={onCerrar}>Cerrar</button>}
      </div>
    </Modal>
  );
}
