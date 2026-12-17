import { expect, test, type Locator, type Page } from './test.ts'
import { lastMailLink, resetDatabase, signIn } from './auth.ts'
import { categories, movement } from '../shared/testing/factories.ts'
import type { FinanceData } from '../shared/finance/types.ts'
import type { Browser, BrowserContext } from '@playwright/test'

/**
 * Los espacios Personal y Hogar en el navegador: el selector «Personal | Hogar» del shell, el campo «Espacio» del
 * formulario de un movimiento, pasar un gasto con ticket de un espacio a otro y los avisos al quitar o salir del hogar.
 * La primera vez se abre el Hogar. A es la cuenta de ensayo; B, una persona invitada a su hogar (como en hogares.spec.ts).
 */

test.beforeEach(async ({ request, page }) => {
  await resetDatabase(request)
  await signIn(page.request)
  await page.clock.setFixedTime(new Date('2026-10-28T12:00:00+01:00'))
})

const PASSWORD = 'contraseña-de-ensayo-b'
const CATEGORY = 'Alimentación › Supermercado'

/** El selector del shell (no el campo del formulario): un radiogroup «Espacio». */
const spaceSwitch = (page: Page): Locator => page.getByRole('radiogroup', { name: 'Espacio' })

/** Cambia de espacio con el selector y espera a que se vuelvan a abrir las cuentas. */
async function openSpace(page: Page, label: 'Personal' | 'Hogar') {
  const radio = spaceSwitch(page).getByRole('radio', { name: label })
  await radio.check()
  // El shell se vuelve a montar con el espacio nuevo: su marca `data-espacio` lo delata.
  await expect(page.locator('.shell')).toHaveAttribute('data-espacio', label === 'Personal' ? 'personal' : 'hogar')
  await expect(radio).toBeChecked()
  await expect(page.getByRole('navigation').first()).toBeVisible()
}

/** Los movimientos de un espacio, leídos de la API como los lee la web (con la cabecera del espacio). */
async function storedIn(page: Page, space: 'personal' | 'hogar'): Promise<FinanceData['movements']> {
  const response = await page.request.get('/api/data', { headers: { 'X-Cuentas-Espacio': space } })
  expect(response.ok()).toBe(true)
  return ((await response.json()) as { data: FinanceData }).data.movements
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

/** A invita a Bea desde Ajustes › Hogar y Bea crea su cuenta en otro navegador: las dos en el mismo hogar. */
async function inviteBea(page: Page, browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  await page.goto('/#ajustes')
  const household = page.getByRole('region', { name: 'Hogar' })
  await household.getByLabel('Correo de la persona').fill('bea@ejemplo.es')
  await household.getByRole('button', { name: 'Invitar' }).click()
  await expect(household.getByText('Invitación enviada a bea@ejemplo.es')).toBeVisible()
  const { token } = await lastMailLink('bea@ejemplo.es', 'invitacion')
  const b = await otherBrowser(browser)
  await b.page.goto(`/#invitacion/${token}`)
  await expect(b.page.getByRole('heading', { name: 'Crear tu cuenta', level: 1 })).toBeVisible()
  await b.page.getByLabel('Nombre', { exact: true }).fill('Bea')
  await b.page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD)
  await b.page.getByRole('button', { name: 'Crear cuenta' }).click()
  await expect(b.page.getByRole('navigation').first()).toBeVisible()
  return b
}

/** Un gasto nuevo desde «Añadir movimiento»; con `space`, eligiendo ese espacio en el formulario. */
async function addExpense(page: Page, concept: string, space?: 'Personal' | 'Hogar') {
  await page.getByRole('button', { name: 'Añadir movimiento' }).click()
  const dialog = page.getByRole('dialog', { name: 'Nuevo movimiento' })
  await dialog.getByLabel('Importe').fill('12,34')
  await dialog.getByLabel('Concepto').fill(concept)
  if (space) await dialog.getByRole('group', { name: 'Espacio' }).getByRole('radio', { name: space }).check()
  // Al cambiar de espacio se cargan sus categorías.
  await expect(dialog.getByLabel('Categoría').locator('option', { hasText: CATEGORY })).toHaveCount(1)
  await dialog.getByLabel('Categoría').selectOption({ label: CATEGORY })
  await dialog.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(dialog).toBeHidden()
}

