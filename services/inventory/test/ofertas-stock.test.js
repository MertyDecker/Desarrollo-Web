'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/app');
const { crearRepoMemoria } = require('./helpers/memoryRepo');

const TOK = { gateway: 'token-prueba-gateway-inventory' };
function nueva() {
  const repo = crearRepoMemoria([{ nombre: 'California Roll', precio: 5990, stock: 3, categoria: 'rolls' }]);
  const app = buildApp({ repo, serviceTokens: TOK });
  const id = [...(repo._items?.keys?.() || [])][0];
  const como = (rol) => (o) => app.inject({ ...o, headers: { 'x-service-token': TOK.gateway, 'x-user-id': 'u-1', 'x-user-role': rol, ...(o.headers || {}) } });
  return { app, repo, id, admin: como('admin'), dueno: como('dueno'), cliente: como('cliente'), cajero: como('cajero') };
}
const BASE = { nombre: 'Promo Dragon', descripcion: '10 piezas', precio: 8990, stock: 5, categoria: 'promociones' };

test('Ofertas (RF5): el catálogo muestra precio normal, precio de oferta y enOferta', async () => {
  const s = nueva();
  const r = await s.admin({ method: 'POST', url: '/products', payload: { ...BASE, precioOferta: 7490 } });
  assert.equal(r.statusCode, 201);
  const publico = (await s.cliente({ method: 'GET', url: `/products/${r.json().id}` })).json();
  assert.deepEqual([publico.precio, publico.precioOferta, publico.enOferta], [8990, 7490, true]);
  const ofertas = (await s.cliente({ method: 'GET', url: '/products?oferta=true' })).json();
  assert.deepEqual(ofertas.map((p) => p.nombre), ['Promo Dragon']);
});

test('Una oferta mayor o igual al precio normal se rechaza; PUT sin oferta la quita', async () => {
  const s = nueva();
  assert.equal((await s.admin({ method: 'POST', url: '/products', payload: { ...BASE, precioOferta: 8990 } })).statusCode, 400);
  const id = (await s.admin({ method: 'POST', url: '/products', payload: { ...BASE, precioOferta: 7000 } })).json().id;
  const sin = await s.admin({ method: 'PUT', url: `/products/${id}`, payload: BASE });
  assert.equal(sin.json().enOferta, false);
});

test('Disponibilidad (RF7): admin y dueño actualizan el stock; cliente y cajero no', async () => {
  const s = nueva();
  const id = (await s.admin({ method: 'POST', url: '/products', payload: BASE })).json().id;
  const d = await s.dueno({ method: 'PATCH', url: `/products/${id}/stock`, payload: { stock: 0 } });
  assert.equal(d.statusCode, 200);
  assert.equal(d.json().disponible, false);
  assert.equal((await s.cliente({ method: 'PATCH', url: `/products/${id}/stock`, payload: { stock: 50 } })).statusCode, 403);
  assert.equal((await s.cajero({ method: 'PATCH', url: `/products/${id}/stock`, payload: { stock: 50 } })).statusCode, 403);
  assert.equal((await s.dueno({ method: 'PATCH', url: `/products/${id}/stock`, payload: { stock: -1 } })).statusCode, 400);
  assert.equal((await s.dueno({ method: 'DELETE', url: `/products/${id}` })).statusCode, 403, 'el dueño no da de baja productos');
});

test('S38: el panel del administrador y del dueño ve el stock; el cliente y el cajero no', async () => {
  const s = nueva();
  const adm = await s.admin({ method: 'GET', url: '/admin/products' });
  assert.equal(adm.statusCode, 200);
  assert.equal(adm.json()[0].stock, 3);
  assert.equal((await s.dueno({ method: 'GET', url: '/admin/products' })).statusCode, 200);
  assert.equal((await s.cliente({ method: 'GET', url: '/admin/products' })).statusCode, 403);
  assert.equal((await s.cajero({ method: 'GET', url: '/admin/products' })).statusCode, 403);
});
