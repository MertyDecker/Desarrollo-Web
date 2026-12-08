// Validaciones del formulario en el navegador. Son solo ayuda para el usuario:
// el backend vuelve a validar todo (RUN módulo 11, correo, teléfono, largo).
export function runValido(entrada) {
  const limpio = String(entrada || '').replace(/[.\s]/g, '').toUpperCase();
  const m = /^(\d{7,8})-?([\dK])$/.exec(limpio);
  if (!m) return false;
  let suma = 0;
  let factor = 2;
  for (let i = m[1].length - 1; i >= 0; i--) {
    suma += Number(m[1][i]) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const r = 11 - (suma % 11);
  return m[2] === (r === 11 ? '0' : r === 10 ? 'K' : String(r));
}

export const REGLAS = {
  run: (v) => (runValido(v) ? '' : 'RUN inválido (revisa el dígito verificador).'),
  nombre: (v) => (v.trim().length >= 2 ? '' : 'Ingresa tu nombre.'),
  direccion: (v) => (v.trim().length >= 5 ? '' : 'Ingresa una dirección de al menos 5 caracteres.'),
  comuna: (v) => (v.trim().length >= 2 ? '' : 'Ingresa la comuna.'),
  provincia: (v) => (!v.trim() || v.trim().length >= 2 ? '' : 'Provincia demasiado corta.'),
  region: (v) => (v.trim().length >= 2 ? '' : 'Ingresa la región.'),
  correo: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? '' : 'Correo inválido.'),
  telefono: (v) => (/^\+?[0-9 ]{8,16}$/.test(v.trim()) ? '' : 'Teléfono inválido (8 a 16 dígitos).'),
  password: (v) => (v.length >= 8 ? '' : 'La contraseña debe tener al menos 8 caracteres.')
};

// Marca los campos con error y devuelve true si todo está bien.
export function validarFormulario(form, reglas = REGLAS) {
  let ok = true;
  for (const [nombre, regla] of Object.entries(reglas)) {
    const input = form.elements[nombre];
    if (!input) continue;
    const error = regla(input.value);
    input.setAttribute('aria-invalid', error ? 'true' : 'false');
    const span = input.parentElement.querySelector('.error-campo');
    if (span) span.textContent = error;
    if (error) ok = false;
  }
  return ok;
}
