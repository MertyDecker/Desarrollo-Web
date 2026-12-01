# Módulo 4 — Stakeholders y permisos HTTP

## 1. Registro de stakeholders

| Stakeholder | Interés | Rol asociado | Uso de la información |
|---|---|---|---|
| Visitante | Ver el menú y precios | `anonimo` | Consulta el catálogo público (S01, S02); puede registrarse e iniciar sesión |
| Cliente registrado | Comprar y seguir sus pedidos | `cliente` | Sus propios datos, direcciones y pedidos |
| Administrador del local | Mantener la carta, usuarios y clientes | `admin` | Administra productos, usuarios internos (S29–S31) y clientes (S25–S28), cambia estados y anula pedidos con motivo |
| Dueño de Fukusuke | Ventas y operación del negocio | `dueno` | Consulta el reporte de ventas por período (S35), las boletas y actualiza la disponibilidad de productos (S32) |
| Cajero (funcionario) | Operar las ventas web | `cajero` | Consulta pedidos y boletas y reenvía boletas (S33, S34). El "cajero virtual" del caso es el sistema, que registra la venta al confirmarse el pago |
| Encargado de despacho | Preparar y despachar en orden de llegada | `despacho` | Ve la cola de órdenes, las imprime (S36, S37) y avanza los estados de preparación y entrega (S20) |
| Chofer / repartidor | Saber qué entregar y dónde | **sin cuenta** | Recibe la orden de despacho impresa por el encargado |
| Proveedor de pagos (Webpay/Servipag) | Informar el resultado del cobro | identidad técnica `proveedor-pagos` (firma HMAC) | Solo puede invocar el aviso de pago, con firma verificable |
| Docente / evaluador | Revisar la solución | **sin permisos operativos** | Usa cuentas de prueba ficticias y el informe |

**Identidades técnicas** (no son personas): `api-gateway` (llama a inventory, clients y auth), `clients`
(llama a auth para crear y activar credenciales). Cada una tiene su propio token de servicio (Módulo 6).

## 2. Matriz de permisos

**Identidad ≠ autorización.** La identidad la prueba el token JWT (lo verifica el gateway). La autorización se
revisa en dos lugares: el gateway decide por **rol y ruta**, y cada servicio decide por **propiedad del recurso**
y vuelve a revisar el rol.

