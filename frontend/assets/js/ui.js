// Componentes compartidos: encabezado según la sesión, carrito, avisos y formato.
import { api, sesion, cerrarSesionLocal } from './api.js';

export const STAFF = ['admin', 'dueno', 'cajero', 'despacho'];
export const NOMBRE_ROL = { cliente: 'Cliente', admin: 'Administrador', dueno: 'Dueño', cajero: 'Cajero', despacho: 'Encargado de despacho' };
export const NOMBRE_ESTADO = {
  pendiente_pago: 'Pendiente de pago',
  pagado: 'Pagado',
  en_preparacion: 'En preparación',
  en_despacho: 'En despacho',
  entregado: 'Entregado',
  cancelado: 'Anulado'
};

export const pesos = (n) => `$${Number(n || 0).toLocaleString('es-CL')}`;
export const fecha = (iso) => (iso ? new Date(iso).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' }) : '—');
export const $ = (sel, raiz = document) => raiz.querySelector(sel);

export function escapar(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Foto del producto: la API no guarda imágenes para el catálogo inicial, así que
// se usan las fotos de los mockups por nombre; los productos nuevos usan su URL
// (si la tienen) o un ícono.
const FOTOS = {
  'dragon roll': 'dragon-roll', 'salmon nigiri': 'salmon-nigiri', 'spicy tuna roll': 'spicy-tuna-roll',
  'rainbow roll': 'rainbow-roll', 'california roll': 'california-roll', 'unagi roll': 'unagi-roll'
};
export function foto(producto) {
  const local = FOTOS[String(producto.nombre || '').toLowerCase()];
  if (local) return `assets/img/${local}.jpg`;
  if (producto.imagen && /^https?:\/\//.test(producto.imagen)) return producto.imagen;
  return null;
}
export function htmlFoto(producto, clase = '') {
  const src = foto(producto);
  return src ? `<img class="${clase}" src="${escapar(src)}" alt="${escapar(producto.nombre)}" loading="lazy">` : `<div class="sin-foto ${clase}" aria-hidden="true">🍣</div>`;
}

// ---- Avisos -----------------------------------------------------------------
export function aviso(contenedor, tipo, titulo, texto = '', requestId = null) {
  contenedor.innerHTML = `<div class="aviso aviso-${tipo}" role="${tipo === 'error' ? 'alert' : 'status'}"><div><strong>${escapar(titulo)}</strong>${texto ? escapar(texto) : ''}${
    requestId ? `<span class="seguimiento">Código de seguimiento: ${escapar(requestId)}</span>` : ''
  }</div></div>`;
  contenedor.classList.remove('oculto');
}
export function avisoError(contenedor, err, titulo = 'No se pudo completar la operación.') {
  aviso(contenedor, 'error', titulo, ` ${err.message}`, err.requestId);
}

export function toast(texto, tipo = '') {
  let zona = $('.toast-zona');
  if (!zona) {
    zona = document.createElement('div');
    zona.className = 'toast-zona';
    zona.setAttribute('aria-live', 'polite');
    document.body.appendChild(zona);
  }
  const t = document.createElement('div');
  t.className = `toast ${tipo}`;
  t.textContent = texto;
  zona.appendChild(t);
  setTimeout(() => t.remove(), 4500);
}

// ---- Carrito (solo en el navegador; el precio final lo calcula el servidor) --
const CLAVE_CARRITO = 'fk_carrito';
export function carrito() {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_CARRITO) || '[]');
  } catch {
    return [];
  }
}
export function guardarCarrito(items) {
  localStorage.setItem(CLAVE_CARRITO, JSON.stringify(items));
  actualizarContador();
}
export function agregarAlCarrito(p) {
  const items = carrito();
  const existe = items.find((i) => i.productoId === p.id);
  if (existe) existe.cantidad = Math.min(existe.cantidad + 1, 20);
  else items.push({ productoId: p.id, nombre: p.nombre, precio: p.precioOferta ?? p.precio, imagen: foto(p), cantidad: 1 });
  guardarCarrito(items);
}
export function vaciarCarrito() {
  guardarCarrito([]);
}
function actualizarContador() {
  const n = carrito().reduce((s, i) => s + i.cantidad, 0);
  document.querySelectorAll('[data-contador-carrito]').forEach((e) => (e.textContent = `${n} ${n === 1 ? 'Artículo' : 'Artículos'}`));
}

