import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import type { MonthView, YearView } from '#shared/finance/summaryViews.ts'
import { describeStorageError } from '../../api/storageErrors.ts'
import { summaryApi } from './api.ts'
import { useFinance } from './financeContext.ts'

export type SummaryState<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; view: T }

/**
 * Espera la respuesta del servidor: una que llega tarde no pisa a la última pedida, y mientras llega la nueva se sigue
 * enseñando la anterior.
 */
function follow<T>(response: Promise<T>, latest: RefObject<number>, setState: Dispatch<SetStateAction<SummaryState<T>>>): void {
  const request = ++latest.current
  response.then(
    (view) => {
      if (latest.current === request) setState({ status: 'ready', view })
    },
    (error: unknown) => {
      if (latest.current === request) setState({ status: 'error', message: describeStorageError(error) })
    },
  )
}

/**
 * La plantilla mensual, que calcula el servidor (FIN-04): se pide de nuevo cuando cambian los datos (después de cada
 * escritura), la fecha de hoy o el mes.
 */
export function useMonthView(year: number, month: number): SummaryState<MonthView> {
  const { data, today } = useFinance()
  const [view, setView] = useState<SummaryState<MonthView>>({ status: 'loading' })
  const latest = useRef(0)
  useEffect(() => {
    follow(summaryApi.month(year, month, today), latest, setView)
  }, [data, today, year, month])
  return view
}

/** La plantilla anual, que calcula el servidor: se pide de nuevo cuando cambian los datos, la fecha de hoy o el año. */
export function useYearView(year: number): SummaryState<YearView> {
  const { data, today } = useFinance()
  const [view, setView] = useState<SummaryState<YearView>>({ status: 'loading' })
  const latest = useRef(0)
  useEffect(() => {
    follow(summaryApi.year(year, today), latest, setView)
  }, [data, today, year])
  return view
}
