import { apiRequest } from '../../api/client.ts'
import type { TicketDraft } from '#shared/tickets/ticketMatch.ts'
import type { TicketReadInput } from '#shared/tickets/types.ts'
import { todayISO } from '#shared/common/dates.ts'

/** La lectura privada no crea productos ni busca tickets compartidos. */
export const purchaseReader = {
  readTicket: (input: TicketReadInput) => apiRequest<TicketDraft>('POST', '/compras/leer', { ...input, hoy: todayISO() }),
}
import type { ISODate } from '#shared/common/types.ts'
import type { MonthView, YearView } from '#shared/finance/summaryViews.ts'

/**
 * Las consultas de resumen del backend .NET (FIN-04), que calculan en el servidor lo mismo que
 * shared/finance/summaryViews.ts. `today` es la fecha de hoy del navegador, que decide lo que se proyecta.
 */
export const summaryApi = {
  month: (year: number, month: number, today: ISODate) =>
    apiRequest<MonthView>('GET', `/summary/month?year=${year}&month=${month}&hoy=${encodeURIComponent(today)}`),
  year: (year: number, today: ISODate) => apiRequest<YearView>('GET', `/summary/year?year=${year}&hoy=${encodeURIComponent(today)}`),
}
