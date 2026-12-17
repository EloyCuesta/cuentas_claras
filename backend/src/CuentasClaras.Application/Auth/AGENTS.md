# Módulo Auth (.NET) — Cuentas y hogares

> Lee antes: /AGENTS.md y `backend/AGENTS.md`. Depende de: nada (solo Common). Lo usan: el router del host (`backend/src/CuentasClaras.Api/Composition/ApiRouter.cs`), que resuelve la sesión una vez por petición y, con OpenSpace, abre el hogar del espacio que pide (el compartido de la sesión o el personal de la cuenta) antes de cada ruta con sesión.

## Qué hace
Se entra con una cuenta de usuario: correo y contraseña. Cada cuenta es de un hogar (titular o miembro) y tiene además su hogar personal, que solo ve ella; cada petición con sesión trabaja en uno de los dos (el espacio Hogar o Personal). Entrar abre una sesión de 12 horas en ese navegador; sin sesión, solo se ve la pantalla de entrada. Tras 5 fallos desde un mismo dispositivo o con un mismo correo, los intentos se bloquean 15 minutos. Una cuenta solo se crea con una invitación (de 7 días y un solo uso): la del titular a su hogar, o la de `npm run invitar` a un hogar nuevo o al hogar inicial. El titular invita y quita miembros; un miembro puede salir. La contraseña olvidada se cambia con un enlace de 1 hora. Los correos se escriben en el buzón (CUENTAS_BUZON_DIR): nada sale a Internet.

## Acceso
Las rutas de acceso son públicas. Tras validar el cuerpo JSON, ApiRouter exige `RouteAccess.Session` para todas las rutas de Finance y para la lectura de Compras en Tickets: todas salvo salud y acceso. Sin sesión devuelve 401 antes de ejecutar el caso de uso. Con sesión, lee la cabecera `X-Cuentas-Espacio` (`hogar` o `personal`; sin ella, `hogar`; otro valor, 400 «El espacio no es válido.»), resuelve el hogar con OpenSpace, ejecuta la ruta dentro de `HouseholdScope.Enter(hogar, espacio, otro hogar de la cuenta)` y le pasa la sesión en `ApiRequest.Session`. Las rutas `/api/hogar*` usan siempre el hogar compartido de la sesión, con `hogar` o con `personal` (un valor que no vale da 400 antes de cualquier ruta). Una ruta desconocida de `/api` también pide sesión (401 sin ella, 404 con ella).

## API pública
El módulo está repartido por capas, cada una en su proyecto:

| Capa | Carpeta | Qué hay |
| --- | --- | --- |
| Domain | `backend/src/CuentasClaras.Domain/Auth/` | AccessPolicy (12 h, 5 fallos, 15 min) y AccountEmail (la clave del correo: sin espacios en los extremos, NFC y en minúsculas) |
| Application | esta carpeta | Login (con AttemptKeys), Logout y CheckSession (con SessionInfo); CreateInvitation, CheckInvitation y AcceptInvitation (`Invitations.cs`); RequestPasswordReset y ResetPassword (`PasswordRecovery.cs`); GetHousehold, RemoveMember, LeaveHousehold y CancelInvitation (`HouseholdMembers.cs`); OpenSpace (con SpaceTarget, `OpenSpace.cs`); AccountPolicy; y sus puertos (`Ports.cs`) |
| Infrastructure | `backend/src/CuentasClaras.Infrastructure/Auth/` | Los intentos en memoria (InMemoryAttemptStore), el token de la cookie (RandomTokenGenerator), el hash de Identity (IdentityPasswordHasher), el buzón de archivos (FileEmailSender), los tokens de un solo uso y el SHA-256 (RandomAccountTokens) y los almacenes MySQL de cuentas y sesiones (MySqlAccountStore y MySqlSessionStore) |
| Api | `backend/src/CuentasClaras.Api/Auth/` | La cookie (SessionCookie) y la IP del cliente con el proxy de confianza (ClientIp) |

Las rutas de acceso no tienen archivo de rutas propio: las atiende ApiRouter directamente, antes que las de los módulos.

