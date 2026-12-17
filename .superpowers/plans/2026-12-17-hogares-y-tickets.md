# Hogares con cuentas de usuario y del ticket a Productos — plan de implementación

> **Para quien ejecute:** usa superpowers:subagent-driven-development (un único implementador, `general-purpose`) con superpowers:test-driven-development. Los pasos llevan casillas (`- [ ]`). Recuerda al implementador «Mantener la documentación» de `AGENTS.md`: la documentación de cada tarea va en esa tarea.

**Objetivo:** que cualquiera, invitado, cree su cuenta y gestione las cuentas de su hogar, con los datos de cada hogar aislados de los demás; después, demostrar y arreglar el recorrido ticket → artículos → Productos.

**Arquitectura:** cada fila de datos lleva `household_id`. El router resuelve la sesión (guardada en MySQL) a `(usuario, hogar)` y abre un ámbito de hogar ambiental (AsyncLocal), y el almacén de Finance y la unidad de trabajo lo leen. Sin ámbito, fallan cerrados: lanzan excepción, no devuelven todo. Las contraseñas usan el `PasswordHasher<T>` y el `PasswordValidator<T>` de Identity, que vienen en el framework compartido, desde Infrastructure. Invitaciones, recuperación y sesiones son tokens aleatorios guardados como hash en MySQL. El correo de desarrollo se escribe en archivos.

**Tecnología:** .NET 10, ASP.NET Core (solo transporte), MySqlConnector 2.6.2, React + Vite, Vitest y Playwright.

**Diseño:** `.superpowers/specs/2026-12-16-hogares-y-tickets-design.md` (aprobado el 17 dic 2026).

## Objetivo original, requisitos y decisiones
- **Lo que pidió la persona:** cuentas de usuario y datos separados en una sola base, sin «beta»; registro para la gente; unidad = hogar, todo compartido dentro; Identity sin EF (enfoque A). Fase 3: diagnosticar antes de arreglar y cambiar solo lo demostrado.
- **Decisiones de este plan** (el diseño las deja abiertas):
  - **Número de la migración:** la de hogares es la **008** (`008-hogares.sql`). La propuesta de la Despensa pasa a ser la 009, porque el runner salta las versiones menores que la última aplicada.
  - **Qué parte de Identity:** solo se usan `PasswordHasher<T>`, `PasswordValidator<T>` y `UpperInvariantLookupNormalizer`. UserManager no, porque necesita sus propios almacenes y transacciones fuera del UnitOfWork, y no cabe en Application, que solo conoce Domain. Los tokens no salen de DataProtection: son aleatorios y van hasheados en MySQL, así se pueden revocar y garantizar el uso único.
  - **Ámbito del hogar:** ambiental (`HouseholdScope`, AsyncLocal) en lugar de un parámetro en cada caso de uso. Lo compensan el fallo cerrado y la prueba de aislamiento por inventario de rutas.
  - **Intentos de acceso:** siguen en memoria (`InMemoryAttemptStore`), con dos claves por intento: la IP y el correo normalizado. Los mismos 5 fallos y 15 minutos.
  - **Usuario de las e2e:** se siembra por SQL con un hash fijo. El fixture `fixtures/e2e-cuenta.json` guarda `{ correo, contrasena, hash }` y una prueba .NET comprueba que el hash corresponde a la contraseña.

## Restricciones globales
- Sin paquetes NuGet ni npm nuevos. Identity llega por `<FrameworkReference Include="Microsoft.AspNetCore.App" />` en Infrastructure, sin versión. ArchitectureTests lo permite **solo** en Infrastructure/Auth.
- Composición manual en `ApiHost`, sin contenedor ni ORM. SQL explícito con `?`, una sentencia por llamada, y el bloqueo antes de cualquier lectura.
- Ninguna prueba ni agente toca la base `cuentas_claras` ni `server/data/`. Solo bases `cuentas_test_*`. Nadie ejecuta la 008 ni `npm run invitar` contra datos reales.
- Mensajes en español y el sobre `{ ok, data }` / `{ ok: false, error: { code, message } }`.
- Contrato de acceso cambiado a propósito: login `{ correo, contrasena }`; `/api/auth/me` → `{ rol: 'miembro', usuario: { nombre, correo }, hogar: { nombre, esTitular } }` o `{ rol: 'invitado' }`; 401 de datos: «Inicia sesión para ver esta sección.». El resto de las rutas conservan cuerpos, respuestas y mensajes.
- Contraseña: de 12 a 200 caracteres, sin exigir dígitos, mayúsculas ni símbolos. Invitación: 7 días. Recuperación: 1 hora. Sesión: 12 h y cookie `cc_sesion; HttpOnly; SameSite=Strict; Path=/api`, con `Secure` si `CUENTAS_COOKIE_SECURE=1`.
- Lo que es de otro hogar responde exactamente igual que lo que no existe: mismo código y mismo mensaje.
- Rama `hogares` desde `main`, sin worktree. Commits locales; nada de merge ni push.
- `npm run check` en verde en cada tarea. Si se toca .NET, también `npm run build:dotnet && npm run test:dotnet`. Si cambia la web, `npm run test:e2e` (con `CUENTAS_E2E_CHANNEL=chrome` si no hay Chromium).

