# shared/ — Dominio compartido

> Lee antes: /AGENTS.md. Un cambio aquí afecta a la web y al servidor a la vez: después, el AGENTS.md de la feature y del módulo que lo usan.

Lógica pura en TypeScript, sin React, sin base de datos y sin Node: dinero, fechas, cálculos, validación y la lectura de tickets. La usan la web (`src/`), el OCR, el banco y los corpus, que la importan con `#shared/…`.

## Qué hay

| Carpeta | Qué contiene |
| --- | --- |
| `shared/common/` | `money.ts` (céntimos: leer y formatear), `dates.ts` (fechas `AAAA-MM-DD` y la regla del día 31), `ids.ts` (UUID e instantes), `types.ts` (ISODate) y `validation.ts` (ValidationResult y FieldErrors) |
| `shared/finance/` | `types.ts`, `categories.ts`, `recurring.ts` (vencimientos, cuotas y proyección), `summary.ts`, `annual.ts`, `summaryViews.ts` (lo que enseñan las plantillas mensual y anual; también lo devuelve .NET en GET /api/summary/*), `period.ts`, `filters.ts`, `purchaseDetail.ts` (del borrador del ticket a los artículos de la compra y su formulario; solo la web), `products.ts` (Productos: observaciones, filtros, grupos y sugerencias; solo la web), `prices.ts` (precio por unidad comparable, diferencias y cesta fija; solo la web), `suggestions.ts`, `backup.ts` (copias y validación de lo que llega a la API), `csv.ts`, `validation.ts` (formularios) y `meta.ts` |
| `shared/pantry/` | `types.ts`, `pantry.ts` (cantidades, lista y estimaciones), `pantryRhythm.ts` (cuánto dura cada producto), `pantryReview.ts` (repaso de la semana) y `pantryValidation.ts` |
| `shared/tickets/` | `types.ts`, `ticketParse.ts` (del texto al ticket), `ticketEvidence.ts`, `ticketArithmetic.ts`, `ticketText.ts`, `ticketMatch.ts` (emparejar con productos) y `ticketValidation.ts` |
| `shared/testing/` | `factories.ts`: movimientos y recurrentes de prueba |

## Reglas que no se rompen

- Solo importa de `shared/`: ningún paquete, nada de `node:*`, ni `Buffer` ni `process` (`tests/architecture.test.ts`). `tsconfig.shared.json` lo compila sin tipos de Node ni de Vite.
- Dependencias entre áreas: `tickets → pantry → common` y `finance → common`. Además, `shared/finance/purchaseDetail.ts` hace solo `import type` de `shared/tickets/ticketParse.ts` (el borrador del ticket): finance no ejecuta código de tickets. Ninguna otra.
- Dentro de `shared/`, imports relativos (`../common/money.ts`).
- Importes en céntimos enteros y fechas como texto `AAAA-MM-DD`. Nunca `new Date('2026-03-01')` para una fecha de calendario.
- Funciones puras y deterministas: la fecha de hoy y los ids llegan como parámetro (o con `newId`/`nowISO` de `ids.ts`).
- Los mensajes de validación están en español y llegan tal cual a la persona: cambiarlos rompe tests de la API y e2e.

## Pruebas

Cada archivo tiene su `*.test.ts` al lado. Los de tickets leen `fixtures/tickets/` (de dónde sale cada fixture: `docs/pruebas.md`). Solo estas: `npx vitest run shared`, o un área: `npx vitest run shared/tickets`.

La validación de `shared/pantry/pantryValidation.ts` que usa el servidor (personas, productos y la edición con `expectedVersion`, `validateItemUpdate`), `checkQuantity` y el orden de `sortPeople` y `sortItems` tienen su versión en C# desde PAN-01 (`backend/src/CuentasClaras.Application/Pantry/PantryRequests.cs` y `backend/src/CuentasClaras.Domain/Pantry/PantryRules.cs`), comprobada con el corpus `fixtures/migration/rules-pantry.json` (`tests/generatePantryRules.ts` lo regenera; mismas reglas que el de tickets, abajo).

Las reglas de `shared/tickets/` tienen además su versión en C#, en `backend/src/CuentasClaras.Domain/Tickets/` (TIC-01). Las dos dan lo mismo con el corpus `fixtures/migration/rules-tickets.json`: lo comprueban `tests/migrationTicketRules.test.ts` (TypeScript) y `backend/tests/CuentasClaras.Tests/TicketRulesCorpusTests.cs` (C#, en es-ES y en la invariante). Los casos del dominio de tickets de Express están en el mismo corpus, fijos desde RET-02: solo los comprueba C#.

## Trampas

- Hay dos ValidationResult: el genérico de `shared/common/validation.ts`, con un mensaje (lo que llega a la API), y el de los formularios de finanzas, en `shared/finance/validation.ts`, con errores por campo.
- `shared/tickets/ticketParse.ts` está afinado para Lidl. El total del ticket nunca decide un importe: lo que no se puede asegurar se marca. En concreto:
  - Un importe sin dudas necesita que la lectura del texto y al menos otra (la banda o `rereads`) den esa cifra, y ninguna distinta, ni deformada ni sin coma. Las dos de la banda solas no votan: son el mismo recorte.
  - Si un grupo del desglose de IVA (o el total) no cuadra, se marcan las líneas sin marca cuyo importe, con una sola cifra confundida, lo haría cuadrar. Ninguna cifra cambia.
  - «2,75X» es un precio unitario, no un importe. Una multiplicación que no se lee («79X 2», «2,3% 2») marca la línea en vez de darla por 1 unidad.
  - Un importe sin coma nunca es fiable. Se descarta si es un número del nombre o empieza por uno de dos cifras o más («SERVILLETAS 100U», «MANTEQUILLA 250G»); por uno de una cifra, no («LECHE 1L» y «149»). Aun descartado, no deja votar, y si dice otra cifra que el importe, la línea se marca (`docs/decisiones.md`).
  - Una línea de peso ilegible marca el producto de encima, sin crear otro.
  - Pasada la cabecera de Lidl (`isLidlHeader`, que usa también el lector), una línea en mayúsculas es un producto aunque no tenga importe.
  - «5 KG PATATAS» lleva el peso en el nombre: no es una línea de peso ni 5 unidades.
  - La PROMO sangrada bajo un producto se le propone como descuento (por confirmar). Sin sangrar, es un ajuste.
  - En Lidl, lo que no parece un producto va a `nonProducts`. En otra tienda no se sabe cómo es un producto: una línea sin importe se queda y puede tomar el de la de debajo.
  - Las capturas sueltas se unen con tolerancia, y si no se solapan se avisa.
  - Los casos están en `shared/tickets/ticketSafety.test.ts` y en el corpus (`lidl-plus-*`).
- Cambiar el tipo del borrador (`ParsedTicket` y sus líneas) afecta también a `shared/finance/purchaseDetail.ts` y a sus pruebas: de él salen los artículos de Compras.
- La huella de un ticket guardado no está aquí, sino en `backend/src/CuentasClaras.Domain/Tickets/TicketIdentity.cs`, y no debe cambiar.

## Si cambias algo aquí

Los tests de su área, quien lo usa en la web (`src/features/`), su versión en C# (`backend/src/CuentasClaras.Domain/`), y `docs/glosario.md` si cambia un término. `purchaseDetail.ts`, `products.ts` y `prices.ts` no tienen versión en C# (`docs/decisiones.md`, «De Productos y precios»); la validación del detalle en `backup.ts` sí, con el corpus de finanzas.

Cambiar una regla de `shared/tickets/` (o de `shared/common/` que usen los tickets: fechas y `formatEuros`) obliga a tres cosas a la vez: regenerar el corpus con `npx tsx tests/generateTicketRules.ts --escribir`, revisar su diff caso a caso y portar el cambio a C#. Si no, falla `tests/migrationTicketRules.test.ts` o la prueba de C#. Cómo se hace: `docs/pruebas.md`, «Caracterización para la migración».
