// P06 Panel del restaurante: cada perfil ve solo sus secciones.
// La pantalla oculta lo que no corresponde, pero quien decide es el backend:
// el API Gateway exige el rol en cada ruta y el servicio lo vuelve a comprobar.
//
//   admin    pedidos (S17, S20), productos (S38, S03, S04, S05, S32), usuarios (S29–S31),
//            clientes (S26, S28), reporte (S35), despacho (S36, S37)
//   dueno    reporte (S35), productos y stock (S38, S32), pedidos y boletas (S17, S33)
//   cajero   pedidos, boletas y reenvío (S17, S33, S34)
//   despacho cola en orden de llegada, impresión y estados (S36, S37, S20)
import { api } from '../api.js';
import { montarLayout, exigirSesion, NOMBRE_ROL, NOMBRE_ESTADO, pesos, fecha, escapar, aviso, avisoError, toast, $ } from '../ui.js';
import { abrirDocumento } from '../documento.js';

const s = exigirSesion(['admin', 'dueno', 'cajero', 'despacho']);
montarLayout('panel');
const msg = $('#mensaje');
const cont = $('#contenido');

const CATEGORIAS = ['rolls', 'nigiri', 'entradas', 'promociones', 'compartir'];
const SIGUIENTE = { pagado: 'en_preparacion', en_preparacion: 'en_despacho', en_despacho: 'entregado' };
const CON_BOLETA = ['pagado', 'en_preparacion', 'en_despacho', 'entregado'];
const hoy = () => new Date().toLocaleDateString('sv-SE'); // AAAA-MM-DD local

const SECCIONES = {
  pedidos: { titulo: 'Pedidos', roles: ['admin', 'dueno', 'cajero'], cargar: seccionPedidos },
  despacho: { titulo: 'Despacho', roles: ['despacho', 'admin'], cargar: seccionDespacho },
  productos: { titulo: 'Productos', roles: ['admin', 'dueno'], cargar: seccionProductos },
  reporte: { titulo: 'Reporte de ventas', roles: ['dueno', 'admin'], cargar: seccionReporte },
  usuarios: { titulo: 'Usuarios internos', roles: ['admin'], cargar: seccionUsuarios },
  clientes: { titulo: 'Clientes', roles: ['admin'], cargar: seccionClientes }
};

