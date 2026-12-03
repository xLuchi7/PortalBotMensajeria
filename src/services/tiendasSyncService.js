const tiendas = require('./tiendaService');
const tiendanube = require('./tiendanubeService');
const mercadoLibre = require('./mercadoLibreService');
const { conLease, enParalelo, PARALELO } = require('./tareaService');

// Tarea periódica de Tiendanube y Mercado Libre (una instancia a la vez, con lease):
// cada 30 min trae los pedidos nuevos (respaldo de los webhooks / notificaciones),
// renueva el token de Mercado Libre antes de que venza y las preguntas sin
// responder; una vez por día rehace el catálogo completo.

const CADA_MS = 30 * 60 * 1000;
const CATALOGO_CADA_MS = 24 * 3600 * 1000;
const LEASE_S = 25 * 60;

const servicios = { tiendanube, mercadolibre: mercadoLibre };
const enCurso = new Set(); // `${clienteId}:${plataforma}`

// Todo lo de una conexión. `forzarCatalogo`: el botón "Sincronizar ahora".
async function sincronizar(clienteId, plataforma, { forzarCatalogo = false } = {}) {
  const clave = `${clienteId}:${plataforma}`;
  if (enCurso.has(clave)) return { enCurso: true };
  enCurso.add(clave);
  const s = servicios[plataforma];
  const resultado = {};
  try {
    const conexion = await tiendas.obtener(clienteId, plataforma);
    if (!conexion?.accessToken || conexion.estado === 'desinstalada') return { sinConexion: true };
    if (plataforma === 'mercadolibre') await mercadoLibre.mantenerToken(conexion);
    resultado.pedidos = await s.sincronizarPedidos(clienteId);
    if (plataforma === 'mercadolibre') resultado.preguntas = await mercadoLibre.sincronizarPreguntas(clienteId);
    const vieja = !conexion.ultimaSync || Date.now() - new Date(conexion.ultimaSync).getTime() > CATALOGO_CADA_MS;
    if (conexion.catalogo && (forzarCatalogo || vieja)) resultado.catalogo = await s.sincronizarCatalogo(clienteId);
    else if (forzarCatalogo || vieja) await tiendas.marcar(clienteId, plataforma, 'sync');
    else if (conexion.estado === 'error') await tiendas.marcar(clienteId, plataforma, 'estado', { estado: 'activa' });
    return resultado;
  } catch (err) {
    console.warn(`[tiendas] Sync de ${plataforma} (cliente ${clienteId}) falló:`, err.message);
    if (!err.tokenInvalido && !(err.status === 402)) {
      await tiendas.marcar(clienteId, plataforma, 'estado', { estado: 'error', ultimoError: err.message }).catch(() => {});
    }
    throw err;
  } finally {
    enCurso.delete(clave);
  }
}

async function vuelta() {
  for (const plataforma of tiendas.PLATAFORMAS) {
    if (!servicios[plataforma].disponible()) continue;
    const conexiones = (await tiendas.porPlataforma(plataforma)).filter(c => c.accessToken && c.estado !== 'desinstalada');
    await enParalelo(conexiones, PARALELO, c => sincronizar(c.clienteId, plataforma).catch(() => {}));
  }
}

function iniciarSyncPeriodica() {
  const correr = () => conLease('tiendas', LEASE_S, vuelta).catch(err => console.warn('[tiendas] Vuelta falló:', err.message));
  setTimeout(correr, 90 * 1000).unref();
  setInterval(correr, CADA_MS).unref();
}

module.exports = { sincronizar, iniciarSyncPeriodica };
