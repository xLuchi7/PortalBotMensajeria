import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useClienteId } from '../lib/auth.jsx';
import Icon from '../components/Icon.jsx';
import Form from '../components/Form.jsx';
import { CargaFlotante, CeldaFecha, Empty, ErrorCarga, PageHead, PageHelp, Pagination, Stat, Stats, TablaCargando, paginaDe, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { api, useApi } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';
import { plural } from '../lib/format.js';

// Ventas de Tiendanube y Mercado Libre (copia que se actualiza sola con los avisos
// de cada plataforma y cada 30 min) y las preguntas de Mercado Libre para
// responder desde acá. Ver docs/FUNCIONES.md › Tiendanube y Mercado Libre.

const POR_PAGINA = 25;
const PLATAFORMA = { tiendanube: 'Tiendanube', mercadolibre: 'Mercado Libre' };
const ESTADO = {
  pagado: 'success', cerrado: 'success', confirmado: 'info', abierto: 'info', pendiente: 'warning', 'pago parcial': 'warning',
  cancelado: 'danger', cancelando: 'danger', 'devuelto parcial': 'neutral',
};
const PAGO = { paid: ['Pagado', 'success'], pending: ['Pendiente', 'warning'], authorized: ['Autorizado', 'info'], partially_paid: ['Pago parcial', 'warning'], refunded: ['Reembolsado', 'neutral'], voided: ['Anulado', 'danger'], abandoned: ['Abandonado', 'neutral'] };

// Las fechas se guardan en hora Argentina: se muestran tal cual.
function partes(iso) {
  if (!iso) return { dia: '-', hora: '' };
  const d = new Date(iso);
  const o = { timeZone: 'UTC' };
  return {
    dia: d.toLocaleDateString('es-AR', { ...o, day: '2-digit', month: '2-digit', year: 'numeric' }),
    hora: d.toLocaleTimeString('es-AR', { ...o, hour: '2-digit', minute: '2-digit' }),
  };
}

function monto(valor, moneda) {
  if (valor == null) return '-';
  const n = Number(valor).toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return moneda && moneda !== 'ARS' ? `${moneda} ${n}` : `$${n}`;
}

export default function Tiendas() {
  useTitulo('Tiendanube y Mercado Libre');
  const clienteId = useClienteId();
  const [params, setParams] = useSearchParams();
  const ver = params.get('ver') === 'preguntas' ? 'preguntas' : 'ventas';
  const { data: tiendas } = useApi(`/clientes/${clienteId}/tiendas`);
  const conectadas = (tiendas?.plataformas || []).filter(p => p.conexion && p.conexion.estado !== 'desinstalada');
  const conML = conectadas.some(p => p.plataforma === 'mercadolibre');

  const cambiar = (cambios) => {
    const nuevos = new URLSearchParams(params);
    for (const [k, v] of Object.entries(cambios)) { if (v) nuevos.set(k, v); else nuevos.delete(k); }
    nuevos.delete('page');
    setParams(nuevos);
  };

  return (
    <>
      <PageHead icono="trendingUp" titulo="Tiendanube y Mercado Libre" sub="Las ventas de tus otras tiendas en un solo lugar, y las preguntas de Mercado Libre para responder sin salir del portal." />
      <PageHelp titulo="¿Cómo se actualiza?">
        <p>Cada venta nueva o cambio de estado llega solo, al momento. Igual, cada 30 minutos revisamos por si se perdió algún aviso. Los productos se suman a <Link to="/articulos">Artículos</Link> (si lo dejaste prendido en Integraciones) y el bot los ofrece por WhatsApp.</p>
        <p>Las preguntas de Mercado Libre se responden acá y se publican en tu publicación. Mercado Libre no deja poner teléfonos, mails ni links en las respuestas.</p>
      </PageHelp>

      {tiendas && !conectadas.length && (
        <div className="alert alert-info">Conectá Tiendanube o Mercado Libre en <Link to="/integraciones">Integraciones</Link> para ver tus ventas acá.</div>
      )}

      <div className="tabs-mini tiendas-tabs" role="tablist" aria-label="Qué ver">
        <button type="button" role="tab" aria-selected={ver === 'ventas'} className={ver === 'ventas' ? 'active' : ''} onClick={() => cambiar({ ver: '' })}>Ventas</button>
        {(conML || ver === 'preguntas') && (
          <button type="button" role="tab" aria-selected={ver === 'preguntas'} className={ver === 'preguntas' ? 'active' : ''} onClick={() => cambiar({ ver: 'preguntas' })}>Preguntas de Mercado Libre</button>
        )}
      </div>

      {ver === 'preguntas'
        ? <Preguntas clienteId={clienteId} params={params} cambiar={cambiar} />
        : <Ventas clienteId={clienteId} params={params} cambiar={cambiar} conectadas={conectadas} />}
    </>
  );
}

function Ventas({ clienteId, params, cambiar, conectadas }) {
  const plataforma = PLATAFORMA[params.get('plataforma')] ? params.get('plataforma') : '';
  const pagina = paginaDe(params);
  const qs = new URLSearchParams({ pagina: String(pagina), ...(plataforma ? { plataforma } : {}) });
  const { data, error, loading, cambiando, reload } = useApi(`/clientes/${clienteId}/tiendas/pedidos?${qs}`);
  useEnVivo(['tienda'], reload);
  const [abierto, setAbierto] = useState(null);

  const resumen = data?.resumen || [];
  const pedidos30 = resumen.reduce((a, r) => a + r.pedidos, 0);
  const porMoneda = Object.entries(resumen.reduce((a, r) => ({ ...a, [r.moneda || 'ARS']: (a[r.moneda || 'ARS'] || 0) + r.monto }), {}));
  const totalPaginas = Math.max(1, Math.ceil((data?.total || 0) / POR_PAGINA));

  return (
    <>
      <Stats>
        <Stat icono="shoppingBag" valor={data ? pedidos30 : null} texto={`${plural(pedidos30, 'venta')} en los últimos 30 días`} cargando={!data} />
        <Stat icono="wallet" tono="success" valor={data ? (porMoneda.length ? porMoneda.map(([m, v]) => monto(v, m)).join(' + ') : '$0') : null} texto="vendido en 30 días (sin cancelados)" cargando={!data} />
      </Stats>

      <div className={`card ${loading && data && !cambiando ? 'is-loading' : ''}`}>
        <CargaFlotante enTarjeta visible={cambiando} titulo="Buscando tus ventas" />
        {conectadas.length > 1 && (
          <div className="tabla-toolbar">
            <div className="tabs-mini" role="tablist" aria-label="Filtrar por tienda">
              {[['', 'Todas'], ...conectadas.map(p => [p.plataforma, p.nombre])].map(([v, t]) => (
                <button key={v} type="button" role="tab" aria-selected={plataforma === v} className={plataforma === v ? 'active' : ''} onClick={() => cambiar({ plataforma: v })}>{t}</button>
              ))}
            </div>
          </div>
        )}
        {error && !data ? <ErrorCarga error={error} onReintentar={reload} />
          : !data ? <TablaCargando columnas={6} />
          : !data.pedidos.length ? (
            <Empty icono="shoppingBag" titulo="Todavía no hay ventas">Cuando entre una venta en tu tienda la vas a ver acá.</Empty>
          ) : (
            <>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Venta</th><th className="col-fecha">Fecha</th><th>Comprador</th><th>Productos</th><th className="col-num">Total</th><th className="col-center">Estado</th></tr>
                  </thead>
                  <tbody>
                    {data.pedidos.map(p => {
                      const pago = PAGO[p.estadoPago];
                      return (
                        <tr key={p.id}>
                          <td><strong>{p.numero}</strong><small className="field-hint tienda-plataforma">{PLATAFORMA[p.plataforma]}</small></td>
                          <td className="col-fecha"><CeldaFecha {...partes(p.fecha)} /></td>
                          <td>{p.comprador || '-'}{p.telefono && <small className="field-hint tienda-plataforma">{p.telefono}</small>}</td>
                          <td>
                            {p.items.length === 0 ? '-' : (
                              <button type="button" className="link-btn" onClick={() => setAbierto(abierto === p.id ? null : p.id)}>
                                {p.items.length === 1 ? `${p.items[0].cantidad} × ${p.items[0].nombre}` : `${p.items.reduce((a, i) => a + i.cantidad, 0)} unidades`}
                              </button>
                            )}
                            {abierto === p.id && p.items.length > 0 && (
                              <ul className="tienda-items">{p.items.map((i, n) => <li key={n}>{i.cantidad} × {i.nombre} <span className="field-hint">{monto(i.precio, p.moneda)}</span></li>)}</ul>
                            )}
                          </td>
                          <td className="col-num"><strong>{monto(p.total, p.moneda)}</strong></td>
                          <td className="col-center">
                            <span className={`badge badge-${ESTADO[p.estado] || 'neutral'}`}>{p.estado || '-'}</span>
                            {p.plataforma === 'tiendanube' && pago && p.estado !== 'cancelado' && <span className={`badge badge-sm badge-${pago[1]}`} style={{ marginLeft: '0.3rem' }}>{pago[0]}</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination page={pagina} totalPages={totalPaginas} />
            </>
          )}
      </div>
    </>
  );
}

function Preguntas({ clienteId, params, cambiar }) {
  const todas = params.get('todas') === '1';
  const pagina = paginaDe(params);
  const qs = new URLSearchParams({ pagina: String(pagina), ...(todas ? { todas: '1' } : {}) });
  const { data, error, loading, cambiando, reload } = useApi(`/clientes/${clienteId}/mercadolibre/preguntas?${qs}`);
  useEnVivo(['pregunta'], reload);
  const totalPaginas = Math.max(1, Math.ceil((data?.total || 0) / POR_PAGINA));

  return (
    <>
      <Stats>
        <Stat icono="message" tono={data?.pendientes ? 'warning' : 'success'} valor={data?.pendientes} texto={plural(data?.pendientes, 'pregunta sin responder', 'preguntas sin responder')} alerta={data?.pendientes > 0 ? 'warning' : null} cargando={!data} />
      </Stats>
      <div className={`card ${loading && data && !cambiando ? 'is-loading' : ''}`}>
        <CargaFlotante enTarjeta visible={cambiando} titulo="Buscando las preguntas" />
        <div className="tabla-toolbar">
          <div className="tabs-mini" role="tablist" aria-label="Filtrar preguntas">
            <button type="button" role="tab" aria-selected={!todas} className={!todas ? 'active' : ''} onClick={() => cambiar({ todas: '' })}>Sin responder</button>
            <button type="button" role="tab" aria-selected={todas} className={todas ? 'active' : ''} onClick={() => cambiar({ todas: '1' })}>Todas</button>
          </div>
        </div>
        {error && !data ? <ErrorCarga error={error} onReintentar={reload} />
          : !data ? <TablaCargando columnas={3} />
          : !data.preguntas.length ? (
            <Empty icono="checkCircle" titulo={todas ? 'Todavía no hay preguntas' : '¡Todo respondido!'}>Las preguntas nuevas de tus publicaciones aparecen acá al momento.</Empty>
          ) : (
            <>
              <ul className="preguntas-lista">
                {data.preguntas.map(q => <Pregunta key={q.id} q={q} clienteId={clienteId} onRespondida={reload} />)}
              </ul>
              <Pagination page={pagina} totalPages={totalPaginas} />
            </>
          )}
      </div>
    </>
  );
}

function Pregunta({ q, clienteId, onRespondida }) {
  const avisar = useAvisar();
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const f = partes(q.fecha);
  const pendiente = q.estado === 'UNANSWERED';

  const responder = async () => {
    setEnviando(true);
    try {
      avisar(await api(`/clientes/${clienteId}/mercadolibre/preguntas/${q.id}/responder`, { method: 'POST', body: { texto } }));
      setTexto('');
      onRespondida();
    } catch (err) { avisar(err); }
    setEnviando(false);
  };

  return (
    <li className={`pregunta ${pendiente ? 'pregunta-pendiente' : ''}`}>
      <div className="pregunta-item">
        {q.itemUrl ? <a href={q.itemUrl} target="_blank" rel="noopener noreferrer">{q.itemTitulo || q.itemId} <Icon name="externalLink" /></a> : (q.itemTitulo || q.itemId)}
        <span className="field-hint">{f.dia} {f.hora}</span>
      </div>
      <p className="pregunta-texto">{q.texto}</p>
      {q.respuesta ? (
        <p className="pregunta-respuesta"><Icon name="send" /> {q.respuesta}{q.respondidaPor && <small className="field-hint"> · {q.respondidaPor}</small>}</p>
      ) : pendiente ? (
        <Form onSubmit={responder} className="pregunta-form">
          <textarea value={texto} onChange={e => setTexto(e.target.value)} rows={2} maxLength={2000} required aria-label="Respuesta"
                    placeholder="¡Hola! Sí, tenemos stock…" />
          <button type="submit" className="btn btn-primary" disabled={enviando || !texto.trim()}>
            {enviando ? <><span className="spinner spinner-sm" /> Publicando…</> : <><Icon name="send" /> Responder</>}
          </button>
        </Form>
      ) : (
        <p className="field-hint">Esta pregunta ya no se puede responder ({q.estado}).</p>
      )}
    </li>
  );
}
