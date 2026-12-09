---
title: "Evaluación 3: Integración frontend–backend y validación de punta a punta"
subtitle: "Fukusuke Sushi Delivery (Caso 19)"
author: "Andrei Nikolai Kubazki Fuentes · N° 19 · RUN 21.631.470-0"
date: "Desarrollo Web y Móvil (PTEC103) · Sección 4 · NRC 8481 · Prof. Ernesto Vivanco · 8 de diciembre de 2026"
lang: es
documentclass: article
geometry: margin=2.2cm
fontsize: 10pt
mainfont: "DejaVu Sans"
monofont: "DejaVu Sans Mono"
toc: true
toc-depth: 2
colorlinks: true
header-includes:
  - \usepackage{float}
  - \floatplacement{figure}{H}
  - \renewcommand{\arraystretch}{1.15}
---

# 1. Objetivo y alcance

La Evaluación 2 entregó un backend de siete servicios con API Gateway, JWT ES256, tokens por tramo entre servicios
y una base de datos por servicio (nota 6,3). La retroalimentación señaló que el frontend no estaba conectado, que
ninguna pantalla consumía GraphQL, que la eliminación de cuenta estaba pendiente y que Docker y TLS no se habían
validado. Esta evaluación conecta todas las pantallas al API Gateway y **valida la integración con evidencia
trazable**: Requisito → Criterio de aceptación → Prueba → Ejecución → Evidencia → Conclusión.

Repositorio: <https://github.com/MertyDecker/Desarrollo-Web> (ramas `avance-11-integracion-frontend` y
`avance-12-validacion-e2e`). Para ejecutarlo: `npm run local` y abrir <http://localhost:5500>.

# 2. Integración realizada

| Pantalla | Archivo | Rutas del API Gateway |
|:--|:--|:----------|
| Menú | `index.html` | `GET /api/v1/products` (categoría, ofertas) |
| Crear cuenta y validar correo | `registro.html` | `POST /api/v1/clients`, `POST /api/v1/clients/verify-email` |
| Iniciar / cerrar sesión | `login.html` | `POST /api/v1/auth/login`, `POST /api/v1/auth/logout` |
| Mi cuenta | `cuenta.html` | `GET/PUT /api/v1/clients/me`, direcciones, `DELETE /api/v1/clients/me` |
| Carrito y pago | `carrito.html` | `POST /api/v1/orders` (Idempotency-Key), `POST …/payments`, `GET /api/v1/orders/{id}`, `POST …/cancel` |
| Mis pedidos | `pedidos.html` | **`POST /api/v1/graphql`** (`misPedidos`), boleta |
| Panel por perfil | `panel.html` | pedidos y estados, productos/ofertas/stock, usuarios, clientes, reporte, despacho |

Decisiones de integración:

- **Un solo punto de entrada.** El navegador solo habla con el API Gateway (puerto 8080). La política CSP del
  servidor del frontend lo impone: `connect-src` solo permite el gateway.
- **Trazabilidad.** Cada llamada lleva un `x-request-id` (`web-…`) que el gateway propaga a todos los servicios.
  Cuando algo falla, la pantalla lo muestra como "Código de seguimiento" y `npm run logs -- <id>` entrega la
  cadena completa: validación del token, consulta de revocación en auth, verificación del token de servicio,
  ruteo y persistencia.
- **El servidor decide.** Precios, totales, disponibilidad y estado de pago los calcula el backend. El pago se
  confirma solo con el aviso firmado (HMAC-SHA256) que envía la pasarela de prueba servidor a servidor.
- **Errores comprensibles.** 401 devuelve al inicio de sesión conservando el destino; 403, 409, 422, 429, 5xx y
  tiempos de espera tienen mensajes propios y nunca muestran detalles internos.
- **GraphQL en una pantalla real.** "Mis pedidos" obtiene pedidos (orders), productos (inventory) y contacto
  (clients) con una sola consulta; si un subsistema falla, muestra lo disponible y marca lo incompleto.
- **Eliminación de cuenta.** auth borra la credencial y revoca el token; clients anonimiza los datos personales;
  orders conserva pedidos y boletas (documentos tributarios).

# 3. Etapa 1: línea base, flujos y riesgo

**Línea base:** commit `1cf39e4`; 101 pruebas unitarias y 65 de integración aprobadas; Node 22, Chrome 158,
MongoDB 7.0 con autenticación. **Dependencias reales:** los 7 servicios, MongoDB y el navegador. **Dobles de
prueba:** proveedor de pagos (`scripts/pasarela-sandbox.js`, conserva redirección, firma, ventana de tiempo e
idempotencia) y correo (adaptador que escribe en `local-data/correos.log`).