## Casos de uso y rutas
| Ruta | Caso de uso | Cuerpo → respuesta | Errores |
| --- | --- | --- | --- |
| POST /api/auth/login | Login; sustituye la sesión anterior solo tras acertar | `{ correo, contrasena }` → lo mismo que /me y la cookie `cc_sesion` | 400 «Escribe tu correo y tu contraseña.» (no cuenta como intento) · 401 «El correo o la contraseña no son correctos.» (también si el correo no existe) · 429 «Demasiados intentos fallidos. Vuelve a intentarlo dentro de N min.» con `Retry-After` |
| POST /api/auth/logout | Logout | nada → `null`, borra la sesión de MySQL y la cookie | ninguno: siempre 200 |
| GET /api/auth/me | CheckSession | nada → `{ rol: 'miembro', usuario: { nombre, correo }, hogar: { nombre, esTitular } }` o `{ rol: 'invitado' }`; HEAD conserva las cabeceras sin cuerpo | — |
| POST /api/auth/invitacion | CheckInvitation (no la gasta) | `{ token }` → `{ correo, hogar }` (`hogar` null: un hogar nuevo) | 400 «La invitación no es válida o ha caducado.» (desconocida, usada o caducada: el mismo) |
| POST /api/auth/registro | AcceptInvitation | `{ token, nombre, contrasena, nombreHogar? }` → lo mismo que /me y la cookie. Sin hogar en la invitación crea uno («Hogar de <nombre>» si no se da) con sus 27 categorías y entra de titular; con hogar, de miembro (o de titular si la invitación lo dice). Correo confirmado | 400 la invitación · 400 «Escribe tu nombre.» · 400 la contraseña (no gastan la invitación) · 409 «Ese correo ya tiene una cuenta.» |
| POST /api/auth/recuperar | RequestPasswordReset | `{ correo }` → `null` siempre; si la cuenta existe, revoca los enlaces anteriores y manda uno de 1 hora | 400 «Escribe tu correo.» · 429 «Demasiadas peticiones. Vuelve a intentarlo dentro de N min.» (5 en 15 min por dispositivo o por correo) |
| POST /api/auth/restablecer | ResetPassword | `{ token, contrasena }` → `null`; cambia el security stamp y cierra todas las sesiones de la cuenta | 400 «El enlace no es válido o ha caducado.» · 400 la contraseña (no gasta el enlace) |
| GET /api/hogar | GetHousehold | nada → `{ nombre, miembros: [{ id, nombre, correo, esTitular }], invitaciones: [{ id, correo, caduca }] }`, el titular primero; el id de una invitación son los 12 primeros caracteres de su hash | 401 |
| POST /api/hogar/invitaciones | CreateInvitation (7 días; el correo lleva `CUENTAS_URL_PUBLICA/#invitacion/<token>`) | `{ correo }` → 201 `{ id, correo, caduca }` | 403 «Solo el titular puede invitar.» · 400 «Escribe un correo válido.» |
| DELETE /api/hogar/invitaciones/:id | CancelInvitation | nada → `null` | 403 «Solo el titular puede cancelar invitaciones.» · 404 «Esa invitación ya no existe.» |
| DELETE /api/hogar/miembros/:id | RemoveMember | nada → `null`; borra la cuenta, sus sesiones y su espacio personal (sus datos y su hogar); lo del Hogar se queda | 403 «Solo el titular puede quitar a alguien del hogar.» · 400 «No puedes quitarte a ti: el titular no puede salir del hogar todavía.» · 404 «Esa persona ya no está en el hogar.» (también si es de otro hogar) |
| POST /api/hogar/salir | LeaveHousehold | nada → `null`; borra la cuenta, sus sesiones y su espacio personal (sus datos y su hogar), y la cookie; lo del Hogar se queda | 400 «El titular no puede salir del hogar todavía.» |
| npm run invitar -- <correo> [--hogar-inicial] | CreateInvitation.FromCommandLine (AdminCommand) | sin opción, a un hogar nuevo; con ella, de titular del hogar inicial. Dice en qué archivo del buzón está el enlace | sale con 1: «El hogar inicial ya tiene titular.» |
| todas las financieras y las desconocidas | CheckSession, desde ApiRouter | — | 401 «Inicia sesión para ver esta sección.» |
| todas las de sesión (cabecera `X-Cuentas-Espacio`) | OpenSpace, desde ApiRouter: `hogar` (o sin cabecera) es el hogar compartido de la sesión; `personal`, el de la cuenta. La primera petición con sesión de la cuenta crea su hogar personal («Personal», con sus 27 categorías) | — | 400 «El espacio no es válido.» |

