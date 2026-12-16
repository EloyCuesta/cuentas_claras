import { readFileSync, writeFileSync } from 'node:fs'
import { linesFromText } from '../shared/tickets/ticketParse.ts'
import { nameKey } from '../shared/tickets/ticketText.ts'
import type { OcrLine } from '../shared/tickets/types.ts'
import { corpusJson, FIXED_TICKET_OPERATIONS, runTicketRule, TICKET_OPERATIONS } from './ticketRules.ts'

/**
 * Genera fixtures/migration/rules-tickets.json: las entradas de las reglas de tickets y lo que
 * devuelve TypeScript con ellas. Se ejecuta a mano, una vez, y el resultado se revisa:
 *
 *   npx tsx tests/generateTicketRules.ts             # compara con el corpus guardado y dice qué cambiaría
 *   npx tsx tests/generateTicketRules.ts --escribir  # lo reescribe
 *
 * Las pruebas (tests/migrationTicketRules.test.ts y la de C#) nunca lo regeneran. Cambiar una
 * regla de shared/tickets obliga a regenerarlo, revisar el diff y portar el cambio a C#
 * (backend/src/CuentasClaras.Domain/Tickets/).
 *
 * Los casos de FIXED_TICKET_OPERATIONS (el dominio de tickets de Express) quedan fijos desde RET-02:
 * su resultado se copia del corpus guardado, y su entrada tiene que seguir siendo la misma. Una
 * regla de esas se cambia en C# y a mano en el corpus.
 */

const FILE = new URL('../fixtures/migration/rules-tickets.json', import.meta.url)
const SAVED = new Map((JSON.parse(readFileSync(FILE, 'utf8')) as { cases: Case[] }).cases.map((c) => [c.id, c]))
const fixture = (path: string) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'))

interface Case { id: string; description: string; operation: string; input: unknown; expected: unknown }
const cases: Case[] = []

/** Guarda la entrada tal como la verá quien lea el JSON (sin undefined) y lo que devuelve TypeScript con ella. */
function add(id: string, description: string, operation: string, input: unknown = {}) {
  if (cases.some((c) => c.id === id)) throw new Error(`Id repetido: ${id}`)
  const clean = corpusJson(input)
  cases.push({ id, description, operation, input: clean, expected: FIXED_TICKET_OPERATIONS.includes(operation) ? fixedExpected(id, operation, clean) : runTicketRule(operation, structuredClone(clean)) })
}

/** El resultado guardado de un caso fijo, si su operación y su entrada no han cambiado. */
function fixedExpected(id: string, operation: string, input: unknown): unknown {
  const saved = SAVED.get(id)
  if (!saved || saved.operation !== operation || JSON.stringify(saved.input) !== JSON.stringify(input)) {
    throw new Error(`${id}: ${operation} queda fija desde RET-02; un caso nuevo o cambiado se escribe a mano en el corpus y se comprueba en C#`)
  }
  return saved.expected
}

// ---------------------------------------------------------------------------
// Ayudantes copiados de los tests de shared/tickets

const ocr = (...rows: (string | [string, string])[]): OcrLine[] =>
  rows.map((row) => (typeof row === 'string' ? { text: row, reread: null } : { text: row[0], reread: row[1] }))
const HEADER = ['LIDL SUPERMERCADOS S.A.U.', 'Calle del Ejemplo, 12', '39001Santander', 'NIF A00000000', 'EUR']
const FOOTER = ['FECHA: 24/10/26', 'HORA: 18:05:12']
/** ticketCases.test.ts */
const lidl = (...rows: (string | [string, string])[]): OcrLine[] => [...linesFromText('LIDL SUPERMERCADOS S.A.U.\nEUR'), ...ocr(...rows)]
const LIDL_FOOTER = ['Lidl Pay 0,00', 'FECHA: 28/10/26', 'HORA: 19:24:38']
const lidlPages = (...rows: (string | [string, string])[]) => [lidl(...rows, ...LIDL_FOOTER)]
/** ticketSafety.test.ts */
const safetyPages = (...lines: string[]) => [linesFromText(['LIDL', 'EUR', ...lines].join('\n'))]


// ---------------------------------------------------------------------------
// shared/common: lo que usan los tickets

const euros: [number, 'always'?][] = [[0], [1], [5], [99], [100], [990], [123456], [-123456], [-1], [100000000], [99999999999], [100, 'always'], [0, 'always'], [-5, 'always']]
for (const [cents, sign] of euros) {
  add(`euros-${cents}${sign ? '-siempre' : ''}`, 'formatEuros: separador de miles «.», coma, U+00A0 antes de € y U+2212 en negativos', 'formatEuros', { cents, sign })
}
const dates: [string, unknown][] = [
  ['valida', '2026-10-28'], ['bisiesto', '2024-02-29'], ['no-bisiesto', '2026-02-29'], ['salto-final', '2026-10-28\n'],
  ['antes-de-1900', '1899-12-31'], ['sin-ceros', '2026-1-28'], ['numero', 20261028], ['nula', null],
  ['cifras-anchas', '２０２６-10-28'], ['cifras-arabes', '2026-10-٢٨'], ['mes-13', '2026-13-01'],
]
for (const [id, value] of dates) add(`fecha-${id}`, 'isValidISODate: AAAA-MM-DD real; «$» de JS no admite un salto final y \\d solo es ASCII', 'isValidISODate', { value })
add('fecha-componer', 'toISODate rellena con ceros', 'toISODate', { year: 2026, month: 10, day: 5 })
add('fecha-componer-ano-corto', 'toISODate rellena el año a cuatro cifras', 'toISODate', { year: 26, month: 1, day: 5 })

// ---------------------------------------------------------------------------
// shared/tickets/ticketText.ts

for (const [id, text] of [
  ['tildes', 'Jamón serrano reser.'], ['enes', 'LASAÑA  BOLOÑESA'], ['vacio', ''], ['solo-signos', '¡¿!?·'],
  ['expansiones', 'ß ﬁ ﬀ ﬃ ﬆ ŉ ẚ \u212A \u212B'], ['sin-punto', 'ı ſ İ'], ['espacios-js', ' pan\uFEFFde\u0085molde '],
  ['ya-descompuesto', 'Jamo\u0301n'], ['sustituto-suelto', 'PAN\uD800DE'], ['astral', '𝐀PAN 𝟏𝟐'], ['digrafos', 'Ǆ ǅ ǆ ĳ'],
  ['cifras-otras', '٣ ３ 3'], ['griego', 'ΟΔΟΣ ΐ'],
] as const) add(`clave-${id}`, 'nameKey: NFD, sin marcas, mayúsculas de JS (que expanden) y solo A-Z 0-9', 'nameKey', { text })

// Todos los puntos de código cuya clave no es vacía: nameKey tiene que dar lo mismo carácter a carácter.
const keyed: string[] = []
for (let cp = 0; cp <= 0x10ffff; cp++) {
  if (cp >= 0xd800 && cp <= 0xdfff) continue
  const s = String.fromCodePoint(cp)
  if (nameKey(s) !== '') keyed.push(s)
}
add('clave-cada-caracter', `nameKey de cada uno de los ${keyed.length} puntos de código con clave no vacía`, 'nameKeyEach', { texts: keyed })

for (const [id, a, b] of [
  ['ocr-una-letra', 'FTLETE DE PECHUGA', 'FILETE DE PECHUGA'], ['distintos', 'PIZZA BARBACOA', 'PIZZA JAMON Y QUESO'], ['iguales', 'LECHE', 'LECHE'],
  ['ocr-pizza', 'PTZZA BARBACOA', 'PIZZA BARBACOA'], ['vacios', '', ''], ['uno-vacio', 'PAN', ''], ['orden', 'PECHUGA FILETE', 'FILETE PECHUGA'],
  ['expansion', 'STRAßE', 'STRASSE'], ['letra-sola', 'A', 'B'], ['tildes', 'Plátano', 'PLATANO'],
] as const) add(`parecido-${id}`, 'similarity: el mayor entre distancia de edición y Dice', 'similarity', { a, b })

