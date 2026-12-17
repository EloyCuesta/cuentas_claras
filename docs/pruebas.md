# Pruebas

Hay tres comprobaciones:
- `npm run check`: los tipos (tsc -b), oxlint y Vitest. Vitest no usa MySQL desde RET-04: prueba la lógica de `shared/`, la web, el OCR, el banco, los corpus en TypeScript, la arquitectura y la documentación.
- `npm run test:dotnet`: la API .NET (`backend/tests/CuentasClaras.Tests/`). Las de la categoría MySql usan **MySQL de verdad**, como las e2e.
- `npm run test:e2e`: la app entera en el navegador, contra .NET y una base MySQL de pruebas.

Las dos últimas necesitan un MySQL Server en marcha y las `CUENTAS_DB_*` de un usuario que pueda crear y borrar las bases `cuentas_test_%` (README, «Pruebas»). Sin MySQL fallan con un mensaje claro; no se saltan ni se sustituyen por falsos.

```bash
npm run check                    # tipos (tsc -b), oxlint y Vitest: lo que tiene que estar en verde siempre
npm test                         # solo Vitest
npx vitest run shared/finance                 # una carpeta o un archivo
npx vitest run shared/tickets -t "Lidl"       # solo los tests cuyo nombre encaja
npm run build:dotnet && npm run test:dotnet   # la API .NET (abajo, «La API .NET»)
npx playwright install chromium               # la primera vez, para las e2e
npm run test:e2e                              # en el navegador, contra .NET, en escritorio y en móvil
npx playwright test --config playwright.dotnet.config.ts e2e/tickets.spec.ts --project=app-escritorio
CUENTAS_E2E_CHANNEL=chrome npm run test:e2e   # con el Chrome instalado, si no se puede descargar Chromium
```

## Niveles

| Nivel | Dónde | Qué prueba |
| --- | --- | --- |
| Dominio | `shared/**/*.test.ts` | La lógica pura: dinero, fechas, recurrentes, resumen, copias, CSV, compras y lectura de tickets. Sin base de datos ni red. |
| OCR | `ocr/*.test.ts` | La banda de importes, el PNG, el worker que lanza .NET y, con Tesseract de verdad, los tickets de `fixtures/tickets/` (`ocr/realTickets.test.ts`, unos segundos cada uno). |
| Corpus | `tests/migration*.test.ts` | Que TypeScript sigue dando lo que fijan los corpus de `fixtures/migration/` (abajo, «Los corpus»). |
| API .NET | `backend/tests/CuentasClaras.Tests/` | Las reglas portadas, la API por HTTP en un puerto libre, MySQL (migraciones, esquema, transacciones con dos conexiones), el arranque y la arquitectura (abajo, «La API .NET»). |
| Web | `src/features/**/*.test.ts` | La preparación de las imágenes de un ticket, las compras y la migración del navegador (con IndexedDB en memoria). |
| Arquitectura, documentación y colores | `tests/architecture.test.ts`, `tests/docs.test.ts`, `tests/contraste.test.ts` y `tests/hover.test.ts` | Las reglas de dependencia del código TypeScript, que la documentación para agentes esté completa y al día y que cada agente y cada skill digan lo mismo en Claude y en Codex, el contraste de los colores de `src/styles.css` en claro y en oscuro (4,5:1 el texto, 3:1 contornos y gráficos, y la acción sin pintar datos) y que todo `:hover` vaya solo con ratón. |
| Navegador | `e2e/*.spec.ts` (Playwright) | La app entera, en escritorio y en móvil (`docs/frontend.md`). |

Un test va junto al código que prueba, con el mismo nombre y `.test.ts`; los de .NET, en su proyecto de pruebas, uno por tema. Los tests quedan fuera de las reglas de arquitectura y pueden importar lo que necesiten.

## Los falsos y los ayudantes

- **Datos**: `movement()`, `rule()` y `NOW` en `shared/testing/factories.ts`.
- **En .NET**, la base de pruebas (`backend/tests/CuentasClaras.Tests/TestDatabase.cs`), la API en un puerto libre con reloj, ids y lector de tickets sustituibles (`backend/tests/CuentasClaras.Tests/TestApi.cs`) y el lector falso con lo que leyó el OCR de verdad de una imagen de prueba: abajo, «La API .NET».

## Guardas que no deben cambiar

