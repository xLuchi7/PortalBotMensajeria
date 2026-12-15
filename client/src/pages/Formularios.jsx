import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Desplegable from '../components/Desplegable.jsx';
import FormularioAsistente from '../components/FormularioAsistente.jsx';
import { Burbuja } from '../components/PlantillaVista.jsx';
import { useCliente } from '../components/Layout.jsx';
import { CargaFlotante, CeldaFecha, Contacto, Empty, ErrorCarga, PageHead, PageHelp, Pagination, TablaCargando, paginaDe, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { useClienteId } from '../lib/auth.jsx';
import { api, useApi } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';
import { BLANCO, ESTADO, LIMITES, MODELOS, copia, cuantasPreguntas, nombreLibre } from '../lib/formularios.js';

// Formularios de WhatsApp (Meta los llama "Flows"): el cliente toca un botón en
// el chat y completa un formulario sin salir de WhatsApp. Se arman con el asistente
// por pasos (FormularioAsistente, el mismo esqueleto que el de plantillas); el portal
// los convierte y los crea en su cuenta de Meta. Ver docs/FUNCIONES.md › Formularios de WhatsApp.

// '2026-12-02T10:21:00' (hora Argentina, sin zona) → { dia, hora }.
function fechaDe(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(String(iso || ''));
  return m ? { dia: `${m[3]}/${m[2]}/${m[1]}`, hora: m[4] } : { dia: '', hora: '' };
}

export default function Formularios() {
  useTitulo('Formularios');
  const clienteId = useClienteId();
  const { cliente } = useCliente();
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const [params, setParams] = useSearchParams();
  const ver = params.get('ver') === 'respuestas' ? 'respuestas' : 'formularios';
  const { data, error, reload } = useApi(`/clientes/${clienteId}/whatsapp/formularios`);
  // Respuestas sin atender (el mismo número del menú) para el botón Respuestas.
  const { data: contadores, reload: recontar } = useApi(`/clientes/${clienteId}/contadores`);
  const [asistente, setAsistente] = useState(null); // null | { inicial }
  useEnVivo(['formulario'], () => { reload(); recontar(); });
  const sinAtender = contadores?.formularios || 0;

  const formularios = useMemo(() => data?.formularios || [], [data]);

  const cambiarVista = (v, flowId) => {
    const p = new URLSearchParams();
    if (v === 'respuestas') p.set('ver', 'respuestas');
    if (flowId) p.set('formulario', flowId);
    setParams(p);
  };

  const nuevo = (m) => {
    if (!m) return setAsistente({ inicial: null });
    const todos = new Set(formularios.map(f => String(f.nombre).toLowerCase()));
    setAsistente({ inicial: { datos: { ...copia(m.datos), nombre: nombreLibre(m.datos.nombre, todos) } } });
  };
  const editar = f => setAsistente({ inicial: { flowId: f.flowId, datos: copia(f.definicion), errores: f.errores } });
  const duplicar = (f) => {
    const todos = new Set(formularios.map(x => String(x.nombre).toLowerCase()));
    setAsistente({ inicial: { duplicado: true, datos: { ...copia(f.definicion), nombre: nombreLibre(`${f.definicion.nombre} (copia)`.slice(0, LIMITES.nombre), todos) } } });
  };

  const publicar = async (f) => {
    const ok = await confirmar({
      titulo: '¿Publicar el formulario?',
      mensaje: `«${f.nombre}» queda listo para mandar. Publicado ya no se puede cambiar: si después querés cambiarlo, lo duplicás.`,
      boton: 'Publicar',
      peligro: false,
    });
    if (!ok) return;
    try { avisar(await api(`/clientes/${clienteId}/whatsapp/formularios/${f.flowId}/publicar`, { method: 'POST' })); } catch (err) { avisar(err); }
    reload();
  };

  const quitar = async (f) => {
    const borrador = f.estado === 'DRAFT';
    const ok = await confirmar({
      titulo: borrador ? '¿Borrar formulario?' : '¿Dar de baja el formulario?',
      mensaje: borrador
        ? `Se borra «${f.nombre}» de tu cuenta de WhatsApp.`
        : `«${f.nombre}» deja de poder mandarse (las respuestas que ya llegaron quedan). Meta no deja volver a publicarlo.`,
      boton: borrador ? 'Borrar' : 'Dar de baja',
    });
    if (!ok) return;
    try { avisar(await api(`/clientes/${clienteId}/whatsapp/formularios/${f.flowId}`, { method: 'DELETE' })); } catch (err) { avisar(err); }
    reload();
  };

  const cambiarReclamo = async (f) => {
    try {
      avisar(await api(`/clientes/${clienteId}/whatsapp/formularios/${f.flowId}/reclamo`, { method: 'PUT', body: { activo: !f.definicion?.reclamo } }));
    } catch (err) { avisar(err); }
    reload();
  };

  // La ventana se abre antes de pedir el link: si se abre después, el navegador la bloquea.
  const probar = async (f) => {
    const ventana = window.open('', '_blank');
    try {
      const { url } = await api(`/clientes/${clienteId}/whatsapp/formularios/${f.flowId}/vista-previa`);
      if (ventana) ventana.location.href = url; else window.location.href = url;
    } catch (err) {
      ventana?.close();
      avisar(err);
    }
  };

  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} />;

  return (
    <>
      <PageHead icono="list" titulo="Formularios de WhatsApp" sub="Tus clientes completan datos sin salir del chat: un reclamo, una dirección de envío, un turno o una encuesta.">
        {data?.conectado && (
          <button type="button" className="btn btn-primary" onClick={() => nuevo(null)}><Icon name="plus" /> Nuevo formulario</button>
        )}
      </PageHead>

      <PageHelp titulo="¿Cómo funcionan los formularios?">
        <ul>
          <li>Lo armás con las preguntas que necesites, lo <strong>probás</strong> en tu celu y lo <strong>publicás</strong>. Publicado ya no se puede cambiar: si querés cambiarlo, lo duplicás.</li>
          <li>Lo mandás desde un chat (botón <strong>Formulario</strong>, dentro de las 24 h desde el último mensaje del cliente) o como botón de una <Link to="/plantillas">plantilla</Link>.</li>
          <li>El cliente lo completa adentro de WhatsApp. Las respuestas quedan acá y en el chat, y el bot le contesta.</li>
          <li>Marcá cada respuesta como <strong>atendida</strong> cuando la resuelvas: las que faltan se cuentan en el menú. Si el formulario <strong>abre reclamos</strong>, cada respuesta aparece en <Link to="/reclamos">Reclamos</Link> y se sigue desde ahí.</li>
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
          <Empty icono="list" titulo="Primero conectá tu WhatsApp">
            Los formularios viven en tu cuenta de WhatsApp Business. <Link to="/integraciones#whatsapp">Conectala en un click</Link>.
          </Empty>
        </div>
      ) : (
        <>
          {data.error && <div className="alert alert-warning">{data.error}</div>}
          {formularios.length > 0 && (
            <div className="links-toolbar">
              <div className="segmentado" role="radiogroup" aria-label="Ver">
                <button type="button" role="radio" aria-checked={ver === 'formularios'} className={ver === 'formularios' ? 'active' : ''} onClick={() => cambiarVista('formularios')}>Formularios</button>
                <button type="button" role="radio" aria-checked={ver === 'respuestas'} className={ver === 'respuestas' ? 'active' : ''} onClick={() => cambiarVista('respuestas')}>
                  Respuestas{sinAtender > 0 && <span className="segmentado-cuenta" aria-label={`${sinAtender} sin atender`}>{sinAtender}</span>}
                </button>
              </div>
            </div>
          )}

          {ver === 'respuestas' && formularios.length > 0 ? (
            <Respuestas clienteId={clienteId} formularios={formularios} sinAtender={sinAtender} />
          ) : (
            <section className="card pl-seccion">
              <div className="pl-seccion-head">
                <div>
                  <h2>Tus formularios</h2>
                  <p>{formularios.length
                    ? 'Probalos en tu celu antes de publicarlos. Publicados se mandan desde un chat o como botón de una plantilla.'
                    : 'Todavía no armaste ninguno. Empezá con un modelo y adaptalo a tu negocio.'}</p>
                </div>
              </div>
              {formularios.length === 0 ? (
                <div className="pl-arranque">
                  {[...MODELOS, BLANCO].map(m => (
                    <button key={m.clave} type="button" className={`pl-modelo ${m.clave === 'blanco' ? 'is-blanco' : ''}`} onClick={() => nuevo(m)}>
                      <span className="pl-modelo-icono"><Icon name={m.icono} /></span>
                      <span><strong>{m.titulo}</strong><small>{m.texto}</small></span>
                      <Icon name="arrowRight" />
                    </button>
                  ))}
                </div>
              ) : (
                <div className="pl-grid">
                  {formularios.map(f => (
                    <TarjetaFormulario key={f.flowId} f={f}
                                       onEditar={() => editar(f)} onDuplicar={() => duplicar(f)} onPublicar={() => publicar(f)}
                                       onProbar={() => probar(f)} onRespuestas={() => cambiarVista('respuestas', f.flowId)} onQuitar={() => quitar(f)}
                                       onReclamo={() => cambiarReclamo(f)} />
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {asistente && (
        <FormularioAsistente clienteId={clienteId} inicial={asistente.inicial} existentes={formularios} negocio={cliente?.razonSocial}
                             onCerrar={() => setAsistente(null)} onGuardado={reload} />
      )}
    </>
  );
}

// Una acción principal según el estado; el resto, íconos (como las tarjetas de plantillas).
function TarjetaFormulario({ f, onEditar, onDuplicar, onPublicar, onProbar, onRespuestas, onQuitar, onReclamo }) {
  const estado = ESTADO[f.estado] || { texto: f.estado, tono: 'nada' };
  const d = f.definicion;
  const borrador = f.estado === 'DRAFT';
  const conErrores = f.errores?.length > 0;
  const vivo = f.estado !== 'DEPRECATED';
  return (
    <article className={`pl-tarjeta ${conErrores ? 'is-corregir' : ''}`}>
      <header className="pl-tarjeta-head">
        <div>
          <strong>{f.nombre}</strong>
          <span>
            {d ? cuantasPreguntas(d.campos.length) : 'Armado fuera de Ryu Hub'}
            {f.respuestas ? ` · ${f.respuestas} ${f.respuestas === 1 ? 'respuesta' : 'respuestas'}` : ''}
          </span>
        </div>
        <span className={`pl-estado tono-${estado.tono}`}>{estado.texto}</span>
      </header>
      {d && (
        <div className="pl-tarjeta-chat">
          <Burbuja p={{ cuerpo: d.mensaje, botones: [{ tipo: 'FLOW', texto: d.botonAbrir }] }} compacta />
        </div>
      )}
      {d && vivo && (
        <div className={`pl-tarjeta-opcion ${d.reclamo ? 'is-on' : ''}`}>
          <Icon name="flag" />
          <span>{d.reclamo ? 'Cada respuesta abre un reclamo' : 'Abrir un reclamo con cada respuesta'}</span>
          <button type="button" role="switch" aria-checked={d.reclamo === true} className="mini-switch" onClick={onReclamo}
                  aria-label={`${d.reclamo ? 'No abrir' : 'Abrir'} un reclamo con cada respuesta de ${f.nombre}`}>
            <span />
          </button>
        </div>
      )}
      {conErrores && (
        <div className="pl-motivo">
          <Icon name="alertTriangle" />
          <span>Meta no lo deja publicar todavía: {f.errores.slice(0, 2).join(' · ')}</span>
        </div>
      )}
      <footer className="pl-tarjeta-pie">
        {borrador && d && conErrores && <button type="button" className="btn btn-outline btn-sm" onClick={onEditar}><Icon name="edit" /> Corregir</button>}
        {borrador && !conErrores && <button type="button" className="btn btn-outline btn-sm" onClick={onPublicar}><Icon name="send" /> Publicar</button>}
        {!borrador && f.respuestas > 0 && <button type="button" className="btn btn-outline btn-sm" onClick={onRespuestas}><Icon name="inbox" /> Ver respuestas</button>}
        <span className="pl-tarjeta-iconos">
          {borrador && d && !conErrores && <button type="button" className="icon-btn" onClick={onEditar} aria-label={`Editar ${f.nombre}`} title="Editar"><Icon name="edit" /></button>}
          {vivo && <button type="button" className="icon-btn" onClick={onProbar} aria-label={`Probar ${f.nombre}`} title="Probar en tu celu"><Icon name="eye" /></button>}
          {d && <button type="button" className="icon-btn" onClick={onDuplicar} aria-label={`Duplicar ${f.nombre}`} title="Duplicar"><Icon name="copy" /></button>}
          {vivo && (
            <button type="button" className="icon-btn danger" onClick={onQuitar} aria-label={`${borrador ? 'Borrar' : 'Dar de baja'} ${f.nombre}`} title={borrador ? 'Borrar' : 'Dar de baja'}>
              <Icon name={borrador ? 'trash' : 'power'} />
            </button>
          )}
        </span>
      </footer>
    </article>
  );
}

const RECLAMO = { pendiente: 'Pendiente', en_proceso: 'En proceso', resuelto: 'Resuelto' };

function Respuestas({ clienteId, formularios, sinAtender }) {
  const avisar = useAvisar();
  const [params, setParams] = useSearchParams();
  const page = paginaDe(params);
  const flowId = params.get('formulario') || '';
  const estado = params.get('estado') === 'sin-atender' ? 'sin-atender' : '';
  const q = new URLSearchParams({ pagina: String(page) });
  if (flowId) q.set('flowId', flowId);
  if (estado) q.set('estado', estado);
  const { data, error, cambiando, reload } = useApi(`/clientes/${clienteId}/whatsapp/formularios-respuestas?${q}`);
  useEnVivo(['formulario', 'escalamiento'], reload);
  const [marcando, setMarcando] = useState(null); // id | 'todas'

  const filtrar = (cambios) => {
    const p = new URLSearchParams({ ver: 'respuestas' });
    const v = { formulario: flowId, estado, ...cambios };
    if (v.formulario) p.set('formulario', v.formulario);
    if (v.estado) p.set('estado', v.estado);
    setParams(p);
  };

  const atender = async (body, clave) => {
    setMarcando(clave);
    try { avisar(await api(`/clientes/${clienteId}/whatsapp/formularios-respuestas/atender`, { method: 'POST', body })); } catch (err) { avisar(err); }
    setMarcando(null);
    reload();
  };

  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} />;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.porPagina)) : 1;
  const pendientes = data ? data.sinAtender : sinAtender;

  return (
    <section className="card">
      <CargaFlotante enTarjeta visible={cambiando} titulo="Buscando las respuestas" />
      <div className="tabla-toolbar formulario-filtro">
        <div className="pl-chips" role="group" aria-label="Filtrar por estado">
          <button type="button" className={`pl-chip tono-espera ${estado === 'sin-atender' ? 'is-activo' : ''}`} aria-pressed={estado === 'sin-atender'} onClick={() => filtrar({ estado: 'sin-atender' })}>
            Sin atender<span>{pendientes}</span>
          </button>
          <button type="button" className={`pl-chip ${!estado ? 'is-activo' : ''}`} aria-pressed={!estado} onClick={() => filtrar({ estado: '' })}>Todas</button>
        </div>
        <Desplegable etiqueta="Formulario" todos="Todos" icono="list" valor={flowId} onCambiar={v => filtrar({ formulario: v })}
                     opciones={formularios.filter(f => f.definicion).map(f => ({ valor: f.flowId, texto: f.nombre }))} />
        {pendientes > 0 && (
          <button type="button" className="btn btn-outline btn-sm formulario-todas" disabled={Boolean(marcando)}
                  onClick={() => atender({ todas: true, flowId: flowId || undefined }, 'todas')}>
            {marcando === 'todas' ? <><span className="spinner spinner-sm" /> Marcando…</> : <><Icon name="checkCircle" /> Marcar todas como atendidas</>}
          </button>
        )}
      </div>
      {!data ? <TablaCargando columnas={5} /> : data.filas.length === 0 ? (
        estado
          ? <Empty icono="checkCircle" titulo="Estás al día">No hay respuestas sin atender{flowId ? ' de este formulario' : ''}.</Empty>
          : <Empty icono="inbox" titulo="Todavía no hay respuestas">Cuando alguien complete un formulario, aparece acá.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="formulario-respuestas">
            <thead><tr><th>Fecha</th><th>Contacto</th><th>Formulario</th><th>Respuestas</th><th>Estado</th></tr></thead>
            <tbody>
              {data.filas.map(r => {
                const nueva = !r.atendidaEn && !r.reclamo;
                return (
                  <tr key={r.id} className={nueva ? 'is-nueva' : ''}>
                    <td className="col-fecha"><CeldaFecha {...fechaDe(r.fecha)} /></td>
                    <td><Contacto clienteId={clienteId} userId={r.userId} nombre={r.contacto} /></td>
                    <td className="formulario-respuestas-cual">{r.formulario}</td>
                    <td className="formulario-respuestas-campos">
                      <dl className="formulario-respuesta">
                        {r.campos.map((k, i) => <div key={i}><dt>{k.etiqueta}</dt><dd>{k.valor}</dd></div>)}
                      </dl>
                    </td>
                    <td className="formulario-respuestas-estado">
                      {r.reclamo ? (
                        <Link to={`/reclamos?chat=${encodeURIComponent(r.userId)}`} className={`pl-estado tono-${r.reclamo.estado === 'resuelto' ? 'ok' : r.reclamo.estado === 'en_proceso' ? 'espera' : 'mal'}`}
                              title="Ver el reclamo">
                          Reclamo · {RECLAMO[r.reclamo.estado] || r.reclamo.estado}
                        </Link>
                      ) : r.atendidaEn ? (
                        <span className="formulario-atendida">
                          <span className="pl-estado tono-ok" title={r.atendidaPor ? `Por ${r.atendidaPor}` : undefined}>Atendida</span>
                          <button type="button" className="icon-btn" disabled={Boolean(marcando)} onClick={() => atender({ id: r.id, atendida: false }, r.id)}
                                  aria-label="Volver a sin atender" title="Volver a sin atender"><Icon name="refresh" /></button>
                        </span>
                      ) : (
                        <button type="button" className="btn btn-outline btn-sm" disabled={Boolean(marcando)} onClick={() => atender({ id: r.id, atendida: true }, r.id)}>
                          {marcando === r.id ? <><span className="spinner spinner-sm" /> Marcando…</> : <><Icon name="check" /> Atendida</>}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} totalPages={totalPages} />
    </section>
  );
}
