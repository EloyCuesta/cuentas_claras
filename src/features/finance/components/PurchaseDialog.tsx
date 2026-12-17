import { useRef, useState, type FormEvent } from 'react'
import { formatDate, formatMonthYear, parseISODate } from '#shared/common/dates.ts'
import { centsToInput, formatEuros, parseAmount } from '#shared/common/money.ts'
import { categoryOptions, categoryPath, indexCategories, topLevelId } from '#shared/finance/categories.ts'
import { monthPeriod } from '#shared/finance/period.ts'
import { budgetLines } from '#shared/finance/summary.ts'
import { detailNetCents, draftToDetail, lineToForm, readDetailForm } from '#shared/finance/purchaseDetail.ts'
import type { Movement, PurchaseDetail } from '#shared/finance/types.ts'
import type { TicketDraft } from '#shared/tickets/types.ts'
import { TicketScanDialog } from '../../tickets/index.ts'
import { ApiError } from '../../../api/client.ts'
import { Dialog, DialogError } from '../../../ui/Dialog.tsx'
import { AmountInput, DateInput, Field } from '../../../ui/forms.tsx'
import { focusFirstError } from '../../../ui/helpers.ts'
import { describeStorageError } from '../../../api/storageErrors.ts'
import { purchaseReader } from '../api.ts'
import { useFinance } from '../financeContext.ts'
import { purchaseSpaceNote } from '../spaces.ts'
import type { PurchaseResult } from '../FinanceRepository.ts'
import { firstLineErrorId, lacksProducts, purchaseMatches, supermarket, ticketMismatch } from '../purchases.ts'
import { PurchaseLinesEditor } from './PurchaseLinesEditor.tsx'

interface Props {
  onClose: () => void
  onSaved: (result: PurchaseResult) => void
  /** Tras guardar los productos de un gasto que ya existía (con `updatePurchase`), con el gasto devuelto. */
  onProductsSaved: (movement: Movement) => void
}

/**
 * El escáner solo recibe la lectura privada; la compra se registra al confirmar. Con `target` (un gasto con ticket y
 * sin productos, desde «Añadir productos»), el ticket leído solo aporta sus artículos a ese gasto.
 */
export function PurchaseDialog({ target, ...props }: Props & { target?: Movement }) {
  return <TicketScanDialog actions={purchaseReader} onClose={props.onClose}
    renderPurchase={(draft, images, restart) => target
      ? <AddProducts target={target} draft={draft} restart={restart} onClose={props.onClose} onSaved={props.onProductsSaved} />
      : <ConfirmPurchase {...props} draft={draft} images={images} restart={restart} />} />
}

/**
 * Guardar los productos en un gasto que ya existe: PUT /api/compras/:id (`updatePurchase`) con el `importId` y la
 * revisión del gasto guardado, nunca otro gasto ni otro importe, fecha o categoría. La revisión es la del gasto al
 * abrir: si otro dispositivo lo cambió, el 409 se enseña como en «Detalle de la compra» y ya no se puede guardar (lo
 * leído pisaría su cambio).
 */
function useSaveProducts(onSaved: (movement: Movement) => void) {
  const { actions } = useFinance()
  const saving = useRef(false)
  const [busy, setBusy] = useState(false)
  const [stale, setStale] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async (target: Movement, detail: PurchaseDetail) => {
    if (saving.current || stale || !target.purchase) return
    saving.current = true
    setBusy(true)
    setError(null)
    try {
      onSaved(await actions.updatePurchase(target.id,
        { importId: target.purchase.importId, revision: target.purchase.revision ?? 0, detail }))
    } catch (failure) {
      saving.current = false
      setBusy(false)
      if (failure instanceof ApiError && failure.status === 409) setStale(true)
      setError(describeStorageError(failure))
    }
  }
  return { save, saving, busy, stale, error }
}

