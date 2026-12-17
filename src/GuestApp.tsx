import { useEffect, useState } from 'react'
import { formatEuros } from '#shared/common/money.ts'
import basket from './basket.webp'
import { BudgetMeter } from './ui/BudgetMeter.tsx'
import { Icon, LogoMark } from './ui/Icon.tsx'
import { InvitationPage, LoginDialog, RequestResetPage, ResetPasswordPage } from './features/auth/index.ts'

/** El ticket inventado del ejemplo: nada sale de los datos de nadie. */
const EXAMPLE_LINES = [
  { name: 'LECHE SEMIDESNATADA', detail: '6 × 0,95', cents: 570 },
  { name: 'PAN DE MOLDE', detail: '', cents: 120 },
  { name: 'MANZANA GOLDEN', detail: '', cents: 235 },
] as const
const EXAMPLE_TOTAL = EXAMPLE_LINES.reduce((sum, line) => sum + line.cents, 0)
const EXAMPLE_BUDGET = { budgetCents: 30000, spentCents: 14000 + EXAMPLE_TOTAL, pendingCents: 0, leftCents: 30000 - 14000 - EXAMPLE_TOTAL }

/** Lo que se ve sin sesión según el `#`: la invitación, recuperar o cambiar la contraseña, o la landing. */
type GuestRoute = { page: 'landing' } | { page: 'invitacion'; token: string } | { page: 'recuperar' } | { page: 'restablecer'; token: string }

function parseGuestRoute(hash: string): GuestRoute {
  const path = hash.replace(/^#\/?/, '')
  const invitation = /^invitacion\/([A-Za-z0-9_-]*)$/.exec(path)
  if (invitation) return { page: 'invitacion', token: invitation[1]! }
  if (path === 'recuperar') return { page: 'recuperar' }
  const reset = /^restablecer\/([A-Za-z0-9_-]+)$/.exec(path)
  if (reset) return { page: 'restablecer', token: reset[1]! }
  return { page: 'landing' }
}

function useGuestRoute(): GuestRoute {
  const [route, setRoute] = useState(() => parseGuestRoute(window.location.hash))
  useEffect(() => {
    const onChange = () => setRoute(parseGuestRoute(window.location.hash))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}

/**
 * Pantalla de entrada, sin sesión: la landing. Una frase, «Iniciar sesión» (correo y contraseña),
 * «Tengo una invitación» y un ticket de ejemplo con datos inventados. Con `#invitacion/<token>`,
 * `#recuperar` o `#restablecer/<token>`, la pantalla de cuenta que toca. No usa FinanceProvider,
 * así que no pide datos financieros ni ejecuta la migración de los datos del navegador. Cualquier
 * otro enlace (#resumen, #despensa…) acaba en la landing.
 */
export function GuestApp() {
  const [loggingIn, setLoggingIn] = useState(false)
  const route = useGuestRoute()

  useEffect(() => {
    document.title = 'Cuentas claras'
  }, [])

  return (
    <div className="guest">
      {route.page === 'landing' ? (
        <Landing onSignIn={() => setLoggingIn(true)} />
      ) : (
        <>
          <header className="guest__bar">
            <span className="brand">
              <LogoMark />
              <span>Cuentas claras</span>
            </span>
          </header>
          <main id="contenido" className="guest__main" tabIndex={-1}>
            {route.page === 'invitacion' && <InvitationPage token={route.token} />}
            {route.page === 'recuperar' && <RequestResetPage />}
            {route.page === 'restablecer' && <ResetPasswordPage key={route.token} token={route.token} />}
          </main>
        </>
      )}
      {loggingIn && <LoginDialog onClose={() => setLoggingIn(false)} />}
    </div>
  )
}

function Landing({ onSignIn }: { onSignIn: () => void }) {
  return (
    <div className="guest__main landing">
      <header className="landing__intro">
        <div className="landing__copy">
          <h1 className="page-title">
            <LogoMark />
            Cuentas claras
          </h1>
          <p className="landing__lead">
            Apunta tus gastos e ingresos y lee los tickets de la compra para saber cada mes cuánto te queda.
          </p>
          <div className="landing__actions">
            <button type="button" className="btn btn--primary" onClick={onSignIn}>
              <Icon name="lock" />
              Iniciar sesión
            </button>
            <button type="button" className="btn" onClick={() => (window.location.hash = 'invitacion/')}>
              Tengo una invitación
            </button>
          </div>
        </div>
        <img className="landing__basket" src={basket} width="1152" height="768" alt="" />
      </header>
      <TicketExample />
    </div>
  )
}

function TicketExample() {
  return (
    <main id="contenido" tabIndex={-1}>
      <section className="landing__example" aria-labelledby="landing-ejemplo">
        <div className="landing__example-head">
          <h2 id="landing-ejemplo">Un ticket de ejemplo</h2>
          <p className="muted">Datos inventados</p>
        </div>
        <ol className="landing__steps">
          <li className="landing__step">
            <h3>Lees el ticket</h3>
            <div className="example-ticket">
              <p className="example-ticket__shop">SUPERMERCADO DE EJEMPLO</p>
              <ul className="example-ticket__lines">
                {EXAMPLE_LINES.map((line) => (
                  <li key={line.name}>
                    <span>
                      {line.name}
                      {line.detail && <span className="example-ticket__detail"> {line.detail}</span>}
                    </span>
                    <span>{formatEuros(line.cents)}</span>
                  </li>
                ))}
              </ul>
              <p className="example-ticket__total">
                <span>Total</span>
                <span>{formatEuros(EXAMPLE_TOTAL)}</span>
              </p>
            </div>
          </li>
          <li className="landing__step">
            <h3>Se apunta el gasto</h3>
            <div className="label landing__movement">
              <span className="label__head" aria-hidden="true" />
              <span>
                <strong>Compra del supermercado</strong>
                <span className="muted"> · Alimentación</span>
              </span>
              <strong>{formatEuros(EXAMPLE_TOTAL)}</strong>
            </div>
          </li>
          <li className="landing__step">
            <h3>Ves cuánto te queda en Alimentación</h3>
            <BudgetMeter line={EXAMPLE_BUDGET} />
            <p className="muted">Si guardas los artículos, cada producto queda en Productos con el precio de cada compra.</p>
          </li>
        </ol>
      </section>
    </main>
  )
}
