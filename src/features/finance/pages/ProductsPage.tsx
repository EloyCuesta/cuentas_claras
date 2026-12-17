import { useDeferredValue, useMemo, useState } from 'react'
import { capitalize, formatDate, MONTH_NAMES } from '#shared/common/dates.ts'
import { formatEuros } from '#shared/common/money.ts'
import {
  filterObservations, filteredSubtotalCents, groupProducts, productObservations, similarProducts, ticketsTotalCents,
  type ProductFilter, type ProductGroup, type ProductObservation,
} from '#shared/finance/products.ts'
import { generalAdjustments } from '#shared/finance/prices.ts'
import { describeQuantity } from '#shared/finance/purchaseDetail.ts'
import { describeStorageError } from '../../../api/storageErrors.ts'
import { EmptyState } from '../../../ui/EmptyState.tsx'
import { Icon } from '../../../ui/Icon.tsx'
import { useToast } from '../../../ui/toastContext.ts'
import { FixedBasket } from '../components/FixedBasket.tsx'
import { PriceComparison } from '../components/PriceComparison.tsx'
import { PurchasesSwitch } from '../components/PurchasesSwitch.tsx'
import { useFinance } from '../financeContext.ts'

const NO_FILTER: ProductFilter = { text: '', store: null, year: null, month: null }

const refs = (list: readonly ProductObservation[]) =>
  list.map(o => ({ movementId: o.movementId, revision: o.revision, position: o.position }))

/**
 * Productos (PRO-03, `#productos`): los artículos guardados de las compras, agrupados por su clave exacta
 * (`shared/finance/products.ts`), con su historial y filtros combinables de producto, supermercado, año y mes de pago.
 *
 * - «Subtotal de lo filtrado» suma los netos visibles; «Total de los tickets», lo que pagaron los tickets que aparecen.
 *   Ninguno es el presupuesto, que está en Compras.
 * - Las acciones usan todas las líneas del producto, no solo las filtradas: «Es el mismo producto» pone como alias el
 *   nombre del primero del par en las líneas del segundo; «Separar» quita los alias del grupo. Las dos van por
 *   `renameProduct`, todo o nada. Ante un 409 FinanceProvider relee y se puede repetir con las revisiones nuevas.
 * - Precios (PRO-04): cada producto pliega «Comparar precios» (PriceComparison) con sus líneas filtradas; la «Cesta
 *   fija» (FixedBasket) usa los filtros de producto y supermercado y elige sus propios periodos. Los cupones y otros
 *   ajustes del ticket no se reparten: van en «Ajustes sin asignar a un producto».
 */
