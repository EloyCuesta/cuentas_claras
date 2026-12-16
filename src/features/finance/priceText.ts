/**
 * Cómo se escriben los precios de Productos (PRO-04): «1,50 €/l», «3 l», «+13,3 %» y el periodo («Enero de 2026» o
 * «2026»). Los cálculos llegan sin redondear de `shared/finance/prices.ts`: aquí se redondea solo para mostrarlos.
 */
import { capitalize, formatMonthYear } from '#shared/common/dates.ts'
import { formatEuros } from '#shared/common/money.ts'
import type { PriceGrouping, PriceUnit } from '#shared/finance/prices.ts'

/** «Por mes | Por año», el mismo en cada producto y en la cesta fija. */
export const GROUPING_OPTIONS: { value: PriceGrouping; label: string }[] = [
  { value: 'month', label: 'Por mes' },
  { value: 'year', label: 'Por año' },
]

const measure = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 3 })
const percent = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' })

/** Unos céntimos reales, redondeados al céntimo. */
export const formatCents = (cents: number, sign: 'auto' | 'always' = 'auto') => formatEuros(Math.round(cents), sign)

/** «1,50 €/l». */
export const formatUnitPrice = (cents: number, unit: PriceUnit, sign: 'auto' | 'always' = 'auto') =>
  `${formatCents(cents, sign)}/${unit}`

/** «3 l», «0,75 kg». */
export const formatAmount = (amount: number, unit: PriceUnit) => `${measure.format(amount)} ${unit}`

/** «+13,3 %»; sin porcentaje, «—». */
export const formatPercent = (value: number | null) => value === null ? '—' : `${percent.format(value)} %`

/** «Enero de 2026» para «2026-01»; «2026» para un año. */
export function formatPeriod(period: string): string {
  if (period.length === 4) return period
  return capitalize(formatMonthYear(Number(period.slice(0, 4)), Number(period.slice(5, 7))))
}
