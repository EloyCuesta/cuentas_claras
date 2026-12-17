/**
 * Feature auth: la cuenta de usuario en la web (ver AGENTS.md). Es lo único que pueden importar de ella la raíz (main,
 * Root, GuestApp) y las demás features.
 */
export { AuthProvider } from './AuthProvider.tsx'
export { useAuth, type Role, type SessionUser } from './authContext.ts'
export { LoginDialog } from './LoginDialog.tsx'
export { SessionPanel } from './SessionPanel.tsx'
export { HouseholdPanel } from './HouseholdPanel.tsx'
export { InvitationPage } from './InvitationPage.tsx'
export { RequestResetPage, ResetPasswordPage } from './PasswordPages.tsx'
