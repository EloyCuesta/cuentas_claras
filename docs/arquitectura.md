# Arquitectura

Cuentas claras es una web (React, en `src/`) que habla por HTTP con una API .NET (ASP.NET Core sobre MySQL, en `backend/`). La lógica pura que necesita la web está en TypeScript (`shared/`), y la del servidor, portada a C#; las dos dan lo mismo con los corpus de `fixtures/migration/`. El OCR de los tickets es un proceso Node aparte (`ocr/`) que lanza .NET. La web está organizada por funcionalidades ([frontend](frontend.md)).

Este documento cuenta cómo funciona hoy. Las capas, los proyectos y los límites entre módulos de .NET, con sus razones, están en [la arquitectura de la migración](migration/ARCHITECTURE.md), y lo de cada módulo, en su AGENTS.md (`backend/AGENTS.md` los enlaza). Express se retiró en RET-04; la última versión con Express es la etiqueta git express-final.

## Vista general

```
navegador ── src/ (features: auth · finance · tickets) ─────────┐
                                                                   │ /api (JSON, cookie de sesión)
backend/src/CuentasClaras.Api                                      ▼
   Program → ApiHost (composición a mano) → ApiRouter: JSON, no-store, salud y acceso, sesión, rutas privadas
   Api/<Módulo>/…Routes ─▶ Application/<Módulo> (casos de uso, puertos) ─▶ Domain/<Módulo> (reglas puras)
                                     │ puertos
                                     ▼
   Infrastructure/<Módulo> · Common/MySql (implementan los puertos) ── MySQL (database/mysql/)
                         └─ Tickets/NodeTicketReader ── node ocr/ocrWorker.ts (Tesseract, local)
shared/          lógica pura en TypeScript: common · finance · tickets (la usa la web)
tools/           fuera de la app: el banco de medida de los tickets
```

Los módulos son Auth, Health, Finance y Tickets, cada uno con una carpeta en cada proyecto que lo necesita. Las reglas de dependencia entre proyectos y módulos las vigila `backend/tests/CuentasClaras.Tests/ArchitectureTests.cs`; las del código TypeScript, `tests/architecture.test.ts`.

## Una petición de principio a fin

`PUT /api/movements/:id` con un gasto, el botón «Guardar» de un movimiento:

1. `backend/src/CuentasClaras.Api/Composition/ApiRouter.cs`: lee el cuerpo con sus límites (`backend/src/CuentasClaras.Api/Common/JsonBody.cs`), pone `Cache-Control: no-store`, busca la ruta en la tabla y, como es privada, pide la sesión (401 sin ella; la busca en MySQL una vez por petición) y abre el hogar del espacio que pide la cabecera `X-Cuentas-Espacio` (HouseholdScope; abajo, «Transacciones»).
2. `backend/src/CuentasClaras.Api/Finance/FinanceRoutes.cs`: pasa el id y el cuerpo (JsonElement) al caso de uso y responde con `ApiResponse.Data`. Sin SQL ni reglas.
3. SaveMovement (`backend/src/CuentasClaras.Application/Finance/MovementUseCases.cs`): valida el cuerpo con FinanceRequests (si no vale, `AppError("VALIDATION")` y 400) y que su id sea el de la URL y, dentro de `unitOfWork.Run` con el bloqueo `finance`, comprueba la categoría y conserva el vínculo del ticket que ya tuviera. Otro guardado a la vez espera a que este termine.
4. IFinanceStore.UpsertMovement (puerto), que implementa `backend/src/CuentasClaras.Infrastructure/Finance/MySqlFinanceStore.cs`: `UPDATE movements SET …` y, si no existía, `INSERT`, con parámetros y con la conexión de la transacción.
5. De vuelta, `{ ok: true, data: … }`. Cualquier error acaba en `backend/src/CuentasClaras.Api/Common/ApiResponse.cs` como `{ ok: false, error: { code, message } }`, en español; las restricciones de MySQL, como el 409 de siempre.

## Cómo se hablan los módulos

