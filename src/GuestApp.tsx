import { useEffect, useState } from 'react'
import { formatEuros } from '#shared/common/money.ts'
import { BudgetMeter } from './ui/BudgetMeter.tsx'
import { Icon, LogoMark } from './ui/Icon.tsx'
import { LoginDialog } from './features/auth/index.ts'

/** El ticket inventado del ejemplo: nada sale de los datos de nadie. */
const EXAMPLE_LINES = [
  { name: 'LECHE SEMIDESNATADA', detail: '6 × 0,95', cents: 570 },
  { name: 'PAN DE MOLDE', detail: '', cents: 120 },
  { name: 'MANZANA GOLDEN', detail: '', cents: 235 },
] as const
const EXAMPLE_TOTAL = EXAMPLE_LINES.reduce((sum, line) => sum + line.cents, 0)
const EXAMPLE_BUDGET = { budgetCents: 30000, spentCents: 14000 + EXAMPLE_TOTAL, pendingCents: 0, leftCents: 30000 - 14000 - EXAMPLE_TOTAL }

/**
 * Pantalla de entrada, sin sesión: la landing. Una frase, «Iniciar sesión» (abre el código),
 * la invitación todavía no disponible y un ticket de ejemplo con datos inventados. No usa
 * FinanceProvider, así que no pide datos financieros ni ejecuta la migración de los datos
 * del navegador. Cualquier enlace (#resumen, #despensa…) acaba aquí.
 */
export function GuestApp() {
  const [loggingIn, setLoggingIn] = useState(false)

  useEffect(() => {
    document.title = 'Cuentas claras'
  }, [])

  return (
    <div className="guest">
      <header className="guest__bar">
        <span className="brand">
          <LogoMark />
          <span>Cuentas claras</span>
        </span>
      </header>
      <main id="contenido" className="guest__main landing" tabIndex={-1}>
        <div className="landing__intro">
          <h1 className="page-title">Cuentas claras</h1>
          <p className="landing__lead">
            Apunta tus gastos e ingresos y lee los tickets de la compra para saber cada mes cuánto te queda.
          </p>
          <div className="landing__actions">
            <button type="button" className="btn btn--primary" onClick={() => setLoggingIn(true)}>
              <Icon name="lock" />
              Iniciar sesión
            </button>
            <p className="landing__soon">
              <span>Tengo una invitación</span>
              <span className="chip">Aún no disponible</span>
            </p>
          </div>
        </div>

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
      {loggingIn && <LoginDialog onClose={() => setLoggingIn(false)} />}
    </div>
  )
}
