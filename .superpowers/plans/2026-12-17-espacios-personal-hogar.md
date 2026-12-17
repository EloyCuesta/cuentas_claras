# Espacios Personal y Hogar — plan de implementación

> **Para agentes:** SUB-SKILL OBLIGATORIA: superpowers:subagent-driven-development (recomendada) o superpowers:executing-plans, tarea a tarea. Los pasos usan casillas (`- [ ]`).

**Objetivo original:** distinguir dentro del hogar lo que es de cada persona y lo compartido, en el Resumen y en toda la app, y elegir cómo se trabaja: en cada acción o con un modo de navegación.

**Requisitos aprobados y decisiones:** los del diseño aprobado el 17 dic 2026, que se lee junto a este plan: `.superpowers/specs/2026-12-17-espacios-personal-hogar-design.md`. En resumen:
- Personal (solo tú) y Hogar (compartido, solo lo marcado a propósito).
- Selector Personal | Hogar arriba, con el campo «Espacio» en el formulario (C).
- Un hogar privado por cuenta (B).
- Quitar o Salir borran la cuenta con su Personal (1).
- Cualquier miembro puede pasar un gasto del Hogar a su Personal (1a).
- Un mismo ticket no entra en los dos espacios de una cuenta (2a).

**Arquitectura:** cada cuenta tiene un segundo hogar, `kind = 'personal'`. ApiRouter abre en HouseholdScope el hogar del espacio que pide la cabecera `X-Cuentas-Espacio`, junto con el otro hogar de la cuenta y el nombre del espacio. Finance no cambia sus consultas: solo ConfirmPurchase y el traslado miran el otro hogar. La web guarda el espacio por dispositivo, lo manda en cada petición y vuelve a montar FinanceProvider al cambiarlo.

**Stack:** ASP.NET Core 10 + MySqlConnector (SQL explícito), React + TypeScript, Vitest, xUnit, Playwright. Sin dependencias nuevas.

**Rama:** `espacios-personal-hogar`, desde `main`, sin worktree (preferencia de la persona desde el 16 dic). Aprobar este plan autoriza commits **locales** en esa rama, nunca en `main`. El diseño y el plan entran en el primer commit. Merge, push y PR, solo con permiso explícito.

## Restricciones globales
- Cabecera `X-Cuentas-Espacio` con valores exactos `personal` u `hogar`. Si falta, es `hogar`. Otro valor da 400 VALIDATION «El espacio no es válido.».
- El navegador nunca manda un id de hogar. Solo las rutas con `RouteAccess.Session` leen la cabecera. Ruling 1 del registro: ApiRouter asegura el hogar personal en la primera petición con sesión, así que `HouseholdScope.Other` nunca es null en esas rutas. Acceso y `/api/hogar*` trabajan siempre en el hogar compartido de la sesión.
- Textos exactos:
  - 409 del ticket en el otro espacio: «Este ticket ya está apuntado en tu espacio Hogar.» / «Este ticket ya está apuntado en tu espacio Personal.»
  - Aviso al quitar (sustituye al párrafo actual): «Se borrará su cuenta y sus cuentas personales. Lo del hogar se queda.»
  - Aviso al salir (sustituye al párrafo actual): «Se borrará tu cuenta y tus cuentas personales. Lo del hogar se queda.»
  - Nombres de los espacios en la interfaz: «Personal» y «Hogar».
- Migración **010**: la 009 queda reservada para la Despensa, y las migraciones publicadas no se editan.
- Toda escritura en dos hogares bloquea las dos filas de `households` en orden de id antes de leer nada.
- Los textos, roles y `data-testid` que ya existen no cambian, salvo los dos avisos. Lo nuevo se documenta en el AGENTS.md de su feature.
- Las pruebas usan solo bases `cuentas_test_*`. Nada toca `cuentas_claras` ni `server/data/`.
- Cada tarea actualiza su documentación según «Mantener la documentación» de `AGENTS.md`.

