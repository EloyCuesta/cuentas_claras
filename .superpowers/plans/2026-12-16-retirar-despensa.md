# Retirar la Despensa — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objetivo original (persona, 16 dic 2026):** eliminar por completo la Despensa (interfaz, API, .NET, persistencia, referencias y pruebas obsoletas), conservar lo compartido y no borrar datos. Además, dejar en el repositorio unas directrices permanentes de documentación que sigan también los subagentes, sin tocar el plugin Superpowers.

**Requisitos aprobados:** los del [diseño](../specs/2026-12-16-retirar-despensa-design.md), aprobado el 16 dic 2026 junto con commits locales en la rama `retirar-despensa`, sin push ni merge.

**Decisiones:**
- Sin el código, solo la pantalla de entrada.
- Pantry desaparece entero y Tickets se queda en la lectura de Compras.
- Las tablas `pantry_*` siguen intactas y su borrado queda como propuesta de migración 008.
- Las e2e del escáner y las de acceso se trasladan, no se borran.

**Goal:** que la app funcione sin Despensa, con Compras, Productos, cuentas, acceso y OCR iguales que ahora.

**Architecture:** se quita de fuera adentro: primero las e2e de lo compartido, luego la web, el escáner, .NET y por último las reglas compartidas y su corpus. Cada tarea deja `npm run check` y la compilación en verde, y pone al día la documentación de lo que borra. La última tarea cierra la documentación transversal.

**Tech Stack:** React 19 + TypeScript (Vite, Vitest, oxlint), ASP.NET Core 10 + MySqlConnector, Playwright (Chrome), MySQL 8.4 de ensayo en el 3307.

**Spec:** `.superpowers/specs/2026-12-16-retirar-despensa-design.md`

## Global Constraints

