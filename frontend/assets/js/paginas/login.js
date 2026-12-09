// P04 Iniciar sesión — S10 POST /api/v1/auth/login
import { api, guardarSesion, sesion } from '../api.js';
import { montarLayout, aviso, avisoError, STAFF, $ } from '../ui.js';

const params = new URLSearchParams(location.search);
const volver = params.get('volver');
// Solo se permite volver a una página propia (evita redirecciones abiertas).
const destinoSeguro = (rol) => (volver && /^[a-z-]+\.html(\?[\w=&%.-]*)?$/i.test(volver) ? volver : STAFF.includes(rol) ? 'panel.html' : 'index.html');

if (sesion()) location.href = destinoSeguro(sesion().rol);
montarLayout('login');

const msg = $('#mensaje');
if (params.get('motivo') === 'expirada') aviso(msg, 'warn', 'Tu sesión expiró o fue cerrada.', ' Inicia sesión nuevamente para continuar.');
if (params.get('activada')) aviso(msg, 'ok', 'Cuenta activada.', ' Ingresa con tu correo y contraseña.');
if (params.get('correo')) $('#correo').value = params.get('correo');

$('#form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const correo = $('#correo').value.trim().toLowerCase();
  const password = $('#password').value;
  if (!correo || !password) {
    aviso(msg, 'error', 'Ingresa tu correo y contraseña.');
    return;
  }
  const boton = e.target.querySelector('button');
  boton.disabled = true;
  try {
    const r = await api('POST', '/api/v1/auth/login', { body: { correo, password }, auth: false });
    guardarSesion(r, correo);
    location.href = destinoSeguro(r.rol);
  } catch (err) {
    if (err.status === 403 && /validar/i.test(err.message)) {
      aviso(msg, 'warn', 'Debes validar tu correo antes de iniciar sesión.', '', err.requestId);
      msg.insertAdjacentHTML('beforeend', `<p style="margin-top:8px"><a style="color:var(--coral)" href="registro.html?validar=1&correo=${encodeURIComponent(correo)}">Ingresar el código de verificación</a></p>`);
    } else {
      avisoError(msg, err, 'No se pudo iniciar sesión.');
    }
  } finally {
    boton.disabled = false;
  }
});