## Puntos para la revisión
1. **Dos pestañas en espacios distintos.** El aviso de cambios de una pestaña en Personal no debe recargar ni mezclar los datos de otra en Hogar. Prueba en la Tarea 6.
2. **Cuenta antigua que entra por primera vez en Personal con dos peticiones a la vez** (la web genera vencimientos y lee datos en paralelo). Se crea un solo hogar personal. Prueba en la Tarea 2.
3. **Restaurar una copia en Personal** solo sustituye Personal: el Hogar queda intacto. Prueba en la Tarea 2.
4. **Trasladar un gasto con ticket a un espacio donde ese ticket ya está.** Da 409 y no se mueve nada. Prueba en la Tarea 5.
5. **Quitar a un miembro que nunca abrió Personal** (sin hogar personal). Funciona igual que hoy. Prueba en la Tarea 3.

---

### Task 1: Migración 010 y el hogar personal en el almacén de cuentas

**Archivos:**
- Crear: `database/mysql/migrations/010-espacios.sql`
- Modificar:
  - `backend/src/CuentasClaras.Application/Auth/Ports.cs` (IAccountStore)
  - `backend/src/CuentasClaras.Infrastructure/Auth/MySqlAccountStore.cs`
  - `backend/src/CuentasClaras.Infrastructure/Common/MySql/MySqlMigrations.cs` (solo si la lista de migraciones es explícita)
- Pruebas: `backend/tests/CuentasClaras.Tests/MySqlMigrationTests.cs`, `MySqlSchemaTests.cs` y `AccountAdaptersTests.cs`
- Documentación: `docs/base-de-datos.md` (tablas `households` y `users`, el historial y la nota de que la Despensa pasa a la 011 si esta se aplica antes) y `database/mysql/AGENTS.md`.

**Interfaces que deja:**
- `households.kind VARCHAR(10) NOT NULL DEFAULT 'compartido'`, con `CHECK (kind IN ('compartido','personal'))`.
- `users.personal_household_id VARCHAR(100) NULL`, con `UNIQUE` y FK a `households(id)`.
- En `IAccountStore`:
  - `Task<string?> GetPersonalHousehold(string userId)`
  - `Task InsertPersonalHousehold(string userId, string householdId, string createdAt)`: inserta el hogar con `kind = 'personal'` y nombre `"Personal"`, y lo asigna a la cuenta.
  - `Task DeleteHousehold(string id)`

- [ ] Prueba que falla (`MySqlSchemaTests`): `Hogares_tienen_tipo_y_usuarios_hogar_personal`. Tras migrar, `households.kind` existe con valor por defecto `compartido`, `hogar-inicial` es `compartido`, `users.personal_household_id` admite NULL y es único, e insertar `kind = 'otro'` falla.
- [ ] Prueba que falla (`AccountAdaptersTests`): `Hogar_personal_se_crea_se_lee_y_se_borra`. `InsertPersonalHousehold("u1","p1",now)`, después `GetPersonalHousehold("u1") == "p1"` y la fila `p1` es `personal`. Una segunda inserción para `u1` lanza un error (UNIQUE). Tras `DeleteUser("u1")`, `DeleteHousehold("p1")` deja 0 filas.
- [ ] Ejecuta `npm run build:dotnet && npm run test:dotnet -- --filter "MySqlSchemaTests|AccountAdaptersTests"`. Las dos fallan.
- [ ] Escribe `010-espacios.sql`: solo esquema, con un comentario de cabecera como el de la 008. Implementa los tres métodos en `MySqlAccountStore`.
- [ ] Vuelve a ejecutar las dos pruebas y `MySqlMigrationTests`. Pasan todas.
- [ ] Actualiza la documentación y ejecuta `npm run check`, que queda en verde.
- [ ] Commit, con el diseño y el plan: «Espacios: migración 010 y el hogar personal de cada cuenta».

### Task 2: Resolver el espacio de cada petición

**Archivos:**
- Modificar:
  - `backend/src/CuentasClaras.Application/Common/HouseholdScope.cs`
  - `backend/src/CuentasClaras.Api/Composition/ApiRouter.cs`
  - `backend/src/CuentasClaras.Api/Composition/ApiHost.cs` (composición)
