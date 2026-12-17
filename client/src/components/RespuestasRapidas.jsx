import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Modal from './Modal.jsx';
import Icon from './Icon.jsx';
import { useAvisar } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { api } from '../lib/api.js';

// Respuestas rápidas del chat, como las de WhatsApp Business: con "/" al principio de la
// respuesta aparece el menú y al elegir una, su mensaje queda en la caja para revisarlo y mandarlo.
// Meta no da por API las que el negocio ya tenía en la app del celular: se pegan en "Importar".
// La lista se pide la primera vez que se usa y queda en memoria por Cliente (cambiar de chat no la vuelve a pedir).
const cache = new Map();
const MAX_ATAJO = 25;
const MAX_MENSAJE = 2000;
const MAX_MENU = 30;

export function limpiarAtajo(valor) {
  return String(valor ?? '').trim().replace(/^\/+/, '').replace(/\s+/g, '').toLowerCase().slice(0, MAX_ATAJO);
}

// rutaCliente = '/clientes/:id'. cargar() la pide solo si no está en memoria.
export function useRespuestasRapidas(rutaCliente) {
  const [lista, setLista] = useState(() => cache.get(rutaCliente) || null);

  const recargar = useCallback(async () => {
    const r = await api(`${rutaCliente}/respuestas-rapidas`);
    cache.set(rutaCliente, r.rows || []);
    setLista(r.rows || []);
  }, [rutaCliente]);

  const cargar = useCallback(() => {
    if (cache.has(rutaCliente)) {
      setLista(cache.get(rutaCliente));
      return;
    }
    cache.set(rutaCliente, []);
    recargar().catch(() => cache.delete(rutaCliente));
  }, [rutaCliente, recargar]);

  return { lista, cargar, recargar };
}

// "/hor" → las que empiezan con "hor", después las que lo tienen en el atajo o en el mensaje.
export function filtrarRespuestasRapidas(lista, filtro) {
  const f = filtro.toLowerCase();
  if (!f) return lista.slice(0, MAX_MENU);
  const empiezan = lista.filter(r => r.atajo.toLowerCase().startsWith(f));
  const contienen = lista.filter(r => !r.atajo.toLowerCase().startsWith(f) && (r.atajo.toLowerCase().includes(f) || r.mensaje.toLowerCase().includes(f)));
  return [...empiezan, ...contienen].slice(0, MAX_MENU);
}

// El menú arriba de la caja de respuesta (lo abre y lo maneja con el teclado el Composer).
export function MenuRespuestasRapidas({ opciones, indice, cargando, onElegir, onAdministrar }) {
  return (
    <div className="rr-menu" role="listbox" aria-label="Respuestas rápidas">
      <div className="rr-menu-titulo">
        <Icon name="zap" /> Respuestas rápidas
        <button type="button" className="rr-menu-admin" onMouseDown={e => { e.preventDefault(); onAdministrar(); }}>Administrar</button>
      </div>
      {cargando ? <div className="rr-menu-vacio">Buscando tus respuestas…</div>
        : opciones.length === 0 ? (
          <div className="rr-menu-vacio">
            No hay respuestas con ese atajo. <button type="button" className="rr-menu-admin" onMouseDown={e => { e.preventDefault(); onAdministrar(); }}>Cargá una</button>
          </div>
        ) : opciones.map((r, i) => (
          <button key={r.id} type="button" role="option" aria-selected={i === indice} className={`rr-menu-item${i === indice ? ' is-activa' : ''}`}
                  onMouseDown={e => { e.preventDefault(); onElegir(r); }}
                  ref={el => { if (el && i === indice) el.scrollIntoView({ block: 'nearest' }); }}>
            <span className="rr-atajo">/{r.atajo}</span>
            <span className="rr-mensaje">{r.mensaje}</span>
          </button>
        ))}
      <div className="rr-menu-teclas"><kbd>↑</kbd><kbd>↓</kbd> elegir · <kbd>Enter</kbd> usar · <kbd>Esc</kbd> cerrar</div>
    </div>
  );
}

// "/atajo" en una línea y el mensaje en las siguientes (o en la misma, después del atajo), como se ven en la app.
export function parsearRespuestasRapidas(texto) {
  const respuestas = [];
  let actual = null;
  for (const linea of String(texto || '').replace(/\r/g, '').split('\n')) {
    const m = /^\s*\/(\S+)\s*(.*)$/.exec(linea);
    if (m) {
      if (actual) respuestas.push(actual);
      actual = { atajo: limpiarAtajo(m[1]), lineas: m[2] ? [m[2]] : [] };
    } else if (actual) {
      actual.lineas.push(linea);
    }
  }
  if (actual) respuestas.push(actual);
  return respuestas
    .map(r => ({ atajo: r.atajo, mensaje: r.lineas.join('\n').trim().slice(0, MAX_MENSAJE) }))
    .filter(r => r.atajo && r.mensaje);
}

