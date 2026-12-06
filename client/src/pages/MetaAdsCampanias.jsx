import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import CalendarioRango from '../components/CalendarioRango.jsx';
import { textoPeriodo } from '../components/Periodo.jsx';
import { CargaFlotante, Empty, ErrorCarga, PageHelp, Stat, Stats, TablaCargando, useTitulo } from '../components/ui.jsx';
import { api, useApi } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';
import { SeccionMeta, VistaPrevia, dinero, entero, useAvisarMeta, useMetaEstado } from '../components/MetaAds.jsx';

// Gestor de campañas de Meta: campañas → conjuntos → anuncios con el rendimiento
// del período, en vivo desde Meta. Pausar, activar y cambiar presupuestos sin
// abrir el Administrador de anuncios. Ver docs/FUNCIONES.md › Meta Ads.

const ESTADOS = {
  ACTIVE: ['Activa', 'success'],
  PAUSED: ['Pausada', 'neutral'],
  CAMPAIGN_PAUSED: ['Campaña pausada', 'neutral'],
  ADSET_PAUSED: ['Conjunto pausado', 'neutral'],
  IN_PROCESS: ['Procesando', 'info'],
  PENDING_REVIEW: ['En revisión', 'info'],
  PREAPPROVED: ['Preaprobada', 'info'],
  WITH_ISSUES: ['Con problemas', 'danger'],
  DISAPPROVED: ['Rechazada', 'danger'],
  PENDING_BILLING_INFO: ['Falta el pago', 'warning'],
};

const hoyIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
function restar(iso, dias) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
}
const PERIODOS = [
  ['hoy', 'Hoy', h => [h, h]],
  ['ayer', 'Ayer', h => [restar(h, 1), restar(h, 1)]],
  ['7', '7 días', h => [restar(h, 6), h]],
  ['30', '30 días', h => [restar(h, 29), h]],
  ['mes', 'Este mes', h => [`${h.slice(0, 8)}01`, h]],
];
const fechaCorta = iso => new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export default function MetaAdsCampanias() {
  useTitulo('Campañas Meta');
  const estado = useMetaEstado();
  const navigate = useNavigate();
  return (
    <SeccionMeta
      icono="target" titulo="Campañas Meta" estado={estado} volver="meta-ads" escribir={false}
      sub="Cómo rinde cada campaña, conjunto y anuncio. Pausá, activá y cambiá presupuestos sin abrir el Administrador de anuncios."
      acciones={<button type="button" className="btn btn-primary" onClick={() => navigate('/meta-ads/lanzar')}><Icon name="rocket" /> Lanzar anuncios</button>}
    >
      {({ conexion }) => <Gestor clienteId={estado.clienteId} conexion={conexion} />}
    </SeccionMeta>
  );
}

