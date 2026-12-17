import { useSyncExternalStore } from 'react'

/**
 * El espacio abierto en esta pestaña: «Personal» (lo tuyo) u «Hogar» (lo compartido). Cada petición con sesión lo
 * manda en la cabecera X-Cuentas-Espacio (client.ts).
 *
 * Se lee de localStorage una sola vez, al empezar, y después vive en memoria: así cada pestaña sigue en el suyo
 * aunque otra cambie, y una pestaña nueva abre el último elegido. Sin localStorage (bloqueado o lleno), se queda
 * en memoria mientras dure la pestaña.
 */
export type Space = 'personal' | 'hogar'

const STORAGE_KEY = 'cuentas-espacio'

let current: Space | null = null
const listeners = new Set<() => void>()

function readStored(): Space {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'personal' ? 'personal' : 'hogar'
  } catch {
    return 'hogar'
  }
}

export function getSpace(): Space {
  current ??= readStored()
  return current
}

export function setSpace(space: Space): void {
  current = space
  try {
    localStorage.setItem(STORAGE_KEY, space)
  } catch {
    // Sin localStorage, el espacio se queda en memoria.
  }
  for (const listener of listeners) listener()
}

/** Avisa cuando cambia el espacio. Devuelve la función para dejar de escuchar. */
export function subscribeSpace(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const otherSpace = (space: Space): Space => (space === 'personal' ? 'hogar' : 'personal')

export const spaceLabel = (space: Space): 'Personal' | 'Hogar' => (space === 'personal' ? 'Personal' : 'Hogar')

/** El espacio abierto, y vuelve a pintar al cambiarlo. */
export function useSpace(): Space {
  return useSyncExternalStore(subscribeSpace, getSpace)
}
