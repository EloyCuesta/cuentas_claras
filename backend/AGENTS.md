# backend/ — Migración a ASP.NET Core

> Lee antes: [guía raíz](../AGENTS.md), [convenciones](../docs/convenciones.md), [estado](../docs/migration/STATUS.md) y [arquitectura de migración](../docs/migration/ARCHITECTURE.md).

## Qué hace

El host .NET, el backend del proyecto: la API sobre MySQL que usa la web React, con las mismas migraciones de `../database/mysql/`. Lo que hace cada módulo está en su AGENTS.md (abajo, «Casos de uso y rutas»); aquí, el host: arranque, composición, transporte HTTP, conexión con MySQL y lo común a todos. Cómo llegó cada parte (BASE-02, DATA-01, FIN-01…05, PAN-01…03, TIC-01…04), en [STATUS](../docs/migration/STATUS.md). Express se retiró en RET-04 (la etiqueta git express-final), y la Despensa (Pantry y las rutas públicas de tickets) en diciembre de 2026 ([decisiones](../docs/decisiones.md)). El arranque y las pruebas están en [pruebas](../docs/pruebas.md).

## Acceso

Las cuentas, la cookie, la caducidad y el bloqueo están en [el módulo Auth](src/CuentasClaras.Application/Auth/AGENTS.md). Las sesiones viven en MySQL y los intentos en memoria por host. CUENTAS_CODIGO ya no se lee: si está, el arranque lo avisa. No hay ruta de reset ni modo de pruebas accesible por HTTP.

## API pública

`src/CuentasClaras.Api/Composition/ApiHost.cs` compone a mano adaptadores y casos de uso:

- `ApiHost.Create`: host sin base de datos, para las pruebas del transporte; permite sustituir reloj y comprobación de almacenamiento. Sin cookie, las rutas con sesión dan 401; entrar o cualquier consulta da 500 (MySqlDatabase.Unconfigured), como la salud.
- `ApiHost.CreateWithDatabase`: sobre una MySqlDatabase ya abierta, con reloj e ids sustituibles: las pruebas de integración y el corpus HTTP.
- `ApiHost.CreateConfigured`: el arranque de Program. Sin CUENTAS_DB_USER arranca sin cuentas ni datos; con él abre MySQL, aplica las migraciones, siembra una base nueva y conecta la salud. Un fallo de almacenamiento llega como StartupException, con el mensaje en español y sin la contraseña.
- `ApiHost.HostRoutes` y `ApiHost.ModuleRoutes`: el inventario de rutas, para las pruebas.

`src/CuentasClaras.Api/Program.cs` lee la configuración del entorno (HostSettings: CUENTAS_HOST, CUENTAS_PORT, CUENTAS_COOKIE_SECURE, CUENTAS_BUZON_DIR y CUENTAS_URL_PUBLICA; y MySqlSettings: CUENTAS_DB_*) y, solo si el arranque lo pide con `--env-file-if-exists=.env` (los scripts `*:dotnet` de `../package.json`), también del archivo, con `src/CuentasClaras.Api/Composition/EnvFile.cs`: el formato del `--env-file` de Node y el entorno por delante, como Express.

Cada módulo registra sus rutas en una ApiRouteTable (`src/CuentasClaras.Api/Common/ApiRoutes.cs`) desde `Api/<Módulo>/`, con sus casos de uso ya compuestos; Composition (MapModules) los construye por módulo. El acceso se declara por ruta. Entrar, salir, /me y la salud los atiende ApiRouter directamente; las invitaciones, el registro, la recuperación y el hogar, `src/CuentasClaras.Api/Auth/AuthRoutes.cs`. `src/CuentasClaras.Api/Composition/AdminCommand.cs` atiende `npm run invitar` (Program lo lanza en vez del host).

## Casos de uso y rutas

Cada módulo tiene su AGENTS.md junto a sus casos de uso, en `src/CuentasClaras.Application/<Módulo>/`, con sus rutas, puertos, reglas, datos, pruebas y trampas (`../tests/docs.test.ts` comprueba que nombran todos sus casos de uso):

