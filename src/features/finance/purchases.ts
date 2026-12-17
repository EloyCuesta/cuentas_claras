import { formatDate } from '#shared/common/dates.ts'
import { formatEuros } from '#shared/common/money.ts'
import type { ISODate } from '#shared/common/types.ts'
import type { Category, Movement, PurchaseDetail } from '#shared/finance/types.ts'
import type { PurchaseInput, PurchaseResult } from './FinanceRepository.ts'

/** Los ids iniciales sobreviven a los cambios de nombre. Nunca adivinar por el texto de una categoría. */
export const FOOD = 'g-alimentacion'
export function supermarket(categories: Category[]): string {
  return categories.find(c => c.id === 'g-alimentacion-supermercado' && c.type === 'gasto' && c.parentId === FOOD)?.id ?? ''
}

/** Un gasto con ticket sin artículos guardados: se guardó solo el total o es de antes de los artículos. */
export function lacksProducts(movement: Movement): boolean {
  const detail = movement.purchase?.detail
  return movement.purchase !== undefined && (!detail || detail.lines.length + detail.adjustments.length === 0)
}

/**
 * Una coincidencia de fecha y total necesita una decisión. Solo el mismo origen identifica el ticket. Los gastos manuales
 * se pueden vincular; los gastos con ticket y sin productos (`bare`, quizá otra foto del mismo ticket) pueden recibirlos.
 */
export function purchaseMatches(movements: Movement[], input: PurchaseInput) {
  const existing = movements.find(m => m.purchase && (m.purchase.sourceFingerprint === input.sourceFingerprint ||
    m.purchase.importId === input.importId))
  const similar = movements.filter(m => m.type === 'gasto' && m.status === 'realizado' &&
    m.paidDate === input.paidDate && m.amountCents === input.amountCents)
  const manual = similar.filter(m => !m.purchase && !m.recurringId && !m.occurrenceDate && !m.installmentNumber)
  const bare = similar.filter(m => m !== existing && lacksProducts(m))
  return { existing, similar, manual, bare }
}

const CONFIRMED: Record<PurchaseResult['result'], string> = {
  created: 'Gasto guardado', linked: 'Ticket vinculado sin sumar otra vez', existing: 'Compra ya registrada',
}

/** El aviso tras confirmar un ticket: el gasto y, aparte, si se guardaron sus productos o cómo añadirlos. */
export function confirmedNotice(result: PurchaseResult['result'], movement: Movement): string {
  const head = `${CONFIRMED[result]} · `
  const tail = `${movement.purchase?.storeName} · ${formatEuros(movement.amountCents)}`
  return lacksProducts(movement)
    ? `${head}Sin productos guardados · ${tail}. Para añadirlos, pulsa «Añadir productos» en la compra.`
    : `${head}Productos guardados (${movement.purchase?.detail?.lines.length ?? 0}) · ${tail}`
}

/**
 * Al añadir los productos a un gasto: si el ticket leído es de otra tienda, otro día u otro total, un aviso (no
 * bloquea) con lo que dice el ticket. Lo que el ticket no trae no cuenta.
 */
export function ticketMismatch(ticket: { storeName: string; date: ISODate | null; totalCents: number | null },
  movement: Movement): string | null {
  const store = ticket.storeName.trim()
  const differs = (store !== '' && store.toLocaleLowerCase('es') !==
      (movement.purchase?.storeName ?? '').trim().toLocaleLowerCase('es')) ||
    (ticket.date !== null && ticket.date !== movement.paidDate) ||
    (ticket.totalCents !== null && ticket.totalCents !== movement.amountCents)
  if (!differs) return null
  const what = [store, ticket.totalCents === null ? '' : formatEuros(ticket.totalCents)].filter(Boolean).join(', ')
  const when = ticket.date ? ` el ${formatDate(ticket.date)}` : ''
  return `Este ticket no parece el de este gasto: ${what}${when}.`
}

/** El id de cada campo de un artículo en PurchaseLinesEditor, para llevar el foco al primer error al guardar. */
export function lineFieldId(prefix: string, index: number, field: string): string {
  return `${prefix}-${index}-${field}`
}

/** El primer campo con error de los artículos, en el orden de la pantalla. */
export function firstLineErrorId(prefix: string, errors: readonly Partial<Record<string, string>>[]): string | null {
  for (const [index, fields] of errors.entries()) {
    const field = ['name', 'quantity', 'content', 'amount'].find(f => fields[f])
    if (field) return lineFieldId(prefix, index, field)
  }
  return null
}

/** Lo que revisa «Detalle de la compra»: el detalle, la revisión y el ticket con que se leyó. */
export interface PurchaseBase {
  importId: string
  revision: number
  detail: PurchaseDetail
}

/**
 * Volver a abrir una compra tras un 409: lo que hay ahora en pantalla (ya releído), o null si el gasto ya no tiene
 * compra. Sin artículos, el detalle va vacío.
 */
export function purchaseBase(movements: readonly Movement[], movementId: string): PurchaseBase | null {
  const purchase = movements.find(m => m.id === movementId)?.purchase
  return purchase ? {
    importId: purchase.importId, revision: purchase.revision ?? 0,
    detail: purchase.detail ?? { lines: [], adjustments: [] },
  } : null
}

/**
 * Restaurar una copia sustituye todo: avisar antes si se perderán compras. Una copia anterior a Compras puede traer el
 * gasto sin su vínculo (o con otra huella), y una anterior a los artículos, sin ellos o con menos. Sin artículos ahora,
 * basta el vínculo.
 */
export function restoreLosesPurchases(current: readonly Movement[], restored: readonly Movement[]): boolean {
  const copies = new Map(restored.map(m => [m.id, m.purchase]))
  return current.some(m => {
    if (!m.purchase) return false
    const copy = copies.get(m.id)
    if (copy?.sourceFingerprint !== m.purchase.sourceFingerprint) return true
    return (copy.detail?.lines.length ?? 0) < (m.purchase.detail?.lines.length ?? 0)
  })
}
