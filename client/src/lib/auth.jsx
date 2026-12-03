import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from './api.js';
import { useToast } from '../components/Toasts.jsx';

const AuthContext = createContext(null);

const SIN_SESION = { cargando: false, usuario: null, clienteActivo: null, shopifyPendiente: false };

// Quién está logueado. Al abrir el portal se pregunta a /api/sesion, que además
// trae el toast pendiente (los que deja el flujo de Shopify al volver).
//
// El Cliente que se está viendo NO va en la URL (/dashboard, no /clientes/3/dashboard):
// el usuario de un negocio siempre ve el suyo (usuario.clienteId) y el admin el
// que eligió, que queda guardado en su sesión (clienteActivo). Ver useClienteId().
export function AuthProvider({ children }) {
  const [sesion, setSesion] = useState({ ...SIN_SESION, cargando: true });
  const toast = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    api('/sesion')
      .then(data => {
        setSesion({
          cargando: false,
          usuario: data.usuario,
          clienteActivo: data.clienteActivo ?? null,
          shopifyPendiente: data.shopifyPendiente,
        });
        if (data.flash) toast(data.flash.type, data.flash.message);
      })
      .catch(() => setSesion(SIN_SESION));
  }, [toast]);

  // Cualquier llamada que vuelva 401 (sesión vencida) manda al login.
  useEffect(() => {
    const alVencer = () => {
      setSesion(s => (s.usuario ? { ...s, usuario: null, clienteActivo: null } : s));
      toast('warning', 'Tu Sesión Venció, Volvé A Ingresar');
      navigate('/login', { replace: true });
    };
    window.addEventListener('portal:sesion-vencida', alVencer);
    return () => window.removeEventListener('portal:sesion-vencida', alVencer);
  }, [navigate, toast]);

  // Login normal y también al activar una cuenta o recuperar la contraseña
  // (esas respuestas ya traen la sesión iniciada).
  const iniciar = useCallback(data => {
    setSesion({ cargando: false, usuario: data.usuario, clienteActivo: null, shopifyPendiente: Boolean(data.shopifyPendiente) });
  }, []);

  const login = useCallback(async (email, password) => {
    const data = await api('/login', { method: 'POST', body: { email, password } });
    iniciar(data);
    return data;
  }, [iniciar]);

  const logout = useCallback(async () => {
    await api('/logout', { method: 'POST' }).catch(() => {});
    setSesion(SIN_SESION);
    navigate('/login', { replace: true });
  }, [navigate]);

  // Admin: cambia el Cliente que está viendo (queda en la sesión del servidor,
  // así sobrevive a recargar la página y a volver de Shopify/Meta/Mercado Pago).
  const elegirCliente = useCallback(async clienteId => {
    const data = await api('/admin/cliente-activo', { method: 'POST', body: { clienteId } });
    setSesion(s => ({ ...s, clienteActivo: data.clienteActivo ?? null }));
    return data.clienteActivo ?? null;
  }, []);

  // Cambios del propio usuario sin volver a pedir la sesión (ej. la foto en Perfil).
  const actualizarUsuario = useCallback(cambios => {
    setSesion(s => (s.usuario ? { ...s, usuario: { ...s.usuario, ...cambios } } : s));
  }, []);

  const clienteId = sesion.usuario
    ? (sesion.usuario.rol === 'admin' ? sesion.clienteActivo : sesion.usuario.clienteId) ?? null
    : null;

  return (
    <AuthContext.Provider value={{ ...sesion, clienteId, login, iniciar, logout, elegirCliente, actualizarUsuario }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

// El Cliente de las pantallas del negocio (Inicio, Chats, Dashboard…). Las
// llamadas a la API siguen llevando el id explícito: /clientes/${clienteId}/...
export function useClienteId() {
  return useContext(AuthContext).clienteId;
}

// Adónde va cada usuario al entrar.
export function inicioDe(usuario, shopifyPendiente, clienteActivo = null) {
  if (!usuario) return '/login';
  if (usuario.rol === 'admin') return clienteActivo ? '/dashboard' : '/admin/clientes';
  // Vino desde el link de instalación de Shopify: se lo lleva a terminar la conexión.
  if (shopifyPendiente) return '/integraciones';
  return '/dashboard';
}
