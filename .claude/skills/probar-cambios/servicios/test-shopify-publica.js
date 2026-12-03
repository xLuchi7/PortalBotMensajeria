const ROOT = 'D:/Mis Proyectos/Portal_Mensajeria';
const path = require('path');
process.env.SESSION_SECRET = 'x'.repeat(40);
process.env.SHOPIFY_CLIENT_ID = 'abcdefabcdefabcdef12';
process.env.SHOPIFY_CLIENT_SECRET = 'shpss_1234567890abcdef';
process.env.APP_URL = 'https://portal.test';
let ok = true; const check = (c, m, x) => { console.log(c ? 'OK  ' : 'FAIL', m, c ? '' : JSON.stringify(x ?? '')); if (!c) ok = false; };
let apps = [{ id: 1, clienteId: 3, clientId: 'propia', clientSecretEnc: null, appUrl: 'https://x' }];
let guardados = 0;
const { cifrar } = require(ROOT + '/src/services/cryptoService.js');
const id = require.resolve(path.join(ROOT, 'src/services/db.js'));
require.cache[id] = { id, filename: id, loaded: true, exports: { sql: require(ROOT + '/node_modules/mssql'), ejecutar: async (proc, p) => {
  if (proc === 'dbo.usp_Portal_ShopifyAppsListar') return { recordset: apps };
  if (proc === 'dbo.usp_Portal_ShopifyAppGuardar') { guardados++; apps = apps.filter(a => a.clienteId !== p.clienteId[1]).concat({ id: 2, clienteId: p.clienteId[1], clientId: p.clientId[1], clientSecretEnc: p.secretEnc[1], appUrl: p.appUrl[1] }); return { recordset: [] }; }
} } };
(async () => {
  const s = require(ROOT + '/src/services/shopifyAppService.js');
  const general = await s.obtenerAppDeCliente(7);
  check(general && general.clientId === 'abcdefabcdefabcdef12' && general.clientSecret === 'shpss_1234567890abcdef' && general.appUrl === 'https://portal.test', 'Cliente sin app propia: usa la pública de las variables', general);
  check((await s.obtenerAppDeCliente(3)).clientId === 'propia', 'Cliente con app propia: la sigue usando');
  await s.listarApps(); await s.listarApps();
  check(guardados === 1, 'la guarda una sola vez', guardados);
  check(s.appPorVariables(), 'appPorVariables');
  console.log(ok ? 'TODO OK' : 'HAY FALLAS');
})();
