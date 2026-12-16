import { describe, expect, it } from 'vitest'
import type { ParsedTicket, ParsedTicketLine } from '../tickets/ticketParse.ts'
import type { PurchaseLine } from './types.ts'
import { describeQuantity, detailNetCents, draftToDetail, lineToForm, parseContent, readDetailForm, readLineForm } from './purchaseDetail.ts'

function ticketLine(overrides: Partial<ParsedTicketLine> = {}): ParsedTicketLine {
  return {
    position: 0, rawName: 'PAN', key: 'pan', quantity: 1, unitPriceCents: null, amountCents: 100, discountCents: 0,
    weightKg: null, pricePerKgCents: null, taxCode: null, flags: [], ...overrides,
  }
}

function ticket(lines: ParsedTicketLine[], adjustments: ParsedTicket['adjustments'] = []): ParsedTicket {
  return {
    store: 'otra', storeName: 'Tienda', address: '', date: '2026-01-10', time: null, totalCents: null, lines,
    check: { status: 'sin_total', linesTotalCents: 0, differenceCents: null, unreadable: 0, pending: 0 },
    adjustments, issues: [],
  }
}

function purchaseLine(overrides: Partial<PurchaseLine> = {}): PurchaseLine {
  return {
    rawName: 'ARROZ 500G', alias: null, quantity: 2, unit: 'g', content: 500, unitPriceCents: 225, amountCents: 450,
    discountCents: 50, needsReview: false, ...overrides,
  }
}

describe('parseContent', () => {
  it('lee el contenido del envase en el nombre', () => {
    expect(parseContent('COCA COLA ORIGINAL 1,5L')).toEqual({ content: 1.5, unit: 'l' })
    expect(parseContent('ARROZ 500G')).toEqual({ content: 500, unit: 'g' })
    expect(parseContent('AGUA 330ML')).toEqual({ content: 330, unit: 'ml' })
    expect(parseContent('PATATAS 1KG')).toEqual({ content: 1, unit: 'kg' })
  })

  it('sin contenido en el nombre da null', () => {
    expect(parseContent('PAN')).toBeNull()
    expect(parseContent('PAN 0G')).toBeNull()
  })

  it('admite el espacio, las minúsculas y el punto decimal', () => {
    expect(parseContent('5 KG PATATAS')).toEqual({ content: 5, unit: 'kg' })
    expect(parseContent('leche 1.5 l')).toEqual({ content: 1.5, unit: 'l' })
  })

  it('no confunde una palabra que empieza por la unidad', () => {
    expect(parseContent('PACK 2 LATAS')).toBeNull()
    expect(parseContent('3 GALLETAS')).toBeNull()
  })
})

describe('draftToDetail', () => {
  it('una línea con peso se guarda en kg sin contenido', () => {
    const [line] = draftToDetail(ticket([ticketLine({ rawName: 'PLATANO', weightKg: 0.75, pricePerKgCents: 199, amountCents: 149 })])).lines
    expect(line).toMatchObject({ rawName: 'PLATANO', alias: null, quantity: 0.75, unit: 'kg', content: null,
      unitPriceCents: 199, amountCents: 149, needsReview: false })
  })

  it('el contenido del nombre da la unidad del envase', () => {
    const [line] = draftToDetail(ticket([ticketLine({ rawName: 'COCA COLA ORIGINAL 1,5L', quantity: 2, unitPriceCents: 225, amountCents: 450 })])).lines
    expect(line).toMatchObject({ quantity: 2, unit: 'l', content: 1.5, unitPriceCents: 225, amountCents: 450, discountCents: 0 })
  })

  it('sin peso ni contenido, la cantidad va en unidades', () => {
    expect(draftToDetail(ticket([ticketLine({ quantity: 3 })])).lines[0]).toMatchObject({ quantity: 3, unit: 'ud', content: null })
  })

  it('una marca o un importe ilegible dejan la línea por revisar', () => {
    const { lines } = draftToDetail(ticket([
      ticketLine({ flags: ['dudoso'] }), ticketLine({ amountCents: null }), ticketLine({ discountCents: 30 }),
    ]))
    expect(lines.map(l => l.needsReview)).toEqual([true, true, false])
    expect(lines[2].discountCents).toBe(30)
  })

  it('una cantidad imposible se guarda como 1 y por revisar', () => {
    expect(draftToDetail(ticket([ticketLine({ quantity: 0 })])).lines[0]).toMatchObject({ quantity: 1, needsReview: true })
  })

  it('los ajustes conservan su importe y su estado de revisión', () => {
    const detail = draftToDetail(ticket([], [
      { id: 'a', label: 'Cupón', kind: 'coupon', amountCents: -150, needsReview: false },
      { id: 'b', label: 'Promo', kind: 'promotion', amountCents: null, needsReview: true },
    ]))
    expect(detail.adjustments).toEqual([
      { label: 'Cupón', amountCents: -150, needsReview: false },
      { label: 'Promo', amountCents: null, needsReview: true },
    ])
  })
})

