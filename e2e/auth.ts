import { expect, type APIRequestContext } from '@playwright/test'
import { E2E_ACCOUNT, resetDotnetDatabase } from './dotnet/database.ts'

/**
 * El código de acceso que escribían las pruebas de la pantalla de entrada. El host ya no lo usa (entra con correo y
 * contraseña); lo siguen tecleando las pruebas de la web hasta que la entrada pida la cuenta (Tarea 7 del plan de hogares).
 */
export const E2E_CODE = 'codigo-e2e-cuentas'

/**
 * Inicia sesión como lo haría el formulario: POST /api/auth/login. Con
 * page.request la cookie queda en el contexto del navegador; con request, en
 * ese cliente de API. No hay ningún atajo de autenticación para las pruebas.
 */
export async function signIn(request: APIRequestContext): Promise<void> {
  const response = await request.post('/api/auth/login', { data: { correo: E2E_ACCOUNT.correo, contrasena: E2E_ACCOUNT.contrasena } })
  expect(response.status()).toBe(200)
}

/**
 * Vacía la base de datos de pruebas (las finanzas, con sus compras), deja la cuenta de ensayo e inicia sesión con ella
 * en `request`. El host .NET no tiene ruta de reinicio: se vacía con SQL directo sobre la base del ensayo
 * (e2e/dotnet/database.ts), fuera de la API.
 */
export async function resetDatabase(request: APIRequestContext): Promise<void> {
  await resetDotnetDatabase()
  await signIn(request)
}
