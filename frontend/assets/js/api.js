// Cliente de la API de Fukusuke. Toda llamada pasa por el API Gateway (único
// punto público). El navegador nunca habla con los servicios internos.
//
// - Cada solicitud lleva un x-request-id generado aquí ("web-…"): el gateway lo
//   respeta y lo propaga a los servicios, así una acción de la pantalla se puede
//   seguir en los logs del backend (correlación para las evidencias).
// - El token de sesión se guarda en sessionStorage (dura lo que la pestaña) y
//   solo viaja en la cabecera Authorization hacia el gateway.

export const API_BASE = window.FUKUSUKE_API || `${location.protocol}//${location.hostname}:8080`;
const CLAVE_SESION = 'fk_sesion';
const TIEMPO_MAXIMO_MS = 10000;

export class ErrorApi extends Error {
  constructor(mensaje, { status = 0, requestId = null, cuerpo = null, tipo = 'http' } = {}) {
    super(mensaje);
    this.status = status;
    this.requestId = requestId;
    this.cuerpo = cuerpo;
    this.tipo = tipo; // http | red | tiempo
  }
}

// ---- Sesión -------------------------------------------------------------------
export function sesion() {
  try {
    const s = JSON.parse(sessionStorage.getItem(CLAVE_SESION) || 'null');
    if (!s || !s.token) return null;
    if (s.expira && Date.now() > s.expira) return null; // vencida: el gateway también la rechazaría
    return s;
  } catch {
    return null;
  }
}

export function guardarSesion({ token, expiraEn, rol }, correo) {
  sessionStorage.setItem(CLAVE_SESION, JSON.stringify({ token, rol, correo, expira: Date.now() + expiraEn * 1000 }));
}

export function cerrarSesionLocal() {
  sessionStorage.removeItem(CLAVE_SESION);
}

function nuevoRequestId() {
  const r = crypto.getRandomValues(new Uint8Array(8));
  return `web-${Array.from(r, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

// Registro de las últimas solicitudes (sin tokens). Lo usan las pruebas E2E y
// el panel "Detalle técnico" para enlazar la pantalla con el backend.
window.__fkTrazas = window.__fkTrazas || [];
function anotar(t) {
  window.__fkTrazas.push(t);
  if (window.__fkTrazas.length > 100) window.__fkTrazas.shift();
}

/**
 * Llama a la API. Devuelve el cuerpo JSON (o texto) y lanza ErrorApi si la
 * respuesta no es 2xx. Si la ruta es protegida y el gateway responde 401, la
 * sesión local se borra y se envía al usuario a iniciar sesión.
 */
export async function api(metodo, ruta, { body, headers = {}, auth = true, redirigir401 = true, crudo = false, meta = false } = {}) {
  const requestId = nuevoRequestId();
  const h = { 'x-request-id': requestId, ...headers };
  const s = sesion();
  if (auth && s) h.authorization = `Bearer ${s.token}`;
  if (body !== undefined) h['content-type'] = 'application/json';
  const inicio = performance.now();
  let res;
  try {
    res = await fetch(`${API_BASE}${ruta}`, {
      method: metodo,
      headers: h,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS)
    });
  } catch (err) {
    const tiempo = err.name === 'TimeoutError';
    anotar({ requestId, metodo, ruta, status: 0, ms: Math.round(performance.now() - inicio), error: err.name });
    throw new ErrorApi(
      tiempo ? 'El servidor no respondió a tiempo. Intenta nuevamente en unos segundos.' : 'No se pudo conectar con el servidor. Revisa que el backend esté en marcha.',
      { requestId, tipo: tiempo ? 'tiempo' : 'red' }
    );
  }
  const rid = res.headers.get('x-request-id') || requestId;
  const tipo = res.headers.get('content-type') || '';
  let cuerpo = null;
  if (res.status !== 204) cuerpo = tipo.includes('json') && !crudo ? await res.json().catch(() => null) : await res.text();
  anotar({ requestId: rid, metodo, ruta, status: res.status, ms: Math.round(performance.now() - inicio), replay: res.headers.get('idempotent-replay') === 'true' });

  if (res.ok) return meta ? { cuerpo, requestId: rid } : cuerpo;

  if (res.status === 401 && auth && s && redirigir401) {
    cerrarSesionLocal();
    const volver = encodeURIComponent(location.pathname.split('/').pop() + location.search);
    location.href = `login.html?motivo=expirada&volver=${volver}`;
  }
  throw new ErrorApi(mensajeDeError(res.status, cuerpo), { status: res.status, requestId: rid, cuerpo });
}

// Traduce el código HTTP a un mensaje comprensible; si el backend envía uno
// propio (sin detalles internos) se usa ese.
export function mensajeDeError(status, cuerpo) {
  const propio = cuerpo && typeof cuerpo === 'object' ? cuerpo.error : null;
  const detalle = cuerpo && typeof cuerpo === 'object' ? cuerpo.detalle : null;
  switch (status) {
    case 400: return detalle && !detalle.includes('/') ? `${propio || 'Datos inválidos'}: ${detalle}` : (propio || 'Revisa los datos ingresados.');
    case 401: return propio || 'Debes iniciar sesión.';
    case 403: return propio && propio !== 'Acceso denegado' ? propio : 'No tienes permiso para realizar esta acción.';
    case 404: return propio || 'No se encontró lo solicitado.';
    case 409: return propio || 'La operación entra en conflicto con el estado actual.';
    case 413: return 'La solicitud es demasiado grande.';
    case 422: return propio || 'La solicitud no se puede procesar.';
    case 429: return 'Demasiados intentos. Espera un minuto y vuelve a intentarlo.';
    case 502: case 503: return 'Un servicio del restaurante no está disponible en este momento. Intenta nuevamente en unos segundos.';
    case 504: return 'El servicio tardó demasiado en responder. Intenta nuevamente.';
    default: return propio || 'Ocurrió un error inesperado.';
  }
}

// GraphQL: devuelve { cuerpo: { data, errors, extensions }, requestId } para que la
// pantalla pueda mostrar resultados parciales sin presentarlos como completos.
export const graphql = (query, variables) => api('POST', '/api/v1/graphql', { body: { query, variables }, meta: true });
