# Guía para grabar el video de la Evaluación 3

El video es obligatorio en esta entrega (código + informe + video) y además cuenta como la defensa del sistema.
El profesor pidió mostrar un módulo integrado con evidencia de **cada contenedor**:

| # | Contenedor | Qué hay que demostrar | Dónde se ve en este proyecto |
|---|---|---|---|
| 1 | Frontend | En el navegador (Inspeccionar → Red) que el frontend llama al API Gateway | Chrome `F12` → Red, filtro `8080`: `GET/POST http://localhost:8080/api/v1/...` |
| 2 | API Gateway | En su log, que pidió validación a Auth / secretos y cómo enrutó la llamada al backend | `api-gateway`: "S16: token ES256 válido, revocación consultada en auth, rol "cliente" autorizado" y "S16 enrutado a orders (POST /orders) → 201" |
| 3 | Auth Service | En su log, que validó la autenticación/autorización antes del enrutamiento | `auth`: "token de servicio de "gateway" verificado" y "validación de sesión: token vigente, no revocado (auth_db)" |
| 4 | Backend | En su log, que permitió o impidió la llamada verificando sus secretos | `orders`/`inventory`/…: "token de servicio de "gateway" verificado" (permitido) y "llamada sin token de servicio válido: rechazada (401)" (impedido) |
| 5 | Persistencia | En el log del backend, que consultó o modificó la base de datos | "consulta a inventory_db: 6 productos", "pedido … guardado en orders_db", "reserva … guardada en inventory_db", "pago … guardado en payments_db como aprobado" |

Duración sugerida: 7 a 9 minutos. Grabar con OBS o con la Barra de juegos de Windows (`Win + Alt + R`).
No mostrar el contenido de `secrets/` ni del `.env`: la clave del administrador se pega desde el portapapeles en el
campo de contraseña.

## Preparación (antes de grabar)

Con Docker Desktop abierto, en la carpeta del proyecto:

```powershell
npm run docker          # terminal 1: crea .env y secretos si faltan, construye y levanta los contenedores
npm run docker:logs     # terminal 2: logs de todos los contenedores, legibles, en vivo
```

`docker compose ps` debe mostrar todos los contenedores `running`/`healthy`: frontend, api-gateway, pasarela, auth,
clients, inventory, orders, payments, graphql-gateway y las cinco bases `mongo-*`.

Abrir Chrome en http://localhost:5500, `F12` → pestaña **Red / Network**, filtrar por `8080` y marcar
"Conservar registro / Preserve log". Poner Chrome y la terminal 2 lado a lado.

> Sin Docker: `npm run local` y `npm run logs -- --vivo` muestran exactamente los mismos mensajes, pero cada
> servicio corre como proceso y no como contenedor. Como el profesor pidió contenedores, conviene grabar con Docker.

## Guion

| Min. | Qué hacer | Qué mostrar y decir |
|---|---|---|
| 0:00 | Presentación | Nombre, sección, Caso 19 Fukusuke. Mostrar `docker compose ps`: "cada servicio y cada base en su contenedor; solo frontend, gateway y pasarela publican puertos" |
| 0:40 | **Antes:** abrir `frontend/index-evaluacion1.html` | Página estática: la pestaña Red no muestra llamadas. Era la brecha de la Evaluación 2 |
| 1:00 | **Después:** abrir http://localhost:5500 | **(1)** Red: `GET :8080/api/v1/products` → 200; clic en la fila y mostrar la cabecera `x-request-id`. **(2)** `api-gateway`: "S01 enrutado a inventory". **(4)** `inventory`: "token de servicio de "gateway" verificado". **(5)** "consulta a inventory_db: 6 productos" |
| 2:00 | Crear cuenta con dirección en Maipú | Red: `POST /api/v1/clients` → 201. Logs: gateway → clients → auth → "cliente … guardado en clients_db". El código: `docker compose logs clients \| findstr CORREO` |
| 3:00 | Iniciar sesión | Red: `POST /api/v1/auth/login` → 200 (no mostrar el token). **(3)** "auth firma el JWT con su clave privada; el gateway solo tiene la pública" |
| 3:30 | Agregar productos y confirmar | Red: `POST /api/v1/orders` con `Idempotency-Key` → 201. **(2)** "S16: token ES256 válido, revocación consultada en auth, rol "cliente" autorizado". **(3)** `auth`: "validación de sesión: token vigente". **(4)** `orders` e `inventory`: tokens de servicio verificados. **(5)** "reserva guardada en inventory_db", "pedido guardado en orders_db" |
| 4:30 | Pagar → pasarela de prueba → Aprobar | Señalar la franja "ENTORNO DE PRUEBA". `payments`: "aviso del proveedor con firma HMAC válida" → `orders`: "marcado como pagado en orders_db" → "pago guardado en payments_db como aprobado". "El navegador nunca marca el pago: lo confirma el aviso firmado" |
| 5:30 | Mis pedidos | Red: **una** `POST /api/v1/graphql`; abrir la respuesta: pedidos (orders), productos (inventory) y contacto (clients). `graphql-gateway`: "resuelta con orders, inventory y clients". Abrir la boleta |
| 6:15 | **Llamada impedida (4)** | Con el cliente, abrir `http://localhost:5500/panel.html` (vuelve al menú). En la consola de Chrome: `fetch('http://localhost:8080/api/v1/users',{headers:{authorization:'Bearer '+JSON.parse(sessionStorage.fk_sesion).token}}).then(r=>r.status)` → 403; log del gateway: "S30: rol "cliente" sin permiso (403)". Después, desde la terminal: `docker compose exec api-gateway wget -qO- http://inventory:3001/products` → 401 y en `inventory`: "llamada sin token de servicio válido: rechazada (401)" |
| 7:15 | Panel del administrador | Entrar con `admin@fukusuke.cl`, crear un producto con oferta y verlo en el menú. Gateway: "S03 … rol "admin" autorizado"; inventory: "guardado" |
| 8:00 | Cierre | Mostrar `docs/evaluacion3/` (matriz e indicadores): "36/36 en dos ejecuciones independientes con Chrome, 6 incidencias corregidas" |

## Comandos útiles durante la grabación

```powershell
npm run docker:logs -- web-xxxxxxxxxxxxxxxx    # toda la cadena de una petición (copiar el x-request-id desde Red)
docker compose logs clients | findstr CORREO   # código de verificación del correo
docker compose ps                              # estado de los contenedores
npm run docker:down                            # detener al terminar
```
