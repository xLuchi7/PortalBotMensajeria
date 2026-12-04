import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import { CeldaFecha, Empty, ErrorCarga, PageHelp, TablaCargando, useTitulo } from '../components/ui.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { api, useApi } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';
import { plural } from '../lib/format.js';
import {
  CTAS, ColaSubidas, NOMBRE_PAIS, SeccionMeta, VistaPrevia, ZonaSubida, dinero, urlMiniatura,
  useAvisarMeta, useMetaEstado, useSubidaCreativos,
} from '../components/MetaAds.jsx';
import { TarjetaCreativo } from './MetaAdsCreativos.jsx';

// Lanzador de anuncios de Meta, como Ecomind: 1) los creativos (subidos, de la
// biblioteca o publicaciones que ya existen), 2) los textos una sola vez (hasta 5
// variantes), 3) dónde se publica (campaña nueva o existente, uno o varios
// conjuntos). Se guarda como borrador; al lanzar, el servidor crea todo en Meta
// en segundo plano y el avance llega en vivo. Ver docs/FUNCIONES.md › Meta Ads.

const MAX_VARIANTES = 5;
const MAX_ANUNCIOS = 250;

const claveDe = it => (it.tipo === 'creativo' ? `c${it.id}` : `${it.origen}${it.postId}`);

function hoyCorto() {
  return new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' });
}

function textosVacios(conexion) {
  return { principales: [''], titulos: [''], descripciones: [], cta: 'SHOP_NOW', link: '', urlTags: conexion.urlTagsDefecto || '' };
}

// Lo que llega por la URL: ?creativos=1,2 (desde la biblioteca) o ?post=fb:ID (Relanzar del gestor).
function configInicial(params, conexion) {
  const items = [];
  for (const id of (params.get('creativos') || '').split(',').map(Number).filter(n => Number.isInteger(n) && n > 0)) {
    items.push({ tipo: 'creativo', id, nombre: '' });
  }
  const post = /^(fb|ig):([\d_]+)$/.exec(params.get('post') || '');
  if (post) items.push({ tipo: 'post', origen: post[1], postId: post[2], nombre: params.get('nombre') || `Publicación ${post[2]}`, imagen: params.get('imagen') || null });
  return {
    items,
    textos: textosVacios(conexion),
    porItem: {},
    destino: {
      modo: 'nueva',
      nombreCampania: `Ventas ${hoyCorto()}`,
      objetivo: 'ventas',
      presupuesto: '',
      paises: [conexion.paisDefecto || 'AR'],
      edadMin: 18,
      campaniaId: null,
      campaniaNombre: '',
      modeloConjuntoId: null,
      conjuntos: [{ id: null, nombre: 'Público amplio', presupuesto: null }],
    },
    reparto: 'todos',
    mejorasApagadas: true,
    activo: true,
  };
}

// La config que vuelve del servidor (borrador guardado) trae los textos vacíos
// limpiados: se deja al menos un renglón para escribir.
function paraEditar(cfg, conexion) {
  const t = cfg.textos || textosVacios(conexion);
  return {
    ...cfg,
    textos: { ...t, principales: t.principales?.length ? t.principales : [''], titulos: t.titulos?.length ? t.titulos : [''] },
  };
}

export default function MetaAdsLanzador() {
  useTitulo('Lanzador');
  const estado = useMetaEstado();
  return (
    <SeccionMeta
      icono="rocket" titulo="Lanzador" estado={estado} volver="meta-ads"
      sub="Subí todos los creativos, cargá los textos una sola vez y lanzá decenas de anuncios en segundos, sin abrir el Administrador de anuncios."
    >
      {({ conexion, abrirAjustes }) => <Lanzador clienteId={estado.clienteId} conexion={conexion} abrirAjustes={abrirAjustes} />}
    </SeccionMeta>
  );
}

function Lanzador({ clienteId, conexion, abrirAjustes }) {
  const [params, setParams] = useSearchParams();
  const id = /^\d+$/.test(params.get('borrador') || '') ? Number(params.get('borrador')) : null;
  const historial = useApi(`/clientes/${clienteId}/meta-ads/lanzamientos`);
  useEnVivo(['anuncios'], (lote) => { if (!lote.length || lote.some(e => e?.que === 'lanzamientos')) historial.reload(); });
  const abrir = n => setParams(n ? { borrador: String(n) } : {});

  return (
    <>
      {id
        ? <Lanzamiento key={id} id={id} clienteId={clienteId} conexion={conexion} abrirAjustes={abrirAjustes} abrir={abrir} />
        : <Editor key="nuevo" clienteId={clienteId} conexion={conexion} abrirAjustes={abrirAjustes} inicial={configInicial(params, conexion)} abrir={abrir} />}
      <Historial clienteId={clienteId} historial={historial} abrir={abrir} actual={id} />
    </>
  );
}

// Un lanzamiento guardado: si es borrador se edita; si no, se ve cómo salió.
function Lanzamiento({ id, clienteId, conexion, abrirAjustes, abrir }) {
  const { data, error, reload } = useApi(`/clientes/${clienteId}/meta-ads/lanzamientos/${id}`);
  useEnVivo(['anuncios'], (lote) => { if (!lote.length || lote.some(e => e?.que === 'lanzamientos' && (!e.id || e.id === id))) reload(); });
  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} />;
  if (!data) return <div className="card"><TablaCargando filas={4} columnas={3} /></div>;
  const l = data.lanzamiento;
  if (l.estado === 'borrador') {
    return <Editor key={`b${id}`} id={id} clienteId={clienteId} conexion={conexion} abrirAjustes={abrirAjustes} inicial={paraEditar(l.config, conexion)} abrir={abrir} />;
  }
  return <Resultado l={l} clienteId={clienteId} abrir={abrir} />;
}

// ── Editor ──────────────────────────────────────────────────────────────────

function problemasDe(cfg, conexion, medias) {
  const p = [];
  const d = cfg.destino;
  if (!conexion.paginaId) p.push('Elegí la página de Facebook en los ajustes de la cuenta.');
  if (!cfg.items.length) p.push('Sumá al menos un creativo o una publicación.');
  if (cfg.items.some(i => i.tipo === 'post' && i.origen === 'ig') && !conexion.instagramId) p.push('Para publicaciones de Instagram elegí la cuenta de Instagram en los ajustes.');
  const procesando = cfg.items.find(i => i.tipo === 'creativo' && medias.get(i.id) && medias.get(i.id).estado !== 'listo');
  if (procesando) p.push(`«${medias.get(procesando.id).nombre}» todavía se está procesando en Meta.`);
  for (const it of cfg.items.filter(i => i.tipo === 'creativo')) {
    const t = cfg.porItem[claveDe(it)] || cfg.textos;
    if (!t.principales.some(x => x.trim())) { p.push('Falta el texto principal.'); break; }
    if (d.objetivo !== 'whatsapp' && !/^https?:\/\/\S+\.\S+/.test(t.link.trim())) { p.push('Falta el link de destino (con https://).'); break; }
  }
  if (d.modo === 'nueva') {
    if (!d.nombreCampania.trim()) p.push('Poné el nombre de la campaña.');
    if (!(Number(d.presupuesto) > 0)) p.push('Poné el presupuesto diario.');
    if (d.objetivo === 'ventas' && !conexion.pixelId) p.push('Para Ventas elegí el píxel en los ajustes de la cuenta.');
  } else {
    if (!d.campaniaId) p.push('Elegí la campaña.');
    if (!d.conjuntos.length) p.push('Elegí al menos un conjunto.');
    if (d.conjuntos.some(c => !c.id) && !d.modeloConjuntoId) p.push('Elegí de qué conjunto se copia la configuración.');
  }
  if (d.conjuntos.some(c => !c.id && !c.nombre.trim())) p.push('Poné el nombre de cada conjunto nuevo.');
  const anuncios = cantidadAnuncios(cfg);
  if (anuncios > MAX_ANUNCIOS) p.push(`Son ${anuncios} anuncios: el máximo por lanzamiento es ${MAX_ANUNCIOS}.`);
  return p;
}