// Cada punto de código que cambia con mayúsculas o minúsculas: ticketParse.ts pone el nombre de la tienda con
// toLocaleLowerCase('es'), y JsCase tiene que dar lo mismo carácter a carácter (antes lo comprobaba prettyNameEach).
const cased: string[] = []
for (let cp = 0; cp <= 0x10ffff; cp++) {
  if (cp >= 0xd800 && cp <= 0xdfff) continue
  const s = String.fromCodePoint(cp)
  if (s.toUpperCase() !== s || s.toLowerCase() !== s) cased.push(s)
}
add('minusculas-cada-caracter', `toLocaleLowerCase('es') de cada uno de los ${cased.length} puntos de código que cambian con mayúsculas o minúsculas`, 'toLocaleLowerCaseEach', { texts: cased })

// ---------------------------------------------------------------------------
// shared/tickets/ticketArithmetic.ts

for (const [id, numerator, denominator] of [
  ['peso-lomo', 544 * 675, 1000], ['peso-pechuga', 547 * 758, 1000], ['mitad', 5, 2], ['mitad-negativa', -5, 2],
  ['cero', 0, 7], ['menos-cero', -1, 1000], ['mitad-1000', 2500, 1000], ['mitad-negativa-1000', -3500, 1000],
  ['maximo-seguro', 2 ** 53 - 1, 1], ['maximo-seguro-par', 2 ** 53 - 1, 2], ['dos-maximos', 2 ** 53 - 1, 2 ** 53 - 1],
  ['no-seguro', 2 ** 53, 1], ['no-seguro-negativo', -(2 ** 53), 1], ['denominador-no-seguro', 1, 2 ** 53],
  ['denominador-cero', 1, 0], ['denominador-negativo', 1, -2], ['decimal', 1.5, 2], ['denominador-decimal', 3, 2.5],
] as const) add(`redondeo-${id}`, 'roundRatio: mitades lejos de cero y error si un operando no es un entero seguro de JS', 'roundRatio', { numerator, denominator })

// ---------------------------------------------------------------------------
// shared/tickets/ticketEvidence.ts (casos de ticketEvidence.test.ts y trampas)

for (const [read, expected] of [
  ['9290', '990'], ['7920', '790'], ['508', '568'], ['99', '990'], ['909', '990'], ['464', '415'], ['990', '990'], ['9a0', '990'],
  ['٣', '3'], ['', ''], ['', '5'], ['12', '21'], ['1234', '1243'], ['1234', '2134'], ['1324', '1234'], ['0', '00'],
] as const) add(`un-error-${read || 'vacio'}-${expected || 'vacio'}`, 'singleDigitEdit: un solo error de una cifra (\\d solo ASCII)', 'singleDigitEdit', { read, expected })
for (const digits of ['495', '0', '', '00', '0544', '990']) {
  add(`variantes-${digits || 'vacio'}`, 'singleEditVariants: en orden de inserción (decide qué alternativa se cita primero)', 'singleEditVariants', { digits })
}
for (const cents of [990, 95, -178, 0, 5, 100000, -5]) add(`cifras-${cents}`, 'printedDigits: las cifras como se imprimen', 'printedDigits', { cents })

const reading = (cents: number, rawDigits?: string, malformed = false) => ({ cents, rawDigits: rawDigits ?? `${Math.floor(Math.abs(cents) / 100)}${String(Math.abs(cents) % 100).padStart(2, '0')}`, malformed })
const one = (r: ReturnType<typeof reading>) => ({ recognized: r, readings: [r], inputsStable: false, amountStable: false })
for (const [id, input] of [
  ['coherente', { ...one(reading(990)), unitCents: 495, quantity: 2 }],
  ['cifra-de-mas', { ...one(reading(9290)), unitCents: 495, quantity: 2 }],
  ['ambiguo', { ...one(reading(508)), unitCents: 284, quantity: 2 }],
  ['segunda-lectura', { recognized: reading(508), readings: [reading(508), reading(568)], inputsStable: true, amountStable: false, unitCents: 284, quantity: 2 }],
  ['confianza', { ...one(reading(508)), unitCents: 284, quantity: 2, confidence: { amount: 55, inputs: 93 } }],
  ['inestable', { recognized: reading(792, '7920', true), readings: [reading(792, '7920', true), reading(720)], inputsStable: true, amountStable: false, unitCents: 395, quantity: 2 }],
  ['precio-mal-leido', { ...one(reading(990)), unitCents: 435, quantity: 2 }],
  ['cantidad-mal-leida', { ...one(reading(1485)), unitCents: 495, quantity: 2 }],
  ['varios-errores', { ...one(reading(1234)), unitCents: 495, quantity: 2 }],
  ['devolucion', { ...one(reading(-178)), unitCents: 89, quantity: 2 }],
  ['devolucion-mal', { ...one(reading(-1780)), unitCents: 89, quantity: 2 }],
  ['importe-cero', { ...one(reading(0)), unitCents: 89, quantity: 2 }],
  ['deformado-impreso', { recognized: { ...reading(792, '7920', true), printed: '7,920' }, readings: [{ ...reading(792, '7920', true), printed: '7,920' }], inputsStable: false, amountStable: false, unitCents: 395, quantity: 2 }],
  ['estable-importe', { recognized: reading(990), readings: [reading(990), reading(990)], inputsStable: false, amountStable: true, unitCents: 435, quantity: 2 }],
  ['confianza-mitades', { ...one(reading(508)), unitCents: 284, quantity: 2, confidence: { amount: 84.5, inputs: 99.5 } }],
  ['confianza-importe', { ...one(reading(990)), unitCents: 435, quantity: 2, confidence: { amount: 98.5, inputs: 2.5 } }],
  ['confianza-negativa', { ...one(reading(508)), unitCents: 284, quantity: 2, confidence: { amount: -2.5, inputs: 90 } }],
  ['confianza-negativa-impar', { ...one(reading(508)), unitCents: 284, quantity: 2, confidence: { amount: -3.5, inputs: 90 } }],
] as const) add(`unidades-${id}`, 'assessUnits: qué cifra de precio × cantidad está mal leída', 'assessUnits', { input })
for (const [id, input] of [
  ['coherente', { ...one(reading(367)), grams: 544, pricePerKgCents: 675 }],
  ['intercambiadas', { ...one(reading(376)), grams: 544, pricePerKgCents: 675 }],
  ['ambiguo', { ...one(reading(464)), grams: 547, pricePerKgCents: 758, inputsStable: true }],
  ['orden-de-variantes', { ...one(reading(55)), grams: 544, pricePerKgCents: 100 }],
  ['orden-precio', { ...one(reading(600)), grams: 1000, pricePerKgCents: 500 }],
  ['gramos-grandes', { ...one(reading(1)), grams: 1234567, pricePerKgCents: 1 }],
  ['gramos-pocos', { ...one(reading(9)), grams: 5, pricePerKgCents: 1000 }],
  ['gramos-negativos', { ...one(reading(-9)), grams: -5, pricePerKgCents: 1000 }],
  ['devolucion', { ...one(reading(-367)), grams: 544, pricePerKgCents: 675 }],
] as const) add(`peso-${id}`, 'assessWeight: qué cifra de peso × precio por kilo está mal leída (toFixed(3) a mano)', 'assessWeight', { input })

// ---------------------------------------------------------------------------
// shared/tickets/ticketParse.ts: fixtures de fixtures/tickets/

