import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { formatoGrabacion, prepararNotaVoz } from '../lib/notaVoz.js';

// Fotos, videos, audios y documentos del chat (como en WhatsApp). Los archivos los
// guarda el bot en MensajeAdjuntos; acá se muestran y se preparan para mandar.

const MB = 1024 * 1024;
export const MAX_ARCHIVO = 16 * MB;
const MAX_FOTO = 5 * MB;

// Mismo criterio que chatService.tipoAdjunto (lo que no es foto/video/audio de WhatsApp va como documento).
export function tipoArchivo(mime) {
  if (['image/jpeg', 'image/png'].includes(mime)) return 'imagen';
  if (['video/mp4', 'video/3gpp'].includes(mime)) return 'video';
  if (['audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr'].includes(mime)) return 'audio';
  return 'documento';
}

export function pesoLegible(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / MB).toFixed(1).replace('.', ',')} MB`;
}

// Foto que WhatsApp no toma (WebP, HEIC que el navegador abre, BMP…) o de más de
// 5 MB: se pasa a JPG (hasta 2560 px). GIF y SVG van como documento.
async function aJpeg(file) {
  const bmp = await createImageBitmap(file);
  const escala = Math.min(1, 2560 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * escala);
  canvas.height = Math.round(bmp.height * escala);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.86));
  if (!blob) throw new Error('sin blob');
  return new File([blob], `${(file.name || 'foto').replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg' });
}

// Archivo elegido / pegado / soltado → { archivo, tipo, url, nombre, peso }. Tira Error con el mensaje para el toast.
export async function prepararArchivo(file) {
  let archivo = file;
  const esFoto = /^image\//.test(file.type) && !/(gif|svg)/.test(file.type);
  if (esFoto && (!['image/jpeg', 'image/png'].includes(file.type) || file.size > MAX_FOTO)) {
    archivo = await aJpeg(file).catch(() => file);
  }
  if (archivo.size > MAX_ARCHIVO) throw new Error('El Archivo Pesa Más De 16 MB');
  const tipo = tipoArchivo(archivo.type);
  if (tipo === 'imagen' && archivo.size > MAX_FOTO) throw new Error('La Foto Pesa Más De 5 MB');
  return { archivo, tipo, url: URL.createObjectURL(archivo), nombre: archivo.name || 'archivo', peso: archivo.size };
}

// El epígrafe del mensaje: el bot guarda "[Foto] texto" en content.
export function textoMensaje(m) {
  if (!m.adjuntoId) return m.content;
  return String(m.content || '').replace(/^\[[^\]]*\]\s?/, '');
}

const ETIQUETA = { imagen: 'Foto', video: 'Video', audio: 'Audio', documento: 'Documento', sticker: 'Sticker' };

// El archivo dentro de la burbuja. onCarga: la foto o el video ya tienen alto (para bajar el hilo).
export function AdjuntoMensaje({ m, clienteId, onAbrirFoto, onCarga }) {
  const url = `/api/clientes/${clienteId}/adjuntos/${m.adjuntoId}`;
  const tipo = m.adjuntoTipo;
  const nombre = m.adjuntoNombre || (tipo === 'audio' ? 'Audio' : 'Archivo');

  if (!m.adjuntoDisponible) {
    return (
      <div className="adj-falta">
        <Icon name="file" />
        <span>{ETIQUETA[tipo] || 'Archivo'}{m.adjuntoNombre ? `: ${m.adjuntoNombre}` : ''}<small>No se pudo guardar el archivo{m.adjuntoTamanio ? ` (${pesoLegible(m.adjuntoTamanio)})` : ''}</small></span>
      </div>
    );
  }
  if (tipo === 'imagen' || tipo === 'sticker') {
    return (
      <button type="button" className={`adj-foto ${tipo === 'sticker' ? 'adj-sticker' : ''}`} onClick={() => onAbrirFoto(url, m.adjuntoNombre)} aria-label="Ver la foto">
        <img src={url} alt="" loading="lazy" onLoad={onCarga} />
      </button>
    );
  }
  if (tipo === 'video') {
    return <video className="adj-video" src={url} controls preload="metadata" onLoadedMetadata={onCarga} />;
  }
  if (tipo === 'audio') {
    return (
      <div className="adj-audio">
        <span className="adj-audio-icono" title={m.adjuntoNotaVoz ? 'Nota de voz' : 'Audio'}><Icon name={m.adjuntoNotaVoz ? 'mic' : 'file'} /></span>
        <audio src={url} controls preload="metadata" />
      </div>
    );
  }
  const extension = (nombre.match(/\.([a-z0-9]{1,6})$/i)?.[1] || '').toUpperCase();
  return (
    <a className="adj-doc" href={url} download={nombre}>
      <span className="adj-doc-icono"><Icon name="file" />{extension && <b>{extension}</b>}</span>
      <span className="adj-doc-info"><strong>{nombre}</strong><small>{[pesoLegible(m.adjuntoTamanio), extension].filter(Boolean).join(' · ')}</small></span>
      <Icon name="download" />
    </a>
  );
}

