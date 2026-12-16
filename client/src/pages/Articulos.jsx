import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useClienteId } from '../lib/auth.jsx';
import Icon from '../components/Icon.jsx';
import ImportarExcel from '../components/ImportarExcel.jsx';
import DetalleArticulo, { nivelStock } from '../components/DetalleArticulo.jsx';
import { useShopifySync } from '../components/ShopifySync.jsx';
import { CargaFlotante, CargaRyu, Empty, ErrorCarga, PageHead, Pagination, paginaDe, useTitulo } from '../components/ui.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { api, useApi } from '../lib/api.js';
import { plata, query } from '../lib/format.js';

// Artículos: el catálogo que el bot ofrece. Arriba los números; abajo la tabla con
// el buscador y los filtros al lado (cada uno con su cantidad). El estado se marca
// solo cuando es la excepción (desactivado), y el stock se cambia tocando la pastilla.

// Filtros de la tabla y tarjetas de arriba (una por filtro). `filtro`: el texto del
// botón; `n`: la cantidad; `de`: contra qué se mide la barrita; `detalle`: la línea chica.
const FILTROS = [
  { valor: '', filtro: 'Todos', icono: 'package', tono: 'oro', texto: 'artículos', textoUno: 'artículo',
    n: d => d.total, de: () => null, detalle: () => 'Todo tu catálogo' },
  { valor: 'activos', filtro: 'Activos', icono: 'check', tono: 'jade', texto: 'activos para el bot', textoUno: 'activo para el bot',
    n: d => d.activos, de: d => d.total, detalle: d => (d.total ? `${Math.round((d.activos / d.total) * 100)}% del catálogo` : 'Todavía no hay artículos') },
  { valor: 'agotados', filtro: 'Agotados', icono: 'alertTriangle', tono: 'bermellon', texto: 'agotados', textoUno: 'agotado', alerta: true,
    n: d => d.agotados, de: d => d.activos, detalle: d => (d.agotados ? 'El bot no los puede vender' : 'Todo con stock') },
  { valor: 'sinFoto', filtro: 'Sin foto', icono: 'image', tono: 'plata', texto: 'activos sin foto', textoUno: 'activo sin foto',
    n: d => Math.max(0, d.activos - d.conFoto), de: d => d.activos, detalle: d => (d.activos - d.conFoto > 0 ? 'Con foto se venden mejor' : 'Todos tienen foto') },
  { valor: 'inactivos', filtro: 'Desactivados', icono: 'power', tono: 'apagado', texto: 'desactivados', textoUno: 'desactivado',
    n: d => Math.max(0, d.total - d.activos), de: d => d.total, detalle: () => 'El bot no los ofrece' },
];

const AYUDA_MANUAL = {
  titulo: '¿Cómo funciona el stock?',
  contenido: (
    <>
      <p>Tocá la cantidad de un artículo para cambiarla: Enter guarda, Esc cancela.</p>
      <p>Los artículos <strong>sin control</strong> están siempre disponibles para el bot y no descuentan stock al vender. Ideal para servicios o productos que nunca se te acaban.</p>
      <p>Un artículo <strong>desactivado</strong> no lo ofrece el bot ni aparece en el catálogo, pero conserva su historial: lo podés reactivar cuando quieras.</p>
    </>
  ),
};
const AYUDA_SHOPIFY = {
  titulo: '¿Cómo se sincroniza?',
  contenido: (
    <>
      <p>Tu catálogo viene de Shopify: nombres, precios, fotos y stock se actualizan solos cada vez que cambian allá.</p>
      <p>Para editar un artículo, usá el botón <strong>Editar en Shopify</strong> de su fila. Si algo no se ve igual, tocá <strong>Sincronizar con Shopify</strong>.</p>
    </>
  ),
};

// Catálogo que viene de Tiendanube (o Mercado Libre): se sincroniza solo y, en
// Tiendanube, lo que se edita acá se guarda también en la tienda.
const ayudaTienda = t => ({
  titulo: '¿Cómo se sincroniza?',
  contenido: (
    <>
      <p>Tu catálogo viene de {t.nombrePlataforma}: nombres, precios, fotos y stock se actualizan solos cuando cambian allá.</p>
      {t.plataforma === 'tiendanube'
        ? <p>También los podés editar desde acá (nombre, precio, stock y fotos): se guardan en tu tienda.</p>
        : <p>Para cambiar un artículo, editalo en {t.nombrePlataforma}.</p>}
      <p>Si algo no se ve igual, tocá <strong>Sincronizar con {t.nombrePlataforma}</strong>.</p>
    </>
  ),
});