- Crear: `backend/src/CuentasClaras.Application/Auth/OpenSpace.cs`
- Pruebas: crear `backend/tests/CuentasClaras.Tests/SpaceHttpTests.cs`. Modificar `AuthTests.cs`.
- Documentación:
  - `docs/arquitectura.md` (cómo se resuelve el espacio)
  - `docs/api.md` (la cabecera)
  - `backend/src/CuentasClaras.Application/Auth/AGENTS.md` (caso de uso y tabla)
  - `docs/decisiones.md` («Los espacios Personal y Hogar»: enfoque B y por qué; la cabecera solo elige entre los dos hogares de la cuenta)
  - «Reglas que no se rompen › Acceso» de `AGENTS.md` (una línea sobre la cabecera)

**Interfaces que deja:**
- `HouseholdScope.Enter(string householdId, string space = "hogar", string? otherHouseholdId = null)`. Añade `HouseholdScope.Space` (`"hogar"` o `"personal"`) y `HouseholdScope.Other` (`string?`). Las llamadas que ya existen con un solo argumento siguen valiendo.
- `public sealed record SpaceTarget(string HouseholdId, string Space, string? OtherHouseholdId)`
- `public sealed class OpenSpace(IAccountStore accounts, IHouseholdSeed seed, IIdGenerator ids, IClock clock, IUnitOfWork unitOfWork)` con `Task<SpaceTarget> Execute(SessionInfo session, string space)`.
  - Con `"hogar"` devuelve `(session.HouseholdId, "hogar", GetPersonalHousehold(...))` sin escribir.
  - Con `"personal"`, si la cuenta no tiene hogar personal, en una transacción hace `LockUser`, vuelve a leer, `InsertPersonalHousehold` y `seed.Seed(id, now)`. Devuelve `(personalId, "personal", session.HouseholdId)`.
- ApiRouter, solo en las rutas con sesión: lee `X-Cuentas-Espacio` (vacío = `hogar`; otro valor = 400 «El espacio no es válido.»), llama a `OpenSpace` y hace `HouseholdScope.Enter(target.HouseholdId, target.Space, target.OtherHouseholdId)`. Las rutas que reciben la sesión (`/api/hogar*`) usan `session.HouseholdId` como hasta ahora: compruébalo.

- [ ] Prueba que falla (`AuthTests`): `OpenSpace_crea_un_solo_hogar_personal_con_peticiones_simultaneas`. Diez `Execute(session,"personal")` en paralelo devuelven el mismo id, hay una sola fila `kind='personal'` para la cuenta y sus 27 categorías existen una sola vez.
- [ ] Pruebas que fallan (`SpaceHttpTests`), con dos cuentas del mismo hogar, A y B:
  - `Sin_cabecera_es_el_hogar_como_antes`: un gasto creado sin cabecera aparece en `GET /api/data` con `X-Cuentas-Espacio: hogar`.
  - `Espacio_desconocido_da_400`: `X-Cuentas-Espacio: otro` da 400 VALIDATION «El espacio no es válido.».
  - `Lo_personal_no_llega_a_nadie_mas`: A crea en Personal un gasto «ALFA-PRIV» de 12345 céntimos con compra y líneas. B no ve «ALFA-PRIV» en el cuerpo de ninguna respuesta de `GET /api/data`, `/api/summary/month` y `/api/summary/year`, con ninguno de los dos espacios. Las sondas de A por id contra B responden igual que un id inexistente (como en `IsolationHttpTests`).
  - `El_total_del_hogar_no_cuenta_lo_personal`: el gasto del mes en `/api/summary/month` del Hogar no cambia tras el gasto personal de A.
  - `Restaurar_en_personal_no_toca_el_hogar`: `PUT /api/data` en Personal con una copia vacía deja intactos los datos del Hogar.
  - `Hogar_y_miembros_ignoran_la_cabecera`: `GET /api/hogar` con `personal` devuelve los mismos miembros.
