# Etapa 1 — Inventario de flujos, riesgo y recorridos críticos

## 1. Requisitos y criterios de aceptación

Los requisitos son los mismos del Caso 19 (R01–R14, Módulo 10). Para la validación de punta a punta cada uno
se baja a criterios de aceptación (CA) observables **en la pantalla**, en la **red** o en la **base de datos**.

| Requisito | Criterio de aceptación |
|---|---|
| R01 Ver menú | **CA01** El menú muestra los productos de `inventory` con precio, disponibilidad y oferta. **CA02** Si el catálogo no responde, se muestra un aviso con código de seguimiento y botón "Reintentar", sin pantalla en blanco |
| R02 Registro | **CA03** Un RUN con dígito verificador incorrecto se rechaza en el navegador sin llamar a la API. **CA04** Un registro válido crea el cliente en `clients_db` en estado `pendiente_validacion` |
| R03 Validar correo | **CA05** Un código incorrecto muestra error; el correcto activa la cuenta y lleva al inicio de sesión |
| R04 Sesión | **CA06** Credenciales malas: mensaje genérico (no revela si el correo existe). **CA07** Una página protegida sin sesión redirige a iniciar sesión. **CA08** Un token alterado o revocado devuelve 401 y la pantalla pide iniciar sesión otra vez |
| R05 Pedido | **CA09** El total que se muestra es el que calcula `orders` (subtotal + empaque $1.200, envío 0). **CA10** Repetir "Confirmar" no crea un segundo pedido (Idempotency-Key). **CA11** El stock se reserva al confirmar |
| R06 Zona Maipú | **CA12** Una dirección fuera de la zona muestra "No despachamos a esa dirección" (422) y no se crea pedido |
| R07 Pago | **CA13** El pedido solo pasa a `pagado` por el aviso firmado de la pasarela, nunca por el navegador. **CA14** Un pago rechazado deja el pedido en `pendiente_pago` y permite reintentar |
| R08 Mis pedidos | **CA15** "Mis pedidos" obtiene pedidos, productos y cliente con **una** consulta GraphQL. **CA16** Si un subsistema falla, la pantalla muestra los datos disponibles y marca lo incompleto. **CA17** Un cliente no puede ver pedidos de otro |
| R10 Anular | **CA18** Anular exige motivo, el pedido queda `cancelado` y el stock vuelve |
| R11 Boleta | **CA19** Un pedido pagado tiene boleta con folio e IVA visible desde la pantalla |
| R09/R13 Administración | **CA20** El administrador crea/edita productos y ofertas, y el cambio se ve en el menú. **CA21** Un cliente que intenta usar el panel recibe 403 |
| R12 Reporte | **CA22** El dueño ve el reporte de ventas por período |
| R14 Despacho | **CA23** El encargado de despacho ve la cola en orden de llegada y avanza estados |
| R13 Datos personales | **CA24** El titular puede eliminar su cuenta; sus datos personales se anonimizan y sus pedidos/boletas se conservan |

## 2. Inventario de flujos con riesgo

Riesgo = probabilidad de falla (1–3) × impacto si falla (1–3). Alto ≥ 6, medio 3–4, bajo ≤ 2.

