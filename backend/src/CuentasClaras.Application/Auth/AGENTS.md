# Módulo Auth (.NET) — Código de acceso

> Lee antes: /AGENTS.md y `backend/AGENTS.md`. Depende de: nada (solo Common). Lo usan: el router del host (`backend/src/CuentasClaras.Api/Composition/ApiRouter.cs`), que comprueba la sesión antes de cada ruta financiera, y el arranque (`backend/src/CuentasClaras.Api/Composition/ApiHost.cs`), que valida el código antes de abrir MySQL.

## Qué hace
Las cuentas solo se ven con un código que pone el dueño en `CUENTAS_CODIGO`. Quien lo escribe abre una sesión de 12 horas en ese navegador; sin el código, solo se ve la pantalla de entrada. Tras 5 códigos incorrectos desde un mismo dispositivo, los intentos se bloquean 15 minutos.

## Acceso
Las rutas de acceso son públicas. Tras validar el cuerpo JSON, ApiRouter exige `RouteAccess.Session` para todas las rutas de Finance y para la lectura de Compras en Tickets: todas salvo salud y acceso. Sin sesión devuelve 401 antes de ejecutar el caso de uso. Una ruta desconocida de `/api` también pide sesión (401 sin ella, 404 con ella).

## API pública
El módulo está repartido por capas, cada una en su proyecto:

| Capa | Carpeta | Qué hay |
| --- | --- | --- |
| Domain | `backend/src/CuentasClaras.Domain/Auth/` | AccessCode (qué código vale) y AccessPolicy (12 h, 5 fallos, 15 min) |
| Application | esta carpeta | Login, Logout y CheckSession, y sus puertos (`Ports.cs`) |
| Infrastructure | `backend/src/CuentasClaras.Infrastructure/Auth/` | Los almacenes en memoria, la comparación SHA-256 y los tokens. Para las cuentas (aún sin casos de uso): el hash de Identity (IdentityPasswordHasher), el buzón de archivos (FileEmailSender), los tokens de un solo uso (RandomAccountTokens) y los almacenes MySQL de cuentas y sesiones (MySqlAccountStore y MySqlSessionStore) |
| Api | `backend/src/CuentasClaras.Api/Auth/` | La cookie (SessionCookie) y la IP del cliente con el proxy de confianza (ClientIp) |

Las rutas de acceso no tienen archivo de rutas propio: las atiende ApiRouter directamente, antes que las de los módulos.

## Casos de uso y rutas
| Ruta | Caso de uso | Cuerpo → respuesta | Errores |
| --- | --- | --- | --- |
| POST /api/auth/login | Login; sustituye la sesión anterior solo tras acertar | `{ codigo }` → `{ rol: 'admin' }` y la cookie `cc_sesion` | 400 «Escribe el código de acceso.» (no cuenta como intento) · 401 «El código no es correcto.» · 429 con `Retry-After` |
| POST /api/auth/logout | Logout | nada → `null`, y borra la cookie | ninguno: siempre 200 |
| GET /api/auth/me | CheckSession | nada → `{ rol: 'admin' }` o `{ rol: 'invitado' }`; HEAD conserva las cabeceras sin cuerpo | — |
| todas las financieras y las desconocidas | CheckSession, desde ApiRouter | — | 401 «Hace falta el código de acceso para ver esta sección.» |

## Puertos
| Puerto (`Ports.cs`) | Para qué | Adaptador real | En las pruebas |
| --- | --- | --- | --- |
| ICodeSessionStore | Sesiones del código: token → caducidad (provisional; lo sustituye ISessionStore) | InMemorySessionStore | el real (uno por host) |
| IAttemptStore | Fallos de cada IP | InMemoryAttemptStore | el real |
| ICodeVerifier | Comparar con el código en tiempo constante | Sha256CodeVerifier | — |
| ITokenGenerator | Tokens de 64 caracteres hexadecimales | RandomTokenGenerator | — |
| IClock (común) | Caducidad de sesiones y bloqueos | SystemClock | un reloj falso (`ApiHost.Create`) |
| IPasswordHasher | Hash y comprobación de contraseñas (PasswordHasher de ASP.NET Core Identity, sin UserManager) y si valen: de 12 a 200 caracteres, sin exigir dígitos, mayúsculas ni símbolos | IdentityPasswordHasher | el real |
| IEmailSender | Invitaciones y enlaces de recuperación: un archivo por correo en `CUENTAS_BUZON_DIR` (`<ms>-<asunto>.txt`, con «Para:» y «Asunto:»); nada sale a Internet | FileEmailSender | el real, en una carpeta temporal |
| IAccountTokens | Tokens de un solo uso: 32 bytes en base64url; la base solo guarda su SHA-256 en hexadecimal | RandomAccountTokens | el real |
| IAccountStore | Hogares, usuarios (AccountUser) e invitaciones y recuperaciones (AccountToken): buscar por correo normalizado, bloquear un token (FOR UPDATE), marcarlo usado, revocar los anteriores y listar o borrar las invitaciones de un hogar | MySqlAccountStore | el real, contra `cuentas_test_*` |
| ISessionStore | Sesiones en MySQL por el hash del token: crear, buscar, renovar, borrar una, las de un usuario o las caducadas | MySqlSessionStore | el real, contra `cuentas_test_*` |