- Las huellas del origen de una lectura (las dos golden de `fixtures/migration/rules-tickets.json`, que comprueba `backend/tests/CuentasClaras.Tests/TicketRulesCorpusTests.cs`): si cambia la huella del origen, Compras dejaría de reconocer una compra ya registrada (`purchases.source_fingerprint`).
- Las migraciones publicadas de MySQL (sus huellas, en `backend/tests/CuentasClaras.Tests/MySqlMigrationTests.cs`), que no se editan.
- La conexión por defecto (127.0.0.1:3306, base `cuentas_claras`; `backend/src/CuentasClaras.Infrastructure/Common/MySql/MySqlSettings.cs`).

## Las pruebas en el navegador

Van solo contra .NET desde RET-02, con `playwright.dotnet.config.ts` (abajo, en «La API .NET»): **sus propios** hosts y webs y su propia base `cuentas_test_e2e_dotnet`. Nunca reutilizan un servidor abierto, así que no tocan los datos reales ni el `npm run dev` que tengas abierto. Antes de cada prueba, `resetDatabase` vacía la base con SQL directo. Las pruebas inician sesión como el formulario, sin ningún atajo (`e2e/auth.ts`). La configuración de Express (con su base `cuentas_claras_e2e` y POST /api/test/reset) se quitó en RET-02; está en la etiqueta git `express-final`.

## Datos de prueba

Nunca se usan los datos de `server/data/` ni de la base `cuentas_claras`. Los tickets de prueba están en `fixtures/tickets/`:

- `ticket-lidl-ejemplo.png`, con su lectura y lo que debe salir: un ticket **inventado**.
- `ticket-torrelavega-sintetico.png`: una imagen **sintética**, dibujada imitando un ticket de Lidl con las líneas que el dueño de la app transcribió de un ticket suyo real (Torrelavega, 28/10/26). No es su captura.
- `ticket-cases.json` y los casos de `shared/tickets/ticketCases.test.ts`: incluyen esa **transcripción parcial** de un ticket real, aportada a propósito para probar el lector, y casos escritos a mano.
- `fixtures/tickets/ocr-real/`: lo que leyó Tesseract de verdad de esas imágenes sintéticas (en varias resoluciones y como «foto») y, además, de una captura real (`lidl-plus-captura-422px.json`, abajo).
- `fixtures/tickets/banco/`: las verdades de los tickets **sintéticos** del banco (datos inventados con el formato de Lidl Plus) y las imágenes de «mediano» que usan las e2e: la completa y sus capturas con la app alrededor. Las dibuja `npm run generar:tickets`.
- `ticket-lidl-plus-cupones.json`: las líneas **transcritas** de una captura de Lidl Plus que aportó el dueño de la app (21/11/26: dos cupones «GRATIS», pago con tarjeta y la sección de cupones y puntos detrás del ticket). La captura no está en el repositorio. Es la verdad de tres fixtures:
  - el caso `lidl-plus-cupones-tarjeta-2026-11-21` de `ticket-cases.json`, con dirección, NIF, terminal, tarjeta, autorización y número de operación inventados;
  - `ticket-lidl-plus-cupones-sintetico.png`, una imagen **sintética** que imita esa captura con esos datos inventados;
  - `fixtures/tickets/ocr-real/lidl-plus-captura-422px.json`: el OCR real de **la captura de verdad** (422 px, dos franjas preparadas como en el navegador), con palabras, cajas y confianzas. Solo se han cambiado esas mismas palabras de pago y de la tienda (7 líneas, ninguna de productos), lo dice su nota. Lo leyó el lector con la segunda relectura (`ocr/TesseractTicketReader.ts`), antes de que releyera la banda de importes.

Cada fixture lleva un campo `provenance` que dice de dónde sale. Si añades una, que sea inventada o sintética, y dilo en ese campo. La excepción son los tickets que aporta el dueño de la app para probar el lector (`docs/decisiones.md`, «Tickets reales en las pruebas»): sus líneas, sin la imagen y sin datos de pago ni de la tienda.

## El banco de los tickets

`npm run medir:tickets` (`tools/banco-tickets/`) mide la lectura de tickets de punta a punta, con el mismo camino que la app:
1. la preparación de las imágenes en Chrome (`src/features/tickets/ticketImages.ts`, a través de una página de Vite);
2. el lector real de Tesseract;
3. `parseTicket`;
4. la comparación de cada línea con su verdad.

