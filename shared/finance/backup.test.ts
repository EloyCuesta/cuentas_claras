import { describe, expect, it } from 'vitest'
import { categories, movement, NOW, rule } from '../testing/factories.ts'
import { parseBackup, serializeBackup } from './backup.ts'
import type { FinanceData } from './types.ts'

function sampleData(): FinanceData {
  const r = rule({ startDate: '2026-10-01', installments: 12 })
  return {
    categories: categories(),
    movements: [
      movement({ notes: 'Con "comillas"; y punto y coma' }),
      movement({
        recurringId: r.id,
        occurrenceDate: '2026-10-01',
        dueDate: '2026-10-01',
        status: 'pendiente',
        paidDate: null,
        installmentNumber: 1,
        categoryId: r.categoryId,
      }),
    ],
    recurring: [r],
  }
}

function backupWith(change: (json: { data: Record<string, unknown[]> }) => void): string {
  const json = JSON.parse(serializeBackup(sampleData(), NOW))
  change(json)
  return JSON.stringify(json)
}

describe('copia de seguridad JSON', () => {
  it('conserva el vínculo privado y admite la misma copia anterior sin vínculo', () => {
    const data = sampleData()
    const before = serializeBackup(data, NOW)
    const purchase = { importId: 'lectura', sourceFingerprint: 'ab'.repeat(32), storeName: 'Mi tienda' }
    data.movements[0].purchase = purchase
    const restored = parseBackup(serializeBackup(data, NOW))
    expect(restored).toMatchObject({ ok: true, data })
    const old = parseBackup(before)
    expect(old.ok).toBe(true)
    if (old.ok) expect(old.data.movements[0]).not.toHaveProperty('purchase')
  })

  it('conserva cantidades y descuentos privados y rechaza formatos imposibles', () => {
    const data = sampleData()
    const line = { rawName: 'Arroz', quantity: 2, content: 500, unit: 'g' as const, alias: null,
      unitPriceCents: 225, amountCents: 450, discountCents: 50, needsReview: false }
    data.movements[0].purchase = { importId: 'ticket', sourceFingerprint: 'ab'.repeat(32), storeName: 'A',
      detail: { lines: [line], adjustments: [] }, revision: 1 }
    expect(parseBackup(serializeBackup(data, NOW))).toMatchObject({ ok: true, data })
    line.quantity = -1
    expect(parseBackup(serializeBackup(data, NOW)).ok).toBe(false)
  })

  it('un detalle vacío y la revisión 0 son lo mismo que no tenerlos, como los guarda el servidor', () => {
    const data = sampleData()
    data.movements[0].purchase = { importId: 'ticket', sourceFingerprint: 'ab'.repeat(32), storeName: 'A',
      detail: { lines: [], adjustments: [] }, revision: 0 }
    const restored = parseBackup(serializeBackup(data, NOW))
    expect(restored.ok).toBe(true)
    if (restored.ok) {
      expect(restored.data.movements[0].purchase).toStrictEqual({ importId: 'ticket', sourceFingerprint: 'ab'.repeat(32), storeName: 'A' })
    }
  })

  it('rechaza un alias vacío, como la restricción de la base de datos', () => {
    const data = sampleData()
    const line = { rawName: 'Arroz', quantity: 1, content: null, unit: 'ud' as const, alias: ' ',
      unitPriceCents: null, amountCents: 100, discountCents: 0, needsReview: true }
    data.movements[0].purchase = { importId: 'ticket', sourceFingerprint: 'ab'.repeat(32), storeName: 'A',
      detail: { lines: [line], adjustments: [] } }
    expect(parseBackup(serializeBackup(data, NOW))).toStrictEqual({
      ok: false, error: 'Movimiento nº 1 · artículo 1: el campo «alias» está vacío.' })
  })

  it('exportar y restaurar conserva exactamente los datos', () => {
    const data = sampleData()
    const result = parseBackup(serializeBackup(data, NOW))
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.data).toEqual(data)
      expect(result.summary).toMatchObject({ movements: 2, recurring: 1, categories: data.categories.length })
    }
  })

  it.each([
    ['no es JSON', 'esto no es json', 'JSON válido'],
    ['es de otra aplicación', JSON.stringify({ app: 'otra', version: 1, data: {} }), 'no es una copia'],
    ['es de una versión futura', JSON.stringify({ app: 'cuentas-claras', version: 99, data: {} }), 'más nueva'],
  ])('rechaza un archivo que %s', (_, text, message) => {
    const result = parseBackup(text)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain(message)
  })

  it('rechaza importes con decimales (no son céntimos)', () => {
    const result = parseBackup(backupWith((json) => ((json.data.movements[0] as { amountCents: number }).amountCents = 12.5)))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain('Movimiento nº 1')
  })

  it('rechaza referencias a categorías que no existen', () => {
    const result = parseBackup(backupWith((json) => ((json.data.movements[0] as { categoryId: string }).categoryId = 'nada')))
    expect(result.ok).toBe(false)
  })

  it('rechaza ids y vencimientos duplicados', () => {
    const duplicatedId = parseBackup(backupWith((json) => json.data.movements.push({ ...(json.data.movements[0] as object) })))
    expect(duplicatedId.ok).toBe(false)
    const duplicatedOccurrence = parseBackup(
      backupWith((json) => json.data.movements.push({ ...(json.data.movements[1] as object), id: 'otro-id' })),
    )
    expect(duplicatedOccurrence.ok).toBe(false)
  })

  it('rechaza movimientos pendientes sin fecha prevista', () => {
    const result = parseBackup(backupWith((json) => ((json.data.movements[1] as { dueDate: null }).dueDate = null)))
    expect(result.ok).toBe(false)
  })
})
