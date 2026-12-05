import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { inicioDe, useAuth } from './lib/auth.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Activar from './pages/Activar.jsx';
import Recuperar from './pages/Recuperar.jsx';
import Clientes from './pages/Clientes.jsx';
import ClienteForm from './pages/ClienteForm.jsx';
import Usuarios from './pages/Usuarios.jsx';
import UsuarioForm from './pages/UsuarioForm.jsx';
import Bienvenida from './pages/Bienvenida.jsx';
import Chats from './pages/Chats.jsx';
import Consultas from './pages/Consultas.jsx';
import Pedidos from './pages/Pedidos.jsx';
import PedidosShopify from './pages/PedidosShopify.jsx';
import VentasBot from './pages/VentasBot.jsx';
import Ventas from './pages/Ventas.jsx';
import Carritos from './pages/Carritos.jsx';
import Envios from './pages/Envios.jsx';
import Seguimiento from './pages/Seguimiento.jsx';
import Articulos from './pages/Articulos.jsx';
import ArticuloForm from './pages/ArticuloForm.jsx';
import ConfiguracionIA from './pages/ConfiguracionIA.jsx';
import Integraciones from './pages/Integraciones.jsx';
import Plantillas from './pages/Plantillas.jsx';
import Formularios from './pages/Formularios.jsx';
import Tiendas from './pages/Tiendas.jsx';
import Campanias from './pages/Campanias.jsx';
import MetaAdsCampanias from './pages/MetaAdsCampanias.jsx';
import MetaAdsLanzador from './pages/MetaAdsLanzador.jsx';
import MetaAdsCreativos from './pages/MetaAdsCreativos.jsx';
import Logs from './pages/Logs.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Perfil from './pages/Perfil.jsx';
import Configuracion from './pages/Configuracion.jsx';
import NoEncontrada from './pages/NoEncontrada.jsx';
import { CargaRyu } from './components/ui.jsx';

function PantallaCarga() {
  return <div className="pantalla-carga"><CargaRyu grande /></div>;
}

// Páginas que requieren estar logueado (y, si `admin`, ser admin).
function Privada({ admin = false, children }) {
  const { usuario } = useAuth();
  const location = useLocation();
  if (!usuario) return <Navigate to="/login" replace state={{ desde: location.pathname + location.search + location.hash }} />;
  if (admin && usuario.rol !== 'admin') return <Navigate to="/" replace />;
  return children;
}

// Pantallas de un negocio: hace falta saber cuál. El usuario del negocio
// siempre tiene el suyo; el admin primero elige uno en Administración › Clientes.
function ConCliente({ children }) {
  const { clienteId } = useAuth();
  if (!clienteId) return <Navigate to="/admin/clientes" replace />;
  return children;
}

function Inicio() {
  const { usuario, shopifyPendiente, clienteActivo } = useAuth();
  return <Navigate to={inicioDe(usuario, shopifyPendiente, clienteActivo)} replace />;
}

// Links viejos con el Cliente en la URL (/clientes/3/chats?x=1): se pasan a la
// URL nueva (/chats?x=1). Si es admin, antes queda elegido ese Cliente.
function RedirLegado() {
  const params = useParams();
  const { search, hash } = useLocation();
  const { usuario, elegirCliente } = useAuth();
  const id = parseInt(params.clienteId, 10) || null;
  const esAdmin = usuario.rol === 'admin';
  const [listo, setListo] = useState(!esAdmin);
  const [fallo, setFallo] = useState(false);

  useEffect(() => {
    if (!esAdmin || !id) { setListo(true); return; }
    elegirCliente(id).then(() => setListo(true)).catch(() => setFallo(true));
  }, [esAdmin, id, elegirCliente]);

  if (fallo || (!esAdmin && id !== usuario.clienteId)) return <Navigate to="/" replace />;
  if (!listo) return <PantallaCarga />;
  const destino = (params['*'] || '').replace(/^mensajes\b/, 'chats').replace(/^inicio\b/, 'dashboard') || 'dashboard';
  return <Navigate to={`/${destino}${search}${hash}`} replace />;
}

// Rutas de admin que antes estaban en la raíz (/clientes, /usuarios, /logs).
function RedirAdmin({ a }) {
  const { search } = useLocation();
  return <Navigate to={`/admin/${a}${search}`} replace />;
}

function RedirEditar({ tipo, param }) {
  const params = useParams();
  return <Navigate to={`/admin/${tipo}/${params[param]}/editar`} replace />;
}

