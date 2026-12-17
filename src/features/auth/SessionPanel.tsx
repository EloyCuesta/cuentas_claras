import { useState } from 'react'
import { useAuth } from './authContext.ts'
import { describeStorageError } from '../../api/storageErrors.ts'
import { Icon } from '../../ui/Icon.tsx'
import { Section } from '../../ui/Section.tsx'

/** Ajustes › Sesión: quién ha entrado y en qué hogar, y cerrar la sesión de este navegador. */
export function SessionPanel() {
  const { logout, user } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const close = async () => {
    setBusy(true)
    setError(null)
    try {
      await logout()
    } catch (failure) {
      setError(
        `No se ha podido cerrar la sesión: ${describeStorageError(failure)} La sesión sigue abierta en el servidor; vuelve a intentarlo.`,
      )
      setBusy(false)
    }
  }

  return (
    <Section id="session" title="Sesión">
      <div className="stack">
        {user && (
          <p>
            <strong>
              {user.nombre} · {user.hogar}
            </strong>
          </p>
        )}
        <p className="muted">
          Este navegador tiene acceso a las cuentas de tu hogar durante 12 horas desde que entraste. Al cerrar la sesión se
          volverán a pedir tu correo y tu contraseña.
        </p>
        {error && (
          <p className="notice notice--error" role="alert">
            <Icon name="alert" />
            <span>{error}</span>
          </p>
        )}
        <div>
          <button type="button" className="btn" onClick={() => void close()} disabled={busy}>
            <Icon name="lock" />
            {busy ? 'Cerrando sesión…' : 'Cerrar sesión'}
          </button>
        </div>
      </div>
    </Section>
  )
}
