import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import Form from './Form.jsx';
import Desplegable from './Desplegable.jsx';
import { api } from '../lib/api.js';
import { useAvisar } from './Toasts.jsx';
import { hoyIso, MESES, fechaCorta } from './Periodo.jsx';

// Piezas comunes de la sección Caja (docs/FUNCIONES.md › Caja): formato de la
// plata, monedas, medios de pago, de dónde sale cada movimiento, el formulario
// de un gasto o ingreso y el gráfico del flujo.

// Monedas en que se carga y se ve la caja (la vista arranca en dólares).
export const MONEDAS = [
  { valor: 'USD', texto: 'USD', detalle: 'Dólares' },
  { valor: 'ARS', texto: 'ARS', detalle: 'Pesos argentinos' },
  { valor: 'UYU', texto: 'UYU', detalle: 'Pesos uruguayos' },
];
const SIMBOLOS = { USD: 'US$', ARS: '$', UYU: '$U' };
export const simbolo = moneda => SIMBOLOS[moneda] || moneda || SIMBOLOS.USD;

// "US$ 1.234" / "$U 1.234.567" (2 decimales si es chico y tiene centavos).
export function plataEn(valor, moneda = 'USD', { signo = false } = {}) {
  const n = Number(valor || 0);
  const a = Math.abs(n);
  const d = a < 1000 && Math.round(a * 100) % 100 !== 0 ? 2 : 0;
  const s = a.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const sg = n < 0 ? '−' : signo && n > 0 ? '+' : '';
  return `${sg}${simbolo(moneda)} ${s}`;
}

// Para ejes y etiquetas chicas: 1,2 M · 350 k.
export function plataCorta(valor, moneda = 'USD') {
  const n = Number(valor || 0);
  const a = Math.abs(n);
  const pre = simbolo(moneda);
  const sg = n < 0 ? '−' : '';
  if (a >= 1e6) return `${sg}${pre}${(a / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M`;
  if (a >= 1e3) return `${sg}${pre}${(a / 1e3).toLocaleString('es-AR', { maximumFractionDigits: a >= 1e5 ? 0 : 1 })} k`;
  return `${sg}${pre}${Math.round(a)}`;
}

export const MEDIOS = [
  { valor: 'efectivo', texto: 'Efectivo', icono: 'caja' },
  { valor: 'transferencia', texto: 'Transferencia', icono: 'building' },
  { valor: 'tarjeta', texto: 'Tarjeta', icono: 'wallet' },
  { valor: 'mercadopago', texto: 'Mercado Pago', icono: 'zap' },
  { valor: 'cheque', texto: 'Cheque', icono: 'fileText' },
  { valor: 'otro', texto: 'Otro', icono: 'list' },
];
export const nombreMedio = v => MEDIOS.find(m => m.valor === v)?.texto || null;
export const iconoMedio = v => MEDIOS.find(m => m.valor === v)?.icono || 'wallet';

// De dónde sale cada movimiento. Los automáticos no se editan acá.
export const ORIGENES = {
  manual: { texto: 'Cargado a mano', icono: 'edit' },
  compra: { texto: 'Compra de mercadería', icono: 'shoppingBag' },
  mensual: { texto: 'Gasto mensual', icono: 'repeat' },
  shopify: { texto: 'Ventas de Shopify', icono: 'store', automatico: true },
  tiendanube: { texto: 'Ventas de Tiendanube', icono: 'store', automatico: true },
  mercadolibre: { texto: 'Ventas de Mercado Libre', icono: 'store', automatico: true },
  meta: { texto: 'Meta Ads', icono: 'target', automatico: true },
  mp: { texto: 'Comisiones de Mercado Pago', icono: 'zap', automatico: true },
};

