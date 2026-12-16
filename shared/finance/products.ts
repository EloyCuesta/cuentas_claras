import type { ISODate } from '../common/types.ts'
import { normalizeText } from './filters.ts'
import type { Movement, PurchaseLine } from './types.ts'

/**
 * Productos (PRO-03): cada artículo guardado de una compra privada es una observación, y las observaciones se agrupan
 * por una clave exacta. Se calcula en la web a partir de GET /api/data; el servidor no necesita estas reglas.
 *
 * - La clave es el alias o, sin él, el nombre del ticket, normalizado: sin tildes ni mayúsculas, y sin la puntuación ni
 *   los espacios de más («Coca-Cola  original» = «coca cola original»). Nunca es aproximada: «Original» y «Zero» no se
 *   juntan solas. Lo que se parece solo se sugiere (`similarProducts`) y lo decide la persona con un alias.
 * - El neto de una línea es su importe menos su descuento; sin importe es null. Las líneas por revisar y las
 *   devoluciones están en el historial y en el subtotal filtrado; las comparaciones de precio las excluyen aparte.
 * - La fecha es la de pago del gasto y la tienda, la de la compra.
 */

export interface ProductObservation {
  movementId: string
  revision: number
  position: number
  paidDate: ISODate
  storeName: string
  key: string
  name: string
  rawName: string
  quantity: number
  unit: PurchaseLine['unit']
  content: number | null
  netCents: number | null
  needsReview: boolean
  hasAlias: boolean
}

export interface ProductFilter {
  text: string
  store: string | null
  year: number | null
  month: number | null
}

export interface ProductGroup {
  key: string
  /** El nombre de la observación más reciente. */
  name: string
  /** De la más reciente a la más antigua. */
  observations: ProductObservation[]
  /** Alguna línea del grupo tiene alias: se puede separar. */
  hasAlias: boolean
}

// Palabras, y números con su decimal («1,5» y «1.5» son el mismo).
const TOKEN = /\d+(?:[.,]\d+)?|\p{L}+/gu

function tokens(text: string): string[] {
  return (normalizeText(text).match(TOKEN) ?? []).map(t => t.replace(',', '.'))
}

/** La clave exacta del producto: `normalizeText(alias ?? rawName)` sin puntuación ni espacios de más. */
export function productKey(line: Pick<PurchaseLine, 'alias' | 'rawName'>): string {
  const name = line.alias ?? line.rawName
  return tokens(name).join(' ') || normalizeText(name)
}

/** Una observación por artículo de cada gasto pagado con detalle, en el orden de los movimientos y del ticket. */
export function productObservations(movements: readonly Movement[]): ProductObservation[] {
  return movements.flatMap(m => {
    const purchase = m.purchase
    if (!purchase?.detail || m.status !== 'realizado' || !m.paidDate) return []
    const paidDate = m.paidDate
    return purchase.detail.lines.map((line, position): ProductObservation => ({
      movementId: m.id, revision: purchase.revision ?? 0, position, paidDate, storeName: purchase.storeName,
      key: productKey(line), name: line.alias ?? line.rawName, rawName: line.rawName,
      quantity: line.quantity, unit: line.unit, content: line.content,
      netCents: line.amountCents === null ? null : line.amountCents - line.discountCents,
      needsReview: line.needsReview, hasAlias: line.alias !== null,
    }))
  })
}

/** Producto (búsqueda sin tildes), supermercado, año y mes de pago; lo que es null o vacío no filtra. */
export function filterObservations(list: readonly ProductObservation[], filter: ProductFilter): ProductObservation[] {
  const text = normalizeText(filter.text)
  const key = productKey({ alias: null, rawName: filter.text })
  return list.filter(o => {
    if (text && !normalizeText(o.name).includes(text) && !normalizeText(o.rawName).includes(text) && !o.key.includes(key)) return false
    if (filter.store !== null && o.storeName !== filter.store) return false
    if (filter.year !== null && Number(o.paidDate.slice(0, 4)) !== filter.year) return false
    if (filter.month !== null && Number(o.paidDate.slice(5, 7)) !== filter.month) return false
    return true
  })
}

