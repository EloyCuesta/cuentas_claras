import { expect, it } from 'vitest'
import type { PurchaseLine } from '#shared/finance/types.ts'
import { basket, percent, prices } from './prices.ts'

const cola: PurchaseLine = { rawName: 'Coca-Cola Original 1,5 l', alias: null, quantity: 2, content: 1.5,
  unit: 'l', needsReview: false, amountCents: 450, discountCents: 0, unitPriceCents: 225 }

it('compara litros entre formatos y mantiene Zero separada', () => {
  const other = { ...cola, rawName: 'Coca Cola Original 2L', quantity: 1, content: 2000, unit: 'ml' as const, amountCents: 340 }
  const base = prices([cola, { ...cola, rawName: 'Coca-Cola Zero' }])
  const next = prices([other, { ...cola, rawName: 'Coca-Cola' }, { ...cola, needsReview: true }, { ...cola, amountCents: -450 }])
  expect(next.size).toBe(1)
  expect(basket(base, next)).toEqual({ before: 450, after: 510, count: 1, total: 2 })
  expect(percent(150, 170)).toContain('+13,3')
  expect(percent(0, 170)).toBe('')
})

it('pondera cantidades, aplica el descuento una vez y omite formatos incompatibles', () => {
  const pack = { ...cola, rawName: 'Arroz', content: 500, unit: 'g' as const, discountCents: 50 }
  const kilo = { ...pack, quantity: 1, unit: 'kg' as const, content: null, amountCents: 500, discountCents: 0 }
  const base = prices([pack, pack])
  expect(basket(base, prices([kilo]))).toEqual({ before: 800, after: 1000, count: 1, total: 1 })
  expect(basket(base, prices([{ ...kilo, unit: 'ud' }])).count).toBe(0)
  expect(basket(base, prices([kilo, { ...kilo, quantity: 3, amountCents: 1100 }])).after).toBe(800)
  expect(percent(800, 1000)).toContain('+25')
})
