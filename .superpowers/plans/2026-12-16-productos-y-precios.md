# Productos y precios: plan de implementación

> **Para agentes:** SUB-SKILL OBLIGATORIA: superpowers:subagent-driven-development. Cada tarea la hace el implementador `integrador-compras` (Opus 5.5, esfuerzo medio) con TDD y la revisa un revisor nuevo. Los pasos van con casillas `- [ ]`.

**Objetivo original.** Implementar PRO-01 a PRO-04 de `docs/compras.md` («Productos y precios»). Al confirmar un ticket con sesión se guardan los artículos y las cantidades junto al gasto. Después se pueden consultar y comparar los precios del mismo producto por supermercado, mes y año.

**Requisitos aprobados.** Los de la sección «Productos y precios» de `docs/compras.md` (16 dic 2026): tareas, criterios y ejemplos de precios. **Decisiones técnicas:** las de `.superpowers/specs/2026-12-16-productos-y-precios-design.md`, que este plan desarrolla.

**Arquitectura.**
- MySQL guarda el detalle en dos tablas hijas de `purchases`, con su revisión (migración 007). Finance (.NET) lo valida igual que `shared/finance/backup.ts`, con el corpus como árbitro, y lo escribe bajo el bloqueo `finance`.
- Dos rutas privadas nuevas: `PUT /api/compras/:id` (revisar el detalle) y `POST /api/compras/alias` (agrupar o separar).
- La web calcula Productos y las comparaciones con funciones puras de `shared/finance/`, a partir de GET /api/data.

**Tecnologías.** ASP.NET Core con MySqlConnector y SQL explícito, React 19 y TypeScript, Vitest, xUnit y Playwright. Ninguna dependencia nueva.

**Rama.** `codex/productos-y-precios`, creada desde `main` (5591ada). Commits locales; sin push ni fusión sin permiso.

## Restricciones globales
- Las «Reglas que no se rompen» de `AGENTS.md`:
  - importes en céntimos enteros y fechas `AAAA-MM-DD`;
  - el sobre `{ ok, data }` y mensajes en español;
  - una transacción con una sola conexión, bloqueando antes de leer;
  - sin dependencias nuevas;
  - TypeScript `strict`, con `import type` y la extensión `.ts`.
- Lo financiero exige `RouteAccess.Session`. Las rutas de Despensa siguen públicas y sin cambios. `#despensa` se mantiene.
- La migración 006 no se edita. La 007 sigue `database/mysql/AGENTS.md` (formato, `utf8mb4_0900_bin`, huella en `MySqlMigrationTests`).
- Las pruebas usan solo bases `cuentas_test_*`, contra el MySQL 8.4 de ensayo (`. D:\mysql-ensayo-8.4\entorno.ps1`). Nunca la base `cuentas_claras` ni `server/data/`. Solo datos sintéticos.
- Los textos y `data-testid` existentes no cambian, salvo «Solo se registra el total. Los productos y las imágenes no se guardan.», que pasa a «Las imágenes no se guardan.».
- Los nombres de tests, los comentarios y los commits van en español. Cada commit termina con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Al acabar cada tarea pasa `npm run check`. Si la tarea toca .NET, también `npm run build:dotnet` y las pruebas .NET de su filtro.

## Riesgos para la revisión
1. **Copia restaurada con detalle.** Tras `PUT /api/data`, las líneas y la revisión vuelven a GET /api/data idénticas. Una copia de antes de PRO-01 restaura sin líneas. Las pruebas están en la tarea 2.
2. **Editar el gasto vinculado** (importe, fecha o notas) por `PUT /api/movements/:id`. El cuerpo puede llevar o no el `detail`, y en ningún caso se pierden las líneas ni cambia la revisión. Tarea 2.
3. **Dos móviles revisan el mismo ticket.** El segundo `PUT /api/compras/:id` con la revisión vieja da 409, y la web relee y avisa sin perder lo que escribió. Tareas 3 y 4.
4. **Nombres casi iguales.** «COCA COLA ORIGINAL 1,5L» y «COCA COLA ZERO 1,5L» nunca se agrupan solos. «Coca-Cola  original» y «coca cola original» sí, porque la normalización es exacta. Tarea 5.
5. **Una línea por revisar, una devolución o una unidad distinta** (kg frente a ud) dentro del filtro. Se excluyen del precio por unidad, pero cuentan en el subtotal filtrado si tienen importe. Tareas 5 y 6.

