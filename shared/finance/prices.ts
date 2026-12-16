/**
 * Comparar precios (PRO-04): el precio por unidad comparable de un producto por tienda y periodo, su diferencia con una
 * referencia y la cesta fija. Se calcula en la web a partir de las observaciones de `products.ts`; el servidor no lo
 * necesita, así que no tiene versión en C#.
 *
 * - Solo cuentan las líneas fiables: con importe, sin «por revisar» y que no son devoluciones (neto < 0). El neto ya
 *   lleva su descuento de línea una vez; los ajustes generales del ticket van aparte (`generalAdjustments`).
 * - La cantidad comparable va en kg, l o ud (g → kg, ml → l). Unidades distintas nunca se mezclan: son puntos aparte
 *   y entre ellas no hay diferencia ni porcentaje.
 * - `unitPriceCents` es un valor real sin redondear: solo se redondea al mostrarlo. Sin referencia válida o con base 0
 *   no hay porcentaje.
 * - La cesta fija usa las cantidades del periodo de referencia y los mismos productos en los dos totales: lo que no
 *   tiene precio en el periodo comparado, o lo comprado en otra unidad, se dice aparte y no se valora a cero.
 */
import type { ISODate } from '../common/types.ts'
import type { ProductObservation } from './products.ts'
import type { Movement } from './types.ts'

export type PriceUnit = 'kg' | 'l' | 'ud'
export type PriceGrouping = 'month' | 'year'

export interface PricePoint {
  store: string
  /** «AAAA-MM» por mes o «AAAA» por año, de la fecha de pago. */
  period: string
  unit: PriceUnit
  /** La cantidad comparable comprada, en `unit`. */
  quantity: number
  netCents: number
  /** Céntimos por kg, l o ud, sin redondear. */
  unitPriceCents: number
  /** Las fechas de pago, ordenadas y sin repetir. */
  dates: ISODate[]
}

export interface BasketComparison {
  referenceCents: number
  currentCents: number
  /** Las claves de los productos con precio en los dos periodos, en orden. */
  compared: string[]
  /** Las de los que estaban en la referencia y no tienen precio comparable en el comparado. */
  missing: string[]
  /**
   * Lo que el producto compró en la referencia en otra unidad que la comparada (melón por kg y por ud): no entra en
   * ningún total. En orden de clave y unidad.
   */
  excluded: { key: string; unit: PriceUnit; netCents: number }[]
}

export interface GeneralAdjustment {
  movementId: string
  storeName: string
  paidDate: ISODate
  label: string
  amountCents: number | null
  needsReview: boolean
}

const UNIT_ORDER: readonly PriceUnit[] = ['kg', 'l', 'ud']

/** La cantidad en kg, l o ud: cantidad × contenido (si lo hay), con g → kg y ml → l. */
export function comparableQuantity(o: ProductObservation): { amount: number; unit: PriceUnit } | null {
  const total = o.quantity * (o.content ?? 1)
  if (!Number.isFinite(total) || total <= 0) return null
  if (o.unit === 'g') return { amount: total / 1000, unit: 'kg' }
  if (o.unit === 'ml') return { amount: total / 1000, unit: 'l' }
  return { amount: total, unit: o.unit }
}

interface Reliable { o: ProductObservation; amount: number; unit: PriceUnit; netCents: number }

function reliable(list: readonly ProductObservation[]): Reliable[] {
  return list.flatMap(o => {
    if (o.needsReview || o.netCents === null || o.netCents < 0) return []
    const q = comparableQuantity(o)
    return q ? [{ o, amount: q.amount, unit: q.unit, netCents: o.netCents }] : []
  })
}

/** El periodo de una fecha de pago: «AAAA-MM» o «AAAA». */
export function periodOf(date: ISODate, by: PriceGrouping): string {
  return by === 'month' ? date.slice(0, 7) : date.slice(0, 4)
}

/**
 * Un punto por tienda, periodo y unidad de un mismo producto: la suma de netos fiables entre la cantidad comparable.
 * Del periodo más antiguo al más reciente; dentro de él, por la primera fecha, la tienda y la unidad.
 */