- Rama `retirar-despensa`, con un commit local por tarea (asunto en español y la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`). Sin push, merge ni borrado de ramas.
- Sin dependencias nuevas. Sin migraciones nuevas: no se crea nada en `database/mysql/migrations/`. Las publicadas no se editan.
- Nunca se usan la base `cuentas_claras`, `server/data/` ni `.env`. Las pruebas con MySQL cargan antes `. D:\mysql-ensayo-8.4\entorno.ps1`, en PowerShell, y Vitest se ejecuta desde PowerShell.
- Las e2e se ejecutan con `$env:CUENTAS_E2E_CHANNEL='chrome'`.
- `POST /api/compras/leer` responde igual que ahora: `{ ticket, suggestions: {}, duplicate: null, possibleDuplicate: null, sourceFingerprint, importId }`, con sesión. La huella de origen no cambia.
- Solo `/api/health` y `/api/auth/*` son públicas. Cualquier otra ruta de `/api` da 401 sin sesión, y 404 con sesión si no existe.
- Textos nuevos, exactos:
  - pantalla de entrada: h1 «Cuentas claras», párrafo «Escribe el código para ver tus cuentas.», botón «Tengo el código» y título del documento «Cuentas claras»;
  - LoginDialog: «Con el código verás tus cuentas: resumen, movimientos, recurrentes, compras, presupuestos y ajustes.»;
  - Ajustes › Sesión: «Al cerrar la sesión se volverá a pedir el código.»
- Los demás textos, roles y `data-testid` no cambian.
- **Documentación.** Cada tarea actualiza las guías de su zona. En los documentos de historial (`docs/migration/STATUS.md`, `docs/terminar-el-proyecto.md`, `docs/migration/DATA.md`, `docs/migration/MODULES.md`, `docs/migration/PROMPTS.md` y los registros de `docs/compras.md` y `docs/decisiones.md`) solo se quitan las comillas invertidas de las rutas que dejan de existir; el texto no se reescribe.
- Recuentos de partida (16 dic, `5644ee1`): Vitest 1.472 en 49 archivos; .NET 2.378 y compilación sin avisos; e2e 129 aprobadas y 7 omitidas.

## Review Focus

1. **Un marcador antiguo `#despensa`.** Con sesión lleva al Resumen sin errores en la consola. Sin sesión enseña la pantalla de entrada. Lo prueba la Tarea 3, en `e2e/acceso.spec.ts`.
2. **Un móvil con la web antigua en caché que llama a `/api/despensa/productos`.** Responde 401 sin sesión y 404 con ella, nunca 200. Lo prueba la Tarea 5, en HttpTests.
3. **Leer dos veces el mismo texto en Compras.** Da la misma `sourceFingerprint` y otro `importId`, para que ConfirmPurchase siga detectando el ticket repetido. Lo prueba la Tarea 5, en TicketReadHttpTests.
4. **Restaurar una copia JSON.** Sigue sin tocar las tablas `pantry_*`, aunque ya no las lea nadie: ImportHttpTests conserva su CHECKSUM TABLE. Lo vigila la Tarea 5, que no la cambia.
5. **Una foto grande en Compras.** El límite de 30 MiB sigue valiendo para `/api/compras/leer`: el InlineData de HttpTests y la e2e de 24 MP, en las Tareas 2 y 5.

---

### Task 1: Directrices permanentes de documentación

**Files:**
- Modify: `AGENTS.md` (secciones «Terminado significa» y «Mantener la documentación»)
- Modify: `CLAUDE.local.md` (sección «Flujo»; está fuera de git y no entra en el commit)
- Modify: `.claude/agents/integrador-compras.md`, `.claude/agents/verificador-calidad.md` y sus `.codex/agents/*.toml`
- Commit también: el diseño y este plan (`.superpowers/specs/…` y `.superpowers/plans/…`)

**Interfaces:** ninguna de código. Las demás tareas aplican estas reglas.

- [ ] **Step 1:** En «Terminado significa», sustituir el último punto por estos dos:
  - «La documentación afectada está al día en la misma tarea (ver «Mantener la documentación»). Si queda documentación desactualizada, la tarea no está terminada.»
  - «Un resumen de lo que ha cambiado, lo que no, los errores encontrados, lo que no se ha podido comprobar y qué documentación se ha cambiado (o por qué no hacía falta cambiar ninguna).»
- [ ] **Step 2:** Al principio de «Mantener la documentación», sustituir el punto «Cada explicación vive en un solo sitio; los demás enlazan.» por esta lista. Los demás puntos y la tabla se quedan.
  - «Antes de implementar, identifica la documentación afectada (la tabla de abajo). Actualízala en la misma tarea y quita lo que deje de ser cierto.»
  - «Pon al día el estado si la tarea lo tiene: PRODUCTO.md y el plan o registro que la lleve (`docs/compras.md`, `docs/migration/STATUS.md`…).»
  - «Las decisiones de diseño, con su porqué, van a `docs/decisiones.md`. El historial se conserva y no se reescribe.»
  - «Antes de terminar, comprueba que lo escrito coincide con el código.»
  - «Cada explicación vive en un solo sitio; los demás enlazan. No crees un documento si ya hay uno adecuado ni reescribas uno entero para cambiar una parte.»
  - «Lee solo el contexto que necesita la tarea (la tabla «Si vas a tocar… lee…») y mantén breves las instrucciones permanentes.»
  - «Estas reglas valen también para los subagentes. Quien delega lo recuerda en el encargo.»
- [ ] **Step 3:** En la sección «Flujo» de `CLAUDE.local.md`, añadir esta línea: «Cada plan incluye la documentación afectada en las tareas que la cambian (AGENTS.md, «Mantener la documentación»). La revisión y la verificación final comprueban que coincide con el código.»
- [ ] **Step 4:** En `integrador-compras` y `verificador-calidad`, en sus versiones de Claude y de Codex, añadir una frase:
  - el integrador «deja al día la documentación de su tarea según «Mantener la documentación» de AGENTS.md»;
  - el verificador «comprueba también que la documentación del cambio coincide con el código».
  - Si una definición ya lo dice, no se toca.
- [ ] **Step 5:** Ejecutar `npx vitest run tests/docs.test.ts` desde PowerShell. Debe pasar; `AGENTS.md` sigue por debajo de 200 líneas.
- [ ] **Step 6:** Commit «Fija las directrices permanentes de documentación», con el diseño y el plan.

### Task 2: Las e2e del escáner, desde Compras

Primero se trasladan las pruebas del escáner compartido, mientras la Despensa todavía existe. Pasan con el código de ahora y protegen las tareas siguientes.

**Files:**
- Modify: `e2e/tickets.spec.ts` (se añaden pruebas al final; no se borra nada todavía)

**Interfaces:**
- Produces: el helper `openPurchaseScanner(page: Page): Promise<Locator>`. Inicia sesión con `signIn` de `e2e/auth.ts` (como `compras.spec.ts`), abre `/#compras`, pulsa «Escanear ticket» y devuelve el diálogo «Escanear un ticket». Lo usan las Tareas 3 y 4.

- [ ] **Step 1:** Escribir cuatro pruebas que van por Compras. Cada una empieza con `resetDatabase` (ya en `beforeEach`) y `openPurchaseScanner`.
  - **«Compras: la imagen completa de Lidl Plus se lee y, en el móvil, «Confirmar compra» queda a la vista».** Usa `${BANCO}mediano-completa.png` y fija la hora en 2026-11-13. El diálogo «Confirmar compra» (timeout de 120 s) tiene «Total pagado» = `91,73` y «Fecha de pago» = `2026-11-12`. En el proyecto móvil, el botón «Confirmar compra» está dentro del viewport sin desplazarse (`boundingBox` frente a `viewportSize`).
  - **«Compras: une varias capturas con la app alrededor sin repetir líneas ni texto de la app».** Usa las 4 `mediano-captura-*.png`. Comprueba:
    - «Las 4 capturas se solapan: se unirán en una sola imagen.»;
    - «Leer» → «Confirmar compra» con «Total pagado» = `91,73`;
    - el resumen «Revisar detalle del ticket (41)»;
    - y, al abrirlo, que ningún campo de artículo empieza por «Ticket de compra».
  - **«Compras: avisa antes de leer cuando las capturas no se pueden unir».** Las mismas aserciones que la prueba de la Despensa (una imagen sin aviso; 1 y 3 → «Las capturas 1 y 2 no se solapan…»; captura y completa → «Las imágenes no tienen el mismo tamaño…»; «Quitar imagen 2» quita el aviso), pero por Compras.
  - **«Compras: una foto de 24 MP de lado se gira y se lee sin pasar el límite de lienzo de Safari».** La misma foto generada y el mismo parche de `getContext` con `SAFARI_CANVAS_PIXELS`, más «Girar imagen 1». «Confirmar compra» tiene «Tienda» = `Lidl` y «Total pagado» = `52,51`.
- [ ] **Step 2:** Ejecutar `npx playwright test --config playwright.dotnet.config.ts e2e/tickets.spec.ts -g "^Compras:"` con el entorno de ensayo. Las 4 deben pasar en app-escritorio y app-movil. Si alguna falla, se ajusta la prueba, no el código: el comportamiento ya existe. Si «41» no coincide, se usa el número que da la lectura de la Despensa para la misma imagen («41 líneas suman 91,73»).
- [ ] **Step 3:** Commit «Prueba el escáner compartido desde Compras».

### Task 3: La web sin Despensa: pantalla de entrada y navegación

**Files:**
- Create: `e2e/acceso.spec.ts`
- Modify:
  - `src/GuestApp.tsx`, `src/App.tsx`, `src/Root.tsx` (comentario) y `src/ui/useHashRoute.ts`;
  - `src/ui/Loading.tsx`, si su variante de la despensa queda sin uso, y `src/ui/BudgetMeter.tsx` (quitar `kind="estimate"`, que solo usaba BudgetBlock);
  - `src/features/auth/AuthProvider.tsx`, `authContext.ts`, `LoginDialog.tsx` y `SessionPanel.tsx`;
  - `src/features/finance/pages/PurchasesPage.tsx` (enlace «Despensa compartida») y `src/features/finance/components/BackupPanel.tsx` (frase «La Despensa compartida seguirá igual.»);
  - `src/styles.css`: las clases `pantry-*`, `guest` si cambian, del repaso y del ritmo que ya no use nadie;
  - `tests/architecture.test.ts`: las features pasan a ser `['auth', 'finance', 'tickets']` y la regla `own === 'pantry' || own === 'tickets'` se queda en `tickets`;
  - `e2e/tickets.spec.ts`: se borran todas las pruebas que no empiezan por «Compras:», con los helpers que queden sin uso;
  - `e2e/compras.spec.ts`: se quita el bucle de `/api/despensa/` de la prueba de 52,51 €;
  - `e2e/app.spec.ts` (comentario);
  - `e2e/medidas-interfaz.spec.ts` y `e2e/capturas-tickets.spec.ts` (Step 6).
- Delete: `src/features/pantry/` entero y `e2e/despensa.spec.ts`.
- Docs:
  - `src/AGENTS.md`, `src/features/auth/AGENTS.md`, `src/features/finance/AGENTS.md`, `e2e/AGENTS.md` y `docs/frontend.md`;
  - en `AGENTS.md`, solo la fila de `src/features/pantry/` de la tabla «Si vas a tocar…», el mapa y las líneas que citen la carpeta borrada;
  - comillas invertidas que fallen en el resto (Step 8).

**Interfaces:**
- Consumes: `openPurchaseScanner` (Tarea 2).
- Produces: `ROUTES` sin `'despensa'`. App ya no monta PantryProvider. GuestApp sin dependencias de features salvo auth.

- [ ] **Step 1: e2e que fallan.** Crear `e2e/acceso.spec.ts` trasladando las tres de acceso de `e2e/despensa.spec.ts`, con `recordApiRequests` y `FINANCE_REQUEST`:
  - **«sin el código solo se ve la pantalla de entrada y no pide datos financieros ni migra el navegador»:**
    - el mismo IndexedDB sembrado;
    - h1 «Cuentas claras», botón «Tengo el código», ninguna `navigation` y ningún texto `/Despensa/`;
    - `/#resumen`, `/#ajustes` y `/#despensa` siguen en la pantalla de entrada;
    - ninguna petición financiera, `GET /api/auth/me` presente y la clave de localStorage a null;
    - `/api/data` da 401. Las rutas `/api/despensa/*` siguen vivas hasta la Tarea 5, que las prueba en HttpTests.
  - **«con el código se ve todo; al cerrar la sesión se vuelve a la pantalla de entrada»:**
    - igual que la de la Despensa hasta la recarga;
    - en Compras, el enlace «Despensa compartida» tiene `toHaveCount(0)`;
    - `/#despensa` lleva al h1 «Empieza apuntando tu primer gasto» (Resumen), sin errores en `page.on('pageerror')`;
    - al cerrar la sesión salen h1 «Cuentas claras» y «Tengo el código», y `/api/data` da 401.
  - **«si la sesión deja de valer mientras se usa la app, vuelve a la pantalla de entrada»:** igual que la de la Despensa, pero espera el h1 «Cuentas claras».
- [ ] **Step 2:** Ejecutar `npx playwright test --config playwright.dotnet.config.ts e2e/acceso.spec.ts --project=app-escritorio`. Esperado: FAIL, porque el h1 es «Despensa».
- [ ] **Step 3: GuestApp como pantalla de entrada.**
  - La cabecera lleva solo la marca.
  - El `main#contenido` (`tabIndex={-1}`) lleva el h1, el párrafo y el botón principal «Tengo el código» con su icono `lock`, que abre LoginDialog.
  - Se quitan PantryProvider y el `keepOnPantry`. `document.title = 'Cuentas claras'`.
  - Estilos con las clases `guest*` que ya existen y, si hace falta, una `guest__entry` con variables de `:root`, igual en claro y oscuro.
- [ ] **Step 4: Navegación y textos.**
  - `useHashRoute.ts`: quitar `'despensa'` de `ROUTES`.
  - `App.tsx`:
    - quitar el import de pantry, `case 'despensa'`, PantryProvider y la condición `route !== 'despensa'` del botón flotante;
    - quitar las ramas `'despensa'` de la sección activa y de la etiqueta.
  - AuthProvider, authContext y SessionPanel: los comentarios y textos dicen «pantalla de entrada» y no «despensa» (los textos exactos, en Global Constraints).
  - LoginDialog: el texto nuevo.
  - PurchasesPage: quitar el enlace. BackupPanel: quitar la frase.
- [ ] **Step 5: Borrar** `src/features/pantry/` y `e2e/despensa.spec.ts`. En `e2e/tickets.spec.ts` quedan solo las cuatro «Compras:» y sus helpers. Quitar las clases CSS que solo usaba la Despensa: buscar cada clase `pantry-`, `weekly-`, `rhythm`, `shopping-` y `owner-` en `src/` y borrarla si no aparece fuera de `styles.css`. Quitar también los iconos de `src/ui/Icon.tsx` que solo usaban los archivos borrados.
- [ ] **Step 6: Mediciones.**
  - `e2e/medidas-interfaz.spec.ts`:
    - quitar `seedPantry`, la ruta `['despensa','Despensa']`, las capturas de producto, personas y lista, y la medida «volver a la Despensa»;
    - el invitado espera el h1 «Cuentas claras»;
    - las capturas 11 (escáner) y 13 (ahora «Confirmar compra», con el texto pegado de siempre) se hacen desde `/#compras` con sesión.
  - `e2e/capturas-tickets.spec.ts`: inicia sesión, escanea desde `/#compras` y fotografía «elegir», «leyendo», «Confirmar compra» pantalla a pantalla y el detalle abierto. Anota cuántas pantallas mide.
  - Comprobar que las dos corren: `CUENTAS_MEDIDAS_DIR` y `CUENTAS_CAPTURAS_DIR` en el scratchpad, `--project=app-movil`.
- [ ] **Step 7:** Ejecutar `npx playwright test --config playwright.dotnet.config.ts e2e/acceso.spec.ts e2e/tickets.spec.ts e2e/compras.spec.ts e2e/app.spec.ts` (los dos proyectos app-*). Esperado: PASS.
- [ ] **Step 8: Documentación.**
  - `src/AGENTS.md`: tabla de archivos, «GuestApp: la pantalla de entrada» y trampas sin DespensaPage.
  - `docs/frontend.md`: el árbol, las dependencias entre features, el estado, la navegación sin `#despensa` y las secciones de `src/styles.css`.
  - El AGENTS.md de auth y el de finance: textos nuevos y sin «Despensa compartida».
  - `e2e/AGENTS.md`: la fila `e2e/acceso.spec.ts`, sin la de despensa, y `e2e/tickets.spec.ts` como escáner de Compras.
  - Después, `npx vitest run tests/docs.test.ts`: por cada ruta que falte, en las guías vivas se reescribe la frase y en el historial solo se quitan las comillas.
- [ ] **Step 9:** Ejecutar `npm run check` y `npm run build`. Esperado: verdes. Vitest baja por `itemEdit.test.ts` y los tests de pantry de la web.
- [ ] **Step 10:** Commit «Quita la Despensa de la web: sin el código, la pantalla de entrada».

### Task 4: El escáner, solo para Compras

**Files:**
- Delete: `src/features/tickets/` → `TicketReview.tsx`, `TicketLineCheck.tsx`, `ticketReviewState.ts`, `ticketReviewState.test.ts`, `TicketDetailDialog.tsx` y `ticketActions.ts`.
- Create: `src/features/tickets/ticketReader.ts`.
- Modify:
  - `src/features/tickets/TicketScanDialog.tsx` e `index.ts`;
  - `src/features/finance/components/PurchaseDialog.tsx` y `src/features/finance/api.ts`, si nombran `TicketActions`;
  - `src/styles.css`: las clases `ticket-line-check*`, `ticket-review*`, `ticket-editor*`, `ticket-detail*` y las que solo usaban los borrados;
  - `tests/contraste.test.ts` y `tests/hover.test.ts`, si citan clases borradas.
- Docs:
  - `src/features/tickets/AGENTS.md`, reescrito como el escáner de Compras: «Qué ve la persona» (elegir → leyendo → Confirmar compra), componentes, textos (solo los que quedan) y pruebas;
  - `src/features/finance/AGENTS.md` y `docs/frontend.md`.

**Interfaces:**
- Produces, en `ticketReader.ts`:
  ```ts
  /** Lo único que necesita el escáner: leer sin guardar nada. Lo aporta Finance (purchaseReader). */
  export interface TicketReader { readTicket(input: TicketReadInput): Promise<TicketDraft> }
  ```
  - `TicketScanDialog(props: { actions: TicketReader; renderPurchase: (draft: TicketDraft, images: string[], restart: () => void) => ReactNode; onClose: () => void })`;
  - `index.ts` exporta `TicketScanDialog` (con `lazyComponent`) y `type TicketReader`, pero ya no TicketDetailDialog.
  - `TicketDraft` sigue importándose de `#shared/tickets/ticketMatch.ts` hasta la Tarea 6.

- [ ] **Step 1:** En TicketScanDialog, quitar `SharedScan`, el estado `review`, el paso de guardar, las confirmaciones de guardado y los imports de pantry. El paso «revisar» siempre llama a `renderPurchase`. El comentario de cabecera describe solo Compras y `/api/compras/leer`.
- [ ] **Step 2:** Borrar los archivos de la lista y crear `ticketReader.ts`. Actualizar `index.ts` y PurchaseDialog.
- [ ] **Step 3:** Quitar el CSS sin uso: buscar en `src/` cada clase `ticket-*` de `styles.css` y borrar las que ya no aparezcan.
- [ ] **Step 4:** Ejecutar `npm run check` y `npm run build`. Esperado: verdes, con oxlint sin variables ni imports sin uso.
- [ ] **Step 5:** Ejecutar `npx playwright test --config playwright.dotnet.config.ts e2e/tickets.spec.ts e2e/compras.spec.ts`. Esperado: PASS en los dos proyectos.
- [ ] **Step 6: Docs.** Las de la lista y `npx vitest run tests/docs.test.ts` en verde, con la misma regla que en la Tarea 3.
- [ ] **Step 7:** Commit «Deja el escáner solo para Compras».

### Task 5: .NET sin Pantry ni rutas públicas de tickets

**Files:**
- **Delete, código:**
  - `backend/src/CuentasClaras.Domain/Pantry/`, `backend/src/CuentasClaras.Application/Pantry/` (con Contracts, AGENTS.md y CLAUDE.md), `backend/src/CuentasClaras.Infrastructure/Pantry/` y `backend/src/CuentasClaras.Api/Pantry/`;
  - `Application/Tickets/SaveTicket.cs`, `TicketUseCases.cs` y `TicketRequests.cs`;
  - `Infrastructure/Tickets/MySqlTicketStore.cs` y `MySqlTicketPurchaseHistory.cs`.
- **Delete, pruebas:**
  - `PantryHttpTests.cs`, `PantryPurchaseHttpTests.cs`, `PantryReviewHttpTests.cs`, `PantryRulesCorpus.cs`, `PantryRulesCorpusTests.cs` y `TicketSaveHttpTests.cs`;
  - `fixtures/migration/http-pantry.json`, `http-tickets.json` y `rules-pantry.json`;
  - `tests/migrationPantryRules.test.ts`, `tests/pantryRules.ts` y `tests/generatePantryRules.ts`.
- **Modify, código:**
  - `Application/Tickets/ReadTicket.cs`, `TicketPorts.cs` y `TicketViews.cs`;
  - `Api/Tickets/TicketRoutes.cs`, `Api/Composition/ApiHost.cs` y `Api/Common/JsonBody.cs`;
  - `Application/Common/Ports.cs` (LockName) e `Infrastructure/Common/MySql/MySqlUnitOfWork.cs` (`RowOf`).
- **Modify, pruebas:**
  - `TicketReadHttpTests.cs`, `HttpTests.cs`, `HttpContractTests.cs`, `ArchitectureTests.cs`, `MovementHttpTests.cs` y `TicketReadCorpus.cs` (comentario);
  - `fixtures/migration/http-finance.json` (los pasos `/api/despensa/*` de «restauración aislada»);
  - `e2e/dotnet/database.ts` (quitar las `pantry_*` de la lista de vaciado) y `e2e/auth.ts` (comentario).
- **No se tocan:** `ImportHttpTests.cs`, `MySqlSchemaTests.cs`, `MySqlMigrationTests.cs` y `MySqlUnitOfWorkTests.cs`. Prueban el esquema y protegen las tablas retiradas; en `MySqlUnitOfWorkTests` solo cambia el comentario «como lockItems de la despensa». Se quedan en las clases de Domain/Tickets que la Tarea 6 quitará con su corpus.
- **Docs:**
  - `backend/AGENTS.md` (tabla de módulos, rutas, 30 MiB);
  - `backend/src/CuentasClaras.Application/Tickets/AGENTS.md`, reescrito: lectura de Compras, sin Pantry. Su tabla nombra ReadTicket y cada `public sealed class` que quede;
  - el AGENTS.md de Finance y el de Auth;
  - `docs/api.md`: el índice sin `/api/despensa`, y el acceso dice «solo salud y acceso son públicos»;
  - `docs/arquitectura.md` (módulos y bloqueos), `.claude/rules/routers.md` y `.claude/rules/casos-de-uso.md` (sin `LockName.Tickets` ni los contratos de Pantry);
  - la tabla «Si vas a tocar…» de `AGENTS.md`: sin la fila de Pantry, y Tickets sin depender de Pantry.

**Interfaces:**
- `public sealed class ReadTicket(ITicketReader reader, IHasher hasher, IIdGenerator ids)`, con `Task<TicketDraftView> Preview(JsonElement body, CancellationToken cancellationToken)`. La lectura (`Parse`) y la huella de origen no cambian.
- `TicketDraftView` serializa igual que ahora: `suggestions` `{}`, `duplicate` null, `possibleDuplicate` null, `sourceFingerprint` e `importId`.
- `TicketRoutes.Map(ApiRouteTable routes, ReadTicket readTicket)`: solo `POST /api/compras/leer`, con `RouteAccess.Session`.
- `LockName` queda solo con `Finance`.

- [ ] **Step 1: pruebas que fallan.**
  - ArchitectureTests: renombrar la segunda prueba a `Toda_ruta_que_no_es_salud_o_acceso_exige_sesion`. `Public` acepta solo `/api/health` y `/api/auth*`, y ninguna ruta puede empezar por `/api/despensa`.
  - HttpTests, en una prueba nueva `Las_rutas_de_la_despensa_ya_no_existen`. Usa el host sin base de datos de `RunningApi`, porque una ruta desconocida no llega a la base (Review Focus 2):
    - sin sesión, `GET /api/despensa/productos` y `POST /api/despensa/tickets/leer` dan 401;
    - con sesión, `GET /api/despensa/productos` da 404.
  - En el InlineData de límites de HttpTests, la fila `"/api/despensa/tickets/leer", 30, 400` se borra: la ruta ya no existe y su cuerpo lo cortaría el límite general de 20 MiB. La de `/api/compras/leer` se queda (Review Focus 5).
- [ ] **Step 2:** Ejecutar `npm run build:dotnet`, con el entorno de ensayo, y luego `dotnet test backend/CuentasClaras.slnx --no-build --no-restore --filter "FullyQualifiedName~ArchitectureTests|FullyQualifiedName~HttpTests"`. Esperado: FAIL. Las rutas siguen siendo públicas, y sin base de datos dan 500 en lugar de 401.
- [ ] **Step 3:** Borrar el módulo Pantry y lo de Tickets de la lista. Reducir ReadTicket, TicketRoutes, TicketPorts y TicketViews a las interfaces de arriba. Componer en ApiHost solo `new ReadTicket(services.Reader, new Sha256Hasher(), services.Ids)`. Quitar el prefijo de la Despensa de `IsTicketReader` y `LockName.Tickets` (también de `RowOf`).
- [ ] **Step 4: TicketReadHttpTests.**
  - Iniciar sesión y apuntar a `/api/compras/leer` las pruebas de validación, límites, franjas, lector falso y OCR fallido.
  - La de «propone productos nuevos» pasa a ser «Lee un ticket con el lector falso y no guarda nada». Comprueba las líneas, `suggestions` vacío y que `purchases` y `movements` siguen vacías.
  - Borrar las del contrato de Express (`http-tickets.json`) y la de duplicados.
  - Añadir `Leer_dos_veces_el_mismo_texto_da_la_misma_huella_de_origen_y_otro_importId` (Review Focus 3).
- [ ] **Step 5: HttpContractTests.**
  - `Modules = ["health", "finance"]`, con el recuento de escenarios en el comentario de la línea 60.
  - Quitar de `http-finance.json` los pasos `/api/despensa/*`.
  - El inventario de rutas sigue comprobando cada paso.
  - MovementHttpTests:193: quitar la aserción de `/api/despensa/tickets`.
- [ ] **Step 6:** ArchitectureTests:
  - quitar la excepción Tickets → `Application.Pantry.Contracts` de la política;
  - los InlineData de nombres sintéticos con Pantry pasan a usar otro módulo con el mismo caso;
  - la fila de «Tickets puede usar los contratos de Pantry» pasa a esperar `false`.
- [ ] **Step 7:** Ejecutar `npm run build:dotnet` y `npm run test:dotnet` con el entorno de ensayo. Esperado: compilación sin avisos y todas en verde. El recuento baja por las pruebas borradas.
- [ ] **Step 8:** Docs de la lista. Después, `npm run check`: verde, con `docs.test` incluido; la tabla de casos de uso de Tickets nombra cada clase que queda.
- [ ] **Step 9:** Ejecutar `npx playwright test --config playwright.dotnet.config.ts e2e/acceso.spec.ts e2e/tickets.spec.ts e2e/compras.spec.ts`. Esperado: PASS.
- [ ] **Step 10:** Commit «Quita Pantry y las rutas públicas de tickets de .NET».

### Task 6: Las reglas compartidas sin Despensa (TS, C# y corpus)

**Files:**
- **Delete, TS:**
  - `shared/pantry/`;
  - `shared/tickets/ticketMatch.ts`, `ticketMatch.test.ts`, `ticketValidation.ts` y `ticketValidation.test.ts`.
- **Delete, C#:**
  - `backend/src/CuentasClaras.Domain/Tickets/TicketMatcher.cs`, `PurchaseHistory.cs` y `TicketPurchaseRules.cs`.
- **Modify, TS:**
  - `shared/tickets/types.ts`: sin los tipos Pantry*, TicketDecision ni TicketSave*, y con `TicketDraft`;
  - `shared/tickets/ticketText.ts`: sin `guessFrequency` y, si nadie la usa, sin `prettyName`;
  - `shared/tickets/ticketArithmetic.ts`: sin las funciones que ya no use nadie;
  - `shared/tickets/ticketSafety.test.ts`: sin los casos de `suggestForTicket`;
  - `shared/common/types.ts` (comentario);
  - `src/features/finance/api.ts`, `src/features/finance/components/PurchaseDialog.tsx` y `src/features/tickets/*`: `TicketDraft` desde `#shared/tickets/types.ts`.
- **Modify, C#:** `Domain/Tickets/TicketIdentity.cs`, `TicketText.cs`, `TicketArithmetic.cs` y `TicketTypes.cs`, sin lo que quede sin uso.
- **Modify, corpus y pruebas:**
  - `tests/ticketRules.ts`, `tests/generateTicketRules.ts` y `fixtures/migration/rules-tickets.json`;
  - `backend/tests/CuentasClaras.Tests/TicketRulesCorpus.cs` y `TicketRulesCorpusTests.cs`;
  - `tests/migrationRules.test.ts` y `fixtures/migration/rules.json`, con los casos `pantry-price-*`;
  - `ArchitectureTests.cs`: los InlineData con `Domain.Tickets.TicketMatcher`.
- **Docs:**
  - `shared/AGENTS.md`;
  - `docs/pruebas.md`: el corpus, el recuento de casos y que `huella-golden-ticket` se fue con la huella de contenido;
  - en la tabla «Mantener la documentación» de `AGENTS.md`, la fila de `shared/tickets/` si cambia.

**Interfaces:**
- Produces, en `shared/tickets/types.ts`:
  ```ts
  /** La lectura de Compras (POST /api/compras/leer): nada se guarda hasta confirmar. La forma es la de siempre. */
  export interface TicketDraft {
    ticket: ParsedTicket
    /** Siempre vacío: Compras no empareja productos. */
    suggestions: Record<string, never>
    duplicate: null
    possibleDuplicate?: null
    sourceFingerprint?: string
    importId?: string
  }
  ```
  Usa `import type { ParsedTicket } from './ticketParse.ts'`.

- [ ] **Step 1: inventario.**
  - Por cada operación del corpus (`node -e` sobre `rules-tickets.json`, como en el diseño), comprobar con grep si su función tiene una llamada de producción. Cuenta como producción todo lo que no es una prueba ni el propio corpus: `src/`, `shared/` (sin `*.test.ts`), `ocr/`, `tools/` y `backend/src/`.
  - Se esperan sin uso: `guessFrequency`, `suggestForTicket`, `validateTicketSave`, `validateLineUpdate`, `priceFromLines`, `quantityFromLines`, `newItemUnit`, `aliasStoreOf`, `fingerprintSource`, `purchasesFromLines` y `lineReviewStatus`, y probablemente `prettyName`, `canApplyLine`, `lineProblems` y `calculatedAmount`.
  - Una función que todavía use otra regla viva se queda, con sus casos.
  - Apuntar la lista definitiva en el commit.
- [ ] **Step 2:** Borrar esas funciones en TS y en C#, sus entradas de `OPERATIONS` y `FIXED_TICKET_OPERATIONS`, sus generadores en `generateTicketRules.ts` y sus runners en `TicketRulesCorpus.cs`.
- [ ] **Step 3:** Quitar sus casos de `rules-tickets.json` con un script de una sola vez en el scratchpad. El script filtra por `operation`, conserva el orden y el formato del archivo y no regenera los casos fijos. Comprobar con `npx tsx tests/generateTicketRules.ts`, que no debe proponer otros cambios.
- [ ] **Step 4:** Las huellas golden:
  - `TicketRulesCorpusTests` sigue comprobando `huella-golden-texto` y `huella-golden-imagenes` con sus valores actuales;
  - `huella-golden-ticket` se va con `fingerprintSource`;
  - el recuento esperado de casos se actualiza al número real.
- [ ] **Step 5:** Mover `TicketDraft` a `types.ts`, borrar `shared/pantry/` y los archivos de la lista, y quitar los casos `pantry-price-*` de `rules.json` y su runner TS (y el de C#, si existe).
- [ ] **Step 6:** Ejecutar `npm run check`, `npm run build`, `npm run build:dotnet` y `npm run test:dotnet`. Esperado: todo verde y la compilación sin avisos.
- [ ] **Step 7:** Ejecutar `npm run medir:tickets` solo si cambió `ticketParse.ts` o su C#; si no, decirlo en el commit. Ejecutar `npx playwright test --config playwright.dotnet.config.ts e2e/tickets.spec.ts e2e/compras.spec.ts`. Esperado: PASS.
- [ ] **Step 8:** Commit «Quita de las reglas de tickets lo que solo usaba la Despensa».

### Task 7: Documentación transversal y propuesta de migración

**Files (Modify):**
- **Guías generales:**
  - `README.md`: la intro, el móvil sin código, «Código de acceso» (sin código, la pantalla de entrada), «Copias de MySQL» (la copia completa incluye las tablas retiradas) y las secciones de la Despensa, que se quitan;
  - `PRODUCTO.md`: la Despensa deja de estar «hecho» y pasa a retirada (decisión del 16 dic 2026), y la migración 008 queda como **pendiente**;
  - `AGENTS.md`: «Qué es», la sección «De Despensa a Compras» (pasa a «Compras»: la Despensa se retiró, ver decisiones), el mapa, las «Reglas que no se rompen» (acceso: solo salud y acceso públicos; atomicidad: sin + y −, sin «Deshacer» de la despensa, sin «guardar un ticket», solo el bloqueo `finance`) y los comandos (`npx vitest run shared/finance`);
  - `package.json`: solo la descripción.
- **docs/:**
  - `docs/base-de-datos.md`: la sección «Tablas retiradas de la Despensa» con la propuesta de la 008 (copia comprobada con mysqldump; `DROP TABLE` de `pantry_ticket_lines`, `pantry_aliases`, `pantry_tickets`, `pantry_events`, `pantry_items`, `pantry_people` y `pantry_settings`, en ese orden; `DELETE FROM app_locks WHERE name = 'tickets'`; el esquema pasa a 8; no tiene vuelta atrás sin la copia; y las pruebas que las usan: ImportHttpTests, MySqlSchemaTests, MySqlMigrationTests y MySqlUnitOfWorkTests). También `database/mysql/AGENTS.md`;
  - `docs/decisiones.md`: la entrada nueva «Retirar la Despensa (16 de diciembre de 2026)», con el porqué, lo que se quitó, lo que se conservó (lectura y huella de origen) y por qué los datos se quedan. La entrada «Dos recorridos con distinto acceso» recibe una línea que la da por sustituida;
  - `docs/glosario.md`: sin los términos de la Despensa;
  - `docs/convenciones.md`: los ejemplos pasan a Finance o Tickets;
  - `docs/pruebas.md` (lo que quede tras las Tareas 5 y 6) y `docs/arquitectura.md`;
  - `docs/compras.md`: una nota fechada donde da instrucciones vigentes sobre `#despensa` o los contratos públicos. El registro no se toca;
  - `docs/migration/ARCHITECTURE.md` y `docs/migration/MODULES.md`: una nota de que Pantry se retiró. `docs/migration/STATUS.md`: una línea al final que remite a decisiones;
- **Zonas y agentes:**
  - `ocr/AGENTS.md` y `tools/banco-tickets/AGENTS.md`, donde citen la Despensa;
  - `.claude/agents/especialista-tickets-ocr.md` y `.codex/agents/especialista-tickets-ocr.toml`: «conserva los contratos con la despensa» pasa a «conserva el contrato de lectura de Compras»;
  - `.claude/skills/comparar-ocr-tickets/SKILL.md`, si cita la Despensa.

- [ ] **Step 1:** Ejecutar `grep -rniE "despensa|pantry" --include=*.md --include=*.toml --include=*.json --include=*.ts --include=*.tsx --include=*.cs --include=*.css . | grep -v node_modules | grep -v dist`. Clasificar cada resultado en tres grupos:
  - vivo, que se cambia;
  - historial o nombre de tabla retirada, que se queda;
  - comentario de código, que se cambia.
- [ ] **Step 2:** Escribir los cambios de la lista, cada uno donde vive (sin repetir explicaciones: los demás enlazan a decisiones y a base-de-datos).
- [ ] **Step 3:** Ejecutar `npm run check`: verde (docs.test, enlaces y parejas AGENTS.md/CLAUDE.md).
- [ ] **Step 4:** Repetir el grep del Step 1. Solo deben quedar el historial, la propuesta 008, los nombres de las tablas `pantry_*` (migraciones, pruebas de esquema, base-de-datos) y la entrada de decisiones. Pegar el resultado clasificado en el registro de ejecución.
- [ ] **Step 5:** Commit «Documenta la retirada de la Despensa y propone la migración de sus tablas».

## Verificación final (tras la Tarea 7)

- [ ] Ejecutar `npm run check`, `npm run build`, `npm run build:dotnet` y `npm run test:dotnet`, y después `npm run test:e2e` con el entorno de ensayo y Chrome. Anotar los recuentos frente a los de partida y explicar la diferencia: lo borrado y lo trasladado.
- [ ] Comprobar a mano, con el host de las e2e o uno sobre una base `cuentas_test_*`:
  - `GET /api/despensa/productos` da 401 sin sesión y 404 con ella;
  - `POST /api/compras/leer` con texto pegado da la misma forma que antes.
- [ ] Revisión independiente de toda la rama (`superpowers:requesting-code-review`, `git diff main...retirar-despensa`) y, después, `verificador-calidad` sobre Compras, la entrada sin código y la documentación.
- [ ] Informe final con lo que pide la persona:
  - funcionalidades eliminadas;
  - archivos cambiados y borrados (`git diff --stat main...retirar-despensa`);
  - dependencias afectadas;
  - documentación;
  - dónde están las directrices;
  - pruebas reales;
  - riesgos y pendientes: la 008 y la persona sin código.