function mostrarError(err, titulo) {
  avisoError(msg, err, titulo);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------------------------------------------------------------- pedidos
async function seccionPedidos() {
  cont.innerHTML = `<section class="tarjeta panel-seccion">
    <div class="en-linea" style="justify-content:space-between;margin-bottom:14px"><h2 style="margin:0">Pedidos</h2>
      <label class="en-linea">Estado <select id="f-estado"><option value="">Todos</option>${Object.entries(NOMBRE_ESTADO).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label></div>
    <div class="tabla-envoltura"><table class="tabla" id="t-pedidos"><thead><tr><th>Pedido</th><th>Fecha</th><th>Productos</th><th>Total</th><th>Estado</th><th>Acciones</th></tr></thead><tbody><tr><td colspan="6">Cargando…</td></tr></tbody></table></div>
  </section>`;
  const cargar = async () => {
    const estado = $('#f-estado').value;
    const tbody = $('#t-pedidos tbody');
    try {
      const pedidos = await api('GET', `/api/v1/orders?limit=50${estado ? `&estado=${estado}` : ''}`);
      tbody.innerHTML = pedidos.length
        ? pedidos.map(filaPedido).join('')
        : '<tr><td colspan="6" class="vacio">No hay pedidos con ese filtro.</td></tr>';
    } catch (err) {
      tbody.innerHTML = '<tr><td colspan="6">No disponible.</td></tr>';
      mostrarError(err, 'No se pudieron cargar los pedidos.');
    }
  };
  $('#f-estado').addEventListener('change', cargar);
  await cargar();
}

function filaPedido(p) {
  const acciones = [];
  if (CON_BOLETA.includes(p.estado) && p.boleta && s.rol !== 'despacho') acciones.push(`<button class="btn btn-secundario btn-chico" data-boleta="${p.id}">Boleta N° ${p.boleta.folio}</button>`);
  if (p.boleta && ['admin', 'cajero'].includes(s.rol)) acciones.push(`<button class="btn btn-secundario btn-chico" data-reenviar="${p.id}">Reenviar</button>`);
  if (s.rol === 'admin' && SIGUIENTE[p.estado]) acciones.push(`<button class="btn btn-primario btn-chico" data-avanzar="${p.id}" data-a="${SIGUIENTE[p.estado]}">→ ${NOMBRE_ESTADO[SIGUIENTE[p.estado]]}</button>`);
  if (s.rol === 'admin' && ['pagado', 'en_preparacion'].includes(p.estado)) acciones.push(`<button class="btn btn-peligro btn-chico" data-anular="${p.id}">Anular</button>`);
  const motivo = p.anulacion?.motivo ? `<br><small style="color:var(--muted)">Motivo: ${escapar(p.anulacion.motivo)}</small>` : '';
  return `<tr data-pedido-id="${escapar(p.id)}"><td class="mono">${escapar(p.id.slice(0, 8))}</td><td>${fecha(p.creadoEn)}</td>
    <td>${p.items.map((i) => `${i.cantidad}x ${escapar(i.nombre)}`).join('<br>')}</td><td>${pesos(p.total)}</td>
    <td><span class="estado estado-${escapar(p.estado)}">${escapar(NOMBRE_ESTADO[p.estado] || p.estado)}</span>${motivo}</td>
    <td><div class="en-linea">${acciones.join('') || '—'}</div></td></tr>`;
}

async function cambiarEstado(id, estado, motivo) {
  await api('PATCH', `/api/v1/orders/${encodeURIComponent(id)}/status`, { body: motivo ? { estado, motivo } : { estado } });
  toast(`Pedido ${id.slice(0, 8)}: ${NOMBRE_ESTADO[estado]}.`, 'ok');
}

// ---------------------------------------------------------------- despacho
async function seccionDespacho() {
  cont.innerHTML = `<section class="tarjeta panel-seccion"><h2>Cola de despacho (orden de llegada)</h2>
    <p style="color:var(--muted);margin-bottom:14px">Pedidos pagados, en preparación y en despacho. El primero de la lista es el más antiguo.</p>
    <div class="tabla-envoltura"><table class="tabla" id="t-cola"><thead><tr><th>Turno</th><th>Pedido</th><th>Productos</th><th>Dirección</th><th>Estado</th><th>Acciones</th></tr></thead><tbody><tr><td colspan="6">Cargando…</td></tr></tbody></table></div></section>`;
  const tbody = $('#t-cola tbody');
  try {
    const cola = await api('GET', '/api/v1/dispatch/orders');
    tbody.innerHTML = cola.length
      ? cola
          .map(
            (p) => `<tr data-pedido-id="${escapar(p.id)}"><td><strong>${p.turno}</strong></td><td class="mono">${escapar(p.id.slice(0, 8))}</td>
          <td>${p.items.map((i) => `${i.cantidad}x ${escapar(i.nombre)}`).join('<br>')}</td>
          <td>${escapar(p.direccion?.direccion || '')}, ${escapar(p.direccion?.comuna || '')}</td>
          <td><span class="estado estado-${escapar(p.estado)}">${escapar(NOMBRE_ESTADO[p.estado])}</span></td>
          <td><div class="en-linea"><button class="btn btn-secundario btn-chico" data-imprimir="${p.id}">Imprimir orden</button>${
            SIGUIENTE[p.estado] ? `<button class="btn btn-primario btn-chico" data-avanzar="${p.id}" data-a="${SIGUIENTE[p.estado]}">→ ${NOMBRE_ESTADO[SIGUIENTE[p.estado]]}</button>` : ''
          }</div></td></tr>`
          )
          .join('')
      : '<tr><td colspan="6" class="vacio">No hay pedidos por despachar.</td></tr>';
  } catch (err) {
    tbody.innerHTML = '<tr><td colspan="6">No disponible.</td></tr>';
    mostrarError(err, 'No se pudo cargar la cola de despacho.');
  }
}

// ---------------------------------------------------------------- productos
async function seccionProductos() {
  const esAdmin = s.rol === 'admin';
  cont.innerHTML = `${
    esAdmin
      ? `<section class="tarjeta panel-seccion"><h2>Agregar producto</h2>
    <form id="form-producto" class="rejilla-form" novalidate>
      <div class="campo"><label for="np-nombre">Nombre</label><input id="np-nombre" name="nombre" required maxlength="80"></div>
      <div class="campo"><label for="np-categoria">Categoría</label><select id="np-categoria" name="categoria">${CATEGORIAS.map((c) => `<option>${c}</option>`).join('')}</select></div>
      <div class="campo ancho"><label for="np-descripcion">Descripción</label><input id="np-descripcion" name="descripcion" maxlength="300"></div>
      <div class="campo"><label for="np-precio">Precio (CLP)</label><input id="np-precio" name="precio" type="number" min="1" required></div>
      <div class="campo"><label for="np-oferta">Precio de oferta (opcional)</label><input id="np-oferta" name="precioOferta" type="number" min="1"></div>
      <div class="campo"><label for="np-stock">Stock</label><input id="np-stock" name="stock" type="number" min="0" required value="10"></div>
      <div class="ancho"><button class="btn btn-primario" type="submit">Agregar al menú</button></div>
    </form></section>`
      : ''
  }
  <section class="tarjeta panel-seccion"><h2>Productos y disponibilidad</h2>
    <div class="tabla-envoltura"><table class="tabla" id="t-productos"><thead><tr><th>Producto</th><th>Categoría</th><th>Precio</th>${esAdmin ? '<th>Oferta</th>' : ''}<th>Stock</th><th>Acciones</th></tr></thead><tbody><tr><td colspan="6">Cargando…</td></tr></tbody></table></div></section>`;

  const tbody = $('#t-productos tbody');
  let productos = [];
  const pintar = async () => {
    try {
      productos = await api('GET', '/api/v1/admin/products');
      tbody.innerHTML = productos
        .map(
          (p) => `<tr data-producto-id="${p.id}"><td><strong>${escapar(p.nombre)}</strong><br><small style="color:var(--muted)">${escapar(p.descripcion || '')}</small></td>
        <td>${escapar(p.categoria)}</td>
        <td>${esAdmin ? `<input type="number" min="1" value="${p.precio}" data-campo="precio" aria-label="Precio de ${escapar(p.nombre)}" style="width:96px">` : pesos(p.precio)}</td>
        ${esAdmin ? `<td><input type="number" min="1" value="${p.precioOferta ?? ''}" placeholder="sin oferta" data-campo="precioOferta" aria-label="Oferta de ${escapar(p.nombre)}" style="width:110px"></td>` : ''}
        <td><input type="number" min="0" value="${p.stock}" data-campo="stock" aria-label="Stock de ${escapar(p.nombre)}" style="width:80px"> ${p.disponible ? '<span class="etiqueta etiqueta-ok">disponible</span>' : '<span class="etiqueta etiqueta-agotado">sin stock</span>'}</td>
        <td><div class="en-linea"><button class="btn btn-primario btn-chico" data-guardar="${p.id}">Guardar</button>${esAdmin ? `<button class="btn btn-peligro btn-chico" data-baja="${p.id}">Dar de baja</button>` : ''}</div></td></tr>`
        )
        .join('');
    } catch (err) {
      tbody.innerHTML = '<tr><td colspan="6">No disponible.</td></tr>';
      mostrarError(err, 'No se pudieron cargar los productos.');
    }
  };

  tbody.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const fila = b.closest('tr');
    const p = productos.find((x) => x.id === fila.dataset.productoId);
    const valor = (c) => fila.querySelector(`[data-campo="${c}"]`)?.value.trim();
    try {
      if (b.dataset.guardar) {
        const stock = Number(valor('stock'));
        if (esAdmin) {
          const precio = Number(valor('precio'));
          const oferta = valor('precioOferta') ? Number(valor('precioOferta')) : null;
          if (oferta !== null && oferta >= precio) return toast('La oferta debe ser menor que el precio normal.', 'error');
          await api('PUT', `/api/v1/products/${p.id}`, {
            body: { nombre: p.nombre, descripcion: p.descripcion || '', precio, precioOferta: oferta, stock, categoria: p.categoria, imagen: p.imagen }
          });
        } else {
          await api('PATCH', `/api/v1/products/${p.id}/stock`, { body: { stock } });
        }
        toast(`${p.nombre}: cambios guardados.`, 'ok');
      } else if (b.dataset.baja) {
        if (!confirm(`¿Dar de baja "${p.nombre}"? Deja de aparecer en el menú; los pedidos antiguos se conservan.`)) return;
        await api('DELETE', `/api/v1/products/${p.id}`);
        toast(`${p.nombre} dado de baja.`, 'ok');
      }
      await pintar();
    } catch (err) {
      mostrarError(err, 'No se pudo guardar el producto.');
    }
  });

  $('#form-producto')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const body = { nombre: f.nombre.trim(), descripcion: f.descripcion.trim(), categoria: f.categoria, precio: Number(f.precio), stock: Number(f.stock) };
    if (f.precioOferta) body.precioOferta = Number(f.precioOferta);
    if (!body.nombre || !(body.precio > 0) || !(body.stock >= 0)) return toast('Completa nombre, precio y stock.', 'error');
    if (body.precioOferta && body.precioOferta >= body.precio) return toast('La oferta debe ser menor que el precio normal.', 'error');
    try {
      const nuevo = await api('POST', '/api/v1/products', { body });
      toast(`${nuevo.nombre} agregado al menú.`, 'ok');
      e.target.reset();
      await pintar();
    } catch (err) {
      mostrarError(err, 'No se pudo agregar el producto.');
    }
  });
  await pintar();
}

