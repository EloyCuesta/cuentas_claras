# Arquitectura

Cuentas claras es una web (React, en `src/`) que habla por HTTP con una API .NET (ASP.NET Core sobre MySQL, en `backend/`). La lógica pura que necesita la web está en TypeScript (`shared/`), y la del servidor, portada a C#; las dos dan lo mismo con los corpus de `fixtures/migration/`. El OCR de los tickets es un proceso Node aparte (`ocr/`) que lanza .NET. La web está organizada por funcionalidades ([frontend](frontend.md)).

Este documento cuenta cómo funciona hoy. Las capas, los proyectos y los límites entre módulos de .NET, con sus razones, están en [la arquitectura de la migración](migration/ARCHITECTURE.md), y lo de cada módulo, en su AGENTS.md (`backend/AGENTS.md` los enlaza). Express sigue en `server/` como vuelta atrás hasta RET-04 (abajo, «Express, hasta RET-04»).

## Vista general

```
navegador ── src/ (features: auth · finance · pantry · tickets) ──┐
                                                                   │ /api (JSON, cookie de sesión)
backend/src/CuentasClaras.Api                                      ▼
   Program → ApiHost (composición a mano) → ApiRouter: JSON, no-store, salud y acceso, rutas públicas, sesión, rutas privadas
   Api/<Módulo>/…Routes ─▶ Application/<Módulo> (casos de uso, puertos) ─▶ Domain/<Módulo> (reglas puras)
                                     │ puertos
                                     ▼
   Infrastructure/<Módulo> · Common/MySql (implementan los puertos) ── MySQL (database/mysql/)
                         └─ Tickets/NodeTicketReader ── node ocr/ocrWorker.ts (Tesseract, local)
shared/          lógica pura en TypeScript: common · finance · pantry · tickets (la usa la web)
tools/           fuera de la app: el banco de los tickets, y el esquema SQLite y el importador (hasta RET-04)
```

Los módulos son Auth, Health, Finance, Pantry y Tickets, cada uno con una carpeta en cada proyecto que lo necesita. Las reglas de dependencia entre proyectos y módulos las vigila `backend/tests/CuentasClaras.Tests/ArchitectureTests.cs`; las del código TypeScript, `tests/architecture.test.ts`.

## Una petición de principio a fin

`POST /api/despensa/productos/:id/ajustar` con `{ delta: 0.5 }`, el botón + de un producto que se cuenta:

1. `backend/src/CuentasClaras.Api/Composition/ApiRouter.cs`: lee el cuerpo con sus límites (`backend/src/CuentasClaras.Api/Common/JsonBody.cs`), pone `Cache-Control: no-store`, busca la ruta en la tabla y, como es pública, no pide sesión.
2. `backend/src/CuentasClaras.Api/Pantry/PantryRoutes.cs`: pasa el id y el cuerpo (JsonElement) al caso de uso y responde con `ApiResponse.Data`. Sin SQL ni reglas.
3. AdjustItem (`backend/src/CuentasClaras.Application/Pantry/PurchaseUseCases.cs`): valida el cuerpo con PantryRequests (si no vale, `AppError("VALIDATION")` y 400) y, dentro de `unitOfWork.Run`, bloquea el producto (`LockItems`, `SELECT … FOR UPDATE`), comprueba que existe (404 si no), calcula la cantidad nueva sobre la del servidor con PantryRules y la guarda. Otro + a la vez espera a que este termine y suma sobre su resultado.
4. IPantryStore.SetQuantity (puerto), que implementa `backend/src/CuentasClaras.Infrastructure/Pantry/MySqlPantryStore.cs`: `UPDATE pantry_items SET quantity = ?, version = version + 1 …`, con parámetros y con la conexión de la transacción.
5. De vuelta, `{ ok: true, data: … }`. Cualquier error acaba en `backend/src/CuentasClaras.Api/Common/ApiResponse.cs` como `{ ok: false, error: { code, message } }`, en español; las restricciones de MySQL, como el 409 de siempre.

## Cómo se hablan los módulos