add('ticket-lidl-ejemplo', 'parseTicket: lo que leyó el OCR del ticket inventado (ticket-lidl-ejemplo.ocr.json)', 'parseTicket', { pages: [fixture('fixtures/tickets/ticket-lidl-ejemplo.ocr.json')] })
for (const name of ['ejemplo-franja-navegador', 'torrelavega-400px', 'torrelavega-foto-800', 'torrelavega-foto-1600-mejorada']) {
  add(`ocr-real-${name}`, `parseTicket: OCR real de una imagen sintética (ocr-real/${name}.json)`, 'parseTicket', { pages: [fixture(`fixtures/tickets/ocr-real/${name}.json`).lines] })
}
add('ocr-real-lidl-plus-captura-422px', 'parseTicket: OCR real de una captura de Lidl Plus que aportó el usuario, en dos franjas con palabras y posiciones (ocr-real/lidl-plus-captura-422px.json)', 'parseTicket', { pages: fixture('fixtures/tickets/ocr-real/lidl-plus-captura-422px.json').pages })
for (const fixtureCase of fixture('fixtures/tickets/ticket-cases.json') as { id: string; text: string }[]) {
  add(`caso-${fixtureCase.id}`, `parseTicket: ticket-cases.json, ${fixtureCase.id}`, 'parseTicket', { pages: [linesFromText(fixtureCase.text)] })
  add(`texto-${fixtureCase.id}`, `linesFromText: ticket-cases.json, ${fixtureCase.id}`, 'linesFromText', { text: fixtureCase.text })
}

// ticketParse.test.ts
const torrelavega = [ocr(...HEADER,
  ['CHOCO SHELLS                        1,79 B', '1,725'],
  ['PECHUGA DE POLLO                    3,79B', '3,73 5'],
  ['ACEITUNAS VERDES ANC                3,29 B', '2,23 B'],
  ['BURGER CERDO Y VACU. 3,95x   2     7,920 B', '3, 95Xx 2 7,20 B'],
  ['HUEVOS MEDIANOS M     2,84X   2     5,08 A', '2 ,84X 2 5,08 A'],
  ['PATATA NUEVA 5 KG     4,95X 2     92,90 A', '4, 95Xx 2 92,390 A'],
  'TOTAL 32,35', ...FOOTER)]
const parseTests: [string, string, OcrLine[][]][] = [
  ['torrelavega-dos-lecturas', 'lecturas reales de un ticket de Torrelavega (28/10/26)', torrelavega],
  ['segunda-lectura', 'usa la segunda lectura cuando la primera se equivoca', [ocr(...HEADER,
    ['PIZZA FAMI JAM Y QUE                32D', '3,75 6'], ['FRUTA Y LECHE MEDIT.                T::19::6', '1,15C'],
    ['MANDARINA NACIONAL                  1,839 A', '1,89 A'], ['PAPEL HIGIÉNICO 12R                 3,75 €', '12 3,75 C'],
    'TOTAL                                 10,54', ...FOOTER)]],
  ['multiplicacion-corrige', 'cantidad × precio y peso × precio por kilo corrigen un importe', [ocr(...HEADER,
    ['BURGER CERDO Y VACU. 3,95x   2     7,20 8', '3,95 2 7,20 8'], ['LASAÑA 5 QUESOS       2:79X 2     5,50 B', '2,75 2 5,50 B'],
    ['FILETE DE PECHUGA                   4,64 B', '4,64 B'], ['0,547 kg x 7,58 EUR/ke', '0,547 kg x 7,58 EUR/kg'],
    'TOTAL                                 17,55', ...FOOTER)]],
  ['desc-y-promo', 'Desc. al artículo y la promoción como ajuste', [ocr(...HEADER,
    ['PECHUGA DE POLLO                    3,79 B', '3,79 B'], ['Desc,                          -0,60', '-0,60'],
    ['COOKIES PEPITAS CHOC                1,29 B', '1,29 B'], 'PROMO LIDL PLUS               -0, 14',
    'TOTAL                                  4,34', ...FOOTER)]],
  ['ilegible-sin-evidencia', 'un importe ilegible no se despeja del total', [ocr(...HEADER,
    ['ARROZ LARGO                         1,09 A', '1,09 A'], ['COOKIES PEPITAS CHOC                1-29:B', '1,2398'],
    'TOTAL                                  2,38', ...FOOTER)]],
  ['no-cambia-cifra', 'no cambia una cifra para explicar el total', [ocr(...HEADER, ['RULO DE CABRA                       2,23 A', '2,23 A'], ['DÁTIL SIN HUESO 1,25 A', '1,25 A'], 'TOTAL 3,54', ...FOOTER)]],
  ['no-cuadra', 'si no cuadra, lo dice', [ocr(...HEADER,
    ['PIZZA JAMON Y QUESO                 2,33 B', '2,3 8'], ['RULO DE CABRA                       2,23 A', '2,23 A'],
    'NOCILLA                             4,45 B', 'TOTAL                                  9,12', ...FOOTER)]],
  ['dos-ilegibles', 'dos ilegibles, ninguno deducido', [ocr(...HEADER, ['PAN 1-29:B', '?'], ['SAL 9;9;9', '?'], 'TOTAL 2,00')]],
  ['devolucion', 'una devolución resta', [ocr(...HEADER, 'LECHE ENTERA 0,89 A', 'LECHE ENTERA -0,89 A', 'PAN 1,00 A', 'TOTAL 1,00', ...FOOTER)]],
  ['sin-total', 'sin total no está bien', [ocr(...HEADER, 'PAN 1,00 A')]],
  ['otra-tienda', 'ticket genérico con la cantidad delante', [linesFromText(['MERCADONA, S.A.', 'C/ EJEMPLO, 1', '28/10/2026 19:24  OP: 123456',
    'Descripción          P. Unit  Importe', '1 PAN BARRA                     0,60', '2 YOGUR GRIEGO           1,20   2,40',
    '1 PLATANO                       1,95', 'TOTAL (€)                       4,95', 'TARJETA BANCARIA                4,95'].join('\n'))]],
]
for (const [id, description, pages] of parseTests) add(`analisis-${id}`, `parseTicket (ticketParse.test.ts): ${description}`, 'parseTicket', { pages })

add('unir-solape', 'mergePages quita el solape entre capturas', 'mergePages', { pages: [ocr('EUR', 'PAN 1,00 A', 'LECHE 0,89 A', 'HUEVOS 2,10 A'), ocr('LECHE 0,89 A', 'HUEVOS 2,10 A', 'SAL 0,40 A', 'TOTAL 4,39')] })
add('unir-repetido', 'mergePages no confunde un producto repetido con el solape', 'mergePages', { pages: [ocr('EUR', 'FIDEOS 0,65 B'), ocr('FIDEOS 0,65 B', 'TOTAL 1,30')] })
add('comprobar-cuadra', 'checkTicket tras corregir importes', 'checkTicket', { lines: [{ amountCents: 100, discountCents: 10 }, { amountCents: 50, discountCents: 0 }], totalCents: 140 })
add('comprobar-incompleto', 'checkTicket con un importe ilegible', 'checkTicket', { lines: [{ amountCents: null, discountCents: 0 }], totalCents: 140 })
add('comprobar-pendiente', 'checkTicket con una línea pendiente', 'checkTicket', { lines: [{ amountCents: 140, discountCents: 0, pending: true }], totalCents: 140 })
add('comprobar-sin-total', 'checkTicket sin total', 'checkTicket', { lines: [{ amountCents: 140, discountCents: 0 }], totalCents: null })
add('comprobar-ajustes', 'checkTicket con ajustes, uno sin importe, e incompleto por tamaño', 'checkTicket', {
  lines: [{ amountCents: 140, discountCents: 0 }], totalCents: 130, adjustments: [{ amountCents: -10 }, { amountCents: null }], options: { incomplete: true } })
add('comprobar-no-cuadra', 'checkTicket con diferencia', 'checkTicket', { lines: [{ amountCents: 140, discountCents: 5 }], totalCents: 140, adjustments: [{ amountCents: -10 }] })
add('etiquetas', 'CHECK_LABELS', 'checkLabels')

