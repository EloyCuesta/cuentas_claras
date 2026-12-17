import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { todayISO } from '#shared/common/dates.ts'
import { generationHorizon } from '#shared/finance/recurring.ts'
import type { ISODate } from '#shared/common/types.ts'
import type { Category, FinanceData, Movement, RecurringRule } from '#shared/finance/types.ts'
import { ServerUnavailableError } from '../../api/client.ts'
import type { Space } from '../../api/space.ts'
import { forgetSpaceFocus, moveMovementTo, saveMovementIn } from './spaces.ts'
import { reloadOnConflict, writeThenReload } from './confirmedWrite.ts'
import type { FinanceRepository, PurchaseRepository } from './FinanceRepository.ts'
import { FinanceContext, type FinanceActions, type FinanceContextValue } from './financeContext.ts'
import { describeStorageError } from '../../api/storageErrors.ts'
import { notifyOtherTabs, onOtherTabChange } from './tabSync.ts'
import { useToast, type ToastTone } from '../../ui/toastContext.ts'
import { LoadingScreen } from '../../ui/Loading.tsx'

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: FinanceData; lastBackupAt: string | null; today: ISODate }
type Ready = Extract<LoadState, { status: 'ready' }>

/** Lee todos los datos y la fecha de la última copia. */
async function readAll(repository: FinanceRepository, today: ISODate): Promise<LoadState> {
  const [data, lastBackupAt] = await Promise.all([repository.loadAll(), repository.getMeta('lastBackupAt')])
  return { status: 'ready', data, lastBackupAt, today }
}

/**
 * El repositorio del otro espacio: al abrir se generan sus vencimientos, y el formulario de un movimiento guarda en él
 * y lee sus categorías.
 */
export type OtherSpaceRepository = Pick<FinanceRepository, 'generateOccurrences' | 'saveMovement' | 'loadAll'>

/**
 * Lo que se hace al abrir la app: crear los vencimientos que falten en los dos espacios (así no se quedan sin
 * generar en el que no se abre) y leer los datos del abierto. Del otro no se muestra ni se avisa nada: si falla
 * generar los suyos, se abre igual (se reintenta en la siguiente apertura o al cambiar de día).
 */
async function openApp(repository: FinanceRepository, other: OtherSpaceRepository | undefined): Promise<LoadState> {
  const today = todayISO()
  const horizon = generationHorizon(today)
  await Promise.all([repository.generateOccurrences(horizon), other?.generateOccurrences(horizon).catch(() => undefined)])
  return readAll(repository, today)
}

/** El aviso cuando una escritura se guardó en el servidor pero la pantalla no se pudo volver a leer. */
const SAVED_BUT_NOT_RELOADED =
  'Se ha guardado, pero la pantalla no se ha podido actualizar. No hace falta repetirlo: vuelve a cargar la página para verlo.'

/** Pone `item` en la lista en lugar del que tenga su id, o al final si es nuevo. */
function upsert<T extends { id: string }>(list: readonly T[], item: T): T[] {
  const index = list.findIndex((x) => x.id === item.id)
  return index === -1 ? [...list, item] : list.map((x, i) => (i === index ? item : x))
}

/** Lo que cambia en pantalla una escritura confirmada, antes de releer (la relectura trae lo que calcula el servidor). */
const local = {
  saveMovement: (data: FinanceData, movement: Movement): FinanceData => ({ ...data, movements: upsert(data.movements, movement) }),
  /** Las compras que devuelve el servidor (agrupar productos), cada una en lugar de la suya. */
  saveMovements: (data: FinanceData, movements: Movement[]): FinanceData => ({ ...data, movements: movements.reduce((list, movement) => upsert(list, movement), data.movements) }),
  deleteMovement: (data: FinanceData, id: string): FinanceData => ({ ...data, movements: data.movements.filter((m) => m.id !== id) }),
  saveCategory: (data: FinanceData, category: Category): FinanceData => ({ ...data, categories: upsert(data.categories, category) }),
  /** La categoría y sus subcategorías desaparecen; sus movimientos y recurrentes pasan a la que se eligió. */
  deleteCategory: (data: FinanceData, id: string, replacementId: string | null): FinanceData => {
    const removed = new Set([id, ...data.categories.filter((c) => c.parentId === id).map((c) => c.id)])
    const move = <T extends { categoryId: string }>(x: T): T => (replacementId && removed.has(x.categoryId) ? { ...x, categoryId: replacementId } : x)
    return { categories: data.categories.filter((c) => !removed.has(c.id)), movements: data.movements.map(move), recurring: data.recurring.map(move) }
  },
  /** El recurrente cambia ya; sus vencimientos los rehace el servidor y llegan con la relectura. */
  saveRecurring: (data: FinanceData, rule: RecurringRule): FinanceData => ({ ...data, recurring: upsert(data.recurring, rule) }),
  /** Se van el recurrente y sus pendientes; los pagados se conservan. */
  deleteRecurring: (data: FinanceData, id: string): FinanceData => ({
    ...data,
    recurring: data.recurring.filter((r) => r.id !== id),
    movements: data.movements.filter((m) => !(m.recurringId === id && m.status === 'pendiente')),
  }),
}

