import type { SummaryState } from '../useSummaryView.ts'

/**
 * Mientras el servidor calcula el resumen (FIN-04), o si no ha podido: el aviso ocupa el sitio de las cuentas.
 */
export function SummaryPending({ state }: { state: SummaryState<unknown> }) {
  if (state.status === 'error') {
    return (
      <p className="notice notice--error" role="alert">
        No se ha podido calcular el resumen: {state.message}
      </p>
    )
  }
  return (
    <p className="muted" role="status">
      Calculando el resumen…
    </p>
  )
}
