# Módulo Pantry (.NET) — Despensa

> Lee antes: /AGENTS.md, `backend/AGENTS.md` y `shared/AGENTS.md` (las reglas de la despensa también están en TypeScript, para la web). Depende de: nada (solo Common). Lo usan: Tickets, a través de sus contratos (`backend/src/CuentasClaras.Application/Pantry/Contracts/PantryContracts.cs`), y la composición, que registra sus rutas.

## Qué hace
Lo que se compra en casa, separado por persona: las personas, los productos (por compras o contando), las revisiones («Queda», «Queda poco», «Se acabó», «Lo he comprado»), el presupuesto, el día del repaso de la semana, «Marcar todo como comprado» con su «Deshacer» y la actividad (compras de los tickets y revisiones) con la que la web calcula el ritmo.

## Acceso
Público a propósito (`RouteAccess.Public`): lo usa cualquiera de casa, sepa o no el código. Nunca devuelve datos financieros, y las copias y la importación financieras no lo tocan.

## API pública
| Capa | Carpeta | Qué hay |
| --- | --- | --- |
| Domain | `backend/src/CuentasClaras.Domain/Pantry/` | Tipos y reglas puras (PantryRules: cantidades, milésimas, pasos de + y −, orden de las listas) |
| Application | esta carpeta | Los casos de uso (`PeopleUseCases.cs`, `ItemUseCases.cs`, `PurchaseUseCases.cs`, `ReviewUseCases.cs`), las consultas (PantryQueries, PantryActivityQueries), la validación de los cuerpos (PantryRequests), las vistas (PantryViews) y el puerto (`PantryPorts.cs`) |
| Application, contratos | `backend/src/CuentasClaras.Application/Pantry/Contracts/` | Lo único que puede usar Tickets: IPantryCatalog (lo implementa PantryCatalog) e IPantryPurchaseHistory (lo implementa Tickets en Infrastructure) |
| Infrastructure | `backend/src/CuentasClaras.Infrastructure/Pantry/` | MySqlPantryStore |
| Api | `backend/src/CuentasClaras.Api/Pantry/` | PantryRoutes |

## Casos de uso y rutas
Todas bajo /api/despensa. Los ids que no existen dan 404 sin cambiar nada.

| Ruta | Caso de uso | Cuerpo → respuesta | Errores |
| --- | --- | --- | --- |
| GET /personas | PantryQueries (ListPeople) | → personas, por nombre | — |
| POST /personas | CreatePerson | `{ name }` → 201 y la persona | 400 |
| PUT /personas/:id | RenamePerson | `{ name }` → la persona | 400 · 404 |
| DELETE /personas/:id | DeletePerson | → `null` | 404 · 409 si tiene productos |
| GET /productos | PantryQueries (ListItems) | → productos, por frecuencia y nombre | — |
| POST /productos | CreateItem | PantryItemInput → 201 y el producto (id, versión 1 y fechas del servidor) | 400, también si el dueño no existe |
| PUT /productos/:id | UpdateItem | PantryItemInput y `expectedVersion` → el producto (versión + 1) | 400 (también sin `expectedVersion`) · 404 · 409 «Este producto ha cambiado desde que lo abriste…» |
| POST /productos/:id/ajustar | AdjustItem | `{ delta }` → el producto | 400 (delta 0, decimales en unidades enteras) · 404 |
| POST /productos/:id/revision | AddEvent | `{ kind, date }` → 201 y la revisión | 400 · 404 |
| DELETE /revisiones/:id | DeleteEvent | → `null` | 404 |
| DELETE /productos/:id | DeleteItem | → `null` | 404 |
| GET /presupuesto | PantryActivityQueries (Settings) | → `{ monthlyBudgetCents, lastReviewDate }` | — |
| PUT /presupuesto | SetBudget | `{ monthlyBudgetCents }` (número o `null`; 0 es un presupuesto) → ajustes | 400 |
| PUT /repaso | SetReviewDate | `{ date }` → ajustes | 400 |
| POST /comprado | MarkPurchased (con AddEvent) | `{ ids, date }` → `{ changes, items }` | 400 · 404 (no cambia nada) |
| POST /comprado/deshacer | UndoPurchase | `{ changes }` → productos | 400 · 409 si algo cambió después |
| GET /actividad?hoy= | PantryActivityQueries (Activity) | → `{ purchases, events }` de los últimos 400 días | — |
| (desde Tickets) | PantryCatalog, con CreateItem y ApplyTicketPurchase | bloquear, leer y crear productos, y el precio y la cantidad que deja un ticket | 404 |

