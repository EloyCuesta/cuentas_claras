# Feature finance — Cuentas

> Lee antes: /AGENTS.md y src/AGENTS.md. Depende de: `src/api/`, `src/ui/`, `shared/finance/` y la feature auth (SessionPanel, en Ajustes). Lo usan: `src/Root.tsx` (FinanceProvider y la migración del navegador) y `src/App.tsx` (páginas y diálogos). En el servidor es el módulo finance (server/modules/finance/).

## Qué ve la persona
Con el código: Resumen (mes y año), Movimientos, Recurrentes, Presupuestos, Compras y Ajustes, más «Añadir movimiento» en el lateral y en el botón flotante. En el móvil, Presupuestos no tiene pestaña: se abre desde su bloque del Resumen. En una columna, el Resumen enseña la cuenta, lo pendiente, el gráfico y los presupuestos, en ese orden, y si hay vencidos, un aviso arriba lleva a ellos (UX-04). La [guía visual](../../../docs/frontend.md#estilos) distingue lo real de lo previsto.

## Componentes
| Componente | Archivo | Qué hace | Test e2e (`e2e/app.spec.ts`) |
| --- | --- | --- | --- |
| SummaryPage | `pages/SummaryPage.tsx` | El mes: cuenta, gráfico por categoría, presupuestos, vencimientos y detalle; descarga la plantilla | «empieza vacía…», «registra un gasto…» |
| YearPage | `pages/YearPage.tsx` | El año: evolución mes a mes, categorías × meses y presupuesto anual | «la plantilla anual cuadra con la mensual…» |
| MovementsPage | `pages/MovementsPage.tsx` | Lista con búsqueda y filtros, exportar CSV | «exporta los movimientos a CSV…», «editar o eliminar…» |
| RecurringPage | `pages/RecurringPage.tsx` | Recurrentes y financiaciones | «abrir varias veces la aplicación no duplica vencimientos» |
| BudgetsPage | `pages/BudgetsPage.tsx` | Presupuestos por categoría | — |
| SettingsPage | `pages/SettingsPage.tsx` | Copias (BackupPanel), categorías (CategoryEditor) y sesión | «exportar y restaurar una copia…», «rechaza una copia no válida…», «crea, renombra y elimina categorías…», «eliminar una categoría con movimientos…» |
| MovementDialog, PaymentDialog, RecurringDialog | `components/` | Crear y editar un movimiento, confirmar un pago y editar un recurrente | «valida los campos obligatorios», «una fecha prevista a medio escribir…», «marcar un pago pendiente como pagado…» |
| PurchaseDialog | `components/PurchaseDialog.tsx` | Reutiliza TicketScanDialog con `purchaseReader` del cliente privado. Corrige el pago y muestra el efecto sobre el presupuesto del mes de pago con `budgetLines`. Propone los artículos con `draftToDetail` (`shared/finance/purchaseDetail.ts`) y, con «Guardar los artículos», los envía con el gasto (PRO-02). | `purchases.test.ts` cubre la categoría propuesta y las coincidencias; `e2e/compras.spec.ts`, guardar los artículos o solo la cabecera. |
| PurchaseLinesEditor | `components/PurchaseLinesEditor.tsx` | Los artículos en una lista compacta con el ojal de estado; cada fila despliega su editor. Controlado: el formulario de cada artículo lo lee `readDetailForm`. Lo usan PurchaseDialog y PurchaseDetailDialog. | `shared/finance/purchaseDetail.test.ts` |
| PurchaseDetailDialog | `components/PurchaseDetailDialog.tsx` | «Detalle de la compra»: revisar después los artículos con `updatePurchase`, sin tocar el gasto. Avisa si no suman lo mismo que el gasto. | `e2e/compras.spec.ts` («guarda los artículos con la compra…») |
| PurchasesPage | `pages/PurchasesPage.tsx` | Presupuesto mensual de la categoría principal, BudgetEditor y MovementList con gastos pagados a mano y con ticket. Los pendientes se indican aparte. | `e2e/compras.spec.ts` |
| Resto de `components/` | | Piezas de las páginas: Ledger, CategoryChart, CategoryTable, CategoryMonthGrid, MonthlyTrendChart, MonthIndex, BudgetSummary, DueList, MovementList, PeriodPicker y PeriodSwitch | las de su página |

## Estado y datos
- `purchases.ts` reconoce la subcategoría inicial por id y padre, aunque cambie el nombre. Si falta, deja la elección a la persona. Las coincidencias de fecha e importe son candidatas. El [servidor](../../../backend/src/CuentasClaras.Application/Finance/AGENTS.md#reglas-que-no-se-rompen) decide bajo bloqueo y FinanceProvider incorpora el movimiento devuelto por id. Ante un 409 vuelve a leer las cuentas (`reloadOnConflict` de `confirmedWrite.ts`), también al revisar el detalle (`updatePurchase`) o agrupar productos (`renameProduct`, que pone en pantalla las compras devueltas).
- App abre «Detalle de la compra» con «Ver artículos», que MovementList solo ofrece en Compras y en un gasto con `purchase.detail` (sin artículos, el servidor omite `detail`). Ante un 409 (solo ese estado), el diálogo muestra el mensaje y deja lo escrito a la vista, pero desactiva «Guardar artículos»: se basa en un detalle viejo y pisaría el cambio del otro dispositivo (alias, agrupaciones, marcas). «Volver a abrir» carga el detalle y la revisión que FinanceProvider ya ha releído (`purchaseBase` de `purchases.ts`) y descarta lo escrito; si el gasto ya no tiene compra, cierra el diálogo. Otro error deja reintentar igual.
- App abre el mismo PurchaseDialog desde «Escanear ticket» en Compras y al crear un gasto. Tras confirmar toma la fecha de pago y la categoría del movimiento devuelto, abre `#compras` y anuncia si se registró, se vinculó o ya existía. El historial enlaza a «Despensa compartida».
- `financeContext.ts` (useFinance) + `FinanceProvider.tsx`. Al abrir, genera los vencimientos hasta el final del mes siguiente (con la fecha de hoy del navegador) y lee todo. Tras cada escritura confirmada (`confirmedWrite.ts`, UX-01), el cambio entra en pantalla y la acción termina: el diálogo se cierra tras una sola petición. Después avisa a las otras pestañas (`tabSync.ts`) y vuelve a leer en segundo plano. Si falla la escritura, el diálogo muestra el error y sigue abierto; si lo que falla es la relectura, se avisa de que la pantalla no está al día, para que nadie repita un alta que sí se guardó. Una relectura que empezó antes de una escritura no la pisa (un contador en FinanceProvider). Restaurar una copia sí espera a releer.
- Lo que entra en pantalla sin releer: el movimiento, la categoría o el recurrente guardados; lo borrado (con los movimientos de una categoría borrada pasados a la que se eligió, y los pendientes de un recurrente borrado); y la fecha de la última copia. Los vencimientos que crea el servidor llegan con la relectura.
- Las altas deciden su id al abrir el diálogo (MovementDialog, RecurringDialog y el formulario de CategoryEditor): reintentar tras un fallo envía el mismo registro y no lo duplica.
- `FinanceRepository.ts` es el contrato asíncrono que conoce la interfaz, y `ApiFinanceRepository.ts`, su implementación: /api/data, /movements, /categories, /recurring, /occurrences/generate, /meta, /import y Compras (/compras, /compras/:id con `updatePurchase` y /compras/alias con `renameProduct`). `api.ts` hace las consultas de resumen de .NET (/api/summary/month y /api/summary/year). Son lo único que hace peticiones.
- `useSummaryView.ts` (useMonthView y useYearView): lo que enseñan Resumen (mes y año) y Presupuestos, con los vencimientos proyectados de los recurrentes (no se guardan). Los calcula la API (GET /api/summary/month y /api/summary/year, FIN-04) y se piden de nuevo cuando cambian los datos, la fecha de hoy o el mes; una respuesta que llega tarde no pisa a la última.
- `browserMigration/`: el paso único de los datos de IndexedDB (versiones antiguas) al servidor, que AdminApp ejecuta antes de abrir. Desde UX-06 la marca de localStorage se guarda también cuando el navegador no tiene base antigua («sin-base»), y así no se vuelve a mirar en cada apertura. Retirarlo está pendiente, en un PR aparte (`docs/decisiones.md`).
- Carga (UX-06): toda la feature llega en el archivo de AdminApp (el invitado no la descarga). El formulario de un recurrente (RecurringPage), y las copias y las categorías (SettingsPage, con «Cargando las copias de seguridad…» y «Cargando las categorías…») van aparte con `lazyComponent`. Movimientos filtra con `useDeferredValue`.

## Textos y accesibilidad
- «Confirmar compra» permite corregir «Total pagado», «Tienda», «Fecha de pago» y la categoría. Un total dudoso exige corregirlo o marcar «He comprobado el total…». «Revisar detalle del ticket (n)» viene abierto si hay líneas, con «Las imágenes no se guardan.», la casilla «Guardar los artículos» (marcada; sin ella solo se guarda la cabecera) y una fila por artículo. Al tocarla se editan «Producto» (el alias; el nombre del ticket no cambia), «Cantidad», «Unidad», «Contenido» e «Importe» (antes de descuentos), con «Revisar más tarde» y «Listo». Un artículo con errores solo bloquea si se guardan, y el foco va a su primer campo. Si los artículos no suman lo mismo que el total, se dice «Los artículos suman X; el gasto es Y.». Elegir un gasto manual adopta su categoría y ofrece «Vincular sin sumar». Si el origen ya existe, solo se puede ver la compra o volver a leer.
- «Detalle de la compra» (PurchaseDetailDialog): el botón «Ver artículos» (nombre accesible «Ver artículos: concepto»), «Guardar artículos», el aviso «Artículos guardados», «Los artículos suman X; el gasto es Y.» cuando no cuadran y, de otro dispositivo, «Esta compra ha cambiado en otro dispositivo. Vuelve a abrirla.» (del servidor) con el botón «Volver a abrir».
- MovementList identifica «Ticket de …». Al editar un «Gasto pagado con ticket de …», MovementDialog oculta tipo y estado y avisa al eliminar el vínculo. BackupPanel compara el id del gasto y la huella antes de «Sustituir mis datos» y advierte si se perderán vínculos. Ver `e2e/compras.spec.ts`.
- Los e2e usan, entre otros, estos nombres; no los cambies sin cambiar el test:
  - En el índice anual, «Abrir enero» y el resto de los meses, incluso los que indican «Sin movimientos». «Hoy» solo aparece en la cuenta del periodo actual.
  - botones: «Añadir movimiento» (también con la tecla «n», `aria-keyshortcuts`), «Añadir ingreso» (en el lateral y en Movimientos, solo en el escritorio), «Añadir un gasto», «Guardar gasto», «Guardar y añadir otro», «Guardar cambios», «Hoy», «Ayer», «Marcar como pendiente» (con una fecha futura), los de «Más usadas» (el nombre corto de cada categoría), «Marcar como pagado», «Eliminar movimiento», «Nuevo recurrente», «Guardar recurrente», «Descargar copia (JSON)», «Sustituir mis datos», «Exportar movimientos (CSV)» y «Descargar hoja de cálculo»;
  - diálogos: «Nuevo movimiento», «Editar movimiento», «Confirmar pago», «Eliminar movimiento», «Nuevo recurrente» y «Restaurar copia»;
  - títulos: «Empieza apuntando tu primer gasto» y «Todavía no has apuntado ningún movimiento».
  - teclado (UX-07): el enlace «Saltar al contenido» (`src/App.tsx`) es la primera parada del tabulador y lleva el foco a `main`;
  - Resumen en una columna (el móvil): el aviso «N vencidos» («1 vencido») con el botón «Ver los vencidos», que lleva el foco al título «¿Qué pagos tengo pendientes?»; el enlace «Fijar presupuestos» o «Ver todos» del bloque «Presupuestos» abre la sección.
  - categorías (CategoryEditor, en la región «Categorías»): «Añadir categoría», «Añadir subcategoría a X», «Renombrar X» y «Eliminar X» (X es «Principal › Sub» en las subcategorías), los campos «Nueva categoría de gastos», «Nueva subcategoría de X» y «Nuevo nombre para «X»», el botón «Guardar», el diálogo «Eliminar «X»» con «Pasar a» y «Eliminar categoría», y los avisos «Categoría añadida», «Subcategoría añadida», «Categoría renombrada» y «Categoría «X» eliminada».
- Con la web para .NET, mientras llega el resumen: «Calculando el resumen…» (`role="status"`), y si falla: «No se ha podido calcular el resumen: …» (`role="alert"`), en `components/SummaryPending.tsx`.
- Aviso (tono `warning`) de una escritura guardada cuya relectura falló: «Se ha guardado, pero la pantalla no se ha podido actualizar. No hace falta repetirlo: vuelve a cargar la página para verlo.»
- El almacenamiento se describe como «una base de datos MySQL de este equipo» (FinanceProvider, SummaryPage y BackupPanel); SQLite ya no aparece en la interfaz.
- `data-testid="restore-input"`, el selector de archivo de la copia, en `components/BackupPanel.tsx`.
- Formularios con etiquetas y errores asociados, foco en el primer campo con error (`focusFirstError`) y ventanas `<dialog>` nativas.
- MovementDialog (UX-03): el importe y «Tipo» (los radios «Gasto» e «Ingreso») en la misma fila; el grupo «Más usadas» (`role="group"`, sin la palabra «Categoría» para no confundir `getByLabel('Categoría')`); el estado («Pagado» o «Cobrado» y «Pendiente») y «Notas» dentro de «Más opciones», plegado salvo en un pendiente o con notas (también se abre si hay un error dentro).
- Mientras guarda, «Guardar gasto» (y el resto) y «Marcar como pagado» llevan `aria-busy` y un círculo que gira, sin cambiar su nombre: si falla, se vuelven a pulsar igual.
- PaymentDialog (UX-05): el aviso «Pago confirmado» (o «Cobro confirmado») lleva «Deshacer», que vuelve a guardar el movimiento como estaba (PUT /api/movements/:id, el mismo contrato) y avisa «Pago deshecho: vuelve a estar pendiente» (o «Cobro deshecho…»).

## Pruebas
- `browserMigration/IndexedDbFinanceRepository.test.ts` y `browserMigration/browserDataMigration.test.ts`, con IndexedDB en memoria (`src/test/setup.ts`).
- `confirmedWrite.test.ts`: escritura fallida frente a guardado con la relectura fallida, que el cambio entra en pantalla sin esperar a la relectura, y que solo un 409 de Compras relee y devuelve el error.
- Los cálculos, en `shared/finance/`.
- En el navegador, `e2e/app.spec.ts`: solo esas, `npx playwright test --config playwright.dotnet.config.ts e2e/app.spec.ts --project=app-escritorio`.

## Trampas
- Cambiar «Gasto | Ingreso» con el ratón o el dedo devuelve el foco al importe si lo tenía (MovementDialog); con el teclado, el foco se queda en los radios.
- La categoría se propone por el concepto igual o, si no hay ninguno igual, por el más reciente que empieza por lo escrito (3 letras o más): `shared/finance/suggestions.ts`, con sus tests.
- La fecha de hoy es la del navegador: el horizonte de los vencimientos se calcula aquí, no en el servidor.
- Al volver a la pestaña con otro día, FinanceProvider vuelve a generar los vencimientos.
- Un 401 en cualquier petición devuelve a la Despensa (lo gestiona la feature auth): FinanceProvider se desmonta y su estado se pierde.
- Restaurar una copia genera después los vencimientos que falten, como al abrir la app.

## Si cambias esta pantalla
- Textos y roles: `e2e/app.spec.ts`.
- El contrato o las rutas: `ApiFinanceRepository.ts`, `backend/src/CuentasClaras.Application/Finance/` y `docs/api.md`.
- Cálculos: `shared/finance/`, que comparte el servidor.
