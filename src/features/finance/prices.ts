import type { PurchaseLine } from '#shared/finance/types.ts'
import { net } from './detail.ts'
import { ambiguous, key, productName } from './products.ts'

interface Price {
  name: string
  unit: string
  quantity: number
  cents: number
}

export function prices(lines: PurchaseLine[]) {
  const result = new Map<string, Price>()
  for (const line of lines) {
    const cents = net(line)
    if (line.needsReview || ambiguous(line) || cents === null || cents < 0) continue
    const name = productName(line)
    const unit = line.unit === 'ml' ? 'l' : line.unit === 'g' ? 'kg' : line.unit
    const quantity = line.quantity * (line.content ?? 1) / (unit === line.unit ? 1 : 1000)
    const id = JSON.stringify([key(name), unit])
    const price = result.get(id) ?? { name, unit, quantity: 0, cents: 0 }
    price.quantity += quantity
    price.cents += cents
    result.set(id, price)
  }
  return result
}

export function basket(reference: Map<string, Price>, current: Map<string, Price>) {
  let before = 0
  let after = 0
  let count = 0
  for (const [id, base] of reference) {
    const next = current.get(id)
    if (!next) continue
    before += base.cents
    after += base.quantity * next.cents / next.quantity
    count++
  }
  return { before, after: Math.round(after), count, total: reference.size }
}

export function percent(before: number, after: number) {
  if (!before) return ''
  return ((after - before) / before).toLocaleString('es-ES', {
    style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 1,
  })
}
