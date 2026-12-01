'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp, EMPAQUE_ECOLOGICO, desgloseIva } = require('../src/app');
const { repoMemoria, inventoryFalso, clientsFalso, mailerFalso, P1, P2, P3 } = require('./helpers/fakes');

const TOK = { gateway: 'token-prueba-gateway-orders-01', payments: 'token-prueba-payments-orders-1', graphql: 'token-prueba-graphql-orders-01' };

function nueva(opts = {}) {
  const repo = repoMemoria();
  const inventory = inventoryFalso(opts);
  const mailer = mailerFalso();
  const app = buildApp({ repo, inventory, clients: clientsFalso(opts), mailer, serviceTokens: TOK });
  const como = (quien, extra) => (o) =>
    app.inject({ ...o, headers: { 'x-service-token': TOK[quien], ...extra, ...(o.headers || {}) } });
  const rol = (id, r) => como('gateway', { 'x-user-id': id, 'x-user-role': r });
  return {
    repo, inventory, mailer,
    cli1: rol('cli-1', 'cliente'), cli2: rol('cli-2', 'cliente'), cli3: rol('cli-3', 'cliente'),
    admin: rol('admin-1', 'admin'), dueno: rol('dueno-1', 'dueno'), cajero: rol('cajero-1', 'cajero'), despacho: rol('desp-1', 'despacho'),
    payments: como('payments', {})
  };
}

const PEDIDO = { items: [{ productoId: P1, cantidad: 2 }], direccionId: 'dir-cli-1-a' };
const crear = (s, clave = 'clave-0001', body = PEDIDO, quien = 'cli1') =>
  s[quien]({ method: 'POST', url: '/orders', payload: body, headers: { 'idempotency-key': clave } });
async function pagar(s, id) {
  const total = s.repo.pedidos.get(id).total;
  return s.payments({ method: 'POST', url: `/internal/orders/${id}/paid`, payload: { pagoId: `pago-${id.slice(0, 8)}`, monto: total } });
}

test('Crear pedido en Maipú: totales del servidor, despacho gratis y reserva de stock', async () => {
  const s = nueva();
  const r = await crear(s);
  assert.equal(r.statusCode, 201);
  const p = r.json();
  assert.equal(p.subtotal, 8990 * 2);
  assert.equal(p.envio, 0, 'el despacho dentro de la zona es gratuito');
  assert.equal(p.total, 8990 * 2 + EMPAQUE_ECOLOGICO);
  assert.equal(p.estado, 'pendiente_pago');
  assert.equal(s.inventory.stock.get(P1), 3);
  assert.equal(p.clienteId, undefined, 'el cliente no recibe ids internos');
});

test('Dirección fuera del radio de 3 km (Providencia) -> 422 sin reservar stock', async () => {
  const s = nueva();
  const r = await crear(s, 'clave-fuera-1', { items: [{ productoId: P1, cantidad: 1 }], direccionId: 'dir-cli-2-a' }, 'cli2');
  assert.equal(r.statusCode, 422);
  assert.equal(s.inventory.stock.get(P1), 5);
});

test('La comuna se compara sin tildes ni mayúsculas (Maipu = Maipú)', async () => {
  const s = nueva();
  const r = await crear(s, 'clave-maipu-3', { items: [{ productoId: P1, cantidad: 1 }], direccionId: 'dir-cli-3-a' }, 'cli3');
  assert.equal(r.statusCode, 201);
});

test('Producto en oferta: se cobra el precio de oferta', async () => {
  const s = nueva();
  const r = await crear(s, 'clave-oferta-1', { items: [{ productoId: P3, cantidad: 2 }], direccionId: 'dir-cli-1-a' });
  assert.equal(r.json().items[0].precioUnitario, 4990);
});

test('Idempotencia: el mismo pedido con la misma clave no se duplica', async () => {
  const s = nueva();
  const a = await crear(s);
  const b = await crear(s);
  assert.equal(b.statusCode, 200);
  assert.equal(b.headers['idempotent-replay'], 'true');
  assert.equal(b.json().id, a.json().id);
  assert.equal(s.repo.pedidos.size, 1);
  assert.equal(s.inventory.stock.get(P1), 3, 'no reserva dos veces');
});

test('Misma clave con otro contenido -> 422; sin clave -> 400; precio del navegador -> 400', async () => {
  const s = nueva();
  await crear(s);
  assert.equal((await crear(s, 'clave-0001', { items: [{ productoId: P1, cantidad: 1 }], direccionId: 'dir-cli-1-a' })).statusCode, 422);
  assert.equal((await s.cli1({ method: 'POST', url: '/orders', payload: PEDIDO })).statusCode, 400);
  assert.equal((await crear(s, 'clave-precio', { items: [{ productoId: P1, cantidad: 1, precio: 1 }], direccionId: 'dir-cli-1-a', total: 1 })).statusCode, 400);
});