// ticketCases.test.ts
const multipliers = [
  'BURGER CERDO Y VACU. 3,95x 2 7,90 B', 'HUEVOS MEDIANOS M   2,84X 2 5,68 A', 'PATATA NUEVA 5 KG   4,95X 2 9,90 A',
  'LASAÑA 5 QUESOS 2,75 × 2 5,50 B', 'BURGER 3,95 * 2 7,90 B', 'BURGER 3,95Xx 2 7,90 B', 'PATATA NUEVA 5 KG 4,95x2 9,90 A',
]
multipliers.forEach((text, i) => add(`casos-1-multiplicador-${i + 1}`, `parseTicket (ticketCases 1): ${text}`, 'parseTicket', { pages: lidlPages(text) }))
const caseParses: [string, string, OcrLine[][]][] = [
  ['2-peso', 'peso × precio por kilo', lidlPages('LOMO ADOBADO 3,67 B', '0,544 kg x 6,75 EUR/kg', 'FILETE DE PECHUGA 4,15 B', '0,547 kg x 7,58 EUR/kg', 'TOTAL 7,82')],
  ['2-peso-intercambiado', 'importe de peso con dos cifras intercambiadas', lidlPages('LOMO ADOBADO 3,76 B', '0,544 kg x 6,75 EUR/kg', 'TOTAL 3,67')],
  ['3-cifra-de-mas', '«9,90» leído «92,90»', lidlPages('PATATA NUEVA 5 KG   4,95X   2   92,90 A', 'TOTAL 9,90')],
  ['3-otras-cifras', '«7,920» y «5,08» con segunda lectura', lidlPages('BURGER CERDO Y VACU. 3,95Xx 2 7,920 B', ['HUEVOS MEDIANOS M   2 ,84X 2 5,08 A', '2,84X 2 5,68 A'], 'TOTAL 13,58')],
  ['3-precio-dudoso', 'precio unitario también dudoso', lidlPages('HUEVOS MEDIANOS M   2 ,84X 2 5,08 A', 'TOTAL 5,68')],
  ['4-relectura', '«3,79B» con relectura «3,73 5»', lidlPages(['PECHUGA DE POLLO 3,79B', '3,73 5'], 'TOTAL 3,79')],
  ['4-iva-como-cifra', 'solo «3,73 5»', lidlPages('PECHUGA DE POLLO 3,73 5', 'TOTAL 3,73')],
  ['4-letras', 'letras en un importe', lidlPages('PAN 1,O9 A', 'SAL I,29 B', 'LECHE 3,79B', 'AGUA 1,5l 0,45 A', 'BOLSA 3,7B', 'TOTAL 0,00')],
  ['4-iva-pegado', '«1,798» y «2,992 A»', lidlPages('CHOCO SHELLS 1,798', 'HUEVOS 2,992 A', 'TOTAL 4,78')],
  ['5-sin-multiplicacion', 'no se inventa el importe', lidlPages('ARROZ LARGO 1,09 A', 'COOKIES PEPITAS CHOC 1-29:B', 'TOTAL 2,38')],
  ['5-deducido', 'precio × cantidad legibles', lidlPages('PATATA NUEVA 5 KG 4,95X 2 9,?0 A', 'TOTAL 9,90')],
  ['5-relectura-sin-coma', '«3,72B» y «2795»', lidlPages(['PECHUGA DE POLLO 3,72B', '2795'], 'TOTAL 3,72')],
  ['6-repetidos', 'dos líneas iguales son dos compras', lidlPages('LECHE ENTERA 0,89 A', 'LECHE ENTERA 0,89 A', 'TOTAL 1,78')],
  ['7-descuentos', 'Desc. y PROMO LIDL PLUS', lidlPages('PECHUGA DE POLLO 5,27 B', '0,684 kg x 7,70 EUR/kg', 'Desc. -0,53', 'CAFÉ MOLIDO NATURAL 3,29 B', 'PROMO LIDL PLUS -0,33', 'TOTAL 7,70')],
  ['8-cupon', 'un cupón no se reparte', lidlPages('PAN 1,00 A', 'LECHE 1,00 A', 'CUPON LIDL PLUS -0,50', 'TOTAL 1,50')],
  ['9-publicidad', 'ofertas y puntos después del ticket', [lidl('PAN 1,00 A', 'TOTAL 1,00', 'Lidl Pay 1,00', 'FECHA: 28/10/26', 'Ofertas Lidl Plus', 'CHOCOLATE NEGRO 72% 1,29 B', '-20% Yogures naturales', 'Puntos Lidl Plus: 150', 'Compra realizada en', 'Torrelavega 2,00 A')]],
  ['9-publicidad-sin-total', 'la publicidad cierra la lista', [lidl('PAN 1,00 A', 'Ofertas Lidl Plus', 'CHOCOLATE 2,99 B')]],
  ['10-recortado', 'sin final del ticket', [lidl('PAN 1,00 A', 'LECHE 0,89 A')]],
  ['11-devoluciones', 'devoluciones, también con multiplicación', lidlPages('LECHE ENTERA 0,89 A', 'LECHE ENTERA -0,89 A', 'YOGUR 0,55x 2 -1,10 A', 'PAN 2,10 A', 'TOTAL 1,00')],
  ['11-devolucion-sola', 'una devolución sola', lidlPages('LECHE ENTERA -0,89 A', 'TOTAL -0,89')],
  ['12-diferencia', 'diferencia con el total', lidlPages('RULO DE CABRA 2,23 A', 'DATIL SIN HUESO 1,25 A', 'TOTAL 3,54')],
  ['13-compensados', 'dos lecturas dudosas que se compensan', lidlPages(['PAN 1,00 A', '1,10 A'], ['SAL 1,00 A', '0,90 A'], 'TOTAL 2,00')],
  ['13-desglose-iva', 'el desglose de IVA descubre dos errores', [lidl('PAN 1,00 A', 'LECHE 1,00 B', 'TOTAL 2,00', 'Lidl Pay 2,00', 'IVA% BASE CUOTA TOTAL', 'A 4% 1,15 0,05 1,20', 'B 10% 0,73 0,07 0,80', 'FECHA: 28/10/26')]],
  ['14-poca-nitidez', 'muchas líneas con poca confianza', [[...linesFromText('LIDL\nEUR'), ...['PAN 1,00 A', 'SAL 0,40 A', 'LECHE 0,89 A'].map(text => ({ text, reread: null, confidence: 40 })), ...linesFromText('TOTAL 2,29')]]],
]
for (const [id, description, pages] of caseParses) add(`casos-${id}`, `parseTicket (ticketCases): ${description}`, 'parseTicket', { pages })
const longRows = Array.from({ length: 200 }, (_, i) => `PRODUCTO ${String.fromCharCode(65 + (i % 26))}${i} 1,${String(i % 100).padStart(2, '0')} A`)
const longTotal = longRows.reduce((sum, _, i) => sum + 100 + (i % 100), 0)
add('casos-10-largo', 'parseTicket (ticketCases 10): 200 líneas que cuadran', 'parseTicket', { pages: lidlPages(...longRows, `TOTAL ${Math.floor(longTotal / 100)},${String(longTotal % 100).padStart(2, '0')}`) })
add('casos-10-demasiado-largo', 'parseTicket (ticketCases 10): más de 300 líneas', 'parseTicket', { pages: lidlPages(...Array.from({ length: 305 }, (_, i) => `PRODUCTO N${i} 1,00 A`), 'TOTAL 305,00') })
const at = (text: string, y: number, segmentIndex: number): OcrLine => ({ text, reread: null, confidence: 90,
  source: { imageIndex: 0, segmentIndex, width: 1300, height: 8000, box: { x0: 100, x1: 1200, y0: y, y1: y + 30 } } })
