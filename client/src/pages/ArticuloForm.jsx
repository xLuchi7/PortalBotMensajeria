import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useClienteId } from '../lib/auth.jsx';
import Form from '../components/Form.jsx';
import Icon from '../components/Icon.jsx';
import { Breadcrumb, ErrorCarga, PageHead, useTitulo } from '../components/ui.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { api, useApi } from '../lib/api.js';
import { plata } from '../lib/format.js';
import { FormCargando } from './ClienteForm.jsx';

const VOLVER = '/articulos';

export default function ArticuloForm() {
  const clienteId = useClienteId();
  const { id } = useParams();
  const editando = Boolean(id);
  const titulo = editando ? 'Editar artículo' : 'Nuevo artículo';
  useTitulo(titulo);
  const { data, error, reload } = useApi(editando ? `/clientes/${clienteId}/articulos/${id}` : null);
  const navigate = useNavigate();
  const avisar = useAvisar();
  const [errorForm, setErrorForm] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [usaStock, setUsaStock] = useState(true);
  const editar = data?.articulo;
  // De una tienda conectada (Tiendanube): el cambio se guarda allá y vuelve.
  const tienda = data?.tienda;
  const enOferta = tienda?.precioComparacion != null && editar?.precio != null && tienda.precioComparacion > editar.precio;

  useEffect(() => { if (editar) setUsaStock(Boolean(editar.usaStock)); }, [editar]);

  // Los artículos de Shopify (y Mercado Libre) se editan allá: el servidor lo avisa con 409.
  const bloqueado = error?.status === 409;
  useEffect(() => { if (bloqueado) avisar(error); }, [bloqueado, error, avisar]);

  const sub = tienda
    ? `Viene de ${tienda.nombre}: lo que cambies acá se guarda también en tu tienda.`
    : editando ? 'Cambiá cómo lo ofrece y lo vende el bot.' : 'Sumalo al catálogo para que el bot lo ofrezca y lo venda.';
  const cabeza = (
    <>
      <Breadcrumb to={VOLVER}>Artículos</Breadcrumb>
      <PageHead icono="package" titulo={titulo} sub={sub} />
    </>
  );

  if (bloqueado) return <Navigate to={VOLVER} replace />;
  if (editando && error && !data) return <>{cabeza}<ErrorCarga error={error} onReintentar={reload} /></>;
  if (editando && !editar) return <>{cabeza}<FormCargando /></>;

  const enviar = async (e) => {
    const f = new FormData(e.currentTarget);
    const body = {
      nombre: f.get('nombre'),
      codigo: f.get('codigo'),
      descripcion: f.get('descripcion'),
      precio: f.get('precio'),
      usaStock,
      ...(editando ? {} : { cantidadInicial: f.get('cantidadInicial') || 0 }),
      ...(tienda && usaStock ? { stock: f.get('stock') } : {}),
    };
    setEnviando(true);
    setErrorForm(null);
    try {
      avisar(await api(editando ? `/clientes/${clienteId}/articulos/${id}` : `/clientes/${clienteId}/articulos`, { method: editando ? 'PUT' : 'POST', body }));
      navigate(VOLVER);
    } catch (err) {
      setErrorForm(err.message);
      setEnviando(false);
    }
  };

  return (
    <>
      {cabeza}

      {errorForm && <div className="alert alert-error">{errorForm}</div>}

      <div className="abm-grilla">
        <Form onSubmit={enviar} key={editar?.id || 'nuevo'} className="card abm-form">
          <section className="abm-seccion">
            <header className="ajuste-cabeza">
              <span className="ajuste-icono"><Icon name="package" /></span>
              <div>
                <h3>El artículo</h3>
                <p>Así lo nombra, lo describe y lo cobra el bot.</p>
              </div>
            </header>
            {tienda?.variante && (
              <p className="abm-nota">
                <Icon name="info" />
                <span>Es una variante: el nombre y la descripción son de todo el producto, así que cambian en todas sus variantes. El código, el precio y el stock son solo de esta.</span>
              </p>
            )}
            <div className="abm-campos">
              <label className="abm-ancho">
                Nombre
                <input type="text" name="nombre" defaultValue={editar?.nombre || ''} required autoFocus maxLength={200} />
              </label>
              <label>
                Código <span className="field-hint">(opcional)</span>
                <input type="text" name="codigo" defaultValue={editar?.codigo || ''} maxLength={50} placeholder="SKU" />
              </label>
              <label>
                Precio
                <input type="number" name="precio" step="0.01" min="0" defaultValue={editar?.precio ?? ''} required inputMode="decimal" />
                {enOferta && <span className="abm-ayuda">Está en oferta: este es el precio de oferta. El de lista es {plata(tienda.precioComparacion)}.</span>}
              </label>
              <label className="abm-ancho">
                Descripción <span className="field-hint">(opcional)</span>
                <textarea name="descripcion" rows={3} defaultValue={editar?.descripcion || ''} maxLength={4000} />
              </label>
            </div>
          </section>

          <section className="abm-seccion">
            <header className="ajuste-cabeza">
              <span className="ajuste-icono"><Icon name="list" /></span>
              <div>
                <h3>Stock</h3>
                <p>{tienda ? `Se cambia también en ${tienda.nombre}.` : 'Cuánto te queda para vender.'}</p>
              </div>
            </header>
            <label className={`abm-rol abm-opcion ${usaStock ? 'is-on' : ''}`}>
              <input type="checkbox" role="switch" className="abm-rol-input" checked={usaStock} onChange={e => setUsaStock(e.target.checked)} />
              <span className="abm-rol-icono" aria-hidden="true"><Icon name="package" /></span>
              <span className="abm-rol-texto">
                <strong>Llevar el control de stock</strong>
                <small>{usaStock ? 'El bot vende solo lo que hay: lo agotado no lo ofrece.' : 'El bot lo ofrece siempre como disponible, sin mirar cuánto queda.'}</small>
              </span>
              <span className="abm-switch" aria-hidden="true"><i /></span>
            </label>
            {usaStock && (tienda || !editando) && (
              <div className="abm-campos">
                {tienda ? (
                  <label>
                    Stock
                    <input type="number" name="stock" min="0" step="1" defaultValue={tienda.stock ?? 0} required inputMode="numeric" />
                  </label>
                ) : (
                  <label>
                    Stock inicial
                    <input type="number" name="cantidadInicial" min="0" step="1" defaultValue="0" inputMode="numeric" />
                  </label>
                )}
              </div>
            )}
          </section>

          <footer className="abm-pie">
            <Link to={VOLVER} className="btn btn-outline">Cancelar</Link>
            <button type="submit" className="btn btn-primary" disabled={enviando}>
              {enviando ? <><span className="spinner-sm" /> Guardando…</> : editando ? <><Icon name="save" /> Guardar cambios</> : <><Icon name="plus" /> Crear artículo</>}
            </button>
          </footer>
        </Form>

        {tienda ? (
          <FotosTienda fotos={tienda.fotos} nombreTienda={tienda.nombre} base={`/clientes/${clienteId}/articulos/${id}/fotos`} onCambio={reload} />
        ) : (
          <aside className="card abm-lado">
            <h3 className="abm-lado-titulo">Bueno saber</h3>
            <ul className="abm-tips">
              <li><Icon name="bot" /><span>El bot ofrece y vende solo los artículos activos.</span></li>
              <li><Icon name="package" /><span>Sin control de stock, lo ofrece siempre como disponible.</span></li>
              <li><Icon name="store" /><span>¿Vendés en Tiendanube o Shopify? Conectá tu tienda en <Link to="/integraciones">Integraciones</Link> y los productos llegan solos, con sus fotos.</span></li>
            </ul>
          </aside>
        )}
      </div>
    </>
  );
}

