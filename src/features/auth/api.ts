import { apiRequest } from '../../api/client.ts'

/** Lo que devuelven /api/auth/me, el login y el registro: quién ha entrado y su hogar, o nadie. */
export type MeResponse =
  | { rol: 'invitado' }
  | { rol: 'miembro'; usuario: { nombre: string; correo: string }; hogar: { nombre: string; esTitular: boolean } }

/** Una invitación válida: a qué correo va y a qué hogar (null: uno nuevo). */
export interface InvitationInfo {
  correo: string
  hogar: string | null
}

/**
 * Cliente de /api/auth. La cookie de sesión es HttpOnly: el navegador la envía sola, y el JavaScript de la página nunca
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
}
