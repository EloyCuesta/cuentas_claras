# Glosario

Lo que ve la persona en la interfaz, cómo se llama en el código y qué es.

| En la interfaz | En el código | Qué es |
| --- | --- | --- |
| Movimiento | `Movement` | Un ingreso o un gasto, realizado o pendiente. |
| Ingreso / Gasto | `MovementType`: `ingreso` / `gasto` | El tipo de un movimiento, una categoría o un recurrente. El importe siempre es positivo. |
| Pagado, cobrado / Pendiente | `MovementStatus`: `realizado` / `pendiente` | Si ya se pagó (o cobró), con `paidDate`, o si está previsto, con `dueDate`. |
| Categoría, subcategoría | `Category` (`parentId`) | Un nivel de subcategorías (Vivienda › Luz). El presupuesto mensual está en la principal (`budgetCents`). |
| Recurrente | `RecurringRule` | Un pago o cobro que se repite (mensual, trimestral, semestral o anual); con `installments`, una financiación. |
| Vencimiento | occurrence (`recurringId` + `occurrenceDate`) | El movimiento que crea un recurrente para una fecha. No puede existir dos veces. |
| Proyectado | `isProjected`, `projectOccurrences` | Un vencimiento futuro que solo se calcula para la previsión; no se guarda. |
| Fecha excluida | `excludedDates` | Un vencimiento borrado, que no debe volver a crearse. |
| Resumen (Mes / Año) | `Period` (`mensual` / `anual`) | Las plantillas mensual y anual, con los mismos cálculos. |
| Copia de seguridad | backup (`serializeBackup`, `parseBackup`) | El JSON con todas las finanzas, con las compras y sus artículos. |
| Cuenta de usuario | `AccountUser` (tabla users) | El correo y la contraseña de una persona, titular o miembro de un hogar. Sustituye al antiguo código de acceso (CUENTAS_CODIGO), que ya no se usa. |
| Sesión | `SessionInfo` (tabla sessions), cookie `cc_sesion` | Quién ha entrado y en qué hogar, durante 12 horas. |
| Titular, miembro | `role`: `titular` / `miembro` (`IsTitular`, `esTitular`) | El titular invita y quita miembros y no puede salir del hogar todavía; un miembro ve y cambia lo mismo, y puede salir. |
| Invitación | `AccountToken` con propósito `invitacion` (tabla account_tokens) | Un enlace de un solo uso, de 7 días, para crear una cuenta en un hogar (o en uno nuevo). Su id público son los 12 primeros caracteres del hash de su token. |
| Recuperación | `AccountToken` con propósito `recuperacion` | Un enlace de un solo uso, de 1 hora, para cambiar la contraseña; pedir otro invalida el anterior. |
| Buzón | `IEmailSender`, FileEmailSender (CUENTAS_BUZON_DIR) | La carpeta donde se escriben los correos de la app, uno por archivo: no se envía nada por Internet. |
| Invitado / Con sesión | `Role`: `invitado` / `miembro` (`SessionUser`) | Sin sesión, solo la pantalla de entrada (y las de los enlaces del correo); con sesión, las cuentas de su hogar. |
| Compras | `PurchasesPage` | Vista privada de lo pagado en una categoría principal y sus subcategorías durante el mes elegido. |
| Vincular sin sumar | `Movement.purchase` | Asociar el ticket a un gasto manual compatible que ya cuenta en el presupuesto. |
| Artículos de la compra, «Detalle de la compra» | `PurchaseDetail` (`lines`, `adjustments`), `PurchaseLine` | Lo comprado en un ticket privado, guardado con el gasto sin cambiarlo. Un detalle vacío es lo mismo que no tenerlo. |
| Revisión de una compra, «Volver a abrir» | `Purchase.revision` | Sube con cada cambio de los artículos, aunque no cambien. Revisar o agrupar exige la revisión con que se abrió: si ya es otra, 409. La que falta es 0. |
| Productos, producto agrupado | `productKey`, `ProductObservation`, `groupProducts` (`shared/finance/products.ts`) | Los artículos de las compras privadas juntos por una clave exacta: el alias o el nombre del ticket, sin tildes, mayúsculas, puntuación ni espacios de más, y con palabras y números separados. |
| Alias privado, «Es el mismo producto» / «Separar» | `PurchaseLine.alias`, `renameProduct` | El nombre que pone la persona a un artículo para agruparlo con otro; quitarlo lo separa. |
| Precio por unidad comparable | `pricePoints`, `comparableQuantity` (`shared/finance/prices.ts`) | Los netos fiables de un producto, tienda y periodo divididos por la cantidad en kg, l o ud. Sin líneas por revisar, sin importe ni devoluciones. |
| Cesta fija | `basketComparison` | Las cantidades del periodo de referencia valoradas en otro, con los mismos productos. Lo que no tiene precio se nombra y no cuenta como cero. |
| Despensa (retirada) | pantry | La vía compartida para seguir lo que se compra en casa, retirada el 16 de diciembre de 2026 (`docs/decisiones.md`). Sus tablas `pantry_*` siguen en la base, sin uso. |
| Escanear, leer un ticket | `ReadTicket`, `TicketDraft`, `parseTicket` | De las imágenes o el texto al ticket propuesto, sin guardar nada. |
| Cuadra / No cuadra / Incompleto / Pendiente de confirmar | `TicketCheck.status` | La comprobación del ticket con su total. |
| Banda de importes | `amountBand` (`ocr/amountColumn.ts`) | La franja de cada línea con la cantidad × el precio, el importe y la letra del IVA, calculada con todas las líneas de la imagen. El lector la relee en todas las líneas de producto. |
| Lecturas de un importe, votación | `OcrLine.reread`, `OcrLine.rereads`; `voted` en `shared/tickets/ticketParse.ts` | Las lecturas de una línea: el texto, la banda y la banda a otra escala. Un importe sale sin dudas solo si la del texto y al menos otra coinciden y ninguna dice otra cosa (las dos de la banda son el mismo recorte y solas no votan). |
| Texto que no parece un producto | `ParsedTicket.nonProducts` | Líneas sin importe y sin forma de producto (texto de la app, restos): el lector las deja aparte y no cuentan. |
| Huella del origen | `sourceFingerprint` (`purchases.source_fingerprint`) | El SHA-256 del texto pegado o de las imágenes leídas: impide registrar dos veces la misma compra. No puede cambiar. |
| — (no se ve) | `UnitOfWork`, `MysqlUnitOfWork` | Una transacción de MySQL con una sola conexión: se guarda todo o nada, y las anidadas se unen a la de fuera. |
| — (no se ve) | bloqueo (`LockName`: `finance`; `households`) | Lo que pone en serie dos escrituras a la vez del mismo hogar: la fila del hogar, y después las filas que cambian (`FOR UPDATE`). |
| Hogar | `household`, `HouseholdScope` (`households`, `household_id`) | Las cuentas compartidas de una casa: sus categorías, movimientos, recurrentes, compras y metadatos. Cada operación trabaja en uno solo, `hogar-inicial` («Mi hogar») para los datos de antes. |
| Espacio: Personal y Hogar | `X-Cuentas-Espacio` (`personal`, `hogar`), `OpenSpace`, `HouseholdScope.Space` (`households.kind`, `users.personal_household_id`); en la web, `Space` y SpaceSwitch (`src/api/space.ts`) | En qué hogar trabaja cada petición: Hogar es el compartido de la casa; Personal, el hogar privado de la cuenta, que solo ve ella (en la interfaz, «tus cuentas personales»). Se elige con el selector y, para un solo movimiento, con el campo «Espacio» del formulario (`saveMovementIn`); «pasar» un movimiento a otro espacio es `moveMovement` (POST /api/movements/:id/space). |
| — (no se ve) | base de pruebas (`cuentas_test_*`, `cuentas_claras_e2e`) | Las bases MySQL de Vitest y de las pruebas en navegador, que nunca son `cuentas_claras`. |
