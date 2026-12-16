import { ProductHistory } from '../components/ProductHistory.tsx'
import { useState } from 'react'
import { formatMonthYear, isInMonth, parseISODate } from '#shared/common/dates.ts'
import { formatEuros } from '#shared/common/money.ts'
import { indexCategories, topLevelId } from '#shared/finance/categories.ts'
import { monthPeriod, type YearMonth } from '#shared/finance/period.ts'
import { budgetLines } from '#shared/finance/summary.ts'
import type { Movement } from '#shared/finance/types.ts'
import { BudgetMeter } from '../../../ui/BudgetMeter.tsx'
import { Icon } from '../../../ui/Icon.tsx'
import { MovementList } from '../components/MovementList.tsx'
import { PeriodPicker } from '../components/PeriodPicker.tsx'
import { useFinance } from '../financeContext.ts'
import { FOOD } from '../purchases.ts'
import { BudgetEditor } from './BudgetsPage.tsx'

/** El presupuesto y el historial leen los mismos movimientos. Lo pendiente se muestra aparte. */
export function PurchasesPage({ products, month, years, onMonthChange, categoryId, onCategoryChange, onScan, onEdit, notice }: {
  products: boolean
  month: YearMonth
  years: number[]
  onMonthChange: (month: YearMonth) => void
  categoryId: string
  onCategoryChange: (id: string) => void
  onScan: () => void
  onEdit: (movement: Movement) => void
  notice: string
}) {
  const { data, today } = useFinance()
  const [editing, setEditing] = useState('')
  const map = indexCategories(data.categories)
  const lines = budgetLines(data.movements, data.categories, monthPeriod(month.year, month.month))
  const line = lines.find(l => l.category.id === topLevelId(categoryId, map)) ?? lines.find(l => l.category.id === FOOD)
  const history = data.movements.filter(m => m.type === 'gasto' && m.status === 'realizado' && m.paidDate &&
    isInMonth(m.paidDate, month.year, month.month) && (line ? topLevelId(m.categoryId, map) === line.category.id : m.purchase))
    .sort((a, b) => b.paidDate!.localeCompare(a.paidDate!) || b.createdAt.localeCompare(a.createdAt))
  const name = formatMonthYear(month.year, month.month)
  return (
    <div className="page purchases">
      <header className="page-header">
        <h1 className="page-title" tabIndex={-1}>{products ? 'Productos' : 'Compras'}</h1>
        <button type="button" className="btn btn--primary" onClick={onScan}><Icon name="upload" />Escanear ticket</button>
      </header>
      {!products && <section className="sheet stack" aria-label="Presupuesto de compras">
        <div className="page-header">
          <select className="select select--compact" aria-label="Presupuesto por categoría" value={line?.category.id ?? ''}
            onChange={e => { setEditing(''); onCategoryChange(e.target.value) }}>
            {!line && <option value="">Elige una categoría</option>}
            {lines.map(l => <option key={l.category.id} value={l.category.id}>{l.category.name}</option>)}
          </select>
          <PeriodPicker kind="mensual" value={month} current={parseISODate(today)!} years={years} onChange={onMonthChange} />
        </div>
        {notice && <p role="status" className="purchase-impact">{notice}</p>}
        {line ? <>
          <div className="page-header">
            <h2 className="section-title">Pagado en {name}</h2>
            {editing !== line.category.id && <button className="btn btn--small" type="button"
              onClick={() => setEditing(line.category.id)}>
              {line.budgetCents === null ? 'Fijar presupuesto' : 'Editar presupuesto'}
            </button>}
          </div>
          {line.budgetCents !== null ? <BudgetMeter line={line} /> : <div>
            <strong className="purchase-total">{formatEuros(line.spentCents)}</strong> · Sin presupuesto
            {line.pendingCents > 0 && <p className="budget__pending">{formatEuros(line.pendingCents)} pendientes de pagar</p>}
          </div>}
          {editing === line.category.id && <BudgetEditor line={line} onDone={() => setEditing('')} />}
        </> : <p>Elige una categoría de gasto o <a href="#ajustes">créala en Ajustes</a>.</p>}
      </section>}
      <div className="page-header">
        <h2 className="section-title">{products ? 'Historial de precios' : 'Tickets y cantidades'}</h2>
        {products ? <a href="#compras">Volver a Compras</a> : <a className="btn" href="#productos">Productos</a>}
      </div>
      <ProductHistory products={products} onEdit={onEdit} />
      {!products && <>
        <h2 className="section-title">Movimientos de {name}</h2>
        {history.length ? <MovementList movements={history} today={today} categories={map}
          rules={new Map(data.recurring.map(r => [r.id, r]))} onEdit={onEdit} onPay={onEdit} />
          : <p className="muted">Sin compras en {name}. Aquí verás los tickets y los gastos pagados a mano.</p>}
      </>}
    </div>
  )
}
