'use strict';

// Dobles de prueba con la misma interfaz que repo.mongo.js, upstreams.js y mailer.js.
function repoMemoria() {
  const pedidos = new Map();
  let folio = 0;
  const ok = (p) => (p ? structuredClone(p) : null);
  return {
    pedidos,
    async crear(p) {
      for (const x of pedidos.values()) {
        if (x.clienteId === p.clienteId && x.idempotencyKey === p.idempotencyKey) return { duplicado: true, pedido: ok(x) };
      }
      pedidos.set(p.id, structuredClone(p));
      return { duplicado: false };
    },
    async buscarPorId(id) { return ok(pedidos.get(id)); },
    async buscarPorClave(c, k) { return ok([...pedidos.values()].find((x) => x.clienteId === c && x.idempotencyKey === k)); },
    async listar({ clienteId, estado }) {
      return [...pedidos.values()].filter((p) => (!clienteId || p.clienteId === clienteId) && (!estado || p.estado === estado)).map(ok);
    },
    async actualizarEstado(id, desde, hacia, por, fecha) {
      const p = pedidos.get(id);
      if (!p || p.estado !== desde) return null;
      p.estado = hacia; p.historial.push({ estado: hacia, fecha, por });
      return ok(p);
    },
    async marcarPagado(id, pagoId, fecha, venta) {
      const p = pedidos.get(id);
      if (!p || p.estado !== 'pendiente_pago') return null;
      Object.assign(p, { estado: 'pagado', pagoId, venta }); p.historial.push({ estado: 'pagado', fecha, por: 'payments' });
      return ok(p);
    },
    async anular(id, desde, anulacion) {
      const p = pedidos.get(id);
      if (!p || p.estado !== desde) return null;
      p.estado = 'cancelado'; p.anulacion = anulacion;
      p.historial.push({ estado: 'cancelado', fecha: anulacion.fecha, por: anulacion.por, motivo: anulacion.motivo });
      if (p.boleta) p.boleta.estado = 'anulada';
      return ok(p);
    },
    async siguienteFolio() { folio += 1; return folio; },
    async registrarBoleta(id, boleta) { const p = pedidos.get(id); if (!p || p.boleta) return null; p.boleta = boleta; return ok(p); },
    async marcarBoletaEnviada(id, correo, fecha) { const p = pedidos.get(id); Object.assign(p.boleta, { envio: 'enviada', enviadaA: correo, enviadaEn: fecha }); return ok(p); },
    async ventasEntre(d, h) { return [...pedidos.values()].filter((p) => p.venta && p.venta.fecha >= d && p.venta.fecha <= h).map(ok); },
    async colaDespacho() {
      return [...pedidos.values()].filter((p) => ['pagado', 'en_preparacion', 'en_despacho'].includes(p.estado))
        .sort((a, b) => a.venta.fecha.localeCompare(b.venta.fecha)).map(ok);
    }
  };
}

const P1 = 'a'.repeat(24);
const P2 = 'b'.repeat(24);
const P3 = 'c'.repeat(24);

function inventoryFalso({ caido = false } = {}) {
  const stock = new Map([[P1, 5], [P2, 1], [P3, 10]]);
  const reservas = new Map();
  const catalogo = {
    [P1]: { id: P1, nombre: 'Dragon Roll', precio: 8990, activo: true },
    [P2]: { id: P2, nombre: 'Unagi Roll', precio: 8490, activo: true },
    [P3]: { id: P3, nombre: 'Promo California', precio: 5990, precioOferta: 4990, activo: true }
  };
  return {
    stock,
    async productos(ids) {
      if (caido) throw Object.assign(new Error('caido'), { code: 'DEPENDENCIA' });
      return ids.map((i) => catalogo[i]).filter(Boolean);
    },
    async reservar(id, ped, c) {
      const k = `${id}:${ped}`;
      if (reservas.has(k)) return { ok: true };
      if ((stock.get(id) || 0) < c) return { ok: false };
      stock.set(id, stock.get(id) - c); reservas.set(k, c);
      return { ok: true };
    },
    async liberar(id, ped) {
      const k = `${id}:${ped}`;
      if (!reservas.has(k)) return;
      stock.set(id, stock.get(id) + reservas.get(k)); reservas.delete(k);
    }
  };
}

function clientsFalso({ correoCaido = false } = {}) {
  const dirs = {
    'cli-1': { id: 'dir-cli-1-a', direccion: 'Av. Pajaritos 2100', comuna: 'Maipú', provincia: 'Santiago', region: 'Metropolitana' },
    'cli-2': { id: 'dir-cli-2-a', direccion: 'Av. Providencia 1234', comuna: 'Providencia', provincia: 'Santiago', region: 'Metropolitana' },
    'cli-3': { id: 'dir-cli-3-a', direccion: '5 de Abril 300', comuna: 'Maipu', provincia: 'Santiago', region: 'Metropolitana' }
  };
  return {
    async direccion(clienteId, dirId) { const d = dirs[clienteId]; return d && d.id === dirId ? d : null; },
    async contacto(clienteId) {
      if (correoCaido) throw Object.assign(new Error('caido'), { code: 'DEPENDENCIA' });
      return { id: clienteId, nombre: 'Cliente Prueba', correo: `${clienteId}@correo-prueba.cl`, telefono: '+56911111111' };
    }
  };
}

function mailerFalso() {
  const enviados = [];
  return { enviados, async enviarBoleta(correo, boleta) { enviados.push({ correo, folio: boleta.folio }); } };
}

module.exports = { repoMemoria, inventoryFalso, clientsFalso, mailerFalso, P1, P2, P3 };
