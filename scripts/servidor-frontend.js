'use strict';

/**
 * Servidor estático del frontend (sin dependencias): `node scripts/servidor-frontend.js`
 * `npm run local` lo levanta solo en http://localhost:5500.
 *
 * Sirve la carpeta frontend/ con cabeceras de seguridad:
 *  - CSP: los scripts solo pueden venir del mismo origen y las llamadas (fetch)
 *    solo pueden ir al API Gateway. Así el navegador nunca habla directo con un
 *    microservicio interno.
 *  - nosniff, frame-ancestors 'none' (anti-clickjacking) y referrer acotado.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..', 'frontend');
const PUERTO = Number(process.env.FRONTEND_PORT || 5500);
const HOST = process.env.FRONTEND_HOST || '127.0.0.1';
const GATEWAY = (process.env.GATEWAY_PUBLICO || 'http://localhost:8080 http://127.0.0.1:8080').trim();

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp'
};

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  `connect-src 'self' ${GATEWAY}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');

function cabeceras(tipo) {
  return {
    'content-type': tipo,
    'content-security-policy': CSP,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'cache-control': 'no-cache'
  };
}

const servidor = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' });
    return res.end();
  }
  let ruta;
  try {
    ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400);
    return res.end();
  }
  if (ruta.endsWith('/')) ruta += 'index.html';
  const archivo = path.normalize(path.join(RAIZ, ruta));
  // Evita salir de frontend/ con "../"
  if (!archivo.startsWith(RAIZ + path.sep)) {
    res.writeHead(403);
    return res.end();
  }
  fs.stat(archivo, (err, info) => {
    if (err || !info.isFile()) {
      res.writeHead(404, cabeceras('text/html; charset=utf-8'));
      return res.end('<!doctype html><meta charset="utf-8"><title>No encontrado</title><p>Página no encontrada. <a href="/">Volver al menú</a></p>');
    }
    res.writeHead(200, cabeceras(TIPOS[path.extname(archivo).toLowerCase()] || 'application/octet-stream'));
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(archivo).pipe(res);
  });
});

servidor.listen(PUERTO, HOST, () => {
  console.log(`Frontend en http://localhost:${PUERTO}`);
});

process.on('SIGTERM', () => servidor.close(() => process.exit(0)));
