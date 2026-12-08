'use strict';

const dependencia = (m) => Object.assign(new Error(m), { code: 'DEPENDENCIA' });

// Cliente del tramo payments -> orders, con su propio token de servicio.
function crearOrdersClient({ baseUrl, token, timeoutMs = 3000 }) {
  async function llamar(ruta, opts = {}, requestId) {
    try {
      return await fetch(`${baseUrl}${ruta}`, {
        ...opts,
        // x-request-id viaja al siguiente servicio para poder seguir la petición en los logs.
        headers: { 'x-service-token': token, ...(requestId ? { 'x-request-id': requestId } : {}), ...(opts.headers || {}) },
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (err) {
      throw dependencia(`orders: ${err.name}`);
    }
  }
  return {
    async pedido(id, requestId) {
      const res = await llamar(`/internal/orders/${encodeURIComponent(id)}`, {}, requestId);
      if (res.status === 404) return null;
      if (!res.ok) throw dependencia(`orders respondió ${res.status}`);
      return res.json();
    },
    async marcarPagado(id, pagoId, monto, requestId) {
      const res = await llamar(`/internal/orders/${encodeURIComponent(id)}/paid`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pagoId, monto })
      }, requestId);
      if (!res.ok) throw dependencia(`orders respondió ${res.status}`);
      return res.json();
    }
  };
}

module.exports = { crearOrdersClient };