describe('detailNetCents', () => {
  it('2 envases de 500 g por 4,50 € con 0,50 € de descuento suman 4,00 €', () => {
    expect(detailNetCents({ lines: [purchaseLine()], adjustments: [] })).toBe(400)
  })

  it('suma los ajustes con importe y salta lo que no tiene importe', () => {
    expect(detailNetCents({
      lines: [purchaseLine(), purchaseLine({ amountCents: null, discountCents: 0 })],
      adjustments: [{ label: 'Cupón', amountCents: -100, needsReview: false }, { label: '?', amountCents: null, needsReview: true }],
    })).toBe(300)
  })
})

describe('describeQuantity', () => {
  it('escribe la cantidad con el formato del envase', () => {
    expect(describeQuantity(purchaseLine({ quantity: 2, unit: 'l', content: 1.5 }))).toBe('2 × 1,5 l')
    expect(describeQuantity(purchaseLine({ quantity: 0.75, unit: 'kg', content: null }))).toBe('0,75 kg')
    expect(describeQuantity(purchaseLine({ quantity: 3, unit: 'ud', content: null }))).toBe('3 ud')
  })
})

describe('readLineForm', () => {
  it('sin cambios devuelve la misma línea', () => {
    const line = purchaseLine()
    expect(readLineForm(line, lineToForm(line))).toEqual({ ok: true, line })
  })

  it('el nombre distinto del original es el alias; vacío o igual, lo quita', () => {
    const line = purchaseLine({ alias: 'Arroz' })
    expect(lineToForm(line).name).toBe('Arroz')
    expect(readLineForm(line, { ...lineToForm(line), name: '  Arroz redondo ' })).toMatchObject({ ok: true, line: { alias: 'Arroz redondo' } })
    expect(readLineForm(line, { ...lineToForm(line), name: ' ' })).toMatchObject({ ok: true, line: { alias: null } })
    expect(readLineForm(line, { ...lineToForm(line), name: 'ARROZ 500G' })).toMatchObject({ ok: true, line: { alias: null } })
  })

  it('lee cantidad, contenido e importe con coma y una devolución en negativo', () => {
    const result = readLineForm(purchaseLine(), { name: '', quantity: '1,25', unit: 'kg', content: '', amount: '-3,10', review: true })
    expect(result).toEqual({ ok: true, line: purchaseLine({ quantity: 1.25, unit: 'kg', content: null, amountCents: -310,
      unitPriceCents: null, needsReview: true }) })
  })

  it('un artículo gratis (importe 0) se lee de vuelta', () => {
    const line = purchaseLine({ rawName: 'BOLSA', unit: 'ud', content: null, amountCents: 0, discountCents: 0 })
    expect(readLineForm(line, lineToForm(line))).toEqual({ ok: true, line })
    expect(readLineForm(line, { ...lineToForm(line), amount: '0' })).toEqual({ ok: true, line })
    expect(readLineForm(line, { ...lineToForm(line), amount: '-0,00' })).toEqual({ ok: true, line })
  })

  it('un importe vacío es un importe desconocido', () => {
    expect(readLineForm(purchaseLine(), { ...lineToForm(purchaseLine()), amount: '' })).toMatchObject({ ok: true, line: { amountCents: null } })
  })

  it('rechaza una cantidad o un contenido no válidos y un contenido en unidades', () => {
    const form = lineToForm(purchaseLine())
    expect(readLineForm(purchaseLine(), { ...form, quantity: '0' })).toEqual({ ok: false,
      errors: { quantity: 'Escribe una cantidad mayor que cero, con 6 decimales como mucho.' } })
    expect(readLineForm(purchaseLine(), { ...form, quantity: '1,1234567', content: 'x' })).toEqual({ ok: false, errors: {
      quantity: 'Escribe una cantidad mayor que cero, con 6 decimales como mucho.',
      content: 'Escribe el contenido del envase o déjalo vacío.' } })
    expect(readLineForm(purchaseLine(), { ...form, unit: 'ud', content: '500' })).toEqual({ ok: false,
      errors: { content: 'En unidades no hay contenido: elige g, kg, ml o l, o déjalo vacío.' } })
    expect(readLineForm(purchaseLine(), { ...form, amount: '4,5,0' })).toMatchObject({ ok: false, errors: { amount: expect.any(String) } })
  })
})

describe('readDetailForm', () => {
  it('devuelve el detalle con los ajustes intactos o los errores de cada artículo', () => {
    const detail = { lines: [purchaseLine(), purchaseLine({ rawName: 'PAN' })],
      adjustments: [{ label: 'Cupón', amountCents: -100, needsReview: false }] }
    const forms = detail.lines.map(lineToForm)
    expect(readDetailForm(detail, forms)).toEqual({ ok: true, detail })
    expect(readDetailForm(detail, [forms[0], { ...forms[1], quantity: '' }])).toEqual({ ok: false, errors: [{},
      { quantity: 'Escribe una cantidad mayor que cero, con 6 decimales como mucho.' }] })
  })
})