Se inventariaron 18 flujos (F01–F18) con riesgo = probabilidad × impacto. Los de riesgo alto (confirmar pedido,
pagar, registro, sesión, mis pedidos, administración) definieron tres **recorridos críticos**:

| Recorrido | Tipo | Flujos | Subsistemas |
|:--|:--|:--|:--|
| RC1 Ver el menú (también con inventario caído) | Lectura | F01, F02 | inventory |
| RC2 Compra completa | Cambio persistente | F03–F05, F07–F09, F18 | clients, auth, inventory, orders, payments |
| RC3 Mis pedidos y panel por perfil | Acceso protegido | F10–F17 | graphql-gateway, orders, inventory, clients, auth |

Detalle: `docs/evaluacion3/01-linea-base.md` y `02-inventario-flujos.md`.

# 4. Etapa 2: protocolo y fichas

Se definieron 24 criterios de aceptación (CA01–CA24) observables en pantalla, red o base de datos, y 19 fichas
(PE01–PE19). Cada ficha se ejecuta en **escritorio (1366×768)** y **móvil (390×844, táctil)**, salvo las dos de
falla controlada (PE02 y PE12), que congelan un proceso y se ejecutan en escritorio. Una ficha se aprueba solo si
coinciden pantalla, red y base. Si falla, se registra una incidencia, se corrige y se repite **la suite completa con
base nueva**. Detalle: `03-plan-pruebas.md`.

La suite `npm run e2e` (Playwright con Chrome real) automatiza el protocolo y guarda por ficha: capturas,
solicitudes sin secretos, líneas de log de cada `x-request-id` y la consulta a MongoDB que confirma el cambio.

# 5. Etapa 3: ejecución

| Ejecución | Base | Vistas | Resultado |
|:--|:--|:--|:--|
| ENSAYO-01 | Nueva | Escritorio | 12/19 — encontró INC-03 |
| RUN01 | Nueva | Escritorio + móvil | 35/36 — encontró INC-04 |
| RUN02 | Nueva, cuentas distintas | Escritorio + móvil | **36/36** |
| RUN03 | Nueva, sobre `main` integrado y con los logs para el video | Escritorio + móvil | **36/36** |

| Ficha | Vista | RUN01 | RUN02 |
|:--|:--|:-:|:-:|
| PE01 Menú desde la API | escritorio | aprobada | aprobada |
| PE02 Menú con inventario caído y recuperación | escritorio | aprobada | aprobada |
| PE03 Validación local del registro | escritorio | aprobada | aprobada |
| PE04 Registro y validación de correo | escritorio | aprobada | aprobada |
| PE05 Inicio de sesión | escritorio | aprobada | aprobada |
| PE08 Confirmar pedido | escritorio | aprobada | aprobada |
| PE09 Pago aprobado | escritorio | aprobada | aprobada |
| PE10 Pago rechazado y anulación con motivo | escritorio | aprobada | aprobada |
| PE07 Dirección fuera de zona | escritorio | aprobada | aprobada |
| PE11 Mis pedidos con GraphQL | escritorio | aprobada | aprobada |
| PE12 Mis pedidos con clients caído (resultado parcial) | escritorio | aprobada | aprobada |
| PE13 Pedido ajeno | escritorio | aprobada | aprobada |
| PE19 Consulta GraphQL que excede el límite | escritorio | aprobada | aprobada |
| PE15 Cliente intenta usar el panel | escritorio | aprobada | aprobada |
| PE06 Página protegida sin sesión y token alterado | escritorio | aprobada | aprobada |
| PE14 Panel del administrador: productos, ofertas y usuarios | escritorio | aprobada | aprobada |
| PE17 Despacho: cola en orden de llegada y estados | escritorio | aprobada | aprobada |
| PE16 Dueño: reporte de ventas; cajero: boleta y reenvío | escritorio | aprobada | aprobada |
| PE18 Eliminar mi cuenta | escritorio | aprobada | aprobada |
| PE01 Menú desde la API | movil | aprobada | aprobada |
| PE03 Validación local del registro | movil | aprobada | aprobada |
| PE04 Registro y validación de correo | movil | aprobada | aprobada |
| PE05 Inicio de sesión | movil | FALLA | aprobada |
| PE08 Confirmar pedido | movil | aprobada | aprobada |
| PE09 Pago aprobado | movil | aprobada | aprobada |
| PE10 Pago rechazado y anulación con motivo | movil | aprobada | aprobada |
| PE07 Dirección fuera de zona | movil | aprobada | aprobada |
| PE11 Mis pedidos con GraphQL | movil | aprobada | aprobada |
| PE13 Pedido ajeno | movil | aprobada | aprobada |
| PE19 Consulta GraphQL que excede el límite | movil | aprobada | aprobada |
| PE15 Cliente intenta usar el panel | movil | aprobada | aprobada |
| PE06 Página protegida sin sesión y token alterado | movil | aprobada | aprobada |
| PE14 Panel del administrador: productos, ofertas y usuarios | movil | aprobada | aprobada |
| PE17 Despacho: cola en orden de llegada y estados | movil | aprobada | aprobada |
| PE16 Dueño: reporte de ventas; cajero: boleta y reenvío | movil | aprobada | aprobada |
| PE18 Eliminar mi cuenta | movil | aprobada | aprobada |

