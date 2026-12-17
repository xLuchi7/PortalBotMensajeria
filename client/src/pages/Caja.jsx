import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { PageHead, useTitulo, ErrorCarga, CargaRyu, CargaFlotante, Empty } from '../components/ui.jsx';
import { usePeriodo, Periodo, fechaLarga, fechaCorta } from '../components/Periodo.jsx';
import { useApi, api } from '../lib/api.js';
import { useClienteId, usePermiso } from '../lib/auth.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { useEnVivo } from '../lib/eventos.jsx';
import { query } from '../lib/format.js';
import { plataEn, MONEDAS, SelectorMoneda, MovimientoModal, FlujoGrafico, Reparto, ORIGENES, nombreMedio, Segmento, cuandoVence, nombrePeriodo } from '../components/Caja.jsx';

// Flujo de Caja (/caja, docs/FUNCIONES.md › Caja): todo lo que entró y salió en
// el período. Las ventas de las tiendas, Meta Ads y las comisiones de Mercado
// Pago entran solas; los gastos, ingresos, compras y gastos mensuales se cargan acá
// y en las otras dos pantallas de la sección.

const FILTROS = [
  { valor: '', texto: 'Todo' },
  { valor: 'ingreso', texto: 'Entradas', icono: 'ingreso' },
  { valor: 'egreso', texto: 'Salidas', icono: 'egreso' },
];
const POR_PAGINA = 30;

function Variacion({ actual, previo, alReves = false }) {
  if (!previo) return <small className="caja-var is-neutro">Sin datos del período anterior</small>;
  const v = (actual - previo) / Math.abs(previo);
  const sube = v >= 0;
  const bien = alReves ? !sube : sube;
  return (
    <small className={`caja-var ${Math.abs(v) < 0.005 ? 'is-neutro' : bien ? 'is-bien' : 'is-mal'}`}>
      <Icon name="arrowUp" className={sube ? '' : 'is-abajo'} />
      {Math.abs(v * 100).toLocaleString('es-AR', { maximumFractionDigits: Math.abs(v) < 0.1 ? 1 : 0 })}% vs. el período anterior
    </small>
  );
}

