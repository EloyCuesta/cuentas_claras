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
| Application | esta carpeta | Los casos de uso (`ConfirmPurchase.cs`, `UpdatePurchase.cs`, `RenameProduct.cs`, `CategoryUseCases.cs`, `MovementUseCases.cs`, `MoveMovement.cs`, `RecurringUseCases.cs`, `ImportBrowserData.cs`), las consultas (FinanceQueries, SummaryQueries con FinanceSummaries), la validación de los cuerpos (FinanceRequests), las vistas (FinanceViews) y el puerto (`FinancePorts.cs`) |
| Infrastructure | `backend/src/CuentasClaras.Infrastructure/Finance/` | MySqlFinanceStore y la siembra de una base nueva (DefaultCategorySeed) |
| Api | `backend/src/CuentasClaras.Api/Finance/` | FinanceRoutes: lee la petición, llama al caso de uso y responde |

## Casos de uso y rutas
| Ruta | Caso de uso | Cuerpo → respuesta | Errores |
| --- | --- | --- | --- |
| GET /api/data | FinanceQueries (LoadAll, en una transacción sin bloqueo) | → `{ categories, movements, recurring }`, por id; cada `purchase` lleva `revision` y, si lo tiene, `detail` | — |
| PUT /api/data | RestoreBackup | FinanceData → `null`; sustituye las finanzas, sin tocar metadatos ni las tablas pantry_* que conserva la base | 400 (validación de la copia, entera) · 409 si algo no encaja |
| POST /api/import | ImportBrowserData | `{ data, lastBackupAt }` (IndexedDB) → 201 con los recuentos; conserva la fecha de copia que hubiera y anota browserImportAt | 400 · 409 si ya hay datos del usuario (lo que quede en las tablas pantry_* no cuenta) |
| POST /api/compras | ConfirmPurchase | `{ importId, sourceFingerprint, storeName, detail?, paidDate, amountCents, categoryId, movementId?, separate? }` → 200 `{ movementId, result, movement }` | 400 datos inválidos · 409 coincidencia sin resolver, vínculo incompatible o ticket ya apuntado en el otro espacio |
| PUT /api/compras/:id | UpdatePurchase | `{ importId, revision, detail }` → 200 MovementView con la revisión siguiente; sustituye las líneas y los ajustes (un detalle vacío deja solo la cabecera) sin tocar el gasto | 400 (etiqueta «La compra») · 404 «Esa compra ya no existe. Vuelve a cargar las cuentas.» si el gasto no existe o no tiene compra · 409 «Esta compra ha cambiado en otro dispositivo. Vuelve a abrirla.» si la revisión o el importId no son los guardados |
| POST /api/compras/alias | RenameProduct | `{ alias, lines: [{ movementId, revision, position }] }` (1–500; `alias` null o 1–200) → 200 `{ movements }`, por id, cada compra con su revisión subida una vez | 400 «El producto: falta el campo «alias» o no es texto.», «El producto: indica entre 1 y 500 artículos.», los de cada referencia («El producto · artículo N: …») y «El producto · artículo N: esa compra no tiene ese artículo.» si la posición no existe · 409 el mismo mensaje si alguna revisión es antigua o el gasto ya no tiene compra; no cambia ninguna |
| PUT /api/movements/:id | SaveMovement | Movement → `null`; actualiza por id y, si no existía, inserta | 400 (también categoría inexistente o de otro tipo, id distinto) · 409 vencimiento duplicado o vínculo incompatible |
| POST /api/movements/:id/space | MoveMovement | `{ espacio, categoriaId, revision? }` → `null`; lo borra del espacio abierto y lo crea en el otro de la cuenta con su compra (detalle y revisión), el mismo id, la categoría del destino y `updatedAt` de ahora | 400 «El movimiento ya está en ese espacio.», «Un pago recurrente no se puede pasar a otro espacio: créalo de nuevo en el otro.», el cuerpo y la categoría en el destino (etiqueta «El movimiento») · 404 «Ese movimiento ya no existe. Vuelve a cargar las cuentas.» · 409 revisión (mensaje de UpdatePurchase) o ticket ya en el destino |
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
| IFinanceStore (`FinancePorts.cs`) | Guardar y leer categorías, movimientos (con la compra y su detalle), recurrentes y metadatos | MySqlFinanceStore | una base MySQL `cuentas_test_*` (`backend/tests/CuentasClaras.Tests/TestApi.cs`) |
| IFinanceStore.EraseHousehold | Borrar todas las finanzas del hogar abierto (líneas, ajustes, compras, movimientos, fechas excluidas, recurrentes, categorías y meta, de hijas a padres; no la fila de households). Lo llama HouseholdDataEraser (Composition) al quitar una cuenta o salir, para su hogar personal (Auth) | MySqlFinanceStore | la misma base `cuentas_test_*` |
| IClock, IIdGenerator, IUnitOfWork (comunes) | Fechas de los cambios, ids de los vencimientos y transacciones con el bloqueo finance (la fila del hogar) | SystemClock, UuidGenerator y MySqlUnitOfWork | reloj e ids fijos |

