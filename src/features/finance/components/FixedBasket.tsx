/**
 * «Cesta fija» de Productos (PRO-04): lo que costaría en el periodo comparado lo comprado en el de referencia, con las
 * mismas cantidades y los mismos productos en los dos totales (`basketComparison` de `shared/finance/prices.ts`).
 *
 * - Usa los productos visibles con los filtros de producto y supermercado; los periodos los eligen sus selectores
 *   («Por mes | Por año»), no los filtros de año y mes de la página. Por defecto, el penúltimo frente al último.
 * - No es el gasto real (eso son los subtotales de arriba). Lo que no tiene precio en el periodo comparado se nombra
 *   y no se valora a cero: «Comparados n de m productos». Lo comprado en la referencia en otra unidad que la del
 *   producto (melón por kg y por ud) tampoco entra, y se dice: «En otra unidad, sin comparar: …».
 */
import { useMemo, useState } from 'react'
import { formatEuros } from '#shared/common/money.ts'
import { basketComparison, periodOf, percentChange, type PriceGrouping } from '#shared/finance/prices.ts'
import type { ProductObservation } from '#shared/finance/products.ts'
import { Segmented } from '../../../ui/forms.tsx'
import { formatCents, formatPercent, formatPeriod, GROUPING_OPTIONS } from '../priceText.ts'

export function FixedBasket({ observations, nameOf }: {
  observations: readonly ProductObservation[]
  nameOf: (key: string) => string
}) {
  const [by, setBy] = useState<PriceGrouping>('month')
  const [chosen, setChosen] = useState<{ reference: string; current: string } | null>(null)
  const periods = useMemo(() => [...new Set(observations.map(o => periodOf(o.paidDate, by)))].sort().reverse(),
    [observations, by])
  const reference = chosen && periods.includes(chosen.reference) ? chosen.reference : periods[1] ?? periods[0] ?? ''
  const current = chosen && periods.includes(chosen.current) ? chosen.current : periods[0] ?? ''
  const result = useMemo(() => basketComparison(observations, reference, current, by),
    [observations, reference, current, by])
  const total = result.compared.length + result.missing.length
  const choose = (patch: Partial<{ reference: string; current: string }>) =>
    setChosen({ reference, current, ...patch })

  return (
    <section className="sheet stack basket" aria-labelledby="basket-title">
      <h2 id="basket-title" className="section-title">Cesta fija</h2>
      <p className="muted small">Lo comprado en el periodo de referencia, con las mismas cantidades, a los precios del
        periodo comparado. No es lo que se gastó.</p>
      <Segmented name="basket-by" legend="Agrupar" value={by} options={GROUPING_OPTIONS}
        onChange={value => { setBy(value); setChosen(null) }} />
      {periods.length < 2 ? (
        <p className="muted small">Hace falta comprar en dos periodos para comparar la cesta.</p>
      ) : <>
        <div className="basket__periods">
          <div className="field">
            <label className="field__label" htmlFor="basket-reference">Periodo de referencia</label>
            <select id="basket-reference" className="select" value={reference}
              onChange={e => choose({ reference: e.target.value })}>
              {periods.map(p => <option key={p} value={p}>{formatPeriod(p)}</option>)}
            </select>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="basket-current">Periodo comparado</label>
            <select id="basket-current" className="select" value={current}
              onChange={e => choose({ current: e.target.value })}>
              {periods.map(p => <option key={p} value={p}>{formatPeriod(p)}</option>)}
            </select>
          </div>
        </div>
        {total === 0 ? (
          <p className="muted small">No hay productos con precio en el periodo de referencia.</p>
        ) : <>
          <div className="basket__totals">
            <div>
              <span className="muted small">{formatPeriod(reference)}</span>
              <strong>{formatCents(result.referenceCents)}</strong>
            </div>
            <div>
              <span className="muted small">{formatPeriod(current)}</span>
              <strong>{formatCents(result.currentCents)}</strong>
            </div>
            <div>
              <span className="muted small">Diferencia</span>
              <strong>
                {result.compared.length === 0 ? '—' : <>
                  {formatCents(result.currentCents - result.referenceCents, 'always')} ·{' '}
                  {formatPercent(percentChange(result.referenceCents, result.currentCents))}
                </>}
              </strong>
            </div>
          </div>
          <p className="small">Comparados {result.compared.length} de {total} productos</p>
          {result.missing.length > 0 && (
            <p className="muted small">Sin precio en el periodo comparado: {result.missing.map(nameOf).join(', ')}.</p>
          )}
          {result.excluded.length > 0 && (
            <p className="muted small">En otra unidad, sin comparar: {result.excluded
              .map(e => `${nameOf(e.key)} (${e.unit}, ${formatEuros(e.netCents)})`).join(', ')}.</p>
          )}
        </>}
      </>}
    </section>
  )
}
