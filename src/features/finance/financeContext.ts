import { createContext, useContext } from 'react'
import type { MoveInput, PurchaseRepository } from './FinanceRepository.ts'
import type { Space } from '../../api/space.ts'
import type { ISODate } from '#shared/common/types.ts'
import type { Category, FinanceData, Movement, RecurringRule } from '#shared/finance/types.ts'

/** Acciones disponibles para la interfaz. Todas guardan y recargan los datos. */
export interface FinanceActions extends PurchaseRepository {
  saveMovement(movement: Movement): Promise<void>
  deleteMovement(id: string): Promise<void>
  saveCategory(category: Category): Promise<void>
  deleteCategory(id: string, replacementId: string | null): Promise<void>
  /** Devuelve cuántos vencimientos se han creado. */
  saveRecurring(rule: RecurringRule, options: { markPastAsPaid: boolean }): Promise<number>
  deleteRecurring(id: string): Promise<void>
  /** Sustituye todos los datos (restaurar copia). */
  replaceAll(data: FinanceData): Promise<void>
  /** Anota la fecha de la última copia descargada. */
  registerBackup(): Promise<void>
  /**
   * Guarda un movimiento en `space`. En el abierto es saveMovement; en el otro no entra en pantalla y avisa con
   * «Guardado en Personal.» o «Guardado en Hogar.».
   */
  saveMovementIn(space: Space, movement: Movement): Promise<void>
  /** Pasa el movimiento al otro espacio (sale de la pantalla) y avisa a las pestañas de los dos. */
  moveMovement(id: string, input: MoveInput): Promise<void>
  /** Las categorías de un espacio: las de pantalla en el abierto; en el otro, las de su GET /api/data. */
  loadCategoriesOf(space: Space): Promise<Category[]>
}

export interface FinanceContextValue {
  /** El espacio abierto (Personal u Hogar): los datos son los suyos. */
  space: Space
  data: FinanceData
  /** Fecha de hoy (se actualiza si la app sigue abierta al cambiar de día). */
  today: ISODate
  lastBackupAt: string | null
  actions: FinanceActions
}

export const FinanceContext = createContext<FinanceContextValue | null>(null)

/** Datos y acciones de la aplicación. Solo se puede usar dentro de <FinanceProvider>. */
export function useFinance(): FinanceContextValue {
  const value = useContext(FinanceContext)
  if (!value) throw new Error('useFinance debe usarse dentro de <FinanceProvider>.')
  return value
}