En Compras, la web pide a Tickets una lectura sin persistencia. Al confirmar, envía a Finance la identidad del origen y los datos del gasto según los [contratos privados](api.md#índice-de-rutas). Finance escribe el movimiento y el vínculo en una sola transacción bajo el bloqueo `finance`.

Un módulo no usa otro: Tickets no conoce Finance ni Finance a Tickets. Lo que pasa de uno a otro (la huella del origen y el `importId`) va por la web, en los cuerpos de la API. Ningún proyecto depende de otro en círculo.

## Transacciones

- `IUnitOfWork.Run(work, lockName?)` (`backend/src/CuentasClaras.Application/Common/Ports.cs`), implementado por `backend/src/CuentasClaras.Infrastructure/Common/MySql/MySqlUnitOfWork.cs`. Cada caso de uso que escribe es una sola transacción: o se guarda todo o nada.
- **Una conexión por operación**, de principio a fin, que se confirma cuando termina `work`. Dentro, las consultas van en serie: una conexión no admite dos a la vez.
- **Anidadas**: una llamada dentro de otra (un caso de uso que llama a otro) se une a la transacción de fuera, con un savepoint propio: si falla y quien la llama lo captura, solo se deshace lo de dentro.
- **Bloqueos explícitos**, siempre lo primero, porque con REPEATABLE READ la primera lectura normal fija lo que verá la transacción:
  - LockName finance: la fila del hogar de la operación en `households` (`SELECT id FROM households WHERE id = ? FOR UPDATE`), en todo lo que escribe finanzas. Dos escrituras del mismo hogar van en serie y dos hogares no se esperan. Generar vencimientos desde dos conexiones a la vez da `[0, 2]`, sin 409. Sin hogar abierto, o si su fila no existe, falla en vez de seguir sin bloquear.
  - El hogar de la operación es `HouseholdScope` (`backend/src/CuentasClaras.Application/Common/HouseholdScope.cs`): lo abre el transporte (ApiRouter, en las rutas con sesión) y lo leen la unidad de trabajo y MySqlFinanceStore, que filtra cada SELECT, UPDATE y DELETE por `household_id` y lo escribe en cada INSERT. Sin hogar, el almacén falla en vez de leer o escribir «todo». ApiRouter lo abre con un hogar de la cuenta de la sesión, nunca con uno que mande el cliente.
  - Cómo se resuelve el espacio: ApiRouter lee la cabecera `X-Cuentas-Espacio` (solo en las rutas con sesión, después del 401) y llama a OpenSpace (`backend/src/CuentasClaras.Application/Auth/OpenSpace.cs`). Sin cabecera, o vacía, es `hogar`: el hogar compartido de la sesión (SessionInfo.HouseholdId). Con `personal`, el hogar personal de la cuenta (`users.personal_household_id`). Otro valor da 400 «El espacio no es válido.». HouseholdScope guarda el hogar abierto, su `Space` y el `Other` (el otro hogar de la cuenta), que en las rutas con sesión nunca es null: la primera petición con sesión de la cuenta, sea del espacio que sea, crea su hogar personal con sus 27 categorías (bloquea la fila del hogar compartido y la cuenta, vuelve a leer y lo crea; las demás peticiones solo lo leen). Las rutas `/api/hogar*` trabajan siempre en el hogar compartido de la sesión, con cualquier espacio: usan `ApiRequest.Session` y sus escrituras bloquean esa fila (no la de HouseholdScope).
  - Las filas que se van a cambiar, cuando hace falta, con `SELECT … FOR UPDATE` en orden de id: por ejemplo, la compra de un gasto al revisar su detalle.
  - Las filas `finance` y `tickets` de `app_locks` ya no se usan (la de `tickets` era de la Despensa retirada): siguen en la base.
  - Las cuentas (módulo Auth) bloquean siempre en el mismo orden global: **hogar → cuenta → token → sesiones**. Una operación puede saltarse niveles, pero nunca volver atrás. Cuando el token dice qué bloquear antes que él (la cuenta de un enlace de recuperación, el hogar de una invitación), se lee sin bloquear y fuera de la transacción, se bloquea lo de antes y después el token, que se vuelve a comprobar. Así usar un enlace mientras se pide otro, o aceptar una invitación mientras se quita a alguien del mismo hogar, no se interbloquean. El detalle por caso de uso está en el AGENTS.md de Auth.
  - Un bloqueo se suelta al confirmar o deshacer.
- **Interbloqueo** (1213): InnoDB ya ha deshecho todo, y la unidad de trabajo repite la operación completa una sola vez, con otra conexión.
- Lo que garantiza la base de datos: claves foráneas, CHECK, el índice único de vencimientos y la huella única del origen de las compras (`docs/base-de-datos.md`). Sus errores son el 409 genérico (MySqlErrors.IsConstraintViolation).

## Raíz de composición

- `backend/src/CuentasClaras.Api/Program.cs`: lee la configuración del entorno (y del `.env` solo con `--env-file-if-exists=.env`) y arranca el host.
- `backend/src/CuentasClaras.Api/Composition/ApiHost.cs` (CreateConfigured): si CUENTAS_CODIGO sigue en el entorno, solo avisa de que ya no se usa; sin `CUENTAS_DB_USER` arranca sin cuentas ni datos (la salud responde 500). Con él, abre MySQL, aplica las migraciones de `database/mysql/` (incrustadas), siembra una base nueva y compone los módulos a mano (MapModules): la unidad de trabajo, los almacenes MySQL, los casos de uso y el lector del OCR, que cierra al pararse. Si MySQL no responde, rechaza el usuario o la base no existe, no arranca y explica en español qué revisar, sin la contraseña.
- ApiRouter ordena el transporte: el lector JSON (30 MiB para la lectura de tickets, 20 MiB en lo demás, contados descomprimidos), `no-store`, la salud y el acceso, que son públicos, la sesión y las privadas (finanzas y lectura de tickets de Compras), y las desconocidas (401 sin sesión, 404 con ella). El proxy solo es de confianza desde loopback.
- Lo que las pruebas pueden sustituir: el reloj y los ids (`ApiHost.CreateWithDatabase`), la comprobación del almacenamiento y el lector de tickets (`docs/pruebas.md`).

## Recetas

**Añadir un caso de uso** (por ejemplo, «Archivar una categoría»):
1. Una clase en `backend/src/CuentasClaras.Application/<Módulo>/`, con sus puertos en el constructor, un `Handle` que valida el cuerpo (JsonElement) con el validador del módulo y un `Execute` que hace todo dentro de `unitOfWork.Run`. Las comprobaciones lanzan `AppError` con un mensaje en español. Si escribe, decide su bloqueo («Transacciones», arriba).
2. Si necesita algo nuevo del almacenamiento, añádelo al puerto del módulo (devuelve Task) y al adaptador MySQL de Infrastructure.
3. Créalo en MapModules (`ApiHost.cs`) y pásalo a las rutas del módulo.
4. Añade una fila a la tabla «Casos de uso y rutas» del AGENTS.md del módulo (`tests/docs.test.ts` lo comprueba) y sus pruebas.

**Añadir una ruta**: en `backend/src/CuentasClaras.Api/<Módulo>/`, con `routes.Map(método, patrón, acceso, …)`: lee la petición, llama a un caso de uso y responde con `ApiResponse.Data`. Sin SQL ni reglas en la ruta. Si es financiera, con `RouteAccess.Session`. Documéntala en el AGENTS.md del módulo, en `docs/api.md` y, si la usa la web, en el cliente de su feature (`api.ts`); HttpContractTests comprueba el inventario de rutas.

**Añadir un adaptador** (otro lector de tickets, por ejemplo): una clase en `backend/src/CuentasClaras.Infrastructure/<Módulo>/` que implemente el puerto. La composición decide cuál se usa.

**Una regla que también usa la web**: en `shared/` y en C# a la vez, con su corpus (`shared/AGENTS.md`).

## El código TypeScript

| Código en… | Puede importar | No puede importar |
| --- | --- | --- |
| `shared/` | solo `shared/` | la web, MySQL, Tesseract, React ni `node:*`, ni usar `Buffer` o `process` |
| `ocr/` | su carpeta, `shared/` y librerías (tesseract.js, `node:*`) | `tools/` y la web; desde fuera solo se importa `ocr/index.ts` |
| `tools/banco-tickets/` | su carpeta, `shared/`, `ocr/index.ts` (el lector real) y librerías; su página, además, `src/features/tickets/ticketImages.ts` | lo demás del servidor y de la web: mide el mismo camino que la app |
| `src/` | lo de la web y `shared/` | nada de `ocr/` |

Los tests (`*.test.ts`) y `shared/testing/` quedan fuera de estas reglas. Las de la web están en `docs/frontend.md`. `tests/architecture.test.ts` comprueba además que Express, el importador y el esquema SQLite no vuelven, y que mysql2 solo lo usan los ayudantes de los e2e, como dependencia de desarrollo.

## Estructura del repositorio

```
backend/
├── CuentasClaras.slnx
├── src/CuentasClaras.{Domain,Application,Infrastructure,Api}/   cada uno con Auth · Common · Finance · Health · Tickets
└── tests/CuentasClaras.Tests/
database/mysql/                    schema_migrations.sql y migrations/005…
ocr/                               el OCR de los tickets (lo lanza .NET como proceso Node)
shared/{common,finance,tickets,testing}/
src/
├── main.tsx · Root.tsx · App.tsx · GuestApp.tsx · styles.css
├── api/ · ui/ · features/{auth,finance,tickets}/ · test/setup.ts
tools/banco-tickets/               el banco de medida de la lectura de tickets
fixtures/                          tickets de prueba y los corpus de la migración
tests/                             architecture.test.ts, docs.test.ts y los corpus en TypeScript
e2e/                               pruebas en el navegador (Playwright, contra .NET)
server/data/                       los datos de antes de MySQL (fuera de git; no se lee)
docs/ · ejemplo/ · public/
```