/** La suma de los netos con importe, incluidas las líneas por revisar y las devoluciones. */
export function filteredSubtotalCents(list: readonly ProductObservation[]): number {
  return list.reduce((sum, o) => sum + (o.netCents ?? 0), 0)
}

/** Lo que pagaron los tickets que tienen alguna observación en la lista: el gasto entero, no solo lo filtrado. */
export function ticketsTotalCents(movements: readonly Movement[], list: readonly ProductObservation[]): number {
  const ids = new Set(list.map(o => o.movementId))
  return movements.reduce((sum, m) => sum + (ids.has(m.id) ? m.amountCents : 0), 0)
}

/** Los productos por clave (en orden de clave), cada uno con su historial de lo más reciente a lo más antiguo. */
export function groupProducts(list: readonly ProductObservation[]): ProductGroup[] {
  const byKey = new Map<string, ProductObservation[]>()
  for (const o of list) {
    const group = byKey.get(o.key)
    if (group) group.push(o)
    else byKey.set(o.key, [o])
  }
  return [...byKey].sort(([a], [b]) => a.localeCompare(b)).map(([key, items]) => {
    const observations = items.toSorted((a, b) => b.paidDate.localeCompare(a.paidDate) ||
      a.movementId.localeCompare(b.movementId) || a.position - b.position)
    return { key, name: observations[0].name, observations, hasAlias: observations.some(o => o.hasAlias) }
  })
}

// Lo que dice el formato o el envase, no qué producto es. Las variedades (original, zero, light…) no están.
const FORMAT_WORDS = new Set([
  'l', 'ml', 'cl', 'kg', 'g', 'gr', 'grs', 'ud', 'uds', 'u', 'un', 'unid', 'unidad', 'unidades', 'x',
  'lata', 'latas', 'pack', 'botella', 'botellas', 'brik', 'brick', 'bote', 'botes', 'bolsa', 'caja', 'tarro',
  'pet', 'vidrio', 'envase', 'paquete', 'malla', 'bandeja',
])

const MEASURE_WORDS = new Set(['l', 'ml', 'cl', 'kg', 'g', 'gr', 'grs', 'ud', 'uds', 'u', 'un', 'unid', 'unidad', 'unidades', 'x'])
const isNumber = (token: string | undefined) => token !== undefined && /^\d/.test(token)

// Un número solo es formato si lo sigue una unidad («1.5 l», «6 x 33 cl») o va tras «x» o un envase («pack x 12»,
// «pack 3»). Suelto o con % («mahou 0.0», «yogur 0» de «0%») dice la variedad.
// Antes del número, solo «x» o un envase: tras una medida («125 g 0», «1 l 0») el número es la variedad.
const isPackBefore = (token: string | undefined) =>
  token !== undefined && (token === 'x' || (FORMAT_WORDS.has(token) && !MEASURE_WORDS.has(token)))

function formatTokens(tokens: readonly string[]): boolean[] {
  return tokens.map((token, i) => isNumber(token)
    ? MEASURE_WORDS.has(tokens[i + 1] ?? '') || isPackBefore(tokens[i - 1])
    : FORMAT_WORDS.has(token))
}

/**
 * Pares de productos que comparten todas las palabras salvo las de formato o envase («… 1,5L» y «… 2L»). Primero va el
 * que tiene más observaciones (a igualdad, por clave). Solo sugiere: agrupar es poner un alias.
 */
export function similarProducts(list: readonly ProductObservation[]): { a: string; b: string }[] {
  const counts = new Map<string, number>()
  for (const o of list) counts.set(o.key, (counts.get(o.key) ?? 0) + 1)
  const byCore = new Map<string, string[]>()
  for (const key of counts.keys()) {
    const words = key.split(' ')
    const format = formatTokens(words)
    const core = words.filter((_, i) => !format[i]).sort().join(' ')
    if (!core) continue
    byCore.set(core, [...byCore.get(core) ?? [], key])
  }
  const pairs: { a: string; b: string }[] = []
  for (const keys of byCore.values()) {
    const sorted = keys.toSorted((x, y) => counts.get(y)! - counts.get(x)! || x.localeCompare(y))
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) pairs.push({ a: sorted[i], b: sorted[j] })
    }
  }
  return pairs.sort((x, y) => x.a.localeCompare(y.a) || x.b.localeCompare(y.b))
}