## 5.1 Evidencia de la cadena completa (PE09, pago aprobado)

Extracto de `RUN02/logs/PE09-escritorio.txt`, filtrado por el `x-request-id` de la pantalla y el del aviso de la
pasarela:

```
api-gateway  S21: token ES256 válido, revocación consultada en auth,
             rol "cliente" autorizado
payments     token de servicio de "gateway" verificado
orders       token de servicio de "payments" verificado
payments     cobro 3c6c8f19-… creado en payments_db (pendiente)
api-gateway  S21 enrutado a payments (POST /orders/:id/payments) → 201
payments     aviso del proveedor con firma HMAC válida
orders       pedido 532391ef-… marcado como pagado en orders_db
payments     pago 3c6c8f19-… guardado en payments_db como aprobado
api-gateway  S23 enrutado a payments (POST /webhook) → 200
```

![Menú cargado desde la API (PE01, escritorio)](../../evidencias/eval3/RUN02/capturas/PE01-escritorio-1-menu.png){width=80%}

![Pasarela de prueba y pago confirmado (PE09)](../../evidencias/eval3/RUN02/capturas/PE09-escritorio-2-pago-confirmado.png){width=80%}

![Mis pedidos con GraphQL y resultado parcial con clients caído (PE12)](../../evidencias/eval3/RUN02/capturas/PE12-escritorio-1-parcial.png){width=80%}

![Panel del administrador: producto con oferta (PE14)](../../evidencias/eval3/RUN02/capturas/PE14-escritorio-2-producto-creado.png){width=60%}

![Vista móvil: cola de despacho (PE17) y sesión en el menú (PE05)](../../evidencias/eval3/RUN02/capturas/PE17-movil-1-cola.png){width=30%}

# 6. Incidencias y corrección

| ID | Detectada en | Síntoma | Corrección | Verificación |
|:--|:--|:------|:------|:----|
| INC-01 | Recorrido manual | 404 en consola (sin ícono) | Favicon en todas las páginas | Sin 404 en RUN01/RUN02 |
| INC-02 | Revisión de logs | `x-request-id` no llegaba a auth ni a orders desde payments | Propagación en ambos tramos | Cadena completa en PE09 |
| INC-05 | Diseño de PE11/PE19 | GraphQL no propagaba el id a los subgrafos | Cliente por solicitud y logs de resultado | PE11 y PE19 |
| INC-03 | ENSAYO-01 | `data-pedido-id` vacío en el carrito (7 fallas en cascada) | Atributo con el id real | PE08–PE17 aprobadas |
| INC-06 | Revisión de capturas | Campos del panel ilegibles; visor descentrado | Estilos de tabla y `<dialog>` | Capturas PE14 y PE11 |
| INC-04 | RUN01 (móvil) | La sesión activa no se veía en el teléfono | Correo y perfil en el menú móvil | RUN02 PE05 móvil aprobada |

Además se registró **OBS-01**, un error del propio script de prueba (leía la Idempotency-Key desde un almacenamiento
que la página limpia), corregido en la prueba y no en el sistema.

# 7. Matriz de trazabilidad