## Lo que más puede fallar y ninguna tarea prueba por sí sola
1. **El ticket de otro hogar delata que existe:** un ticket con la misma huella que uno del hogar B, confirmado en A, debe registrarse sin 409 (prueba en la Tarea 6).
2. **Importar del navegador o restaurar una copia toca otro hogar:** `/api/import` debe mirar «vacío» solo en el hogar propio, y `PUT /api/data` solo debe sustituir el propio (Tarea 6).
3. **Mayúsculas y espacios en el correo:** «Ana@X.es » al entrar debe encontrar la cuenta «ana@x.es» (Tarea 4, `Login_normaliza_el_correo`).
4. **El enlace de recuperación usado dos veces o tras otro posterior:** el segundo uso da 400, y pedir otro enlace invalida el anterior (Tarea 5).
5. **El miembro quitado con la app abierta:** su siguiente petición da 401 y la web vuelve a la entrada sin perder el aviso (Tareas 6 y 8).

---

## FASE 2 — Hogares y cuentas

### Tarea 0: Preparar la rama
- [ ] `git switch -c hogares` desde `main` limpio y `git tag antes-de-hogares main`.
- [ ] `npm run check` y `npm run build:dotnet && npm run test:dotnet`: anota el número de tests de partida en el registro de `.superpowers/sdd/`.
- [ ] Commit con el diseño y este plan: `git add .superpowers/specs/2026-12-16-hogares-y-tickets-design.md .superpowers/plans/2026-12-17-hogares-y-tickets.md && git commit -m "Diseño y plan de hogares con cuentas de usuario"`.

### Tarea 1: La migración 008
**Archivos:**
- Crear `database/mysql/migrations/008-hogares.sql`.
- Modificar `backend/tests/CuentasClaras.Tests/MySqlMigrationTests.cs` (lista de migraciones y huella de la 008), `MySqlSchemaTests.cs`, `fixtures/migration/http-health.json` (schemaVersion de 7 a 8), `docs/base-de-datos.md` (tablas nuevas; la propuesta de la Despensa renumerada a 009) y `database/mysql/AGENTS.md`.

**Produce (esquema):**
- `households(id VARCHAR(100) PK, name VARCHAR(80), created_at VARCHAR(40))`. Fila `('hogar-inicial', 'Mi hogar', <instante ISO>)`.
- `users(id PK, email VARCHAR(254), email_key VARCHAR(254) UNIQUE, name VARCHAR(80), password_hash VARCHAR(400), security_stamp VARCHAR(64), household_id FK, role ENUM-CHECK 'titular'|'miembro', created_at)`.
- `account_tokens(token_hash CHAR(64) PK, purpose CHECK 'invitacion'|'recuperacion', email_key, household_id NULL FK, role CHECK, created_by NULL FK users, created_at, expires_at BIGINT ms, used_at BIGINT NULL)`, con índice `(purpose, email_key)`.
- `sessions(token_hash CHAR(64) PK, user_id FK ON DELETE CASCADE, household_id FK, expires_at BIGINT ms)`.
- `household_id VARCHAR(100) NOT NULL` en `categories`, `recurring_rules`, `recurring_excluded_dates`, `movements`, `meta`, `purchases`, `purchase_lines` y `purchase_adjustments`. Claves primarias `(household_id, id)`; `meta`: `(household_id, key)`; las de `(movement_id, position)` pasan a `(household_id, movement_id, position)`. Las claves foráneas, compuestas e incluyendo `household_id`. Únicas: `(household_id, recurring_id, occurrence_date)`, `(household_id, import_id)` y `(household_id, source_fingerprint)`, y los nombres de índice que traduce `MySqlFinanceStore` (`movements_occurrence`) se conservan.
- Las `pantry_*` y `app_locks` no cambian.

**Pasos:**
- [ ] Prueba `De_7_a_8_todo_pasa_al_hogar_inicial_sin_perder_filas`: base sintética de la versión 7 con una categoría propia, un recurrente con una fecha excluida, un vencimiento, una compra con dos líneas y un ajuste, y un meta. Tras abrir: el mismo número de filas por tabla, todas con `household_id = 'hogar-inicial'`, y `users` vacía.
- [ ] Prueba `En_la_008_la_huella_de_un_ticket_solo_es_unica_dentro_del_hogar`: misma `source_fingerprint` en dos hogares → se inserta; repetida en el mismo → 1062.
- [ ] Prueba `Una_base_nueva_llega_a_la_8_con_las_categorias_iniciales_en_el_hogar_inicial`.
- [ ] Ejecútalas y comprueba que fallan (no existe la 008).
- [ ] Escribe la 008. Orden: crear `households` e insertar la fila → por tabla hija, `DROP FOREIGN KEY` → `ADD COLUMN household_id … DEFAULT 'hogar-inicial'` → `ALTER COLUMN … DROP DEFAULT` → nueva clave primaria y únicas → volver a crear las claves foráneas compuestas, de las tablas padre a las hijas → `users`, `account_tokens` y `sessions`. Comentarios en el formato de la cabecera de la 005.
- [ ] Pasa `npm run test:dotnet -- --filter "FullyQualifiedName~MySqlMigrationTests|FullyQualifiedName~MySqlSchemaTests"`. Además, `Una_migracion_que_falla_a_medias…` sigue en verde.
- [ ] Commit «Migración 008: hogares, usuarios, tokens y sesiones».

