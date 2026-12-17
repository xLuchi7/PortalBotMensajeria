import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import Form from '../components/Form.jsx';
import { PageHead, useTitulo, ErrorCarga, CargaFlotante, Empty } from '../components/ui.jsx';
import { fechaLarga, hoyIso } from '../components/Periodo.jsx';
import { useApi, api } from '../lib/api.js';
import { useClienteId, usePermiso } from '../lib/auth.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { useEnVivo } from '../lib/eventos.jsx';
import { plataEn, plataCorta, simbolo, MONEDAS, CampoMedio, nombreMedio, nombrePeriodo, sumarMeses, Segmento, useCerrarAfuera } from '../components/Caja.jsx';

// Gastos Mensuales (/caja/mensuales, docs/FUNCIONES.md › Caja): los gastos fijos
// que se repiten todos los meses. Cada mes aparecen como pendientes hasta que se
// les carga el pago (de a uno o varios juntos); cada pago es un egreso en el
// Flujo de Caja. Se navega mes por mes.

const PERIODO_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const SUGERIDOS = ['Alquiler', 'Sueldos', 'Luz', 'Internet', 'Teléfono', 'Contador', 'Monotributo', 'Seguro', 'Software', 'Expensas'];
// Con qué categoría arranca cada sugerido (las de fábrica de CajaCategorias).
const CATEGORIA_SUGERIDA = { Luz: 'Servicios', Internet: 'Servicios', 'Teléfono': 'Servicios', Expensas: 'Servicios', Monotributo: 'Impuestos', Alquiler: 'Alquiler', Sueldos: 'Sueldos', Contador: 'Contador', Software: 'Software' };

