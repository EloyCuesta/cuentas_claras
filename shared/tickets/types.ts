import type { ParsedTicket } from './ticketParse.ts'

/** Tickets de la compra: lo que lee el OCR y lo que devuelve la lectura de Compras. */

/**
 * Una línea leída de la imagen de un ticket. `reread`: su banda de importes
 * leída otra vez solo con cifras; `rereads`: otras lecturas independientes de
 * esa banda (a otra escala), para votar el importe.
 */
export interface OcrLine {
  text: string
  reread: string | null
  rereads?: string[]
  confidence?: number
  words?: { text: string; confidence: number; box: TicketBox }[]
  source?: TicketSource
}

export interface TicketBox { x0: number; y0: number; x1: number; y1: number }
export interface TicketSource {
  imageIndex: number
  segmentIndex: number
  box: TicketBox
  width: number
  height: number
}
export interface TicketSegment {
  image: string
  imageIndex: number
  segmentIndex: number
  offsetY: number
  fullHeight: number
}
export type TicketReadInput = { imagenes: string[] } | { texto: string } | { franjas: TicketSegment[] }
/**
 * Por qué el importe leído no coincide con el calculado (precio × cantidad o
 * peso × precio por kilo), y qué indica cada evidencia.
 * - calculation: un error de lectura en el importe lo explica y en los datos de
 *   la multiplicación no (o una lectura independiente da el calculado).
 * - read: un error en el precio o la cantidad lo explica mejor que uno en el importe.
 * - ambiguous: ninguna evidencia local permite decidir; hace falta una persona.
 */
export interface TicketDiscrepancy {
  kind: 'units' | 'weight'
  verdict: 'calculation' | 'read' | 'ambiguous'
  recognizedCents: number
  calculatedCents: number
  explanation: string
  reasons: string[]
}
/** Importes que la revisión ofrece como botón («Usar 9,90 €»), con su origen. */
export interface TicketAmountOption {
  cents: number
  origin: 'read' | 'reread' | 'calculation'
}
export interface TicketEvidence {
  /** Texto tal cual lo leyó el OCR (nunca se modifica). */
  text: string
  reread: string | null
  /** El texto tras normalizar cifras y separadores, para comparar. */
  normalized?: string
  recognizedCents: number | null
  calculatedCents: number | null
  selectedBy: 'read' | 'reread' | 'calculation' | 'manual'
  issues: string[]
  discrepancy?: TicketDiscrepancy
  options?: TicketAmountOption[]
  source?: TicketSource
}
export interface TicketAdjustment {
  id: string
  label: string
  kind: 'discount' | 'coupon' | 'promotion' | 'other'
  /** Signed amount: discounts subtract. null is unknown, never zero. */
  amountCents: number | null
  needsReview: boolean
  originalText?: string
}

/** La lectura de Compras (POST /api/compras/leer): nada se guarda hasta confirmar. La forma es la de siempre. */
export interface TicketDraft {
  ticket: ParsedTicket
  /** Siempre vacío: Compras no empareja productos. */
  suggestions: Record<string, never>
  duplicate: null
  possibleDuplicate?: null
  sourceFingerprint?: string
  importId?: string
}