function Gestor({ clienteId, conexion }) {
  const [periodo, setPeriodo] = useState('7');
  const [rango, setRango] = useState(() => PERIODOS[2][2](hoyIso()));
  const [calendario, setCalendario] = useState(false);
  const [soloActivas, setSoloActivas] = useState(false);
  const [desde, hasta] = rango;
  const q = `desde=${desde}&hasta=${hasta}`;
  const { data, error, loading, cambiando, reload } = useApi(`/clientes/${clienteId}/meta-ads/gestor?nivel=campaign&${q}`);
  useEnVivo(['anuncios'], reload);
  const [viendo, setViendo] = useState(null);

  const moneda = data?.moneda || conexion.moneda;
  const filas = (data?.filas || []).filter(f => !soloActivas || f.efectivo === 'ACTIVE');
  const tot = (data?.filas || []).reduce((a, f) => ({
    gasto: a.gasto + f.gasto, valor: a.valor + f.valor, compras: a.compras + f.compras, conversaciones: a.conversaciones + f.conversaciones,
  }), { gasto: 0, valor: 0, compras: 0, conversaciones: 0 });
  const elegirPeriodo = (p) => { setPeriodo(p[0]); setRango(p[2](hoyIso())); setCalendario(false); };

  return (
    <>
      <PageHelp titulo="¿De dónde salen estos números?">
        <ul>
          <li>Son los que informa Meta para el período elegido (compras y ventas con la atribución de Meta). La rentabilidad real, cruzada con tu tienda, está en el <Link to="/dashboard">Dashboard</Link>.</li>
          <li>Los montos van en la moneda de tu cuenta publicitaria ({moneda}).</li>
          <li>El interruptor pausa o activa al toque. El presupuesto diario se cambia donde está: en la campaña (presupuesto de campaña) o en cada conjunto.</li>
        </ul>
      </PageHelp>

      <div className="links-toolbar meta-toolbar">
        <div className="segmentado" role="radiogroup" aria-label="Período">
          {PERIODOS.map(p => (
            <button key={p[0]} type="button" role="radio" aria-checked={periodo === p[0]} className={periodo === p[0] ? 'active' : ''} onClick={() => elegirPeriodo(p)}>{p[1]}</button>
          ))}
          <button type="button" role="radio" aria-checked={periodo === 'otro'} className={periodo === 'otro' ? 'active' : ''} onClick={() => setCalendario(c => !c)}>
            {periodo === 'otro' ? `${fechaCorta(desde)} – ${fechaCorta(hasta)}` : 'Elegir fechas'}
          </button>
        </div>
        <label className="meta-check">
          <input type="checkbox" checked={soloActivas} onChange={e => setSoloActivas(e.target.checked)} /> Solo activas
        </label>
      </div>
      <CargaFlotante visible={cambiando} titulo="Consultando a Meta" detalle={textoPeriodo(periodo, desde, hasta)} />
      {calendario && <ElegirFechas desde={desde} hasta={hasta} onListo={(d, h) => { setRango([d, h]); setPeriodo('otro'); setCalendario(false); }} />}

      <Stats>
        <Stat icono="wallet" valor={dinero(tot.gasto, moneda)} texto="invertido" cargando={!data} />
        <Stat icono="shoppingBag" tono="success" valor={dinero(tot.valor, moneda)} texto={`en ventas (${entero(tot.compras)} compras)`} cargando={!data} />
        <Stat icono="trendingUp" tono="info" valor={tot.gasto ? `${(tot.valor / tot.gasto).toFixed(2)}x` : '—'} texto="ROAS de Meta" cargando={!data} />
        <Stat icono="messages" valor={entero(tot.conversaciones)} texto="conversaciones por WhatsApp" cargando={!data} />
      </Stats>

      <div className={`card meta-gestor ${loading && data ? 'is-actualizando' : ''}`}>
        {error && !data ? <ErrorCarga error={error} onReintentar={reload} />
          : !data ? <TablaCargando columnas={9} />
            : !filas.length ? (
              <Empty icono="target" titulo={soloActivas ? 'No hay campañas activas' : 'Todavía no hay campañas'}>
                Armá la primera desde el <Link to="/meta-ads/lanzar">Lanzador</Link>: subís los creativos, cargás el texto y listo.
              </Empty>
            ) : (
              <div className="table-wrap">
                <table className="meta-tabla">
                  <thead>
                    <tr>
                      <th className="col-switch"><span className="sr-only">Activa</span></th>
                      <th>Nombre</th>
                      <th className="col-num">Presupuesto diario</th>
                      <th className="col-num">Gasto</th>
                      <th className="col-num">Compras</th>
                      <th className="col-num">Ventas</th>
                      <th className="col-num">ROAS</th>
                      <th className="col-num">Costo por compra</th>
                      <th className="col-num">CTR</th>
                      <th className="col-num">Mensajes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map(f => (
                      <FilaConHijos key={f.id} f={f} nivel="campaign" clienteId={clienteId} moneda={moneda} q={q} onCambio={reload} onVer={setViendo} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
      </div>

      <Modal open={Boolean(viendo)} onClose={() => setViendo(null)} wide className="meta-modal-previa">
        {viendo && (
          <div className="meta-previa-modal">
            <div className="meta-previa-modal-datos">
              <h3>{viendo.nombre}</h3>
              <p className="muted">Así se ve el anuncio en cada ubicación, tal como lo muestra Meta.</p>
              <div className="modal-actions">
                <button type="button" className="btn btn-outline" onClick={() => setViendo(null)}>Cerrar</button>
              </div>
            </div>
            <VistaPrevia clienteId={clienteId} adId={viendo.id} />
          </div>
        )}
      </Modal>
    </>
  );
}

function ElegirFechas({ desde, hasta, onListo }) {
  const [d, setD] = useState(desde);
  const [h, setH] = useState(hasta);
  return (
    <div className="card meta-fechas">
      <CalendarioRango desde={d} hasta={h} max={hoyIso()} onCambiar={(nd, nh) => { setD(nd); setH(nh); }} />
      <button type="button" className="btn btn-primary" disabled={!d || !h} onClick={() => onListo(d, h)}>Ver estas fechas</button>
    </div>
  );
}

const HIJO = { campaign: 'adset', adset: 'ad' };

function FilaConHijos({ f, nivel, clienteId, moneda, q, onCambio, onVer }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <Fila f={f} nivel={nivel} clienteId={clienteId} moneda={moneda} abierta={abierta} onAbrir={HIJO[nivel] ? () => setAbierta(a => !a) : null} onCambio={onCambio} onVer={onVer} />
      {abierta && <Hijos nivel={HIJO[nivel]} padre={f.id} clienteId={clienteId} moneda={moneda} q={q} onVer={onVer} />}
    </>
  );
}

function Hijos({ nivel, padre, clienteId, moneda, q, onVer }) {
  const { data, error, reload } = useApi(`/clientes/${clienteId}/meta-ads/gestor?nivel=${nivel}&padre=${padre}&${q}`);
  useEnVivo(['anuncios'], reload);
  const sangria = nivel === 'adset' ? 1 : 2;
  if (error && !data) return <tr className={`meta-fila-hijo nivel-${sangria}`}><td colSpan={10}><ErrorCarga error={error} onReintentar={reload} compacto /></td></tr>;
  if (!data) return <tr className={`meta-fila-hijo nivel-${sangria}`}><td colSpan={10}><span className="skeleton" style={{ width: '40%' }} /></td></tr>;
  if (!data.filas.length) return <tr className={`meta-fila-hijo nivel-${sangria}`}><td colSpan={10} className="muted">{nivel === 'adset' ? 'Sin conjuntos.' : 'Sin anuncios.'}</td></tr>;
  return data.filas.map(f => <FilaConHijos key={f.id} f={f} nivel={nivel} clienteId={clienteId} moneda={moneda} q={q} onCambio={reload} onVer={onVer} />);
}

function Fila({ f, nivel, clienteId, moneda, abierta, onAbrir, onCambio, onVer }) {
  const avisar = useAvisarMeta();
  const navigate = useNavigate();
  const [activo, setActivo] = useState(f.estado === 'ACTIVE');
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { setActivo(f.estado === 'ACTIVE'); }, [f.estado]);
  const [et, tono] = ESTADOS[f.efectivo] || [f.efectivo, 'neutral'];
  const sangria = { campaign: 0, adset: 1, ad: 2 }[nivel];

  const alternar = async () => {
    const nuevo = !activo;
    setActivo(nuevo);
    setOcupado(true);
    try { avisar(await api(`/clientes/${clienteId}/meta-ads/gestor/${f.id}/estado`, { method: 'POST', body: { activo: nuevo } })); onCambio(); } catch (err) { setActivo(!nuevo); avisar(err); }
    setOcupado(false);
  };

  return (
    <tr className={`meta-fila nivel-${sangria} ${activo ? '' : 'is-pausada'}`}>
      <td className="col-switch">
        <button type="button" role="switch" aria-checked={activo} className="mini-switch" disabled={ocupado}
                aria-label={`${activo ? 'Pausar' : 'Activar'} «${f.nombre}»`} onClick={alternar}>
          <span />
        </button>
      </td>
      <td className="meta-nombre">
        <div>
          {onAbrir ? (
            <button type="button" className={`meta-abrir ${abierta ? 'is-abierta' : ''}`} onClick={onAbrir} aria-expanded={abierta} aria-label={`${abierta ? 'Cerrar' : 'Ver'} ${nivel === 'campaign' ? 'conjuntos' : 'anuncios'} de ${f.nombre}`}>
              <Icon name="chevronRight" />
            </button>
          ) : f.miniatura ? <img src={f.miniatura} alt="" className="meta-mini" loading="lazy" /> : <span className="meta-mini" />}
          <span className="meta-nombre-texto">
            <strong title={f.nombre}>{f.nombre}</strong>
            <span className={`badge badge-${tono}`}>{et}</span>
          </span>
          {nivel === 'ad' && (
            <span className="cell-actions">
              <button type="button" className="icon-btn" title="Ver cómo se ve" aria-label={`Ver ${f.nombre}`} onClick={() => onVer(f)}><Icon name="eye" /></button>
              {f.post && (
                <button type="button" className="icon-btn" title="Relanzar este anuncio (con sus likes y comentarios)" aria-label={`Relanzar ${f.nombre}`}
                        onClick={() => navigate(`/meta-ads/lanzar?post=${f.post.origen}:${encodeURIComponent(f.post.postId)}&nombre=${encodeURIComponent(f.nombre)}${f.miniatura ? `&imagen=${encodeURIComponent(f.miniatura)}` : ''}`)}>
                  <Icon name="refresh" />
                </button>
              )}
            </span>
          )}
        </div>
      </td>
      <td className="col-num"><Presupuesto f={f} clienteId={clienteId} moneda={moneda} onCambio={onCambio} /></td>
      <td className="col-num">{dinero(f.gasto, moneda)}</td>
      <td className="col-num">{f.compras ? entero(f.compras) : '—'}</td>
      <td className="col-num">{f.valor ? dinero(f.valor, moneda) : '—'}</td>
      <td className={`col-num meta-roas ${f.roas == null ? '' : f.roas >= 2 ? 'is-bien' : f.roas < 1 ? 'is-mal' : ''}`}>{f.roas == null ? '—' : `${f.roas.toFixed(2)}x`}</td>
      <td className="col-num">{f.cpa == null ? '—' : dinero(f.cpa, moneda)}</td>
      <td className="col-num">{f.impresiones ? `${f.ctr.toFixed(2)}%` : '—'}</td>
      <td className="col-num">{f.conversaciones ? entero(f.conversaciones) : '—'}</td>
    </tr>
  );
}

function Presupuesto({ f, clienteId, moneda, onCambio }) {
  const avisar = useAvisarMeta();
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState('');
  const [guardando, setGuardando] = useState(false);
  if (f.presupuestoDiario == null) {
    return f.presupuestoTotal != null ? <span className="muted" title="Presupuesto total">{dinero(f.presupuestoTotal, moneda)} total</span> : <span className="muted">—</span>;
  }
  const guardar = async (monto) => {
    const n = Math.round(Number(monto) * 100) / 100;
    if (!(n > 0)) return;
    setGuardando(true);
    try {
      avisar(await api(`/clientes/${clienteId}/meta-ads/gestor/${f.id}/presupuesto`, { method: 'POST', body: { monto: n } }));
      setEditando(false);
      onCambio();
    } catch (err) { avisar(err); }
    setGuardando(false);
  };
  if (!editando) {
    return (
      <span className="meta-presupuesto">
        <button type="button" className="meta-presupuesto-valor" onClick={() => { setValor(String(f.presupuestoDiario)); setEditando(true); }} title="Cambiar presupuesto diario">
          {dinero(f.presupuestoDiario, moneda)} <Icon name="edit" />
        </button>
        <span className="meta-presupuesto-atajos">
          <button type="button" disabled={guardando} onClick={() => guardar(f.presupuestoDiario * 0.8)} title="Bajar 20 %">−20%</button>
          <button type="button" disabled={guardando} onClick={() => guardar(f.presupuestoDiario * 1.2)} title="Subir 20 %">+20%</button>
        </span>
      </span>
    );
  }
  return (
    <form className="meta-presupuesto-form" onSubmit={e => { e.preventDefault(); guardar(valor); }}>
      <input type="number" min="1" step="0.01" value={valor} onChange={e => setValor(e.target.value)} autoFocus aria-label="Presupuesto diario" />
      <button type="submit" className="icon-btn" disabled={guardando} aria-label="Guardar"><Icon name="check" /></button>
      <button type="button" className="icon-btn" onClick={() => setEditando(false)} aria-label="Cancelar"><Icon name="x" /></button>
    </form>
  );
}