- [ ] Ejecuta `npm run test:dotnet -- --filter "SpaceHttpTests|AuthTests"`. Fallan.
- [ ] Implementa `HouseholdScope`, `OpenSpace` y ApiRouter, y compón `OpenSpace` en `ApiHost`. El registro (AcceptInvitation) no crea el personal: lo crea `OpenSpace` la primera vez, y el diseño lo admite.
- [ ] Vuelve a ejecutar las pruebas y después `IsolationHttpTests`. Pasan todas.
- [ ] Documentación, `npm run check` y commit: «Espacios: el espacio de cada petición por la cabecera X-Cuentas-Espacio».

### Task 3: Borrar la cuenta con su espacio personal

**Archivos:**
- Modificar:
  - `backend/src/CuentasClaras.Application/Auth/HouseholdMembers.cs` (RemoveMember y LeaveHousehold)
  - `Ports.cs` (el puerto nuevo)
  - `backend/src/CuentasClaras.Application/Finance/FinancePorts.cs` y `backend/src/CuentasClaras.Infrastructure/Finance/MySqlFinanceStore.cs` (`EraseHousehold`)
- Crear: `backend/src/CuentasClaras.Api/Composition/HouseholdDataEraser.cs` (como `HouseholdCategorySeed.cs`)
- Pruebas: `AccountHttpTests.cs` y `MySqlFinanceStoreTests.cs`
- Documentación: el AGENTS.md de Auth (Puertos y Reglas), el de Finance (`EraseHousehold`), `docs/api.md` (DELETE miembros y salir: «borra la cuenta, su espacio personal y sus sesiones») y `docs/decisiones.md` (opción 1, sin conservar lo personal).

**Interfaces que deja:**
- En `IFinanceStore`: `Task EraseHousehold()`. Borra todas las filas de finanzas del hogar abierto (HouseholdScope), de hijas a padres: líneas, ajustes, compras, movimientos, fechas excluidas, recurrentes, subcategorías, categorías y meta.
- En Auth: `public interface IHouseholdData { Task Erase(string householdId); }`. HouseholdDataEraser entra en `HouseholdScope.Enter(householdId)` y llama a `EraseHousehold()`.
- RemoveMember y LeaveHousehold, dentro de su transacción:
  1. Leen el `personal_household_id`. Si existe, bloquean el hogar compartido y el personal en orden de id.
  2. Borran el usuario.
  3. Si había hogar personal, llaman a `Erase` y después a `DeleteHousehold`.

- [ ] Prueba que falla (`MySqlFinanceStoreTests`): `EraseHousehold_borra_solo_el_hogar_abierto`. Con dos hogares, ambos con datos en las ocho tablas, borrar uno deja el otro intacto.
- [ ] Pruebas que fallan (`AccountHttpTests`):
  - `Quitar_borra_el_espacio_personal`: B abre Personal y apunta un gasto. El titular lo quita. No queda ninguna fila con el `household_id` personal de B en ninguna tabla, ni la fila del hogar. Lo que B apuntó en el Hogar sigue ahí.
  - `Salir_borra_el_espacio_personal`: lo mismo, cuando B sale.
  - `Quitar_sin_espacio_personal_funciona_como_antes`.
- [ ] Ejecuta las pruebas, que fallan. Implementa. Vuelve a ejecutarlas, y pasan.
- [ ] Documentación, `npm run check` y commit: «Espacios: quitar o salir borra también el espacio personal».

### Task 4: El mismo ticket no entra en los dos espacios

**Archivos:** `backend/src/CuentasClaras.Application/Finance/ConfirmPurchase.cs`. Pruebas en `PurchaseHttpTests.cs`. Documentación: AGENTS.md de Finance (Reglas) y `docs/api.md` (el 409 de POST /api/compras).

**Interfaces que usa:** `HouseholdScope.Other` y `HouseholdScope.Space` (Tarea 2).