// Fotos del producto en la tienda: se suben, borran y ordenan allá al toque
// (no esperan al "Guardar cambios" del formulario). La primera es la principal.
function FotosTienda({ fotos, nombreTienda, base, onCambio }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const archivo = useRef(null);
  const [ocupado, setOcupado] = useState(null); // 'subir' | `borrar:id` | `principal:id`

  const hacer = async (clave, pedir) => {
    if (ocupado) return;
    setOcupado(clave);
    try {
      avisar(await pedir());
      await onCambio();
    } catch (err) {
      avisar(err);
    } finally {
      setOcupado(null);
    }
  };

  const subir = (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const fd = new FormData();
    fd.append('foto', f);
    hacer('subir', () => api(base, { method: 'POST', body: fd }));
  };

  const borrar = async (foto) => {
    const ok = await confirmar({
      titulo: '¿Borrar la foto?',
      mensaje: `Se borra de ${nombreTienda} y deja de verse en tu tienda y en el bot.`,
      boton: 'Borrar',
    });
    if (ok) hacer(`borrar:${foto.id}`, () => api(`${base}/${foto.id}`, { method: 'DELETE' }));
  };

  return (
    <aside className="card abm-lado">
      <h3 className="abm-lado-titulo">Fotos</h3>
      <p className="art-fotos-ayuda">
        Son de todo el producto en {nombreTienda}. La grande es la principal: la que manda el bot.
      </p>

      {fotos === null ? (
        <div className="art-fotos-vacio">
          <Icon name="wifiOff" />
          <span>No pudimos traer las fotos de {nombreTienda}. Probá de nuevo en un rato.</span>
        </div>
      ) : fotos.length === 0 ? (
        <div className="art-fotos-vacio">
          <Icon name="image" />
          <span>Todavía no tiene fotos. Con foto se vende mejor.</span>
        </div>
      ) : (
        <ul className="art-fotos">
          {fotos.map((f, i) => {
            const enCurso = ocupado === `borrar:${f.id}` || ocupado === `principal:${f.id}`;
            return (
              <li key={f.id} className={`art-foto ${i === 0 ? 'is-principal' : ''} ${enCurso ? 'is-ocupada' : ''}`}>
                <img src={f.src} alt="" loading="lazy" />
                {i === 0 && <span className="art-foto-sello">Principal</span>}
                <div className="art-foto-acciones">
                  {i > 0 && (
                    <button type="button" className="icon-btn" title="Usar como principal" aria-label="Usar como principal" disabled={Boolean(ocupado)}
                            onClick={() => hacer(`principal:${f.id}`, () => api(`${base}/${f.id}/principal`, { method: 'POST' }))}>
                      {ocupado === `principal:${f.id}` ? <span className="spinner-sm" /> : <Icon name="flag" />}
                    </button>
                  )}
                  <button type="button" className="icon-btn danger" title="Borrar foto" aria-label="Borrar foto" disabled={Boolean(ocupado)}
                          onClick={() => borrar(f)}>
                    {ocupado === `borrar:${f.id}` ? <span className="spinner-sm" /> : <Icon name="trash" />}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {fotos !== null && (
        <>
          <button type="button" className="btn btn-outline art-fotos-agregar" onClick={() => archivo.current?.click()} disabled={Boolean(ocupado)}>
            {ocupado === 'subir' ? <><span className="spinner-sm" /> Subiendo…</> : <><Icon name="upload" /> Agregar foto</>}
          </button>
          <span className="abm-ayuda art-fotos-formatos">JPG, PNG o WebP, hasta 10 MB.</span>
          <input ref={archivo} type="file" accept="image/png,image/jpeg,image/webp" className="art-fotos-archivo" tabIndex={-1} aria-hidden="true" onChange={subir} />
        </>
      )}
    </aside>
  );
}
