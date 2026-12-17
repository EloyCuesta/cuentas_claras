import type { Movement } from '#shared/finance/types.ts'
import { spaceLabel, type Space } from '../../api/space.ts'

/**
 * Lo que la feature hace con los dos espacios (Personal y Hogar) aparte de React: los textos, guardar en el otro
 * espacio, pasar un movimiento de uno a otro y el foco del selector al cambiar.
 */

/** El aviso al guardar o pasar un movimiento a un espacio: «Guardado en Personal.». */
export const savedInNotice = (space: Space): string => `Guardado en ${spaceLabel(space)}.`

/** La línea de Ajustes encima de Copias y Categorías: son las del espacio abierto. */
export const settingsSpaceNote = (space: Space): string =>
  space === 'personal'
    ? 'Las copias y las categorías de esta página son de tu espacio Personal.'
    : 'Las copias y las categorías de esta página son del espacio Hogar.'

export interface SaveInDeps {
  /** El espacio abierto. */
  open: Space
  /** Guardar en el abierto (la acción de siempre: entra en pantalla y relee). */
  saveHere: (movement: Movement) => Promise<void>
  /** Guardar en el otro, con su repositorio. */
  saveThere: (movement: Movement) => Promise<void>
  notify: (message: string) => void
  notifyTabs: (space: Space) => void
}

/**
 * Guarda un movimiento en `space`. En el abierto es guardar como siempre. En el otro no entra en pantalla (no es de
 * este espacio): se avisa con «Guardado en …» y a las pestañas que tengan abierto ese espacio.
 */
export async function saveMovementIn(space: Space, movement: Movement, deps: SaveInDeps): Promise<void> {
  if (space === deps.open) return deps.saveHere(movement)
  await deps.saveThere(movement)
  deps.notifyTabs(space)
  deps.notify(savedInNotice(space))
}

/**
 * Pasar un movimiento cambia los dos espacios: el abierto lo relee y avisa a sus pestañas en `move`; aquí se avisa
 * además a las del destino.
 */
export async function moveMovementTo(move: () => Promise<void>, target: Space, notifyTabs: (space: Space) => void): Promise<void> {
  await move()
  notifyTabs(target)
}

/** Si al editar cambió algo más que la categoría (y la hora de guardado): al pasarlo de espacio hay que guardarlo también. */
export function editedBesidesCategory(before: Movement, after: Movement): boolean {
  const keys = ['type', 'amountCents', 'concept', 'status', 'paidDate', 'dueDate', 'notes'] as const
  return keys.some((key) => (before[key] ?? null) !== (after[key] ?? null))
}

/**
 * Al cambiar de espacio, las cuentas se vuelven a montar (AdminApp, `key`) y el selector con ellas: el foco vuelve al
 * espacio elegido en lugar de perderse. Si la apertura falla, se olvida (el selector no está en la pantalla de error).
 */
let focusAfterSwitch = false

export function requestSpaceFocus(): void {
  focusAfterSwitch = true
}

export function forgetSpaceFocus(): void {
  focusAfterSwitch = false
}

/** Si había que devolver el foco al selector; lo consume. */
export function takeSpaceFocus(): boolean {
  const pending = focusAfterSwitch
  focusAfterSwitch = false
  return pending
}
