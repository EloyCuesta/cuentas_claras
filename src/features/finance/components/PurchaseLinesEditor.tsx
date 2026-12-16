import { useState } from 'react'
import { formatEuros } from '#shared/common/money.ts'
import type { FieldErrors } from '#shared/common/validation.ts'
import { describeQuantity, PURCHASE_UNITS, readLineForm, type LineForm } from '#shared/finance/purchaseDetail.ts'
import type { PurchaseDetail } from '#shared/finance/types.ts'
import { Field } from '../../../ui/forms.tsx'
import { lineFieldId } from '../purchases.ts'

/**
 * Los artículos de una compra (PRO-02), en una lista compacta: una fila por artículo con su nombre, cantidad y formato,
 * importe y estado (el ojal hueco y «Por revisar» si falta revisarlo). Tocar una fila despliega su editor con
 * «Producto», «Cantidad», «Unidad», «Contenido», «Importe» y «Revisar más tarde». Una fila con errores se abre sola
 * cuando `showErrors`. Controlado: quien lo usa guarda los formularios y decide qué se envía. Los ajustes generales
 * se enseñan sin editar.
 */
export function PurchaseLinesEditor({ idPrefix, detail, forms, onChange, showErrors }: {
  idPrefix: string
  detail: PurchaseDetail
  forms: LineForm[]
  onChange: (forms: LineForm[]) => void
  showErrors: boolean
}) {
  const [open, setOpen] = useState<number | null>(null)
  const set = (index: number, patch: Partial<LineForm>) => onChange(forms.map((f, i) => i === index ? { ...f, ...patch } : f))

  return <div className="purchase-lines">
    {detail.lines.length > 0 && <ul className="ticket-rows" aria-label="Artículos">
      {detail.lines.map((original, i) => {
        const form = forms[i]
        const result = readLineForm(original, form)
        const line = result.ok ? result.line : original
        const errors: FieldErrors<LineForm> = result.ok ? {} : result.errors
        const expanded = open === i || (showErrors && !result.ok)
        const id = (field: keyof LineForm) => lineFieldId(idPrefix, i, field)
        const error = (field: keyof LineForm) => showErrors || open === i ? errors[field] : undefined
        const name = line.alias ?? line.rawName
        return <li key={i} className="ticket-row">
          <button type="button" className={`ticket-row__main label${form.review ? ' label--pending' : ''}`}
            aria-expanded={expanded} aria-controls={expanded ? id('name') + '-editor' : undefined} onClick={() => setOpen(expanded ? null : i)}>
            <span className="label__head" aria-hidden="true" />
            <span className="ticket-row__text">
              <strong>{name}</strong>
              <span className="ticket-row__meta">{describeQuantity(line)}{line.alias && ' · ' + line.rawName}
                {form.review && ' · Por revisar'}</span>
            </span>
            <span className="ticket-row__amount">{line.amountCents === null ? 'Sin importe' : formatEuros(line.amountCents)}
              {line.discountCents > 0 && ' − ' + formatEuros(line.discountCents)}</span>
          </button>
          {expanded && <fieldset className="ticket-line-editor" id={id('name') + '-editor'}>
            <legend>Artículo {i + 1}</legend>
            <Field id={id('name')} label="Producto" error={error('name')} hint={'En el ticket: ' + original.rawName}>
              {control => <input {...control} className="input" maxLength={200} value={form.name}
                onChange={e => set(i, { name: e.target.value })} />}
            </Field>
            <div className="purchase-line__fields">
              <Field id={id('quantity')} label="Cantidad" error={error('quantity')}>
                {control => <input {...control} className="input" inputMode="decimal" autoComplete="off" value={form.quantity}
                  onChange={e => set(i, { quantity: e.target.value })} />}
              </Field>
              <Field id={id('unit')} label="Unidad">
                {control => <select {...control} className="select" value={form.unit}
                  onChange={e => set(i, { unit: e.target.value as LineForm['unit'] })}>
                  {PURCHASE_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                </select>}
              </Field>
              <Field id={id('content')} label="Contenido" optional error={error('content')} hint="Por envase, en la unidad elegida.">
                {control => <input {...control} className="input" inputMode="decimal" autoComplete="off" value={form.content}
                  onChange={e => set(i, { content: e.target.value })} />}
              </Field>
              <Field id={id('amount')} label="Importe" optional error={error('amount')}
                hint={original.discountCents > 0 ? `Antes del descuento de ${formatEuros(original.discountCents)}.` : 'Antes de descuentos.'}>
                {control => <input {...control} className="input" inputMode="decimal" autoComplete="off" placeholder="0,00"
                  value={form.amount} onChange={e => set(i, { amount: e.target.value })} />}
              </Field>
            </div>
            <label className="checkbox">
              <input type="checkbox" checked={form.review} onChange={e => set(i, { review: e.target.checked })} />
              Revisar más tarde
            </label>
            {result.ok && <button type="button" className="btn btn--small" onClick={() => setOpen(null)}>Listo</button>}
          </fieldset>}
        </li>
      })}
    </ul>}
    {detail.adjustments.length > 0 && <ul className="ticket-rows" aria-label="Ajustes generales">
      {detail.adjustments.map((a, i) => <li key={i} className="ticket-row">
        <p className={`ticket-row__main label${a.needsReview ? ' label--pending' : ''}`}>
          <span className="label__head" aria-hidden="true" />
          <span className="ticket-row__text"><strong>{a.label}</strong>
            {a.needsReview && <span className="ticket-row__meta">Por revisar</span>}</span>
          <span className="ticket-row__amount">{a.amountCents === null ? 'Sin importe' : formatEuros(a.amountCents)}</span>
        </p>
      </li>)}
    </ul>}
  </div>
}