// Foto en grande (Escape o clic afuera cierra).
export function VisorFoto({ foto, onCerrar }) {
  useEffect(() => {
    if (!foto) return undefined;
    const tecla = e => { if (e.key === 'Escape') onCerrar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [foto, onCerrar]);
  if (!foto) return null;
  return (
    <div className="adj-visor" role="dialog" aria-label="Foto" onClick={onCerrar}>
      <img src={foto.url} alt="" onClick={e => e.stopPropagation()} />
      <div className="adj-visor-barra" onClick={e => e.stopPropagation()}>
        <a className="icon-btn" href={foto.url} download={foto.nombre || 'foto'} title="Descargar"><Icon name="download" /></a>
        <button type="button" className="icon-btn" onClick={onCerrar} title="Cerrar"><Icon name="x" /></button>
      </div>
    </div>
  );
}

// Lo que se va a mandar, arriba del campo de texto.
export function AdjuntoPrevio({ adjunto, onQuitar }) {
  return (
    <div className="adj-previo">
      {adjunto.tipo === 'imagen' ? <img src={adjunto.url} alt="" />
        : adjunto.tipo === 'video' ? <video src={adjunto.url} muted />
        : adjunto.tipo === 'audio' ? <audio src={adjunto.url} controls />
        : <span className="adj-doc-icono"><Icon name="file" /></span>}
      <span className="adj-previo-info">
        <strong>{adjunto.nombre}</strong>
        <small>
          {pesoLegible(adjunto.peso)}
          {adjunto.tipo === 'audio' ? ' · El texto que escribas sale en otro mensaje' : ' · Lo que escribas va como epígrafe'}
        </small>
      </span>
      <button type="button" className="icon-btn icon-btn-sm" title="Quitar el archivo" onClick={onQuitar}><Icon name="x" /></button>
    </div>
  );
}

// Grabar una nota de voz: se ve el tiempo, se cancela o se manda.
// onListo({ archivo, notaVoz: true }) con el audio ya en OGG (o MP4 en Safari).
export function GrabadorVoz({ onListo, onCancelar, onError }) {
  const [segundos, setSegundos] = useState(0);
  const grabador = useRef(null);
  const partes = useRef([]);
  const mandar = useRef(false);

  useEffect(() => {
    let cancelado = false;
    let stream = null;
    let reloj = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
        if (cancelado) { stream.getTracks().forEach(t => t.stop()); return; }
        const mime = formatoGrabacion();
        const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
        rec.ondataavailable = e => { if (e.data.size) partes.current.push(e.data); };
        rec.onstop = async () => {
          stream.getTracks().forEach(t => t.stop());
          if (!mandar.current) return;
          try {
            const nota = await prepararNotaVoz(new Blob(partes.current, { type: rec.mimeType || mime || 'audio/webm' }));
            onListo(new File([nota.blob], nota.nombre, { type: nota.mime }));
          } catch {
            onError('No Se Pudo Preparar La Nota De Voz');
          }
        };
        rec.start(1000);
        grabador.current = rec;
        const inicio = Date.now();
        reloj = setInterval(() => {
          const s = Math.floor((Date.now() - inicio) / 1000);
          setSegundos(s);
          if (s >= 15 * 60) terminar(true); // tope: 15 minutos
        }, 250);
      } catch {
        onError('Permití El Micrófono En El Navegador Para Grabar');
      }
    })();
    return () => {
      cancelado = true;
      clearInterval(reloj);
      if (grabador.current?.state === 'recording') { mandar.current = false; grabador.current.stop(); }
      else stream?.getTracks().forEach(t => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const terminar = (enviar) => {
    mandar.current = enviar;
    if (grabador.current?.state === 'recording') grabador.current.stop();
    if (!enviar) onCancelar();
  };

  return (
    <div className="adj-grabando" role="status">
      <button type="button" className="icon-btn" title="Descartar" onClick={() => terminar(false)}><Icon name="trash" /></button>
      <span className="adj-grabando-punto" aria-hidden="true" />
      <span className="adj-grabando-tiempo">{Math.floor(segundos / 60)}:{String(segundos % 60).padStart(2, '0')}</span>
      <span className="adj-grabando-texto">Grabando nota de voz…</span>
      <button type="button" className="btn btn-primary" onClick={() => terminar(true)} disabled={segundos < 1}><Icon name="send" /> Enviar</button>
    </div>
  );
}