add('casos-6-franjas', 'mergePages (ticketCases 6): en franjas de una imagen solo se quita lo que coincide en posición', 'mergePages', { pages: [
  [at('EUR', 100, 0), at('LECHE ENTERA 0,89 A', 3900, 0), at('LECHE ENTERA 0,89 A', 4000, 0)],
  [at('LECHE ENTERA 0,89 A', 4000, 1), at('LECHE ENTERA 0,89 A', 4100, 1), at('TOTAL 2,67', 4200, 1)]] })
add('casos-6-franjas-confianza', 'mergePages: en un solape por posición se queda la lectura con más confianza', 'mergePages', { pages: [
  [at('EUR', 100, 0), { ...at('LECHE ENTERA 0,89 A', 4000, 0), confidence: 70 }],
  [{ ...at('LECHE ENTERA 0,88 A', 4002.5, 1), confidence: 95 }, { ...at('PAN 1,00 A', 4050, 1), confidence: 80 }, at('TOTAL 1,89', 4200, 1)]] })
add('casos-6-franjas-ticket', 'parseTicket con franjas que se solapan', 'parseTicket', { pages: [
  [at('LIDL', 50, 0), at('EUR', 100, 0), at('LECHE ENTERA 0,89 A', 3900, 0), at('LECHE ENTERA 0,89 A', 4000, 0)],
  [at('LECHE ENTERA 0,89 A', 4000, 1), at('LECHE ENTERA 0,89 A', 4100, 1), at('TOTAL 2,67', 4200, 1)]] })
add('casos-13-desglose-incoherente', 'readTaxGroups (ticketCases 13): un desglose incoherente no se usa', 'readTaxGroups', { lines: linesFromText('A 4% 1,00 0,50\nB 10% 2,00 0,20 9,99') })
add('casos-13-desglose-coherente', 'readTaxGroups: base, cuota y total, y la letra repetida «Cc»', 'readTaxGroups', { lines: linesFromText('IVA A 4% 1,15 0,05 1,20\nCc 21% 10,00 2,10\nB 10,5% 10,00 1,05 11,05\nA 4% 9,00 0,36') })
add('casos-13-iva-sin-grupos', 'checkTaxGroups (ticketCases 13) sin grupos', 'checkTaxGroups', { lines: [{ amountCents: 100, discountCents: 0, taxCode: 'A' }], groups: [], adjustments: [] })
add('casos-13-iva-con-grupos', 'checkTaxGroups con grupos, una diferencia y un ajuste a cero', 'checkTaxGroups', {
  lines: [{ amountCents: 100, discountCents: 0, taxCode: 'A' }, { amountCents: 100, discountCents: 10, taxCode: 'B' }, { amountCents: 50, discountCents: 0, taxCode: 'B' }],
  groups: [{ code: 'A', rateBasisPoints: 400, baseCents: 115, taxCents: 5, grossCents: 120 }, { code: 'B', rateBasisPoints: 1000, baseCents: 127, taxCents: 13, grossCents: 140 }],
  adjustments: [{ amountCents: 0 }] })
add('casos-13-iva-no-concluyente', 'checkTaxGroups no concluyente: una línea sin letra y otra sin importe', 'checkTaxGroups', {
  lines: [{ amountCents: 100, discountCents: 0, taxCode: null }, { amountCents: null, discountCents: 0, taxCode: 'A' }],
  groups: [{ code: 'A', rateBasisPoints: 400, baseCents: 115, taxCents: 5, grossCents: 120 }] })
for (const name of ['torrelavega-400px']) {
  add(`casos-14-${name}`, 'mergePages del OCR real (sin solape)', 'mergePages', { pages: [fixture(`fixtures/tickets/ocr-real/${name}.json`).lines] })
}

// ticketSafety.test.ts
const safety: [string, string, OcrLine[][]][] = [
  ['no-cuadra', 'no cambia una cifra para cuadrar', safetyPages('RULO DE CABRA 2,23 A', 'DATIL SIN HUESO 1,25 A', 'TOTAL 3,54')],
  ['ilegible', 'no inventa el único ilegible', safetyPages('ARROZ 1,09 A', 'COOKIES ???', 'TOTAL 2,38')],
  ['pago-sin-total', 'cierra productos al llegar al pago', safetyPages('PAN 1,00 A', 'Lidl Pay 1,00', 'FECHA: 28/10/26', 'HORA: 19:24:38', 'IVA BASE CUOTA', 'A 4% 0,96 0,04', 'Ofertas Lidl Plus', 'CHOCOLATE 2,99 B', 'Puntos Lidl 250')],
  ['cupon', 'conserva un cupón general', safetyPages('PAN 1,00 A', 'LECHE 1,00 A', 'CUPON COMPRA -0,50', 'TOTAL 1,50')],
  ['total-cero', 'admite total cero', safetyPages('LECHE 0,00 A', 'TOTAL 0,00')],
  ['total-devolucion', 'admite devolución', safetyPages('LECHE -0,89 A', 'TOTAL -0,89')],
  ['compensados', 'conserva las dudas aunque se compensen', [[...linesFromText('LIDL\nEUR'), { text: 'PAN 1,00 A', reread: '1,10 A' }, { text: 'SAL 1,00 A', reread: '0,90 A' }, ...linesFromText('TOTAL 2,00')]]],
]
for (const [id, description, pages] of safety) add(`seguridad-${id}`, `parseTicket (ticketSafety): ${description}`, 'parseTicket', { pages })
add('seguridad-solape-ambiguo', 'mergePages (ticketSafety): no elimina dos artículos repetidos', 'mergePages', { pages: [['EUR', 'LECHE 1,00 A', 'LECHE 1,00 A'], ['LECHE 1,00 A', 'LECHE 1,00 A', 'TOTAL 4,00']].map(p => linesFromText(p.join('\n'))) })
add('seguridad-solape-ambiguo-ticket', 'parseTicket: el solape ambiguo se avisa', 'parseTicket', { pages: [['LIDL', 'EUR', 'LECHE 1,00 A', 'LECHE 1,00 A'], ['LECHE 1,00 A', 'LECHE 1,00 A', 'TOTAL 4,00']].map(p => linesFromText(p.join('\n'))) })

// ticketSafety.test.ts: los errores silenciosos medidos con tickets de Lidl Plus (tickets-lidl-plus, fase 3).
const lidlPlus = (...rows: (string | OcrLine)[]): OcrLine[][] => [[...linesFromText('LIDL SUPERMERCADOS S.A.U.\nEUR'),
  ...rows.map(row => (typeof row === 'string' ? { text: row, reread: null } : row)), ...linesFromText('TOTAL 9,99\nFECHA: 28/10/26')]]
