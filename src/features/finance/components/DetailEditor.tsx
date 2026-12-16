import { useState } from 'react'
import { centsToInput, formatEuros } from '#shared/common/money.ts'
import type { Movement, PurchaseDetail, PurchaseLine } from '#shared/finance/types.ts'
import { Dialog, DialogError } from '../../../ui/Dialog.tsx'
import { describeStorageError } from '../../../api/storageErrors.ts'
import { useFinance } from '../financeContext.ts'
import { discrepancy, formatQuantity } from '../detail.ts'

const empty: PurchaseLine = { rawName: '', alias: null, quantity: 1, unit: 'ud', content: null,
  amountCents: null, discountCents: 0, unitPriceCents: null, needsReview: true }

function decimal(value: number | null, label: string, change: (n: number | null) => void, money = true) {
  return <label>{label}
    <input className="input" type="number" step={money ? '0.01' : '0.000001'}
      defaultValue={value == null ? '' : money ? centsToInput(value).replace(',', '.') : value}
      onChange={e => change(e.target.value === '' ? null : money ? Math.round(e.target.valueAsNumber * 100) : e.target.valueAsNumber)} />
  </label>
}

export function DetailEditor({ detail, total, change }: {
  detail: PurchaseDetail
  total: number
  change: (value: PurchaseDetail) => void
}) {
  const { lines, adjustments } = detail
  const [originals] = useState(() => lines.map(l => l.rawName))
  const { data } = useFinance()
  const aliases = new Set(data.movements.flatMap(m => m.purchase?.detail?.lines.map(l => l.alias || l.rawName) ?? []))
  return <div className="stack stack--tight receipt">
    <strong>Revisar detalle del ticket ({lines.length})</strong>
    <p className="muted small">Abre un artículo para corregirlo. Corrige el nombre con un alias. Usa el mismo alias entre tiendas o uno distinto para separar productos. Las dudas quedan fuera de la comparación.</p>
    <datalist id="product-names">{[...aliases].map(name => <option key={name} value={name} />)}</datalist>
    {lines.map((l, i) => {
      const patch = (fields: Partial<PurchaseLine>) => change({ ...detail, lines: lines.map((row, j) => i === j ? { ...row, ...fields } : row) })
      return <details key={i} className="more-options">
        <summary>{l.rawName || 'Artículo nuevo'} · {formatQuantity(l)} · {l.amountCents == null ? 'Sin importe' : formatEuros(l.amountCents)}
          {l.unitPriceCents != null && ' · Precio unitario ' + formatEuros(l.unitPriceCents)}
          {l.discountCents > 0 && ' − ' + formatEuros(l.discountCents)}{l.needsReview && ' · Por revisar'}</summary>
        <div className="purchase-fields">
          <label>Nombre del ticket<input className="input" readOnly={!!originals[i]} maxLength={200} value={l.rawName}
            onChange={e => patch({ rawName: e.target.value })} /></label>
          <label>Alias privado<input className="input" list="product-names" maxLength={200} value={l.alias ?? ''}
            onChange={e => patch({ alias: e.target.value || null })} /></label>
          {decimal(l.quantity, 'Cantidad', n => patch({ quantity: n ?? 0 }), false)}
          {decimal(l.content, 'Contenido por envase', content => patch({ content }), false)}
          <label>Unidad<select className="select" value={l.unit} onChange={e => patch({ unit: e.target.value as PurchaseLine['unit'] })}>
            {['ud', 'kg', 'g', 'l', 'ml'].map(u => <option key={u}>{u}</option>)}
          </select></label>
          {decimal(l.unitPriceCents, 'Precio unitario (€)', unitPriceCents => patch({ unitPriceCents }))}
          {decimal(l.amountCents, 'Importe bruto (€)', amountCents => patch({ amountCents }))}
          {decimal(l.discountCents, 'Descuento (€)', n => patch({ discountCents: n ?? 0 }))}
          <label><input type="checkbox" checked={l.needsReview} onChange={e => patch({ needsReview: e.target.checked })} /> Por revisar</label>
        </div>
      </details>
    })}
    <div className="page-header">
      <button className="btn btn--small" type="button" onClick={() => change({ ...detail, lines: [...lines, empty] })}>Añadir artículo</button>
      {lines.length > originals.length && <button className="link-btn" type="button"
        onClick={() => change({ ...detail, lines: lines.slice(0, -1) })}>Quitar último añadido</button>}
    </div>
    {adjustments.map((a, i) => {
      const patch = (fields: Partial<typeof a>) => change({ ...detail, adjustments: adjustments.map((row, j) => i === j ? { ...row, ...fields } : row) })
      return <div className="purchase-fields" key={i}>
        {decimal(a.amountCents, a.label + ' · ajuste general (€)', amountCents => patch({ amountCents }))}
        <label><input type="checkbox" checked={a.needsReview} onChange={e => patch({ needsReview: e.target.checked })} /> Por revisar</label>
      </div>
    })}
    {discrepancy(detail, total) && <p className="notice notice--warning">{discrepancy(detail, total)}</p>}
  </div>
}

export function ReviewDialog({ movement, close }: { movement: Movement; close: (saved?: boolean) => void }) {
  const { actions } = useFinance()
  const purchase = movement.purchase!
  const [detail, setDetail] = useState<PurchaseDetail>(purchase.detail ?? { lines: [], adjustments: [] })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return <Dialog title="Editar artículos" onClose={() => { if (!busy) close() }}>
    <form className="dialog__form" onSubmit={async e => {
      e.preventDefault()
      if (busy) return
      setBusy(true)
      try {
        await actions.updatePurchase(movement.id, { importId: purchase.importId, revision: purchase.revision ?? 0, detail })
        close(true)
      } catch (failure) {
        setError(describeStorageError(failure))
        setBusy(false)
      }
    }}>
      <div className="dialog__body">
        <p>{purchase.storeName} · El gasto se mantiene en {formatEuros(movement.amountCents)}.</p>
        <DetailEditor detail={detail} change={setDetail} total={movement.amountCents} />
        <DialogError message={error} />
      </div>
      <div className="dialog__footer">
        <button className="btn" type="button" disabled={busy} onClick={() => close()}>Cancelar</button>
        <button className="btn btn--primary" disabled={busy}>Guardar detalle</button>
      </div>
    </form>
  </Dialog>
}
