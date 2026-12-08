'use strict';

/**
 * Pasarela de pago de PRUEBA (doble de prueba del proveedor externo).
 * `npm run local` la levanta sola en http://localhost:8090.
 *
 * No cobra dinero ni pide datos de tarjeta. Reemplaza la página del proveedor real
 * (Webpay/Servipag en producción) para poder probar el flujo completo:
 *
 *   1. El frontend crea el cobro (POST /api/v1/orders/:id/payments) y recibe urlPago.
 *   2. El navegador abre GET /pagar/:pagoId?monto&medio&volver  (esta página).
 *   3. Al elegir "Aprobar" o "Rechazar", ESTE proceso (no el navegador) envía al
 *      API Gateway el aviso firmado con HMAC-SHA256 usando el secreto compartido
 *      (secrets/payments_webhook_secret.txt), igual que haría el proveedor.
 *   4. Redirige de vuelta al frontend (solo a orígenes permitidos) con ?resultado=.
 *
 * El secreto nunca llega al navegador. Para simular una caída del proveedor:
 * PASARELA_FALLA=1 hace que el aviso no se envíe (el pedido queda pendiente).
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PUERTO = Number(process.env.PASARELA_PORT || 8090);
const HOST = process.env.PASARELA_HOST || '127.0.0.1';
const GATEWAY = process.env.GATEWAY_URL || 'http://127.0.0.1:8080';
const ORIGENES = (process.env.FRONTEND_ORIGINS || 'http://localhost:5500,http://127.0.0.1:5500').split(',').map((o) => o.trim());
const ARCHIVO_SECRETO = process.env.PAYMENTS_WEBHOOK_SECRET_FILE || path.join(__dirname, '..', 'secrets', 'payments_webhook_secret.txt');
const secreto = fs.readFileSync(ARCHIVO_SECRETO, 'utf8').trim();

const ID = /^[a-zA-Z0-9_-]{8,64}$/;
const MEDIOS = { webpay: 'Webpay (prueba)', servipag: 'Servipag (prueba)', tarjeta: 'Tarjeta (prueba)', transferencia: 'Transferencia (prueba)' };

const log = (msg, extra = {}) => console.log(JSON.stringify({ time: Date.now(), servicio: 'pasarela-sandbox', msg, ...extra }));

const escapar = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function volverSeguro(v) {
  try {
    const u = new URL(v);
    return ORIGENES.includes(u.origin) ? u : null;
  } catch {
    return null;
  }
}

function pagina(res, status, cuerpo) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    // form-action incluye el frontend porque Chrome también aplica la regla a la redirección 303 de vuelta.
    'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${ORIGENES.join(' ')}; frame-ancestors 'none'`,
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store'
  });
  res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pasarela de prueba</title>
<style>
body{margin:0;font-family:system-ui,sans-serif;background:#f3f4f6;color:#1f2937;display:grid;place-items:center;min-height:100vh;padding:16px;box-sizing:border-box}
main{background:#fff;border:2px dashed #9ca3af;border-radius:12px;max-width:440px;width:100%;padding:24px;box-sizing:border-box}
.banda{background:#fef3c7;color:#92400e;font-weight:700;padding:8px 12px;border-radius:8px;font-size:14px;margin-bottom:16px}
h1{font-size:20px;margin:0 0 12px}dl{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;margin:0 0 20px}dt{color:#6b7280}dd{margin:0;font-weight:600;word-break:break-all}
.botones{display:flex;gap:12px;flex-wrap:wrap}button{flex:1;min-width:140px;padding:12px;border-radius:8px;border:0;font-size:16px;font-weight:700;cursor:pointer}
.ok{background:#15803d;color:#fff}.no{background:#b91c1c;color:#fff}p{font-size:14px;color:#4b5563}
</style></head><body><main><div class="banda">ENTORNO DE PRUEBA · no se cobra dinero real</div>${cuerpo}</main></body></html>`);
}

async function enviarAviso(pagoId, monto, estado) {
  const evento = { eventoId: `evt-${crypto.randomUUID()}`, pagoId, estado, monto };
  const ts = Math.floor(Date.now() / 1000);
  const firma = crypto.createHmac('sha256', secreto).update(`${ts}.${JSON.stringify(evento)}`).digest('hex');
  const r = await fetch(`${GATEWAY}/api/v1/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-signature': firma, 'x-timestamp': String(ts), 'x-request-id': `pasarela-${crypto.randomBytes(6).toString('hex')}` },
    body: JSON.stringify(evento),
    signal: AbortSignal.timeout(8000)
  });
  return { status: r.status, requestId: r.headers.get('x-request-id'), cuerpo: await r.text() };
}

function leerFormulario(req) {
  return new Promise((ok, mal) => {
    let datos = '';
    req.on('data', (c) => {
      datos += c;
      if (datos.length > 4096) {
        mal(new Error('demasiado grande'));
        req.destroy();
      }
    });
    req.on('end', () => ok(new URLSearchParams(datos)));
    req.on('error', mal);
  });
}

const servidor = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const m = u.pathname.match(/^\/pagar\/([^/]+)$/);
  if (!m || !ID.test(m[1])) return pagina(res, 404, '<h1>Cobro no encontrado</h1>');
  const pagoId = m[1];

  if (req.method === 'GET') {
    const monto = Number(u.searchParams.get('monto'));
    const medio = u.searchParams.get('medio') || 'webpay';
    const volver = volverSeguro(u.searchParams.get('volver'));
    if (!Number.isInteger(monto) || monto <= 0 || !volver) return pagina(res, 400, '<h1>Solicitud de pago inválida</h1><p>Falta el monto o la dirección de retorno no es un origen permitido.</p>');
    log('página de pago abierta', { pagoId, monto, medio });
    return pagina(res, 200, `<h1>Confirmar pago</h1>
<dl><dt>Comercio</dt><dd>Fukusuke Sushi Delivery</dd><dt>Cobro</dt><dd>${escapar(pagoId)}</dd>
<dt>Monto</dt><dd>$${monto.toLocaleString('es-CL')}</dd><dt>Medio</dt><dd>${escapar(MEDIOS[medio] || medio)}</dd></dl>
<form method="post" action="/pagar/${escapar(pagoId)}">
<input type="hidden" name="monto" value="${monto}"><input type="hidden" name="volver" value="${escapar(volver.href)}">
<div class="botones"><button class="ok" name="decision" value="aprobado" data-decision="aprobado">Aprobar pago</button>
<button class="no" name="decision" value="rechazado" data-decision="rechazado">Rechazar pago</button></div></form>
<p>Esta página reemplaza al proveedor real durante las pruebas. El aviso al backend va firmado desde el servidor de la pasarela, nunca desde el navegador.</p>`);
  }

  if (req.method === 'POST') {
    let f;
    try {
      f = await leerFormulario(req);
    } catch {
      return pagina(res, 413, '<h1>Solicitud demasiado grande</h1>');
    }
    const decision = f.get('decision');
    const monto = Number(f.get('monto'));
    const volver = volverSeguro(f.get('volver'));
    if (!['aprobado', 'rechazado'].includes(decision) || !Number.isInteger(monto) || !volver) return pagina(res, 400, '<h1>Solicitud de pago inválida</h1>');

    if (process.env.PASARELA_FALLA === '1') {
      log('falla simulada: el aviso NO se envía', { pagoId, decision });
    } else {
      try {
        const r = await enviarAviso(pagoId, monto, decision);
        log('aviso firmado enviado al API Gateway', { pagoId, decision, status: r.status, requestId: r.requestId });
        if (r.status >= 500) {
          return pagina(res, 502, `<h1>El comercio no respondió</h1><p>El aviso quedó pendiente (status ${r.status}). En producción el proveedor reintenta el aviso.</p><p><a href="${escapar(volver.href)}">Volver al comercio</a></p>`);
        }
      } catch (err) {
        log('no se pudo enviar el aviso', { pagoId, error: err.message });
        return pagina(res, 502, `<h1>El comercio no respondió</h1><p>No se pudo avisar al comercio. El pedido sigue pendiente de pago.</p><p><a href="${escapar(volver.href)}">Volver al comercio</a></p>`);
      }
    }
    volver.searchParams.set('resultado', decision);
    res.writeHead(303, { location: volver.href, 'cache-control': 'no-store' });
    return res.end();
  }

  res.writeHead(405, { allow: 'GET, POST' });
  res.end();
});

servidor.listen(PUERTO, HOST, () => log(`pasarela de prueba en http://localhost:${PUERTO}`));
process.on('SIGTERM', () => servidor.close(() => process.exit(0)));
