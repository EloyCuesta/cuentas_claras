import { describe, expect, it } from 'vitest'
import { movement } from '../testing/factories.ts'
import type { Movement, PurchaseDetail, PurchaseLine } from './types.ts'
import { productObservations } from './products.ts'
import {
  basketComparison, comparableQuantity, generalAdjustments, percentChange, priceChange, pricePoints, type PricePoint,
} from './prices.ts'

function line(overrides: Partial<PurchaseLine> = {}): PurchaseLine {
  return {
    rawName: 'PAN', alias: null, quantity: 1, unit: 'ud', content: null, unitPriceCents: null, amountCents: 100,
    discountCents: 0, needsReview: false, ...overrides,
  }
}

function compra(storeName: string, paidDate: string, lines: PurchaseLine[],
  adjustments: PurchaseDetail['adjustments'] = []): Movement {
  return movement({
    paidDate, amountCents: 1000, concept: `Ticket ${storeName}`,
    purchase: { importId: `imp-${storeName}-${paidDate}`, sourceFingerprint: 'h', storeName, detail: { lines, adjustments } },
  })
}

const obs = (...movements: Movement[]) => productObservations(movements)

const coca = (overrides: Partial<PurchaseLine>) => line({ rawName: 'COCA COLA ORIGINAL', unit: 'l', ...overrides })
const queso = (overrides: Partial<PurchaseLine> = {}) =>
  line({ rawName: 'QUESO', quantity: 2, content: 500, unit: 'g', amountCents: 450, discountCents: 50, ...overrides })

describe('comparableQuantity', () => {
  it('multiplica cantidad por contenido y pasa g a kg y ml a l', () => {
    const [envases, gramos, mililitros, peso, unidades] = obs(compra('Lidl', '2026-01-10', [
      coca({ quantity: 2, content: 1.5, amountCents: 450 }),
      queso(),
      line({ quantity: 3, content: 330, unit: 'ml' }),
      line({ quantity: 0.75, unit: 'kg' }),
      line({ quantity: 6, unit: 'ud' }),
    ]))
    expect(comparableQuantity(envases)).toEqual({ amount: 3, unit: 'l' })
    expect(comparableQuantity(gramos)).toEqual({ amount: 1, unit: 'kg' })
    expect(comparableQuantity(mililitros)!.amount).toBeCloseTo(0.99)
    expect(comparableQuantity(mililitros)!.unit).toBe('l')
    expect(comparableQuantity(peso)).toEqual({ amount: 0.75, unit: 'kg' })
    expect(comparableQuantity(unidades)).toEqual({ amount: 6, unit: 'ud' })
  })
})

describe('pricePoints y priceChange', () => {
  const enero = compra('Lidl', '2026-01-10', [coca({ quantity: 2, content: 1.5, amountCents: 450 })])
  const marzo = compra('Dia', '2026-03-05', [coca({ quantity: 1, content: 2, amountCents: 340 })])

  it('la Coca-Cola: 1,50 €/l en Lidl en enero y 1,70 €/l en otra tienda en marzo, +0,20 € (+13,3 %)', () => {
    const points = pricePoints(obs(marzo, enero), 'month')
    expect(points).toEqual([
      { store: 'Lidl', period: '2026-01', unit: 'l', quantity: 3, netCents: 450, unitPriceCents: 150, dates: ['2026-01-10'] },
      { store: 'Dia', period: '2026-03', unit: 'l', quantity: 2, netCents: 340, unitPriceCents: 170, dates: ['2026-03-05'] },
    ])
    const change = priceChange(points[0], points[1])
    expect(change.cents).toBeCloseTo(20)
    expect(change.percent).toBeCloseTo(13.3333, 3)
  })

  it('por año junta los meses de la misma tienda y conserva todas las fechas', () => {
    const febrero = compra('Lidl', '2026-02-01', [coca({ quantity: 1, content: 1.5, amountCents: 255 })])
    const [lidl] = pricePoints(obs(enero, febrero, marzo), 'year')
    expect(lidl).toMatchObject({ store: 'Lidl', period: '2026', quantity: 4.5, netCents: 705, dates: ['2026-01-10', '2026-02-01'] })
    expect(lidl.unitPriceCents).toBeCloseTo(705 / 4.5)
  })

  it('el queso: dos de 500 g por 4,50 € con 0,50 € de descuento son 4 €/kg; a 5 €/kg sube un 25 %', () => {
    const [antes, despues] = pricePoints(obs(
      compra('Lidl', '2026-01-10', [queso()]),
      compra('Lidl', '2026-02-10', [queso({ quantity: 1, amountCents: 250, discountCents: 0 })]),
    ), 'month')
    expect(antes.unitPriceCents).toBe(400)
    expect(despues.unitPriceCents).toBe(500)
    expect(priceChange(antes, despues)).toEqual({ cents: 100, percent: 25 })
  })

  it('sin referencia, o con base 0, no hay porcentaje', () => {
    const [point] = pricePoints(obs(enero), 'month')
    expect(priceChange(null, point).percent).toBeNull()
    const gratis: PricePoint = { ...point, netCents: 0, unitPriceCents: 0 }
    expect(priceChange(gratis, point)).toEqual({ cents: 150, percent: null })
    expect(percentChange(0, 100)).toBeNull()
  })

  it('con otra unidad no hay referencia válida', () => {
    const [kg, ud] = pricePoints(obs(
      compra('Lidl', '2026-01-10', [line({ rawName: 'MELON', quantity: 2, unit: 'kg', amountCents: 300 })]),
      compra('Lidl', '2026-02-10', [line({ rawName: 'MELON', quantity: 1, unit: 'ud', amountCents: 250 })]),
    ), 'month')
    expect(kg.unit).toBe('kg')
    expect(ud.unit).toBe('ud')
    expect(priceChange(kg, ud).percent).toBeNull()
  })

  it('excluye las líneas por revisar, las devoluciones y las que no tienen importe', () => {
    const points = pricePoints(obs(compra('Lidl', '2026-01-10', [
      coca({ quantity: 1, content: 1.5, amountCents: 225 }),
      coca({ quantity: 1, content: 1.5, amountCents: 999, needsReview: true }),
      coca({ quantity: 1, content: 1.5, amountCents: -225 }),
      coca({ quantity: 1, content: 1.5, amountCents: null }),
    ])), 'month')
    expect(points).toHaveLength(1)
    expect(points[0]).toMatchObject({ quantity: 1.5, netCents: 225, unitPriceCents: 150 })
  })

  it('kg y ud del mismo producto en el mismo periodo son dos puntos, nunca uno', () => {
    const points = pricePoints(obs(compra('Lidl', '2026-01-10', [
      line({ rawName: 'MELON', quantity: 2, unit: 'kg', amountCents: 300 }),
      line({ rawName: 'MELON', quantity: 1, unit: 'ud', amountCents: 250 }),
    ])), 'month')
    expect(points.map(p => [p.unit, p.unitPriceCents])).toEqual([['kg', 150], ['ud', 250]])
  })
})

