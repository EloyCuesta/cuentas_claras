import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { addMonthsClamped, daysBetween, describeDue, parseISODate } from '../shared/common/dates.ts'
import { parseAmount } from '../shared/common/money.ts'
import { roundRatio } from '../shared/tickets/ticketArithmetic.ts'

/**
 * Ejemplos portables de reglas para BASE-01: entradas y resultados completos
 * en JSON, sin reloj, base de datos ni expectativas calculadas por el test.
 * El portado a C# podrá ejecutar el mismo corpus contra sus propias reglas.
 */

type RuleCase = { id: string; description: string; expected: unknown } & (
  | { operation: 'parseAmount'; input: { text: string } }
  | { operation: 'parseISODate'; input: { date: string } }
  | { operation: 'addMonthsClamped'; input: { date: string; months: number } }
  | { operation: 'daysBetween'; input: { from: string; to: string } }
  | { operation: 'describeDue'; input: { dueDate: string; today: string } }
  | { operation: 'roundRatio'; input: { numerator: number; denominator: number } }
)

const corpus = JSON.parse(readFileSync(new URL('../fixtures/migration/rules.json', import.meta.url), 'utf8')) as {
  format: string
  provenance: string
  cases: RuleCase[]
}

/** Selecciona la regla, sin normalizar ni corregir los datos o el resultado. */
function execute(test: RuleCase): unknown {
  switch (test.operation) {
    case 'parseAmount': return parseAmount(test.input.text)
    case 'parseISODate': return parseISODate(test.input.date)
    case 'addMonthsClamped': return addMonthsClamped(test.input.date, test.input.months)
    case 'daysBetween': return daysBetween(test.input.from, test.input.to)
    case 'describeDue': return describeDue(test.input.dueDate, test.input.today)
    case 'roundRatio': return roundRatio(test.input.numerator, test.input.denominator)
    default: throw new Error('El corpus contiene una operación de reglas desconocida')
  }
}

describe('reglas portables de migración', () => {
  it('identifica el corpus sintético y no pierde casos ni familias de reglas', () => {
    expect(corpus.format).toBe('cuentas-claras-rules-v1')
    expect(corpus.provenance).toContain('inventados')
    // 42 hasta que se retiró la Despensa: sus 15 casos y los 6 de líneas que cambiaban el inventario se fueron con ella.
    expect(corpus.cases).toHaveLength(21)
    expect(new Set(corpus.cases.map((test) => test.id)).size).toBe(corpus.cases.length)
    expect([...new Set(corpus.cases.map((test) => test.operation))].sort()).toEqual([
      'addMonthsClamped', 'daysBetween', 'describeDue', 'parseAmount', 'parseISODate', 'roundRatio',
    ].sort())
  })

  it.each(corpus.cases)('$id: $description', (test) => {
    expect(execute(test)).toEqual(test.expected)
  })
})