| Módulo | Rutas | Guía |
| --- | --- | --- |
| Auth | /api/auth (login, me, logout, invitacion, registro, recuperar, restablecer), /api/hogar y la sesión de las financieras | [Auth](src/CuentasClaras.Application/Auth/AGENTS.md) |
| Health | /api/health | [Health](src/CuentasClaras.Application/Health/AGENTS.md) |
| Finance | /api/compras, /api/data, /api/import, /api/movements, /api/categories, /api/recurring, /api/occurrences, /api/meta y /api/summary | [Finance](src/CuentasClaras.Application/Finance/AGENTS.md) |
| Tickets | /api/compras/leer (sesión) | [Tickets](src/CuentasClaras.Application/Tickets/AGENTS.md) |

Una ruta de `/api` desconocida pide sesión (401 sin ella, 404 con ella). `tests/CuentasClaras.Tests/HttpContractTests.cs` comprueba los 16 pares heredados de Express que siguen, con sus pasos 2xx. Las dos consultas de resumen, las cuatro rutas de Compras y pasar un movimiento al otro espacio tienen pruebas HTTP propias.

## Puertos

Los comunes están en `src/CuentasClaras.Application/Common/Ports.cs`: IClock (NowMs, NowIso y Today, la fecha de reserva del servidor), IIdGenerator, IUnitOfWork (con LockName: finance, la fila del hogar de la operación), HouseholdScope (el hogar de la operación, `src/CuentasClaras.Application/Common/HouseholdScope.cs`) e IStorageHealth, sin tipos del driver. Los de cada módulo, en su AGENTS.md. Infrastructure implementa el reloj (SystemClock), los UUID y, en `src/CuentasClaras.Infrastructure/Common/MySql/`, la conexión (MySqlDatabase), las migraciones (MySqlMigrations), la clasificación de errores (MySqlErrors) y la unidad de trabajo (MySqlUnitOfWork: una conexión por operación, anidadas con savepoint, el bloqueo de la fila del hogar lo primero y un reintento ante un interbloqueo; [arquitectura](../docs/arquitectura.md), «Transacciones»).

## Reglas que no se rompen

- Capas y módulos: [arquitectura](../docs/migration/ARCHITECTURE.md). Solo Composition de Api conoce Infrastructure. Composición manual, sin contenedor de aplicación ni ORM.
- Domain solo biblioteca estándar; Application solo Domain. Common no conoce módulos. Los módulos solo conocen el propio y Common.
- MySqlConnector 2.6.2, con versión exacta y solo en Infrastructure: ni Api ni las capas puras usan sus tipos (ArchitectureTests). El hash de contraseñas de Identity llega sin paquete, por `<FrameworkReference Include="Microsoft.AspNetCore.App" />` en Infrastructure, y solo lo usa Infrastructure/Auth (ArchitectureTests). Ninguna dependencia nueva más sin preguntar; los locks se actualizan con el restore.
- El esquema es el de `../database/mysql/`, incrustado en el ensamblado: .NET no tiene migraciones propias ni edita las publicadas. La clave de GET_LOCK, los estados del historial, los mensajes y la siembra son los que tenía Express (`../database/mysql/AGENTS.md`).
- SQL explícito con parámetros «?»: texto, números finitos o null; nunca una fecha de .NET. Cada conexión fija utf8mb4_0900_bin, el modo estricto y REPEATABLE READ. El bloqueo (la fila del hogar en households) va antes que cualquier lectura y las filas que se van a cambiar se bloquean en orden de id.
- C# con nullable y avisos como errores. Mantén los archivos y comentarios en el estilo existente; nombres de tests y comentarios en español.
- Cada host tiene su almacén de intentos y un Login compartido. Su sección crítica protege la operación completa de intentos y sesiones concurrentes.
- El lector JSON precede al acceso y al router. Cuenta bytes descomprimidos: 30 MiB para lectura de tickets, 20 MiB en el resto. Todos los errores de aplicación usan sobre JSON español y no-store.
- El proxy solo es fiable desde loopback. No sustituyas esa regla por confiar en todas las cabeceras X-Forwarded-For.
- Nunca leer server/data. El .env solo se lee si el arranque lo pide (`--env-file-if-exists=.env`, como lo hacía Node con Express), y lo que ya está en el entorno manda; ni las pruebas ni las e2e lo piden.

