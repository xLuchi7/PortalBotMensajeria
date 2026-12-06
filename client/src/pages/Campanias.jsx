import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useClienteId } from '../lib/auth.jsx';
import Icon from '../components/Icon.jsx';
import Form from '../components/Form.jsx';
import Modal from '../components/Modal.jsx';
import { Breadcrumb, CargaFlotante, CeldaFecha, Empty, ErrorCarga, PageHead, PageHelp, Pagination, Stat, Stats, TablaCargando, paginaDe, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { api, useApi } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';
import { numero, plural } from '../lib/format.js';

// Campañas de WhatsApp: un mensaje con plantilla aprobada a muchos contactos, ya o
// programado, con métricas (entregados, leídos, respondieron) y bajas.
// Ver docs/FUNCIONES.md › Campañas.

const ESTADO = {
  programada: ['Programada', 'info'],
  enviando: ['Enviando', 'warning'],
  pausada: ['Pausada', 'neutral'],
  terminada: ['Terminada', 'success'],
  cancelada: ['Cancelada', 'danger'],
};
const ENVIO = {
  pendiente: ['Por enviar', 'neutral'], enviando: ['Enviando', 'neutral'], enviado: ['Enviado', 'info'], entregado: ['Entregado', 'info'],
  leido: ['Leído', 'success'], respondido: ['Respondió', 'success'], fallido: ['No llegó', 'danger'], omitido: ['No se mandó', 'neutral'],
};
const AUDIENCIA = {
  todos: 'Todos los que te escribieron por WhatsApp',
  recientes: 'Los que te escribieron en los últimos días',
  compradores: 'Los que te compraron por el bot',
  numeros: 'Una lista de números',
};

// Fechas guardadas en hora Argentina: se muestran tal cual.
function partes(iso) {
  if (!iso) return { dia: '-', hora: '' };
  const d = new Date(iso);
  return {
    dia: d.toLocaleDateString('es-AR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }),
    hora: d.toLocaleTimeString('es-AR', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' }),
  };
}
const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);

export default function Campanias() {
  useTitulo('Campañas');
  const clienteId = useClienteId();
  const [params, setParams] = useSearchParams();
  const ver = params.get('ver') === 'bajas' ? 'bajas' : 'campanias';
  const detalle = /^\d+$/.test(params.get('campania') || '') ? Number(params.get('campania')) : null;
  const { data, error, reload } = useApi(`/clientes/${clienteId}/campanias`);
  useEnVivo(['campania'], reload);
  const [nueva, setNueva] = useState(false);

  const ir = (cambios) => {
    const n = new URLSearchParams();
    for (const [k, v] of Object.entries(cambios)) if (v) n.set(k, v);
    setParams(n);
  };

  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} />;
  if (detalle) return <Detalle clienteId={clienteId} id={detalle} />;

  const lista = data?.campanias || [];
  const activas = lista.filter(c => ['programada', 'enviando'].includes(c.estado)).length;
  const terminadas = lista.filter(c => c.estado === 'terminada');
  const totEnv = terminadas.reduce((a, c) => a + c.enviados, 0);
  const totLei = terminadas.reduce((a, c) => a + c.leidos, 0);

  return (
    <>
      <PageHead icono="megaphone" titulo="Campañas" sub="Mandá una promo, un aviso o una novedad a muchos clientes a la vez por WhatsApp, ya o programado.">
        {data && !data.sinTablas && (
          <button type="button" className="btn btn-primary" onClick={() => setNueva(true)} disabled={!data.envioMensajes}><Icon name="megaphone" /> Nueva campaña</button>
        )}
      </PageHead>
      <PageHelp titulo="¿Cómo funcionan las campañas?">
        <ul>
          <li>Se mandan con una <Link to="/plantillas">plantilla</Link> aprobada por Meta (WhatsApp no deja escribirle primero a nadie sin plantilla). Para promociones usá una de categoría <strong>Marketing</strong>.</li>
          <li>WhatsApp limita a cuántas personas nuevas le podés escribir por día. Si la campaña es más grande, sigue sola al día siguiente.</li>
          <li>Si alguien responde <strong>BAJA</strong> (o toca un botón “Dejar de recibir” de la plantilla), no recibe más campañas. Te recomendamos sumar ese botón: baja los reportes de spam y cuida tu número.</li>
          <li>Cuando te responden, el bot atiende como siempre y lo ves en <Link to="/chats">Chats</Link>.</li>
        </ul>
      </PageHelp>

      {data?.sinTablas && <div className="alert alert-warning">Falta preparar la base de datos para las campañas (correr el SQL de la fase 6).</div>}
      {data && !data.envioMensajes && <div className="alert alert-warning">El envío de mensajes no está configurado en el servidor (BOT_URL / BOT_API_TOKEN).</div>}

      <div className="links-toolbar">
        <div className="segmentado" role="radiogroup" aria-label="Ver">
          <button type="button" role="radio" aria-checked={ver === 'campanias'} className={ver === 'campanias' ? 'active' : ''} onClick={() => ir({})}>Campañas</button>
          <button type="button" role="radio" aria-checked={ver === 'bajas'} className={ver === 'bajas' ? 'active' : ''} onClick={() => ir({ ver: 'bajas' })}>
            Bajas{data?.bajas ? ` (${data.bajas})` : ''}
          </button>
        </div>
      </div>

      {ver === 'bajas' ? <Bajas clienteId={clienteId} onCambio={reload} /> : (
        <>
          <Stats>
            <Stat icono="megaphone" valor={activas} texto={plural(activas, 'campaña en curso', 'campañas en curso')} cargando={!data} />
            <Stat icono="send" tono="info" valor={totEnv} texto="mensajes enviados en campañas terminadas" cargando={!data} />
            <Stat icono="eye" tono="success" valor={`${pct(totLei, totEnv)}%`} texto="los leyó" cargando={!data} />
          </Stats>
          {!data ? <div className="card"><TablaCargando columnas={5} /></div>
            : !lista.length ? (
              <div className="card">
                <Empty icono="megaphone" titulo="Todavía no mandaste campañas">Armá la primera en un minuto: elegís la plantilla, a quién le llega y cuándo.</Empty>
              </div>
            ) : (
              <div className="campanias-lista">
                {lista.map(c => <TarjetaCampania key={c.id} c={c} clienteId={clienteId} onVer={() => ir({ campania: String(c.id) })} onCambio={reload} />)}
              </div>
            )}
        </>
      )}

      <Modal open={nueva} onClose={() => setNueva(false)} wide>
        {nueva && <Editor clienteId={clienteId} onCerrar={() => setNueva(false)} onCreada={(id) => { setNueva(false); reload(); ir({ campania: String(id) }); }} />}
      </Modal>
    </>
  );
}

function Acciones({ c, clienteId, onCambio }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const [ocupado, setOcupado] = useState(false);
  const hacer = async (accion) => {
    if (accion === 'cancelar' && !(await confirmar({
      titulo: '¿Cancelar la campaña?',
      mensaje: `A los que todavía no les llegó «${c.nombre}» ya no se les manda. Lo que ya salió no se puede borrar.`,
      boton: 'Cancelar campaña',
    }))) return;
    setOcupado(true);
    try { avisar(await api(`/clientes/${clienteId}/campanias/${c.id}/${accion}`, { method: 'POST' })); onCambio(); } catch (err) { avisar(err); }
    setOcupado(false);
  };
  return (
    <>
      {['programada', 'enviando'].includes(c.estado) && <button type="button" className="btn btn-outline btn-sm" disabled={ocupado} onClick={() => hacer('pausar')}><Icon name="pause" /> Pausar</button>}
      {c.estado === 'pausada' && <button type="button" className="btn btn-outline btn-sm" disabled={ocupado} onClick={() => hacer('reanudar')}><Icon name="send" /> Reanudar</button>}
      {['programada', 'enviando', 'pausada'].includes(c.estado) && <button type="button" className="btn btn-danger-outline btn-sm" disabled={ocupado} onClick={() => hacer('cancelar')}>Cancelar</button>}
    </>
  );
}

function Barra({ c }) {
  const base = Math.max(1, c.total);
  return (
    <div className="campania-barra" aria-hidden="true">
      <span className="cb-leidos" style={{ width: `${pct(c.leidos, base)}%` }} />
      <span className="cb-entregados" style={{ width: `${pct(c.entregados - c.leidos, base)}%` }} />
      <span className="cb-enviados" style={{ width: `${pct(c.enviados - c.entregados, base)}%` }} />
      <span className="cb-fallidos" style={{ width: `${pct(c.fallidos, base)}%` }} />
    </div>
  );
}

function TarjetaCampania({ c, clienteId, onVer, onCambio }) {
  const [texto, tono] = ESTADO[c.estado] || [c.estado, 'neutral'];
  const f = partes(c.iniciadaEn || c.programadaPara);
  const cuando = c.iniciadaEn ? 'Salió el' : c.estado === 'cancelada' ? 'Iba a salir el' : 'Sale el';
  return (
    <div className="card campania">
      <div className="campania-head">
        <div>
          <button type="button" className="link-btn campania-nombre" onClick={onVer}>{c.nombre}</button>
          <span className="field-hint">{cuando} {f.dia} a las {f.hora} · plantilla {c.plantilla}</span>
        </div>
        <span className={`badge badge-${tono}`}>{texto}</span>
      </div>
      {c.ultimoError && ['enviando', 'pausada'].includes(c.estado) && <div className="alert alert-warning campania-alerta">{c.ultimoError}</div>}
      <Barra c={c} />
      <ul className="campania-metricas">
        <li><strong>{c.total}</strong> contactos</li>
        <li><strong>{c.enviados}</strong> enviados</li>
        <li><strong>{pct(c.entregados, c.enviados)}%</strong> entregados</li>
        <li><strong>{pct(c.leidos, c.enviados)}%</strong> leídos</li>
        <li><strong>{c.respondidos}</strong> {plural(c.respondidos, 'respondió', 'respondieron')}</li>
        {c.fallidos > 0 && <li className="campania-falla"><strong>{c.fallidos}</strong> no llegaron</li>}
        {c.pendientes > 0 && <li><strong>{c.pendientes}</strong> por enviar</li>}
      </ul>
      <div className="campania-acciones">
        <button type="button" className="btn btn-outline btn-sm" onClick={onVer}><Icon name="eye" /> Ver detalle</button>
        <Acciones c={c} clienteId={clienteId} onCambio={onCambio} />
      </div>
    </div>
  );
}

function Detalle({ clienteId, id }) {
  const [params, setParams] = useSearchParams();
  const estado = ENVIO[params.get('estado')] ? params.get('estado') : '';
  const pagina = paginaDe(params);
  const qs = new URLSearchParams({ page: String(pagina), ...(estado ? { estado } : {}) });
  const { data, error, loading, cambiando, reload } = useApi(`/clientes/${clienteId}/campanias/${id}?${qs}`);
  useEnVivo(['campania'], reload);
  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} />;
  const c = data?.campania;
  const filtrar = (v) => {
    const n = new URLSearchParams(params);
    if (v) n.set('estado', v); else n.delete('estado');
    n.delete('page');
    setParams(n, { replace: true });
  };
  const filtros = [['', 'Todos', c?.total], ['entregado', 'Entregados', c?.entregados], ['leido', 'Leídos', c?.leidos], ['respondido', 'Respondieron', c?.respondidos], ['fallido', 'No llegaron', c?.fallidos], ['pendiente', 'Por enviar', c?.pendientes]];
  return (
    <>
      <Breadcrumb to="/campanias">Campañas</Breadcrumb>
      <PageHead icono="megaphone" titulo={c?.nombre || 'Campaña'} sub={c ? `${AUDIENCIA[c.audiencia?.tipo] || ''}${c.audiencia?.dias ? ` (${c.audiencia.dias} días)` : ''} · plantilla ${c.plantilla}` : ''}>
        {c && <Acciones c={c} clienteId={clienteId} onCambio={reload} />}
      </PageHead>
      {c?.ultimoError && ['enviando', 'pausada'].includes(c.estado) && <div className="alert alert-warning">{c.ultimoError}</div>}
      <Stats>
        <Stat icono="send" tono="info" valor={c?.enviados} texto={`enviados de ${c?.total ?? '…'}`} cargando={!c} />
        <Stat icono="checkCircle" tono="info" valor={c ? `${pct(c.entregados, c.enviados)}%` : null} texto="entregados" cargando={!c} />
        <Stat icono="eye" tono="success" valor={c ? `${pct(c.leidos, c.enviados)}%` : null} texto="leídos" cargando={!c} />
        <Stat icono="message" tono="success" valor={c?.respondidos} texto={plural(c?.respondidos, 'respondió', 'respondieron')} cargando={!c} />
      </Stats>
      {c?.cuerpo && (
        <div className="card campania-mensaje">
          <span className="field-hint">Mensaje</span>
          <div className="plantilla-burbuja"><p>{String(c.cuerpo).replace(/\{\{\s*(\d+)\s*\}\}/g, (m, n) => {
            const v = c.variables?.[Number(n) - 1];
            return !v ? m : v.tipo === 'nombre' ? `[nombre del contacto, o “${v.valor}”]` : v.valor;
          })}</p></div>
        </div>
      )}
      <div className={`card ${loading && data && !cambiando ? 'is-loading' : ''}`}>
        <CargaFlotante enTarjeta visible={cambiando} titulo="Buscando los contactos" />
        <div className="tabla-toolbar">
          <div className="tabs-mini" role="tablist" aria-label="Filtrar envíos">
            {filtros.map(([v, t, n]) => (
              <button key={v} type="button" role="tab" aria-selected={estado === v} className={estado === v ? 'active' : ''} onClick={() => filtrar(v)}>
                {t}{n != null && <span className="tabs-mini-n"> {n}</span>}
              </button>
            ))}
          </div>
        </div>
        {!data ? <TablaCargando columnas={4} />
          : !data.envios.length ? <Empty icono="inbox" titulo="No hay contactos con este filtro" />
          : (
            <>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Contacto</th><th className="col-center">Estado</th><th className="col-fecha">Enviado</th><th>Detalle</th></tr></thead>
                  <tbody>
                    {data.envios.map(e => {
                      const [t, tono] = ENVIO[e.estado] || [e.estado, 'neutral'];
                      return (
                        <tr key={e.id}>
                          <td><Link to={`/chats/${e.userId}`}>{e.nombre ? `${e.nombre} · ` : ''}{numero(e.userId)}</Link></td>
                          <td className="col-center"><span className={`badge badge-${tono}`}>{t}</span></td>
                          <td className="col-fecha">{e.enviadoEn ? <CeldaFecha {...partes(e.enviadoEn)} /> : '-'}</td>
                          <td className="field-hint">{e.error || ''}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination page={pagina} totalPages={Math.max(1, Math.ceil(data.total / 50))} />
            </>
          )}
      </div>
    </>
  );
}

// Hora Argentina dentro de 1 h, redondeada, para el campo "programar".
function enUnaHora() {
  const d = new Date(Date.now() - 3 * 3600e3 + 3600e3);
  d.setUTCMinutes(0, 0, 0);
  return d.toISOString().slice(0, 16);
}

function Editor({ clienteId, onCerrar, onCreada }) {
  const avisar = useAvisar();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/campanias/plantillas`);
  const [f, setF] = useState({ nombre: '', plantilla: '', variables: [], audiencia: { tipo: 'todos', dias: 30, numeros: '' }, cuando: 'ahora', fecha: enUnaHora() });
  const [previa, setPrevia] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const plantillas = data?.plantillas || [];
  const aptas = plantillas.filter(p => !p.noApta);
  const elegida = plantillas.find(p => `${p.nombre}|${p.idioma}` === f.plantilla) || null;

  // Variables al elegir plantilla: la primera, el nombre del contacto.
  const elegir = (clave) => {
    const p = plantillas.find(x => `${x.nombre}|${x.idioma}` === clave);
    setF(x => ({ ...x, plantilla: clave, variables: Array.from({ length: p?.variables || 0 }, (_, i) => (i === 0 ? { tipo: 'nombre', valor: 'cliente' } : { tipo: 'texto', valor: '' })) }));
  };
  const cambiarVar = (i, cambios) => setF(x => ({ ...x, variables: x.variables.map((v, j) => (j === i ? { ...v, ...cambios } : v)) }));
  const cambiarAud = (cambios) => setF(x => ({ ...x, audiencia: { ...x.audiencia, ...cambios } }));

  // A cuántos les llega (con un respiro mientras se escribe).
  const claveAud = JSON.stringify(f.audiencia);
  useEffect(() => {
    let vivo = true;
    const t = setTimeout(() => {
      api(`/clientes/${clienteId}/campanias/previa`, { method: 'POST', body: { audiencia: f.audiencia } })
        .then(r => { if (vivo) setPrevia(r); })
        .catch(() => { if (vivo) setPrevia(null); });
    }, 400);
    return () => { vivo = false; clearTimeout(t); };
  }, [claveAud, clienteId]); // eslint-disable-line react-hooks/exhaustive-deps

  const ejemplo = useMemo(() => {
    if (!elegida) return '';
    return elegida.cuerpo.replace(/\{\{\s*(\d+)\s*\}\}/g, (m, n) => {
      const v = f.variables[Number(n) - 1];
      if (!v) return m;
      return v.tipo === 'nombre' ? 'Ana' : (v.valor || m);
    });
  }, [elegida, f.variables]);

  const enviar = async () => {
    if (!elegida) return avisar(new Error('Elegí Una Plantilla'));
    setEnviando(true);
    try {
      const r = await api(`/clientes/${clienteId}/campanias`, {
        method: 'POST',
        body: {
          nombre: f.nombre,
          plantilla: elegida.nombre,
          idioma: elegida.idioma,
          variables: f.variables,
          audiencia: f.audiencia,
          cuando: f.cuando === 'ahora' ? 'ahora' : f.fecha,
        },
      });
      avisar(r);
      onCreada(r.id);
    } catch (err) { avisar(err); }
    setEnviando(false);
  };

  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} />;
  if (!data) return <div style={{ padding: '2rem' }}><span className="spinner" /></div>;
  if (!data.conectado) {
    return (
      <>
        <h3>Nueva campaña</h3>
        <Empty icono="message" titulo="Primero conectá tu WhatsApp">Las campañas salen de tu número. <Link to="/integraciones#whatsapp" onClick={onCerrar}>Conectalo en un click</Link>.</Empty>
      </>
    );
  }

  return (
    <Form onSubmit={enviar}>
      <h3>Nueva campaña</h3>
      {data.error && <div className="alert alert-warning">{data.error}</div>}
      <div className="plantilla-editor">
        <div>
          <label>Nombre (solo lo ves vos)
            <input type="text" value={f.nombre} onChange={e => setF(x => ({ ...x, nombre: e.target.value }))} required maxLength={100} placeholder="Ej. Promo fin de mes" />
          </label>

          <label>Plantilla
            <select value={f.plantilla} onChange={e => elegir(e.target.value)} required>
              <option value="">Elegí una plantilla aprobada…</option>
              {aptas.map(p => <option key={`${p.nombre}|${p.idioma}`} value={`${p.nombre}|${p.idioma}`}>{p.nombre} ({p.idioma}{p.categoria === 'MARKETING' ? ', marketing' : ''})</option>)}
            </select>
          </label>
          {!aptas.length && (
            <p className="field-hint">No tenés plantillas que sirvan para campañas. <Link to="/plantillas" onClick={onCerrar}>Creá una</Link> (sin foto en el encabezado) y esperá que Meta la apruebe.</p>
          )}
          {plantillas.length > aptas.length && (
            <details className="ayuda">
              <summary>¿Por qué no aparecen algunas plantillas?</summary>
              <ul>{plantillas.filter(p => p.noApta).map(p => <li key={`${p.nombre}|${p.idioma}`}><strong>{p.nombre}</strong>: {p.noApta}</li>)}</ul>
            </details>
          )}

          {f.variables.map((v, i) => (
            <div key={i} className="campania-variable">
              <span className="campania-variable-n">{`{{${i + 1}}}`}</span>
              <select value={v.tipo} onChange={e => cambiarVar(i, { tipo: e.target.value, valor: e.target.value === 'nombre' ? 'cliente' : '' })} aria-label={`Variable ${i + 1}`}>
                <option value="nombre">Nombre del contacto</option>
                <option value="texto">Texto fijo</option>
              </select>
              <input type="text" value={v.valor} onChange={e => cambiarVar(i, { valor: e.target.value })} maxLength={v.tipo === 'nombre' ? 60 : 200}
                     required={v.tipo === 'texto'} aria-label={v.tipo === 'nombre' ? `Si no sabemos el nombre (variable ${i + 1})` : `Texto de la variable ${i + 1}`}
                     placeholder={v.tipo === 'nombre' ? 'Si no sabemos el nombre: cliente' : 'Ej. 20% OFF'} />
            </div>
          ))}

          <fieldset className="campania-audiencia">
            <legend>¿A quién le llega?</legend>
            {Object.entries(AUDIENCIA).map(([tipo, texto]) => (
              <label key={tipo} className="check-row">
                <input type="radio" name="audiencia" checked={f.audiencia.tipo === tipo} onChange={() => cambiarAud({ tipo })} />
                <span>{texto}</span>
              </label>
            ))}
            {f.audiencia.tipo === 'recientes' && (
              <label className="campania-dias">Últimos
                <input type="number" min={1} max={365} value={f.audiencia.dias} onChange={e => cambiarAud({ dias: e.target.value })} required aria-label="Días" /> días
              </label>
            )}
            {f.audiencia.tipo === 'numeros' && (
              <textarea rows={4} value={f.audiencia.numeros} onChange={e => cambiarAud({ numeros: e.target.value })} required aria-label="Números"
                        placeholder={'Un número por línea, con código de país:\n5491122334455\n5493511234567'} />
            )}
            <p className="campania-previa" aria-live="polite">
              {previa ? (
                <>
                  <strong>{previa.destinatarios}</strong> {plural(previa.destinatarios, 'contacto')}
                  {previa.bajas > 0 && <> · {previa.bajas} {plural(previa.bajas, 'pidió', 'pidieron')} la baja (no se les manda)</>}
                  {previa.invalidos > 0 && <> · {previa.invalidos} {plural(previa.invalidos, 'número inválido', 'números inválidos')}</>}
                  {previa.dias > 1 && <><br />Por el límite diario de WhatsApp ({previa.limiteDiario} por día) tarda unos {previa.dias} días.</>}
                </>
              ) : <span className="field-hint">Calculando…</span>}
            </p>
          </fieldset>

          <fieldset className="campania-cuando">
            <legend>¿Cuándo?</legend>
            <label className="check-row"><input type="radio" name="cuando" checked={f.cuando === 'ahora'} onChange={() => setF(x => ({ ...x, cuando: 'ahora' }))} /><span>Ahora</span></label>
            <label className="check-row"><input type="radio" name="cuando" checked={f.cuando === 'programar'} onChange={() => setF(x => ({ ...x, cuando: 'programar' }))} /><span>Programar</span></label>
            {f.cuando === 'programar' && (
              <input type="datetime-local" value={f.fecha} onChange={e => setF(x => ({ ...x, fecha: e.target.value }))} required aria-label="Fecha y hora (Argentina)" />
            )}
          </fieldset>
        </div>

        <div className="plantilla-preview">
          <span className="field-hint">Así lo ve tu cliente</span>
          <div className="plantilla-chat">
            {elegida ? (
              <>
                <div className="plantilla-burbuja">
                  {elegida.encabezado && <strong>{elegida.encabezado}</strong>}
                  <p>{ejemplo}</p>
                  {elegida.pie && <small>{elegida.pie}</small>}
                </div>
                {elegida.botones?.length > 0 && <div className="plantilla-botones">{elegida.botones.map((b, i) => <span key={i}>{b.texto}</span>)}</div>}
              </>
            ) : <p className="field-hint">Elegí una plantilla para ver el mensaje.</p>}
          </div>
          {elegida && !elegida.botones?.some(b => b.tipo === 'QUICK_REPLY') && (
            <p className="field-hint">Tip: sumale a la plantilla un botón “Dejar de recibir”. Quien lo toca queda de baja solo.</p>
          )}
        </div>
      </div>

      <div className="modal-actions">
        <button type="button" className="btn btn-outline" onClick={onCerrar} disabled={enviando}>Cancelar</button>
        <button type="submit" className="btn btn-primary" disabled={enviando || !previa?.destinatarios}>
          {enviando ? <><span className="spinner spinner-sm" /> Guardando…</>
            : f.cuando === 'ahora' ? <><Icon name="send" /> Enviar a {previa?.destinatarios ?? '…'}</> : <><Icon name="calendar" /> Programar</>}
        </button>
      </div>
    </Form>
  );
}

function Bajas({ clienteId, onCambio }) {
  const avisar = useAvisar();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/campanias-bajas`);
  const [numeroNuevo, setNumeroNuevo] = useState('');
  const cambiar = async (userId, baja) => {
    try {
      avisar(await api(`/clientes/${clienteId}/campanias-bajas`, { method: 'POST', body: { userId, baja } }));
      if (baja) setNumeroNuevo('');
      reload();
      onCambio();
    } catch (err) { avisar(err); }
  };
  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} />;
  return (
    <div className="card">
      <div className="campania-bajas-intro">
      <p className="page-hint">Estas personas pidieron no recibir más campañas: nunca se les mandan. Igual pueden escribirte y el bot les contesta.</p>
      <Form onSubmit={() => cambiar(numeroNuevo, true)} className="integracion-form campania-baja-form">
        <input type="text" value={numeroNuevo} onChange={e => setNumeroNuevo(e.target.value)} required aria-label="Número a dar de baja" placeholder="Agregar un número a mano (ej. 5491122334455)" />
        <button type="submit" className="btn btn-outline">Dar de baja</button>
      </Form>
      </div>
      {!data ? <TablaCargando columnas={3} />
        : !data.bajas.length ? <Empty icono="checkCircle" titulo="Nadie pidió la baja" />
        : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Contacto</th><th className="col-fecha">Desde</th><th>Motivo</th><th /></tr></thead>
              <tbody>
                {data.bajas.map(b => (
                  <tr key={b.userId}>
                    <td>{b.nombre ? `${b.nombre} · ` : ''}{numero(b.userId)}</td>
                    <td className="col-fecha"><CeldaFecha {...partes(b.fecha)} /></td>
                    <td className="field-hint">{b.motivo || ''}</td>
                    <td><button type="button" className="btn btn-outline btn-sm" onClick={() => cambiar(b.userId, false)}>Volver a habilitar</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </div>
  );
}
