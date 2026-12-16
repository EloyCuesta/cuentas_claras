# Retirar la Despensa — diseño

**Objetivo original (persona, 16 dic 2026).** Eliminar por completo el apartado «Despensa»: menú, páginas, rutas, componentes, estado, servicios, tipos, endpoints y lógica de .NET, persistencia, referencias, recursos y pruebas obsoletas. Lo que comparte con otros módulos se conserva. No se borran datos ni se ejecutan migraciones destructivas sin autorización: si hicieran falta, primero una propuesta. Además, fijar en la configuración del repositorio unas directrices permanentes de mantenimiento y eficiencia de la documentación, también para los subagentes, sin tocar el plugin Superpowers. Sin commit, push ni merge sin autorización.

**Aprobado en la conversación (16 dic 2026).** Sin el código solo queda la pantalla para escribirlo. Se borra el módulo Pantry entero y Tickets se queda en la lectura que usa Compras. Las tablas `pantry_*` quedan intactas, con una propuesta de migración aparte. Las pruebas del escáner que pasan por la Despensa se llevan a Compras. Las reglas de `AGENTS.md` y del plan de Compras que protegían la Despensa se reescriben y el historial se conserva. Un `#despensa` antiguo va al Resumen, o a la pantalla del código sin sesión. Las directrices van en `AGENTS.md`, con una línea en `CLAUDE.local.md` y punteros en las definiciones de agentes solo si hace falta. Se trabaja en la rama local `retirar-despensa`. Al aprobar el diseño (16 dic 2026), la persona autorizó commits locales en esa rama, sin push ni merge.

**Por qué.** Desde la primera fase de Compras (`docs/compras.md`), el recorrido privado tras comprar es Compras y Productos. La Despensa quedó como vía compartida aparte, y la persona ya no la quiere en la app. No ha dado más motivos.

**Punto de partida (`5644ee1`, main).** La Despensa es la vista de invitado (`src/GuestApp.tsx`) y, con sesión, `#despensa` desde «Despensa compartida» en Compras. El escáner (`src/features/tickets/`) sirve a los dos recorridos. La Despensa guarda los tickets compartidos con `TicketActions`, que implementa PantryProvider. Compras solo lee: `purchaseReader` → `POST /api/compras/leer` (ReadTicket.Preview), y el borrador pasa a PurchaseDialog con `renderPurchase`. Ninguna tabla de Finance apunta a las `pantry_*`.

## Metas
- La Despensa desaparece de la interfaz, de la API, de .NET, de `shared/` y de las pruebas, sin código huérfano.
- Compras, Productos, las cuentas, el acceso y el OCR funcionan igual. `POST /api/compras/leer` responde lo mismo, incluida la forma del borrador.
- La documentación describe la app sin Despensa. El historial (registros, STATUS, plan de terminar) se conserva como historial.
- Las directrices permanentes de documentación quedan en `AGENTS.md`.

## No metas
- Borrar o transformar datos de MySQL. No se crea ninguna migración: un archivo en `database/mysql/migrations/` se aplicaría solo al arrancar.
- Rediseñar la pantalla de entrada o el escáner de Compras más allá de lo que exige quitar la Despensa.
- Tocar `server/data/`, la base `cuentas_claras`, el plugin Superpowers o la etiqueta `express-final`.

## Anti-metas (sería un fracaso aunque compile)
- Que cambien la huella de origen de una lectura (`sourceFingerprint`): `purchases.source_fingerprint` es UNIQUE y evita confirmar dos veces el mismo ticket.
- Que se pierda cobertura del escáner compartido: preparar, unir y girar imágenes, avisos de solape y límites de la lectura.
- Que una ruta antigua de la Despensa siga respondiendo sin sesión, o que quede pública alguna ruta que no sea salud o acceso.
- Que un texto de la interfaz siga mencionando la Despensa como algo que existe.

