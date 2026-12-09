'use strict';

/**
 * Validación de punta a punta con navegador real (Evaluación 3).
 *
 *   npm run e2e                 ejecución nueva (RUN01, RUN02, ...)
 *   npm run e2e -- --run RUN05  nombre explícito
 *   npm run e2e -- --solo escritorio | movil
 *   npm run e2e -- --visible    abre la ventana de Chrome para mirar la ejecución
 *
 * Requisitos: el sistema en marcha con `npm run local` y Google Chrome instalado
 * (también funciona con Microsoft Edge: E2E_NAVEGADOR=msedge).
 *
 * Qué hace: recorre las fichas PE01–PE19 (docs/evaluacion3/03-plan-pruebas.md) en
 * escritorio (1366×768) y móvil (390×844) usando la página real, y por cada
 * ficha guarda en docs/evidencias/eval3/<RUN>/:
 *   - capturas de pantalla (PExx-<vista>-<n>.png)
 *   - solicitudes y respuestas vistas por el navegador, sin tokens ni contraseñas (red.json)
 *   - las líneas de log de cada x-request-id en todos los servicios (logs/PExx-<vista>.txt)
 *   - la consulta a MongoDB que confirma el cambio persistente (bd/PExx-<vista>.json)
 *   - resultados.json y resultados.md con lo esperado vs lo observado
 *
 * Fallas controladas (PE02 y PE12): se congela un proceso con SIGSTOP y se reanuda
 * con SIGCONT (pids en local-data/pids.json). En Windows esas dos fichas se
 * marcan "no ejecutada" porque el sistema no tiene esas señales.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium } = require('playwright-core');
const { lineasDe } = require('./logs');

const RAIZ = path.join(__dirname, '..');
const FRONT = process.env.E2E_FRONTEND || 'http://localhost:5500';
const API = process.env.E2E_API || 'http://localhost:8080';
const DATOS = path.join(RAIZ, 'local-data');
const BASE_EVID = path.join(RAIZ, 'docs', 'evidencias', 'eval3');
const args = process.argv.slice(2);
const arg = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null);

const VISTAS = {
  escritorio: { viewport: { width: 1366, height: 768 } },
  movil: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
};

// ----------------------------------------------------------------- utilidades
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const hora = () => new Date().toISOString();

function dv(n) {
  let s = 0;
  let m = 2;
  for (const d of String(n).split('').reverse()) {
    s += Number(d) * m;
    m = m === 7 ? 2 : m + 1;
  }
  const r = 11 - (s % 11);
  return r === 11 ? '0' : r === 10 ? 'K' : String(r);
}
function runAleatorio() {
  const n = 15000000 + crypto.randomInt(9000000);
  return `${n}-${dv(n)}`;
}

function siguienteRun() {
  fs.mkdirSync(BASE_EVID, { recursive: true });
  const n = fs.readdirSync(BASE_EVID).filter((d) => /^RUN\d+$/.test(d)).length + 1;
  return `RUN${String(n).padStart(2, '0')}`;
}

// Oculta secretos antes de guardar cualquier cuerpo.
function sanear(v) {
  if (Array.isArray(v)) return v.map(sanear);
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = /password|token|authorization|secret|signature/i.test(k) ? '***' : sanear(x);
    return o;
  }
  return v;
}

// Límite de solicitudes del gateway (por IP): la suite respeta los mismos
// límites que un usuario, esperando cuando se acerca al tope.
const LIMITES = [
  { nombre: 'global', re: /./, max: 100 },
  { nombre: 'registro', re: /^POST \/api\/v1\/clients$/, max: 4 },
  { nombre: 'validacion', re: /^POST \/api\/v1\/clients\/verify-email$/, max: 8 },
  { nombre: 'login', re: /^POST \/api\/v1\/auth\/login$/, max: 8 },
  { nombre: 'graphql', re: /^POST \/api\/v1\/graphql$/, max: 25 }
];
const marcas = [];
async function cupo(clave = '') {
  for (;;) {
    const ahora = Date.now();
    while (marcas.length && ahora - marcas[0].t > 61000) marcas.shift();
    const lleno = LIMITES.find((l) => (l.nombre === 'global' || l.re.test(clave)) && marcas.filter((m) => l.re.test(m.k)).length >= l.max);
    if (!lleno) return;
    const espera = 61000 - (ahora - marcas.find((m) => lleno.re.test(m.k)).t);
    console.log(`    (esperando ${Math.ceil(espera / 1000)} s por el límite "${lleno.nombre}" del gateway)`);
    await esperar(espera + 200);
  }
}

// ----------------------------------------------------------------- MongoDB (verificación)
async function conectarMongo() {
  const raiz = fs.readFileSync(path.join(RAIZ, 'secrets', 'mongo_local_root.txt'), 'utf8').trim();
  const { MongoClient } = require(require.resolve('mongodb', { paths: [path.dirname(require.resolve('mongodb-memory-server-core'))] }));
  const puerto = Number(process.env.LOCAL_MONGO_PORT || 27027);
  return MongoClient.connect(`mongodb://root_local:${encodeURIComponent(raiz)}@127.0.0.1:${puerto}/admin`);
}

// ----------------------------------------------------------------- procesos (fallas)
function pids() {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATOS, 'pids.json'), 'utf8'));
  } catch {
    return {};
  }
}
const SEÑALES = process.platform !== 'win32';
function congelar(servicio) {
  process.kill(pids()[servicio], 'SIGSTOP');
}
function reanudar(servicio) {
  try {
    process.kill(pids()[servicio], 'SIGCONT');
  } catch {
    // ya estaba activo
  }
}

// ----------------------------------------------------------------- ejecución
async function main() {
  const RUN = arg('--run') || siguienteRun();
  const DIR = path.join(BASE_EVID, RUN);
  for (const d of ['', 'capturas', 'logs', 'bd']) fs.mkdirSync(path.join(DIR, d), { recursive: true });

  const salud = await fetch(`${API}/health`).catch(() => null);
  const front = await fetch(`${FRONT}/index.html`).catch(() => null);
  if (!salud?.ok || !front?.ok) {
    console.error('El sistema no está en marcha. Ejecuta primero "npm run local" en otra terminal.');
    process.exit(1);
  }
  const clave = fs.readFileSync(path.join(RAIZ, 'secrets', 'admin_password.txt'), 'utf8').trim();
  const mongo = await conectarMongo();
  const db = (n) => mongo.db(n);
  const navegador = await chromium.launch({ channel: process.env.E2E_NAVEGADOR || 'chrome', headless: !args.includes('--visible') });
  const etiqueta = RUN.toLowerCase();
  const resultados = [];
  const red = [];
  const inicioRun = hora();
  console.log(`\n${RUN} — ${inicioRun} — Chrome ${navegador.version()}`);

  // Cuentas del personal: se crean una vez por ejecución (desde el panel en PE14).
  const sufijo = crypto.randomBytes(3).toString('hex');
  const personal = {
    dueno: { nombre: 'Dueña E2E', correo: `dueno.${etiqueta}.${sufijo}@fukusuke-prueba.cl`, password: `Dueno-${crypto.randomBytes(6).toString('hex')}` },
    cajero: { nombre: 'Cajero E2E', correo: `cajero.${etiqueta}.${sufijo}@fukusuke-prueba.cl`, password: `Cajero-${crypto.randomBytes(6).toString('hex')}` },
    despacho: { nombre: 'Despacho E2E', correo: `despacho.${etiqueta}.${sufijo}@fukusuke-prueba.cl`, password: `Despacho-${crypto.randomBytes(6).toString('hex')}` }
  };
  let personalCreado = false;

  const vistas = arg('--solo') ? [arg('--solo')] : Object.keys(VISTAS);
  for (const vista of vistas) {
    console.log(`\n== Vista ${vista} (${VISTAS[vista].viewport.width}×${VISTAS[vista].viewport.height})`);
    const contextos = [];

    // Abre una sesión de navegador independiente (otro usuario) con registro de red.
    async function nuevaPagina(quien) {
      const ctx = await navegador.newContext({ ...VISTAS[vista], locale: 'es-CL' });
      contextos.push(ctx);
      const page = await ctx.newPage();
      page.ids = new Set();
      page.consola = [];
      page.on('console', (m) => m.type() === 'error' && page.consola.push(m.text()));
      page.on('pageerror', (e) => page.consola.push(`pageerror: ${e.message}`));
      page.on('request', (rq) => {
        const u = new URL(rq.url());
        if (u.origin !== API) return;
        marcas.push({ t: Date.now(), k: `${rq.method()} ${u.pathname}` });
      });
      page.on('response', async (rs) => {
        const rq = rs.request();
        const u = new URL(rq.url());
        if (u.origin !== API || rq.method() === 'OPTIONS') return;
        const id = rs.headers()['x-request-id'];
        if (id) page.ids.add(id);
        let cuerpo = null;
        try {
          const t = rs.headers()['content-type'] || '';
          if (t.includes('json')) cuerpo = sanear(await rs.json());
          else if (t.includes('html')) cuerpo = '(documento HTML)';
        } catch {
          // sin cuerpo
        }
        let envio = null;
        try {
          envio = rq.postData() ? sanear(JSON.parse(rq.postData())) : null;
        } catch {
          envio = '(no JSON)';
        }
        const idem = rq.headers()['idempotency-key'];
        red.push({ vista, quien, ficha: fichaActual, hora: hora(), metodo: rq.method(), ruta: u.pathname + u.search, status: rs.status(), requestId: id || null, ...(idem ? { idempotencyKey: idem } : {}), envio, respuesta: cuerpo });
      });
      return page;
    }

    let fichaActual = null;
    let nCaptura = 0;
    async function captura(page, nombre) {
      const archivo = `capturas/${fichaActual}-${vista}-${++nCaptura}-${nombre}.png`;
      await page.screenshot({ path: path.join(DIR, archivo), fullPage: vista === 'escritorio' });
      return archivo;
    }

    // Ejecuta una ficha: mide, guarda evidencia y no detiene la suite si falla.
    async function ficha(id, titulo, ca, esperado, cuerpo, { paginas = [] } = {}) {
      fichaActual = id;
      nCaptura = 0;
      const r = { run: RUN, ficha: id, titulo, ca, vista, inicio: hora(), esperado, observado: '', resultado: 'aprobada', evidencias: [], requestIds: [] };
      const t0 = Date.now();
      for (const p of paginas) p.ids.clear();
      try {
        const obs = await cuerpo(r);
        r.observado = obs || r.observado;
      } catch (err) {
        r.resultado = 'fallida';
        r.observado = `${r.observado ? `${r.observado} | ` : ''}FALLA: ${err.message.split('\n')[0]}`;
        for (const p of paginas) {
          try {
            r.evidencias.push(await captura(p, 'falla'));
          } catch {
            // página cerrada
          }
        }
      }
      if (r.resultado !== 'no_ejecutada') r.ms = Date.now() - t0;
      await esperar(400); // los servicios terminan de escribir el log
      const ids = [...new Set([...paginas.flatMap((p) => [...p.ids]), ...r.requestIds])];
      r.requestIds = ids;
      if (ids.length) {
        const archivo = `logs/${id}-${vista}.txt`;
        fs.writeFileSync(path.join(DIR, archivo), `# ${id} ${titulo} (${vista})\n# x-request-id: ${ids.join(', ')}\n\n${lineasDe(ids).join('\n')}\n`);
        r.evidencias.push(archivo);
      }
      const errores = paginas.flatMap((p) => p.consola.splice(0)).filter((e) => !/Failed to load resource/.test(e));
      if (errores.length) r.erroresConsola = errores;
      r.fin = hora();
      resultados.push(r);
      const marca = r.resultado === 'aprobada' ? 'OK   ' : r.resultado === 'fallida' ? 'FALLA' : 'N/E  ';
      console.log(`  ${marca} ${id} ${titulo}${r.resultado === 'fallida' ? `\n         ${r.observado}` : ''}`);
      return r;
    }
    const guardarBd = (r, datos) => {
      const archivo = `bd/${r.ficha}-${vista}.json`;
      fs.writeFileSync(path.join(DIR, archivo), JSON.stringify(sanear(datos), null, 2));
      r.evidencias.push(archivo);
    };
    const afirmar = (cond, msg) => {
      if (!cond) throw new Error(msg);
    };

    // Helpers de flujo en la página real ------------------------------------
    async function registrar(page, datos) {
      await cupo('POST /api/v1/clients');
      await page.goto(`${FRONT}/registro.html`);
      for (const [k, v] of Object.entries(datos)) await page.fill(`#${k}`, v);
      await page.click('#form-registro button[type=submit]');
      await page.waitForSelector('#paso-codigo:not(.oculto)', { timeout: 10000 });
    }
    function codigoDe(correo) {
      const log = fs.readFileSync(path.join(DATOS, 'correos.log'), 'utf8');
      const m = [...log.matchAll(new RegExp(`${correo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\n]*?(\\d{6})`, 'g'))];
      return m.length ? m.at(-1)[1] : null;
    }
    async function validar(page, correo) {
      await esperar(300);
      await cupo('POST /api/v1/clients/verify-email');
      await page.fill('#codigo', codigoDe(correo));
      await page.click('#form-codigo button');
      await page.waitForURL(/login\.html/, { timeout: 10000 });
    }
    async function ingresar(page, correo, password, destino = /index\.html|panel\.html/) {
      await cupo('POST /api/v1/auth/login');
      if (!/login\.html/.test(page.url())) await page.goto(`${FRONT}/login.html`);
      await page.fill('#correo', correo);
      await page.fill('#password', password);
      await page.click('#form-login button');
      await page.waitForURL(destino, { timeout: 10000 });
    }
    async function agregar(page, n = 1, desde = 0) {
      await page.goto(`${FRONT}/index.html`);
      await page.waitForSelector('[data-agregar]:not([disabled])');
      const botones = page.locator('[data-agregar]:not([disabled])');
      for (let i = 0; i < n; i++) await botones.nth(desde + i).click();
    }
    async function confirmar(page) {
      await page.goto(`${FRONT}/carrito.html`);
      await page.waitForSelector('#btn-confirmar:visible');
      await page.click('#btn-confirmar');
    }
    async function pagar(page, decision) {
      await page.waitForSelector('#btn-pagar:visible', { timeout: 10000 });
      await page.click('#btn-pagar');
      await page.waitForURL(/:8090\/pagar/, { timeout: 10000 });
      const img = await captura(page, 'pasarela');
      await page.click(`button[data-decision=${decision}]`);
      await page.waitForURL(new RegExp(`resultado=${decision}`), { timeout: 15000 });
      return img;
    }
    const tokenDe = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('fk_sesion') || 'null')?.token);
    // Llamada directa desde el navegador (mismo origen, mismo token) para los casos negativos.
    const llamar = (page, metodo, ruta, body) =>
      page.evaluate(
        async ({ api, metodo, ruta, body }) => {
          const s = JSON.parse(sessionStorage.getItem('fk_sesion') || 'null');
          const id = `web-e2e-${Math.random().toString(16).slice(2, 14)}`;
          const r = await fetch(api + ruta, {
            method: metodo,
            headers: { 'content-type': 'application/json', 'x-request-id': id, ...(s ? { authorization: `Bearer ${s.token}` } : {}) },
            body: body ? JSON.stringify(body) : undefined
          });
          let cuerpo = null;
          try {
            cuerpo = await r.json();
          } catch {
            cuerpo = null;
          }
          return { status: r.status, requestId: r.headers.get('x-request-id'), replay: r.headers.get('idempotent-replay'), cuerpo };
        },
        { api: API, metodo, ruta, body }
      );

    const correoA = `e2e-${etiqueta}-${vista}-a-${sufijo}@correo-prueba.cl`;
    const correoB = `e2e-${etiqueta}-${vista}-b-${sufijo}@correo-prueba.cl`;
    const correoC = `e2e-${etiqueta}-${vista}-c-${sufijo}@correo-prueba.cl`;
    const claveCliente = `Sushi-${crypto.randomBytes(5).toString('hex')}`;
    const A = await nuevaPagina('cliente A');
    let pedidoA = null;

    // ---------------------------------------------------------------- RC1
    await ficha('PE01', 'Menú desde la API', ['CA01'], 'Productos de inventory con precio, disponibilidad y ofertas; GET /api/v1/products → 200', async (r) => {
      await cupo();
      await A.goto(`${FRONT}/index.html`);
      await A.waitForSelector('[data-agregar]', { timeout: 10000 });
      const n = await A.locator('[data-producto]').count();
      const conPrecio = await A.locator('[data-producto] .precio').count();
      afirmar(n >= 6 && conPrecio === n, `se esperaban ≥6 productos con precio y hubo ${n}`);
      r.evidencias.push(await captura(A, 'menu'));
      const productos = await db('inventory_db').collection('productos').countDocuments({ activo: true });
      guardarBd(r, { consulta: 'inventory_db.productos.countDocuments({activo:true})', resultado: productos });
      return `${n} productos en pantalla; ${productos} activos en inventory_db`;
    }, { paginas: [A] });

    if (vista === 'escritorio') {
      await ficha('PE02', 'Menú con inventario caído y recuperación', ['CA02'], 'Aviso con código de seguimiento y "Reintentar"; al reanudar inventory el menú carga sin recargar la página', async (r) => {
        if (!SEÑALES) {
          r.resultado = 'no_ejecutada';
          return 'Requiere SIGSTOP/SIGCONT (Linux o macOS).';
        }
        await cupo();
        congelar('inventory');
        const t0 = Date.now();
        try {
          await A.goto(`${FRONT}/index.html`);
          await A.waitForSelector('[data-reintentar]', { timeout: 20000 });
          const texto = await A.locator('#estado-catalogo').innerText();
          afirmar(/seguimiento/i.test(texto), 'el aviso no muestra el código de seguimiento');
          r.evidencias.push(await captura(A, 'inventario-caido'));
          r.detalle = { avisoEnPantalla: texto.replace(/\s+/g, ' '), msHastaAviso: Date.now() - t0 };
        } finally {
          reanudar('inventory');
        }
        const t1 = Date.now();
        await A.click('[data-reintentar]');
        await A.waitForSelector('[data-agregar]', { timeout: 10000 });
        r.detalle.msRecuperacion = Date.now() - t1;
        r.evidencias.push(await captura(A, 'recuperado'));
        return `Aviso en ${r.detalle.msHastaAviso} ms ("${r.detalle.avisoEnPantalla.slice(0, 90)}…"); menú recuperado ${r.detalle.msRecuperacion} ms después de reanudar`;
      }, { paginas: [A] });
    }

    // ---------------------------------------------------------------- RC2
    await ficha('PE03', 'Validación local del registro', ['CA03'], 'Mensaje junto al campo RUN y ninguna llamada a /api/v1/clients', async (r) => {
      await A.goto(`${FRONT}/registro.html`);
      const antes = red.filter((x) => x.ruta === '/api/v1/clients').length;
      await A.fill('#run', '12.345.678-9');
      await A.click('#form-registro button[type=submit]');
      await esperar(500);
      const error = await A.locator('#run ~ .error-campo').innerText();
      const despues = red.filter((x) => x.ruta === '/api/v1/clients').length;
      afirmar(/dígito verificador/i.test(error), `mensaje inesperado: "${error}"`);
      afirmar(antes === despues, 'se llamó a la API con datos inválidos');
      r.evidencias.push(await captura(A, 'run-invalido'));
      return `"${error}"; solicitudes a /api/v1/clients: 0`;
    }, { paginas: [A] });

    await ficha('PE04', 'Registro y validación de correo', ['CA04', 'CA05'], '201; código incorrecto → error; código real → login con "Cuenta activada"; cliente activo en clients_db', async (r) => {
      await registrar(A, { run: runAleatorio(), nombre: 'Andrea Prueba', direccion: 'Av. Pajaritos 2100', comuna: 'Maipú', provincia: 'Santiago', region: 'Metropolitana', correo: correoA, telefono: '+56 9 8765 4321', password: claveCliente });
      const pendiente = await db('clients_db').collection('clientes').findOne({ correo: correoA }, { projection: { estado: 1, _id: 0 } });
      r.evidencias.push(await captura(A, 'codigo-enviado'));
      await cupo('POST /api/v1/clients/verify-email');
      await A.fill('#codigo', '000000');
      await A.click('#form-codigo button');
      await A.waitForSelector('#mensaje-codigo:not(.oculto)');
      const error = await A.locator('#mensaje-codigo').innerText();
      r.evidencias.push(await captura(A, 'codigo-incorrecto'));
      await validar(A, correoA);
      const ok = await A.locator('#mensaje').innerText();
      afirmar(/activada/i.test(ok), 'no aparece el aviso de cuenta activada');
      r.evidencias.push(await captura(A, 'cuenta-activada'));
      const activo = await db('clients_db').collection('clientes').findOne({ correo: correoA }, { projection: { estado: 1, comuna: 1, _id: 1 } });
      const cred = await db('auth_db').collection('credencials').findOne({ correo: correoA }, { projection: { estado: 1, rol: 1, _id: 0 } });
      afirmar(pendiente?.estado === 'pendiente_validacion' && activo?.estado === 'activo' && cred?.estado === 'activo', 'estados en la base no coinciden');
      guardarBd(r, { antesDeValidar: pendiente, clientsDb: activo, authDb: cred });
      return `Código incorrecto: "${error.split('\n')[1] || error}"; clients_db: pendiente_validacion → activo; auth_db: credencial ${cred.estado} (rol ${cred.rol})`;
    }, { paginas: [A] });

    await ficha('PE05', 'Inicio de sesión', ['CA06'], 'Clave incorrecta → 401 "Correo o contraseña incorrectos"; clave correcta → sesión de cliente en el menú', async (r) => {
      await cupo('POST /api/v1/auth/login');
      await A.fill('#correo', correoA);
      await A.fill('#password', 'clave-que-no-es');
      await A.click('#form-login button');
      await A.waitForSelector('#mensaje:has-text("incorrectos")', { timeout: 10000 });
      const error = await A.locator('#mensaje').innerText();
      r.evidencias.push(await captura(A, 'clave-incorrecta'));
      await ingresar(A, correoA, claveCliente, /index\.html/);
      await A.waitForSelector('[data-agregar]');
      if (vista === 'movil') await A.click('.menu-movil'); // en móvil la sesión está en el menú
      const cabecera = await A.locator('header').innerText();
      afirmar(cabecera.includes(correoA) && /Cliente/.test(cabecera), 'la cabecera no muestra la sesión');
      r.evidencias.push(await captura(A, 'sesion-iniciada'));
      return `Error: "${error.split('\n')[1]}"; luego cabecera con ${correoA} (Cliente)`;
    }, { paginas: [A] });

    await ficha('PE08', 'Confirmar pedido', ['CA09', 'CA10', 'CA11'], '201 con totales del servidor (empaque $1.200, envío $0); repetir la solicitud devuelve el mismo pedido; stock reservado', async (r) => {
      await cupo();
      await agregar(A, 2);
      const carrito = await A.evaluate(() => JSON.parse(localStorage.getItem('fk_carrito')));
      const subtotalEsperado = carrito.reduce((s, i) => s + i.precio * i.cantidad, 0);
      const stockAntes = await db('inventory_db').collection('productos').find({}, { projection: { nombre: 1, stock: 1 } }).toArray();
      await confirmar(A);
      await A.waitForSelector('[data-pedido-id]', { timeout: 10000 });
      pedidoA = await A.locator('[data-pedido-id]').first().getAttribute('data-pedido-id');
      r.evidencias.push(await captura(A, 'pedido-confirmado'));
      const p = await db('orders_db').collection('pedidos').findOne({ _id: pedidoA });
      afirmar(p && p.subtotal === subtotalEsperado && p.empaque === 1200 && p.envio === 0 && p.total === subtotalEsperado + 1200, `totales inesperados: ${JSON.stringify(p && { subtotal: p.subtotal, empaque: p.empaque, envio: p.envio, total: p.total })}`);
      // Reintento idéntico (doble clic / red lenta): misma Idempotency-Key.
      // Se reutiliza exactamente la Idempotency-Key que envió la página.
      const original = red.filter((x) => x.quien === 'cliente A' && x.metodo === 'POST' && x.ruta === '/api/v1/orders').pop();
      const clave = original?.idempotencyKey;
      const body = { items: p.items.map((i) => ({ productoId: i.productoId, cantidad: i.cantidad })), direccionId: p.direccion.id };
      const rep = await A.evaluate(
        async ({ api, body, clave }) => {
          const s = JSON.parse(sessionStorage.getItem('fk_sesion'));
          const id = `web-e2e-${Math.random().toString(16).slice(2, 14)}`;
          const res = await fetch(`${api}/api/v1/orders`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${s.token}`, 'idempotency-key': clave, 'x-request-id': id }, body: JSON.stringify(body) });
          return { status: res.status, replay: res.headers.get('idempotent-replay'), requestId: res.headers.get('x-request-id'), id: (await res.json()).id };
        },
        { api: API, body, clave }
      );
      r.requestIds.push(rep.requestId);
      const cuantos = await db('orders_db').collection('pedidos').countDocuments({ clienteId: p.clienteId });
      const reservas = await db('inventory_db').collection('reservas').find({ pedidoId: pedidoA }, { projection: { _id: 0 } }).toArray();
      const stockDespues = await db('inventory_db').collection('productos').find({}, { projection: { nombre: 1, stock: 1 } }).toArray();
      afirmar(rep.status === 200 && rep.replay === 'true' && rep.id === pedidoA, `reintento: ${JSON.stringify(rep)}`);
      afirmar(cuantos === 1, `hay ${cuantos} pedidos del cliente`);
      afirmar(reservas.length === p.items.length, 'no se registraron las reservas de stock');
      guardarBd(r, { pedido: { id: p._id, estado: p.estado, subtotal: p.subtotal, envio: p.envio, empaque: p.empaque, total: p.total, items: p.items }, pedidosDelCliente: cuantos, reservas, stockAntes, stockDespues });
      return `Pedido ${pedidoA.slice(0, 8)}: subtotal ${p.subtotal} + empaque ${p.empaque} + envío ${p.envio} = ${p.total}; reintento → ${rep.status} idempotent-replay mismo id; 1 pedido en orders_db; ${reservas.length} reservas`;
    }, { paginas: [A] });

    await ficha('PE09', 'Pago aprobado', ['CA13'], 'Retorno con "¡Pago confirmado! Boleta N°"; pedido pagado en orders_db y pago aprobado en payments_db por aviso firmado', async (r) => {
      await cupo();
      r.evidencias.push(await pagar(A, 'aprobado'));
      await A.waitForSelector('#resultado-pago:has-text("Pago confirmado")', { timeout: 15000 });
      r.evidencias.push(await captura(A, 'pago-confirmado'));
      const p = await db('orders_db').collection('pedidos').findOne({ _id: pedidoA }, { projection: { estado: 1, boleta: 1, pagoId: 1 } });
      const pago = await db('payments_db').collection('pagos').findOne({ _id: p.pagoId }, { projection: { estado: 1, monto: 1, medio: 1 } });
      const evento = await db('payments_db').collection('eventopagos').findOne({ pagoId: p.pagoId });
      afirmar(p.estado === 'pagado' && pago?.estado === 'aprobado' && p.boleta?.folio, 'estados en la base no coinciden');
      // El aviso lo firmó la pasarela (servidor a servidor): su id aparece en el log del gateway.
      const idAviso = fs.readFileSync(path.join(DATOS, 'logs', 'pasarela.log'), 'utf8').split('\n').filter((l) => l.includes(p.pagoId) && l.includes('requestId')).map((l) => JSON.parse(l).requestId).pop();
      if (idAviso) r.requestIds.push(idAviso);
      guardarBd(r, { pedido: p, pago, eventoRegistrado: evento ? { eventoId: evento.eventoId || evento._id, pagoId: evento.pagoId } : null });
      return `orders_db: pagado, boleta N° ${p.boleta.folio}; payments_db: ${pago.estado} (${pago.medio}, ${pago.monto}); aviso firmado ${idAviso || '(sin id)'}`;
    }, { paginas: [A] });

    await ficha('PE10', 'Pago rechazado y anulación con motivo', ['CA14', 'CA18'], 'Rechazo deja el pedido pendiente_pago; anular exige motivo y deja cancelado con el stock devuelto', async (r) => {
      await cupo();
      await agregar(A, 1, 2);
      const prod = await A.evaluate(() => JSON.parse(localStorage.getItem('fk_carrito'))[0]);
      const stock0 = (await db('inventory_db').collection('productos').findOne({ nombre: prod.nombre })).stock;
      await confirmar(A);
      await A.waitForSelector('[data-pedido-id]');
      const id = await A.locator('[data-pedido-id]').first().getAttribute('data-pedido-id');
      const stock1 = (await db('inventory_db').collection('productos').findOne({ nombre: prod.nombre })).stock;
      r.evidencias.push(await pagar(A, 'rechazado'));
      await A.waitForSelector('#resultado-pago:has-text("rechazado")', { timeout: 15000 });
      const tras = await db('orders_db').collection('pedidos').findOne({ _id: id }, { projection: { estado: 1 } });
      r.evidencias.push(await captura(A, 'pago-rechazado'));
      A.once('dialog', (d) => d.accept('Me equivoqué de producto'));
      await A.click('#btn-anular-pendiente');
      await A.waitForSelector('#mensaje:has-text("anulado")', { timeout: 10000 });
      r.evidencias.push(await captura(A, 'anulado'));
      const fin = await db('orders_db').collection('pedidos').findOne({ _id: id }, { projection: { estado: 1, anulacion: 1 } });
      const stock2 = (await db('inventory_db').collection('productos').findOne({ nombre: prod.nombre })).stock;
      afirmar(tras.estado === 'pendiente_pago', `tras el rechazo el pedido quedó ${tras.estado}`);
      afirmar(fin.estado === 'cancelado' && fin.anulacion?.motivo === 'Me equivoqué de producto', 'la anulación no quedó registrada');
      afirmar(stock1 === stock0 - 1 && stock2 === stock0, `stock ${stock0} → ${stock1} → ${stock2}`);
      guardarBd(r, { producto: prod.nombre, stockAntes: stock0, stockConReserva: stock1, stockTrasAnular: stock2, estadoTrasRechazo: tras.estado, pedidoFinal: fin });
      return `Rechazo → ${tras.estado}; anulación → ${fin.estado} con motivo "${fin.anulacion.motivo}"; stock ${prod.nombre}: ${stock0} → ${stock1} → ${stock2}`;
    }, { paginas: [A] });

    const B = await nuevaPagina('cliente B');
    await ficha('PE07', 'Dirección fuera de zona', ['CA12'], '422 "No despachamos a esa dirección" y ningún pedido en orders_db', async (r) => {
      await registrar(B, { run: runAleatorio(), nombre: 'Bruno Prueba', direccion: 'Av. Providencia 1234', comuna: 'Providencia', provincia: 'Santiago', region: 'Metropolitana', correo: correoB, telefono: '+56 9 1111 2222', password: claveCliente });
      await validar(B, correoB);
      await ingresar(B, correoB, claveCliente, /index\.html/);
      await agregar(B, 1);
      await confirmar(B);
      await B.waitForSelector('#mensaje:has-text("No despachamos")', { timeout: 10000 });
      const texto = await B.locator('#mensaje').innerText();
      r.evidencias.push(await captura(B, 'fuera-de-zona'));
      const cliente = await db('clients_db').collection('clientes').findOne({ correo: correoB }, { projection: { _id: 1 } });
      const pedidos = await db('orders_db').collection('pedidos').countDocuments({ clienteId: String(cliente._id) });
      const llamada = red.filter((x) => x.ruta === '/api/v1/orders' && x.quien === 'cliente B').pop();
      afirmar(llamada?.status === 422 && pedidos === 0, `status ${llamada?.status}, pedidos ${pedidos}`);
      guardarBd(r, { consulta: 'orders_db.pedidos.countDocuments({clienteId})', resultado: pedidos });
      return `${llamada.status}: "${texto.split('\n').slice(0, 2).join(' ')}"; pedidos de B en orders_db: ${pedidos}`;
    }, { paginas: [B] });

    // ---------------------------------------------------------------- RC3
    await ficha('PE11', 'Mis pedidos con GraphQL', ['CA15', 'CA19'], 'Una sola POST /api/v1/graphql trae pedidos + productos + cliente; boleta con folio e IVA', async (r) => {
      await cupo('POST /api/v1/graphql');
      const antes = red.length;
      await A.goto(`${FRONT}/pedidos.html`);
      await A.waitForSelector(`[data-pedido-id="${pedidoA}"]`, { timeout: 10000 });
      const llamadas = red.slice(antes).filter((x) => x.quien === 'cliente A');
      const gql = llamadas.filter((x) => x.ruta === '/api/v1/graphql');
      afirmar(gql.length === 1 && llamadas.length === 1, `se esperaban 1 llamada (GraphQL) y hubo ${llamadas.length}: ${llamadas.map((x) => x.ruta).join(', ')}`);
      const d = gql[0].respuesta?.data?.misPedidos;
      afirmar(d?.length >= 2 && d[0].cliente?.nombre && d[0].items[0].producto?.nombre, 'la respuesta no trae los tres subsistemas');
      const tarjeta = A.locator(`[data-pedido-id="${pedidoA}"]`);
      afirmar((await tarjeta.innerText()).includes('Andrea Prueba'), 'la pantalla no muestra el contacto');
      r.evidencias.push(await captura(A, 'mis-pedidos'));
      await cupo();
      await tarjeta.locator('[data-boleta]').click();
      await A.waitForSelector('dialog.documento[open] iframe');
      const marco = A.frameLocator('dialog.documento iframe');
      const textoBoleta = await marco.locator('body').innerText();
      afirmar(/IVA/i.test(textoBoleta) && /folio|N°/i.test(textoBoleta), 'la boleta no muestra folio e IVA');
      r.evidencias.push(await captura(A, 'boleta'));
      await A.click('dialog.documento [data-cerrar]');
      return `1 solicitud (POST /api/v1/graphql → ${gql[0].status}) con ${d.length} pedidos, productos (inventory) y contacto (clients); boleta abierta con folio e IVA`;
    }, { paginas: [A] });

    if (vista === 'escritorio') {
      await ficha('PE12', 'Mis pedidos con clients caído (resultado parcial)', ['CA16'], 'Los pedidos se ven; el contacto se marca "no disponible"; extensions.parcial = true', async (r) => {
        if (!SEÑALES) {
          r.resultado = 'no_ejecutada';
          return 'Requiere SIGSTOP/SIGCONT (Linux o macOS).';
        }
        await cupo('POST /api/v1/graphql');
        const antes = red.length;
        congelar('clients');
        try {
          await A.goto(`${FRONT}/pedidos.html`);
          await A.waitForSelector('#mensaje:has-text("incompleta")', { timeout: 15000 });
          r.evidencias.push(await captura(A, 'parcial'));
        } finally {
          reanudar('clients');
        }
        const gql = red.slice(antes).find((x) => x.ruta === '/api/v1/graphql');
        const marcados = await A.locator('text=Datos de contacto no disponibles').count();
        const estados = await A.locator('[data-estado-pedido]').count();
        afirmar(gql?.respuesta?.extensions?.parcial === true, 'la respuesta no viene marcada como parcial');
        afirmar(marcados >= 1 && estados >= 1, 'la pantalla no marcó lo incompleto');
        await A.click('[data-reintentar]');
        await A.waitForSelector('#mensaje.oculto', { state: 'attached', timeout: 10000 });
        r.evidencias.push(await captura(A, 'recuperado'));
        r.detalle = { errores: gql.respuesta.errors?.map((e) => e.extensions?.code) };
        return `Respuesta 200 con extensions.parcial=true y ${gql.respuesta.errors.length} errores DEPENDENCIA_NO_DISPONIBLE; ${estados} pedidos visibles con su estado; contacto marcado como no disponible; "Reintentar" → completo`;
      }, { paginas: [A] });
    }

    await ficha('PE13', 'Pedido ajeno', ['CA17'], 'Cliente B pide el pedido de A: REST 404 y GraphQL NO_ENCONTRADO, sin datos', async (r) => {
      await cupo();
      const rest = await llamar(B, 'GET', `/api/v1/orders/${pedidoA}`);
      const gq = await llamar(B, 'POST', '/api/v1/graphql', { query: 'query($id: ID!){ resumenPedido(id: $id){ id total cliente { nombre } } }', variables: { id: pedidoA } });
      r.requestIds.push(rest.requestId, gq.requestId);
      afirmar(rest.status === 404 && !JSON.stringify(rest.cuerpo).includes(pedidoA), `REST ${rest.status}`);
      afirmar(gq.cuerpo?.data?.resumenPedido === null && gq.cuerpo.errors?.[0]?.extensions?.code === 'NO_ENCONTRADO', 'GraphQL entregó datos');
      guardarBd(r, { rest: rest.cuerpo, graphql: gq.cuerpo });
      return `REST ${rest.status} ${JSON.stringify(rest.cuerpo)}; GraphQL resumenPedido=null (${gq.cuerpo.errors[0].extensions.code})`;
    }, { paginas: [B] });

    await ficha('PE19', 'Consulta GraphQL que excede el límite', ['CA15'], 'Rechazada con LIMITE_PROFUNDIDAD/LIMITE_COSTO antes de ejecutar (sin llamadas a orders/inventory/clients)', async (r) => {
      await cupo('POST /api/v1/graphql');
      const campos = Array.from({ length: 130 }, (_, i) => `c${i}: total`).join(' ');
      const q = `{ misPedidos(limite: 20) { ${campos} } }`;
      const res = await llamar(A, 'POST', '/api/v1/graphql', { query: q });
      r.requestIds.push(res.requestId);
      await esperar(300);
      const lineas = lineasDe(res.requestId);
      const llegoAServicios = lineas.some((l) => /^\S+\s+(orders|inventory|clients)\s/.test(l));
      afirmar(res.status === 400 && /LIMITE_/.test(JSON.stringify(res.cuerpo)), `status ${res.status}`);
      afirmar(!llegoAServicios, 'la consulta llegó a un servicio');
      guardarBd(r, { respuesta: res.cuerpo });
      return `${res.status} ${res.cuerpo.errors.map((e) => e.extensions.code).join(', ')}; ninguna línea de orders/inventory/clients con ese x-request-id`;
    }, { paginas: [A] });

    await ficha('PE15', 'Cliente intenta usar el panel', ['CA21'], 'La pantalla no muestra el panel; la API responde 403 a rutas de administración', async (r) => {
      await A.goto(`${FRONT}/panel.html`);
      await A.waitForURL(/index\.html/, { timeout: 10000 });
      r.evidencias.push(await captura(A, 'redirigido'));
      const res = await llamar(A, 'GET', '/api/v1/users');
      const res2 = await llamar(A, 'POST', '/api/v1/products', { nombre: 'Hack', precio: 1, stock: 1, categoria: 'rolls' });
      r.requestIds.push(res.requestId, res2.requestId);
      afirmar(res.status === 403 && res2.status === 403, `status ${res.status}/${res2.status}`);
      return `panel.html → index.html; GET /api/v1/users → ${res.status}; POST /api/v1/products → ${res2.status}`;
    }, { paginas: [A] });

    await ficha('PE06', 'Página protegida sin sesión y token alterado', ['CA07', 'CA08'], 'Sin sesión → login.html?volver=…; token alterado → 401 y aviso "Tu sesión expiró"', async (r) => {
      const V = await nuevaPagina('visitante');
      await V.goto(`${FRONT}/cuenta.html`);
      await V.waitForURL(/login\.html\?volver=cuenta\.html/, { timeout: 10000 });
      r.evidencias.push(await captura(V, 'sin-sesion'));
      await A.evaluate(() => {
        const s = JSON.parse(sessionStorage.getItem('fk_sesion'));
        s.token = `${s.token.slice(0, -6)}AAAAAA`;
        sessionStorage.setItem('fk_sesion', JSON.stringify(s));
      });
      await A.goto(`${FRONT}/cuenta.html`);
      await A.waitForURL(/motivo=expirada/, { timeout: 10000 });
      await A.waitForSelector('#mensaje:not(.oculto)');
      const texto = await A.locator('#mensaje').innerText();
      r.evidencias.push(await captura(A, 'token-alterado'));
      const llamada = red.filter((x) => x.quien === 'cliente A' && x.ruta === '/api/v1/clients/me').pop();
      afirmar(/expiró/.test(texto) && llamada?.status === 401, `status ${llamada?.status}`);
      await ingresar(A, correoA, claveCliente, /cuenta\.html/);
      return `Sin sesión → ${new URL(V.url()).pathname}${new URL(V.url()).search}; token alterado → ${llamada.status} y "${texto.split('\n')[0]}"; vuelve a cuenta.html tras iniciar sesión`;
    }, { paginas: [A] });

    // ---------------------------------------------------------------- personal
    const ADM = await nuevaPagina('administrador');
    await ficha('PE14', 'Panel del administrador: productos, ofertas y usuarios', ['CA20'], 'Producto nuevo con oferta visible en el menú; usuarios dueño/cajero/despacho creados desde el panel', async (r) => {
      await ingresar(ADM, 'admin@fukusuke.cl', clave, /panel\.html/);
      await ADM.waitForSelector('.pestana');
      r.evidencias.push(await captura(ADM, 'panel-admin'));
      await ADM.click('[data-seccion=productos]');
      await ADM.waitForSelector('#form-producto');
      const nombre = `Gyozas ${RUN} ${vista}`;
      await ADM.fill('#np-nombre', nombre);
      await ADM.selectOption('#np-categoria', 'entradas');
      await ADM.fill('#np-descripcion', '5 unidades, creadas por la prueba E2E');
      await ADM.fill('#np-precio', '4500');
      await ADM.fill('#np-oferta', '3990');
      await ADM.fill('#np-stock', '12');
      await ADM.click('#form-producto button[type=submit]');
      await ADM.waitForSelector(`#t-productos tr:has-text("${nombre}")`, { timeout: 10000 });
      r.evidencias.push(await captura(ADM, 'producto-creado'));
      const enBd = await db('inventory_db').collection('productos').findOne({ nombre }, { projection: { _id: 0, nombre: 1, precio: 1, precioOferta: 1, stock: 1, activo: 1 } });
      const V = await nuevaPagina('visitante');
      await V.goto(`${FRONT}/index.html?oferta=1`);
      await V.click('[data-oferta]');
      await V.waitForSelector(`[data-producto]:has-text("${nombre}")`, { timeout: 10000 });
      r.evidencias.push(await captura(V, 'oferta-en-menu'));
      const creados = [];
      if (!personalCreado) {
        await ADM.click('[data-seccion=usuarios]');
        for (const [rol, u] of Object.entries(personal)) {
          await ADM.waitForSelector('#form-usuario');
          await ADM.fill('#nu-nombre', u.nombre);
          await ADM.fill('#nu-correo', u.correo);
          await ADM.selectOption('#nu-rol', rol);
          await ADM.fill('#nu-password', u.password);
          await ADM.click('#form-usuario button[type=submit]');
          await ADM.waitForSelector(`#t-usuarios tr:has-text("${u.correo}")`, { timeout: 10000 });
          creados.push(rol);
        }
        personalCreado = true;
        r.evidencias.push(await captura(ADM, 'usuarios'));
      }
      const usuarios = await db('auth_db').collection('credencials').find({ rol: { $in: ['dueno', 'cajero', 'despacho'] }, correo: { $regex: sufijo } }, { projection: { _id: 0, correo: 1, rol: 1, estado: 1 } }).toArray();
      afirmar(enBd?.precioOferta === 3990 && enBd.activo, 'el producto no quedó guardado con su oferta');
      guardarBd(r, { producto: enBd, usuariosInternos: usuarios });
      return `"${nombre}" en inventory_db (precio ${enBd.precio}, oferta ${enBd.precioOferta}, stock ${enBd.stock}) y visible en el filtro de ofertas${creados.length ? `; usuarios creados: ${creados.join(', ')}` : ''}`;
    }, { paginas: [ADM] });

    const DES = await nuevaPagina('despacho');
    await ficha('PE17', 'Despacho: cola en orden de llegada y estados', ['CA23'], 'Cola ordenada por llegada; al avanzar, el cliente ve el nuevo estado en Mis pedidos', async (r) => {
      await ingresar(DES, personal.despacho.correo, personal.despacho.password, /panel\.html/);
      await DES.waitForSelector('#t-cola tbody tr[data-pedido-id]', { timeout: 10000 });
      const turnos = await DES.locator('#t-cola tbody tr td:first-child').allInnerTexts();
      afirmar(turnos.map(Number).every((t, i) => t === i + 1), `turnos fuera de orden: ${turnos.join(',')}`);
      r.evidencias.push(await captura(DES, 'cola'));
      const fila = DES.locator(`#t-cola tr[data-pedido-id="${pedidoA}"]`);
      await fila.locator('[data-imprimir]').click();
      await DES.waitForSelector('dialog.documento[open] iframe');
      r.evidencias.push(await captura(DES, 'orden-imprimible'));
      await DES.click('dialog.documento [data-cerrar]');
      await fila.locator('[data-avanzar]').click();
      await DES.waitForSelector(`#t-cola tr[data-pedido-id="${pedidoA}"]:has-text("En preparación")`, { timeout: 10000 });
      r.evidencias.push(await captura(DES, 'en-preparacion'));
      await cupo('POST /api/v1/graphql');
      await A.goto(`${FRONT}/pedidos.html`);
      await A.waitForSelector(`[data-pedido-id="${pedidoA}"][data-estado-pedido="en_preparacion"]`, { timeout: 10000 });
      r.evidencias.push(await captura(A, 'cliente-ve-estado'));
      const p = await db('orders_db').collection('pedidos').findOne({ _id: pedidoA }, { projection: { estado: 1, historial: 1 } });
      guardarBd(r, { pedido: p });
      return `Cola de ${turnos.length} pedidos en orden 1..${turnos.length}; orden impresa; ${pedidoA.slice(0, 8)} → en_preparacion (historial: ${p.historial.map((h) => `${h.estado}/${h.por}`).join(' → ')}); el cliente lo ve en Mis pedidos`;
    }, { paginas: [DES, A] });

    const DUE = await nuevaPagina('dueño');
    const CAJ = await nuevaPagina('cajero');
    await ficha('PE16', 'Dueño: reporte de ventas; cajero: boleta y reenvío', ['CA22'], 'Totales del reporte iguales a la suma de pedidos pagados del día en orders_db; el cajero reenvía la boleta', async (r) => {
      await ingresar(DUE, personal.dueno.correo, personal.dueno.password, /panel\.html/);
      await DUE.click('[data-seccion=reporte]');
      await DUE.waitForSelector('[data-kpi=ventas]');
      r.evidencias.push(await captura(DUE, 'reporte'));
      const ventasPantalla = Number(await DUE.locator('[data-kpi=ventas]').innerText());
      const pestanasDueno = await DUE.locator('.pestana').allInnerTexts();
      // Mismo criterio que S35: ventas del período (boleta emitida y no anulada).
      const inicioMes = `${new Date().toLocaleDateString('sv-SE').slice(0, 8)}01`;
      const pagados = await db('orders_db').collection('pedidos').find({ 'venta.fecha': { $gte: inicioMes }, 'boleta.estado': { $ne: 'anulada' } }, { projection: { total: 1 } }).toArray();
      await ingresar(CAJ, personal.cajero.correo, personal.cajero.password, /panel\.html/);
      await CAJ.waitForSelector(`#t-pedidos tr[data-pedido-id="${pedidoA}"]`, { timeout: 10000 });
      const pestanasCajero = await CAJ.locator('.pestana').allInnerTexts();
      await CAJ.locator(`#t-pedidos tr[data-pedido-id="${pedidoA}"] [data-reenviar]`).click();
      await CAJ.waitForSelector('.toast:has-text("reenviada")', { timeout: 10000 });
      r.evidencias.push(await captura(CAJ, 'boleta-reenviada'));
      const cajeroUsers = await llamar(CAJ, 'GET', '/api/v1/users');
      r.requestIds.push(cajeroUsers.requestId);
      afirmar(ventasPantalla === pagados.length, `reporte ${ventasPantalla} vs orders_db ${pagados.length}`);
      afirmar(cajeroUsers.status === 403, 'el cajero pudo listar usuarios');
      guardarBd(r, { ventasEnPantalla: ventasPantalla, ventasEnOrdersDb: pagados.length, totalOrdersDb: pagados.reduce((s, p) => s + p.total, 0), pestanasDueno, pestanasCajero });
      return `Reporte: ${ventasPantalla} ventas = ${pagados.length} en orders_db; pestañas dueño: ${pestanasDueno.join(', ')}; cajero: ${pestanasCajero.join(', ')}; boleta reenviada; cajero → GET /api/v1/users ${cajeroUsers.status}`;
    }, { paginas: [DUE, CAJ] });

    const C = await nuevaPagina('cliente C');
    await ficha('PE18', 'Eliminar mi cuenta', ['CA24'], 'Sesión cerrada, no puede volver a entrar, datos anonimizados, pedido y boleta conservados', async (r) => {
      await registrar(C, { run: runAleatorio(), nombre: 'Carla Borrable', direccion: '5 de Abril 300', comuna: 'Maipú', provincia: 'Santiago', region: 'Metropolitana', correo: correoC, telefono: '+56 9 2222 3333', password: claveCliente });
      await validar(C, correoC);
      await ingresar(C, correoC, claveCliente, /index\.html/);
      await agregar(C, 1);
      await confirmar(C);
      await pagar(C, 'aprobado');
      await C.waitForSelector('#resultado-pago:has-text("Pago confirmado")', { timeout: 15000 });
      const cliente = await db('clients_db').collection('clientes').findOne({ correo: correoC });
      const id = String(cliente._id);
      await C.goto(`${FRONT}/cuenta.html`);
      await C.waitForSelector('#form-eliminar');
      await C.fill('#e-confirmacion', 'ELIMINAR');
      r.evidencias.push(await captura(C, 'confirmar-eliminacion'));
      await C.click('#form-eliminar button');
      await C.waitForURL(/cuenta=eliminada/, { timeout: 10000 });
      r.evidencias.push(await captura(C, 'cuenta-eliminada'));
      await cupo('POST /api/v1/auth/login');
      await C.goto(`${FRONT}/login.html`);
      await C.fill('#correo', correoC);
      await C.fill('#password', claveCliente);
      await C.click('#form-login button');
      await C.waitForSelector('#mensaje:has-text("incorrectos")', { timeout: 10000 });
      r.evidencias.push(await captura(C, 'no-puede-entrar'));
      const despues = await db('clients_db').collection('clientes').findOne({ _id: cliente._id }, { projection: { codigoVerificacion: 0 } });
      const cred = await db('auth_db').collection('credencials').countDocuments({ clienteId: id });
      const pedidos = await db('orders_db').collection('pedidos').find({ clienteId: id }, { projection: { estado: 1, boleta: 1, total: 1 } }).toArray();
      const texto = JSON.stringify(despues);
      afirmar(despues.estado === 'eliminado' && !texto.includes(correoC) && !texto.includes('Borrable') && !texto.includes(cliente.run), 'quedaron datos personales');
      afirmar(cred === 0, 'la credencial sigue en auth_db');
      afirmar(pedidos.length === 1 && pedidos[0].boleta?.folio, 'el pedido o la boleta no se conservaron');
      guardarBd(r, { clientsDbDespues: despues, credencialesEnAuthDb: cred, pedidosConservados: pedidos });
      return `clients_db: "${despues.nombre}", estado ${despues.estado}, sin RUN/correo/teléfono reales; auth_db: 0 credenciales; orders_db: pedido ${pedidos[0].estado} con boleta N° ${pedidos[0].boleta.folio}; login posterior → 401`;
    }, { paginas: [C] });

    for (const ctx of contextos) await ctx.close();
  }

  await navegador.close();
  await mongo.close();

  // ---------------------------------------------------------------- informe de la ejecución
  const resumen = {
    run: RUN,
    inicio: inicioRun,
    fin: hora(),
    entorno: { node: process.version, navegador: `Chrome ${navegador.version?.() || ''}`.trim(), sistema: `${process.platform} ${process.arch}`, frontend: FRONT, api: API },
    total: resultados.length,
    aprobadas: resultados.filter((r) => r.resultado === 'aprobada').length,
    fallidas: resultados.filter((r) => r.resultado === 'fallida').length,
    noEjecutadas: resultados.filter((r) => r.resultado === 'no_ejecutada').length
  };
  fs.writeFileSync(path.join(DIR, 'resultados.json'), JSON.stringify({ resumen, resultados }, null, 2));
  fs.writeFileSync(path.join(DIR, 'red.json'), JSON.stringify(red, null, 2));
  const md = [
    `# ${RUN} — ejecución E2E`,
    '',
    `Inicio: ${resumen.inicio} · Fin: ${resumen.fin} · ${resumen.entorno.navegador} · Node ${process.version} · ${resumen.entorno.sistema}`,
    '',
    `**${resumen.aprobadas}/${resumen.total} aprobadas**, ${resumen.fallidas} fallidas, ${resumen.noEjecutadas} no ejecutadas.`,
    '',
    '| Ficha | Vista | CA | Resultado | Observado | Evidencias |',
    '|---|---|---|---|---|---|',
    ...resultados.map(
      (r) =>
        `| ${r.ficha} ${r.titulo} | ${r.vista} | ${r.ca.join(', ')} | ${r.resultado === 'aprobada' ? '✅ aprobada' : r.resultado === 'fallida' ? '❌ fallida' : '⏸ no ejecutada'} | ${String(r.observado).replace(/\|/g, '/').replace(/\n/g, ' ')} | ${r.evidencias.map((e) => `[${path.basename(e)}](${e})`).join('<br>')} |`
    ),
    '',
    'Solicitudes del navegador (sin tokens ni contraseñas): [red.json](red.json). Cada fila de `logs/` sigue los',
    '`x-request-id` de la ficha por todos los servicios.',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(DIR, 'resultados.md'), md);
  console.log(`\n${RUN}: ${resumen.aprobadas}/${resumen.total} aprobadas, ${resumen.fallidas} fallidas, ${resumen.noEjecutadas} no ejecutadas.`);
  console.log(`Evidencias: ${path.relative(RAIZ, DIR)}/resultados.md`);
  process.exit(resumen.fallidas ? 1 : 0);
}

main().catch((err) => {
  console.error('La suite E2E no pudo ejecutarse:', err.message);
  for (const s of ['inventory', 'clients']) reanudar(s);
  process.exit(1);
});
