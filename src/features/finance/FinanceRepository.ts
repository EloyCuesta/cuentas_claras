import type { ISODate } from '#shared/common/types.ts'
import type { MetaKey } from '#shared/finance/meta.ts'
import type { Category, FinanceData, Movement, PurchaseDetail, Purchase, RecurringRule, SaveRecurringOptions } from '#shared/finance/types.ts'
import type { Space } from '../../api/space.ts'

/** La lectura y la decisión se vuelven a enviar sin cambios al reintentar. */
export interface PurchaseInput extends Purchase {
  paidDate: ISODate
  amountCents: number
  categoryId: string
  movementId?: string
  separate?: boolean
}

export interface PurchaseResult {
  movementId: string
  movement: Movement
  result: 'created' | 'linked' | 'existing'
}

/** Cambiar el detalle de una compra ya confirmada (PUT /api/compras/:id), con la revisión que se leyó. */
export interface PurchaseUpdate {
  importId: string
  revision: number
  detail: PurchaseDetail
}

/**
 * Agrupar o separar productos (POST /api/compras/alias): pone `alias` (null lo quita) en esas líneas de varias compras a la
 * vez, con la revisión que se leyó de cada una. `position` es el índice (desde 0) de la línea en `detail.lines`.
 */
export interface ProductRename {
  alias: string | null
  lines: { movementId: string; revision: number; position: number }[]
}

/**
 * Pasar un gasto o ingreso suelto al otro espacio (POST /api/movements/:id/space), con la categoría del destino y, si
 * tiene compra, la revisión que se leyó.
 */
export interface MoveInput {
  espacio: Space
  categoriaId: string
  revision?: number
}

/** Solo para el servidor con sesión. La migración de IndexedDB no registra compras ni tiene espacios. */
export interface PurchaseRepository {
  updatePurchase(id: string, input: PurchaseUpdate): Promise<Movement>
  /** Devuelve las compras cambiadas, cada una con su revisión nueva. */
  renameProduct(input: ProductRename): Promise<Movement[]>
  confirmPurchase(input: PurchaseInput): Promise<PurchaseResult>
  /** Pasa el movimiento del espacio abierto al otro. */
  moveMovement(id: string, input: MoveInput): Promise<void>
}

/**
 * Contrato del almacenamiento de las finanzas en la web. La interfaz de React
 * solo conoce esta interfaz: no sabe que hay un servidor ni una base de datos.
 *
 * La implementación es ApiFinanceRepository (la API REST del servidor), que
 * AdminApp.tsx pasa a <FinanceProvider>. La de IndexedDB (browserMigration/) solo
 * se usa para leer los datos de las versiones antiguas. Cada método es una
 * operación completa y atómica: o se guarda entera o no se guarda nada.
 */
export interface FinanceRepository {
  /** Todos los datos (categorías, movimientos y recurrentes). */
  loadAll(): Promise<FinanceData>

  /** Crea o actualiza un movimiento (mismo id = mismo movimiento). */
  saveMovement(movement: Movement): Promise<void>

  /** Elimina un movimiento. Si era un vencimiento de un recurrente, no se vuelve a generar. */
  deleteMovement(id: string): Promise<void>

  saveCategory(category: Category): Promise<void>

  /**
   * Elimina una categoría y sus subcategorías. Sus movimientos y recurrentes
   * pasan a `replacementId` (obligatorio si la categoría está en uso).
   */
  deleteCategory(id: string, replacementId: string | null): Promise<void>

  /**
   * Guarda un recurrente y rehace sus vencimientos pendientes hasta `horizon`.
   * Los vencimientos ya pagados no se modifican. Devuelve cuántos ha creado.
   */
  saveRecurring(rule: RecurringRule, options: SaveRecurringOptions): Promise<number>

  /** Elimina un recurrente y sus vencimientos pendientes. Los pagados se conservan. */
  deleteRecurring(id: string): Promise<void>

  /** Crea los vencimientos que falten hasta `horizon`. Nunca duplica. Devuelve cuántos ha creado. */
  generateOccurrences(horizon: ISODate): Promise<number>

  /** Sustituye todos los datos por los de una copia de seguridad. */
  replaceAll(data: FinanceData): Promise<void>

  getMeta(key: MetaKey): Promise<string | null>
  setMeta(key: MetaKey, value: string): Promise<void>
}
