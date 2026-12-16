import type { PurchaseDetail, PurchaseLine } from '#shared/finance/types.ts'
import type { TicketDraft } from '#shared/tickets/ticketMatch.ts'

export function fromTicket(ticket: TicketDraft['ticket']): PurchaseDetail {
  return {
    lines: ticket.lines.map(l => {
      const match = l.rawName.match(/\b(\d+(?:[.,]\d+)?)\s*(kg|ml|g|l)\b/i)
      const unit = match?.[2].toLowerCase() as PurchaseLine['unit'] | undefined
      return {
        rawName: l.rawName, alias: null, quantity: l.weightKg ?? l.quantity,
        unit: l.weightKg ? 'kg' : unit ?? 'ud',
        content: !l.weightKg && match ? Number(match[1].replace(',', '.')) || null : null,
        amountCents: l.amountCents, discountCents: l.discountCents,
        unitPriceCents: l.pricePerKgCents ?? l.unitPriceCents,
        needsReview: !!l.flags.length || l.amountCents === null || !!match,
      }
    }),
    adjustments: ticket.adjustments.map(({ label, amountCents, needsReview }) => ({ label, amountCents, needsReview })),
  }
}

export function formatQuantity(l: PurchaseLine) {
  const num = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 6 })
  return num(l.quantity) + (l.content ? ' × ' + num(l.content) : '') + ' ' + l.unit
}

export function net(l: PurchaseLine) {
  return l.amountCents === null ? null : l.amountCents - l.discountCents
}

export function discrepancy(detail: PurchaseDetail, total: number) {
  const amounts = [...detail.lines.map(net), ...detail.adjustments.map(a => a.amountCents)]
  if (!amounts.length) return ''
  if (amounts.includes(null)) return 'Faltan importes por revisar.'
  return amounts.reduce<number>((s, v) => s + (v ?? 0), 0) === total ? '' : 'El detalle no coincide con el total pagado.'
}
