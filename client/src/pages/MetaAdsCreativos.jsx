import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import Form from '../components/Form.jsx';
import { Empty, ErrorCarga, PageHelp, useTitulo } from '../components/ui.jsx';
import { api, useApi } from '../lib/api.js';
import { useEnVivo } from '../lib/eventos.jsx';
import { plural } from '../lib/format.js';
import {
  ColaSubidas, SeccionMeta, VistaPrevia, ZonaSubida, proporcion, urlMiniatura,
  useAvisarMeta, useMetaEstado, useQuitarCreativo, useSubidaCreativos,
} from '../components/MetaAds.jsx';

// Biblioteca de creativos de Meta Ads: se suben una vez (van directo a la cuenta
// publicitaria) y se usan en todos los lanzamientos. Ver docs/FUNCIONES.md › Meta Ads.

export default function MetaAdsCreativos() {
  useTitulo('Creativos');
  const estado = useMetaEstado();
  return (
    <SeccionMeta
      icono="image" titulo="Creativos" estado={estado} volver="meta-ads"
      sub="Tu biblioteca de imágenes y videos para anuncios: subilos una vez, mirá cómo quedan y usalos en todos tus lanzamientos."
    >
      {({ conexion }) => <Biblioteca clienteId={estado.clienteId} conexion={conexion} />}
    </SeccionMeta>
  );
}

