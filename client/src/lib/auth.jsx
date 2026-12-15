import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from './api.js';
import { nivelDe, primeraPantalla, VER, EDITAR } from './permisos.js';
import { useToast } from '../components/Toasts.jsx';

const AuthContext = createContext(null);

const SIN_SESION = { cargando: false, usuario: null, clienteActivo: null, shopifyPendiente: false, instalacion: null };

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
          instalacion: data.instalacion ?? null,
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
    setSesion({ cargando: false, usuario: data.usuario, clienteActivo: null, shopifyPendiente: Boolean(data.shopifyPendiente), instalacion: data.instalacion ?? null });
  }, []);

  // usuario: el nombre de usuario o el email (los usuarios viejos entran con el email).
  const login = useCallback(async (usuario, password) => {
    const data = await api('/login', { method: 'POST', body: { usuario, password } });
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

  // Vuelve a pedir la sesión (cambiaron los perfiles o los permisos de este usuario).
  const refrescarSesion = useCallback(async () => {
    try {
      const data = await api('/sesion');
      setSesion(s => (data.usuario ? { ...s, usuario: data.usuario, clienteActivo: data.clienteActivo ?? null, shopifyPendiente: Boolean(data.shopifyPendiente), instalacion: data.instalacion ?? null } : SIN_SESION));
    } catch { /* sin red: queda la que había */ }
  }, []);

  // Un 403 por permisos: puede que el perfil haya cambiado recién.
  useEffect(() => {
    window.addEventListener('portal:sin-permiso', refrescarSesion);
    return () => window.removeEventListener('portal:sin-permiso', refrescarSesion);
  }, [refrescarSesion]);

  const clienteId = sesion.usuario
    ? (sesion.usuario.rol === 'admin' ? sesion.clienteActivo : sesion.usuario.clienteId) ?? null
    : null;
  // null = acceso total (admin o usuario sin perfil).
  const permisos = sesion.usuario && sesion.usuario.rol !== 'admin' ? sesion.usuario.permisos ?? null : null;

  return (
    <AuthContext.Provider value={{ ...sesion, clienteId, permisos, login, iniciar, logout, elegirCliente, actualizarUsuario, refrescarSesion }}>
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

// Qué puede hacer el usuario en una sección: { nivel, ver, editar }.
export function usePermiso(modulo) {
  const { permisos } = useContext(AuthContext);
  const nivel = nivelDe(permisos, modulo);
  return { nivel, ver: nivel >= VER, editar: nivel >= EDITAR };
}

// Adónde va cada usuario al entrar.
export function inicioDe(usuario, shopifyPendiente, clienteActivo = null) {
  if (!usuario) return '/login';
  if (usuario.rol === 'admin') return clienteActivo ? '/dashboard' : '/admin/clientes';
  const permisos = usuario.permisos ?? null;
  // Vino desde el link de instalación de Shopify: se lo lleva a terminar la conexión.
  if (shopifyPendiente && nivelDe(permisos, 'integraciones') >= EDITAR) return '/integraciones';
  return primeraPantalla(permisos);
}
