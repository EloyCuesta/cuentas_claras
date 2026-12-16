# Módulo Finance (.NET) — Cuentas

> Lee antes: /AGENTS.md, `backend/AGENTS.md` y `shared/AGENTS.md` (las reglas de finanzas también están en TypeScript, para la web). Depende de: nada (solo Common). Lo usan: solo la composición (`backend/src/CuentasClaras.Api/Composition/ApiHost.cs`), que registra sus rutas detrás de la sesión.

## Qué hace
Ingresos y gastos (movimientos), categorías con presupuesto, pagos recurrentes con sus vencimientos, la copia de seguridad (restaurar), el paso único de los datos del navegador, los metadatos (fecha de la última copia) y los resúmenes del mes y del año.

## Acceso
Todo con sesión: sus rutas se registran con `RouteAccess.Session`, y sin sesión ApiRouter responde 401 antes de llegar aquí (módulo Auth).

## API pública
| Capa | Carpeta | Qué hay |
| --- | --- | --- |
| Domain | `backend/src/CuentasClaras.Domain/Finance/` | Tipos, validación de la copia (BackupRules), vencimientos (RecurringRules) y las 27 categorías iniciales (DefaultCategories) |
| Application | esta carpeta | Los casos de uso (`ConfirmPurchase.cs`, `CategoryUseCases.cs`, `MovementUseCases.cs`, `RecurringUseCases.cs`, `ImportBrowserData.cs`), las consultas (FinanceQueries, SummaryQueries con FinanceSummaries), la validación de los cuerpos (FinanceRequests), las vistas (FinanceViews) y el puerto (`FinancePorts.cs`) |
| Infrastructure | `backend/src/CuentasClaras.Infrastructure/Finance/` | MySqlFinanceStore y la siembra de una base nueva (DefaultCategorySeed) |
| Api | `backend/src/CuentasClaras.Api/Finance/` | FinanceRoutes: lee la petición, llama al caso de uso y responde |

## Casos de uso y rutas
| Ruta | Caso de uso | Cuerpo → respuesta | Errores |
| --- | --- | --- | --- |
| GET /api/data | FinanceQueries (LoadAll, en una transacción sin bloqueo) | → `{ categories, movements, recurring }`, por id | — |
| PUT /api/data | RestoreBackup | FinanceData → `null`; sustituye las finanzas, sin tocar metadatos ni despensa | 400 (validación de la copia, entera) · 409 si algo no encaja |
| POST /api/import | ImportBrowserData | `{ data, lastBackupAt }` (IndexedDB) → 201 con los recuentos; conserva la fecha de copia que hubiera y anota browserImportAt | 400 · 409 si ya hay datos del usuario (la despensa no cuenta) |
| POST /api/compras | ConfirmPurchase | `{ importId, sourceFingerprint, storeName, paidDate, amountCents, categoryId, movementId?, separate?, detail? }` → 200 `{ movementId, result, movement }` | 400 datos inválidos · 409 coincidencia sin resolver o vínculo incompatible |
| PUT /api/compras/:id | ConfirmPurchase.Review | Id de movimiento y `{ importId, revision, detail }` → 200 movimiento actualizado | 400 datos inválidos · 409 ticket ausente, sustituido o modificado |
| PUT /api/movements/:id | SaveMovement | Movement → `null`; actualiza por id y, si no existía, inserta | 400 (también categoría inexistente o de otro tipo, id distinto) · 409 vencimiento duplicado o vínculo incompatible |
| DELETE /api/movements/:id | DeleteMovement | → `null`; si era un vencimiento de un recurrente que existe, su fecha queda excluida | — (si no existe, no hace nada) |
| PUT /api/categories/:id | SaveCategory | Category → `null`; valida el cuerpo antes del id de la URL | 400 (un nivel de subcategorías, del mismo tipo) · 409 cambiar de tipo |
| DELETE /api/categories/:id?replacementId= | DeleteCategory | → `null`; reasignar y borrar en una transacción | 400 destino no válido (`replacementId`, un solo valor no vacío) · 409 en uso y sin destino |
| PUT /api/recurring/:id | SaveRecurring | `{ rule, horizon, markPaidBefore }` → `{ created }`; rehace los pendientes y crea ya pagado lo anterior a markPaidBefore | 400 · 409 |
| DELETE /api/recurring/:id | DeleteRecurring | → `null`; borra la regla y sus pendientes, y deja los pagados con su recurringId | — |
| POST /api/occurrences/generate | GenerateOccurrences | `{ horizon }` → `{ created }` | 400 |
| GET /api/meta/:key | FinanceQueries (GetMeta) | → `{ value }` | 404 clave desconocida (solo lastBackupAt y browserImportAt) |
| PUT /api/meta/:key | SetMeta | `{ value }` (texto de 100 como máximo) → `null` | 400 · 404 |
| GET /api/summary/month, GET /api/summary/year | SummaryQueries (FinanceSummaries) | `?hoy=` y el periodo → MonthView o YearView | 400 (FIN-04; contrato en `docs/api.md`) |