export const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function nombrePeriodo(periodo, { corto = false } = {}) {
  const [a, m] = String(periodo || '').split('-').map(Number);
  if (!a || !m) return '';
  return corto ? `${MESES[m - 1]} ${String(a).slice(2)}` : `${MESES_LARGOS[m - 1]} ${a}`;
}
export function sumarMeses(periodo, n) {
  const [a, m] = periodo.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

// El selector grande de arriba del Flujo de Caja: en qué moneda se ve todo.
export function SelectorMoneda({ valor, onCambiar }) {
  return (
    <div className="caja-moneda" role="radiogroup" aria-label="Ver la caja en">
      {MONEDAS.map(m => (
        <button key={m.valor} type="button" role="radio" aria-checked={valor === m.valor}
                className={valor === m.valor ? 'is-activo' : ''} onClick={() => onCambiar(m.valor)}>
          <b><span>{simbolo(m.valor)}</span>{m.texto}</b><small>{m.detalle}</small>
        </button>
      ))}
    </div>
  );
}

// Botones de a uno (tipo, moneda, medio): un grupo de radios con estilo de pastillas.
export function Segmento({ opciones, valor, onCambiar, etiqueta, chico = false, className = '' }) {
  return (
    <div className={`caja-seg ${chico ? 'is-chico' : ''} ${className}`} role="radiogroup" aria-label={etiqueta}>
      {opciones.map(o => (
        <button key={o.valor} type="button" role="radio" aria-checked={valor === o.valor}
                className={`${valor === o.valor ? 'is-activo' : ''} ${o.tono ? `tono-${o.tono}` : ''}`}
                onClick={() => onCambiar(o.valor)}>
          {o.icono && <Icon name={o.icono} />}<span>{o.texto}</span>
        </button>
      ))}
    </div>
  );
}

// Categoría de la caja: desplegable con las de fábrica y las del Cliente, y un "+"
// para crear una nueva (queda guardada para este Cliente). `categorias` es lo que
// devuelve GET .../caja/categorias; `onCreada` avisa para volver a pedirlas.
export function CampoCategoria({ clienteId, tipo, categorias, valor, onCambiar, onCreada, editar = true }) {
  const avisar = useAvisar();
  const [creando, setCreando] = useState(false);
  const [nombre, setNombre] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [nuevas, setNuevas] = useState([]);
  const lista = [...(categorias?.[tipo] || [])];
  for (const n of nuevas) if (n.tipo === tipo && !lista.some(c => c.id === n.id)) lista.push({ ...n, propia: true });
  const opciones = lista.map(c => ({ valor: c.id, texto: c.nombre, detalle: c.propia ? 'Creada por vos' : undefined }));

  const crear = async () => {
    if (!nombre.trim()) return avisar({ ok: false, tipo: 'warning', mensaje: 'Escribí El Nombre De La Categoría' });
    setGuardando(true);
    try {
      const r = await api(`/clientes/${clienteId}/caja/categorias`, { method: 'POST', body: { tipo, nombre } });
      avisar(r);
      setNuevas(xs => [...xs, r.categoria]);
      onCambiar(r.categoria.id);
      setCreando(false);
      setNombre('');
      onCreada?.();
    } catch (err) {
      avisar(err);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="caja-campo">
      <span className="caja-rotulo">Categoría</span>
      {creando ? (
        <div className="caja-categoria-nueva">
          <input type="text" maxLength={60} autoFocus value={nombre} placeholder={tipo === 'ingreso' ? 'Ej: Alquiler de equipos' : 'Ej: Fletes'}
                 aria-label="Nombre de la nueva categoría" onChange={e => setNombre(e.target.value)}
                 onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); crear(); } if (e.key === 'Escape') { e.stopPropagation(); setCreando(false); } }} />
          <button type="button" className="btn btn-primary btn-sm" onClick={crear} disabled={guardando}>
            {guardando ? <span className="spinner-sm" /> : <Icon name="check" />} Crear
          </button>
          <button type="button" className="icon-btn" onClick={() => setCreando(false)} aria-label="Cancelar" title="Cancelar" disabled={guardando}><Icon name="x" /></button>
        </div>
      ) : (
        <div className="caja-categoria">
          <Desplegable campo etiqueta="Categoría" placeholder="Elegí una categoría…" valor={valor ?? ''} opciones={opciones}
                       onCambiar={v => onCambiar(Number(v) || null)} icono="list" />
          {editar && (
            <button type="button" className="caja-mas-categoria" onClick={() => setCreando(true)} title="Crear una categoría nueva" aria-label="Crear una categoría nueva">
              <Icon name="plus" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// Forma de pago: desplegable con las de la base (CajaMediosPago).
// `extras`: opciones de más al final (ej. "Queda a deber" en Compras).
export function CampoMedio({ medios, valor, onCambiar, rotulo = 'Forma de pago', opcional = false, extras = [] }) {
  const opciones = [...(medios?.length ? medios : MEDIOS.map(m => ({ codigo: m.valor, nombre: m.texto })))
    .map(m => ({ valor: m.codigo, texto: m.nombre, icono: iconoMedio(m.codigo) })), ...extras];
  return (
    <div className="caja-campo">
      <span className="caja-rotulo">{rotulo}{opcional && <span className="field-hint"> (opcional)</span>}</span>
      <Desplegable campo etiqueta={rotulo} placeholder="Elegí cómo se pagó…" valor={valor || ''} opciones={opciones}
                   onCambiar={v => onCambiar(v)} icono="wallet" />
    </div>
  );
}

// ── Gasto o ingreso (alta y edición) ────────────────────────────────────────

// `inicial`: { tipo } para uno nuevo, o el movimiento a editar (con movId).
// `categorias`: GET .../caja/categorias (categorías, formas de pago y moneda por defecto).
export function MovimientoModal({ clienteId, inicial, categorias, onCategoriaCreada, onCerrar, onGuardado }) {
  const avisar = useAvisar();
  const editando = Boolean(inicial?.movId);
  const [f, setF] = useState(() => ({
    tipo: inicial?.tipo || 'egreso',
    monto: inicial?.original ?? '',
    moneda: inicial?.moneda || categorias?.monedaLocal || 'USD',
    fecha: inicial?.fecha || hoyIso(),
    categoriaId: inicial?.categoriaId || null,
    medio: inicial?.medio || '',
    descripcion: inicial?.descripcion || '',
  }));
  const [enviando, setEnviando] = useState(false);
  const cambiar = cambios => setF(x => ({ ...x, ...cambios }));
  const ingreso = f.tipo === 'ingreso';
  const atadoA = inicial?.origen === 'compra' ? 'una compra' : inicial?.origen === 'mensual' ? 'un gasto mensual' : null;

  const enviar = async () => {
    if (!f.categoriaId) return avisar({ ok: false, tipo: 'warning', mensaje: 'Elegí Una Categoría' });
    setEnviando(true);
    try {
      // Las notas viejas (si las hay) se conservan: ya no se cargan desde acá.
      const body = { ...f, notas: inicial?.notas || null };
      const r = editando
        ? await api(`/clientes/${clienteId}/caja/movimientos/${inicial.movId}`, { method: 'PUT', body })
        : await api(`/clientes/${clienteId}/caja/movimientos`, { method: 'POST', body });
      avisar(r);
      onGuardado?.();
      onCerrar();
    } catch (err) {
      avisar(err);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal open wide onClose={enviando ? undefined : onCerrar} className={`caja-modal caja-modal-mov ${ingreso ? 'es-ingreso' : 'es-egreso'}`}>
      <Form onSubmit={enviar}>
        <header className="caja-modal-cabeza">
          <span className="caja-modal-icono" aria-hidden="true"><Icon name={ingreso ? 'ingreso' : 'egreso'} /></span>
          <div>
            <h3>{editando ? 'Editar movimiento' : ingreso ? 'Nuevo ingreso' : 'Nuevo gasto'}</h3>
            <p>{ingreso ? 'Plata que entró al negocio por fuera de tus tiendas.' : 'Plata que salió del negocio.'}</p>
          </div>
          <button type="button" className="icon-btn" onClick={onCerrar} aria-label="Cerrar" disabled={enviando}><Icon name="x" /></button>
        </header>

        {!editando && (
          <Segmento etiqueta="Tipo" valor={f.tipo} onCambiar={tipo => cambiar({ tipo, categoriaId: null })} className="caja-tipo"
                    opciones={[{ valor: 'egreso', texto: 'Gasto', icono: 'egreso', tono: 'egreso' }, { valor: 'ingreso', texto: 'Ingreso', icono: 'ingreso', tono: 'ingreso' }]} />
        )}
        {atadoA && <p className="caja-nota"><Icon name="info" /> Este pago es de {atadoA}: acá cambiás monto, fecha y forma de pago; el resto, desde su pantalla.</p>}

        <div className="caja-monto">
          <label className="caja-monto-campo">
            <span>Monto</span>
            <span className="caja-monto-input">
              <b>{simbolo(f.moneda)}</b>
              <input type="number" inputMode="decimal" min="0.01" step="0.01" required autoFocus aria-label="Monto"
                     value={f.monto} onChange={e => cambiar({ monto: e.target.value })} placeholder="0" />
            </span>
          </label>
          {/* El pago de una compra o de un gasto mensual va en la moneda de ese registro. */}
          {!atadoA && <Segmento etiqueta="Moneda" chico valor={f.moneda} onCambiar={moneda => cambiar({ moneda })} opciones={MONEDAS} />}
        </div>

        <div className="caja-form-grilla">
          <label className="caja-campo">
            <span className="caja-rotulo">Fecha</span>
            <input type="date" required aria-label="Fecha" value={f.fecha} onChange={e => cambiar({ fecha: e.target.value })} />
          </label>
          <CampoCategoria clienteId={clienteId} tipo={f.tipo} categorias={categorias} valor={f.categoriaId}
                          onCambiar={categoriaId => cambiar({ categoriaId })} onCreada={onCategoriaCreada} />
          <CampoMedio medios={categorias?.medios} valor={f.medio} onCambiar={medio => cambiar({ medio })}
                      rotulo={ingreso ? '¿Cómo entró?' : 'Forma de pago'} opcional />

          <label className="caja-campo caja-form-ancho">
            <span className="caja-rotulo">OBS <span className="field-hint">(opcional)</span></span>
            <textarea rows={2} maxLength={200} aria-label="OBS" value={f.descripcion} onChange={e => cambiar({ descripcion: e.target.value })}
                      placeholder={ingreso ? 'Ej: venta en el local a Juan' : 'Ej: factura de luz de noviembre'} />
          </label>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onCerrar} disabled={enviando}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={enviando}>
            {enviando ? <span className="spinner-sm" /> : <Icon name="check" />} {editando ? 'Guardar' : ingreso ? 'Cargar ingreso' : 'Cargar gasto'}
          </button>
        </div>
      </Form>
    </Modal>
  );
}

// ── Gráfico del flujo ───────────────────────────────────────────────────────

// Con muchos días se agrupa por semana (más de 62) o por mes (más de 190).
function agrupar(serie) {
  if (serie.length <= 62) return serie.map(d => ({ ...d, etiqueta: fechaCorta(d.dia), desde: d.dia, hasta: d.dia }));
  const porMes = serie.length > 190;
  const grupos = [];
  serie.forEach((d, i) => {
    const clave = porMes ? d.dia.slice(0, 7) : String(Math.floor(i / 7));
    let g = grupos[grupos.length - 1];
    if (!g || g.clave !== clave) { g = { clave, desde: d.dia, ingresos: 0, egresos: 0, n: 0 }; grupos.push(g); }
    g.ingresos += d.ingresos; g.egresos += d.egresos; g.n++; g.hasta = d.dia; g.saldo = d.saldo;
  });
  return grupos.map(g => ({
    ...g, dia: g.desde, neto: g.ingresos - g.egresos,
    etiqueta: porMes ? nombrePeriodo(g.clave, { corto: true }) : fechaCorta(g.desde),
  }));
}

const W = 1000;
const H_SALDO = 120;
const H_BARRAS = 150;
const GAP = 22;

export function FlujoGrafico({ serie, moneda }) {
  const puntos = useMemo(() => agrupar(serie || []), [serie]);
  const [foco, setFoco] = useState(null);
  const ref = useRef(null);
  const n = puntos.length;
  if (!n) return null;

  const ancho = W / n;
  const maxSaldo = Math.max(0, ...puntos.map(p => p.saldo));
  const minSaldo = Math.min(0, ...puntos.map(p => p.saldo));
  const rangoSaldo = maxSaldo - minSaldo || 1;
  const ySaldo = v => 8 + (H_SALDO - 16) * (1 - (v - minSaldo) / rangoSaldo);
  const cero = ySaldo(0);
  const xDe = i => ancho * i + ancho / 2;
  const linea = puntos.map((p, i) => `${i ? 'L' : 'M'}${xDe(i).toFixed(1)},${ySaldo(p.saldo).toFixed(1)}`).join(' ');
  const area = `${linea} L${xDe(n - 1).toFixed(1)},${cero.toFixed(1)} L${xDe(0).toFixed(1)},${cero.toFixed(1)} Z`;

  const maxIn = Math.max(1, ...puntos.map(p => p.ingresos));
  const maxEg = Math.max(1, ...puntos.map(p => p.egresos));
  const total = maxIn + maxEg;
  const baseBarras = H_SALDO + GAP + (H_BARRAS * maxIn) / total;
  const escala = H_BARRAS / total;
  const barra = Math.max(2, Math.min(28, ancho * 0.62));
  const hoy = hoyIso();
  const alto = H_SALDO + GAP + H_BARRAS;
  const p = foco != null ? puntos[foco] : null;
  const final = puntos[n - 1].saldo;

  const mover = (e) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const i = Math.floor(((e.clientX - r.left) / r.width) * n);
    setFoco(Math.max(0, Math.min(n - 1, i)));
  };

  return (
    <div className="caja-grafico">
      <div className="caja-grafico-leyenda">
        <span className="is-saldo"><i />Caja acumulada</span>
        <span className="is-ingreso"><i />Entró</span>
        <span className="is-egreso"><i />Salió</span>
      </div>
      <div className="caja-grafico-lienzo" ref={ref} onMouseMove={mover} onMouseLeave={() => setFoco(null)}>
        <svg viewBox={`0 0 ${W} ${alto}`} preserveAspectRatio="none" role="img"
             aria-label={`Flujo de caja: terminó el período con ${plataEn(final, moneda)}`}>
          <defs>
            <linearGradient id="caja-saldo-area" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" className="caja-stop-oro" stopOpacity="0.32" />
              <stop offset="100%" className="caja-stop-oro" stopOpacity="0" />
            </linearGradient>
          </defs>
          <line x1="0" x2={W} y1={cero} y2={cero} className="caja-eje" />
          <path d={area} className="caja-area" fill="url(#caja-saldo-area)" />
          <path d={linea} className="caja-linea" vectorEffect="non-scaling-stroke" />
          <line x1="0" x2={W} y1={baseBarras} y2={baseBarras} className="caja-eje" />
          {puntos.map((d, i) => (
            <g key={d.desde} className={foco === i ? 'is-foco' : ''}>
              {d.ingresos > 0 && <rect className="caja-barra-in" x={xDe(i) - barra / 2} width={barra} y={baseBarras - d.ingresos * escala} height={d.ingresos * escala} rx="2" />}
              {d.egresos > 0 && <rect className="caja-barra-eg" x={xDe(i) - barra / 2} width={barra} y={baseBarras} height={d.egresos * escala} rx="2" />}
              {d.desde <= hoy && d.hasta >= hoy && n > 1 && <line className="caja-hoy" x1={xDe(i)} x2={xDe(i)} y1="0" y2={alto} vectorEffect="non-scaling-stroke" />}
            </g>
          ))}
          {p && <line className="caja-guia" x1={xDe(foco)} x2={xDe(foco)} y1="0" y2={alto} vectorEffect="non-scaling-stroke" />}
        </svg>
        {p && (
          <span className="caja-punto" style={{ left: `${(xDe(foco) / W) * 100}%`, top: `${(ySaldo(p.saldo) / alto) * 100}%` }} aria-hidden="true" />
        )}
        {p && (
          <div className={`caja-tip ${foco > n / 2 ? 'a-la-izquierda' : ''}`} style={{ left: `${(xDe(foco) / W) * 100}%` }}>
            <strong>{p.desde === p.hasta ? fechaCorta(p.desde) : `${fechaCorta(p.desde)} – ${fechaCorta(p.hasta)}`}</strong>
            <span className="is-ingreso">Entró <b>{plataEn(p.ingresos, moneda)}</b></span>
            <span className="is-egreso">Salió <b>{plataEn(p.egresos, moneda)}</b></span>
            <span>Quedó <b className={p.neto < 0 ? 'is-negativo' : ''}>{plataEn(p.neto, moneda, { signo: true })}</b></span>
            <span className="is-saldo">Caja acumulada <b className={p.saldo < 0 ? 'is-negativo' : ''}>{plataEn(p.saldo, moneda)}</b></span>
          </div>
        )}
      </div>
      <div className="caja-grafico-ejes" aria-hidden="true">
        {puntos.map((d, i) => {
          const cada = Math.ceil(n / 8);
          return <span key={d.desde} style={{ left: `${(xDe(i) / W) * 100}%` }}>{i % cada === 0 || i === n - 1 ? d.etiqueta : ''}</span>;
        })}
      </div>
    </div>
  );
}

// Barras horizontales de un reparto (categorías de gastos o de ingresos).
export function Reparto({ filas, total, moneda, tono = 'egreso', vacio, onElegir, elegida }) {
  if (!filas?.length) return <p className="caja-vacio-chico">{vacio}</p>;
  const max = Math.max(...filas.map(f => f.monto), 1);
  return (
    <ul className={`caja-reparto tono-${tono}`}>
      {filas.map(f => (
        <li key={f.categoria}>
          <button type="button" className={elegida === f.categoria ? 'is-activo' : ''} onClick={() => onElegir?.(elegida === f.categoria ? '' : f.categoria)}
                  title={elegida === f.categoria ? 'Ver todos los movimientos' : `Ver solo ${f.categoria}`}>
            <span className="caja-reparto-nombre">
              {f.categoria}
              {f.automatico && <Icon name="sparkles" />}
            </span>
            <span className="caja-reparto-monto">{plataEn(f.monto, moneda)}<small>{total ? `${Math.round((f.monto / total) * 100)}%` : ''}</small></span>
            <span className="caja-reparto-barra"><i style={{ width: `${(f.monto / max) * 100}%` }} /></span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// Cuántos días faltan (o pasaron) hasta una fecha: "vence hoy", "en 3 días", "hace 2 días".
export function cuandoVence(dia) {
  if (!dia) return null;
  const d = Math.round((new Date(`${dia}T00:00:00Z`) - new Date(`${hoyIso()}T00:00:00Z`)) / 86400000);
  if (d === 0) return 'vence hoy';
  if (d === 1) return 'vence mañana';
  if (d > 1) return `vence en ${d} días`;
  return d === -1 ? 'venció ayer' : `venció hace ${-d} días`;
}

// Cierra un menú (de "…") al tocar afuera.
export function useCerrarAfuera(abierto, cerrar) {
  const ref = useRef(null);
  useEffect(() => {
    if (!abierto) return undefined;
    const fuera = e => { if (!ref.current?.contains(e.target)) cerrar(); };
    document.addEventListener('mousedown', fuera);
    return () => document.removeEventListener('mousedown', fuera);
  }, [abierto, cerrar]);
  return ref;
}
