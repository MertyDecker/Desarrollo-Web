# Bitácora de integración

Registro en orden cronológico de lo que se hizo, lo que se observó y lo que se decidió. Hora de Chile (UTC−3),
8 de diciembre de 2026. Las ejecuciones de la suite tienen además sus horas exactas en UTC dentro de cada
`resultados.json`.

| Hora | Actividad | Observación | Decisión / resultado |
|---|---|---|---|
| 02:43 | Arranque limpio con `npm run local` (línea base) | Los 9 procesos responden (`/health`); el catálogo entrega 6 productos | Línea base registrada en [01-linea-base.md](01-linea-base.md) |
| 02:45 | Primer recorrido completo en Chrome: menú → registro → código → login → carrito → confirmar → pasarela → aprobar | El flujo termina en "¡Pago confirmado! Boleta N° 1". La consola muestra un 404 | **INC-01**: falta el ícono de la página (favicon). Se agrega `assets/img/favicon.svg` |
| 02:46 | Revisión de los logs del pago con `npm run logs -- <id>` | La consulta de revocación en auth y el aviso payments→orders no tienen el mismo `x-request-id` que la petición del navegador | **INC-02**: la cadena de trazabilidad se corta. Se propaga el id a auth y de payments a orders |
| 02:47 | Reinicio y casos negativos en Chrome | Sin sesión → login; RUN inválido → mensaje local; código malo, clave mala, Providencia (422), pago rechazado, anulación y token alterado: todos con el mensaje esperado y código de seguimiento | Sin incidencias |
| 02:49 | `npm run pruebas` y `npm run seguridad` | 101/101 y 65/65 | Se publica la Parte 1 (PR #12) |
| 02:55 | Backend de la Parte 2: S38 (productos con stock), S39 (eliminar cuenta) | Pruebas nuevas en auth, clients e inventory | 105/105 |
| 02:57 | Diseño de PE11/PE19 (GraphQL) | El GraphQL Gateway no reenviaba el `x-request-id` a orders, inventory y clients: no se podía demostrar que una consulta excesiva no llega a los servicios | **INC-05**: se propaga el id y se registra si la respuesta fue completa, parcial o rechazada |
| 03:01 | **ENSAYO-01** (primera ejecución de la suite, solo escritorio) | 12/19. PE08 no encontró el id del pedido en la pantalla y arrastró a PE09–PE11, PE13, PE16, PE17 | **INC-03**: en el carrito el atributo `data-pedido-id` quedaba vacío. Corregido. Evidencias en `docs/evidencias/eval3/ENSAYO-01/` |
| 03:02 | Segundo ensayo (escritorio) | 18/19. PE08 falló porque **el script** leía la Idempotency-Key desde el almacenamiento de la página, que se borra al confirmar | Defecto de la prueba, no del sistema (OBS-01). La suite ahora reutiliza la clave exacta que envió la página. Sin evidencias conservadas |
| 03:04 | Tercer ensayo (escritorio) y revisión visual de las capturas | 19/19. En el panel los campos de precio/stock se veían blancos con texto claro (ilegibles) y la boleta se abría pegada a la esquina | **INC-06**: estilos de campos en tablas y centrado del visor. Corregido |
| 03:06 | **RUN01** (base nueva, escritorio + móvil) | 35/36. Falla PE05 en móvil: la cabecera no muestra con qué cuenta se inició sesión | **INC-04**: bajo 760 px se ocultaba el correo y el perfil. Se muestran en el menú desplegable |
| 03:09 | **RUN02** (base nueva, cuentas nuevas, escritorio + móvil) | 36/36. PE05 móvil aprobada tras la corrección | Ejecución de confirmación |
| 03:13 | `npm run seguridad` contra el sistema con las rutas nuevas | 65/65 | Las rutas S38 y S39 no abren accesos nuevos |
| 23:26 | Verificación sobre `main` con los PR #12 y #13 integrados (base nueva) | `npm run pruebas` 105/105, `npm run e2e` 36/36, `npm run seguridad` 65/65 | Sin regresiones tras el merge |
| 23:45 | Revisión de lo pedido para el video (evidencia por contenedor: frontend, gateway, auth, backend, persistencia) | Las lecturas a la base (por ejemplo, el menú) no dejaban línea de persistencia, y auth registraba la consulta del gateway pero no su resultado | Se agregan logs "consulta a <base>: …" en inventory, orders y clients, y "validación de sesión: token vigente / revocado" en auth. `npm run docker` y `npm run docker:logs` para grabar con contenedores |
| 23:48 | **RUN03** (base nueva, escritorio + móvil), regresión tras los logs nuevos | 36/36 | Los logs nuevos aparecen en las evidencias (`RUN03/logs/PE11-escritorio.txt`) |

## Ejecuciones de la suite

| Ejecución | Base de datos | Vistas | Resultado | Evidencias |
|---|---|---|---|---|
| ENSAYO-01 | Nueva | Escritorio | 12/19 (7 fallas en cascada por INC-03) | [resultados](../evidencias/eval3/ENSAYO-01/resultados.md) |
| RUN01 | Nueva (`local-data/` borrada) | Escritorio + móvil | 35/36 | [resultados](../evidencias/eval3/RUN01/resultados.md) |
| RUN02 | Nueva (`local-data/` borrada), cuentas distintas | Escritorio + móvil | 36/36 | [resultados](../evidencias/eval3/RUN02/resultados.md) |
| RUN03 | Nueva, sobre `main` integrado y con los logs para el video | Escritorio + móvil | 36/36 | [resultados](../evidencias/eval3/RUN03/resultados.md) |

RUN01 y RUN02 son independientes: cada una partió con la base vacía, creó sus propios clientes, usuarios internos
y productos, y no reutilizó datos de la otra.