## Puertos
| Puerto (`Ports.cs`) | Para qué | Adaptador real | En las pruebas |
| --- | --- | --- | --- |
| IAttemptStore | Fallos por clave: la IP y el correo (AttemptKeys) | InMemoryAttemptStore | el real |
| ITokenGenerator | El token de la cookie: 64 caracteres hexadecimales | RandomTokenGenerator | — |
| IClock (común) | Caducidad de sesiones y bloqueos | SystemClock | un reloj falso |
| IUnitOfWork (común) | Abrir la sesión, purgar las caducadas y borrar la anterior, todo o nada | MySqlUnitOfWork | el real |
| IPasswordHasher | Hash y comprobación de contraseñas (PasswordHasher de ASP.NET Core Identity, sin UserManager) y si valen: de 12 a 200 caracteres, sin exigir dígitos, mayúsculas ni símbolos | IdentityPasswordHasher | el real |
| IEmailSender | Invitaciones y enlaces de recuperación: un archivo por correo en `CUENTAS_BUZON_DIR` (`<ms>-<asunto>.txt`, con «Para:» y «Asunto:»); nada sale a Internet | FileEmailSender | el real, en una carpeta temporal |
| IAccountTokens | Tokens de un solo uso: 32 bytes en base64url; la base solo guarda su SHA-256 en hexadecimal, también el de la cookie | RandomAccountTokens | el real |
| IHouseholdSeed | Las 27 categorías iniciales de un hogar nuevo, en la transacción del registro o de OpenSpace (Auth no conoce Finance) | HouseholdCategorySeed (Composition, con DefaultCategorySeed) | el real |
| IHouseholdData | Borrar los datos de un hogar que no son de cuentas (las finanzas) al quitar una cuenta o salir: `Erase(householdId)`, sin tocar la fila del hogar, en la transacción de quien llama (Auth no conoce Finance) | HouseholdDataEraser (Composition: abre HouseholdScope para ese hogar y llama a `IFinanceStore.EraseHousehold`) | el real |
| IAccountStore | Hogares (y su nombre), usuarios (AccountUser) e invitaciones y recuperaciones (AccountToken): buscar por correo normalizado, bloquear un token (FOR UPDATE), marcarlo usado, revocar los anteriores y listar o borrar las invitaciones de un hogar | MySqlAccountStore | el real, contra `cuentas_test_*` |
| ISessionStore | Sesiones en MySQL por el hash del token: crear, buscar, renovar, borrar una, las de un usuario o las caducadas | MySqlSessionStore | el real, contra `cuentas_test_*` |

## Reglas que no se rompen
- El hogar de una operación sale de la sesión (la fila de `sessions`), nunca del cliente. Una sesión cuyo usuario ya no existe o ya no es de ese hogar no vale.
- Cookie `cc_sesion` con `HttpOnly; SameSite=Strict; Path=/api` y `Max-Age` de 12 h; con `CUENTAS_COOKIE_SECURE=1`, también `Secure` (solo si la web va por HTTPS). El token son 64 caracteres hexadecimales: SessionCookie no acepta otra cosa.
- Las sesiones viven en MySQL por el SHA-256 del token: reiniciar el host no echa a nadie, y cerrar sesión, cambiar la contraseña o quitar a alguien del hogar (DeleteForUser) cortan el acceso al momento. Caducidad absoluta: consultarla no la prolonga.
- 5 fallos desde la misma IP o con el mismo correo → 429 durante 15 minutos, aunque la contraseña sea la buena. Sin bloqueo, los fallos se olvidan a los 15 minutos del primero, y un acierto pone a cero la IP y el correo.
- Un correo que no existe responde igual que una contraseña equivocada (mismo código y mensaje, y compara un hash para tardar parecido; el primero de cada host tarda más, porque calcula ese hash) y cuenta igual como intento.
- El proxy solo es de confianza desde loopback (ClientIp): una cabecera `X-Forwarded-For` inventada no elude el bloqueo.
- Ni la contraseña ni el token se guardan: solo el hash de Identity y el SHA-256 del token.
- Cada operación bloquea antes de leer nada (`FOR UPDATE`), siempre en el orden global **hogar → cuenta → token → sesiones** ([arquitectura](../../../../docs/arquitectura.md), «Transacciones»). Si el token dice qué va antes que él, se lee primero sin bloquear y fuera de la transacción, y se vuelve a comprobar ya bloqueado:
  - aceptar una invitación: la fila del hogar, si la invitación es a uno que existe, y después el token. Dos aceptaciones a la vez crean una sola cuenta, y una de titular a un hogar que ya tiene titular no vale;
  - restablecer: la cuenta del enlace y después el token, como recuperar, así que usar un enlace mientras se pide otro no se interbloquea;
  - recuperar: la cuenta y después sus enlaces (RevokeTokens). Dos peticiones a la vez dejan un solo enlace válido, y pedir otro invalida el anterior;
  - comprobar una invitación (CheckInvitation) solo lee, sin bloquear;
  - `npm run invitar -- --hogar-inicial`, la fila del hogar: no crea otra invitación de titular si ya hay titular o una pendiente;
  - el login, la cuenta, y compara el `security_stamp` leído al comprobar la contraseña: si un restablecimiento lo cambió entretanto, no abre sesión;
  - crear el hogar personal (OpenSpace, solo la primera vez): la fila del hogar compartido de la sesión, la cuenta y, ya bloqueada, vuelve a leer `users.personal_household_id`. Diez primeras peticiones a la vez crean uno solo; después, cada petición solo lo lee.