### Tarea 2: El ámbito del hogar en Finance y en la unidad de trabajo
**Archivos:**
- Crear `backend/src/CuentasClaras.Application/Common/HouseholdScope.cs`.
- Modificar `backend/src/CuentasClaras.Infrastructure/Common/MySql/MySqlUnitOfWork.cs`, `backend/src/CuentasClaras.Infrastructure/Finance/MySqlFinanceStore.cs`, `backend/src/CuentasClaras.Infrastructure/Finance/DefaultCategorySeed.cs` y `docs/arquitectura.md` («Transacciones»: el bloqueo es la fila del hogar).
- Pruebas: `MySqlFinanceStoreTests.cs` y `MySqlUnitOfWorkTests.cs`.

**Interfaces que produce:**
- `public static class HouseholdScope { public static IDisposable Enter(string householdId); public static string Current { get; } /* InvalidOperationException «Sin hogar en esta operación.» si no hay */ public static string? CurrentOrNull { get; } }`.
- `LockName.Finance` sigue existiendo, pero `MySqlUnitOfWork` lo traduce en `SELECT id FROM households WHERE id = ? FOR UPDATE` con `HouseholdScope.Current`. Si no existe la fila, lanza `InvalidOperationException`.
- `MySqlFinanceStore`: todo SELECT, UPDATE y DELETE lleva `household_id = ?`, y todo INSERT, la columna. `WriteAll` y el borrado previo, solo del hogar.
- `DefaultCategorySeed.Insert(MySqlDatabase db, string householdId, string now)`, para la Tarea 5.

**Pasos:**
- [ ] Pruebas:
  - `Sin_hogar_el_almacen_falla_en_lugar_de_leer_todo`: `ReadAll()` fuera de un ámbito lanza `InvalidOperationException`.
  - `Cada_hogar_lee_y_escribe_solo_lo_suyo`: dos hogares con el mismo id de categoría y de movimiento; ReadAll, GetMovement, DeleteMovement, WriteAll y SetMeta en A no cambian B.
  - `El_bloqueo_de_un_hogar_no_espera_al_de_otro`: dos transacciones con `LockName.Finance` en hogares distintos avanzan a la vez; en el mismo hogar, la segunda espera.
- [ ] Ejecútalas y comprueba que fallan.
- [ ] Implementa. Las pruebas que ya existían de `MySqlFinanceStoreTests` y `MySqlUnitOfWorkTests` se ejecutan dentro de `HouseholdScope.Enter("hogar-inicial")`.
- [ ] Pasa el filtro `MySqlFinanceStoreTests|MySqlUnitOfWorkTests`, sin perder ninguna prueba.
- [ ] Commit.

### Tarea 3: Contraseñas, tokens y correo (puertos y adaptadores)
**Archivos:**
- Crear en `backend/src/CuentasClaras.Application/Auth/Ports.cs`, sustituyendo `ICodeVerifier`: `IPasswordHasher`, `IEmailSender`, `IAccountStore` y `ISessionStore`, este último con sesiones en MySQL.
- Crear en `backend/src/CuentasClaras.Infrastructure/Auth/`: `IdentityPasswordHasher.cs`, `FileEmailSender.cs`, `MySqlAccountStore.cs` y `MySqlSessionStore.cs`.
- Borrar `Sha256CodeVerifier.cs`, `InMemorySessionStore.cs` y `AccessCode` de `backend/src/CuentasClaras.Domain/Auth/`. `AccessPolicy` se conserva.
- Modificar `backend/src/CuentasClaras.Infrastructure/CuentasClaras.Infrastructure.csproj` (FrameworkReference), `backend/tests/CuentasClaras.Tests/ArchitectureTests.cs` y `.gitignore` (`.buzon/`).
- Prueba nueva: `backend/tests/CuentasClaras.Tests/AccountAdaptersTests.cs`.

**Interfaces que produce:**
- `IPasswordHasher { string Hash(string password); bool Verify(string hash, string password); IReadOnlyList<string> Validate(string password); }`. Los mensajes de Validate, en español: «La contraseña necesita al menos 12 caracteres.».
- `IEmailSender { Task Send(string to, string subject, string body, CancellationToken ct); }`. FileEmailSender escribe `CUENTAS_BUZON_DIR/<ms>-<asunto-sin-espacios>.txt` con `Para:`, `Asunto:` y el cuerpo.
- `IAccountStore`: `FindUserByEmail(string emailKey)`, `GetUser(string id)`, `InsertHousehold(...)`, `InsertUser(...)`, `UpdatePassword(userId, hash, newStamp)`, `ListMembers(householdId)`, `DeleteUser(id)`, `InsertToken(...)`, `LockToken(string tokenHash)` (FOR UPDATE), `MarkTokenUsed(tokenHash, nowMs)`, `RevokeTokens(purpose, emailKey, nowMs)`, `ListPendingInvitations(householdId, nowMs)` y `DeleteToken(tokenHash, householdId)`. Registros de Application: `AccountUser(Id, Email, EmailKey, Name, PasswordHash, SecurityStamp, HouseholdId, Role)` y `AccountToken(TokenHash, Purpose, EmailKey, HouseholdId, Role, ExpiresAt, UsedAt)`.
- `ISessionStore`: `Create(tokenHash, userId, householdId, expiresAt)`, `Find(tokenHash) → SessionRow?`, `Delete(tokenHash)`, `DeleteForUser(userId)` y `Renew(tokenHash, expiresAt)`. Se mantiene la misma renovación que hoy hace CheckSession.