/** Aviso que puede devolver el paso previo a abrir la app (por ejemplo, la importación de datos). */
export type OpenNotice = { message: string; tone: ToastTone } | null

/**
 * Carga los datos del repositorio, genera los vencimientos al abrir la app y
 * ofrece las acciones a la interfaz. No sabe dónde se guardan los datos: recibe
 * un FinanceRepository cualquiera.
 */
export function FinanceProvider({
  space,
  repository,
  otherSpaceRepository,
  beforeOpen,
  children,
}: {
  /** El espacio abierto: solo se recarga con los avisos de otras pestañas del mismo. */
  space: Space
  /** El repositorio del espacio abierto. */
  repository: FinanceRepository & PurchaseRepository
  /**
   * El del otro espacio: para generar también allí los vencimientos al abrir y al cambiar de día, y para guardar un
   * movimiento o leer las categorías desde el campo «Espacio» del formulario.
   */
  otherSpaceRepository?: OtherSpaceRepository
  /** Se ejecuta una sola vez antes de la primera carga (si falla, la app se abre igualmente). */
  beforeOpen?: () => Promise<OpenNotice>
  children: ReactNode
}) {
  const { notify } = useToast()
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  // Día para el que se generaron los vencimientos por última vez.
  const generatedFor = useRef<ISODate | null>(null)
  // Promesa del paso previo: compartida para que no se ejecute dos veces a la vez.
  const prepared = useRef<Promise<void> | null>(null)

  const prepare = useCallback(() => {
    if (!beforeOpen) return Promise.resolve()
    prepared.current ??= beforeOpen().then(
      (notice) => {
        if (notice) notify(notice.message, notice.tone)
      },
      (error: unknown) => {
        // Sin servidor no se puede abrir nada: se reintenta junto con la carga.
        if (error instanceof ServerUnavailableError) {
          prepared.current = null
          throw error
        }
        // Cualquier otro fallo se avisa una vez y la app se abre igualmente (los datos siguen en el navegador).
        notify(`No se han podido pasar a la base de datos los datos de este navegador: ${describeStorageError(error)}`, 'error')
      },
    )
    return prepared.current
  }, [beforeOpen, notify])

  const start = useCallback(() => {
    generatedFor.current = todayISO()
    return prepare()
      .then(() => openApp(repository, otherSpaceRepository))
      .then(setState, (error: unknown) => {
        generatedFor.current = null
        // El selector no está en la pantalla de error: no hay a dónde devolver el foco.
        forgetSpaceFocus()
        setState({ status: 'error', message: describeStorageError(error) })
      })
  }, [repository, otherSpaceRepository, prepare])

  /**
   * Releer y cambiar los datos en pantalla comparten un contador de escrituras confirmadas (en el cierre: no se pinta):
   * una relectura que empezó antes de la última escritura no la pisa con datos de antes.
   */
  const sync = useMemo(() => {
    let writes = 0
    const readIfCurrent = async () => {
      const startedAt = writes
      const next = await readAll(repository, todayISO())
      if (startedAt === writes) setState(next)
    }
    return {
      reload: () => readIfCurrent().catch(() => undefined),
      /** Cambia los datos en pantalla y cuenta la escritura. */
      applyLocal: (change: (ready: Ready) => Partial<Ready>) => {
        writes++
        setState((current) => (current.status === 'ready' ? { ...current, ...change(current) } : current))
      },
      /** La relectura de después de escribir: avisa a las otras pestañas y trae lo que calculó el servidor. */
      refresh: async () => {
        notifyOtherTabs(space)
        await readIfCurrent()
      },
    }
  }, [repository, space])
  const { reload, applyLocal, refresh } = sync

  // Al abrir la app.
  useEffect(() => {
    void start()
  }, [start])

  // Si la pestaña sigue abierta y cambia el día, se generan los nuevos vencimientos.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && generatedFor.current !== todayISO()) void start()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [start])

  // Si otra pestaña cambia datos, esta los vuelve a leer.
  useEffect(() => onOtherTabChange(() => void reload(), space), [reload, space])

  const actions = useMemo<FinanceActions>(() => {
    /**
     * Cada escritura (UX-01): si se confirma, el cambio entra en pantalla y la acción termina ya, así que el diálogo se
     * cierra tras una sola petición; después se avisa a las otras pestañas y se releen los datos en segundo plano. Si
     * falla la escritura, la acción falla y el diálogo sigue abierto. Si lo que falla es la relectura, lo guardado ya
     * está en el servidor: se avisa de que la pantalla no está al día (confirmedWrite.ts).
     */
    const write = <T,>(save: () => Promise<T>, apply: (data: FinanceData, result: T) => FinanceData) =>
      writeThenReload(save, refresh, () => notify(SAVED_BUT_NOT_RELOADED, 'warning'), (result) =>
        applyLocal(({ data }) => ({ data: apply(data, result) })))
    /** El otro espacio: sin su repositorio (no lo hay en la migración), no se puede escribir ni leer en él. */
    const other = () => {
      if (!otherSpaceRepository) throw new Error('No se puede usar el otro espacio.')
      return otherSpaceRepository
    }
    const saveMovement = async (movement: Movement) => {
      await write(() => repository.saveMovement(movement), (data) => local.saveMovement(data, movement))
    }
    return {
      saveMovementIn(target, movement) {
        return saveMovementIn(target, movement, {
          open: space,
          saveHere: saveMovement,
          saveThere: (m) => other().saveMovement(m),
          notify: (message) => notify(message),
          notifyTabs: notifyOtherTabs,
        })
      },
      // Sale de la pantalla y se relee el abierto (avisa a sus pestañas); las del destino, también. Un 409 (la compra
      // cambió o el ticket ya está en el destino) relee, como en Compras.
      moveMovement(id, input) {
        return moveMovementTo(
          () => reloadOnConflict(async () => {
            await write(() => repository.moveMovement(id, input), (data) => local.deleteMovement(data, id))
          }, reload),
          input.espacio,
          notifyOtherTabs,
        )
      },
      async loadCategoriesOf(target) {
        return (await (target === space ? repository : other()).loadAll()).categories
      },
      updatePurchase(id, input) {
        return reloadOnConflict(() => write(() => repository.updatePurchase(id, input), local.saveMovement), reload)
      },
      // Si otro móvil lo apuntó, ofrecer el movimiento vigente sin perder el borrador.
      confirmPurchase(input) {
        return reloadOnConflict(() => write(() => repository.confirmPurchase(input), (data, result) =>
          local.saveMovement(data, result.movement)), reload)
      },
      renameProduct(input) {
        return reloadOnConflict(() => write(() => repository.renameProduct(input), local.saveMovements), reload)
      },
      saveMovement,
      async deleteMovement(id) {
        await write(() => repository.deleteMovement(id), (data) => local.deleteMovement(data, id))
      },
      async saveCategory(category) {
        await write(() => repository.saveCategory(category), (data) => local.saveCategory(data, category))
      },
      async deleteCategory(id, replacementId) {
        await write(() => repository.deleteCategory(id, replacementId), (data) => local.deleteCategory(data, id, replacementId))
      },
      saveRecurring(rule, { markPastAsPaid }) {
        const today = todayISO()
        return write(
          () => repository.saveRecurring(rule, { horizon: generationHorizon(today), markPaidBefore: markPastAsPaid ? today : null }),
          (data) => local.saveRecurring(data, rule),
        )
      },
      async deleteRecurring(id) {
        await write(() => repository.deleteRecurring(id), (data) => local.deleteRecurring(data, id))
      },
      async replaceAll(data) {
        // Restaurar una copia cambia todo: aquí sí se espera a releer (como al abrir la app).
        await repository.replaceAll(data)
        // Como al abrir la app: se crean los vencimientos que falten desde la fecha de la copia.
        await repository.generateOccurrences(generationHorizon(todayISO()))
        // Cuenta como escritura: una relectura empezada antes ya no la pisa.
        applyLocal(() => ({}))
        try {
          await refresh()
        } catch {
          notify(SAVED_BUT_NOT_RELOADED, 'warning')
        }
      },
      async registerBackup() {
        const at = new Date().toISOString()
        await writeThenReload(() => repository.setMeta('lastBackupAt', at), refresh, () => notify(SAVED_BUT_NOT_RELOADED, 'warning'),
          () => applyLocal(() => ({ lastBackupAt: at })))
      },
    }
  }, [repository, otherSpaceRepository, space, notify, applyLocal, refresh, reload])

  const value = useMemo<FinanceContextValue | null>(
    () =>
      state.status === 'ready'
        ? { space, data: state.data, today: state.today, lastBackupAt: state.lastBackupAt, actions }
        : null,
    [space, state, actions],
  )

  if (state.status === 'loading') {
    return <LoadingScreen label="Abriendo tus cuentas…" />
  }

  if (state.status === 'error' || value === null) {
    return (
      <div className="splash">
        <div className="splash__card" role="alert">
          <h1>No se pueden abrir los datos</h1>
          {state.status === 'error' && <p>{state.message}</p>}
          <p>Tus datos se guardan en una base de datos MySQL de este equipo, que gestiona el servidor de la aplicación.</p>
          <button type="button" className="btn btn--primary" onClick={() => void start()}>
            Reintentar
          </button>
        </div>
      </div>
    )
  }

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>
}
