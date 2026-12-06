import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, useSearchParams } from 'react-router-dom';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import Form from './Form.jsx';
import { CargaRyu, ErrorCarga, PageHead } from './ui.jsx';
import { useToast } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { api, useApi } from '../lib/api.js';
import { useClienteId } from '../lib/auth.jsx';
import { CONEXION_UN_CLICK, META_ADS_UN_CLICK } from '../lib/integraciones.js';

// Piezas compartidas de la sección Meta Ads (Campañas, Lanzador, Creativos) y de
// la tarjeta de Meta en Integraciones. Ver docs/FUNCIONES.md › Meta Ads.

// ── Formato ─────────────────────────────────────────────────────────────────

// Montos en la moneda de la cuenta publicitaria (Meta pide los presupuestos en esa).
export function dinero(valor, moneda) {
  if (valor == null || Number.isNaN(Number(valor))) return '—';
  const n = Number(valor);
  try {
    return new Intl.NumberFormat('es-AR', { style: 'currency', currency: moneda || 'USD', maximumFractionDigits: Math.abs(n) < 100 ? 2 : 0 }).format(n);
  } catch {
    return `$${n.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;
  }
}

export const entero = v => Number(v || 0).toLocaleString('es-AR');

export const CTAS = {
  SHOP_NOW: 'Comprar ahora',
  LEARN_MORE: 'Más información',
  ORDER_NOW: 'Pedir ahora',
  BUY_NOW: 'Comprar',
  GET_OFFER: 'Obtener oferta',
  SIGN_UP: 'Registrarte',
  CONTACT_US: 'Contactarnos',
  SEE_MORE: 'Ver más',
  NO_BUTTON: 'Sin botón',
};

// Errores de Meta: el servidor manda un título (Title Case) y el detalle de Meta.
export function useAvisarMeta() {
  const toast = useToast();
  return useCallback((r) => {
    if (!r) return;
    if (r instanceof Error) {
      const detalle = r.data?.detalle;
      toast('warning', detalle ? `${r.message}. ${detalle}` : r.message);
      return;
    }
    toast(r.tipo || 'success', r.mensaje);
  }, [toast]);
}

export const detalleDe = err => err?.data?.detalle || err?.message || '';

// ── Estado de la conexión ───────────────────────────────────────────────────

export function useMetaEstado() {
  const clienteId = useClienteId();
  const r = useApi(clienteId ? `/clientes/${clienteId}/meta-ads/estado` : null);
  return { clienteId, ...r };
}

async function irAOauth(clienteId, volver, avisar, setYendo) {
  setYendo(true);
  try {
    const r = await api(`/clientes/${clienteId}/meta-ads/oauth`, { method: 'POST', body: { volver } });
    window.location.assign(r.url);
  } catch (err) {
    avisar(err);
    setYendo(false);
  }
}

export function BotonConectarMeta({ clienteId, volver, texto = 'Conectar con Facebook', className = 'btn btn-primary' }) {
  const avisar = useAvisarMeta();
  const [yendo, setYendo] = useState(false);
  return (
    <button type="button" className={className} disabled={yendo} onClick={() => irAOauth(clienteId, volver, avisar, setYendo)}>
      <Icon name="target" /> {yendo ? 'Abriendo Facebook…' : texto}
    </button>
  );
}

// Con META_ADS_UN_CLICK, el botón de Facebook va arriba de la carga a mano.
function ConFacebook({ clienteId, oauth, volver, texto }) {
  if (!META_ADS_UN_CLICK || !oauth) return null;
  return (
    <div className="meta-con-facebook">
      <BotonConectarMeta clienteId={clienteId} volver={volver} texto={texto} />
      <span className="meta-con-facebook-o">o cargalo a mano</span>
    </div>
  );
}

// Conexión a mano (mientras CONEXION_UN_CLICK esté apagado): ID de la cuenta
// publicitaria + token de un usuario del sistema del Business del Cliente. Al
// conectar, el servidor lee los permisos del token: con ads_management se puede
// lanzar desde Ryu Hub; con ads_read solo, queda para el gasto del Dashboard.
export function ConectarMetaManual({ clienteId, conexion, onListo }) {
  const avisar = useAvisarMeta();
  const [cuenta, setCuenta] = useState(conexion ? `act_${conexion.adAccountId}` : '');
  const [token, setToken] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [detalle, setDetalle] = useState('');
  const guardado = Boolean(conexion?.tokenPropio);

  const conectar = async () => {
    if (guardando) return;
    setGuardando(true);
    setDetalle('');
    try {
      avisar(await api(`/clientes/${clienteId}/meta-ads`, { method: 'POST', body: { adAccountId: cuenta, token } }));
      setToken('');
      onListo?.();
    } catch (err) {
      setDetalle(err.data?.detalle || '');
      avisar(err);
    }
    setGuardando(false);
  };

  return (
    <Form onSubmit={conectar} className="meta-form meta-manual">
      <label>
        ID de la cuenta publicitaria
        <input value={cuenta} onChange={e => setCuenta(e.target.value)} placeholder="act_1234567890" autoComplete="off" required />
        <span className="field-hint">Está en el Administrador de anuncios, arriba a la izquierda (o en la URL: <code>act=…</code>).</span>
      </label>
      <label>
        Token de acceso {guardado && <span className="field-hint">(dejalo vacío para seguir usando el guardado)</span>}
        <input type="password" value={token} onChange={e => setToken(e.target.value)} placeholder={guardado ? '••••••••••••' : 'EAAG…'} autoComplete="off" required={!guardado} />
      </label>
      <details className="dash-ayuda-token">
        <summary>¿De dónde saco el token?</summary>
        <ol>
          <li>Entrá a <strong>business.facebook.com</strong> → Configuración del negocio → <strong>Usuarios del sistema</strong>.</li>
          <li>Creá un usuario del sistema (o usá uno que ya tengas) y asignale tu <strong>cuenta publicitaria</strong> y tu <strong>página</strong> con control total.</li>
          <li>Tocá <strong>Generar token</strong>, elegí la app y marcá <code>ads_read</code> (para el Dashboard). Para lanzar anuncios desde acá sumá <code>ads_management</code>, <code>business_management</code>, <code>pages_show_list</code>, <code>pages_read_engagement</code> e <code>instagram_basic</code>.</li>
          <li>Copiá el token y pegalo arriba (los de usuario del sistema no vencen).</li>
        </ol>
      </details>
      {detalle && <div className="alert alert-error">{detalle}</div>}
      <div className="integracion-actions">
        <button type="submit" className="btn btn-primary" disabled={guardando || !cuenta.trim()}>
          {guardando ? <><span className="spinner spinner-sm" /> Probando conexión…</> : <><Icon name="plug" /> {conexion ? 'Guardar y volver a probar' : 'Conectar Meta Ads'}</>}
        </button>
      </div>
    </Form>
  );
}

// Tarjeta para conectar (o volver a conectar con los permisos de anuncios).
export function ConectarMeta({ clienteId, estado, volver, onListo }) {
  const conexion = estado?.conexion;
  const sinPermiso = conexion && !conexion.puedeLanzar;
  if (!CONEXION_UN_CLICK) {
    return (
      <div className="card meta-conectar">
        <div className="meta-conectar-sello" aria-hidden="true"><Icon name={sinPermiso ? 'key' : 'target'} /></div>
        <div className="meta-conectar-cuerpo">
          <h2>{sinPermiso ? 'Tu token no tiene permiso para lanzar anuncios' : 'Conectá tu cuenta de Meta'}</h2>
          {sinPermiso ? (
            <p>Tu cuenta <strong>{conexion.nombreCuenta || `act_${conexion.adAccountId}`}</strong> está conectada para ver el gasto en el Dashboard. Para subir creativos, lanzar y pausar campañas, pegá un token del usuario del sistema con el permiso <code>ads_management</code> (o volvé a guardar el mismo, si ya lo tiene).</p>
          ) : (
            <p>Pegá el ID de tu cuenta publicitaria y el token de un usuario del sistema de tu Business: desde acá lanzás anuncios, mirás cómo se ven y manejás tus campañas.</p>
          )}
          <ConFacebook clienteId={clienteId} oauth={estado?.oauth} volver={volver} texto={sinPermiso ? 'Volver a conectar con Facebook' : 'Conectar con Facebook'} />
          <ConectarMetaManual clienteId={clienteId} conexion={conexion} onListo={onListo} />
        </div>
      </div>
    );
  }
  return (
    <div className="card meta-conectar">
      <div className="meta-conectar-sello" aria-hidden="true"><Icon name={sinPermiso ? 'key' : 'target'} /></div>
      <div className="meta-conectar-cuerpo">
        <h2>{sinPermiso ? 'Volvé a conectar Meta para lanzar anuncios' : 'Conectá tu cuenta de Meta'}</h2>
        {sinPermiso ? (
          <p>Tu cuenta <strong>{conexion.nombreCuenta || `act_${conexion.adAccountId}`}</strong> está conectada solo para ver el gasto en el Dashboard. Para subir creativos, lanzar y pausar campañas, Meta te pide permiso otra vez: es un click.</p>
        ) : (
          <p>Entrás con tu usuario de Facebook, elegís la cuenta publicitaria y listo: desde acá lanzás anuncios, mirás cómo se ven y manejás tus campañas sin abrir el Administrador de anuncios.</p>
        )}
        <ul className="meta-conectar-lista">
          <li><Icon name="check" /> Subí todos tus creativos de una</li>
          <li><Icon name="check" /> Mirá cómo se ven en Feed, Stories y Reels</li>
          <li><Icon name="check" /> Pausá, activá y cambiá presupuestos al toque</li>
        </ul>
        {estado?.oauth
          ? <BotonConectarMeta clienteId={clienteId} volver={volver} texto={sinPermiso ? 'Volver a conectar con Facebook' : 'Conectar con Facebook'} />
          : <div className="alert alert-warning">Falta configurar la app de Meta en el servidor (META_APP_ID y META_APP_SECRET).</div>}
      </div>
    </div>
  );
}

// Vuelta del OAuth con varias cuentas publicitarias (?meta=elegir): elegir cuál.
export function ElegirCuentaMeta({ clienteId, onListo }) {
  const [params, setParams] = useSearchParams();
  const abierto = params.get('meta') === 'elegir';
  const avisar = useAvisarMeta();
  const pendientes = useApi(abierto ? `/clientes/${clienteId}/meta-ads/pendiente` : null);
  const cuentas = pendientes.data?.cuentas || [];
  const [elegida, setElegida] = useState('');
  const [guardando, setGuardando] = useState(false);
  useEffect(() => { if (cuentas.length && !elegida) setElegida(cuentas[0].id); }, [cuentas, elegida]);

  const cerrar = () => { const n = new URLSearchParams(params); n.delete('meta'); setParams(n, { replace: true }); };
  const conectar = async () => {
    setGuardando(true);
    try {
      avisar(await api(`/clientes/${clienteId}/meta-ads`, { method: 'POST', body: { adAccountId: elegida, pendiente: true } }));
      cerrar();
      onListo?.();
    } catch (err) { avisar(err); }
    setGuardando(false);
  };

  return (
    <Modal open={abierto} onClose={cerrar}>
      <Form onSubmit={conectar} className="meta-form">
        <h3>Elegí la cuenta publicitaria</h3>
        <p className="muted">Tu usuario de Facebook tiene varias cuentas. ¿Con cuál trabajamos?</p>
        {pendientes.loading && !pendientes.data ? <CargaRyu chico texto="Buscando tus cuentas…" />
          : !cuentas.length ? <div className="alert alert-warning">Pasó mucho tiempo desde que conectaste. Volvé a tocar “Conectar con Facebook”.</div>
            : (
              <div className="meta-opciones" role="radiogroup">
                {cuentas.map(c => (
                  <label key={c.id} className={`meta-opcion ${elegida === c.id ? 'is-activa' : ''}`}>
                    <input type="radio" name="cuenta" checked={elegida === c.id} onChange={() => setElegida(c.id)} />
                    <span><strong>{c.nombre}</strong><small>act_{c.id} · {c.moneda}{c.negocio ? ` · ${c.negocio}` : ''}{c.activa ? '' : ' · inactiva'}</small></span>
                  </label>
                ))}
              </div>
            )}
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={cerrar}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={guardando || !elegida}>{guardando ? 'Conectando…' : 'Usar esta cuenta'}</button>
        </div>
      </Form>
    </Modal>
  );
}

// ── Ajustes de la cuenta (página, Instagram, píxel, país, UTM) ──────────────

const PAISES = [['AR', 'Argentina'], ['UY', 'Uruguay'], ['CL', 'Chile'], ['PY', 'Paraguay'], ['BO', 'Bolivia'], ['PE', 'Perú'], ['CO', 'Colombia'], ['MX', 'México'], ['ES', 'España'], ['US', 'Estados Unidos'], ['BR', 'Brasil']];
export const NOMBRE_PAIS = Object.fromEntries(PAISES);
export const UTM_SUGERIDO = 'utm_source=meta&utm_medium=paid&utm_campaign={{campaign.name}}&utm_content={{ad.name}}';

export function AjustesCuenta({ clienteId, conexion, onCerrar, onGuardado }) {
  const avisar = useAvisarMeta();
  const opciones = useApi(`/clientes/${clienteId}/meta-ads/opciones`);
  const paginas = opciones.data?.paginas || [];
  const pixeles = opciones.data?.pixeles || [];
  const [paginaId, setPaginaId] = useState(conexion?.paginaId || '');
  const [usarIg, setUsarIg] = useState(Boolean(conexion?.instagramId) || !conexion?.paginaId);
  const [pixelId, setPixelId] = useState(conexion?.pixelId || '');
  const [pais, setPais] = useState(conexion?.paisDefecto || 'AR');
  const [utm, setUtm] = useState(conexion?.urlTagsDefecto ?? UTM_SUGERIDO);
  const [guardando, setGuardando] = useState(false);

  // Si hay una sola opción, se elige sola.
  useEffect(() => {
    if (!paginaId && paginas.length === 1) setPaginaId(paginas[0].id);
    if (!pixelId && pixeles.length === 1) setPixelId(pixeles[0].id);
  }, [paginas, pixeles, paginaId, pixelId]);

  const pagina = paginas.find(p => p.id === paginaId);
  const guardar = async () => {
    setGuardando(true);
    try {
      const r = await api(`/clientes/${clienteId}/meta-ads/ajustes`, {
        method: 'PUT',
        body: { paginaId, instagramId: usarIg ? pagina?.instagram?.id : null, pixelId: pixelId || null, paisDefecto: pais, urlTagsDefecto: utm },
      });
      avisar(r);
      onGuardado?.(r.conexion);
      onCerrar();
    } catch (err) { avisar(err); }
    setGuardando(false);
  };

  return (
    <Form onSubmit={guardar} className="meta-form">
      <h3>Ajustes de la cuenta</h3>
      <p className="muted">Con qué página e Instagram salen tus anuncios y con qué píxel se miden las ventas.</p>
      {opciones.error ? <ErrorCarga error={opciones.error} onReintentar={opciones.reload} compacto />
        : !opciones.data ? <CargaRyu chico texto="Consultando…" />
          : (
            <>
              <fieldset className="meta-fieldset">
                <legend>Página de Facebook</legend>
                {!paginas.length ? <div className="alert alert-warning">La cuenta no tiene páginas para anunciar. Revisá que tu usuario administre la página en Meta Business.</div> : (
                  <div className="meta-opciones" role="radiogroup">
                    {paginas.map(p => (
                      <label key={p.id} className={`meta-opcion ${paginaId === p.id ? 'is-activa' : ''}`}>
                        <input type="radio" name="pagina" checked={paginaId === p.id} onChange={() => { setPaginaId(p.id); setUsarIg(Boolean(p.instagram)); }} />
                        {p.foto ? <img src={p.foto} alt="" className="meta-opcion-foto" /> : <span className="meta-opcion-foto" />}
                        <span><strong>{p.nombre}</strong><small>{p.instagram ? `Instagram @${p.instagram.usuario}` : 'Sin Instagram conectado'}</small></span>
                      </label>
                    ))}
                  </div>
                )}
                {pagina?.instagram && (
                  <label className="meta-check">
                    <input type="checkbox" checked={usarIg} onChange={e => setUsarIg(e.target.checked)} />
                    Publicar en Instagram como <strong>@{pagina.instagram.usuario}</strong>
                  </label>
                )}
              </fieldset>
              <label>
                Píxel (para campañas de Ventas)
                <select value={pixelId} onChange={e => setPixelId(e.target.value)}>
                  <option value="">Sin píxel</option>
                  {pixeles.map(p => <option key={p.id} value={p.id}>{p.nombre} ({p.id})</option>)}
                </select>
              </label>
              <label>
                País por defecto
                <select value={pais} onChange={e => setPais(e.target.value)}>
                  {PAISES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
                </select>
              </label>
              <label>
                Parámetros UTM por defecto
                <input value={utm} onChange={e => setUtm(e.target.value)} placeholder={UTM_SUGERIDO} />
                <span className="field-hint">Se suman al link de cada anuncio para ver en tu tienda de qué anuncio vino cada venta.</span>
              </label>
            </>
          )}
      <div className="modal-actions">
        <button type="button" className="btn btn-outline" onClick={onCerrar}>Cancelar</button>
        <button type="submit" className="btn btn-primary" disabled={guardando || !paginaId}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </Form>
  );
}

// ── Marco de la sección: encabezado, pestañas, cuenta y permisos ────────────

const PESTANIAS = [
  { to: '/meta-ads', label: 'Campañas', icono: 'target', end: true },
  { to: '/meta-ads/lanzar', label: 'Lanzador', icono: 'rocket' },
  { to: '/meta-ads/creativos', label: 'Creativos', icono: 'image' },
];

// `estado`: el de useMetaEstado(). `escribir`: la pantalla necesita ads_management
// (sin él muestra la tarjeta para volver a conectar). children solo con todo listo.
export function SeccionMeta({ icono, titulo, sub, estado, volver = 'meta-ads', escribir = true, acciones, children }) {
  const { clienteId, data, error, reload } = estado;
  const [ajustes, setAjustes] = useState(false);
  const [params, setParams] = useSearchParams();
  const conexion = data?.conexion;

  // "?ajustes=1": abre los ajustes (links desde el lanzador o Integraciones).
  useEffect(() => {
    if (params.get('ajustes') !== '1' || !conexion) return;
    setAjustes(true);
    const n = new URLSearchParams(params); n.delete('ajustes'); setParams(n, { replace: true });
  }, [params, setParams, conexion]);

  let cuerpo;
  if (error && !data) cuerpo = <ErrorCarga error={error} onReintentar={reload} />;
  else if (!data) cuerpo = <div className="meta-cargando"><CargaRyu texto="Consultando…" /></div>;
  else if (!conexion || (escribir && !conexion.puedeLanzar)) cuerpo = <ConectarMeta clienteId={clienteId} estado={data} volver={volver} onListo={reload} />;
  else cuerpo = (
    <>
      {escribir && !conexion.paginaId && (
        <div className="alert alert-warning meta-aviso">
          <span>Elegí la página de Facebook que firma tus anuncios (y su Instagram) para poder ver vistas previas y lanzar.</span>
          <button type="button" className="btn btn-primary" onClick={() => setAjustes(true)}>Elegir página</button>
        </div>
      )}
      {conexion.estado === 'error' && conexion.ultimoError && <div className="alert alert-error">{conexion.ultimoError}</div>}
      {children({ conexion, abrirAjustes: () => setAjustes(true) })}
    </>
  );

  return (
    <>
      <PageHead icono={icono} titulo={titulo} sub={sub}>
        {conexion && acciones}
      </PageHead>
      <div className="meta-barra">
        <nav className="meta-tabs" aria-label="Meta Ads">
          {PESTANIAS.map(p => (
            <NavLink key={p.to} to={p.to} end={p.end} className={({ isActive }) => (isActive ? 'is-activa' : '')}>
              <Icon name={p.icono} /> {p.label}
            </NavLink>
          ))}
        </nav>
        {conexion && (
          <div className="meta-cuenta">
            <span className="meta-cuenta-nombre" title={`act_${conexion.adAccountId}`}>
              <strong>{conexion.nombreCuenta || `act_${conexion.adAccountId}`}</strong>
              <small>{[conexion.moneda, conexion.paginaNombre, conexion.instagramUsuario && `@${conexion.instagramUsuario}`].filter(Boolean).join(' · ')}</small>
            </span>
            {conexion.puedeLanzar && (
              <button type="button" className="icon-btn" onClick={() => setAjustes(true)} title="Ajustes de la cuenta" aria-label="Ajustes de la cuenta"><Icon name="settings" /></button>
            )}
          </div>
        )}
      </div>
      <ElegirCuentaMeta clienteId={clienteId} onListo={reload} />
      {cuerpo}
      <Modal open={ajustes} onClose={() => setAjustes(false)}>
        {ajustes && <AjustesCuenta clienteId={clienteId} conexion={conexion} onCerrar={() => setAjustes(false)} onGuardado={() => reload()} />}
      </Modal>
    </>
  );
}

// ── Vista previa oficial de Meta ────────────────────────────────────────────

export const FORMATOS_PREVIA = [
  ['feed_fb', 'Feed Facebook'],
  ['feed_ig', 'Feed Instagram'],
  ['stories_ig', 'Stories'],
  ['reels_ig', 'Reels'],
];

// `pedido`: { item, textos, objetivo, indice, mejorasApagadas } para un anuncio que
// todavía no existe; `adId` para uno que ya está en Meta. Meta arma la vista y la
// muestra en su propio iframe (facebook.com).
export function VistaPrevia({ clienteId, pedido = null, adId = null, vacio = 'Elegí un creativo para ver cómo queda.' }) {
  const [formato, setFormato] = useState('feed_fb');
  const [estado, setEstado] = useState({ src: null, error: null, cargando: false });
  const clave = adId ? `ad:${adId}:${formato}` : pedido ? JSON.stringify([pedido, formato]) : null;
  const pedidoRef = useRef(pedido);
  pedidoRef.current = pedido;

  useEffect(() => {
    if (!clave) { setEstado({ src: null, error: null, cargando: false }); return undefined; }
    const ctrl = new AbortController();
    setEstado(s => ({ ...s, cargando: true, error: null }));
    // Espera a que se deje de escribir antes de pedirle la vista a Meta.
    const t = setTimeout(async () => {
      try {
        const r = adId
          ? await api(`/clientes/${clienteId}/meta-ads/anuncios/${adId}/vista-previa?formato=${formato}`, { signal: ctrl.signal })
          : await api(`/clientes/${clienteId}/meta-ads/vista-previa`, { method: 'POST', body: { ...pedidoRef.current, formato }, signal: ctrl.signal });
        setEstado({ src: r.src, error: null, cargando: false });
      } catch (err) {
        if (err.name === 'AbortError') return;
        setEstado({ src: null, error: err, cargando: false });
      }
    }, adId ? 0 : 700);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [clave, clienteId, adId, formato]);

  const vertical = formato === 'stories_ig' || formato === 'reels_ig';
  return (
    <div className="meta-previa">
      <div className="segmentado meta-previa-formatos" role="radiogroup" aria-label="Ubicación">
        {FORMATOS_PREVIA.map(([f, l]) => (
          <button key={f} type="button" role="radio" aria-checked={formato === f} className={formato === f ? 'active' : ''} onClick={() => setFormato(f)}>{l}</button>
        ))}
      </div>
      <div className={`meta-celular ${vertical ? 'is-vertical' : ''}`}>
        {!clave ? <p className="meta-previa-vacia"><Icon name="eye" /> {vacio}</p>
          : estado.error ? <div className="meta-previa-error"><Icon name="alertTriangle" /><p>{detalleDe(estado.error)}</p></div>
            : estado.src ? <iframe key={estado.src} src={estado.src} title="Vista previa del anuncio" loading="lazy" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups" />
              : null}
        {estado.cargando && <div className="meta-previa-cargando"><CargaRyu chico texto="Consultando…" /></div>}
      </div>
    </div>
  );
}

// ── Miniaturas y subidas ────────────────────────────────────────────────────

export const urlMiniatura = (clienteId, c) => (c?.tieneMiniatura ? `/api/clientes/${clienteId}/meta-ads/creativos/${c.id}/miniatura?v=${encodeURIComponent(c.version || '')}` : null);

export function proporcion(ancho, alto) {
  if (!ancho || !alto) return null;
  const r = ancho / alto;
  const conocidas = [[1, '1:1'], [0.8, '4:5'], [0.5625, '9:16'], [1.7778, '16:9'], [1.91, '1.91:1']];
  const [, etiqueta] = conocidas.reduce((mejor, c) => (Math.abs(c[0] - r) < Math.abs(mejor[0] - r) ? c : mejor));
  return etiqueta;
}

const LADO_MINI = 320;
const TIPOS_IMAGEN = ['image/jpeg', 'image/png'];
const TIPOS_VIDEO = ['video/mp4', 'video/quicktime'];
const MAX_IMAGEN = 30 * 1024 * 1024;
const MAX_VIDEO = 1024 * 1024 * 1024;

const tipoDeArchivo = f => (TIPOS_IMAGEN.includes(f.type) ? 'imagen' : TIPOS_VIDEO.includes(f.type) || /\.(mp4|mov)$/i.test(f.name) ? 'video' : null);

function aBlob(canvas) {
  return new Promise(resolve => canvas.toBlob(b => {
    if (b && b.type === 'image/webp') return resolve(b);
    canvas.toBlob(resolve, 'image/jpeg', 0.85);
  }, 'image/webp', 0.85));
}

function dibujar(fuente, ancho, alto) {
  const escala = Math.min(1, LADO_MINI / Math.max(ancho, alto));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(ancho * escala));
  canvas.height = Math.max(1, Math.round(alto * escala));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(fuente, 0, 0, canvas.width, canvas.height);
  return aBlob(canvas);
}

// Miniatura chica (320 px) + medidas, armada en el navegador.
async function miniaturaDe(archivo, tipo) {
  if (tipo === 'imagen') {
    const bmp = await createImageBitmap(archivo);
    const blob = await dibujar(bmp, bmp.width, bmp.height);
    const datos = { blob, ancho: bmp.width, alto: bmp.height };
    bmp.close?.();
    return datos;
  }
  const url = URL.createObjectURL(archivo);
  try {
    return await new Promise((resolve) => {
      const v = document.createElement('video');
      v.muted = true;
      v.preload = 'metadata';
      v.playsInline = true;
      const listo = setTimeout(() => resolve({ blob: null }), 15000);
      v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 3); };
      v.onseeked = async () => {
        clearTimeout(listo);
        resolve({ blob: await dibujar(v, v.videoWidth, v.videoHeight), ancho: v.videoWidth, alto: v.videoHeight, duracionSeg: v.duration });
      };
      v.onerror = () => { clearTimeout(listo); resolve({ blob: null }); };
      v.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Archivos de un arrastre, también de carpetas enteras.
export async function archivosDeArrastre(dt) {
  const entradas = [...(dt.items || [])].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entradas.length) return [...(dt.files || [])];
  const archivos = [];
  const leer = async (e) => {
    if (e.isFile) { archivos.push(await new Promise((res, rej) => e.file(res, rej))); return; }
    if (!e.isDirectory) return;
    const lector = e.createReader();
    for (;;) {
      const tanda = await new Promise((res, rej) => lector.readEntries(res, rej));
      if (!tanda.length) break;
      for (const x of tanda) await leer(x);
    }
  };
  for (const e of entradas) await leer(e);
  return archivos;
}

let siguienteLocal = 1;

// Cola de subidas a la biblioteca: imágenes de una, videos por partes.
// onSubido(id, nombre, tipo) por cada uno que queda en la biblioteca.
export function useSubidaCreativos(clienteId, { onSubido } = {}) {
  const [cola, setCola] = useState([]);
  const alSubir = useRef(onSubido);
  alSubir.current = onSubido;
  const cambiar = (id, cambios) => setCola(c => c.map(x => (x.id === id ? { ...x, ...cambios } : x)));

  const subirUno = useCallback(async (archivo, id) => {
    const tipo = tipoDeArchivo(archivo);
    const base = `/clientes/${clienteId}/meta-ads/creativos`;
    try {
      if (!tipo) throw new Error('Solo JPG, PNG, MP4 o MOV');
      if (tipo === 'imagen' && archivo.size > MAX_IMAGEN) throw new Error('La imagen pesa más de 30 MB');
      if (tipo === 'video' && archivo.size > MAX_VIDEO) throw new Error('El video pesa más de 1 GB');
      const mini = await miniaturaDe(archivo, tipo).catch(() => ({ blob: null }));
      const nombre = archivo.name.replace(/\.[^.]+$/, '');
      let creativoId;
      if (tipo === 'imagen') {
        const fd = new FormData();
        fd.append('nombre', nombre);
        fd.append('archivo', archivo, archivo.name);
        if (mini.blob) fd.append('miniatura', mini.blob, 'mini');
        cambiar(id, { progreso: 0.4 });
        creativoId = (await api(`${base}/imagen`, { method: 'POST', body: fd })).id;
      } else {
        const ini = await api(`${base}/video/iniciar`, { method: 'POST', body: { nombre, tamano: archivo.size } });
        let { inicio, fin } = ini;
        while (inicio < archivo.size) {
          const hasta = Math.min(fin, inicio + ini.maxParte);
          const fd = new FormData();
          fd.append('inicio', String(inicio));
          fd.append('parte', archivo.slice(inicio, hasta), 'parte');
          const r = await api(`${base}/video/${ini.sesion}/parte`, { method: 'POST', body: fd });
          inicio = r.inicio;
          fin = r.fin;
          cambiar(id, { progreso: Math.min(0.97, inicio / archivo.size) });
          if (r.listo) break;
        }
        const fd = new FormData();
        if (mini.blob) fd.append('miniatura', mini.blob, 'mini');
        if (mini.duracionSeg) fd.append('duracionSeg', String(mini.duracionSeg));
        if (mini.ancho) { fd.append('ancho', String(mini.ancho)); fd.append('alto', String(mini.alto)); }
        creativoId = (await api(`${base}/video/${ini.sesion}/terminar`, { method: 'POST', body: fd })).id;
      }
      cambiar(id, { estado: 'listo', progreso: 1, creativoId });
      alSubir.current?.(creativoId, nombre, tipo);
    } catch (err) {
      cambiar(id, { estado: 'error', error: err.data?.detalle || err.message });
    }
  }, [clienteId]);

  const subir = useCallback(async (archivos) => {
    const nuevos = [...archivos].map(a => ({ id: siguienteLocal++, archivo: a, nombre: a.name, tipo: tipoDeArchivo(a), progreso: 0, estado: 'subiendo', error: null }));
    if (!nuevos.length) return;
    setCola(c => [...nuevos.map(({ archivo, ...x }) => x), ...c]);
    // De a dos a la vez: rápido sin ahogar la conexión.
    let i = 0;
    const trabajador = async () => { while (i < nuevos.length) { const n = nuevos[i++]; await subirUno(n.archivo, n.id); } };
    await Promise.all([trabajador(), trabajador()]);
  }, [subirUno]);

  const limpiar = useCallback(() => setCola(c => c.filter(x => x.estado === 'subiendo')), []);
  return { cola, subir, limpiar, subiendo: cola.some(x => x.estado === 'subiendo') };
}

// Zona para soltar archivos o carpetas (o elegirlos).
export function ZonaSubida({ onArchivos, compacta = false }) {
  const [encima, setEncima] = useState(false);
  const input = useRef(null);
  return (
    <div
      className={`dropzone meta-dropzone ${compacta ? 'is-compacta' : ''} ${encima ? 'is-over' : ''}`}
      role="button" tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click(); } }}
      onDragOver={e => { e.preventDefault(); setEncima(true); }}
      onDragLeave={() => setEncima(false)}
      onDrop={async (e) => { e.preventDefault(); setEncima(false); onArchivos(await archivosDeArrastre(e.dataTransfer)); }}
    >
      <Icon name="upload" />
      <strong>Arrastrá los creativos o la carpeta entera</strong>
      <small>JPG o PNG (hasta 30 MB) · MP4 o MOV (hasta 1 GB) · o tocá para elegirlos</small>
      <input ref={input} type="file" hidden multiple accept="image/jpeg,image/png,video/mp4,video/quicktime,.mov" onChange={e => { onArchivos([...e.target.files]); e.target.value = ''; }} />
    </div>
  );
}

export function ColaSubidas({ cola, onLimpiar }) {
  if (!cola.length) return null;
  const terminadas = cola.filter(x => x.estado !== 'subiendo').length;
  return (
    <div className="meta-cola">
      <div className="meta-cola-head">
        <strong>Subidas</strong>
        <span className="muted">{terminadas} de {cola.length}</span>
        {terminadas > 0 && <button type="button" className="btn btn-outline btn-sm" onClick={onLimpiar}>Limpiar</button>}
      </div>
      <ul>
        {cola.map(x => (
          <li key={x.id} className={`is-${x.estado}`}>
            <Icon name={x.estado === 'error' ? 'alertTriangle' : x.estado === 'listo' ? 'checkCircle' : x.tipo === 'video' ? 'camera' : 'image'} />
            <span className="meta-cola-nombre">{x.nombre}</span>
            {x.estado === 'subiendo' && <span className="meta-cola-barra"><span style={{ width: `${Math.round((x.progreso || 0.05) * 100)}%` }} /></span>}
            {x.estado === 'error' && <span className="meta-cola-error">{x.error}</span>}
            {x.estado === 'listo' && <span className="muted">{x.tipo === 'video' ? 'Meta lo está procesando' : 'Listo'}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Confirmación de quitar un creativo (lo usan Creativos y el Lanzador).
export function useQuitarCreativo(clienteId, alQuitar) {
  const confirmar = useConfirm();
  const avisar = useAvisarMeta();
  return async (c) => {
    if (!(await confirmar({ titulo: '¿Quitar de la biblioteca?', mensaje: `«${c.nombre}» deja de aparecer acá. Los anuncios que ya lo usan siguen andando.`, boton: 'Quitar' }))) return;
    try { avisar(await api(`/clientes/${clienteId}/meta-ads/creativos/${c.id}/eliminar`, { method: 'POST' })); alQuitar?.(); } catch (err) { avisar(err); }
  };
}

// ── Tarjeta de Integraciones ────────────────────────────────────────────────
// Misma conexión que usan el Dashboard (gasto) y la sección Meta Ads (lanzar).
export function MetaAdsConexion({ clienteId }) {
  const { data, error, reload } = useApi(`/clientes/${clienteId}/meta-ads/estado`);
  const avisar = useAvisarMeta();
  const confirmar = useConfirm();
  const [ajustes, setAjustes] = useState(false);
  const [cambiar, setCambiar] = useState(false);
  const conexion = data?.conexion;

  const desconectar = async () => {
    if (!(await confirmar({ titulo: 'Desconectar Meta Ads', mensaje: 'Se borra el gasto en anuncios guardado del Dashboard. Tus campañas siguen andando en Meta. Podés volver a conectar cuando quieras.', boton: 'Desconectar' }))) return;
    try { avisar(await api(`/clientes/${clienteId}/meta-ads/desconectar`, { method: 'POST' })); reload(); } catch (err) { avisar(err); }
  };

  return (
    <div className="card integracion-card wa-card" id="meta-ads">
      <div className="integracion-head">
        <div className="integracion-logo"><Icon name="target" /></div>
        <div>
          <h2>Meta Ads</h2>
          <p>{conexion ? (conexion.nombreCuenta || `act_${conexion.adAccountId}`) : 'Lanzá anuncios en Facebook e Instagram y medí cuánto vendés con ellos'}</p>
        </div>
        {data && (
          <span className={`badge ${!conexion ? 'badge-neutral' : conexion.estado === 'error' ? 'badge-pendiente' : conexion.puedeLanzar ? 'badge-activo' : 'badge-pendiente'}`}>
            {!conexion ? 'Sin conectar' : conexion.estado === 'error' ? 'Requiere atención' : conexion.puedeLanzar ? 'Conectado' : 'Solo lectura'}
          </span>
        )}
      </div>
      <ElegirCuentaMeta clienteId={clienteId} onListo={reload} />
      {error && !data ? <ErrorCarga error={error} onReintentar={reload} compacto />
        : !data ? <div style={{ padding: '1rem 0' }}><span className="skeleton" style={{ width: '60%' }} /></div>
          : !conexion && !CONEXION_UN_CLICK ? (
            <>
              <p className="field-hint">Pegá el ID de tu cuenta publicitaria y el token de un usuario del sistema de tu Business. Sirve para el Dashboard (gasto y ROAS) y, con los permisos de anuncios, para lanzar desde Ryu Hub.</p>
              <ConFacebook clienteId={clienteId} oauth={data.oauth} volver="integraciones" />
              <ConectarMetaManual clienteId={clienteId} conexion={null} onListo={reload} />
            </>
          ) : !conexion ? (
            <>
              <p className="field-hint">Un click: entrás con tu usuario de Facebook, elegís la cuenta publicitaria y listo. Sirve para el Dashboard (gasto y ROAS) y para lanzar anuncios desde Ryu Hub.</p>
              <div className="integracion-actions">
                {data.oauth ? <BotonConectarMeta clienteId={clienteId} volver="integraciones" /> : <div className="alert alert-warning">Falta configurar la app de Meta en el servidor.</div>}
              </div>
            </>
          ) : (
            <>
              {conexion.estado === 'error' && conexion.ultimoError && <div className="alert alert-warning">{conexion.ultimoError}</div>}
              {!conexion.puedeLanzar && <div className="alert alert-info">Está conectada solo para ver el gasto. {CONEXION_UN_CLICK ? 'Volvé a conectar' : 'Guardá un token con el permiso ads_management'} para lanzar anuncios desde Ryu Hub.</div>}
              <div className="integracion-stats">
                <div className="integracion-stat"><span>Moneda</span><strong>{conexion.moneda || '-'}</strong></div>
                <div className="integracion-stat"><span>Página</span><strong style={{ fontSize: '0.92rem', overflowWrap: 'anywhere' }}>{conexion.paginaNombre || 'Sin elegir'}</strong></div>
                <div className="integracion-stat"><span>Instagram</span><strong style={{ fontSize: '0.92rem' }}>{conexion.instagramUsuario ? `@${conexion.instagramUsuario}` : '-'}</strong></div>
                <div className="integracion-stat"><span>Píxel</span><strong style={{ fontSize: '0.92rem', overflowWrap: 'anywhere' }}>{conexion.pixelNombre || '-'}</strong></div>
              </div>
              <div className="integracion-actions">
                {conexion.puedeLanzar && <NavLink className="btn btn-primary" to="/meta-ads/lanzar"><Icon name="rocket" /> Lanzar anuncios</NavLink>}
                {conexion.puedeLanzar && <button type="button" className="btn btn-outline" onClick={() => setAjustes(true)}><Icon name="settings" /> Ajustes</button>}
                {(CONEXION_UN_CLICK || META_ADS_UN_CLICK) && data.oauth && <BotonConectarMeta clienteId={clienteId} volver="integraciones" texto="Volver a conectar" className={`btn ${conexion.puedeLanzar ? 'btn-outline' : 'btn-primary'}`} />}
                {!CONEXION_UN_CLICK && <button type="button" className={`btn ${conexion.puedeLanzar && conexion.estado !== 'error' ? 'btn-outline' : 'btn-primary'}`} onClick={() => setCambiar(v => !v)}><Icon name="key" /> Cambiar cuenta o token</button>}
                <button type="button" className="btn btn-danger-outline" onClick={desconectar}>Desconectar</button>
              </div>
              {cambiar && !CONEXION_UN_CLICK && (
                <div className="meta-manual-cambiar">
                  <ConectarMetaManual clienteId={clienteId} conexion={conexion} onListo={() => { setCambiar(false); reload(); }} />
                </div>
              )}
            </>
          )}
      <Modal open={ajustes} onClose={() => setAjustes(false)}>
        {ajustes && <AjustesCuenta clienteId={clienteId} conexion={conexion} onCerrar={() => setAjustes(false)} onGuardado={reload} />}
      </Modal>
    </div>
  );
}