---

### Tarea 1: Migración 007 y almacén MySQL del detalle (PRO-01)

**Archivos:**
- Crear: `database/mysql/migrations/007-productos.sql`
- Modificar:
  - `backend/src/CuentasClaras.Domain/Finance/FinanceTypes.cs`
  - `backend/src/CuentasClaras.Application/Finance/FinancePorts.cs`
  - `backend/src/CuentasClaras.Infrastructure/Finance/MySqlFinanceStore.cs`
- Pruebas: `backend/tests/CuentasClaras.Tests/MySqlMigrationTests.cs` y `MySqlSchemaTests.cs`

**Interfaces que produce:**
- Tipos de dominio:
  ```csharp
  public sealed record PurchaseLine(string RawName, string? Alias, decimal Quantity, string Unit, decimal? Content, long? UnitPriceCents, long? AmountCents, long DiscountCents, bool NeedsReview);
  public sealed record PurchaseAdjustment(string Label, long? AmountCents, bool NeedsReview);
  public sealed record PurchaseDetail(IReadOnlyList<PurchaseLine> Lines, IReadOnlyList<PurchaseAdjustment> Adjustments);
  public sealed record Purchase(string ImportId, string SourceFingerprint, string StoreName, PurchaseDetail? Detail = null, int Revision = 0);
  ```
  `Purchase` añade además `bool SameIdentity(Purchase other)`, que compara solo importId, huella y tienda.
- Métodos nuevos de `IFinanceStore`:
  - `Task<Purchase?> LockPurchase(string movementId)`: hace `SELECT … FOR UPDATE` y devuelve la compra con su detalle.
  - `Task ReplacePurchaseDetail(string movementId, PurchaseDetail? detail, int revision)`: borra las líneas y los ajustes, inserta los nuevos y fija la revisión.
- `InsertPurchase(movementId, purchase)` escribe también el detalle. `ReadAll` y `GetMovement` devuelven el detalle y la revisión. `WriteAll` restaura con el detalle.

- [ ] **Paso 1: tests que fallan**
  - `De_6_a_7_se_conservan_las_compras_y_la_revision_empieza_en_cero`: base en la versión 6 con una compra; tras migrar, recuentos y CHECKSUM de las tablas previas iguales y `revision = 0`.
  - `Las_lineas_de_una_compra_se_borran_con_el_gasto`: inserta movimiento, compra y 2 líneas; tras `DELETE FROM movements`, quedan 0 líneas y 0 ajustes.
  - `Una_linea_con_cantidad_cero_o_unidad_desconocida_no_entra`: errores 3819.
  - En el mismo archivo de pruebas del almacén: `El_almacen_devuelve_el_detalle_en_el_orden_de_las_lineas`. Escribe por `WriteAll` 3 líneas con cantidades 2, 0.75 y 1.5 (6 decimales) y lee lo mismo.
  - Se actualizan la tupla `(7,"productos","007-productos.sql")`, `LatestVersion == 7` y la huella SHA256 de la 007.
