// P01 Menú y catálogo — S01 GET /api/v1/products (anónimo)
import { api } from '../api.js';
import { montarLayout, agregarAlCarrito, htmlFoto, escapar, pesos, toast, avisoError, $ } from '../ui.js';

montarLayout('menu');

const lista = $('#productos');
const estado = $('#estado-catalogo');
let filtro = { categoria: '', oferta: false };

function tarjeta(p) {
  const disponible = p.disponible;
  const etiqueta = !disponible
    ? '<span class="etiqueta etiqueta-agotado">Sin stock</span>'
    : p.enOferta
      ? '<span class="etiqueta etiqueta-oferta">Oferta</span> <span class="etiqueta etiqueta-ok">Stock disponible</span>'
      : '<span class="etiqueta etiqueta-ok">Stock disponible</span>';
  const precio = p.enOferta ? `<s>${pesos(p.precio)}</s>${pesos(p.precioOferta)}` : pesos(p.precio);
  return `<article class="tarjeta producto" data-producto="${escapar(p.id)}">
    <div class="producto-img">${htmlFoto(p)}</div>
    <div class="producto-cuerpo">
      <div>${etiqueta}</div>
      <h3>${escapar(p.nombre)}</h3>
      <p>${escapar(p.descripcion || '')}</p>
      <div class="producto-pie">
        <span class="precio">${precio}</span>
        <button class="btn btn-primario btn-chico" data-agregar="${escapar(p.id)}" ${disponible ? '' : 'disabled'}>⊕ Añadir al pedido</button>
      </div>
    </div>
  </article>`;
}

async function cargar() {
  estado.classList.add('oculto');
  lista.innerHTML = Array.from({ length: 6 }, () => '<div class="esqueleto"></div>').join('');
  const q = new URLSearchParams();
  if (filtro.categoria) q.set('category', filtro.categoria);
  if (filtro.oferta) q.set('oferta', 'true');
  try {
    const productos = await api('GET', `/api/v1/products${q.size ? `?${q}` : ''}`, { auth: false });
    if (!productos.length) {
      lista.innerHTML = '<div class="vacio" style="grid-column:1/-1">No hay productos en esta categoría por ahora.</div>';
      return;
    }
    lista.innerHTML = productos.map(tarjeta).join('');
    lista.querySelectorAll('[data-agregar]').forEach((b) =>
      b.addEventListener('click', () => {
        const p = productos.find((x) => x.id === b.dataset.agregar);
        agregarAlCarrito(p);
        toast(`${p.nombre} se añadió a tu pedido.`, 'ok');
      })
    );
  } catch (err) {
    lista.innerHTML = '';
    avisoError(estado, err, 'No pudimos cargar la carta.');
    const reintentar = document.createElement('button');
    reintentar.className = 'btn btn-secundario btn-chico';
    reintentar.style.marginTop = '12px';
    reintentar.textContent = 'Reintentar';
    reintentar.dataset.reintentar = '';
    reintentar.addEventListener('click', cargar);
    estado.appendChild(reintentar);
  }
}

document.querySelectorAll('.filtro').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelectorAll('.filtro').forEach((x) => x.classList.remove('activo'));
    b.classList.add('activo');
    filtro = { categoria: b.dataset.categoria || '', oferta: b.dataset.oferta === 'true' };
    cargar();
  })
);

cargar();

if (new URLSearchParams(location.search).get('cuenta') === 'eliminada') toast('Tu cuenta fue eliminada y se cerró la sesión.', 'ok');
