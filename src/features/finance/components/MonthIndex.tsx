import { useEffect, useRef } from 'react'
import { capitalize, MONTH_NAMES } from '#shared/common/dates.ts'
import type { MonthPoint } from '#shared/finance/annual.ts'
import { Total } from '../../../ui/Amount.tsx'

/** Acceso directo incluso sin datos. La certeza sale del resumen, no de si ya pasó el mes. */
export function MonthIndex({
  series,
  currentMonth,
  onOpenMonth,
  onReady,
}: {
  series: MonthPoint[]
  currentMonth: number | null
  onOpenMonth: (month: number) => void
  onReady: (list: HTMLOListElement) => void
}) {
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => {
    if (list.current) onReady(list.current)
  }, [onReady])

  return (
    <ol className="month-index" ref={list} aria-label="Abrir un mes">
      {series.map(({ month, summary }) => {
        const pending = summary.pendingExpenseCount + summary.pendingIncomeCount
        const real = summary.movementCount > pending
        const kind = pending ? (real ? 'mixed' : 'pending') : (real ? 'real' : 'neutral')
        const name = MONTH_NAMES[month - 1]
        return (
          <li key={month}>
            <button
              type="button"
              className={`label label--${kind} month-index__link`}
              aria-label={`Abrir ${name}`}
              aria-describedby={`month-info-${month}`}
              aria-current={month === currentMonth ? 'date' : undefined}
              onClick={() => onOpenMonth(month)}
            >
              {kind !== 'neutral' && <span className="label__head" aria-hidden="true" />}
              <strong>{capitalize(name)}</strong>
              <span className="month-index__totals" id={`month-info-${month}`}>
                {real && <span>Real <Total cents={summary.realDifference} /></span>}
                {pending > 0 && <span className="month-index__pending">Previsto <Total cents={summary.forecast} /></span>}
                {kind === 'neutral' && 'Sin movimientos'}
              </span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}