const cantidadAnuncios = cfg => (cfg.reparto === 'repartir' ? cfg.items.length : cfg.items.length * Math.max(1, cfg.destino.conjuntos.length));

// Lo que se manda al servidor: textos sin renglones vacíos.
function paraGuardar(cfg) {
  const limpiar = t => ({ ...t, principales: t.principales.filter(x => x.trim()), titulos: t.titulos.filter(x => x.trim()), descripciones: t.descripciones.filter(x => x.trim()) });
  return {
    ...cfg,
    textos: limpiar(cfg.textos),
    porItem: Object.fromEntries(Object.entries(cfg.porItem).map(([k, t]) => [k, limpiar(t)])),
    destino: { ...cfg.destino, presupuesto: Number(cfg.destino.presupuesto) || null, conjuntos: cfg.destino.conjuntos.map(c => ({ ...c, presupuesto: Number(c.presupuesto) || null })) },
  };
}

function Editor({ id = null, clienteId, conexion, abrirAjustes, inicial, abrir }) {
  const avisar = useAvisarMeta();
  const confirmar = useConfirm();
  const [cfg, setCfg] = useState(inicial);
  const [paso, setPaso] = useState(inicial.items.length ? (inicial.items.some(i => i.tipo === 'post') ? 3 : 2) : 1);
  const [seleccion, setSeleccion] = useState(inicial.items[0] ? claveDe(inicial.items[0]) : null);
  const [indice, setIndice] = useState(0);
  const [editandoItem, setEditandoItem] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const biblioteca = useApi(`/clientes/${clienteId}/meta-ads/creativos`);
  useEnVivo(['anuncios'], (lote) => { if (!lote.length || lote.some(e => e?.que === 'creativos')) biblioteca.reload(); });
  const medias = useMemo(() => new Map((biblioteca.data?.creativos || []).map(c => [c.id, c])), [biblioteca.data]);

  const cambiar = fn => setCfg(c => fn(structuredClone(c)));
  const agregar = (item) => {
    const k = claveDe(item);
    setCfg(c => (c.items.some(i => claveDe(i) === k) ? c : { ...c, items: [...c.items, item] }));
    setSeleccion(s => s || k);
  };
  const quitarItem = (k) => cambiar((c) => { c.items = c.items.filter(i => claveDe(i) !== k); delete c.porItem[k]; return c; });
  const { cola, subir, limpiar } = useSubidaCreativos(clienteId, {
    onSubido: (creativoId, nombre) => { agregar({ tipo: 'creativo', id: creativoId, nombre }); biblioteca.reload(); },
  });

  const nombreDe = it => (it.tipo === 'creativo' ? medias.get(it.id)?.nombre || it.nombre || `Creativo ${it.id}` : it.nombre);
  const itemSel = cfg.items.find(i => claveDe(i) === seleccion) || cfg.items[0] || null;
  const textosSel = itemSel ? cfg.porItem[claveDe(itemSel)] || cfg.textos : cfg.textos;
  const variantes = Math.max(textosSel.principales.filter(x => x.trim()).length, textosSel.titulos.filter(x => x.trim()).length, textosSel.descripciones.filter(x => x.trim()).length, 1);
  const pedido = itemSel && conexion.paginaId && (itemSel.tipo === 'post' || medias.get(itemSel.id)?.estado === 'listo') ? {
    item: { ...itemSel, nombre: nombreDe(itemSel) },
    textos: paraGuardar({ ...cfg, textos: textosSel, porItem: {} }).textos,
    objetivo: cfg.destino.objetivo,
    indice,
    mejorasApagadas: cfg.mejorasApagadas,
  } : null;

  const problemas = problemasDe(cfg, conexion, medias);
  const anuncios = cantidadAnuncios(cfg);
  const conjuntosNuevos = cfg.destino.conjuntos.filter(c => !c.id).length;

  const guardar = async ({ silencioso = false } = {}) => {
    const body = { config: paraGuardar({ ...cfg, items: cfg.items.map(i => ({ ...i, nombre: nombreDe(i) })) }) };
    const r = id
      ? await api(`/clientes/${clienteId}/meta-ads/lanzamientos/${id}`, { method: 'PUT', body })
      : await api(`/clientes/${clienteId}/meta-ads/lanzamientos`, { method: 'POST', body });
    if (!silencioso) avisar(r);
    return r.id;
  };

  const guardarBorrador = async () => {
    setGuardando(true);
    try { const nuevo = await guardar(); if (!id) abrir(nuevo); } catch (err) { avisar(err); }
    setGuardando(false);
  };

  const lanzar = async () => {
    const d = cfg.destino;
    const partes = [
      d.modo === 'nueva' ? `la campaña «${d.nombreCampania}»` : `«${d.campaniaNombre || 'la campaña elegida'}»`,
      conjuntosNuevos ? `${conjuntosNuevos} ${plural(conjuntosNuevos, 'conjunto nuevo', 'conjuntos nuevos')}` : null,
      `${anuncios} ${plural(anuncios, 'anuncio', 'anuncios')}`,
    ].filter(Boolean);
    const si = await confirmar({
      titulo: '¿Lanzar en Meta?',
      mensaje: `Se crean ${partes.join(', ')} en ${conexion.nombreCuenta || 'tu cuenta publicitaria'}. ${cfg.activo ? 'Salen activos y empiezan a gastar apenas Meta los apruebe.' : 'Quedan pausados: los activás cuando quieras.'}`,
      boton: 'Lanzar',
      peligro: false,
    });
    if (!si) return;
    setGuardando(true);
    try {
      const lid = await guardar({ silencioso: true });
      avisar(await api(`/clientes/${clienteId}/meta-ads/lanzamientos/${lid}/lanzar`, { method: 'POST' }));
      abrir(lid);
    } catch (err) { avisar(err); }
    setGuardando(false);
  };

  return (
    <>
      <PageHelp titulo="¿Cómo se lanza?">
        <ol>
          <li><strong>Creativos:</strong> arrastrá la carpeta entera, elegilos de la biblioteca o usá una publicación que ya funciona (con sus likes y comentarios).</li>
          <li><strong>Textos:</strong> se cargan una sola vez para todos. Con varias variantes (hasta {MAX_VARIANTES}), Meta las combina y muestra la que mejor anda. Para cambiarle el texto a uno solo, tocá el lápiz en el creativo.</li>
          <li><strong>Dónde:</strong> una campaña nueva (Ventas con tu píxel, o Mensajes que caen en el bot de WhatsApp) o una que ya está corriendo.</li>
        </ol>
      </PageHelp>

      <div className="meta-lanzador">
        <div className="meta-pasos">
          <Paso n={1} titulo="Creativos" abierto={paso === 1} onAbrir={() => setPaso(1)} resumen={cfg.items.length ? `${cfg.items.length} ${plural(cfg.items.length, 'creativo', 'creativos')}` : 'Ninguno todavía'} listo={cfg.items.length > 0}>
            <PasoCreativos
              clienteId={clienteId} conexion={conexion} cfg={cfg} medias={medias} biblioteca={biblioteca}
              subir={subir} cola={cola} limpiarCola={limpiar} agregar={agregar} quitar={quitarItem}
              seleccion={itemSel ? claveDe(itemSel) : null} onSeleccion={setSeleccion} nombreDe={nombreDe}
              onEditarTextos={setEditandoItem} abrirAjustes={abrirAjustes}
            />
            <div className="meta-paso-pie"><button type="button" className="btn btn-primary" onClick={() => setPaso(2)} disabled={!cfg.items.length}>Seguir con los textos <Icon name="arrowRight" /></button></div>
          </Paso>

          <Paso n={2} titulo="Textos" abierto={paso === 2} onAbrir={() => setPaso(2)} listo={cfg.textos.principales.some(x => x.trim())}
                resumen={cfg.textos.principales.some(x => x.trim()) ? `${cfg.textos.principales.filter(x => x.trim()).length} ${plural(cfg.textos.principales.filter(x => x.trim()).length, 'texto', 'textos')} · ${CTAS[cfg.textos.cta] || ''}` : 'Sin cargar'}>
            <Plantillas clienteId={clienteId} textos={cfg.textos} onUsar={t => cambiar((c) => { c.textos = paraEditar({ textos: t }, conexion).textos; return c; })} />
            <FormTextos textos={cfg.textos} objetivo={cfg.destino.objetivo} onCambiar={t => setCfg(c => ({ ...c, textos: t }))} onIndice={setIndice} />
            <div className="meta-paso-pie"><button type="button" className="btn btn-primary" onClick={() => setPaso(3)}>Seguir con el destino <Icon name="arrowRight" /></button></div>
          </Paso>

          <Paso n={3} titulo="Dónde se publica" abierto={paso === 3} onAbrir={() => setPaso(3)} listo={false}
                resumen={cfg.destino.modo === 'nueva' ? `Campaña nueva · ${cfg.destino.objetivo === 'whatsapp' ? 'Mensajes de WhatsApp' : 'Ventas'}` : cfg.destino.campaniaNombre || 'Campaña existente'}>
            <PasoDestino clienteId={clienteId} conexion={conexion} cfg={cfg} setCfg={setCfg} />
          </Paso>
        </div>

        <aside className="meta-lateral">
          <div className="card meta-lateral-previa">
            <div className="meta-lateral-head">
              <strong>Vista previa</strong>
              {itemSel && <span className="muted" title={nombreDe(itemSel)}>{nombreDe(itemSel)}</span>}
            </div>
            <VistaPrevia clienteId={clienteId} pedido={pedido}
                         vacio={!conexion.paginaId ? 'Elegí la página de Facebook en los ajustes para ver la vista previa.' : itemSel ? 'Esperando a que Meta termine de procesar el video…' : 'Sumá un creativo para ver cómo queda.'} />
            {variantes > 1 && itemSel?.tipo === 'creativo' && (
              <div className="meta-variantes">
                <button type="button" className="icon-btn" onClick={() => setIndice(i => (i - 1 + variantes) % variantes)} aria-label="Variante anterior"><Icon name="chevronLeft" /></button>
                <span>Variante {(indice % variantes) + 1} de {variantes}</span>
                <button type="button" className="icon-btn" onClick={() => setIndice(i => (i + 1) % variantes)} aria-label="Variante siguiente"><Icon name="chevronRight" /></button>
              </div>
            )}
          </div>

          <div className="card meta-resumen">
            <p className="meta-resumen-cuenta">
              <strong>{cfg.destino.modo === 'nueva' ? '1 campaña' : 'Campaña existente'}</strong>
              <span>·</span>
              <strong>{cfg.destino.conjuntos.length} {plural(cfg.destino.conjuntos.length, 'conjunto', 'conjuntos')}</strong>
              <span>·</span>
              <strong>{anuncios} {plural(anuncios, 'anuncio', 'anuncios')}</strong>
            </p>
            {problemas.length > 0 ? (
              <ul className="meta-faltan">
                {problemas.slice(0, 4).map(p => <li key={p}><Icon name="alertTriangle" /> {p}</li>)}
              </ul>
            ) : <p className="meta-listo"><Icon name="checkCircle" /> Todo listo para lanzar</p>}
            <div className="meta-resumen-botones">
              <button type="button" className="btn btn-outline" onClick={guardarBorrador} disabled={guardando}><Icon name="save" /> {id ? 'Guardar cambios' : 'Guardar borrador'}</button>
              <button type="button" className="btn btn-primary" onClick={lanzar} disabled={guardando || problemas.length > 0}>
                <Icon name="rocket" /> {guardando ? 'Lanzando…' : 'Lanzar'}
              </button>
            </div>
          </div>
        </aside>
      </div>

      <Modal open={Boolean(editandoItem)} onClose={() => setEditandoItem(null)} wide>
        {editandoItem && (
          <TextosDeUno
            item={editandoItem} nombre={nombreDe(editandoItem)} cfg={cfg}
            onGuardar={(t) => { cambiar((c) => { if (t) c.porItem[claveDe(editandoItem)] = t; else delete c.porItem[claveDe(editandoItem)]; return c; }); setEditandoItem(null); }}
            onCerrar={() => setEditandoItem(null)}
          />
        )}
      </Modal>
    </>
  );
}

