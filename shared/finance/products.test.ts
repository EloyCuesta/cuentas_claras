import { describe, expect, it } from 'vitest'
import { movement } from '../testing/factories.ts'
import type { Movement, PurchaseLine } from './types.ts'
import {
  filterObservations, filteredSubtotalCents, groupProducts, productKey, productObservations, similarProducts,
  ticketsTotalCents, type ProductFilter,
} from './products.ts'

function line(overrides: Partial<PurchaseLine> = {}): PurchaseLine {
  return {
    rawName: 'PAN', alias: null, quantity: 1, unit: 'ud', content: null, unitPriceCents: null, amountCents: 100,
    discountCents: 0, needsReview: false, ...overrides,
  }
}

function compra(storeName: string, paidDate: string, lines: PurchaseLine[], amountCents = 1000, revision?: number): Movement {
  return movement({
    paidDate, amountCents, concept: `Ticket ${storeName}`,
    purchase: { importId: `imp-${storeName}-${paidDate}`, sourceFingerprint: 'h', storeName, revision, detail: { lines, adjustments: [] } },
  })
}

const ALL: ProductFilter = { text: '', store: null, year: null, month: null }

describe('productKey', () => {
  it('junta nombres que solo cambian en mayúsculas, guiones y espacios', () => {
    expect(productKey(line({ rawName: 'Coca-Cola  original' }))).toBe(productKey(line({ rawName: 'coca cola original' })))
    expect(productKey(line({ rawName: 'Azúcar 1,5L' }))).toBe(productKey(line({ rawName: 'AZUCAR 1,5 l' })))
  })

  it('nunca junta Original y Zero', () => {
    expect(productKey(line({ rawName: 'COCA COLA ORIGINAL' }))).not.toBe(productKey(line({ rawName: 'COCA COLA ZERO' })))
  })

  it('usa el alias antes que el nombre del ticket', () => {
    expect(productKey(line({ rawName: 'CC ORIG 1,5', alias: 'Coca-Cola original' }))).toBe('coca cola original')
  })
})

describe('productObservations', () => {
  it('un alias puesto junta líneas de dos tiendas', () => {
    const movements = [
      compra('Lidl', '2026-01-10', [line({ rawName: 'COCA COLA ORIG 1,5L', alias: 'Coca-Cola original' })]),
      compra('Mercadona', '2026-03-02', [line({ rawName: 'REFRESCO COCA-COLA', alias: 'coca cola original' })]),
    ]
    const groups = groupProducts(productObservations(movements))
    expect(groups).toHaveLength(1)
    expect(groups[0].observations.map(o => o.storeName)).toEqual(['Mercadona', 'Lidl'])
  })

  it('cada observación lleva su compra, su revisión, su posición y el neto con el descuento', () => {
    const m = compra('Lidl', '2026-01-10', [line({ rawName: 'PAN' }), line({ rawName: 'LECHE', amountCents: 450, discountCents: 50 })], 1000, 3)
    const [, leche] = productObservations([m])
    expect(leche).toMatchObject({ movementId: m.id, revision: 3, position: 1, paidDate: '2026-01-10', storeName: 'Lidl', key: 'leche', name: 'LECHE', netCents: 400 })
  })

  it('sin revisión (copias antiguas) cuenta como 0 y salta los gastos sin detalle o pendientes', () => {
    const sinDetalle = movement({ purchase: { importId: 'i', sourceFingerprint: 'h', storeName: 'Lidl' } })
    const pendiente = { ...compra('Lidl', '2026-01-10', [line()]), status: 'pendiente' as const, paidDate: null, dueDate: '2026-01-10' }
    const list = productObservations([compra('Dia', '2026-02-01', [line()]), sinDetalle, pendiente, movement()])
    expect(list).toHaveLength(1)
    expect(list[0].revision).toBe(0)
  })

  it('una observación por revisar entra en la lista con needsReview y sin importe da neto null', () => {
    const [obs] = productObservations([compra('Lidl', '2026-01-10', [line({ needsReview: true, amountCents: null })])])
    expect(obs.needsReview).toBe(true)
    expect(obs.netCents).toBeNull()
  })
})