- [ ] **Paso 2:** `npm run build:dotnet; npm run test:dotnet -- --filter "FullyQualifiedName~MySqlMigrationTests|FullyQualifiedName~MySqlSchemaTests"` falla porque no existe la versión 7.
- [ ] **Paso 3: escribir `007-productos.sql`** con las columnas del diseño.
  - `raw_name VARCHAR(200)` y `alias VARCHAR(200) NULL`; `unit VARCHAR(3)` con CHECK `IN ('ud','kg','g','l','ml')`.
  - `quantity DECIMAL(13,6)` con CHECK `> 0`; `content` igual, pero NULL o > 0.
  - Importes `BIGINT`, con CHECK `discount_cents >= 0`; `needs_review TINYINT(1)`.
  - PK `(movement_id, position)` y FK a `purchases(movement_id)` con `ON DELETE CASCADE`.
  - `ALTER TABLE purchases ADD COLUMN revision INT NOT NULL DEFAULT 0`.
  - Después, adaptar el almacén. El detalle se lee con una consulta por tabla ordenada por `movement_id, position` y se reparte en memoria; nada de N+1.
- [ ] **Paso 4:** el mismo filtro pasa, y también `--filter "FullyQualifiedName~PurchaseHttpTests"`.
- [ ] **Paso 5:** actualizar `docs/base-de-datos.md` y la tabla de `database/mysql/AGENTS.md`. Commit «Guarda el detalle privado de la compra en MySQL (PRO-01, migración 007)».

### Tarea 2: El detalle en el contrato de Finance (PRO-01)

**Archivos:**
- Modificar:
  - `backend/src/CuentasClaras.Application/Finance/FinanceRequests.cs`, `ConfirmPurchase.cs`, `MovementUseCases.cs` (SaveMovement) y `FinanceViews.cs`
  - `tests/generateFinanceRules.ts` y `tests/financeRules.ts`; regenerar `fixtures/migration/rules-finance.json`
  - El número de casos en `backend/tests/CuentasClaras.Tests/FinanceRulesCorpusTests.cs` y en `tests/migrationFinanceRules.test.ts`
  - `shared/finance/types.ts` y `src/features/finance/FinanceRepository.ts`: devolver cada comentario `/** … */` a su interfaz (`Purchase` y `PurchaseRepository`) y comentar `PurchaseLine`
- Pruebas: `backend/tests/CuentasClaras.Tests/PurchaseHttpTests.cs` y `MovementHttpTests.cs`

**Interfaces que produce:**
- `PurchaseView(string ImportId, string SourceFingerprint, string StoreName, int Revision, [JsonIgnore(WhenWritingNull)] PurchaseDetailView? Detail)`. Las claves JSON en camelCase son las de `PurchaseDetail` en TS.
- `FinanceRequests.ReadDetail(JsonElement raw, string label) → PurchaseDetail`, con los mismos límites y mensajes que `readDetail` de TS: «detalle de compra no válido.», «cantidad no válida.» y «falta el estado de revisión.».

- [ ] **Paso 1: tests que fallan**
  - Corpus: 3 casos nuevos en `generateFinanceRules.ts`:
    - un movimiento con detalle válido, que se conserva;
    - `quantity: -1`, que se rechaza;
    - más de 500 líneas, que se rechaza.
  - Regenerar con `npx tsx tests/generateFinanceRules.ts` y subir el recuento de 215 a 218 en los dos tests.
  - En `PurchaseHttpTests`:
    - `Confirmar_con_detalle_lo_guarda_y_lo_devuelve_con_revision_cero`: POST /api/compras con 2 líneas y 1 ajuste; GET /api/data devuelve `purchase.detail` igual y `revision: 0`.
    - `Confirmar_solo_la_cabecera_no_guarda_lineas`.
    - `El_reintento_existing_no_reescribe_el_detalle`: repetir con otras líneas devuelve `existing` y las líneas de la primera vez.
    - `Si_falla_el_detalle_no_queda_ni_gasto_ni_compra`: reversión con un CHECK de ensayo sobre `purchase_lines`, como el test de reversión que ya existe.
  - En `MovementHttpTests`: `Editar_el_gasto_vinculado_conserva_las_lineas_y_la_revision`. PUT /api/movements/:id cambia el importe, con `purchase` sin `detail` y otra vez con un `detail` distinto; en los dos casos se conserva el del servidor.
  - En `FinanceHttpTests`: `Restaurar_una_copia_con_detalle_lo_conserva_y_una_antigua_sin_detalle_tambien_vale`.
