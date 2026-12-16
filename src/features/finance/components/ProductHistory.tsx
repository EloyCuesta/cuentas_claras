import { PriceComparison } from './PriceComparison.tsx'
import { useState } from 'react'
import { formatDate } from '#shared/common/dates.ts'
import { formatEuros } from '#shared/common/money.ts'
import type { Movement } from '#shared/finance/types.ts'
import { useFinance } from '../financeContext.ts'
import { discrepancy, formatQuantity, net } from '../detail.ts'
import { ambiguous, key, productName, selectTickets } from '../products.ts'
import { ReviewDialog } from './DetailEditor.tsx'

const all = { product: '', store: '', year: '', month: '' }

export function ProductHistory({ products, onEdit }: { products: boolean; onEdit: (m: Movement) => void }) {
  const { data } = useFinance()
  const [filters, setFilters] = useState(all)
  const [editing, edit] = useState<Movement | null>(null)
  const tickets = selectTickets(data.movements, all)
  const selected = selectTickets(data.movements, filters)
  const rows = selected.flatMap(t => t.rows)
  const subtotal = rows.reduce((sum, r) => sum + (net(r.line) ?? 0), 0)
  function filter(field: keyof typeof all, label: string, values: string[]) {
    const options = new Map(values.map(v => [key(v), v]))
    return <label>{label}<select aria-label={label} className="select" value={filters[field]}
      onChange={e => setFilters({ ...filters, [field]: e.target.value })}>
      <option value="">Todos</option>
      {[...options].sort().map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select></label>
  }
  return <section className="stack receipt" aria-label="Consulta de tickets">
    <div className="sheet stack">
      <div className="purchase-fields">
        {filter('product', 'Producto', tickets.flatMap(t => t.rows.map(r => productName(r.line))))}
        {filter('store', 'Supermercado', tickets.map(t => t.purchase.storeName))}
        {filter('month', 'Mes de pago', tickets.map(t => t.date.slice(5, 7)))}
        {filter('year', 'Año de pago', tickets.map(t => t.date.slice(0, 4)))}
      </div>
      <div className="page-header">
        <strong>Subtotal filtrado · {formatEuros(subtotal)}</strong>
        <button type="button" className="link-btn" onClick={() => setFilters(all)}>Limpiar filtros</button>
      </div>
      <p className="muted small">Artículos con importe, sin ajustes generales. Total de tickets completos · {formatEuros(selected.reduce((s, t) => s + t.movement.amountCents, 0))}</p>
    </div>
    {products && <PriceComparison tickets={selected} />}
    {!selected.length && <p>Sin tickets para esta selección.</p>}
    {products && !rows.length && <p>Sin artículos. Añade el detalle desde Compras.</p>}
    {selected.map(({ movement, purchase, date, rows }) => <article key={movement.id} className="sheet stack stack--tight">
      <div className="page-header">
        <h3 className="section-title">{purchase.storeName} · {formatDate(date)}</h3>
        <strong>Ticket · {formatEuros(movement.amountCents)}</strong>
      </div>
      {rows.map(({ line }, i) => <div key={i} className="page-header">
        <span>{productName(line)} · {formatQuantity(line)}
          {line.alias && ' (' + line.rawName + ')'}
          {(line.needsReview || ambiguous(line) || line.amountCents === null) && ' · Por revisar'}</span>
        <strong>{line.amountCents == null ? 'Sin importe' : formatEuros(net(line)!)}{line.discountCents > 0 && ' (−' + formatEuros(line.discountCents) + ')'}</strong>
      </div>)}
      {purchase.detail?.adjustments.map((a, i) => <p key={i}>Ajuste general · {a.label} · {a.amountCents == null ? 'Sin importe' : formatEuros(a.amountCents)}{a.needsReview && ' · Por revisar'}</p>)}
      {purchase.detail && discrepancy(purchase.detail, movement.amountCents) && <p className="notice notice--warning">{discrepancy(purchase.detail, movement.amountCents)}</p>}
      <div className="page-header">
        <button type="button" className="btn btn--small" onClick={() => edit(movement)}>Editar artículos</button>
        <button type="button" className="link-btn" onClick={() => onEdit(movement)}>Editar gasto</button>
      </div>
    </article>)}
    {editing && <ReviewDialog movement={editing} close={saved => { edit(null); if (saved) setFilters(all) }} />}
  </section>
}
