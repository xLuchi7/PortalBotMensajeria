import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useClienteId } from '../lib/auth.jsx';
import Form from '../components/Form.jsx';
import { Breadcrumb, ErrorCarga, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { api, useApi } from '../lib/api.js';
import Icon from '../components/Icon.jsx';

export default function ArticuloForm() {
  const clienteId = useClienteId();
  const { id } = useParams();
  const editando = Boolean(id);
  useTitulo(editando ? 'Editar artículo' : 'Nuevo artículo');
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
  const volver = '/articulos';

  useEffect(() => { if (editar) setUsaStock(Boolean(editar.usaStock)); }, [editar]);

  // Los artículos de Shopify (y Mercado Libre) se editan allá: el servidor lo avisa con 409.
  const bloqueado = error?.status === 409;
  useEffect(() => { if (bloqueado) avisar(error); }, [bloqueado, error, avisar]);
  if (bloqueado) return <Navigate to={volver} replace />;
  if (editando && error && !data) return <ErrorCarga error={error} onReintentar={reload} />;
  if (editando && !editar) return <div className="card form-card"><span className="skeleton" style={{ width: '60%' }} /></div>;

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
      navigate(volver);
    } catch (err) {
      setErrorForm(err.message);
      setEnviando(false);
    }
  };

  return (
    <>
      <Breadcrumb to={volver}>Artículos</Breadcrumb>
      <div className="topbar"><h1>{editando ? 'Editar artículo' : 'Nuevo artículo'}</h1></div>

      {errorForm && <div className="alert alert-error">{errorForm}</div>}
      {tienda && (
        <div className="alert alert-info">
          Este artículo viene de {tienda.nombre}: lo que guardes acá se cambia también en tu tienda.
          {editar?.nombre?.includes(' - ') && ' Si es una variante, el nombre y la descripción se cambian en todo el producto.'}
        </div>
      )}

      <div className="card form-card">
        <Form onSubmit={enviar}>
          <label>
            Nombre
            <input type="text" name="nombre" defaultValue={editar?.nombre || ''} required autoFocus />
          </label>
          <label>
            Código <span className="field-hint">(opcional, SKU interno)</span>
            <input type="text" name="codigo" defaultValue={editar?.codigo || ''} />
          </label>
          <label>
            Descripción <span className="field-hint">(opcional)</span>
            <input type="text" name="descripcion" defaultValue={editar?.descripcion || ''} />
          </label>
          <label>
            Precio {enOferta && <span className="field-hint">(está en oferta: es el precio de oferta; el de lista es ${tienda.precioComparacion})</span>}
            <input type="number" name="precio" step="0.01" min="0" defaultValue={editar?.precio ?? ''} required inputMode="decimal" />
          </label>
          <label className="check-row">
            <input type="checkbox" checked={usaStock} onChange={e => setUsaStock(e.target.checked)} />
            <span>Usa control de Stock <span className="field-hint">(si lo desmarcás, el bot lo ofrece siempre disponible sin mirar Stock)</span></span>
          </label>
          {tienda && usaStock && (
            <label>
              Stock
              <input type="number" name="stock" min="0" step="1" defaultValue={tienda.stock ?? 0} required inputMode="numeric" />
            </label>
          )}
          {!editando && usaStock && (
            <label>
              Stock inicial
              <input type="number" name="cantidadInicial" min="0" defaultValue="0" />
            </label>
          )}
          <button type="submit" className="btn btn-primary" disabled={enviando}>
            {enviando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Crear artículo'}
          </button>
        </Form>
      </div>

      {tienda?.fotos && (
        <FotosTienda fotos={tienda.fotos} nombreTienda={tienda.nombre} base={`/clientes/${clienteId}/articulos/${id}/fotos`} onCambio={reload} />
      )}
    </>
  );
}

// Fotos del producto en Tiendanube: se suben, borran y ordenan allá al toque
// (no esperan al "Guardar cambios" del formulario).
function FotosTienda({ fotos, nombreTienda, base, onCambio }) {
  const avisar = useAvisar();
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

  return (
    <div className="card form-card fotos-tienda">
      <div className="fotos-tienda-head">
        <div>
          <h2>Fotos</h2>
          <p className="field-hint">Son de todo el producto en {nombreTienda}: si tiene variantes, las comparten. La primera es la que muestra el bot.</p>
        </div>
        <button type="button" className="btn btn-outline" onClick={() => archivo.current?.click()} disabled={Boolean(ocupado)}>
          {ocupado === 'subir' ? <><span className="spinner spinner-sm" /> Subiendo…</> : <><Icon name="upload" /> Agregar foto</>}
        </button>
        <input ref={archivo} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={subir} />
      </div>
      {fotos.length === 0 ? (
        <p className="muted">Todavía no tiene fotos. Con foto se vende mejor.</p>
      ) : (
        <ul className="fotos-tienda-grilla">
          {fotos.map((f, i) => (
            <li key={f.id} className={i === 0 ? 'is-principal' : ''}>
              <img src={f.src} alt="" loading="lazy" />
              {i === 0 && <span className="fotos-tienda-badge">Principal</span>}
              <div className="fotos-tienda-acciones">
                {i > 0 && (
                  <button type="button" className="icon-btn" title="Hacer principal" disabled={Boolean(ocupado)}
                          onClick={() => hacer(`principal:${f.id}`, () => api(`${base}/${f.id}/principal`, { method: 'POST' }))}>
                    {ocupado === `principal:${f.id}` ? <span className="spinner spinner-sm" /> : <Icon name="image" />}
                  </button>
                )}
                <button type="button" className="icon-btn danger" title="Borrar foto" disabled={Boolean(ocupado)}
                        onClick={() => hacer(`borrar:${f.id}`, () => api(`${base}/${f.id}`, { method: 'DELETE' }))}>
                  {ocupado === `borrar:${f.id}` ? <span className="spinner spinner-sm" /> : <Icon name="trash" />}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
