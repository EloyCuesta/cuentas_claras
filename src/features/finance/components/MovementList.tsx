import { categoryPath, type CategoryMap } from '#shared/finance/categories.ts'
import { capitalize, formatDate, formatMonthYear } from '#shared/common/dates.ts'
import { effectiveDate } from '#shared/finance/summary.ts'
import type { ISODate } from '#shared/common/types.ts'
import type { Movement, RecurringRule } from '#shared/finance/types.ts'
import { Amount } from '../../../ui/Amount.tsx'
import { PayButton } from './DueList.tsx'
import { Icon } from '../../../ui/Icon.tsx'
import { lacksProducts } from '../purchases.ts'

function statusText(movement: Movement, today: ISODate): { text: string; late: boolean } {
  if (movement.status === 'realizado') {
    return { text: `${movement.type === 'gasto' ? 'Pagado' : 'Cobrado'} el ${formatDate(movement.paidDate)}`, late: false }
  }
  const due = movement.dueDate as ISODate
  return due < today
    ? { text: `Venció el ${formatDate(due)}`, late: true }
    : { text: `Vence el ${formatDate(due)}`, late: false }
}

/** «1 artículo», «3 artículos». */
const articles = (n: number) => `${n} ${n === 1 ? 'artículo' : 'artículos'}`

function MovementItem({
  movement,
  today,
  categories,
  rule,
  onEdit,
  onPay,
  onDetail,
  onAddProducts,
}: {
  movement: Movement
  today: ISODate
  categories: CategoryMap
  rule: RecurringRule | undefined
  onEdit: (movement: Movement) => void
  onPay: (movement: Movement) => void
  onDetail?: (movement: Movement) => void
  onAddProducts?: (movement: Movement) => void
}) {
  const pending = movement.status === 'pendiente'
  const detail = onDetail && movement.purchase?.detail ? onDetail : undefined
  const add = onAddProducts && lacksProducts(movement) ? onAddProducts : undefined
  const status = statusText(movement, today)
  const installment =
    movement.installmentNumber && rule?.installments ? `Cuota ${movement.installmentNumber} de ${rule.installments}` : 'Recurrente'

  return (
    <li className={`move label${pending ? ' move--pending label--pending' : ''}${status.late ? ' label--late' : ''}`}>
      <span className="label__head" aria-hidden="true" />
      <button type="button" className="move__main" onClick={() => onEdit(movement)}>
        <span className="move__text">
          <span className="move__concept">{movement.concept}</span>
          <span className="move__meta">
            {pending && <span className={`chip${status.late ? ' chip--late' : ''}`}>{status.late ? 'Vencido' : 'Pendiente'}</span>}
            <span className={status.late ? 'text-negative' : undefined}>{status.text}</span>
            <span>{categoryPath(movement.categoryId, categories)}</span>
            {movement.purchase && <span className="move__tag">Ticket de {movement.purchase.storeName}</span>}
            {detail && <span>{articles(movement.purchase!.detail!.lines.length)}</span>}
            {add && <span>Sin productos guardados</span>}
            {movement.recurringId && (
              <span className="move__tag">
                <Icon name="repeat" size={14} />
                {installment}
              </span>
            )}
          </span>
        </span>
        <Amount cents={movement.amountCents} type={movement.type} pending={pending} />
      </button>
      {(pending || detail || add) && (
        <div className="move__actions">
          {pending && <PayButton movement={movement} onPay={onPay} />}
          {detail && <button type="button" className="btn btn--small" onClick={() => detail(movement)}
            aria-label={`Ver artículos: ${movement.concept}`}>Ver artículos</button>}
          {add && <button type="button" className="btn btn--small" onClick={() => add(movement)}
            aria-label={`Añadir productos: ${movement.concept}`}>Añadir productos</button>}
        </div>
      )}
    </li>
  )
}

/**
 * Movimientos agrupados por mes (de la fecha de pago o la prevista). Con `onDetail` (Compras), un gasto con artículos
 * dice cuántos tiene y ofrece «Ver artículos»; con `onAddProducts`, uno con ticket y sin ellos dice «Sin productos
 * guardados» y ofrece «Añadir productos».
 */
export function MovementList({
  movements,
  today,
  categories,
  rules,
  onEdit,
  onPay,
  onDetail,
  onAddProducts,
}: {
  movements: Movement[]
  today: ISODate
  categories: CategoryMap
  rules: ReadonlyMap<string, RecurringRule>
  onEdit: (movement: Movement) => void
  onPay: (movement: Movement) => void
  onDetail?: (movement: Movement) => void
  onAddProducts?: (movement: Movement) => void
}) {
  const groups: { key: string; title: string; items: Movement[] }[] = []
  for (const movement of movements) {
    const key = effectiveDate(movement).slice(0, 7)
    let group = groups.at(-1)
    if (!group || group.key !== key) {
      group = { key, title: capitalize(formatMonthYear(Number(key.slice(0, 4)), Number(key.slice(5, 7)))), items: [] }
      groups.push(group)
    }
    group.items.push(movement)
  }

  return (
    <div className="move-groups">
      {groups.map((group) => (
        <section key={group.key} className="move-group" aria-label={group.title}>
          <h2 className="move-group__title">{group.title}</h2>
          <ul className="move-list">
            {group.items.map((movement) => (
              <MovementItem
                key={movement.id}
                movement={movement}
                today={today}
                categories={categories}
                rule={movement.recurringId ? rules.get(movement.recurringId) : undefined}
                onEdit={onEdit}
                onPay={onPay}
                onDetail={onDetail}
                onAddProducts={onAddProducts}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