## Reglas que no se rompen
- Sin un `CUENTAS_CODIGO` válido (al menos 4 caracteres, no solo espacios, como mucho 200) el host no arranca ni abre la base de datos. El código se valida antes que las `CUENTAS_DB_*`.
- Cookie `cc_sesion` con `HttpOnly; SameSite=Strict; Path=/api` y `Max-Age` de 12 h, sin `Secure`: la app va por HTTP en la red de casa.
- Las sesiones viven en memoria, en cada host: reiniciarlo obliga a escribir otra vez el código.
- 5 fallos desde la misma IP → 429 durante 15 minutos, aunque el código sea correcto. Sin bloqueo, los fallos se olvidan a los 15 minutos del primero, y un acierto pone la cuenta a cero.
- El proxy solo es de confianza desde loopback (ClientIp): una cabecera `X-Forwarded-For` inventada no elude el bloqueo.
- El código nunca se guarda ni se devuelve: solo su hash SHA-256, en memoria.
- Cada host tiene sus almacenes y un Login compartido, cuya sección crítica protege la operación completa frente a intentos y sesiones a la vez.

## Datos
Hoy el acceso no usa tablas: sesiones e intentos viven en memoria. Las cuentas tienen ya sus tablas (`households`, `users`, `account_tokens` y `sessions`, de la migración 8; [base de datos](../../../../docs/base-de-datos.md#tablas)) y sus adaptadores, que todavía no usa ningún caso de uso. Ni el token en claro ni la contraseña se guardan: solo el SHA-256 del token y el hash de Identity.

## Pruebas
- `backend/tests/CuentasClaras.Tests/AuthTests.cs`: la política, los casos de uso y los adaptadores, con reloj falso (sin esperar minutos), reglas Unicode del código e intentos a la vez.
- `backend/tests/CuentasClaras.Tests/AccountAdaptersTests.cs`: los adaptadores de las cuentas. El hash de Identity, los 12 caracteres, el hash de ensayo de `fixtures/e2e-cuenta.json` (cuenta inventada para las e2e), el buzón y los tokens; contra MySQL, los usuarios, las invitaciones (un token usado no vuelve a estar libre; bloquearlo hace esperar a otra operación), la revocación y las sesiones.
- `backend/tests/CuentasClaras.Tests/HttpTests.cs`: Kestrel real sin base de datos, los 22 pasos de `fixtures/migration/http-auth.json` sin tocar sus expectativas, el arranque rechazado sin código en un proceso real, la caducidad, la renovación, el límite por IP y el proxy de confianza.
- En el navegador: `e2e/dotnet/auth.spec.ts` (la página aislada de acceso) y `e2e/acceso.spec.ts` (la pantalla de entrada, entrar, cerrar sesión, sesión caducada).

## Trampas y decisiones
- Login mira el bloqueo antes que el código: con el bloqueo activo, el código correcto también da 429.
- El cuerpo se valida antes de llamar a Login, así que un cuerpo mal formado no cuenta como intento.
- CheckSession borra la sesión caducada al consultarla; Login purga las caducadas cuando abre una nueva.
- No hay ruta de reinicio ni modo de pruebas por HTTP: las e2e vacían su base con SQL directo (`e2e/AGENTS.md`).
- Un solo código para toda la casa, sin usuarios: ver `docs/decisiones.md`. Lo sustituyen las cuentas por hogar: mientras tanto conviven los puertos del código (ICodeSessionStore, ICodeVerifier) y los de las cuentas.
- Identity llega por `<FrameworkReference Include="Microsoft.AspNetCore.App" />` en Infrastructure, sin paquete, y solo lo usa `backend/src/CuentasClaras.Infrastructure/Auth/` (ArchitectureTests).
- `.buzon/` está en `.gitignore`: los correos de prueba llevan tokens.

## Si cambias este módulo
- Rutas o mensajes: `docs/api.md` y la web (`src/features/auth/`).
- Duración de la sesión o del bloqueo: el README («Código de acceso») y AuthTests.
- Una ruta financiera nueva (en otro módulo) se registra con `RouteAccess.Session`; HttpContractTests comprueba el inventario de rutas.
