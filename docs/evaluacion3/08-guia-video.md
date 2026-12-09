# Guía para grabar el video de la demostración

Duración sugerida: 7 a 9 minutos. Grabar la pantalla completa (por ejemplo con OBS o la Barra de juegos de
Windows `Win + Alt + R`). No mostrar el contenido de `secrets/` ni escribir contraseñas en cámara: la clave del
administrador se pega desde el portapapeles en un campo de tipo contraseña.

## Preparación (antes de grabar)

```powershell
Remove-Item -Recurse -Force .\local-data   # base vacía (opcional)
npm run local                              # terminal 1: dejarla abierta
npm run logs -- --vivo                     # terminal 2: logs de todos los servicios en vivo
```

Abrir Chrome en http://localhost:5500, abrir las herramientas de desarrollo (`F12`) en la pestaña **Red / Network**,
filtrar por `8080` y marcar "Conservar registro / Preserve log". Poner Chrome y la terminal 2 lado a lado.

## Guion

| Min. | Qué hacer | Qué mostrar y decir |
|---|---|---|
| 0:00 | Presentación | Nombre, sección, Caso 19 Fukusuke. "Frontend conectado al backend por el API Gateway; muestro el antes y el después de la Evaluación 2" |
| 0:30 | **Antes:** abrir `frontend/index-evaluacion1.html` | Página estática: no hay llamadas en la pestaña Red. Esa era la brecha C6/C8 |
| 1:00 | **Después:** abrir http://localhost:5500 | En Red aparece `GET :8080/api/v1/products` → 200. Hacer clic en la fila: cabecera de respuesta `x-request-id` (web-…). En la terminal 2: `api-gateway … S01 enrutado a inventory` e `inventory … token de servicio de "gateway" verificado` |
| 1:45 | Registro con dirección en Maipú | Red: `POST /api/v1/clients` → 201. Logs: gateway → clients → auth (credencial) → `cliente … guardado en clients_db (pendiente_validacion)`. Mostrar el código en `local-data\correos.log` y validarlo |
| 2:45 | Iniciar sesión | Red: `POST /api/v1/auth/login` → 200. En la respuesta el token **no se muestra en el video** (solo señalar que existe). Explicar: auth firma el JWT ES256 y el gateway lo verifica con la clave pública |
| 3:15 | Agregar 2 productos y confirmar | Red: `POST /api/v1/orders` con cabecera `Idempotency-Key` → 201. Logs: `S16: token ES256 válido, revocación consultada en auth, rol "cliente" autorizado` → orders → inventory (`reserva … guardada en inventory_db`) → `pedido … guardado en orders_db` |
| 4:00 | Pagar → pasarela de prueba → Aprobar | Señalar la franja "ENTORNO DE PRUEBA". Logs: `payments … aviso del proveedor con firma HMAC válida` → `orders … marcado como pagado en orders_db` → `pago … guardado en payments_db como aprobado`. Explicar que el navegador nunca marca el pago |
| 5:00 | Mis pedidos | Red: **una** `POST /api/v1/graphql`. Abrir la respuesta: datos de orders, inventory y clients. Logs: `graphql-gateway … resuelta con orders, inventory y clients`. Abrir la boleta |
| 5:45 | Acceso denegado | Con el cliente abrir `http://localhost:5500/panel.html` (lo devuelve al menú). En la consola de Chrome: `fetch('http://localhost:8080/api/v1/users',{headers:{authorization:'Bearer '+JSON.parse(sessionStorage.fk_sesion).token}}).then(r=>r.status)` → 403. Log: `S30: rol "cliente" sin permiso (403)` |
| 6:15 | Token de servicio | Terminal 3: `curl.exe -i http://127.0.0.1:3001/products` → 401 y en el log de inventory `llamada sin token de servicio válido: rechazada (401)`. "Un servicio interno no acepta llamadas sin su secreto" |
| 6:45 | Panel del administrador | Iniciar sesión como `admin@fukusuke.cl`; crear un producto con oferta y mostrarlo en el menú. Log: `S03 … rol "admin" autorizado` |
| 7:30 | Falla controlada (opcional, Linux/macOS) | Ejecutar `npm run e2e -- --solo escritorio` y mostrar el resumen y `docs/evidencias/eval3/RUN02/resultados.md` |
| 8:00 | Cierre | Mostrar la matriz de trazabilidad y los indicadores (`docs/evaluacion3/06` y `07`). "36/36 en dos ejecuciones independientes, 6 incidencias corregidas" |

## Comandos útiles durante la grabación

```powershell
npm run logs -- web-xxxxxxxxxxxxxxxx   # toda la cadena de una petición (copiar el x-request-id desde la pestaña Red)
Get-Content .\local-data\correos.log -Tail 3
```
