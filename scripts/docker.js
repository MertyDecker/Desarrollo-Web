'use strict';

/**
 * Levanta el sistema completo en contenedores (Docker Desktop o Docker Engine).
 *
 *   npm run docker              prepara .env y secretos si faltan, construye y levanta todo
 *   npm run docker:logs         logs de todos los contenedores, legibles y en vivo
 *   npm run docker:logs -- <id> solo las líneas de un x-request-id (código de seguimiento)
 *   npm run docker:down         detiene los contenedores (los datos de MongoDB se conservan)
 *
 * Contenedores: frontend (5500), api-gateway (8080), pasarela de prueba (8090) y,
 * en la red interna sin puertos publicados: auth, clients, inventory, orders,
 * payments, graphql-gateway y una base MongoDB por servicio.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

const RAIZ = path.join(__dirname, '..');
const accion = process.argv[2] || 'up';
const extra = process.argv.slice(3);

function docker(args, opciones = {}) {
  return spawnSync('docker', args, { cwd: RAIZ, stdio: 'inherit', shell: process.platform === 'win32', ...opciones });
}

function hayDocker() {
  const r = spawnSync('docker', ['info'], { cwd: RAIZ, stdio: 'ignore', shell: process.platform === 'win32' });
  return r.status === 0;
}

// .env con contraseñas aleatorias para las bases (solo si no existe).
function prepararEnv() {
  const env = path.join(RAIZ, '.env');
  if (fs.existsSync(env)) return console.log('  = .env (ya existía, se conserva)');
  const ejemplo = fs.readFileSync(path.join(RAIZ, '.env.example'), 'utf8');
  const listo = ejemplo.replace(/cambia-esta-clave[\w-]*/g, () => crypto.randomBytes(18).toString('hex'));
  fs.writeFileSync(env, listo, { mode: 0o600 });
  console.log('  + .env (contraseñas de MongoDB generadas al azar)');
}

async function esperar(url, segundos) {
  for (let i = 0; i < segundos; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (r.ok) return true;
    } catch {
      // todavía arrancando
    }
    await new Promise((ok) => setTimeout(ok, 1000));
  }
  return false;
}

async function subir() {
  if (!hayDocker()) {
    console.error('Docker no está disponible. Abre Docker Desktop (o inicia el servicio de Docker) y vuelve a intentar.');
    process.exit(1);
  }
  console.log('Preparando configuración:');
  prepararEnv();
  const s = spawnSync(process.execPath, [path.join(__dirname, 'generar-secretos.js')], { cwd: RAIZ, stdio: 'inherit' });
  if (s.status !== 0) process.exit(1);

  console.log('\nConstruyendo y levantando los contenedores (la primera vez tarda varios minutos)...');
  const up = docker(['compose', 'up', '--build', '-d']);
  if (up.status !== 0) {
    console.error('\ndocker compose falló. Revisa el mensaje de arriba (docker compose ps / docker compose logs <servicio>).');
    process.exit(up.status || 1);
  }
  process.stdout.write('\nEsperando a que el API Gateway y el frontend respondan');
  const ok = (await esperar('http://localhost:8080/health', 180)) && (await esperar('http://localhost:5500/index.html', 60));
  console.log('');
  docker(['compose', 'ps']);
  if (!ok) {
    console.error('\nLos contenedores no respondieron a tiempo. Revisa: docker compose logs api-gateway');
    process.exit(1);
  }
  console.log(`
==========================================================
 PÁGINA WEB:   http://localhost:5500
 API Gateway:  http://localhost:8080
 Pasarela:     http://localhost:8090 (pago de prueba)

 Logs en vivo:            npm run docker:logs
 Seguir una petición:     npm run docker:logs -- <código de seguimiento>
 Código de verificación:  docker compose logs clients | findstr CORREO   (macOS/Linux: grep CORREO)
 Clave del administrador: secrets/admin_password.txt
 Detener:                 npm run docker:down
==========================================================`);
}

function logs() {
  const id = extra.find((a) => !a.startsWith('--'));
  const servicios = ['api-gateway', 'auth', 'clients', 'inventory', 'orders', 'payments', 'graphql-gateway', 'pasarela', 'frontend'];
  const d = spawn('docker', ['compose', 'logs', '-f', '--tail', id ? 'all' : '20', ...servicios], { cwd: RAIZ, shell: process.platform === 'win32' });
  const f = spawn(process.execPath, [path.join(__dirname, 'logs.js'), '--stdin', ...(id ? [id] : [])], { stdio: ['pipe', 'inherit', 'inherit'] });
  d.stdout.pipe(f.stdin);
  d.stderr.pipe(process.stderr);
  process.on('SIGINT', () => {
    d.kill();
    f.kill();
    process.exit(0);
  });
}

if (accion === 'up') subir();
else if (accion === 'logs') logs();
else if (accion === 'down') process.exit(docker(['compose', 'down']).status || 0);
else console.error('Uso: node scripts/docker.js up | logs | down');
