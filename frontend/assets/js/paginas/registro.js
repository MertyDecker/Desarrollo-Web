// P02 Crear cuenta — S08 POST /api/v1/clients y S09 POST /api/v1/clients/verify-email
import { api } from '../api.js';
import { montarLayout, aviso, avisoError, $ } from '../ui.js';
import { validarFormulario } from '../validacion.js';

montarLayout('registro');

const form = $('#form-registro');
const msg = $('#mensaje-registro');
let correoRegistrado = new URLSearchParams(location.search).get('correo') || '';

function mostrarPasoCodigo() {
  $('#paso-registro').classList.add('oculto');
  $('#paso-codigo').classList.remove('oculto');
  $('#correo-enviado').textContent = correoRegistrado;
  $('#codigo').focus();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  msg.classList.add('oculto');
  if (!validarFormulario(form)) return;
  const datos = Object.fromEntries(new FormData(form));
  if (!datos.provincia.trim()) delete datos.provincia;
  datos.correo = datos.correo.trim().toLowerCase();
  const boton = form.querySelector('button[type=submit]');
  boton.disabled = true;
  boton.textContent = 'Registrando…';
  try {
    await api('POST', '/api/v1/clients', { body: datos, auth: false });
    correoRegistrado = datos.correo;
    mostrarPasoCodigo();
  } catch (err) {
    avisoError(msg, err, err.status === 409 ? 'Ya existe una cuenta con ese correo o RUN.' : 'No se pudo crear la cuenta.');
  } finally {
    boton.disabled = false;
    boton.textContent = 'Registrarse';
  }
});

$('#form-codigo').addEventListener('submit', async (e) => {
  e.preventDefault();
  const m = $('#mensaje-codigo');
  const codigo = $('#codigo').value.trim();
  if (!/^\d{6}$/.test(codigo)) {
    aviso(m, 'error', 'El código tiene 6 dígitos.');
    return;
  }
  try {
    await api('POST', '/api/v1/clients/verify-email', { body: { correo: correoRegistrado, codigo }, auth: false });
    aviso(m, 'ok', '¡Cuenta activada!', ' Ya puedes iniciar sesión.');
    setTimeout(() => (location.href = `login.html?correo=${encodeURIComponent(correoRegistrado)}&activada=1`), 1200);
  } catch (err) {
    avisoError(m, err, 'No se pudo validar el código.');
  }
});

if (new URLSearchParams(location.search).get('validar') && correoRegistrado) mostrarPasoCodigo();