- [ ] **Paso 2:** `npm run check` falla por el corpus, y `npm run test:dotnet -- --filter "FullyQualifiedName~PurchaseHttpTests|FullyQualifiedName~FinanceRulesCorpusTests"` también falla.
- [ ] **Paso 3:** portar `readDetail`, `measurement` (> 0, ≤ 1 000 000, como mucho 6 decimales) y `review` a FieldReader de C#.
  - `ReadPurchase` lee `detail` y `revision` opcionales.
  - `ConfirmPurchase` pasa el detalle a `InsertPurchase` solo al crear o vincular.
  - SaveMovement compara con `SameIdentity` y guarda `existing.Purchase`.
- [ ] **Paso 4:** pasan los dos comandos del paso 2 y `npm run test:dotnet -- --filter "FullyQualifiedName~MovementHttpTests|FullyQualifiedName~FinanceHttpTests"`.
- [ ] **Paso 5:** documentar las reglas nuevas en `backend/src/CuentasClaras.Application/Finance/AGENTS.md` y el cuerpo de POST /api/compras en `docs/api.md`. Commit «Valida y guarda el detalle de la compra en .NET con el corpus compartido (PRO-01)».

### Tarea 3: Revisar el detalle y agrupar productos en el servidor (PRO-01 y PRO-03)

**Archivos:**
- Crear:
  - `backend/src/CuentasClaras.Application/Finance/UpdatePurchase.cs`
  - `backend/src/CuentasClaras.Application/Finance/RenameProduct.cs`
- Modificar:
  - `FinanceRequests.cs` (ReadPurchaseUpdate y ReadRename)
  - `FinanceRoutes.cs` y `FinanceUseCases`
  - `ApiHost.cs`
  - `src/features/finance/FinanceRepository.ts`, `ApiFinanceRepository.ts` y `FinanceProvider.tsx` (`renameProduct`)
- Pruebas:
  - `PurchaseHttpTests.cs`
  - `ArchitectureTests.cs`: la lista exacta de `/api/compras*` pasa a 4 rutas, todas con sesión
  - `HttpContractTests.cs`: `DotnetOnly` añade `PUT /api/compras/:id` y `POST /api/compras/alias`

**Interfaces que produce:**
- `UpdatePurchase.Handle(string movementId, JsonElement body) → MovementView`.
- `RenameProduct.Handle(JsonElement body) → { movements: MovementView[] }`.
- En TS:
  - `PurchaseRepository.renameProduct(input: ProductRename): Promise<Movement[]>`
  - `ProductRename = { alias: string | null; lines: { movementId: string; revision: number; position: number }[] }`
  - `position` es el índice (desde 0) de la línea en `detail.lines`.

- [ ] **Paso 1: tests que fallan**
  - `Revisar_el_detalle_sube_la_revision_y_no_toca_el_gasto`: tras PUT, la revisión es 1 y importe, fecha y categoría siguen iguales.
  - `Una_revision_antigua_da_409_y_no_cambia_nada`: dos PUT con revision 0; el segundo da 409 con «Esta compra ha cambiado en otro dispositivo. Vuelve a abrirla.».
  - `Revisar_un_gasto_sin_compra_da_404` y `Revisar_con_otro_importId_da_409`.
  - `Agrupar_lineas_de_dos_compras_pone_el_alias_en_ambas_y_sube_sus_revisiones`.
  - `Agrupar_con_una_revision_antigua_no_cambia_ninguna_compra`: todo o nada.
  - `Sin_sesion_las_rutas_nuevas_dan_401`.
  - En TS (`src/features/finance/confirmedWrite.test.ts` o un test nuevo del provider, el que siga el patrón actual): un 409 de `updatePurchase` relee los datos.
- [ ] **Paso 2:** fallan con 404 de ruta.
- [ ] **Paso 3:** implementar los dos casos de uso.
  - Se ejecutan con `unitOfWork.Run(…, LockName.Finance)` y bloquean las compras con `LockPurchase` en orden de `movementId`.
  - Rutas: `PUT /api/compras/:id` y `POST /api/compras/alias`, con `RouteAccess.Session`.
  - Un alias se valida como texto de 1 a 200 caracteres o `null`.
