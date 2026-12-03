import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { inicioDe, useAuth } from './lib/auth.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Clientes from './pages/Clientes.jsx';
import ClienteForm from './pages/ClienteForm.jsx';
import Usuarios from './pages/Usuarios.jsx';
import UsuarioForm from './pages/UsuarioForm.jsx';
import Chats from './pages/Chats.jsx';
import Consultas from './pages/Consultas.jsx';
import Pedidos from './pages/Pedidos.jsx';
import PedidosShopify from './pages/PedidosShopify.jsx';
import VentasBot from './pages/VentasBot.jsx';
import Carritos from './pages/Carritos.jsx';
import Envios from './pages/Envios.jsx';
import Seguimiento from './pages/Seguimiento.jsx';
import Articulos from './pages/Articulos.jsx';
import ArticuloForm from './pages/ArticuloForm.jsx';
import ConfiguracionIA from './pages/ConfiguracionIA.jsx';
import Integraciones from './pages/Integraciones.jsx';
import Logs from './pages/Logs.jsx';
import Dashboard from './pages/Dashboard.jsx';
import NoEncontrada from './pages/NoEncontrada.jsx';
import { CargaRyu } from './components/ui.jsx';

function PantallaCarga() {
  return <div className="pantalla-carga"><CargaRyu grande /></div>;
}

// Páginas que requieren estar logueado (y, si `admin`, ser admin).
function Privada({ admin = false, children }) {
  const { usuario } = useAuth();
  const location = useLocation();
  if (!usuario) return <Navigate to="/login" replace state={{ desde: location.pathname + location.search }} />;
  if (admin && usuario.rol !== 'admin') return <Navigate to="/" replace />;
  return children;
}

function Inicio() {
  const { usuario, shopifyPendiente } = useAuth();
  return <Navigate to={inicioDe(usuario, shopifyPendiente)} replace />;
}

// La página se llamaba "Mensajes": los links viejos siguen andando.
function RedirMensajes() {
  const { clienteId } = useParams();
  const { search } = useLocation();
  return <Navigate to={`/clientes/${clienteId}/chats${search}`} replace />;
}

export default function App() {
  const { cargando } = useAuth();
  if (cargando) return <PantallaCarga />;

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      {/* Público: el link de seguimiento que recibe el comprador (sin login). */}
      <Route path="/seguimiento/:token" element={<Seguimiento />} />
      <Route element={<Privada><Layout /></Privada>}>
        <Route index element={<Inicio />} />

        <Route path="clientes" element={<Privada admin><Clientes /></Privada>} />
        <Route path="clientes/nuevo" element={<Privada admin><ClienteForm /></Privada>} />
        <Route path="clientes/:clienteId/editar" element={<Privada admin><ClienteForm /></Privada>} />
        <Route path="usuarios" element={<Privada admin><Usuarios /></Privada>} />
        <Route path="usuarios/nuevo" element={<Privada admin><UsuarioForm /></Privada>} />
        <Route path="usuarios/:id/editar" element={<Privada admin><UsuarioForm /></Privada>} />
        <Route path="logs" element={<Privada admin><Logs /></Privada>} />

        <Route path="clientes/:clienteId">
          <Route index element={<Navigate to="dashboard" replace />} />
          {/* Inicio y Dashboard son una sola pantalla: los links viejos siguen andando. */}
          <Route path="inicio" element={<Navigate to="../dashboard" replace />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="chats" element={<Chats key="chats" />} />
          <Route path="mensajes" element={<RedirMensajes />} />
          <Route path="atencion-humana" element={<Chats modo="humano" key="humano" />} />
          <Route path="reclamos" element={<Chats modo="reclamos" key="reclamos" />} />
          <Route path="escalamientos" element={<Navigate to="../reclamos" replace />} />
          <Route path="consultas" element={<Consultas />} />
          {/* Pedidos que armaba el bot antes de la venta por link: fuera del menú, se llega desde Integraciones. */}
          <Route path="pedidos" element={<Pedidos />} />
          <Route path="pedidos-shopify" element={<PedidosShopify />} />
          <Route path="ventas-bot" element={<VentasBot />} />
          <Route path="links-compra" element={<Navigate to="../ventas-bot" replace />} />
          <Route path="carritos-abandonados" element={<Carritos />} />
          <Route path="envios" element={<Envios />} />
          <Route path="articulos" element={<Articulos />} />
          <Route path="articulos/nuevo" element={<ArticuloForm />} />
          <Route path="articulos/:id/editar" element={<ArticuloForm />} />
          <Route path="configuracion-ia" element={<ConfiguracionIA />} />
          <Route path="negocio" element={<Navigate to="../configuracion-ia" replace />} />
          <Route path="aprendizajes" element={<Navigate to="../configuracion-ia#aprendizajes" replace />} />
          <Route path="integraciones" element={<Integraciones />} />
        </Route>

        <Route path="*" element={<NoEncontrada />} />
      </Route>
    </Routes>
  );
}
