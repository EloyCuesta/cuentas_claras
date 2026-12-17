import type { ReactNode } from 'react'

/**
 * La hoja de una pantalla de cuenta sin sesión (invitación, recuperar o cambiar la contraseña), dentro de la pantalla de
 * entrada: su título y, al final, el enlace para volver a la entrada.
 */
export function AccountPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="sheet account-page" aria-labelledby="account-page-title">
      <h1 id="account-page-title" className="page-title">
        {title}
      </h1>
      {children}
      <p>
        <a href="#" className="link-btn">
          Volver a la entrada
        </a>
      </p>
    </section>
  )
}

/** Un aviso que se anuncia sin mover el foco: «te hemos enviado un enlace», «contraseña cambiada». */
export function AccountStatus({ children }: { children: ReactNode }) {
  return (
    <p className="notice" role="status">
      {children}
    </p>
  )
}
