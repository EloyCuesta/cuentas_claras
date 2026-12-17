import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from './test.ts'
import { E2E_ACCOUNT, invite, lastMailLink, resetDatabase, signIn } from './auth.ts'
import { categories, movement } from '../shared/testing/factories.ts'
import type { Browser, BrowserContext } from '@playwright/test'

/**
 * Hogares en navegadores reales: cada contexto es otra persona. A es la cuenta de ensayo, titular del hogar inicial. Las
 * invitaciones se leen del buzón del host; la de un hogar nuevo se crea con la orden `invitar` contra la base de ensayo.
 */

test.beforeEach(async ({ request, page }) => {
  await resetDatabase(request)
  await signIn(page.request)
  await page.clock.setFixedTime(new Date('2026-10-28T12:00:00+01:00'))
})

const PASSWORD = 'contraseña-de-ensayo-b'
const FOOD = 'Pan de A'
/** El nombre de la cuenta de ensayo, el que le pone resetDatabase. */
const TITULAR = 'Persona de prueba'

/** Los datos de A: un gasto suelto y una compra con su artículo, para Movimientos, Compras y Productos. */
async function prepareA(page: Page) {
  const purchase = {
    storeName: 'Tienda de A', importId: 'lectura-a', sourceFingerprint: 'cd'.repeat(32), revision: 0,
    detail: { adjustments: [], lines: [{
      rawName: 'PAN A', alias: FOOD, quantity: 1, unit: 'ud' as const, content: null, unitPriceCents: 250, amountCents: 250,
      discountCents: 0, needsReview: false,
    }] },
  }
  const data = { categories: categories(), recurring: [], movements: [
    movement({ concept: 'Gasto de A', amountCents: 1234, paidDate: '2026-10-20' }),
    movement({ concept: 'Compra de A', amountCents: 250, paidDate: '2026-10-21', purchase }),
  ] }
  expect((await page.request.put('/api/data', { data })).ok()).toBe(true)
}

/** Otro navegador (otra persona) con el mismo dispositivo y la misma hora que el de la prueba. */
async function otherBrowser(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL } = test.info().project.use
  const context = await browser.newContext({
    viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL, locale: 'es-ES', timezoneId: 'Europe/Madrid',
  })
  const page = await context.newPage()
  await page.clock.setFixedTime(new Date('2026-10-28T12:00:00+01:00'))
  return { context, page }
}

/**
 * Abre el enlace del correo y crea la cuenta, como la persona invitada. Se abre en la web de la prueba: la orden
 * `invitar` escribe el enlace con la URL pública de su entorno.
 */
async function createAccount(page: Page, token: string, name: string) {
  await page.goto(`/#invitacion/${token}`)
  await expect(page.getByRole('heading', { name: 'Crear tu cuenta', level: 1 })).toBeVisible()
  await page.getByLabel('Nombre', { exact: true }).fill(name)
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Crear cuenta' }).click()
  await expect(page.getByRole('navigation').first()).toBeVisible()
}

/** El titular invita desde Ajustes › Hogar. */
async function inviteFromApp(page: Page, email: string) {
  const household = page.getByRole('region', { name: 'Hogar' })
  await household.getByLabel('Correo de la persona').fill(email)
  await household.getByRole('button', { name: 'Invitar' }).click()
  await expect(household.getByText(`Invitación enviada a ${email}`)).toBeVisible()
}