- Antes de `Confirm`, si `HouseholdScope.Other` no es null, la transacción bloquea los dos hogares en orden de id: en un `Run` sin bloqueo, un `Run(..., LockName.Finance)` anidado dentro de `HouseholdScope.Enter` por cada id ordenado.
- Después mira `FindPurchases(purchase)` en el otro hogar (dentro de `HouseholdScope.Enter(other, otherSpace, null)`). Si hay coincidencias, 409 CONFLICT «Este ticket ya está apuntado en tu espacio Hogar.» o «… Personal.», según el espacio del otro hogar.
- El reintento en el mismo espacio sigue devolviendo `existing`, como hoy.

- [ ] Pruebas que fallan:
  - `Ticket_en_hogar_no_se_confirma_en_personal`: 409 con el texto de Hogar. En Personal no queda ningún movimiento.
  - `Ticket_en_personal_no_se_confirma_en_hogar`: 409 con el texto de Personal.
  - `Ticket_en_el_personal_de_otro_miembro_se_acepta_en_el_hogar`: B lo tiene en su Personal y A lo confirma en el Hogar con 200 `created`.
  - `Reintento_en_el_mismo_espacio_sigue_siendo_existing`.
- [ ] Las pruebas fallan, implementa, y pasan. `npm run check`. Commit: «Espacios: el mismo ticket no entra en tus dos espacios».

### Task 5: Trasladar un gasto o ingreso a otro espacio

**Archivos:**
- Crear: `backend/src/CuentasClaras.Application/Finance/MoveMovement.cs`
- Modificar: `backend/src/CuentasClaras.Api/Finance/FinanceRoutes.cs`
- Pruebas: crear `backend/tests/CuentasClaras.Tests/MoveMovementHttpTests.cs`. Añadir la sonda de la ruta nueva en `IsolationHttpTests.cs`.
- Documentación: `docs/api.md` (la ruta, el cuerpo y los mensajes), AGENTS.md de Finance (Casos de uso y rutas) y `fixtures/migration/` solo si hay un contrato de rutas que lo exija (`HttpContractTests`).

**Interfaces que deja:** `POST /api/movements/:id/space`, con cuerpo `{ espacio: 'personal'|'hogar', categoriaId: string, revision?: number }`. Devuelve `null`.
- `espacio` igual al espacio abierto: 400 VALIDATION «El movimiento ya está en ese espacio.».
- Sin hogar personal (`Other` null) y con `espacio: 'personal'`: en la ruta, antes del caso de uso, se llama a `OpenSpace(session,"personal")` para tenerlo.
- El movimiento no existe en el espacio abierto: 404 NOT_FOUND «Ese movimiento ya no existe. Vuelve a cargar las cuentas.».
- Con `recurringId` o `installment`: 400 VALIDATION «Un pago recurrente no se puede pasar a otro espacio: créalo de nuevo en el otro.».
- Categoría: se valida en el destino con `CategoryCheck.Require(..., "El movimiento")`.
- Con compra:
  - `revision` distinta de la guardada: 409 con `UpdatePurchase.ChangedMessage`.
  - La huella ya está en el destino: 409 con el texto de la Tarea 4 del espacio de destino.
- Orden: bloquea los dos hogares en orden de id, lee y comprueba. Después `DeleteMovement` en el origen (las compras van en cascada) e `InsertMovement` + `InsertPurchase` (con su detalle y la misma revisión) en el destino, con el mismo id, la nueva categoría y `updatedAt = now`.

- [ ] Pruebas que fallan:
  - `Traslada_un_gasto_con_su_compra_y_lineas_de_hogar_a_personal`
  - `Traslada_de_personal_a_hogar`
  - `Mismo_espacio_da_400`
  - `Recurrente_da_400`
  - `Categoria_del_origen_no_vale_en_el_destino`
  - `Revision_antigua_da_409_y_no_mueve_nada`
  - `Ticket_ya_en_destino_da_409_y_no_mueve_nada`
  - `Movimiento_de_otro_miembro_en_su_personal_da_404`
- [ ] Las pruebas fallan, implementa, y pasan. Después `IsolationHttpTests` y `HttpContractTests`. `npm run check`. Commit: «Espacios: pasar un gasto o ingreso al otro espacio».

### Task 6: La web — el espacio, el selector y las pestañas