Un módulo no usa el interior de otro. Tickets necesita la despensa: usa sus contratos de aplicación (`backend/src/CuentasClaras.Application/Pantry/Contracts/PantryContracts.cs`), IPantryCatalog (bloquear, leer y crear productos, y aplicar lo que deja un ticket), que implementa PantryCatalog con los mismos casos de uso de la despensa. Así, guardar un ticket bloquea y cambia los productos, y crea los nuevos con CreateItem, con sus mismas comprobaciones, dentro de la transacción del ticket.

En sentido contrario, la actividad de la despensa necesita las compras de los tickets sin conocer su dominio: el contrato IPantryPurchaseHistory lo implementa Tickets en Infrastructure (MySqlTicketPurchaseHistory), y la composición se lo pasa a la despensa. Ningún proyecto depende de otro en círculo.

## Transacciones

- `IUnitOfWork.Run(work, lockName?)` (`backend/src/CuentasClaras.Application/Common/Ports.cs`), implementado por `backend/src/CuentasClaras.Infrastructure/Common/MySql/MySqlUnitOfWork.cs`. Cada caso de uso que escribe es una sola transacción: o se guarda todo o nada.
- **Una conexión por operación**, de principio a fin, que se confirma cuando termina `work`. Dentro, las consultas van en serie: una conexión no admite dos a la vez.
- **Anidadas**: una llamada dentro de otra (un caso de uso que llama a otro, o Tickets → IPantryCatalog) se une a la transacción de fuera, con un savepoint propio: si falla y quien la llama lo captura, solo se deshace lo de dentro.
- **Bloqueos explícitos**, siempre lo primero, porque con REPEATABLE READ la primera lectura normal fija lo que verá la transacción:
  - LockName finance: la fila `finance` de `app_locks` con `SELECT … FOR UPDATE`, en todo lo que escribe finanzas. Generar vencimientos desde dos conexiones a la vez da `[0, 2]`, sin 409.
  - LockName tickets: guardar, reasociar y borrar tickets. El duplicado y el posible duplicado se comprueban dentro; el OCR, fuera.
  - Los productos que se van a cambiar (+ y −, editar, borrar, revisiones, comprar, deshacer y los efectos de un ticket), con `SELECT … FOR UPDATE` en orden de id.
  - Un bloqueo se suelta al confirmar o deshacer.
- **Interbloqueo** (1213): InnoDB ya ha deshecho todo, y la unidad de trabajo repite la operación completa una sola vez, con otra conexión.
- Lo que garantiza la base de datos: claves foráneas, CHECK, el índice único de vencimientos y la huella única de los tickets (`docs/base-de-datos.md`). Sus errores son el 409 genérico (MySqlErrors.IsConstraintViolation).

## Raíz de composición

- `backend/src/CuentasClaras.Api/Program.cs`: lee la configuración del entorno (y del `.env` solo con `--env-file-if-exists=.env`) y arranca el host.
- `backend/src/CuentasClaras.Api/Composition/ApiHost.cs` (CreateConfigured): comprueba el código **antes** de las `CUENTAS_DB_*` y de conectar con MySQL; sin `CUENTAS_DB_USER` arranca solo con el acceso. Con él, abre MySQL, aplica las migraciones de `database/mysql/` (incrustadas), siembra una base nueva y compone los módulos a mano (MapModules): la unidad de trabajo, los almacenes MySQL, los casos de uso y el lector del OCR, que cierra al pararse. Si MySQL no responde, rechaza el usuario o la base no existe, no arranca y explica en español qué revisar, sin la contraseña.
- ApiRouter ordena el transporte: el lector JSON (30 MiB para la lectura de tickets, 20 MiB en lo demás, contados descomprimidos), `no-store`, la salud y el acceso, las rutas públicas (despensa y tickets), la sesión y las privadas (finanzas), y las desconocidas (401 sin sesión, 404 con ella). El proxy solo es de confianza desde loopback.
- Lo que las pruebas pueden sustituir: el reloj y los ids (`ApiHost.CreateWithDatabase`), la comprobación del almacenamiento y el lector de tickets (`docs/pruebas.md`).

## Recetas

