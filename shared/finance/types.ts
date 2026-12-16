import type { ISODate } from '../common/types.ts'

/**
 * Tipos de las finanzas: categorías, movimientos y recurrentes. Lo que se
 * exporta en la copia JSON es FinanceData.
 */

export type MovementType = 'ingreso' | 'gasto'

/** "realizado" significa cobrado (ingreso) o pagado (gasto). */
export type MovementStatus = 'pendiente' | 'realizado'

export type Frequency = 'mensual' | 'trimestral' | 'semestral' | 'anual'

export interface Category {
  id: string
  name: string
  type: MovementType
  /** null = categoría principal; si no, id de su categoría principal (un solo nivel). */
  parentId: string | null
  /** Orden de aparición dentro de su grupo. */
  order: number
  /** Presupuesto mensual en céntimos (solo categorías principales de gasto). */
  budgetCents: number | null
}

/**
 * Un artículo del ticket privado. Con `content`, `unit` es la unidad del envase (2 × 1,5 l); sin él, mide la propia
 * cantidad (0,75 kg). `amountCents` va antes de descuentos y `discountCents` es positivo.
 */
export interface PurchaseLine {
  rawName: string
  alias: string | null
  quantity: number
  unit: 'ud' | 'kg' | 'g' | 'l' | 'ml'
  content: number | null
  unitPriceCents: number | null
  amountCents: number | null
  discountCents: number
  needsReview: boolean
}

/** El detalle de la compra, en el orden del ticket. Sin líneas ni ajustes es lo mismo que no tenerlo. */
export interface PurchaseDetail {
  lines: PurchaseLine[]
  adjustments: { label: string; amountCents: number | null; needsReview: boolean }[]
}

/**
 * Identidad del ticket privado. La fecha, la categoría y el importe los da el movimiento. `revision` sube con cada
 * cambio del detalle; si falta, es 0.
 */
export interface Purchase {
  detail?: PurchaseDetail
  revision?: number
  importId: string
  sourceFingerprint: string
  storeName: string
}

export interface Movement {
  purchase?: Purchase
  id: string
  concept: string
  amountCents: number
  type: MovementType
  categoryId: string
  status: MovementStatus
  /** Fecha de cobro o pago. Obligatoria si status = 'realizado'. */
  paidDate: ISODate | null
  /** Fecha prevista o de vencimiento. Obligatoria si status = 'pendiente'. */
  dueDate: ISODate | null
  notes: string
  /** Si lo ha generado un pago recurrente, su id. */
  recurringId: string | null
  /**
   * Fecha programada del vencimiento dentro del recurrente. Junto con
   * recurringId identifica el vencimiento y evita duplicados (índice único).
   * No cambia aunque el usuario edite la fecha prevista.
   */
  occurrenceDate: ISODate | null
  /** Número de cuota (1, 2, 3…) si el recurrente tiene número de cuotas. */
  installmentNumber: number | null
  createdAt: string
  updatedAt: string
}

export interface RecurringRule {
  id: string
  concept: string
  amountCents: number
  type: MovementType
  categoryId: string
  frequency: Frequency
  /** Fecha del primer vencimiento. Su día del mes se repite en los siguientes. */
  startDate: ISODate
  endDate: ISODate | null
  /** Número total de cuotas (préstamos, letras). null = sin límite. */
  installments: number | null
  notes: string
  /** Vencimientos que el usuario ha eliminado y no deben volver a generarse. */
  excludedDates: ISODate[]
  createdAt: string
  updatedAt: string
}

/** Todos los datos de la aplicación. Es lo que se exporta en la copia JSON. */
export interface FinanceData {
  categories: Category[]
  movements: Movement[]
  recurring: RecurringRule[]
}

/** Opciones al guardar un recurrente (el cuerpo de PUT /api/recurring/:id, sin la regla). */
export interface SaveRecurringOptions {
  /** Último día para el que se crean vencimientos. */
  horizon: ISODate
  /**
   * Si se indica, los vencimientos anteriores a esa fecha se guardan como ya
   * pagados (en su fecha). Sirve para dar de alta un préstamo ya empezado.
   */
  markPaidBefore?: ISODate | null
}