## Reglas que no se rompen
- En los datos privados y las copias, un movimiento admite `purchase` opcional con `importId` (1–100 caracteres), `sourceFingerprint` (64 dígitos hexadecimales en minúscula) y `storeName` (1–200 caracteres). Solo en un gasto realizado con fecha de pago, sin recurrente, vencimiento asociado ni cuota. Restaurar valida la copia completa y rechaza identificadores de importación o huellas repetidos. Una copia antigua sin vínculos sustituye los actuales sin reconstruirlos.
- El vínculo admite además `detail` (`{ lines, adjustments }`) y `revision` (entero de 0 a 2 147 483 647), con las reglas de `readDetail` en `shared/finance/backup.ts` portadas en FinanceRequests.ReadDetail y fijadas por el corpus:
  - hasta 500 líneas y 100 ajustes; si no, «…: detalle de compra no válido.»;
  - cada línea: `rawName` (1–200), `alias` (null o 1–200, nunca solo espacios, como el CHECK de la migración 007), `quantity` y `content` (null o) > 0, ≤ 1 000 000 y con 6 decimales como mucho («cantidad no válida.»), `unit` `ud`, `kg`, `g`, `l` o `ml`, `unitPriceCents` y `amountCents` null o enteros entre −MAX_CENTS y MAX_CENTS, `discountCents` entre 0 y MAX_CENTS y `needsReview` booleano («falta el estado de revisión.»); cada ajuste: `label` (1–200), `needsReview` y `amountCents`;
  - las etiquetas son «El movimiento · artículo N» (o «Movimiento nº M · …» en una copia) y, en POST /api/compras, «La compra · artículo N»;
  - un detalle sin líneas ni ajustes es lo mismo que no tenerlo (MySQL no guarda filas y GET lo omite) y la revisión que falta es 0. TypeScript los deja igual: el detalle vacío y la revisión 0 no se copian.
