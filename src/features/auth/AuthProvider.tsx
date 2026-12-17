import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { onUnauthorized } from '../../api/client.ts'
import { describeStorageError } from '../../api/storageErrors.ts'
import { preferredSummary } from '../../ui/useHashRoute.ts'
import { useToast } from '../../ui/toastContext.ts'
import { authApi, type MeResponse } from './api.ts'
import { AuthContext, type AuthContextValue, type RegisterInput, type SessionUser } from './authContext.ts'
import { LoadingScreen } from '../../ui/Loading.tsx'

type AuthState = { status: 'checking' } | { status: 'error'; message: string } | { status: 'ready'; user: SessionUser | null }

/** La respuesta de /me (o del login y el registro) como sesión de la web; null sin sesión. */
function toUser(me: MeResponse): SessionUser | null {
  return me.rol === 'miembro'
    ? { nombre: me.usuario.nombre, correo: me.usuario.correo, hogar: me.hogar.nombre, esTitular: me.hogar.esTitular }
    : null
}

/**
 * Sabe si este navegador tiene una sesión válida (cookie HttpOnly que el
 * JavaScript no puede leer) preguntando a GET /api/auth/me al abrir la app.
 *
 * Cada cambio de sesión incrementa `generation`: una respuesta que llega tarde de
 * una comprobación anterior no puede devolver la sesión después de cerrarla o de
 * recibir un 401.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const { notify } = useToast()
  const [state, setState] = useState<AuthState>({ status: 'checking' })
  // Cada «Reintentar» vuelve a lanzar la comprobación.
  const [attempt, setAttempt] = useState(0)
  const generation = useRef(0)
  const signedIn = useRef(false)

  const apply = useCallback((user: SessionUser | null) => {
    signedIn.current = user !== null
    setState({ status: 'ready', user })
  }, [])

  useEffect(() => {
    const current = ++generation.current
    authApi.me().then(
      (me) => {
        if (current === generation.current) apply(toUser(me))
      },
      (error: unknown) => {
        if (current === generation.current) setState({ status: 'error', message: describeStorageError(error) })
      },
    )
  }, [attempt, apply])

  // Una petición financiera rechazada (sesión caducada o servidor reiniciado): a la pantalla de entrada.
  useEffect(
    () =>
      onUnauthorized(() => {
        if (!signedIn.current) return
        generation.current++
        apply(null)
        notify('La sesión ha terminado. Vuelve a iniciar sesión para ver tus cuentas.', 'error')
      }),
    [apply, notify],
  )

  /** Entrar (login o registro): la sesión nueva y la vista de resumen preferida. */
  const enter = useCallback(
    async (request: () => Promise<MeResponse>) => {
      const current = ++generation.current
      const me = await request()
      if (current !== generation.current) return
      // Sin evento hashchange: la pantalla de entrada (que se desmonta ahora) no necesita enterarse.
      history.replaceState(null, '', `#${preferredSummary()}`)
      apply(toUser(me))
    },
    [apply],
  )

  const login = useCallback((correo: string, contrasena: string) => enter(() => authApi.login(correo, contrasena)), [enter])
  const register = useCallback((input: RegisterInput) => enter(() => authApi.register(input)), [enter])

  const logout = useCallback(async () => {
    // Si falla, se lanza el error y no se cambia nada: la sesión del servidor puede seguir abierta.
    await authApi.logout()
    generation.current++
    apply(null)
  }, [apply])

  const leaveHousehold = useCallback(async () => {
    await authApi.leaveHousehold()
    generation.current++
    apply(null)
  }, [apply])

  const user = state.status === 'ready' ? state.user : undefined
  const value = useMemo<AuthContextValue | null>(
    () =>
      user === undefined
        ? null
        : {
            role: user ? 'miembro' : 'invitado',
            user,
            login,
            logout,
            leaveHousehold,
            register,
            checkInvitation: authApi.checkInvitation,
            requestReset: async (correo) => {
              await authApi.requestReset(correo)
            },
            resetPassword: async (token, contrasena) => {
              await authApi.resetPassword(token, contrasena)
            },
          },
    [user, login, logout, leaveHousehold, register],
  )

  if (state.status === 'checking') {
    return <LoadingScreen label="Abriendo Cuentas claras…" />
  }

  if (state.status === 'error') {
    return (
      <div className="splash">
        <div className="splash__card" role="alert">
          <h1>No se puede conectar</h1>
          <p>{state.message}</p>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              setState({ status: 'checking' })
              setAttempt((n) => n + 1)
            }}
          >
            Reintentar
          </button>
        </div>
      </div>
    )
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
