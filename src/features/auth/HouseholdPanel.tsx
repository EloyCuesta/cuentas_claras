import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { formatDateTime } from '#shared/common/dates.ts'
import { describeStorageError } from '../../api/storageErrors.ts'
import { ConfirmDialog } from '../../ui/Dialog.tsx'
import { Field } from '../../ui/forms.tsx'
import { Icon } from '../../ui/Icon.tsx'
import { Section } from '../../ui/Section.tsx'
import { authApi, type Household } from './api.ts'
import { useAuth } from './authContext.ts'

type Member = Household['miembros'][number]

/**
 * Ajustes › Hogar: quién está en el hogar y, para el titular, invitar, anular invitaciones y quitar a alguien; para un
 * miembro, salir del hogar. Los errores son los del servidor, tal cual. Si a esta persona la quitan, la siguiente
 * petición da 401 y AuthProvider vuelve a la pantalla de entrada.
 */
export function HouseholdPanel() {
  const { user, leaveHousehold } = useAuth()
  const [household, setHousehold] = useState<Household | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [emailError, setEmailError] = useState<string | undefined>()
  const [sent, setSent] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<Member | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const sending = useRef(false)
  const titular = user?.esTitular ?? false

  const load = useCallback(async () => {
    try {
      setHousehold(await authApi.household())
      setError(null)
    } catch (failure) {
      setError(describeStorageError(failure))
    }
  }, [])

  useEffect(() => {
    let current = true
    authApi.household().then(
      (loaded) => current && setHousehold(loaded),
      (failure: unknown) => current && setError(describeStorageError(failure)),
    )
    return () => {
      current = false
    }
  }, [])

  /** Una acción del panel, de una en una; al terminar, vuelve a leer el hogar. */
  const run = async (work: () => Promise<void>, onError: (message: string) => void) => {
    if (sending.current) return false
    sending.current = true
    setBusy(true)
    try {
      await work()
      await load()
      return true
    } catch (failure) {
      onError(describeStorageError(failure))
      return false
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  const invite = async (event: FormEvent) => {
    event.preventDefault()
    setSent(null)
    setEmailError(undefined)
    const ok = await run(async () => {
      const created = await authApi.invite(email)
      setSent(created.correo)
      setEmail('')
    }, setEmailError)
    if (!ok) document.getElementById('household-email')?.focus()
  }

  const cancel = (id: string) => {
    setError(null)
    void run(async () => {
      await authApi.cancelInvitation(id)
    }, setError)
  }

  const remove = async () => {
    if (!removing) return
    setConfirmError(null)
    const removed = await run(async () => {
      await authApi.removeMember(removing.id)
    }, setConfirmError)
    if (removed) setRemoving(null)
  }

  const leave = async () => {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setConfirmError(null)
    try {
      await leaveHousehold()
      // Sin sesión, la app se desmonta y queda la pantalla de entrada.
    } catch (failure) {
      setConfirmError(describeStorageError(failure))
      sending.current = false
      setBusy(false)
    }
  }

  const closeConfirm = () => {
    setRemoving(null)
    setLeaving(false)
    setConfirmError(null)
  }

  return (
    <Section id="household" title="Hogar">
      <div className="stack">
        {household && (
          <p>
            <strong>{household.nombre}</strong>
          </p>
        )}
        {error && (
          <p className="notice notice--error" role="alert">
            <Icon name="alert" />
            <span>{error}</span>
          </p>
        )}
        {!household && !error && (
          <p className="muted" role="status">
            Cargando el hogar…
          </p>
        )}
        {household && (
          <>
            <h3 id="household-members" className="household__title">
              Miembros
            </h3>
            <ul className="household__list" aria-labelledby="household-members">
              {household.miembros.map((member) => (
                <li key={member.id} className="household__row">
                  <span className="household__who">
                    <span>
                      {member.nombre}
                      {member.esTitular && ' (titular)'}
                    </span>
                    <span className="muted">{member.correo}</span>
                  </span>
                  {titular && !member.esTitular && (
                    <button
                      type="button"
                      className="btn btn--small"
                      aria-label={`Quitar: ${member.nombre}`}
                      onClick={() => setRemoving(member)}
                      disabled={busy}
                    >
                      Quitar
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {titular && household.invitaciones.length > 0 && (
              <>
                <h3 id="household-invitations" className="household__title">
                  Invitaciones pendientes
                </h3>
                <ul className="household__list" aria-labelledby="household-invitations">
                  {household.invitaciones.map((invitation) => (
                    <li key={invitation.id} className="household__row">
                      <span className="household__who">
                        <span>{invitation.correo}</span>
                        <span className="muted">Caduca el {formatDateTime(invitation.caduca)}</span>
                      </span>
                      <button
                        type="button"
                        className="btn btn--small"
                        aria-label={`Anular invitación: ${invitation.correo}`}
                        onClick={() => cancel(invitation.id)}
                        disabled={busy}
                      >
                        Anular
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        {titular && (
          <form className="inline-form" onSubmit={(event) => void invite(event)} noValidate>
            <Field id="household-email" label="Correo de la persona" error={emailError}>
              {(control) => (
                <input
                  {...control}
                  type="email"
                  className="input"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              )}
            </Field>
            <div className="inline-form__actions">
              <button type="submit" className="btn btn--primary" disabled={busy}>
                Invitar
              </button>
            </div>
          </form>
        )}
        {sent && (
          <p className="notice" role="status">
            Invitación enviada a {sent}
          </p>
        )}
        {household && !titular && (
          <div>
            <button type="button" className="btn btn--danger" onClick={() => setLeaving(true)}>
              Salir del hogar
            </button>
          </div>
        )}
      </div>
      {removing && (
        <ConfirmDialog
          title={`Quitar a ${removing.nombre}`}
          confirmLabel="Sí, quitar"
          danger
          busy={busy}
          error={confirmError}
          onConfirm={() => void remove()}
          onClose={closeConfirm}
        >
          <p>
            Se borrará su cuenta y dejará de ver las cuentas del hogar, también en los navegadores donde la tenga abierta. Lo
            que haya apuntado se queda en el hogar.
          </p>
        </ConfirmDialog>
      )}
      {leaving && (
        <ConfirmDialog
          title="Salir del hogar"
          confirmLabel="Sí, salir"
          danger
          busy={busy}
          error={confirmError}
          onConfirm={() => void leave()}
          onClose={closeConfirm}
        >
          <p>Se borrará tu cuenta y dejarás de ver las cuentas de este hogar. Lo que has apuntado se queda en el hogar.</p>
        </ConfirmDialog>
      )}
    </Section>
  )
}
