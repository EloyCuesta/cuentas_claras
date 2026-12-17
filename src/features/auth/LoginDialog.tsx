import { useRef, useState, type FormEvent } from 'react'
import { useAuth } from './authContext.ts'
import { describeStorageError } from '../../api/storageErrors.ts'
import { Dialog, DialogError } from '../../ui/Dialog.tsx'
import { Field } from '../../ui/forms.tsx'

/**
 * «Iniciar sesión»: correo y contraseña. La contraseña solo vive en este formulario: se envía al servidor y se borra al
 * cerrar o al entrar. No se guarda en el navegador (el gestor de contraseñas puede ofrecerla, por sus `autocomplete`).
 * Los errores son los del servidor, tal cual.
 */
export function LoginDialog({ onClose }: { onClose: () => void }) {
  const { login } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Evita dos envíos aunque se pulse dos veces antes de que React vuelva a pintar.
  const sending = useRef(false)

  const close = () => {
    setPassword('')
    onClose()
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (sending.current) return
    setError(null)
    sending.current = true
    setBusy(true)
    try {
      await login(email, password)
      setPassword('')
      // Al entrar se monta la aplicación completa y este diálogo desaparece con la vista de invitado.
    } catch (failure) {
      setError(describeStorageError(failure))
      setBusy(false)
      sending.current = false
      document.getElementById(email.trim() === '' ? 'login-email' : 'login-password')?.focus()
    }
  }

  return (
    <Dialog title="Iniciar sesión" onClose={close} size="alert">
      <form className="dialog__form" onSubmit={(event) => void submit(event)} noValidate>
        <div className="dialog__body">
          <p>Entra con tu correo y tu contraseña para ver las cuentas de tu hogar.</p>
          <Field id="login-email" label="Correo">
            {(control) => (
              <input
                {...control}
                type="email"
                className="input"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                data-autofocus
              />
            )}
          </Field>
          <Field id="login-password" label="Contraseña">
            {(control) => (
              <input
                {...control}
                type="password"
                className="input"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            )}
          </Field>
          <DialogError message={error} />
          <p>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                close()
                window.location.hash = 'recuperar'
              }}
            >
              ¿Has olvidado la contraseña?
            </button>
          </p>
        </div>
        <div className="dialog__footer">
          <button type="button" className="btn" onClick={close}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? 'Comprobando…' : 'Entrar'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
