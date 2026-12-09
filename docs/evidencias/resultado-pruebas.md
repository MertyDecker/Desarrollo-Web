# Resultado de las pruebas de integración y seguridad

Ejecutado: 2026-12-08T06:13:29.623Z · contra `http://localhost:8080` · comando `npm run seguridad`

**65 de 65** pruebas con el resultado esperado. Datos ficticios generados en la ejecución.
El `x-request-id` permite encontrar cada solicitud en los logs (`local-data/logs/`).

| ID | Módulo | Prueba | Solicitud | Esperado | Obtenido | Resultado | x-request-id | Nota |
|---|---|---|---|---|---|---|---|---|
| P01 | M1/M7 | Visitante anónimo consulta el catálogo | `GET /api/v1/products?available=true` | 200 | 200 | ✅ | req-38 | sin stock exacto en la respuesta |
| P02 | M7 | Inyección NoSQL en filtros del catálogo | `GET /api/v1/products?available[$ne]=x` | 400 | 400 | ✅ | req-39 |  |
| P03 | M1 | Registro de cliente (RUN válido, contraseña con hash) | `POST /api/v1/clients` | 201 | 201 | ✅ | req-3a |  |
| P04 | M1 | Validación de correo con código | `POST /api/v1/clients/verify-email` | 200 | 200 | ✅ | req-3b |  |
| P05 | M4 | Inicio de sesión del cliente (token ES256 con expiración) | `POST /api/v1/auth/login` | 200 | 200 | ✅ | req-3c |  |
| P06 | M1 | Registro con RUN ya existente | `POST /api/v1/clients` | 409 | 409 | ✅ | req-3i |  |
| P07 | M1 | Registro con RUN inválido | `POST /api/v1/clients` | 400 | 400 | ✅ | req-3j |  |
| P08 | M7 | Login con clave incorrecta: mismo mensaje que cuenta inexistente | `POST /api/v1/auth/login` | 401 | 401 | ✅ | req-3k |  |
| P09 | M7 | Inyección NoSQL en el login | `POST /api/v1/auth/login` | 400 | 400 | ✅ | req-3m |  |
| P10 | M4 | Inicio de sesión del administrador | `POST /api/v1/auth/login` | 200 | 200 | ✅ | req-3n |  |
| P11 | M7 | Operación protegida sin sesión | `GET /api/v1/orders` | 401 | 401 | ✅ | req-3o |  |
| P12 | M7 | Token con alg "none" y rol admin inventado | `POST /api/v1/products` | 401 | 401 | ✅ | req-3p |  |
| P13 | M7 | Token del cliente con el rol cambiado a admin (firma rota) | `POST /api/v1/products` | 401 | 401 | ✅ | req-3q |  |
| P14 | M7 | Token firmado con una clave que no es la de auth | `POST /api/v1/products` | 401 | 401 | ✅ | req-3r |  |
| P15 | M4/M7 | Cliente intenta crear un producto (operación de administración) | `POST /api/v1/products` | 403 | 403 | ✅ | req-3s |  |
| P16 | M5 | Cliente envía cabeceras x-user-role/x-user-id falsas | `DELETE /api/v1/products/6b179f24c14966861e8f61c8` | 403 | 403 | ✅ | req-3t |  |
| P17 | M1/M4 | Administrador crea un producto (stock 2) | `POST /api/v1/products` | 201 | 201 | ✅ | req-3u |  |
| P18 | M7 | Campos no declarados en el cuerpo (asignación masiva) | `POST /api/v1/products` | 400 | 400 | ✅ | req-3v |  |
| P19 | M10 | Cliente confirma pedido: totales calculados por el servidor | `POST /api/v1/orders` | 201 | 201 | ✅ | req-3w | total 19180 |
| P20 | M10 | Reintento con la misma Idempotency-Key no duplica el pedido | `POST /api/v1/orders` | 200 | 200 | ✅ | req-3x |  |
| P21 | M7 | Pedido con precio/total enviados por el navegador | `POST /api/v1/orders` | 400 | 400 | ✅ | req-3z |  |
| P22 | M7 | Pedido usando la dirección de otro cliente | `POST /api/v1/orders` | 400 | 400 | ✅ | req-40 |  |
| P52 | M10 | Pedido fuera del radio de despacho de 3 km (local en Maipú) | `POST /api/v1/orders` | 422 | 422 | ✅ | req-42 |  |
| P23 | M10 | Cliente A consulta su propio pedido | `GET /api/v1/orders/89bb6504-04f4-42fc-ad8f-44218d1f99b7` | 200 | 200 | ✅ | req-43 |  |
| P24 | M7/M10 | Cliente B consulta el pedido de A (recurso ajeno) | `GET /api/v1/orders/89bb6504-04f4-42fc-ad8f-44218d1f99b7` | 404 | 404 | ✅ | req-44 | sin datos del pedido |
| P25 | M10 | Pedido reserva el stock (producto queda no disponible) | `POST /api/v1/orders` | 201 | 201 | ✅ | req-45 | despacho gratis dentro del radio |
| P26 | M10 | Pedido sin stock suficiente | `POST /api/v1/orders` | 409 | 409 | ✅ | req-47 |  |
| P53 | M10 | Anular una compra sin indicar el motivo | `POST /api/v1/orders/11959b71-4c7f-47d0-a184-d278b3af78bf/cancel` | 400 | 400 | ✅ | req-48 |  |
| P27 | M10 | Anular con motivo registra el motivo y recupera el stock | `POST /api/v1/orders/11959b71-4c7f-47d0-a184-d278b3af78bf/cancel` | 200 | 200 | ✅ | req-49 |  |
| P28 | M7 | Pago con monto/estado enviados por el navegador | `POST /api/v1/orders/89bb6504-04f4-42fc-ad8f-44218d1f99b7/payments` | 400 | 400 | ✅ | req-4b |  |
| P29 | M7 | Cliente B intenta pagar el pedido de A | `POST /api/v1/orders/89bb6504-04f4-42fc-ad8f-44218d1f99b7/payments` | 404 | 404 | ✅ | req-4c |  |
| P30 | M10 | Cliente inicia el pago: monto fijado por el servidor | `POST /api/v1/orders/89bb6504-04f4-42fc-ad8f-44218d1f99b7/payments` | 201 | 201 | ✅ | req-4d |  |
| P31 | M7 | Confirmar pago con aviso sin firma válida (frontend alterado) | `POST /api/v1/payments/webhook` | 401 | 401 | ✅ | req-4e |  |
| P32 | M7 | Aviso con monto alterado después de firmar | `POST /api/v1/payments/webhook` | 401 | 401 | ✅ | req-4f | pedido sigue pendiente_pago |
| P33 | M10 | Aviso firmado del proveedor aprueba el pago y el pedido | `POST /api/v1/payments/webhook` | 200 | 200 | ✅ | req-4h |  |
| P34 | M10 | El mismo aviso repetido no cambia nada (idempotencia) | `POST /api/v1/payments/webhook` | 200 | 200 | ✅ | req-4j |  |
| P35 | M10 | Segundo cobro de un pedido ya pagado | `POST /api/v1/orders/89bb6504-04f4-42fc-ad8f-44218d1f99b7/payments` | 409 | 409 | ✅ | req-4k |  |
| P36 | M7 | Cliente B consulta el pago de A | `GET /api/v1/payments/d60077e3-b6d3-49d0-bf48-4f7e0b779414` | 404 | 404 | ✅ | req-4l |  |
| P37 | M10 | Transición de estado no permitida (pagado -> entregado) | `PATCH /api/v1/orders/89bb6504-04f4-42fc-ad8f-44218d1f99b7/status` | 409 | 409 | ✅ | req-4m |  |
| P38 | M10 | Administrador pasa el pedido a en_preparacion | `PATCH /api/v1/orders/89bb6504-04f4-42fc-ad8f-44218d1f99b7/status` | 200 | 200 | ✅ | req-4n |  |
| P39 | M4 | Cliente intenta cambiar el estado del pedido | `PATCH /api/v1/orders/89bb6504-04f4-42fc-ad8f-44218d1f99b7/status` | 403 | 403 | ✅ | req-4o |  |
| P54 | M4 | Administrador crea usuarios dueño, cajero y encargado de despacho | `POST /api/v1/users` | 201 | 201 | ✅ | req-4p |  |
| P55 | M4/M7 | Cliente intenta crearse un usuario administrador | `POST /api/v1/users` | 403 | 403 | ✅ | req-4u |  |
| P56 | M10 | Boleta digital del pedido pagado (folio, neto, IVA, total); ajena 404 | `GET /api/v1/orders/89bb6504-04f4-42fc-ad8f-44218d1f99b7/boleta` | 200 | 200 | ✅ | req-4v |  |
| P57 | M10 | La boleta se envía por correo al cliente al confirmarse el pago | `GET /api/v1/orders/89bb6504-04f4-42fc-ad8f-44218d1f99b7/boleta` | enviada | 200 | ✅ | req-4v | bandeja local-data/correos.log |
| P58 | M10 | Dueño consulta el reporte de ventas del período; despacho no puede | `GET /api/v1/reports/sales?desde=2026-12-08&hasta=2026-12-08` | 200 | 200 | ✅ | req-4x |  |
| P59 | M10 | Encargado de despacho ve la cola en orden de llegada e imprime la orden | `GET /api/v1/dispatch/orders` | 200 | 200 | ✅ | req-4z |  |
| P60 | M4 | Despacho no puede anular pedidos; el admin debe indicar motivo | `PATCH /api/v1/orders/89bb6504-04f4-42fc-ad8f-44218d1f99b7/status` | 403 | 403 | ✅ | req-51 |  |
| P61 | M4 | Dueño actualiza la disponibilidad de un producto; despacho no puede | `PATCH /api/v1/products/6b17a00833c5d295497e079a/stock` | 200 | 200 | ✅ | req-53 |  |
| P62 | M10 | Producto en oferta: el catálogo lo marca y el pedido cobra el precio de oferta | `POST /api/v1/orders` | 201 | 201 | ✅ | req-56 |  |
| P63 | M1 | Administrador registra un cliente en el restaurante; el cliente valida su correo | `POST /api/v1/admin/clients` | 201 | 201 | ✅ | req-57 |  |
| P64 | M4/M7 | Mantenedor de clientes: el admin lista sin datos de verificación; un cliente no | `GET /api/v1/admin/clients?q=cliente.c.407836%40correo-prueba.cl` | 200 | 200 | ✅ | req-59 |  |
| P65 | M7 | Cliente bloqueado por el administrador no puede iniciar sesión | `POST /api/v1/auth/login` | 403 | 403 | ✅ | req-5c |  |
| P40 | M8 | GraphQL resumenPedido combina orders + inventory + clients | `POST /api/v1/graphql` | 200 | 200 | ✅ | req-5d |  |
| P41 | M8 | GraphQL: cliente B pide el resumen del pedido de A | `POST /api/v1/graphql` | 200 | 200 | ✅ | req-5e | data null, NO_ENCONTRADO |
| P42 | M8 | GraphQL: campo run negado al cliente y permitido al admin | `POST /api/v1/graphql` | 200 | 200 | ✅ | req-5f |  |
| P43 | M8 | GraphQL: consulta que excede el costo máximo | `POST /api/v1/graphql` | 400 | 400 | ✅ | req-5h |  |
| P44 | M8 | GraphQL: introspección deshabilitada | `POST /api/v1/graphql` | 400 | 400 | ✅ | req-5i |  |
| P45 | M8 | GraphQL: paginación por sobre el máximo | `POST /api/v1/graphql` | 200 | 200 | ✅ | req-5j |  |
| P46 | M5/M7 | Rutas internas no se publican en el gateway | `GET /api/v1/internal/tokens/abc` | 404 | 404 | ✅ | req-5k |  |
| P47 | M7 | Acceso directo a orders sin token de servicio | `GET http://127.0.0.1:3004/orders` | 401 | 401 | ✅ | req-2 | responde 401 sin datos |
| P48 | M5 | Cuerpo mayor a 100 KB | `POST /api/v1/orders` | 413 | 413 | ✅ | req-5m |  |
| P49 | M5 | JSON mal formado: error controlado sin detalles internos | `POST /api/v1/auth/login` | 400 | 400 | ✅ | req-5n |  |
| P50 | M7 | Token reutilizado después de cerrar sesión | `GET /api/v1/clients/me` | 401 | 401 | ✅ | req-5p |  |
| P51 | M5 | Fuerza bruta en el login: límite de solicitudes | `POST /api/v1/auth/login` | 429 | 429 | ✅ | req-5q |  |