**Pasos:**
- [ ] Pruebas:
  - `El_hash_de_Identity_verifica_la_contraseña_y_rechaza_otra`.
  - `Una_contraseña_de_11_caracteres_no_vale_y_una_de_12_si`.
  - `El_hash_de_ensayo_de_las_e2e_corresponde_a_su_contraseña`: lee `fixtures/e2e-cuenta.json`, que se crea aquí con un hash generado por IdentityPasswordHasher.
  - `El_buzon_escribe_un_archivo_por_correo_con_el_enlace`.
  - `Un_token_usado_no_se_puede_volver_a_bloquear_como_libre` (MySql).
  - `ArchitectureTests`: Microsoft.Extensions.Identity.Core aparece solo en Infrastructure/Auth.
- [ ] Ejecútalas y comprueba que fallan.
- [ ] Implementa. Los tokens: 32 bytes de `RandomNumberGenerator`, codificados en base64url; en la base, el SHA-256 en hexadecimal (reutiliza `Sha256Hasher` de Common si encaja).
- [ ] Pasa el filtro `AccountAdaptersTests|ArchitectureTests` y commit.

### Tarea 4: Entrar, salir y la sesión con hogar (sustituye al código)
**Archivos:**
- Reescribir `backend/src/CuentasClaras.Application/Auth/Login.cs`, `Logout.cs` y `CheckSession.cs`.
- Modificar `backend/src/CuentasClaras.Api/Composition/ApiRouter.cs`, `ApiHost.cs`, `HostSettings.cs` (fuera `AccessCode`, dentro `CookieSecure`, `MailDir` y `PublicUrl`), `backend/src/CuentasClaras.Api/Auth/SessionCookie.cs` y `backend/tests/CuentasClaras.Tests/TestApi.cs`.
- Reescribir `fixtures/migration/http-auth.json` y sus pruebas en `HttpTests.cs` y `AuthTests.cs`.
- Documentación: `backend/src/CuentasClaras.Application/Auth/AGENTS.md` (pasa a «Cuentas y hogares»), `docs/api.md` (acceso), `backend/AGENTS.md` y el `AGENTS.md` raíz («Reglas que no se rompen» → Acceso).

**Interfaces que produce:**
- `Login.Execute(string email, string password, string ip, string? previousToken) → Task<string token>`. Lanza VALIDATION «Escribe tu correo y tu contraseña.», UNAUTHORIZED «El correo o la contraseña no son correctos.» o TOO_MANY_ATTEMPTS, con `Retry-After`.
- `CheckSession.Execute(string? token) → Task<SessionInfo?>`, con `SessionInfo(UserId, HouseholdId, Name, Email, HouseholdName, IsTitular)`.
- ApiRouter: resuelve SessionInfo una vez por petición. Si la ruta es `RouteAccess.Session` y hay sesión, ejecuta el handler dentro de `using (HouseholdScope.Enter(info.HouseholdId))`. `ApiRequest` gana `Session` (SessionInfo?) para las rutas de Hogar.
- `TestApi.Start(database, …, login: true)` siembra (con IAccountStore y el ámbito) el hogar `hogar-inicial`, con el usuario `prueba@ejemplo.test` y la contraseña `contraseña-de-prueba`, y entra con ellos. `TestApi.SignInAs(string email, string password)` sirve para la Tarea 6.
- El host arranca sin `CUENTAS_CODIGO`. Si sigue en el entorno, escribe en la consola «[api] CUENTAS_CODIGO ya no se usa: el acceso es con cuentas de usuario.» y no la lee.

**Pasos:**
- [ ] Pruebas, dentro del corpus `http-auth.json` y AuthTests:
  - `Login_normaliza_el_correo`.
  - `La_contraseña_mal_da_401_y_el_correo_inexistente_el_mismo_401`.
  - `Cinco_fallos_bloquean_15_minutos_por_IP_y_por_correo`.
  - `Tras_logout_la_cookie_vieja_da_401`.
  - `Restablecer_la_contraseña_cierra_las_demas_sesiones`: el borrador lo cubre la Tarea 5; aquí solo `DeleteForUser`.
  - `Me_devuelve_usuario_y_hogar`.
  - `Una_ruta_financiera_sin_sesion_da_401_Inicia_sesion`.
  - `La_cookie_lleva_Secure_solo_con_CUENTAS_COOKIE_SECURE`.
  - `Arranca_sin_CUENTAS_CODIGO`, que sustituye a la de arranque rechazado.
- [ ] Ejecútalas y comprueba que fallan.
- [ ] Implementa. Las pruebas HTTP de Finance y Tickets (FinanceHttpTests, PurchaseHttpTests y las demás) pasan sin cambiar sus expectativas, solo con el nuevo TestApi.
- [ ] Pasa `npm run test:dotnet` completo: el número de pruebas es el de partida menos las retiradas del código (anótalas con su número) más las nuevas.
- [ ] Commit.

