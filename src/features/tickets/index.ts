/**
 * Feature tickets: el escáner de tickets de Compras (ver AGENTS.md). Finance lo
 * abre desde «Escanear ticket» y le da la lectura privada (TicketReader).
 */
import { lazyComponent } from '../../ui/lazyComponent.tsx'

export type { TicketReader } from './ticketReader.ts'

// El escáner (con la lectura y el análisis de las imágenes) se descarga aparte, al abrirlo por primera vez (UX-06).
export const TicketScanDialog = lazyComponent(() => import('./TicketScanDialog.tsx').then((loaded) => loaded.TicketScanDialog))