export default function Caja() {
  useTitulo('Flujo de Caja');
  const clienteId = useClienteId();
  const { editar } = usePermiso('caja');
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const periodo = usePeriodo('mes');
  const [params, setParams] = useSearchParams();
  // Todo se ve en dólares salvo que elijan otra moneda arriba (queda en la URL).
  const moneda = MONEDAS.some(x => x.valor === params.get('moneda')) ? params.get('moneda') : 'USD';
  const { data, error, cambiando, reload } = useApi(`/clientes/${clienteId}/caja${query({ desde: periodo.desde, hasta: periodo.hasta, moneda })}`);
  const { data: categorias, reload: recargarCategorias } = useApi(`/clientes/${clienteId}/caja/categorias`);
  useEnVivo(['caja', 'pedido', 'tienda'], reload);

  const [modal, setModal] = useState(null);
  const [filtro, setFiltro] = useState('');
  const [categoria, setCategoria] = useState('');
  const [buscar, setBuscar] = useState('');
  const [cuantos, setCuantos] = useState(POR_PAGINA);

  const elegirMoneda = (m) => {
    const p = new URLSearchParams(params);
    if (m === 'USD') p.delete('moneda'); else p.set('moneda', m);
    setParams(p, { replace: true });
  };

  const movimientos = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return (data?.movimientos || []).filter(m => (!filtro || m.tipo === filtro)
      && (!categoria || m.categoria === categoria)
      && (!q || `${m.descripcion || ''} ${m.categoria} ${m.proveedor || ''} ${m.notas || ''}`.toLowerCase().includes(q)));
  }, [data, filtro, categoria, buscar]);

  const borrar = async (m) => {
    const ok = await confirmar({
      titulo: '¿Borrar este movimiento?',
      mensaje: m.origen === 'compra' ? 'Es un pago de una compra: la compra vuelve a quedar con esa deuda.'
        : m.origen === 'mensual' ? `Es el pago de ${m.descripcion}: ese mes vuelve a quedar pendiente.` : 'Se saca de tu caja.',
      boton: 'Borrar',
    });
    if (!ok) return;
    try { avisar(await api(`/clientes/${clienteId}/caja/movimientos/${m.movId}`, { method: 'DELETE' })); reload(); } catch (err) { avisar(err); }
  };

  const cabecera = (
    <PageHead icono="caja" titulo="Flujo de Caja" sub="Lo que entra y lo que sale de tu negocio, todo junto."
              ayuda={{ titulo: 'Cómo se arma', contenido: <Ayuda /> }}>
      {editar && (
        <>
          <button type="button" className="btn btn-outline" onClick={() => setModal({ tipo: 'ingreso' })}><Icon name="ingreso" /> Ingreso</button>
          <button type="button" className="btn btn-primary" onClick={() => setModal({ tipo: 'egreso' })}><Icon name="plus" /> Cargar gasto</button>
        </>
      )}
    </PageHead>
  );

  if (error && !data) return <>{cabecera}<ErrorCarga error={error} onReintentar={reload} /></>;
  if (!data) return <>{cabecera}<CargaRyu texto="Sumando lo que entró y lo que salió" /></>;

  const m = data.moneda;
  const { actual, previo } = data.totales;
  const pend = data.pendientes;
  const sinNada = !actual.movimientos && !previo.movimientos && !pend.mensuales.length && !pend.compras.length;
  const margen = actual.ingresos ? actual.neto / actual.ingresos : null;
  const final = data.serie.length ? data.serie[data.serie.length - 1].saldo : 0;

  return (
    <div className="caja">
      {cabecera}
      <div className="caja-filtros">
        <SelectorMoneda valor={moneda} onCambiar={elegirMoneda} />
        <Periodo desde={periodo.desde} hasta={periodo.hasta} preset={periodo.preset} onPreset={periodo.elegirPreset} onFechas={periodo.elegirFechas} />
      </div>
      {data.sinCotizacion?.length > 0 && (
        <div className="alert alert-warning"><Icon name="alert" /> Sin cotización para {data.sinCotizacion.join(', ')}: esos movimientos no se suman en {MONEDAS.find(x => x.valor === m)?.detalle.toLowerCase()}.</div>
      )}

      <div className="caja-cuerpo">
        <CargaFlotante visible={cambiando} titulo={data.moneda !== moneda ? `Pasando todo a ${moneda}` : 'Sumando el período'} />

        {/* Los tres números: entró, salió y lo que quedó. */}
        <section className="caja-kpis">
          <div className="caja-kpi is-ingreso">
            <span className="caja-kpi-icono"><Icon name="ingreso" /></span>
            <span className="caja-kpi-rotulo">Entró</span>
            <strong>{plataEn(actual.ingresos, m)}</strong>
            <Variacion actual={actual.ingresos} previo={previo.ingresos} />
          </div>
          <div className="caja-kpi is-egreso">
            <span className="caja-kpi-icono"><Icon name="egreso" /></span>
            <span className="caja-kpi-rotulo">Salió</span>
            <strong>{plataEn(actual.egresos, m)}</strong>
            <Variacion actual={actual.egresos} previo={previo.egresos} alReves />
          </div>
          <div className={`caja-kpi is-neto ${actual.neto < 0 ? 'is-negativo' : ''}`}>
            <span className="caja-kpi-icono"><Icon name="caja" /></span>
            <span className="caja-kpi-rotulo">{actual.neto < 0 ? 'Te faltó' : 'Te quedó'}</span>
            <strong>{plataEn(actual.neto, m, { signo: true })}</strong>
            <small className="caja-var is-neutro">
              {margen != null ? `${Math.round(margen * 100)}% de lo que entró` : 'Sin entradas en el período'}
            </small>
          </div>
        </section>

        {sinNada ? <Bienvenida editar={editar} onGasto={() => setModal({ tipo: 'egreso' })} /> : (
          <>
            <div className="caja-grilla">
              <section className="card caja-tarjeta caja-flujo">
                <header className="caja-tarjeta-cabeza">
                  <h2><Icon name="activity" /> Cómo se movió la plata</h2>
                  <span className={`caja-saldo-final ${final < 0 ? 'is-negativo' : ''}`}>Cerró en <b>{plataEn(final, m)}</b></span>
                </header>
                {actual.movimientos ? <FlujoGrafico serie={data.serie} moneda={m} /> : <p className="caja-vacio-chico">No hubo movimientos en estas fechas.</p>}
              </section>

              <Pendientes pend={pend} moneda={m} />
            </div>

            <div className="caja-grilla is-pareja">
              <section className="card caja-tarjeta">
                <header className="caja-tarjeta-cabeza">
                  <h2><Icon name="egreso" /> A dónde se fue la plata</h2>
                  <span className="caja-tarjeta-total">{plataEn(actual.egresos, m)}</span>
                </header>
                <Reparto filas={data.egresosPorCategoria} total={actual.egresos} moneda={m} tono="egreso" elegida={categoria}
                         onElegir={(c) => { setCategoria(c); setFiltro(''); }} vacio="Todavía no hay gastos en estas fechas." />
              </section>
              <section className="card caja-tarjeta">
                <header className="caja-tarjeta-cabeza">
                  <h2><Icon name="ingreso" /> De dónde entró</h2>
                  <span className="caja-tarjeta-total">{plataEn(actual.ingresos, m)}</span>
                </header>
                <Reparto filas={data.ingresosPorCategoria} total={actual.ingresos} moneda={m} tono="ingreso" elegida={categoria}
                         onElegir={(c) => { setCategoria(c); setFiltro(''); }}
                         vacio={data.conVentas ? 'Sin entradas en estas fechas.' : 'Conectá tu tienda en Integraciones y las ventas entran solas.'} />
                {data.ingresosPorOrigen && Object.keys(data.ingresosPorOrigen).some(k => ORIGENES[k]?.automatico) && (
                  <p className="caja-nota"><Icon name="sparkles" /> Las ventas de tus tiendas se suman solas, día por día.</p>
                )}
              </section>
            </div>

            <section className="card caja-tarjeta caja-movs">
              <header className="caja-tarjeta-cabeza">
                <h2><Icon name="list" /> Movimientos</h2>
                <div className="caja-movs-filtros">
                  <Segmento etiqueta="Mostrar" chico valor={filtro} onCambiar={(v) => { setFiltro(v); setCuantos(POR_PAGINA); }} opciones={FILTROS} />
                  <label className="caja-buscar">
                    <Icon name="search" />
                    <input type="search" placeholder="Buscar…" value={buscar} aria-label="Buscar movimientos" onChange={e => { setBuscar(e.target.value); setCuantos(POR_PAGINA); }} />
                  </label>
                </div>
              </header>
              {categoria && (
                <p className="caja-filtro-activo">
                  Solo <b>{categoria}</b>
                  <button type="button" className="caja-link" onClick={() => setCategoria('')}><Icon name="x" /> Ver todo</button>
                </p>
              )}
              {movimientos.length ? (
                <>
                  <ul className="caja-lista">
                    {movimientos.slice(0, cuantos).map(mov => (
                      <FilaMovimiento key={mov.id} mov={mov} moneda={m} editar={editar}
                                      onEditar={() => setModal(mov)} onBorrar={() => borrar(mov)} />
                    ))}
                  </ul>
                  {movimientos.length > cuantos && (
                    <button type="button" className="btn btn-outline caja-mas" onClick={() => setCuantos(c => c + POR_PAGINA)}>
                      Ver {Math.min(POR_PAGINA, movimientos.length - cuantos)} más <small>de {movimientos.length - cuantos}</small>
                    </button>
                  )}
                </>
              ) : (
                <Empty icono="search" titulo="Nada por acá">Ningún movimiento coincide con lo que elegiste.</Empty>
              )}
            </section>
          </>
        )}
      </div>

      {modal && (
        <MovimientoModal clienteId={clienteId} inicial={modal} categorias={categorias} onCategoriaCreada={recargarCategorias}
                         onCerrar={() => setModal(null)} onGuardado={reload} />
      )}
    </div>
  );
}

