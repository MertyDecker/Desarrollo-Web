// Mi cuenta — S12/S13 perfil y S14/S15 direcciones (solo el propio cliente)
import { api, cerrarSesionLocal } from '../api.js';
import { montarLayout, exigirSesion, avisoError, toast, vaciarCarrito, $ } from '../ui.js';
import { validarFormulario, REGLAS } from '../validacion.js';
import { listarDirecciones, htmlDirecciones, agregarDireccion } from '../direcciones.js';

const s = exigirSesion(['cliente']);
montarLayout('cuenta');
const msg = $('#mensaje');

async function cargar() {
  try {
    const p = await api('GET', '/api/v1/clients/me');
    $('#p-run').value = p.run;
    $('#p-correo').value = p.correo;
    $('#p-nombre').value = p.nombre;
    $('#p-telefono').value = p.telefono;
    $('#lista-direcciones').innerHTML = htmlDirecciones(await listarDirecciones());
  } catch (err) {
    avisoError(msg, err, 'No se pudo cargar tu cuenta.');
  }
}

$('#form-perfil').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!validarFormulario(e.target, { nombre: REGLAS.nombre, telefono: REGLAS.telefono })) return;
  try {
    await api('PUT', '/api/v1/clients/me', { body: { nombre: $('#p-nombre').value.trim(), telefono: $('#p-telefono').value.trim() } });
    toast('Datos actualizados.', 'ok');
  } catch (err) {
    avisoError(msg, err);
  }
});

$('#form-direccion').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    if (await agregarDireccion(e.target)) {
      toast('Dirección agregada.', 'ok');
      $('#lista-direcciones').innerHTML = htmlDirecciones(await listarDirecciones());
    }
  } catch (err) {
    avisoError(msg, err, 'No se pudo agregar la dirección.');
  }
});

// S39 Eliminar mi cuenta: clients anonimiza los datos y auth borra la credencial
// y revoca este mismo token. Los pedidos se conservan sin datos personales.
$('#form-eliminar').addEventListener('submit', async (e) => {
  e.preventDefault();
  const confirmacion = $('#e-confirmacion').value.trim();
  if (confirmacion !== 'ELIMINAR') {
    $('#e-confirmacion').setAttribute('aria-invalid', 'true');
    return toast('Escribe ELIMINAR en mayúsculas para confirmar.', 'error');
  }
  try {
    await api('DELETE', '/api/v1/clients/me', { body: { confirmacion } });
    cerrarSesionLocal();
    vaciarCarrito();
    location.href = 'index.html?cuenta=eliminada';
  } catch (err) {
    avisoError(msg, err, 'No se pudo eliminar la cuenta.');
  }
});

if (s) cargar();
