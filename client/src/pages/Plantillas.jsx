import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import PlantillaAsistente from '../components/PlantillaAsistente.jsx';
import { Burbuja } from '../components/PlantillaVista.jsx';
import { useCliente } from '../components/Layout.jsx';
import { Empty, ErrorCarga, PageHead, PageHelp, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { useClienteId } from '../lib/auth.jsx';
import { api, useApi } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';
import { CATEGORIA, ESTADO, MODELOS, desdeModelo, desdePlantilla, humanizar, motivoDe, nombreNatural, sirveParaCampania } from '../lib/plantillas.js';

// Plantillas de WhatsApp del Cliente (los mensajes que el negocio puede mandar
// primero, fuera de la ventana de 24 h). Se leen y crean directo en su cuenta de
// Meta (WABA); se crean con el asistente por pasos (PlantillaAsistente). Ver
// docs/FUNCIONES.md › WhatsApp en un click.

const FILTROS = [
  { clave: '', texto: 'Todas' },
  { clave: 'aprobadas', texto: 'Aprobadas', tono: 'ok' },
  { clave: 'revision', texto: 'En revisión', tono: 'espera' },
  { clave: 'corregir', texto: 'Para corregir', tono: 'mal' },
];
const ORDEN = { corregir: 0, revision: 1, aprobadas: 2 };
const ICONO_SISTEMA = { alerta: 'headset', carrito: 'shoppingCart', compra: 'receipt', novedad: 'truck' };

const grupoDe = p => ESTADO[p.estado]?.grupo || 'revision';

export default function Plantillas() {
  useTitulo('Plantillas');
  const clienteId = useClienteId();
  const { cliente } = useCliente();
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/whatsapp/plantillas`);
  const location = useLocation();
  const navigate = useNavigate();
  const [asistente, setAsistente] = useState(null); // null | { inicial }
  const [filtro, setFiltro] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [creandoSistema, setCreandoSistema] = useState(false);
  // Meta aprobó o rechazó una plantilla (el bot reenvía el aviso): se refresca sola.
  useEnVivo(['plantilla'], reload);

  const plantillas = useMemo(() => data?.plantillas || [], [data]);
  const sistema = useMemo(() => data?.sistema || [], [data]);
  const usados = useMemo(() => new Set([...plantillas.map(p => p.nombre), ...sistema.map(s => s.nombre)]), [plantillas, sistema]);
  const propias = useMemo(() => {
    const delSistema = new Set(sistema.map(s => s.nombre));
    return plantillas.filter(p => !delSistema.has(p.nombre)).sort((a, b) => ORDEN[grupoDe(a)] - ORDEN[grupoDe(b)]);
  }, [plantillas, sistema]);
  const cuenta = g => propias.filter(p => grupoDe(p) === g).length;
  // Los filtros sirven si hay plantillas en más de un estado.
  const conFiltros = FILTROS.filter(x => x.clave && cuenta(x.clave)).length > 1;
  const q = busqueda.trim().toLowerCase();
  const visibles = propias.filter(p => (!filtro || grupoDe(p) === filtro)
    && (!q || p.nombre.toLowerCase().includes(q.replace(/\s+/g, '_')) || String(p.cuerpo).toLowerCase().includes(q)));

  const nuevaDesde = inicial => setAsistente({ inicial });

  // Desde un formulario recién publicado: plantilla con su mensaje y el botón que lo abre.
  const desdeFormulario = location.state?.formulario;
  useEffect(() => {
    if (!desdeFormulario || !data?.conectado) return;
    navigate(location.pathname, { replace: true, state: null });
    setAsistente({
      inicial: {
        categoria: 'UTILITY',
        ...nombreNatural(desdeFormulario.nombre || 'Formulario', usados),
        nombreTocado: true,
        cuerpo: desdeFormulario.mensaje || '',
        datos: [],
        encabezado: '',
        pie: '',
        botones: [{ tipo: 'FLOW', texto: String(desdeFormulario.boton || 'Completar').slice(0, 25), flowId: desdeFormulario.flowId }],
        origen: { modelo: 'formulario' },
      },
    });
  }, [desdeFormulario, data, usados, navigate, location.pathname]);

  const borrar = async (p) => {
    const ok = await confirmar({
      titulo: '¿Borrar plantilla?',
      mensaje: `Se borra «${humanizar(p.nombre)}» de tu cuenta de WhatsApp. Meta no deja volver a usar el nombre ${p.nombre} por 4 semanas.`,
      boton: 'Borrar',
    });
    if (!ok) return;
    try { avisar(await api(`/clientes/${clienteId}/whatsapp/plantillas/${encodeURIComponent(p.nombre)}`, { method: 'DELETE' })); } catch (err) { avisar(err); }
    reload();
  };

  const crearSistema = async () => {
    setCreandoSistema(true);
    try { avisar(await api(`/clientes/${clienteId}/whatsapp/plantillas/sistema`, { method: 'POST' })); } catch (err) { avisar(err); }
    setCreandoSistema(false);
    reload();
  };

  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} />;

  const faltanSistema = Boolean(data?.conectado && !data.error && sistema.some(s => !plantillas.some(p => p.nombre === s.nombre)));
  const avisos = data?.conectado && (
    <AvisosSistema sistema={sistema} plantillas={plantillas} faltan={faltanSistema} creando={creandoSistema} onCrear={crearSistema} />
  );

  return (
    <>
      <PageHead icono="fileText" titulo="Plantillas de WhatsApp" sub="Los mensajes que tu negocio puede mandarle primero a un cliente: una promo, un aviso, un recordatorio. Meta las revisa antes de que se puedan usar.">
        {data?.conectado && (
          <>
            <button type="button" className="btn btn-primary" onClick={() => nuevaDesde(null)}><Icon name="plus" /> Nueva plantilla</button>
          </>
        )}
      </PageHead>

      <PageHelp titulo="¿Cómo funcionan las plantillas?">
        <ul>
          <li>Cuando un cliente te escribe, le podés responder libremente durante 24 h. Para escribirle <strong>vos primero</strong> (o pasadas las 24 h), WhatsApp exige una plantilla aprobada.</li>
          <li><strong>Para vender</strong> (Marketing): promos, novedades y todo lo que busque vender. <strong>Para avisar</strong> (Utilidad): algo puntual de una compra, un pago o un turno. Meta cobra distinto cada una.</li>
          <li>Los <strong>datos</strong> (el nombre del cliente, un número de pedido…) se completan solos al mandarla. Meta pide un ejemplo de cada uno para aprobarla.</li>
          <li>La revisión suele tardar minutos y el estado se actualiza solo.</li>
        </ul>
      </PageHelp>

      {!data ? (
        <section className="card pl-seccion">
          <div className="pl-grid">
            {[0, 1, 2].map(i => (
              <div key={i} className="pl-tarjeta is-esqueleto">
                <span className="skeleton" style={{ width: '55%' }} />
                <span className="skeleton" style={{ width: '30%' }} />
                <span className="skeleton pl-esqueleto-burbuja" />
              </div>
            ))}
          </div>
        </section>
      ) : !data.conectado ? (
        <div className="card pl-seccion">
          <Empty icono="message" titulo="Primero conectá tu WhatsApp">
            Las plantillas viven en tu cuenta de WhatsApp Business. <Link to="/integraciones#whatsapp">Conectala en un click</Link> y creamos solas las que usa el sistema.
          </Empty>
        </div>
      ) : (
        <>
          {data.error && <div className="alert alert-warning">{data.error}</div>}

          {faltanSistema && avisos}

          <section className="card pl-seccion">
            <div className="pl-seccion-head">
              <div>
                <h2>Tus plantillas</h2>
                <p>{propias.length ? 'Promos, novedades y avisos propios. Las rechazadas se corrigen en un click.' : 'Todavía no creaste ninguna. Empezá con un modelo y adaptalo a tu negocio.'}</p>
              </div>
              {(conFiltros || propias.length > 6) && (
                <div className="pl-filtros">
                  {conFiltros && <div className="pl-chips" role="group" aria-label="Filtrar por estado">
                    {FILTROS.map(x => {
                      const n = x.clave ? cuenta(x.clave) : propias.length;
                      if (x.clave && !n) return null;
                      return (
                        <button key={x.clave} type="button" className={`pl-chip ${x.tono ? `tono-${x.tono}` : ''} ${filtro === x.clave ? 'is-activo' : ''}`}
                                aria-pressed={filtro === x.clave} onClick={() => setFiltro(x.clave)}>
                          {x.texto}<span>{n}</span>
                        </button>
                      );
                    })}
                  </div>}
                  {propias.length > 6 && (
                    <label className="pl-buscar">
                      <Icon name="search" />
                      <input type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar" aria-label="Buscar plantillas" />
                    </label>
                  )}
                </div>
              )}
            </div>

            {propias.length === 0 ? (
              <div className="pl-arranque">
                {MODELOS.map(m => (
                  <button key={m.clave} type="button" className="pl-modelo" onClick={() => nuevaDesde(desdeModelo(m, usados))}>
                    <span className="pl-modelo-icono"><Icon name={m.icono} /></span>
                    <span><strong>{m.titulo}</strong><small>{m.texto}</small></span>
                    <Icon name="arrowRight" />
                  </button>
                ))}
                <button type="button" className="pl-modelo is-blanco" onClick={() => nuevaDesde(null)}>
                  <span className="pl-modelo-icono"><Icon name="edit" /></span>
                  <span><strong>En blanco</strong><small>Escribila desde cero.</small></span>
                  <Icon name="arrowRight" />
                </button>
              </div>
            ) : visibles.length === 0 ? (
              <Empty icono="search" titulo="No hay plantillas con ese filtro">
                <button type="button" className="btn btn-outline btn-sm" onClick={() => { setFiltro(''); setBusqueda(''); }}>Ver todas</button>
              </Empty>
            ) : (
              <div className="pl-grid">
                {visibles.map(p => (
                  <TarjetaPlantilla key={`${p.nombre}-${p.idioma}`} p={p}
                                    onCorregir={() => nuevaDesde(desdePlantilla(p, usados, true))}
                                    onDuplicar={() => nuevaDesde(desdePlantilla(p, usados))}
                                    onBorrar={() => borrar(p)} />
                ))}
              </div>
            )}
          </section>

          {!faltanSistema && avisos}
        </>
      )}

      {asistente && (
        <PlantillaAsistente clienteId={clienteId} inicial={asistente.inicial} usados={usados} negocio={cliente?.razonSocial}
                            onCerrar={() => setAsistente(null)} onCreada={reload} />
      )}
    </>
  );
}

function EstadoPlantilla({ estado, falta }) {
  if (falta) return <span className="pl-estado tono-mal">Falta crear</span>;
  const e = ESTADO[estado];
  return <span className={`pl-estado tono-${e?.tono || 'nada'}`}>{e?.texto || estado}</span>;
}

function TarjetaPlantilla({ p, onCorregir, onDuplicar, onBorrar }) {
  const corregir = grupoDe(p) === 'corregir';
  const editable = p.formatoEncabezado == null || p.formatoEncabezado === 'TEXT';
  return (
    <article className={`pl-tarjeta ${corregir ? 'is-corregir' : ''}`}>
      <header className="pl-tarjeta-head">
        <div>
          <strong>{humanizar(p.nombre)}</strong>
          <span>{CATEGORIA[p.categoria] || p.categoria}{p.idioma && !/^es/.test(p.idioma) ? ` · ${p.idioma}` : ''}</span>
        </div>
        <EstadoPlantilla estado={p.estado} />
      </header>
      <div className="pl-tarjeta-chat">
        <Burbuja p={p} compacta />
      </div>
      {corregir && <p className="pl-motivo"><Icon name="alertTriangle" /><span>{motivoDe(p)}</span></p>}
      {p.estado === 'PENDING' && <p className="pl-nota"><Icon name="clock" /> Meta suele responder en minutos.</p>}
      <footer className="pl-tarjeta-pie">
        {corregir && editable && <button type="button" className="btn btn-outline btn-sm" onClick={onCorregir}><Icon name="edit" /> Corregir</button>}
        {sirveParaCampania(p) && (
          <Link to={`/campanias?plantilla=${encodeURIComponent(p.nombre)}`} className="btn btn-outline btn-sm"><Icon name="megaphone" /> Mandar</Link>
        )}
        <span className="pl-tarjeta-iconos">
          {!corregir && editable && (
            <button type="button" className="icon-btn" onClick={onDuplicar} aria-label={`Duplicar ${humanizar(p.nombre)}`} title="Duplicar"><Icon name="copy" /></button>
          )}
          <button type="button" className="icon-btn danger" onClick={onBorrar} aria-label={`Borrar ${humanizar(p.nombre)}`} title="Borrar"><Icon name="trash" /></button>
        </span>
      </footer>
    </article>
  );
}

// Las que usa el sistema para avisar solo: una fila por aviso, el mensaje a un click.
function AvisosSistema({ sistema, plantillas, faltan, creando, onCrear }) {
  const [abierta, setAbierta] = useState(null);
  const filas = sistema.map(s => ({ s, p: plantillas.find(x => x.nombre === s.nombre) }));
  const aprobadas = filas.filter(f => f.p?.estado === 'APPROVED').length;
  return (
    <section className={`card pl-seccion ${faltan ? 'is-falta' : ''}`}>
      <div className="pl-seccion-head">
        <div>
          <h2>Avisos automáticos</h2>
          <p>
            {faltan
              ? 'Faltan plantillas que usa el sistema: sin ellas no puede avisar solo de carritos, compras, envíos o atención humana. Crealas en un click.'
              : 'Las usa el sistema para avisar solo: carritos, compras, envíos y atención humana. Se crean al conectar tu WhatsApp.'}
          </p>
        </div>
        {faltan ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={onCrear} disabled={creando}>
            {creando ? <><span className="spinner spinner-sm" /> Creando…</> : <><Icon name="plus" /> Crear las que faltan</>}
          </button>
        ) : filas.length > 0 && (
          <span className={`pl-resumen-sistema ${aprobadas === filas.length ? 'is-ok' : ''}`}>
            <Icon name={aprobadas === filas.length ? 'checkCircle' : 'clock'} /> {aprobadas} de {filas.length} aprobadas
          </span>
        )}
      </div>
      <ul className="pl-sistema">
        {filas.map(({ s, p }) => {
          const abierto = abierta === s.nombre;
          return (
            <li key={s.nombre} className={abierto ? 'is-abierta' : ''}>
              <button type="button" className="pl-sistema-fila" aria-expanded={abierto} onClick={() => setAbierta(abierto ? null : s.nombre)}>
                <span className="pl-sistema-icono"><Icon name={ICONO_SISTEMA[s.clave] || 'bell'} /></span>
                <span className="pl-sistema-texto"><strong>{s.titulo}</strong><small>{s.uso}</small></span>
                <EstadoPlantilla estado={p?.estado} falta={!p} />
                <Icon name="chevronDown" className="pl-sistema-flecha" />
              </button>
              {abierto && (
                <div className="pl-sistema-detalle">
                  <div className="pl-tarjeta-chat"><Burbuja p={p || s} ejemplos={s.ejemplos} compacta /></div>
                  {p && grupoDe(p) === 'corregir' && <p className="pl-motivo"><Icon name="alertTriangle" /><span>{motivoDe(p)}</span></p>}
                  <p className="pl-nota">Nombre en Meta: <code>{s.nombre}</code>. No se puede borrar: la usa el sistema.</p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