- Quitar a alguien y salir borran también su espacio personal (decisión: lo personal no se conserva, [decisiones](../../../../docs/decisiones.md)). Si la cuenta lo tiene, la operación bloquea las filas de households del hogar compartido y del personal en orden de id (antes de leer nada más; el id del personal se lee antes, fuera de la transacción, y se vuelve a leer ya bloqueado: si cambió, porque se creó entre las dos lecturas, repite una vez: basta, el id solo pasa de null a un hogar una vez, bajo el bloqueo del hogar compartido), borra la cuenta (su `personal_household_id` apunta al hogar, así que va primero), después los datos del hogar personal (IHouseholdData) y su fila (`DeleteHousehold`). Todo o nada. Lo que la cuenta apuntó en el Hogar se queda. Sin espacio personal funciona como antes.
- El correo sale después de guardar. Invitar desde la web solo inserta el token, sin bloquear el hogar.
- Lo de otro hogar responde igual que lo que no existe (404); lo que solo puede hacer el titular, 403 FORBIDDEN. Quitar a alguien, salir y cancelar una invitación toman antes la fila del hogar compartido de la sesión (SharedHousehold.Lock, no LockName.Finance: desde Personal, HouseholdScope sería el hogar personal).
- Cada host tiene un Login compartido, cuya sección crítica (un SemaphoreSlim) protege la operación completa frente a intentos simultáneos.