No pasa ni falla: da una tabla por caso y sirve para decidir cada cambio de la lectura con números. Su tabla tiene estas columnas:
- líneas limpias, bien pero marcadas, mal y marcadas, y **mal sin marcar** (lo que no puede pasar);
- las que faltan y las que sobran;
- la letra del IVA;
- fecha, hora, total, ajustes y estado;
- el tiempo de preparar y de leer.

Casos:
- **Sintéticos.** Tres tickets inventados con el formato de Lidl Plus (`npm run generar:tickets`). Cada uno sale como imagen completa, a 400 px, como capturas con la app alrededor en claro y en oscuro, y como esas capturas por WhatsApp. Las imágenes se generan en `.banco-tickets/`, fuera de git.
- **Reales.** Solo si existe la carpeta privada (CUENTAS_TICKETS_PRIVADOS, por defecto `C:\tickets-privados`). Salen como «real-1…», con recuentos, y su detalle se queda en esa carpeta: nada de un ticket real entra en el repositorio.

La tabla de partida, antes de cambiar la lectura, está en `tools/banco-tickets/partida.md`, y la de después (fases 0-4, FIX-01 y FIX-02, en el mismo equipo), en `tools/banco-tickets/despues.md`. Cómo se lee cada columna está en `tools/banco-tickets/AGENTS.md`.

## Los corpus

Los contratos de BASE-01 están en `fixtures/migration/`: JSON con datos inventados, preparación y peticiones/respuestas completas, separados por módulo y con su procedencia. Los grabó Express sobre SQLite, y Express los pasó igual sobre MySQL; hoy los ejecuta .NET (`backend/tests/CuentasClaras.Tests/HttpContractTests.cs`) sobre una base MySQL de pruebas nueva por escenario, con reloj e IDs controlados. Las expectativas se revisan y se guardan en el repositorio; ejecutar las pruebas no las regenera: que .NET las pase sin tocarlas es la prueba de que la API no ha cambiado. Los tokens de sesión siguen siendo aleatorios: se comprueban sus atributos y funcionamiento, no un valor fijo.

Los seis archivos http-* usan `format: cuentas-claras-http-v1`, `provenance` y `scenarios`. Cada escenario empieza en una base recién migrada, con `setup` (`accessCode`, `now`, `today`, `login`, `testMode`, `ids`) y una secuencia de `steps`. Cada paso tiene nombre, `request` (método, ruta completa con /api, cuerpo opcional y `guest`) y `expected` (estado, cuerpo completo y cabeceras). `advanceMs` adelanta el reloj antes de la petición; `today` sigue siendo la fecha de calendario explícita del escenario. Los IDs se consumen en orden y se comprueba que no sobren ni falten. `login` abre una sesión inicial; después, las cookies recibidas se usan en los siguientes pasos salvo `guest`. Solo se normaliza el token como `<token>` al comparar Set-Cookie, conservando y utilizando su valor real para enviar peticiones. Las cuatro cabeceras comparadas son Cache-Control, Content-Type, Set-Cookie y Retry-After; Date y otras cabeceras del transporte no forman parte del corpus.

`fixtures/migration/rules.json` contiene entradas y salidas de reglas puras, ejecutadas por `tests/migrationRules.test.ts`. Su formato es `cuentas-claras-rules-v1`, con `provenance` y `cases`: cada caso tiene `id`, `description`, `operation`, `input` y `expected`. El ejecutor selecciona la regla indicada y compara el resultado completo, sin completar entradas ni recalcular expectativas. Cubre céntimos y límites, milésimas, fechas de calendario y el redondeo de los tickets. Sus casos de la Despensa (precios, cantidades y qué líneas cambiaban el inventario) se retiraron con ella: quedan 21 de 42.

`fixtures/migration/rules-tickets.json` (TIC-01) fija las reglas puras de la lectura de los tickets: las de `shared/tickets/`, la huella del origen del dominio de tickets de Express, lo que usan de `shared/common/` y las minúsculas de JavaScript que porta JsCase. Al retirarse la Despensa perdió sus 261 casos (emparejar con productos, validar el guardado, la huella del ticket guardado, precios y cantidades de la despensa…): quedan 285. Desde RET-02, los 6 casos de la huella del origen (FIXED_TICKET_OPERATIONS en `tests/ticketRules.ts`) quedan fijos: TypeScript ya no los ejecuta y solo los comprueba C#; el generador copia su resultado del corpus guardado y falla si cambia su entrada, así que un caso nuevo de esas reglas se escribe a mano y se comprueba en C#. Su formato es `cuentas-claras-ticket-rules-v1`: `provenance`, `operations` (la lista ordenada) y `cases`, cada uno con `id`, `description`, `operation`, `input` y `expected`, como `rules.json`. `expected` es el JSON del resultado de TypeScript entero (evidencia, marcas, ajustes y mensajes incluidos), con estas convenciones: una propiedad undefined no se escribe, un Map es una lista de pares en su orden, unos bytes son `{ length, sha256 }`, un error es `{ throws: mensaje }` y las huellas llevan el texto y su SHA-256. En las entradas, una propiedad que no está es undefined. Las entradas son las fixtures de `fixtures/tickets/`, los casos de los tests de `shared/tickets/`, las dos huellas golden y un caso por cada trampa de JavaScript a C#.