- GET /api/data devuelve siempre `revision` en cada `purchase` y `detail` solo si tiene líneas o ajustes. Las cantidades salen como JSON.stringify (2, 0.75, 1.5), sin la escala 6 de DECIMAL(13,6): PurchaseDetailView quita los ceros finales.
- ConfirmPurchase guarda el detalle con el gasto y el vínculo, en la misma transacción, y la revisión 0 (ignora la que traiga el cuerpo). El reintento `existing` no reescribe nada y devuelve el detalle guardado la primera vez.
- UpdatePurchase y RenameProduct (PRO-01 y PRO-03) toman el bloqueo finance y bloquean las compras con `LockPurchase` (FOR UPDATE), en orden de `movementId`, antes de comprobar nada. Solo aceptan la revisión guardada y la suben en uno por compra, aunque una petición cambie varias de sus líneas; la última revisión que cabe en INT da también 409. Nunca tocan el gasto (importe, fecha, categoría ni `updatedAt`). Agrupar es poner el mismo alias; separar, quitarlo (null) o poner otro. `position` es el índice de la línea en `detail.lines`.
- SaveMovement conserva el vínculo aunque se omita, con su detalle y su revisión: compara solo la identidad del ticket (`Purchase.SameIdentity`: importId, huella y tienda) e ignora el `detail` y la `revision` del cuerpo. No permite inventarlo, cambiarlo o convertir el gasto vinculado en ingreso, pendiente o recurrente. Borrar el movimiento quita el vínculo.
- ConfirmPurchase toma el bloqueo `finance` antes de buscar por importación o huella. Devuelve `existing` si la huella, tienda, fecha, importe, categoría y destino solicitado coinciden con un único gasto, incluso al releer el archivo con otro importId. Claves enfrentadas o datos distintos dan 409.
- El mismo ticket no entra en los dos espacios de la cuenta: ConfirmPurchase bloquea los dos hogares (`BothSpaces`: las filas de households en orden ordinal de id, como Auth) antes de leer, y si `FindPurchases` encuentra el ticket en el otro hogar (`HouseholdScope.Other`) da 409 «Este ticket ya está apuntado en tu espacio Hogar.» o «… Personal.», según el otro espacio. El reintento en el mismo espacio sigue siendo `existing`. El personal de otro miembro nunca se mira.
- MoveMovement (pasar al otro espacio) bloquea también los dos hogares con `BothSpaces` y comprueba todo antes de escribir: que el movimiento esté en el espacio abierto (si no, 404, también si es del personal de otro miembro), que no sea de un recurrente ni una cuota, la revisión de la compra (sin `revision` es como una antigua), la categoría con `CategoryCheck` dentro del hogar de destino y, con compra, que el ticket no esté ya allí (`BothSpaces.TicketElsewhere`, el texto del espacio de destino, el mismo que ConfirmPurchase). Después borra en el origen (la compra va en cascada) e inserta en el destino con el mismo id: los ids son únicos por hogar. El otro hogar lo abre siempre ApiRouter; si faltara, es un fallo interno.
- Para vincular (`linked`), envía el `movementId` de un gasto manual pagado, sin ticket ni recurrente, de la misma fecha, importe y categoría. Para crear (`created`), si hay un gasto pagado de igual fecha e importe se requiere `separate: true` y un origen distinto. Esta opción es incompatible con indicar movimiento. Si falla el vínculo, se revierte también el alta.
- Importes en céntimos enteros (> 0) y fechas `AAAA-MM-DD`. El `horizon`, `markPaidBefore` y el `hoy` de los resúmenes los calcula la web con su fecha.
- Todo lo que escribe va en una transacción con el bloqueo finance, la fila del hogar de la operación: dos escrituras de finanzas del mismo hogar van una detrás de otra, y dos hogares no se esperan. Así, generar vencimientos desde dos conexiones a la vez da `[0, 2]`, sin 409. Las lecturas van en una transacción sin bloqueo: una foto coherente.
- Un vencimiento no existe dos veces: índice único `(recurring_id, occurrence_date)` y 409 «Ese vencimiento ya existe, así que no se ha creado otro.».
- Borrar un vencimiento de un recurrente anota su fecha para no volver a crearlo.
- Guardar un recurrente rehace sus pendientes y conserva los pagados. Borrarlo borra los pendientes y deja los pagados.
- Restaurar e importar sustituyen solo las finanzas, todo o nada. Las tablas pantry_* de la Despensa retirada, que la base conserva, no se tocan, y la importación no se hace si ya hay datos del usuario.
- Marcar como pagado es guardar el mismo movimiento, nunca crear otro.
- Las listas `IN (...)` (borrar categorías) siempre con parámetros.

