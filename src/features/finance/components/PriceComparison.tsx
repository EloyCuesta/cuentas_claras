import { useState } from 'react'
import { formatEuros } from '#shared/common/money.ts'
import { basket, percent, prices } from '../prices.ts'
import { key, type selectTickets } from '../products.ts'

function difference(before: number, after: number) {
  return formatEuros(Math.round(after - before), 'always') + ' ' + percent(before, after)
}

type Tickets = ReturnType<typeof selectTickets>

export function PriceComparison({ tickets }: { tickets: Tickets }) {
  const [period, setPeriod] = useState('7')
  const [base, setBase] = useState('')
  const [end, setEnd] = useState('')
  const groups = new Map<string, Tickets>()
  for (const ticket of tickets) {
    const id = ticket.date.slice(0, Number(period)) + ' · ' + key(ticket.purchase.storeName)
    const group = groups.get(id) ?? []
    group.push(ticket)
    groups.set(id, group)
  }
  const points = [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([id, group]) => ({
    id, label: id.slice(0, Number(period)) + ' · ' + group[0].purchase.storeName,
    cost: group.reduce((s, t) => s + t.movement.amountCents, 0),
    prices: prices(group.flatMap(t => t.rows.map(r => r.line))),
  }))
  const first = points.find(p => p.id === base) ?? points[0]
  const last = points.find(p => p.id === end) ?? points.at(-1)
  if (!first || !last) return null
  const fixed = basket(first.prices, last.prices)
  const options = points.map(p => <option key={p.id} value={p.id}>{p.label}</option>)
  return <section className="sheet stack" aria-label="Comparar precios">
    <div className="page-header">
      <h2 className="section-title">Evolución por tienda</h2>
      <select aria-label="Agrupar precios" className="select select--compact" value={period}
        onChange={e => setPeriod(e.target.value)}>
        <option value="7">Por mes</option><option value="4">Por año</option>
      </select>
    </div>
    <p className="muted small">Precio medio por cantidad, sin dudas, devoluciones ni ajustes generales. Cada unidad se compara por separado.</p>
    <div className="purchase-fields">
      <label>Referencia<select className="select" value={first.id} onChange={e => setBase(e.target.value)}>{options}</select></label>
      <label>Comparar con<select className="select" value={last.id} onChange={e => setEnd(e.target.value)}>{options}</select></label>
    </div>
    {first === last ? <p>Selecciona dos tiendas o periodos distintos para ver los cambios.</p> : <>
      <p>Tickets completos · {formatEuros(first.cost)} → {formatEuros(last.cost)} ({difference(first.cost, last.cost)})</p>
      <div className="purchase-impact">
        <strong>Cesta fija · {fixed.count} de {fixed.total} formatos comparables</strong>
        {fixed.count > 0 && <p>{formatEuros(fixed.before)} → {formatEuros(fixed.after)} ({difference(fixed.before, fixed.after)})</p>}
        <p className="muted small">Cantidades de referencia solo para los productos con precio en ambos grupos.</p>
      </div>
    </>}
    {points.map(point => <div key={point.id} className="stack stack--tight">
      <strong>{point.label}{point === first ? ' · Referencia' : point === last ? ' · Selección' : ''}</strong>
      {!point.prices.size && <p>Sin precios fiables.</p>}
      {[...point.prices].map(([id, p]) => {
        const ref = first.prices.get(id)
        const price = p.cents / p.quantity
        return <div key={id} className="page-header">
          <span>{p.name} · {p.quantity.toLocaleString('es-ES', { maximumFractionDigits: 6 })} {p.unit}</span>
          <strong>{formatEuros(Math.round(price))}/{p.unit}
            {ref && point !== first && ' (' + difference(ref.cents / ref.quantity, price) + ')'}</strong>
        </div>
      })}
    </div>)}
  </section>
}