## Restricciones
- Las «Reglas que no se rompen» de `AGENTS.md`: sin dependencias nuevas, MySQL solo de ensayo (`cuentas_test_*`, el 8.4 del puerto 3307), las migraciones publicadas no se editan, arquitectura vigilada por `ArchitectureTests.cs` y `tests/architecture.test.ts`.
- La persona autoriza en esta tarea los cambios de textos, rutas y contratos públicos que exige quitar la Despensa. Lo demás mantiene su comportamiento.
- «Terminado significa» pide «al menos los mismos tests que antes». Aquí bajan los que prueban lo retirado. Lo compartido mantiene o gana cobertura, y el informe da los recuentos de antes y después.

## Enfoques
1. **Elegido: borrar Pantry y reducir Tickets a la lectura.** Tickets sigue siendo el módulo que lee tickets (OCR, analizador, petición de lectura, huella de origen), y Finance lo usa como hasta ahora. Es el cambio más pequeño y mantiene el OCR aislado.
2. **Descartado: pasar la lectura a Finance y borrar Tickets.** Mueve muchos archivos y mezcla el OCR con el módulo financiero. Rompe la frontera que vigilan las pruebas de arquitectura y no aporta nada a la persona.
3. **Descartado: ocultar la Despensa y dejar el código.** Deja rutas públicas activas y código huérfano, justo lo que piden los criterios de aceptación.

Datos: las tablas se quedan como están (elegido). La migración que las borra necesita la autorización de la persona y va como propuesta escrita.

## Decisiones

### Acceso y entrada
- Sin sesión, `GuestApp` pasa a ser la pantalla de entrada: la marca, un título «Cuentas claras» y una frase corta, con «Tengo el código», que abre el LoginDialog de siempre. No monta PantryProvider ni fuerza `#despensa`. Título del documento: «Cuentas claras». *(Formulario en la propia página en lugar del diálogo: decisión del constructor si sale igual de pequeño; por defecto, el diálogo.)*
- El texto del LoginDialog deja de decir «también»: con el código se ven las cuentas.
- AuthProvider: un 401 devuelve a la pantalla de entrada (hoy, «a la despensa»). Ajustes › Sesión: al cerrar la sesión se vuelve a la pantalla de entrada.
- En el servidor solo salud y acceso son públicos. Las antiguas `/api/despensa/*` pasan a ser rutas desconocidas: 401 sin sesión y 404 con ella, por la regla general del router.

### Navegación
- `despensa` sale de `ROUTES` (`src/ui/useHashRoute.ts`). Un `#despensa` antiguo recibe el trato de cualquier ruta desconocida (Resumen o la vista guardada). El enlace «Despensa compartida» de Compras desaparece.
- App deja de montar PantryProvider. El botón flotante, que se ocultaba en la Despensa, vuelve a salir siempre.

### Web
- Se borra `src/features/pantry/` entero, con su AGENTS.md y su CLAUDE.md.
- `src/features/tickets/` se queda con lo que usa Compras:
  - TicketScanDialog solo en modo compra: elegir, leer y `renderPurchase`.
  - `ticketImages`, `ticketPlan` y su worker, y `ticketImageAnalysis`.
- Se borran el modo compartido y lo que solo usa ese modo: TicketReview, TicketLineCheck, ticketReviewState, TicketDetailDialog y el guardar, cambiar y borrar de TicketActions. Si un componente lo usa también Compras, se queda: lo comprueba el constructor.
- `TicketActions` se reduce a `readTicket`, o lo sustituye un tipo más pequeño; el nombre lo elige el constructor.
- Se quitan las clases de `src/styles.css` que solo usaban esas piezas, y `kind="estimate"` de BudgetMeter si nadie más la usa.
- BackupPanel deja de mencionar la Despensa. Lo mismo `Loading` y los comentarios.

### API y .NET
- **Módulo Pantry, fuera en los cuatro proyectos:**
  - Domain/Pantry, Application/Pantry (incluidos Contracts y su AGENTS.md) e Infrastructure/Pantry.
  - Api/Pantry y su registro en Composition.