// Alta, edición, borrado e importación. `rutaCliente` = '/clientes/:id'. Va al body (portal): el Composer es un <form>
// y un Enter adentro del modal no tiene que mandar el mensaje del chat.
export function RespuestasRapidasModal({ open, onClose, rutaCliente, lista, onCambio }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const [busqueda, setBusqueda] = useState('');
  const [edicion, setEdicion] = useState(null);
  const [importando, setImportando] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const filas = useMemo(() => filtrarRespuestasRapidas(lista || [], busqueda.trim()).concat(busqueda.trim() ? [] : (lista || []).slice(MAX_MENU)), [lista, busqueda]);
  const aImportar = useMemo(() => (importando === null ? [] : parsearRespuestasRapidas(importando)), [importando]);

  useEffect(() => {
    if (!open) {
      setEdicion(null);
      setImportando(null);
      setBusqueda('');
    }
  }, [open]);

  const guardar = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (guardando) return;
    setGuardando(true);
    try {
      const ruta = edicion.id ? `${rutaCliente}/respuestas-rapidas/${edicion.id}` : `${rutaCliente}/respuestas-rapidas`;
      avisar(await api(ruta, { method: 'POST', body: { atajo: edicion.atajo, mensaje: edicion.mensaje } }));
      setEdicion(null);
      await onCambio();
    } catch (err) { avisar(err); }
    setGuardando(false);
  };

  const borrar = async (r) => {
    if (!(await confirmar({ titulo: '¿Borrar la respuesta rápida?', mensaje: `/${r.atajo} deja de aparecer en el chat.`, boton: 'Borrar' }))) return;
    try {
      avisar(await api(`${rutaCliente}/respuestas-rapidas/${r.id}/borrar`, { method: 'POST' }));
      await onCambio();
    } catch (err) { avisar(err); }
  };

  const importar = async () => {
    if (guardando || !aImportar.length) return;
    setGuardando(true);
    try {
      avisar(await api(`${rutaCliente}/respuestas-rapidas/importar`, { method: 'POST', body: { respuestas: aImportar } }));
      setImportando(null);
      await onCambio();
    } catch (err) { avisar(err); }
    setGuardando(false);
  };

  return (
    createPortal(<Modal open={open} onClose={onClose} wide className="rr-modal">
      <h3><Icon name="zap" /> Respuestas rápidas</h3>
      <p className="page-hint">
        Escribí <kbd>/</kbd> al principio de tu respuesta en el chat y elegí una, como en WhatsApp Business. Las que ya tenías en la app
        del celular no se pueden traer solas (Meta no las comparte): copialas y pegalas en <strong>Importar</strong>.
      </p>

      {edicion ? (
        <form className="rr-form" onSubmit={guardar}>
          <label>
            Atajo
            <span className="rr-atajo-campo">
              <span>/</span>
              <input value={edicion.atajo} maxLength={MAX_ATAJO} required autoFocus placeholder="horarios"
                     onChange={e => setEdicion({ ...edicion, atajo: limpiarAtajo(e.target.value) })} />
            </span>
            <span className="field-hint">Sin espacios. Es lo que escribís después de la barra.</span>
          </label>
          <label>
            Mensaje
            <textarea rows={6} maxLength={MAX_MENSAJE} required value={edicion.mensaje}
                      onChange={e => setEdicion({ ...edicion, mensaje: e.target.value })}
                      placeholder="Hola! Salimos todos los días a las 21 hs desde la terminal…" />
            <span className="field-hint">{edicion.mensaje.length}/{MAX_MENSAJE}</span>
          </label>
          <div className="modal-actions">
            <button type="button" className="btn btn-outline" onClick={() => setEdicion(null)}>Cancelar</button>
            <button type="submit" className="btn btn-primary" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </form>
      ) : importando !== null ? (
        <div className="rr-form">
          <label>
            Pegá tus respuestas
            <textarea rows={10} value={importando} autoFocus onChange={e => setImportando(e.target.value)}
                      placeholder={'/hola\nHola! Gracias por escribirnos, en qué te ayudamos?\n\n/horarios\nSalimos todos los días a las 21 hs.'} />
            <span className="field-hint">
              Cada una empieza con <strong>/atajo</strong> en su línea y abajo el mensaje. Las de un atajo que ya existe no se pisan.
              {aImportar.length > 0 && <> · Encontramos <strong>{aImportar.length}</strong></>}
            </span>
          </label>
          <div className="modal-actions">
            <button type="button" className="btn btn-outline" onClick={() => setImportando(null)}>Cancelar</button>
            <button type="button" className="btn btn-primary" disabled={guardando || !aImportar.length} onClick={importar}>
              {guardando ? 'Cargando…' : `Cargar ${aImportar.length || ''}`.trim()}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="rr-barra">
            <input type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar por atajo o mensaje" aria-label="Buscar respuestas rápidas" />
            <button type="button" className="btn btn-outline" onClick={() => setImportando('')}><Icon name="upload" /> Importar</button>
            <button type="button" className="btn btn-primary" onClick={() => setEdicion({ atajo: '', mensaje: '' })}><Icon name="plus" /> Nueva</button>
          </div>
          {lista === null ? <div className="rr-menu-vacio">Buscando tus respuestas…</div>
            : filas.length === 0 ? (
              <div className="rr-menu-vacio">{busqueda ? 'Ninguna coincide con la búsqueda.' : 'Todavía no cargaste respuestas rápidas.'}</div>
            ) : (
              <div className="rr-lista">
                {filas.map(r => (
                  <div key={r.id} className="rr-fila">
                    <div className="rr-fila-texto">
                      <span className="rr-atajo">/{r.atajo}</span>
                      <span className="rr-mensaje">{r.mensaje}</span>
                    </div>
                    <button type="button" className="icon-btn" title="Editar" onClick={() => setEdicion({ id: r.id, atajo: r.atajo, mensaje: r.mensaje })}><Icon name="edit" /></button>
                    <button type="button" className="icon-btn" title="Borrar" onClick={() => borrar(r)}><Icon name="trash" /></button>
                  </div>
                ))}
              </div>
            )}
          <div className="modal-actions">
            <button type="button" className="btn btn-outline" onClick={onClose}>Cerrar</button>
          </div>
        </>
      )}
    </Modal>, document.body)
  );
}
