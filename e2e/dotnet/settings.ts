import { resolve } from 'node:path'

/**
 * El buzón del host de las pruebas (CUENTAS_BUZON_DIR): una carpeta de test-results, fuera de git. Las pruebas leen
 * de aquí los enlaces de las invitaciones y de la recuperación, como haría la persona con su correo.
 */
export const DOTNET_E2E_MAIL_DIR = resolve('test-results', 'buzon-e2e')