## Datos
Tablas `categories`, `movements`, `recurring_rules`, `recurring_excluded_dates` y `meta`, de `database/mysql/migrations/005-esquema-inicial.sql`. `movements.recurring_id` no es clave foránea a propósito. Una base nueva recibe las 27 categorías iniciales en la transacción que completa la migración 5. La migración 006 añade [purchases](../../../../docs/base-de-datos.md#tablas) y la 007, su `revision` y el detalle privado (`purchase_lines` y `purchase_adjustments`). La 008 pone todas estas tablas en un hogar (`household_id`, sin valor por defecto, en sus claves primarias, únicas y foráneas). MySqlFinanceStore trabaja solo en el hogar de la operación (HouseholdScope): cada SELECT, UPDATE y DELETE filtra por `household_id` y cada INSERT lo escribe; `WriteAll` (restaurar) solo borra y sustituye lo del hogar, y `EraseHousehold` solo borra lo del hogar abierto (sin sustituir). Sin hogar falla con «Sin hogar en esta operación.». DefaultCategorySeed siembra una base nueva (en la migración 5; la 8 las lleva a `hogar-inicial`) y, con `Insert(db, householdId, now)`, un hogar nuevo. MySqlFinanceStore lee el detalle con una consulta por tabla, ordenada por `movement_id` y `position`, y lo reparte en memoria; una compra sin líneas ni ajustes no tiene detalle. `GetMovement`, `ReadAll` y `LockPurchase` devuelven el detalle; `FindPurchases`, solo la cabecera y la revisión.

## Pruebas
- `backend/tests/CuentasClaras.Tests/PurchaseHttpTests.cs` cubre acceso, dos móviles, reintento, fotos distintas, vinculación explícita y reversión del pago si falla el vínculo; con detalle (PRO-01): se guarda con revisión 0, sale con los decimales cortos, el reintento no lo reescribe, un detalle vacío no guarda filas y, si falla una línea, no queda ni gasto ni compra.
- PurchaseHttpTests, los espacios: `Ticket_en_hogar_no_se_confirma_en_personal`, `Ticket_en_personal_no_se_confirma_en_hogar`, `Ticket_en_el_personal_de_otro_miembro_se_acepta_en_el_hogar` y `Reintento_en_el_mismo_espacio_sigue_siendo_existing`.
- `backend/tests/CuentasClaras.Tests/MoveMovementHttpTests.cs` (MySql): pasar de Hogar a Personal con compra, líneas, ajustes y revisión, y de Personal a Hogar; mismo espacio, recurrente, categoría que no vale en el destino, revisión antigua y ticket ya en el destino (400 o 409 sin mover nada, contado en la base), y 404 con el movimiento del personal de otro miembro.
- PurchaseHttpTests, para PUT /api/compras/:id y POST /api/compras/alias: la revisión sube y el gasto no cambia, un detalle vacío deja solo la cabecera, dos móviles con la misma revisión (uno da 409 con su mensaje), revisar y agrupar a la vez, 404 sin compra, 409 con otro importId, 400 sin cambiar nada, agrupar y separar en varias compras, y todo o nada si una revisión es antigua o falla la escritura de la segunda compra; sin sesión, 401.
- `MovementHttpTests` comprueba que editar el gasto vinculado, con o sin `detail` en el cuerpo, conserva las líneas y la revisión; `FinanceHttpTests`, que restaurar una copia con detalle lo devuelve igual y que una de antes de PRO-01 (o con el detalle vacío) deja solo la cabecera en la revisión 0.
- `backend/tests/CuentasClaras.Tests/FinanceHttpTests.cs`, `backend/tests/CuentasClaras.Tests/MovementHttpTests.cs` y `backend/tests/CuentasClaras.Tests/RecurringHttpTests.cs` (MySql): las rutas por HTTP sobre Kestrel y MySQL, con los mensajes de siempre, dos conexiones generando a la vez, y la sustitución de categorías y la restauración deshechas enteras si fallan a mitad.
- `backend/tests/CuentasClaras.Tests/ImportHttpTests.cs` (MySql): la importación, y que restaurar e importar dejan intactas (CHECKSUM TABLE) las tablas pantry_* que conserva la base.
- `backend/tests/CuentasClaras.Tests/SummaryHttpTests.cs` (MySql): los resúmenes responden lo que calculó TypeScript (los casos «api-*» del corpus).
- `backend/tests/CuentasClaras.Tests/FinanceRulesCorpusTests.cs`: la validación, los vencimientos y los resúmenes dan exactamente `fixtures/migration/rules-finance.json`, en es-ES y en la invariante.
- `backend/tests/CuentasClaras.Tests/MySqlFinanceStoreTests.cs` (MySql): el detalle de la compra vuelve en su orden y con sus decimales por `WriteAll`, `ReadAll` y `GetMovement`, y `LockPurchase` y `ReplacePurchaseDetail` cambian las líneas y la revisión sin tocar el gasto; `EraseHousehold_borra_solo_el_hogar_abierto`: con dos hogares con datos en las ocho tablas, borrar uno deja el otro intacto.
- `fixtures/migration/http-finance.json`, en HttpContractTests; y en el navegador, `e2e/app.spec.ts` y `e2e/compras.spec.ts`.
- `backend/tests/CuentasClaras.Tests/ArchitectureTests.cs` exige `RouteAccess.Session` en toda ruta salvo salud y acceso, y que ninguna viva ya bajo /api/despensa.

## Trampas y decisiones
- Restaurar una copia no comprueba si sus tickets ya están en el otro espacio de la cuenta (`docs/decisiones.md`, espacios): confirmar una compra y pasar un movimiento sí.
- GenerateOccurrences lo llama la web al abrirse y al cambiar de día: varias pestañas a la vez no duplican nada.
- Restaurar e importar insertan sin traducir los choques: uno ahí sale como el 409 genérico, no como «vencimiento duplicado».
- `movements` tiene dos claves únicas (id, y recurrente + fecha): guardar un movimiento actualiza por id y, si no había, inserta. Con `ON DUPLICATE KEY UPDATE`, un vencimiento repetido sobrescribiría el otro movimiento en vez de dar 409. En `purchases` se inserta sin sobrescribir otras compras.
- `key` (tabla `meta`) es palabra reservada en MySQL: va entre comillas invertidas.
- Los resúmenes recorren los mapas de JavaScript en orden de inserción y rompen los empates igual (`FinanceSummaries.cs`); la previsión usa los vencimientos de RecurringRules.
- Por qué no hay tablas de cuentas, préstamos ni vivienda: ver `docs/decisiones.md`.
- UpdatePurchase y RenameProduct suben la revisión aunque el detalle enviado sea igual al guardado (o el alias no cambie): cada escritura solo acepta la revisión vigente, sin comparar contenidos. Una prueba que reenvíe lo mismo debe esperar la revisión siguiente.
- En RenameProduct, un gasto que ya no tiene compra da 409 (como un cambio desde otro dispositivo, para que la web relea), no el 404 de UpdatePurchase. El alias es obligatorio en el cuerpo: si falta, 400, para que un fallo del cliente no borre alias; `null` lo quita.
- Productos y precios (agrupar, filtrar, comparar y la cesta fija) no tienen versión aquí: se calculan en la web (`docs/decisiones.md`, «De Productos y precios»). Este módulo solo valida, guarda y bloquea el detalle.

## Si cambias este módulo
- Rutas o mensajes: `docs/api.md`, la web (`src/features/finance/ApiFinanceRepository.ts`), `e2e/app.spec.ts` y, en Compras, `e2e/compras.spec.ts`.
- Reglas de cálculo o validación: también `shared/finance/` (la web), y el corpus `fixtures/migration/rules-finance.json` con `tests/generateFinanceRules.ts`.
- Tablas: una migración nueva (`database/mysql/AGENTS.md`).