- **Tickets se queda con la lectura:**
  - ReadTicket, solo con Preview y la ruta `POST /api/compras/leer`, que conserva la respuesta actual: `suggestions` vacío y ambos duplicados a null.
  - TicketReadRequest, ITicketReader (NodeTicketReader) e IHasher (Sha256Hasher).
  - De Domain: ParsedTicket, TicketParser, TicketText, TicketVocabulary, TicketArithmetic, TicketEvidenceRules y TicketTypes, cada uno en la medida en que lo use la lectura.
  - De TicketIdentity, la huella de origen: `ImagesSource` y `PastedTextSource`.
- **Tickets pierde:**
  - Los casos de uso SaveTicket, TicketQueries, SetLineItem y DeleteTicket, más TicketDuplicates y TicketRequests.
  - ITicketStore, MySqlTicketStore y MySqlTicketPurchaseHistory.
  - Las rutas `/api/despensa/tickets*`.
  - De Domain: TicketMatcher, PurchaseHistory, TicketPurchaseRules y la huella de contenido y la tienda de lo aprendido de TicketIdentity (`FingerprintSource`, `AliasStoreOf`). El constructor confirma con el compilador qué más queda sin uso.
- `LockName.Tickets` desaparece del código si nadie lo usa. La fila `tickets` de `app_locks` sigue en la base.
- Lo común que solo usaba Pantry (por ejemplo, partes de `Domain/Common`) se quita si queda sin uso. JsCollator y similares se quedan si los usa Finance.

### shared/
- Se borra `shared/pantry/` entero.
- `shared/tickets/` conserva `ticketParse`, `ticketText`, `ticketArithmetic`, `ticketEvidence` y `types` sin los tipos de la Despensa (PantryTicket, TicketSaveInput…). También conserva el tipo `TicketDraft` que usa Finance, sin la lógica de emparejamiento. El constructor elige dónde vive: `ticketMatch.ts` reducido o `types.ts`.
- Se borra `ticketValidation.ts` (validación del guardado).
- `shared/common/types.ts` y `shared/AGENTS.md` se ponen al día.

### Datos
- Las tablas `pantry_people`, `pantry_items`, `pantry_events`, `pantry_settings`, `pantry_tickets`, `pantry_ticket_lines` y `pantry_aliases` no se tocan. Las migraciones 005 a 007 no cambian y el esquema sigue en 7, así que `/api/health` no cambia.
- La documentación las marca como **retiradas**: siguen en la base, la app no las lee ni las escribe y las copias de MySQL las incluyen.
- **Propuesta de migración 008, pendiente de autorización.** Se escribe en `docs/base-de-datos.md` y es su única fuente.
  - Antes, una copia comprobada de `cuentas_claras` con mysqldump (README, «Copias de MySQL»).
  - Después, en una migración nueva: `DROP TABLE` en orden de dependencias (líneas, alias, tickets, revisiones, productos, personas y ajustes) y `DELETE FROM app_locks WHERE name = 'tickets'`.
  - Advertencias: no tiene vuelta atrás sin restaurar la copia, y el esquema que informa la salud pasa a 8.
  - PRODUCTO.md la enlaza como **pendiente**.
- Las pruebas que usan esas tablas solo como sitio donde escribir, para probar la unidad de trabajo, las migraciones o el esquema, siguen valiendo porque las tablas existen. Si alguna prueba mecanismos comunes con productos de la Despensa, el constructor decide si la pasa a una tabla de Finance; queda escrito en el plan.

### Pruebas y corpus
- **Se borran** las pruebas de lo retirado:
  - .NET: `PantryHttpTests.cs`, `PantryPurchaseHttpTests.cs`, `PantryReviewHttpTests.cs`, `PantryRulesCorpus*.cs` y `TicketSaveHttpTests.cs`.
  - Corpus: `fixtures/migration/rules-pantry.json`, `http-pantry.json` y `http-tickets.json`.
  - Generadores: `tests/generatePantryRules.ts` y la parte del guardado de `tests/generateTicketRules.ts`.
  - Vitest de `shared/pantry/`, de `ticketValidation`, del emparejamiento y de la revisión compartida.
  - e2e: `e2e/despensa.spec.ts`.