// ---------------------------------------------------------------- reporte
async function seccionReporte() {
  const inicioMes = hoy().slice(0, 8) + '01';
  cont.innerHTML = `<section class="tarjeta panel-seccion"><h2>Reporte de ventas</h2>
    <form id="form-reporte" class="en-linea" style="margin-bottom:18px"><label class="en-linea">Desde <input type="date" name="desde" value="${inicioMes}"></label>
      <label class="en-linea">Hasta <input type="date" name="hasta" value="${hoy()}"></label><button class="btn btn-primario btn-chico">Ver</button></form>
    <div id="reporte"></div></section>`;
  const ver = async () => {
    const f = Object.fromEntries(new FormData($('#form-reporte')));
    try {
      const r = await api('GET', `/api/v1/reports/sales?desde=${f.desde}&hasta=${f.hasta}`);
      $('#reporte').innerHTML = `<div class="kpis">
        <div class="tarjeta kpi"><small>Ventas</small><strong data-kpi="ventas">${r.cantidadVentas}</strong></div>
        <div class="tarjeta kpi"><small>Total vendido</small><strong data-kpi="total">${pesos(r.totalVendido)}</strong></div>
        <div class="tarjeta kpi"><small>Neto / IVA</small><strong>${pesos(r.neto)}</strong><br><small>IVA ${pesos(r.iva)}</small></div>
        <div class="tarjeta kpi"><small>Ticket promedio</small><strong>${pesos(r.ticketPromedio)}</strong></div>
        <div class="tarjeta kpi"><small>Anuladas</small><strong>${r.anuladas.cantidad}</strong><br><small>${pesos(r.anuladas.total)}</small></div></div>
        <div class="dos-columnas" style="padding:0;gap:18px">
        <div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Día</th><th>Ventas</th><th>Total</th></tr></thead><tbody>${
          r.porDia.map((d) => `<tr><td>${escapar(d.fecha)}</td><td>${d.cantidad}</td><td>${pesos(d.total)}</td></tr>`).join('') || '<tr><td colspan="3">Sin ventas.</td></tr>'
        }</tbody></table></div>
        <div class="tabla-envoltura"><table class="tabla"><thead><tr><th>Producto</th><th>Unidades</th><th>Total</th></tr></thead><tbody>${
          r.porProducto.map((p) => `<tr><td>${escapar(p.nombre)}</td><td>${p.unidades}</td><td>${pesos(p.total)}</td></tr>`).join('') || '<tr><td colspan="3">Sin ventas.</td></tr>'
        }</tbody></table></div></div>`;
    } catch (err) {
      mostrarError(err, 'No se pudo generar el reporte.');
    }
  };
  $('#form-reporte').addEventListener('submit', (e) => {
    e.preventDefault();
    ver();
  });
  await ver();
}

