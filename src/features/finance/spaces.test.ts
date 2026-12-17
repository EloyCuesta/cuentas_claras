import { describe, expect, it, vi } from 'vitest'
import { movement } from '#shared/testing/factories.ts'
import {
  backupFileName,
  editedBesidesCategory,
  forgetSpaceFocus,
  moveMovementTo,
  purchaseSpaceNote,
  restoreSpaceNote,
  requestSpaceFocus,
  saveAndMove,
  saveMovementIn,
  savedInNotice,
  settingsSpaceNote,
  takeSpaceFocus,
} from './spaces.ts'

describe('espacios en el formulario y en los ajustes', () => {
  it('el_escáner_la_copia_y_la_restauración_dicen_el_espacio', () => {
    expect(purchaseSpaceNote('personal')).toBe('Se guarda en tu espacio Personal.')
    expect(purchaseSpaceNote('hogar')).toBe('Se guarda en el espacio Hogar.')
    expect(backupFileName('personal', '2026-10-28')).toBe('cuentas-claras-personal-copia-2026-10-28.json')
    expect(backupFileName('hogar', '2026-10-28')).toBe('cuentas-claras-hogar-copia-2026-10-28.json')
    expect(restoreSpaceNote('personal')).toBe('Sustituirá los datos de tu espacio Personal.')
    expect(restoreSpaceNote('hogar')).toBe('Sustituirá los datos del espacio Hogar.')
  })

  it('el_aviso_dice_el_espacio_donde_se_guardó', () => {
    expect(savedInNotice('personal')).toBe('Guardado en Personal.')
    expect(savedInNotice('hogar')).toBe('Guardado en Hogar.')
  })

  it('los_ajustes_dicen_de_qué_espacio_son_las_copias_y_las_categorías', () => {
    expect(settingsSpaceNote('personal')).toBe('Las copias y las categorías de esta página son de tu espacio Personal.')
    expect(settingsSpaceNote('hogar')).toBe('Las copias y las categorías de esta página son del espacio Hogar.')
  })

  it('saveMovementIn_en_el_espacio_abierto_es_guardar_como_siempre', async () => {
    const deps = { open: 'hogar' as const, saveHere: vi.fn(async () => {}), saveThere: vi.fn(async () => {}), notify: vi.fn(), notifyTabs: vi.fn() }
    const saved = movement({ concept: 'Pan' })

    await saveMovementIn('hogar', saved, deps)

    expect(deps.saveHere).toHaveBeenCalledWith(saved)
    expect(deps.saveThere).not.toHaveBeenCalled()
    expect(deps.notify).not.toHaveBeenCalled()
    expect(deps.notifyTabs).not.toHaveBeenCalled()
  })

  it('saveMovementIn_en_el_otro_espacio_no_lo_pone_en_pantalla_y_avisa', async () => {
    const deps = { open: 'hogar' as const, saveHere: vi.fn(async () => {}), saveThere: vi.fn(async () => {}), notify: vi.fn(), notifyTabs: vi.fn() }
    const saved = movement({ concept: 'Libro' })

    await saveMovementIn('personal', saved, deps)

    expect(deps.saveHere).not.toHaveBeenCalled()
    expect(deps.saveThere).toHaveBeenCalledWith(saved)
    expect(deps.notify).toHaveBeenCalledWith('Guardado en Personal.')
    expect(deps.notifyTabs).toHaveBeenCalledWith('personal')
  })

  it('saveMovementIn_que_falla_en_el_otro_espacio_no_avisa', async () => {
    const deps = { open: 'hogar' as const, saveHere: vi.fn(async () => {}), saveThere: vi.fn(async () => { throw new Error('caído') }), notify: vi.fn(), notifyTabs: vi.fn() }

    await expect(saveMovementIn('personal', movement(), deps)).rejects.toThrow('caído')
    expect(deps.notify).not.toHaveBeenCalled()
    expect(deps.notifyTabs).not.toHaveBeenCalled()
  })

  it('pasar_un_movimiento_avisa_a_las_pestañas_del_destino', async () => {
    const notifyTabs = vi.fn()
    await moveMovementTo(async () => {}, 'personal', notifyTabs)
    expect(notifyTabs).toHaveBeenCalledWith('personal')

    const failing = vi.fn()
    await expect(moveMovementTo(async () => { throw new Error('409') }, 'personal', failing)).rejects.toThrow('409')
    expect(failing).not.toHaveBeenCalled()
  })

  it('editar_y_pasar_guarda_primero_en_el_origen_con_su_categoría_y_después_pasa', async () => {
    const purchase = { storeName: 'Tienda', importId: 'i', sourceFingerprint: 'ab'.repeat(32), revision: 3 }
    const before = movement({ id: 'm1', amountCents: 250, categoryId: 'hogar-cat', purchase })
    const saved = { ...before, amountCents: 300, categoryId: 'personal-cat' }
    const calls: string[] = []
    const saveHere = vi.fn(async (m: typeof before) => { calls.push(`put:${m.categoryId}:${m.amountCents}`) })
    const move = vi.fn(async (id: string, input: { categoriaId: string; revision?: number }) => {
      calls.push(`move:${id}:${input.categoriaId}:${input.revision}`)
    })

    await saveAndMove(before, saved, 'personal', { saveHere, move })

    expect(calls).toEqual(['put:hogar-cat:300', 'move:m1:personal-cat:3'])
    expect(move).toHaveBeenCalledWith('m1', { espacio: 'personal', categoriaId: 'personal-cat', revision: 3 })
  })

  it('editar_y_pasar_sin_otros_cambios_solo_pasa', async () => {
    const before = movement({ id: 'm2', categoryId: 'a' })
    const saveHere = vi.fn(async () => {})
    const move = vi.fn(async () => {})

    await saveAndMove(before, { ...before, categoryId: 'b' }, 'personal', { saveHere, move })

    expect(saveHere).not.toHaveBeenCalled()
    expect(move).toHaveBeenCalledWith('m2', { espacio: 'personal', categoriaId: 'b', revision: undefined })
  })

  it('editar_y_pasar_si_falla_guardar_no_pasa_nada', async () => {
    const before = movement({ id: 'm3', amountCents: 100 })
    const move = vi.fn(async () => {})
    const saveHere = vi.fn(async () => { throw new Error('Un gasto con ticket debe seguir pagado y sin recurrente.') })

    await expect(saveAndMove(before, { ...before, amountCents: 200 }, 'personal', { saveHere, move })).rejects.toThrow('seguir pagado')
    expect(move).not.toHaveBeenCalled()
  })

  it('editedBesidesCategory_mira_todo_menos_la_categoría_y_la_hora', () => {
    const before = movement({ concept: 'Pan', amountCents: 250, categoryId: 'a', updatedAt: '2026-10-01T00:00:00.000Z' })
    expect(editedBesidesCategory(before, { ...before, categoryId: 'b', updatedAt: '2026-10-02T00:00:00.000Z' })).toBe(false)
    expect(editedBesidesCategory(before, { ...before, amountCents: 300 })).toBe(true)
    expect(editedBesidesCategory(before, { ...before, concept: 'Pan integral' })).toBe(true)
    expect(editedBesidesCategory(before, { ...before, notes: 'nota' })).toBe(true)
  })

  it('el_foco_tras_cambiar_de_espacio_se_olvida_si_falla_la_apertura', () => {
    requestSpaceFocus()
    forgetSpaceFocus()
    expect(takeSpaceFocus()).toBe(false)

    requestSpaceFocus()
    expect(takeSpaceFocus()).toBe(true)
    expect(takeSpaceFocus()).toBe(false)
  })
})
