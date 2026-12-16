import type { TicketDraft, TicketReadInput } from '#shared/tickets/types.ts'

/** Lo único que necesita el escáner: leer sin guardar nada. Lo aporta Finance (purchaseReader). */
export interface TicketReader {
  readTicket(input: TicketReadInput): Promise<TicketDraft>
}