**Archivos:**
- Crear:
  - `src/api/space.ts`
  - `src/api/space.test.ts`
  - `src/features/finance/components/SpaceSwitch.tsx`
- Modificar:
  - `src/api/client.ts`
  - `src/features/finance/ApiFinanceRepository.ts`
  - `src/features/finance/FinanceProvider.tsx` (vencimientos en los dos espacios)
  - `src/features/finance/tabSync.ts` y su test, si existe
  - `src/AdminApp.tsx` o `src/App.tsx` (remontar con `key={space}` y colocar el selector en `shell__side`)
  - `src/features/finance/index.ts` y `src/styles.css`
- Diseño visual: `disenador-producto-ui` decide el aspecto del selector y el distintivo del espacio (`data-espacio` en el contenedor del shell), en claro y oscuro, en escritorio y en móvil, dentro de la identidad «Ticket».
- Documentación: `src/AGENTS.md` (space.ts), `docs/frontend.md` (estado del espacio) y `src/features/finance/AGENTS.md` (SpaceSwitch: textos y roles).

**Interfaces que deja:**
- `space.ts`:
  - `export type Space = 'personal' | 'hogar'`
  - `getSpace(): Space`: lee `localStorage['cuentas-espacio']`. Si falta o no vale, `'hogar'`.
  - `setSpace(space: Space): void`
  - `otherSpace(space: Space): Space`
  - `useSpace(): Space`, con `useSyncExternalStore`
  - `spaceLabel(space: Space): 'Personal' | 'Hogar'`
- `apiRequest(method, path, body?, options?: { space?: Space })` manda siempre `X-Cuentas-Espacio: options?.space ?? getSpace()`.
- `new ApiFinanceRepository(space?: Space)`: todas sus peticiones llevan ese espacio. Sin él, el de `getSpace()`.
- `openApp` genera vencimientos con el repositorio del espacio abierto y con `new ApiFinanceRepository(otherSpace(space))`, y lee solo el abierto.
- `notifyOtherTabs(space: Space)` y `onOtherTabChange(listener: () => void, space: Space)`: el mensaje es `{ type: 'changed', space }` y solo avisa a las pestañas del mismo espacio.
- SpaceSwitch: `role="radiogroup"`, `aria-label="Espacio"`, dos `role="radio"` «Personal» y «Hogar», `data-testid="selector-espacio"`. Al elegir uno, `setSpace`.

- [ ] Pruebas que fallan (`space.test.ts`, Vitest):
  - `getSpace_es_hogar_sin_nada_guardado_o_con_un_valor_raro`
  - `setSpace_guarda_y_avisa_a_quien_escucha`
  - `apiRequest_manda_la_cabecera_del_espacio` (con `fetch` simulado, comprueba `X-Cuentas-Espacio: personal` tras `setSpace('personal')`, y la de `options.space` cuando se pasa)
- [ ] Prueba que falla (tabSync): `un_aviso_de_personal_no_recarga_una_pestaña_de_hogar`.
- [ ] Ejecuta `npx vitest run src/api src/features/finance/tabSync`. Fallan.
- [ ] Implementa. El selector va en el shell, visible en escritorio y en móvil.
- [ ] Ejecuta `npm run check`, que queda en verde. Si `medidas-interfaz.spec.ts` mide el shell, ejecuta también `npx playwright test --config playwright.dotnet.config.ts e2e/app.spec.ts e2e/medidas-interfaz.spec.ts`. Los e2e anteriores deben pasar sin tocarlos, porque el espacio por defecto es Hogar.
- [ ] Commit: «Espacios: el selector Personal | Hogar en la web».

### Task 7: El campo «Espacio» del formulario, los ajustes y los avisos

**Archivos:**
- Modificar:
  - `src/features/finance/components/MovementDialog.tsx`
  - `src/features/finance/FinanceProvider.tsx` y `financeContext.ts` (acciones nuevas)
  - `src/features/finance/FinanceRepository.ts` y `ApiFinanceRepository.ts` (`moveMovement`)
  - `src/features/finance/pages/SettingsPage.tsx` (una línea sobre el espacio)
  - `src/features/auth/HouseholdPanel.tsx` (los dos avisos)