## Puertos
| Puerto | Para qué | Adaptador real | En las pruebas |
| --- | --- | --- | --- |
| IFinanceStore (`FinancePorts.cs`) | Guardar y leer categorías, movimientos, recurrentes y metadatos | MySqlFinanceStore | una base MySQL `cuentas_test_*` (`backend/tests/CuentasClaras.Tests/TestApi.cs`) |
| IClock, IIdGenerator, IUnitOfWork (comunes) | Fechas de los cambios, ids de los vencimientos y transacciones con el bloqueo finance | SystemClock, UuidGenerator y MySqlUnitOfWork | reloj e ids fijos |

## Reglas que no se rompen
- En los datos privados y las copias, un movimiento admite `purchase` opcional con `importId` (1–100 caracteres), `sourceFingerprint` (64 dígitos hexadecimales en minúscula) y `storeName` (1–200 caracteres). Solo en un gasto realizado con fecha de pago, sin recurrente, vencimiento asociado ni cuota. Restaurar valida la copia completa y rechaza identificadores de importación o huellas repetidos. Una copia antigua sin vínculos sustituye los actuales sin reconstruirlos.
- `purchase.detail` es opcional. Contiene `lines` (hasta 500) y `adjustments` (hasta 100). Cada línea incluye `rawName`, `alias`, `quantity`, `unit` (ud, kg, g, l o ml), `content` por envase, `unitPriceCents`, `amountCents` antes de descuento, `discountCents` y `needsReview`. Alias, contenido y precios desconocidos admiten null. Cada ajuste lleva `label`, `amountCents` (puede ser null) y `needsReview`.
- `purchase.revision` empieza en 0 y se omite en la respuesta cuando vale 0. La revisión exige su valor explícito, comprueba el identificador de importación bajo el bloqueo `finance`, sustituye todo el detalle e incrementa la revisión sin modificar el pago. Reintentar el alta nunca sobrescribe las correcciones. Las copias anteriores sin detalle siguen siendo válidas.
- SaveMovement conserva el vínculo aunque se omita. No permite inventarlo, cambiarlo o convertir el gasto vinculado en ingreso, pendiente o recurrente. Borrar el movimiento quita el vínculo. La Despensa compartida queda intacta.
- ConfirmPurchase toma el bloqueo `finance` antes de buscar por importación o huella. Devuelve `existing` si la huella, tienda, fecha, importe, categoría y destino solicitado coinciden con un único gasto, incluso al releer el archivo con otro importId. Claves enfrentadas o datos distintos dan 409.
- Para vincular (`linked`), envía el `movementId` de un gasto manual pagado, sin ticket ni recurrente, de la misma fecha, importe y categoría. Para crear (`created`), si hay un gasto pagado de igual fecha e importe se requiere `separate: true` y un origen distinto. Esta opción es incompatible con indicar movimiento. Si falla el vínculo, se revierte también el alta.
- Importes en céntimos enteros (> 0) y fechas `AAAA-MM-DD`. El `horizon`, `markPaidBefore` y el `hoy` de los resúmenes los calcula la web con su fecha.
- Todo lo que escribe va en una transacción con el bloqueo finance: dos escrituras de finanzas van una detrás de otra. Así, generar vencimientos desde dos conexiones a la vez da `[0, 2]`, sin 409. Las lecturas van en una transacción sin bloqueo: una foto coherente.
- Un vencimiento no existe dos veces: índice único `(recurring_id, occurrence_date)` y 409 «Ese vencimiento ya existe, así que no se ha creado otro.».
- Borrar un vencimiento de un recurrente anota su fecha para no volver a crearlo.
- Guardar un recurrente rehace sus pendientes y conserva los pagados. Borrarlo borra los pendientes y deja los pagados.
- Restaurar e importar sustituyen solo las finanzas, todo o nada. La despensa y sus tickets compartidos no se tocan, y la importación no se hace si ya hay datos del usuario.
- Marcar como pagado es guardar el mismo movimiento, nunca crear otro.
- Las listas `IN (...)` (borrar categorías) siempre con parámetros.