function Paso({ n, titulo, resumen, abierto, onAbrir, listo, children }) {
  return (
    <section className={`card meta-paso ${abierto ? 'is-abierto' : ''}`}>
      <button type="button" className="meta-paso-head" onClick={onAbrir} aria-expanded={abierto}>
        <span className={`meta-paso-n ${listo ? 'is-listo' : ''}`}>{listo && !abierto ? <Icon name="check" /> : n}</span>
        <span className="meta-paso-titulo"><strong>{titulo}</strong>{!abierto && <small>{resumen}</small>}</span>
        <Icon name="chevronDown" />
      </button>
      {abierto && <div className="meta-paso-cuerpo">{children}</div>}
    </section>
  );
}

// ── Paso 1: creativos ───────────────────────────────────────────────────────

function PasoCreativos({ clienteId, conexion, cfg, medias, biblioteca, subir, cola, limpiarCola, agregar, quitar, seleccion, onSeleccion, nombreDe, onEditarTextos, abrirAjustes }) {
  const [origen, setOrigen] = useState('subir');
  return (
    <>
      <div className="segmentado meta-origen" role="radiogroup" aria-label="De dónde">
        {[['subir', 'Subir'], ['biblioteca', 'Biblioteca'], ['post', 'Publicación existente']].map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={origen === v} className={origen === v ? 'active' : ''} onClick={() => setOrigen(v)}>{l}</button>
        ))}
      </div>

      {origen === 'subir' && (
        <div className="meta-subir">
          <ZonaSubida onArchivos={subir} compacta />
          <ColaSubidas cola={cola} onLimpiar={limpiarCola} />
        </div>
      )}
      {origen === 'biblioteca' && <ElegirDeBiblioteca clienteId={clienteId} biblioteca={biblioteca} cfg={cfg} agregar={agregar} quitar={quitar} />}
      {origen === 'post' && <ElegirPublicacion clienteId={clienteId} conexion={conexion} cfg={cfg} agregar={agregar} abrirAjustes={abrirAjustes} />}

      {cfg.items.length > 0 && (
        <div className="meta-elegidos">
          <div className="meta-elegidos-head">
            <strong>En este lanzamiento</strong>
            <span className="muted">Tocá uno para verlo en la vista previa</span>
          </div>
          <ul>
            {cfg.items.map((it) => {
              const k = claveDe(it);
              const m = it.tipo === 'creativo' ? medias.get(it.id) : null;
              const mini = it.tipo === 'creativo' ? urlMiniatura(clienteId, m) : it.imagen;
              return (
                <li key={k} className={`${seleccion === k ? 'is-sel' : ''} ${m && m.estado !== 'listo' ? 'is-procesando' : ''}`}>
                  <button type="button" className="meta-elegido-img" onClick={() => onSeleccion(k)} aria-label={`Ver ${nombreDe(it)}`}>
                    {mini ? <img src={mini} alt="" /> : <Icon name={it.tipo === 'post' ? 'link' : 'image'} />}
                    {it.tipo === 'post' && <span className="meta-elegido-tag">{it.origen === 'ig' ? 'IG' : 'FB'}</span>}
                    {cfg.porItem[k] && <span className="meta-elegido-tag is-texto" title="Tiene textos propios">Aa</span>}
                  </button>
                  <span className="meta-elegido-nombre" title={nombreDe(it)}>{m && m.estado !== 'listo' ? 'Procesando…' : nombreDe(it)}</span>
                  <span className="meta-elegido-acciones">
                    {it.tipo === 'creativo' && <button type="button" className="icon-btn" onClick={() => onEditarTextos(it)} title="Textos solo para este" aria-label={`Textos de ${nombreDe(it)}`}><Icon name="edit" /></button>}
                    <button type="button" className="icon-btn danger" onClick={() => quitar(k)} title="Sacar del lanzamiento" aria-label={`Sacar ${nombreDe(it)}`}><Icon name="x" /></button>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}

function ElegirDeBiblioteca({ clienteId, biblioteca, cfg, agregar, quitar }) {
  const lista = biblioteca.data?.creativos || [];
  const elegidos = new Set(cfg.items.filter(i => i.tipo === 'creativo').map(i => i.id));
  if (biblioteca.error && !biblioteca.data) return <ErrorCarga error={biblioteca.error} onReintentar={biblioteca.reload} compacto />;
  if (!biblioteca.data) return <div className="meta-grilla is-chica">{Array.from({ length: 6 }, (_, i) => <div key={i} className="meta-creativo is-esqueleto"><span className="skeleton" /></div>)}</div>;
  if (!lista.length) return <Empty icono="image" titulo="La biblioteca está vacía">Subí tus creativos en la pestaña “Subir”.</Empty>;
  const listos = lista.filter(c => c.estado === 'listo');
  return (
    <>
      <div className="meta-biblio-acciones">
        <button type="button" className="btn btn-outline btn-sm" onClick={() => listos.forEach(c => agregar({ tipo: 'creativo', id: c.id, nombre: c.nombre }))}>Elegir todos ({listos.length})</button>
      </div>
      <div className="meta-grilla is-chica">
        {lista.map(c => (
          <TarjetaCreativo key={c.id} c={c} clienteId={clienteId} elegido={elegidos.has(c.id)}
                           onElegir={() => (elegidos.has(c.id) ? quitar(`c${c.id}`) : agregar({ tipo: 'creativo', id: c.id, nombre: c.nombre }))} />
        ))}
      </div>
    </>
  );
}

function ElegirPublicacion({ clienteId, conexion, cfg, agregar, abrirAjustes }) {
  const [red, setRed] = useState('fb');
  const [paginas, setPaginas] = useState([]);
  const [despues, setDespues] = useState(null);
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [pegado, setPegado] = useState('');
  const avisar = useAvisarMeta();
  const elegidos = new Set(cfg.items.filter(i => i.tipo === 'post').map(i => claveDe(i)));

  const cargar = async (cursor = null) => {
    setCargando(true);
    setError(null);
    try {
      const r = await api(`/clientes/${clienteId}/meta-ads/publicaciones?origen=${red}${cursor ? `&despues=${encodeURIComponent(cursor)}` : ''}`);
      setPaginas(p => (cursor ? [...p, ...r.items] : r.items));
      setDespues(r.despues);
    } catch (err) { setError(err); }
    setCargando(false);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setPaginas([]); cargar(); }, [red]);

  const usarPegado = () => {
    const m = /(\d{5,25}_\d{5,25})/.exec(pegado) || /^(\d{5,25})$/.exec(pegado.trim());
    if (!m) { avisar({ tipo: 'warning', mensaje: 'Pegá El ID De La Publicación (Ej. 1234_5678)' }); return; }
    agregar({ tipo: 'post', origen: 'fb', postId: m[1], nombre: `Publicación ${m[1]}`, imagen: null });
    setPegado('');
  };

  return (
    <div className="meta-posts">
      <div className="meta-posts-head">
        <div className="segmentado" role="radiogroup" aria-label="Red">
          <button type="button" role="radio" aria-checked={red === 'fb'} className={red === 'fb' ? 'active' : ''} onClick={() => setRed('fb')}>Facebook</button>
          <button type="button" role="radio" aria-checked={red === 'ig'} className={red === 'ig' ? 'active' : ''} onClick={() => setRed('ig')} disabled={!conexion.instagramId}>Instagram</button>
        </div>
        {red === 'fb' && (
          <form className="meta-pegar" onSubmit={e => { e.preventDefault(); usarPegado(); }}>
            <input value={pegado} onChange={e => setPegado(e.target.value)} placeholder="O pegá el ID de la publicación" aria-label="ID de la publicación" />
            <button type="submit" className="btn btn-outline btn-sm" disabled={!pegado.trim()}>Usar</button>
          </form>
        )}
      </div>
      <p className="field-hint">El anuncio usa la publicación tal cual (texto, imagen y botón) y conserva sus likes y comentarios.</p>
      {error ? (
        error.data?.codigo === 'sin_pagina'
          ? <div className="alert alert-warning meta-aviso"><span>{error.data.detalle}</span><button type="button" className="btn btn-primary btn-sm" onClick={abrirAjustes}>Ajustes</button></div>
          : <ErrorCarga error={error} onReintentar={() => cargar()} compacto />
      ) : !paginas.length && cargando ? (
        <div className="meta-grilla is-chica">{Array.from({ length: 6 }, (_, i) => <div key={i} className="meta-creativo is-esqueleto"><span className="skeleton" /></div>)}</div>
      ) : !paginas.length ? <Empty icono="fileText" titulo="No hay publicaciones">Esta cuenta todavía no publicó nada.</Empty> : (
        <>
          <div className="meta-grilla is-chica">
            {paginas.map((p) => {
              const k = `${red}${p.id}`;
              const elegido = elegidos.has(k);
              const nombre = (p.texto || '').split('\n')[0].slice(0, 60) || `Publicación ${p.id}`;
              return (
                <div key={p.id} className={`meta-creativo ${elegido ? 'is-elegido' : ''}`}>
                  <button type="button" className="meta-creativo-img" aria-pressed={elegido}
                          onClick={() => agregar({ tipo: 'post', origen: red, postId: p.id, nombre, imagen: p.imagen })} disabled={elegido}>
                    {p.imagen ? <img src={p.imagen} alt="" loading="lazy" /> : <Icon name="fileText" />}
                    {p.tipo === 'video' && <span className="meta-creativo-tipo"><Icon name="camera" /></span>}
                    <span className="meta-creativo-check" aria-hidden="true"><Icon name="check" /></span>
                  </button>
                  <div className="meta-creativo-pie">
                    <div className="meta-creativo-datos">
                      <strong title={p.texto}>{nombre}</strong>
                      <small>{p.fecha ? new Date(p.fecha).toLocaleDateString('es-AR') : ''}</small>
                    </div>
                    {p.link && <a className="icon-btn" href={p.link} target="_blank" rel="noreferrer" title="Abrir la publicación" aria-label="Abrir la publicación"><Icon name="externalLink" /></a>}
                  </div>
                </div>
              );
            })}
          </div>
          {despues && <div className="meta-mas"><button type="button" className="btn btn-outline" onClick={() => cargar(despues)} disabled={cargando}>{cargando ? 'Cargando…' : 'Ver más'}</button></div>}
        </>
      )}
    </div>
  );
}

// ── Paso 2: textos ──────────────────────────────────────────────────────────

function ListaTextos({ etiqueta, ayuda, valores, max = MAX_VARIANTES, multilinea = false, largo, placeholder, onCambiar, onFoco, opcional = false }) {
  const lista = valores.length ? valores : opcional ? [] : [''];
  const poner = (i, v) => onCambiar(lista.map((x, j) => (j === i ? v : x)));
  return (
    <div className="meta-textos">
      <div className="meta-textos-head">
        <span>{etiqueta}{opcional && <span className="field-hint"> (opcional)</span>}</span>
        {ayuda && <span className="field-hint">{ayuda}</span>}
      </div>
      {lista.map((v, i) => (
        <div key={i} className="meta-texto">
          {multilinea
            ? <textarea rows={3} value={v} maxLength={largo} placeholder={i ? `Variante ${i + 1}` : placeholder} onChange={e => poner(i, e.target.value)} onFocus={() => onFoco?.(i)} />
            : <input value={v} maxLength={largo} placeholder={i ? `Variante ${i + 1}` : placeholder} onChange={e => poner(i, e.target.value)} onFocus={() => onFoco?.(i)} />}
          {(lista.length > 1 || opcional) && (
            <button type="button" className="icon-btn" onClick={() => onCambiar(lista.filter((_, j) => j !== i))} aria-label={`Quitar ${etiqueta.toLowerCase()} ${i + 1}`}><Icon name="x" /></button>
          )}
        </div>
      ))}
      {lista.length < max && (
        <button type="button" className="btn btn-outline btn-sm meta-agregar" onClick={() => onCambiar([...lista, ''])}>
          <Icon name="plus" /> {lista.length ? 'Agregar variante' : `Agregar ${etiqueta.toLowerCase()}`}
        </button>
      )}
    </div>
  );
}

function FormTextos({ textos, objetivo, onCambiar, onIndice }) {
  const poner = (campo, v) => onCambiar({ ...textos, [campo]: v });
  const whatsapp = objetivo === 'whatsapp';
  const variantes = [textos.principales, textos.titulos, textos.descripciones].some(l => l.filter(x => x.trim()).length > 1);
  return (
    <div className="meta-form-textos">
      <ListaTextos etiqueta="Texto principal" valores={textos.principales} multilinea largo={2200} placeholder="Contá qué vendés y por qué conviene comprar hoy…" onCambiar={v => poner('principales', v)} onFoco={onIndice} />
      <ListaTextos etiqueta="Título" valores={textos.titulos} largo={255} placeholder="Ej. 30% OFF solo esta semana" onCambiar={v => poner('titulos', v)} onFoco={onIndice} />
      <ListaTextos etiqueta="Descripción" valores={textos.descripciones} largo={255} opcional placeholder="Ej. Envío gratis a todo el país" onCambiar={v => poner('descripciones', v)} onFoco={onIndice} />
      {whatsapp && variantes && <div className="alert alert-info">Con Mensajes de WhatsApp se usa la primera variante de cada texto.</div>}
      <div className="meta-fila-campos">
        {!whatsapp && (
          <label>
            Botón
            <select value={textos.cta} onChange={e => poner('cta', e.target.value)}>
              {Object.entries(CTAS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        )}
        {whatsapp ? (
          <p className="field-hint meta-wa-hint"><Icon name="messages" /> El botón es <strong>Enviar mensaje de WhatsApp</strong>: la persona escribe a tu número y le responde el bot.</p>
        ) : (
          <label className="meta-crece">
            Link de destino
            <input type="url" value={textos.link} onChange={e => poner('link', e.target.value)} placeholder="https://tutienda.com/producto" />
          </label>
        )}
      </div>
      {!whatsapp && (
        <label>
          Parámetros UTM
          <input value={textos.urlTags} onChange={e => poner('urlTags', e.target.value)} placeholder="utm_source=meta&utm_medium=paid" />
          <span className="field-hint">Se suman al link: así ves en tu tienda de qué anuncio vino cada venta.</span>
        </label>
      )}
    </div>
  );
}

function Plantillas({ clienteId, textos, onUsar }) {
  const avisar = useAvisarMeta();
  const confirmar = useConfirm();
  const { data, reload } = useApi(`/clientes/${clienteId}/meta-ads/plantillas`);
  const [nombre, setNombre] = useState('');
  const [guardando, setGuardando] = useState(false);
  const lista = data?.plantillas || [];
  const limpios = t => ({ ...t, principales: t.principales.filter(x => x.trim()), titulos: t.titulos.filter(x => x.trim()), descripciones: t.descripciones.filter(x => x.trim()) });

  const guardar = async () => {
    if (!nombre.trim()) return;
    setGuardando(true);
    try { avisar(await api(`/clientes/${clienteId}/meta-ads/plantillas`, { method: 'POST', body: { nombre, textos: limpios(textos) } })); setNombre(''); reload(); } catch (err) { avisar(err); }
    setGuardando(false);
  };
  const borrar = async (p) => {
    if (!(await confirmar({ titulo: '¿Eliminar la plantilla?', mensaje: `«${p.nombre}» se borra. Los anuncios que ya la usaron no cambian.` }))) return;
    try { avisar(await api(`/clientes/${clienteId}/meta-ads/plantillas/${p.id}/eliminar`, { method: 'POST' })); reload(); } catch (err) { avisar(err); }
  };

  return (
    <div className="meta-plantillas">
      {lista.length > 0 && (
        <div className="meta-plantillas-lista">
          <span className="field-hint">Plantillas:</span>
          {lista.map(p => (
            <span key={p.id} className="chip meta-plantilla">
              <button type="button" onClick={() => onUsar(p.textos)} title="Usar estos textos">{p.nombre}</button>
              <button type="button" className="meta-plantilla-x" onClick={() => borrar(p)} aria-label={`Eliminar ${p.nombre}`}><Icon name="x" /></button>
            </span>
          ))}
        </div>
      )}
      <form className="meta-pegar" onSubmit={e => { e.preventDefault(); guardar(); }}>
        <input value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Nombre para guardar estos textos como plantilla" maxLength={100} aria-label="Nombre de la plantilla" />
        <button type="submit" className="btn btn-outline btn-sm" disabled={guardando || !nombre.trim() || !textos.principales.some(x => x.trim())}><Icon name="save" /> Guardar plantilla</button>
      </form>
    </div>
  );
}

function TextosDeUno({ item, nombre, cfg, onGuardar, onCerrar }) {
  const k = claveDe(item);
  const [t, setT] = useState(() => structuredClone(cfg.porItem[k] || cfg.textos));
  return (
    <div className="meta-form">
      <h3>Textos de «{nombre}»</h3>
      <p className="muted">Solo para este creativo. El resto sigue con los textos generales.</p>
      <FormTextos textos={paraEditar({ textos: t }, {}).textos} objetivo={cfg.destino.objetivo} onCambiar={setT} />
      <div className="modal-actions">
        {cfg.porItem[k] && <button type="button" className="btn btn-danger-outline" onClick={() => onGuardar(null)}>Usar los generales</button>}
        <button type="button" className="btn btn-outline" onClick={onCerrar}>Cancelar</button>
        <button type="button" className="btn btn-primary" onClick={() => onGuardar(t)}>Guardar</button>
      </div>
    </div>
  );
}

// ── Paso 3: destino ─────────────────────────────────────────────────────────

const PAISES_RAPIDOS = ['AR', 'UY', 'CL', 'PY', 'MX', 'CO', 'PE', 'ES', 'US'];

function PasoDestino({ clienteId, conexion, cfg, setCfg }) {
  const d = cfg.destino;
  const poner = cambios => setCfg(c => ({ ...c, destino: { ...c.destino, ...cambios } }));
  const ponerCfg = cambios => setCfg(c => ({ ...c, ...cambios }));
  const conjuntos = d.conjuntos;
  const ponerConjunto = (i, cambios) => poner({ conjuntos: conjuntos.map((c, j) => (j === i ? { ...c, ...cambios } : c)) });

  return (
    <div className="meta-destino">
      <div className="segmentado" role="radiogroup" aria-label="Campaña">
        <button type="button" role="radio" aria-checked={d.modo === 'nueva'} className={d.modo === 'nueva' ? 'active' : ''}
                onClick={() => poner({ modo: 'nueva', campaniaId: null, campaniaNombre: '', modeloConjuntoId: null, conjuntos: [{ id: null, nombre: 'Público amplio', presupuesto: null }] })}>Campaña nueva</button>
        <button type="button" role="radio" aria-checked={d.modo === 'existente'} className={d.modo === 'existente' ? 'active' : ''}
                onClick={() => poner({ modo: 'existente', conjuntos: [] })}>Campaña que ya corre</button>
      </div>

      {d.modo === 'nueva' ? (
        <>
          <label>
            Nombre de la campaña
            <input value={d.nombreCampania} onChange={e => poner({ nombreCampania: e.target.value })} maxLength={200} />
          </label>
          <div className="meta-objetivos" role="radiogroup" aria-label="Objetivo">
            <label className={`meta-objetivo ${d.objetivo === 'ventas' ? 'is-activa' : ''}`}>
              <input type="radio" name="objetivo" checked={d.objetivo === 'ventas'} onChange={() => poner({ objetivo: 'ventas' })} />
              <Icon name="shoppingBag" />
              <span><strong>Ventas en tu tienda</strong><small>Meta busca a los que compran (con tu píxel{conexion.pixelNombre ? `: ${conexion.pixelNombre}` : ''}).</small></span>
            </label>
            <label className={`meta-objetivo ${d.objetivo === 'whatsapp' ? 'is-activa' : ''}`}>
              <input type="radio" name="objetivo" checked={d.objetivo === 'whatsapp'} onChange={() => poner({ objetivo: 'whatsapp' })} />
              <Icon name="messages" />
              <span><strong>Mensajes de WhatsApp</strong><small>Te escriben al WhatsApp de la página y les responde el bot.</small></span>
            </label>
          </div>
          <div className="meta-fila-campos">
            <label>
              Presupuesto diario ({conexion.moneda})
              <input type="number" min="1" step="0.01" value={d.presupuesto ?? ''} onChange={e => poner({ presupuesto: e.target.value })} placeholder="Ej. 20000" />
              {Number(d.presupuesto) > 0 && <span className="field-hint">{dinero(d.presupuesto, conexion.moneda)} por día, repartido por Meta entre los conjuntos.</span>}
            </label>
            <label>
              Edad mínima
              <input type="number" min="18" max="65" value={d.edadMin} onChange={e => poner({ edadMin: e.target.value })} />
            </label>
          </div>
          <div className="meta-paises">
            <span>Países</span>
            <div>
              {PAISES_RAPIDOS.map(p => (
                <button key={p} type="button" className={`chip ${d.paises.includes(p) ? 'is-activo' : ''}`} aria-pressed={d.paises.includes(p)}
                        onClick={() => poner({ paises: d.paises.includes(p) ? (d.paises.length > 1 ? d.paises.filter(x => x !== p) : d.paises) : [...d.paises, p] })}>
                  {NOMBRE_PAIS[p] || p}
                </button>
              ))}
            </div>
            <span className="field-hint">Público amplio (Advantage+): Meta encuentra a quién mostrarle. Ubicaciones automáticas.</span>
          </div>
          <div className="meta-conjuntos">
            <span>Conjuntos de anuncios</span>
            {conjuntos.map((c, i) => (
              <div key={i} className="meta-conjunto">
                <input value={c.nombre} onChange={e => ponerConjunto(i, { nombre: e.target.value })} placeholder={`Conjunto ${i + 1}`} aria-label={`Nombre del conjunto ${i + 1}`} />
                {conjuntos.length > 1 && <button type="button" className="icon-btn" onClick={() => poner({ conjuntos: conjuntos.filter((_, j) => j !== i) })} aria-label="Quitar conjunto"><Icon name="x" /></button>}
              </div>
            ))}
            {conjuntos.length < 10 && (
              <button type="button" className="btn btn-outline btn-sm meta-agregar" onClick={() => poner({ conjuntos: [...conjuntos, { id: null, nombre: `Conjunto ${conjuntos.length + 1}`, presupuesto: null }] })}>
                <Icon name="plus" /> Agregar conjunto
              </button>
            )}
          </div>
        </>
      ) : <CampaniaExistente clienteId={clienteId} conexion={conexion} d={d} poner={poner} />}

      {conjuntos.length > 1 && (
        <div className="meta-reparto">
          <span>Cómo se reparten los anuncios</span>
          <div className="segmentado" role="radiogroup" aria-label="Reparto">
            <button type="button" role="radio" aria-checked={cfg.reparto === 'todos'} className={cfg.reparto === 'todos' ? 'active' : ''} onClick={() => ponerCfg({ reparto: 'todos' })}>Todos en cada conjunto</button>
            <button type="button" role="radio" aria-checked={cfg.reparto === 'repartir'} className={cfg.reparto === 'repartir' ? 'active' : ''} onClick={() => ponerCfg({ reparto: 'repartir' })}>Repartidos uno por uno</button>
          </div>
        </div>
      )}

      <div className="meta-opciones-finales">
        <label className="meta-check">
          <input type="checkbox" checked={cfg.mejorasApagadas} onChange={e => ponerCfg({ mejorasApagadas: e.target.checked })} />
          <span><strong>Mejoras de Meta apagadas</strong><small>Meta no retoca tus imágenes, no cambia tus textos ni les agrega música.</small></span>
        </label>
        <div className="segmentado" role="radiogroup" aria-label="Estado al lanzar">
          <button type="button" role="radio" aria-checked={cfg.activo} className={cfg.activo ? 'active is-on' : ''} onClick={() => ponerCfg({ activo: true })}>Publicar activos</button>
          <button type="button" role="radio" aria-checked={!cfg.activo} className={!cfg.activo ? 'active' : ''} onClick={() => ponerCfg({ activo: false })}>Dejar pausados</button>
        </div>
      </div>
    </div>
  );
}

function CampaniaExistente({ clienteId, conexion, d, poner }) {
  const campanias = useApi(`/clientes/${clienteId}/meta-ads/campanias-existentes`);
  const conjuntos = useApi(d.campaniaId ? `/clientes/${clienteId}/meta-ads/campanias-existentes/${d.campaniaId}/conjuntos` : null);
  const lista = campanias.data?.campanias || [];
  const camp = lista.find(c => c.id === d.campaniaId);
  const existentes = conjuntos.data?.conjuntos || [];
  const elegidos = new Set(d.conjuntos.filter(c => c.id).map(c => c.id));
  const nuevos = d.conjuntos.map((c, i) => [c, i]).filter(([c]) => !c.id);

  // El modelo para copiar: el primero, si no se eligió.
  useEffect(() => {
    if (existentes.length && !d.modeloConjuntoId) poner({ modeloConjuntoId: existentes[0].id });
  }, [existentes, d.modeloConjuntoId, poner]);

  if (campanias.error && !campanias.data) return <ErrorCarga error={campanias.error} onReintentar={campanias.reload} compacto />;
  if (!campanias.data) return <TablaCargando filas={3} columnas={2} />;
  if (!lista.length) return <Empty icono="target" titulo="No hay campañas activas o pausadas">Elegí “Campaña nueva”.</Empty>;

  const alternar = (a) => poner({ conjuntos: elegidos.has(a.id) ? d.conjuntos.filter(c => c.id !== a.id) : [...d.conjuntos, { id: a.id, nombre: a.nombre, presupuesto: null }] });
  return (
    <>
      <label>
        Campaña
        <select value={d.campaniaId || ''} onChange={e => { const c = lista.find(x => x.id === e.target.value); poner({ campaniaId: c?.id || null, campaniaNombre: c?.nombre || '', conjuntos: [], modeloConjuntoId: null }); }}>
          <option value="">Elegí una campaña…</option>
          {lista.map(c => <option key={c.id} value={c.id}>{c.nombre}{c.estado === 'ACTIVE' ? '' : ' (pausada)'}</option>)}
        </select>
        {camp && <span className="field-hint">{camp.cbo ? `Presupuesto de campaña: ${camp.presupuestoDiario ? `${dinero(camp.presupuestoDiario, conexion.moneda)} por día` : 'total'}.` : 'Presupuesto en cada conjunto.'}</span>}
      </label>
      {d.campaniaId && (
        <div className="meta-conjuntos">
          <span>Conjuntos donde van los anuncios</span>
          {conjuntos.error && !conjuntos.data ? <ErrorCarga error={conjuntos.error} onReintentar={conjuntos.reload} compacto />
            : !conjuntos.data ? <TablaCargando filas={2} columnas={2} />
              : existentes.map(a => (
                <label key={a.id} className="meta-check">
                  <input type="checkbox" checked={elegidos.has(a.id)} onChange={() => alternar(a)} />
                  <span><strong>{a.nombre}</strong><small>{a.estado === 'ACTIVE' ? 'Activo' : 'Pausado'}{a.presupuestoDiario ? ` · ${dinero(a.presupuestoDiario, conexion.moneda)} por día` : ''}</small></span>
                </label>
              ))}
          {nuevos.map(([c, i]) => (
            <div key={i} className="meta-conjunto">
              <input value={c.nombre} onChange={e => poner({ conjuntos: d.conjuntos.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)) })} placeholder="Nombre del conjunto nuevo" aria-label="Nombre del conjunto nuevo" />
              {camp && !camp.cbo && (
                <input type="number" min="1" step="0.01" value={c.presupuesto ?? ''} placeholder={`Presupuesto diario (${conexion.moneda})`} aria-label="Presupuesto diario del conjunto"
                       onChange={e => poner({ conjuntos: d.conjuntos.map((x, j) => (j === i ? { ...x, presupuesto: e.target.value } : x)) })} />
              )}
              <button type="button" className="icon-btn" onClick={() => poner({ conjuntos: d.conjuntos.filter((_, j) => j !== i) })} aria-label="Quitar conjunto"><Icon name="x" /></button>
            </div>
          ))}
          {existentes.length > 0 && d.conjuntos.length < 10 && (
            <button type="button" className="btn btn-outline btn-sm meta-agregar" onClick={() => poner({ conjuntos: [...d.conjuntos, { id: null, nombre: `Conjunto nuevo ${nuevos.length + 1}`, presupuesto: null }] })}>
              <Icon name="plus" /> Conjunto nuevo
            </button>
          )}
          {nuevos.length > 0 && existentes.length > 0 && (
            <label>
              Los conjuntos nuevos copian el público y la optimización de
              <select value={d.modeloConjuntoId || ''} onChange={e => poner({ modeloConjuntoId: e.target.value })}>
                {existentes.map(a => <option key={a.id} value={a.id}>{a.nombre}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
    </>
  );
}

// ── Resultado de un lanzamiento ─────────────────────────────────────────────

const ESTADOS = {
  borrador: ['Borrador', 'neutral'],
  lanzando: ['Publicando', 'info'],
  lanzado: ['Lanzado', 'success'],
  parcial: ['Lanzado con errores', 'warning'],
  error: ['No se pudo lanzar', 'danger'],
  interrumpido: ['Se cortó', 'warning'],
};
const PASOS = { campania: 'Campaña', conjunto: 'Conjunto', creativo: 'Creativo', anuncio: 'Anuncio' };

function Resultado({ l, clienteId, abrir }) {
  const avisar = useAvisarMeta();
  const navigate = useNavigate();
  const [ocupado, setOcupado] = useState(false);
  const [et, tono] = ESTADOS[l.estado] || [l.estado, 'neutral'];
  const r = l.resultado || {};
  const anuncios = Object.keys(r.anuncios || {}).length;
  const errores = r.errores || [];
  const pct = l.total ? Math.round((l.hechos / l.total) * 100) : 0;

  const hacer = async (path, despues) => {
    setOcupado(true);
    try { const x = await api(`/clientes/${clienteId}/meta-ads/lanzamientos/${l.id}/${path}`, { method: 'POST' }); avisar(x); despues?.(x); } catch (err) { avisar(err); }
    setOcupado(false);
  };

  return (
    <div className="card meta-resultado">
      <div className="meta-resultado-head">
        <div>
          <span className={`badge badge-${tono}`}>{et}</span>
          <h2>{l.nombre}</h2>
          <small className="muted">{l.lanzadoPor ? `Lanzado por ${l.lanzadoPor}` : ''}</small>
        </div>
        <div className="meta-resultado-acciones">
          {r.campaniaId && <a className="btn btn-outline" href={l.adsManager} target="_blank" rel="noreferrer"><Icon name="externalLink" /> Ver en Meta</a>}
          {['parcial', 'error', 'interrumpido'].includes(l.estado) && (
            <button type="button" className="btn btn-primary" disabled={ocupado} onClick={() => hacer('lanzar')}><Icon name="refresh" /> Reintentar lo que faltó</button>
          )}
          <button type="button" className="btn btn-outline" disabled={ocupado} onClick={() => hacer('duplicar', x => abrir(x.id))}><Icon name="copy" /> Duplicar y editar</button>
          <button type="button" className="btn btn-outline" onClick={() => abrir(null)}><Icon name="plus" /> Nuevo</button>
        </div>
      </div>

      <div className="meta-progreso" role="progressbar" aria-valuemin={0} aria-valuemax={l.total} aria-valuenow={l.hechos}>
        <span style={{ width: `${pct}%` }} className={l.estado === 'lanzando' ? 'is-vivo' : ''} />
      </div>
      <p className="meta-progreso-texto">
        {l.estado === 'lanzando' ? 'Creando en Meta… ' : ''}
        <strong>{l.hechos}</strong> de {l.total} pasos · <strong>{anuncios}</strong> {plural(anuncios, 'anuncio creado', 'anuncios creados')}
        {errores.length > 0 && <> · <span className="meta-error-texto">{errores.length} {plural(errores.length, 'error', 'errores')}</span></>}
      </p>
      {l.estado === 'interrumpido' && <div className="alert alert-warning">El lanzamiento se cortó (se reinició el servidor). Tocá “Reintentar lo que faltó”: sigue desde donde quedó, sin duplicar nada.</div>}
      {l.estado === 'lanzado' && (
        <div className="alert alert-info">
          Listo. Meta revisa los anuncios (suele tardar unos minutos) y {l.config?.activo === false ? 'quedan pausados hasta que los actives' : 'empiezan a circular solos'}.
          {' '}<button type="button" className="meta-link" onClick={() => navigate('/meta-ads')}>Ver en Campañas</button>
        </div>
      )}
      {errores.length > 0 && (
        <ul className="meta-errores">
          {errores.map((e, i) => (
            <li key={i}><Icon name="alertTriangle" /> <strong>{PASOS[e.paso] || e.paso}{e.nombre ? ` «${e.nombre}»` : ''}:</strong> {e.mensaje}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── Borradores e historial ──────────────────────────────────────────────────

function partes(iso) {
  if (!iso) return { dia: '-', hora: '' };
  const d = new Date(iso);
  return {
    dia: d.toLocaleDateString('es-AR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }),
    hora: d.toLocaleTimeString('es-AR', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' }),
  };
}

function Historial({ clienteId, historial, abrir, actual }) {
  const avisar = useAvisarMeta();
  const confirmar = useConfirm();
  const { data, error, reload } = historial;
  const lista = data?.lanzamientos || [];
  const borrar = async (l) => {
    if (!(await confirmar({ titulo: '¿Eliminar el borrador?', mensaje: `«${l.nombre}» se borra.` }))) return;
    try { avisar(await api(`/clientes/${clienteId}/meta-ads/lanzamientos/${l.id}/eliminar`, { method: 'POST' })); if (actual === l.id) abrir(null); reload(); } catch (err) { avisar(err); }
  };
  const duplicar = async (l) => {
    try { const r = await api(`/clientes/${clienteId}/meta-ads/lanzamientos/${l.id}/duplicar`, { method: 'POST' }); avisar(r); abrir(r.id); } catch (err) { avisar(err); }
  };

  return (
    <section className="meta-historial">
      <h2>Borradores e historial</h2>
      <div className="card">
        {error && !data ? <ErrorCarga error={error} onReintentar={reload} />
          : !data ? <TablaCargando filas={3} columnas={5} />
            : !lista.length ? <Empty icono="rocket" titulo="Todavía no lanzaste nada">Lo que guardes o lances desde acá queda en esta lista.</Empty>
              : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr><th>Lanzamiento</th><th>Estado</th><th className="col-num">Avance</th><th>Fecha</th><th><span className="sr-only">Acciones</span></th></tr>
                    </thead>
                    <tbody>
                      {lista.map((l) => {
                        const [et, tono] = ESTADOS[l.estado] || [l.estado, 'neutral'];
                        const f = partes(l.lanzadoEn || l.actualizadoEn || l.creadoEn);
                        return (
                          <tr key={l.id} className={actual === l.id ? 'is-actual' : ''}>
                            <td><button type="button" className="meta-link" onClick={() => abrir(l.id)}>{l.nombre}</button></td>
                            <td><span className={`badge badge-${tono}`}>{et}</span></td>
                            <td className="col-num">{l.estado === 'borrador' ? '—' : `${l.hechos}/${l.total}`}{l.errores ? <span className="meta-error-texto"> · {l.errores} {plural(l.errores, 'error', 'errores')}</span> : ''}</td>
                            <td><CeldaFecha dia={f.dia} hora={f.hora} /></td>
                            <td>
                              <div className="cell-actions">
                                <button type="button" className="icon-btn" onClick={() => duplicar(l)} title="Duplicar" aria-label={`Duplicar ${l.nombre}`}><Icon name="copy" /></button>
                                {l.estado === 'borrador' && <button type="button" className="icon-btn danger" onClick={() => borrar(l)} title="Eliminar" aria-label={`Eliminar ${l.nombre}`}><Icon name="trash" /></button>}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
      </div>
    </section>
  );
}
