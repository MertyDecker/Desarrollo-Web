# Registro de incidencias

Solo se registran fallas observadas de verdad durante la integración. Cada una indica cómo se detectó, la causa,
la corrección y cómo se comprobó que quedó resuelta (volviendo a ejecutar la ficha completa).

| ID | Detectada en | Severidad | Síntoma | Causa | Corrección | Verificación |
|---|---|---|---|---|---|---|
| INC-01 | Recorrido manual de la Parte 1 (02:45) | Baja | Error 404 en la consola de todas las páginas | Las páginas no declaraban ícono y el navegador pedía `/favicon.ico` | `assets/img/favicon.svg` y `<link rel="icon">` en cada página (commit `9e74123`) | Ningún 404 en la consola en RUN01 ni RUN02; el único mensaje registrado es el bloqueo intencional descrito en OBS-04 |
| INC-02 | Revisión de logs del pago (02:46) | Media | La petición del navegador no se podía seguir hasta auth ni hasta orders cuando el pago se confirmaba | El gateway no enviaba `x-request-id` en la consulta de revocación y payments no lo reenviaba a orders | Propagación del id en ambos tramos (commit `9b86c7e`) | `RUN02/logs/PE09-escritorio.txt`: gateway → auth → payments → orders con el mismo id, incluido "pedido … marcado como pagado en orders_db" |
| INC-05 | Diseño de PE11/PE19 (02:57) | Media | Las llamadas del GraphQL Gateway a los servicios aparecían sin el id de la petición | El cliente de subgrafos se creaba una vez al arrancar, sin contexto de la solicitud | `crearServicios(...).para(requestId)` por solicitud y logs `graphql_resuelta`/`graphql_rechazada` (commit `f7c26a3`) | `RUN02/logs/PE11-*.txt` muestra orders, inventory y clients con el id; `PE19` demuestra que la consulta excesiva no llega a ninguno |
| INC-03 | ENSAYO-01, PE08 (03:01) | Alta para las pruebas, baja para el usuario | El id del pedido no se podía leer desde la pantalla del carrito; 7 fichas fallaron en cascada | `data-pedido-id` se escribía sin valor en `carrito.js` | Atributo con el id real (commit `f644d14`) | RUN01 y RUN02: PE08–PE17 aprobadas en escritorio y móvil |
| INC-06 | Revisión visual del tercer ensayo (03:04) | Media | Campos de precio y stock del panel ilegibles (fondo blanco, texto claro); visor de boleta pegado a la esquina | Los `input` dentro de tablas no tenían estilo y el reseteo de márgenes anulaba el centrado del `<dialog>` | Estilos `.tabla input` y `margin: auto` en el visor (commit `f644d14`) | Capturas `PE14-*-producto-creado.png` y `PE11-*-boleta.png` de RUN01/RUN02 |
| INC-04 | RUN01, PE05 en móvil (03:07) | Media | En el teléfono no se veía con qué cuenta se había iniciado sesión | Bajo 760 px la cabecera ocultaba el bloque del usuario y no había otro lugar que lo mostrara | El correo y el perfil se muestran dentro del menú desplegable (commit `42168c8`) | RUN02 PE05 móvil aprobada: `RUN02/capturas/PE05-movil-2-sesion-iniciada.png` |

## Observaciones que no son defectos del sistema

| ID | Detalle | Tratamiento |
|---|---|---|
| OBS-01 | En el segundo ensayo el script de prueba tomaba la Idempotency-Key desde `sessionStorage`, que la página limpia al confirmar el pedido, y enviaba una clave vacía (400) | Se corrigió la prueba: reutiliza la clave exacta que la página envió en la solicitud original. El sistema se comportó bien (rechazó una clave inválida) |
| OBS-02 | En móvil las tablas del panel se desplazan en horizontal | Decisión de diseño: se mantiene la tabla con desplazamiento para no ocultar columnas. Se ve en `PE17-movil-1-cola.png` |
| OBS-04 | En PE11 y PE17 la consola registra "Blocked script execution in 'about:srcdoc'" | Es el comportamiento buscado: la boleta y la orden de despacho traen un script de impresión y el visor las muestra en un iframe aislado sin permiso de scripts. Se imprime con el botón de la página |
| OBS-03 | El aviso de "inventario no disponible" tarda ~5,6 s en aparecer | Es el plazo del gateway hacia los servicios (`UPSTREAM_TIMEOUT_MS=5000`) más la respuesta. Se deja así: un plazo menor daría falsos errores con carga normal |

## Estado

6 incidencias detectadas, 6 corregidas, 0 abiertas. Ninguna corrección se validó solo con el paso que falló: se
volvió a ejecutar la suite completa con base nueva (RUN01 tras INC-03/INC-06 y RUN02 tras INC-04).
