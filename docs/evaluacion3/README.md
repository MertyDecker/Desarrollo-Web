# Evaluación 3 — Integración frontend–backend y validación

Fukusuke Sushi Delivery (Caso 19). Esta carpeta documenta cómo se conectó el frontend al API Gateway y cómo se
validó la integración con evidencia trazable: **Requisito → Criterio de aceptación → Prueba → Ejecución →
Evidencia → Conclusión**.

## Cómo ejecutarlo

```bash
npm run local
```

Luego abrir **http://localhost:5500** en el navegador. El mismo comando levanta MongoDB, los 7 servicios, el
frontend y la pasarela de pago de prueba (http://localhost:8090). Detener con `Ctrl+C`.

| Necesito… | Comando / lugar |
|---|---|
| El código de verificación del correo | `local-data/correos.log` |
| La clave del administrador | `secrets/admin_password.txt` |
| Seguir una petición por todos los servicios | `npm run logs -- <código de seguimiento>` |
| Ver los logs en vivo | `npm run logs -- --vivo` |

## Pantallas conectadas

| Pantalla | Archivo | Llamadas al API Gateway |
|---|---|---|
| Menú | `frontend/index.html` | `GET /api/v1/products` (filtros `category`, `oferta`) |
| Crear cuenta y validar correo | `frontend/registro.html` | `POST /api/v1/clients`, `POST /api/v1/clients/verify-email` |
| Iniciar sesión | `frontend/login.html` | `POST /api/v1/auth/login`; salir: `POST /api/v1/auth/logout` |
| Mi cuenta | `frontend/cuenta.html` | `GET/PUT /api/v1/clients/me`, `GET/POST /api/v1/clients/me/addresses` |
| Carrito, confirmación y pago | `frontend/carrito.html` | `POST /api/v1/orders` (con `Idempotency-Key`), `POST /api/v1/orders/{id}/payments`, `GET /api/v1/orders/{id}`, `POST /api/v1/orders/{id}/cancel` |

El código común está en `frontend/assets/js/`: `api.js` (cliente HTTP con tiempo límite, `x-request-id`,
manejo de 401 y mensajes por código), `ui.js` (cabecera según perfil, carrito, avisos) y `validacion.js`
(mismas reglas que el backend, incluido el RUN con módulo 11).

## Documentos

| Etapa | Documento |
|---|---|
| 1 Línea base, entorno y dependencias | [01-linea-base.md](01-linea-base.md) |
| 1 Inventario de flujos, riesgo y recorridos críticos | [02-inventario-flujos.md](02-inventario-flujos.md) |
| 2 Protocolo y fichas de prueba | [03-plan-pruebas.md](03-plan-pruebas.md) |
