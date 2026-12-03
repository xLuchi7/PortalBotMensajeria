// Datos del Dashboard para el fake-server: cliente 1 con Shopify + Meta, cliente 2 sin nada.
function datos(clienteId, { desde, hasta }) {
  const dias = Math.max(1, Math.round((new Date(hasta) - new Date(desde)) / 86400000) + 1);
  const previoDesde = new Date(new Date(desde).getTime() - dias * 86400000).toISOString().slice(0, 10);
  const base = {
    rango: { desde, hasta, previoDesde }, sincronizando: { shopify: false, meta: false, mercadoPago: false },
    cotizacion: { moneda: 'UYU', valor: 40.2, fija: false, completando: false, sinCotizacion: [] },
    avisos: clienteId === 1 ? ['sinCosto'] : [], config: { comisionPct: 5.9, comisionFija: 0, envioPorOrden: 4, costoProductoPct: 40, costosFijosMes: 600, cotizacionUsd: null },
    oauth: { meta: true, mercadoPago: true }, productos: [], canales: [], campanias: [], mediosMp: [],
  };
  if (clienteId !== 1) {
    const cero = { ventas: 0, ordenes: 0, ganancia: 0 };
    return { ...base, shopify: null, meta: null, mercadoPago: null, totales: { actual: cero, previo: cero }, serie: [] };
  }
  const k = dias / 7;
  const t = (f = 1) => {
    const ventas = 4820 * k * f, ordenes = Math.round(38 * k * f), inversion = 610 * k * f;
    const impuestos = ventas * 0.09, costoProductos = ventas * 0.36, costoEnvios = ordenes * 4, comisiones = ventas * 0.059, costosFijos = 140 * k;
    const ganancia = ventas - impuestos - costoProductos - costoEnvios - comisiones - inversion - costosFijos;
    const contrib = ventas - impuestos - costoProductos - costoEnvios - comisiones;
    return {
      ventas, ordenes, inversion, impuestos, costoProductos, costoEnvios, comisiones, comisionesMp: 0, comisionesOtros: comisiones, costosFijos, ganancia,
      margen: ganancia / ventas, roas: ventas / inversion, roasEquilibrio: ventas / contrib, cpa: inversion / ordenes, ticket: ventas / ordenes,
      ventasNetas: ventas * 0.86, unidades: ordenes * 2, ventasWhatsapp: ventas * 0.22, ordenesWhatsapp: Math.round(ordenes * 0.2), descuentos: ventas * 0.04,
      reembolsado: 85 * f, canceladas: 2, reembolsadas: 1, envioCobrado: ordenes * 3, impresiones: 98000 * k, clics: 2100 * k, ctr: 0.0214, cpc: 0.29, cpm: 6.2,
      comprasMeta: 31, roasMeta: 6.1, valorComprasMeta: 3700, conversaciones: 74, costoConversacion: 8.2,
      conversionTienda: ordenes / (2100 * k),
    };
  };
  const serie = Array.from({ length: dias }, (_, i) => {
    const fecha = new Date(new Date(desde).getTime() + i * 86400000).toISOString().slice(0, 10);
    const f = 0.7 + 0.6 * Math.abs(Math.sin(i * 1.3));
    const ventas = 690 * f, inversion = 87 * (0.9 + 0.2 * Math.cos(i));
    return { fecha, ventas, inversion, ganancia: ventas * 0.42 - inversion, ordenes: Math.round(5.4 * f), ordenesWhatsapp: Math.round(f), roas: ventas / inversion, roasEquilibrio: 2.1, ticket: 127, unidades: 11 };
  });
  return {
    ...base,
    shopify: { nombreTienda: 'luces-del-sur', ordenes: 1240, ultimaSync: new Date(Date.now() - 6 * 60000).toISOString(), ultimoError: null, primeraFecha: '2025-12-01' },
    meta: { estado: 'ok', adAccountId: '123', nombreCuenta: 'Luces del Sur', moneda: 'USD', ultimaSync: new Date(Date.now() - 20 * 60000).toISOString() },
    mercadoPago: null,
    totales: { actual: t(1), previo: t(0.86) },
    serie,
    productos: [
      { titulo: 'Estaca Solar Premium x4 - 8 LEDs cálidas', unidades: 41, ventas: 1980 * k, margen: 0.46, costo: 900 },
      { titulo: 'Guirnalda LED 10 m', unidades: 28, ventas: 1210 * k, margen: 0.38, costo: 700 },
      { titulo: 'Farol colgante vintage', unidades: 9, ventas: 640 * k, margen: 0.12, costo: 560 },
    ],
    canales: [{ canal: 'web', ventas: 3100 * k, ordenes: 25 }, { canal: 'whatsapp', ventas: 1060 * k, ordenes: 8 }, { canal: 'instagram', ventas: 660 * k, ordenes: 5 }],
    campanias: [{ id: 'c1', nombre: 'Navidad · Estacas solares', gasto: 410 * k, impresiones: 61000, ctr: 0.024, compras: 21, roas: 6.8, conversaciones: 50, costoConversacion: 8.2 }],
  };
}
module.exports = { datos };