## Datos

Los intentos son efímeros (memoria del host); las sesiones y los datos son los de MySQL, con los tipos de [DATA.md](../docs/migration/DATA.md): céntimos en BIGINT (long), milésimas en DECIMAL (decimal), fechas DATE leídas como AAAA-MM-DD con MySqlRead.Date, JSON de tickets como texto exacto. Una base nueva recibe las 27 categorías iniciales en la transacción que completa la migración 5; una existente no se vuelve a sembrar.

## Pruebas

Las de cada módulo están en su AGENTS.md. Las del host y lo común:

- `tests/CuentasClaras.Tests/HttpTests.cs`: Kestrel real, límites, errores, proxy y proceso de arranque; sin base de datos, salvo lo que necesita entrar (categoría MySql), como el corpus del acceso.
- `tests/CuentasClaras.Tests/EnvFileTests.cs`: el .env (CUT-PREP) con los valores que da Node 22 con el mismo archivo y sus dos diferencias a propósito, el entorno por delante, y el proceso real, que solo lo lee con la opción.
- `tests/CuentasClaras.Tests/ArchitectureTests.cs`: referencias de proyectos/ensamblados, paquetes y dependencias de tipos e IL entre capas y módulos, incluido el driver; que ningún módulo usa otro y que las reglas de tickets no leen el reloj ni el azar.
- `tests/CuentasClaras.Tests/MySqlMigrationTests.cs`, `MySqlUnitOfWorkTests.cs`, `MySqlSchemaTests.cs` y `MySqlHostTests.cs`: contra MySQL real (categoría MySql), con bases `cuentas_test_*` de `TestDatabase.cs` que se borran al terminar.
- `tests/CuentasClaras.Tests/HttpContractTests.cs` (MySql): los corpus `http-health` y `http-finance` sobre .NET, una base por escenario, y el inventario de rutas, con cada paso de esos corpus en una ruta que existe. Los ejecutores de los corpus de reglas, `CorpusJson.cs` y uno por corpus.
- `tests/CuentasClaras.Tests/IsolationHttpTests.cs` (MySql): el aislamiento entre hogares, con una sonda por cada ruta del inventario ([pruebas](../docs/pruebas.md)).
- `tests/CuentasClaras.Tests/SpaceHttpTests.cs` (MySql): los espacios Personal y Hogar por la cabecera `X-Cuentas-Espacio`.
- `../e2e/dotnet/auth.spec.ts`: componentes reales React sobre .NET, escritorio/móvil y claro/oscuro, contra el host de la app y su base de ensayo (entrar necesita la cuenta de ensayo). La app completa contra .NET (todos los `../e2e/*.spec.ts`): `../e2e/AGENTS.md`.

Los comandos y el alcance exacto están en [pruebas](../docs/pruebas.md). Los resultados de cada tarea van en [STATUS](../docs/migration/STATUS.md).

## Trampas y decisiones