async function expectEntryScreen(page: Page) {
  await expect(page.getByRole('heading', { name: 'Cuentas claras', level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible()
  await expect(page.getByRole('navigation')).toHaveCount(0)
}

test('dos hogares en dos navegadores no ven lo del otro', async ({ page, browser }) => {
  await prepareA(page)
  await invite('otro@ejemplo.es')
  const { token } = await lastMailLink('otro@ejemplo.es', 'invitacion')
  const b = await otherBrowser(browser)
  await createAccount(b.page, token, 'Otra persona')

  // A ve lo suyo: la prueba de que lo que B no ve existe.
  await page.goto('/#movimientos')
  await expect(page.getByText('Gasto de A')).toBeVisible()

  await b.page.goto('/#movimientos')
  await expect(b.page.getByRole('heading', { name: 'Movimientos', level: 1 })).toBeVisible()
  await expect(b.page.getByText('Gasto de A')).toHaveCount(0)
  await expect(b.page.getByText('Compra de A')).toHaveCount(0)
  await b.page.goto('/#compras')
  await expect(b.page.getByRole('heading', { name: 'Compras', level: 1 })).toBeVisible()
  await expect(b.page.getByText('Tienda de A')).toHaveCount(0)
  await b.page.goto('/#productos')
  await expect(b.page.getByRole('heading', { name: 'Productos', level: 1 })).toBeVisible()
  await expect(b.page.getByText(FOOD)).toHaveCount(0)

  await b.page.goto('/#ajustes')
  const [download] = await Promise.all([
    b.page.waitForEvent('download'), b.page.getByRole('button', { name: 'Descargar copia (JSON)' }).click(),
  ])
  const copy = await readFile(await download.path(), 'utf8')
  expect(JSON.parse(copy).data.movements).toEqual([])
  expect(copy).not.toContain('de A')
  await b.context.close()
})

test('el titular invita y la persona invitada ve los mismos datos', async ({ page, browser }) => {
  await prepareA(page)
  await page.goto('/#ajustes')
  const household = page.getByRole('region', { name: 'Hogar' })
  const members = household.getByRole('list', { name: 'Miembros' }).getByRole('listitem')
  await expect(members).toHaveCount(1)
  await expect(members).toContainText(`${TITULAR} (titular)`)
  await expect(members).toContainText(E2E_ACCOUNT.correo)

  // Una invitación que se anula y otra que se usa.
  await inviteFromApp(page, 'nadie@ejemplo.es')
  await inviteFromApp(page, 'bea@ejemplo.es')
  const pending = household.getByRole('list', { name: 'Invitaciones pendientes' })
  await expect(pending.getByRole('listitem')).toHaveCount(2)
  await pending.getByRole('button', { name: 'Anular invitación: nadie@ejemplo.es' }).click()
  await expect(pending.getByRole('listitem')).toHaveCount(1)
  await expect(pending).toContainText('bea@ejemplo.es')

  const { token } = await lastMailLink('bea@ejemplo.es', 'invitacion')
  const b = await otherBrowser(browser)
  await b.page.goto(`/#invitacion/${token}`)
  await expect(b.page.getByText('al hogar «Mi hogar»')).toBeVisible()
  await createAccount(b.page, token, 'Bea')
  await b.page.goto('/#movimientos')
  await expect(b.page.getByText('Gasto de A')).toBeVisible()
  await b.page.goto('/#productos')
  await expect(b.page.getByText(FOOD).first()).toBeVisible()

  // Un miembro ve el hogar, pero no invita ni quita a nadie.
  await b.page.goto('/#ajustes')
  const seenByB = b.page.getByRole('region', { name: 'Hogar' })
  await expect(seenByB.getByRole('list', { name: 'Miembros' })).toContainText(`${TITULAR} (titular)`)
  await expect(seenByB.getByRole('list', { name: 'Miembros' })).toContainText('Bea')
  await expect(seenByB.getByLabel('Correo de la persona')).toHaveCount(0)
  await expect(seenByB.getByRole('button', { name: /^Quitar:/ })).toHaveCount(0)
  await expect(seenByB.getByRole('button', { name: 'Salir del hogar' })).toBeVisible()

  await page.reload()
  await expect(household.getByRole('list', { name: 'Miembros' }).getByRole('listitem')).toHaveCount(2)
  await expect(household.getByRole('list', { name: 'Invitaciones pendientes' })).toHaveCount(0)
  await expect(household.getByRole('button', { name: 'Salir del hogar' })).toHaveCount(0)
  await b.context.close()
})

test('al quitar a un miembro, su pestaña abierta vuelve a la entrada en la siguiente acción', async ({ page, browser }) => {
  await page.goto('/#ajustes')
  await inviteFromApp(page, 'bea@ejemplo.es')
  const { token } = await lastMailLink('bea@ejemplo.es', 'invitacion')
  const b = await otherBrowser(browser)
  await createAccount(b.page, token, 'Bea')
  await b.page.goto('/#movimientos')
  await expect(b.page.getByRole('heading', { name: 'Movimientos', level: 1 })).toBeVisible()

  await page.reload()
  const household = page.getByRole('region', { name: 'Hogar' })
  await household.getByRole('button', { name: 'Quitar: Bea' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Sí, quitar' }).click()
  await expect(household.getByRole('list', { name: 'Miembros' }).getByRole('listitem')).toHaveCount(1)

  // La pestaña de Bea sigue abierta; al guardar un gasto, el servidor dice 401 y vuelve a la entrada con el aviso.
  await b.page.getByRole('button', { name: 'Añadir movimiento' }).click()
  const dialog = b.page.getByRole('dialog', { name: 'Nuevo movimiento' })
  await dialog.getByLabel('Importe').fill('3,00')
  await dialog.getByLabel('Concepto').fill('Gasto de Bea')
  await dialog.getByLabel('Categoría').selectOption({ label: 'Alimentación › Supermercado' })
  await dialog.getByRole('button', { name: 'Guardar gasto' }).click()
  await expectEntryScreen(b.page)
  await expect(b.page.getByText('La sesión ha terminado. Vuelve a iniciar sesión para ver tus cuentas.')).toBeVisible()
  expect((await b.page.request.get('/api/data')).status()).toBe(401)
  expect((await page.request.get('/api/data')).ok()).toBe(true)
  await b.context.close()
})

test('un miembro sale del hogar y ya no entra a sus datos', async ({ page, browser }) => {
  await prepareA(page)
  await page.goto('/#ajustes')
  await inviteFromApp(page, 'bea@ejemplo.es')
  const { token } = await lastMailLink('bea@ejemplo.es', 'invitacion')
  const b = await otherBrowser(browser)
  await createAccount(b.page, token, 'Bea')

  await b.page.goto('/#ajustes')
  await b.page.getByRole('region', { name: 'Hogar' }).getByRole('button', { name: 'Salir del hogar' }).click()
  await b.page.getByRole('dialog').getByRole('button', { name: 'Sí, salir' }).click()
  await expectEntryScreen(b.page)
  expect((await b.page.request.get('/api/data')).status()).toBe(401)

  // Su cuenta ya no existe: el correo y la contraseña de antes no entran.
  await b.page.getByRole('button', { name: 'Iniciar sesión' }).click()
  const login = b.page.getByRole('dialog', { name: 'Iniciar sesión' })
  await login.getByLabel('Correo').fill('bea@ejemplo.es')
  await login.getByLabel('Contraseña').fill(PASSWORD)
  await login.getByRole('button', { name: 'Entrar' }).click()
  await expect(login.getByRole('alert')).toHaveText('El correo o la contraseña no son correctos.')

  // El hogar sigue con sus datos y sin Bea.
  await page.reload()
  const household = page.getByRole('region', { name: 'Hogar' })
  await expect(household.getByRole('list', { name: 'Miembros' }).getByRole('listitem')).toHaveCount(1)
  await page.goto('/#movimientos')
  await expect(page.getByText('Gasto de A')).toBeVisible()
  await b.context.close()
})