// ---------------------------------------------------------------- usuarios internos
async function seccionUsuarios() {
  cont.innerHTML = `<section class="tarjeta panel-seccion"><h2>Crear usuario interno</h2>
    <form id="form-usuario" class="rejilla-form" novalidate>
      <div class="campo"><label for="nu-nombre">Nombre</label><input id="nu-nombre" name="nombre" required minlength="2"></div>
      <div class="campo"><label for="nu-correo">Correo</label><input id="nu-correo" name="correo" type="email" required></div>
      <div class="campo"><label for="nu-rol">Perfil</label><select id="nu-rol" name="rol">${['dueno', 'cajero', 'despacho', 'admin'].map((r) => `<option value="${r}">${NOMBRE_ROL[r]}</option>`).join('')}</select></div>
      <div class="campo"><label for="nu-password">Contraseña inicial</label><input id="nu-password" name="password" type="password" minlength="8" required autocomplete="new-password"></div>
      <div class="ancho"><button class="btn btn-primario" type="submit">Crear usuario</button></div>
    </form></section>
    <section class="tarjeta panel-seccion"><h2>Usuarios</h2><div class="tabla-envoltura"><table class="tabla" id="t-usuarios"><thead><tr><th>Nombre</th><th>Correo</th><th>Perfil</th><th>Estado</th><th>Acción</th></tr></thead><tbody></tbody></table></div></section>`;
  const pintar = async () => {
    try {
      const us = await api('GET', '/api/v1/users');
      $('#t-usuarios tbody').innerHTML = us
        .map(
          (u) => `<tr><td>${escapar(u.nombre || '—')}</td><td>${escapar(u.correo)}</td><td>${escapar(NOMBRE_ROL[u.rol] || u.rol)}</td>
        <td><span class="etiqueta ${u.estado === 'activo' ? 'etiqueta-ok' : 'etiqueta-agotado'}">${escapar(u.estado)}</span></td>
        <td>${u.id === 'admin-1' ? '—' : `<button class="btn btn-secundario btn-chico" data-usuario="${escapar(u.id)}" data-estado="${u.estado === 'activo' ? 'bloqueado' : 'activo'}">${u.estado === 'activo' ? 'Bloquear' : 'Reactivar'}</button>`}</td></tr>`
        )
        .join('');
    } catch (err) {
      mostrarError(err, 'No se pudieron cargar los usuarios.');
    }
  };
  $('#form-usuario').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (f.password.length < 8) return toast('La contraseña debe tener al menos 8 caracteres.', 'error');
    try {
      await api('POST', '/api/v1/users', { body: { nombre: f.nombre.trim(), correo: f.correo.trim(), rol: f.rol, password: f.password } });
      toast('Usuario creado.', 'ok');
      e.target.reset();
      await pintar();
    } catch (err) {
      mostrarError(err, 'No se pudo crear el usuario.');
    }
  });
  $('#t-usuarios').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-usuario]');
    if (!b) return;
    try {
      await api('PATCH', `/api/v1/users/${encodeURIComponent(b.dataset.usuario)}`, { body: { estado: b.dataset.estado } });
      toast('Estado actualizado.', 'ok');
      await pintar();
    } catch (err) {
      mostrarError(err, 'No se pudo cambiar el estado.');
    }
  });
  await pintar();
}

