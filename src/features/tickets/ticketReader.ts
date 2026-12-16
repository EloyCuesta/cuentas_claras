import type { TicketDraft } from '#shared/tickets/ticketMatch.ts'
import type { TicketReadInput } from '#shared/tickets/types.ts'

/** Lo único que necesita el escáner: leer sin guardar nada. Lo aporta Finance (purchaseReader). */
export interface TicketReader {
  readTicket(input: TicketReadInput): Promise<TicketDraft>
}