// ---- Encabezado y pie ----------------------------------------------------------
export function montarLayout(activo) {
  const s = sesion();
  const enlaces = [
    { href: 'index.html', id: 'menu', texto: 'Menú' },
    ...(!s ? [{ href: 'registro.html', id: 'registro', texto: 'Registro' }] : []),
    ...(!s || s.rol === 'cliente' ? [{ href: 'carrito.html', id: 'carrito', texto: 'Carrito' }] : []),
    ...(s?.rol === 'cliente' ? [{ href: 'pedidos.html', id: 'pedidos', texto: 'Mis pedidos' }, { href: 'cuenta.html', id: 'cuenta', texto: 'Mi cuenta' }] : []),
    ...(s && STAFF.includes(s.rol) ? [{ href: 'panel.html', id: 'panel', texto: 'Panel' }] : [])
  ];
  const cab = document.createElement('header');
  cab.className = 'cabecera';
  cab.innerHTML = `<div class="contenedor">
    <a class="marca" href="index.html"><span class="marca-logo">F</span><span class="marca-texto"><strong>FUKUSUKE</strong><span>SUSHI DELIVERY</span></span></a>
    <button class="menu-movil" aria-label="Abrir menú" aria-expanded="false">☰</button>
    <nav class="nav" aria-label="Principal">${enlaces.map((e) => `<a href="${e.href}" class="${e.id === activo ? 'activo' : ''}">${e.texto}</a>`).join('')}${
      s ? `<span class="nav-usuario">Sesión: <strong>${escapar(s.correo || '')}</strong> · ${NOMBRE_ROL[s.rol] || s.rol}</span>` : ''
    }</nav>
    <div class="acciones">
      ${s ? `<div class="usuario"><strong>${escapar(s.correo || '')}</strong>${NOMBRE_ROL[s.rol] || s.rol}</div><button class="btn btn-secundario btn-chico" data-salir>Salir</button>`
          : `<a href="login.html" class="btn-texto" style="text-decoration:none;color:var(--text)">Iniciar Sesión</a>`}
      ${!s || s.rol === 'cliente' ? `<a href="carrito.html" class="btn-carrito">🛍 <span data-contador-carrito>0 Artículos</span></a>` : ''}
    </div></div>`;
  document.body.prepend(cab);
  const nav = $('.nav', cab);
  $('.menu-movil', cab).addEventListener('click', (e) => {
    nav.classList.toggle('abierto');
    e.currentTarget.setAttribute('aria-expanded', nav.classList.contains('abierto'));
  });
  $('[data-salir]', cab)?.addEventListener('click', async () => {
    try {
      await api('POST', '/api/v1/auth/logout', { redirigir401: false }); // revoca el token en el servidor
    } catch {
      // aunque el servidor no responda, la sesión local se cierra igual
    }
    cerrarSesionLocal();
    location.href = 'index.html';
  });

  const pie = document.createElement('footer');
  pie.className = 'pie';
  pie.innerHTML = `<div class="contenedor"><span>© Fukusuke Sushi Delivery · Maipú, Santiago · Despacho gratuito en un radio de 3 km</span><span>Datos ficticios · entorno de pruebas</span></div>`;
  document.body.appendChild(pie);
  actualizarContador();
}

// Exige sesión con alguno de los roles indicados; si no, envía al login.
export function exigirSesion(roles) {
  const s = sesion();
  if (!s) {
    const volver = encodeURIComponent(location.pathname.split('/').pop() + location.search);
    location.href = `login.html?volver=${volver}`;
    return null;
  }
  if (roles && !roles.includes(s.rol)) {
    location.href = STAFF.includes(s.rol) ? 'panel.html' : 'index.html';
    return null;
  }
  return s;
}
