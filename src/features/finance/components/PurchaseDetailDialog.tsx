import { useRef, useState, type FormEvent } from 'react'
import { formatDate } from '#shared/common/dates.ts'
import { formatEuros } from '#shared/common/money.ts'
import { detailNetCents, lineToForm, readDetailForm } from '#shared/finance/purchaseDetail.ts'
import type { Movement } from '#shared/finance/types.ts'
import { describeStorageError } from '../../../api/storageErrors.ts'
import { Dialog, DialogError } from '../../../ui/Dialog.tsx'
import { useToast } from '../../../ui/toastContext.ts'
import { useFinance } from '../financeContext.ts'
import { firstLineErrorId } from '../purchases.ts'
import { PurchaseLinesEditor } from './PurchaseLinesEditor.tsx'

const EMPTY = { lines: [], adjustments: [] }

/**
 * «Detalle de la compra» (PRO-02): revisar después los artículos de un gasto pagado con ticket. Guarda con
 * `updatePurchase` (PUT /api/compras/:id), que nunca toca el gasto: ni el importe, ni la fecha, ni la categoría. Si los
 * artículos no suman lo mismo que el gasto, lo dice sin corregir nada.
 *
 * Estados: editando → guardando → cerrado con «Artículos guardados», o de vuelta a editando con el error del servidor y
 * lo escrito intacto. Ante un 409 (otro dispositivo cambió esta compra) FinanceProvider ya ha releído las cuentas; el
 * diálogo avisa y, si la persona vuelve a guardar, envía lo suyo con la revisión nueva de la misma compra (mismo
 * importId). Si la compra ya no es la misma, el servidor vuelve a responder 409 o 404 y no se pisa nada.
 */
export function PurchaseDetailDialog({ movement, onClose }: { movement: Movement; onClose: () => void }) {
  const { data, actions } = useFinance()
  const { notify } = useToast()
  const purchase = movement.purchase
  const detail = purchase?.detail ?? EMPTY
  const [forms, setForms] = useState(() => detail.lines.map(lineToForm))
  const [submitted, setSubmitted] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const result = readDetailForm(detail, forms)
  const net = detailNetCents(result.ok ? result.detail : detail)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving.current || !purchase) return
    setSubmitted(true)
    if (!result.ok) {
      const id = firstLineErrorId('detail-line', result.errors)
      setTimeout(() => { if (id) document.getElementById(id)?.focus() })
      return
    }
    const current = data.movements.find(m => m.id === movement.id)?.purchase
    const revision = conflict && current?.importId === purchase.importId ? current.revision ?? 0 : purchase.revision ?? 0
    saving.current = true
    setBusy(true)
    setError(null)
    try {
      await actions.updatePurchase(movement.id, { importId: purchase.importId, revision, detail: result.detail })
      notify('Artículos guardados')
      onClose()
    } catch (failure) {
      saving.current = false
      setBusy(false)
      setConflict(true)
      setError(describeStorageError(failure))
    }
  }

  return (
    <Dialog title="Detalle de la compra" onClose={() => { if (!saving.current) onClose() }}>
      <form className="dialog__form" onSubmit={submit} noValidate>
        <div className="dialog__body">
          <p><strong>{purchase?.storeName ?? movement.concept}</strong> · {formatDate(movement.paidDate)} · Gasto de{' '}
            {formatEuros(movement.amountCents)}</p>
          <p className="muted small">Cambiar los artículos no cambia el gasto ni el presupuesto.</p>
          {net !== movement.amountCents && <p className="notice notice--warning" role="status">
            Los artículos suman {formatEuros(net)}; el gasto es {formatEuros(movement.amountCents)}.</p>}
          <PurchaseLinesEditor idPrefix="detail-line" detail={detail} forms={forms} onChange={setForms}
            showErrors={submitted && !result.ok} />
          <DialogError message={error} />
        </div>
        <div className="dialog__footer">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn--primary" disabled={busy} aria-busy={busy}>Guardar artículos</button>
        </div>
      </form>
    </Dialog>
  )
}