Lo genera una vez `tests/generateTicketRules.ts`, que llama a cada función con `tests/ticketRules.ts`: `npx tsx tests/generateTicketRules.ts` dice qué casos cambiarían y `--escribir` lo reescribe; el diff se revisa antes de guardarlo. Genéralo con el Node con que se generó (Node 24): la entrada de minusculas-cada-caracter son los puntos de código que cambian con mayúsculas o minúsculas en el Node que lo ejecuta, así que con otra versión de Unicode cambia sin que cambie ninguna regla; si usas otro Node, conserva ese caso como estaba. Las pruebas nunca lo regeneran: `tests/migrationTicketRules.test.ts` comprueba que TypeScript sigue dando cada `expected`, y `backend/tests/CuentasClaras.Tests/TicketRulesCorpusTests.cs`, que C# da exactamente lo mismo con la cultura es-ES y con la invariante (mismas claves, listas en el mismo orden, textos iguales unidad a unidad y números iguales como dobles). Las tablas de mayúsculas de C# salen de Node con `npx tsx tests/generateJsCaseData.ts`, que hay que repetir al cambiar de versión de Node.

`fixtures/migration/rules-finance.json` (desde FIN-01) hace lo mismo con las reglas de finanzas que usa el servidor: la validación de `shared/finance/backup.ts` (categorías, movimientos, recurrentes y los datos completos, con sus mensajes y su orden de comprobaciones), `withDescendants` y, desde FIN-03, los vencimientos de `shared/finance/recurring.ts` (addMonthsClamped con el día 31, generationHorizon, scheduleDates y planOccurrences con cuotas, fin, fechas excluidas e ids en orden). Desde FIN-04, los resúmenes de `shared/finance/summaryViews.ts` (monthView, yearView y forecastMovements, con proyecciones, «Sin subcategoría», categorías borradas y empates) y una matriz de localeCompare('es'); C# los compara con la serialización de la API, y `backend/tests/CuentasClaras.Tests/SummaryHttpTests.cs` restaura los datos de los casos «api-*» y exige esas mismas respuestas a GET /api/summary/*. Formato `cuentas-claras-finance-rules-v1`, con las convenciones del de tickets (`body` o `bodyJson` para lo que JSON no escribe: Infinity, -0, claves repetidas y sustitutos sueltos). Lo genera `tests/generateFinanceRules.ts` con el ejecutor `tests/financeRules.ts` (`--escribir` para reescribirlo; el diff se revisa), lo comprueba `tests/migrationFinanceRules.test.ts` y C# lo reproduce en `backend/tests/CuentasClaras.Tests/FinanceRulesCorpusTests.cs`, en es-ES y en la invariante. Cada ID de finanzas añade sus operaciones.

El corpus de la despensa (rules-pantry.json, desde PAN-01) se retiró con ella en diciembre de 2026, con su generador y sus pruebas en TypeScript y en C#.

`fixtures/migration/rules-ticket-read.json` (TIC-02) fija lo que hacía Express con el cuerpo de la lectura de un ticket antes de leer nada (entonces POST /api/despensa/tickets/leer; hoy, la misma validación en POST /api/compras/leer): el decodificador base64 de Node (el byte bajo de cada carácter, `-` y `_`, lo que no es del alfabeto se salta y para en el primer `=`), la cabecera de PNG y JPEG (`ocr/imageInfo.ts`) y readTicketRequest (texto, imágenes, franjas, sus mensajes y su orden), con los bytes como `{ length, sha256 }`. Desde RET-02, los 51 casos de readTicketRequest (el adaptador HTTP de Express) quedan fijos como los del dominio de tickets: solo los comprueba C#. Formato `cuentas-claras-ticket-read-rules-v1`. Lo genera `tests/generateTicketReadRules.ts` con `tests/ticketReadRules.ts`, lo comprueba `tests/migrationTicketReadRules.test.ts` y C# lo reproduce en `backend/tests/CuentasClaras.Tests/TicketReadCorpusTests.cs`. Los límites de 8 y 20 MB no caben en un corpus: los prueba `backend/tests/CuentasClaras.Tests/TicketReadHttpTests.cs`.

