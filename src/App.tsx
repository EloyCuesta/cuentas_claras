import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon, LogoMark, type IconName } from './ui/Icon.tsx'
import {
  MovementDialog,
  PurchasesPage,
  ProductsPage,
  PurchaseDialog,
  PurchaseDetailDialog,
  type PurchaseResult,
  PaymentDialog,
  BudgetsPage,
  MovementsPage,
  RecurringPage,
  SettingsPage,
  SummaryPage,
  YearPage,
  useFinance,
} from './features/finance/index.ts'
import { formatDate, parseISODate, todayISO } from '#shared/common/dates.ts'
import { formatEuros } from '#shared/common/money.ts'
import { EMPTY_FILTERS, type MovementFilters } from '#shared/finance/filters.ts'
import type { YearMonth } from '#shared/finance/period.ts'
import { effectiveDate } from '#shared/finance/summary.ts'
import type { Movement, MovementType } from '#shared/finance/types.ts'
import { DespensaPage, PantryProvider } from './features/pantry/index.ts'
import { yearRange } from './ui/helpers.ts'
import { navigate, preferredSummary, useHashRoute, type Route } from './ui/useHashRoute.ts'

/**
 * Las secciones. En el móvil, la barra inferior tiene cinco: Presupuestos (`desktopOnly`) se abre desde su
 * bloque del Resumen, y mientras está abierta se resalta «Resumen».
 */
const NAV: { route: Route; label: string; icon: IconName; desktopOnly?: boolean }[] = [
  { route: 'resumen', label: 'Resumen', icon: 'summary' },
  { route: 'movimientos', label: 'Movimientos', icon: 'list' },
  { route: 'recurrentes', label: 'Recurrentes', icon: 'repeat' },
  { route: 'presupuestos', label: 'Presupuestos', icon: 'gauge', desktopOnly: true },
  { route: 'compras', label: 'Compras', icon: 'basket' },
  { route: 'ajustes', label: 'Ajustes', icon: 'settings' },
]

/**
 * La plantilla anual vive dentro de «Resumen» (se cambia con Mes | Año), y Productos y la Despensa compartida dentro de
 * «Compras» (Productos, con Compras | Productos), sin entrada propia en el menú.
 */
const navRouteOf = (route: Route): Route =>
  route === 'despensa' || route === 'productos' ? 'compras' : route === 'anual' ? 'resumen' : route

/** En el móvil, la pestaña que se resalta para una sección sin pestaña propia. */
const mobileNavRouteOf = (route: Route): Route => (route === 'presupuestos' ? 'resumen' : navRouteOf(route))

type Editor =
  | { kind: 'purchase' }
  | { kind: 'purchase-detail'; movement: Movement }
  | { kind: 'movement'; movement: Movement | null; type: MovementType }
  | { kind: 'payment'; movement: Movement }
  | null

