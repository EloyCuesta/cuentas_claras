import { useRef, useState, type FormEvent } from 'react'
import { formatDate } from '#shared/common/dates.ts'
import { formatEuros } from '#shared/common/money.ts'
import { detailNetCents, lineToForm, readDetailForm } from '#shared/finance/purchaseDetail.ts'
import type { Movement } from '#shared/finance/types.ts'
import { ApiError } from '../../../api/client.ts'
import { describeStorageError } from '../../../api/storageErrors.ts'
import { Dialog, DialogError } from '../../../ui/Dialog.tsx'
import { useToast } from '../../../ui/toastContext.ts'
import { useFinance } from '../financeContext.ts'
import { firstLineErrorId, purchaseBase, type PurchaseBase } from '../purchases.ts'
import { PurchaseLinesEditor } from './PurchaseLinesEditor.tsx'

const EMPTY: PurchaseBase = { importId: '', revision: 0, detail: { lines: [], adjustments: [] } }

/**
 * «Detalle de la compra» (PRO-02): revisar después los artículos de un gasto pagado con ticket. Guarda con
 * `updatePurchase` (PUT /api/compras/:id), que nunca toca el gasto: ni el importe, ni la fecha, ni la categoría. Si los
 * artículos no suman lo mismo que el gasto, lo dice sin corregir nada.
 *
 * Estados: editando → guardando → cerrado con «Artículos guardados». Un error cualquiera vuelve a editando con el
 * mensaje y lo escrito intacto, y se puede reintentar. Un 409 (otro dispositivo cambió esta compra; FinanceProvider ya
 * ha releído) deja lo escrito a la vista pero desactiva «Guardar artículos»: lo escrito se basa en un detalle viejo y
 * guardarlo pisaría el cambio del otro (alias, agrupaciones, marcas). Solo «Volver a abrir» sigue, y carga el detalle
 * y la revisión releídos, descartando lo escrito. Si el gasto ya no tiene compra, se cierra.
 */
export function PurchaseDetailDialog({ movement: opened, onClose }: { movement: Movement; onClose: () => void }) {
  const { data, actions } = useFinance()
  // Tras releer (un 409 y «Volver a abrir»), la cabecera y el aviso usan el gasto de ahora, no el del momento de abrir.
  const movement = data.movements.find(m => m.id === opened.id) ?? opened
  const { notify } = useToast()
  const [base, setBase] = useState(() => purchaseBase([opened], opened.id) ?? EMPTY)
  const [forms, setForms] = useState(() => base.detail.lines.map(lineToForm))
  const [submitted, setSubmitted] = useState(false)
  const [stale, setStale] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const result = readDetailForm(base.detail, forms)
  const net = detailNetCents(result.ok ? result.detail : base.detail)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving.current || stale || !opened.purchase) return
    setSubmitted(true)
    if (!result.ok) {
      const id = firstLineErrorId('detail-line', result.errors)
      setTimeout(() => { if (id) document.getElementById(id)?.focus() })
      return
    }
    saving.current = true
    setBusy(true)
    setError(null)
    try {
      await actions.updatePurchase(movement.id, { importId: base.importId, revision: base.revision, detail: result.detail })
      notify('Artículos guardados')
      onClose()
    } catch (failure) {
      saving.current = false
      setBusy(false)
      if (failure instanceof ApiError && failure.status === 409) setStale(true)
      setError(describeStorageError(failure))
    }
  }

  const reopen = () => {
    const current = purchaseBase(data.movements, movement.id)
    if (!current) return onClose()
    setBase(current)
    setForms(current.detail.lines.map(lineToForm))
    setSubmitted(false)
    setStale(false)
    setError(null)
  }

  return (
    <Dialog title="Detalle de la compra" onClose={() => { if (!saving.current) onClose() }}>
      <form className="dialog__form" onSubmit={submit} noValidate>
        <div className="dialog__body">
          <p><strong>{movement.purchase?.storeName ?? movement.concept}</strong> · {formatDate(movement.paidDate)} · Gasto de{' '}
            {formatEuros(movement.amountCents)}</p>
          <p className="muted small">Cambiar los artículos no cambia el gasto ni el presupuesto.</p>
          {/* Sin región viva: cambia con cada tecla y un lector de pantalla lo anunciaría sin parar. */}
          {net !== movement.amountCents && <p className="notice notice--warning">
            Los artículos suman {formatEuros(net)}; el gasto es {formatEuros(movement.amountCents)}.</p>}
          {/* La clave cambia al volver a abrir: las filas desplegadas se pliegan con el detalle nuevo. */}
          <PurchaseLinesEditor key={base.revision + base.importId} idPrefix="detail-line" detail={base.detail}
            forms={forms} onChange={setForms} showErrors={submitted && !result.ok} />
          <DialogError message={error} />
          {stale && <button type="button" className="btn" onClick={reopen}>Volver a abrir</button>}
        </div>
        <div className="dialog__footer">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn--primary" disabled={busy || stale} aria-busy={busy}>Guardar artículos</button>
        </div>
      </form>
    </Dialog>
  )
}
