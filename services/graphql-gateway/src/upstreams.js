'use strict';

const dependencia = (m) => Object.assign(new Error(m), { code: 'DEPENDENCIA' });

// Cada tramo (graphql -> orders, graphql -> inventory, graphql -> clients) usa
// su propio token de servicio y un plazo máximo corto.
function crearCliente(baseUrl, token, timeoutMs, requestId) {
  return async (ruta) => {
    let res;
    try {
      // x-request-id: la misma petición del navegador se puede seguir en los logs de cada subsistema.
      const headers = { 'x-service-token': token, ...(requestId ? { 'x-request-id': requestId } : {}) };
      res = await fetch(`${baseUrl}${ruta}`, { headers, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      throw dependencia(`${baseUrl}: ${err.name}`);
    }
    if (res.status === 404) return null;
    if (!res.ok) throw dependencia(`${baseUrl} respondió ${res.status}`);
    return res.json();
  };
}

function crearServicios({ ordersUrl, inventoryUrl, clientsUrl, tokens, timeoutMs = 2000 }, requestId) {
  const orders = crearCliente(ordersUrl, tokens.orders, timeoutMs, requestId);
  const inventory = crearCliente(inventoryUrl, tokens.inventory, timeoutMs, requestId);
  const clients = crearCliente(clientsUrl, tokens.clients, timeoutMs, requestId);
  return {
    // Misma configuración, pero propagando el x-request-id de la solicitud actual.
    para: (id) => crearServicios({ ordersUrl, inventoryUrl, clientsUrl, tokens, timeoutMs }, id),
    orders: {
      pedido: (id) => orders(`/internal/orders/${encodeURIComponent(id)}`),
      pedidosDe: async (clienteId, limit, offset) =>
        (await orders(`/internal/orders?clienteId=${encodeURIComponent(clienteId)}&limit=${limit}&offset=${offset}`)) || []
    },
    inventory: { productos: async (ids) => (await inventory(`/internal/products?ids=${ids.join(',')}`)) || [] },
    clients: { cliente: (id) => clients(`/internal/clients/${encodeURIComponent(id)}`) }
  };
}

module.exports = { crearServicios };
