import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { notifyOtherTabs, onOtherTabChange } from './tabSync.ts'

/** Otra pestaña: su propio canal con el mismo nombre. */
const otherTab = new BroadcastChannel('cuentas-claras')
const stops: (() => void)[] = []

/** Los mensajes entre canales llegan en otra vuelta del bucle de eventos. */
const delivered = () => new Promise((resolve) => setTimeout(resolve, 50))

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

afterAll(() => otherTab.close())

describe('aviso entre pestañas', () => {
  it('un_aviso_de_personal_no_recarga_una_pestaña_de_hogar', async () => {
    const hogar = vi.fn()
    const personal = vi.fn()
    stops.push(onOtherTabChange(hogar, 'hogar'), onOtherTabChange(personal, 'personal'))

    otherTab.postMessage({ type: 'changed', space: 'personal' })
    await delivered()

    expect(hogar).not.toHaveBeenCalled()
    expect(personal).toHaveBeenCalledTimes(1)
  })

  it('el_aviso_lleva_el_espacio_de_quien_escribe', async () => {
    const received: unknown[] = []
    const listen = (event: MessageEvent) => received.push(event.data)
    otherTab.addEventListener('message', listen)
    stops.push(() => otherTab.removeEventListener('message', listen))

    notifyOtherTabs('hogar')
    await delivered()

    expect(received).toEqual([{ type: 'changed', space: 'hogar' }])
  })
})