// ---------------------------------------------------------------- clientes
async function seccionClientes() {
  cont.innerHTML = `<section class="tarjeta panel-seccion"><h2>Clientes</h2>
    <form id="form-buscar" class="en-linea" style="margin-bottom:14px"><input name="q" placeholder="Nombre, correo o RUN" minlength="2" aria-label="Buscar cliente"><button class="btn btn-secundario btn-chico">Buscar</button></form>
    <div class="tabla-envoltura"><table class="tabla" id="t-clientes"><thead><tr><th>Nombre</th><th>RUN</th><th>Correo</th><th>Teléfono</th><th>Estado</th><th>Acción</th></tr></thead><tbody></tbody></table></div></section>`;
  const pintar = async () => {
    const q = $('#form-buscar').q.value.trim();
    try {
      const cs = await api('GET', `/api/v1/admin/clients?limit=50${q.length >= 2 ? `&q=${encodeURIComponent(q)}` : ''}`);
      $('#t-clientes tbody').innerHTML =
        cs
          .map(
            (c) => `<tr><td>${escapar(c.nombre)}</td><td class="mono">${escapar(c.run)}</td><td>${escapar(c.correo)}</td><td>${escapar(c.telefono)}</td>
        <td><span class="etiqueta ${c.estado === 'activo' ? 'etiqueta-ok' : c.estado === 'bloqueado' ? 'etiqueta-agotado' : 'etiqueta-neutra'}">${escapar(c.estado)}</span></td>
        <td>${['activo', 'bloqueado'].includes(c.estado) ? `<button class="btn btn-secundario btn-chico" data-cliente="${c.id}" data-estado="${c.estado === 'activo' ? 'bloqueado' : 'activo'}">${c.estado === 'activo' ? 'Bloquear' : 'Reactivar'}</button>` : '—'}</td></tr>`
          )
          .join('') || '<tr><td colspan="6" class="vacio">Sin resultados.</td></tr>';
    } catch (err) {
      mostrarError(err, 'No se pudieron cargar los clientes.');
    }
  };
  $('#form-buscar').addEventListener('submit', (e) => {
    e.preventDefault();
    pintar();
  });
  $('#t-clientes').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cliente]');
    if (!b) return;
    try {
      await api('PATCH', `/api/v1/admin/clients/${b.dataset.cliente}`, { body: { estado: b.dataset.estado } });
      toast('Estado del cliente actualizado.', 'ok');
      await pintar();
    } catch (err) {
      mostrarError(err, 'No se pudo cambiar el estado.');
    }
  });
  await pintar();
}