function FilaMovimiento({ mov, moneda, editar, onEditar, onBorrar }) {
  const o = ORIGENES[mov.origen] || ORIGENES.manual;
  const ingreso = mov.tipo === 'ingreso';
  const medio = nombreMedio(mov.medio);
  const otraMoneda = mov.moneda && mov.moneda !== moneda && mov.movId;
  return (
    <li className={`caja-mov ${ingreso ? 'is-ingreso' : 'is-egreso'} ${o.automatico ? 'is-auto' : ''}`}>
      <span className="caja-mov-icono" title={o.texto}><Icon name={o.automatico || mov.origen !== 'manual' ? o.icono : ingreso ? 'ingreso' : 'egreso'} /></span>
      <span className="caja-mov-texto">
        <strong>{mov.descripcion || mov.categoria}</strong>
        <small>
          <span className="caja-mov-cat">{mov.categoria}</span>
          {o.automatico && <span className="caja-mov-auto"><Icon name="sparkles" /> Automático</span>}
          {mov.origen === 'compra' && <Link to={`/caja/compras?ver=${mov.compraId}`}>Ver la compra</Link>}
          {mov.origen === 'mensual' && mov.periodo && <Link to={`/caja/mensuales?mes=${mov.periodo}`}>Mes de {nombrePeriodo(mov.periodo)}</Link>}
          {medio && <span>{medio}</span>}
        </small>
      </span>
      <span className="caja-mov-fecha" title={fechaLarga(mov.fecha)}>{fechaCorta(mov.fecha)}</span>
      <span className="caja-mov-monto">
        <b>{plataEn(ingreso ? mov.monto : -mov.monto, moneda, { signo: true })}</b>
        {otraMoneda && <small>{plataEn(mov.original, mov.moneda)}</small>}
        {mov.sinCotizacion && <small className="is-error">Sin cotización</small>}
      </span>
      <span className="caja-mov-acciones">
        {editar && mov.movId ? (
          <>
            <button type="button" className="icon-btn" onClick={onEditar} aria-label="Editar" title="Editar"><Icon name="edit" /></button>
            <button type="button" className="icon-btn" onClick={onBorrar} aria-label="Borrar" title="Borrar"><Icon name="trash" /></button>
          </>
        ) : null}
      </span>
    </li>
  );
}

