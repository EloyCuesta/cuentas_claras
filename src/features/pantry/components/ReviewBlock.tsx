import { useState } from 'react'
import type { Rhythms } from '#shared/pantry/pantry.ts'
import { needsReview } from '#shared/pantry/pantryRhythm.ts'
import type { PantryEventKind, PantryItem } from '#shared/pantry/types.ts'
import { Section } from '../../../ui/Section.tsx'
import { purchaseText } from './rhythmText.ts'
import { RhythmStatus } from './RhythmStatus.tsx'

/**
 * «Para revisar»: los productos que, por cuándo se compraron, puede que se
 * estén acabando, primero los que antes tocan, con «Queda», «Queda poco» y
 * «Se acabó». Muestra 3 y «Ver las n» si hay más, para que los productos
 * queden cerca (UX-05).
 */

const REVIEW_LIMIT = 3

export function ReviewBlock({
  items,
  rhythms,
  onMark,
}: {
  items: readonly PantryItem[]
  rhythms: Rhythms
  onMark: (item: PantryItem, kind: PantryEventKind) => void
}) {
  const [showAll, setShowAll] = useState(false)
  const pending = items
    .filter((item) => needsReview(rhythms.get(item.id)))
    .sort((a, b) => (rhythms.get(a.id)?.dueDate ?? '').localeCompare(rhythms.get(b.id)?.dueDate ?? '') || a.name.localeCompare(b.name, 'es'))
  if (pending.length === 0) return null
  const shown = showAll ? pending : pending.slice(0, REVIEW_LIMIT)
  return (
    <Section id="pantry-review" title={`Para revisar (${pending.length})`} className="pantry-review">
      <p className="section-sub">Según cuándo los compraste, puede que se estén acabando. ¿Cuánto queda?</p>
      <ul className="review-list">
        {shown.map((item) => {
          const rhythm = rhythms.get(item.id)
          return (
            <li key={item.id} className="review-item label label--pending">
              <span className="label__head" aria-hidden="true" />
              <div className="review-item__text">
                <span className="review-item__name">{item.name}</span>
                <span className="muted small">{purchaseText(rhythm)}</span>
                <RhythmStatus rhythm={rhythm} />
              </div>
              <div className="review-item__actions">
                <button type="button" className="btn" onClick={() => onMark(item, 'queda')}>
                  Queda<span className="sr-only"> {item.name}</span>
                </button>
                <button type="button" className="btn" onClick={() => onMark(item, 'poco')}>
                  Queda poco<span className="sr-only"> de {item.name}</span>
                </button>
                <button type="button" className="btn btn--primary" onClick={() => onMark(item, 'se_acabo')}>
                  Se acabó<span className="sr-only"> {item.name}</span>
                </button>
              </div>
            </li>
          )
        })}
      </ul>
      {pending.length > REVIEW_LIMIT && (
        <button type="button" className="link-btn section-more" onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Ver menos' : `Ver las ${pending.length}`}
        </button>
      )}
    </Section>
  )
}
