import { useRef, useState, type FormEvent } from 'react'
import { describeStorageError } from '../../api/storageErrors.ts'
import { DialogError } from '../../ui/Dialog.tsx'
import { Field } from '../../ui/forms.tsx'
import { AccountPage, AccountStatus } from './AccountPage.tsx'
import { useAuth } from './authContext.ts'

/** Envía una vez aunque se pulse dos veces; los errores son los del servidor, tal cual. */
function useSubmit(work: () => Promise<void>) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const sending = useRef(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      await work()
      setDone(true)
    } catch (failure) {
      setError(describeStorageError(failure))
    } finally {
      setBusy(false)
      sending.current = false
    }
  }
  return { error, busy, done, submit: (event: FormEvent) => void submit(event) }
}

/** `#recuperar`: pide un enlace para cambiar la contraseña. Responde lo mismo exista o no la cuenta. */
export function RequestResetPage() {
  const { requestReset } = useAuth()
  const [email, setEmail] = useState('')
  const { error, busy, done, submit } = useSubmit(() => requestReset(email))

  return (
    <AccountPage title="Recuperar la contraseña">
      <form className="stack" onSubmit={submit} noValidate>
        <p>Escribe el correo de tu cuenta y te enviaremos un enlace para elegir una contraseña nueva.</p>
        <Field id="reset-email" label="Correo">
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
              autoFocus
            />
          )}
        </Field>
        <DialogError message={error} />
        {done && <AccountStatus>Si ese correo tiene cuenta, te hemos enviado un enlace.</AccountStatus>}
        <div>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? 'Enviando…' : 'Enviar enlace'}
          </button>
        </div>
      </form>
    </AccountPage>
  )
}

/** `#restablecer/<token>`: la contraseña nueva, con el enlace del correo (1 hora, un solo uso). */
export function ResetPasswordPage({ token }: { token: string }) {
  const { resetPassword } = useAuth()
  const [password, setPassword] = useState('')
  const { error, busy, done, submit } = useSubmit(async () => {
    await resetPassword(token, password)
    setPassword('')
  })

  return (
    <AccountPage title="Nueva contraseña">
      {done ? (
        <AccountStatus>Contraseña cambiada. Ya puedes entrar.</AccountStatus>
      ) : (
        <form className="stack" onSubmit={submit} noValidate>
          <Field id="new-password" label="Contraseña" hint="Al menos 12 caracteres.">
            {(control) => (
              <input
                {...control}
                type="password"
                className="input"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoFocus
              />
            )}
          </Field>
          <DialogError message={error} />
          <div>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? 'Guardando…' : 'Guardar contraseña'}
            </button>
          </div>
        </form>
      )}
    </AccountPage>
  )
}