- [ ] **Paso 4:** pasan `--filter "FullyQualifiedName~PurchaseHttpTests|FullyQualifiedName~ArchitectureTests|FullyQualifiedName~HttpContractTests"` y `npm run check`.
- [ ] **Paso 5:** completar la tabla «Casos de uso y rutas» de Finance y `docs/api.md`. Commit «Revisa el detalle y agrupa productos con sesión y revisión (PRO-01, PRO-03)».

### Tarea 4: Confirmar con el detalle y revisarlo después (PRO-02)

**Archivos:**
- Crear:
  - `shared/finance/purchaseDetail.ts` y `purchaseDetail.test.ts`
  - `src/features/finance/components/PurchaseLinesEditor.tsx`
  - `src/features/finance/components/PurchaseDetailDialog.tsx`
- Modificar:
  - `src/features/finance/components/PurchaseDialog.tsx`
  - `src/features/finance/components/MovementList.tsx`: botón «Ver artículos» en un gasto con detalle
  - `src/App.tsx`: Editor `{ kind: 'purchase-detail'; movement: Movement }`
  - `src/styles.css`, en la sección de componentes

**Interfaces que produce:**
- `draftToDetail(ticket: ParsedTicket): PurchaseDetail`.
- `parseContent(rawName: string): { content: number; unit: 'g'|'kg'|'ml'|'l' } | null`.
- `detailNetCents(detail: PurchaseDetail): number`: la suma de `amountCents − discountCents` de las líneas con importe, más los ajustes con importe.
- `shared/finance/` no importa `shared/tickets/` en tiempo de ejecución. Solo usa `import type { ParsedTicket }`; si `tests/architecture.test.ts` lo prohíbe, `draftToDetail` va en `src/features/finance/purchaseDraft.ts`.

- [ ] **Paso 1: tests que fallan** (Vitest)
  - `parseContent('COCA COLA ORIGINAL 1,5L')` da `{ content: 1.5, unit: 'l' }`.
  - `'ARROZ 500G'` da 500 g; `'AGUA 330ML'` da 330 ml; `'PATATAS 1KG'` da 1 kg; `'PAN'` da `null`.
  - `draftToDetail`:
    - una línea con `weightKg: 0.75` da `{ quantity: 0.75, unit: 'kg', content: null }`;
    - una de 2 unidades «COCA COLA ORIGINAL 1,5L» da `{ quantity: 2, unit: 'l', content: 1.5 }`;
    - una línea con la marca `dudoso`, o con `amountCents: null`, da `needsReview: true`;
    - los ajustes conservan su importe y su estado de revisión.
  - `detailNetCents`: 2 envases de 500 g por 4,50 € con 0,50 € de descuento dan 400.
- [ ] **Paso 2:** `npx vitest run shared/finance/purchaseDetail` falla.
- [ ] **Paso 3:** implementar.
  - PurchaseDialog crea el detalle con `draftToDetail` al recibir el borrador y lo muestra desplegado en «Revisar detalle del ticket».
  - El editor de una línea tiene los campos «Producto», «Cantidad», «Unidad», «Contenido» e «Importe», y la casilla «Revisar más tarde».
  - La casilla «Guardar los artículos» está marcada por defecto. El `detail` solo se envía si está marcada.
  - El texto de las imágenes pasa a ser «Las imágenes no se guardan.».
  - PurchaseDetailDialog («Detalle de la compra»):
    - reutiliza PurchaseLinesEditor y guarda con `updatePurchase`;
    - si los artículos no cuadran con el gasto, avisa con «Los artículos suman X; el gasto es Y.»;
    - ante un 409 muestra el error y conserva lo escrito.
