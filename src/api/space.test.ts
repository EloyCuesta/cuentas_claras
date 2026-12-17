import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Un localStorage en memoria (Node no lo trae sin opciones). */
function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    items,
  }
}

/** Cada prueba, con los módulos recién cargados: el espacio de la pestaña se lee al empezar. */
async function load(initial: Record<string, string> = {}) {
  vi.resetModules()
  const storage = memoryStorage(initial)
  vi.stubGlobal('localStorage', storage)
  const space = await import('./space.ts')
  const client = await import('./client.ts')
  return { storage, ...space, ...client }
}

beforeEach(() => {
  vi.unstubAllGlobals()
})

describe('el espacio abierto', () => {
  it('getSpace_es_hogar_sin_nada_guardado_o_con_un_valor_raro', async () => {
    expect((await load()).getSpace()).toBe('hogar')
    expect((await load({ 'cuentas-espacio': 'despensa' })).getSpace()).toBe('hogar')
    expect((await load({ 'cuentas-espacio': 'personal' })).getSpace()).toBe('personal')
  })

  it('getSpace_es_hogar_si_no_hay_localStorage', async () => {
    vi.resetModules()
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('bloqueado') },
      setItem: () => { throw new Error('bloqueado') },
    })
    const { getSpace, setSpace } = await import('./space.ts')
    expect(getSpace()).toBe('hogar')
    // Sin dónde guardarlo, se queda en memoria mientras dure la pestaña.
    setSpace('personal')
    expect(getSpace()).toBe('personal')
  })

  it('setSpace_guarda_y_avisa_a_quien_escucha', async () => {
    const { storage, getSpace, setSpace, subscribeSpace } = await load()
    const listener = vi.fn()
    const stop = subscribeSpace(listener)
    setSpace('personal')
    expect(getSpace()).toBe('personal')
    expect(storage.items.get('cuentas-espacio')).toBe('personal')
    expect(listener).toHaveBeenCalledTimes(1)
    stop()
    setSpace('hogar')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('otherSpace_y_spaceLabel', async () => {
    const { otherSpace, spaceLabel } = await load()
    expect(otherSpace('personal')).toBe('hogar')
    expect(otherSpace('hogar')).toBe('personal')
    expect(spaceLabel('personal')).toBe('Personal')
    expect(spaceLabel('hogar')).toBe('Hogar')
  })

  it('apiRequest_manda_la_cabecera_del_espacio', async () => {
    const { setSpace, apiRequest } = await load()
    const sent = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ ok: true, data: null })))
    vi.stubGlobal('fetch', sent)
    const headerOf = (call: number) => new Headers(sent.mock.calls[call]![1].headers).get('X-Cuentas-Espacio')

    await apiRequest('GET', '/data')
    expect(headerOf(0)).toBe('hogar')

    setSpace('personal')
    await apiRequest('PUT', '/meta/lastBackupAt', { value: 'x' })
    expect(headerOf(1)).toBe('personal')
    expect(new Headers(sent.mock.calls[1]![1].headers).get('Content-Type')).toBe('application/json')

    await apiRequest('POST', '/occurrences/generate', { horizon: '2026-12-31' }, { space: 'hogar' })
    expect(headerOf(2)).toBe('hogar')
  })
})
