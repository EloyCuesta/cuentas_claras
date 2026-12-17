import { describe, expect, it, vi } from 'vitest'
import { movement } from '#shared/testing/factories.ts'
import {
  editedBesidesCategory,
  forgetSpaceFocus,
  moveMovementTo,
  requestSpaceFocus,
  saveMovementIn,
  savedInNotice,
  settingsSpaceNote,
  takeSpaceFocus,
} from './spaces.ts'

describe('espacios en el formulario y en los ajustes', () => {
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
