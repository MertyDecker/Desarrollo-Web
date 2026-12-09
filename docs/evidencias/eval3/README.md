# Paquete de evidencias — Evaluación 3

Generado por `npm run e2e` (ver `scripts/e2e.js`). Cada carpeta es una ejecución:

| Carpeta | Qué es | Resultado |
|---|---|---|
| [ENSAYO-01](ENSAYO-01/resultados.md) | Primera ejecución de la suite, solo escritorio. Se conserva porque encontró INC-03 | 12/19 |
| [RUN01](RUN01/resultados.md) | Primera ejecución independiente (base vacía), escritorio + móvil | 35/36 (INC-04) |
| [RUN02](RUN02/resultados.md) | Segunda ejecución independiente (base vacía, cuentas nuevas), escritorio + móvil | 36/36 |
| [RUN03](RUN03/resultados.md) | Regresión sobre `main` integrado, con los logs de consulta y de validación de sesión | 36/36 |

## Contenido de cada ejecución

| Archivo | Contenido |
|---|---|
| `resultados.md` / `resultados.json` | Por ficha y vista: criterios, esperado, observado, resultado, duración, `x-request-id` y evidencias |
| `capturas/PExx-<vista>-<n>-<paso>.png` | Pantallas reales de Chrome (escritorio 1366×768, móvil 390×844) |
| `logs/PExx-<vista>.txt` | Todas las líneas de todos los servicios con los `x-request-id` de la ficha, en orden de tiempo: validación del token en el gateway, consulta de revocación en auth, token de servicio verificado, ruteo y persistencia |
| `bd/PExx-<vista>.json` | Lo que quedó en MongoDB (consulta directa a la base del servicio) |
| `red.json` | Cada solicitud del navegador al API Gateway con su respuesta. Contraseñas, tokens y firmas reemplazados por `***` |

Ninguna evidencia contiene la clave del administrador, tokens JWT, tokens de servicio ni el secreto del proveedor de
pagos (se verificó buscando sus valores en toda la carpeta antes de publicarla).

## Reproducir

```bash
npm run local          # terminal 1 (borrar local-data/ antes para una base vacía)
npm run e2e            # terminal 2: crea RUN03, RUN04, ...
```
