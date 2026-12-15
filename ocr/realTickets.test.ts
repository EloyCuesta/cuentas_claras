import { readFileSync } from 'node:fs'
import { afterAll, describe, expect, it } from 'vitest'
import { parseTicket } from '#shared/tickets/ticketParse.ts'
import { nameKey } from '#shared/tickets/ticketText.ts'
import { createTesseractReader } from './index.ts'

/**
 * El OCR real (Tesseract) con los tickets de fixtures/tickets/, todos INVENTADOS o sintéticos: lo que lee, interpretado
 * con parseTicket, da los importes del ticket o los deja marcados. Venían de las pruebas de tickets de Express (RET-04).
 */

const FIXTURE_PNG = readFileSync(new URL('../fixtures/tickets/ticket-lidl-ejemplo.png', import.meta.url))
const TRUTH = JSON.parse(readFileSync(new URL('../fixtures/tickets/ticket-lidl-ejemplo.json', import.meta.url), 'utf8')) as {
  totalCents: number
  lines: { rawName: string; amountCents: number }[]
}

describe('lector de tickets (OCR real)', () => {
  const reader = createTesseractReader()
  afterAll(() => reader.close())

  it('lee la captura del ticket de ejemplo: los importes suman el total', { timeout: 120_000 }, async () => {
    const pages = await reader.read([FIXTURE_PNG])
    const ticket = parseTicket(pages)
    // Tesseract da poca confianza a algún importe de esta imagen: la suma coincide, pero esas
    // líneas quedan por confirmar («pendiente») salvo que una multiplicación las compruebe.
    expect(['cuadra', 'pendiente']).toContain(ticket.check.status)
    expect(ticket.check.differenceCents).toBe(0)
    for (const line of ticket.lines.filter(l => l.flags.length)) {
      expect(line.weightKg === null && line.unitPriceCents === null, line.rawName).toBe(true)
      expect(line.evidence?.issues.length, line.rawName).toBeGreaterThan(0)
    }
    expect(ticket.totalCents).toBe(TRUTH.totalCents)
    expect(ticket.lines.map((l) => [l.rawName, l.amountCents])).toEqual(TRUTH.lines.map((l) => [l.rawName, l.amountCents]))
  })
})

describe('lector de tickets (OCR real) con el ticket sintético de Torrelavega', () => {
  const reader = createTesseractReader()
  afterAll(() => reader.close())
  const truth = JSON.parse(readFileSync(new URL('../fixtures/tickets/ticket-torrelavega-sintetico.json', import.meta.url), 'utf8')) as {
    totalCents: number; lines: { rawName: string; amountCents: number; quantity: number; unitPriceCents: number | null; weightKg: number | null }[]
  }
  it('lee multiplicaciones, pesos, IVA y publicidad sin aceptar ningún importe erróneo en silencio', { timeout: 120_000 }, async () => {
    // Imagen SINTÉTICA con las líneas del ticket real que aportó el usuario; no es su captura de Lidl Plus.
    const ticket = parseTicket(await reader.read([readFileSync(new URL('../fixtures/tickets/ticket-torrelavega-sintetico.png', import.meta.url))]))
    expect(ticket).toMatchObject({ totalCents: truth.totalCents, date: '2026-10-28', time: '19:24', paymentMethod: 'Lidl Pay' })
    expect(ticket.taxGroups?.map(g => g.code)).toEqual(['A', 'B', 'C'])
    expect(ticket.lines.map(l => l.rawName)).toEqual(truth.lines.map(l => l.rawName))
    truth.lines.forEach((real, i) => {
      const line = ticket.lines[i]
      expect([line.quantity, line.unitPriceCents, line.weightKg], real.rawName).toEqual([real.quantity, real.unitPriceCents, real.weightKg])
      if (line.amountCents !== real.amountCents) expect(line.flags.length, real.rawName).toBeGreaterThan(0)
    })
    // La publicidad de después («CHOCOLATE NEGRO 72% 1,29 B») no es una compra.
    expect(ticket.lines.some(l => /CHOCOLATE/.test(l.rawName))).toBe(false)
  })
})

describe('lector de tickets (OCR real) con la captura sintética de Lidl Plus con cupones', () => {
  const reader = createTesseractReader()
  afterAll(() => reader.close())
  const truth = JSON.parse(readFileSync(new URL('../fixtures/tickets/ticket-lidl-plus-cupones.json', import.meta.url), 'utf8')) as {
    date: string; time: string; totalCents: number; adjustments: number[]
    lines: { rawName: string; amountCents: number; quantity: number; unitPriceCents: number | null }[]
  }
  it('lee entre las barras del móvil, con los cupones en azul y la app detrás, sin aceptar ningún importe erróneo en silencio', { timeout: 120_000 }, async () => {
    // Imagen SINTÉTICA con las líneas de una captura de Lidl Plus que aportó el usuario; los datos de pago y de la tienda son inventados.
    const ticket = parseTicket(await reader.read([readFileSync(new URL('../fixtures/tickets/ticket-lidl-plus-cupones-sintetico.png', import.meta.url))]))
    expect(ticket).toMatchObject({ totalCents: truth.totalCents, date: truth.date, time: truth.time, paymentMethod: 'Tarjeta' })
    expect(['cuadra', 'pendiente']).toContain(ticket.check.status)
    expect(ticket.check.differenceCents).toBe(0)
    // Por la clave: el OCR puede perder el punto final de «TROPIF.».
    expect(ticket.lines.map(l => l.key)).toEqual(truth.lines.map(l => nameKey(l.rawName)))
    // Sin preparar la imagen como el navegador, la banda de importes se relee peor: lo que no sale
    // como en el ticket (cantidad, precio o importe) tiene que quedar marcado. Y como mucho una línea:
    // la 1.ª «INSTANT NOODLES» pierde «2 × 0,65» (el importe, 1,30, sí sale bien). Releerla con el margen
    // ajustado la arregla, pero estropea otras dos (FIX-02, docs/terminar-el-proyecto.md): se queda marcada.
    const differing = truth.lines.filter((real, i) => {
      const line = ticket.lines[i]
      const same = line.quantity === real.quantity && line.unitPriceCents === real.unitPriceCents && line.amountCents === real.amountCents
      if (!same) expect(line.flags.length, real.rawName).toBeGreaterThan(0)
      return !same
    })
    expect(differing.length, differing.map(l => l.rawName).join(', ')).toBeLessThanOrEqual(1)
    // Los PROMO LIDL PLUS, como ajustes o como descuento sugerido (y marcado) de su producto;
    // los cupones «GRATIS» y los puntos de la app no son compras.
    const promos = ticket.lines.filter(l => l.discountCents !== 0)
    for (const line of promos) expect(line.flags.length, line.rawName).toBeGreaterThan(0)
    expect([...ticket.adjustments.map(a => a.amountCents ?? Number.NaN), ...promos.map(l => -l.discountCents)].sort((a, b) => a - b))
      .toEqual([...truth.adjustments].sort((a, b) => a - b))
    expect(ticket.lines.some(l => /GRATIS|Puntos/i.test(l.rawName))).toBe(false)
    expect(ticket.taxGroups?.map(g => g.code)).toEqual(['B', 'C'])
  })
})
