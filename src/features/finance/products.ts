import type { Movement, PurchaseLine } from '#shared/finance/types.ts'

export function productName(line: PurchaseLine) {
  if (line.alias?.trim()) return line.alias.trim()
  const name = line.rawName.replace(/\b\d+(?:[.,]\d+)?\s*(kg|ml|g|l)\b/gi, '').trim()
  return name || line.rawName
}

export function key(text: string) {
  return text.toLowerCase().replace(/[-\s]+/g, ' ').trim()
}

export function ambiguous(line: PurchaseLine) {
  return !line.alias && /^(coca[ -]?cola|cola|producto|varios|artículo|bebida|refresco)$/i.test(productName(line))
}

export type Observation = { line: PurchaseLine; date: string; store: string; movement: Movement }

export function selectTickets(movements: Movement[], filters: { product: string; store: string; year: string; month: string }) {
  return movements.flatMap(movement => {
    const { purchase, paidDate: date } = movement
    if (!purchase || !date || !date.startsWith(filters.year) || !date.slice(5, 7).startsWith(filters.month) ||
      (filters.store && key(filters.store) !== key(purchase.storeName))) return []
    const rows = (purchase.detail?.lines ?? []).filter(l => !filters.product || key(productName(l)) === filters.product)
      .map(line => ({ line, date, store: purchase.storeName, movement }))
    return !rows.length && filters.product ? [] : [{ movement, purchase, date, rows }]
  }).sort((a, b) => b.date.localeCompare(a.date))
}