// Lo que falta pagar: gastos mensuales del mes y deudas con proveedores.
function Pendientes({ pend, moneda }) {
  const total = pend.mensualesTotal + pend.comprasTotal;
  const vencidos = pend.mensuales.filter(g => g.vencido).length + pend.compras.filter(c => c.vencido).length;
  return (
    <section className={`card caja-tarjeta caja-pendientes ${vencidos ? 'hay-vencidos' : ''}`}>
      <header className="caja-tarjeta-cabeza">
        <h2><Icon name="clock" /> Lo que falta pagar</h2>
      </header>
      {total > 0 ? (
        <>
          <div className="caja-pend-total">
            <strong>{plataEn(total, moneda)}</strong>
            <span>{vencidos ? <b className="is-error"><Icon name="alert" /> {vencidos} {vencidos === 1 ? 'vencido' : 'vencidos'}</b> : 'Todo en fecha'}</span>
          </div>
          {pend.mensuales.length > 0 && (
            <div className="caja-pend-grupo">
              <Link to="/caja/mensuales" className="caja-pend-titulo">
                <Icon name="repeat" /> Gastos de {nombrePeriodo(pend.periodo).split(' ')[0]} <b>{plataEn(pend.mensualesTotal, moneda)}</b><Icon name="chevronRight" />
              </Link>
              <ul>
                {pend.mensuales.slice(0, 4).map(g => (
                  <li key={g.id} className={g.vencido ? 'is-vencido' : ''}>
                    <span>{g.nombre}<small>{g.diaVencimiento ? `${g.vencido ? 'Venció' : 'Vence'} el ${g.diaVencimiento}` : 'Sin día fijo'}</small></span>
                    <b>{plataEn(g.original, g.moneda)}</b>
                  </li>
                ))}
                {pend.mensuales.length > 4 && <li className="caja-pend-mas">y {pend.mensuales.length - 4} más</li>}
              </ul>
            </div>
          )}
          {pend.compras.length > 0 && (
            <div className="caja-pend-grupo">
              <Link to="/caja/compras?pendientes=1" className="caja-pend-titulo">
                <Icon name="shoppingBag" /> A proveedores <b>{plataEn(pend.comprasTotal, moneda)}</b><Icon name="chevronRight" />
              </Link>
              <ul>
                {pend.compras.slice(0, 4).map(c => (
                  <li key={c.id} className={c.vencido ? 'is-vencido' : ''}>
                    <span>{c.proveedor}<small>{c.vencimiento ? cuandoVence(c.vencimiento) : `compra del ${fechaCorta(c.fecha)}`}</small></span>
                    <b>{plataEn(c.original, c.moneda)}</b>
                  </li>
                ))}
                {pend.compras.length > 4 && <li className="caja-pend-mas">y {pend.compras.length - 4} más</li>}
              </ul>
            </div>
          )}
        </>
      ) : (
        <div className="caja-al-dia">
          <span><Icon name="checkCircle" /></span>
          <strong>Estás al día</strong>
          <small>No debés nada a proveedores y pagaste todos los gastos de este mes.</small>
        </div>
      )}
    </section>
  );
}