test('apuntar en personal no aparece en el hogar ni para otra persona', async ({ page, browser }) => {
  const b = await inviteBea(page, browser)

  await page.goto('/#movimientos')
  await openSpace(page, 'Personal')
  await addExpense(page, 'Regalo personal de A')
  await expect(page.getByRole('main').getByText('Regalo personal de A').first()).toBeVisible()

  // En el Hogar de A no está.
  await openSpace(page, 'Hogar')
  await expect(page.getByRole('heading', { name: 'Movimientos', level: 1 })).toBeVisible()
  await expect(page.getByRole('main').getByText('Regalo personal de A')).toHaveCount(0)

  // Bea no lo ve ni en el Hogar ni en su Personal, ni por la API.
  await b.page.goto('/#movimientos')
  await expect(b.page.getByRole('heading', { name: 'Movimientos', level: 1 })).toBeVisible()
  await expect(b.page.getByRole('main').getByText('Regalo personal de A')).toHaveCount(0)
  await openSpace(b.page, 'Personal')
  await expect(b.page.getByRole('heading', { name: 'Movimientos', level: 1 })).toBeVisible()
  await expect(b.page.getByRole('main').getByText('Regalo personal de A')).toHaveCount(0)
  for (const space of ['hogar', 'personal'] as const) {
    expect((await storedIn(b.page, space)).map((m) => m.concept)).not.toContain('Regalo personal de A')
  }
  expect((await storedIn(page, 'personal')).map((m) => m.concept)).toContain('Regalo personal de A')
  await b.context.close()
})

test('el selector se recuerda al recargar', async ({ page }) => {
  await page.goto('/#ajustes')
  await expect(spaceSwitch(page).getByRole('radio', { name: 'Hogar' })).toBeChecked()
  await expect(page.getByText('Las copias y las categorías de esta página son del espacio Hogar.')).toBeVisible()

  await openSpace(page, 'Personal')
  await page.reload()
  await expect(spaceSwitch(page).getByRole('radio', { name: 'Personal' })).toBeChecked()
  await expect(page.getByText('Las copias y las categorías de esta página son de tu espacio Personal.')).toBeVisible()
})

test('añadir desde hogar con el campo en personal lo guarda en personal', async ({ page }) => {
  await page.goto('/#movimientos')
  await expect(spaceSwitch(page).getByRole('radio', { name: 'Hogar' })).toBeChecked()

  // El campo empieza en el espacio abierto.
  await page.getByRole('button', { name: 'Añadir movimiento' }).click()
  const dialog = page.getByRole('dialog', { name: 'Nuevo movimiento' })
  await expect(dialog.getByRole('group', { name: 'Espacio' }).getByRole('radio', { name: 'Hogar' })).toBeChecked()
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(dialog).toBeHidden()

  await addExpense(page, 'Libro para mí', 'Personal')
  await expect(page.getByText('Guardado en Personal.')).toBeVisible()
  // No entra en la pantalla del Hogar, ni en el servidor del Hogar.
  await expect(page.getByRole('main').getByText('Libro para mí')).toHaveCount(0)
  expect((await storedIn(page, 'hogar')).map((m) => m.concept)).not.toContain('Libro para mí')

  await openSpace(page, 'Personal')
  await expect(page.getByRole('main').getByText('Libro para mí').first()).toBeVisible()
})

