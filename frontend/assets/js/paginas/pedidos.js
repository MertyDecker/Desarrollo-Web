// P05 Mis pedidos
//   S24 POST /api/v1/graphql — misPedidos: orders + inventory + clients en una consulta
//   S33 GET /api/v1/orders/{id}/boleta?formato=html · S19 POST /api/v1/orders/{id}/cancel
import { api, graphql } from '../api.js';
import { montarLayout, exigirSesion, NOMBRE_ESTADO, pesos, fecha, escapar, aviso, avisoError, toast, $ } from '../ui.js';
import { abrirDocumento } from '../documento.js';

const s = exigirSesion(['cliente']);
montarLayout('pedidos');

const POR_PAGINA = 10;
const CON_BOLETA = ['pagado', 'en_preparacion', 'en_despacho', 'entregado'];
const ANULABLE = ['pendiente_pago', 'pagado']; // misma regla que orders
const msg = $('#mensaje');
const lista = $('#lista');
let desde = 0;
let pedidos = [];

const CONSULTA = `query MisPedidos($limite: Int, $desde: Int) {
  misPedidos(limite: $limite, desde: $desde) {
    id estado subtotal envio empaque total creadoEn
    direccion { direccion comuna region }
    items { cantidad precioUnitario subtotal nombreAlComprar producto { id nombre categoria disponible } }
    cliente { nombre correo telefono }
  }
}`;

function htmlPedido(p, faltan) {
  const items = p.items
    .map((it, i) => {
      const sinDetalle = faltan.has(`items.${i}.producto`) || faltan.has('items');
      const extra = sinDetalle
        ? '<span class="incompleto">detalle no disponible</span>'
        : it.producto && !it.producto.disponible
          ? '<span class="etiqueta etiqueta-agotado">hoy sin stock</span>'
          : '';
      return `<li><span>${it.cantidad}x <strong>${escapar(it.nombreAlComprar)}</strong> ${extra}</span><span>${pesos(it.subtotal)}</span></li>`;
    })
    .join('');
  const contacto = faltan.has('cliente')
    ? '<span class="incompleto">Datos de contacto no disponibles en este momento.</span>'
    : p.cliente
      ? `Contacto: ${escapar(p.cliente.nombre)} · ${escapar(p.cliente.correo)}${p.cliente.telefono ? ` · ${escapar(p.cliente.telefono)}` : ''}`
      : '';
  const botones = [
    CON_BOLETA.includes(p.estado) ? `<button class="btn btn-secundario btn-chico" data-boleta="${escapar(p.id)}">Ver boleta</button>` : '',
    p.estado === 'pendiente_pago' ? `<button class="btn btn-primario btn-chico" data-pagar="${escapar(p.id)}">Pagar</button>` : '',
    ANULABLE.includes(p.estado) ? `<button class="btn btn-peligro btn-chico" data-anular="${escapar(p.id)}">Anular</button>` : ''
  ].join('');
  return `<article class="tarjeta pedido" data-pedido-id="${escapar(p.id)}" data-estado-pedido="${escapar(p.estado)}">
    <div class="pedido-cabeza">
      <div><h2>Pedido <span class="mono">${escapar(p.id.slice(0, 8))}</span></h2><small>${fecha(p.creadoEn)} · ${escapar(p.direccion?.direccion || '')}${p.direccion ? `, ${escapar(p.direccion.comuna)}` : ''}</small></div>
      <span class="estado estado-${escapar(p.estado)}">${escapar(NOMBRE_ESTADO[p.estado] || p.estado)}</span>
    </div>
    <ul class="pedido-items">${items}</ul>
    <p style="color:var(--muted);font-size:.85rem;margin-bottom:12px">${contacto}</p>
    <div class="pedido-pie">
      <span style="color:var(--muted)">Empaque ${pesos(p.empaque)} · Envío ${p.envio ? pesos(p.envio) : 'gratis'} · <strong style="color:var(--text)">Total ${pesos(p.total)}</strong></span>
      <div class="botones">${botones}</div>
    </div>
    <form class="form-anular oculto" data-form-anular="${escapar(p.id)}" novalidate>
      <label for="motivo-${escapar(p.id)}">Motivo de la anulación</label>
      <textarea id="motivo-${escapar(p.id)}" name="motivo" rows="2" minlength="5" maxlength="200" required placeholder="Ej.: me equivoqué de dirección"></textarea>
      <div class="en-linea"><button class="btn btn-peligro btn-chico" type="submit">Confirmar anulación</button><button class="btn-texto" type="button" data-cancelar-anular>Volver</button></div>
    </form>
  </article>`;
}