describe('basketComparison', () => {
  it('la cesta de referencia con 2 kg de queso pasa de 8 a 10 €', () => {
    const list = obs(
      compra('Lidl', '2026-01-10', [queso(), queso()]),
      compra('Lidl', '2026-02-10', [queso({ quantity: 1, amountCents: 250, discountCents: 0 })]),
    )
    expect(basketComparison(list, '2026-01', '2026-02', 'month'))
      .toEqual({ referenceCents: 800, currentCents: 1000, compared: ['queso'], missing: [], excluded: [] })
  })

  it('un producto sin precio en el periodo comparado va a missing y no suma 0 en ningún lado', () => {
    const list = obs(
      compra('Lidl', '2026-01-10', [queso(), line({ rawName: 'PAN', amountCents: 120 })]),
      compra('Dia', '2026-02-10', [queso({ quantity: 1, amountCents: 250, discountCents: 0 })]),
    )
    expect(basketComparison(list, '2026-01', '2026-02', 'month'))
      .toEqual({ referenceCents: 400, currentCents: 500, compared: ['queso'], missing: ['pan'], excluded: [] })
  })

  it('usa las cantidades de la referencia y no cuenta lo que solo está en el comparado', () => {
    const list = obs(
      compra('Lidl', '2025-03-10', [coca({ quantity: 2, content: 1.5, amountCents: 450 })]),
      compra('Lidl', '2026-05-10', [
        coca({ quantity: 1, content: 2, amountCents: 340 }),
        line({ rawName: 'PAN', amountCents: 120 }),
      ]),
    )
    expect(basketComparison(list, '2025', '2026', 'year'))
      .toEqual({ referenceCents: 450, currentCents: 510, compared: ['coca cola original'], missing: [], excluded: [] })
  })

  it('si en la referencia compró en dos unidades, compara la de más gasto y dice qué parte queda sin comparar', () => {
    const list = obs(
      compra('Lidl', '2026-01-10', [
        line({ rawName: 'MELON', quantity: 2, unit: 'kg', amountCents: 300 }),
        line({ rawName: 'MELON', quantity: 1, unit: 'ud', amountCents: 250 }),
      ]),
      compra('Lidl', '2026-02-10', [line({ rawName: 'MELON', quantity: 2, unit: 'kg', amountCents: 400 })]),
    )
    expect(basketComparison(list, '2026-01', '2026-02', 'month')).toEqual({
      referenceCents: 300, currentCents: 400, compared: ['melon'], missing: [],
      excluded: [{ key: 'melon', unit: 'ud', netCents: 250 }],
    })
  })

  it('en otra unidad, o solo con líneas por revisar, el producto falta en el comparado', () => {
    const list = obs(
      compra('Lidl', '2026-01-10', [
        line({ rawName: 'MELON', quantity: 2, unit: 'kg', amountCents: 300 }),
        line({ rawName: 'PAN', amountCents: 120 }),
      ]),
      compra('Lidl', '2026-02-10', [
        line({ rawName: 'MELON', quantity: 1, unit: 'ud', amountCents: 250 }),
        line({ rawName: 'PAN', amountCents: 130, needsReview: true }),
      ]),
    )
    expect(basketComparison(list, '2026-01', '2026-02', 'month'))
      .toEqual({ referenceCents: 0, currentCents: 0, compared: [], missing: ['melon', 'pan'], excluded: [] })
  })
})

describe('generalAdjustments', () => {
  it('lista los ajustes de los tickets visibles, aparte de los productos', () => {
    const conCupon = compra('Lidl', '2026-01-10', [line({ rawName: 'PAN' })], [
      { label: 'CUPON LIDL PLUS', amountCents: -150, needsReview: false },
      { label: 'REDONDEO', amountCents: null, needsReview: true },
    ])
    const otro = compra('Dia', '2026-01-12', [line({ rawName: 'LECHE' })], [{ label: 'CUPON', amountCents: -50, needsReview: false }])
    const visibles = obs(conCupon, otro).filter(o => o.name === 'PAN')
    expect(generalAdjustments([conCupon, otro], visibles)).toEqual([
      { movementId: conCupon.id, storeName: 'Lidl', paidDate: '2026-01-10', label: 'CUPON LIDL PLUS', amountCents: -150, needsReview: false },
      { movementId: conCupon.id, storeName: 'Lidl', paidDate: '2026-01-10', label: 'REDONDEO', amountCents: null, needsReview: true },
    ])
  })
})
