# Fukusuke Sushi Delivery — frontend y backend de microservicios

Backend seguro de microservicios (Evaluación 2) y frontend conectado a la API a través del API Gateway
(Evaluación 3). Documentación de la integración y su validación: [`docs/evaluacion3/`](docs/evaluacion3/README.md).

**Entrega de la Evaluación 3:** código (este repositorio), informe
([PDF](docs/evaluacion3/informe/informe-evaluacion3.pdf) y [`docs/evaluacion3/`](docs/evaluacion3/README.md)) y video
(guía: [`08-guia-video.md`](docs/evaluacion3/08-guia-video.md)).

## Arquitectura

```mermaid
flowchart LR
  subgraph navegador[Navegador]
    web[Frontend<br/>localhost:5500]
  end
  pasarela[Pasarela de pago<br/>de prueba :8090]
  subgraph publica[Red pública]
    gw[API Gateway :8080<br/>verifica JWT ES256,<br/>rol y revocación]
  end
  subgraph privada[Red privada: sin puertos publicados]
    auth[auth]
    clients[clients]
    inventory[inventory]
    orders[orders]
    payments[payments]
    gql[graphql-gateway]
    m1[(auth_db)]
    m2[(clients_db)]
    m3[(inventory_db)]
    m4[(orders_db)]
    m5[(payments_db)]
  end
  web -- "HTTP/JSON + Bearer" --> gw
  web -. "redirección al pagar" .-> pasarela
  pasarela -- "aviso firmado HMAC" --> gw
  gw -- "¿sesión revocada?" --> auth
  gw -- "x-service-token" --> clients & inventory & orders & payments & gql
  clients --> auth
  orders --> inventory & clients
  payments --> orders
  gql --> orders & inventory & clients
  auth --- m1
  clients --- m2
  inventory --- m3
  orders --- m4
  payments --- m5
```

Cada flecha entre servicios usa un token propio de ese tramo (secreto montado como archivo); cada servicio solo
tiene las credenciales de su base. El detalle está en `docs/modulo-3-sistemas.md` y `docs/modulo-5-gateway.md`.

## Capturas (validación E2E en Chrome, ejecución RUN02)

| Menú desde la API | Pago confirmado por aviso firmado |
|---|---|
| ![Menú](docs/evidencias/eval3/RUN02/capturas/PE01-escritorio-1-menu.png) | ![Pago confirmado](docs/evidencias/eval3/RUN02/capturas/PE09-escritorio-2-pago-confirmado.png) |
| **Mis pedidos (una consulta GraphQL)** | **Panel del administrador** |
| ![Mis pedidos](docs/evidencias/eval3/RUN02/capturas/PE11-escritorio-1-mis-pedidos.png) | ![Panel](docs/evidencias/eval3/RUN02/capturas/PE14-escritorio-1-panel-admin.png) |

| Móvil: sesión en el menú | Móvil: cola de despacho |
|---|---|
| <img src="docs/evidencias/eval3/RUN02/capturas/PE05-movil-2-sesion-iniciada.png" width="260"> | <img src="docs/evidencias/eval3/RUN02/capturas/PE17-movil-1-cola.png" width="260"> |

## Estructura

```
frontend/                 Sitio web conectado a la API (index-evaluacion1.html: versión estática original)
services/api-gateway/     API Gateway: único punto público (puerto 8080)
services/auth/            Credenciales, sesiones y tokens JWT (ES256)
services/clients/         Registro, validación de correo, perfil y direcciones
services/inventory/       Catálogo, disponibilidad, stock y reservas
services/orders/          Pedidos, totales, estados e idempotencia
services/payments/        Pagos y aviso firmado del proveedor
services/graphql-gateway/ GraphQL Gateway privado (agregaciones de lectura)
infra/                    Inicialización de las bases de datos (Docker)
scripts/                  Arranque local, servidor del frontend, pasarela de pago de prueba, logs y pruebas
docs/                     Informe por módulo, modelo C4, evidencias y mockups
docker-compose.yml        Despliegue reproducible con redes pública y privada
```

## Cómo ejecutarlo

