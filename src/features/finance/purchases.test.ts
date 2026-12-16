import { describe, expect, it } from 'vitest'
import { categories, movement } from '#shared/testing/factories.ts'
import { firstLineErrorId, purchaseMatches, supermarket } from './purchases.ts'

describe('decisión sobre un ticket de Compras', () => {
  const input = {
    importId: 'lectura', sourceFingerprint: 'ab'.repeat(32), storeName: 'Tienda',
    paidDate: '2026-10-12', amountCents: 5430, categoryId: supermarket(categories()),
  }
  it('mantiene la categoría renombrada y no elige otra si falta', () => {
    expect(supermarket(categories().map(c => ({ ...c, name: 'Otro' })))).toBe('g-alimentacion-supermercado')
    expect(supermarket(categories().filter(c => c.id !== input.categoryId))).toBe('')
  })
  it('distingue el origen, los gastos similares y los manuales que se pueden vincular', () => {
    const linked = movement({ purchase: { ...input, importId: 'antes' } })
    const manual = movement()
    const recurring = movement({ recurringId: 'r' })
    expect(purchaseMatches([linked, manual, recurring, movement({ type: 'ingreso' }),
      movement({ status: 'pendiente' }), movement({ paidDate: '2026-10-11' })], input))
      .toEqual({ existing: linked, manual: [manual], similar: [linked, manual, recurring] })
  })
})

describe('artículos de una compra', () => {
  it('lleva el foco al primer campo con error en el orden de la pantalla', () => {
    expect(firstLineErrorId('buy', [{}, { amount: 'x', quantity: 'y' }])).toBe('buy-1-quantity')
    expect(firstLineErrorId('buy', [{}, {}])).toBeNull()
  })
})