## Datos
Tablas `households`, `users`, `account_tokens` y `sessions`, de la migración 8 ([base de datos](../../../../docs/base-de-datos.md#tablas)); `households.kind` y `users.personal_household_id`, de la 010. Los intentos viven en memoria de cada host. `users.email_key` es AccountEmail.Key del correo.

## Pruebas
- `backend/tests/CuentasClaras.Tests/AuthTests.cs` (MySql): Login, Logout y CheckSession con sus adaptadores reales y reloj falso: el correo normalizado, el mismo 401 para un correo inexistente, el bloqueo por IP y por correo, sus límites exactos, los intentos simultáneos, la caducidad, el hash de la cookie y las sesiones cortadas (DeleteForUser, cuenta borrada); con puertos controlados, el login que comprobó la contraseña antigua mientras se restablecía (no abre sesión), recuperar a la vez (un solo enlace válido) y que recuperar espera a la cuenta bloqueada; y quitar o salir cuando el espacio personal se crea entre la lectura y el bloqueo (un almacén que lo oculta en la primera lectura): se repite y no queda ni el hogar ni sus datos.
- `backend/tests/CuentasClaras.Tests/AccountAdaptersTests.cs`: los adaptadores de las cuentas. El hash de Identity, los 12 caracteres, el hash de ensayo de `fixtures/e2e-cuenta.json` (cuenta inventada para las e2e y para TestApi), el buzón y los tokens; contra MySQL, los usuarios, las invitaciones (un token usado no vuelve a estar libre; bloquearlo hace esperar a otra operación), la revocación y las sesiones.
- `backend/tests/CuentasClaras.Tests/AccountHttpTests.cs` (MySql): invitaciones, registro, recuperación y miembros sobre Kestrel, con reloj falso y el buzón en una carpeta temporal (los enlaces se leen de los correos): caducidad, un solo uso, la aceptación simultánea, la respuesta igual de recuperar, el 403 del miembro, el 404 entre hogares, las sesiones cortadas, un solo titular (dos invitaciones de titular aceptadas a la vez) y `npm run invitar` en un proceso real (una sola invitación de titular pendiente).
- `backend/tests/CuentasClaras.Tests/SpaceHttpTests.cs` (MySql): los espacios con dos cuentas del mismo hogar. Sin cabecera es el Hogar, un espacio desconocido da 400, lo personal de una no llega a la otra (ni a su Hogar ni a sus totales; sus ids responden como los que no existen), restaurar en Personal no toca el Hogar y `/api/hogar*` ignora la cabecera (también el bloqueo al quitar a alguien). En AccountHttpTests, quitar y salir borran el espacio personal (ninguna fila con su id en ninguna tabla con `household_id`, ni la fila del hogar; lo del Hogar sigue) y, sin espacio personal, funcionan como antes. En AuthTests, OpenSpace con diez peticiones simultáneas crea un solo hogar personal.
- `backend/tests/CuentasClaras.Tests/IsolationHttpTests.cs` (MySql): ninguna ruta deja a un hogar ver, listar ni cambiar lo de otro; quitar o anular lo de otro hogar da el mismo 404 que lo que no existe ([pruebas](../../../../docs/pruebas.md)).
- `backend/tests/CuentasClaras.Tests/HttpTests.cs`: los 24 pasos de `fixtures/migration/http-auth.json` (con MySQL), `/me` con usuario y hogar, la cookie vieja tras salir, `Secure` con CUENTAS_COOKIE_SECURE, el arranque sin CUENTAS_CODIGO en un proceso real, el 401 sin sesión, la renovación y el límite por IP con el proxy de confianza.
- `backend/tests/CuentasClaras.Tests/TestApi.cs`: TestApi.Start siembra la cuenta de ensayo en el hogar inicial y entra con ella; SeedAccount y SignInAs sirven para otras cuentas.
- En el navegador: `e2e/dotnet/auth.spec.ts` (la página aislada de acceso), `e2e/acceso.spec.ts` (la pantalla de entrada, la invitación y la recuperación) y `e2e/hogares.spec.ts` (dos hogares, invitar, quitar y salir); ver [la feature auth](../../../../src/features/auth/AGENTS.md#pruebas).

## Trampas y decisiones
- Login mira el bloqueo antes que la contraseña: con el bloqueo activo, la buena también da 429. Bloquear por correo deja que alguien bloquee 15 minutos la cuenta de otro; se acepta a cambio de frenar el ataque a una cuenta desde muchas IP ([decisiones](../../../../docs/decisiones.md)).
- Un cuerpo sin correo o sin contraseña da 400 antes de mirar intentos, así que no cuenta como intento.
- CheckSession borra la sesión caducada al consultarla; Login purga las caducadas cuando abre una nueva.
- El login responde lo mismo que /me: la web no necesita otra petición para saber quién ha entrado.
- No hay ruta de reinicio ni modo de pruebas por HTTP: las e2e vacían su base con SQL directo y siembran la cuenta de ensayo (`e2e/AGENTS.md`).
- `CUENTAS_CODIGO` ya no se lee: si sigue en el entorno o en `.env`, el arranque avisa en la consola y sigue.
- Identity llega por `<FrameworkReference Include="Microsoft.AspNetCore.App" />` en Infrastructure, sin paquete, y solo lo usa `backend/src/CuentasClaras.Infrastructure/Auth/` (ArchitectureTests).
- `.buzon/` está en `.gitignore`: los correos de prueba llevan tokens.

## Si cambias este módulo
- Rutas o mensajes: `docs/api.md`, `fixtures/migration/http-auth.json` y la web (`src/features/auth/`).
- Duración de la sesión o del bloqueo: el README y AuthTests.
- Una ruta financiera nueva (en otro módulo) se registra con `RouteAccess.Session`; HttpContractTests comprueba el inventario de rutas.
