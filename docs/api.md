# API

Todas las rutas están bajo `/api`. La web solo habla con el servidor a través de `src/api/client.ts` y del cliente de cada feature. El detalle de cada ruta (cuerpo, respuesta y errores) está en el AGENTS.md de su módulo; aquí, lo común y el índice.

## El sobre

Todas las respuestas tienen el mismo formato (`backend/src/CuentasClaras.Api/Common/ApiResponse.cs`):

- Si todo va bien: `{ "ok": true, "data": … }`.
- Si hay un error: `{ "ok": false, "error": { "code": "…", "message": "…" } }`, con el mensaje en español, listo para enseñarlo a la persona.

Todas las respuestas de la API, también los errores 400/413 del lector JSON, llevan `Cache-Control: no-store`.

## Códigos de error

| Código | Estado HTTP | Cuándo |
| --- | --- | --- |
| `VALIDATION` | 400 | Datos no válidos, cuerpo que no es JSON, o una imagen de ticket que no se puede leer |
| `VALIDATION` | 413 | Cuerpo descomprimido de más de 30 MiB en `/api/despensa/tickets/leer` o `/api/compras/leer`, o de más de 20 MiB en las demás rutas |
| `UNAUTHORIZED` | 401 | Ruta financiera sin sesión, o código incorrecto |
| `NOT_FOUND` | 404 | Ruta o dato que no existe |
| `CONFLICT` | 409 | Vencimiento duplicado, categoría en uso, importación con datos ya existentes, persona con productos, ticket ya guardado, «Deshacer» o la edición de un producto tras otro cambio. También cualquier restricción de la base de datos que salte («Los datos no encajan con los que ya están guardados…») |
| `TOO_MANY_ATTEMPTS` | 429 | Demasiados códigos incorrectos desde este dispositivo (con `Retry-After`) |
| `INTERNAL` | 500 | Error inesperado; el detalle sale en la consola del servidor |

Los casos de uso lanzan `AppError(código, mensaje)` (`backend/src/CuentasClaras.Application/Common/AppError.cs`) y ApiResponse lo convierte en la respuesta.

## Acceso

- **Públicas** (cualquiera de casa, sin código): salud, acceso, Despensa y sus tickets compartidos.
- **Con sesión** se accede a las finanzas y a la vista previa de Compras (`RouteAccess.Session`). El lector JSON puede responder 400 o 413 antes de comprobar la sesión. Después, cualquier ruta privada o desconocida de `/api` devuelve 401 sin sesión. Con sesión, una ruta desconocida da 404.
- La sesión es una cookie `cc_sesion` (`HttpOnly; SameSite=Strict; Path=/api`, 12 horas) con un token aleatorio. Las sesiones viven en memoria: reiniciar el servidor las borra.
- Tras 5 códigos incorrectos desde la misma IP, 429 durante 15 minutos. La IP es la del cliente; X-Forwarded-For solo se cree si la petición llega desde loopback (el proxy de Vite del propio equipo).
- Las pruebas de navegador vacían únicamente su base de ensayo mediante el [ayudante de pruebas](../e2e/AGENTS.md). El host no ofrece una ruta de reinicio.

## Índice de rutas

