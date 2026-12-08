// P03 Carrito y pago
//   S15/S14 direcciones · S16 POST /api/v1/orders (Idempotency-Key) · S18 GET /api/v1/orders/{id}
//   S21 POST /api/v1/orders/{id}/payments → pasarela de pagos (doble de prueba) → S23 aviso firmado
//   S19 POST /api/v1/orders/{id}/cancel (anular con motivo)
import { api, sesion } from '../api.js';
import { montarLayout, carrito, guardarCarrito, vaciarCarrito, htmlFoto, escapar, pesos, aviso, avisoError, toast, $ } from '../ui.js';
import { listarDirecciones, htmlDirecciones, agregarDireccion } from '../direcciones.js';

montarLayout('carrito');

const EMPAQUE = 1200;
const CLAVE_PEDIDO = 'fk_pedido_actual';
const CLAVE_IDEMP = 'fk_idempotencia';
const msg = $('#mensaje');
const params = new URLSearchParams(location.search);

function marcarPaso(n) {
  document.querySelectorAll('.paso').forEach((p) => {
    const k = Number(p.dataset.paso);
    p.classList.toggle('activo', k === n);
    p.classList.toggle('hecho', k < n);
  });
}

function pintarResumen({ subtotal, envio = 0, empaque = EMPAQUE, total }, definitivo = false) {
  $('#r-subtotal').textContent = pesos(subtotal);
  $('#r-envio').textContent = envio ? pesos(envio) : 'GRATIS';
  $('#r-empaque').textContent = pesos(empaque);
  $('#r-total').textContent = pesos(total ?? subtotal + envio + empaque);
  $('#r-nota').textContent = definitivo ? 'Total calculado y registrado por el servidor.' : 'Estimado. El total definitivo lo calcula el servidor al confirmar.';
}

// ---------------------------------------------------------------- 1. carrito
function pintarCarrito() {
  const items = carrito();
  const lineas = $('#lineas');
  if (!items.length) {
    lineas.innerHTML = '<div class="tarjeta vacio">Tu carrito está vacío. <a href="index.html" style="color:var(--coral)">Ver el menú</a></div>';
    $('#accion-confirmar').classList.add('oculto');
    $('#bloque-direccion').classList.add('oculto');
    pintarResumen({ subtotal: 0, empaque: 0, total: 0 });
    return;
  }
  lineas.innerHTML = items
    .map(
      (i, idx) => `<div class="tarjeta linea-carrito">
        ${i.imagen ? `<img src="${escapar(i.imagen)}" alt="">` : htmlFoto(i)}
        <div><h3>${escapar(i.nombre)}</h3><p>${pesos(i.precio)} CLP c/u</p></div>
        <div class="cantidad"><button data-menos="${idx}" aria-label="Quitar uno">−</button><strong>${i.cantidad}x</strong><button data-mas="${idx}" aria-label="Agregar uno">+</button></div>
        <strong class="subtotal">${pesos(i.precio * i.cantidad)}</strong>
      </div>`
    )
    .join('');
  lineas.querySelectorAll('[data-mas],[data-menos]').forEach((b) =>
    b.addEventListener('click', () => {
      const lista = carrito();
      const idx = Number(b.dataset.mas ?? b.dataset.menos);
      lista[idx].cantidad += b.dataset.mas !== undefined ? 1 : -1;
      if (lista[idx].cantidad > 20) lista[idx].cantidad = 20;
      if (lista[idx].cantidad <= 0) lista.splice(idx, 1);
      guardarCarrito(lista);
      sessionStorage.removeItem(CLAVE_IDEMP); // el contenido cambió: es otro pedido
      pintarCarrito();
    })
  );
  const subtotal = items.reduce((s, i) => s + i.precio * i.cantidad, 0);
  pintarResumen({ subtotal });
  marcarPaso(sesion() ? 2 : 1);
  if (sesion()?.rol === 'cliente') cargarDirecciones();
  else $('#btn-confirmar').textContent = 'Inicia sesión para confirmar';
}