export default function App() {
  const { cargando } = useAuth();
  if (cargando) return <PantallaCarga />;

  const negocio = el => <ConCliente>{el}</ConCliente>;
  const admin = el => <Privada admin>{el}</Privada>;

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      {/* Públicas: activar la cuenta (invitación), recuperar la contraseña y el
          link de seguimiento que recibe el comprador. */}
      <Route path="/activar/:token" element={<Activar />} />
      <Route path="/recuperar" element={<Recuperar />} />
      <Route path="/recuperar/:token" element={<Activar modo="reset" />} />
      <Route path="/seguimiento/:token" element={<Seguimiento />} />
      <Route element={<Privada><Layout /></Privada>}>
        <Route index element={<Inicio />} />

        {/* Administración (solo Ryu). */}
        <Route path="admin" element={<Navigate to="/admin/clientes" replace />} />
        <Route path="admin/clientes" element={admin(<Clientes />)} />
        <Route path="admin/clientes/nuevo" element={admin(<ClienteForm />)} />
        <Route path="admin/clientes/:clienteId/editar" element={admin(<ClienteForm />)} />
        <Route path="admin/usuarios" element={admin(<Usuarios />)} />
        <Route path="admin/usuarios/nuevo" element={admin(<UsuarioForm />)} />
        <Route path="admin/usuarios/:id/editar" element={admin(<UsuarioForm />)} />
        <Route path="admin/logs" element={admin(<Logs />)} />

        {/* El negocio: sin el Cliente en la URL. */}
        {/* Inicio y Dashboard son una sola pantalla: los links viejos siguen andando. */}
        <Route path="inicio" element={<Navigate to="/dashboard" replace />} />
        <Route path="bienvenida" element={negocio(<Bienvenida />)} />
        <Route path="dashboard" element={negocio(<Dashboard />)} />
        <Route path="chats" element={negocio(<Chats key="chats" />)} />
        <Route path="mensajes" element={<Navigate to="/chats" replace />} />
        <Route path="atencion-humana" element={negocio(<Chats modo="humano" key="humano" />)} />
        <Route path="reclamos" element={negocio(<Chats modo="reclamos" key="reclamos" />)} />
        <Route path="escalamientos" element={<Navigate to="/reclamos" replace />} />
        <Route path="consultas" element={negocio(<Consultas />)} />
        {/* Pedidos que armaba el bot antes de la venta por link: fuera del menú, se llega desde Integraciones. */}
        <Route path="pedidos" element={negocio(<Pedidos />)} />
        <Route path="pedidos-shopify" element={negocio(<PedidosShopify />)} />
        <Route path="ventas" element={negocio(<Ventas />)} />
        <Route path="ventas-bot" element={negocio(<VentasBot />)} />
        <Route path="links-compra" element={<Navigate to="/ventas-bot" replace />} />
        <Route path="carritos-abandonados" element={negocio(<Carritos />)} />
        <Route path="envios" element={negocio(<Envios />)} />
        <Route path="articulos" element={negocio(<Articulos />)} />
        <Route path="articulos/nuevo" element={negocio(<ArticuloForm />)} />
        <Route path="articulos/:id/editar" element={negocio(<ArticuloForm />)} />
        <Route path="perfil" element={<Perfil />} />
        <Route path="configuracion" element={negocio(<Configuracion />)} />
        <Route path="configuracion-ia" element={negocio(<ConfiguracionIA />)} />
        <Route path="negocio" element={<Navigate to="/configuracion-ia" replace />} />
        <Route path="aprendizajes" element={<Navigate to="/configuracion-ia#aprendizajes" replace />} />
        <Route path="integraciones" element={negocio(<Integraciones />)} />
        <Route path="plantillas" element={negocio(<Plantillas />)} />
        <Route path="formularios" element={negocio(<Formularios />)} />
        <Route path="tiendas" element={negocio(<Tiendas />)} />
        <Route path="campanias" element={negocio(<Campanias />)} />
        <Route path="meta-ads" element={negocio(<MetaAdsCampanias />)} />
        <Route path="meta-ads/lanzar" element={negocio(<MetaAdsLanzador />)} />
        <Route path="meta-ads/creativos" element={negocio(<MetaAdsCreativos />)} />

        {/* Compatibilidad con los links de antes. */}
        <Route path="clientes" element={<RedirAdmin a="clientes" />} />
        <Route path="clientes/nuevo" element={<RedirAdmin a="clientes/nuevo" />} />
        <Route path="usuarios" element={<RedirAdmin a="usuarios" />} />
        <Route path="logs" element={<RedirAdmin a="logs" />} />
        <Route path="clientes/:clienteId/editar" element={<RedirEditar tipo="clientes" param="clienteId" />} />
        <Route path="usuarios/:id/editar" element={<RedirEditar tipo="usuarios" param="id" />} />
        <Route path="clientes/:clienteId/*" element={<RedirLegado />} />

        <Route path="*" element={<NoEncontrada />} />
      </Route>
    </Routes>
  );
}
