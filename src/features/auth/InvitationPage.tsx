import { useEffect, useRef, useState, type FormEvent } from 'react'
import { describeStorageError } from '../../api/storageErrors.ts'
import { DialogError } from '../../ui/Dialog.tsx'
import { Field } from '../../ui/forms.tsx'
import { AccountPage } from './AccountPage.tsx'
import type { InvitationInfo } from './api.ts'
import { useAuth } from './authContext.ts'

/** El token de un enlace de invitación pegado entero (…#invitacion/<token>) o solo el token. */
function invitationToken(text: string): string {
  const value = text.trim()
  const match = /#invitacion\/([A-Za-z0-9_-]+)/.exec(value)
  if (match) return match[1]!
  return /^[A-Za-z0-9_-]+$/.test(value) ? value : ''
}

/**
 * `#invitacion/<token>`: comprueba la invitación y, si vale, «Crear tu cuenta». Sin token (`#invitacion/`, desde «Tengo
 * una invitación»), pide pegar el enlace del correo. Los errores son los del servidor, tal cual.
 */
export function InvitationPage({ token }: { token: string }) {
  return token === '' ? <PasteInvitation /> : <CreateAccount key={token} token={token} />
}

function PasteInvitation() {
  const [link, setLink] = useState('')
  const [error, setError] = useState<string | undefined>()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const token = invitationToken(link)
    if (token === '') {
      setError('Pega el enlace completo de la invitación.')
      document.getElementById('invitation-link')?.focus()
      return
    }
    window.location.hash = `invitacion/${token}`
  }

  return (
    <AccountPage title="Tengo una invitación">
      <form className="stack" onSubmit={submit} noValidate>
        <p>Pega el enlace de la invitación que te ha llegado por correo.</p>
        <Field id="invitation-link" label="Enlace de la invitación" error={error}>
          {(control) => (
            <input
              {...control}
              className="input"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={link}
              onChange={(event) => {
                setLink(event.target.value)
                setError(undefined)
              }}
              autoFocus
            />
          )}
        </Field>
        <div>
          <button type="submit" className="btn btn--primary">
            Abrir invitación
          </button>
        </div>
      </form>
    </AccountPage>
  )
}

type Check = { status: 'checking' } | { status: 'invalid'; message: string } | { status: 'valid'; invitation: InvitationInfo }

function CreateAccount({ token }: { token: string }) {
  const { checkInvitation, register } = useAuth()
  const [check, setCheck] = useState<Check>({ status: 'checking' })
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [householdName, setHouseholdName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)

  useEffect(() => {
    let current = true
    checkInvitation(token).then(
      (invitation) => current && setCheck({ status: 'valid', invitation }),
      (failure: unknown) => current && setCheck({ status: 'invalid', message: describeStorageError(failure) }),
    )
    return () => {
      current = false
    }
  }, [checkInvitation, token])

  const submit = async (event: FormEvent, newHousehold: boolean) => {
    event.preventDefault()
    if (sending.current) return
    setError(null)
    sending.current = true
    setBusy(true)
    try {
      await register({ token, nombre: name, contrasena: password, ...(newHousehold && householdName.trim() ? { nombreHogar: householdName } : {}) })
      // Al entrar se monta la aplicación completa.
    } catch (failure) {
      setError(describeStorageError(failure))
      setBusy(false)
      sending.current = false
    }
  }

  if (check.status === 'checking') {
    return (
      <AccountPage title="Crear tu cuenta">
        <p className="muted" role="status">
          Comprobando la invitación…
        </p>
      </AccountPage>
    )
  }
  if (check.status === 'invalid') {
    return (
      <AccountPage title="Crear tu cuenta">
        <DialogError message={check.message} />
      </AccountPage>
    )
  }

  const { invitation } = check
  const newHousehold = invitation.hogar === null
  return (
    <AccountPage title="Crear tu cuenta">
      <form className="stack" onSubmit={(event) => void submit(event, newHousehold)} noValidate>
        <p>
          Invitación para <strong>{invitation.correo}</strong>
          {newHousehold ? ', con un hogar nuevo.' : <>, al hogar «{invitation.hogar}».</>}
        </p>
        <Field id="register-name" label="Nombre">
          {(control) => (
            <input {...control} className="input" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} autoFocus />
          )}
        </Field>
        <Field id="register-password" label="Contraseña" hint="Al menos 12 caracteres.">
          {(control) => (
            <input
              {...control}
              type="password"
              className="input"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          )}
        </Field>
        {newHousehold && (
          <Field id="register-household" label="Nombre del hogar" optional hint="Si lo dejas en blanco, «Hogar de» y tu nombre.">
            {(control) => (
              <input {...control} className="input" value={householdName} onChange={(event) => setHouseholdName(event.target.value)} />
            )}
          </Field>
        )}
        <DialogError message={error} />
        <div>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? 'Creando la cuenta…' : 'Crear cuenta'}
          </button>
        </div>
      </form>
    </AccountPage>
  )
}