test('Sin stock: 409 y se liberan las reservas parciales', async () => {
  const s = nueva();
  const r = await crear(s, 'clave-stock', { items: [{ productoId: P1, cantidad: 2 }, { productoId: P2, cantidad: 3 }], direccionId: 'dir-cli-1-a' });
  assert.equal(r.statusCode, 409);
  assert.equal(s.inventory.stock.get(P1), 5);
  assert.equal(s.repo.pedidos.size, 0);
});

test('Pedido ajeno responde 404 sin datos; los funcionarios lo ven', async () => {
  const s = nueva();
  const id = (await crear(s)).json().id;
  const ajeno = await s.cli2({ method: 'GET', url: `/orders/${id}` });
  assert.equal(ajeno.statusCode, 404);
  assert.equal(ajeno.json().items, undefined);
  assert.equal((await s.admin({ method: 'GET', url: `/orders/${id}` })).json().clienteId, 'cli-1');
  assert.equal((await s.cajero({ method: 'GET', url: `/orders/${id}` })).statusCode, 200);
  assert.equal((await s.cli2({ method: 'GET', url: '/orders' })).json().length, 0);
});

test('Anulación (RF3): exige motivo, guarda quién y por qué, y recupera stock', async () => {
  const s = nueva();
  const id = (await crear(s)).json().id;
  assert.equal((await s.cli1({ method: 'POST', url: `/orders/${id}/cancel`, payload: {} })).statusCode, 400, 'sin motivo');
  const c = await s.cli1({ method: 'POST', url: `/orders/${id}/cancel`, payload: { motivo: 'Me equivoqué de dirección' } });
  assert.equal(c.statusCode, 200);
  assert.equal(c.json().estado, 'cancelado');
  assert.equal(c.json().anulacion.motivo, 'Me equivoqué de dirección');
  assert.equal(c.json().anulacion.reembolso, 'no_aplica');
  assert.equal(s.inventory.stock.get(P1), 5);
});

test('Anular un pedido pagado: reembolso pendiente y boleta anulada; en preparación ya no se puede', async () => {
  const s = nueva();
  const id = (await crear(s)).json().id;
  await pagar(s, id);
  const c = await s.cli1({ method: 'POST', url: `/orders/${id}/cancel`, payload: { motivo: 'Ya no lo necesito' } });
  assert.equal(c.json().anulacion.reembolso, 'pendiente');
  assert.equal(c.json().boleta.estado, 'anulada');
  const id2 = (await crear(s, 'clave-0002')).json().id;
  await pagar(s, id2);
  await s.despacho({ method: 'PATCH', url: `/orders/${id2}/status`, payload: { estado: 'en_preparacion' } });
  assert.equal((await s.cli1({ method: 'POST', url: `/orders/${id2}/cancel`, payload: { motivo: 'Tarda mucho' } })).statusCode, 409);
});

test('Venta y boleta (RF4, RF8): al pagar se asocia a la caja web y se envía la boleta con folio correlativo', async () => {
  const s = nueva();
  const id1 = (await crear(s)).json().id;
  const id2 = (await crear(s, 'clave-0002', { items: [{ productoId: P2, cantidad: 1 }], direccionId: 'dir-cli-1-a' })).json().id;
  const r1 = await pagar(s, id1);
  await pagar(s, id2);
  assert.equal(r1.json().estado, 'pagado');
  assert.deepEqual([r1.json().venta.caja, r1.json().venta.cajero], ['CAJA-WEB-01', 'cajero-virtual']);
  assert.deepEqual(s.mailer.enviados.map((e) => e.folio), [1, 2]);
  assert.equal(s.mailer.enviados[0].correo, 'cli-1@correo-prueba.cl');
  const b = (await s.cli1({ method: 'GET', url: `/orders/${id1}/boleta` })).json();
  assert.equal(b.total, s.repo.pedidos.get(id1).total);
  assert.deepEqual({ neto: b.neto, iva: b.iva }, (({ neto, iva }) => ({ neto, iva }))(desgloseIva(b.total)));
  assert.equal(b.envio_correo, 'enviada');
  assert.equal((await s.cli2({ method: 'GET', url: `/orders/${id1}/boleta` })).statusCode, 404, 'boleta ajena');
  const html = await s.cli1({ method: 'GET', url: `/orders/${id1}/boleta?formato=html` });
  assert.match(html.headers['content-type'], /text\/html/);
  assert.match(html.body, /Boleta electrónica N° 1/);
});

test('Si el correo falla, el pago se confirma igual y el cajero puede reenviar la boleta', async () => {
  const s = nueva({ correoCaido: true });
  const id = (await crear(s)).json().id;
  const r = await pagar(s, id);
  assert.equal(r.json().estado, 'pagado');
  assert.equal(s.repo.pedidos.get(id).boleta.envio, 'pendiente');
  assert.equal((await s.cli1({ method: 'POST', url: `/orders/${id}/boleta/resend` })).statusCode, 403, 'el cliente no reenvía');
  assert.equal((await s.cajero({ method: 'POST', url: `/orders/${id}/boleta/resend` })).statusCode, 503);
});