## Puertos
| Puerto | Para qué | Adaptador real | En las pruebas |
| --- | --- | --- | --- |
| IPantryStore (`PantryPorts.cs`) | Guardar, leer y bloquear personas, productos, revisiones y ajustes | MySqlPantryStore | una base MySQL `cuentas_test_*` (`backend/tests/CuentasClaras.Tests/TestApi.cs`) |
| IPantryPurchaseHistory (contrato) | Las compras de los tickets para la actividad | MySqlTicketPurchaseHistory, en `backend/src/CuentasClaras.Infrastructure/Tickets/` | tickets sembrados por SQL |
| IClock, IIdGenerator, IUnitOfWork (comunes) | Fechas (y la de reserva si falta `hoy`), ids y transacciones | SystemClock, UuidGenerator y MySqlUnitOfWork | reloj e ids fijos |

## Reglas que no se rompen
- Los botones + y − suman o restan sobre el valor actual del servidor y nunca bajan de cero. Solo `g`, `kg`, `ml` y `l` admiten decimales (hasta 3).
- Cada escritura en un producto sube su `version`. «Deshacer» la compara y responde 409 si algo cambió; entonces no toca nada.
- Editar exige `expectedVersion` (PAN-01): un entero seguro desde 1, validado con el resto del cuerpo antes de buscar el producto. UpdateItem bloquea el producto y comprueba en este orden: 404, 409 si la versión ya no es esa (sin escribir nada) y el dueño. Dos ediciones a la vez: una guarda y la otra recibe 409.
- Comprar nunca reduce lo que hay: los que ya tienen su objetivo (o más) se quedan igual.
- Una persona con productos no se borra (409), y la base de datos lo impide también (ON DELETE RESTRICT).
- Los ids y las fechas los pone el servidor. La fecha de hoy la manda el navegador; el servidor usa la suya solo si falta o no vale.
- Precios en céntimos enteros: `null` es desconocido y 0 es gratis.
- Cada operación que escribe es una sola transacción, anidada dentro de la de Tickets cuando la llama Tickets.
- Lo que cambia productos que ya existen (+ y −, editar, borrar, revisiones, comprar, deshacer y lo que deja un ticket) los bloquea antes de leer nada: `SELECT … FOR UPDATE` en orden de id. Dos + a la vez desde dos móviles suman los dos.
- Domain.Pantry no conoce los tickets; la actividad recibe sus compras por IPantryPurchaseHistory (ArchitectureTests).

## Datos
- `pantry_people`, la persona de cada apartado.
- `pantry_items`: `owner_id` es NULL para Compartido; `tracking` vale `compras` o `cantidad`; `version` sube en cada escritura. `quantity` y `target` son `DECIMAL(10,3)`, leídos y escritos como texto decimal exacto.
- `pantry_events`, las revisiones, que se borran con su producto.
- `pantry_settings`, una sola fila, con `monthly_budget_cents` y `last_review_date`.

Son de `database/mysql/migrations/005-esquema-inicial.sql`: ver `docs/base-de-datos.md`.

## Pruebas
- `backend/tests/CuentasClaras.Tests/PantryHttpTests.cs` (MySql): personas y productos como invitado, la edición con `expectedVersion` (400, 404 antes que 409, 409 sin escribir), dos conexiones editando el mismo producto e IPantryCatalog dentro de una transacción de tickets.
- `backend/tests/CuentasClaras.Tests/PantryPurchaseHttpTests.cs` (MySql): + y − (diez a la vez desde dos conexiones), comprar, deshacer (y un deshacer a la vez que un +) y lo que deja un ticket.
- `backend/tests/CuentasClaras.Tests/PantryReviewHttpTests.cs` (MySql): revisiones, presupuesto, repaso y la actividad (ventana de 400 días, orden, líneas que no cuentan y el `hoy` que no vale).
- `backend/tests/CuentasClaras.Tests/PantryRulesCorpusTests.cs`: la validación, las cantidades y el orden de las listas dan exactamente `fixtures/migration/rules-pantry.json`.
- `fixtures/migration/http-pantry.json`, en HttpContractTests. La web y sus e2e (e2e/despensa.spec.ts) se retiraron el 16 de diciembre de 2026.

## Trampas y decisiones
- MarkPurchased apunta las compras con AddEvent, en una transacción anidada.
- Con REPEATABLE READ, la primera lectura normal fija lo que ve la transacción: por eso el bloqueo de los productos va antes que cualquier lectura. Un bloqueo tardío no vería lo que otro confirmó antes (`backend/tests/CuentasClaras.Tests/MySqlUnitOfWorkTests.cs`).
- Las revisiones salen por fecha, momento e id.
- Las listas se ordenan con localeCompare('es') de JavaScript: JsCollator (`backend/src/CuentasClaras.Domain/Common/JsCollator.cs`), con OrderBy estable.
- Un producto creado por la API sin `tracking` se sigue contando (`cantidad`); los que crean los tickets van por compras: ver `docs/decisiones.md`.

## Si cambias este módulo
- Rutas o mensajes: `docs/api.md`. La web ya no usa este módulo.
- Los contratos (`Contracts/`): también Tickets, que los usa.
- Reglas de cantidades, validación u orden: también `shared/pantry/` (la web) y el corpus `fixtures/migration/rules-pantry.json` con `tests/generatePantryRules.ts`.