/** «Añadir productos» (F2): la cabecera del gasto guardado y los artículos leídos. Un ticket que no cuadra avisa sin bloquear. */
function AddProducts({ target, draft, restart, onClose, onSaved }: {
  target: Movement
  draft: TicketDraft
  restart: () => void
  onClose: () => void
  onSaved: (movement: Movement) => void
}) {
  const [detail] = useState(() => draftToDetail(draft.ticket))
  const [forms, setForms] = useState(() => detail.lines.map(lineToForm))
  const [submitted, setSubmitted] = useState(false)
  const products = useSaveProducts(onSaved)
  const lines = readDetailForm(detail, forms)
  const hasDetail = detail.lines.length > 0 || detail.adjustments.length > 0
  const mismatch = ticketMismatch(draft.ticket, target)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (!lines.ok) {
      const id = firstLineErrorId('add-line', lines.errors)
      setTimeout(() => { if (id) document.getElementById(id)?.focus() })
      return
    }
    if (hasDetail) void products.save(target, lines.detail)
  }

  return (
    <Dialog title="Añadir productos" onClose={() => { if (!products.saving.current) onClose() }}>
      <form className="dialog__form" onSubmit={submit} noValidate>
        <div className="dialog__body">
          <p><strong>{target.purchase?.storeName ?? target.concept}</strong> · {formatDate(target.paidDate)} · Gasto de{' '}
            {formatEuros(target.amountCents)}</p>
          <p className="muted small">Cambiar los artículos no cambia el gasto ni el presupuesto.</p>
          {mismatch && <p className="notice notice--warning">{mismatch}</p>}
          <PurchaseLinesEditor idPrefix="add-line" detail={detail} forms={forms} onChange={setForms}
            showErrors={submitted && !lines.ok} />
          {lines.ok && hasDetail && detailNetCents(lines.detail) !== target.amountCents &&
            <p className="muted small">Los artículos suman {formatEuros(detailNetCents(lines.detail))}; el gasto es {formatEuros(target.amountCents)}.</p>}
          <button type="button" className="link-btn" disabled={products.busy} onClick={restart}>Volver a leer</button>
          <DialogError message={products.error} />
        </div>
        <div className="dialog__footer">
          <button type="button" className="btn" disabled={products.busy} onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn--primary" disabled={products.busy || products.stale || !hasDetail}
            aria-busy={products.busy}>Guardar los productos</button>
        </div>
      </form>
    </Dialog>
  )
}

/**
 * Revisar la cabecera y los artículos, resolver posibles coincidencias y confirmar una vez (PRO-02). Los artículos se
 * proponen con `draftToDetail` y se ven desplegados; con «Guardar los artículos» (marcada) viajan con el gasto en la
 * misma petición, y sin ella solo se guarda la cabecera. Un artículo con errores solo bloquea si se guardan. Las
 * imágenes nunca se envían.
 *
 * Si el gasto ya existe sin productos, el ticket solo aporta sus artículos («Guardar los productos», con
 * `useSaveProducts`): el mismo ticket ya apuntado (F3) o, entre los gastos del mismo importe y fecha, uno con ticket y
 * sin productos (F4, quizá otra foto del mismo papel). La revisión es la del gasto al abrir el diálogo.
 */