test('Reporte de ventas (RF9): solo dueño o admin; excluye anuladas y agrupa por día y producto', async () => {
  const s = nueva();
  const id1 = (await crear(s)).json().id;
  const id2 = (await crear(s, 'clave-0002', { items: [{ productoId: P2, cantidad: 1 }], direccionId: 'dir-cli-1-a' })).json().id;
  await pagar(s, id1);
  await pagar(s, id2);
  await s.cli1({ method: 'POST', url: `/orders/${id2}/cancel`, payload: { motivo: 'Pedido duplicado' } });
  const hoy = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const r = await s.dueno({ method: 'GET', url: `/reports/sales?desde=${hoy}&hasta=${hoy}` });
  assert.equal(r.statusCode, 200);
  const rep = r.json();
  assert.equal(rep.cantidadVentas, 1);
  assert.equal(rep.totalVendido, s.repo.pedidos.get(id1).total);
  assert.equal(rep.anuladas.cantidad, 1);
  assert.equal(rep.porProducto[0].nombre, 'Dragon Roll');
  assert.equal((await s.cajero({ method: 'GET', url: `/reports/sales?desde=${hoy}&hasta=${hoy}` })).statusCode, 403);
  assert.equal((await s.dueno({ method: 'GET', url: '/reports/sales?desde=2026-12-31&hasta=2026-01-01' })).statusCode, 400);
});

test('Despacho (RF13): cola en orden de pago, impresión de la orden y transiciones permitidas', async () => {
  const s = nueva();
  const a = (await crear(s)).json().id;
  const b = (await crear(s, 'clave-0002', { items: [{ productoId: P2, cantidad: 1 }], direccionId: 'dir-cli-1-a' })).json().id;
  await crear(s, 'clave-0003', { items: [{ productoId: P3, cantidad: 1 }], direccionId: 'dir-cli-1-a' }); // sin pagar: no aparece
  await pagar(s, a);
  await pagar(s, b);
  const cola = (await s.despacho({ method: 'GET', url: '/dispatch/orders' })).json();
  assert.deepEqual(cola.map((x) => x.id), [a, b]);
  assert.equal(cola[0].turno, 1);
  const impresa = await s.despacho({ method: 'GET', url: `/dispatch/orders/${a}/print` });
  assert.match(impresa.headers['content-type'], /text\/html/);
  assert.match(impresa.body, /Orden de despacho/);
  assert.match(impresa.body, /Av\. Pajaritos 2100/);
  assert.equal((await s.cli1({ method: 'GET', url: '/dispatch/orders' })).statusCode, 403);
  // despacho mueve el pedido; no puede anularlo
  assert.equal((await s.despacho({ method: 'PATCH', url: `/orders/${a}/status`, payload: { estado: 'en_preparacion' } })).statusCode, 200);
  assert.equal((await s.despacho({ method: 'PATCH', url: `/orders/${a}/status`, payload: { estado: 'cancelado', motivo: 'Sin insumos' } })).statusCode, 403);
  assert.equal((await s.admin({ method: 'PATCH', url: `/orders/${a}/status`, payload: { estado: 'cancelado' } })).statusCode, 400, 'anular exige motivo');
  assert.equal((await s.admin({ method: 'PATCH', url: `/orders/${a}/status`, payload: { estado: 'cancelado', motivo: 'Sin insumos' } })).statusCode, 200);
});

test('Ciclo de estados: transiciones inválidas 409; el cliente no cambia estados', async () => {
  const s = nueva();
  const id = (await crear(s)).json().id;
  assert.equal((await s.admin({ method: 'PATCH', url: `/orders/${id}/status`, payload: { estado: 'entregado' } })).statusCode, 409);
  assert.equal((await s.cli1({ method: 'PATCH', url: `/orders/${id}/status`, payload: { estado: 'cancelado', motivo: 'xxxxxx' } })).statusCode, 403);
});

test('Pago: monto distinto 409; aviso repetido sin efecto; el gateway no marca pagos; inventory caído 503', async () => {
  const s = nueva();
  const id = (await crear(s)).json().id;
  assert.equal((await s.payments({ method: 'POST', url: `/internal/orders/${id}/paid`, payload: { pagoId: 'pago-000000001', monto: 1 } })).statusCode, 409);
  await pagar(s, id);
  const rep = await pagar(s, id);
  assert.equal(rep.statusCode, 200);
  assert.equal(s.mailer.enviados.length, 1, 'la boleta no se emite dos veces');
  assert.equal((await s.cli1({ method: 'POST', url: `/internal/orders/${id}/paid`, payload: { pagoId: 'pago-000000001', monto: 1 } })).statusCode, 403);
  assert.equal((await crear(nueva({ caido: true }))).statusCode, 503);
});