### Tarea 5: Invitaciones, registro, recuperación y miembros del hogar
**Archivos:**
- Crear en `backend/src/CuentasClaras.Application/Auth/`: `Invitations.cs` (CreateInvitation, CheckInvitation, AcceptInvitation), `PasswordRecovery.cs` (RequestPasswordReset, ResetPassword) y `HouseholdMembers.cs` (GetHousehold, RemoveMember, LeaveHousehold, CancelInvitation).
- Crear `backend/src/CuentasClaras.Api/Auth/AuthRoutes.cs` y `backend/src/CuentasClaras.Api/Composition/AdminCommand.cs`.
- Modificar `backend/src/CuentasClaras.Api/Program.cs` y `package.json` (script `invitar`: `dotnet run --project backend/src/CuentasClaras.Api -- --env-file-if-exists=.env invitar`).
- Prueba nueva: `backend/tests/CuentasClaras.Tests/AccountHttpTests.cs`.
- Documentación: AGENTS.md de Auth (tabla «Casos de uso y rutas»), `docs/api.md`, `docs/glosario.md` (hogar, titular, miembro, invitación) y `docs/decisiones.md` (Identity sin UserManager, tokens hasheados, ámbito ambiental, correo a archivos, 404 entre hogares).

**Rutas:**

| Ruta | Acceso | Cuerpo → respuesta | Errores |
| --- | --- | --- | --- |
| POST /api/auth/invitacion | pública | `{ token }` → `{ correo, hogar: string \| null }` | 400 «La invitación no es válida o ha caducado.» (desconocida, usada o caducada: el mismo mensaje) |
| POST /api/auth/registro | pública | `{ token, nombre, contrasena, nombreHogar? }` → igual que `/me`, y la cookie | 400 invitación, como arriba · 400 de contraseña · 409 «Ese correo ya tiene una cuenta.» |
| POST /api/auth/recuperar | pública | `{ correo }` → `null`, siempre. Si el correo existe, revoca las recuperaciones anteriores y envía una nueva | 400 sin correo · 429 |
| POST /api/auth/restablecer | pública | `{ token, contrasena }` → `null`; cambia el stamp y borra todas las sesiones del usuario | 400 «El enlace no es válido o ha caducado.» |
| GET /api/hogar | sesión | → `{ nombre, miembros: [{ id, nombre, correo, esTitular }], invitaciones: [{ id, correo, caduca }] }` (`id` de invitación = los 12 primeros caracteres del hash) | — |
| POST /api/hogar/invitaciones | sesión, titular | `{ correo }` → 201 `{ id, correo, caduca }`, y el correo con `PublicUrl + '/#invitacion/' + token` | 403 «Solo el titular puede invitar.» (código `FORBIDDEN` → 403 en ApiResponse) |
| DELETE /api/hogar/invitaciones/:id | sesión, titular | → `null` | 404 «Esa invitación ya no existe.» |
| DELETE /api/hogar/miembros/:id | sesión, titular, no a sí mismo | → `null`; borra el usuario y sus sesiones | 404 «Esa persona ya no está en el hogar.» · 400 «No puedes quitarte a ti: el titular no puede salir del hogar todavía.» |
| POST /api/hogar/salir | sesión, miembro | → `null`; borra el usuario y sus sesiones, y la cookie | 400 «El titular no puede salir del hogar todavía.» |

- **Registro desde la invitación de un hogar nuevo** (`household_id` NULL): crea el hogar con `nombreHogar` o «Hogar de <nombre>», siembra las categorías con `DefaultCategorySeed` y el usuario queda como titular. Con `household_id` = un hogar: queda como miembro, o como titular si la invitación lo dice (`--hogar-inicial`).
- **`AdminCommand`:** `invitar <correo> [--hogar-inicial]`. Abre la base (aplicando migraciones como el arranque), crea la invitación, la envía al buzón, imprime «Invitación creada para <correo>; el enlace está en <archivo>.» y sale con 0. Con `--hogar-inicial`, si ese hogar ya tiene titular: «El hogar inicial ya tiene titular.» y sale con 1.

**Pasos:**
- [ ] Pruebas, en AccountHttpTests con reloj falso:
  - `Invitacion_caducada_usada_o_inventada_dan_el_mismo_400`.
  - `Registro_de_hogar_nuevo_siembra_27_categorias_y_entra`.
  - `Registro_en_un_hogar_existente_ve_los_datos_de_ese_hogar`.
  - `La_misma_invitacion_aceptada_dos_veces_a_la_vez_crea_una_sola_cuenta`.
  - `Recuperar_responde_igual_con_correo_inexistente_y_no_escribe_correo`.
  - `Un_enlace_de_recuperacion_nuevo_invalida_el_anterior`.
  - `Restablecer_dos_veces_con_el_mismo_enlace_da_400`.
  - `Solo_el_titular_invita_y_quita`.
  - `Quitar_un_miembro_corta_su_sesion_al_momento`.
  - `Salir_del_hogar_corta_la_sesion_y_el_titular_no_puede`.
  - `AdminCommand_invita_al_hogar_inicial_una_sola_vez` (en proceso, contra una base `cuentas_test_*`).
- [ ] Ejecútalas y comprueba que fallan.
- [ ] Implementa. Cada caso de uso que escribe va en `unitOfWork.Run` y bloquea el token con `LockToken` antes de leer nada más.
- [ ] Pasa el filtro `AccountHttpTests`, `HttpContractTests` (con las rutas nuevas en el inventario) y `npm run check` (docs.test). Commit.

### Tarea 6: Prueba de aislamiento entre hogares
**Archivos:** crear `backend/tests/CuentasClaras.Tests/IsolationHttpTests.cs`.

