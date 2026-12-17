import type { Space } from '../../api/space.ts'

/**
 * Aviso entre pestañas: si la app está abierta en dos pestañas y una cambia
 * datos, la otra recarga, pero solo si tiene abierto el mismo espacio. Se usa
 * un único BroadcastChannel por pestaña, así que una pestaña no recibe sus
 * propios avisos.
 */
const CHANNEL_NAME = 'cuentas-claras'
let channel: BroadcastChannel | null = null

type ChangedMessage = { type: 'changed'; space: Space }

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null
  channel ??= new BroadcastChannel(CHANNEL_NAME)
  return channel
}

const isChanged = (data: unknown, space: Space): boolean =>
  typeof data === 'object' && data !== null && 'type' in data && data.type === 'changed' && 'space' in data && data.space === space

export function notifyOtherTabs(space: Space): void {
  const message: ChangedMessage = { type: 'changed', space }
  getChannel()?.postMessage(message)
}

/** Escucha los avisos de otras pestañas del mismo espacio. Devuelve la función para dejar de escuchar. */
export function onOtherTabChange(listener: () => void, space: Space): () => void {
  const current = getChannel()
  if (!current) return () => undefined
  const onMessage = (event: MessageEvent) => {
    if (isChanged(event.data, space)) listener()
  }
  current.addEventListener('message', onMessage)
  return () => current.removeEventListener('message', onMessage)
}
