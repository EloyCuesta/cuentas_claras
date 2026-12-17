import { apiRequest, segment } from '../../api/client.ts'

/** Lo que devuelven /api/auth/me, el login y el registro: quién ha entrado y su hogar, o nadie. */
export type MeResponse =
  | { rol: 'invitado' }
  | { rol: 'miembro'; usuario: { nombre: string; correo: string }; hogar: { nombre: string; esTitular: boolean } }

/** Una invitación válida: a qué correo va y a qué hogar (null: uno nuevo). */
export interface InvitationInfo {
  correo: string
  hogar: string | null
}

/** El hogar de la sesión: sus miembros (el titular primero) y las invitaciones pendientes. */
export interface Household {
  nombre: string
  miembros: { id: string; nombre: string; correo: string; esTitular: boolean }[]
  invitaciones: { id: string; correo: string; caduca: string }[]
}

/**
 * Cliente de /api/auth y /api/hogar. La cookie de sesión es HttpOnly: el navegador la envía sola, y el JavaScript de la página nunca
 * la ve ni guarda la contraseña. Los errores llegan como ApiError con el mensaje del servidor, o ServerUnavailableError.
 */
export const authApi = {
  /** ¿Este navegador tiene una sesión válida? */
  me: () => apiRequest<MeResponse>('GET', '/auth/me'),
  /** 400 sin correo o contraseña, 401 si no son correctos, 429 tras demasiados intentos. */
  login: (correo: string, contrasena: string) => apiRequest<MeResponse>('POST', '/auth/login', { correo, contrasena }),
  logout: () => apiRequest<null>('POST', '/auth/logout'),
  /** 400 si la invitación no es válida o ha caducado. */
  checkInvitation: (token: string) => apiRequest<InvitationInfo>('POST', '/auth/invitacion', { token }),
  /** Crea la cuenta y entra: 400 (invitación, nombre o contraseña) o 409 si el correo ya tiene cuenta. */
  register: (body: { token: string; nombre: string; contrasena: string; nombreHogar?: string }) =>
    apiRequest<MeResponse>('POST', '/auth/registro', body),
  /** Siempre null, exista o no el correo; 400 sin correo, 429 tras demasiadas peticiones. */
  requestReset: (correo: string) => apiRequest<null>('POST', '/auth/recuperar', { correo }),
  /** 400 si el enlace no vale o la contraseña no sirve. */
  resetPassword: (token: string, contrasena: string) => apiRequest<null>('POST', '/auth/restablecer', { token, contrasena }),
  /** El hogar, para cualquier miembro. */
  household: () => apiRequest<Household>('GET', '/hogar'),
  /** Solo el titular (403): manda la invitación al buzón. */
  invite: (correo: string) => apiRequest<{ id: string; correo: string; caduca: string }>('POST', '/hogar/invitaciones', { correo }),
  /** Solo el titular; 404 si ya no existe. */
  cancelInvitation: (id: string) => apiRequest<null>('DELETE', `/hogar/invitaciones/${segment(id)}`),
  /** Solo el titular; borra la cuenta y sus sesiones. 404 si ya no está. */
  removeMember: (id: string) => apiRequest<null>('DELETE', `/hogar/miembros/${segment(id)}`),
  /** Un miembro (el titular, 400): borra su cuenta, sus sesiones y la cookie. */
  leaveHousehold: () => apiRequest<null>('POST', '/hogar/salir'),
}
