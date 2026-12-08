// Direcciones del cliente (S14, S15), compartido por "Mi cuenta" y el carrito.
import { api } from './api.js';
import { escapar } from './ui.js';
import { validarFormulario, REGLAS } from './validacion.js';

export const listarDirecciones = () => api('GET', '/api/v1/clients/me/addresses');

export function htmlDirecciones(dirs, { seleccionable = false, seleccionada = null } = {}) {
  if (!dirs.length) return '<p style="color:var(--muted)">Aún no tienes direcciones guardadas.</p>';
  return dirs
    .map((d, i) => {
      const texto = `<span><strong>${escapar(d.direccion)}</strong><small>${escapar(d.comuna)}${d.provincia ? `, ${escapar(d.provincia)}` : ''}, ${escapar(d.region)}</small></span>`;
      return seleccionable
        ? `<label class="direccion"><input type="radio" name="direccionId" value="${escapar(d.id)}" ${(seleccionada ? d.id === seleccionada : i === 0) ? 'checked' : ''}>${texto}</label>`
        : `<div class="direccion">${texto}</div>`;
    })
    .join('');
}

// Envía el formulario de nueva dirección; devuelve la dirección creada.
export async function agregarDireccion(form) {
  const reglas = { direccion: REGLAS.direccion, comuna: REGLAS.comuna, provincia: REGLAS.provincia, region: REGLAS.region };
  if (!validarFormulario(form, reglas)) return null;
  const datos = Object.fromEntries(new FormData(form));
  if (!datos.provincia.trim()) delete datos.provincia;
  const d = await api('POST', '/api/v1/clients/me/addresses', { body: datos });
  form.reset();
  return d;
}