export function ProductsPage() {
  const { data, actions } = useFinance()
  const { notify } = useToast()
  const [filter, setFilter] = useState<ProductFilter>(NO_FILTER)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const deferred = useDeferredValue(filter)

  const all = useMemo(() => productObservations(data.movements), [data.movements])
  const byKey = useMemo(() => new Map(groupProducts(all).map(g => [g.key, g])), [all])
  const suggestions = useMemo(() => similarProducts(all), [all])
  const stores = useMemo(() => [...new Set(all.map(o => o.storeName))].sort((a, b) => a.localeCompare(b, 'es')), [all])
  const years = useMemo(() => [...new Set(all.map(o => Number(o.paidDate.slice(0, 4))))].sort((a, b) => b - a), [all])
  const filtered = useMemo(() => filterObservations(all, deferred), [all, deferred])
  const groups = useMemo(() => groupProducts(filtered), [filtered])
  const forBasket = useMemo(() => filterObservations(all, { ...deferred, year: null, month: null }), [all, deferred])
  const adjustments = useMemo(() => generalAdjustments(data.movements, filtered), [data.movements, filtered])
  const adjustmentsCents = adjustments.reduce((sum, a) => sum + (a.amountCents ?? 0), 0)
  const nameOf = (key: string) => byKey.get(key)?.name ?? key
  const update = (patch: Partial<ProductFilter>) => setFilter(f => ({ ...f, ...patch }))
  const active = filter.text !== '' || filter.store !== null || filter.year !== null || filter.month !== null

  const rename = async (alias: string | null, lines: readonly ProductObservation[], message: string) => {
    if (busy || lines.length === 0) return
    setBusy(true)
    try {
      await actions.renameProduct({ alias, lines: refs(lines) })
      setConfirming(null)
      notify(message)
    } catch (failure) {
      notify(describeStorageError(failure), 'error')
    } finally {
      setBusy(false)
    }
  }
  const join = (a: ProductGroup, b: ProductGroup) => rename(a.name, b.observations, 'Productos agrupados')
  const split = (group: ProductGroup) => rename(null, group.observations.filter(o => o.hasAlias), 'Producto separado')

  return (
    <div className="page products">
      <header className="page-header page-header--purchases">
        <h1 className="page-title" tabIndex={-1}>Productos</h1>
      </header>
      <PurchasesSwitch current="productos" />
      {all.length === 0 ? (
        <EmptyState title="Todavía no hay artículos guardados">
          <p>Al confirmar un ticket en Compras se guardan sus artículos.</p>
        </EmptyState>
      ) : <>
        <section className="filters filters--open" aria-label="Buscar y filtrar productos">
          <div className="search">
            <Icon name="search" />
            <label className="sr-only" htmlFor="product-text">Buscar producto</label>
            <input id="product-text" type="search" className="input" placeholder="Buscar producto" value={filter.text}
              onChange={e => update({ text: e.target.value })} />
          </div>
          <div className="filters__panel products__filters">
            <div className="field">
              <label className="field__label" htmlFor="product-store">Supermercado</label>
              <select id="product-store" className="select" value={filter.store ?? ''}
                onChange={e => update({ store: e.target.value || null })}>
                <option value="">Todos</option>
                {stores.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="field__label" htmlFor="product-year">Año</label>
              <select id="product-year" className="select" value={filter.year ?? ''}
                onChange={e => update({ year: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Todos</option>
                {years.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="field__label" htmlFor="product-month">Mes</label>
              <select id="product-month" className="select" value={filter.month ?? ''}
                onChange={e => update({ month: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Todos</option>
                {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{capitalize(m)}</option>)}
              </select>
            </div>
            {active && <button type="button" className="btn btn--small filters__clear" onClick={() => setFilter(NO_FILTER)}>
              Quitar filtros
            </button>}
          </div>
        </section>

        <section className="sheet products__totals" aria-label="Totales de lo filtrado">
          <div>
            <span className="muted small">Subtotal de lo filtrado</span>
            <strong className="purchase-total">{formatEuros(filteredSubtotalCents(filtered))}</strong>
          </div>
          <div>
            <span className="muted small">Total de los tickets</span>
            <strong className="products__ticket-total">{formatEuros(ticketsTotalCents(data.movements, filtered))}</strong>
          </div>
          <p className="muted small products__note">El subtotal suma los artículos que ves; el total, lo que se pagó en
            esos tickets. El presupuesto está en Compras.</p>
        </section>

        {suggestions.length > 0 && (
          <section className="sheet stack" aria-labelledby="products-review-title">
            <h2 id="products-review-title" className="section-title">Para revisar</h2>
            <p className="muted small">Se parecen, pero solo se juntan si lo decides tú.</p>
            <ul className="products__suggestions">
              {suggestions.map(({ a, b }) => {
                const first = byKey.get(a)!
                const second = byKey.get(b)!
                return (
                  <li key={`${a}|${b}`} className="products__suggestion">
                    <span>«{first.name}» y «{second.name}»</span>
                    <button type="button" className="btn btn--small" disabled={busy} onClick={() => join(first, second)}
                      aria-label={`Es el mismo producto: «${first.name}» y «${second.name}»`}>Es el mismo producto</button>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {adjustments.length > 0 && (
          <section className="sheet stack" aria-labelledby="products-adjustments-title">
            <div className="section-head">
              <h2 id="products-adjustments-title" className="section-title">Ajustes sin asignar a un producto</h2>
              <strong className="products__price">{formatEuros(adjustmentsCents)}</strong>
            </div>
            <p className="muted small">Cupones y otros ajustes de estos tickets: no se reparten entre los productos ni
              cambian sus precios.</p>
            <ul className="products__history">
              {adjustments.map((a, i) => (
                <li key={`${a.movementId}-${i}`} className="products__row">
                  <span>{formatDate(a.paidDate)}</span>
                  <span>{a.storeName}</span>
                  <span>{a.label}</span>
                  <span className="products__price">{a.amountCents === null ? 'Sin importe' : formatEuros(a.amountCents)}</span>
                  {a.needsReview && <span className="products__meta"><span className="chip chip--warn">Por revisar</span></span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        <FixedBasket observations={forBasket} nameOf={nameOf} />

        {groups.length === 0 ? (
          <p className="muted">Ningún artículo coincide con los filtros.</p>
        ) : (
          <ul className="products__list">
            {groups.map(group => {
              const whole = byKey.get(group.key) ?? group
              const id = `product-${encodeURIComponent(group.key)}`
              return (
                <li key={group.key} className="sheet products__item">
                  <section aria-labelledby={id}>
                    <div className="section-head">
                      <h2 id={id} className="section-title">{group.name}</h2>
                      {whole.hasAlias && confirming !== group.key && (
                        <button type="button" className="btn btn--small" disabled={busy}
                          onClick={() => setConfirming(group.key)}>Separar</button>
                      )}
                    </div>
                    {whole.hasAlias && confirming === group.key && (
                      <div className="products__confirm" role="group" aria-label={`Separar ${group.name}`}>
                        <p>Cada artículo vuelve a su nombre del ticket.</p>
                        <button type="button" className="btn btn--small btn--primary" disabled={busy} aria-busy={busy || undefined}
                          onClick={() => split(whole)}>Sí, separar</button>
                        <button type="button" className="btn btn--small" onClick={() => setConfirming(null)}>Cancelar</button>
                      </div>
                    )}
                    <ul className="products__history">
                      {group.observations.map(o => (
                        <li key={`${o.movementId}-${o.position}`} className="products__row">
                          <span>{formatDate(o.paidDate)}</span>
                          <span>{o.storeName}</span>
                          <span>{describeQuantity(o)}</span>
                          <span className="products__price">
                            {o.netCents === null ? 'Sin importe' : formatEuros(o.netCents)}
                          </span>
                          {(o.needsReview || o.name !== o.rawName) && <span className="products__meta">
                            {o.needsReview && <span className="chip chip--warn">Por revisar</span>}
                            {o.name !== o.rawName && <span className="muted small">{o.rawName}</span>}
                          </span>}
                        </li>
                      ))}
                    </ul>
                    <PriceComparison id={`prices-${encodeURIComponent(group.key)}`} observations={group.observations} />
                  </section>
                </li>
              )
            })}
          </ul>
        )}
      </>}
    </div>
  )
}
