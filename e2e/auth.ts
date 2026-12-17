import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, type APIRequestContext } from '@playwright/test'
import { DOTNET_E2E_DATABASE, E2E_ACCOUNT, resetDotnetDatabase } from './dotnet/database.ts'
import { DOTNET_E2E_MAIL_DIR } from './dotnet/settings.ts'

export { E2E_ACCOUNT } from './dotnet/database.ts'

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
 * Vacía la base de datos de pruebas (las finanzas, con sus compras, y las cuentas que hayan creado las pruebas), deja la
 * cuenta de ensayo e inicia sesión con ella en `request`. El host .NET no tiene ruta de reinicio: se vacía con SQL directo
 * sobre la base del ensayo (e2e/dotnet/database.ts), fuera de la API.
 */
export async function resetDatabase(request: APIRequestContext): Promise<void> {
  await resetDotnetDatabase()
  await signIn(request)
}

/**
 * Crea una invitación como `npm run invitar -- <correo>`, con la orden de administración del host compilado
 * (`dotnet run --no-build … -- invitar`): `npm run invitar` compilaría otra vez, y el host de las pruebas tiene abierto
 * su ejecutable. Siempre contra la base del ensayo y su buzón, nunca contra la de `.env`.
 */
export async function invite(email: string, initialHousehold = false): Promise<void> {
  const args = ['run', '--no-build', '--project', 'backend/src/CuentasClaras.Api/CuentasClaras.Api.csproj', '--', 'invitar', email]
  if (initialHousehold) args.push('--hogar-inicial')
  await promisify(execFile)('dotnet', args, {
    env: { ...process.env, CUENTAS_DB_NAME: DOTNET_E2E_DATABASE, CUENTAS_BUZON_DIR: DOTNET_E2E_MAIL_DIR },
    timeout: 60_000,
  })
}

/**
 * El enlace del último correo a esa dirección (`#invitacion/<token>` o `#restablecer/<token>`), leído del buzón del
 * host, como lo leería la persona. Los archivos empiezan por la hora en milisegundos: el último es el más reciente.
 */
export async function lastMailLink(email: string, kind: 'invitacion' | 'restablecer'): Promise<{ url: string; token: string }> {
  let found: { url: string; token: string } | undefined
  await expect
    .poll(() => {
      if (!existsSync(DOTNET_E2E_MAIL_DIR)) return false
      const names = readdirSync(DOTNET_E2E_MAIL_DIR).filter((name) => name.endsWith('.txt')).sort((a, b) => parseInt(a) - parseInt(b) || a.localeCompare(b))
      for (const name of names.reverse()) {
        const text = readFileSync(join(DOTNET_E2E_MAIL_DIR, name), 'utf8')
        if (!text.startsWith(`Para: ${email}\n`)) continue
        const match = new RegExp(`(\\S+#${kind}/([A-Za-z0-9_-]+))`).exec(text)
        found = match ? { url: match[1]!, token: match[2]! } : undefined
        return found !== undefined
      }
      return false
    }, { message: `un correo para ${email} con un enlace #${kind}/` })
    .toBe(true)
  return found!
}