// Rutas de los campos que llegaron con error (resultado parcial).
function camposConError(errores, indiceBase) {
  const porPedido = new Map();
  for (const e of errores || []) {
    if (!Array.isArray(e.path) || e.path[0] !== 'misPedidos' || typeof e.path[1] !== 'number') continue;
    const i = e.path[1] + indiceBase;
    if (!porPedido.has(i)) porPedido.set(i, new Set());
    porPedido.get(i).add(e.path.slice(2).join('.'));
  }
  return porPedido;
}

async function cargar({ mas = false } = {}) {
  if (!mas) {
    desde = 0;
    pedidos = [];
  }
  let r;
  try {
    r = await graphql(CONSULTA, { limite: POR_PAGINA, desde });
  } catch (err) {
    if (!mas) lista.innerHTML = '';
    avisoError(msg, err, 'No se pudieron cargar tus pedidos.');
    msg.insertAdjacentHTML('beforeend', '<button class="btn btn-secundario btn-chico" style="margin-top:10px" data-reintentar>Reintentar</button>');
    return;
  }
  const { cuerpo, requestId } = r;
  const nuevos = cuerpo.data?.misPedidos;
  if (!nuevos) {
    // orders no respondió: sin pedidos no hay nada que mostrar.
    if (!mas) lista.innerHTML = '';
    aviso(msg, 'error', 'No se pudieron cargar tus pedidos.', ' El servicio de pedidos no está disponible. Intenta en unos segundos.', requestId);
    msg.insertAdjacentHTML('beforeend', '<button class="btn btn-secundario btn-chico" style="margin-top:10px" data-reintentar>Reintentar</button>');
    return;
  }
  const errores = camposConError(cuerpo.errors, pedidos.length);
  pedidos.push(...nuevos);
  desde += nuevos.length;

  if (cuerpo.extensions?.parcial) {
    aviso(msg, 'warn', 'Información incompleta.', ' Algunos datos no están disponibles en este momento (se marcan en cada pedido). Tus pedidos y sus estados sí están al día.', requestId);
    msg.insertAdjacentHTML('beforeend', '<button class="btn btn-secundario btn-chico" style="margin-top:10px" data-reintentar>Reintentar</button>');
  } else {
    msg.classList.add('oculto');
  }

  if (!pedidos.length) {
    lista.innerHTML = '<div class="tarjeta vacio">Aún no tienes pedidos. <a href="index.html" style="color:var(--coral)">Ver el menú</a></div>';
  } else {
    const inicio = pedidos.length - nuevos.length;
    const html = nuevos.map((p, k) => htmlPedido(p, errores.get(inicio + k) || new Set())).join('');
    if (mas) lista.insertAdjacentHTML('beforeend', html);
    else lista.innerHTML = html;
  }
  $('#btn-mas').classList.toggle('oculto', nuevos.length < POR_PAGINA);
}

msg.addEventListener('click', (e) => {
  if (e.target.matches('[data-reintentar]')) cargar();
});
$('#btn-mas').addEventListener('click', () => cargar({ mas: true }));

lista.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.boleta) {
    try {
      await abrirDocumento(`/api/v1/orders/${encodeURIComponent(b.dataset.boleta)}/boleta?formato=html`, 'Boleta electrónica');
    } catch (err) {
      avisoError(msg, err, 'No se pudo abrir la boleta.');
    }
  } else if (b.dataset.pagar) {
    sessionStorage.setItem('fk_pedido_actual', b.dataset.pagar);
    location.href = 'carrito.html';
  } else if (b.dataset.anular) {
    lista.querySelector(`[data-form-anular="${CSS.escape(b.dataset.anular)}"]`).classList.remove('oculto');
  } else if (b.hasAttribute('data-cancelar-anular')) {
    b.closest('form').classList.add('oculto');
  }
});

lista.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const id = form.dataset.formAnular;
  const motivo = form.motivo.value.trim();
  if (motivo.length < 5) {
    form.motivo.setAttribute('aria-invalid', 'true');
    toast('Escribe un motivo de al menos 5 caracteres.', 'error');
    return;
  }
  try {
    const p = await api('POST', `/api/v1/orders/${encodeURIComponent(id)}/cancel`, { body: { motivo } });
    toast(p.anulacion?.reembolso === 'pendiente' ? 'Pedido anulado. El reembolso quedó pendiente.' : 'Pedido anulado. El stock fue liberado.', 'ok');
    cargar();
  } catch (err) {
    avisoError(msg, err, 'No se pudo anular el pedido.');
  }
});

if (s) cargar();