// ---------------------------------------------------------------- acciones comunes
cont.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  try {
    if (b.dataset.boleta) {
      await abrirDocumento(`/api/v1/orders/${encodeURIComponent(b.dataset.boleta)}/boleta?formato=html`, 'Boleta');
    } else if (b.dataset.imprimir) {
      await abrirDocumento(`/api/v1/dispatch/orders/${encodeURIComponent(b.dataset.imprimir)}/print`, 'Orden de despacho');
    } else if (b.dataset.reenviar) {
      const r = await api('POST', `/api/v1/orders/${encodeURIComponent(b.dataset.reenviar)}/boleta/resend`);
      toast(`Boleta N° ${r.folio} reenviada al correo del cliente.`, 'ok');
    } else if (b.dataset.avanzar) {
      await cambiarEstado(b.dataset.avanzar, b.dataset.a);
      abrir(actual);
    } else if (b.dataset.anular) {
      const motivo = prompt('Motivo de la anulación (mínimo 5 caracteres):');
      if (motivo === null) return;
      if (motivo.trim().length < 5) return toast('El motivo debe tener al menos 5 caracteres.', 'error');
      await cambiarEstado(b.dataset.anular, 'cancelado', motivo.trim());
      abrir(actual);
    }
  } catch (err) {
    mostrarError(err, 'No se pudo completar la acción.');
  }
});

// ---------------------------------------------------------------- navegación
let actual = null;
function abrir(id) {
  actual = id;
  msg.classList.add('oculto');
  document.querySelectorAll('.pestana').forEach((p) => p.classList.toggle('activa', p.dataset.seccion === id));
  history.replaceState(null, '', `#${id}`);
  SECCIONES[id].cargar();
}

if (s) {
  $('#subtitulo').textContent = `Sesión: ${NOMBRE_ROL[s.rol]} (${s.correo}). Solo ves las secciones de tu perfil.`;
  const propias = Object.entries(SECCIONES).filter(([, v]) => v.roles.includes(s.rol));
  $('#pestanas').innerHTML = propias.map(([k, v]) => `<button class="pestana" data-seccion="${k}">${v.titulo}</button>`).join('');
  $('#pestanas').addEventListener('click', (e) => e.target.dataset.seccion && abrir(e.target.dataset.seccion));
  const pedida = location.hash.slice(1);
  abrir(propias.some(([k]) => k === pedida) ? pedida : propias[0][0]);
}