Los errores HTTP (JSON mal formado, límites de tamaño y fallos internos) los prueba `backend/tests/CuentasClaras.Tests/HttpTests.cs`, que venía de las pruebas de Express, retiradas en RET-04. Las discrepancias y garantías pendientes se registran en [STATUS.md](migration/STATUS.md).

```bash
npx vitest run tests/migrationRules.test.ts
npx vitest run tests/migrationTicketRules.test.ts
npx vitest run tests/docs.test.ts
```

La comprobación documental recorre también las subcarpetas de `docs/`, verifica rutas citadas y enlaces relativos (también los del README) y valida los IDs, estados y dependencias sin ciclos de la tabla de migración. Compara además cada agente de `.claude/agents/` con su `.toml` de `.codex/agents/` y cada skill de `.claude/skills/` con su copia de `.agents/skills/`. Del agente, las `developer_instructions` de Codex empiezan por el cuerpo de Claude tal cual, y lo que añadan va al final, en una sección «## En Codex». De una skill, los archivos son los mismos y solo cambia SKILL.md: la cabecera de Claude puede tener más claves (las que tenga Codex dicen lo mismo), Codex puede añadir párrafos que empiecen por «En Codex», y en la línea que en Claude lleva `$ARGUMENTS` solo cambia ese hueco. Las rutas de proyectos todavía previstos se escriben como texto, sin presentarlas como archivos existentes. Los resultados reales de cada entrega y las comprobaciones pendientes se mantienen en [el registro de migración](migration/STATUS.md).

## Qué se comprueba

### La API .NET

