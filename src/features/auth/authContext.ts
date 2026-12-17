import { createContext, useContext } from 'react'
import type { InvitationInfo } from './api.ts'

/** «miembro» ha entrado con su cuenta y ve las cuentas de su hogar; «invitado» solo ve la pantalla de entrada. */
export type Role = 'miembro' | 'invitado'

/** Quién ha entrado y en qué hogar (null sin sesión). */
export interface SessionUser {
  nombre: string
  correo: string
  hogar: string
  esTitular: boolean
}

export interface RegisterInput {
  token: string
  nombre: string
  contrasena: string
  nombreHogar?: string
}

export interface AuthContextValue {
  role: Role
  user: SessionUser | null
  /** Entra con correo y contraseña. Lanza ApiError (400, 401, 429…) o ServerUnavailableError. */
  login(correo: string, contrasena: string): Promise<void>
  /** Cierra la sesión en el servidor. Si falla, lanza y la sesión sigue como estaba. */
  logout(): Promise<void>
  /** Acepta una invitación: crea la cuenta y entra. */
  register(input: RegisterInput): Promise<void>
  checkInvitation(token: string): Promise<InvitationInfo>
  requestReset(correo: string): Promise<void>
  resetPassword(token: string, contrasena: string): Promise<void>
  /** Sale del hogar (borra la cuenta) y vuelve a la pantalla de entrada. Si falla, lanza y nada cambia. */
  leaveHousehold(): Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth debe usarse dentro de <AuthProvider>.')
  return value
}
