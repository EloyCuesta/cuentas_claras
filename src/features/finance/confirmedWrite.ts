import { ApiError } from '../../api/client.ts'

/**
 * Una escritura en el servidor, el cambio en la pantalla y la relectura de los datos en segundo plano (FIN-02, UX-01).
 * Distingue los dos fallos posibles:
 *
 * - Si falla la escritura, no se guardó nada: el error llega a quien la pidió (el diálogo sigue abierto y se puede
 *   reintentar con el mismo id, sin duplicar), y no se toca la pantalla ni se relee.
 * - Si la escritura se confirma, el cambio entra en la pantalla (`apply`) y la promesa se resuelve ya: el diálogo se
 *   cierra tras una sola petición. La relectura va después, sin esperarla; si falla, lo guardado ya está en el servidor
 *   y se avisa con `onReloadFailed` (nadie repite un alta que sí se guardó).
 */
export async function writeThenReload<T>(
  write: () => Promise<T>,
  reload: () => Promise<void>,
  onReloadFailed: (error: unknown) => void,
  apply: (result: T) => void = () => undefined,
): Promise<T> {
  const result = await write()
  apply(result)
  void reload().catch(onReloadFailed)
  return result
}

/**
 * Las escrituras de Compras que comprueban lo que se leyó (confirmar, revisar el detalle y agrupar productos): ante un 409,
 * otro dispositivo cambió algo, así que se releen las cuentas y el error llega igual a quien escribía. El diálogo avisa y
 * conserva lo que la persona había escrito.
 */
export async function reloadOnConflict<T>(write: () => Promise<T>, reload: () => Promise<void>): Promise<T> {
  try {
    return await write()
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) await reload()
    throw error
  }
}