| Rol / identidad | ID | Ruta | Verbo | Decisión | Alcance y condición | Dónde se verifica |
|---|---|---|---|---|---|---|
| Visitante | S01 | `/api/v1/products` | GET | Permitido | Solo campos públicos y productos activos | Gateway (ruta anónima) + inventory (DTO público) |
| Visitante | S02 | `/api/v1/products/{id}` | GET | Permitido | 404 si el producto está dado de baja | inventory |
| Visitante | S03–S05 | `/api/v1/products[/{id}]` | POST, PUT, DELETE | **Denegado (401)** | Requiere sesión de administrador | Gateway |
| Visitante | S08 | `/api/v1/clients` | POST | Permitido | Máx. 5 por minuto por IP; el rol creado es siempre `cliente` | Gateway (límite) + clients + auth |
| Visitante | S09 | `/api/v1/clients/verify-email` | POST | Permitido | Máx. 5 intentos por código; vence en 15 min | clients |
| Visitante | S10 | `/api/v1/auth/login` | POST | Permitido | Máx. 10 por minuto por IP; bloqueo de 15 min tras 5 fallos | Gateway + auth |
| Visitante | S12–S15 | `/api/v1/clients/me...` | GET, PUT, POST | **Denegado (401)** | — | Gateway |
| Cliente | S01, S02 | catálogo | GET | Permitido | Igual que visitante | — |
| Cliente | S03–S05 | `/api/v1/products[/{id}]` | POST, PUT, DELETE | **Denegado (403)** | Consultar el catálogo no otorga administración | Gateway **y** inventory (`x-user-role`) |
| Cliente | S11 | `/api/v1/auth/logout` | POST | Permitido | Revoca solo su propio token | Gateway + auth |
| Cliente | S12 | `/api/v1/clients/me` | GET | Permitido | Solo su perfil: el id sale del token, no de la URL | Gateway (rol) + clients (id verificado) |
| Cliente | S13 | `/api/v1/clients/me` | PUT | Permitido | Solo nombre y teléfono; RUN, correo y estado no se editan | clients |
| Cliente | S14, S15 | `/api/v1/clients/me/addresses` | POST, GET | Permitido | Solo sus direcciones; máximo 5 | clients |
| Cliente | S17, S18 | `/api/v1/orders[/{id}]` | GET | Permitido | Solo pedidos propios; un pedido ajeno responde 404 sin datos | orders |
| Cliente | S19 | `/api/v1/orders/{id}/cancel` | POST | Permitido | Solo propio y mientras está `pendiente_pago`; no borra el registro y devuelve el stock | orders |
| Cliente | S20 | `/api/v1/orders/{id}/status` | PATCH | **Denegado (403)** | — | Gateway + orders |
| Administrador | S03 | `/api/v1/products` | POST | Permitido | Datos validados; campos extra → 400 | Gateway + inventory |
| Administrador | S04 | `/api/v1/products/{id}` | PUT | Permitido | Reemplaza la representación completa | Gateway + inventory |
| Administrador | S05 | `/api/v1/products/{id}` | DELETE | Permitido | Baja lógica: conserva el historial | Gateway + inventory |
| Administrador | S12–S15 | `/api/v1/clients/me...` | todos | **Denegado (403)** | El administrador no tiene perfil de cliente | Gateway |
| Administrador | S20 | `/api/v1/orders/{id}/status` | PATCH | Permitido | Solo transiciones válidas; anular exige motivo | orders |
| Administrador | S25–S31 | `/api/v1/admin/clients...`, `/api/v1/users...` | GET, POST, PATCH | Permitido | Solo crea perfiles internos (no "cliente"); no puede cambiar su propio rol o estado | Gateway + clients / auth |
| Dueño | S35 | `/api/v1/reports/sales` | GET | Permitido | Período máximo de un año | Gateway + orders |
| Dueño | S32 | `/api/v1/products/{id}/stock` | PATCH | Permitido | Solo el stock; no crea ni da de baja productos | Gateway + inventory |
| Dueño | S29–S31 | `/api/v1/users...` | todos | **Denegado (403)** | Administrar usuarios es solo del administrador | Gateway |
| Cajero | S33, S34 | `/api/v1/orders/{id}/boleta[/resend]` | GET, POST | Permitido | Consulta y reenvío de boletas | Gateway + orders |
| Cajero | S32, S35 | stock, reportes | PATCH, GET | **Denegado (403)** | — | Gateway |
| Encargado de despacho | S36, S37 | `/api/v1/dispatch/orders[/{id}/print]` | GET | Permitido | Solo pedidos pagados y no entregados | Gateway + orders |
| Encargado de despacho | S20 | `/api/v1/orders/{id}/status` | PATCH | Permitido parcialmente | Preparar, despachar, entregar; **no** anular (403) | orders |
| Cliente | S19 | `/api/v1/orders/{id}/cancel` | POST | Permitido | Con motivo; solo propio y antes de entrar a preparación | orders |
| Cliente | S25–S37 (salvo S33 propia) | mantenedores, reportes, despacho | todos | **Denegado (403)** | — | Gateway |
| Cliente | S16 | `/api/v1/orders` | POST | Permitido | Exige `Idempotency-Key`; dirección propia; precios y totales los calcula orders | Gateway + orders |
| Cliente | S21, S22 | `/api/v1/orders/{id}/payments`, `/api/v1/payments/{id}` | POST, GET | Permitido | Solo sobre pedidos y pagos propios (ajeno → 404); el monto lo fija el servidor | payments |
| Cliente | S24 | `/api/v1/graphql` | POST | Permitido | Solo sus pedidos; campo `run` denegado | graphql-gateway |
| Administrador | S17, S18, S22, S24 | pedidos, pagos, GraphQL | GET, POST | Permitido | Ve todos los pedidos; en GraphQL puede leer `run` | orders, payments, graphql-gateway |
| Administrador | S16, S19, S21 | crear, cancelar o pagar pedidos | POST | **Denegado (403)** | El administrador no compra a nombre de clientes | Gateway + orders/payments |
| Proveedor de pagos | S23 | `/api/v1/payments/webhook` | POST | Permitido solo con firma | HMAC-SHA256 válido, marca de tiempo ≤ 5 min, evento no repetido | payments |
| api-gateway | todas | rutas internas | según tabla | Permitido | Solo con su token por destino | Cada servicio (`x-service-token`) |
| orders | — | `inventory /internal/products`, `/products/{id}/reservations`; `clients /internal/clients/{id}/addresses/{dir}` | GET, POST, DELETE | Permitido | Solo esas rutas; no puede administrar productos | inventory, clients |
| payments | — | `orders /internal/orders/{id}`, `/internal/orders/{id}/paid` | GET, POST | Permitido | Solo leer el pedido y marcarlo pagado | orders |
| graphql-gateway | — | `orders /internal/orders...`, `inventory /internal/products`, `clients /internal/clients/{id}` | GET | Permitido | Solo lectura | orders, inventory, clients |
| clients | — | `auth /internal/credentials...` | POST, DELETE | Permitido | Solo crear, activar o compensar credenciales | auth |
| Cualquiera | — | rutas internas (`/internal/...`, `/products` directo) | todos | **Denegado** | No están publicadas: el gateway responde 404 y los servicios no tienen puertos expuestos | Red privada + gateway |

## 3. Cómo se comprueba que un usuario no ve datos de otro

- El navegador **no** elige de quién son los datos: las rutas de perfil son `/me`, y el gateway pone `x-user-id`
  a partir del token verificado. Si el navegador envía su propio `x-user-id`, el gateway lo descarta (prueba
  automatizada "Cabeceras falsificadas por el navegador se descartan").
- Los servicios solo aceptan llamadas con el token de servicio del gateway, así nadie puede llamarlos
  directamente fingiendo un `x-user-id`.
- Ocultar un botón en el frontend no cuenta como control: los permisos se aplican en el backend.
