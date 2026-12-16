import { describe, expect, it } from 'vitest'
import { categories, movement } from '#shared/testing/factories.ts'
import { firstLineErrorId, purchaseBase, purchaseMatches, supermarket } from './purchases.ts'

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

describe('volver a abrir una compra tras un conflicto', () => {
  const purchase = { importId: 'lectura', sourceFingerprint: 'ab'.repeat(32), storeName: 'Tienda' }
  const line = { rawName: 'PAN', alias: 'Barra', quantity: 1, unit: 'ud' as const, content: null, unitPriceCents: null,
    amountCents: 100, discountCents: 0, needsReview: false }
  it('toma el detalle, la revisión y el ticket que hay ahora en pantalla', () => {
    const detail = { lines: [line], adjustments: [] }
    const current = movement({ id: 'm', purchase: { ...purchase, detail, revision: 3 } })
    expect(purchaseBase([movement(), current], 'm')).toEqual({ importId: 'lectura', revision: 3, detail })
  })
  it('sin revisión es 0, sin artículos va vacío y sin compra no hay nada que abrir', () => {
    expect(purchaseBase([movement({ id: 'm', purchase })], 'm')).toEqual({ importId: 'lectura', revision: 0,
      detail: { lines: [], adjustments: [] } })
    expect(purchaseBase([movement({ id: 'm' })], 'm')).toBeNull()
    expect(purchaseBase([], 'm')).toBeNull()
  })
})