const boxAt = (x0: number, y0: number, x1: number) => ({ imageIndex: 0, segmentIndex: 0, width: 900, height: 2000, box: { x0, y0, x1, y1: y0 + 26 } })
const lidlPlusCases: [string, string, OcrLine[][]][] = [
  ['x-pegada', '4a: «2,75X» es un precio unitario sin cantidad, no un importe', lidlPlus({ text: 'LASAÑA 5 QUESOS      2,75X', reread: '2,75X' })],
  ['sin-coma-nombre', '4b: «100» de la relectura sale de «SERVILLETAS 100U»', lidlPlus({ text: 'SERVILLETAS 100U', reread: '100' })],
  ['sin-coma-nombre-2', '4b: «2506» de la relectura sale de «MANTEQUILLA 250G»', lidlPlus({ text: 'MANTEQUILLA 250G', reread: '2506' })],
  ['sin-coma', '4b: un importe sin coma nunca es fiable', lidlPlus({ text: 'DESODORANTE SPRAY                   2525 €', reread: '2525 C' })],
  ['sin-coma-nombre-corto', '4e: «149» no sale del «1» de «LECHE ENTERA 1L»: cuenta y frena el voto de las relecturas', lidlPlus({ text: 'LECHE ENTERA 1L                     149 A', reread: '1,43 A', rereads: ['1,43 A'] })],
  ['sin-coma-nombre-voto', '4f: «100» descartado por «SERVILLETAS 100U» no deja votar «1,09» y lo contradice', lidlPlus({ text: 'SERVILLETAS 100U                    100 A', reread: '1,09 A', rereads: ['1,09 A'] })],
  ['sin-coma-nombre-igual', '4f: «100» descartado por «SERVILLETAS 100U» no contradice «1,00», pero tampoco deja votar', lidlPlus({ text: 'SERVILLETAS 100U                    100 A', reread: '1,00 A', rereads: ['1,00 A'] })],
  ['multiplicacion-ilegible', '4c: «O, 79X   2» no es una unidad', lidlPlus({ text: 'LENTEJAS COCIDAS     O, 79X   2     1,58 A', reread: '79X 2 1,58 A' })],
  ['multiplicacion-ilegible-2', '4c: «1,1X 4» con relectura «1,155X 4»', lidlPlus({ text: 'GEL DUCHA 750ML     1,1X 4    4,60 C', reread: '750 1,155X 4 4,60 C' })],
  ['multiplicacion-ilegible-3', '4c: «2,4xX 2»', lidlPlus('PIZZA BARBACOA        2,4xX 2     4,90 B')],
  ['peso-ilegible', '4d: una línea de peso ilegible marca el producto de encima', lidlPlus('MANZANA GOLDEN 2,21 A', '34 kg     JO ER /La')],
  ['votacion', 'tres lecturas: dos iguales y ninguna distinta, o una distinta o deformada', [[...linesFromText('LIDL\nEUR'),
    { text: 'PAN BARRA RÚSTICA', reread: '0,65 A', rereads: ['0,65 A'] },
    { text: 'ARROZ REDONDO 1KG                   1,22 A', reread: '1,22 A', rereads: ['1,29 A'] },
    { text: 'ZANAHORIA BOLSA                     0,739 A', reread: '0,73 A', rereads: ['0,73 A'] },
    { text: 'QUESO FUNDIDO BURGER                1,25 A', reread: '1,25 A', rereads: ['1,25 A'], confidence: 60 },
    ...linesFromText('TOTAL 3,88')]]],
  ['promo-sangrada', 'PROMO sangrada bajo un producto: descuento sugerido y el desglose de IVA, concluyente', [[...linesFromText('LIDL\nEUR'),
    { text: 'COOKIES PEPITAS CHOC                1,29 B', reread: '1,29 B', source: boxAt(34, 100, 800) },
    { text: 'PROMO LIDL PLUS                  -0,14', reread: '-0,14', source: boxAt(70, 148, 742) },
    { text: 'ARROZ LARGO                         1,09 A', reread: '1,09 A', source: boxAt(34, 196, 800) },
    ...linesFromText('TOTAL 2,24\nA 4% 1,05 0,04 1,09\nB 10% 1,05 0,10 1,15')]]],
]
for (const [id, description, pages] of lidlPlusCases) add(`lidl-plus-${id}`, `parseTicket (ticketSafety): ${description}`, 'parseTicket', { pages })
add('lidl-plus-sin-eur', 'parseTicket: sin «EUR» ni importes, los productos tras la cabecera de Lidl entran marcados', 'parseTicket', {
  pages: [linesFromText(['Copia', 'LIDL SUPERMERCADOS S.A.U.', 'Avda. del Ensayo s/n', '39300Torrelavega', 'PAN BARRA RÚSTICA', 'HUEVOS M DOCENA', 'LECHE ENTERA 0,95 A', 'TOTAL 4,15', 'FECHA: 03/11/26'].join('\n'))],
})
add('lidl-plus-promo-pegada', 'parseTicket: PROMO sangrada con espacios en un texto pegado, y sin sangrar', 'parseTicket', {
  pages: [linesFromText('LIDL\nEUR\nCOOKIES PEPITAS CHOC 1,29 B\n  PROMO LIDL PLUS -0,14\nARROZ 1,09 A\nPROMO LIDL PLUS -0,10\nTOTAL 2,14')],
})
add('lidl-plus-no-productos', 'parseTicket: líneas sin importe que no parecen productos van aparte', 'parseTicket', {
  pages: [linesFromText('LIDL\nEUR\nPAN 1,00 A\nTicket de compra\n18:51  5G  87 %\nLECHE 0,90 A\nTOTAL 1,90')],
})
// ticketSafety.test.ts: FIX-02 (docs/terminar-el-proyecto.md).
const ivaRead = (text: string, amount: string): OcrLine => ({ text: `${text.padEnd(36)}${amount} A`, reread: `${amount} A`, rereads: [`${amount} A`] })
add('fix02-iva-sospechosa', 'parseTicket: tres lecturas iguales y equivocadas; el desglose de IVA marca la que una cifra confundida explica', 'parseTicket', {
  pages: [[...linesFromText('LIDL SUPERMERCADOS S.A.U.\nEUR'), ivaRead('PAN DE MOLDE', '1,59'), ivaRead('ZANAHORIA BOLSA', '0,73'), ivaRead('LECHE ENTERA', '0,95'),
    ...linesFromText('TOTAL 3,33\nA 10% 3,03 0,30 3,33\nFECHA: 28/10/26')]],
})
add('fix02-sin-cifra-confundida', 'parseTicket: si ninguna cifra confundida explica la diferencia, no se marca nada más', 'parseTicket', {
  pages: [[...linesFromText('LIDL SUPERMERCADOS S.A.U.\nEUR'), ivaRead('PAN DE MOLDE', '1,59'), ivaRead('LECHE ENTERA', '0,95'), ...linesFromText('TOTAL 2,58\nFECHA: 28/10/26')]],
})
add('fix02-multiplicacion-no-sospechosa', 'parseTicket: la línea que comprueba la multiplicación no se marca', 'parseTicket', {
  pages: [[...linesFromText('LIDL SUPERMERCADOS S.A.U.\nEUR'), { text: 'LECHE ENTERA 0,93x 6                5,58 A', reread: '0,93x 6 5,58 A', rereads: ['0,93x 6 5,58 A'] },
    ...linesFromText('TOTAL 5,64\nFECHA: 28/10/26')]],
})
add('fix02-otra-tienda-sin-importe', 'parseTicket: fuera de Lidl, una línea sin importe toma el de la de debajo', 'parseTicket', {
  pages: [linesFromText('FRUTERIA EJEMPLO\nLeche entera 0,95\nPan de pueblo\n1,20\nTOTAL 2,15')],
})
add('fix02-fecha-no-es-barra', 'parseTicket: una línea con la fecha no es la barra de estado', 'parseTicket', {
  pages: [linesFromText('LIDL\nEUR\nPAN 1,00 A\nTOTAL 1,00\n28.10.2026 14:32')],
})
add('fix02-peso-en-el-nombre', 'parseTicket: «5 KG PATATAS 2,99 B» es un producto, no una línea de peso ni 5 unidades', 'parseTicket', {
  pages: safetyPages('5 KG PATATAS 2,99 B', '2 L AGUA 0,60 A', 'TOTAL 3,59'),
})
add('fix02-cabecera-sau', 'parseTicket: la cabecera de Lidl también acaba en una línea «… S.A.U.»', 'parseTicket', {
  pages: [linesFromText(['Copia', 'LIDL', 'DISTRIBUCION S.A.U.', 'PAN BARRA RÚSTICA', 'LECHE ENTERA 0,95 A', 'TOTAL 1,60', 'FECHA: 03/11/26'].join('\n'))],
})

