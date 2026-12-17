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
| `VALIDATION` | 413 | Cuerpo descomprimido de más de 30 MiB en `/api/compras/leer`, o de más de 20 MiB en las demás rutas |
| `UNAUTHORIZED` | 401 | Cualquier ruta sin sesión salvo la salud y el acceso (también la lectura de tickets y las rutas que no existen), o correo o contraseña incorrectos |
| `FORBIDDEN` | 403 | Lo que solo puede hacer el titular del hogar (invitar, quitar a alguien, cancelar una invitación) |
| `NOT_FOUND` | 404 | Ruta o dato que no existe (también lo de otro hogar) |
| `CONFLICT` | 409 | Vencimiento duplicado, categoría en uso o que cambia de tipo, importación con datos ya existentes, un ticket ya confirmado con otros datos o una coincidencia sin resolver al confirmar una compra, un gasto con ticket que ya no se puede vincular o cambiar así, y revisar o agrupar los artículos de una compra que ha cambiado en otro dispositivo (su revisión). También cualquier restricción de la base de datos que salte («Los datos no encajan con los que ya están guardados…») |
| `TOO_MANY_ATTEMPTS` | 429 | Demasiados intentos fallidos al entrar, o demasiadas peticiones de recuperación (con `Retry-After`) |
| `INTERNAL` | 500 | Error inesperado; el detalle sale en la consola del servidor |

Los casos de uso lanzan `AppError(código, mensaje)` (`backend/src/CuentasClaras.Application/Common/AppError.cs`) y ApiResponse lo convierte en la respuesta.

## Acceso

- **Públicas** (sin sesión): salud y acceso.
- **Con sesión** se accede a las finanzas y a la lectura de tickets de Compras (`RouteAccess.Session`). El lector JSON puede responder 400 o 413 antes de comprobar la sesión. Después, cualquier ruta privada o desconocida de `/api` devuelve 401 «Inicia sesión para ver esta sección.» sin sesión. Con sesión, una ruta desconocida da 404: también las de la Despensa retirada (/api/despensa/…), que sin sesión dan 401.
- Se entra con una cuenta de usuario: correo y contraseña. Cada cuenta es de un hogar, y todo lo que se ve y se cambia con sesión es de ese hogar.
- **El espacio**: cada cuenta tiene dos hogares, el compartido (Hogar) y uno personal (Personal), que solo ve ella. Las rutas con sesión eligen con la cabecera `X-Cuentas-Espacio`: `hogar` o `personal`, exactos. Sin ella (o vacía) es `hogar`, como antes; otro valor da 400 VALIDATION «El espacio no es válido.» (sin sesión, antes el 401). El navegador nunca manda un id de hogar: la cabecera solo elige entre los dos de la cuenta. Las rutas `/api/hogar*` (miembros e invitaciones) trabajan siempre en el hogar compartido, con `hogar` o con `personal` (un valor que no vale da 400 antes de cualquier ruta); la salud y el acceso no la leen.
- La sesión es una cookie `cc_sesion` (`HttpOnly; SameSite=Strict; Path=/api`, 12 horas, y `Secure` si `CUENTAS_COOKIE_SECURE=1`) con un token aleatorio. Las sesiones viven en MySQL (solo el SHA-256 del token): reiniciar el servidor no echa a nadie, y cerrar sesión la borra al momento.
- Tras 5 fallos desde la misma IP o con el mismo correo, 429 «Demasiados intentos fallidos. Vuelve a intentarlo dentro de N min.» durante 15 minutos, con `Retry-After`. Un correo que no existe responde lo mismo que una contraseña equivocada: 401 «El correo o la contraseña no son correctos.». La IP es la del cliente; X-Forwarded-For solo se cree si la petición llega desde loopback (el proxy de Vite del propio equipo).
- Las pruebas de navegador vacían únicamente su base de ensayo mediante el [ayudante de pruebas](../e2e/AGENTS.md). El host no ofrece una ruta de reinicio.