- [ ] **Paso 4:** `npm run check` en verde.
- [ ] **Paso 5:** actualizar `src/features/finance/AGENTS.md` (componentes y textos). Commit «Revisa y guarda los artículos del ticket al confirmar la compra (PRO-02)».

### Tarea 5: Productos agrupados con filtros (PRO-03)

**Archivos:**
- Crear:
  - `shared/finance/products.ts` y `products.test.ts`
  - `src/features/finance/pages/ProductsPage.tsx`
- Modificar:
  - `src/ui/useHashRoute.ts`: añadir `'productos'` a `ROUTES`
  - `src/App.tsx`: `navRouteOf('productos')` devuelve `compras`, y un `case` nuevo
  - `src/features/finance/pages/PurchasesPage.tsx`: el selector «Compras | Productos» y «n artículos» en el historial
  - `src/styles.css`

**Interfaces que produce:**
```ts
export interface ProductObservation {
  movementId: string; revision: number; position: number; paidDate: ISODate; storeName: string
  key: string; name: string; rawName: string; quantity: number; unit: PurchaseLine['unit']; content: number | null
  netCents: number | null; needsReview: boolean
}
export function productKey(line: PurchaseLine): string          // normalizeText(alias ?? rawName)
export function productObservations(movements: Movement[]): ProductObservation[]
export interface ProductFilter { text: string; store: string | null; year: number | null; month: number | null }
export function filterObservations(list: ProductObservation[], filter: ProductFilter): ProductObservation[]
export function filteredSubtotalCents(list: ProductObservation[]): number
export function similarProducts(list: ProductObservation[]): { a: string; b: string }[]
```
`similarProducts` propone pares que comparten todas las palabras salvo una de formato o envase. Nunca propone pares que se diferencian en una palabra de variedad. Solo sugiere: no agrupa nada.

- [ ] **Paso 1: tests que fallan**
  - `productKey` junta «Coca-Cola  original» y «coca cola original», pero no «COCA COLA ORIGINAL» y «COCA COLA ZERO».
  - Un alias puesto junta líneas de dos tiendas.
  - Los filtros combinados (tienda, año y mes de pago) dan el subtotal exacto, separado del total de los tickets.
  - Una observación por revisar entra en la lista con `needsReview`.
  - `similarProducts` no propone «Original/Zero» y sí «COCA COLA ORIGINAL 1,5L» con «COCA COLA ORIGINAL 2L».
- [ ] **Paso 2:** `npx vitest run shared/finance/products` falla.
- [ ] **Paso 3:** implementar ProductsPage.
  - El título es «Productos».
  - Los filtros son «Buscar producto», «Supermercado», «Año» y «Mes».
  - La lista de productos se agrupa por `key`. Cada producto muestra su historial: fecha, supermercado, formato, cantidad y precio.
  - El subtotal se rotula «Subtotal de lo filtrado».
  - «Para revisar» muestra las sugerencias con «Es el mismo producto», y cada grupo tiene «Separar». Las dos acciones llaman a `renameProduct`.
- [ ] **Paso 4:** `npm run check` en verde.
- [ ] **Paso 5:** actualizar `src/features/finance/AGENTS.md` y `docs/frontend.md` (navegación). Commit «Muestra Productos con su historial, filtros y alias privados (PRO-03)».

### Tarea 6: Comparar precios (PRO-04)

**Archivos:**
- Crear: `shared/finance/prices.ts` y `prices.test.ts`
- Modificar: `src/features/finance/pages/ProductsPage.tsx`, con la sección «Comparar precios»

**Interfaces que produce:**
```ts
export function comparableQuantity(o: ProductObservation): { amount: number; unit: 'kg' | 'l' | 'ud' } | null
export interface PricePoint { store: string; period: string; unit: 'kg'|'l'|'ud'; quantity: number; netCents: number; unitPriceCents: number; dates: ISODate[] }
export function pricePoints(list: ProductObservation[], by: 'month' | 'year'): PricePoint[]
export function priceChange(reference: PricePoint | null, current: PricePoint): { cents: number; percent: number | null }
export function basketComparison(list: ProductObservation[], reference: string, current: string, by: 'month'|'year'):
  { referenceCents: number; currentCents: number; compared: string[]; missing: string[] }
```
`unitPriceCents` es un valor real sin redondear. Se redondea solo al mostrarlo.