function Bienvenida({ editar, onGasto }) {
  return (
    <section className="card caja-bienvenida">
      <h2>Armá tu caja en tres pasos</h2>
      <p>Las ventas de tus tiendas, lo que invertís en Meta Ads y las comisiones de Mercado Pago ya se suman solos. Sumale lo demás:</p>
      <ol>
        <li>
          <span><Icon name="egreso" /></span>
          <div><strong>Cargá tus gastos</strong><small>Luz, envíos, packaging, lo que sea. Si se repite, marcalo como mensual.</small></div>
          {editar && <button type="button" className="btn btn-primary" onClick={onGasto}>Cargar un gasto</button>}
        </li>
        <li>
          <span><Icon name="shoppingBag" /></span>
          <div><strong>Registrá tus compras de mercadería</strong><small>Qué compraste, a quién, cuánto pagaste y cuánto le debés.</small></div>
          <Link className="btn btn-outline" to="/caja/compras">Ir a Compras</Link>
        </li>
        <li>
          <span><Icon name="repeat" /></span>
          <div><strong>Armá tus gastos mensuales</strong><small>Alquiler, sueldos, servicios: cada mes te avisa qué falta pagar.</small></div>
          <Link className="btn btn-outline" to="/caja/mensuales">Ir a Gastos Mensuales</Link>
        </li>
      </ol>
    </section>
  );
}

function Ayuda() {
  return (
    <>
      <p><b>Entró:</b> las ventas de tus tiendas conectadas (Shopify, Tiendanube y Mercado Libre, sin canceladas) más los ingresos que cargues a mano.</p>
      <p><b>Salió:</b> lo que cargás a mano, los pagos de compras de mercadería y de gastos mensuales, lo invertido en Meta Ads y las comisiones de Mercado Pago.</p>
      <p><b>Caja acumulada:</b> cómo fue quedando la plata a lo largo del período, sumando día por día lo que entró menos lo que salió.</p>
      <p>Todo se muestra en pesos o en dólares, con la cotización de cada día. Los movimientos automáticos (<Icon name="sparkles" />) no se editan: cambian solos con tus ventas y campañas.</p>
    </>
  );
}