Requisito: **Node.js 20 o superior** (https://nodejs.org, versión LTS). Para la opción con contenedores, además
Docker Desktop.

### Opción A: sin Docker

```bash
npm run local
```

Genera los secretos en `./secrets` (muestra la clave del administrador `admin@fukusuke.cl`), instala las
dependencias, descarga y arranca MongoDB 7 con datos persistentes en `local-data/` y levanta los 7 servicios,
el frontend y la pasarela de pago de prueba.

- **Página web: http://localhost:5500**
- API Gateway: http://localhost:8080
- Pasarela de pago de prueba: http://localhost:8090 (no cobra dinero; firma el aviso de pago como el proveedor)

Detener: `Ctrl+C`.

### Opción B: con Docker (cada servicio en su contenedor)

```bash
npm run docker          # crea .env (contraseñas al azar) y ./secrets si faltan, construye y levanta todo
npm run docker:logs     # logs legibles de todos los contenedores, en vivo (o: -- <código de seguimiento>)
npm run docker:down     # detener
```

A mano: `cp .env.example .env` (cambiar las contraseñas), `node scripts/generar-secretos.js` y
`docker compose up --build`.

Quedan publicados solo el frontend (`127.0.0.1:5500`), el API Gateway (`127.0.0.1:8080`) y la pasarela de
prueba (`127.0.0.1:8090`). Los servicios y las bases están en una red interna.

### Prueba rápida

- http://localhost:8080/health
- http://localhost:8080/api/v1/products?available=true

Los códigos de verificación de correo quedan en `local-data/correos.log` (modo local) o en
`docker compose logs clients` con la marca `[CORREO-SIMULADO]`.

## Pruebas

| Comando | Qué hace |
|---|---|
| `npm run pruebas` | Pruebas automatizadas de los 7 servicios (no necesita el backend en marcha) |
| `npm run seguridad` | 65 pruebas de integración y ataque contra el backend en marcha; deja la evidencia en `docs/evidencias/resultado-pruebas.md` |
| `npm run carga` | Prueba de carga (arrancar antes con `PRUEBA_CARGA=true npm run local`); reporte en `docs/evidencias/prueba-carga.md` |
| `npm run pago -- <pagoId> <monto>` | Simula el aviso firmado del proveedor de pagos |
| `npm run e2e` | Validación de punta a punta con Chrome (escritorio y móvil) contra el sistema en marcha; evidencias en `docs/evidencias/eval3/` |
| `npm run logs -- <código>` | Sigue una petición (el "código de seguimiento" que muestra la página) por todos los servicios |

## Avances

| Avance | Contenido | Rama |
|---|---|---|
| 7 | Diseño base, servicio `inventory`, borrador del Módulo 1 | `avance-7-diseno-base` |
| 8 | Dominio y sistemas (M2, M3), seguridad y API Gateway (M4, M5, M6): `auth`, `clients`, gateway y secretos | `avance-8-seguridad-gateway` |
| 9 | `orders`, `payments`, GraphQL Gateway, arranque sin Docker, pruebas de seguridad y carga, M7–M10 y modelo C4 | `avance-9-pedidos-pagos-local` |
| 10 | Requisitos del Caso 19 pendientes: local en Maipú y despacho solo en 3 km, perfiles dueño/cajero/despacho, mantenedores de usuarios y clientes, anulación con motivo, venta y boleta por correo, reporte de ventas, órdenes de despacho, ofertas y disponibilidad | `avance-10-requisitos-caso19` |
| 11 | Evaluación 3, parte 1: frontend conectado (menú, registro, sesión, cuenta, carrito y pago con pasarela de prueba), logs de trazabilidad, línea base, inventario de flujos y plan de pruebas | `avance-11-integracion-frontend` |
| 12 | Evaluación 3, parte 2: Mis pedidos con GraphQL, panel por perfil, eliminación de cuenta, suite E2E con Chrome, dos ejecuciones independientes con evidencias, bitácora, incidencias, matriz, indicadores e informe | `avance-12-validacion-e2e` |

## Documentación

| Módulo | Archivo |
|---|---|
| 1 Servicios derivados del frontend | `docs/modulo-1-servicios.md` |
| 2 Clases y cardinalidades del dominio | `docs/modulo-2-dominio.md` |
| 3 Sistemas e integraciones | `docs/modulo-3-sistemas.md` |
| 4 Stakeholders y permisos HTTP | `docs/modulo-4-permisos.md` |
| 5 Clases del API Gateway | `docs/modulo-5-gateway.md` |
| 6 Rutas y secretos de integración | `docs/modulo-6-rutas-secretos.md` |
| 7 Datos sensibles y secretos del cliente | `docs/modulo-7-datos.md` |
| 8 Separación privada y GraphQL | `docs/modulo-8-graphql.md` |
| 9 Analítica y gRPC (ADR y carga) | `docs/modulo-9-analitica-grpc.md` |
| 10 Backend completo e integración verificable | `docs/modulo-10-integracion.md` |
| Modelo C4 (Structurizr DSL: C1, C2, C3, dinámicas y despliegue) | `docs/c4/fukusuke.dsl` |
| Evidencias de ejecución | `docs/evidencias/` |
| Evaluación 3: integración y validación | `docs/evaluacion3/` |

## Perfiles

| Perfil | Qué puede hacer |
|---|---|
| Visitante | Ver el catálogo, registrarse e iniciar sesión |
| Cliente | Comprar, pagar, anular con motivo, ver sus pedidos y boletas |
| Administrador | Productos, usuarios internos, clientes, estados y anulaciones |
| Dueño | Reporte de ventas, boletas y disponibilidad de productos |
| Cajero | Consultar pedidos y boletas, reenviar boletas |
| Encargado de despacho | Cola e impresión de órdenes de despacho, avanzar estados |

El administrador inicial se crea al arrancar (`admin@fukusuke.cl`); los demás perfiles los crea él con `POST /api/v1/users`.

## Seguridad (resumen)

- Secretos en `./secrets` y `.env`, ambos ignorados por git. Cada servicio recibe solo los que usa.
- Una base de datos por servicio, con usuario de permisos mínimos y sin puertos públicos.
- El navegador solo habla con el API Gateway. Cada tramo entre servicios usa su propio token.
- Los precios, totales y estados de pago los decide el servidor, nunca el navegador.
