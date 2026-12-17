# Decisiones

Por qué Cuentas claras es como es. Cada entrada dice qué se decidió, por qué y qué consecuencias tiene. Las nuevas van al final.

## De la app

**Céntimos enteros.** 12,34 € se guarda como `1234`. Nunca se suman decimales, así que no hay errores de redondeo. El campo de importe acepta `12,5`, `12.50` o `1.234,56`.

**Fechas sin hora.** Se guardan como `"2026-10-28"`, para que el cambio de zona horaria no mueva un gasto de día. La fecha de «hoy» la pone el navegador, no el servidor; el servidor solo usa la suya de respaldo.

**Real y previsto.** Un movimiento pagado cuenta en el mes de su fecha de pago, y uno pendiente, en el mes de su fecha prevista. El resultado previsto es lo cobrado más lo pendiente de cobrar, menos lo pagado y lo pendiente de pagar en ese mes. El [sistema visual](frontend.md#estilos) distingue ambos incluso sin color.

**Recurrentes.** Al abrir la app se crean los vencimientos que falten hasta el final del mes siguiente, como pendientes. Cada vencimiento se identifica por recurrente + fecha programada con un índice único, así que no puede existir dos veces aunque se abran varias pestañas a la vez. Si se borra un vencimiento, se anota para no volver a crearlo. Si cae en un día 31 y el mes no lo tiene, se usa el último día del mes.

**Plantillas mensual y anual.** *Resumen* tiene dos vistas, Mes y Año, que comparten los cálculos: reciben un periodo (`shared/finance/period.ts`) en lugar de un año y un mes, así que una columna del año coincide siempre con ese mes. El mes añade un detalle por categoría y subcategoría. El año añade la evolución mes a mes, una tabla de categorías × meses y el presupuesto anual (el mensual × 12). Las dos se descargan como hoja de cálculo con el formato del CSV.

**Proyección de recurrentes.** Para los meses posteriores al horizonte, los vencimientos se calculan al vuelo y cuentan en la previsión como pendientes, marcados como «proyectados». No se guardan: no aparecen en Movimientos ni se pueden pagar hasta que la app los crea. Respetan las cuotas, la fecha de fin y los vencimientos eliminados.

**Marcar como pagado** modifica el mismo movimiento (estado y fecha de pago), no crea otro. Se puede ajustar el importe final, por ejemplo en una factura de luz.

**Categorías** con un nivel de subcategorías (Vivienda › Luz). El gráfico y los presupuestos usan la categoría principal. La de ingresos se llama «Otros ingresos» para no confundirla con «Otros».

**Copias.** Restaurar valida todo el archivo (tipos, importes, fechas, ids repetidos y referencias) y pide confirmación antes de sustituir nada. El servidor lo vuelve a validar con las mismas reglas. El CSV usa `;`, coma decimal, fechas dd/mm/aaaa y gastos en negativo, para que Excel o LibreOffice lo abran bien.

**Sin tablas de cuentas, vivienda, préstamos ni seguros.** La app no lleva saldos, Vivienda o Coche son categorías y una financiación es un recurrente con cuotas: así no se duplica información.

**Un código para toda la casa, no usuarios.** Basta para que nadie vea las cuentas por la red de casa, sin altas ni contraseñas. Las sesiones viven en memoria (reiniciar el servidor obliga a escribir el código), y la cookie es HttpOnly y sin `Secure`, porque la app va por HTTP en casa. Por eso no debe exponerse a Internet.

**Tickets con OCR local.** Los tickets se leen con tesseract.js y el modelo de español de `@tesseract.js-data/spa`, los dos en `node_modules`: no hace falta Internet ni una cuenta en ningún servicio, y las compras no salen de casa. Cada importe se lee varias veces: el texto, la banda de importes solo con cifras y, con imágenes de pantalla, esa banda a otra escala (ver «De la lectura de tickets de Lidl Plus»). Sin una banda clara (otro formato de ticket), si la relectura del final de la línea no trae ningún importe, se repite una vez con un margen más ajustado (Tesseract es sensible al margen; la medición está en el lector): una lectura más que comparar, nunca un importe aceptado sin más. El total del ticket sirve de comprobación, nunca para decidir el importe de una línea. Lo que no se puede asegurar se marca para revisar en lugar de inventarlo. El lector se abre la primera vez que se usa y se cierra tras 5 minutos sin uso. Las imágenes no se guardan.

**Por compras, no por inventario.** Contar lo que hay en casa es pesado y se desactualiza; con los tickets la app ya sabe qué se compró y cuándo. Por eso los productos nuevos se siguen por compras, y contar queda como opción.

**Sin service worker.** La app se puede añadir a la pantalla de inicio (manifest e iconos), pero no funciona sin conexión: va por HTTP en la red de casa, donde un service worker no se puede registrar (exige HTTPS salvo en localhost), y los datos están en el servidor. Lo que sí se aligeró es la carga: archivos aparte con un `import()` dinámico (`lazyComponent`, sin el retraso de 300 ms de `<Suspense>`) y solo la fuente latina (UX-06, `docs/frontend.md`).

**Accesibilidad.** Formularios con etiquetas y errores asociados, foco en el primer campo con error, ventanas modales nativas (`<dialog>`), navegación con teclado y contraste AA en modo claro y oscuro, revisado con axe sin incidencias.

## De la reestructuración (octubre de 2026)

**Arquitectura hexagonal modular en el servidor.** Cada área es un módulo (auth, finance, pantry, tickets y health), con casos de uso separados de HTTP y de SQL, y puertos para cada dependencia externa. server/app.ts los compone a mano: sin contenedores de inyección ni ORM. Así se puede cambiar o probar una pieza sin tocar las demás, y un agente sabe dónde va cada cosa. Lo vigila `tests/architecture.test.ts`. Detalle en `docs/arquitectura.md`.

**El dominio compartido en `shared/`.** La lógica pura que usan la web y el servidor dejó src/domain/ y se reparte por áreas (`common`, `finance`, `pantry` y `tickets`, con `tickets → pantry → common` y `finance → common`). No importa paquetes ni Node, y `tsconfig.shared.json` lo comprueba sin tipos de Node ni de Vite. Se importa con `#shared/…` (campo `imports` de `package.json`), que funciona igual en tsx, Vite, Vitest y `tsc -b`, sin dependencias nuevas.

**Puertos síncronos y una sola UnitOfWork** (hasta la fase MYSQL, que los hizo async: ver abajo). better-sqlite3 es síncrono y sus transacciones no admiten trabajo async (lanza un error si se intenta), así que los puertos de persistencia y `UnitOfWork.run` eran síncronos. Solo el OCR era async. Hay una única UnitOfWork, creada en server/app.ts y compartida: cuando tickets crea un producto con el caso de uso de la despensa, la transacción se anida (savepoint) y todo sigue siendo atómico.

**Un reloj y unos ids comunes.** Antes, auth recibía un reloj en milisegundos y la despensa un `now` en ISO. Ahora hay un `Clock` (`nowMs`, `nowISO` y `today`) y un `IdGenerator` en server/common/ports.ts. Los ids de la despensa y los tickets salen del mismo `crypto.randomUUID` que los de finanzas (UUID v4 igual que antes).

**Hasher para las huellas de los tickets.** `node:crypto` no puede estar en application/, así que el SHA-256 de las huellas va detrás de un puerto (`Hasher`). El texto del que sale cada huella está en server/modules/tickets/domain/ticketIdentity.ts, y un test golden asegura que las huellas ya guardadas siguen coincidiendo.

**Lo que se quedó en el SQL.** Qué líneas cuentan para el ritmo de compra (con producto, verificadas y no «para una ocasión») se filtra en la consulta, para no leer todas las líneas. La agrupación y las devoluciones están en el dominio.

**`imageInfo` junto al lector.** Leer el tamaño de una imagen PNG o JPEG lo usan el router de Express, para validar, y el lector, para medir. Estuvo en server/common/ para que ningún adaptador importara otro; desde RET-01 está en `ocr/imageInfo.ts` y el router lo importa de `ocr/index.ts`.

**Migraciones congeladas.** Las migraciones publicadas no se editan, y un test guarda su huella. Al pasar el dominio a `shared/` solo cambió la línea del import de `DEFAULT_CATEGORIES` en la 001, porque la ruta antigua dejaba de existir; el SQL y los datos son los mismos.

**La web por funcionalidades.** `src/features/{auth,finance,pantry,tickets}` con su `index.ts`, más `src/ui/` (genérico) y `src/api/` (el cliente). Solo los clientes hacen peticiones. En la reestructuración solo Pantry usaba los diálogos de Tickets. [Compras](#de-compras-16-de-diciembre-de-2026) añadió el uso del escáner desde Finance. Las dependencias actuales están en [frontend](frontend.md).

**Documentación para agentes.** Un `AGENTS.md` en la raíz, en cada zona, en cada módulo y en cada feature, con un `CLAUDE.md` al lado que solo contiene `@AGENTS.md`, y reglas cortas en `.claude/rules/`. Lo comprueba `tests/docs.test.ts`. `.claude/settings.json` impide que un agente lea `server/data/` y `.env`.

**better-sqlite3 12.11.1.** La 13 no trae binarios para Windows con Node 24 y `npm install` falla al compilarla; la 12.11.1 instala los suyos precompilados. Desde la fase MYSQL el servidor no lo usaba: solo el esquema de antes (tools/sqlite/) y el importador, y por eso pasó a `devDependencies`. En RET-04 se quitó con ellos; sigue en la etiqueta git `express-final`.

**Pruebas e2e con el Chrome instalado.** En el equipo de desarrollo la descarga de Chromium de Playwright caduca; `CUENTAS_E2E_CHANNEL=chrome` usa el Chrome del sistema (una opción que ya tenía `playwright.config.ts`).

**Los tipos de las e2e también se comprueban.** `e2e/` y playwright.config.ts (la de Express, quitada en RET-02) no estaban en ningún tsconfig. Ahora `tsconfig.e2e.json` los incluye en `tsc -b`, con la librería DOM porque el código de `page.evaluate` se ejecuta en el navegador.

**Cómo se hizo.** Se hizo en pasos pequeños y con `npm run check` en verde en cada commit. Primero se midió la línea base: 359 tests de Vitest y 46 pruebas e2e. Los movimientos se hicieron con `git mv` y en commits separados de los que reparten la lógica. Antes de tocar los tickets se escribió un test golden de las huellas con el código de entonces. Al terminar hay 376 tests, porque se añadieron 17 (arquitectura, documentación y guardas) y no se quitó ninguno, y siguen pasando las 46 pruebas e2e.

## De la fase MYSQL (noviembre de 2026)

**MySQL local en lugar de SQLite, antes que .NET.** La persona administra sus datos con MySQL Server 8.4 y MySQL Workbench. Se cambia primero el motor, con el mismo Express y la misma API, para que el corte de datos y el de backend no lleguen a la vez: el backend .NET usará después esta misma base. Detalle y estado en [STATUS.md](migration/STATUS.md).

**mysql2 con SQL explícito, sin ORM.** mysql2 es un driver: las consultas siguen escritas a mano, con parámetros, como con better-sqlite3. El pool usa `decimalNumbers` y `dateStrings` (DECIMAL como número y fechas como texto, nunca un `Date`) y una sentencia por llamada.

**Puertos async y una UnitOfWork con una conexión.** Con MySQL todo lo que toca la base de datos es async. `UnitOfWork.run` usa una sola conexión de principio a fin (AsyncLocalStorage), y las llamadas anidadas se unen a la de fuera con un savepoint, como hacía better-sqlite3. Lo vigila `tests/architecture.test.ts`.

**Bloqueos explícitos.** better-sqlite3 lo serializaba todo; MySQL no. Las escrituras de finanzas toman la fila `finance` de `app_locks`, las de tickets la fila `tickets`, y lo que cambia productos los bloquea con `SELECT … FOR UPDATE` en orden de id. El bloqueo va siempre primero: con REPEATABLE READ, una lectura anterior fija una instantánea que no vería lo que otra conexión confirmó después. Un interbloqueo se reintenta una vez.

**utf8mb4_0900_bin en todo.** Compara como SQLite: mayúsculas, tildes y espacios finales cuentan. La colación por defecto (`utf8mb4_0900_ai_ci`) uniría ids y claves distintas, y `utf8mb4_bin` iguala los espacios finales.

**El esquema en archivos .sql versionados.** `database/mysql/`, con su propio `schema_migrations`, para que .NET aplique exactamente lo mismo. La primera es la versión 5 (el esquema final de SQLite), y una migración a medias se explica en vez de continuar, porque el DDL de MySQL se confirma solo.

**Pruebas con MySQL real.** Ni SQLite ni falsos en su lugar: cada archivo crea sus bases `cuentas_test_*` y las borra. Los contratos de BASE-01 pasan sin tocar sus expectativas: la API no cambió. La prueba de atomicidad provoca una clave primaria repetida en vez de usar un trigger, que con el registro binario activo exige SUPER.

## Del backend .NET (noviembre de 2026)

**MySqlConnector con SQL explícito, solo en Infrastructure.** Es el proveedor de .NET para MySQL, autorizado en DATA-01 con la versión exacta 2.6.2 (licencia MIT). Como mysql2 en Express, es un driver: las consultas siguen escritas a mano, con parámetros, y no hay ORM. Pomelo, el proveedor de EF Core, no tiene versión para EF Core 10. Ni Api ni las capas puras usan sus tipos: lo vigila ArchitectureTests.

**Las mismas migraciones, incrustadas.** El ensamblado de Infrastructure lleva los .sql de `database/mysql/` tal cual, con el mismo historial, la misma clave de GET_LOCK, los mismos estados (base nueva, existente, a medias, más nueva) y los mismos mensajes que Express. Una base que migró uno la abre el otro sin tocarla. Las categorías iniciales se generan en C# como en `shared/finance/categories.ts`, y una prueba las compara con el contrato `http-testing.json`.

**El host .NET puede arrancar sin base de datos.** Sin CUENTAS_DB_USER sirve solo el acceso, y la salud responde 500. Así los E2E de acceso siguen aislados de cualquier base, y `playwright.dotnet.config.ts` lo fuerza aunque el entorno tenga CUENTAS_DB_*. Con CUENTAS_DB_USER, un fallo de MySQL impide arrancar, como en Express.

**Las reglas de tickets en C# siguen a JavaScript, no a .NET (TIC-01).** El corpus `fixtures/migration/rules-tickets.json` manda: C# tiene que dar el mismo resultado con la cultura es-ES y con la invariante. Por eso `backend/src/CuentasClaras.Domain/Common/` reproduce lo que .NET hace distinto: Math.round, String(x) y toFixed, trim y \s, toUpperCase y toLowerCase (con tablas generadas desde Node, porque la invariante de .NET no pasa «ı» a «I» ni «İ» a minúscula y su Unicode depende del Windows), JSON.stringify y las expresiones regulares (copiadas del TypeScript y traducidas al cargar). Lo que usa \p{L} con la bandera u se programa por puntos de código: RegexOptions.ECMAScript no admite \p{L}.

**Tickets sin Domain.Pantry.** ArchitectureTests no deja que un módulo de Domain use otro, y la despensa en C# es de PAN-01. Lo que las reglas de tickets necesitan de la despensa va en tipos propios mínimos: TicketVocabulary (frecuencias, unidades de compra y los límites MAX_PANTRY_CENTS y PANTRY_NAME_MAX), CatalogItem (id y nombre de un producto, para emparejar) y TicketPurchase (la compra que da el historial, con los campos de PantryPurchase). Desde PAN-01 existe Domain.Pantry y una prueba (backend/tests/CuentasClaras.Tests/PantryRulesCorpusTests.cs, TicketVocabularyTests) exige que sus valores coincidan con estos; la despensa leerá las compras por un puerto de lectura, como dice ARCHITECTURE.md. No se cambia la regla de arquitectura.

**La validación del cuerpo de los tickets, en Application.** validateTicketSave y validateLineUpdate reciben JSON sin tipar, como ReadCode recibe el cuerpo del login en Api. Pero usan reglas de Domain.Tickets (nameKey, lineProblems, checkTicket) y Api no puede referenciar Domain, así que están en backend/src/CuentasClaras.Application/Tickets/TicketRequests.cs y reciben un JsonElement (Undefined es «sin cuerpo»). `backend/src/CuentasClaras.Application/Common/JsonInput.cs` da la semántica de JSON.parse: undefined frente a null, typeof, ±Infinity y sustitutos sueltos. Un campo que es uno de varios textos (el origen del importe, el tipo de ajuste…) tiene que ser un texto: una lista como `["read"]` no vale, aunque String() la convierta en «read». La ruta convertirá el error en un 400 VALIDATION, como ReadCode.

**Una tabla de rutas por módulo y casos de uso que reciben el cuerpo (FIN-01).** Cada módulo registra sus rutas en una tabla (`backend/src/CuentasClaras.Api/Common/ApiRoutes.cs`) con las reglas de Express: barra final, mayúsculas en los segmentos fijos, HEAD como GET, 401 sin sesión antes de mirar nada en las finanzas, y parámetros decodificados con decodeURIComponent (un escape roto da el mismo 500 que Express) y la query como querystring de Node (un parámetro repetido no es un texto). Como Api no puede tocar Domain, el caso de uso recibe el JsonElement, lo valida con FinanceRequests (el mismo orden y los mismos mensajes que `shared/finance/backup.ts`, comprobados con el corpus `fixtures/migration/rules-finance.json`) y devuelve vistas de Application. Un host sin base de datos registra igualmente las rutas de datos y responde 500 si se usan, como la salud.

**La app real contra .NET en los E2E (FIN-01).** `playwright.dotnet.config.ts` ejecuta los `e2e/*.spec.ts` (al principio los mismos que Express; desde RET-02 son solo estos) contra Kestrel y una base propia (`cuentas_test_e2e_dotnet`), con la web construida aparte. Como .NET no tiene la ruta de reinicio de pruebas (y no debe tenerla), la base se vacía con SQL directo desde `e2e/dotnet/database.ts`, que comprueba antes en qué base está. Mientras se migraba, las pruebas pasaban a .NET con una etiqueta cuando existían sus rutas, y lo poco que la app pedía al abrir y aún faltaba se respondía en el navegador como con la base vacía; cada ID lo retiraba. Así cada entrega se comprobó con la interfaz real sin esperar a que estuviera todo. Desde TIC-04 no queda nada simulado y se ejecutan todas.

**Un alta no se repite por un fallo de red (FIN-02).** El id de un movimiento, un recurrente o una categoría nuevos se decide al abrir su formulario, así que reintentar después de un error envía el mismo registro (el servidor lo actualiza en lugar de crear otro). Y si la escritura se confirmó pero la relectura de los datos falla, la acción no se da por fallida: el diálogo se cierra y un aviso (tono `warning`) explica que se guardó y que basta con recargar la página. Vale igual con Express y con .NET.

**Los resúmenes, en el servidor solo con .NET (FIN-04).** .NET añade GET /api/summary/month y /api/summary/year, que calculan lo que enseñan las plantillas (cuenta, gastos por categoría, presupuestos, detalle, evolución y categorías por meses, con lo proyectado de los recurrentes sin guardarlo). Express no las tiene: mientras sea el backend de uso diario, la web sigue calculando en el navegador. Para no duplicar reglas, las dos formas salen de `shared/finance/summaryViews.ts`: las páginas lo usan contra Express, el generador del corpus lo usa para las expectativas y C# lo reproduce. La web elige al compilarse (`CUENTAS_BACKEND=dotnet`, por `define` en `vite.config.ts`), no preguntando al servidor: así no hay peticiones que fallan a propósito. Siguen en el navegador la lista de pendientes guardados (se pagan desde ahí), los CSV, los filtros y el estado de los recurrentes. Se quedó así mientras Express fue el backend de uso diario; desde RET-04 la web pide siempre los resúmenes a la API (sin la elección al compilarse) y la rama de Express ya no existe.

**Editar un producto exige la versión con que se abrió (PAN-01).** Antes, PUT /api/despensa/productos/:id sobrescribía siempre: si alguien pulsaba + en otro móvil (o editaba el mismo producto) mientras se editaba, el último en guardar pisaba al otro sin enterarse. Ahora el cuerpo lleva `expectedVersion`, la versión del producto con que se abrió el formulario, obligatoria y validada con el resto del cuerpo. El servidor bloquea el producto (FOR UPDATE) y, si la versión ya no es esa, responde 409 sin escribir nada. Es un cambio de contrato a propósito, en Express y en .NET a la vez, con los pasos nuevos en fixtures/migration/http-pantry.json. La web conserva lo escrito y ofrece «Volver a cargar el producto»: es la persona quien decide, porque reintentar sola con la versión nueva pisaría igual el cambio del otro. El POST de creación no lleva versión.

**Los contratos de la despensa para los tickets (PAN-01).** Tickets solo puede usar de Pantry lo que está en `Application.Pantry.Contracts` (lo vigila ArchitectureTests): IPantryCatalog, con lo que hoy usa de PantryApi (bloquear, leer, crear y listar productos), y sus propios registros (PantryItemView, NewPantryItem), porque Domain.Pantry no es visible desde Tickets. Lo implementa PantryCatalog con los mismos casos de uso que las rutas; dentro de una transacción de tickets se une a ella. Desde PAN-02 también aplica lo que deja un ticket en precio y cantidad (ApplyTicketPurchase); las revisiones llegan con PAN-03.

**La actividad es de la despensa, y las compras le llegan de los tickets (PAN-03).** En Express, GET /api/despensa/actividad está en el módulo tickets y pide las revisiones a la despensa. En .NET es al revés, como pide ARCHITECTURE.md: la consulta es de Pantry (PantryActivityQueries), con sus revisiones, y las compras le llegan por IPantryPurchaseHistory, un contrato de `Application.Pantry.Contracts` que implementa Tickets en Infrastructure (MySqlTicketPurchaseHistory, con el SQL de purchaseLinesSince y PurchaseHistory de Domain.Tickets). Así Pantry no conoce los tickets, y la respuesta es la misma.

**El OCR de .NET es el de Express, en un proceso Node aparte (TIC-02).** La persona eligió no cambiar de motor: tesseract.js con el modelo de español de node_modules, el mismo código (TesseractTicketReader) y las mismas dos pasadas. `ocr/ocrWorker.ts` (hasta RET-01, en server/modules/tickets/adapters/tesseract/) es una entrada fina que solo reconoce imágenes: no abre la base de datos ni la red. .NET la lanza con `node --import tsx` desde la raíz del repositorio (NodeTicketReader, en Infrastructure detrás de ITicketReader) y habla con ella por stdin/stdout, una línea JSON por petición, de una en una y con un tiempo máximo de 3 minutos; si el proceso muere o no responde, se para y la siguiente lectura arranca otro, y se cierra con el host. La ruta se puede cambiar con `CUENTAS_OCR_WORKER`. Si no arranca, la lectura da el 400 de siempre y la consola explica la causa. El coste: el host .NET necesita Node y node_modules mientras lea imágenes.

**Los bytes de las imágenes, como en Node (TIC-02).** Las huellas de origen de las imágenes se calculan sobre los bytes decodificados, así que .NET decodifica el base64 como `Buffer.from(texto, 'base64')`, que no rechaza nada: el byte bajo de cada carácter, `-` y `_` como `+` y `/`, lo demás se salta y para en el primer `=`. Convert.FromBase64String rechazaría cuerpos que Express acepta y daría otras huellas. La cabecera de PNG y JPEG se lee igual que `ocr/imageInfo.ts`. Lo fija el corpus `fixtures/migration/rules-ticket-read.json`.

**Preparar el corte sin cambiarlo (CUT-PREP).** Cambiar `npm run dev` a .NET **es** el corte, en cuanto la persona lo arranca con sus datos. Por eso los arranques de .NET van en scripts propios (`dev:dotnet`, `server:dotnet`, `build:web:dotnet` y `preview:dotnet`) y `npm run dev`, `server` y `preview` siguen con Express hasta que la persona confirme DATA-02 y su copia de MySQL. `tests/architecture.test.ts` lo vigila. Desde el 14 de diciembre de 2026 `npm run dev` y `npm run server` arrancan .NET, con autorización de la persona, y Express se quitó en RET-04: se conservan los scripts `*:dotnet`.

**El .env, solo si el arranque lo pide (CUT-PREP).** Express lo lee porque sus scripts pasan `--env-file-if-exists=.env` a Node, no porque el servidor lo busque. El host .NET hace lo mismo con la misma opción (EnvFile, en Api/Composition), y los scripts `*:dotnet` se la pasan: así la persona tiene un solo `.env` para los dos backends, y las pruebas y las e2e, que arrancan el host sin la opción, nunca leen el de nadie. El formato es el del `--env-file` de Node, con el entorno por delante, salvo dos cosas a propósito: un BOM al principio se ignora (Node lo deja pegado a la primera clave, y el Bloc de notas puede guardarlo) y `CLAVE=` seguida solo de espacios es un valor vacío (Node se come la línea siguiente). Sin dependencias: Microsoft.Extensions.Configuration no lee `.env`.

**`dotnet run` desde la raíz del repositorio.** `dotnet run` arranca el programa en la carpeta del proyecto, así que un `.env` relativo no se encontraba (el worker del OCR sí, porque también se busca desde la carpeta del programa). RunWorkingDirectory, en el `.csproj` de Api, lo arranca en la raíz, como npm arranca Express.

**La web elige backend con `--mode dotnet`.** Los scripts no pueden fijar variables de entorno igual en Windows y en Linux sin una dependencia (cross-env), así que `vite.config.ts` mira el modo: con `--mode dotnet`, `/api` va a 3201 y la web se compila para .NET (`__CUENTAS_BACKEND__`). `CUENTAS_BACKEND` y `CUENTAS_API_URL` siguen valiendo, y las e2e de .NET los usan. Desde RET-04 no hay modo express ni `__CUENTAS_BACKEND__`: `vite.config.ts` envía `/api` siempre a .NET (3201, o `CUENTAS_API_URL`).

**tsx es una dependencia de ejecución.** Con él arrancaba Express (`npm run server`, hasta RET-04) y el host .NET lanza el worker del OCR (`node --import tsx`). Como dependencia de desarrollo, `npm install --omit=dev` dejaba los dos sin arrancar; hoy lo necesita el OCR.

## De la lectura de tickets de Lidl Plus (noviembre de 2026)

**Medir antes de cambiar.** Las pruebas estaban en verde, pero ninguna usaba una imagen de Lidl Plus como la que da la app. Con un ticket real, la lectura perdía la mitad de los productos y dejaba cifras mal sin aviso.

Antes de tocar nada se hizo un banco de medida (`tools/banco-tickets/`, en `docs/pruebas.md`):
- mide el mismo camino que la app: la preparación del navegador, el lector real y `parseTicket`;
- usa tickets sintéticos con el formato de Lidl Plus, en sus variantes, y los reales de la persona, que no salen de su carpeta.

Cada cambio de la lectura se decide con su tabla. Lo que cuenta primero es **ninguna cifra mal sin marcar**; después, cuántas líneas salen limpias. La tabla de partida está en `tools/banco-tickets/partida.md`.

**La escala, por la altura de las letras y no por el ancho.** Antes, toda imagen se llevaba a 1300-1800 px de ancho. La imagen completa de Lidl Plus (1080 px, mayúsculas de unos 27 px) se ampliaba así a mayúsculas de unos 33 px, y con letras tan grandes Tesseract separa la columna de importes y la pierde, a veces en una franja entera. No es una pendiente sino un precipicio.

Ahora se mide la altura de las mayúsculas en la imagen y se escala para dejarla en `TARGET_TEXT_HEIGHT` = 21 px. Medido con el banco sintético (18 casos):

| Altura objetivo | Líneas limpias |
| --- | --- |
| 20 px | 85 % |
| 21 px | 88 % |
| 22 px | 85 % |
| 24 px | 43 %: «grande» cae al 2-7 % |

Con el ticket real, de 21 a 24 px iba bien y desde 25 px se hundía. Se elige 21 px, que es lo mejor y queda a 3 px del precipicio. Si la letra no se puede medir (no hay renglones claros), se usa la escala de antes. El aviso de poca resolución también pasa a la altura de las letras: menos de unos 12 px.

**Varias capturas se unen por la imagen, no por el texto.** Unir por el texto exigía que la siguiente captura empezara por las líneas repetidas, y siempre empieza por la barra de estado, la cabecera y una línea cortada. Con 3 capturas sobraban productos y aparecía «Ticket de compra» como producto.

Ahora el navegador las une antes de leer:
1. Quita las filas iguales a la misma altura en todas (con tolerancia para el reloj y la batería).
2. Busca cuánto se desplaza cada captura respecto a la anterior. Compara huellas de filas, solo en las que tienen texto, porque las filas en blanco coinciden en cualquier sitio.
3. Pega lo nuevo desde la mitad del solape, donde las dos tienen renglones enteros.
4. Si vienen desordenadas, las ordena por los solapes.

Una pareja que no se solapa con claridad no se inventa: se avisa antes de leer y va por separado a la unión por texto. No se solapa con claridad si la diferencia es alta o si hay otro desplazamiento casi igual de bueno.

**Recortar al papel, e invertir si hace falta.** Con fondo oscuro alrededor del papel (el modo oscuro, o una foto sobre una mesa), Tesseract partía las líneas en nombres e importes. Ahora se recorta al papel: las columnas y filas del color del papel, contando como papel las filas con los dos márgenes en blanco (así el logotipo, las rayas y los recuadros no lo parten). Si el papel es oscuro con letras claras, se invierte.

**Releer la banda de importes de todas las líneas.** La segunda pasada del OCR releía el final numérico de cada línea a partir de sus palabras, y solo en las que parecían dudosas. Si Tesseract no devolvía la columna de importes de un trozo, no había nada que releer, y el analizador perdía esos productos o los dejaba sin importe.

Ahora el lector calcula con todas las líneas de la imagen dónde está la banda de importes (`ocr/amountColumn.ts`):
- empieza tras las 20 columnas del nombre, en la de las multiplicaciones;
- llega al borde derecho, con la letra del IVA;
- relee esa banda en todas las líneas de producto.

Así una línea siempre tiene dos lecturas de su importe y la relectura nunca lee el nombre. En el banco sintético (18 casos), con la imagen ya preparada por la fase anterior, deja las líneas limpias igual (615 → 616 de 696) y cuesta un 4 % más de tiempo de lectura (91 → 95 s). Es la red para cuando se pierde la columna.

**Una tercera lectura para votar.** Dos lecturas de la misma imagen a la misma escala pueden equivocarse igual: «1,22» por 1,29 en las dos. Por eso el lector lee la banda de importes una vez más, a otra escala:
- la banda entera de cada franja, ampliada 1,5 veces y leída de una vez (una llamada por franja, no una por línea);
- decodificar y reescalar el PNG se hace con `node:zlib`, sin dependencias;
- cada renglón leído va a la línea con la que más solapa en altura, en `rereads`.

Cuesta unos 3 s en todo el banco. Con la banda bien calculada llega a 685 de 696 líneas y da el importe correcto en 677. Si se exige que coincidan al menos dos lecturas y que ninguna diga otra cosa (contando como desacuerdo una lectura deformada como «0,739»), saldrían limpias 663 líneas (95 %) sin ninguna cifra mal aceptada. Se midió antes de la fase 4 y de la fusión, con otras imágenes; con las de hoy y FIX-02 (que exige la lectura del texto), la tabla está en `tools/banco-tickets/despues.md`: {CLEAN} limpias y {SILENT} mal sin marcar. Con fotos en JPEG no hay tercera lectura. Leer el banco pasa de 88 s (partida) a 111 s: 1,27 veces.

**PNG para las imágenes de pantalla.** Una captura o la imagen de la app tienen el fondo liso y van en PNG, sin las manchas del JPEG alrededor de las cifras. Las fotos van en JPEG, igual que una franja que no quepa en los límites. El cuerpo de la lectura (`franjas`) y sus límites no cambian.

Lo que cuesta: la huella de origen sale de los bytes de las franjas, así que un ticket guardado con la preparación de antes y vuelto a escanear sale como **posible duplicado** (misma tienda, fecha, hora y total), no como repetido. Lo comprueba server/modules/tickets/tickets.test.ts.

**Votar el importe: sin dudas solo si las lecturas coinciden.** Con la tercera lectura, el analizador da un importe por bueno sin marcarlo solo si la lectura del texto y al menos otra dan exactamente esa cifra y ninguna dice otra cosa (desde FIX-02, abajo). Cuentan como desacuerdo una lectura deformada («0,739») y una cifra sin coma, también la que se descarta por estar en el nombre.

**Qué cifra sin coma sale del nombre (FIX-01).** Antes se descartaba cualquier cifra sin coma que empezara por un número del nombre, y no contaba para nada. Con «LECHE ENTERA 1L», una lectura «149» se descartaba por empezar por «1». Entonces bastaban las dos relecturas de la banda, que son el mismo recorte y pueden equivocarse igual («1,43»), para dar la línea por buena.

Ahora:
- solo se descarta si es igual a un número del nombre, o si empieza por uno de dos cifras o más («SERVILLETAS 100U» y «100»; «MANTEQUILLA 250G» y «2506»);
- aun descartada, no deja votar, porque «100» también puede ser «1,00» sin la coma;
- si dice otra cifra que el importe elegido, la línea se marca: «Las lecturas del importe no coinciden».

Los casos están en `shared/tickets/ticketSafety.test.ts` (4e y 4f) y en el corpus.

Cuando coinciden así, se quitan las marcas que solo eran sospechas:
- «Lectura de baja confianza»;
- «solo se lee en la relectura»;
- la letra del IVA leída como cifra;
- las letras leídas como cifras.

Con solo dos lecturas (fotos en JPEG) todo sigue como antes. En el banco sintético, estas reglas no dejan ninguna cifra mal sin marcar (antes, 22). Se ha medido también releer cada línea sobre la banda ampliada, en lugar de a su escala: dejaba todas las líneas con la misma lectura y se descartó.

**La segunda relectura con margen ajustado, solo sin banda (`48093ae` y la fusión `c622210`).** Tesseract es sensible al margen que se deja alrededor del importe. En la captura real de Lidl Plus, la relectura de cifras de «BOLSA DE COMPRA 0,15 C» no traía nada con forma de importe. Por eso, si la relectura del final de una línea no trae ningún importe, se repite una vez con un margen de 0,15 en lugar de 0,35 (TAIL_RETRY_PAD, en `ocr/TesseractTicketReader.ts`). Medido con OCR real en 7 imágenes: arregla las 4 relecturas sin importe y no cambia ninguna otra.

Al fusionarlo con la relectura de la banda de importes (fases 0-4), se quedó solo para cuando no hay banda clara, que es donde se midió. Sobre la banda, con la imagen sintética de los cupones sin preparar, arreglaba «INSTANT NOODLES» pero estropeaba otras dos relecturas: no entra sin medirlo con el banco y con tickets reales.

**La votación necesita la lectura del texto (FIX-02).** La banda y la banda a 1,5× son el mismo recorte a dos escalas, con la misma lista de cifras permitidas: se equivocan igual. Hasta FIX-02, si el texto no traía importe, esas dos bastaban para dar la línea por buena y quitaban la marca «El importe solo se lee en la relectura de cifras». Ahora solo vota una lectura del texto que coincide con otra. Con tickets reales se podrá medir si las dos de la banda merecen votar solas; mientras, la línea queda marcada.

**Tres lecturas iguales también se equivocan: el IVA dice dónde mirar (FIX-02).** En el banco, «ZANAHORIA BOLSA» de grande/completa-400 se leyó 0,73 en el texto, en la banda y en la banda a 1,5×, y era 0,79. Solo lo delataban el total y el desglose de IVA del grupo A. La confianza de Tesseract (52 en esa palabra) no sirve sola: marcar por debajo de 55 costaba 32 líneas limpias y bien leídas.

Ahora, si un grupo del desglose de IVA no cuadra (o, sin desglose concluyente, el total), se marcan las líneas de ese grupo sin ninguna marca cuyo importe, cambiando una sola cifra por otra que el OCR confunde con ella, haría cuadrar la cuenta: «Con 0,79 €, el desglose de IVA A cuadraría: comprueba esta cifra en la imagen».
- El total sigue sin cambiar ninguna cifra: solo dice dónde mirar.
- Las parejas que se confunden son 0-6, 0-8, 0-9, 1-4, 1-7, 2-7, 3-5, 3-8, 3-9, 5-6, 5-8, 6-8 y 8-9.
- No se marca la línea que comprueba su multiplicación, ni se marca nada si ninguna cifra explica la diferencia.

En el grupo A de ese ticket (20 líneas), solo la zanahoria cumple la condición.

**Cómo es un producto, solo en Lidl (FIX-02).** «Una línea sin importe que no va en mayúsculas no es un producto» vale para Lidl Plus, pero se aplicaba a cualquier tienda: en un ticket pegado con minúsculas y el importe en la línea siguiente, el producto y su importe acababan en «Texto que no parece un producto». Ahora, fuera de Lidl, esa línea se queda como producto y toma el importe de la de debajo.

Del mismo modo:
- «5 KG PATATAS 2,99 B» es un producto, no una línea de peso ni 5 unidades;
- una línea con solo la fecha («28.10.2026 14:32») no es la hora de la barra de estado;
- la cabecera de Lidl acaba también en una línea «… S.A.U.», con la misma definición para el lector y el analizador.

**Unir capturas sin perder filas (FIX-02).** El plan de la unión es una función pura con tests (`src/features/tickets/ticketPlan.ts`), y el navegador lo calcula en un Web Worker, con el hilo principal como respaldo:
- una captura que cabe entera dentro de la anterior (por ejemplo, con un aviso de la app tapando parte del ticket) se trata como repetida, en lugar de recortar la anterior y perder sus últimas filas;
- antes de leer se avisa también cuando no se pueden unir por tamaño, por el color del texto (claras y oscuras) o por los bordes del papel;
- el solape se busca de grueso a fino: primero con la media de cada 4 filas y luego, fila a fila, alrededor de los 8 mejores candidatos, unas 8 veces más rápido y con el mismo resultado en las pruebas;
- lo calculado al elegir las imágenes (cada imagen con su giro y cada plan) se guarda y se reutiliza al leer.

**Los cupones: lo distinto, marcado, y como mucho una línea (FIX-02).** Con la fusión de `c622210`, el test del OCR real de la captura sintética de cupones dejó de pedir la cantidad y el precio exactos: solo que lo distinto quedara marcado. La regla del lector decía que ninguna línea de las imágenes de prueba puede empeorar.

La única línea que cambia es la 1.ª «INSTANT NOODLES»: pierde «2 × 0,65», pero el importe (1,30) sale bien y queda marcada. Releer la banda con el margen ajustado la arregla, pero estropea otras dos. Por eso:
- el test exige que lo distinto quede marcado y que sea como mucho una línea;
- la regla del lector es ahora que ninguna cifra quede mal sin marcar y que las limpias del banco no bajen;
- una línea de las imágenes de prueba puede pasar de bien a marcada solo si el banco no empeora, y se anota en su test (server/modules/tickets/AGENTS.md).

**La PROMO sangrada es del producto de encima, por confirmar.** La decisión anterior era no asignar nunca una promoción por cercanía. Pero en el ticket de Lidl Plus, «PROMO LIDL PLUS -0,14» va en azul y sangrada justo debajo de su producto, como un «Desc.», y el desglose de IVA lo confirma: su grupo suma los artículos menos la promoción. Como ajuste general, además, impedía comprobar el desglose de IVA.

Ahora una PROMO sangrada justo debajo de un producto se le propone como descuento:
- sangrada quiere decir más a la derecha en la imagen o, en un texto pegado, con más espacios delante;
- queda marcada para confirmarla;
- el desglose de IVA, ya concluyente, comprueba el grupo.

Sin indicios de sangrado (el texto de Tesseract sin posiciones), sigue siendo un ajuste general. Los cupones también siguen siéndolo.

**Ningún producto desaparece sin decirlo.** Si Tesseract pierde la columna de importes o la línea «EUR», el analizador se quedaba en la cabecera y se saltaba los productos. Ahora, pasada la cabecera de Lidl (empresa, código postal o NIF), una línea en mayúsculas es un producto aunque no tenga importe, y entra marcado.

Lo contrario también se cuida:
- una línea sin importe que no parece un producto (texto de la app, restos) va aparte, a `nonProducts`, y la revisión la enseña plegada por si acaso;
- una línea que empieza como una de peso («34 kg …», «0,544 …») pero no se lee marca el producto de encima, en vez de crear un producto «kg».

**Unir capturas por texto, con tolerancia y avisando.** Cuando las capturas no se pudieron unir por la imagen, la unión por texto quita lo de la app de los bordes (barra de estado, «Ticket de compra», navegación). Después busca el solape aceptando una línea con una cifra confundida (mismo importe y nombre parecido) y una línea cortada al principio o al final. Si no lo encuentra, avisa («No se ha encontrado dónde se solapan las capturas 1 y 2…») en lugar de repetir líneas sin decir nada.

## De la retirada de Express (diciembre de 2026)

**Quitar Express entero, sin esperar al móvil (RET-01 a RET-04).** La persona lo decidió el 15 de diciembre de 2026, con la copia del 14 dada por buena. Con él se fueron el importador y el esquema SQLite, porque la copia de antes solo tenía pruebas (DATA-02). La vuelta atrás es la etiqueta git `express-final`, no un segundo servidor que mantener. `server/data/` se queda fuera de git y no se toca: es de la persona.

**Lo que probaba Express, en .NET.** Antes de borrar una prueba de Express se comprobó que .NET la tenía (los corpus HTTP, la atomicidad de los tickets, el arranque, MySQL); el OCR real de los tickets, que solo probaba Express, pasó a `ocr/realTickets.test.ts`. Vitest ya no usa MySQL; mysql2 queda como dependencia de desarrollo, solo para vaciar la base de los e2e.

**La web, para un solo backend.** Sin el modo express de Vite, la web pide siempre los resúmenes a la API (FIN-04): ya no los calcula en el navegador.

## De la interfaz (diciembre de 2026)

**Portada con la cesta (17 de diciembre de 2026).** Para que se distinga dónde entrar y qué es solo un ejemplo, la [pantalla de entrada](frontend.md#cómo-está-hecho) reúne la marca y el título en una sola cabecera con los dos accesos. La línea de corte del ticket deja debajo los tres pasos con cifras inventadas. La cesta se sirve con la app y es decorativa. Las pantallas de invitación y contraseña conservan su cabecera compacta.

**Color «Ticket» (16 de diciembre de 2026).** La persona pidió cambiar el color de toda la app sin tocar la forma de la Etiqueta colgante: «el color actualmente es pésimo». El agente de diseño propuso tres paletas y la persona eligió la recomendada. Su idea es la de un ticket: lo impreso en negro sobre blanco, lo que haces tú en azul de bolígrafo y Hoy en amarillo subrayador. Es la que mejor deja leer las cifras. Además, el azul se distingue del rojo con cualquier tipo de visión del color, cosa que no ocurría con el rosa del modo oscuro, que se confundía con lo vencido. La acción deja de pintar datos: antes el ciruela servía a la vez para los botones y para las barras de lo pagado, y todo parecía pulsable. Se descartaron Manila (verde botella sobre papel de envío, porque el verde y el rojo se distinguen peor con daltonismo) y Pizarra (tinta y lima, porque la acción compartía tinta con «Real» y resultaba fría). El precio de la elegida es que el azul es el color convencional de enlaces y bancos, así que la identidad descansa más en la forma. `tests/contraste.test.ts` vigila el contraste.

**Respuesta al pulsar «Tinta».** Antes, `brightness(.86)` volvía de golpe y dependía del color: no hacía nada sobre negro, apagaba las acciones claras del modo oscuro y le quitaba la sombra al botón flotante. Además, la escala .988 no se notaba en los botones pequeños y el resaltado de pasar por encima se quedaba pegado en el móvil. Ahora el fondo se tiñe hacia el color del texto y vuelve con una transición que se puede interrumpir. El «ocupado» de la acción principal es su ojal girando, así el botón no se ensancha. Se descartaron mover solo el ojal sin escala (B) y cambiar solo el color (C, poco físico en un toque rápido).

**Sencillez antes que identidad (17 de diciembre de 2026).** El 15 de diciembre (UX-08) la persona pidió llevar la Etiqueta colgante a todas las pantallas. Al verla aplicada así, tiene más adorno del que ayuda: el mismo motivo repetido en cada fila, bordes dentro de bordes y bloques que cambian de sitio entre pantallas hermanas. La app la usa gente de casa, casi siempre en el móvil y con prisa, para apuntar gastos y mirar cómo va el mes, y la persona quiere que sea amable y muy sencilla, igual de cómoda en el móvil que en el ordenador, con cada elemento visual puesto porque ayuda a entender algo. Por eso el diseño pasa a decidirse por este orden: sencillez, amable en el móvil y en el ordenador, consistencia entre pantallas y, al servicio de lo anterior, la identidad ([prioridades de diseño](frontend.md#prioridades-de-diseño)). La Etiqueta colgante no desaparece: se queda donde aporta significado (el ojal, que distingue lo confirmado de lo pendiente) y se retira donde solo decora o se repite, y el agente de diseño puede proponer simplificarla sin que el encargo lo pida. El color pasa a tratarse como una decisión central, con un único significado por color ([color](frontend.md#color)); la paleta «Ticket» se mantiene y no se cambia por otra sin que la persona lo decida. Antes de proponer nada, el agente audita lo que se repite sin aportar ([reiteraciones](frontend.md#reiteraciones)). El cambio es de las instrucciones del agente de diseño, de sus skills y de las guías: la interfaz no cambió ese día, y lo que ya se sabía que no cumple las reglas quedó anotado en la guía ([pendiente de revisar](frontend.md#pendiente-de-revisar)), en una lista que la primera auditoría tiene que completar. Las skills de terceros (frontend-design, animate e impeccable) se adaptaron con una sección local y sustituyendo solo las frases que mandaban lo contrario, en vez de dejarlas intactas bajo un prefacio: un archivo con órdenes opuestas se obedece a ratos. Para que Claude y Codex no vuelvan a decir cosas distintas (el agente de Codex seguía con la paleta anterior), `tests/docs.test.ts` compara los agentes y las skills de las dos plataformas.

## De Compras (16 de diciembre de 2026)

**Confirmar el gasto sin llevar el inventario.** La persona quiere saber cuánto le queda de Alimentación al volver del súper. Decide imputar el ticket entero, también limpieza e higiene, por el total pagado tras promociones y cupones. Revisar productos es opcional. El total confirmado fija el gasto y nunca se usa para reconstruir una línea dudosa.

**Dos recorridos con distinto acceso.** Cualquiera de casa puede seguir usando la Despensa y sus tickets. Para que eso no exponga las cuentas, solo con sesión se puede ver el efecto de la compra y decidir si crear un gasto o vincular uno existente. Escanear en Compras no publica el ticket. Movimientos ya reúne el gasto manual y el pagado en las subcategorías de Alimentación. Es la fuente del presupuesto, independiente de la estimación de la Despensa. El [plan de Compras](compras.md) recoge los casos de aceptación y su estado.

*Sustituida el 16 de diciembre de 2026 por «Retirar la Despensa» (abajo): ya no hay recorrido compartido.*

## De Productos y precios (16 de diciembre de 2026)

**Un detalle vacío es no tener detalle, y la revisión 0 es no tener revisión.** MySQL no puede distinguir una compra sin líneas ni ajustes de una sin detalle, y la revisión de C# es un entero. Por eso las dos formas se tratan igual en C# y en TypeScript: GET /api/data omite el detalle vacío y la copia no escribe la revisión 0. Así, restaurar lo que devuelve GET da lo mismo y el corpus de finanzas coincide exactamente. El coste es que «guardar sin artículos» y «no guardar» no se distinguen.

**Agrupar es exacto, y las variedades nunca se proponen.** Juntar solos nombres parecidos uniría Coca-Cola Original y Zero, y una comparación de precios falsa es peor que dos productos sin unir. La clave solo quita tildes, mayúsculas y puntuación ([glosario](glosario.md)); lo que se parece se sugiere en «Para revisar» y lo decide la persona con un alias. Un número suelto, con % o tras una unidad («0,0», «0%», «125G 0%») es una variedad y no se sugiere; solo el formato (unidad o envase) separa sugerencias.

**Tras un 409, «Volver a abrir» en vez de sobrescribir.** Si otro dispositivo cambió los artículos, reenviar con la revisión nueva pisaría su cambio (alias, agrupaciones, marcas). Como en la Despensa (PAN-01), decide la persona: el diálogo deja lo escrito a la vista, desactiva «Guardar artículos» y «Volver a abrir» carga lo de ahora. El coste es un toque más. Cada cambio sube la revisión aunque el detalle no cambie: es más sencillo y cada escritura acepta solo la vigente.

**Productos y precios se calculan en la web, sin versión en C#.** Las agrupaciones, los filtros, los precios por unidad y la cesta salen de GET /api/data en `shared/finance/products.ts` y `shared/finance/prices.ts`. El servidor no necesita esas reglas: no hay rutas de consulta nuevas ni corpus que mantener en dos lenguajes. El servidor solo valida y guarda el detalle, con las reglas de `shared/finance/backup.ts` portadas a C#. Si algún día el servidor tuviera que calcular precios, habría que portarlas con su corpus.

## De la retirada de la Despensa (16 de diciembre de 2026)

**Retirar la Despensa.** La persona pidió quitar la Despensa compartida por completo. Desde la primera fase de Compras, el recorrido tras comprar es Compras y Productos ([plan de Compras](compras.md)); la Despensa había quedado como vía compartida aparte, y la persona ya no la quiere en la app. Se eligió borrar el módulo Pantry y dejar Tickets en la lectura que usa Compras. Las otras dos opciones se descartaron: pasar la lectura a Finance mezclaba el OCR con las finanzas y rompía la frontera entre módulos, y solo ocultarla dejaba rutas públicas y código huérfano.
- **Lo que se quitó**: la vista sin código de la Despensa y `#despensa` (sin el código solo queda la pantalla de entrada; un `#despensa` antiguo lleva allí o, con sesión, al Resumen); las rutas /api/despensa/*, que ahora son rutas desconocidas (401 sin sesión, 404 con ella); el módulo Pantry de .NET; guardar un ticket compartido, emparejar sus líneas con productos y lo aprendido; el ritmo, el repaso y la lista; shared/pantry/ y sus corpus. Solo la salud y el acceso siguen siendo públicos.
- **Lo que se conservó**: la lectura de un ticket (POST /api/compras/leer, con sesión) con la misma respuesta (`suggestions`, `duplicate` y `possibleDuplicate` siguen, vacíos) y la huella del origen, que Compras guarda en `purchases.source_fingerprint` y no puede cambiar. Las pruebas del escáner pasaron a Compras.
- **Por qué los datos se quedan**: borrarlos no tiene vuelta atrás y la persona no lo ha autorizado. Las siete tablas `pantry_*` y la fila `tickets` de `app_locks` siguen en la base, sin uso, y la copia completa de MySQL las incluye. Borrarlas es la migración 009 (era la 008 hasta que la de hogares ocupó ese número), [propuesta en base de datos](base-de-datos.md#tablas-retiradas-de-la-despensa).
- **El coste**: quien usaba la Despensa sin el código ya no puede usar nada de la app.

## De los hogares (17 de diciembre de 2026)

**El bloqueo de finanzas es la fila del hogar, y el almacén falla sin hogar.** Con varios hogares, una sola fila `finance` en `app_locks` haría esperar a todas las casas entre sí. Cada escritura bloquea su fila de `households` (`SELECT … FOR UPDATE`), así que dos hogares avanzan a la vez y el mismo hogar sigue en serie, con `[0, 2]` y sin 409 al generar vencimientos. El hogar viaja en `HouseholdScope` (AsyncLocal) en lugar de en cada puerto, para no cambiar las firmas de todos los casos de uso. A cambio, olvidarse de abrirlo no puede convertirse en leer los datos de todos: MySqlFinanceStore y el bloqueo lanzan «Sin hogar en esta operación.». Solo lo abre el transporte. Hasta que la sesión lleve su hogar, abre siempre `hogar-inicial`. (La Tarea 4 lo sustituyó: desde entonces lo abre con el hogar de la sesión; ver «Cuentas de usuario en vez del código».)

**Cuentas de usuario en vez del código (Tarea 4 del plan de hogares).** Sustituye a «Un código para toda la casa, no usuarios», de arriba. Se entra con correo y contraseña; `CUENTAS_CODIGO` ya no se lee y, si sigue en el entorno, el arranque solo lo avisa. Las sesiones pasan de la memoria a MySQL (`sessions`, por el SHA-256 del token): cerrar sesión, cambiar la contraseña o quitar a alguien cortan el acceso al momento, y reiniciar no echa a nadie. La cookie sigue siendo `cc_sesion` con 64 caracteres hexadecimales, para no cambiar su lector; `Secure` se añade con `CUENTAS_COOKIE_SECURE=1`, porque en casa la app sigue yendo por HTTP. El hogar de cada operación sale de la sesión y lo abre ApiRouter; el cliente nunca lo manda.

**El correo se compara por su clave.** `users.email_key` es el correo sin espacios en los extremos, en NFC y en minúsculas invariantes (AccountEmail, en Domain): «Ana@X.es » encuentra la cuenta «ana@x.es». Se prefirió a `UpperInvariantLookupNormalizer` de Identity porque Application y Domain no pueden usar Identity, y la clave en minúsculas se lee mejor en la base.

**Intentos por IP y por correo, y la misma respuesta para un correo que no existe.** Siguen en memoria, con dos claves por intento y los mismos 5 fallos en 15 minutos: así no se prueba una contraseña desde muchas IP ni muchas cuentas desde una. El precio es que alguien puede bloquear 15 minutos la cuenta de otro fallando con su correo; en una app de casa se acepta. Un correo que no existe responde 401 «El correo o la contraseña no son correctos.», compara un hash para tardar lo mismo y cuenta como intento. El 429 dice «Demasiados intentos fallidos. Vuelve a intentarlo dentro de N min.», sin hablar de código.

**Identity sin UserManager (Tarea 5).** De ASP.NET Core Identity solo se usa el hash de contraseñas (PasswordHasher), desde Infrastructure/Auth. La validación de la contraseña (de 12 a 200 caracteres) es propia de IdentityPasswordHasher: no usa PasswordValidator, que exigiría dígitos, mayúsculas y símbolos. UserManager pide sus propios almacenes y transacciones, que no caben en el UnitOfWork, y Application no puede depender de Identity. Las cuentas, los hogares y los tokens son SQL explícito, como el resto.

**Tokens aleatorios guardados como hash.** Las invitaciones (7 días), las recuperaciones (1 hora) y las sesiones son 32 bytes aleatorios; la base solo guarda su SHA-256. No salen de DataProtection: guardados en MySQL se pueden revocar (pedir otra recuperación invalida la anterior) y garantizar de un solo uso, porque cada operación bloquea el token (`FOR UPDATE`) antes de leer nada más: dos aceptaciones a la vez crean una sola cuenta.

**El hogar, ambiental.** HouseholdScope (AsyncLocal) en vez de un parámetro en cada caso de uso de Finance: lo abre ApiRouter con el hogar de la sesión, y sin él el almacén y el bloqueo fallan cerrados. Las rutas del hogar (miembros e invitaciones) reciben además la sesión entera (`ApiRequest.Session`), porque necesitan saber quién es el titular.

**El correo, a archivos.** IEmailSender escribe cada correo en CUENTAS_BUZON_DIR (por defecto `.buzon/`, fuera de git): no hay SMTP ni nada sale a Internet. Las pruebas leen los enlaces de ahí. Para enviarlos de verdad hará falta un adaptador SMTP (pendiente antes del registro público). `npm run invitar` crea la primera invitación (`--hogar-inicial`: titular del hogar que dejó la migración 8, solo si aún no tiene titular).

**Entre hogares, 404.** Lo que es de otro hogar responde exactamente igual que lo que no existe: quitar a alguien de otro hogar da «Esa persona ya no está en el hogar.», y una invitación de otro hogar, «Esa invitación ya no existe.». Así no se revela qué hay en otras casas. Lo que se prohíbe por el papel (un miembro que intenta invitar o quitar) sí da 403 FORBIDDEN, porque es dentro del propio hogar.

**Recuperar responde siempre igual.** `POST /api/auth/recuperar` da `null` exista o no el correo, y solo escribe correo si existe. Tiene su propio límite (5 peticiones en 15 minutos por dispositivo y por correo, «Demasiadas peticiones…»), aparte de los intentos de entrar. Las invitaciones no comprueban si el correo ya tiene cuenta: lo dice el registro (409), para no delatar a nadie de otro hogar al invitar.

**Un solo titular, y nada de sesiones con la contraseña antigua (revisión de la fase 2).** `npm run invitar -- --hogar-inicial` toma la fila del hogar y no crea otra invitación de titular si ya hay titular o una invitación de titular pendiente. Aceptar una invitación de titular a un hogar que ya existe toma también la fila del hogar y, si entretanto ya tiene titular, responde como una invitación no válida. Recuperar bloquea la cuenta (`FOR UPDATE`) antes de leer nada. El login comprueba la contraseña fuera de la transacción, porque el hash cuesta. Por eso, dentro de ella bloquea la cuenta y compara su `security_stamp` con el que leyó: si un restablecimiento la cambió entretanto, no abre sesión y responde como una contraseña equivocada.

## Del ticket a Productos (17 de diciembre de 2026)

**Añadir los productos después reutiliza PUT /api/compras/:id.** Guardar solo el total sigue siendo válido, y un gasto con ticket sin artículos (o de antes de ellos) dice «Sin productos guardados» y ofrece «Añadir productos». Se lee el ticket otra vez y los artículos se guardan con `updatePurchase`, con el `importId` y la revisión del gasto guardado: el servidor ya lo admitía, así que no cambian .NET, la API ni la base. Nunca toca el importe, la fecha ni la categoría, y no crea otro gasto, así que el presupuesto no cambia. Lo mismo al volver a escanear el mismo ticket y, si otra foto del mismo papel tiene otra huella, eligiendo «Añadir los productos a …» entre los gastos del mismo importe y fecha: antes, el único camino era «Es otra compra distinta», que duplicaba el gasto.

**La misma huella sigue respondiendo 200 `existing`.** El criterio «no duplica» se cumple sin un 409: POST /api/compras con la huella de un gasto ya guardado devuelve ese gasto, como hasta ahora (`ConfirmPurchase.cs`). La revisión sí da 409 cuando otro dispositivo cambió la compra, y la web no pisa su cambio.

**«Gasto guardado» en vez de «Compra registrada», y un aviso que no bloquea.** El aviso tras confirmar distingue el gasto de sus productos («Productos guardados (n)» o «Sin productos guardados» con el paso siguiente), para que guardar solo el total no parezca haber guardado los artículos. Si el ticket que se lee para añadir productos no cuadra con el gasto (tienda, fecha o total), se avisa pero se deja guardar: la persona puede haber corregido el gasto a mano.

## Los espacios Personal y Hogar (17 de diciembre de 2026)

**Lo personal es un hogar privado de cada cuenta (enfoque B).** Cada cuenta tiene, además del hogar compartido, un hogar personal (`households.kind = 'personal'`, `users.personal_household_id`), y cada petición con sesión trabaja en uno de los dos. Así lo personal reutiliza el aislamiento entre hogares que ya está probado (claves compuestas, el bloqueo de la fila del hogar, vencimientos sin duplicados, Compras, Productos y el 404 entre hogares) sin tocar ninguna consulta de finanzas, y un gasto personal no resta nunca en el Hogar. Se descartaron un dueño en cada fila (cada consulta, clave y bloqueo tendría que filtrar también por dueño, y un olvido filtraría lo personal) y una marca «privado» sobre lo compartido (categorías y presupuestos seguirían siendo comunes, y lo personal restaría en el hogar).

**La cabecera solo elige entre los dos hogares de la cuenta.** `X-Cuentas-Espacio: hogar | personal` (sin ella, `hogar`, para que todo lo de antes siga igual) la lee ApiRouter en las rutas con sesión, y OpenSpace la convierte en un hogar: el de la sesión o el personal de esa cuenta. El navegador nunca manda un id, así que no puede abrir el personal de otra cuenta ni otro hogar. `/api/hogar*` no depende de ella: trabaja siempre en el hogar compartido de la sesión y bloquea esa fila, aunque la petición venga de Personal.

**El hogar personal nace en la primera petición con sesión.** No lo crea el registro ni la migración: lo crea OpenSpace la primera vez que la cuenta pide una ruta con sesión, sea del espacio que sea, con sus 27 categorías. Así `HouseholdScope.Other` (el otro hogar de la cuenta) nunca es null en esas rutas, y las cuentas que ya existían no necesitan una migración de datos. Bloquea la fila del hogar compartido y la cuenta (el orden global), vuelve a leer y solo entonces lo crea: diez primeras peticiones a la vez crean uno solo. Después, cada petición solo lo lee (una consulta). Su id sale de un generador propio y no del del host, porque no sale nunca del servidor y no debe gastar los ids de ensayo de las pruebas.

**Quitar a alguien o salir borra también su espacio personal.** Opción elegida (la 1): lo personal no se conserva ni se traspasa. Se borran la cuenta, sus sesiones, su hogar personal y todo lo que apuntó en él; lo que apuntó en el Hogar se queda, porque es de la casa. Se descartó conservarlo (quedaría un hogar sin nadie que lo vea, con datos privados de alguien que ya no está). Es todo o nada, en la transacción de quitar o salir: bloquea las filas de `households` del compartido y del personal en orden de id, borra la cuenta (su `personal_household_id` apunta al hogar), después las finanzas del personal (IHouseholdData, que Composition implementa con `EraseHousehold`, porque Auth no conoce Finance) y su fila.

**Límite conocido: restaurar una copia no mira el otro espacio.** Restaurar una copia sustituye los datos del espacio abierto y no comprueba si sus tickets ya están apuntados en el otro espacio de la cuenta, así que un mismo ticket puede acabar en los dos. Confirmar una compra y pasar un movimiento sí lo comprueban. La copia lleva el espacio en el nombre del archivo (`cuentas-claras-personal-copia-…` o `…-hogar-…`) y la confirmación dice qué espacio sustituye.

## Pendiente

### Pendiente antes del registro público

Hoy la app es de una casa: solo se entra con invitación, los correos se quedan en el buzón y va por HTTP en la red de casa. Antes de abrir el registro a cualquiera falta decidir y hacer:
- **Borrar una cuenta o un hogar**: qué se borra (la cuenta, sus sesiones y tokens; con el hogar, también sus finanzas y compras), una copia previa que la persona pueda descargar, y qué pasa con los miembros cuando el titular borra el hogar.
- **Transferir la titularidad** a otro miembro: hoy el titular no puede salir del hogar.
- **Verificar el correo** con el registro abierto (hoy lo confirma la invitación) y **cambiar el correo** de una cuenta.
- **Enviar los correos de verdad**: un adaptador SMTP de IEmailSender, con SPF y DKIM en el dominio para que no acaben en spam.
- **HTTPS** y `CUENTAS_COOKIE_SECURE=1`.
- **Alojamiento y copias**: dónde vive el servidor y cómo se hacen y prueban las copias de MySQL.
- **Límites contra el abuso del registro**: cuántas cuentas, hogares e invitaciones por dispositivo y por correo, más allá de los de entrar y recuperar.
- **Textos de privacidad**: qué se guarda, para qué y cómo borrarlo.

### Otros pendientes

**Borrar las tablas de la Despensa retirada** (la migración 009), si la persona lo autoriza, después de una copia comprobada: la propuesta está en [base de datos](base-de-datos.md#tablas-retiradas-de-la-despensa).


**Retirar la migración de los datos del navegador** (IndexedDB → la base de datos del servidor), en un PR aparte, cuando se confirme que ningún navegador (el móvil, por ejemplo) tiene datos antiguos sin pasar. Se ganaría:
- unas 700 líneas menos: `src/features/finance/browserMigration/` y sus tests;
- dos dependencias menos, `idb` y `fake-indexeddb`;
- un FinanceProvider sin `beforeOpen` y un README más corto.

El coste: bajarían 19 tests (los de esas dos piezas). La ruta POST /api/import del servidor podría quedarse.

**Tickets reales en las pruebas.** `fixtures/tickets/ticket-cases.json` y el ticket sintético de Torrelavega usan líneas transcritas de un ticket real del dueño de la app (`docs/pruebas.md`). Lo mismo el ticket de Lidl Plus con cupones del 21/11/26, que además guarda el OCR real de su captura (`fixtures/tickets/ocr-real/lidl-plus-captura-422px.json`): es la única lectura de una captura de verdad, y la que mostró que la relectura de cifras podía perder un importe limpio. Las imágenes reales no se guardan; la dirección, el NIF y los datos de la tarjeta y del pago se sustituyen por otros inventados. Si se prefieren datos inventados, habría que sustituirlos sin debilitar las pruebas del lector.

**La landing es la pantalla de entrada (16 de diciembre de 2026).** La persona pidió una landing pública con un ticket ficticio, «Iniciar sesión» y «Tengo una invitación». La web es React con Vite y navega con `#`, y sin sesión cualquier `#` muestra la pantalla de entrada. Una página pública aparte obligaría a cambiar ese acceso, así que la landing sustituye a la pantalla de entrada. La persona eligió esta opción frente a mantener «Tengo el código» y poner la landing encima, que dejaba dos botones con el mismo efecto. «Iniciar sesión» abre el mismo formulario del código, sin cambios en la autenticación. Las invitaciones no existen: «Tengo una invitación» se muestra como texto con «Aún no disponible», sin enlace, botón ni formulario que aparenten funcionar. El ejemplo usa datos inventados y ninguna captura. Solo afirma que los productos quedan en Productos porque lo comprueba la prueba de Productos de `e2e/compras.spec.ts`, con «Guardar los artículos» marcado.