- **Se recortan:** `rules-tickets.json` y TicketRulesCorpus pierden los casos de las funciones borradas. Se quedan los de lectura, aritmética, evidencia y huella de origen. Las huellas golden de origen no cambian.
- **Se recortan:** TicketReadHttpTests pasa las comprobaciones compartidas (límites, franjas, OCR fallido, lector falso) a `POST /api/compras/leer` con sesión. Se borran las de sugerencias y duplicados. `rules-ticket-read.json` se queda.
- **Se adaptan:**
  - HttpContractTests: sin los corpus borrados y con el inventario de rutas nuevo.
  - ArchitectureTests: sin Pantry y sin la excepción pública de la Despensa; toda ruta salvo salud y acceso exige sesión.
  - `tests/architecture.test.ts` y `tests/docs.test.ts`.
- **Se trasladan a Compras** las e2e de `e2e/tickets.spec.ts` que prueban el escáner compartido:
  - unir capturas sin repetir productos;
  - avisar cuando no se pueden unir;
  - la foto de 24 MP girada;
  - la imagen completa de Lidl Plus en el móvil, ahora con la confirmación de la compra a la vista.

  Las que prueban la revisión y el guardado de la Despensa se borran. El constructor decide si van en `e2e/compras.spec.ts` o en un `e2e/tickets.spec.ts` reescrito para Compras.
- `e2e/medidas-interfaz.spec.ts` y `e2e/capturas-tickets.spec.ts` dejan de sembrar y medir la Despensa; miden la pantalla de entrada y el escáner de Compras. `e2e/app.spec.ts`, el arnés `e2e/dotnet/` y la preparación de la base pierden lo que se refiera a la Despensa.
- El banco de medida (`tools/banco-tickets/`) no cambia de código: usa `ticketImages` y `ticketParse`, que se quedan.

### Documentación de esta tarea
- **Se ponen al día:**
  - Guías generales: README, PRODUCTO.md, `AGENTS.md` (qué es, acceso, mapa, tabla «Si vas a tocar…», sección «De Despensa a Compras», reglas, comandos), `src/AGENTS.md`, `backend/AGENTS.md` y `shared/AGENTS.md`.
  - AGENTS.md de zona: el de tickets (web y .NET), el de finance (web y .NET), el de auth, `e2e/AGENTS.md`, `ocr/AGENTS.md`, `tools/banco-tickets/AGENTS.md` y `database/mysql/AGENTS.md`.
  - `docs/`: api, arquitectura, base-de-datos, decisiones (entrada nueva: por qué y cómo se retira), frontend, glosario, pruebas y `docs/migration/ARCHITECTURE.md`.
  - `.claude/agents`, `.codex/agents`, `.claude/rules` y la skill `comparar-ocr-tickets`, donde describan la Despensa como algo vivo.
- **Historial:**
  - `docs/compras.md` conserva su registro; donde da instrucciones vigentes (mantener `#despensa`) se reescribe con una nota fechada.
  - STATUS.md, `docs/terminar-el-proyecto.md` y los registros anteriores no se reescriben; si hace falta, una nota que remite a `docs/decisiones.md`.
- Se borran los AGENTS.md y CLAUDE.md de `src/features/pantry/` y `backend/src/CuentasClaras.Application/Pantry/`.

### Directrices permanentes
- **En `AGENTS.md`, la fuente única:**
  - «Terminado significa» gana un punto: la documentación afectada está al día y el informe dice qué documentos cambiaron, o por qué no hizo falta.
  - «Mantener la documentación» gana una lista corta: identificarla antes de implementar; actualizarla en la misma tarea; quitar lo obsoleto; poner al día el estado (PRODUCTO.md, el plan o el STATUS que toque); registrar las decisiones en `docs/decisiones.md`; comprobar que coincide con el código.
  - Las reglas de eficiencia se funden con «Cada explicación vive en un solo sitio; los demás enlazan»: no regenerar documentos enteros, no crear uno si ya hay uno adecuado, leer solo el contexto necesario y mantener breves las instrucciones permanentes.
