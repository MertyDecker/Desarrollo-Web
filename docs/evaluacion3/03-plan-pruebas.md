# Etapa 2 — Protocolo y fichas de prueba

## 1. Protocolo de ejecución

1. Partir de una base vacía: borrar `local-data/` y ejecutar `npm run local`.
2. Verificar la línea base: `GET http://localhost:8080/health` y `npm run pruebas` (101/101).
3. Ejecutar las fichas en el navegador real (Chrome), primero en escritorio y luego en móvil.
4. Por cada ficha guardar: captura de pantalla, solicitud y respuesta (sin tokens ni contraseñas), líneas de log
   del `x-request-id` y, cuando hay cambio persistente, la consulta a la base que lo confirma.
5. Registrar cada observación en la bitácora con fecha y hora. Si una ficha falla, se abre una incidencia
   (INC-xx), se corrige, y se vuelve a ejecutar la ficha completa (no solo el paso que falló).
6. Repetir todo en una segunda ejecución independiente (base nueva, cuentas nuevas).

**Criterio de aprobación de una ficha:** el resultado observado coincide con el esperado en pantalla, en la red y
(si aplica) en la base. Un resultado distinto es una falla aunque "funcione".

**Identificadores:** requisito `Rxx`, criterio `CAxx`, ficha `PExx`, ejecución `RUNxx`, evidencia
`RUNxx-PExx-<vista>` (por ejemplo `RUN01-PE07-escritorio.png`).

## 2. Fichas de prueba

| Ficha | CA | Recorrido | Precondición | Pasos | Resultado esperado | Evidencia |
|---|---|---|---|---|---|---|
| **PE01** Menú desde la API | CA01 | RC1 | Backend arriba | Abrir `index.html` | 6 productos con precio, "Stock disponible"/"Sin stock" y ofertas; `GET /api/v1/products` → 200 | Captura, red, log gateway S01 |
| **PE02** Menú con inventario caído y recuperación | CA02 | RC1 | Proceso `inventory` congelado | Abrir el menú; luego reanudar `inventory` y pulsar "Reintentar" | Aviso con código de seguimiento (502/503/504) y botón; tras reanudar, el menú carga sin recargar la página | Captura antes/después, log gateway |
| **PE03** Validación local del registro | CA03 | RC2 | — | Ingresar RUN `12.345.678-9` y enviar | Mensaje junto al campo; **ninguna** llamada a `/api/v1/clients` | Captura, red vacía |
| **PE04** Registro y validación de correo | CA04, CA05 | RC2 | — | Registrar cliente de Maipú; probar código `000000`; luego el código real | 201; código malo → mensaje; código real → login con aviso "cuenta activada"; en `clients_db` el cliente pasa a `activo` | Capturas, log clients, consulta Mongo |
| **PE05** Inicio de sesión | CA06 | RC2 | Cliente activo | Clave incorrecta; luego correcta | 401 con "Correo o contraseña incorrectos"; luego sesión con nombre y rol en el menú | Capturas, red |
| **PE06** Página protegida sin sesión y token alterado | CA07, CA08 | RC3 | — | Abrir `cuenta.html` sin sesión; luego alterar el token y recargar | Redirección a `login.html?volver=…`; con token alterado 401 y aviso "Tu sesión expiró" | Capturas, log gateway `acceso_denegado` |
| **PE07** Dirección fuera de zona | CA12 | RC2 | Cliente con dirección en Providencia | Confirmar pedido | 422 "No despachamos a esa dirección"; no hay pedido en `orders_db` | Captura, red, consulta Mongo |
| **PE08** Confirmar pedido | CA09, CA10, CA11 | RC2 | Carrito con 2 productos, dirección en Maipú | Confirmar; repetir la misma solicitud | 201 con totales del servidor (empaque $1.200, envío $0); la repetición devuelve el mismo pedido (`idempotent-replay`); stock reservado | Captura, red, log orders/inventory, consulta Mongo |
| **PE09** Pago aprobado | CA13 | RC2 | Pedido pendiente | Pagar → pasarela → "Aprobar" | Vuelve al carrito con "¡Pago confirmado! Boleta N°…"; pedido `pagado` en `orders_db`, pago `aprobado` en `payments_db`; el aviso llegó firmado | Capturas, log payments `webhook_verificado`, consulta Mongo |
| **PE10** Pago rechazado y anulación | CA14, CA18 | RC2 | Pedido pendiente | Pagar → "Rechazar"; luego "Anular" con motivo | Pedido sigue `pendiente_pago`; al anular queda `cancelado` con motivo y el stock vuelve | Capturas, consulta Mongo |
| **PE11** Mis pedidos con GraphQL | CA15, CA19 | RC3 | Cliente con pedidos | Abrir `pedidos.html`; abrir la boleta | Una sola `POST /api/v1/graphql` trae pedidos + productos + cliente; boleta con folio e IVA | Captura, red (consulta GraphQL), log graphql-gateway |
| **PE12** Mis pedidos con un subsistema caído | CA16 | RC3 | Proceso `clients` o `inventory` congelado | Abrir `pedidos.html` | Se ven los pedidos; la parte faltante se marca como "no disponible" (`extensions.parcial`) | Captura, respuesta GraphQL |
| **PE13** Pedido ajeno | CA17 | RC3 | Clientes A y B | B pide el pedido de A | 404 sin datos | Red, log orders |
| **PE14** Panel del administrador | CA20 | RC3 | Sesión admin | Crear producto y oferta; ver el menú | El producto aparece en el menú con su precio de oferta | Capturas, consulta Mongo |
| **PE15** Cliente intenta usar el panel | CA21 | RC3 | Sesión cliente | Abrir `panel.html` y llamar una ruta de admin | La pantalla no muestra el panel; la API responde 403 | Captura, log gateway `rol sin permiso` |
| **PE16** Dueño: reporte de ventas | CA22 | RC3 | Pedidos pagados | Abrir el panel como dueño | Totales por período coherentes con los pedidos pagados | Captura |
| **PE17** Despacho: cola y estados | CA23 | RC3 | Pedidos pagados | Abrir el panel como despacho; avanzar un pedido | Cola en orden de llegada; el cliente ve el nuevo estado en "Mis pedidos" | Capturas |
| **PE18** Eliminar mi cuenta | CA24 | RC2 | Cliente con pedido pagado | Eliminar cuenta con confirmación | Sesión cerrada; no puede volver a entrar; datos personales anonimizados; el pedido y la boleta siguen en `orders_db` | Captura, consulta Mongo |
| **PE19** Consulta GraphQL que excede el límite | CA15 | RC3 | Sesión cliente | Enviar una consulta con profundidad/costo sobre el límite | Rechazada con error de límite, sin consultar los servicios | Red, log graphql-gateway |

## 3. Cobertura planificada

- Requisitos con al menos una ficha: R01–R14 (14/14).
- Criterios con al menos una ficha: CA01–CA24 (24/24).
- Recorridos: RC1 (PE01–PE02), RC2 (PE03–PE10, PE18), RC3 (PE06, PE11–PE17, PE19).
- Fallas de dependencia controladas: PE02 (inventory) y PE12 (clients/inventory en GraphQL).

Las fichas PE01–PE10 se ejecutan con la integración de la Parte 1 (catálogo, registro, sesión, carrito y pago).
Las fichas PE11–PE19 requieren "Mis pedidos", el panel por perfil y la eliminación de cuenta (Parte 2).