export function duracion(seg) {
  if (!seg) return '';
  const s = Math.round(Number(seg));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function Biblioteca({ clienteId, conexion }) {
  const navigate = useNavigate();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/meta-ads/creativos`);
  useEnVivo(['anuncios'], reload);
  const { cola, subir, limpiar } = useSubidaCreativos(clienteId, { onSubido: reload });
  const [elegidos, setElegidos] = useState([]);
  const [viendo, setViendo] = useState(null);
  const [renombrando, setRenombrando] = useState(null);
  const [filtro, setFiltro] = useState('todos');
  const quitar = useQuitarCreativo(clienteId, reload);

  const lista = (data?.creativos || []).filter(c => filtro === 'todos' || c.tipo === filtro);
  const alternar = id => setElegidos(e => (e.includes(id) ? e.filter(x => x !== id) : [...e, id]));
  const listos = (data?.creativos || []).filter(c => c.estado === 'listo' && elegidos.includes(c.id));

  return (
    <>
      <PageHelp titulo="¿Cómo funciona la biblioteca?">
        <ul>
          <li>Los archivos se suben directo a tu cuenta publicitaria de Meta: no ocupan lugar acá y quedan listos para usar.</li>
          <li>Los videos tardan unos minutos en procesarse en Meta. Mientras tanto aparecen como <strong>Procesando</strong>.</li>
          <li>Tocá <strong>Ver</strong> para mirar cómo queda el anuncio en Feed, Stories y Reels. Elegí varios y tocá <strong>Lanzar con estos</strong>.</li>
          <li>Medidas recomendadas: 1080×1080 (1:1) o 1080×1350 (4:5) para Feed, 1080×1920 (9:16) para Stories y Reels.</li>
        </ul>
      </PageHelp>

      <div className="meta-subir">
        <ZonaSubida onArchivos={subir} />
        <ColaSubidas cola={cola} onLimpiar={limpiar} />
      </div>

      <div className="links-toolbar meta-toolbar">
        <div className="segmentado" role="radiogroup" aria-label="Tipo">
          {[['todos', 'Todos'], ['imagen', 'Imágenes'], ['video', 'Videos']].map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={filtro === v} className={filtro === v ? 'active' : ''} onClick={() => setFiltro(v)}>{l}</button>
          ))}
        </div>
        {elegidos.length > 0 && (
          <div className="meta-seleccion">
            <span>{elegidos.length} {plural(elegidos.length, 'elegido', 'elegidos')}</span>
            <button type="button" className="btn btn-outline" onClick={() => setElegidos([])}>Desmarcar</button>
            <button type="button" className="btn btn-primary" disabled={!listos.length} onClick={() => navigate(`/meta-ads/lanzar?creativos=${listos.map(c => c.id).join(',')}`)}>
              <Icon name="rocket" /> Lanzar con estos
            </button>
          </div>
        )}
      </div>

      {error && !data ? <ErrorCarga error={error} onReintentar={reload} />
        : !data ? (
          <div className="meta-grilla">
            {Array.from({ length: 8 }, (_, i) => <div key={i} className="meta-creativo is-esqueleto"><span className="skeleton" /><span className="skeleton" /></div>)}
          </div>
        ) : !lista.length ? (
          <div className="card"><Empty icono="image" titulo="Todavía no hay creativos">Arrastrá tus imágenes y videos arriba: quedan listos para lanzar.</Empty></div>
        ) : (
          <div className="meta-grilla">
            {lista.map(c => (
              <TarjetaCreativo
                key={c.id} c={c} clienteId={clienteId} elegido={elegidos.includes(c.id)}
                onElegir={() => alternar(c.id)} onVer={() => setViendo(c)} onRenombrar={() => setRenombrando(c)} onQuitar={() => quitar(c)}
              />
            ))}
          </div>
        )}

      <Modal open={Boolean(viendo)} onClose={() => setViendo(null)} wide className="meta-modal-previa">
        {viendo && <PreviaCreativo clienteId={clienteId} c={viendo} conexion={conexion} onCerrar={() => setViendo(null)} />}
      </Modal>
      <Modal open={Boolean(renombrando)} onClose={() => setRenombrando(null)}>
        {renombrando && <Renombrar clienteId={clienteId} c={renombrando} onCerrar={() => setRenombrando(null)} onListo={reload} />}
      </Modal>
    </>
  );
}

export function TarjetaCreativo({ c, clienteId, elegido, onElegir, onVer, onRenombrar, onQuitar }) {
  const mini = urlMiniatura(clienteId, c);
  const prop = proporcion(c.ancho, c.alto);
  const listo = c.estado === 'listo';
  return (
    <div className={`meta-creativo ${elegido ? 'is-elegido' : ''} ${listo ? '' : `is-${c.estado}`}`}>
      <button type="button" className="meta-creativo-img" onClick={onElegir} aria-pressed={elegido} aria-label={`${elegido ? 'Desmarcar' : 'Elegir'} ${c.nombre}`} disabled={!listo && !elegido}>
        {mini ? <img src={mini} alt="" loading="lazy" /> : <Icon name={c.tipo === 'video' ? 'camera' : 'image'} />}
        {c.tipo === 'video' && <span className="meta-creativo-tipo"><Icon name="camera" /> {duracion(c.duracionSeg)}</span>}
        <span className="meta-creativo-check" aria-hidden="true"><Icon name="check" /></span>
        {c.estado === 'procesando' && <span className="meta-creativo-estado">Procesando en Meta…</span>}
        {c.estado === 'error' && <span className="meta-creativo-estado is-error">{c.error || 'Error'}</span>}
      </button>
      <div className="meta-creativo-pie">
        <div className="meta-creativo-datos">
          <strong title={c.nombre}>{c.nombre}</strong>
          <small>{[c.tipo === 'video' ? 'Video' : 'Imagen', prop, c.ancho && `${c.ancho}×${c.alto}`].filter(Boolean).join(' · ')}</small>
        </div>
        <div className="cell-actions">
          {onVer && <button type="button" className="icon-btn" onClick={onVer} disabled={!listo} title="Ver cómo queda" aria-label={`Ver ${c.nombre}`}><Icon name="eye" /></button>}
          {onRenombrar && <button type="button" className="icon-btn" onClick={onRenombrar} title="Cambiar nombre" aria-label={`Cambiar nombre de ${c.nombre}`}><Icon name="edit" /></button>}
          {onQuitar && <button type="button" className="icon-btn danger" onClick={onQuitar} title="Quitar de la biblioteca" aria-label={`Quitar ${c.nombre}`}><Icon name="trash" /></button>}
        </div>
      </div>
    </div>
  );
}

function PreviaCreativo({ clienteId, c, conexion, onCerrar }) {
  const [texto, setTexto] = useState('Así se ve tu anuncio. Escribí acá el texto principal para probar.');
  const [titulo, setTitulo] = useState(conexion.paginaNombre || 'Título del anuncio');
  const pedido = conexion.paginaId ? {
    item: { tipo: 'creativo', id: c.id, nombre: c.nombre },
    textos: { principales: [texto], titulos: [titulo], cta: 'SHOP_NOW', link: 'https://www.facebook.com/' },
    objetivo: 'ventas',
  } : null;
  return (
    <div className="meta-previa-modal">
      <div className="meta-previa-modal-datos">
        <h3>{c.nombre}</h3>
        <label>Texto principal<textarea rows={4} value={texto} onChange={e => setTexto(e.target.value)} /></label>
        <label>Título<input value={titulo} onChange={e => setTitulo(e.target.value)} /></label>
        <p className="field-hint">Es solo para probar: los textos de verdad se cargan en el Lanzador.</p>
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onCerrar}>Cerrar</button>
        </div>
      </div>
      <VistaPrevia clienteId={clienteId} pedido={pedido} vacio="Elegí la página de Facebook en los ajustes de la cuenta para ver la vista previa." />
    </div>
  );
}

function Renombrar({ clienteId, c, onCerrar, onListo }) {
  const avisar = useAvisarMeta();
  const [nombre, setNombre] = useState(c.nombre);
  const [guardando, setGuardando] = useState(false);
  const guardar = async () => {
    setGuardando(true);
    try { avisar(await api(`/clientes/${clienteId}/meta-ads/creativos/${c.id}/renombrar`, { method: 'POST', body: { nombre } })); onListo(); onCerrar(); } catch (err) { avisar(err); }
    setGuardando(false);
  };
  return (
    <Form onSubmit={guardar} className="meta-form">
      <h3>Cambiar nombre</h3>
      <label>Nombre<input value={nombre} onChange={e => setNombre(e.target.value)} required maxLength={200} autoFocus /></label>
      <span className="field-hint">Es el nombre que van a tener los anuncios que lo usen.</span>
      <div className="modal-actions">
        <button type="button" className="btn btn-outline" onClick={onCerrar}>Cancelar</button>
        <button type="submit" className="btn btn-primary" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </Form>
  );
}