- El hogar de cada operación lo abre ApiRouter con HouseholdScope en las rutas con sesión, y nadie más: los casos de uso no lo abren. Lo abre con un hogar de la cuenta de la sesión, nunca con uno que mande el cliente: la cabecera `X-Cuentas-Espacio` solo elige entre el compartido (SessionInfo.HouseholdId) y el personal (OpenSpace, [Auth](src/CuentasClaras.Application/Auth/AGENTS.md)). Una prueba que llama a un caso de uso o a MySqlFinanceStore sin pasar por el router abre el suyo (`HouseholdScope.Enter("hogar-inicial")`); sin él, el almacén y el bloqueo de finanzas fallan con «Sin hogar en esta operación.».
- CUENTAS_PORT usa 3201 por defecto (el 3001 era de Express); puerto 0 se reserva a ensayos con puerto libre. `npm run dev` (`dev:dotnet`) arranca este host y Vite, que envía /api a 3201.
- Sin CUENTAS_DB_USER el host arranca sin cuentas ni datos (no se puede entrar) y lo dice en la consola. `playwright.dotnet.config.ts` lo pasa vacío a propósito: Playwright añade su `env` al del proceso, y con CUENTAS_DB_* heredadas el host abriría y migraría la base, por defecto cuentas_claras.
- Las pruebas MySQL necesitan CUENTAS_DB_* en el entorno (las pruebas .NET no leen .env) y fallan con un mensaje claro si faltan: no se saltan. Usa un usuario limitado a `cuentas\_test\_%`.
- `dotnet run` arrancaría el host en la carpeta del proyecto. RunWorkingDirectory (`src/CuentasClaras.Api/CuentasClaras.Api.csproj`) lo arranca en la raíz del repositorio, como hace npm: ahí se buscan el `.env` de `--env-file-if-exists=.env` y el worker del OCR. Si lanzas la dll a mano, hazlo desde la raíz.
- El .env es el formato de Node salvo dos cosas a propósito (EnvFile): un BOM al principio se ignora y `CLAVE=` seguida solo de espacios es un valor vacío (Node se come la línea siguiente). Si cambias el lector, comprueba los valores de EnvFileTests con `node --env-file`.
- El pool de MySqlConnector reinicia la sesión al devolver cada conexión: por eso SESSION_SETUP se ejecuta en cada apertura. Dentro de una transacción las consultas van en serie (una conexión no admite dos a la vez).
- MySqlConnector admite varias sentencias en un mismo texto: «una sentencia por llamada» se cumple por convención, y los valores siempre van como parámetros.
- La página e2e de `../e2e/dotnet/` monta solo acceso; la app completa contra .NET va en los proyectos app-* de `../playwright.dotnet.config.ts`.
- Api no puede tocar tipos de Domain (ArchitectureTests): los casos de uso reciben el cuerpo como JsonElement y devuelven vistas de Application (FinanceViews, TicketViews), y los validadores que usan Domain.Common viven en Application (FinanceRequests, TicketReadRequest).
- Como Express: un escape «%» mal formado en un parámetro de una ruta que coincide da 500 INTERNAL (decodeURIComponent, `src/CuentasClaras.Api/Common/UriText.cs`), y un parámetro de la query repetido no es un texto. Las restricciones de MySQL dan el 409 genérico por el clasificador que pasa Composition (MySqlErrors.IsConstraintViolation); las que tienen mensaje propio las traduce el adaptador.
- Los double de las respuestas se escriben como JSON.stringify (JsDoubleConverter): 0.8 y no 0.800.
- localeCompare('es') es JsCollator (`src/CuentasClaras.Domain/Common/JsCollator.cs`), con CompareInfo de «es»: necesita la globalización ICU (Windows 10 1903 o posterior); el corpus compara una matriz de nombres con Node. Ordena con OrderBy (estable), nunca con List.Sort.
- Los mensajes históricos que mencionan npm run dev o .env se conservan por compatibilidad. El arranque .NET se configura como indica la documentación de pruebas.
- Reglas portadas de TypeScript: usa `src/CuentasClaras.Domain/Common/` y no lo de .NET por defecto. Math.round es JsNumber.Round (Math.Round va al par); String(x) y toFixed, JsNumber; trim y \s, JsText (string.Trim quita U+0085 y deja U+FEFF); mayúsculas y minúsculas, JsCase (ToUpperInvariant no expande «ß» ni pasa «ı» a «I»; sus tablas salen de Node con `../tests/generateJsCaseData.ts`); JSON.stringify, JsJson (System.Text.Json escapa comillas y lo que no es ASCII); las expresiones regulares, JsRegex (\d, \b, \s, «.», «$» y la bandera i). Ordena con StringComparer.Ordinal y OrderBy (estable); recorre en orden de inserción con una lista, no con Dictionary ni HashSet; suma dobles en un bucle; InvariantCulture siempre.

## Si cambias este módulo

Lo de un módulo, en su AGENTS.md; lo del host, en esta guía. Actualiza el estado de migración y la API si cambia un contrato; los cambios de arquitectura deben quedar cubiertos por ArchitectureTests. Mantén CLAUDE.md junto a esta guía y pasa las comprobaciones .NET y Node indicadas en la raíz.