const firstCapture = ['LIDL', 'EUR', 'PAN 1,00 A', 'LECHE ENTERA 0,95 A', 'HUEVOS M DOCENA 2,55 A', 'QUESO TIERNO 3,99 A', 'Inicio Ofertas Lidl Plus Tickets']
add('lidl-plus-capturas', 'parseTicket: capturas sueltas con la app en los bordes y un solape con una cifra confundida', 'parseTicket', {
  pages: [firstCapture, ['18:52 5G 87 %', 'Ticket de compra', 'HUEVOS M D0CENA 2,5S A', 'QUESO TIERNO 3,99 A', 'ARROZ 1,29 A', 'TOTAL 9,78']].map(p => linesFromText(p.join('\n'))),
})
add('lidl-plus-capturas-sin-solape', 'parseTicket: dos capturas que no se solapan se avisan', 'parseTicket', {
  pages: [firstCapture.slice(0, 4), ['QUESO TIERNO 3,99 A', 'TOTAL 6,93']].map(p => linesFromText(p.join('\n'))),
})

// ticketFixtures.test.ts
for (const value of ['3,95x 2', '3,95 x 2', '3,95 × 2']) {
  add(`multiplicacion-${value.replace(/\W+/g, '-')}`, `parseTicket (ticketFixtures): multiplicación ${value}`, 'parseTicket', { pages: [linesFromText(`LIDL\nEUR\nBURGER ${value} 7,90 B\nTOTAL 7,90`)] })
}

// Trampas de JS a C#, una por caso
const traps: [string, string, OcrLine[][]][] = [
  ['cifras-unicode', '\\d de JS solo es ASCII: cifras árabes y anchas no son importes', [lidl('PAN ٣,٩٥ A', 'LECHE １,００ A', 'SAL 0,40 A', 'TOTAL ٠,٤٠')]],
  ['limite-palabra', '\\b de JS es ASCII: Á, É y Ñ no son letras de palabra', [ocr('ÁLIDLÉ SUPERMERCADOS', 'EUR', 'PAN 1,00 A', 'Descñ -0,10', 'TOTAL 0,90', 'HORAÑ19:24')]],
  ['limite-palabra-otra', '\\b en otra tienda: «S.L.» detrás de Ñ y una fecha detrás de Ñ', [ocr('ALMACENES ÑS.L.', 'Ñ28/10/2026 19:24', 'PAN 1,00', 'TOTAL 1,00')]],
  ['espacios', '\\s de JS incluye U+FEFF y no U+0085', [ocr('LIDL', 'EUR', 'PAN\uFEFF1,00\uFEFFA', 'SAL\u00850,40 A', '\uFEFF', ' \u0085 ', 'TOTAL\uFEFF1,40')]],
  ['punto-fin-de-linea', '«.» de JS no pasa por \\r ni U+2028', [ocr('LIDL', 'EUR', 'LOMO 3,67 B', '0,544 kg\u2028x 6,75 EUR/kg', 'FILETE 4,15 B', '0,547 kg\rx 7,58 EUR/kg', 'TOTAL 7,82')]],
  ['kelvin', 'la i de JS sin u no iguala k con el signo Kelvin', [ocr('LIDL', 'EUR', 'LOMO 3,67 B', '0,544 \u212Ag x 6,75 EUR/kg', 'TOTAL 3,67')]],
  ['letras-astrales', '\\p{L} con u: una letra fuera del BMP es una letra', [ocr('LIDL SUPERMERCADOS', '39001𝐀Santander', 'EUR', '𝐀𝐁 1,00 A', 'PAN 𝐀1,O9 A', 'PATATA 4,95X 2 9,𝐀0 A', 'SAL 1𝐀', 'TOTAL 1,00')]],
  ['iva-simbolos', 'las letras del IVA leídas como €, ¢ o (', [lidl('CAFE 1,29 €', 'TE 1,29 ¢', 'PAN 1,29 (', 'SAL 1,29€', 'AGUA 1,15-', 'TOTAL 6,45')]],
  ['menos-pegado', 'un «-» pegado detrás del importe no lo confirma, aunque la relectura coincida; si la multiplicación cuadra, sí', [lidl('AGUA 1,15-', ['LECHE 0,89-', '0,89 A'], 'SAL 0,40-€', 'HUEVOS 2,84X 2 5,68-', 'TOTAL 8,12')]],
  ['otra-tienda-mayusculas', 'el nombre de otra tienda en minúsculas de es (sigma final, İ, ß)', [ocr('ΚΑΦΕΣ ΟΔΟΣ S.A.', 'PAN 1,00', 'TOTAL 1,00')]],
  ['otra-tienda-eszett', 'ß en el nombre de otra tienda', [ocr('ßTRAßE MARKT S.L.U.', '28.10.26', 'PAN 1,00', 'TOTAL 1,00')]],
  ['confianza-palabras', 'confianza por palabra (Tesseract) y mitades de Math.round', [[...linesFromText('LIDL\nEUR'), {
    text: 'HUEVOS 2,84X 2 5,08 A', reread: null, confidence: 80,
    words: [{ text: 'HUEVOS', confidence: 96, box: { x0: 0, y0: 0, x1: 10, y1: 10 } }, { text: '2,84X', confidence: 99.5, box: { x0: 20, y0: 0, x1: 30, y1: 10 } },
      { text: '2', confidence: 99.5, box: { x0: 40, y0: 0, x1: 50, y1: 10 } }, { text: '5,08', confidence: 84.5, box: { x0: 60, y0: 0, x1: 70, y1: 10 } },
      { text: 'A', confidence: 90, box: { x0: 80, y0: 0, x1: 90, y1: 10 } }],
  }, {
    text: 'LOMO 3,76 B', reread: null, confidence: 70,
    words: [{ text: 'LOMO', confidence: 90, box: { x0: 0, y0: 20, x1: 10, y1: 30 } }, { text: '3,76', confidence: 98.5, box: { x0: 20, y0: 20, x1: 30, y1: 30 } }],
  }, {
    text: '0,544 kg x 6,75 EUR/kg', reread: '0,544 kg x 6,75 EUR/kg',
    words: [{ text: '0,544', confidence: 62.5, box: { x0: 0, y0: 40, x1: 10, y1: 50 } }, { text: 'kg', confidence: 50, box: { x0: 20, y0: 40, x1: 30, y1: 50 } },
      { text: '6,75', confidence: 70, box: { x0: 40, y0: 40, x1: 50, y1: 50 } }],
  }, {
    text: 'SAL 3,95 x 2 7,20 B', reread: '3,95 x 2 7,90 B', confidence: 88,
    words: [{ text: 'SAL', confidence: 91, box: { x0: 0, y0: 60, x1: 10, y1: 70 } }, { text: '3,95', confidence: 95, box: { x0: 20, y0: 60, x1: 30, y1: 70 } },
      { text: 'x', confidence: 93, box: { x0: 40, y0: 60, x1: 50, y1: 70 } }, { text: '2', confidence: 92, box: { x0: 60, y0: 60, x1: 70, y1: 70 } },
      { text: '7,20', confidence: 40, box: { x0: 80, y0: 60, x1: 90, y1: 70 } }],
  }, ...linesFromText('TOTAL 20,00\nFECHA: 31/12/26\nHORA: 23:59')]]],
  ['fechas', 'fechas del pie: inexistentes, de dos y cuatro cifras, y hora fuera de rango', [ocr('LIDL', 'EUR', 'PAN 1,00 A', 'TOTAL 1,00', 'FECHA: 31/02/26', 'HORA: 24:10', '4017 564330/01 29.02.24 25:61', '30-04-2026 07:05')]],
  ['pie-pago', 'medio de pago y totales que no coinciden', [ocr('LIDL', 'EUR', 'PAN 1,00 A', 'TOTAL 1,00', 'IMPORTE: 1,10', 'TARJETA VISA ****1234', 'Efectivo entregado')]],
  ['sin-cabecera-eur', 'sin «EUR»: el primer producto es la primera línea con importe, también si solo lo da la relectura', [[{ text: 'LIDL', reread: null }, { text: 'Calle X 1', reread: null }, { text: 'PAN DE MOLDE 1,7298', reread: '1,72 B' }, { text: 'SAL 0,40 A', reread: null }, { text: 'TOTAL 2,12', reread: null }]]],
  ['peso-sin-producto', 'una línea de peso sin producto y una de peso repetida', [lidl('0,544 kg x 6,75 EUR/kg', 'LOMO 3,67 B', '0,544 kg x 6,75 EUR/kg', '0,100 kg x 1,00 EUR/kg', 'TOTAL 3,67')]],
  ['total-del-pago', 'sin TOTAL: el total sale del pago', [lidl('PAN 1,00 A', 'Lidl Pay 1,00', 'Suma 1,00')]],
  ['continuacion', 'una línea sin nombre con el importe del producto anterior', [lidl('PAN DE MOLDE INTEGRAL', '1,29 A', 'SAL 0,40 A', 'TOTAL 1,69')]],
  ['descuento-ilegible', 'descuento ilegible, y ajustes de ahorro y resumen', [lidl('PAN 1,00 A', 'Desc. -0,?0', 'LECHE 1,00 A', 'Dto. -0,10', ['Dto. -0,20', '-0,30'], 'Ahorro Lidl Plus -0,50', 'Descuento especial', 'TOTAL 1,70')]],
  ['separadores', 'separadores, cabeceras y rayas', [lidl('-----', '* * *', 'Descripción Importe', 'PAN—1,00 A', 'LECHE_0,89|A', 'SAL 0 , 40 A', 'ARROZ 1 ,09 A', 'AZUCAR 0,95x2 1,90 A', 'TOTAL 5,28')]],
  ['menos-tipografico', 'el menos tipográfico y la raya delante de cifras', [lidl('LECHE −0,89 A', 'PAN –1,00 A', 'SAL 0,40 A', 'TOTAL −1,49')]],
]
for (const [id, description, pages] of traps) add(`trampa-${id}`, `parseTicket: ${description}`, 'parseTicket', { pages })
for (const [id, text] of [
  ['pago', 'Lidl Pay 12,00'], ['tarjeta', 'tarjeta bancaria'], ['iva', 'IVA 21%'], ['base', 'BASE IMP. 10,00'], ['grupo', 'B 10% 1,00 0,10'],
  ['ofertas', 'Ofertas de la semana'], ['www', 'www.lidl.es'], ['producto', 'PAN 1,00 A'], ['metodo', 'Método de pago'], ['metodo-sin-tilde', 'METODO DE PAGO'],
  ['total-ahorro', 'TOTAL AHORRO'], ['limite', 'pagoñ'], ['tilde-may', 'PRÓXIMA COMPRA'],
] as const) add(`fin-productos-${id}`, 'endsProducts: pago, impuestos o publicidad', 'endsProducts', { text })
add('texto-saltos', 'linesFromText con \\r\\n, \\n, \\r suelto y línea final vacía', 'linesFromText', { text: 'LIDL\r\nEUR\nPAN 1,00 A\rSAL\n\n' })
add('texto-vacio', 'linesFromText de un texto vacío', 'linesFromText', { text: '' })

