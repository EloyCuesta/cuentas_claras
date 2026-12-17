import { GuestApp } from './GuestApp.tsx'
import { useAuth } from './features/auth/index.ts'
import { LoadingScreen } from './ui/Loading.tsx'
import { lazyComponent } from './ui/lazyComponent.tsx'

// Las cuentas van en su propio archivo JS: solo se descargan con sesión (UX-06).
const AdminApp = lazyComponent(
  () => import('./AdminApp.tsx').then((loaded) => loaded.default),
  <LoadingScreen label="Abriendo tus cuentas…" />,
)

/**
 * Con sesión: la aplicación completa (AdminApp), con las cuentas del hogar. Sin ella: la pantalla de entrada
 * (GuestApp). FinanceProvider solo se monta con sesión; al cerrarla se desmonta y su estado se descarta.
 */
export function Root() {
  const { role } = useAuth()
  return role === 'miembro' ? <AdminApp /> : <GuestApp />
}