**Qué fija:** dos hogares sintéticos, A y B, cada uno con datos en todas las tablas (los de la Tarea 1) y con ids repetidos a propósito (`cat-propia`, `mov-1`). Hay una tabla `Sondas`: una entrada por cada `(método, patrón)` de `ApiHost.ModuleRoutes()` y de las rutas de Hogar, con la petición de A que apunta a lo de B.

**Pasos:**
- [ ] Pruebas:
  - `Todas_las_rutas_del_inventario_tienen_sonda`: falla si aparece una ruta sin sonda.
  - `A_no_lista_ve_descarga_ni_cambia_nada_de_B`: por cada sonda, se toma una instantánea SQL de las filas de B antes y después (iguales), y la respuesta no contiene conceptos, tiendas ni nombres de B. Incluye `GET /api/data`, las dos de resumen, `PUT /api/movements/:id`, `DELETE` y `PUT /api/compras/:id` con ids de B (dan el 404 de siempre o crean en A, nunca tocan B) y `POST /api/compras/alias`.
  - `Un_ticket_con_la_huella_de_B_se_registra_en_A_sin_409`.
  - `Importar_en_A_vacio_funciona_aunque_B_tenga_datos`.
  - `Restaurar_en_A_no_toca_B`.
  - `GET_hogar_de_A_no_muestra_miembros_ni_invitaciones_de_B`.
  - `A_no_puede_quitar_a_un_miembro_de_B_ni_anular_su_invitacion` (404).
  - `Tras_logout_ninguna_sonda_responde_con_datos`.
- [ ] Ejecútalas. Si alguna falla, el arreglo va en la Tarea 2 o la 5 (SQL sin `household_id`) y se anota en el registro.
- [ ] `npm run test:dotnet` completo y commit.
- [ ] **Revisión independiente:** `verificador-calidad`, de solo lectura, sobre las Tareas 1 a 6. Le pasas el diseño, este plan, `git diff antes-de-hogares..HEAD` y el foco: la 008 sobre datos, cualquier SQL sin hogar, el ámbito que no se cierra, las fugas en mensajes y la recuperación. Se aplican sus hallazgos con superpowers:receiving-code-review antes de seguir.

### Tarea 7: Web — entrar, invitación y recuperación
**Archivos:**
- Modificar `src/features/auth/api.ts`, `authContext.ts`, `AuthProvider.tsx`, `LoginDialog.tsx` y `SessionPanel.tsx`.
- Crear `src/features/auth/InvitationPage.tsx` y `src/features/auth/PasswordPages.tsx`.
- Modificar `src/GuestApp.tsx` y `src/App.tsx` (rutas `#invitacion/<token>`, `#recuperar` y `#restablecer/<token>`, visibles sin sesión).
- Pruebas: `e2e/auth.ts` (signIn con correo y contraseña desde `fixtures/e2e-cuenta.json`), `e2e/dotnet/database.ts` (resetDatabase siembra `hogar-inicial`, su usuario y las 27 categorías, como la Tarea 5), `e2e/acceso.spec.ts`, `e2e/dotnet/auth.spec.ts` y `e2e/dotnet/AuthHarness.tsx`.
- Documentación: `src/features/auth/AGENTS.md` (textos nuevos) y `e2e/AGENTS.md`.

**Textos (exactos):**
- «Iniciar sesión» (diálogo, con los campos «Correo» y «Contraseña», el botón «Entrar» y el enlace «¿Has olvidado la contraseña?»).
- «Tengo una invitación»: ahora es un botón que pide pegar el enlace o abre `#invitacion/`. Pierde el chip «Aún no disponible».
- «Crear tu cuenta» (campos «Nombre», «Contraseña» y, para un hogar nuevo, «Nombre del hogar»; botón «Crear cuenta»).
- «Recuperar la contraseña» (botón «Enviar enlace»; tras él, «Si ese correo tiene cuenta, te hemos enviado un enlace.»).
- «Nueva contraseña» (botón «Guardar contraseña»; tras él, «Contraseña cambiada. Ya puedes entrar.»).
- En el panel de sesión: «<nombre> · <hogar>» y «Cerrar sesión».

**Pasos:**
- [ ] e2e:
  - `entra con correo y contraseña y cierra sesión`.
  - `una contraseña mal dice el error y no entra`.
  - `crear cuenta desde una invitación del buzón`: el helper lee el último archivo de `CUENTAS_BUZON_DIR`, que `playwright.dotnet.config.ts` fija en una carpeta temporal de test-results, y la invitación se crea con `npm run invitar` contra la base e2e.
  - `una invitación usada o caducada dice que no es válida`: la caducada se fuerza por SQL en `expires_at`.
  - `recuperar la contraseña con el enlace del buzón`.
  - Los casos de landing que ya había, adaptados: sin peticiones financieras, teclado y desplazamiento.
- [ ] Ejecútalas (`--project=app-escritorio` y `app-movil`) y comprueba que fallan.
- [ ] Implementa con los componentes de `src/ui/` existentes, el mismo aspecto en claro y oscuro y navegación con `#`.
- [ ] `npm run check` y `npm run test:e2e` completos: el resto de los e2e pasan solo con el nuevo `signIn`. Commit.

### Tarea 8: Web — Ajustes → Hogar
**Archivos:**
- Crear `src/features/auth/HouseholdPanel.tsx`.
- Modificar `src/features/finance/pages/SettingsPage.tsx`, solo para montarlo, recibido por props desde App para no acoplar features.
- Crear `e2e/hogares.spec.ts`.
- Documentación: `src/features/auth/AGENTS.md` y `src/features/finance/AGENTS.md` (Ajustes).