- Crear: `e2e/espacios.spec.ts`
- Modificar: los e2e que comprueban los avisos antiguos (`e2e/hogares.spec.ts`), si los comprueban
- Documentación:
  - los AGENTS.md de las features finance y auth (textos, roles y `data-testid` nuevos)
  - `docs/glosario.md` (espacio, Personal, Hogar)
  - `README.md` (cómo se usa)
  - `e2e/AGENTS.md`
  - `docs/pruebas.md` (`espacios.spec.ts`)

**Interfaces que deja:**
- `FinanceRepository.moveMovement(id: string, input: { espacio: Space; categoriaId: string; revision?: number }): Promise<void>`
- Acciones del contexto:
  - `saveMovementIn(space: Space, movement: Movement)`: si `space` es el abierto, es `saveMovement`; si no, guarda con `new ApiFinanceRepository(space)`, no lo aplica en pantalla y avisa con «Guardado en Personal.» o «Guardado en Hogar.».
  - `moveMovement(id, input)`: escribe y recarga.
  - `loadCategoriesOf(space: Space): Promise<Category[]>`: `GET /api/data` de ese espacio y sus `categories`.
- MovementDialog:
  - Un grupo de opciones «Espacio» (Personal / Hogar), `data-testid="campo-espacio"`, con el espacio abierto por defecto. Va antes de «Categoría».
  - Al cambiarlo, carga y muestra las categorías del otro espacio y vacía la categoría elegida.
  - En un movimiento nuevo, guarda con `saveMovementIn`.
  - En uno existente, cambiar el espacio guarda con `moveMovement`, con la categoría elegida y la `revision` de la compra si la tiene. No ofrece el campo en un vencimiento ni en una cuota.
- SettingsPage, encima de Copias y de Categorías: «Las copias y las categorías de esta página son de tu espacio Personal.» o «… son del espacio Hogar.»
- HouseholdPanel: los dos párrafos de aviso pasan a ser los textos exactos de las restricciones globales.
- **Interpretación de Claude, para revisar al aprobar el plan:** un ticket escaneado (PurchaseDialog) se guarda en el espacio abierto. Para tenerlo en el otro, se cambia antes el selector o se traslada después desde el gasto. No se añade el campo «Espacio» al escáner.

- [ ] e2e que fallan (`e2e/espacios.spec.ts`, escritorio y móvil):
  - `apuntar en personal no aparece en el hogar ni para otra persona`: dos cuentas del mismo hogar, como en `e2e/hogares.spec.ts`.
  - `el selector se recuerda al recargar`
  - `añadir desde hogar con el campo en personal lo guarda en personal`: aviso «Guardado en Personal.», y no aparece en el Hogar.
  - `pasar un gasto con ticket de hogar a personal`
  - `los avisos de quitar y salir hablan de las cuentas personales`
- [ ] Ejecuta `npx playwright test --config playwright.dotnet.config.ts e2e/espacios.spec.ts`. Fallan.
- [ ] Implementa. Vuelve a ejecutar los e2e, que pasan.
- [ ] Commit: «Espacios: el campo Espacio, los ajustes y los avisos».

### Task 8: Verificación final
- [ ] `npm run check`, `npm run build:dotnet && npm run test:dotnet` y `npm run test:e2e` (con `CUENTAS_E2E_CHANNEL=chrome` si no hay Chromium). Todo en verde, con al menos los tests de antes más los nuevos. Anota los números en el registro.
- [ ] Revisión independiente de toda la rama (requesting-code-review) y `verificador-calidad` sobre los recorridos de las Tareas 6 y 7.
- [ ] Comprueba que la documentación coincide con el código (`tests/docs.test.ts` en verde y la tabla de «Mantener la documentación» repasada).
- [ ] Recuerda a la persona que la 010 nunca se ha probado sobre una copia de sus datos: antes del primer arranque, el `mysqldump` del README.
- [ ] finishing-a-development-branch: presentar las opciones y esperar.
