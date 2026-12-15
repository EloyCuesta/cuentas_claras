import { imageInfo } from '../ocr/index.ts'
import { corpusJson } from './ticketRules.ts'

/**
 * Ejecutor del corpus de la lectura de tickets (fixtures/migration/rules-ticket-read.json, TIC-02), común al generador
 * (tests/generateTicketReadRules.ts) y a la prueba (tests/migrationTicketReadRules.test.ts). Fija lo que hace Express con el
 * cuerpo de POST /api/despensa/tickets/leer antes de leer nada: decodificar el base64 como Node, reconocer PNG y JPEG por su
 * cabecera, los límites y las franjas. Los bytes salen como { length, sha256 } (corpusJson), así que las huellas de las
 * imágenes de .NET se calculan sobre los mismos bytes. C# lo reproduce en backend/tests/CuentasClaras.Tests/TicketReadCorpusTests.cs.
 *
 * readTicketRequest era del adaptador HTTP de Express: desde RET-02 sus casos quedan fijos en el corpus y solo los comprueba C#.
 */

// oxlint-disable-next-line no-explicit-any
type Input = any

const OPERATIONS: Record<string, (input: Input) => unknown> = {
  // Buffer.from(texto, 'base64'): los bytes en hexadecimal.
  decodeBase64: (i) => Buffer.from(i.text as string, 'base64').toString('hex'),
  // ocr/imageInfo.ts con unos bytes en hexadecimal.
  imageInfo: (i) => imageInfo(Buffer.from(i.hex as string, 'hex')),
}

/** La del adaptador HTTP de Express: sus casos quedan fijos en el corpus y los comprueba solo C# (RET-02). */
export const FIXED_TICKET_READ_OPERATIONS = ['readTicketRequest']

export const TICKET_READ_OPERATIONS = [...Object.keys(OPERATIONS), ...FIXED_TICKET_READ_OPERATIONS].sort()

/** El resultado de TypeScript tal como lo guarda el corpus (ver corpusJson), o `{ throws: mensaje }`. */
export function runTicketReadRule(operation: string, input: unknown): unknown {
  if (FIXED_TICKET_READ_OPERATIONS.includes(operation)) throw new Error(`${operation} queda fija en el corpus: solo la comprueba C# (RET-02)`)
  const run = OPERATIONS[operation]
  if (!run) throw new Error(`Operación desconocida en el corpus de la lectura de tickets: ${operation}`)
  let result: unknown
  try {
    result = run(input)
  } catch (error) {
    return { throws: (error as Error).message }
  }
  return corpusJson(result)
}
