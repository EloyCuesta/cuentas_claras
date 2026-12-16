/**
 * «Comparar precios» de un producto (PRO-04), plegado dentro de su hoja en Productos: un punto por tienda, periodo
 * («Por mes | Por año») y unidad, con el precio por unidad, la cantidad comprada y la diferencia en € y en % frente
 * a la referencia. La referencia es el punto más antiguo salvo que se elija otro en «Comparar con».
 *
 * - Los cálculos (sin redondear) son de `shared/finance/prices.ts`; aquí solo se redondea al mostrar.
 * - Un punto en otra unidad que la referencia no tiene diferencia («Otra unidad»); sin porcentaje se muestra «—».
 * - Si algún punto comparado es de otra tienda, avisa una vez: cambiar de tienda no demuestra una subida.
 */
import { useMemo, useState } from 'react'
import { formatDate } from '#shared/common/dates.ts'
import { priceChange, pricePoints, type PriceGrouping, type PricePoint } from '#shared/finance/prices.ts'
import type { ProductObservation } from '#shared/finance/products.ts'
import { Segmented } from '../../../ui/forms.tsx'
import { formatAmount, formatPercent, formatPeriod, formatUnitPrice, GROUPING_OPTIONS } from '../priceText.ts'

const pointId = (p: PricePoint) => `${p.store}|${p.period}|${p.unit}`

export function PriceComparison({ id, observations }: { id: string; observations: readonly ProductObservation[] }) {
  const [by, setBy] = useState<PriceGrouping>('month')
  const [chosen, setChosen] = useState<string | null>(null)
  const points = useMemo(() => pricePoints(observations, by), [observations, by])
  const reference = points.find(p => pointId(p) === chosen) ?? points[0] ?? null
  const otherStore = reference !== null &&
    points.some(p => p !== reference && p.unit === reference.unit && p.store !== reference.store)

  return (
    <details className="prices">
      <summary>Comparar precios</summary>
      <div className="prices__body">
        <Segmented name={`${id}-by`} legend="Agrupar" value={by} options={GROUPING_OPTIONS}
          onChange={value => { setBy(value); setChosen(null) }} />
        {points.length === 0 ? (
          <p className="muted small">Sin precios para comparar: faltan importes, hay artículos por revisar o son devoluciones.</p>
        ) : <>
          {points.length > 1 && (
            <div className="field">
              <label className="field__label" htmlFor={`${id}-reference`}>Comparar con</label>
              <select id={`${id}-reference`} className="select" value={reference ? pointId(reference) : ''}
                onChange={e => setChosen(e.target.value)}>
                {points.map(p => (
                  <option key={pointId(p)} value={pointId(p)}>
                    {p.store} · {formatPeriod(p.period)} · {formatUnitPrice(p.unitPriceCents, p.unit)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <ul className="prices__list">
            {points.map(p => <PriceRow key={pointId(p)} point={p} reference={reference} />)}
          </ul>
          {otherStore && <p className="muted small prices__note">Cambiar de tienda no demuestra una subida en la misma tienda.</p>}
        </>}
      </div>
    </details>
  )
}

function PriceRow({ point, reference }: { point: PricePoint; reference: PricePoint | null }) {
  const isReference = point === reference
  const comparable = reference !== null && reference.unit === point.unit
  const change = priceChange(comparable ? reference : null, point)
  return (
    <li className="prices__row">
      <span className="prices__where">
        <strong>{point.store}</strong>
        <span>{formatPeriod(point.period)}</span>
        <span className="muted small">{point.dates.map(formatDate).join(', ')}</span>
      </span>
      <span className="prices__unit">{formatUnitPrice(point.unitPriceCents, point.unit)}</span>
      <span className="muted small">{formatAmount(point.quantity, point.unit)} comprados</span>
      <span className="prices__change">
        {isReference ? <span className="chip">Referencia</span>
          : !comparable ? <span className="muted small">Otra unidad</span>
          : <>{formatUnitPrice(change.cents, point.unit, 'always')} · {formatPercent(change.percent)}</>}
      </span>
    </li>
  )
}