| Req. | Criterio | Ficha | RUN01 | RUN02 | Conclusión |
|:--|:----------------|:--|:-:|:-:|:--------|
| R01 | CA01 Menú con precio, disponibilidad y ofertas | PE01 | 2/2 | 2/2 | Cumple |
| R01 | CA02 Menú con inventario caído: aviso y recuperación | PE02 | 1/1 | 1/1 | Cumple |
| R02 | CA03 RUN inválido rechazado sin llamar a la API | PE03 | 2/2 | 2/2 | Cumple |
| R02 | CA04 Registro crea cliente pendiente_validacion | PE04 | 2/2 | 2/2 | Cumple |
| R02 | CA24 Eliminar cuenta: anonimiza y conserva pedidos | PE18 | 2/2 | 2/2 | Cumple |
| R03 | CA05 Código malo rechazado; código real activa | PE04 | 2/2 | 2/2 | Cumple |
| R04 | CA06 Credenciales malas: mensaje genérico | PE05 | 1/2 | 2/2 | Cumple tras INC-04 |
| R04 | CA07 Página protegida sin sesión → login | PE06 | 2/2 | 2/2 | Cumple |
| R04 | CA08 Token alterado → 401 y nuevo login | PE06 | 2/2 | 2/2 | Cumple |
| R05 | CA09 Totales calculados por orders | PE08 | 2/2 | 2/2 | Cumple |
| R05 | CA10 Reintento no duplica el pedido | PE08 | 2/2 | 2/2 | Cumple |
| R05 | CA11 Stock reservado al confirmar | PE08 | 2/2 | 2/2 | Cumple |
| R06 | CA12 Fuera de zona → 422 sin pedido | PE07 | 2/2 | 2/2 | Cumple |
| R07 | CA13 Pagado solo por aviso firmado | PE09 | 2/2 | 2/2 | Cumple |
| R07 | CA14 Pago rechazado deja pendiente | PE10 | 2/2 | 2/2 | Cumple |
| R08 | CA15 Mis pedidos en una consulta GraphQL | PE11, PE19 | 4/4 | 4/4 | Cumple |
| R08 | CA16 Subsistema caído → parcial marcado | PE12 | 1/1 | 1/1 | Cumple |
| R08 | CA17 Pedido ajeno no visible | PE13 | 2/2 | 2/2 | Cumple |
| R09 | CA20 Admin crea producto/oferta visible en menú | PE14 | 2/2 | 2/2 | Cumple |
| R10 | CA18 Anular con motivo libera stock | PE10 | 2/2 | 2/2 | Cumple |
| R11 | CA19 Boleta con folio e IVA | PE11 | 2/2 | 2/2 | Cumple |
| R12 | CA22 Reporte de ventas coherente | PE16 | 2/2 | 2/2 | Cumple |
| R13 | CA21 Cliente sin acceso al panel (403) | PE15 | 2/2 | 2/2 | Cumple |
| R14 | CA23 Cola de despacho y estados | PE17 | 2/2 | 2/2 | Cumple |

Versión completa con enlaces a cada captura, log y consulta: `docs/evaluacion3/06-matriz-trazabilidad.md` y
`matriz-trazabilidad.csv`.

# 8. Indicadores

| Indicador | RUN01 | RUN02 |
|:--|:-:|:-:|
| Cobertura del diseño (requisitos / criterios con ficha) | 14/14 · 24/24 | 14/14 · 24/24 |
| Ejecución del plan (fichas ejecutadas / planificadas) | 36/36 (100 %) | 36/36 (100 %) |
| Aprobación observada | 35/36 (97,2 %) | 36/36 (100 %) |
| Logro demostrado (criterios con evidencia en todas sus vistas) | 23/24 (95,8 %) | 24/24 (100 %) |
| Falla de inventory: aviso / recuperación | 5 677 ms / 66 ms | 5 646 ms / 97 ms |
| Evidencias (capturas · logs · consultas a la base · solicitudes) | 69 · 34 · 24 · 153 | 69 · 34 · 24 · 154 |

Defectos: 6 detectados, 6 corregidos, 0 abiertos. `npm run pruebas` 105/105 y `npm run seguridad` 65/65 con las
rutas nuevas.

# 9. Conclusiones

- **RC1:** el menú muestra datos reales y, con inventario caído, ofrece un aviso con código de seguimiento y se
  recupera sin recargar.
- **RC2:** lo que ve el cliente coincide con lo guardado en las cinco bases; el reintento no duplica pedidos; el
  stock se reserva y se devuelve; el pago solo se confirma con el aviso firmado; la cuenta se puede eliminar sin
  perder los documentos tributarios.
- **RC3:** cada perfil ve solo sus secciones y **el backend** lo impone (403 aunque se llame a la API
  directamente); un cliente no accede a pedidos ajenos; GraphQL se usa en una pantalla real con tres subsistemas,
  permisos, fallo parcial marcado y límite de costo.
- Las dos ejecuciones independientes dieron el mismo resultado salvo INC-04, corregida entre ambas.

# 10. Amenazas a la validez

Proveedor de pagos y correo simulados (se conservó el contrato completo); suites ejecutadas con `npm run local` y no
con contenedores (mismo código e imágenes; `npm run docker` para la demostración); sin TLS en local; un solo navegador (Chrome) y móvil
emulado; fallas simuladas congelando procesos; volumen de datos bajo. Detalle y mitigaciones en
`07-resultados-conclusiones.md`.

# 11. Reproducibilidad

```
npm run docker    # todo en contenedores (Docker Desktop); logs: npm run docker:logs
npm run local     # sin Docker: MongoDB, 7 servicios, frontend y pasarela como procesos
npm run e2e       # validación con Chrome; crea docs/evidencias/eval3/RUNxx
npm run logs -- <x-request-id>
npm run pruebas   # 105 pruebas unitarias
npm run seguridad # 65 pruebas de integración y ataque
```