test('pasar un gasto con ticket de hogar a personal', async ({ page }) => {
  const purchase = {
    storeName: 'Tienda del Hogar', importId: 'lectura-hogar', sourceFingerprint: 'ef'.repeat(32), revision: 0,
    detail: { adjustments: [], lines: [{
      rawName: 'LECHE', alias: 'Leche', quantity: 1, unit: 'ud' as const, content: null, unitPriceCents: 120, amountCents: 120,
      discountCents: 0, needsReview: false,
    }] },
  }
  const data = { categories: categories(), recurring: [], movements: [
    movement({ concept: 'Compra con ticket', amountCents: 120, paidDate: '2026-10-21', categoryId: 'g-alimentacion-supermercado', purchase }),
  ] }
  expect((await page.request.put('/api/data', { data, headers: { 'X-Cuentas-Espacio': 'hogar' } })).ok()).toBe(true)

  await page.goto('/#movimientos')
  await page.getByRole('button', { name: /Compra con ticket/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Editar movimiento' })
  await dialog.getByRole('group', { name: 'Espacio' }).getByRole('radio', { name: 'Personal' }).check()
  // Las categorías son las de Personal, y la elegida se vacía.
  await expect(dialog.getByLabel('Categoría')).toHaveValue('')
  await expect(dialog.getByLabel('Categoría').locator('option', { hasText: CATEGORY })).toHaveCount(1)
  await dialog.getByLabel('Categoría').selectOption({ label: CATEGORY })
  await dialog.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Guardado en Personal.')).toBeVisible()
  await expect(page.getByRole('button', { name: /Compra con ticket/ })).toHaveCount(0)

  expect(await storedIn(page, 'hogar')).toEqual([])
  const personal = await storedIn(page, 'personal')
  expect(personal).toHaveLength(1)
  expect(personal[0]).toMatchObject({ concept: 'Compra con ticket', purchase: { storeName: 'Tienda del Hogar' } })
  expect(personal[0]!.purchase!.detail!.lines).toHaveLength(1)

  // En Personal, Compras la enseña con su ticket.
  await openSpace(page, 'Personal')
  await page.goto('/#compras')
  await expect(page.getByRole('heading', { name: 'Compras', level: 1 })).toBeVisible()
  await expect(page.getByRole('main').getByText('Tienda del Hogar').first()).toBeVisible()
})

test('editar el importe y el espacio a la vez guarda los dos cambios', async ({ page }) => {
  const purchase = { storeName: 'Tienda editada', importId: 'lectura-editada', sourceFingerprint: 'ab'.repeat(32), revision: 0 }
  const data = { categories: categories(), recurring: [], movements: [
    movement({ concept: 'Ticket a corregir', amountCents: 500, paidDate: '2026-10-21', purchase }),
    movement({ concept: 'Gasto suelto', amountCents: 700, paidDate: '2026-10-22' }),
  ] }
  expect((await page.request.put('/api/data', { data, headers: { 'X-Cuentas-Espacio': 'hogar' } })).ok()).toBe(true)

  await page.goto('/#movimientos')
  await page.getByRole('button', { name: /Ticket a corregir/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Editar movimiento' })
  await dialog.getByLabel('Importe').fill('6,50')
  await dialog.getByRole('group', { name: 'Espacio' }).getByRole('radio', { name: 'Personal' }).check()
  await expect(dialog.getByLabel('Categoría').locator('option', { hasText: CATEGORY })).toHaveCount(1)
  await dialog.getByLabel('Categoría').selectOption({ label: CATEGORY })
  await dialog.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Guardado en Personal.')).toBeVisible()

  expect((await storedIn(page, 'hogar')).map((m) => m.concept)).toEqual(['Gasto suelto'])
  const personal = await storedIn(page, 'personal')
  expect(personal).toHaveLength(1)
  expect(personal[0]).toMatchObject({ concept: 'Ticket a corregir', amountCents: 650, purchase: { storeName: 'Tienda editada' } })

  // Cambiar el tipo de uno guardado quita el campo «Espacio» (se pasa de espacio sin cambiar el tipo).
  await page.getByRole('button', { name: /Gasto suelto/ }).click()
  const other = page.getByRole('dialog', { name: 'Editar movimiento' })
  await expect(other.getByRole('group', { name: 'Espacio' })).toBeVisible()
  await other.getByRole('radio', { name: 'Ingreso' }).check()
  await expect(other.getByRole('group', { name: 'Espacio' })).toHaveCount(0)
  await other.getByRole('button', { name: 'Cancelar' }).click()
  await expect(other).toBeHidden()
})

test('los avisos de quitar y salir hablan de las cuentas personales', async ({ page, browser }) => {
  const b = await inviteBea(page, browser)

  await page.reload()
  await page.getByRole('region', { name: 'Hogar' }).getByRole('button', { name: 'Quitar: Bea' }).click()
  const remove = page.getByRole('dialog', { name: 'Quitar a Bea' })
  await expect(remove.getByText('Se borrará su cuenta y sus cuentas personales. Lo del hogar se queda.')).toBeVisible()
  await remove.getByRole('button', { name: 'Cancelar' }).click()
  await expect(remove).toBeHidden()

  await b.page.goto('/#ajustes')
  await b.page.getByRole('region', { name: 'Hogar' }).getByRole('button', { name: 'Salir del hogar' }).click()
  const leave = b.page.getByRole('dialog', { name: 'Salir del hogar' })
  await expect(leave.getByText('Se borrará tu cuenta y tus cuentas personales. Lo del hogar se queda.')).toBeVisible()
  await leave.getByRole('button', { name: 'Cancelar' }).click()
  await expect(leave).toBeHidden()
  await b.context.close()
})

test('el escáner solo sale con el espacio abierto y la copia lleva el espacio en el nombre', async ({ page }) => {
  await page.goto('/#movimientos')
  await page.getByRole('button', { name: 'Añadir movimiento' }).click()
  const dialog = page.getByRole('dialog', { name: 'Nuevo movimiento' })
  const scan = dialog.getByRole('button', { name: 'Escanear ticket' })
  await expect(scan).toBeVisible()
  await dialog.getByRole('group', { name: 'Espacio' }).getByRole('radio', { name: 'Personal' }).check()
  await expect(scan).toHaveCount(0)
  await dialog.getByRole('group', { name: 'Espacio' }).getByRole('radio', { name: 'Hogar' }).check()
  await expect(scan).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancelar' }).click()

  await openSpace(page, 'Personal')
  await page.goto('/#ajustes')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Descargar copia (JSON)' }).click()
  expect((await download).suggestedFilename()).toBe('cuentas-claras-personal-copia-2026-10-28.json')
})
