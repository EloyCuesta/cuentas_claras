import { useEffect, useState } from 'react'
import { Icon, LogoMark } from './ui/Icon.tsx'
import { LoginDialog } from './features/auth/index.ts'

/**
 * Pantalla de entrada, sin sesión: la marca y «Tengo el código». No usa
 * FinanceProvider, así que no pide datos financieros ni ejecuta la migración de
 * los datos del navegador. Cualquier enlace (#resumen, #despensa…) acaba aquí.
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
      <main id="contenido" className="guest__main guest__entry" tabIndex={-1}>
        <h1 className="page-title">Cuentas claras</h1>
        <p>Escribe el código para ver tus cuentas.</p>
        <button type="button" className="btn btn--primary" onClick={() => setLoggingIn(true)}>
          <Icon name="lock" />
          Tengo el código
        </button>
      </main>
      {loggingIn && <LoginDialog onClose={() => setLoggingIn(false)} />}
    </div>
  )
}