**Textos:** región «Hogar», con la lista «Miembros» («(titular)» junto al titular), el campo «Correo de la persona», el botón «Invitar», «Invitación enviada a <correo>», la lista «Invitaciones pendientes» con «Anular invitación: <correo>», «Quitar: <nombre>» (confirma con «Sí, quitar») y, para un miembro, «Salir del hogar» (confirma con «Sí, salir»).

**Pasos:**
- [ ] e2e en `e2e/hogares.spec.ts`, escritorio y móvil:
  - `dos hogares en dos navegadores no ven lo del otro`: A apunta «Gasto de A» y B no lo ve en Movimientos, Compras ni Productos, ni en la copia descargada.
  - `el titular invita y la persona invitada ve los mismos datos`.
  - `al quitar a un miembro, su pestaña abierta vuelve a la entrada en la siguiente acción`.
  - `un miembro sale del hogar y ya no entra a sus datos`.
- [ ] Ejecútalas y comprueba que fallan. Implementa. `npm run test:e2e`. Commit.

### Tarea 9: Documentación de cierre de la Fase 2
- [ ] **README:**
  - qué es ahora la app (hogares y cuentas);
  - «Antes de actualizar», con `mysqldump --single-transaction cuentas_claras > copia-antes-de-hogares.sql` **antes** del primer arranque, y la vuelta atrás: restaurar el volcado y `git switch --detach antes-de-hogares`;
  - `npm run invitar -- tu@correo --hogar-inicial`;
  - las variables `CUENTAS_BUZON_DIR`, `CUENTAS_URL_PUBLICA` y `CUENTAS_COOKIE_SECURE`, y la retirada de `CUENTAS_CODIGO`;
  - `.env.example` al día.
- [ ] `docs/decisiones.md`, «Pendiente antes del registro público»: borrado de cuenta y de hogar (qué se borra, copia previa y efecto en los miembros), transferir la titularidad, verificación de correo con registro abierto y cambio de correo, SMTP con SPF y DKIM, HTTPS y `CUENTAS_COOKIE_SECURE=1`, alojamiento y copias, límites contra el abuso del registro y textos de privacidad.
- [ ] `PRODUCTO.md` y `docs/pruebas.md` (buzón, usuario de e2e y la prueba de aislamiento).
- [ ] `npm run check` (docs.test). Commit «Documentación de hogares».
- [ ] **Punto de control con la persona:** resumen de la Fase 2 (observado, cambiado, pruebas y sin verificar). La Fase 3 empieza cuando ella diga.

---

## FASE 3 — Del ticket a Productos

### Tarea 10: Diagnóstico sin tocar código
- [ ] Un spec de exploración fuera de git (`e2e/exploracion-ticket.spec.ts`, que no se commitea; se borra al acabar) en el proyecto `app-movil`. Recorre con clics reales y sin atajos: Compras → «Escanear ticket» → imagen sintética de `fixtures/tickets/` → «Leer» → «Confirmar compra». Lo hace dos veces, una guardando solo el total (sin «Guardar los artículos») y otra con los artículos. Después: reabrir la compra → Productos → recargar → reabrir. Anota en cada pantalla el nombre accesible de cada botón y de cada aviso (`page.getByRole('button').allInnerTexts()` y los `role=status/alert`), y guarda capturas en test-results.
- [ ] Comprueba cada sospecha y anota sí, no o no reproducido, con la evidencia:
  - confirmación invisible;
  - OCR sin líneas;
  - guardado fallido;
  - historial sin líneas;
  - un gasto sin artículos que no ofrece cómo añadirlos;
  - volver a escanear el mismo ticket choca con la huella y no deja añadir los artículos.
- [ ] Contrasta los seis criterios del diseño (Fase 3) con lo observado.
- [ ] **Punto de control con la persona:** lo observado, qué se reproduce y qué no, y qué haría falta para reproducirlo (por ejemplo, su ticket o su móvil). Las Tareas 11 y siguientes se concretan aquí, con sus pruebas y textos, en una adenda a este plan que la persona aprueba.

### Tarea 11 (se concreta tras la Tarea 10): Arreglos demostrados
Marco fijo:
- Cada fallo demostrado empieza por un e2e en rojo en `e2e/compras.spec.ts` (móvil y escritorio).
- El arreglo es mínimo. Añadir artículos a un gasto que solo tenía el total reutiliza `PUT /api/compras/:id` con la revisión, sin crear gasto ni tocar el presupuesto.
- Los textos nuevos solo se cambian si hacen falta («Gasto guardado», «Productos guardados», «Sin productos guardados» y el paso siguiente) y quedan en `src/features/finance/AGENTS.md`.
- e2e obligatorios, pasen ya o no:
  - `guardar solo el total y añadir los productos después no duplica el gasto ni cambia el presupuesto`;
  - `tras recargar, los artículos están en la compra y en Productos`;
  - `una compra antigua sin artículos dice «Sin productos guardados»`;
  - `confirmar el mismo ticket dos veces no crea otro gasto`;
  - `guardar artículos desde dos pestañas: la segunda recibe el aviso de cambio y no pisa`;
  - `otro hogar no ve esos artículos`.