## Datos
Tablas `categories`, `movements`, `recurring_rules`, `recurring_excluded_dates` y `meta`, de `database/mysql/migrations/005-esquema-inicial.sql`. `movements.recurring_id` no es clave foránea a propósito. Una base nueva recibe las 27 categorías iniciales en la transacción que completa la migración 5. Las migraciones 006 y 007 crean y amplían [purchases](../../../../docs/base-de-datos.md#tablas).

## Pruebas
- `backend/tests/CuentasClaras.Tests/PurchaseHttpTests.cs` cubre acceso, dos móviles, reintento, fotos distintas, vinculación explícita y reversión del pago si falla el vínculo.
- `backend/tests/CuentasClaras.Tests/FinanceHttpTests.cs`, `backend/tests/CuentasClaras.Tests/MovementHttpTests.cs` y `backend/tests/CuentasClaras.Tests/RecurringHttpTests.cs` (MySql): las rutas por HTTP sobre Kestrel y MySQL, con los mensajes de siempre, dos conexiones generando a la vez, y la sustitución de categorías y la restauración deshechas enteras si fallan a mitad.
- `backend/tests/CuentasClaras.Tests/ImportHttpTests.cs` (MySql): la importación, y que restaurar e importar dejan intactas (CHECKSUM TABLE) la despensa y sus tickets compartidos.
- `backend/tests/CuentasClaras.Tests/SummaryHttpTests.cs` (MySql): los resúmenes responden lo que calculó TypeScript (los casos «api-*» del corpus).
- `backend/tests/CuentasClaras.Tests/FinanceRulesCorpusTests.cs`: la validación, los vencimientos y los resúmenes dan exactamente `fixtures/migration/rules-finance.json`, en es-ES y en la invariante.
- `fixtures/migration/http-finance.json`, en HttpContractTests; y en el navegador, `e2e/app.spec.ts`.

## Trampas y decisiones
- GenerateOccurrences lo llama la web al abrirse y al cambiar de día: varias pestañas a la vez no duplican nada.
- Restaurar e importar insertan sin traducir los choques: uno ahí sale como el 409 genérico, no como «vencimiento duplicado».
- `movements` tiene dos claves únicas (id, y recurrente + fecha): guardar un movimiento actualiza por id y, si no había, inserta. Con `ON DUPLICATE KEY UPDATE`, un vencimiento repetido sobrescribiría el otro movimiento en vez de dar 409. En `purchases` se inserta sin sobrescribir otras compras.
- `key` (tabla `meta`) es palabra reservada en MySQL: va entre comillas invertidas.
- Los resúmenes recorren los mapas de JavaScript en orden de inserción y rompen los empates igual (`FinanceSummaries.cs`); la previsión usa los vencimientos de RecurringRules.
- Por qué no hay tablas de cuentas, préstamos ni vivienda: ver `docs/decisiones.md`.

## Si cambias este módulo
- Rutas o mensajes: `docs/api.md`, la web (`src/features/finance/ApiFinanceRepository.ts`) y `e2e/app.spec.ts`.
- Reglas de cálculo o validación: también `shared/finance/` (la web), y el corpus `fixtures/migration/rules-finance.json` con `tests/generateFinanceRules.ts`.
- Tablas: una migración nueva (`database/mysql/AGENTS.md`).
