import { useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { useAvisar } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { api } from '../lib/api.js';
import { achicarImagen } from '../lib/imagen.js';

// Zona para la foto del usuario (redonda) y el logo del negocio (cuadrado): vista
// previa, arrastrar y soltar o elegir el archivo, y "Sacar". `ruta` es la de la API
// (POST sube, DELETE saca); `alCambiar(respuesta)` recibe la versión nueva.
export default function SubirImagen({ ruta, url, vacio, redonda = false, nombre, alCambiar }) {
  const input = useRef(null);
  const [subiendo, setSubiendo] = useState(false);
  const [encima, setEncima] = useState(false);
  const avisar = useAvisar();
  const confirmar = useConfirm();

  const subir = async archivo => {
    if (!archivo || subiendo) return;
    setSubiendo(true);
    try {
      const blob = await achicarImagen(archivo, { recortar: redonda });
      const form = new FormData();
      form.append('imagen', blob, blob.type === 'image/webp' ? 'imagen.webp' : 'imagen.png');
      const r = await api(ruta, { method: 'POST', body: form });
      avisar(r);
      alCambiar?.(r);
    } catch (err) {
      avisar(err);
    } finally {
      setSubiendo(false);
    }
  };

  const sacar = async () => {
    const ok = await confirmar({ titulo: `¿Sacar ${nombre}?`, mensaje: 'Vuelven a mostrarse las iniciales.', boton: 'Sacar' });
    if (!ok) return;
    setSubiendo(true);
    try {
      const r = await api(ruta, { method: 'DELETE' });
      avisar(r);
      alCambiar?.(r);
    } catch (err) {
      avisar(err);
    } finally {
      setSubiendo(false);
    }
  };

  const soltar = e => {
    e.preventDefault();
    setEncima(false);
    subir(e.dataTransfer.files?.[0]);
  };

  return (
    <div className={`subir-imagen ${encima ? 'is-encima' : ''} ${subiendo ? 'is-cargando' : ''}`}
         onDragOver={e => { e.preventDefault(); setEncima(true); }}
         onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setEncima(false); }}
         onDrop={soltar}>
      <button type="button" className={`subir-imagen-vista ${redonda ? 'is-redonda' : ''}`} disabled={subiendo}
              onClick={() => input.current?.click()} aria-label={url ? `Cambiar ${nombre}` : `Subir ${nombre}`}>
        {url ? <img src={url} alt="" /> : vacio}
        <span className="subir-imagen-capa" aria-hidden="true">
          {subiendo ? <span className="subir-imagen-girando" /> : <Icon name="camera" />}
        </span>
      </button>

      <div className="subir-imagen-texto">
        <strong>{subiendo ? 'Subiendo…' : url ? 'Así se ve hoy' : `Todavía no cargaste ${nombre}`}</strong>
        <span>Arrastrala acá o elegila de tu compu.</span>
        <div className="subir-imagen-acciones">
          <input ref={input} type="file" className="subir-imagen-archivo" tabIndex={-1} aria-hidden="true"
                 accept="image/png,image/jpeg,image/webp"
                 onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; subir(f); }} />
          <button type="button" className="btn btn-primary" disabled={subiendo} onClick={() => input.current?.click()}>
            <Icon name="upload" /> {url ? 'Cambiar imagen' : 'Elegir imagen'}
          </button>
          {url && (
            <button type="button" className="btn btn-outline" disabled={subiendo} onClick={sacar}>
              <Icon name="trash" /> Sacar
            </button>
          )}
        </div>
        <small>PNG, JPG o WebP · se achica sola</small>
      </div>
    </div>
  );
}
