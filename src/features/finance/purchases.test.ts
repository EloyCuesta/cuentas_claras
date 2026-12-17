import { describe, expect, it } from 'vitest'
import { categories, movement } from '#shared/testing/factories.ts'
import {
  confirmedNotice, firstLineErrorId, lacksProducts, purchaseBase, purchaseMatches, restoreLosesPurchases, supermarket, ticketMismatch,
} from './purchases.ts'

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
      .toEqual({ existing: linked, manual: [manual], similar: [linked, manual, recurring], bare: [] })
  })
  it('propone añadir los productos a los gastos con ticket sin artículos de esa fecha e importe', () => {
    const line = { rawName: 'PAN', alias: null, quantity: 1, unit: 'ud' as const, content: null, unitPriceCents: null,
      amountCents: 100, discountCents: 0, needsReview: false }
    const other = { importId: 'otra-foto', sourceFingerprint: 'cd'.repeat(32), storeName: 'Tienda' }
    const bare = movement({ purchase: other })
    const withLines = movement({ purchase: { ...other, detail: { lines: [line], adjustments: [] } } })
    const otherDay = movement({ paidDate: '2026-10-11', purchase: other })
    expect(purchaseMatches([bare, withLines, otherDay, movement()], input).bare).toEqual([bare])
  })
})

describe('el gasto y sus productos', () => {
  const header = { importId: 'lectura', sourceFingerprint: 'ab'.repeat(32), storeName: 'Lidl' }
  const line = { rawName: 'PAN', alias: null, quantity: 1, unit: 'ud' as const, content: null, unitPriceCents: null,
    amountCents: 100, discountCents: 0, needsReview: false }
  const bare = movement({ concept: 'Lidl', amountCents: 5751, paidDate: '2026-10-28', purchase: header })
  /** formatEuros separa «€» con un espacio duro. */
  const plain = (text: string | null) => text?.replace(/[\u00a0\u202f]/g, ' ') ?? null
  const full = { ...bare, purchase: { ...header, revision: 0, detail: { lines: Array(16).fill(line), adjustments: [] } } }

  it('solo un gasto con ticket puede no tener productos, y un detalle vacío cuenta como sin productos', () => {
    expect(lacksProducts(bare)).toBe(true)
    expect(lacksProducts({ ...bare, purchase: { ...header, detail: { lines: [], adjustments: [] } } })).toBe(true)
    expect(lacksProducts(full)).toBe(false)
    expect(lacksProducts(movement())).toBe(false)
  })
  it('el aviso tras confirmar distingue el gasto guardado de los productos guardados', () => {
    expect(plain(confirmedNotice('created', full))).toBe('Gasto guardado · Productos guardados (16) · Lidl · 57,51 €')
    expect(plain(confirmedNotice('created', bare))).toBe(
      'Gasto guardado · Sin productos guardados · Lidl · 57,51 €. Para añadirlos, pulsa «Añadir productos» en la compra.')
  })
  it('vincular y ver una compra ya registrada conservan su texto con el mismo sufijo de productos', () => {
    expect(plain(confirmedNotice('linked', full))).toBe('Ticket vinculado sin sumar otra vez · Productos guardados (16) · Lidl · 57,51 €')
    expect(plain(confirmedNotice('existing', bare))).toBe(
      'Compra ya registrada · Sin productos guardados · Lidl · 57,51 €. Para añadirlos, pulsa «Añadir productos» en la compra.')
  })
  it('un ticket que cuadra con el gasto no avisa, aunque cambien las mayúsculas de la tienda', () => {
    expect(plain(ticketMismatch({ storeName: 'LIDL ', date: '2026-10-28', totalCents: 5751 }, bare))).toBeNull()
    expect(plain(ticketMismatch({ storeName: '', date: null, totalCents: null }, bare))).toBeNull()
  })
  it('avisa sin bloquear si la tienda, la fecha o el total no cuadran, con lo que dice el ticket', () => {
    expect(plain(ticketMismatch({ storeName: 'Mercadona', date: '2026-10-28', totalCents: 5751 }, bare)))
      .toBe('Este ticket no parece el de este gasto: Mercadona, 57,51 € el 28/10/2026.')
    expect(plain(ticketMismatch({ storeName: 'Lidl', date: '2026-10-27', totalCents: null }, bare)))
      .toBe('Este ticket no parece el de este gasto: Lidl el 27/10/2026.')
    expect(plain(ticketMismatch({ storeName: 'Lidl', date: null, totalCents: 5000 }, bare)))
      .toBe('Este ticket no parece el de este gasto: Lidl, 50,00 €.')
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

describe('restaurar una copia que pierde compras', () => {
  const purchase = { importId: 'lectura', sourceFingerprint: 'ab'.repeat(32), storeName: 'Tienda' }
  const line = { rawName: 'PAN', alias: null, quantity: 1, unit: 'ud' as const, content: null, unitPriceCents: null,
    amountCents: 100, discountCents: 0, needsReview: false }
  const detail = { lines: [line, { ...line, rawName: 'LECHE' }], adjustments: [] }
  const current = [movement({ id: 'm', purchase: { ...purchase, detail, revision: 2 } }), movement({ id: 'manual' })]
  it('avisa si falta el vínculo o la huella es otra', () => {
    expect(restoreLosesPurchases(current, [movement({ id: 'm' })])).toBe(true)
    expect(restoreLosesPurchases(current, [])).toBe(true)
    expect(restoreLosesPurchases(current, [movement({ id: 'm', purchase: { ...purchase, detail,
      sourceFingerprint: 'cd'.repeat(32) } })])).toBe(true)
  })
  it('avisa si la copia no tiene los artículos o tiene menos', () => {
    expect(restoreLosesPurchases(current, [movement({ id: 'm', purchase })])).toBe(true)
    expect(restoreLosesPurchases(current, [movement({ id: 'm', purchase: { ...purchase,
      detail: { lines: [line], adjustments: [] } } })])).toBe(true)
  })
  it('no avisa si la copia conserva el vínculo y todos los artículos', () => {
    expect(restoreLosesPurchases(current, [movement({ id: 'm', purchase: { ...purchase, detail } })])).toBe(false)
    expect(restoreLosesPurchases([movement({ id: 'm', purchase })], [movement({ id: 'm', purchase })])).toBe(false)
    expect(restoreLosesPurchases([movement({ id: 'manual' })], [])).toBe(false)
  })
})
