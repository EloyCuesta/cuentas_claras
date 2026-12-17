import { expect, test } from '@playwright/test'
import { E2E_ACCOUNT, resetDotnetDatabase } from './database.ts'

/**
 * Los componentes reales del acceso (AuthProvider, LoginDialog y SessionPanel, en AuthHarness) envían peticiones de
 * verdad a .NET mediante Vite, con cookies del mismo origen. El host es el de la app, con la base de ensayo: cada prueba
 * la deja como recién creada, con la cuenta de ensayo.
 */
test.beforeEach(async () => {
  await resetDotnetDatabase()
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`acceso, error, recarga y cierre con el tema ${colorScheme === 'light' ? 'claro' : 'oscuro'}`, async ({ page, context }) => {
    await page.emulateMedia({ colorScheme })
    const apiRequests: string[] = []
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (path.startsWith('/api/')) apiRequests.push(`${request.method()} ${path}`)
    })
    await page.goto('/')
    await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toHaveCount(0)

    await page.getByRole('button', { name: 'Iniciar sesión' }).click()
    const dialog = page.getByRole('dialog', { name: 'Iniciar sesión' })
    const email = dialog.getByLabel('Correo')
    const password = dialog.getByLabel('Contraseña')
    await expect(email).toBeFocused()
    await expect(password).toHaveAttribute('type', 'password')
    await email.fill(E2E_ACCOUNT.correo)
    await password.fill('contraseña-incorrecta-de-ensayo')
    await dialog.getByRole('button', { name: 'Entrar' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('El correo o la contraseña no son correctos.')
    await expect(password).toBeFocused()
    expect((await context.cookies()).filter((cookie) => cookie.name === 'cc_sesion')).toEqual([])

    await password.fill(E2E_ACCOUNT.contrasena)
    await dialog.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible()
    await expect(page.getByText('Persona de prueba · Mi hogar')).toBeVisible()
    await expect(dialog).toBeHidden()
    await expect(page).toHaveURL(/#resumen$/)
    const cookie = (await context.cookies()).find((entry) => entry.name === 'cc_sesion')
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/api', secure: false })
    expect(cookie?.value).toMatch(/^[a-f0-9]{64}$/)
    expect(cookie!.expires - Date.now() / 1000).toBeGreaterThan(43_190)
    expect(cookie!.expires - Date.now() / 1000).toBeLessThanOrEqual(43_200)

    await page.reload()
    await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toHaveCount(0)
    expect((await context.cookies()).find((entry) => entry.name === 'cc_sesion')?.value).toBe(cookie?.value)

    await page.getByRole('button', { name: 'Cerrar sesión' }).click()
    await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible()
    expect((await context.cookies()).filter((entry) => entry.name === 'cc_sesion')).toEqual([])
    await page.reload()
    await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible()
    expect(apiRequests).toContain('POST /api/auth/login')
    expect(apiRequests).toContain('POST /api/auth/logout')
    expect(apiRequests.filter((request) => !/^\w+ \/api\/auth\/(me|login|logout)$/.test(request))).toEqual([])
  })
}
