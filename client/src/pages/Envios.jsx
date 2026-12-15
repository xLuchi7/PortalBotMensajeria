import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useClienteId } from '../lib/auth.jsx';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import { CargaFlotante, CeldaFecha, Empty, ErrorCarga, PageHelp, Pagination, Stat, Stats, TablaCargando, paginaDe, useTitulo } from '../components/ui.jsx';
import VentasPestanas from '../components/VentasPestanas.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { api, useApi } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';
import { numero, plata, plural } from '../lib/format.js';

// Envíos: seguimiento de las compras pagadas por link del bot. Cada una tiene un
// link público propio y se le avisa al comprador cuando avanza (seguimientoService).

// Etapa: [texto, tono del badge, explicación].
const ESTADO = {
  confirmado: ['Confirmado', 'neutral', 'Pagado. Todavía no empezó la preparación'],
  preparando: ['Preparando', 'neutral', 'Se está armando el paquete'],
  despachado: ['Despachado', 'info', 'Ya lo tiene la empresa de envíos'],
  en_camino: ['En camino', 'info', 'Salió a reparto'],
  entregado: ['Entregado', 'success', 'Le llegó al cliente'],
  problema: ['Con problema', 'danger', 'La empresa de envíos informó un inconveniente (no entregado, devuelto…)'],
  cancelado: ['Cancelado', 'neutral', 'La orden se canceló en Shopify'],
};
const FILTROS = [
  ['preparando', 'Preparando', r => r.preparando],
  ['en_camino', 'En camino', r => r.enCamino],
  ['entregado', 'Entregados', r => r.entregados],
  ['problema', 'Con problema', r => r.problemas],
  ['cancelado', 'Cancelados', r => r.cancelados],
];
const AVISADO = { confirmado: 'Gracias + link', despachado: 'Despachado', en_camino: 'En camino', entregado: 'Entregado' };

function relativo(iso) {
  if (!iso) return '';
  const min = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  const abs = Math.abs(min);
  const t = abs < 1 ? 'un momento' : abs < 60 ? `${abs} min` : abs < 48 * 60 ? `${Math.round(abs / 60)} h` : `${Math.round(abs / 1440)} días`;
  return min >= 0 ? `en ${t}` : `hace ${t}`;
}

// "2026-11-26T19:09:00" → "26/11 19:09".
function fechaEvento(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || '');
  return m ? `${m[3]}/${m[2]} ${m[4]}:${m[5]}` : '';
}