- [ ] **Paso 1: tests que fallan**, con los ejemplos de `docs/compras.md`:
  - Enero, Lidl, 2 × Coca-Cola Original 1,5 l por 450: 150 por litro. Marzo, otra tienda, 1 × 2 l por 340: 170 por litro. `priceChange` da `{ cents: 20, percent: 13.33… }`. Los dos puntos conservan su tienda y su fecha.
  - 2 × 500 g por 450 con 50 de descuento: 400 por kg. A 500 por kg, +25 %. Con una cesta de referencia de 2 kg, `basketComparison` pasa de 800 a 1000.
  - Un producto sin precio en el periodo actual va a `missing` y no suma 0.
  - Sin referencia, o con base 0, `percent` es `null`.
  - Se excluyen las líneas por revisar, las devoluciones y kg frente a ud.
- [ ] **Paso 2:** `npx vitest run shared/finance/prices` falla.
- [ ] **Paso 3:** implementar y conectar la sección «Comparar precios».
  - Muestra cada tienda y periodo, el precio por unidad («1,50 €/l»), la cantidad comprada y la diferencia en € y en %.
  - Lleva el aviso «Cambiar de tienda no demuestra una subida en la misma tienda.» si las tiendas difieren.
  - La cesta fija tiene sus selectores de periodo y dice «Comparados n de m productos».
  - Los cupones generales van aparte, con «Ajustes sin asignar a un producto».
- [ ] **Paso 4:** `npm run check` en verde.
- [ ] **Paso 5:** commit «Compara precios por unidad y la cesta fija entre tiendas y periodos (PRO-04)».

### Tarea 7: Verificación de extremo a extremo y guías (PRO-04)

**Archivos:**
- Modificar:
  - `e2e/compras.spec.ts`
  - `backend/tests/CuentasClaras.Tests/ArchitectureTests.cs`
  - `README.md`, `PRODUCTO.md`, `docs/compras.md` (tabla PRO y registro), `docs/glosario.md` (producto, alias, cesta fija) y los AGENTS.md tocados
- Crear: ninguno, salvo que el e2e necesite un ticket sintético nuevo en `fixtures/tickets/`.

- [ ] **Paso 1: tests**
  - En `ArchitectureTests`: `Toda_ruta_que_no_es_salud_acceso_o_despensa_exige_sesion`.
  - En e2e (escritorio y Pixel 7):
    - confirmar el ticket sintético con OCR real guarda artículos, y Compras muestra «n artículos»;
    - «Ver artículos» abre «Detalle de la compra»; se corrige una línea y se guarda;
    - Productos filtra por tienda y mes y muestra el subtotal;
    - agrupar y separar un producto;
    - comparar con un segundo ticket a mano por PUT de datos de ensayo;
    - una petición directa sin sesión a las rutas nuevas da 401;
    - al restaurar una copia antigua, Productos queda vacío sin error.
- [ ] **Paso 2: verificación completa**, con el MySQL de ensayo cargado:
  - `npm run check`, `npm run build`, `npm run build:dotnet`, `npm run test:dotnet`
  - `npm run test:e2e` (CUENTAS_E2E_CHANNEL=chrome si hace falta)
  - Lo esperado: todo en verde, con al menos los tests de antes (1.392 Vitest, 2.323 .NET y 119 + 7 omitidas en e2e, más los nuevos).
- [ ] **Paso 3:** `responsable-directrices` hace el cierre documental. Contrasta las guías con el código, actualiza README, PRODUCTO, la tabla PRO y el registro de `docs/compras.md` con la evidencia real, y comprueba `tests/docs.test.ts`.
- [ ] **Paso 4:** commit «Verifica Productos y precios de extremo a extremo y documenta el recorrido (PRO-04)».