| Método y ruta | Qué hace | Módulo |
| --- | --- | --- |
| GET /api/health | Estado y versión del esquema (sin datos ni rutas de archivos) | health |
| POST /api/auth/login | `{ codigo }` → `{ rol: 'admin' }` y la cookie | auth |
| POST /api/auth/logout | Cierra la sesión de este navegador (siempre 200) | auth |
| GET /api/auth/me | `{ rol: 'admin' }` o `{ rol: 'invitado' }` | auth |
| GET, POST /api/despensa/personas | Lista o crea una persona (201) | pantry |
| PUT, DELETE /api/despensa/personas/:id | Renombra o borra (409 si tiene productos) | pantry |
| GET, POST /api/despensa/productos | Lista o crea un producto (201; el servidor pone id, versión y fechas; `tracking` es `cantidad` si no se indica) | pantry |
| PUT, DELETE /api/despensa/productos/:id | Edita o borra un producto. Editar exige `expectedVersion`, la versión del producto con que se abrió el formulario: si ya no es la del servidor, 409 sin escribir nada (desde PAN-01, en Express y en .NET) | pantry |
| POST /api/despensa/productos/:id/ajustar | `{ delta }`: botones + y − sobre el valor actual | pantry |
| POST /api/despensa/productos/:id/revision | `{ kind, date }`, con `kind` = `queda`, `poco`, `se_acabo` o `comprado` (201) | pantry |
| DELETE /api/despensa/revisiones/:id | Deshace una revisión | pantry |
| GET, PUT /api/despensa/presupuesto | GET da `{ monthlyBudgetCents, lastReviewDate }`; PUT recibe `{ monthlyBudgetCents }` (número o `null`) | pantry |
| PUT /api/despensa/repaso | `{ date }`: apunta el día del repaso de la semana | pantry |
| POST /api/despensa/comprado | `{ ids, date }` → `{ changes, items }` | pantry |
| POST /api/despensa/comprado/deshacer | `{ changes }` → los productos, o 409 si algo cambió después | pantry |
| POST /api/despensa/tickets/leer | `{ imagenes }` (PNG o JPEG, hasta 6 de 8 MB), `{ franjas }` (hasta 24, las que prepara la web) o `{ texto }`, y `{ hoy }` → el ticket leído, lo que se propone y si ya estaba guardado. No guarda nada | tickets |
| GET, POST /api/despensa/tickets | Lista los tickets o guarda uno revisado (201; 409 si ya estaba guardado) | tickets |
| GET, DELETE /api/despensa/tickets/:id | Un ticket con sus líneas, o borrarlo | tickets |
| PUT /api/despensa/tickets/:id/lineas/:lineId | `{ itemId }` (o `null`): cambia el producto de esa línea y de las iguales, y lo aprendido | tickets |
| GET /api/despensa/actividad?hoy= | Compras compartidas y revisiones de los últimos 400 días para el ritmo de compra | pantry |
| POST /api/compras/leer | Con sesión. [Vista previa privada](../backend/src/CuentasClaras.Application/Tickets/AGENTS.md#casos-de-uso-y-rutas) sin guardar, incluso sin productos reconocidos. | tickets |
| POST /api/compras | Con sesión. [Confirmar](../backend/src/CuentasClaras.Application/Finance/AGENTS.md#casos-de-uso-y-rutas) el total pagado, vincular un gasto compatible o recuperar el resultado de un reintento. Cuerpo `{ importId, sourceFingerprint, storeName, detail?, paidDate, amountCents, categoryId, movementId?, separate? }`; el `detail` opcional (`{ lines, adjustments }`) se guarda con la revisión 0 y un reintento no lo reescribe. | finance |
| PUT /api/compras/:id | Con sesión. [Revisar el detalle](../backend/src/CuentasClaras.Application/Finance/AGENTS.md#casos-de-uso-y-rutas) de una compra confirmada sin tocar el gasto. Cuerpo `{ importId, revision, detail }` → el movimiento con la revisión siguiente; un `detail` sin líneas ni ajustes deja solo la cabecera. 404 si el gasto no tiene compra; 409 «Esta compra ha cambiado en otro dispositivo. Vuelve a abrirla.» si la revisión o el `importId` no son los guardados. | finance |
| POST /api/compras/alias | Con sesión. [Agrupar o separar productos](../backend/src/CuentasClaras.Application/Finance/AGENTS.md#casos-de-uso-y-rutas): cuerpo `{ alias, lines: [{ movementId, revision, position }] }` (de 1 a 500 líneas; `alias` de 1 a 200 caracteres o `null`) → `{ movements }`, las compras cambiadas con su revisión siguiente. Todo o nada: 409 (el mismo mensaje) si alguna revisión es antigua o el gasto ya no tiene compra; 400 si falta una línea. | finance |
| GET, PUT /api/data | Todos los datos financieros; PUT los sustituye (restaurar una copia, validada entera antes de tocar nada) | finance |
| PUT, DELETE /api/movements/:id | Guardar conserva el [vínculo privado del ticket](../backend/src/CuentasClaras.Application/Finance/AGENTS.md#reglas-que-no-se-rompen). Borrar elimina el vínculo y excluye el vencimiento si corresponde. | finance |
| PUT /api/categories/:id | Crea o actualiza una categoría | finance |
| DELETE /api/categories/:id?replacementId= | Elimina una categoría; sus movimientos pasan a otra | finance |
| PUT /api/recurring/:id | `{ rule, horizon, markPaidBefore }` → `{ created }` | finance |
| DELETE /api/recurring/:id | Elimina un recurrente y sus vencimientos pendientes | finance |
| POST /api/occurrences/generate | Crea los vencimientos que falten hasta `{ horizon }` → `{ created }` | finance |
| GET, PUT /api/meta/:key | Datos auxiliares (`lastBackupAt`) | finance |
| POST /api/import | Importa los datos del navegador (201), o 409 si ya hay datos | finance |

El detalle está en el AGENTS.md de cada módulo: `backend/src/CuentasClaras.Application/Health/AGENTS.md`, `backend/src/CuentasClaras.Application/Auth/AGENTS.md`, `backend/src/CuentasClaras.Application/Pantry/AGENTS.md`, `backend/src/CuentasClaras.Application/Tickets/AGENTS.md` y `backend/src/CuentasClaras.Application/Finance/AGENTS.md`.

## Consultas de resumen (solo en el backend .NET, FIN-04)

Lo que enseñan las plantillas mensual y anual, calculado en el servidor con las mismas reglas que la web (`shared/finance/summaryViews.ts`; lo comprueba el corpus `fixtures/migration/rules-finance.json`). Exigen sesión, como el resto de las finanzas, y no guardan nada: lo proyectado de los recurrentes se calcula al vuelo.

| Método y ruta | Qué devuelve |
| --- | --- |
| GET /api/summary/month?year=AAAA&month=M&hoy=AAAA-MM-DD | `{ period, horizon, summary, expensesByCategory, budgetLines, breakdown }` (MonthView) |
| GET /api/summary/year?year=AAAA&hoy=AAAA-MM-DD | `{ period, horizon, summary, series, income, expense, budgetLines }` (YearView) |

- `hoy` es la fecha de hoy del navegador: decide el horizonte (el final del mes siguiente) y lo que se proyecta después.
- Lo realizado cuenta en el mes de su fecha de pago, lo pendiente en el de su vencimiento y lo proyectado como pendiente; los importes, en céntimos enteros.
- Los parámetros se comprueban en este orden, cada uno una sola vez (repetido no vale), con un 400 VALIDATION: «El parámetro «year» debe ser un año entre 1900 y 2999.», «El parámetro «month» debe ser un mes entre 1 y 12.» y «El parámetro «hoy» debe ser una fecha AAAA-MM-DD.»
- La web las pide siempre a la API (desde RET-04 no hay otro backend que las calcule en el navegador).

## Variables de entorno

Están en el README, en «Cómo ejecutarla». La web usa `CUENTAS_API_URL` para sobrescribir el destino de Vite: por defecto `http://127.0.0.1:3201`.
