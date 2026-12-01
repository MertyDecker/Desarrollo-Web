'use strict';

const mongoose = require('mongoose');

// Base de datos propia de orders. Ningún otro servicio la lee ni la escribe.
const itemSchema = new mongoose.Schema(
  {
    productoId: String,
    nombre: String, // copia del nombre y precio al momento de comprar (historial)
    precioUnitario: Number,
    cantidad: Number,
    subtotal: Number
  },
  { _id: false }
);

const ventaSchema = new mongoose.Schema({ caja: String, cajero: String, fecha: String }, { _id: false });
const boletaSchema = new mongoose.Schema(
  {
    folio: Number,
    neto: Number,
    iva: Number,
    total: Number,
    emitidaEn: String,
    emitidaPor: String,
    estado: { type: String, enum: ['emitida', 'anulada'] },
    envio: { type: String, enum: ['pendiente', 'enviada'] },
    enviadaA: String,
    enviadaEn: String
  },
  { _id: false }
);
const anulacionSchema = new mongoose.Schema({ motivo: String, por: String, fecha: String, reembolso: String }, { _id: false });

const pedidoSchema = new mongoose.Schema(
  {
    _id: { type: String }, // UUID generado por el servicio
    clienteId: { type: String, required: true, index: true },
    items: { type: [itemSchema], required: true },
    direccion: { id: String, direccion: String, comuna: String, provincia: String, region: String },
    subtotal: { type: Number, required: true, min: 0 },
    envio: { type: Number, required: true, min: 0 },
    empaque: { type: Number, required: true, min: 0 },
    total: { type: Number, required: true, min: 1 },
    estado: {
      type: String,
      required: true,
      enum: ['pendiente_pago', 'pagado', 'en_preparacion', 'en_despacho', 'entregado', 'cancelado']
    },
    historial: [{ _id: false, estado: String, fecha: String, por: String, motivo: String }],
    pagoId: { type: String, default: null },
    // Venta (RF4): se concreta al confirmarse el pago, en la caja web del cajero virtual.
    venta: { type: ventaSchema, default: null },
    // Boleta digital (RF8). Folio correlativo único.
    boleta: { type: boletaSchema, default: null },
    // Anulación (RF3): motivo obligatorio, quién y cuándo; si ya estaba pagado, reembolso pendiente.
    anulacion: { type: anulacionSchema, default: null },
    idempotencyKey: { type: String, required: true },
    huella: { type: String, required: true },
    creadoEn: { type: String, required: true }
  },
  { versionKey: false }
);
// La misma clave de idempotencia de un mismo cliente solo puede crear un pedido.
pedidoSchema.index({ clienteId: 1, idempotencyKey: 1 }, { unique: true });
pedidoSchema.index({ 'boleta.folio': 1 }, { unique: true, partialFilterExpression: { 'boleta.folio': { $exists: true } } });
pedidoSchema.index({ 'venta.fecha': 1 });

const Pedido = mongoose.models.Pedido || mongoose.model('Pedido', pedidoSchema);

// Contador atómico para el folio correlativo de las boletas.
const contadorSchema = new mongoose.Schema({ _id: String, valor: { type: Number, default: 0 } }, { versionKey: false });
const Contador = mongoose.models.Contador || mongoose.model('Contador', contadorSchema);

function normalizar(doc) {
  if (!doc) return null;
  const { _id, ...resto } = doc;
  return { id: _id, ...resto };
}

const repoMongo = {
  async crear(pedido) {
    const { id, ...resto } = pedido;
    try {
      await Pedido.create({ _id: id, ...resto });
      return { duplicado: false };
    } catch (err) {
      if (err && err.code === 11000) {
        return { duplicado: true, pedido: await this.buscarPorClave(pedido.clienteId, pedido.idempotencyKey) };
      }
      throw err;
    }
  },
  async buscarPorId(id) {
    return normalizar(await Pedido.findById(id).lean());
  },
  async buscarPorClave(clienteId, idempotencyKey) {
    return normalizar(await Pedido.findOne({ clienteId, idempotencyKey }).lean());
  },
  async listar({ clienteId, estado }, { limit = 20, offset = 0 } = {}) {
    const filtro = {};
    if (clienteId) filtro.clienteId = clienteId;
    if (estado) filtro.estado = estado;
    const docs = await Pedido.find(filtro).sort({ creadoEn: -1 }).skip(offset).limit(limit).lean();
    return docs.map(normalizar);
  },
  // Cambio de estado condicionado al estado actual (evita carreras entre solicitudes).
  async actualizarEstado(id, desde, hacia, por, fecha) {
    return normalizar(
      await Pedido.findOneAndUpdate(
        { _id: id, estado: desde },
        { $set: { estado: hacia }, $push: { historial: { estado: hacia, fecha, por } } },
        { new: true }
      ).lean()
    );
  },
  async marcarPagado(id, pagoId, fecha, venta) {
    return normalizar(
      await Pedido.findOneAndUpdate(
        { _id: id, estado: 'pendiente_pago' },
        { $set: { estado: 'pagado', pagoId, venta }, $push: { historial: { estado: 'pagado', fecha, por: 'payments' } } },
        { new: true }
      ).lean()
    );
  },
  async anular(id, desde, anulacion) {
    const set = { estado: 'cancelado', anulacion };
    const doc = await Pedido.findOneAndUpdate(
      { _id: id, estado: desde },
      { $set: set, $push: { historial: { estado: 'cancelado', fecha: anulacion.fecha, por: anulacion.por, motivo: anulacion.motivo } } },
      { new: true }
    ).lean();
    // Si había boleta, queda anulada (no se borra: respaldo de la venta).
    if (doc && doc.boleta) {
      return normalizar(await Pedido.findOneAndUpdate({ _id: id }, { $set: { 'boleta.estado': 'anulada' } }, { new: true }).lean());
    }
    return normalizar(doc);
  },
  async siguienteFolio() {
    const c = await Contador.findOneAndUpdate({ _id: 'boleta' }, { $inc: { valor: 1 } }, { new: true, upsert: true }).lean();
    return c.valor;
  },
  async registrarBoleta(id, boleta) {
    return normalizar(await Pedido.findOneAndUpdate({ _id: id, boleta: null }, { $set: { boleta } }, { new: true }).lean());
  },
  async marcarBoletaEnviada(id, correo, fecha) {
    return normalizar(
      await Pedido.findOneAndUpdate({ _id: id }, { $set: { 'boleta.envio': 'enviada', 'boleta.enviadaA': correo, 'boleta.enviadaEn': fecha } }, { new: true }).lean()
    );
  },
  async ventasEntre(desdeIso, hastaIso) {
    const docs = await Pedido.find({ 'venta.fecha': { $gte: desdeIso, $lte: hastaIso } }).sort({ 'venta.fecha': 1 }).lean();
    return docs.map(normalizar);
  },
  // Órdenes por preparar o despachar, en el orden en que se pagaron (RF13).
  async colaDespacho() {
    const docs = await Pedido.find({ estado: { $in: ['pagado', 'en_preparacion', 'en_despacho'] } })
      .sort({ 'venta.fecha': 1 })
      .limit(100)
      .lean();
    return docs.map(normalizar);
  }
};

module.exports = { repoMongo, Pedido, Contador };