export default function CajaMensuales() {
  useTitulo('Gastos Mensuales');
  const clienteId = useClienteId();
  const { editar } = usePermiso('caja');
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const [params, setParams] = useSearchParams();
  const actual = hoyIso().slice(0, 7);
  const mes = PERIODO_RE.test(params.get('mes') || '') ? params.get('mes') : actual;
  const { data, error, cambiando, reload } = useApi(`/clientes/${clienteId}/caja/mensuales?periodo=${mes}`);
  const { data: categorias } = useApi(`/clientes/${clienteId}/caja/categorias`);
  useEnVivo(['caja'], reload);

  const [form, setForm] = useState(null);
  const [elegidos, setElegidos] = useState(() => new Set());
  const [pagando, setPagando] = useState(null);
  const [soloPendientes, setSoloPendientes] = useState(false);
  const [verBajas, setVerBajas] = useState(false);

  const irA = (p) => {
    const n = new URLSearchParams(params);
    if (p === actual) n.delete('mes'); else n.set('mes', p);
    setParams(n, { replace: true });
    setElegidos(new Set());
  };

  const gastos = useMemo(() => (data?.gastos || []).filter(g => !soloPendientes || !g.pago), [data, soloPendientes]);
  const pendientes = (data?.gastos || []).filter(g => !g.pago);
  const elegidosLista = pendientes.filter(g => elegidos.has(g.id));
  const alternar = id => setElegidos((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const deshacerPago = async (g) => {
    if (!(await confirmar({ titulo: '¿Deshacer el pago?', mensaje: `${g.nombre} vuelve a quedar pendiente en ${nombrePeriodo(mes)} y el pago sale del Flujo de Caja.`, boton: 'Deshacer pago' }))) return;
    try { avisar(await api(`/clientes/${clienteId}/caja/movimientos/${g.pago.id}`, { method: 'DELETE' })); reload(); } catch (err) { avisar(err); }
  };
  const darDeBaja = async (g) => {
    const tienePagos = g.pago || g.ultimo;
    const ok = await confirmar({
      titulo: tienePagos ? `¿Dejar de pagar ${g.nombre}?` : `¿Borrar ${g.nombre}?`,
      mensaje: tienePagos ? `Desde ${nombrePeriodo(mes)} ya no aparece. Los pagos que hiciste quedan en tu caja.` : 'Todavía no tiene pagos: se borra.',
      boton: tienePagos ? 'Dar de baja' : 'Borrar',
    });
    if (!ok) return;
    try { avisar(await api(`/clientes/${clienteId}/caja/mensuales/${g.id}/baja`, { method: 'POST', body: { periodo: mes } })); reload(); } catch (err) { avisar(err); }
  };
  const reactivar = async (b) => {
    try { avisar(await api(`/clientes/${clienteId}/caja/mensuales/${b.id}/reactivar`, { method: 'POST' })); reload(); } catch (err) { avisar(err); }
  };

  const cabecera = (
    <PageHead icono="repeat" titulo="Gastos Mensuales" sub="Los gastos fijos de todos los meses: qué pagaste y qué te falta.">
      {editar && <button type="button" className="btn btn-primary" onClick={() => setForm({})}><Icon name="plus" /> Nuevo gasto mensual</button>}
    </PageHead>
  );
  if (error && !data) return <>{cabecera}<ErrorCarga error={error} onReintentar={reload} /></>;

  const totales = data?.totales || [];
  const principal = totales[0] || { moneda: categorias?.monedaLocal || 'USD', total: 0, pagado: 0, pendiente: 0 };
  const avance = principal.total ? principal.pagado / principal.total : 0;
  const vencidos = pendientes.filter(g => g.vencido);
  const esFuturo = mes > actual;

  return (
    <div className="caja">
      {cabecera}

      <div className="mens-cabecera">
        <label className="mens-switch">
          <input type="checkbox" checked={soloPendientes} onChange={e => setSoloPendientes(e.target.checked)} />
          <span aria-hidden="true" /> Solo pendientes
        </label>
        <div className="mens-mes" role="group" aria-label="Mes">
          <button type="button" className="icon-btn" onClick={() => irA(sumarMeses(mes, -1))} aria-label="Mes anterior"><Icon name="chevronLeft" /></button>
          <span>
            <strong>{nombrePeriodo(mes)}</strong>
            {mes !== actual && <button type="button" className="caja-link" onClick={() => irA(actual)}>Volver a este mes</button>}
          </span>
          <button type="button" className="icon-btn" onClick={() => irA(sumarMeses(mes, 1))} aria-label="Mes siguiente" disabled={mes >= sumarMeses(actual, 1)}><Icon name="chevronRight" /></button>
        </div>
        <span />
      </div>

      <div className="caja-cuerpo">
        <CargaFlotante visible={cambiando} titulo={`Buscando ${nombrePeriodo(mes)}`} />

        <section className="caja-kpis">
          <div className="caja-kpi">
            <span className="caja-kpi-icono"><Icon name="repeat" /></span>
            <span className="caja-kpi-rotulo">Gastos fijos del mes</span>
            <strong>{data ? totales.length ? totales.map(t => plataEn(t.total, t.moneda)).join(' + ') : plataEn(0, principal.moneda) : <span className="skeleton skeleton-num" />}</strong>
            <small className="caja-var is-neutro">{data ? `${data.gastos.length} ${data.gastos.length === 1 ? 'gasto' : 'gastos'}` : ' '}</small>
          </div>
          <div className="caja-kpi is-ingreso">
            <span className="caja-kpi-icono"><Icon name="checkCircle" /></span>
            <span className="caja-kpi-rotulo">Pagaste</span>
            <strong>{data ? plataEn(principal.pagado, principal.moneda) : <span className="skeleton skeleton-num" />}</strong>
            <span className="caja-kpi-barra" aria-hidden="true"><i style={{ width: `${avance * 100}%` }} /></span>
            <small className="caja-var is-neutro">{data ? `${Math.round(avance * 100)}% del mes · ${data.gastos.length - pendientes.length} de ${data.gastos.length}` : ' '}</small>
          </div>
          <div className={`caja-kpi ${vencidos.length ? 'is-error' : 'is-pendiente'}`}>
            <span className="caja-kpi-icono"><Icon name={vencidos.length ? 'alert' : 'clock'} /></span>
            <span className="caja-kpi-rotulo">Falta pagar</span>
            <strong>{data ? plataEn(principal.pendiente, principal.moneda) : <span className="skeleton skeleton-num" />}</strong>
            <small className="caja-var is-neutro">
              {!data ? ' ' : !pendientes.length ? 'Todo pago este mes' : vencidos.length ? `${vencidos.length} ${vencidos.length === 1 ? 'vencido' : 'vencidos'}` : `${pendientes.length} ${pendientes.length === 1 ? 'pendiente' : 'pendientes'}`}
            </small>
          </div>
        </section>

        {data && !data.gastos.length && !data.bajas.length ? (
          <section className="card caja-bienvenida">
            <h2>¿Qué pagás todos los meses?</h2>
            <p>Cargalos una vez y cada mes te mostramos qué falta pagar. Tocá uno para empezar:</p>
            <div className="caja-chips is-grande">
              {SUGERIDOS.map(s => editar && (
                <button key={s} type="button" className="caja-chip" onClick={() => setForm({ nombre: s, categoria: CATEGORIA_SUGERIDA[s] || 'Gastos mensuales' })}>
                  <Icon name="plus" />{s}
                </button>
              ))}
            </div>
          </section>
        ) : (
          <>
            {data && !gastos.length && (
              <Empty icono="checkCircle" titulo={esFuturo ? 'Nada cargado para este mes' : 'Todo pago'}>
                {soloPendientes ? `No te queda nada por pagar en ${nombrePeriodo(mes)}.` : 'No hay gastos mensuales en este mes.'}
              </Empty>
            )}
            <div className="mens-grilla">
              {(data ? gastos : []).map(g => (
                <TarjetaGasto key={g.id} g={g} mes={mes} editar={editar} elegido={elegidos.has(g.id)}
                              onElegir={() => alternar(g.id)} onPagar={() => setPagando([g])} onDeshacer={() => deshacerPago(g)}
                              onEditar={() => setForm(g)} onBaja={() => darDeBaja(g)} />
              ))}
              {!data && Array.from({ length: 6 }, (_, i) => <div key={i} className="mens-tarjeta is-esqueleto"><span className="skeleton" /><span className="skeleton" /><span className="skeleton" /></div>)}
            </div>
          </>
        )}

        {data && data.historial.some(h => h.montos.length) && <Historial data={data} mes={mes} onIr={irA} />}

        {data?.bajas.length > 0 && (
          <section className="card caja-tarjeta mens-bajas">
            <button type="button" className="caja-tarjeta-cabeza mens-bajas-cabeza" onClick={() => setVerBajas(v => !v)} aria-expanded={verBajas}>
              <h2><Icon name="pause" /> Dados de baja <small>{data.bajas.length}</small></h2>
              <Icon name="chevronDown" className={verBajas ? 'is-abierto' : ''} />
            </button>
            {verBajas && (
              <ul>
                {data.bajas.map(b => (
                  <li key={b.id}>
                    <span>{b.nombre}<small>{b.categoria} · sin pagar desde {nombrePeriodo(b.bajaPeriodo)}</small></span>
                    <b>{plataEn(b.monto, b.moneda)}</b>
                    {editar && <button type="button" className="btn btn-outline btn-sm" onClick={() => reactivar(b)}><Icon name="rotateCcw" /> Reactivar</button>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      {editar && elegidosLista.length > 0 && (
        <div className="mens-multi" role="region" aria-label="Pagar varios">
          <span><b>{elegidosLista.length}</b> {elegidosLista.length === 1 ? 'gasto elegido' : 'gastos elegidos'}</span>
          <strong>{[...new Set(elegidosLista.map(g => g.moneda))].map(mo => plataEn(elegidosLista.filter(g => g.moneda === mo).reduce((a, g) => a + g.monto, 0), mo)).join(' + ')}</strong>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setElegidos(new Set())}>Cancelar</button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setPagando(elegidosLista)}><Icon name="check" /> Pagar {elegidosLista.length === 1 ? 'este' : 'todos'}</button>
        </div>
      )}

      {form && <MensualModal clienteId={clienteId} gasto={form} mes={mes} categorias={categorias} onCerrar={() => setForm(null)} onGuardado={reload} />}
      {pagando && <PagarModal clienteId={clienteId} gastos={pagando} mes={mes} medios={categorias?.medios} onCerrar={() => setPagando(null)} onGuardado={() => { setElegidos(new Set()); reload(); }} />}
    </div>
  );
}

function TarjetaGasto({ g, mes, editar, elegido, onElegir, onPagar, onDeshacer, onEditar, onBaja }) {
  const [menu, setMenu] = useState(false);
  const ref = useCerrarAfuera(menu, () => setMenu(false));
  const pagado = Boolean(g.pago);
  const cambio = g.ultimo && Math.abs(g.ultimo.monto - g.monto) > 0.009 ? g.ultimo : null;
  return (
    <article className={`mens-tarjeta ${pagado ? 'is-pagado' : g.vencido ? 'is-vencido' : 'is-pendiente'} ${elegido ? 'is-elegido' : ''}`}>
      <header>
        {editar && !pagado && (
          <input type="checkbox" className="mens-check" checked={elegido} onChange={onElegir} aria-label={`Elegir ${g.nombre} para pagar`} />
        )}
        <span className="mens-nombre">
          <strong>{g.nombre}</strong>
          <small>{[g.categoria !== 'Gastos mensuales' && g.categoria, g.diaVencimiento && `vence el ${g.diaVencimiento}`].filter(Boolean).join(' · ') || 'Todos los meses'}</small>
        </span>
        {editar && (
          <div className="mens-menu" ref={ref}>
            <button type="button" className="icon-btn" onClick={() => setMenu(v => !v)} aria-label="Más opciones" aria-expanded={menu}><Icon name="list" /></button>
            {menu && (
              <div className="mens-menu-lista" role="menu">
                <button type="button" role="menuitem" onClick={() => { setMenu(false); onEditar(); }}><Icon name="edit" /> Editar</button>
                {pagado && <button type="button" role="menuitem" onClick={() => { setMenu(false); onDeshacer(); }}><Icon name="rotateCcw" /> Deshacer el pago</button>}
                <button type="button" role="menuitem" className="is-peligro" onClick={() => { setMenu(false); onBaja(); }}><Icon name="trash" /> Dar de baja</button>
              </div>
            )}
          </div>
        )}
      </header>
      <div className="mens-estado">
        <span className="mens-estado-icono"><Icon name={pagado ? 'check' : g.vencido ? 'alert' : 'clock'} /></span>
        <span className="mens-estado-info">
          <span className="mens-estado-rotulo">{pagado ? 'Pagado' : g.vencido ? 'Vencido' : 'Pendiente'}</span>
          <b>{plataEn(pagado ? g.pago.monto : g.monto, g.moneda)}</b>
          <small>
            {pagado
              ? `${fechaLarga(g.pago.fecha)}${g.pago.medio ? ` · ${nombreMedio(g.pago.medio)}` : ''}`
              : g.ultimo ? `${nombrePeriodo(g.ultimo.periodo).split(' ')[0]}: ${plataEn(g.ultimo.monto, g.moneda)}` : 'Monto estimado'}
          </small>
        </span>
      </div>
      {!pagado && cambio && <p className="mens-aviso"><Icon name="info" /> El mes pasado pagaste {plataEn(cambio.monto, g.moneda)}</p>}
      {editar && !pagado && (
        <button type="button" className="btn btn-outline mens-pagar" onClick={onPagar}><Icon name="wallet" /> Pagar {nombrePeriodo(mes).split(' ')[0]}</button>
      )}
    </article>
  );
}

// Lo pagado en gastos mensuales, mes por mes (los últimos 12).
function Historial({ data, mes, onIr }) {
  const moneda = data.totales[0]?.moneda || data.historial.flatMap(h => h.montos)[0]?.moneda || 'USD';
  const valores = data.historial.map(h => ({ periodo: h.periodo, valor: h.montos.filter(x => x.moneda === moneda).reduce((a, x) => a + x.pagado, 0) }));
  const max = Math.max(1, ...valores.map(v => v.valor));
  const conPagos = valores.filter(v => v.valor > 0);
  const promedio = conPagos.length ? conPagos.reduce((a, v) => a + v.valor, 0) / conPagos.length : 0;
  return (
    <section className="card caja-tarjeta mens-historial">
      <header className="caja-tarjeta-cabeza">
        <h2><Icon name="barChart" /> Lo que pagaste mes a mes</h2>
        <span className="caja-tarjeta-total">Promedio <b>{plataEn(promedio, moneda)}</b></span>
      </header>
      <div className="mens-barras">
        {valores.map(v => (
          <button type="button" key={v.periodo} className={`${v.periodo === mes ? 'is-activo' : ''}`} onClick={() => onIr(v.periodo)}
                  title={`${nombrePeriodo(v.periodo)}: ${plataEn(v.valor, moneda)}`}>
            <span className="mens-barra-valor">{v.valor ? plataCorta(v.valor, moneda) : ''}</span>
            <span className="mens-barra"><i style={{ height: `${(v.valor / max) * 100}%` }} /></span>
            <small>{nombrePeriodo(v.periodo, { corto: true })}</small>
          </button>
        ))}
      </div>
    </section>
  );
}

// Alta/edición simple: nombre, monto y OBS. La categoría la pone el servidor ("Gastos
// mensuales", o la del sugerido) y arranca en el mes que se está viendo si es el actual o
// uno futuro; si se está viendo uno pasado, en el actual.
function MensualModal({ clienteId, gasto, mes, categorias, onCerrar, onGuardado }) {
  const avisar = useAvisar();
  const editando = Boolean(gasto?.id);
  const actual = hoyIso().slice(0, 7);
  const desde = editando ? gasto.desdePeriodo : (mes > actual ? mes : actual);
  const [f, setF] = useState(() => ({
    nombre: gasto?.nombre || '',
    monto: gasto?.monto ?? '',
    moneda: gasto?.moneda || categorias?.monedaLocal || 'USD',
    notas: gasto?.notas || '',
  }));
  const [enviando, setEnviando] = useState(false);
  const cambiar = c => setF(x => ({ ...x, ...c }));
  const enviar = async () => {
    setEnviando(true);
    try {
      const sugerida = (categorias?.egreso || []).find(c => c.nombre === gasto?.categoria)?.id;
      const body = { ...f, categoriaId: gasto?.categoriaId || sugerida || null, diaVencimiento: gasto?.diaVencimiento ?? null, desdePeriodo: desde };
      const r = editando
        ? await api(`/clientes/${clienteId}/caja/mensuales/${gasto.id}`, { method: 'PUT', body })
        : await api(`/clientes/${clienteId}/caja/mensuales`, { method: 'POST', body });
      avisar(r);
      onGuardado();
      onCerrar();
    } catch (err) {
      avisar(err);
    } finally {
      setEnviando(false);
    }
  };
  return (
    <Modal open onClose={enviando ? undefined : onCerrar} className="caja-modal es-egreso">
      <Form onSubmit={enviar}>
        <header className="caja-modal-cabeza">
          <span className="caja-modal-icono" aria-hidden="true"><Icon name="repeat" /></span>
          <div>
            <h3>{editando ? `Editar ${gasto.nombre}` : 'Nuevo gasto mensual'}</h3>
            <p>{editando ? 'El monto es el de siempre: al pagarlo cargás el real.' : `Aparece todos los meses desde ${nombrePeriodo(desde)}. Al pagarlo cargás el monto real.`}</p>
          </div>
          <button type="button" className="icon-btn" onClick={onCerrar} aria-label="Cerrar" disabled={enviando}><Icon name="x" /></button>
        </header>
        <label>
          Nombre
          <input type="text" required maxLength={100} autoFocus value={f.nombre} onChange={e => cambiar({ nombre: e.target.value })} placeholder="Ej: Alquiler del depósito" />
        </label>
        <div className="caja-monto">
          <label className="caja-monto-campo">
            <span>Monto de cada mes</span>
            <span className="caja-monto-input">
              <b>{simbolo(f.moneda)}</b>
              <input type="number" min="0.01" step="0.01" inputMode="decimal" required aria-label="Monto de cada mes" value={f.monto} onChange={e => cambiar({ monto: e.target.value })} placeholder="0" />
            </span>
          </label>
          <Segmento etiqueta="Moneda" chico valor={f.moneda} onCambiar={moneda => cambiar({ moneda })} opciones={MONEDAS} />
        </div>
        <label>
          OBS <span className="field-hint">(opcional)</span>
          <textarea rows={2} maxLength={500} value={f.notas} onChange={e => cambiar({ notas: e.target.value })} placeholder="Ej: CBU del dueño, número de cliente…" />
        </label>
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onCerrar} disabled={enviando}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={enviando}>{enviando ? <span className="spinner-sm" /> : <Icon name="check" />} {editando ? 'Guardar' : 'Crear gasto mensual'}</button>
        </div>
      </Form>
    </Modal>
  );
}

// Paga uno o varios gastos del mes: monto real de cada uno, misma fecha y medio para todos.
function PagarModal({ clienteId, gastos, mes, medios, onCerrar, onGuardado }) {
  const avisar = useAvisar();
  const hoy = hoyIso();
  // Pagando un mes que no es el actual, la fecha por defecto es su día de vencimiento (o el 1).
  const fechaDef = hoy.slice(0, 7) === mes ? hoy : `${mes}-${String(Math.min(28, gastos[0]?.diaVencimiento || 1)).padStart(2, '0')}`;
  const [montos, setMontos] = useState(() => Object.fromEntries(gastos.map(g => [g.id, g.monto])));
  const [fecha, setFecha] = useState(fechaDef);
  const [medio, setMedio] = useState('transferencia');
  const [enviando, setEnviando] = useState(false);
  const monedas = [...new Set(gastos.map(g => g.moneda))];
  const enviar = async () => {
    setEnviando(true);
    try {
      const items = gastos.map(g => ({ id: g.id, monto: Number(montos[g.id]), fecha, medio }));
      avisar(await api(`/clientes/${clienteId}/caja/mensuales/pagar`, { method: 'POST', body: { periodo: mes, items } }));
      onGuardado();
      onCerrar();
    } catch (err) {
      avisar(err);
    } finally {
      setEnviando(false);
    }
  };
  return (
    <Modal open onClose={enviando ? undefined : onCerrar} className="caja-modal es-egreso">
      <Form onSubmit={enviar}>
        <header className="caja-modal-cabeza">
          <span className="caja-modal-icono" aria-hidden="true"><Icon name="wallet" /></span>
          <div>
            <h3>{gastos.length === 1 ? `Pagar ${gastos[0].nombre}` : `Pagar ${gastos.length} gastos`}</h3>
            <p>De {nombrePeriodo(mes)}. Revisá el monto: si cambió, poné el que pagaste.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onCerrar} aria-label="Cerrar" disabled={enviando}><Icon name="x" /></button>
        </header>
        <ul className="mens-pagar-lista">
          {gastos.map(g => (
            <li key={g.id}>
              <span>{g.nombre}<small>{g.categoria}</small></span>
              <span className="caja-monto-input is-chico">
                <b>{simbolo(g.moneda)}</b>
                <input type="number" min="0.01" step="0.01" inputMode="decimal" required aria-label={`Monto de ${g.nombre}`}
                       value={montos[g.id]} onChange={e => setMontos(m => ({ ...m, [g.id]: e.target.value }))} />
              </span>
            </li>
          ))}
        </ul>
        <div className="mens-pagar-total">
          <span>Total</span>
          <strong>{monedas.map(mo => plataEn(gastos.filter(g => g.moneda === mo).reduce((a, g) => a + (Number(montos[g.id]) || 0), 0), mo)).join(' + ')}</strong>
        </div>
        <div className="caja-form-grilla is-dos">
          <label className="caja-campo">
            <span className="caja-rotulo">Fecha del pago</span>
            <input type="date" required aria-label="Fecha del pago" value={fecha} onChange={e => setFecha(e.target.value)} />
          </label>
          <CampoMedio medios={medios} valor={medio} onCambiar={setMedio} rotulo="¿Cómo pagaste?" />
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onCerrar} disabled={enviando}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={enviando}>{enviando ? <span className="spinner-sm" /> : <Icon name="check" />} Confirmar pago</button>
        </div>
      </Form>
    </Modal>
  );
}
