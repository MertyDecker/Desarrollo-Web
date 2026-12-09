# Resultados, indicadores y conclusiones

## 1. Indicadores

| Indicador | Fórmula | RUN01 | RUN02 |
|---|---|---|---|
| **Cobertura del diseño** | requisitos con criterio y ficha / requisitos del caso | 14/14 (100 %) | 14/14 (100 %) |
| | criterios de aceptación con ficha / criterios | 24/24 (100 %) | 24/24 (100 %) |
| | recorridos críticos cubiertos / definidos | 3/3 (lectura, cambio persistente, acceso protegido) | 3/3 |
| **Ejecución del plan** | ejecuciones de ficha realizadas / planificadas (19 en escritorio + 17 en móvil) | 36/36 (100 %) | 36/36 (100 %) |
| **Aprobación observada** | ejecuciones aprobadas / ejecutadas | 35/36 (97,2 %) | 36/36 (100 %) |
| **Logro demostrado** | criterios aprobados en todas sus vistas, con captura + log (+ base de datos si hay persistencia) / criterios | 23/24 (95,8 %); CA06 falló en móvil | 24/24 (100 %) |
| Defectos | detectados / corregidos / abiertos | 6 / 6 / 0 (incluye los del ensayo y la Parte 1) | — |
| Evidencia por ejecución | capturas · archivos de log · consultas a la base · solicitudes registradas | 69 · 34 · 24 · 153 | 69 · 34 · 24 · 154 |
| Duración de la suite | inicio → fin | 2 min 31 s | 2 min 33 s |

Detalle de cada valor: [matriz de trazabilidad](06-matriz-trazabilidad.md),
[RUN01](../evidencias/eval3/RUN01/resultados.md), [RUN02](../evidencias/eval3/RUN02/resultados.md) e
[incidencias](05-incidencias.md).

## 2. Fallas de dependencias y recuperación

| Falla inyectada | Ficha | Qué vio el usuario | Recuperación | RUN01 | RUN02 |
|---|---|---|---|---|---|
| `inventory` congelado (SIGSTOP) | PE02 | "No pudimos cargar la carta. El servicio tardó demasiado en responder" + código de seguimiento + "Reintentar" | Al reanudar y pulsar "Reintentar", el menú carga sin recargar la página | aviso a los 5 677 ms; menú 66 ms después | 5 646 ms; 97 ms |
| `clients` congelado | PE12 | "Información incompleta": los pedidos y sus estados se ven; el contacto aparece como "no disponible" | "Reintentar" con clients activo devuelve la vista completa | 200 con `extensions.parcial = true` y 2 errores `DEPENDENCIA_NO_DISPONIBLE` | igual |
| Proveedor de pago rechaza | PE10 | "El pago fue rechazado. Puedes intentarlo nuevamente" | El pedido sigue `pendiente_pago`; se puede pagar de nuevo o anular | aprobada | aprobada |

En ningún caso la pantalla quedó en blanco, mostró detalles internos (trazas, nombres de servicios) o presentó
datos incompletos como completos.

## 3. Matriz de conclusiones

| Recorrido | Pregunta | Evidencia | Conclusión |
|---|---|---|---|
| RC1 Ver el menú | ¿La primera pantalla muestra datos reales y sobrevive a la caída de inventory? | PE01, PE02 (capturas, log S01, conteo en `inventory_db`) | **Sí.** Los 6 productos vienen de la API; con inventory caído hay aviso accionable y recuperación sin recargar |
| RC2 Compra completa | ¿Lo que el cliente ve coincide con lo que queda guardado y el navegador no puede alterar precio ni pago? | PE03–PE10, PE18 (pantalla + `orders_db`, `payments_db`, `inventory_db`, `clients_db`, `auth_db`) | **Sí.** Totales iguales a los de la base, reintento sin duplicar, stock reservado y devuelto, pago solo por aviso firmado (log de payments "firma HMAC válida"), anulación con motivo y eliminación de cuenta con anonimización |
| RC3 Acceso protegido | ¿Cada perfil ve solo lo suyo, y el bloqueo lo decide el backend y no solo la pantalla? | PE06, PE11–PE17, PE19 (respuestas 401/403/404, log del gateway "rol … sin permiso", GraphQL `NO_ENCONTRADO`) | **Sí.** El cliente es redirigido fuera del panel **y** la API le responde 403; un cliente no ve pedidos ajenos; cada perfil del restaurante ve solo sus pestañas y el cajero recibe 403 en usuarios |
| GraphQL en pantalla real | ¿"Mis pedidos" usa GraphQL de verdad, con más de un subsistema, permisos, fallo parcial y límite? | PE11, PE12, PE13, PE19 | **Sí.** Una sola solicitud trae datos de orders, inventory y clients; la falla de clients se marca; el pedido ajeno no se entrega; la consulta excesiva se rechaza sin llegar a los servicios |
| Reproducibilidad | ¿Otra persona obtiene lo mismo? | RUN01 y RUN02 con base vacía y cuentas distintas; `npm run local` + `npm run e2e` | **Sí**, con la única diferencia de INC-04, corregida entre ambas |

## 4. Amenazas a la validez

| Amenaza | Efecto posible | Mitigación / estado |
|---|---|---|
| Proveedor de pagos y correo son dobles de prueba | Un proveedor real puede responder con otros tiempos o formatos | Se conservó el contrato completo: redirección, firma HMAC, ventana de tiempo e idempotencia por evento. Pendiente probar con el sandbox oficial del proveedor |
| Validación en un solo equipo y con `npm run local` | Las suites se ejecutaron con los servicios como procesos, no como contenedores | El compose usa el mismo código, secretos e imágenes `node:22-alpine`/`mongo:7`; su sintaxis se validó con `docker compose config` y `npm run docker` automatiza `.env`, secretos y arranque. La demostración en video se graba con los contenedores |
| Sin TLS en local | Tokens viajan en claro dentro del equipo | Aceptado para desarrollo (Módulo 6). En producción el gateway va detrás de HTTPS |
| Un solo navegador (Chrome 158) | Diferencias en Safari o Firefox | Se usan solo APIs estándar (fetch, módulos ES, `<dialog>`). La suite acepta Edge (`E2E_NAVEGADOR=msedge`) |
| Móvil emulado (390×844, táctil) y no un teléfono físico | Diferencias de teclado y rendimiento | Se probó la disposición y la interacción táctil; queda pendiente una prueba en un teléfono real |
| Las fallas se simulan congelando procesos | Una caída real (proceso terminado, red) puede dar otro código | Congelar produce el caso más lento (tiempo de espera). La caída inmediata ya estaba cubierta en la Evaluación 2 (`fallas-dependencias.md`) |
| Volumen de datos bajo | Paginación y reportes con muchos pedidos no se ejercitan | La prueba de carga de la Evaluación 2 cubre volumen en la API; en pantalla "Mis pedidos" pagina de a 10 |
| La suite respeta los límites de solicitudes esperando | Si se desactivaran los límites, los tiempos no serían comparables | Los límites se dejaron activos (configuración real) |

## 5. Aprendizajes

- Revisar los logs con el mismo `x-request-id` que muestra la pantalla encontró dos cortes de trazabilidad
  (INC-02, INC-05) que ninguna prueba funcional habría detectado: todo "funcionaba".
- Una ficha que identifica elementos en la pantalla obliga a que la interfaz exponga datos consistentes (INC-03).
- Probar en móvil no es solo ver que "cabe": INC-04 era una pérdida de información (con qué cuenta estoy).
- Distinguir fallas del sistema de fallas de la prueba (OBS-01) evita "arreglar" código que estaba bien.
