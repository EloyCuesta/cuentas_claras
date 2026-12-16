import { centsToInput, parseAmount } from '../common/money.ts'
import type { FieldErrors } from '../common/validation.ts'
import type { ParsedTicket } from '../tickets/ticketParse.ts'
import type { PurchaseDetail, PurchaseLine } from './types.ts'

/**
 * Del borrador de lectura al detalle privado de la compra (PRO-02), y el formulario de cada artículo.
 *
 * - Con peso, la cantidad son los kilos y no hay contenido. Sin peso, el contenido se lee del nombre («1,5L», «500G»)
 *   y entonces `unit` es la del envase; si no, la cantidad va en unidades (`ud`). Ver `PurchaseLine`.
 * - Una línea con alguna marca de la lectura o sin importe queda «por revisar»: no entra en las comparaciones de precio.
 * - Solo `import type` de `shared/tickets/`: finance no depende en tiempo de ejecución de la lectura de tickets.
 * - Los importes son céntimos enteros; las cantidades tienen como mucho 6 decimales, como valida `backup.ts`.
 */

export type ContentUnit = 'g' | 'kg' | 'ml' | 'l'
export type PurchaseUnit = PurchaseLine['unit']
export const PURCHASE_UNITS: readonly PurchaseUnit[] = ['ud', 'kg', 'g', 'l', 'ml']

const MAX_MEASUREMENT = 1_000_000
const MAX_NAME = 200
// Un número seguido de su unidad, sin letras ni cifras pegadas delante ni letras detrás («1,5L», «5 KG», no «4X125G»).
const CONTENT = /(?<![\p{L}\d.,])(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|l)(?!\p{L})/giu

/** El contenido del envase escrito en el nombre (el último que aparece), o null. «CL» se pasa a ml. */
export function parseContent(rawName: string): { content: number; unit: ContentUnit } | null {
  const match = [...rawName.matchAll(CONTENT)].at(-1)
  if (!match) return null
  const unit = match[2].toLowerCase()
  const value = Number(match[1].replace(',', '.'))
  const content = unit === 'cl' ? value * 10 : value
  return isMeasurement(content) ? { content, unit: unit === 'cl' ? 'ml' : unit as ContentUnit } : null
}

function isMeasurement(n: number): boolean {
  return Number.isFinite(n) && n > 0 && n <= MAX_MEASUREMENT && Number(n.toFixed(6)) === n
}

const round6 = (n: number) => Number(n.toFixed(6))

/** El detalle que se propone al confirmar la compra, en el orden del ticket y sin alias. */
export function draftToDetail(ticket: ParsedTicket): PurchaseDetail {
  return {
    lines: ticket.lines.map((line): PurchaseLine => {
      const name = line.rawName.trim().slice(0, MAX_NAME)
      const weight = line.weightKg !== null && line.weightKg > 0 ? round6(line.weightKg) : null
      const content = weight === null ? parseContent(name) : null
      const quantity = weight ?? (isMeasurement(line.quantity) ? line.quantity : null)
      return {
        rawName: name || 'Artículo sin nombre', alias: null,
        quantity: quantity ?? 1, unit: weight !== null ? 'kg' : content?.unit ?? 'ud', content: content?.content ?? null,
        unitPriceCents: weight !== null ? line.pricePerKgCents ?? line.unitPriceCents : line.unitPriceCents,
        amountCents: line.amountCents, discountCents: Math.max(0, line.discountCents),
        needsReview: line.flags.length > 0 || line.amountCents === null || quantity === null || !name,
      }
    }),
    adjustments: ticket.adjustments.map(a => ({
      label: a.label.trim().slice(0, MAX_NAME) || 'Ajuste', amountCents: a.amountCents, needsReview: a.needsReview,
    })),
  }
}

/** Lo que suman los artículos y ajustes con importe: cada línea menos su descuento. Para compararlo con el gasto. */
export function detailNetCents(detail: PurchaseDetail): number {
  const lines = detail.lines.reduce((sum, l) => sum + (l.amountCents === null ? 0 : l.amountCents - l.discountCents), 0)
  return lines + detail.adjustments.reduce((sum, a) => sum + (a.amountCents ?? 0), 0)
}