// ---------------------------------------------------------------- 2. dirección
async function cargarDirecciones(seleccionada) {
  const bloque = $('#bloque-direccion');
  bloque.classList.remove('oculto');
  try {
    $('#direcciones').innerHTML = htmlDirecciones(await listarDirecciones(), { seleccionable: true, seleccionada });
  } catch (err) {
    avisoError(msg, err, 'No se pudieron cargar tus direcciones.');
  }
}

$('#form-direccion').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const d = await agregarDireccion(e.target);
    if (d) {
      toast('Dirección guardada.', 'ok');
      await cargarDirecciones(d.id);
    }
  } catch (err) {
    avisoError(msg, err, 'No se pudo guardar la dirección.');
  }
});

// ---------------------------------------------------------------- 3. confirmar
// La clave de idempotencia se crea una vez por (carrito + dirección) y se
// reutiliza si el usuario reintenta: el servidor devuelve el MISMO pedido.
function claveIdempotencia(items, direccionId) {
  const huella = JSON.stringify([items.map((i) => [i.productoId, i.cantidad]), direccionId]);
  const guardada = JSON.parse(sessionStorage.getItem(CLAVE_IDEMP) || 'null');
  if (guardada && guardada.huella === huella) return guardada.clave;
  const clave = `web-${crypto.randomUUID()}`;
  sessionStorage.setItem(CLAVE_IDEMP, JSON.stringify({ huella, clave }));
  return clave;
}

$('#btn-confirmar').addEventListener('click', async () => {
  const s = sesion();
  if (!s) {
    location.href = 'login.html?volver=carrito.html';
    return;
  }
  if (s.rol !== 'cliente') {
    aviso(msg, 'error', 'Solo los clientes pueden comprar.', ' Inicia sesión con una cuenta de cliente.');
    return;
  }
  const direccionId = document.querySelector('input[name=direccionId]:checked')?.value;
  if (!direccionId) {
    aviso(msg, 'error', 'Selecciona o agrega una dirección de despacho.');
    return;
  }
  const items = carrito();
  const boton = $('#btn-confirmar');
  boton.disabled = true;
  boton.textContent = 'Confirmando…';
  msg.classList.add('oculto');
  try {
    const pedido = await api('POST', '/api/v1/orders', {
      body: { items: items.map((i) => ({ productoId: i.productoId, cantidad: i.cantidad })), direccionId },
      headers: { 'idempotency-key': claveIdempotencia(items, direccionId) }
    });
    sessionStorage.setItem(CLAVE_PEDIDO, pedido.id);
    sessionStorage.removeItem(CLAVE_IDEMP);
    vaciarCarrito();
    mostrarPedido(pedido);
    toast('Pedido confirmado. Stock reservado.', 'ok');
  } catch (err) {
    const titulos = { 422: 'No despachamos a esa dirección.', 409: 'Sin stock suficiente.', 503: 'Servicio no disponible.' };
    avisoError(msg, err, titulos[err.status] || 'No se pudo confirmar el pedido.');
    if (err.tipo !== 'http' || err.status >= 500) msg.insertAdjacentHTML('beforeend', '<p style="margin-top:8px;color:var(--muted);font-size:.85rem">Puedes reintentar con el mismo botón: el pedido no se duplicará.</p>');
  } finally {
    boton.disabled = false;
    boton.textContent = 'Confirmar pedido';
  }
});

// ---------------------------------------------------------------- 4. pago
function mostrarPedido(p) {
  marcarPaso(p.estado === 'pendiente_pago' ? 4 : 5);
  $('#bloque-direccion').classList.add('oculto');
  $('#accion-confirmar').classList.add('oculto');
  $('#lineas').innerHTML = `<div class="tarjeta" style="padding:20px">
      <p style="color:var(--muted);font-size:.85rem">Pedido <span class="mono" data-pedido-id="${escapar(p.id)}">${escapar(p.id)}</span></p>
      <p style="margin:8px 0">Estado: <span class="estado estado-${escapar(p.estado)}" data-estado-pedido>${escapar(p.estado.replace('_', ' '))}</span></p>
      ${p.items.map((i) => `<div class="fila"><span>${i.cantidad}x ${escapar(i.nombre)}</span><span>${pesos(i.subtotal)}</span></div>`).join('')}
      <p style="color:var(--muted);font-size:.85rem;margin-top:10px">Despacho a: ${escapar(p.direccion.direccion)}, ${escapar(p.direccion.comuna)}</p>
    </div>`;
  pintarResumen(p, true);
  $('#accion-pago').classList.toggle('oculto', p.estado !== 'pendiente_pago');
}

