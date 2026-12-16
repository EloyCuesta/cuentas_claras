# Convenciones

Cómo se escribe el código de Cuentas claras. Antes de cambiar un archivo, imita el que tienes delante: no hay Prettier, y no se reformatean archivos enteros.

## Idioma

| En inglés | En español |
| --- | --- |
| Identificadores (`SaveMovement`, `amountCents`), archivos y carpetas de código (`backend/src/CuentasClaras.Application/Finance/`, `FinanceProvider.tsx`) | Textos de la interfaz, mensajes de error, comentarios, documentación, nombres de tests y commits |

Las migraciones y los documentos también se nombran en español: `database/mysql/migrations/005-esquema-inicial.sql`, `docs/base-de-datos.md`. Algunos nombres de la API son españoles porque ya lo eran (`/api/compras/leer`, `{ codigo }`, `{ hoy }`): no se traducen.

## TypeScript

- `strict`, `noUnusedLocals` y `noUnusedParameters` en todos los tsconfig.
- `erasableSyntaxOnly`: nada de `enum`, `namespace` ni propiedades en el constructor. Se declara el campo y se asigna:

  ```ts
  export class PurchaseScan {
    private readonly reader: TicketReader
    private readonly today: ISODate

    constructor(reader: TicketReader, today: ISODate) {
      this.reader = reader
      this.today = today
    }
  ```

- `verbatimModuleSyntax`: los tipos se importan con `import type` (o `type` dentro de las llaves: `import { parseAmount, type ISODate }`).
- Los imports llevan la extensión: `'./ports.ts'`, `'./TicketScanDialog.tsx'`.
- Desde `src/`, `ocr/`, `tools/` y los tests, el dominio compartido se importa con `#shared/…` (campo `imports` de `package.json`): `import { formatEuros } from '#shared/common/money.ts'`. Dentro de `shared/`, los imports son relativos.

## Estilo

- 2 espacios, comillas simples, sin punto y coma y comas finales en las listas de varias líneas.
- Líneas de hasta unos 120 caracteres.
- `npm run lint` (oxlint) tiene que quedar sin avisos.
- Funciones pequeñas con nombre. Comentarios para el porqué, no para el qué:

  ```ts
  // Al worker solo va lo que necesita (la imagen original no se puede copiar).
  const inputs: PlanSource[] = sources.map(({ gray, tone, dark, autoCrop }) => ({ gray, tone, dark, autoCrop }))
  ```

## Nombres

| Qué | Cómo | Ejemplo |
| --- | --- | --- |
| Componente de React | `PascalCase.tsx`, un componente principal por archivo | `PurchaseDialog.tsx` |
| Módulo de funciones | `camelCase.ts` | `ticketPlan.ts`, `purchaseDetail.ts` |
| Caso de uso (.NET) | Una clase `public sealed class`, verbo + nombre, con `Handle` y `Execute` (`.claude/rules/casos-de-uso.md`) | `SaveMovement`, `ReadTicket`, `GenerateOccurrences` |
| Lecturas de un módulo (.NET) | Una clase `<Módulo>Queries` en Application | `FinanceQueries` |
| Puerto | Por lo que hace | `ITicketReader`, `IClock`, `IFinanceStore` |
| Adaptador | Tecnología + nombre del puerto | `MySqlFinanceStore`, `NodeTicketReader`, `Sha256Hasher` |
| Rutas (.NET) | `backend/src/CuentasClaras.Api/<Módulo>/`, una clase `<Módulo>Routes` con `Map` | `FinanceRoutes`, `TicketRoutes` |
| Contexto de React | `xContext.ts` (contexto y hook) + `XProvider.tsx`, como pide `react/only-export-components` | `authContext.ts` + `AuthProvider.tsx` |
| Test | `<archivo>.test.ts`, junto al código que prueba; los de .NET, en `backend/tests/CuentasClaras.Tests/` | `shared/finance/annual.test.ts` |

## El comentario de cabecera

Cada archivo empieza (o empieza su export principal) con un comentario `/** … */` en español: qué hace, por qué, y qué reglas sigue o qué no debe hacerse. Ejemplo de `src/features/finance/ApiFinanceRepository.ts`:

```ts
/**
 * FinanceRepository que guarda en la base de datos MySQL del servidor a través
 * de la API REST. Es el mismo contrato que usaba la app con IndexedDB: la
 * interfaz no cambia. Cada método es una petición, y el servidor la ejecuta
 * entera en una transacción.
 */
```

Los componentes complejos, como TicketScanDialog, cuentan además por qué estados pasan.

## Dinero y fechas

- Importes siempre en **céntimos enteros**: 12,34 € es `1234`. Nunca se suman decimales. Los formularios leen el texto con `parseAmount` y muestran con `formatEuros` (`shared/common/money.ts`).
- Fechas de calendario como texto `AAAA-MM-DD` (`ISODate`), sin hora ni zona horaria. Se comparan como cadenas y se calculan con `shared/common/dates.ts`, nunca con `new Date('2026-03-01')`.
- La fecha de hoy la pone el **navegador** (`hoy`, `date`, `horizon`). El servidor solo usa la suya (`Clock.today()`) donde ya lo hacía, si no le llega.
- Las marcas de tiempo (`createdAt`, `updatedAt`) son instantes ISO que pone el servidor (`Clock.nowISO()`).

## Mensajes de error

Para la persona que usa la app, en español: qué ha pasado y qué hacer. Viajan tal cual del servidor a la pantalla.

- «El ticket de este gasto no coincide. Vuelve a cargar los movimientos.»
- «La categoría tiene movimientos: elige a qué categoría pasarlos.»
- «Esta compra ha cambiado en otro dispositivo. Vuelve a abrirla.»

En la API se lanza `AppError(código, mensaje)` (`backend/src/CuentasClaras.Application/Common/AppError.cs`); el código decide el estado HTTP (`docs/api.md`). Los mensajes no se cambian sin cambiar los tests que los comprueban.

## CSS

- Clases `bloque__elemento--modificador`: `ticket-row__amount`, `btn--primary`, `chip--late`.
- Colores, tipografía y radios solo con las variables de `:root` (`var(--accent)`, `var(--step-1)`). El modo oscuro las redefine en `@media (prefers-color-scheme: dark)`.
- Todo está en `src/styles.css`, por secciones numeradas (de los tokens a las utilidades); el orden importa por la cascada. Ver `docs/frontend.md`.

## Commits

En español y pequeños: un paso que se entiende solo, con `npm run check` en verde. El asunto dice qué cambia («Deja el escáner solo para Compras», «Mueve las fixtures de tickets a fixtures/tickets») y el cuerpo explica por qué y qué no cambia.
