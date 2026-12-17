# Módulo Auth (.NET) — Cuentas y hogares

> Lee antes: /AGENTS.md y `backend/AGENTS.md`. Depende de: nada (solo Common). Lo usan: el router del host (`backend/src/CuentasClaras.Api/Composition/ApiRouter.cs`), que resuelve la sesión una vez por petición y abre el hogar de esa sesión antes de cada ruta con sesión.

## Qué hace
Se entra con una cuenta de usuario: correo y contraseña. Cada cuenta es de un hogar (titular o miembro), y todo lo que se ve y se cambia con sesión es de ese hogar. Entrar abre una sesión de 12 horas en ese navegador; sin sesión, solo se ve la pantalla de entrada. Tras 5 fallos desde un mismo dispositivo o con un mismo correo, los intentos se bloquean 15 minutos. Las invitaciones, el registro y la recuperación de la contraseña llegan en la Tarea 5 del plan de hogares: hoy las cuentas solo se crean por SQL (las pruebas) o con esos casos de uso cuando estén.

## Acceso
Las rutas de acceso son públicas. Tras validar el cuerpo JSON, ApiRouter exige `RouteAccess.Session` para todas las rutas de Finance y para la lectura de Compras en Tickets: todas salvo salud y acceso. Sin sesión devuelve 401 antes de ejecutar el caso de uso. Con sesión, ejecuta la ruta dentro de `HouseholdScope.Enter(hogar de la sesión)` y le pasa la sesión en `ApiRequest.Session`. Una ruta desconocida de `/api` también pide sesión (401 sin ella, 404 con ella).

## API pública
El módulo está repartido por capas, cada una en su proyecto:

| Capa | Carpeta | Qué hay |
| --- | --- | --- |
| Domain | `backend/src/CuentasClaras.Domain/Auth/` | AccessPolicy (12 h, 5 fallos, 15 min) y AccountEmail (la clave del correo: sin espacios en los extremos, NFC y en minúsculas) |
| Application | esta carpeta | Login (con AttemptKeys), Logout y CheckSession (con SessionInfo), y sus puertos (`Ports.cs`) |
| Infrastructure | `backend/src/CuentasClaras.Infrastructure/Auth/` | Los intentos en memoria (InMemoryAttemptStore), el token de la cookie (RandomTokenGenerator), el hash de Identity (IdentityPasswordHasher), el buzón de archivos (FileEmailSender), los tokens de un solo uso y el SHA-256 (RandomAccountTokens) y los almacenes MySQL de cuentas y sesiones (MySqlAccountStore y MySqlSessionStore) |
| Api | `backend/src/CuentasClaras.Api/Auth/` | La cookie (SessionCookie) y la IP del cliente con el proxy de confianza (ClientIp) |

Las rutas de acceso no tienen archivo de rutas propio: las atiende ApiRouter directamente, antes que las de los módulos.

## Casos de uso y rutas
| Ruta | Caso de uso | Cuerpo → respuesta | Errores |
| --- | --- | --- | --- |
| POST /api/auth/login | Login; sustituye la sesión anterior solo tras acertar | `{ correo, contrasena }` → lo mismo que /me y la cookie `cc_sesion` | 400 «Escribe tu correo y tu contraseña.» (no cuenta como intento) · 401 «El correo o la contraseña no son correctos.» (también si el correo no existe) · 429 «Demasiados intentos fallidos. Vuelve a intentarlo dentro de N min.» con `Retry-After` |
| POST /api/auth/logout | Logout | nada → `null`, borra la sesión de MySQL y la cookie | ninguno: siempre 200 |
| GET /api/auth/me | CheckSession | nada → `{ rol: 'miembro', usuario: { nombre, correo }, hogar: { nombre, esTitular } }` o `{ rol: 'invitado' }`; HEAD conserva las cabeceras sin cuerpo | — |
| todas las financieras y las desconocidas | CheckSession, desde ApiRouter | — | 401 «Inicia sesión para ver esta sección.» |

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
| IAccountStore | Hogares (y su nombre), usuarios (AccountUser) e invitaciones y recuperaciones (AccountToken): buscar por correo normalizado, bloquear un token (FOR UPDATE), marcarlo usado, revocar los anteriores y listar o borrar las invitaciones de un hogar | MySqlAccountStore | el real, contra `cuentas_test_*` |
| ISessionStore | Sesiones en MySQL por el hash del token: crear, buscar, renovar, borrar una, las de un usuario o las caducadas | MySqlSessionStore | el real, contra `cuentas_test_*` |