| Flujo | Pantalla | Servicios (rutas) | Tipo | Prob. | Impacto | Riesgo |
|---|---|---|---|---|---|---|
| F01 Ver menú | Menú (`index.html`) | inventory (S01) | Lectura pública | 2 | 3 | **6 alto** |
| F02 Filtrar por categoría/ofertas | Menú | inventory (S01) | Lectura | 1 | 1 | 1 bajo |
| F03 Registro | `registro.html` | clients + auth (S08) | Cambio persistente | 2 | 3 | **6 alto** |
| F04 Validar correo | `registro.html` | clients + auth (S09) | Cambio persistente | 2 | 2 | 4 medio |
| F05 Iniciar / cerrar sesión | `login.html`, menú | auth + gateway (S10, S11) | Acceso protegido | 2 | 3 | **6 alto** |
| F06 Perfil y direcciones | `cuenta.html` | clients (S12–S15) | Cambio persistente | 1 | 2 | 2 bajo |
| F07 Confirmar pedido | `carrito.html` | orders + inventory + clients (S16) | Cambio persistente | 3 | 3 | **9 alto** |
| F08 Pagar | `carrito.html` + pasarela | payments + orders (S21–S23) | Cambio persistente | 3 | 3 | **9 alto** |
| F09 Anular con motivo | `carrito.html`, `pedidos.html` | orders + inventory (S19) | Cambio persistente | 2 | 2 | 4 medio |
| F10 Mis pedidos | `pedidos.html` | graphql-gateway → orders, inventory, clients (S24) | Lectura protegida agregada | 3 | 2 | **6 alto** |
| F11 Boleta | `pedidos.html` | orders (S33) | Lectura protegida | 1 | 2 | 2 bajo |
| F12 Productos y ofertas | `panel.html` (admin) | inventory (S03–S05, S32) | Cambio persistente protegido | 2 | 3 | **6 alto** |
| F13 Estados de pedidos | `panel.html` (admin) | orders (S20) | Cambio persistente protegido | 2 | 3 | **6 alto** |
| F14 Reporte de ventas | `panel.html` (dueño) | orders (S35) | Lectura protegida | 1 | 2 | 2 bajo |
| F15 Boletas y reenvío | `panel.html` (cajero) | orders + clients (S33, S34) | Lectura/acción protegida | 1 | 2 | 2 bajo |
| F16 Cola de despacho | `panel.html` (despacho) | orders (S36, S37) | Cambio persistente protegido | 2 | 2 | 4 medio |
| F17 Usuarios internos y clientes | `panel.html` (admin) | auth + clients (S25–S31) | Cambio persistente protegido | 2 | 3 | **6 alto** |
| F18 Eliminar mi cuenta | `cuenta.html` | clients + auth | Cambio persistente | 1 | 3 | 3 medio |

## 3. Recorridos críticos

Se eligen los recorridos que cubren los flujos de riesgo alto y los tres tipos que pide la pauta.

| Recorrido | Tipo | Flujos | Subsistemas | Por qué es crítico |
|---|---|---|---|---|
| **RC1 Ver el menú, también con inventario caído** | Lectura | F01, F02 | inventory | Es la primera pantalla; si falla, no hay ventas. Se prueba la falla y la recuperación |
| **RC2 Compra completa** | Cambio persistente | F03, F04, F05, F07, F08, F09 | clients, auth, inventory, orders, payments | Toca dinero, stock y datos personales; se verifica en las bases que lo que muestra la pantalla quedó guardado |
| **RC3 Mis pedidos y panel por rol** | Acceso protegido | F10, F11, F12, F13, F14, F16, F17 | graphql-gateway, orders, inventory, clients, auth | Cada perfil ve solo lo suyo; se prueba el acceso permitido y el denegado con la misma pantalla |

Los tres recorridos se ejecutan en **escritorio (1366×768)** y **móvil (390×844)**, en **dos ejecuciones
independientes** (RUN01 y RUN02) con base de datos y cuentas distintas.

## 4. Riesgos técnicos identificados antes de probar

| Riesgo | Mitigación en el diseño | Cómo se verifica |
|---|---|---|
| CORS bloquea al navegador | `CORS_ORIGIN` con los dos orígenes del frontend | Las llamadas reales desde Chrome responden y exponen `x-request-id` |
| Doble clic en "Confirmar" crea dos pedidos | `Idempotency-Key` por carrito + dirección | CA10 |
| El navegador intenta marcar el pago | El precio y el estado los decide el servidor; el aviso va firmado desde la pasarela | CA13 y pruebas P28–P36 |
| Token vencido a mitad de la compra | 401 → la pantalla limpia la sesión y vuelve al login con `volver=` | CA08 |
| Servicio caído | Gateway responde 502/503 sin detalles internos; GraphQL devuelve resultado parcial | CA02, CA16 |
| Fuga de datos en la pantalla | Mensajes de error genéricos, sin trazas; cada perfil ve solo sus rutas | CA06, CA17, CA21 |
