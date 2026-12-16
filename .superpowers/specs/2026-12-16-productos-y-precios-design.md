# Productos y precios — diseño técnico

**Objetivo original (persona, 16 dic 2026).** La segunda fase de Compras está aprobada en `docs/compras.md`, sección «Productos y precios» (PRO-01 a PRO-04). Al confirmar un ticket con sesión se guardan los artículos y las cantidades junto al gasto, y se compara el mismo producto por supermercado, mes y año. Se trabaja con Opus 5.5 en esfuerzo medio.

**Punto de partida (`5591ada`, main).** cb50a2e solo añadió TypeScript. Están los tipos `PurchaseLine`, `PurchaseDetail` y `Purchase.revision`, la validación de copias en `shared/finance/backup.ts` y el cliente `updatePurchase`, que hace `PUT /api/compras/:id`. Ni .NET ni MySQL conocen el detalle, así que C# lo descarta sin avisar y la ruta no existe.

## Decisiones

### Datos (PRO-01)
- La migración **007-productos.sql** añade `purchases.revision INT NOT NULL DEFAULT 0` y dos tablas, ambas con `ON DELETE CASCADE` desde `purchases(movement_id)`. Borrar el gasto retira sus observaciones.
  - `purchase_lines (movement_id, position, raw_name, alias, quantity DECIMAL(13,6), unit, content DECIMAL(13,6) NULL, unit_price_cents, amount_cents, discount_cents, needs_review)`, con PK `(movement_id, position)`.
  - `purchase_adjustments (movement_id, position, label, amount_cents NULL, needs_review)`.
  - Los CHECK son los de `readDetail`: cantidad > 0, unidad en `ud|kg|g|l|ml` y descuento ≥ 0.
- **Significado de unidad y contenido.**
  - Si hay `content`, `unit` es la unidad del envase: 2 × 1,5 l se guarda como quantity 2, content 1.5 y unit `l`.
  - Sin `content`, `unit` mide la propia cantidad: 0,75 kg a granel es quantity 0.75 y unit `kg`; 3 unidades es quantity 3 y unit `ud`.
  - La cantidad comparable es quantity × content (o quantity), pasada de g a kg y de ml a l.
- `amountCents` es el importe de la línea antes de descuentos, igual que en el ticket. `discountCents` es positivo y el neto es amountCents − discountCents.
- `revision` empieza en 0 al crear o vincular y sube en cada cambio del detalle. Un PUT con una revisión antigua da 409.

### Contrato (PRO-01)
- `POST /api/compras` acepta `detail` opcional y lo guarda en la misma transacción que el gasto o el vínculo.
  - Si no hay detalle, la compra se guarda sin líneas («solo la cabecera»).
  - Un reintento `existing` no reescribe el detalle.
- **`PUT /api/compras/:movementId`**, caso de uso UpdatePurchase:
  - Cuerpo `{ importId, revision, detail }`. Devuelve el `MovementView` con la nueva revisión.
  - Errores: 404 si no hay compra; 409 si el importId no coincide o la revisión es antigua.
  - Nunca toca el movimiento: ni el importe, ni la fecha, ni la categoría.
- **`POST /api/compras/alias`**, caso de uso RenameProduct:
  - Cuerpo `{ alias: string|null, lines: [{ movementId, revision, position }] }`, con 1–500 referencias. Devuelve `{ movements: MovementView[] }`.
  - Cambia el alias de esas líneas en todas las compras a la vez y sube cada revisión.
  - Errores: 409 si alguna revisión es antigua; 400 si falta una línea.
  - Agrupar es poner el mismo alias. Separar es quitarlo o poner otro.
- Todo va bajo el bloqueo `finance`. Las compras afectadas se bloquean con `FOR UPDATE` en orden de `movement_id`.
- **Edición del movimiento** (`PUT /api/movements/:id`): compara la identidad de la compra (importId, huella y tienda) y conserva el detalle del servidor. Cambiar el total no borra las líneas; la web señala la diferencia.
- **Copias.**
  - Restaurar (`PUT /api/data`) valida y escribe `detail` y `revision`.
  - Una copia antigua sin detalle sigue valiendo.
  - C# porta `readDetail`, `measurement` y `review` con los mismos mensajes. El corpus `rules-finance.json` gana casos con detalle, para que TS y C# no vuelvan a divergir.
