'use strict';

const crypto = require('node:crypto');
const Fastify = require('fastify');
const { instalarAutenticacionDeServicio, soloLlamadores } = require('./serviceAuth');

// ---- Reglas de negocio del Caso 19 ---------------------------------------------
// El local de Fukusuke está en Maipú. El despacho es GRATUITO y SOLO se realiza
// dentro de un radio de 3 km. Sin geolocalización, el radio se aproxima por
// comuna (configurable con ZONA_DESPACHO); fuera de la zona el pedido se rechaza.
// El navegador nunca envía precios ni totales: todo se calcula aquí.
const ZONA_DESPACHO_POR_DEFECTO = ['maipu'];
const EMPAQUE_ECOLOGICO = 1200;
const IVA = 0.19;
const MAX_ITEMS = 10;
const MAX_CANTIDAD = 20;
const CAJA_WEB = { caja: 'CAJA-WEB-01', cajero: 'cajero-virtual' };

// Roles del caso (RF12). "staff" = funcionarios del restaurante.
const STAFF = ['admin', 'dueno', 'cajero', 'despacho'];

// Ciclo de vida del pedido. Cualquier otra transición se rechaza con 409.
// RF2: la orden se prepara solo después de confirmar el pago.
const TRANSICIONES = {
  pendiente_pago: ['cancelado'],
  pagado: ['en_preparacion', 'cancelado'],
  en_preparacion: ['en_despacho', 'cancelado'],
  en_despacho: ['entregado'],
  entregado: [],
  cancelado: []
};
const ESTADOS = Object.keys(TRANSICIONES);
// Quién puede mover cada transición: despacho prepara y entrega; solo el
// administrador anula pedidos ya pagados o en preparación.
const PUEDE_TRANSICION = {
  en_preparacion: ['admin', 'despacho'],
  en_despacho: ['admin', 'despacho'],
  entregado: ['admin', 'despacho'],
  cancelado: ['admin']
};
// RF3: el cliente puede anular indicando el motivo mientras no entre a cocina.
const ANULABLE_POR_CLIENTE = ['pendiente_pago', 'pagado'];

const normalizar = (c) =>
  String(c).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

function dentroDeZona(comuna, zona) {
  return zona.includes(normalizar(comuna));
}

// Desglose de la boleta: los precios publicados incluyen IVA.
function desgloseIva(total) {
  const neto = Math.round(total / (1 + IVA));
  return { neto, iva: total - neto, total };
}

// Huella del contenido del pedido: si la misma clave de idempotencia llega con
// otro contenido, es un error del cliente y no un reintento.
function huella(body) {
  const items = [...body.items]
    .map((i) => `${i.productoId}x${i.cantidad}`)
    .sort()
    .join(',');
  return crypto.createHash('sha256').update(`${items}|${body.direccionId}`).digest('hex');
}

// Vista del pedido. No incluye la clave de idempotencia ni la huella; el id del
// cliente solo lo ven los funcionarios.
function aDto(p, rol) {
  const dto = {
    id: p.id,
    estado: p.estado,
    items: p.items,
    direccion: p.direccion,
    subtotal: p.subtotal,
    envio: p.envio,
    empaque: p.empaque,
    total: p.total,
    pagoId: p.pagoId ?? null,
    venta: p.venta ?? null,
    boleta: p.boleta ? { folio: p.boleta.folio, estado: p.boleta.estado, emitidaEn: p.boleta.emitidaEn } : null,
    anulacion: p.anulacion ?? null,
    creadoEn: p.creadoEn,
    historial: p.historial
  };
  if (STAFF.includes(rol)) dto.clienteId = p.clienteId;
  return dto;
}

const escapar = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pesos = (n) => `$${Number(n).toLocaleString('es-CL')}`;

