'use strict';

/**
 * Sigue una petición a través de todos los servicios (bitácora de integración).
 *
 *   npm run logs -- <x-request-id>     todas las líneas de esa petición, en orden
 *   npm run logs                        últimas 40 líneas de cada servicio
 *   npm run logs -- --vivo              muestra en vivo lo que van escribiendo
 *
 * Con Docker (cada servicio en su contenedor), los logs salen por la consola de
 * cada contenedor. Para verlos legibles, con el nombre del contenedor:
 *   docker compose logs -f --tail 0 | node scripts/logs.js --stdin [x-request-id]
 *
 * El navegador manda un x-request-id ("web-...") en cada llamada; el API Gateway
 * lo reenvía a cada microservicio, así que con ese id se ve la cadena completa:
 * gateway (validación del token y ruteo) -> auth -> servicio -> base de datos.
 * Las líneas nunca incluyen contraseñas, tokens ni secretos (los servicios los
 * ocultan antes de escribir).
 */
const fs = require('node:fs');
const path = require('node:path');

const LOGS = path.join(__dirname, '..', 'local-data', 'logs');
const ORDEN = ['frontend', 'api-gateway', 'auth', 'graphql-gateway', 'clients', 'inventory', 'orders', 'payments', 'pasarela'];

const archivosDeLog = () =>
  fs
    .readdirSync(LOGS)
    .filter((f) => f.endsWith('.log'))
    .map((f) => f.slice(0, -4))
    .sort((a, b) => (ORDEN.indexOf(a) + 99 * (ORDEN.indexOf(a) < 0)) - (ORDEN.indexOf(b) + 99 * (ORDEN.indexOf(b) < 0)));

function formatear(servicio, linea) {
  let j;
  try {
    j = JSON.parse(linea);
  } catch {
    return `${servicio.padEnd(15)} ${linea}`;
  }
  const hora = j.time ? new Date(j.time).toISOString().slice(11, 23) : '            ';
  const nivel = { 30: 'INFO', 40: 'WARN', 50: 'ERROR' }[j.level] || '    ';
  const detalle = [];
  if (j.req) detalle.push(`${j.req.method} ${j.req.url}`);
  if (j.res) detalle.push(`-> ${j.res.statusCode}`);
  if (j.responseTime) detalle.push(`${Math.round(j.responseTime)} ms`);
  return `${hora} ${servicio.padEnd(15)} ${nivel.padEnd(5)} ${j.msg || ''}${detalle.length ? `  [${detalle.join(' ')}]` : ''}`;
}

// Todas las líneas de uno o más x-request-id, en orden de tiempo (lo usa también la suite E2E).
function lineasDe(ids) {
  const lista = [].concat(ids).filter(Boolean);
  const lineas = [];
  for (const s of archivosDeLog()) {
    for (const l of fs.readFileSync(path.join(LOGS, `${s}.log`), 'utf8').split('\n')) {
      if (!lista.some((id) => l.includes(id))) continue;
      let t = 0;
      try {
        t = JSON.parse(l).time || 0;
      } catch {
        // línea sin JSON
      }
      lineas.push({ t, s, l });
    }
  }
  return lineas.sort((a, b) => a.t - b.t).map((x) => formatear(x.s, x.l));
}

// Lee "docker compose logs" por la entrada estándar: "api-gateway-1  | {json}".
function desdeDocker(id) {
  const rl = require('node:readline').createInterface({ input: process.stdin });
  rl.on('line', (linea) => {
    const m = linea.match(/^\s*([\w.-]+?)(?:-\d+)?\s+\|\s?(.*)$/);
    const [contenedor, resto] = m ? [m[1], m[2]] : ['', linea];
    if (id && !resto.includes(id)) return;
    console.log(formatear(contenedor, resto));
  });
}

function main() {
  if (process.argv.includes('--stdin')) return desdeDocker(process.argv.slice(2).find((a) => !a.startsWith('--')));
  if (!fs.existsSync(LOGS)) {
    console.error('Aún no hay logs. Primero ejecuta "npm run local".');
    process.exit(1);
  }
  const archivos = archivosDeLog();
  const args = process.argv.slice(2);
  const id = args.find((a) => !a.startsWith('--'));

  if (args.includes('--vivo')) {
    console.log('Mostrando logs en vivo (Ctrl+C para salir)...');
    for (const s of archivos) {
      const archivo = path.join(LOGS, `${s}.log`);
      let pos = fs.statSync(archivo).size;
      fs.watchFile(archivo, { interval: 300 }, (actual) => {
        if (actual.size < pos) pos = 0;
        if (actual.size === pos) return;
        const buf = Buffer.alloc(actual.size - pos);
        const fd = fs.openSync(archivo, 'r');
        fs.readSync(fd, buf, 0, buf.length, pos);
        fs.closeSync(fd);
        pos = actual.size;
        for (const l of buf.toString().split('\n').filter(Boolean)) {
          if (!id || l.includes(id)) console.log(formatear(s, l));
        }
      });
    }
  } else if (id) {
    const lineas = lineasDe(id);
    if (!lineas.length) console.log(`No hay líneas con el id ${id}.`);
    for (const l of lineas) console.log(l);
  } else {
    for (const s of archivos) {
      const todas = fs.readFileSync(path.join(LOGS, `${s}.log`), 'utf8').split('\n').filter(Boolean);
      console.log(`\n=== ${s} ===`);
      for (const l of todas.slice(-40)) console.log(formatear(s, l));
    }
  }
}

if (require.main === module) main();
module.exports = { lineasDe, formatear };