// ---------------------------------------------------------------------------
// La huella del origen de una lectura, del dominio de tickets de Express (server/modules/tickets/domain): fija desde RET-02

// Las dos huellas golden del origen («las huellas no cambian…» de Express): Compras las guarda en purchases.source_fingerprint
const GOLDEN = {
  pasted: 'a8737b2f4204b7b1b9c9b81440ae55228438a252a379693401a3cdfdc19a71e4',
  images: '74707bc9bd62595e3ac455802d512b5aa806bf0bc49a863157e635ad2b397a5e',
}
add('huella-golden-texto', 'pastedTextSource: la huella golden del texto pegado', 'pastedTextSource', { text: '  LIDL\nEUR\nPAN   1,00 A\nTOTAL 1,00\nFECHA: 28/10/26 ' })
add('huella-golden-imagenes', 'imagesSource: la huella golden de la imagen de ticket-lidl-ejemplo.png', 'imagesSource', { files: ['fixtures/tickets/ticket-lidl-ejemplo.png'] })
for (const [id, golden] of [['huella-golden-texto', GOLDEN.pasted], ['huella-golden-imagenes', GOLDEN.images]] as const) {
  const found = cases.find((c) => c.id === id)!.expected as { sha256: string }
  if (found.sha256 !== golden) throw new Error(`${id}: ${found.sha256} no es la huella golden ${golden}`)
}
add('huella-texto-espacios', 'pastedTextSource: NFC y espacios de JS (U+FEFF sí, U+0085 no)', 'pastedTextSource', { text: '\uFEFF Jamo\u0301n\u00A0\u2028serrano\u0085 \t' })
add('huella-texto-sustituto', 'pastedTextSource: un sustituto suelto no rompe la normalización', 'pastedTextSource', { text: 'Pa\u0301n \uD800 e\u0301 \uDC00\u0301' })
add('huella-imagenes-varias', 'imagesSource: varias imágenes, cada una con su tamaño delante', 'imagesSource', { images: ['AAEC', '', '/w=='] })
add('huella-imagenes-ninguna', 'imagesSource sin imágenes', 'imagesSource', { images: [] })
// ---------------------------------------------------------------------------

const operations = [...new Set(cases.map((c) => c.operation))].sort()
const missing = TICKET_OPERATIONS.filter((op) => !operations.includes(op))
if (missing.length) throw new Error(`Operaciones sin casos: ${missing.join(', ')}`)

const corpus = {
  format: 'cuentas-claras-ticket-rules-v1',
  provenance: 'Generado una vez desde TypeScript con tests/generateTicketRules.ts y revisado. Entradas: fixtures/tickets/ (tickets inventados, imágenes sintéticas y la transcripción parcial de un ticket real que aportó el dueño de la app, ver docs/pruebas.md), los casos de los tests de shared/tickets y casos inventados para TIC-01. Sin datos de la instalación.',
  operations,
  cases,
}

/** JSON con sangría, pero con cada lista u objeto en una línea si cabe en 120 caracteres. */
function format(value: unknown, indent = ''): string {
  const compact = JSON.stringify(value)
  if (value === null || typeof value !== 'object' || compact.length + indent.length <= 120) return compact
  const inner = `${indent}  `
  if (Array.isArray(value)) return value.length === 0 ? '[]' : `[\n${value.map((item) => inner + format(item, inner)).join(',\n')}\n${indent}]`
  const entries = Object.entries(value)
  return entries.length === 0 ? '{}' : `{\n${entries.map(([k, v]) => `${inner}${JSON.stringify(k)}: ${format(v, inner)}`).join(',\n')}\n${indent}}`
}
const text = `${format(corpus)}\n`

if (process.argv.includes('--escribir')) {
  writeFileSync(FILE, text)
  console.log(`Escrito ${FILE.pathname}: ${cases.length} casos de ${operations.length} operaciones.`)
} else {
  let saved: { cases: Case[] } | null = null
  try { saved = JSON.parse(readFileSync(FILE, 'utf8')) } catch { saved = null }
  if (!saved) console.log(`No hay corpus guardado: ${cases.length} casos nuevos. Usa --escribir para guardarlo.`)
  else {
    const before = new Map(saved.cases.map((c) => [c.id, JSON.stringify(c)]))
    const changed = cases.filter((c) => before.has(c.id) && before.get(c.id) !== JSON.stringify(c)).map((c) => c.id)
    const added = cases.filter((c) => !before.has(c.id)).map((c) => c.id)
    const removed = [...before.keys()].filter((id) => !cases.some((c) => c.id === id))
    console.log(JSON.stringify({ cambiados: changed, nuevos: added, quitados: removed }, null, 2))
  }
}
