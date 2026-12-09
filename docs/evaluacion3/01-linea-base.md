# Etapa 1 — Línea base de la integración

Punto de partida de la Evaluación 3: qué existía al terminar la Evaluación 2, qué faltaba según la
retroalimentación y en qué entorno se valida.

## 1. Estado de partida

| Ítem | Valor |
|---|---|
| Commit base | `1cf39e4` (merge del Avance 10, rama `main`) |
| Backend | 7 servicios Node.js (Fastify 5) + MongoDB 7, una base por servicio |
| Pruebas existentes | 101 unitarias (`npm run pruebas`) y 65 de integración/ataque (`npm run seguridad`), todas aprobadas |
| Frontend | Páginas estáticas de la Evaluación 1 (`frontend/index-evaluacion1.html`), **sin conexión a la API** |
| Nota Evaluación 2 | 6,3 (87,5/100) |

### Brechas señaladas en la retroalimentación de la Evaluación 2

| Brecha | Cómo se aborda en la Evaluación 3 |
|---|---|
| C6/C8: frontend no conectado al backend | Todas las pantallas consumen el API Gateway (Etapa 2 de este documento) |
| C8: ninguna pantalla consume GraphQL | "Mis pedidos" usa `POST /api/v1/graphql` (`misPedidos`, `resumenPedido`) — Parte 2 |
| C8: eliminación de cuenta pendiente | Se implementa en la Parte 2 (anonimización conservando pedidos y boletas) |
| C4/C5: Docker no validado, sin TLS | Se agregan frontend y pasarela a `docker-compose.yml` y `npm run docker` (prepara `.env` y secretos, construye y levanta). Las suites se ejecutan con `npm run local` (mismo código, mismos secretos, MongoDB 7). TLS sigue fuera de alcance local (amenaza a la validez) |

## 2. Ficha del entorno de validación

| Componente | Versión / valor |
|---|---|
| Sistema | Linux 6.x (x86_64). Los scripts son multiplataforma (Windows con PowerShell, macOS, Linux) |
| Node.js | 22.23.5 (mínimo exigido: 20) |
| Navegador | Google Chrome 158 (escritorio 1366×768 y móvil 390×844) |
| Base de datos | MongoDB 7.0 con autenticación, datos persistentes en `local-data/mongo` |
| Arranque | `npm run local` (sin Docker) |
| Puertos | Frontend `http://localhost:5500`, API Gateway `http://localhost:8080`, pasarela de prueba `http://localhost:8090`; servicios internos solo en `127.0.0.1:3001–3006` |
| Secretos | Generados en `./secrets` (ignorado por git). Ningún secreto aparece en el repositorio ni en las evidencias |
| Datos semilla | 6 productos (`SEED_ON_START`), administrador `admin@fukusuke.cl` |
| Zona de despacho | `ZONA_DESPACHO=maipu` (local en Maipú, radio 3 km) |

## 3. Clasificación de dependencias

| Dependencia | Tipo en la validación | Justificación | Qué se conserva del real |
|---|---|---|---|
| API Gateway, auth, clients, inventory, orders, payments, graphql-gateway | **Reales** | Código de producción | Todo |
| MongoDB | **Real** (motor oficial 7.0) | Mismo motor que en Docker | Autenticación, usuario por base, persistencia en disco |
| Proveedor de pagos (Webpay/Servipag) | **Doble de prueba**: `scripts/pasarela-sandbox.js` | No hay credenciales de comercio ni acceso desde el entorno local | Redirección del navegador, aviso servidor→servidor firmado con HMAC-SHA256 y secreto compartido, ventana de tiempo, idempotencia por evento, retorno al comercio |
| Correo (código de verificación y boleta) | **Doble de prueba**: adaptador `MAIL_ADAPTER=dev` | No hay servidor SMTP | Se genera el mismo contenido; queda en `local-data/correos.log` |
| Navegador | **Real** (Chrome) | — | Ejecución de JavaScript, CORS, CSP, almacenamiento de sesión |

La página de la pasarela muestra siempre la franja "ENTORNO DE PRUEBA · no se cobra dinero real" y no pide
datos de tarjeta.

## 4. Cuentas y datos de prueba

| Perfil | Cuenta | Origen |
|---|---|---|
| Administrador | `admin@fukusuke.cl` | Creado al arrancar; clave en `secrets/admin_password.txt` (no se publica) |
| Dueño, cajero, despacho | `dueno@fukusuke.cl`, `cajero@fukusuke.cl`, `despacho@fukusuke.cl` | Los crea el administrador desde el panel (Parte 2) o la suite E2E |
| Clientes | `e2e-<ejecución>-<n>@correo.cl` | Se registran en cada ejecución con RUN válido generado (módulo 11) |

Direcciones de prueba: **Av. Pajaritos 2100, Maipú** (dentro de zona) y **Av. Providencia 1234, Providencia**
(fuera de zona, debe dar 422).

## 5. Trazabilidad de solicitudes

Cada llamada del navegador lleva un `x-request-id` con prefijo `web-` generado en `frontend/assets/js/api.js`.
El API Gateway lo conserva, lo devuelve en la respuesta y lo reenvía a cada servicio (y estos a los que llaman).
Con `npm run logs -- <id>` se ve la cadena completa: validación del token en el gateway, consulta de revocación
en auth, verificación del token de servicio en el servicio destino y el registro de persistencia en su base.
Cuando algo falla, la pantalla muestra ese código como "Código de seguimiento".