export default function Envios() {
  useTitulo('Envíos');
  const clienteId = useClienteId();
  const [params, setParams] = useSearchParams();
  const estado = FILTROS.some(([k]) => k === params.get('estado')) ? params.get('estado') : '';
  const q = params.get('q') || '';
  const query = new URLSearchParams({ page: paginaDe(params), ...(estado ? { estado } : {}), ...(q ? { buscar: q } : {}) });
  const { data, error, loading, cambiando, reload, setData } = useApi(`/clientes/${clienteId}/envios?${query}`);
  useEnVivo(['pedido'], reload);
  const [detalleId, setDetalleId] = useState(null);
  const [busqueda, setBusqueda] = useState(q);

  useEffect(() => {
    if (busqueda.trim() === q) return undefined;
    const t = setTimeout(() => cambiar({ q: busqueda.trim() }), 300);
    return () => clearTimeout(t);
  }, [busqueda]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mientras corre la revisión, se vuelve a pedir (como Carritos).
  useEffect(() => {
    if (!data?.revisando) return undefined;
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

  return (
    <>
      <VentasPestanas sub="Todas las compras pagadas de tu tienda: en qué anda cada pedido y qué le avisamos al cliente." />

      <PageHelp titulo="¿Cómo funciona?">
        <p>Cuando alguien <strong>paga</strong> una compra en tu tienda (en la web o con un link que le mandó el bot), le escribimos por WhatsApp y por mail para agradecerle, con un <strong>link de seguimiento</strong> propio de tu tienda. Ese link muestra en qué anda el pedido, con el recorrido de Marco Postal paso a paso.</p>
        <p>Cada 1 hora revisamos Shopify y Marco Postal. Cuando el pedido avanza (<strong>despachado</strong>, <strong>en camino</strong>, <strong>entregado</strong>) le avisamos al cliente, una sola vez por etapa.</p>
        <p>La guía de Marco Postal se toma sola del número de seguimiento que se carga en Shopify al despachar. Si no aparece, la podés cargar a mano en el detalle del envío.</p>
      </PageHelp>

      {data && !cfg?.conectado && (
        <div className="alert alert-info">Para seguir los envíos, conectá tu tienda de Shopify en <Link to={`/integraciones`}>Integraciones</Link>.</div>
      )}
      {cfg?.ultimoError && <div className="alert alert-error">{cfg.ultimoError}</div>}
      {data && !data.envioMensajes && cfg?.activo && (
        <div className="alert alert-warning">El portal todavía no puede mandar mensajes (falta configurar la conexión con el bot). Los envíos se siguen, pero los avisos no salen.</div>
      )}

      {cfg?.conectado && (
        <ConfigSeguimiento clienteId={clienteId} cfg={cfg} revisando={data.revisando}
                           onCambio={(nueva, extra = {}) => setData(d => ({ ...d, config: nueva, ...extra }))} />
      )}

      <Stats>
        <Stat icono="package" tono="warning" valor={r?.preparando} texto={plural(r?.preparando, 'pedido por despachar', 'pedidos por despachar')} cargando={!r} />
        <Stat icono="truck" tono="info" valor={r?.enCamino} texto="despachados o en camino" cargando={!r} />
        <Stat icono="checkCircle" tono="success" valor={r?.entregados} texto={plural(r?.entregados, 'entregado', 'entregados')} cargando={!r} />
        <Stat icono="alertTriangle" tono="danger" valor={r?.problemas} texto="con problema en la entrega" alerta={r?.problemas > 0} cargando={!r} />
      </Stats>

      <div className="chip-row links-filtros">
        <button type="button" className={`chip ${!estado ? 'active' : ''}`} onClick={() => cambiar({ estado: '' })}>
          Todos <span>{r ? r.total : '·'}</span>
        </button>
        {FILTROS.map(([clave, label, cuenta]) => (
          <button key={clave} type="button" className={`chip ${estado === clave ? 'active' : ''}`}
                  onClick={() => cambiar({ estado: estado === clave ? '' : clave })}>
            {label} <span>{r ? cuenta(r) : '·'}</span>
          </button>
        ))}
      </div>

      <div className={`card ${loading && data && !cambiando ? 'is-loading' : ''}`}>
        <CargaFlotante enTarjeta visible={cambiando} titulo="Buscando tus envíos" />
        <div className="tabla-toolbar">
          <label className="buscador">
            <Icon name="search" />
            <input type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)}
                   placeholder="Buscar por pedido, guía, nombre, teléfono o email…" aria-label="Buscar envíos" />
            {busqueda && <button type="button" className="buscador-limpiar" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda"><Icon name="x" /></button>}
          </label>
        </div>
        {error && !data ? <ErrorCarga error={error} onReintentar={reload} />
          : !data ? <TablaCargando columnas={6} />
          : !data.rows.length ? (
            <Empty icono="truck" titulo={q ? 'No hay envíos que coincidan con la búsqueda' : estado ? 'No hay envíos con este filtro' : 'Todavía no hay envíos'}>
              {q || estado ? 'Probá con otra búsqueda o estado.' : 'Cuando alguien pague una compra en tu tienda, la vas a ver acá.'}
            </Empty>
          ) : (
            <>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th className="col-fecha">Pagado</th><th>Cliente</th><th>Pedido</th><th>Envío</th>
                      <th className="col-center">Estado</th><th className="col-center">Avisos</th><th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map(s => (
                      <tr key={s.id} className="carrito-fila" onClick={() => setDetalleId(s.id)}>
                        <td className="col-fecha">
                          <CeldaFecha dia={s.fechaPago?.split(' ')[0] || ''} hora={s.fechaPago?.split(' ')[1] || ''} />
                        </td>
                        <td>
                          <div className="contacto-texto carrito-contacto">
                            <strong>{s.nombre || 'Sin nombre'} <Origen envio={s} /></strong>
                            <small>{s.userId ? numero(s.userId) : s.email || '-'}</small>
                          </div>
                        </td>
                        <td>
                          <div className="links-items">
                            <span><strong>{s.orderName || '-'}</strong>{s.total != null ? ` · ${plata(s.total)}` : ''}</span>
                            <small>{s.items[0] ? `${s.items[0].cantidad}x ${s.items[0].nombre}${s.items.length > 1 ? ` y ${s.items.length - 1} más` : ''}` : ''}</small>
                          </div>
                        </td>
                        <td>
                          <div className="links-items envio-guia">
                            <span>{s.guia ? <>{s.empresa || 'Guía'} <strong>{s.guia}</strong></> : <span className="field-hint">Sin guía todavía</span>}</span>
                            <small title={s.ultimoEvento || ''}>{s.ultimoEvento ? `${s.ultimoEvento}${s.ultimoEventoEn ? ` · ${s.ultimoEventoEn.slice(0, 5)}` : ''}` : s.localidad || ''}</small>
                          </div>
                        </td>
                        <td className="col-center"><EstadoEnvio envio={s} /></td>
                        <td className="col-center"><CanalesAviso envio={s} /></td>
                        <td>
                          <button type="button" className="icon-btn" title="Ver detalle" onClick={(e) => { e.stopPropagation(); setDetalleId(s.id); }}><Icon name="eye" /></button>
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

      {detalleId && (
        <DetalleEnvio id={detalleId} clienteId={clienteId} cfg={cfg} onCerrar={() => setDetalleId(null)} onCambio={reload} />
      )}
    </>
  );
}

function EstadoEnvio({ envio: s }) {
  const [texto, tono, ayuda] = ESTADO[s.estado] || [s.estado, 'neutral', ''];
  return (
    <div className="carrito-estado">
      <span className={`badge badge-${tono}`} title={ayuda}>{texto}</span>
      {s.estado === 'entregado' && s.entregadoEn && <small>{s.entregadoEn.slice(0, 5)}</small>}
    </div>
  );
}

// De dónde vino la compra: link del bot o directo en la tienda web.
function Origen({ envio: s }) {
  return s.linkCompraId
    ? <span className="envio-origen is-bot" title="Pagó con un link de compra que le mandó el bot">Bot</span>
    : <span className="envio-origen is-web" title="Compró directo en la tienda web">Web</span>;
}

const CANAL = { enviado: ['is-ok', 'Enviado'], error: ['is-mal', 'Falló'] };

function CanalesAviso({ envio: s }) {
  if (!s.whatsappAviso && !s.emailAviso) {
    return <span className="field-hint" title={s.silencioso ? 'Pagado antes de activar el seguimiento (o hace más de 2 días): no se avisa solo' : ''}>{s.silencioso ? 'Sin avisos' : '-'}</span>;
  }
  return (
    <div className="carrito-canales" title={s.avisado ? `Último aviso: ${AVISADO[s.avisado] || s.avisado}` : ''}>
      {[['message', 'WhatsApp', s.whatsappAviso], ['mail', 'Mail', s.emailAviso]].map(([icono, nombre, est]) => {
        const [clase, texto] = CANAL[est] || ['is-off', 'No se mandó'];
        return <span key={nombre} className={`carrito-canal ${clase}`} title={`${nombre}: ${texto}`}><Icon name={icono} /></span>;
      })}
    </div>
  );
}

// ── Configuración ───────────────────────────────────────────────────────────

function ConfigSeguimiento({ clienteId, cfg, revisando, onCambio }) {
  const avisar = useAvisar();
  const [guardando, setGuardando] = useState(false);
  const [pidiendo, setPidiendo] = useState(false);

  const guardar = async (cambios) => {
    setGuardando(true);
    try {
      const r = await api(`/clientes/${clienteId}/envios/config`, { method: 'POST', body: { activo: cfg.activo, whatsapp: cfg.whatsapp, email: cfg.email, ...cambios } });
      onCambio(r.config, cambios.activo ? { revisando: true } : {});
      avisar(r);
    } catch (err) {
      avisar(err);
    }
    setGuardando(false);
  };

  const revisar = async () => {
    setPidiendo(true);
    try {
      const r = await api(`/clientes/${clienteId}/envios/revisar`, { method: 'POST' });
      onCambio(cfg, { revisando: true });
      avisar(r);
    } catch (err) {
      avisar(err);
    }
    setPidiendo(false);
  };

  return (
    <div className={`card carritos-config ${cfg.activo ? 'is-on' : ''}`}>
      <div className="carritos-config-head">
        <div className="integracion-logo avisos-logo"><Icon name="truck" /></div>
        <div className="carritos-config-titulo">
          <h2>Seguimiento automático</h2>
          <p>
            {cfg.activo
              ? revisando
                ? <><span className="spinner spinner-sm" /> Revisando envíos…</>
                : <>Activo · se revisa solo cada 1 hora · próxima {relativo(cfg.proximaRevision)}{cfg.ultimaRevision ? ` · última ${relativo(cfg.ultimaRevision)}` : ''}</>
              : 'Pausado: los envíos se ven acá, pero no se le avisa nada al cliente.'}
          </p>
        </div>
        <button type="button" className="btn btn-outline btn-sm" onClick={revisar} disabled={pidiendo || revisando}
                title="Consulta ya Shopify y Marco Postal y manda los avisos que correspondan, sin esperar a la próxima revisión.">
          {revisando ? <><span className="spinner spinner-sm" /> Revisando…</> : <><Icon name="refresh" /> Revisar ahora</>}
        </button>
        <button type="button" role="switch" aria-checked={cfg.activo} aria-label={cfg.activo ? 'Pausar el seguimiento' : 'Activar el seguimiento'}
                className="mini-switch" disabled={guardando} onClick={() => guardar({ activo: !cfg.activo })}>
          <span />
        </button>
      </div>
      <p className="field-hint">
        {cfg.activo
          ? <>Al pagar: gracias + link de seguimiento. Después, un aviso por etapa (despachado, en camino, entregado). Las compras pagadas antes de activarlo no reciben avisos solos.</>
          : <>Al activarlo, solo las compras que se paguen desde ese momento reciben avisos. Las anteriores igual tienen su link y se lo podés mandar a mano.</>}
      </p>

      <div className="carritos-canales">
        <div className={`aviso-item ${cfg.whatsapp ? 'is-on' : ''}`}>
          <div className="aviso-icono"><Icon name="message" /></div>
          <div className="aviso-cuerpo">
            <div className="aviso-titulo">Por WhatsApp</div>
            <div className="aviso-texto">Desde el número del bot, al WhatsApp que dejó en la compra. Si la persona escribió en las últimas 24 hs sale como mensaje común; si no, con plantilla aprobada por Meta.</div>
            <CostoWhatsapp />
            {cfg.whatsapp && <Plantillas clienteId={clienteId} cfg={cfg} />}
          </div>
          <button type="button" role="switch" aria-checked={cfg.whatsapp} aria-label={`${cfg.whatsapp ? 'Desactivar' : 'Activar'} avisos por WhatsApp`}
                  className="mini-switch" disabled={guardando} onClick={() => guardar({ whatsapp: !cfg.whatsapp })}>
            <span />
          </button>
        </div>
        <div className={`aviso-item ${cfg.email ? 'is-on' : ''}`}>
          <div className="aviso-icono"><Icon name="mail" /></div>
          <div className="aviso-cuerpo">
            <div className="aviso-titulo">Por mail</div>
            <div className="aviso-texto">Al email de la compra en Shopify, a nombre de <strong>{cfg.tienda}</strong>, con los productos y un botón al seguimiento.</div>
          </div>
          <button type="button" role="switch" aria-checked={cfg.email} aria-label={`${cfg.email ? 'Desactivar' : 'Activar'} avisos por mail`}
                  className="mini-switch" disabled={guardando} onClick={() => guardar({ email: !cfg.email })}>
            <span />
          </button>
        </div>
      </div>
    </div>
  );
}

// Lo que cobra Meta por cada plantilla de utilidad (tarifa de Meta desde el
// 1/10/2026, en USD; puede cambiar: developers.facebook.com/docs/whatsapp/pricing).
// El mensaje común dentro de las 24 hs no se cobra.
const TARIFA_UTILIDAD = [['Uruguay', 'US$ 0,011'], ['Argentina', 'US$ 0,026']];

function CostoWhatsapp() {
  return (
    <div className="aviso-costo">
      <Icon name="info" />
      <div>
        <strong>Costo de Meta:</strong> el mensaje común (dentro de las 24 hs) es gratis. Cada plantilla se cobra aparte,
        {' '}{TARIFA_UTILIDAD.map(([pais, valor], i) => <span key={pais}>{i ? ' y ' : ''}<b>{valor}</b> en {pais}</span>)} por mensaje.
        {' '}Son hasta 4 por compra (gracias, despachado, en camino, entregado): unos <b>US$ 0,05</b> por compra en Uruguay y <b>US$ 0,10</b> en Argentina, como mucho.
      </div>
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
const PLANTILLA_NOMBRE = { compra: 'Gracias por la compra', novedad: 'Novedad del envío' };

function Plantillas({ clienteId, cfg }) {
  const avisar = useAvisar();
  const { data, setData } = useApi(`/clientes/${clienteId}/envios/plantillas?c=${cfg.plantillaCompra}&n=${cfg.plantillaNovedad}&i=${cfg.idioma}`);
  const [creando, setCreando] = useState(null);
  const [verTexto, setVerTexto] = useState(null);

  const crear = async (tipo) => {
    setCreando(tipo);
    try {
      const r = await api(`/clientes/${clienteId}/envios/plantillas/${tipo}`, { method: 'POST' });
      setData(r.plantillas);
      avisar(r);
    } catch (err) {
      avisar(err);
      if (err.data?.detalle) avisar({ tipo: 'warning', mensaje: err.data.detalle });
    }
    setCreando(null);
  };

  if (!data) return <div className="carritos-plantilla"><span className="spinner spinner-sm" /> Consultando las plantillas…</div>;
  return (
    <div className="envio-plantillas">
      {Object.values(data).map((p) => {
        if (!p.disponible) return <div key={p.tipo} className="carritos-plantilla is-mal"><Icon name="alertTriangle" /> {p.motivo}</div>;
        const [texto, tono] = p.existe ? (PLANTILLA_ESTADO[p.estado] || [p.estado, 'neutral']) : ['No creada', 'warning'];
        return (
          <div key={p.tipo} className="carritos-plantilla">
            <span>{PLANTILLA_NOMBRE[p.tipo]} <code>{p.nombre}</code></span>
            <span className={`badge badge-sm badge-${tono}`}>{texto}</span>
            {p.motivo && <span className="carritos-nota">Motivo: {p.motivo}</span>}
            {!p.existe && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => crear(p.tipo)} disabled={Boolean(creando)}>
                {creando === p.tipo ? <><span className="spinner spinner-sm" /> Creando…</> : <><Icon name="plus" /> Crear</>}
              </button>
            )}
            {p.existe && p.estado !== 'APPROVED' && (
              <button type="button" className="btn btn-outline btn-sm btn-actualizar" onClick={() => api(`/clientes/${clienteId}/envios/plantillas?fresco=1`).then(setData).catch(avisar)}>
                <Icon name="refresh" /> Actualizar
              </button>
            )}
            <button type="button" className="link-btn" onClick={() => setVerTexto(v => (v === p.tipo ? null : p.tipo))}>{verTexto === p.tipo ? 'Ocultar texto' : 'Ver texto'}</button>
            {verTexto === p.tipo && <pre className="carritos-plantilla-texto">{p.texto}</pre>}
          </div>
        );
      })}
      {Object.values(data).some(p => p.disponible && !p.existe) && (
        <p className="field-hint">Se crean en tu cuenta de WhatsApp con categoría Utilidad. Hacen falta solo cuando la persona no escribió en las últimas 24 hs; hasta que estén aprobadas, en ese caso el aviso sale solo por mail.</p>
      )}
    </div>
  );
}

// ── Detalle ─────────────────────────────────────────────────────────────────

function DetalleEnvio({ id, clienteId, cfg, onCerrar, onCambio }) {
  const avisar = useAvisar();
  const { data: s, error, setData, reload } = useApi(`/clientes/${clienteId}/envios/${id}`);
  const [ocupado, setOcupado] = useState(null); // 'actualizar' | 'guia' | 'enviar'
  const [guia, setGuia] = useState(null);
  const [canales, setCanales] = useState(null);

  useEffect(() => {
    if (!s) return;
    setGuia(g => (g === null ? (s.guiaManual ? s.guia || '' : '') : g));
    setCanales(c => c || { whatsapp: Boolean(s.userId), email: Boolean(s.email) });
  }, [s]);

  const accion = async (cual, path, body) => {
    setOcupado(cual);
    try {
      const r = await api(path, { method: 'POST', body });
      if (r.envio) setData(r.envio); else reload();
      avisar(r);
      if (r.detalle && r.tipo === 'warning') avisar({ tipo: 'warning', mensaje: r.detalle });
      onCambio();
      return r;
    } catch (err) {
      avisar(err);
      return null;
    } finally {
      setOcupado(null);
    }
  };

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(s.link);
      avisar({ tipo: 'success', mensaje: 'Link Copiado' });
    } catch {
      avisar({ tipo: 'warning', mensaje: 'No Se Pudo Copiar El Link' });
    }
  };

  if (!s) {
    return (
      <Modal open onClose={onCerrar} wide>
        {error ? <ErrorCarga error={error} onReintentar={reload} /> : <div className="envio-cargando"><span className="spinner" /></div>}
      </Modal>
    );
  }

  const [texto, , ayuda] = ESTADO[s.estado] || [s.estado];
  const elegidos = canales ? Object.keys(canales).filter(k => canales[k]) : [];
  const ordenAdmin = cfg?.shopDomain && s.shopifyOrderId ? `https://${cfg.shopDomain}/admin/orders/${s.shopifyOrderId}` : null;
  const mensajeManual = ['despachado', 'en_camino', 'entregado'].includes(s.estado) ? `el aviso de "${ESTADO[s.estado][0].toLowerCase()}"` : 'el gracias por la compra';

  return (
    <Modal open onClose={onCerrar} wide>
      <h3>Pedido {s.orderName || ''}</h3>
      <p className="carrito-detalle-estado"><strong>{texto}</strong> · {ayuda}</p>

      <div className="pedido-shopify">
        <div className="pedido-shopify-datos">
          <div><span>Cliente</span><strong>{s.nombre || 'Sin nombre'}</strong></div>
          <div><span>WhatsApp</span><strong>{s.userId ? numero(s.userId) : '-'}</strong></div>
          <div><span>Email</span><strong>{s.email || '-'}</strong></div>
          <div><span>Pagado</span><strong>{s.fechaPago || '-'}</strong></div>
          <div><span>Total</span><strong>{s.total != null ? `${plata(s.total)}${s.moneda ? ` ${s.moneda}` : ''}` : '-'}</strong></div>
          <div><span>Último aviso</span><strong>{s.avisado ? AVISADO[s.avisado] || s.avisado : s.silencioso ? 'Ninguno (pagado antes de activar)' : 'Ninguno'}</strong></div>
        </div>
      </div>

      {s.link && (
        <div className="links-url">
          <code>{s.link}</code>
          <button type="button" className="icon-btn" title="Copiar link de seguimiento" onClick={copiar}><Icon name="copy" /></button>
          <a className="icon-btn" href={s.link} target="_blank" rel="noopener noreferrer" title="Abrir la página que ve el cliente"><Icon name="externalLink" /></a>
        </div>
      )}

      <div className="envio-bloque">
        <div className="envio-bloque-head">
          <h4>Envío</h4>
          <button type="button" className="btn btn-outline btn-sm" disabled={Boolean(ocupado)}
                  onClick={() => accion('actualizar', `/clientes/${clienteId}/envios/${id}/actualizar`)}>
            {ocupado === 'actualizar' ? <><span className="spinner spinner-sm" /> Consultando…</> : <><Icon name="refresh" /> Actualizar ahora</>}
          </button>
        </div>
        <p className="field-hint">
          {s.guia
            ? <>{s.empresa || 'Empresa sin identificar'} · guía <strong>{s.guia}</strong>{s.guiaManual ? ' (cargada a mano)' : ' (de Shopify)'}{s.localidad ? ` · ${s.localidad}` : ''}</>
            : 'Todavía no hay guía: se toma sola del número de seguimiento que se carga en Shopify al despachar.'}
          {s.urlEmpresa && <> · <a href={s.urlEmpresa} target="_blank" rel="noopener noreferrer">Ver en {s.empresa || 'la empresa'} <Icon name="externalLink" /></a></>}
          {s.consultadoEn && <> · consultado {relativo(s.consultadoEn)}</>}
        </p>
        {s.errorConsulta && <div className="alert alert-warning">{s.errorConsulta}</div>}

        <form className="envio-guia-form" onSubmit={(e) => { e.preventDefault(); accion('guia', `/clientes/${clienteId}/envios/${id}/guia`, { guia }); }}>
          <label>
            Guía de Marco Postal
            <input value={guia ?? ''} onChange={e => setGuia(e.target.value)} placeholder="Ej: 309574" maxLength={40} disabled={Boolean(ocupado)} />
          </label>
          <button type="submit" className="btn btn-outline" disabled={Boolean(ocupado) || (!guia?.trim() && !s.guiaManual)}>
            {ocupado === 'guia' ? <><span className="spinner spinner-sm" /> Validando…</> : guia?.trim() ? 'Guardar guía' : 'Usar la de Shopify'}
          </button>
        </form>

        {s.eventos.length > 0 && (
          <ol className="envio-linea">
            {s.eventos.map((e, i) => (
              <li key={`${e.fecha}-${i}`} className={`${i === 0 ? 'is-ultimo' : ''} ${e.etapa === 'problema' ? 'is-problema' : ''}`}>
                <small>{fechaEvento(e.fecha)}</small>
                <span>{e.titulo}{e.sucursal ? ` · ${e.sucursal}` : ''}{e.detalle ? ` · ${e.detalle}` : ''}</span>
              </li>
            ))}
          </ol>
        )}
      </div>

      {s.items.length > 0 && (
        <div className="carrito-detalle-items">
          {s.items.map((i, n) => (
            <div key={n} className="carrito-detalle-item">
              {i.imagen ? <img src={i.imagen} alt="" loading="lazy" /> : <span className="carrito-items-sin"><Icon name="package" /></span>}
              <div>
                <strong>{i.nombre}</strong>
                <small>{[i.variante, `${i.cantidad} ${plural(i.cantidad, 'unidad', 'unidades')}`].filter(Boolean).join(' · ')}</small>
              </div>
              <span>{i.precio != null ? plata(Number(i.precio) * Number(i.cantidad)) : ''}</span>
            </div>
          ))}
        </div>
      )}

      {s.avisos.length > 0 && (
        <div className="envio-bloque">
          <h4>Avisos al cliente</h4>
          <ul className="envio-avisos">
            {s.avisos.map((a, i) => (
              <li key={i} className={a.resultado === 'enviado' ? 'is-ok' : 'is-mal'}>
                <Icon name={a.canal === 'email' ? 'mail' : 'message'} />
                <span>
                  <strong>{AVISADO[a.etapa] || a.etapa}</strong> por {a.canal === 'email' ? 'mail' : 'WhatsApp'}
                  {a.via === 'plantilla' ? ' (plantilla)' : ''} · {a.resultado === 'enviado' ? 'enviado' : 'falló'}
                  {a.enviadoPor && a.enviadoPor !== 'Seguimiento de envío' ? ` · a mano, ${a.enviadoPor}` : ''}
                  {a.detalle && <small>{a.detalle}</small>}
                </span>
                <small>{a.fecha}</small>
              </li>
            ))}
          </ul>
        </div>
      )}

      {s.estado !== 'cancelado' && canales && (
        <fieldset className="carrito-canales-envio">
          <legend>Mandar ahora {mensajeManual} con el link, por</legend>
          <label className={`check-row ${!s.userId ? 'is-off' : ''}`}>
            <input type="checkbox" checked={canales.whatsapp} disabled={!s.userId || Boolean(ocupado)}
                   onChange={e => setCanales(v => ({ ...v, whatsapp: e.target.checked }))} />
            <span><Icon name="message" /> WhatsApp <small>{s.userId ? numero(s.userId) : 'sin número'}</small></span>
          </label>
          <label className={`check-row ${!s.email ? 'is-off' : ''}`}>
            <input type="checkbox" checked={canales.email} disabled={!s.email || Boolean(ocupado)}
                   onChange={e => setCanales(v => ({ ...v, email: e.target.checked }))} />
            <span><Icon name="mail" /> Mail <small>{s.email || 'sin email'}</small></span>
          </label>
        </fieldset>
      )}

      <div className="modal-actions">
        {ordenAdmin && <a className="btn btn-outline" href={ordenAdmin} target="_blank" rel="noopener noreferrer"><Icon name="externalLink" /> Ver en Shopify</a>}
        {s.userId && <Link className="btn btn-outline" to={`/chats?chat=${encodeURIComponent(s.userId)}`}><Icon name="message" /> Ver chat</Link>}
        {s.estado !== 'cancelado' && (
          <button type="button" className="btn btn-primary" disabled={Boolean(ocupado) || !elegidos.length}
                  onClick={() => accion('enviar', `/clientes/${clienteId}/envios/${id}/enviar`, { canales: elegidos })}>
            {ocupado === 'enviar' ? <><span className="spinner spinner-sm" /> Enviando…</> : <><Icon name="send" /> Enviar link de seguimiento</>}
          </button>
        )}
        {s.estado === 'cancelado' && <button type="button" className="btn btn-primary" onClick={onCerrar}>Cerrar</button>}
      </div>
    </Modal>
  );
}