const errorSchema = { type: 'object', properties: { error: { type: 'string' }, detalle: { type: 'string' } } };
const paramsId = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', pattern: '^[0-9a-f-]{36}$' } }
};
const motivoSchema = { type: 'string', minLength: 5, maxLength: 200 };
const fechaSchema = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };

/**
 * Servicio orders: autoridad sobre los pedidos, su ciclo de vida y las ventas.
 *
 * @param repo           ver repo.mongo.js
 * @param inventory      { productos(ids), reservar(id, pedidoId, cantidad), liberar(id, pedidoId) }
 * @param clients        { direccion(clienteId, direccionId), contacto(clienteId) }
 * @param mailer         { enviarBoleta(correo, boleta, pedido) }
 * @param serviceTokens  { gateway, payments, graphql }
 * @param zonaDespacho   comunas dentro del radio de 3 km (normalizadas)
 */
function buildApp({
  repo,
  inventory,
  clients,
  mailer,
  serviceTokens,
  zonaDespacho = ZONA_DESPACHO_POR_DEFECTO,
  ahora = () => new Date(),
  logger = false
}) {
  const zona = zonaDespacho.map(normalizar);
  const app = Fastify({
    logger,
    requestIdHeader: 'x-request-id',
    ajv: { customOptions: { removeAdditional: false } }
  });

  app.addHook('onSend', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  app.setErrorHandler((error, request, reply) => {
    if (error.validation) return reply.code(400).send({ error: 'Solicitud inválida', detalle: error.message });
    if (error.code === 'DEPENDENCIA') {
      request.log.error({ err: error.message }, 'dependencia no disponible');
      return reply.code(503).send({ error: 'Servicio temporalmente no disponible' });
    }
    request.log.error({ err: error }, 'error no controlado');
    return reply.code(500).send({ error: 'Error interno' });
  });
  app.setNotFoundHandler((request, reply) => reply.code(404).send({ error: 'Ruta no encontrada' }));

  instalarAutenticacionDeServicio(app, serviceTokens);
  const soloGateway = soloLlamadores('gateway');

  // Identidad verificada por el gateway (x-user-id / x-user-role). Este servicio
  // vuelve a revisar el rol: no confía solo en la configuración del borde.
  const requiereRol = (...roles) => async (request, reply) => {
    const id = request.headers['x-user-id'];
    const rol = request.headers['x-user-role'];
    if (typeof id !== 'string' || !id) return reply.code(401).send({ error: 'Autenticación requerida' });
    if (!roles.includes(rol)) return reply.code(403).send({ error: 'Acceso denegado' });
    request.usuario = { id, rol };
  };

  const noEncontrado = (reply) => reply.code(404).send({ error: 'Pedido no encontrado' });
  // Un pedido ajeno responde exactamente igual que uno inexistente (no revela que existe).
  const puedeVer = (p, u) => p && (STAFF.includes(u.rol) || p.clienteId === u.id);

  // Emite la boleta (RF8) del pedido ya pagado y la envía por correo. Si el
  // correo falla, la venta queda registrada y la boleta "pendiente de envío":
  // el cajero puede reenviarla (S34).
  async function emitirYEnviarBoleta(pedido) {
    let actualizado = pedido;
    if (!pedido.boleta) {
      const folio = await repo.siguienteFolio();
      const boleta = { folio, ...desgloseIva(pedido.total), emitidaEn: ahora().toISOString(), emitidaPor: CAJA_WEB.cajero, estado: 'emitida', envio: 'pendiente' };
      actualizado = (await repo.registrarBoleta(pedido.id, boleta)) || pedido;
    }
    try {
      const contacto = await clients.contacto(actualizado.clienteId);
      if (!contacto?.correo) throw new Error('sin correo');
      await mailer.enviarBoleta(contacto.correo, actualizado.boleta, actualizado);
      actualizado = (await repo.marcarBoletaEnviada(actualizado.id, contacto.correo, ahora().toISOString())) || actualizado;
    } catch (err) {
      app.log.warn({ pedidoId: actualizado.id, motivo: err.message }, 'boleta pendiente de envío');
    }
    return actualizado;
  }

  app.get('/health', async () => ({ status: 'ok', service: 'orders' }));

  // ---- S16 Confirmar pedido --------------------------------------------------
  app.post(
    '/orders',
    {
      preHandler: [soloGateway, requiereRol('cliente')],
      schema: {
        headers: {
          type: 'object',
          required: ['idempotency-key'],
          properties: { 'idempotency-key': { type: 'string', pattern: '^[A-Za-z0-9_-]{8,64}$' } }
        },
        body: {
          type: 'object',
          required: ['items', 'direccionId'],
          additionalProperties: false, // precio, total o estado enviados por el navegador -> 400
          properties: {
            items: {
              type: 'array',
              minItems: 1,
              maxItems: MAX_ITEMS,
              items: {
                type: 'object',
                required: ['productoId', 'cantidad'],
                additionalProperties: false,
                properties: {
                  productoId: { type: 'string', pattern: '^[a-f0-9]{24}$' },
                  cantidad: { type: 'integer', minimum: 1, maximum: MAX_CANTIDAD }
                }
              }
            },
            direccionId: { type: 'string', minLength: 8, maxLength: 64 }
          }
        }
      }
    },
    async (request, reply) => {
      const u = request.usuario;
      const clave = request.headers['idempotency-key'];
      const firma = huella(request.body);

      // 1) Idempotencia: si la clave ya se usó, se devuelve el mismo pedido.
      const previo = await repo.buscarPorClave(u.id, clave);
      if (previo) {
        if (previo.huella !== firma) {
          return reply.code(422).send({ error: 'La clave de idempotencia ya se usó con otro contenido' });
        }
        request.log.info({ evento: 'idempotencia', pedidoId: previo.id }, 'Idempotency-Key ya usada: se devuelve el mismo pedido sin crear otro');
        reply.header('idempotent-replay', 'true');
        return reply.code(200).send(aDto(previo, u.rol));
      }

      // Un producto repetido en el carrito se agrupa en una sola línea.
      const cantidades = new Map();
      for (const i of request.body.items) cantidades.set(i.productoId, (cantidades.get(i.productoId) || 0) + i.cantidad);
      for (const c of cantidades.values()) {
        if (c > MAX_CANTIDAD) return reply.code(400).send({ error: 'Solicitud inválida', detalle: `Máximo ${MAX_CANTIDAD} unidades por producto` });
      }

      // 2) La dirección debe pertenecer al cliente (clients es la autoridad)
      //    y estar dentro del radio de despacho.
      const direccion = await clients.direccion(u.id, request.body.direccionId);
      if (!direccion) return reply.code(400).send({ error: 'Solicitud inválida', detalle: 'La dirección no pertenece al cliente' });
      if (!dentroDeZona(direccion.comuna, zona)) {
        return reply.code(422).send({ error: 'La dirección está fuera de la zona de despacho (3 km del local en Maipú)' });
      }

      // 3) Precios vigentes desde inventory (una sola llamada por lote). Si el
      //    producto está en oferta, se cobra el precio de oferta.
      const productos = await inventory.productos([...cantidades.keys()]);
      const porId = new Map(productos.map((p) => [p.id, p]));
      const items = [];
      for (const [productoId, cantidad] of cantidades) {
        const p = porId.get(productoId);
        if (!p || !p.activo) return reply.code(400).send({ error: 'Solicitud inválida', detalle: `Producto no disponible: ${productoId}` });
        const precio = p.precioOferta ?? p.precio;
        items.push({ productoId, nombre: p.nombre, precioUnitario: precio, cantidad, subtotal: precio * cantidad });
      }

      // 4) Reserva de stock. Si un producto falla, se liberan las reservas hechas.
      const pedidoId = crypto.randomUUID();
      const reservados = [];
      for (const it of items) {
        const r = await inventory.reservar(it.productoId, pedidoId, it.cantidad);
        if (!r.ok) {
          await Promise.allSettled(reservados.map((id) => inventory.liberar(id, pedidoId)));
          return reply.code(409).send({ error: `Stock insuficiente para ${it.nombre}` });
        }
        reservados.push(it.productoId);
      }

      // 5) Totales calculados en el servidor. El despacho dentro de la zona es gratuito.
      const subtotal = items.reduce((s, i) => s + i.subtotal, 0);
      const fecha = ahora().toISOString();
      const pedido = {
        id: pedidoId,
        clienteId: u.id,
        items,
        direccion: { id: direccion.id, direccion: direccion.direccion, comuna: direccion.comuna, provincia: direccion.provincia ?? null, region: direccion.region },
        subtotal,
        envio: 0,
        empaque: EMPAQUE_ECOLOGICO,
        total: subtotal + EMPAQUE_ECOLOGICO,
        estado: 'pendiente_pago',
        historial: [{ estado: 'pendiente_pago', fecha, por: 'cliente' }],
        idempotencyKey: clave,
        huella: firma,
        creadoEn: fecha
      };

      const guardado = await repo.crear(pedido);
      if (guardado.duplicado) {
        // Dos solicitudes simultáneas con la misma clave: gana la primera y
        // esta devuelve las reservas que alcanzó a tomar.
        await Promise.allSettled(reservados.map((id) => inventory.liberar(id, pedidoId)));
        reply.header('idempotent-replay', 'true');
        return reply.code(200).send(aDto(guardado.pedido, u.rol));
      }
      request.log.info({ evento: 'persistencia', db: 'orders_db', pedidoId, total: pedido.total }, `pedido ${pedidoId} guardado en orders_db (pendiente_pago, total ${pedido.total})`);
      return reply.code(201).send(aDto(pedido, u.rol));
    }
  );

  // ---- S17 Mis pedidos (funcionarios: todos) ----------------------------------
  app.get(
    '/orders',
    {
      preHandler: [soloGateway, requiereRol('cliente', ...STAFF)],
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
            offset: { type: 'integer', minimum: 0, maximum: 10000, default: 0 },
            estado: { type: 'string', enum: ESTADOS }
          }
        }
      }
    },
    async (request) => {
      const u = request.usuario;
      const filtro = { estado: request.query.estado };
      if (u.rol === 'cliente') filtro.clienteId = u.id; // el filtro por dueño lo pone el servidor
      const pedidos = await repo.listar(filtro, request.query);
      request.log.info({ evento: 'consulta', db: 'orders_db', cantidad: pedidos.length }, `consulta a orders_db: ${pedidos.length} pedidos (${u.rol})`);
      return pedidos.map((p) => aDto(p, u.rol));
    }
  );

  // ---- S18 Detalle ------------------------------------------------------------
  app.get(
    '/orders/:id',
    { preHandler: [soloGateway, requiereRol('cliente', ...STAFF)], schema: { params: paramsId, response: { 404: errorSchema } } },
    async (request, reply) => {
      const p = await repo.buscarPorId(request.params.id);
      if (!puedeVer(p, request.usuario)) {
        request.log.warn({ evento: 'acceso_denegado', pedidoId: request.params.id }, 'pedido inexistente o de otro cliente: 404 sin datos');
        return noEncontrado(reply);
      }
      request.log.info({ evento: 'consulta', db: 'orders_db', pedidoId: p.id }, `consulta a orders_db: pedido ${p.id} (${p.estado})`);
      return aDto(p, request.usuario.rol);
    }
  );

  // ---- S19 Anular compra con motivo (RF3, cliente dueño) ----------------------
  app.post(
    '/orders/:id/cancel',
    {
      preHandler: [soloGateway, requiereRol('cliente')],
      schema: {
        params: paramsId,
        body: { type: 'object', required: ['motivo'], additionalProperties: false, properties: { motivo: motivoSchema } }
      }
    },
    async (request, reply) => {
      const p = await repo.buscarPorId(request.params.id);
      if (!puedeVer(p, request.usuario)) return noEncontrado(reply);
      if (!ANULABLE_POR_CLIENTE.includes(p.estado)) {
        return reply.code(409).send({ error: `No se puede anular un pedido en estado ${p.estado}` });
      }
      const anulacion = {
        motivo: request.body.motivo.trim(),
        por: 'cliente',
        fecha: ahora().toISOString(),
        // Un pedido ya pagado requiere devolución: la gestiona el restaurante
        // con el proveedor de pagos (fuera del alcance del sistema).
        reembolso: p.estado === 'pagado' ? 'pendiente' : 'no_aplica'
      };
      const act = await repo.anular(p.id, p.estado, anulacion);
      if (!act) return reply.code(409).send({ error: 'El pedido cambió de estado; intenta de nuevo' });
      await Promise.allSettled(p.items.map((i) => inventory.liberar(i.productoId, p.id))); // recupera stock
      return aDto(act, request.usuario.rol);
    }
  );

  // ---- S20 Cambiar estado (administrador y encargado de despacho) --------------
  app.patch(
    '/orders/:id/status',
    {
      preHandler: [soloGateway, requiereRol('admin', 'despacho')],
      schema: {
        params: paramsId,
        body: {
          type: 'object',
          required: ['estado'],
          additionalProperties: false,
          properties: { estado: { type: 'string', enum: ESTADOS }, motivo: motivoSchema }
        }
      }
    },
    async (request, reply) => {
      const u = request.usuario;
      const p = await repo.buscarPorId(request.params.id);
      if (!p) return noEncontrado(reply);
      const nuevo = request.body.estado;
      if (!TRANSICIONES[p.estado].includes(nuevo)) {
        return reply.code(409).send({ error: `Transición no permitida: ${p.estado} -> ${nuevo}` });
      }
      if (!(PUEDE_TRANSICION[nuevo] || []).includes(u.rol)) return reply.code(403).send({ error: 'Acceso denegado' });

      let act;
      if (nuevo === 'cancelado') {
        if (!request.body.motivo) return reply.code(400).send({ error: 'Solicitud inválida', detalle: 'La anulación requiere un motivo' });
        act = await repo.anular(p.id, p.estado, {
          motivo: request.body.motivo.trim(),
          por: u.rol,
          fecha: ahora().toISOString(),
          reembolso: p.estado === 'pendiente_pago' ? 'no_aplica' : 'pendiente'
        });
      } else {
        act = await repo.actualizarEstado(p.id, p.estado, nuevo, u.rol, ahora().toISOString());
      }
      if (!act) return reply.code(409).send({ error: 'El pedido cambió de estado; intenta de nuevo' });
      if (nuevo === 'cancelado') await Promise.allSettled(p.items.map((i) => inventory.liberar(i.productoId, p.id)));
      return aDto(act, u.rol);
    }
  );

  // ---- S33 Boleta digital (RF8) -------------------------------------------------
  app.get(
    '/orders/:id/boleta',
    {
      preHandler: [soloGateway, requiereRol('cliente', 'admin', 'cajero', 'dueno')],
      schema: {
        params: paramsId,
        querystring: { type: 'object', additionalProperties: false, properties: { formato: { type: 'string', enum: ['json', 'html'] } } }
      }
    },
    async (request, reply) => {
      const p = await repo.buscarPorId(request.params.id);
      if (!puedeVer(p, request.usuario)) return noEncontrado(reply);
      if (!p.boleta) return reply.code(404).send({ error: 'El pedido todavía no tiene boleta (se emite al confirmar el pago)' });
      if (request.query.formato === 'html') return reply.type('text/html; charset=utf-8').send(htmlBoleta(p));
      return {
        folio: p.boleta.folio,
        estado: p.boleta.estado,
        emitidaEn: p.boleta.emitidaEn,
        emitidaPor: p.boleta.emitidaPor,
        caja: p.venta?.caja ?? CAJA_WEB.caja,
        pedidoId: p.id,
        items: p.items,
        empaque: p.empaque,
        envio: p.envio,
        neto: p.boleta.neto,
        iva: p.boleta.iva,
        total: p.boleta.total,
        envio_correo: p.boleta.envio,
        enviadaEn: p.boleta.enviadaEn ?? null
      };
    }
  );

  // ---- S34 Reenviar la boleta por correo (cajero) ---------------------------------
  app.post(
    '/orders/:id/boleta/resend',
    { preHandler: [soloGateway, requiereRol('admin', 'cajero')], schema: { params: paramsId } },
    async (request, reply) => {
      const p = await repo.buscarPorId(request.params.id);
      if (!p) return noEncontrado(reply);
      if (!p.boleta) return reply.code(409).send({ error: 'El pedido no tiene boleta' });
      const act = await emitirYEnviarBoleta(p);
      if (act.boleta.envio !== 'enviada') return reply.code(503).send({ error: 'No se pudo enviar la boleta; intenta más tarde' });
      return { folio: act.boleta.folio, envio: 'enviada', enviadaEn: act.boleta.enviadaEn };
    }
  );

  // ---- S35 Reporte de ventas por período para el dueño (RF9) ---------------------
  app.get(
    '/reports/sales',
    {
      preHandler: [soloGateway, requiereRol('dueno', 'admin')],
      schema: {
        querystring: {
          type: 'object',
          required: ['desde', 'hasta'],
          additionalProperties: false,
          properties: { desde: fechaSchema, hasta: fechaSchema }
        }
      }
    },
    async (request, reply) => {
      const desde = new Date(`${request.query.desde}T00:00:00.000-03:00`);
      const hasta = new Date(`${request.query.hasta}T23:59:59.999-03:00`);
      if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime()) || desde > hasta) {
        return reply.code(400).send({ error: 'Solicitud inválida', detalle: 'Período inválido' });
      }
      if (hasta - desde > 366 * 24 * 3600 * 1000) {
        return reply.code(400).send({ error: 'Solicitud inválida', detalle: 'El período máximo es de un año' });
      }
      const ventas = await repo.ventasEntre(desde.toISOString(), hasta.toISOString());
      const validas = ventas.filter((v) => v.boleta?.estado !== 'anulada');
      const anuladas = ventas.filter((v) => v.boleta?.estado === 'anulada');
      const total = validas.reduce((s, v) => s + v.total, 0);
      const porDia = new Map();
      const porProducto = new Map();
      for (const v of validas) {
        const dia = new Date(new Date(v.venta.fecha).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
        const d = porDia.get(dia) || { fecha: dia, cantidad: 0, total: 0 };
        d.cantidad += 1;
        d.total += v.total;
        porDia.set(dia, d);
        for (const it of v.items) {
          const x = porProducto.get(it.productoId) || { productoId: it.productoId, nombre: it.nombre, unidades: 0, total: 0 };
          x.unidades += it.cantidad;
          x.total += it.subtotal;
          porProducto.set(it.productoId, x);
        }
      }
      return {
        desde: request.query.desde,
        hasta: request.query.hasta,
        cantidadVentas: validas.length,
        totalVendido: total,
        ...(({ neto, iva }) => ({ neto, iva }))(desgloseIva(total)),
        ticketPromedio: validas.length ? Math.round(total / validas.length) : 0,
        porDia: [...porDia.values()].sort((a, b) => a.fecha.localeCompare(b.fecha)),
        porProducto: [...porProducto.values()].sort((a, b) => b.total - a.total),
        anuladas: { cantidad: anuladas.length, total: anuladas.reduce((s, v) => s + v.total, 0) }
      };
    }
  );

  // ---- S36 Órdenes de despacho en orden de llegada (RF13) -------------------------
  app.get(
    '/dispatch/orders',
    { preHandler: [soloGateway, requiereRol('despacho', 'admin')] },
    async () => {
      const pedidos = await repo.colaDespacho();
      return pedidos.map((p, i) => ({ turno: i + 1, ...aDto(p, 'despacho') }));
    }
  );

  // ---- S37 Orden de despacho imprimible (RF13) -------------------------------------
  app.get(
    '/dispatch/orders/:id/print',
    { preHandler: [soloGateway, requiereRol('despacho', 'admin')], schema: { params: paramsId } },
    async (request, reply) => {
      const p = await repo.buscarPorId(request.params.id);
      if (!p) return noEncontrado(reply);
      if (!['pagado', 'en_preparacion', 'en_despacho'].includes(p.estado)) {
        return reply.code(409).send({ error: 'Solo se imprimen órdenes pagadas y no entregadas' });
      }
      let contacto = null;
      try {
        contacto = await clients.contacto(p.clienteId);
      } catch {
        contacto = null; // la orden se imprime igual; el teléfono queda "no disponible"
      }
      return reply.type('text/html; charset=utf-8').send(htmlOrdenDespacho(p, contacto));
    }
  );

  // ---- Contratos internos ------------------------------------------------------
  // payments y graphql leen el pedido completo (incluye clienteId para que
  // ellos comprueben la propiedad con la identidad que les entrega el gateway).
  app.get(
    '/internal/orders/:id',
    { preHandler: soloLlamadores('payments', 'graphql'), schema: { params: paramsId } },
    async (request, reply) => {
      const p = await repo.buscarPorId(request.params.id);
      if (!p) return noEncontrado(reply);
      return aDto(p, 'admin');
    }
  );

  app.get(
    '/internal/orders',
    {
      preHandler: soloLlamadores('graphql'),
      schema: {
        querystring: {
          type: 'object',
          required: ['clienteId'],
          properties: {
            clienteId: { type: 'string', minLength: 1, maxLength: 64 },
            limit: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
            offset: { type: 'integer', minimum: 0, default: 0 }
          }
        }
      }
    },
    async (request) => {
      const { clienteId, limit, offset } = request.query;
      const pedidos = await repo.listar({ clienteId }, { limit, offset });
      request.log.info({ evento: 'consulta', db: 'orders_db', cantidad: pedidos.length }, `consulta a orders_db: ${pedidos.length} pedidos del cliente (para GraphQL)`);
      return pedidos.map((p) => aDto(p, 'admin'));
    }
  );

  // payments informa que el cobro fue aprobado por el proveedor (aviso firmado).
  // Aquí se concreta la VENTA (RF4): queda asociada a la caja web del cajero
  // virtual y se emite la boleta (RF8).
  app.post(
    '/internal/orders/:id/paid',
    {
      preHandler: soloLlamadores('payments'),
      schema: {
        params: paramsId,
        body: {
          type: 'object',
          required: ['pagoId', 'monto'],
          additionalProperties: false,
          properties: { pagoId: { type: 'string', minLength: 8, maxLength: 64 }, monto: { type: 'integer', minimum: 1 } }
        }
      }
    },
    async (request, reply) => {
      const p = await repo.buscarPorId(request.params.id);
      if (!p) return noEncontrado(reply);
      if (p.estado === 'pagado' && p.pagoId === request.body.pagoId) return aDto(p, 'admin'); // repetido: sin efecto
      if (p.estado !== 'pendiente_pago') return reply.code(409).send({ error: `El pedido está en estado ${p.estado}` });
      if (p.total !== request.body.monto) return reply.code(409).send({ error: 'El monto no coincide con el total del pedido' });
      const fecha = ahora().toISOString();
      const act = await repo.marcarPagado(p.id, request.body.pagoId, fecha, { ...CAJA_WEB, fecha });
      if (!act) return reply.code(409).send({ error: 'El pedido cambió de estado' });
      request.log.info({ evento: 'persistencia', db: 'orders_db', pedidoId: p.id }, `pedido ${p.id} marcado como pagado en orders_db`);
      const conBoleta = await emitirYEnviarBoleta(act);
      return aDto(conBoleta, 'admin');
    }
  );

  return app;
}