La solución `backend/CuentasClaras.slnx` pide el SDK 10.0.102 en `global.json` (versión publicada en [las notas oficiales de .NET](https://github.com/dotnet/core/blob/main/release-notes/10.0/10.0.2/10.0.2.md)), sin previews y con `rollForward: latestFeature`: vale esa versión o una banda o parche posterior de 10.0, así que actualizar el SDK no rompe `dotnet build`. No afirma que sea el último parche disponible. El único paquete de ejecución es MySqlConnector 2.6.2, en Infrastructure (DATA-01). Las referencias NuGet de pruebas ya estaban en el trabajo retomado: xunit.v3 3.2.2, xunit.runner.visualstudio 3.1.5, Microsoft.NET.Test.Sdk 18.0.1 y Microsoft.AspNetCore.Mvc.Testing 10.0.2. Todas con versiones exactas y locks.

Las pruebas de la categoría MySql usan MySQL real con las CUENTAS_DB_* del entorno: las pruebas .NET no leen .env. Con un usuario limitado a `cuentas\_test\_%` (README, «Pruebas»), en PowerShell:

```powershell
dotnet restore backend/CuentasClaras.slnx --locked-mode
npm run build:dotnet
$env:CUENTAS_DB_HOST = '127.0.0.1'
$env:CUENTAS_DB_PORT = '3306'
$env:CUENTAS_DB_USER = 'cuentas_pruebas'
$env:CUENTAS_DB_PASSWORD = Read-Host 'Contraseña del usuario de pruebas'
npm run test:dotnet
npm run test:dotnet -- --filter "Categoria=MySql"
Remove-Item env:CUENTAS_DB_USER, env:CUENTAS_DB_PASSWORD
$env:CUENTAS_E2E_CHANNEL = 'chrome'
npm run test:e2e:dotnet
```

Las de la categoría Ocr (desde TIC-02) lanzan el worker real del OCR con Node y node_modules; `--filter "Categoria!=Ocr"` las deja fuera. Sin MySQL, las de la categoría MySql fallan con un mensaje claro (no se saltan); `--filter "Categoria!=MySql"` ejecuta las demás, entre ellas el corpus de reglas de tickets (`--filter "FullyQualifiedName~TicketRulesCorpus"`, 1112 pruebas: los 545 casos en es-ES y en la invariante, las reglas de tickets de `rules.json` y dos comprobaciones del corpus). Las pruebas HTTP arrancan Kestrel en puertos libres, sin base de datos, y prueban los 22 pasos de los tres escenarios de `fixtures/migration/http-auth.json`, sin modificar sus expectativas. También cubren arranque rechazado en proceso real, el .env (EnvFileTests: el formato del `--env-file` de Node, con los valores comprobados en Node 22, el entorno por delante y el proceso real, que solo lo lee con `--env-file-if-exists`), caducidad/reinicio/renovación de sesión, limitación por IP, proxy fiable, protección de rutas, límites de 20/30 MiB (incluido gzip), JSON erróneo y fallos sin detalles internos. AuthTests cubre las reglas Unicode y los límites temporales con reloj falso, y concurrencia de intentos. ArchitectureTests comprueba proyectos, paquetes, ensamblados y dependencias compiladas (firmas e IL), incluidos módulos, composición y el driver; sus casos negativos verifican que detecta infracciones.

Las de MySQL crean bases `cuentas_test_*` con `backend/tests/CuentasClaras.Tests/TestDatabase.cs` y las borran. Reproducen las que tenía Express:
- Migraciones: base nueva con su historial y las categorías del contrato `http-testing.json`, dos inicializaciones sobre una copia sintética (filas, historial y CHECKSUM TABLE iguales), sin sembrar, dos arranques a la vez, la clave de GET_LOCK de Express, versión más nueva, migración a medias y tablas ajenas. Las huellas de los .sql incrustados son las del test de Express.
- Unidad de trabajo, con dos conexiones cuando hace falta: todo o nada, confirmación al final, anidadas con savepoint, bloqueo con nombre, bloqueo primero, fila de bloqueo ausente, interbloqueo reintentado una vez y filas bloqueadas en orden de id.
- Tipos desde C#: la sesión de cada conexión, parámetros (nunca una fecha de .NET), céntimos hasta MAX_CENTS y negativos, milésimas, DATE sin desplazamiento, nulos, claves con mayúsculas/tildes/espacios, índices únicos, restricciones y JSON como texto exacto.
- Host configurado (`backend/tests/CuentasClaras.Tests/MySqlHostTests.cs`): la salud responde la versión leída de MySQL en cada petición, sin `CUENTAS_DB_USER` arranca sin cuentas y la salud no inventa una versión, y MySQL caído, un usuario rechazado o una base inexistente se explican sin la contraseña.

Las funcionalidades (desde FIN-01) se prueban como se probaban en Express, con `backend/tests/CuentasClaras.Tests/TestApi.cs`: Kestrel en un puerto libre sobre una base `cuentas_test_*` ya migrada, reloj e ids fijos y la cookie como un navegador. Cada módulo tiene sus pruebas HTTP con los mensajes de Express (`FinanceHttpTests.cs` y `TicketReadHttpTests.cs`, con dos conexiones donde importa) y `HttpContractTests.cs` ejecuta los corpus `http-health` y `http-finance` sin tocar sus expectativas (salvo la versión del esquema que devuelve la salud en `http-health.json`, que sube con cada migración nueva: a 6 en COM-02 y a 7 en PRO-01, y los pasos de la Despensa que se quitaron del escenario de importación al retirarla), con una base por escenario, y el inventario de rutas exige que cada paso de esos corpus vaya a una ruta que .NET tiene. Los corpus http-pantry y http-tickets se retiraron con la Despensa. `http-testing.json` no se ejecuta: .NET no tiene la ruta de reinicio.

El aislamiento entre hogares (plan de hogares, Tarea 6) lo prueba `backend/tests/CuentasClaras.Tests/IsolationHttpTests.cs`. Monta dos hogares sintéticos, A y B, con datos en las ocho tablas de Finance, cuentas, una invitación y sesiones, y con ids repetidos a propósito (cat-propia, mov-1, rec-1). Los textos de B llevan «ZETA». Cada ruta del inventario (`ApiHost.HostRoutes` y `ApiHost.ModuleRoutes`) tiene una sonda: la petición de A que apunta a lo de B. Si aparece una ruta sin sonda, la prueba del inventario falla; cerrar sesión tiene su propia prueba. Por cada sonda se comprueba:
- que ninguna fila de B cambia, con una instantánea SQL antes y después;
- que la respuesta no contiene nada de B;
- con un id de B, que la respuesta es exactamente la misma que con un id que no existe.
También se prueban el ticket con la huella de B (se registra en A sin 409), importar en A vacío, restaurar A, el hogar, quitar a alguien de otro hogar y las sondas tras cerrar sesión.

Los espacios Personal y Hogar los prueba `backend/tests/CuentasClaras.Tests/SpaceHttpTests.cs`, con dos cuentas del mismo hogar y la cabecera `X-Cuentas-Espacio` (TestApi.Space). Lo personal de una (marcado «ALFA-PRIV») no aparece en ninguna respuesta de la otra en ningún espacio, ni en los totales del Hogar, y sus ids responden como los que no existen; restaurar en Personal no cambia ninguna fila del Hogar. Que diez primeras peticiones a la vez crean un solo hogar personal lo prueba AuthTests. Quitar a alguien o salir borra su espacio personal (AccountHttpTests: ninguna fila con su id en ninguna tabla con `household_id`, ni la fila del hogar; lo del Hogar sigue) y `EraseHousehold` solo toca el hogar abierto (MySqlFinanceStoreTests). En la web, `src/features/finance/spaces.test.ts` prueba guardar en el otro espacio y pasar un movimiento sin React, y en el navegador `e2e/espacios.spec.ts` recorre el selector, el campo «Espacio», el traslado de un gasto con ticket y los avisos de quitar y salir, con dos cuentas del mismo hogar como `e2e/hogares.spec.ts`.

`playwright.dotnet.config.ts` tiene dos partes, sin reutilizar procesos:
- Acceso (proyectos acceso-escritorio y acceso-movil): Vite en 4175 con la página de `e2e/dotnet/`, que monta AuthProvider, LoginDialog y SessionPanel y llama mediante el proxy del mismo origen al host de la app (3203), porque entrar necesita la cuenta de ensayo de su base (desde la Tarea 7 de hogares; antes, un host sin base en 3202). Cada recorrido empieza con la base vaciada. Cuatro recorridos combinan escritorio/móvil y claro/oscuro.
- La app completa (proyectos app-escritorio y app-movil): API en 3203 sobre la base `cuentas_test_e2e_dotnet`, con las CUENTAS_DB_* del entorno o de .env y el nombre de la base forzado, y la web real construida en la carpeta dist-dotnet y servida por `vite preview` en 4176. Ejecuta todos los `e2e/*.spec.ts` (desde TIC-04) y las pruebas solo de .NET de la carpeta e2e/dotnet/app; los tickets, con el OCR real (el worker Node de TIC-02). Antes de cada prueba, `resetDatabase` vacía la base con SQL directo (`e2e/dotnet/database.ts`), nunca por la API: deja el hogar inicial con sus 27 categorías y la cuenta de ensayo, y borra los hogares (también los personales, que la API crea en la primera petición con sesión de cada cuenta), cuentas, invitaciones y enlaces que hayan creado las pruebas. Al terminar, la base se borra. Sus correos van a la carpeta test-results/buzon-e2e (CUENTAS_BUZON_DIR), de donde las pruebas leen los enlaces; las invitaciones se crean con la orden `invitar` del host compilado (lo que hace `npm run invitar`, con `--no-build`) contra esa base. Ya no se simula ninguna ruta en el navegador: el host .NET las tiene todas.

La cuenta de las e2e es la de `fixtures/e2e-cuenta.json`: un correo y una contraseña inventados, con su hash ya calculado, que `resetDatabase` deja como titular del hogar inicial. Las otras personas de las pruebas se crean con invitaciones del buzón y se borran en el siguiente `resetDatabase`.

`npm run test:e2e:dotnet` necesita, por tanto, la solución compilada, MySQL y el usuario de pruebas. Es el destino de `npm run test:e2e`, que compila antes la solución.

Para arrancar la API de ensayo después de compilar, en una terminal propia y contra una base de pruebas que exista (el host no la crea):

```powershell
$env:CUENTAS_HOST = '127.0.0.1'
$env:CUENTAS_PORT = '3201'
$env:CUENTAS_DB_USER = 'cuentas_pruebas'
$env:CUENTAS_DB_PASSWORD = Read-Host 'Contraseña del usuario de pruebas'
$env:CUENTAS_DB_NAME = 'cuentas_test_data01'
dotnet run --no-build --project backend/src/CuentasClaras.Api/CuentasClaras.Api.csproj
```

Así no lee .env: solo lo lee con `--env-file-if-exists=.env`, que añaden los scripts `*:dotnet` (README, «Cómo ejecutarla»), y siempre por detrás del entorno. Al arrancar aplica las migraciones de `database/mysql/` (y siembra una base nueva) y escribe en la consola la base, sin la contraseña. `/api/health` devuelve 200 con la versión aplicada; sin CUENTAS_DB_USER arranca solo con el acceso y salud devuelve 500. Las rutas pendientes no devuelven datos simulados. .NET es el backend por defecto; el estado de la comprobación de la instalación diaria se registra en [STATUS](migration/STATUS.md).

### Cobertura de la aplicación actual

| Comprobación | Base de datos (`npm run test:dotnet`) | API HTTP (`npm run test:dotnet`) | Navegador (`npm run test:e2e`) |
| --- | --- | --- | --- |
| Los movimientos se conservan después de recargar | Se cierran las conexiones y se vuelve a abrir | Se reinicia el servidor con la misma base | Se apunta un gasto y se recarga la página |
| Editar o eliminar un movimiento actualiza los totales | Totales del mes tras editar y eliminar | Crear, consultar, modificar y eliminar un gasto | Edición y borrado desde la interfaz |
| Marcar un pago pendiente como pagado no duplica el gasto | Sigue habiendo un solo registro | — | El total pasa de «pendiente» a «pagado» y hay un solo movimiento |
| Abrir varias veces la aplicación no duplica vencimientos | Generación repetida, con dos conexiones a la vez y tras cerrar | Generar dos veces crea 0 la segunda | Tres recargas y dos pestañas nuevas a la vez |
| Exportar y restaurar una copia conserva los datos | Copia → restauración en otra base de datos → datos idénticos | Una copia incoherente se rechaza sin tocar nada | Se descarga la copia, se restaura en una instalación vacía y se compara |

Además:
- **Validación**: la de campos y peticiones (mensajes en español y códigos 400 y 409), que no se puede inyectar SQL, y las restricciones de la base de datos.
- **Migraciones**: se aplican una sola vez (también con dos procesos a la vez), no borran nada, no se abre una base de datos más nueva, una a medias se explica y las publicadas no cambian. Las transacciones: todo o nada, async con una sola conexión, anidadas, bloqueos con nombre y por fila, y un reintento ante un interbloqueo.
- **Concurrencia**, con dos conexiones: vencimientos generados a la vez (`[0, 2]`, sin 409), guardar un recurrente mientras se genera, la misma compra confirmada desde dos móviles a la vez (un solo pago) y revisar y agrupar artículos a la vez (pasa uno).
- **Tipos de MySQL**: céntimos hasta el máximo, milésimas, fechas DATE, JSON como texto exacto, colaciones (mayúsculas, tildes y espacios finales) y nombres de 40 caracteres con tildes.
- **Finanzas**: la importación de los datos del navegador (una sola vez, sin mezclar y conservando la copia), la regla del día 31, las cuotas que quedan, el formato del CSV, la proyección de recurrentes y las plantillas mensual y anual.
- **Acceso con cuentas**: arranque sin CUENTAS_CODIGO, rutas protegidas (401), el correo normalizado, la misma respuesta para un correo que no existe, cookie (con `Secure` si se pide) y caducidad de la sesión, cierre de sesión, sesiones en MySQL que sobreviven a un reinicio, y el bloqueo por intentos, por dispositivo y por correo, sin poder eludirlo con cabeceras inventadas. TestApi entra con la cuenta de ensayo de `fixtures/e2e-cuenta.json`, que siembra en el hogar inicial.
- **Tablas de la Despensa retirada**: las copias e importaciones financieras no tocan las pantry_* que conserva la base (CHECKSUM TABLE).
- **Tickets**:
  - el OCR de verdad con las imágenes de prueba;
  - la interpretación de las líneas (cantidades, pesos, descuentos, devoluciones, cifras y letras del IVA mal leídas) y la comprobación con el total;
  - varias capturas seguidas, otras tiendas y los nombres parecidos;
  - leer sin guardar nada, con sesión, la huella del origen y la validación de las imágenes y las franjas.
- **En el navegador**:
  - sin sesión solo se ve la pantalla de entrada, sin pedir datos financieros ni ejecutar la migración del navegador, y `#despensa` lleva allí o, con sesión, al Resumen;
  - entrar con correo y contraseña, una contraseña mal, cerrar sesión y sesión caducada;
  - crear la cuenta con una invitación del buzón, una invitación usada o caducada, y recuperar la contraseña con el enlace del buzón;
  - hogares en dos navegadores: no ven lo del otro, invitar desde Ajustes, quitar a un miembro con la app abierta (vuelve a la entrada en su siguiente acción) y salir del hogar;
  - escanear un ticket desde Compras, confirmar la compra y no poder registrarla dos veces.