describe('filtros y subtotal', () => {
  const enero = compra('Lidl', '2026-01-10', [
    line({ rawName: 'LECHE', amountCents: 300, discountCents: 30 }),
    line({ rawName: 'PAN', amountCents: 120 }),
  ], 420)
  const eneroDia = compra('Dia', '2026-01-20', [line({ rawName: 'LECHE', amountCents: 310 })], 310)
  const febrero = compra('Lidl', '2026-02-03', [
    line({ rawName: 'LECHE', amountCents: 290, needsReview: true }),
    line({ rawName: 'LECHE', amountCents: -290 }),
  ], 990)
  const otroAño = compra('Lidl', '2025-01-15', [line({ rawName: 'LECHE', amountCents: 280 })], 280)
  const list = productObservations([enero, eneroDia, febrero, otroAño])

  it('combina tienda, año y mes de pago con el subtotal exacto, separado del total de los tickets', () => {
    const filtered = filterObservations(list, { text: '', store: 'Lidl', year: 2026, month: 1 })
    expect(filtered.map(o => o.name)).toEqual(['LECHE', 'PAN'])
    expect(filteredSubtotalCents(filtered)).toBe(270 + 120)
    const leche = filterObservations(list, { text: 'leche', store: 'Lidl', year: 2026, month: 1 })
    expect(filteredSubtotalCents(leche)).toBe(270)
    expect(ticketsTotalCents([enero, eneroDia, febrero, otroAño], leche)).toBe(420)
  })

  it('el año sin mes, y el mes sin año, también se combinan', () => {
    expect(filterObservations(list, { ...ALL, year: 2026 })).toHaveLength(5)
    expect(filterObservations(list, { ...ALL, month: 1 })).toHaveLength(4)
  })

  it('las líneas por revisar y las devoluciones cuentan en el subtotal si tienen importe', () => {
    const feb = filterObservations(list, { ...ALL, month: 2 })
    expect(feb).toHaveLength(2)
    expect(filteredSubtotalCents(feb)).toBe(0)
    expect(ticketsTotalCents([febrero], feb)).toBe(990)
  })

  it('busca sin tildes ni mayúsculas en el nombre, el alias y el nombre del ticket', () => {
    const con = productObservations([compra('Lidl', '2026-01-10', [line({ rawName: 'ZUMO PINA', alias: 'Zumo de piña' })])])
    expect(filterObservations(con, { ...ALL, text: 'PIÑA' })).toHaveLength(1)
    expect(filterObservations(con, { ...ALL, text: 'zumo pina' })).toHaveLength(1)
    expect(filterObservations(con, { ...ALL, text: 'naranja' })).toHaveLength(0)
  })
})

describe('groupProducts', () => {
  it('agrupa por clave, ordena por nombre y el historial de lo más reciente a lo más antiguo', () => {
    const groups = groupProducts(productObservations([
      compra('Lidl', '2026-01-10', [line({ rawName: 'PAN' }), line({ rawName: 'Agua' })]),
      compra('Dia', '2026-03-10', [line({ rawName: 'pan' })]),
    ]))
    expect(groups.map(g => g.key)).toEqual(['agua', 'pan'])
    expect(groups[1].name).toBe('pan')
    expect(groups[1].observations.map(o => o.paidDate)).toEqual(['2026-03-10', '2026-01-10'])
    expect(groups[1].hasAlias).toBe(false)
  })
})

describe('similarProducts', () => {
  const list = (...names: string[]) => productObservations([compra('Lidl', '2026-01-10', names.map(rawName => line({ rawName })))])

  it('propone el mismo producto en otro formato y nunca otra variedad', () => {
    expect(similarProducts(list('COCA COLA ORIGINAL 1,5L', 'COCA COLA ORIGINAL 2L', 'COCA COLA ZERO 1,5L')))
      .toEqual([{ a: 'coca cola original 1.5 l', b: 'coca cola original 2 l' }])
  })

  it('no propone Original y Zero aunque tengan el mismo formato', () => {
    expect(similarProducts(list('COCA COLA ORIGINAL 1,5L', 'COCA COLA ZERO 1,5L'))).toEqual([])
  })

  it('reconoce palabras de envase y pone primero el que más se ha comprado', () => {
    expect(similarProducts(list('ATUN CLARO', 'ATUN CLARO LATA PACK 3', 'ATUN CLARO LATA PACK 3')))
      .toEqual([{ a: 'atun claro lata pack 3', b: 'atun claro' }])
  })

  it('un número suelto o con % es una variedad, no un formato', () => {
    expect(similarProducts(list('MAHOU', 'MAHOU 0,0'))).toEqual([])
    expect(similarProducts(list('YOGUR 0%', 'YOGUR 2%'))).toEqual([])
    expect(similarProducts(list('YOGUR 0% 4X125G', 'YOGUR 2% 4X125G'))).toEqual([])
  })

  it('un número tras una unidad de medida sigue siendo una variedad', () => {
    expect(similarProducts(list('YOGUR 125G 0%', 'YOGUR 125G 2%'))).toEqual([])
    expect(similarProducts(list('LECHE 1L 0%', 'LECHE 1L'))).toEqual([])
    expect(similarProducts(list('LECHE 1,5L', 'LECHE 2L'))).toEqual([{ a: 'leche 1.5 l', b: 'leche 2 l' }])
  })

  it('un número con su unidad o un envase sí es formato', () => {
    expect(similarProducts(list('AGUA 1,5L', 'AGUA 2L'))).toEqual([{ a: 'agua 1.5 l', b: 'agua 2 l' }])
    expect(similarProducts(list('CERVEZA 6X33CL', 'CERVEZA 1L'))).toEqual([{ a: 'cerveza 1 l', b: 'cerveza 6 x 33 cl' }])
    expect(similarProducts(list('HUEVOS PACK X12', 'HUEVOS'))).toEqual([{ a: 'huevos', b: 'huevos pack x 12' }])
  })

  it('no sugiere nada solo con palabras de formato', () => {
    expect(similarProducts(list('1L', '2L'))).toEqual([])
  })
})
