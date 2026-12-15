import { useCallback, useEffect, useRef, useState } from 'react';

// Llamadas a la API del portal (/api/...). El servidor responde
// { ok, tipo, mensaje, ... }; si ok es false (o el status no es 2xx) se tira
// un ApiError con el mensaje listo para mostrar en un toast.
export class ApiError extends Error {
  constructor(mensaje, status, data) {
    super(mensaje);
    this.status = status;
    this.data = data;
  }
}

// Varios 403 juntos (una pantalla pide varias cosas) → una sola vuelta a pedir la sesión.
let sinPermisoReloj = null;
function avisarSinPermiso() {
  clearTimeout(sinPermisoReloj);
  sinPermisoReloj = setTimeout(() => window.dispatchEvent(new Event('portal:sin-permiso')), 300);
}

export async function api(path, { method = 'GET', body, signal } = {}) {
  // X-Requested-With: el servidor lo exige en todo lo que no sea GET. Otro sitio no
  // puede mandarlo sin permiso CORS, así que corta los pedidos falsificados (CSRF).
  const opts = { method, credentials: 'same-origin', headers: { Accept: 'application/json', 'X-Requested-With': 'portal' }, signal };
  if (body instanceof FormData) {
    opts.body = body;
  } else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(`/api${path}`, opts);
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError('Sin Conexión Con El Servidor, Probá De Nuevo', 0, null);
  }
  const data = await res.json().catch(() => null);
  // Si se abortó mientras se leía el body, json() falla y data queda null: no es
  // una respuesta válida, es un pedido cancelado (si no, pisaría datos más nuevos).
  if (signal?.aborted) throw new DOMException('Pedido cancelado', 'AbortError');
  // Sesión vencida: AuthProvider escucha esto y manda al login.
  if (res.status === 401 && path !== '/login') window.dispatchEvent(new Event('portal:sesion-vencida'));
  // Sin permiso del perfil: AuthProvider vuelve a pedir la sesión (quizás le cambiaron el perfil).
  if (res.status === 403 && data?.sinPermiso) avisarSinPermiso();
  if (!res.ok || (data && data.ok === false)) {
    throw new ApiError((data && data.mensaje) || 'Ocurrió Un Error, Probá De Nuevo', res.status, data);
  }
  return data;
}

// Carga datos para una página. Mientras recarga (cambio de página, filtro o
// reload()) conserva lo anterior en pantalla, así no parpadea.
export function useApi(path) {
  // `de`: el path de donde vino `data`, para saber si es de otra consulta (otro período).
  const [state, setState] = useState({ data: null, de: null, error: null, loading: Boolean(path) });
  const [tick, setTick] = useState(0);
  const pathRef = useRef(path);

  useEffect(() => {
    const cambioDeRecurso = pathRef.current?.split('?')[0] !== path?.split('?')[0];
    pathRef.current = path;
    if (!path) {
      setState({ data: null, de: null, error: null, loading: false });
      return undefined;
    }
    const ctrl = new AbortController();
    setState(s => ({ data: cambioDeRecurso ? null : s.data, de: cambioDeRecurso ? null : s.de, error: null, loading: true }));
    api(path, { signal: ctrl.signal })
      // Una respuesta de un pedido ya reemplazado por otro más nuevo no se aplica.
      .then(data => { if (!ctrl.signal.aborted) setState({ data, de: path, error: null, loading: false }); })
      .catch(err => {
        if (err.name !== 'AbortError' && !ctrl.signal.aborted) setState(s => ({ ...s, error: err, loading: false }));
      });
    return () => ctrl.abort();
  }, [path, tick]);

  const reload = useCallback(() => setTick(t => t + 1), []);
  const setData = useCallback(fn => setState(s => ({ ...s, data: typeof fn === 'function' ? fn(s.data) : fn })), []);
  // `cambiando`: se está pidiendo otra consulta del mismo recurso (otro período, otro
  // filtro) y en pantalla siguen los datos viejos. Un reload de la misma no cuenta.
  const cambiando = state.loading && state.data != null && state.de !== path;
  // `cambiaEn('dias')`: si lo que cambió es ese parámetro (el período rehace toda la
  // vista: carga de pantalla entera; un filtro o una página, solo la tabla).
  const cambiaEn = nombre => cambiando && parametro(state.de, nombre) !== parametro(path, nombre);
  return { data: state.data, error: state.error, loading: state.loading, cambiando, cambiaEn, reload, setData };
}

const parametro = (path, nombre) => new URLSearchParams(path?.split('?')[1] || '').get(nombre);
