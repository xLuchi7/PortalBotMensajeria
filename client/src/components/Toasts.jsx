import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon.jsx';

const ToastContext = createContext(() => {});

// El <dialog> abierto de más arriba (el último en el DOM: Confirm va después de la página).
function dialogoArriba() {
  const abiertos = document.querySelectorAll('dialog[open]');
  return abiertos.length ? abiertos[abiertos.length - 1] : null;
}

// Un <dialog> modal va en la capa de arriba del navegador: lo que esté afuera queda
// detrás del fondo oscuro, por más z-index que tenga. Por eso la caja de avisos se
// muda adentro del modal abierto (y vuelve al body cuando se cierra). Con moveBefore
// los avisos no repiten la animación al mudarse.
function useCajaDeAvisos() {
  const [caja] = useState(() => {
    const div = document.createElement('div');
    div.className = 'toast-container';
    div.setAttribute('role', 'status');
    div.setAttribute('aria-live', 'polite');
    return div;
  });

  useEffect(() => {
    const ubicar = () => {
      const destino = dialogoArriba() || document.body;
      if (caja.parentNode === destino && caja === destino.lastChild) return;
      if (destino.moveBefore && caja.isConnected) destino.moveBefore(caja, null);
      else destino.appendChild(caja);
    };
    ubicar();
    const observador = new MutationObserver(ubicar);
    observador.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
    return () => { observador.disconnect(); caja.remove(); };
  }, [caja]);

  return caja;
}

// toast('success' | 'warning', 'Texto En Title Case'). Se cierran solos.
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const siguienteId = useRef(1);
  const caja = useCajaDeAvisos();

  const cerrar = useCallback(id => {
    setToasts(ts => ts.map(t => (t.id === id ? { ...t, saliendo: true } : t)));
    setTimeout(() => setToasts(ts => ts.filter(t => t.id !== id)), 220);
  }, []);

  const toast = useCallback((tipo, mensaje) => {
    if (!mensaje) return;
    const id = siguienteId.current++;
    const exito = tipo === 'success';
    const dialogo = dialogoArriba();
    setToasts(ts => [
      // Un "Guardado" deja viejos los errores que salieron en ese mismo modal.
      ...(exito && dialogo ? ts.filter(t => t.tipo === 'success' || t.dialogo !== dialogo) : ts),
      { id, tipo: exito ? 'success' : 'warning', mensaje, dialogo },
    ]);
    setTimeout(() => cerrar(id), 3200);
  }, [cerrar]);

  return (
    <ToastContext.Provider value={toast}>
      {children}
      {createPortal(toasts.map(t => (
        <div key={t.id} className={`toast toast-${t.tipo} ${t.saliendo ? 'toast-hide' : ''}`} onClick={() => cerrar(t.id)}>
          <div className="toast-icon"><Icon name={t.tipo === 'success' ? 'check' : 'alertTriangle'} /></div>
          <div className="toast-text">{t.mensaje}</div>
          <div className="toast-progress" />
        </div>
      )), caja)}
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

// Muestra el resultado de una respuesta de la API ({ tipo, mensaje }) o de un error.
export function useAvisar() {
  const toast = useToast();
  return useCallback((resultadoOError) => {
    if (!resultadoOError) return;
    if (resultadoOError instanceof Error) return toast('warning', resultadoOError.message);
    toast(resultadoOError.tipo || 'success', resultadoOError.mensaje);
  }, [toast]);
}