## Reglas que no se rompen
- El hogar de una operación sale de la sesión (la fila de `sessions`), nunca del cliente. Una sesión cuyo usuario ya no existe o ya no es de ese hogar no vale.
- Cookie `cc_sesion` con `HttpOnly; SameSite=Strict; Path=/api` y `Max-Age` de 12 h; con `CUENTAS_COOKIE_SECURE=1`, también `Secure` (solo si la web va por HTTPS). El token son 64 caracteres hexadecimales: SessionCookie no acepta otra cosa.
- Las sesiones viven en MySQL por el SHA-256 del token: reiniciar el host no echa a nadie, y cerrar sesión, cambiar la contraseña o quitar a alguien del hogar (DeleteForUser) cortan el acceso al momento. Caducidad absoluta: consultarla no la prolonga.
- 5 fallos desde la misma IP o con el mismo correo → 429 durante 15 minutos, aunque la contraseña sea la buena. Sin bloqueo, los fallos se olvidan a los 15 minutos del primero, y un acierto pone a cero la IP y el correo.
- Un correo que no existe responde igual que una contraseña equivocada (mismo código, mensaje y tiempo: también compara un hash) y cuenta igual como intento.
- El proxy solo es de confianza desde loopback (ClientIp): una cabecera `X-Forwarded-For` inventada no elude el bloqueo.
- Ni la contraseña ni el token se guardan: solo el hash de Identity y el SHA-256 del token.
- Cada host tiene un Login compartido, cuya sección crítica (un SemaphoreSlim) protege la operación completa frente a intentos simultáneos.

## Datos
Tablas `households`, `users`, `account_tokens` y `sessions`, de la migración 8 ([base de datos](../../../../docs/base-de-datos.md#tablas)). Los intentos viven en memoria de cada host. `users.email_key` es AccountEmail.Key del correo.

## Pruebas
- `backend/tests/CuentasClaras.Tests/AuthTests.cs` (MySql): Login, Logout y CheckSession con sus adaptadores reales y reloj falso: el correo normalizado, el mismo 401 para un correo inexistente, el bloqueo por IP y por correo, sus límites exactos, los intentos simultáneos, la caducidad, el hash de la cookie y las sesiones cortadas (DeleteForUser, cuenta borrada).
- `backend/tests/CuentasClaras.Tests/AccountAdaptersTests.cs`: los adaptadores de las cuentas. El hash de Identity, los 12 caracteres, el hash de ensayo de `fixtures/e2e-cuenta.json` (cuenta inventada para las e2e y para TestApi), el buzón y los tokens; contra MySQL, los usuarios, las invitaciones (un token usado no vuelve a estar libre; bloquearlo hace esperar a otra operación), la revocación y las sesiones.
- `backend/tests/CuentasClaras.Tests/HttpTests.cs`: los 24 pasos de `fixtures/migration/http-auth.json` (con MySQL), `/me` con usuario y hogar, la cookie vieja tras salir, `Secure` con CUENTAS_COOKIE_SECURE, el arranque sin CUENTAS_CODIGO en un proceso real, el 401 sin sesión, la renovación y el límite por IP con el proxy de confianza.
- `backend/tests/CuentasClaras.Tests/TestApi.cs`: TestApi.Start siembra la cuenta de ensayo en el hogar inicial y entra con ella; SeedAccount y SignInAs sirven para otras cuentas.
- En el navegador: `e2e/dotnet/auth.spec.ts` (la página aislada de acceso) y `e2e/acceso.spec.ts` (la pantalla de entrada); siguen con el formulario del código hasta la Tarea 7 del plan de hogares.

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