export function pricePoints(list: readonly ProductObservation[], by: PriceGrouping): PricePoint[] {
  const points = new Map<string, PricePoint>()
  for (const { o, amount, unit, netCents } of reliable(list)) {
    const period = periodOf(o.paidDate, by)
    const id = `${o.storeName}\u0000${period}\u0000${unit}`
    const point = points.get(id)
    if (point) {
      point.quantity += amount
      point.netCents += netCents
      if (!point.dates.includes(o.paidDate)) point.dates.push(o.paidDate)
    } else {
      points.set(id, { store: o.storeName, period, unit, quantity: amount, netCents, unitPriceCents: 0, dates: [o.paidDate] })
    }
  }
  return [...points.values()].map(p => ({ ...p, unitPriceCents: p.netCents / p.quantity, dates: p.dates.toSorted() }))
    .sort((a, b) => a.period.localeCompare(b.period) || a.dates[0].localeCompare(b.dates[0]) ||
      a.store.localeCompare(b.store, 'es') || UNIT_ORDER.indexOf(a.unit) - UNIT_ORDER.indexOf(b.unit))
}

/** El cambio en % sobre la base; sin base (0) no hay porcentaje. */
export function percentChange(base: number, value: number): number | null {
  return base === 0 ? null : (value - base) / base * 100
}

/**
 * La diferencia por unidad respecto a la referencia, en céntimos reales y en %. Sin referencia, o en otra unidad, no
 * es válida: `{ cents: 0, percent: null }`. Con base 0 hay diferencia pero no porcentaje.
 */
export function priceChange(reference: PricePoint | null, current: PricePoint): { cents: number; percent: number | null } {
  if (!reference || reference.unit !== current.unit) return { cents: 0, percent: null }
  return {
    cents: current.unitPriceCents - reference.unitPriceCents,
    percent: percentChange(reference.unitPriceCents, current.unitPriceCents),
  }
}

/**
 * La cesta fija entre dos periodos (los dos «AAAA-MM» o «AAAA», según `by`) con todas las tiendas de la lista. Cada
 * producto de la referencia entra con su cantidad y su unidad (si compró en varias, la de más gasto); en el comparado
 * se valora esa cantidad a su precio por unidad de entonces. Lo que no tiene precio en esa unidad va a `missing`, y
 * lo comprado en la referencia en las otras unidades, a `excluded`.
 */
export function basketComparison(list: readonly ProductObservation[], reference: string, current: string,
  by: PriceGrouping): BasketComparison {
  const totals = (period: string) => {
    const byKey = new Map<string, Map<PriceUnit, { amount: number; netCents: number }>>()
    for (const { o, amount, unit, netCents } of reliable(list)) {
      if (periodOf(o.paidDate, by) !== period) continue
      const units = byKey.get(o.key) ?? new Map<PriceUnit, { amount: number; netCents: number }>()
      const sum = units.get(unit) ?? { amount: 0, netCents: 0 }
      units.set(unit, { amount: sum.amount + amount, netCents: sum.netCents + netCents })
      byKey.set(o.key, units)
    }
    return byKey
  }
  const before = totals(reference)
  const after = totals(current)
  const result: BasketComparison = { referenceCents: 0, currentCents: 0, compared: [], missing: [], excluded: [] }
  for (const key of [...before.keys()].sort()) {
    const [[unit, basket], ...others] = [...before.get(key)!].sort(([ua, a], [ub, b]) =>
      b.netCents - a.netCents || UNIT_ORDER.indexOf(ua) - UNIT_ORDER.indexOf(ub))
    for (const [other, sum] of others.toSorted(([a], [b]) => UNIT_ORDER.indexOf(a) - UNIT_ORDER.indexOf(b))) {
      result.excluded.push({ key, unit: other, netCents: sum.netCents })
    }
    const now = after.get(key)?.get(unit)
    if (!now) {
      result.missing.push(key)
      continue
    }
    result.compared.push(key)
    result.referenceCents += basket.netCents
    result.currentCents += basket.amount * (now.netCents / now.amount)
  }
  return result
}

/** Los ajustes generales (cupones, redondeos…) de los tickets que tienen alguna observación en la lista. */
export function generalAdjustments(movements: readonly Movement[], list: readonly ProductObservation[]): GeneralAdjustment[] {
  const ids = new Set(list.map(o => o.movementId))
  return movements.flatMap(m => {
    const purchase = m.purchase
    if (!ids.has(m.id) || !purchase?.detail || !m.paidDate) return []
    const paidDate = m.paidDate
    return purchase.detail.adjustments.map(a => ({
      movementId: m.id, storeName: purchase.storeName, paidDate, label: a.label, amountCents: a.amountCents,
      needsReview: a.needsReview,
    }))
  })
}
