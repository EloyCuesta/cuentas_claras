import { useEffect, useRef } from 'react'
import { setSpace, spaceLabel, useSpace, type Space } from '../../../api/space.ts'

const SPACES: Space[] = ['personal', 'hogar']

/**
 * Al cambiar de espacio, las cuentas se vuelven a montar (AdminApp, `key`) y este selector con ellas: el foco
 * vuelve al espacio elegido en lugar de perderse.
 */
let focusAfterSwitch = false

/**
 * «Personal | Hogar»: el espacio abierto. Son radios nativos (las flechas cambian de uno a otro) con el aspecto
 * del interruptor de opciones.
 */
export function SpaceSwitch() {
  const space = useSpace()
  const checked = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!focusAfterSwitch) return
    focusAfterSwitch = false
    checked.current?.focus()
  }, [])

  return (
    <div className="segmented__options space-switch" role="radiogroup" aria-label="Espacio" data-testid="selector-espacio">
      {SPACES.map((option) => (
        <label key={option} className="segmented__option">
          <input
            ref={option === space ? checked : undefined}
            type="radio"
            name="espacio"
            value={option}
            checked={option === space}
            onChange={() => {
              focusAfterSwitch = true
              setSpace(option)
            }}
          />
          <span>{spaceLabel(option)}</span>
        </label>
      ))}
    </div>
  )
}