### Adenda a la Tarea 11 (aprobada por la persona el 17 dic 2026, tras el diagnóstico de la Tarea 10)
Rama `ticket-a-productos` desde `main` (415cf49), sin worktree; commits locales, nada de merge ni push. Diagnóstico: `.superpowers/sdd/2026-12-17-hogares-y-tickets/task-10-report.md`.

**Lo demostrado:** (a) el aviso tras confirmar es «Compra registrada · Lidl · X €» con y sin artículos; (b) un gasto con ticket sin artículos no lo dice ni ofrece añadirlos; (c) volver a escanear la misma imagen da «Este ticket ya está apuntado…» y descarta las líneas leídas; (d) otra foto del mismo ticket (otra huella) solo ofrece «Es otra compra distinta» y duplica el gasto. No reproducidos: confirmación invisible, OCR sin líneas, guardado fallido, historial sin líneas.

**Decisiones aprobadas:**
- Todo el arreglo es en la web: sin cambios en .NET, la API ni la base. Añadir productos usa `PUT /api/compras/:id` con `importId` y `revision` del gasto guardado (ya lo admite el servidor) y nunca toca importe, fecha ni categoría.
- «Compra registrada» deja de usarse: el aviso pasa a «Gasto guardado». Las aserciones de `e2e/compras.spec.ts` que buscaban `/Compra registrada/` se cambian a `/Gasto guardado/` (no se debilitan).
- Criterio 6 = «no duplica»: la misma huella sigue respondiendo 200 `existing` (no 409).
- F4 entra.
- Si el ticket leído no cuadra con el gasto (tienda, fecha o total), aviso **no bloqueante**: «Este ticket no parece el de este gasto: Lidl, 57,51 € el 28/10/2026.».

**Arreglos** (cada uno empieza por su e2e en rojo en `e2e/compras.spec.ts`, en `app-escritorio` y `app-movil`):
- **F1 — El aviso distingue gasto y productos.** e2e `tras confirmar, el aviso distingue el gasto guardado de los productos guardados y dice el paso siguiente`. Textos (`created`): con artículos «Gasto guardado · Productos guardados (16) · Lidl · 57,51 €»; sin artículos «Gasto guardado · Sin productos guardados · Lidl · 57,51 €. Para añadirlos, pulsa «Añadir productos» en la compra.». `linked` y `existing` conservan «Ticket vinculado sin sumar otra vez» y «Compra ya registrada», con el mismo sufijo de productos. Archivos: `src/App.tsx` y, si conviene, un ayudante puro en `src/features/finance/purchases.ts` con su test.
- **F2 — «Añadir productos» en un gasto con ticket sin artículos.** En Compras la fila dice «Sin productos guardados» y tiene el botón «Añadir productos» (nombre accesible «Añadir productos: Lidl»). Abre el escáner para ese gasto: título «Añadir productos», cabecera «Lidl · 28/10/2026 · Gasto de 57,51 €», «Cambiar los artículos no cambia el gasto ni el presupuesto.», botón principal «Guardar los productos», aviso final «Productos guardados»; ante 409, el mensaje del servidor como en «Detalle de la compra». Archivos: `MovementList.tsx`, `PurchasesPage.tsx`, `src/App.tsx`, `PurchaseDialog.tsx`.
- **F3 — Reescanear el mismo ticket sin productos deja guardarlos.** Tras «Este ticket ya está apuntado. Lidl, 57,51 € el 28/10/2026.» sigue «Sin productos guardados.», los artículos leídos y «Guardar los productos»; aviso «Productos guardados». Si el existente ya tiene artículos, nada cambia («Ver compra»). e2e `volver a escanear el mismo ticket sin productos deja guardarlos sin crear otro gasto`.
- **F4 — Otra foto del mismo ticket.** `purchaseMatches` propone además los gastos con ticket **sin** `detail` de esa fecha e importe; opción «Añadir los productos a Lidl · Alimentación › Supermercado» (se mantiene «Es otra compra distinta»), que lleva al mismo guardado que F2. e2e `otra foto del mismo ticket ofrece añadir los productos al gasto que ya tiene el total`.

**e2e obligatorios** (además de los de F1–F4): los seis de arriba. Según el diagnóstico hoy fallan `guardar solo el total y añadir los productos después no duplica el gasto ni cambia el presupuesto` y `una compra antigua sin artículos dice «Sin productos guardados»`; los otros cuatro deberían pasar ya.

**Documentación:** `src/features/finance/AGENTS.md` (textos, roles, PurchaseDialog en modo añadir y rama `existing`, MovementList, e2e), `e2e/AGENTS.md`, `docs/decisiones.md` (añadir productos reutiliza el PUT; la huella `existing` sigue en 200), `README.md` (cómo añadir los productos después).

### Tarea 12: Verificación final y revisión
- [ ] `npm run check`, `npm run build:dotnet && npm run test:dotnet` y `npm run test:e2e`, completos, con el número de tests frente al de partida.
- [ ] `verificador-calidad`, de solo lectura, sobre las Tareas 10 y 11 y el recorrido completo en móvil simulado y escritorio.
- [ ] Informe por fase: qué se observó, qué se cambió, qué pruebas pasaron, qué queda sin verificar (como mínimo: el dispositivo real, el correo real, HTTPS y la 008 sobre la base real), los subagentes invocados de verdad con lo que hizo cada uno, y la documentación cambiada.
- [ ] superpowers:finishing-a-development-branch: presentar las opciones y esperar. No hay merge ni push sin permiso.