## Índice de rutas

| Método y ruta | Qué hace | Módulo |
| --- | --- | --- |
| GET /api/health | Estado y versión del esquema (sin datos ni rutas de archivos) | health |
| POST /api/auth/login | `{ correo, contrasena }` → lo mismo que /api/auth/me y la cookie. 400 «Escribe tu correo y tu contraseña.» (no cuenta como intento), 401 o 429 | auth |
| POST /api/auth/logout | Cierra la sesión de este navegador (siempre 200) | auth |
| GET /api/auth/me | `{ rol: 'miembro', usuario: { nombre, correo }, hogar: { nombre, esTitular } }` o `{ rol: 'invitado' }` | auth |
| POST /api/auth/invitacion | Pública. `{ token }` → `{ correo, hogar }` (`hogar` null: uno nuevo). 400 «La invitación no es válida o ha caducado.» (desconocida, usada o caducada) | auth |
| POST /api/auth/registro | Pública. `{ token, nombre, contrasena, nombreHogar? }` → lo mismo que /me y la cookie. 400 invitación, nombre o contraseña · 409 «Ese correo ya tiene una cuenta.» | auth |
| POST /api/auth/recuperar | Pública. `{ correo }` → `null` siempre; si existe, manda un enlace de 1 hora e invalida los anteriores. 400 sin correo · 429 | auth |
| POST /api/auth/restablecer | Pública. `{ token, contrasena }` → `null`; cierra todas las sesiones de la cuenta. 400 «El enlace no es válido o ha caducado.» | auth |
| GET /api/hogar | Con sesión. `{ nombre, miembros: [{ id, nombre, correo, esTitular }], invitaciones: [{ id, correo, caduca }] }` | auth |
| POST /api/hogar/invitaciones | Con sesión, titular. `{ correo }` → 201 `{ id, correo, caduca }` y el correo con el enlace. 403 «Solo el titular puede invitar.» | auth |
| DELETE /api/hogar/invitaciones/:id | Con sesión, titular. → `null`. 404 «Esa invitación ya no existe.» | auth |
| DELETE /api/hogar/miembros/:id | Con sesión, titular. → `null`; borra la cuenta, su espacio personal (con todo lo que apuntó en él) y sus sesiones; lo del Hogar se queda. 404 «Esa persona ya no está en el hogar.» · 400 si es el propio titular | auth |
| POST /api/hogar/salir | Con sesión, miembro. → `null`; borra la cuenta, su espacio personal (con todo lo que apuntó en él), sus sesiones y la cookie; lo del Hogar se queda. 400 «El titular no puede salir del hogar todavía.» | auth |
| POST /api/compras/leer | Con sesión. [Lee un ticket](../backend/src/CuentasClaras.Application/Tickets/AGENTS.md#casos-de-uso-y-rutas) sin guardar nada: `{ imagenes }` (PNG o JPEG, hasta 6 de 8 MB), `{ franjas }` (hasta 24, las que prepara la web) o `{ texto }`, y `{ hoy }` → el ticket leído, la huella del origen y el id de la lectura, incluso sin productos reconocidos. | tickets |
| POST /api/compras | Con sesión. [Confirmar](../backend/src/CuentasClaras.Application/Finance/AGENTS.md#casos-de-uso-y-rutas) el total pagado, vincular un gasto compatible o recuperar el resultado de un reintento. Cuerpo `{ importId, sourceFingerprint, storeName, detail?, paidDate, amountCents, categoryId, movementId?, separate? }`; el `detail` opcional (`{ lines, adjustments }`) se guarda con la revisión 0 y un reintento no lo reescribe. Un ticket (la misma huella de origen) no entra en los dos espacios de la cuenta: si ya está en el otro, 409 «Este ticket ya está apuntado en tu espacio Hogar.» o «… Personal.» (lo personal de otro miembro no cuenta). | finance |
| PUT /api/compras/:id | Con sesión. [Revisar el detalle](../backend/src/CuentasClaras.Application/Finance/AGENTS.md#casos-de-uso-y-rutas) de una compra confirmada sin tocar el gasto. Cuerpo `{ importId, revision, detail }` → el movimiento con la revisión siguiente; un `detail` sin líneas ni ajustes deja solo la cabecera. 404 si el gasto no tiene compra; 409 «Esta compra ha cambiado en otro dispositivo. Vuelve a abrirla.» si la revisión o el `importId` no son los guardados. | finance |
| POST /api/compras/alias | Con sesión. [Agrupar o separar productos](../backend/src/CuentasClaras.Application/Finance/AGENTS.md#casos-de-uso-y-rutas): cuerpo `{ alias, lines: [{ movementId, revision, position }] }` (de 1 a 500 líneas; `alias` de 1 a 200 caracteres o `null`) → `{ movements }`, las compras cambiadas con su revisión siguiente. Todo o nada: 409 (el mismo mensaje) si alguna revisión es antigua o el gasto ya no tiene compra; 400 si falta una línea. | finance |
| GET, PUT /api/data | Todos los datos financieros; PUT los sustituye (restaurar una copia, validada entera antes de tocar nada) | finance |
| PUT, DELETE /api/movements/:id | Guardar conserva el [vínculo privado del ticket](../backend/src/CuentasClaras.Application/Finance/AGENTS.md#reglas-que-no-se-rompen). Borrar elimina el vínculo y excluye el vencimiento si corresponde. | finance |
| POST /api/movements/:id/space | Con sesión. Pasa un gasto o ingreso suelto del espacio abierto al otro de la cuenta, con su compra (líneas, ajustes y revisión), el mismo id, la categoría elegida y `updatedAt` de ahora: cuerpo `{ espacio: 'personal' \| 'hogar', categoriaId, revision? }` → `null`. Bloquea los dos hogares en orden de id y comprueba todo antes de escribir: todo o nada. 400 VALIDATION «El movimiento ya está en ese espacio.» si `espacio` es el abierto; 404 NOT_FOUND «Ese movimiento ya no existe. Vuelve a cargar las cuentas.» si no está en el espacio abierto; 400 VALIDATION «Un pago recurrente no se puede pasar a otro espacio: créalo de nuevo en el otro.» con recurrente o cuota; con compra, 409 «Esta compra ha cambiado en otro dispositivo. Vuelve a abrirla.» si `revision` falta o no es la guardada; 400 de la categoría en el destino («El movimiento usa una categoría que no existe.» o de otro tipo); y, con compra, 409 «Este ticket ya está apuntado en tu espacio Hogar.» (o «… Personal.», el de destino) si el ticket ya está allí. | finance (los dos hogares) |
| PUT /api/categories/:id | Crea o actualiza una categoría | finance |
| DELETE /api/categories/:id?replacementId= | Elimina una categoría; sus movimientos pasan a otra | finance |
| PUT /api/recurring/:id | `{ rule, horizon, markPaidBefore }` → `{ created }` | finance |
| DELETE /api/recurring/:id | Elimina un recurrente y sus vencimientos pendientes | finance |
| POST /api/occurrences/generate | Crea los vencimientos que falten hasta `{ horizon }` → `{ created }` | finance |
| GET, PUT /api/meta/:key | Datos auxiliares (`lastBackupAt`) | finance |
| POST /api/import | Importa los datos del navegador (201), o 409 si ya hay datos | finance |

El detalle está en el AGENTS.md de cada módulo: `backend/src/CuentasClaras.Application/Health/AGENTS.md`, `backend/src/CuentasClaras.Application/Auth/AGENTS.md`, `backend/src/CuentasClaras.Application/Tickets/AGENTS.md` y `backend/src/CuentasClaras.Application/Finance/AGENTS.md`.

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