/** Una cantidad o un contenido con coma decimal: «1,5». */
export function formatMeasure(n: number): string {
  return String(n).replace('.', ',')
}

/** «2 × 1,5 l», «0,75 kg» o «3 ud». */
export function describeQuantity(line: Pick<PurchaseLine, 'quantity' | 'unit' | 'content'>): string {
  return line.content === null
    ? `${formatMeasure(line.quantity)} ${line.unit}`
    : `${formatMeasure(line.quantity)} × ${formatMeasure(line.content)} ${line.unit}`
}

/** Los campos de un artículo tal como se escriben. `name` es el alias o, si no hay, el nombre del ticket. */
export interface LineForm {
  name: string
  quantity: string
  unit: PurchaseUnit
  content: string
  amount: string
  review: boolean
}

export function lineToForm(line: PurchaseLine): LineForm {
  return {
    name: line.alias ?? line.rawName, quantity: formatMeasure(line.quantity), unit: line.unit,
    content: line.content === null ? '' : formatMeasure(line.content),
    amount: line.amountCents === null ? '' : centsToInput(line.amountCents), review: line.needsReview,
  }
}

function parseMeasure(text: string): number | null {
  const raw = text.trim()
  if (!/^\d+(?:[.,]\d+)?$/.test(raw)) return null
  const n = Number(raw.replace(',', '.'))
  return isMeasurement(n) ? n : null
}

export type LineFormResult = { ok: true; line: PurchaseLine } | { ok: false; errors: FieldErrors<LineForm> }

/**
 * Del formulario al artículo. El nombre del ticket no cambia: lo escrito, si es otro, es el alias. El descuento se
 * conserva. El precio unitario del ticket se olvida si cambian la cantidad, la unidad, el contenido o el importe.
 */
export function readLineForm(line: PurchaseLine, form: LineForm): LineFormResult {
  const errors: FieldErrors<LineForm> = {}
  const name = form.name.trim()
  if (name.length > MAX_NAME) errors.name = `Usa como máximo ${MAX_NAME} caracteres.`
  const quantity = parseMeasure(form.quantity)
  if (quantity === null) errors.quantity = 'Escribe una cantidad mayor que cero, con 6 decimales como mucho.'
  let content: number | null = null
  if (form.content.trim()) {
    content = parseMeasure(form.content)
    if (content === null) errors.content = 'Escribe el contenido del envase o déjalo vacío.'
    else if (form.unit === 'ud') errors.content = 'En unidades no hay contenido: elige g, kg, ml o l, o déjalo vacío.'
  }
  let amountCents: number | null = null
  const amountText = form.amount.trim()
  if (amountText) {
    const negative = /^[-−]/.test(amountText)
    const unsigned = negative ? amountText.slice(1) : amountText
    // parseAmount exige más de 0 (un gasto), pero un artículo puede ser gratis: una bolsa, un regalo.
    if (/^0+(?:[.,]0+)?\s*€?$/.test(unsigned.trim())) amountCents = 0
    else {
      const parsed = parseAmount(unsigned)
      if (parsed.ok) amountCents = negative ? -parsed.cents : parsed.cents
      else errors.amount = parsed.error
    }
  }
  if (Object.keys(errors).length > 0 || quantity === null) return { ok: false, errors }
  const same = quantity === line.quantity && form.unit === line.unit && content === line.content && amountCents === line.amountCents
  return {
    ok: true,
    line: {
      ...line, alias: !name || name === line.rawName ? null : name, quantity, unit: form.unit, content,
      unitPriceCents: same ? line.unitPriceCents : null, amountCents, needsReview: form.review,
    },
  }
}

/** Todos los artículos a la vez: el detalle con los ajustes sin cambios, o los errores de cada uno en su posición. */
export function readDetailForm(detail: PurchaseDetail, forms: readonly LineForm[]):
  { ok: true; detail: PurchaseDetail } | { ok: false; errors: FieldErrors<LineForm>[] } {
  const results = detail.lines.map((line, i) => readLineForm(line, forms[i] ?? lineToForm(line)))
  const lines = results.flatMap(r => r.ok ? [r.line] : [])
  if (lines.length === results.length) return { ok: true, detail: { ...detail, lines } }
  return { ok: false, errors: results.map(r => r.ok ? {} : r.errors) }
}