export default function Articulos() {
  useTitulo('Artículos');
  const clienteId = useClienteId();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const estado = params.get('estado') || '';
  const { data, error, loading, cambiando, reload } = useApi(`/clientes/${clienteId}/articulos${query({ page: paginaDe(params), q, estado })}`);
  const confirmar = useConfirm();
  const avisar = useAvisar();
  const tablaRef = useRef(null);
  const [importando, setImportando] = useState(false);
  // ?ver=<id> abre el detalle (lo usa el buscador de arriba).
  const ver = parseInt(params.get('ver'), 10) || null;
  const [detalle, setDetalle] = useState(ver);
  useEffect(() => { if (ver) setDetalle(ver); }, [ver]);
  const cerrarDetalle = () => {
    setDetalle(null);
    if (params.has('ver')) { const nuevos = new URLSearchParams(params); nuevos.delete('ver'); setParams(nuevos, { replace: true }); }
  };
  const [busqueda, setBusqueda] = useState(q);
  // Si la búsqueda llega por la URL (buscador de arriba), se refleja en el campo.
  useEffect(() => { setBusqueda(b => (b.trim() === q ? b : q)); }, [q]);
  const sync = useShopifySync(clienteId, { alTerminar: reload });
  const conShopify = data?.shopifyConexion;
  const conTienda = data?.tiendaConexion;
  const [sincTienda, setSincTienda] = useState(false);
  const recargas = useRef([]);
  useEffect(() => () => recargas.current.forEach(clearTimeout), []);
  // La sincronización corre en el servidor: se pide y se vuelve a mirar un par de veces.
  const sincronizarTienda = async () => {
    setSincTienda(true);
    try {
      avisar(await api(`/clientes/${clienteId}/tiendas/${conTienda.plataforma}/sincronizar`, { method: 'POST' }));
      recargas.current = [6000, 20000].map(ms => setTimeout(reload, ms));
    } catch (err) { avisar(err); }
    setSincTienda(false);
  };

  // El buscador escribe en la URL (?q=) con un respiro, así no se pide en cada tecla.
  useEffect(() => {
    if (busqueda.trim() === q) return;
    const t = setTimeout(() => cambiarParam('q', busqueda.trim()), 300);
    return () => clearTimeout(t);
  }, [busqueda]); // eslint-disable-line react-hooks/exhaustive-deps

  function cambiarParam(clave, valor) {
    const nuevos = new URLSearchParams(params);
    if (valor) nuevos.set(clave, valor); else nuevos.delete(clave);
    nuevos.delete('page');
    setParams(nuevos, { replace: clave === 'q' });
  }

  const accion = async (a, que) => {
    if (que === 'desactivar') {
      const ok = await confirmar({
        titulo: '¿Desactivar artículo?',
        mensaje: `¿Desactivar «${a.nombre}»? No aparecerá más para el bot ni en el catálogo, pero se conserva el historial.`,
        boton: 'Desactivar',
      });
      if (!ok) return;
    }
    try { avisar(await api(`/clientes/${clienteId}/articulos/${a.id}/${que}`, { method: 'POST' })); } catch (err) { avisar(err); }
    reload();
  };

  const filtrando = Boolean(q || estado);

  return (
    <>
      <PageHead icono="package" titulo="Artículos" ayuda={data ? (conShopify ? AYUDA_SHOPIFY : conTienda ? ayudaTienda(conTienda) : AYUDA_MANUAL) : null}
                sub="Tu catálogo: es lo que el bot ofrece y vende. Solo usa los artículos activos.">
        {data && (conShopify ? (
          <>
            <span className={`art-fuente ${conShopify.estado === 'error' ? 'is-error' : ''}`}
                  title={conShopify.estado === 'error' ? 'La última sincronización falló' : 'Nombres, precios, fotos y stock se actualizan solos desde Shopify'}>
              <Icon name={conShopify.estado === 'error' ? 'alertTriangle' : 'shoppingBag'} />
              <span><small>Shopify</small>{conShopify.nombreTienda || conShopify.shopDomain}</span>
            </span>
            <button type="button" className="btn btn-accent" onClick={sync.iniciar} disabled={sync.sincronizando}><Icon name="refresh" /> Sincronizar con Shopify</button>
          </>
        ) : conTienda ? (
          <>
            <span className={`art-fuente ${conTienda.estado === 'error' ? 'is-error' : ''}`}
                  title={conTienda.estado === 'error' ? 'La última sincronización falló' : `Nombres, precios, fotos y stock se actualizan solos desde ${conTienda.nombrePlataforma}`}>
              <Icon name={conTienda.estado === 'error' ? 'alertTriangle' : 'store'} />
              <span><small>{conTienda.nombrePlataforma}</small>{conTienda.nombre || conTienda.url}</span>
            </span>
            <button type="button" className="btn btn-accent" onClick={sincronizarTienda} disabled={sincTienda}>
              {sincTienda ? <CargaRyu chico texto="Sincronizando…" /> : <><Icon name="refresh" /> Sincronizar con {conTienda.nombrePlataforma}</>}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-accent" onClick={() => setImportando(true)}><Icon name="upload" /> Importar Excel</button>
            <Link to="/articulos/nuevo" className="btn btn-primary"><Icon name="plus" /> Nuevo artículo</Link>
          </>
        ))}
      </PageHead>

      {conShopify?.estado === 'error' && (
        <div className="callout callout-danger">
          <Icon name="alertTriangle" />
          <div>
            No pudimos sincronizar con <strong>{conShopify.nombreTienda || conShopify.shopDomain}</strong>. Probá de nuevo con «Sincronizar con Shopify».
            {conShopify.ultimoError && <div className="callout-detalle">Último error: {conShopify.ultimoError}</div>}
          </div>
        </div>
      )}

      {conTienda?.estado === 'error' && (
        <div className="callout callout-danger">
          <Icon name="alertTriangle" />
          <div>
            No pudimos sincronizar con <strong>{conTienda.nombre || conTienda.nombrePlataforma}</strong>. Probá de nuevo con «Sincronizar con {conTienda.nombrePlataforma}».
            {conTienda.ultimoError && <div className="callout-detalle">Último error: {conTienda.ultimoError}</div>}
          </div>
        </div>
      )}

      <div className="art-resumen">
        {FILTROS.map(f => <TarjetaResumen key={f.valor} f={f} data={data} />)}
      </div>

      <section ref={tablaRef} className={`card art-tabla-card ${loading && data && !cambiando ? 'is-loading' : ''}`} aria-label="Catálogo">
        <CargaFlotante enTarjeta visible={cambiando} titulo="Buscando tus artículos" />
        <div className="tabla-toolbar art-toolbar">
          <label className="buscador">
            <Icon name="search" />
            <input type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)}
                   placeholder="Buscar por nombre, código, marca, etiqueta…" aria-label="Buscar artículos" />
            {busqueda && <button type="button" className="buscador-limpiar" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda"><Icon name="x" /></button>}
          </label>
          <div className="segmentado art-filtros" role="radiogroup" aria-label="Filtrar por estado">
            {FILTROS.map(f => (
              <button key={f.valor} type="button" role="radio" aria-checked={estado === f.valor} className={estado === f.valor ? 'active' : ''}
                      onClick={() => cambiarParam('estado', f.valor)}>
                {f.filtro}{data && <span className="art-filtro-n">{f.n(data)}</span>}
              </button>
            ))}
          </div>
          {data && q && <span className="tabla-toolbar-info"><strong>{data.filtrados}</strong> de {data.total}</span>}
        </div>

        {error && !data ? <ErrorCarga error={error} onReintentar={reload} />
          : !data ? <ArticulosCargando />
          : !data.rows.length ? (
            filtrando ? (
              <Empty icono="search" titulo="No encontramos artículos">
                Probá con otra palabra o <button type="button" className="link-boton" onClick={() => { setBusqueda(''); setParams(new URLSearchParams(), { replace: true }); }}>mirá todo el catálogo</button>.
              </Empty>
            ) : (
              <Empty icono="package" titulo="Tu catálogo está vacío">Cargá tus artículos uno por uno o importalos todos juntos desde un Excel.</Empty>
            )
          ) : (
            <>
              <div className="table-wrap">
                <table className="tabla-articulos">
                  <thead>
                    <tr><th>Artículo</th><th className="col-num">Precio</th><th className="col-center">Stock</th><th><span className="sr-only">Acciones</span></th></tr>
                  </thead>
                  <tbody>
                    {data.rows.map(a => (
                      <FilaArticulo key={a.id} a={a} clienteId={clienteId} conexion={conShopify} onAccion={accion} onGuardado={reload} onDetalle={() => setDetalle(a.id)} />
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={data.page} totalPages={data.totalPages} total={data.filtrados}
                          pageSize={data.pageSize} unidad="artículos" ancla={tablaRef} />
            </>
          )}
      </section>

      <ImportarExcel clienteId={clienteId} open={importando} onClose={(huboCambios) => { setImportando(false); if (huboCambios) reload(); }} />
      <DetalleArticulo clienteId={clienteId} articuloId={detalle} conexion={conShopify} onClose={cerrarDetalle} />
      {sync.dialogo}
    </>
  );
}

// Tarjeta de arriba: el número, qué es y una línea con lo que significa.
function TarjetaResumen({ f, data }) {
  const n = data ? f.n(data) : null;
  const de = data ? f.de(data) : null;
  const alerta = f.alerta && n > 0;
  return (
    <div className={`art-kpi tono-${f.tono} ${alerta ? 'is-alerta' : ''} ${data && !n ? 'is-cero' : ''}`}>
      <span className="art-kpi-icono" aria-hidden="true"><Icon name={f.icono} /></span>
      <span className="art-kpi-cuerpo">
        <strong>{data ? n.toLocaleString('es-AR') : <span className="skeleton skeleton-num" />}</strong>
        <span className="art-kpi-texto">{n === 1 ? f.textoUno : f.texto}</span>
        <small>{data ? f.detalle(data) : ' '}</small>
      </span>
      {de != null && <span className="art-kpi-barra" aria-hidden="true"><i style={{ width: `${de ? Math.min(100, (n / de) * 100) : 0}%` }} /></span>}
    </div>
  );
}

// Esqueleto con la forma de las filas: foto, nombre y datos, precio y stock.
function ArticulosCargando() {
  return (
    <div className="table-wrap">
      <table className="tabla-articulos" aria-hidden="true">
        <tbody>
          {Array.from({ length: 6 }, (_, i) => (
            <tr key={i}>
              <td>
                <div className="art-cell">
                  <span className="skeleton art-thumb-esqueleto" />
                  <div className="art-info" style={{ flex: 1 }}>
                    <span className="skeleton" style={{ display: 'block', width: `${38 + ((i * 17) % 30)}%`, height: '0.95em' }} />
                    <span className="skeleton" style={{ display: 'block', width: `${16 + ((i * 11) % 14)}%`, height: '0.75em', marginTop: '0.45rem' }} />
                  </div>
                </div>
              </td>
              <td className="col-num"><span className="skeleton" style={{ display: 'inline-block', width: '4.5rem' }} /></td>
              <td className="col-center"><span className="skeleton" style={{ display: 'inline-block', width: '4.5rem', height: '1.6rem', borderRadius: 999 }} /></td>
              <td />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FilaArticulo({ a, clienteId, conexion, onAccion, onGuardado, onDetalle }) {
  const deShopify = conexion && a.origen === 'shopify';
  const fotos = a.imagenes || [];
  const oferta = a.precioComparacion && a.precio != null && a.precioComparacion > a.precio;
  const descuento = oferta ? Math.round((1 - a.precio / a.precioComparacion) * 100) : 0;

  return (
    <tr className={!a.activo ? 'row-inactive' : ''}>
      <td>
        <div className="art-cell">
          <button type="button" className={`art-thumb ${fotos.length ? '' : 'is-empty'}`} onClick={onDetalle}
                  title={fotos.length ? `Ver ${fotos.length === 1 ? 'la foto' : `las ${fotos.length} fotos`}` : 'Sin foto: ver info'}>
            {fotos.length ? <img src={fotos[0]} alt="" loading="lazy" /> : <Icon name="image" />}
            {fotos.length > 1 && <span className="art-thumb-count">+{fotos.length - 1}</span>}
          </button>
          <div className="art-info">
            <button type="button" className="art-nombre" onClick={onDetalle}>{a.nombre}</button>
            <div className="art-meta">
              {!a.activo && <span className="art-tag is-off"><Icon name="power" /> Desactivado</span>}
              {a.codigo && <span className="cell-codigo">{a.codigo}</span>}
              {a.marca && <span className="art-marca">{a.marca}</span>}
              {a.origen === 'shopify' && <span className="art-tag is-shopify"><Icon name="shoppingBag" /> Shopify</span>}
              {a.origen === 'tiendanube' && <span className="art-tag is-shopify"><Icon name="store" /> Tiendanube</span>}
            </div>
          </div>
        </div>
      </td>
      <td className="col-num">
        {a.precio != null ? <strong className="art-precio">{plata(a.precio)}</strong> : <span className="muted">—</span>}
        {oferta && (
          <span className="art-oferta">
            <span className="art-precio-antes">{plata(a.precioComparacion)}</span>
            <span className="art-descuento">−{descuento}%</span>
          </span>
        )}
      </td>
      <td className="col-center">
        <CeldaStock a={a} editable={!deShopify && a.usaStock} clienteId={clienteId} onGuardado={onGuardado} />
      </td>
      <td>
        <div className="cell-actions">
          <button type="button" className="icon-btn" title="Ver toda la info" onClick={onDetalle}><Icon name="info" /></button>
          {deShopify ? (
            <a href={`https://${conexion.shopDomain}/admin/products/${String(a.shopifyProductId || '').split('/').pop()}`} target="_blank" rel="noopener noreferrer" className="icon-btn" title="Editar en Shopify"><Icon name="externalLink" /></a>
          ) : (
            <>
              <Link to={`/articulos/${a.id}/editar`} className="icon-btn" title="Editar"><Icon name="edit" /></Link>
              {a.activo
                ? <button type="button" className="icon-btn danger" title="Desactivar" onClick={() => onAccion(a, 'desactivar')}><Icon name="power" /></button>
                : <button type="button" className="icon-btn icon-btn-ok" title="Reactivar" onClick={() => onAccion(a, 'activar')}><Icon name="power" /></button>}
            </>
          )}
        </div>
      </td>
    </tr>
  );
}

// Stock: una pastilla con el color del nivel. Si se lleva a mano, al tocarla se
// convierte en un campo (Enter guarda, Esc cancela).
function CeldaStock({ a, editable, clienteId, onGuardado }) {
  const avisar = useAvisar();
  const nivel = nivelStock(a);
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState('');
  const [guardando, setGuardando] = useState(false);
  const input = useRef(null);
  useEffect(() => { if (editando) input.current?.select(); }, [editando]);

  if (!editable) return <span className={`stock-pill ${nivel.clase}`}>{nivel.texto}</span>;
  if (!editando) {
    return (
      <button type="button" className={`stock-pill stock-editable ${nivel.clase}`} title="Cambiar el stock"
              aria-label={`Stock de ${a.nombre}: ${nivel.texto}. Cambiar`}
              onClick={() => { setValor(String(a.stock)); setEditando(true); }}>
        {nivel.texto}<Icon name="edit" />
      </button>
    );
  }

  const guardar = async (e) => {
    e.preventDefault();
    if (valor === String(a.stock)) return setEditando(false);
    if (valor === '' || Number(valor) < 0) return avisar(new Error('El Stock Tiene Que Ser 0 O Más'));
    setGuardando(true);
    try {
      avisar(await api(`/clientes/${clienteId}/articulos/${a.id}/stock`, { method: 'POST', body: { cantidad: valor } }));
      setEditando(false);
      onGuardado();
    } catch (err) { avisar(err); }
    setGuardando(false);
  };

  return (
    <form className="stock-edit" onSubmit={guardar}
          onBlur={e => { if (!guardando && !e.currentTarget.contains(e.relatedTarget) && valor === String(a.stock)) setEditando(false); }}>
      <input ref={input} type="number" min="0" inputMode="numeric" value={valor} aria-label={`Stock de ${a.nombre}`}
             className={`stock-input ${Number(valor) <= 0 ? 'is-empty' : ''}`}
             onChange={e => setValor(e.target.value)}
             onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); setEditando(false); } }} />
      <button type="submit" className="icon-btn icon-btn-ok" title="Guardar" disabled={guardando}>
        {guardando ? <span className="spinner-sm" /> : <Icon name="check" />}
      </button>
      <button type="button" className="icon-btn" title="Cancelar" onClick={() => setEditando(false)} disabled={guardando}><Icon name="x" /></button>
    </form>
  );
}
