import { createHash } from 'node:crypto'
import { isValidISODate, toISODate } from '../shared/common/dates.ts'
import { formatEuros } from '../shared/common/money.ts'
import { calculatedAmount, canApplyLine, lineProblems, roundRatio } from '../shared/tickets/ticketArithmetic.ts'
import { assessUnits, assessWeight, printedDigits, singleDigitEdit, singleEditVariants } from '../shared/tickets/ticketEvidence.ts'
import { suggestForTicket } from '../shared/tickets/ticketMatch.ts'
import { CHECK_LABELS, checkTaxGroups, checkTicket, endsProducts, linesFromText, mergePages, parseTicket, readTaxGroups } from '../shared/tickets/ticketParse.ts'
import { guessFrequency, nameKey, prettyName, similarity } from '../shared/tickets/ticketText.ts'
import { validateLineUpdate, validateTicketSave } from '../shared/tickets/ticketValidation.ts'

/**
 * Ejecutor del corpus de reglas de tickets (fixtures/migration/rules-tickets.json), común al
 * generador (tests/generateTicketRules.ts) y a la prueba (tests/migrationTicketRules.test.ts).
 * Cada operación llama a una función de shared/ tal cual, y su resultado se pasa a JSON con
 * corpusJson: así lo compara C# (backend/tests/CuentasClaras.Tests/TicketRulesCorpusTests.cs).
 *
 * Las operaciones de FIXED_TICKET_OPERATIONS eran del dominio de tickets de Express
 * (server/modules/tickets/domain). Desde RET-02 sus casos quedan fijos en el corpus: TypeScript
 * ya no los ejecuta y solo los comprueba C#, que es quien tiene esas reglas.
 */

/** Las entradas vienen del JSON del corpus: cada operación toma los campos de su función, sin completarlos. */
// oxlint-disable-next-line no-explicit-any
type Input = any

const sha256 = (parts: readonly (string | Uint8Array)[]) => {
  const hash = createHash('sha256')
  for (const part of parts) hash.update(part)
  return hash.digest('hex')
}

/** Un cuerpo de petición: `bodyJson` es el texto tal cual llegaría (JSON.parse), `body` ya es JSON y sin ninguno es undefined. */
const bodyOf = (input: Input): unknown => typeof input.bodyJson === 'string' ? JSON.parse(input.bodyJson) : input.body

const OPERATIONS: Record<string, (input: Input) => unknown> = {
  // shared/common
  formatEuros: (i) => formatEuros(i.cents, i.sign),
  isValidISODate: (i) => isValidISODate(i.value),
  toISODate: (i) => toISODate(i.year, i.month, i.day),
  // shared/tickets/ticketText.ts
  nameKey: (i) => nameKey(i.text),
  nameKeyEach: (i) => (i.texts as string[]).map(nameKey),
  similarity: (i) => similarity(i.a, i.b),
  prettyName: (i) => prettyName(i.raw),
  prettyNameEach: (i) => (i.texts as string[]).map(prettyName),
  guessFrequency: (i) => guessFrequency(i.raw),
  // shared/tickets/ticketArithmetic.ts
  roundRatio: (i) => roundRatio(i.numerator, i.denominator),
  calculatedAmount: (i) => calculatedAmount(i.line),
  lineProblems: (i) => lineProblems(i.line),
  canApplyLine: (i) => canApplyLine(i.line),
  // shared/tickets/ticketEvidence.ts
  singleDigitEdit: (i) => singleDigitEdit(i.read, i.expected),
  singleEditVariants: (i) => singleEditVariants(i.digits),
  printedDigits: (i) => printedDigits(i.cents),
  assessUnits: (i) => assessUnits(i.input),
  assessWeight: (i) => assessWeight(i.input),
  // shared/tickets/ticketParse.ts
  linesFromText: (i) => linesFromText(i.text),
  mergePages: (i) => mergePages(i.pages),
  parseTicket: (i) => parseTicket(i.pages),
  readTaxGroups: (i) => readTaxGroups(i.lines),
  checkTaxGroups: (i) => checkTaxGroups(i.lines, i.groups, i.adjustments),
  checkTicket: (i) => checkTicket(i.lines, i.totalCents, i.adjustments, i.options),
  endsProducts: (i) => endsProducts(i.text),
  checkLabels: () => CHECK_LABELS,
  // shared/tickets/ticketMatch.ts
  suggestForTicket: (i) => suggestForTicket(i.lines, i.aliases, i.items),
  // shared/tickets/ticketValidation.ts
  validateTicketSave: (i) => validateTicketSave(bodyOf(i)),
  validateLineUpdate: (i) => validateLineUpdate(bodyOf(i)),
}

/** Las del dominio de tickets de Express: sus casos quedan fijos en el corpus y los comprueba solo C# (RET-02). */
export const FIXED_TICKET_OPERATIONS = [
  'aliasStoreOf', 'fingerprintSource', 'imagesSource', 'lineReviewStatus', 'newItemUnit',
  'pastedTextSource', 'priceFromLines', 'purchasesFromLines', 'quantityFromLines',
]

/** Todas las operaciones del corpus: las que ejecuta TypeScript y las fijas. */
export const TICKET_OPERATIONS = [...Object.keys(OPERATIONS), ...FIXED_TICKET_OPERATIONS].sort()

/**
 * El resultado de TypeScript tal como lo guarda el corpus: el JSON de JSON.stringify (sin las
 * propiedades undefined), un Map como lista de pares en su orden, un Set como lista, unos bytes
 * como su longitud y su SHA-256, y un error como `{ throws: mensaje }`.
 */
export function runTicketRule(operation: string, input: unknown): unknown {
  if (FIXED_TICKET_OPERATIONS.includes(operation)) throw new Error(`${operation} queda fija en el corpus: solo la comprueba C# (RET-02)`)
  const run = OPERATIONS[operation]
  if (!run) throw new Error(`Operación desconocida en el corpus de tickets: ${operation}`)
  let result: unknown
  try {
    result = run(input)
  } catch (error) {
    return { throws: (error as Error).message }
  }
  return corpusJson(result)
}

export function corpusJson(value: unknown): unknown {
  const text = JSON.stringify(value, (_key, item: unknown) => {
    if (item instanceof Map) return [...item.entries()]
    if (item instanceof Set) return [...item]
    if (item instanceof Uint8Array) return { length: item.length, sha256: sha256([item]) }
    return item
  })
  return text === undefined ? null : JSON.parse(text)
}