function ConfirmPurchase({ draft, images, restart, onSaved, onProductsSaved, onClose }: Props & {
  draft: TicketDraft
  images: string[]
  restart: () => void
}) {
  const { space, data, today, actions } = useFinance()
  const { ticket, importId, sourceFingerprint } = draft
  const [amount, setAmount] = useState(ticket.totalCents === null ? '' : centsToInput(ticket.totalCents))
  const [store, setStore] = useState(ticket.storeName)
  const [date, setDate] = useState(ticket.date ?? today)
  const [category, setCategory] = useState(() => supermarket(data.categories))
  const [checked, setChecked] = useState(false)
  const [choice, setChoice] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [detail] = useState(() => draftToDetail(ticket))
  const [forms, setForms] = useState(() => detail.lines.map(lineToForm))
  const [saveLines, setSaveLines] = useState(true)
  const [detailOpen, setDetailOpen] = useState(ticket.lines.length > 0)
  const saving = useRef(false)
  const [opened] = useState(data.movements)
  const products = useSaveProducts(onProductsSaved)
  const hasDetail = detail.lines.length > 0 || detail.adjustments.length > 0
  const lines = readDetailForm(detail, forms)
  const map = indexCategories(data.categories)
  const parsed = parseAmount(amount)
  const period = parseISODate(date)
  const input = {
    importId: importId ?? '', sourceFingerprint: sourceFingerprint ?? '', storeName: store.trim(),
    paidDate: date, amountCents: parsed.ok ? parsed.cents : 0, categoryId: category,
    detail: saveLines && hasDetail && lines.ok ? lines.detail : undefined,
  }
  const { existing, similar, manual } = purchaseMatches(data.movements, input)
  const target = manual.find(m => choice === 'link-' + m.id && m.categoryId === category)
  const separate = choice === 'new'
  // El gasto que recibe los productos, tal como estaba al abrir (su revisión): si otra pestaña los guarda entretanto,
  // la relectura no quita lo escrito; el guardado da 409 y no pisa.
  const pinned = (m: Movement) => opened.find(o => o.id === m.id) ?? m
  // Sin artículos leídos no hay productos que añadir.
  const addable = hasDetail ? purchaseMatches(opened, input).bare : []
  const chosen = existing ? (lacksProducts(pinned(existing)) ? existing : undefined) : addable.find(m => choice === 'add-' + m.id)
  const addTo = hasDetail && chosen ? pinned(chosen) : undefined
  // Con «Añadir los productos a …» el gasto ya existe: su total, tienda, fecha y categoría no se tocan.
  const locked = !existing && addTo !== undefined
  const keepLines = saveLines || addTo !== undefined
  const uncertain = ticket.totalCents !== null && ticket.totalCents === input.amountCents &&
    (ticket.check.status !== 'cuadra' || ticket.issues.length > 0)
  const errors = {
    amount: !parsed.ok ? parsed.error : undefined,
    store: !input.storeName ? 'Escribe la tienda.' : undefined,
    date: !period ? 'Indica la fecha de pago.' : undefined,
    category: map.get(category)?.type !== 'gasto' ? 'Elige una categoría de gasto.' : undefined,
    choice: similar.length && !target && !separate && !addTo ? 'Elige si es el mismo gasto u otra compra.' : undefined,
    check: uncertain && !checked ? 'Comprueba el total y confírmalo o corrígelo.' : undefined,
  }
  const lineErrors = keepLines && hasDetail && !lines.ok ? lines.errors : null
  const line = period && budgetLines(data.movements, data.categories, monthPeriod(period.year, period.month))
    .find(l => l.category.id === topLevelId(category, map))
  const delta = target || addTo ? 0 : input.amountCents
  const change = () => { setChoice(''); setError(null) }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving.current || products.saving.current || (existing && !addTo)) return
    setSubmitted(true)
    if (!addTo && Object.values(errors).some(Boolean)) {
      focusFirstError(errors, [['amount', 'buy-amount'], ['store', 'buy-store'], ['date', 'buy-date'],
        ['category', 'buy-category'], ['choice', 'buy-choice'], ['check', 'buy-check']])
      return
    }
    if (lineErrors) {
      // Las filas con errores se despliegan al pintar: el foco va después.
      setDetailOpen(true)
      const id = firstLineErrorId('buy-line', lineErrors)
      setTimeout(() => { if (id) document.getElementById(id)?.focus() })
      return
    }
    if (addTo) return void (lines.ok && hasDetail && products.save(addTo, lines.detail))
    if (!importId || !sourceFingerprint) return setError('Falta la identificación del ticket. Vuelve a leerlo.')
    saving.current = true
    setBusy(true)
    setError(null)
    try {
      onSaved(await actions.confirmPurchase({ ...input, movementId: target?.id, separate }))
    } catch (failure) {
      saving.current = false
      setBusy(false)
      setError(describeStorageError(failure))
    }
  }

  return (
    <Dialog title="Confirmar compra" onClose={() => { if (!saving.current && !products.saving.current) onClose() }}>
      <form className="dialog__form" onSubmit={submit} noValidate>
        <div className="dialog__body">
          <p className="muted small" data-testid="compra-espacio">{purchaseSpaceNote(space)}</p>
          {existing ? <>
            <p role="status">Este ticket ya está apuntado. {existing.concept}, {formatEuros(existing.amountCents)}
              {' '}el {formatDate(existing.paidDate)}.</p>
            {addTo && <>
              <p>Sin productos guardados.</p>
              <p className="muted small">Cambiar los artículos no cambia el gasto ni el presupuesto.</p>
              <PurchaseLinesEditor idPrefix="buy-line" detail={detail} forms={forms} onChange={setForms}
                showErrors={submitted && lineErrors !== null} />
            </>}
          </> : <>
            <Field id="buy-amount" label="Total pagado" error={submitted ? errors.amount : undefined}
              hint={ticket.totalCents === null ? 'Falta el total. Escribe lo pagado tras descuentos y cupones.' : undefined}>
              {control => <AmountInput control={{ ...control, disabled: locked }} value={amount} autoFocus={!ticket.totalCents}
                onChange={v => { setAmount(v); setChecked(false); change() }} />}
            </Field>
            <div className="purchase-fields">
              <Field id="buy-store" label="Tienda" error={submitted ? errors.store : undefined}>
                {control => <input {...control} disabled={locked} className="input" maxLength={200} value={store}
                  onChange={e => setStore(e.target.value)} />}
              </Field>
              <Field id="buy-date" label="Fecha de pago" error={submitted ? errors.date : undefined}
                hint={!ticket.date && date === today ? 'Sin fecha legible. Se propone hoy.' : undefined}>
                {control => <DateInput control={{ ...control, disabled: locked }} today={today} value={date} onChange={v => { setDate(v); change() }} />}
              </Field>
            </div>
            <Field id="buy-category" label="Categoría" error={submitted ? errors.category : undefined}>
              {control => <select {...control} disabled={locked} className="select" value={map.has(category) ? category : ''}
                onChange={e => { setCategory(e.target.value); change() }}>
                <option value="">Elige una categoría</option>
                {categoryOptions(data.categories, 'gasto').map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>}
            </Field>
            {similar.length > 0 && <Field id="buy-choice" label="Ya hay gastos del mismo importe y fecha"
              error={submitted ? errors.choice : undefined}>
              {control => <select {...control} className="select" value={target || separate || addTo ? choice : ''}
                onChange={e => {
                  const value = e.target.value
                  const match = manual.find(m => 'link-' + m.id === value)
                  if (match) setCategory(match.categoryId)
                  setChoice(value)
                  setError(null)
                }}>
                <option value="">Comprueba si ya lo apuntaste</option>
                {manual.map(m => <option key={m.id} value={'link-' + m.id}>
                  Vincular a {m.concept} · {categoryPath(m.categoryId, map)}
                </option>)}
                {addable.map(m => <option key={m.id} value={'add-' + m.id}>
                  Añadir los productos a {m.concept} · {categoryPath(m.categoryId, map)}
                </option>)}
                <option value="new">Es otra compra distinta</option>
              </select>}
            </Field>}
            {line && period && parsed.ok && !errors.choice && <p className="purchase-impact" role="status">
              {line.category.name} en {formatMonthYear(period.year, period.month)}.{' '}
              {target || addTo ? 'Ya está incluido. ' : ''}
              {line.leftCents === null ? <>Pagado con este ticket <strong>{formatEuros(line.spentCents + delta)}</strong></>
                : <strong>{line.leftCents >= delta ? 'Quedarán ' : 'Exceso de '}{formatEuros(Math.abs(line.leftCents - delta))}</strong>}
            </p>}
            {uncertain && <div>
              <label className="notice notice--warning">
                <input id="buy-check" type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)}
                  aria-describedby={submitted && errors.check ? 'buy-warning' : undefined} />
                He comprobado el total de {formatEuros(input.amountCents)} en el ticket
              </label>
              {submitted && errors.check && <p id="buy-warning" className="field__error">{errors.check}</p>}
            </div>}
            <details className="more-options" open={detailOpen} onToggle={e => setDetailOpen(e.currentTarget.open)}>
              <summary>Revisar detalle del ticket ({ticket.lines.length})</summary>
              <div className="stack stack--tight">
                <p>Las imágenes no se guardan.</p>
                {hasDetail && !addTo && <label className="checkbox">
                  <input type="checkbox" checked={saveLines} onChange={e => setSaveLines(e.target.checked)} />
                  Guardar los artículos
                </label>}
                {ticket.issues.map((issue, i) => <p key={i} className="muted small">{issue}</p>)}
                <PurchaseLinesEditor idPrefix="buy-line" detail={detail} forms={forms} onChange={setForms}
                  showErrors={submitted && lineErrors !== null} />
                {lines.ok && hasDetail && parsed.ok && detailNetCents(lines.detail) !== input.amountCents &&
                  <p className="muted small">Los artículos suman {formatEuros(detailNetCents(lines.detail))}; el gasto es {formatEuros(input.amountCents)}.</p>}
                {images.map((url, i) => <img className="purchase-photo" src={url} alt={`Ticket, imagen ${i + 1}`} key={url} />)}
              </div>
            </details>
          </>}
          <button type="button" className="link-btn" disabled={busy || products.busy} onClick={restart}>Volver a leer</button>
          <DialogError message={error ?? products.error} />
        </div>
        <div className="dialog__footer">
          <button type="button" className="btn" disabled={busy || products.busy} onClick={onClose}>Cancelar</button>
          {existing && !addTo ? <button type="button" className="btn btn--primary"
            onClick={() => onSaved({ movementId: existing.id, result: 'existing', movement: existing })}>Ver compra</button>
            : <button type="submit" className="btn btn--primary" disabled={busy || products.busy || (products.stale && !!addTo)}
              aria-busy={busy || products.busy}>
              {addTo ? 'Guardar los productos' : target ? 'Vincular sin sumar' : 'Confirmar compra'}
            </button>}
        </div>
      </form>
    </Dialog>
  )
}