$('#btn-pagar').addEventListener('click', async () => {
  const pedidoId = sessionStorage.getItem(CLAVE_PEDIDO);
  const medio = document.querySelector('input[name=medio]:checked').value;
  const boton = $('#btn-pagar');
  boton.disabled = true;
  try {
    // El monto lo fija el servidor con el total del pedido; aquí solo se elige el medio.
    const pago = await api('POST', `/api/v1/orders/${pedidoId}/payments`, { body: { medio } });
    const volver = `${location.origin}${location.pathname}?pedido=${encodeURIComponent(pedidoId)}&pago=${encodeURIComponent(pago.id)}`;
    location.href = `${pago.urlPago}?monto=${pago.monto}&medio=${encodeURIComponent(medio)}&volver=${encodeURIComponent(volver)}`;
  } catch (err) {
    avisoError(msg, err, 'No se pudo iniciar el pago.');
    boton.disabled = false;
  }
});

$('#btn-anular-pendiente').addEventListener('click', async () => {
  const pedidoId = sessionStorage.getItem(CLAVE_PEDIDO);
  const motivo = prompt('Indica el motivo de la anulación (mínimo 5 caracteres):');
  if (motivo === null) return;
  try {
    const p = await api('POST', `/api/v1/orders/${pedidoId}/cancel`, { body: { motivo: motivo.trim() } });
    sessionStorage.removeItem(CLAVE_PEDIDO);
    mostrarPedido(p);
    aviso(msg, 'ok', 'Pedido anulado.', ' El stock reservado fue liberado.');
  } catch (err) {
    avisoError(msg, err, 'No se pudo anular el pedido.');
  }
});

// Vuelta desde la pasarela: el estado "pagado" solo lo decide el servidor al
// recibir el aviso firmado del proveedor. La página consulta el pedido real.
async function verificarRetorno(pedidoId) {
  const caja = $('#resultado-pago');
  caja.classList.remove('oculto');
  aviso(caja, 'info', 'Verificando el pago con el servidor…');
  for (let intento = 0; intento < 8; intento++) {
    try {
      const p = await api('GET', `/api/v1/orders/${encodeURIComponent(pedidoId)}`);
      if (p.estado !== 'pendiente_pago' || params.get('resultado') === 'rechazado' || intento === 7) {
        mostrarPedido(p);
        if (p.estado === 'pagado') {
          sessionStorage.removeItem(CLAVE_PEDIDO);
          aviso(caja, 'ok', '¡Pago confirmado!', ` Boleta N° ${p.boleta?.folio ?? '—'} enviada a tu correo.`);
          caja.insertAdjacentHTML('beforeend', '<a class="btn btn-secundario" style="width:100%;margin-top:12px" href="pedidos.html">Ver mis pedidos</a>');
        } else if (p.estado === 'pendiente_pago') {
          aviso(caja, 'warn', params.get('resultado') === 'rechazado' ? 'El pago fue rechazado.' : 'El pago aún no se confirma.', ' Puedes intentarlo nuevamente.');
        }
        return;
      }
    } catch (err) {
      avisoError(caja, err, 'No se pudo verificar el pago.');
      return;
    }
    await new Promise((r) => setTimeout(r, 700));
  }
}

// ---------------------------------------------------------------- inicio
const pedidoRetorno = params.get('pedido');
const pedidoPendiente = sessionStorage.getItem(CLAVE_PEDIDO);
if (pedidoRetorno && sesion()) {
  verificarRetorno(pedidoRetorno);
} else if (pedidoPendiente && sesion() && !carrito().length) {
  api('GET', `/api/v1/orders/${pedidoPendiente}`)
    .then((p) => (p.estado === 'pendiente_pago' ? mostrarPedido(p) : (sessionStorage.removeItem(CLAVE_PEDIDO), pintarCarrito())))
    .catch(() => {
      sessionStorage.removeItem(CLAVE_PEDIDO);
      pintarCarrito();
    });
} else {
  pintarCarrito();
}