// ---- Documentos imprimibles (HTML sin scripts; todo el contenido se escapa) ----
function estiloImpresion() {
  return '<style>body{font-family:Arial,sans-serif;max-width:720px;margin:24px auto;color:#222}h1{font-size:20px;margin:0}' +
    'table{width:100%;border-collapse:collapse;margin:12px 0}td,th{border-bottom:1px solid #ccc;padding:6px;text-align:left}' +
    '.der{text-align:right}.muted{color:#666;font-size:12px}@media print{button{display:none}}</style>';
}

function filasItems(p) {
  return p.items
    .map((i) => `<tr><td>${escapar(i.nombre)}</td><td class="der">${i.cantidad}</td><td class="der">${pesos(i.precioUnitario)}</td><td class="der">${pesos(i.subtotal)}</td></tr>`)
    .join('');
}

function htmlBoleta(p) {
  const b = p.boleta;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Boleta ${b.folio}</title>${estiloImpresion()}</head><body>
<h1>Fukusuke Sushi Delivery</h1><p class="muted">Boleta electrónica N° ${b.folio}${b.estado === 'anulada' ? ' — ANULADA' : ''}<br>
Emitida: ${escapar(b.emitidaEn)} · ${escapar(p.venta?.caja ?? 'CAJA-WEB-01')} · ${escapar(b.emitidaPor)}<br>Pedido ${escapar(p.id)}</p>
<table><tr><th>Producto</th><th class="der">Cant.</th><th class="der">Precio</th><th class="der">Subtotal</th></tr>${filasItems(p)}
<tr><td colspan="3">Empaque ecológico</td><td class="der">${pesos(p.empaque)}</td></tr>
<tr><td colspan="3">Despacho (radio 3 km)</td><td class="der">${pesos(p.envio)}</td></tr>
<tr><td colspan="3" class="der">Neto</td><td class="der">${pesos(b.neto)}</td></tr>
<tr><td colspan="3" class="der">IVA 19 %</td><td class="der">${pesos(b.iva)}</td></tr>
<tr><th colspan="3" class="der">Total</th><th class="der">${pesos(b.total)}</th></tr></table>
<button onclick="window.print()">Imprimir</button></body></html>`;
}

function htmlOrdenDespacho(p, contacto) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Orden de despacho</title>${estiloImpresion()}</head><body>
<h1>Orden de despacho</h1><p class="muted">Pedido ${escapar(p.id)} · Estado: ${escapar(p.estado)}<br>
Pagado: ${escapar(p.venta?.fecha ?? '')}${p.boleta ? ` · Boleta N° ${p.boleta.folio}` : ''}</p>
<p><strong>Cliente:</strong> ${escapar(contacto?.nombre ?? 'no disponible')} · <strong>Teléfono:</strong> ${escapar(contacto?.telefono ?? 'no disponible')}<br>
<strong>Dirección:</strong> ${escapar(p.direccion.direccion)}, ${escapar(p.direccion.comuna)}${p.direccion.provincia ? `, ${escapar(p.direccion.provincia)}` : ''}, ${escapar(p.direccion.region)}</p>
<table><tr><th>Producto</th><th class="der">Cant.</th><th class="der">Precio</th><th class="der">Subtotal</th></tr>${filasItems(p)}</table>
<p><strong>Total cobrado:</strong> ${pesos(p.total)} (pagado en línea)</p>
<button onclick="window.print()">Imprimir</button></body></html>`;
}

module.exports = { buildApp, EMPAQUE_ECOLOGICO, TRANSICIONES, desgloseIva, dentroDeZona };