**Añadir un caso de uso** (por ejemplo, «Vaciar la despensa de una persona»):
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
| `shared/` | solo `shared/` | servidor, web, Express, MySQL, Tesseract, React ni `node:*`, ni usar `Buffer` o `process` |
| `ocr/` | su carpeta, `shared/` y librerías (tesseract.js, `node:*`) | `server/`, `tools/` y la web; desde fuera solo se importa `ocr/index.ts` |
| `tools/banco-tickets/` | su carpeta, `shared/`, `ocr/index.ts` (el lector real) y librerías; su página, además, `src/features/tickets/ticketImages.ts` | lo demás del servidor y de la web: mide el mismo camino que la app |
| `src/` | lo de la web y `shared/` | nada de `server/` ni de `ocr/` |
| `e2e/` y `tests/` | lo que prueban, menos `server/` (desde RET-02) | `server/` |

Los tests (`*.test.ts`), `server/common/testing/` y `shared/testing/` quedan fuera de estas reglas. Las de la web están en `docs/frontend.md`.

## Express, hasta RET-04

Express (`server/`) se conserva como vuelta atrás (`npm run dev:express`) hasta que RET-04 lo quite; después, la etiqueta git `express-final`. Atiende las mismas rutas con las mismas reglas que .NET, sobre la misma base. Cada módulo de `server/modules/` tiene `index.ts` (su API pública), domain/ (reglas puras que solo usa el servidor), application/ (un archivo por caso de uso, `queries.ts` y `ports.ts`) y adapters/ (http/, los routers; mysql/, crypto/ y memory/, los puertos). `server/app.ts` compone los módulos y `server/index.ts` arranca. Sus reglas de dependencia, que vigila `tests/architecture.test.ts` mientras exista:

| Código en… | Puede importar | No puede importar |
| --- | --- | --- |
| `modules/*/domain` | `shared/` y su propio `domain` | todo lo demás |
| `modules/*/application` | su `domain`, su `application`, `shared/`, `server/common/errors.ts` y `server/common/ports.ts` | adaptadores, `server/common/http`, `server/common/mysql`, Express, mysql2, tesseract.js y `node:*` (ni `Buffer` ni `process`) |
| `modules/*/adapters/<tecnología>` | su `application`, su `domain`, su propia carpeta, `shared/`, `server/common/`, `ocr/index.ts` y librerías | otros módulos y otros adaptadores |
| `modules/*/index.ts` | todo su módulo, `server/common/`, `shared/`, `ocr/index.ts` y librerías | de otro módulo, más que su `index.ts` |
| `server/common/` | `server/common/`, `shared/` y librerías | módulos y `server/app.ts` |
| todo `server/` | lo de arriba | `tools/` y better-sqlite3 |
| `tools/sqlite/` | librerías (better-sqlite3), `shared/` y su propia carpeta | lo demás, también `server/` |
| `tools/importer/` | su carpeta, `tools/sqlite/`, `server/common/`, `shared/` y librerías | los módulos y `server/app.ts` |
| `server/app.ts` · `server/index.ts` | el `index.ts` de cada módulo y `server/common/` | el interior de los módulos |

`tests/architecture.test.ts` comprueba además que los puertos que implementa un adaptador MySQL de Express devuelven Promise, y que better-sqlite3 solo se importa en `tools/` y es una dependencia de desarrollo. Su unidad de trabajo (`server/common/mysql/MysqlUnitOfWork.ts`) hace lo mismo que la de .NET («Transacciones»), con AsyncLocalStorage para encontrar la conexión.

## Estructura del repositorio

```
backend/
├── CuentasClaras.slnx
├── src/CuentasClaras.{Domain,Application,Infrastructure,Api}/   cada uno con Auth · Common · Finance · Health · Pantry · Tickets
└── tests/CuentasClaras.Tests/
database/mysql/                    schema_migrations.sql y migrations/005…
ocr/                               el OCR de los tickets (lo lanza .NET como proceso Node)
shared/{common,finance,pantry,tickets,testing}/
src/
├── main.tsx · Root.tsx · App.tsx · GuestApp.tsx · styles.css
├── api/ · ui/ · features/{auth,finance,pantry,tickets}/ · test/setup.ts
tools/banco-tickets/               el banco de medida de la lectura de tickets
fixtures/                          tickets de prueba y los corpus de la migración
tests/                             architecture.test.ts, docs.test.ts y los corpus en TypeScript
e2e/                               pruebas en el navegador (Playwright, contra .NET)
server/ · tools/sqlite/ · tools/importer/   Express, el esquema SQLite y el importador, hasta RET-04
docs/ · ejemplo/ · public/
```