export default function App() {
  const { data, today, lastBackupAt } = useFinance()
  const route = useHashRoute()
  const summaryRoute = route === 'anual' || route === 'resumen' ? route : preferredSummary()
  const origin = useRef<YearMonth | null>(null)
  const [month, setMonth] = useState<YearMonth>(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }))
  const [filters, setFilters] = useState<MovementFilters>(EMPTY_FILTERS)
  const [editor, setEditor] = useState<Editor>(null)
  const [purchaseCategory, setPurchaseCategory] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => {
    const clear = () => { if (location.hash !== '#compras') setNotice('') }
    window.addEventListener('hashchange', clear)
    return () => window.removeEventListener('hashchange', clear)
  }, [])
  const scan = () => setEditor({ kind: 'purchase' })
  const confirmed = ({ result, movement }: PurchaseResult) => {
    setEditor(null)
    setMonth(parseISODate(movement.paidDate!)!)
    setPurchaseCategory(movement.categoryId)
    const message = result === 'created' ? 'Compra registrada' : result === 'linked' ? 'Ticket vinculado sin sumar otra vez' : 'Compra ya registrada'
    setNotice(`${message} · ${movement.purchase?.storeName} · ${formatEuros(movement.amountCents)}`)
    navigate('compras')
    window.scrollTo({ top: 0 })
  }
  const firstRender = useRef(true)

  const years = useMemo(
    () => yearRange(Number(today.slice(0, 4)), data.movements.map(effectiveDate), month.year),
    [today, data.movements, month.year],
  )

  // Al cambiar de sección: título de la pestaña, scroll arriba y foco en el título (lectores de pantalla).
  useLayoutEffect(() => {
    if (route !== 'resumen' && route !== 'anual') origin.current = null
    const label = route === 'despensa' ? 'Despensa' : route === 'productos' ? 'Productos' : route === 'anual' ? 'Año' : (NAV.find((item) => item.route === route)?.label ?? 'Resumen')
    document.title = `${label} — Cuentas claras`
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    window.scrollTo({ top: 0 })
    document.querySelector<HTMLElement>('main h1')?.focus()
  }, [route])

  const openNew = (type: MovementType = 'gasto') => setEditor({ kind: 'movement', movement: null, type })

  // En el escritorio, «n» abre «Nuevo movimiento» (fuera de un campo y sin otra ventana abierta).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'n' || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
      const target = event.target instanceof HTMLElement ? event.target : null
      if (target?.closest('input, textarea, select, [contenteditable="true"]') || document.querySelector('dialog[open]')) return
      event.preventDefault()
      setEditor({ kind: 'movement', movement: null, type: 'gasto' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const openEdit = (movement: Movement) => setEditor({ kind: 'movement', movement, type: movement.type })
  const openPay = (movement: Movement) => setEditor({ kind: 'payment', movement })
  const showPending = () => {
    setFilters({ ...EMPTY_FILTERS, status: 'pendiente' })
    navigate('movimientos')
  }
  // El índice puede llegar después de la cabecera. No robar el foco si la persona ya siguió navegando.
  const restoreMonth = useCallback((list: HTMLOListElement) => {
    const from = origin.current
    origin.current = null
    if (!from || from.year !== month.year || document.activeElement !== document.querySelector('main h1')) return
    const button = list.children[from.month - 1]?.querySelector('button')
    button?.focus({ preventScroll: true })
    button?.scrollIntoView({ block: 'center' })
  }, [month.year])

  const openMonth = (value: number) => {
    origin.current = { year: month.year, month: value }
    setMonth({ year: month.year, month: value })
    navigate('resumen')
  }

  let page
  switch (route) {
    case 'compras':
      page = <PurchasesPage month={month} years={years} categoryId={purchaseCategory} onScan={scan} notice={notice}
        onMonthChange={value => { setNotice(''); setMonth(value) }}
        onCategoryChange={id => { setNotice(''); setPurchaseCategory(id) }}
        onEdit={movement => { setNotice(''); openEdit(movement) }}
        onDetail={movement => { setNotice(''); setEditor({ kind: 'purchase-detail', movement }) }} />
      break
    case 'productos':
      page = <ProductsPage />
      break
    case 'movimientos':
      page = <MovementsPage filters={filters} onFiltersChange={setFilters} onAdd={openNew} onEdit={openEdit} onPay={openPay} />
      break
    case 'recurrentes':
      page = <RecurringPage />
      break
    case 'presupuestos':
      page = <BudgetsPage month={month} years={years} onMonthChange={setMonth} />
      break
    case 'despensa':
      page = <DespensaPage />
      break
    case 'ajustes':
      page = <SettingsPage />
      break
    case 'anual':
      page = <YearPage month={month} years={years} onMonthChange={setMonth} onOpenMonth={openMonth} onIndexReady={restoreMonth} />
      break
    default:
      page = (
        <SummaryPage
          month={month}
          years={years}
          onMonthChange={setMonth}
          onAdd={openNew}
          onEdit={openEdit}
          onPay={openPay}
          onShowPending={showPending}
        />
      )
  }

  return (
    // La despensa guarda su estado aquí: al volver a ella desde otra sección se ve al momento.
    <PantryProvider>
      <div className="shell">
        <a
          className="skip-link"
          href="#contenido"
          onClick={(event) => {
            event.preventDefault()
            document.getElementById('contenido')?.focus()
          }}
        >
          Saltar al contenido
        </a>
        <header className="shell__side">
          <a className="brand" href={`#${summaryRoute}`}>
            <LogoMark />
            <span>Cuentas claras</span>
          </a>
          <button type="button" className="btn btn--primary shell__add" aria-keyshortcuts="n" title="Atajo: n" onClick={() => openNew()}>
            <Icon name="plus" />
            Añadir movimiento
          </button>
          <button type="button" className="btn shell__add" onClick={() => openNew('ingreso')}>
            <Icon name="plus" />
            Añadir ingreso
          </button>
          <nav className="nav" aria-label="Secciones">
            <ul className="nav__list">
              {NAV.map((item) => (
                <li key={item.route} className={item.desktopOnly ? 'nav__item--desktop' : undefined}>
                  <a
                    className={`nav__link${route !== item.route && mobileNavRouteOf(route) === item.route ? ' nav__link--within' : ''}`}
                    href={`#${item.route === 'resumen' ? summaryRoute : item.route}`}
                    aria-current={route === item.route ? 'page' : navRouteOf(route) === item.route ? 'true' : undefined}
                  >
                    <Icon name={item.icon} />
                    <span>{item.label}</span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <p className="shell__note">
            Tus datos se guardan en la base de datos de este equipo.{' '}
            {lastBackupAt ? `Última copia: ${formatDate(todayISO(new Date(lastBackupAt)))}.` : 'Aún no has descargado ninguna copia.'}{' '}
            <a href="#ajustes">Copias de seguridad</a>
          </p>
        </header>

        <main id="contenido" className="shell__main" tabIndex={-1}>
          {page}
        </main>

        {/* En la despensa el botón flotante taparía los botones + y − de los productos. */}
        {route !== 'despensa' && (
          <button type="button" className="fab" onClick={() => openNew()}>
            <Icon name="plus" size={22} />
            Añadir<span className="sr-only"> movimiento</span>
          </button>
        )}

        {editor?.kind === 'movement' && (
          <MovementDialog movement={editor.movement} initialType={editor.type} onScan={scan} onClose={() => setEditor(null)} />
        )}
        {editor?.kind === 'purchase' && <PurchaseDialog onClose={() => setEditor(null)} onSaved={confirmed} />}
        {editor?.kind === 'purchase-detail' && <PurchaseDetailDialog movement={editor.movement} onClose={() => setEditor(null)} />}
        {editor?.kind === 'payment' && <PaymentDialog movement={editor.movement} onClose={() => setEditor(null)} />}
      </div>
    </PantryProvider>
  )
}