- **Vistas.** `PurchaseView` expone `detail` y `revision`, así que GET /api/data los devuelve. Sin detalle, `detail` se omite.

### Interfaz
- **PRO-02 · Revisar el ticket.**
  - Del borrador a `PurchaseDetail` se pasa con una función pura nueva, `shared/finance/purchaseDetail.ts`:
    - con peso: unit `kg` y quantity igual a weightKg;
    - sin peso: unit `ud`, y el contenido se lee del nombre («1,5L», «500G», «330ML», «1KG»);
    - `needsReview` si la línea tiene alguna marca o no tiene importe.
  - En «Confirmar compra», el detalle se muestra desplegado: tienda, fecha, artículos, cantidades, precios, descuentos y total pagado.
    - Cada artículo se puede corregir: nombre del producto (alias), cantidad, unidad, contenido e importe. También se puede marcar «Revisar más tarde».
    - La casilla «Guardar los artículos» viene marcada. Al desmarcarla se guarda solo la cabecera.
    - El texto «Solo se registra el total…» se cambia a «Las imágenes no se guardan.».
  - La revisión posterior se hace en el diálogo «Detalle de la compra», que se abre desde la compra en Compras. Llama a `updatePurchase`, que no altera el gasto.
  - Si la suma neta de las líneas no coincide con el total del gasto, el diálogo muestra «Los artículos suman X; el gasto es Y».
- **PRO-03 · Compras y Productos.**
  - Compras gana el selector «Compras | Productos» y una cifra de artículos en cada ticket del historial.
  - La ruta nueva `#productos` (`productos` en `ROUTES`) se resalta como Compras en el menú y no añade pestaña en el móvil.
  - El enlace «Despensa compartida» se conserva al pie, y `#despensa` sigue igual.
  - Productos muestra una fila por producto agrupado y su historial: fecha, supermercado, formato, cantidad y precio.
    - Los filtros se combinan: producto (búsqueda), supermercado, mes y año de pago.
    - El «subtotal filtrado» se muestra aparte del total de los tickets y del presupuesto.
  - La agrupación es exacta sobre la clave del producto (`normalizeText(alias ?? rawName)`, además separando palabras y números y quitando la puntuación; ver `shared/finance/products.ts`). Nunca es aproximada, así que Coca-Cola Original y Zero no se unen nunca.
    - Los nombres que se parecen salen en «Para revisar» como sugerencia, y la persona decide con «Es el mismo producto», que llama a `POST /api/compras/alias`.
    - «Separar» quita el alias de las líneas elegidas.
- **PRO-04 · Comparar.** El módulo puro `shared/finance/prices.ts` calcula:
  - El precio por unidad comparable para cada producto, tienda y periodo: suma de netos fiables dividida entre la cantidad comparable.
    - Cada descuento de línea se aplica una vez.
    - Se excluyen las líneas por revisar, las devoluciones (importe < 0) y las unidades incompatibles.
    - Los ajustes generales van aparte.
  - La diferencia en euros y en porcentaje sobre la referencia. Sin referencia válida, o con base cero, no hay porcentaje.
  - La cesta fija: las cantidades del periodo de referencia con los mismos productos en los dos cálculos. Dice qué parte se pudo comparar y no valora a cero lo que falta.
  - Productos lo muestra por tienda y periodo, con la tienda y la fecha visibles en cada precio.
- Todo el cálculo de Productos y precios se hace en la web a partir de GET /api/data, sin rutas de consulta nuevas. El servidor no necesita esas reglas, así que no hay versión en C# de `prices.ts` ni de `products.ts`.

### Acceso y arquitectura
- Las dos rutas nuevas usan `RouteAccess.Session`.
- PRO-04 generaliza `ArchitectureTests`: toda ruta registrada exige sesión, salvo salud, acceso (`/api/auth*`) y `/api/despensa*`.
- Las rutas nuevas se añaden a `DotnetOnly` en `HttpContractTests`.

## Fuera de alcance
- Las previsiones de compra y otros sectores.
- Importar tickets o alias de la Despensa compartida.
- Leer el OCR de otra forma. No cambia el lector, así que no hace falta repetir el banco.