- **`CLAUDE.local.md`:** una línea en «Flujo»: cada plan incluye la tarea de documentación de `AGENTS.md`, y la verificación la comprueba. Sin repetir las reglas.
- **Agentes de `.claude/agents` y `.codex/agents`:** solo un puntero a «Mantener la documentación» donde no lo tengan, o una corrección donde contradigan. Los subagentes cargan `AGENTS.md` por CLAUDE.md. Los de Superpowers reciben el puntero en el prompt del plan.

### Hallazgos de la revisión del diseño (resueltos)
- `e2e/despensa.spec.ts` tiene las únicas e2e de acceso: sin sesión no se piden datos financieros ni se migra IndexedDB, entrar, cerrar sesión y sesión caducada. **Se trasladan** a la pantalla de entrada; no se borran.
- `fixtures/migration/http-finance.json`, escenario «restauración aislada», llama a `/api/despensa/personas` y `/productos`. **Se quitan esos pasos.** `ImportHttpTests.cs` sigue comprobando con CHECKSUM TABLE que restaurar no toca las tablas `pantry_*`, y se queda porque protege los datos retirados.
- `fixtures/migration/rules.json` tiene casos `pantry-price-*`, y `tests/migrationRules.test.ts` importa `shared/pantry`: **se recortan los dos.**
- `guessFrequency` (`shared/tickets/ticketText.ts`) usa los tipos de `shared/pantry`: **se borra**, porque solo lo usa la Despensa.
- **Historial y `tests/docs.test.ts`.** Las rutas retiradas que aparecen en STATUS.md, `docs/terminar-el-proyecto.md`, DATA.md, MODULES.md y `docs/decisiones.md` pierden las comillas invertidas y el texto se queda igual, como manda «Mantener la documentación».
- `JsonBody.cs`: el límite de 30 MiB deja de nombrar `/api/despensa/tickets/leer` y se queda para `/api/compras/leer`.
- `e2e/compras.spec.ts`, línea 105: se quita la comprobación de que Compras no escribe en la Despensa.
- **Huellas golden.** Se conservan `huella-golden-texto` y `huella-golden-imagenes`, que son de origen. `huella-golden-ticket` es la huella de contenido y se va con ella.
- **Recuentos de partida medidos el 16 dic sobre `5644ee1`:** Vitest 1.472 en 49 archivos; .NET 2.378 y compilación sin avisos; e2e 129 aprobadas y 7 omitidas, en Chrome.

## Lo que queda al constructor
- El orden exacto de las tareas y qué archivos se tocan en cada una. Para cada símbolo, comprobar con el compilador y con grep si queda sin uso antes de borrarlo o conservarlo.
- Dónde vive `TicketDraft`, el nombre del tipo de lectura que sustituye a `TicketActions` y dónde van las e2e trasladadas.
- Qué pruebas de infraestructura con tablas `pantry_*` se pasan a tablas de Finance.
- Los textos nuevos de la pantalla de entrada, en el tono del resto («Escribe el código para ver tus cuentas.» o parecido).

## Verificación
- `npm run check`, `npm run build`, `npm run build:dotnet` y `npm run test:dotnet` con el MySQL 8.4 de ensayo.
- `npm run test:e2e` con `CUENTAS_E2E_CHANNEL=chrome`.
- Los recuentos se comparan con los de partida (ver «Hallazgos»), y se explica la diferencia.
- `grep -ri despensa` y `grep -ri pantry` sobre el código y las guías vivas solo devuelven historial, la propuesta de migración y los nombres de las tablas retiradas.
- Sin sesión, `GET /api/despensa/productos` da 401, y `POST /api/compras/leer` da la misma respuesta que antes.
- Revisión independiente al final (requesting-code-review). El verificador de calidad recorre Compras y la entrada sin código.

## Riesgos
- **Borrar de más:** algo de tickets o de Domain/Common que use Compras sin que se vea a simple vista. Para evitarlo, el compilador, la huella de origen golden y las e2e de Compras con OCR real.
- **Borrar de menos:** código huérfano. Para evitarlo, grep de los símbolos borrados y oxlint (`no-unused`).
- **Una persona de casa que usaba la Despensa sin el código ya no puede usar nada.** Es lo aprobado; el README lo dice.
- **Datos que nadie lee en MySQL** hasta que se autorice la 008.
