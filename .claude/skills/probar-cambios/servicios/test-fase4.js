// Fase 4: tareaService (lease + paralelo) y sync de Shopify con huella, con DB y Shopify falsos.
const ROOT = 'D:/Mis Proyectos/Portal_Mensajeria';
const path = require('path');
process.env.SESSION_SECRET = 'x'.repeat(40);
let ok = true;
const check = (c, m, x) => { console.log(c ? 'OK  ' : 'FAIL', m, c ? '' : JSON.stringify(x ?? '')); if (!c) ok = false; };
const stub = (rel, exports) => { const id = require.resolve(path.join(ROOT, rel)); require.cache[id] = { id, filename: id, loaded: true, exports }; };

// ── DB falsa ──
const leases = new Map(); // nombre -> { instancia, hasta }
const articulos = new Map(); // variantId -> { hash, stock, activo, guardados }
let guardarLlamadas = 0;
let sinProcTarea = false;
let procViejo = false;
const ejecutar = async (proc, params = {}) => {
  const p = Object.fromEntries(Object.entries(params).map(([k, [, v]]) => [k, v]));
  if (proc === 'dbo.usp_Tarea_Tomar') {
    if (sinProcTarea) throw new Error("Could not find stored procedure 'dbo.usp_Tarea_Tomar'.");
    const l = leases.get(p.nombre);
    const ahora = Date.now();
    if (!l || l.hasta < ahora || l.instancia === p.instancia) leases.set(p.nombre, { instancia: p.instancia, hasta: ahora + p.segundos * 1000 });
    return { recordset: [{ tomada: leases.get(p.nombre).instancia === p.instancia }] };
  }
  if (proc === 'dbo.usp_Portal_ShopifyHashes') return { recordset: [...articulos.entries()].filter(([, a]) => a.hash).map(([variantId, a]) => ({ variantId, hash: a.hash, stock: a.stock, activo: a.activo })) };
  if (proc === 'dbo.usp_Portal_ShopifyArticuloGuardar') {
    if (procViejo && 'hash' in p) throw new Error('Procedure or function usp_Portal_ShopifyArticuloGuardar has too many arguments specified.');
    guardarLlamadas++;
    const creado = !articulos.has(p.variantId);
    articulos.set(p.variantId, { hash: p.hash ?? null, stock: p.stock, activo: p.activo });
    return { recordset: [{ id: 1, creado }] };
  }
  if (proc === 'dbo.usp_Portal_ShopifyArticulosDesactivar') return { recordset: [{ desactivados: 0 }] };
  return { recordset: [], recordsets: [[]] };
};
stub('src/services/db.js', { sql: require(ROOT + '/node_modules/mssql'), ejecutar, getPool: async () => ({}) });

// ── Shopify falso: 3 variantes de 1 producto ──
let stockV2 = 5;
const producto = { id: 'gid://shopify/Product/1', title: 'Remera', status: 'ACTIVE', updatedAt: '2026-12-01T10:00:00Z', media: { nodes: [] }, collections: { nodes: [] } };
const variantes = () => [1, 2, 3].map(i => ({
  id: `gid://shopify/ProductVariant/${i}`, title: `Talle ${i}`, sku: `R${i}`, price: '1000.00', inventoryQuantity: i === 2 ? stockV2 : 3,
  updatedAt: '2026-12-01T10:00:00Z', inventoryItem: { id: `gid://shopify/InventoryItem/${i}`, tracked: true }, product: { id: producto.id }, media: { nodes: [] },
}));
stub('src/services/shopifyClient.js', {
  graphql: async (clienteId, q) => {
    if (q.includes('productVariantsCount')) return { productVariantsCount: { count: 3 } };
    if (q.includes('productVariants(')) return { productVariants: { nodes: variantes(), pageInfo: { hasNextPage: false } } };
    if (q.includes('nodes(ids:')) return { nodes: [producto] };
    throw new Error('query inesperada: ' + q.slice(0, 80));
  },
  obtenerConexion: async () => null,
  marcarSync: async () => {},
  gid: (t, id) => `gid://shopify/${t}/${id}`,
  listarConexionesActivas: async () => [],
});
stub('src/services/shopifyAppService.js', { obtenerApp: async () => null });
stub('src/services/shopifyOAuthService.js', { baseUrl: () => null, registrarWebhooks: async () => {} });

(async () => {
  // tareaService
  const tareas = require(ROOT + '/src/services/tareaService.js');
  let corridas = 0;
  check(await tareas.conLease('x', 60, async () => { corridas++; }) === true && corridas === 1, 'toma el lease y corre');
  check(await tareas.conLease('x', 60, async () => { corridas++; }) === true && corridas === 2, 'la misma instancia lo renueva');
  leases.set('y', { instancia: 'otra', hasta: Date.now() + 60000 });
  check(await tareas.conLease('y', 60, async () => { corridas++; }) === false && corridas === 2, 'si lo tiene otra instancia, no corre');
  leases.set('y', { instancia: 'otra', hasta: Date.now() - 1 });
  check(await tareas.conLease('y', 60, async () => { corridas++; }) === true && corridas === 3, 'lease vencido: lo toma');
  let error = null;
  try { await tareas.conLease('z', 60, async () => { throw new Error('boom'); }); } catch (e) { error = e; }
  check(error?.message === 'boom', 'el error de la tarea sube');
  let max = 0; let activos = 0; const hechos = [];
  await tareas.enParalelo([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    activos++; max = Math.max(max, activos);
    try {
      await new Promise(r => setTimeout(r, 20));
      if (n === 4) throw new Error('falla uno');
      hechos.push(n);
    } finally { activos--; }
  });
  check(max === 3 && hechos.length === 6, 'enParalelo: tope 3 y un error no corta', { max, hechos });
  await tareas.enParalelo([], 3, async () => {});
  check(true, 'enParalelo con lista vacía');
  check(tareas.PARALELO === 3, 'TAREAS_PARALELO por defecto = 3');

  // Shopify: 1ª vuelta guarda todo; 2ª no escribe nada; cambia stock de 1 → solo esa.
  const sync = require(ROOT + '/src/services/shopifySyncService.js');
  let p = await sync.sincronizarTodo(1, {});
  check(guardarLlamadas === 3 && p.creados === 3 && !p.sinCambios, '1ª vuelta: guarda las 3', p);
  p = await sync.sincronizarTodo(1, {});
  check(guardarLlamadas === 3 && p.sinCambios === 3, '2ª vuelta: no reescribe nada', p);
  stockV2 = 9;
  p = await sync.sincronizarTodo(1, {});
  check(guardarLlamadas === 4 && p.sinCambios === 2 && p.actualizados === 1, 'cambió el stock de una: solo esa', p);
  articulos.get('gid://shopify/ProductVariant/1').activo = false; // desactivada localmente
  p = await sync.sincronizarTodo(1, {});
  check(guardarLlamadas === 5 && p.actualizados === 1, 'activo distinto en la base: se reescribe', p);
  articulos.get('gid://shopify/ProductVariant/3').stock = 0; // stock local distinto
  p = await sync.sincronizarTodo(1, {});
  check(guardarLlamadas === 6 && p.actualizados === 1, 'stock distinto en la base: se reescribe', p);

  // Procedure viejo (sin @hash): sigue funcionando sin huella.
  procViejo = true;
  stockV2 = 1;
  p = await sync.sincronizarTodo(1, {});
  check(p.actualizados >= 1 && !(p.errores?.length), 'procedure viejo: guarda sin huella', p);

  console.log(ok ? 'TODO OK' : 'HAY FALLAS');
})().catch(e => { console.error('ERROR', e); process.exit(1); });
