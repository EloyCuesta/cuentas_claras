import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from './test.ts'
import { resetDatabase, signIn } from './auth.ts'
import { categories, movement, NOW } from '../shared/testing/factories.ts'
import { serializeBackup } from '../shared/finance/backup.ts'
import type { FinanceData } from '../shared/finance/types.ts'

/** Compras privadas en la app real. Cada caso empieza en una base de ensayo vacía. */
test.beforeEach(async ({ request, page }) => {
  await resetDatabase(request)
  await signIn(page.request)
  await page.clock.setFixedTime(new Date('2026-10-28T12:00:00+01:00'))
})

async function accounts(page: Page): Promise<FinanceData> {
  const response = await page.request.get('/api/data')
  expect(response.ok()).toBe(true)
  return (await response.json()).data
}

async function prepare(page: Page, data: FinanceData) {
  const response = await page.request.put('/api/data', { data })
  expect(response.ok()).toBe(true)
}

test('editar, borrar y restaurar el vínculo, con aviso al volver a una copia anterior', async ({ page }) => {
  const original = movement({ concept: 'Compra del sábado' })
  const before = { categories: categories(), movements: [original], recurring: [] }
  const purchase = { storeName: 'Tienda del barrio', importId: 'lectura', sourceFingerprint: 'ab'.repeat(32),
    detail: { lines: [{ rawName: 'Arroz', quantity: 1, unit: 'kg' as const, alias: 'Arroz largo', content: null,
      unitPriceCents: 5430, amountCents: 5430, discountCents: 0, needsReview: true }], adjustments: [] } }
  await prepare(page, { ...before, movements: [{ ...original, purchase }] })
  await page.goto('/#movimientos')
  await page.getByRole('button', { name: /Ticket de Tienda del barrio/ }).click()
  const edit = page.getByRole('dialog', { name: 'Editar movimiento' })
  await expect(edit.getByRole('radio', { name: 'Ingreso' })).toHaveCount(0)
  await edit.getByLabel('Importe').fill('54,32')
  await edit.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(edit).toBeHidden()
  await page.goto('/#productos')
  await expect(page.getByText('El detalle no coincide con el total pagado.')).toBeVisible()
  await page.goto('/#ajustes')
  const [backup] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar copia (JSON)' }).click(),
  ])
  const saved = JSON.parse(await readFile(await backup.path(), 'utf8'))
  expect(saved.data.movements).toMatchObject([{ purchase, amountCents: 5432 }])
  const input = page.getByTestId('restore-input')
  await input.setInputFiles({
    name: 'anterior.json', mimeType: 'application/json', buffer: Buffer.from(serializeBackup(before, NOW)),
  })
  const restore = page.getByRole('dialog', { name: 'Restaurar copia' })
  await expect(restore).toContainText('La copia no incluye todos los vínculos')
  await restore.getByRole('button', { name: 'Sustituir mis datos' }).click()
  await expect(restore).toBeHidden()
  expect((await accounts(page)).movements).toEqual([original])
  await input.setInputFiles(await backup.path())
  await restore.getByRole('button', { name: 'Sustituir mis datos' }).click()
  await expect(restore).toBeHidden()
  expect((await accounts(page)).movements).toEqual(saved.data.movements)
  await page.goto('/#movimientos')
  await page.getByRole('button', { name: /Ticket de Tienda del barrio/ }).click()
  await edit.getByRole('button', { name: 'Eliminar' }).click()
  await expect(page.getByRole('dialog')).toContainText('se quitará el vínculo')
  await page.getByRole('button', { name: 'Eliminar movimiento' }).click()
  await expect(page.getByText('Movimiento eliminado')).toBeVisible()
  expect((await accounts(page)).movements).toEqual([])
})

const text = 'MERCADONA, S.A.\n28/10/2026 19:24\n1 PAN BARRA   50,00\nTOTAL   50,00'

async function scan(page: Page, receipt: string) {
  await page.getByRole('button', { name: 'Escanear ticket' }).click()
  await page.getByText('O pega el texto del ticket').click()
  await page.getByLabel('Texto del ticket').fill(receipt)
  await page.getByRole('button', { name: 'Leer el texto' }).click()
  await expect(page.getByRole('dialog', { name: 'Confirmar compra' })).toBeVisible()
}

async function confirm(page: Page) {
  const check = page.getByRole('checkbox', { name: /He comprobado/ })
  if (await check.isVisible()) await check.check()
  await page.getByRole('button', { name: 'Confirmar compra' }).click()
}

const food = (budgetCents: number) => categories().map(c => c.id === 'g-alimentacion' ? { ...c, budgetCents } : c)
const outside = 'g-alimentacion-comidas-fuera'

test('ticket de 52,51 € con OCR real, de 300 € quedan 47,49 € sin publicar productos', async ({ page }) => {
  test.setTimeout(90000)
  await prepare(page, { categories: food(30000), recurring: [], movements: [
    movement({ amountCents: 16000 }), movement({ categoryId: outside, amountCents: 4000 }),
    movement({ amountCents: 1000, paidDate: null, dueDate: '2026-10-29', status: 'pendiente' }),
  ] })
  await page.goto('/#compras')
  await page.getByRole('button', { name: 'Escanear ticket' }).click()
  await page.getByTestId('ticket-input').setInputFiles('fixtures/tickets/ticket-lidl-ejemplo.png')
  await page.getByRole('button', { name: 'Leer', exact: true }).click()
  await expect(page.getByLabel('Total pagado')).toHaveValue('52,51', { timeout: 60000 })
  await expect(page.getByLabel('Fecha de pago')).toHaveValue('2026-10-24')
  await expect(page.getByText(/Quedarán 47,49/)).toBeVisible()
  await confirm(page)
  const budget = page.getByRole('region', { name: 'Presupuesto de compras' })
  await expect(budget).toContainText('252,51 € de 300,00 €')
  await expect(budget).toContainText('Quedan 47,49 €')
  await expect(budget).toContainText('10,00 € pendientes')
  const saved = (await accounts(page)).movements
  expect(saved).toHaveLength(4)
  expect(saved.find(m => m.purchase)?.purchase?.detail?.lines.length).toBeGreaterThan(0)
  for (const resource of ['tickets', 'productos']) {
    expect((await (await page.request.get('/api/despensa/' + resource)).json()).data).toEqual([])
  }
})

test('desde Añadir movimiento vincula el gasto manual, conserva 70 € y distingue otra compra igual', async ({ page }) => {
  await prepare(page, { categories: categories(), recurring: [], movements: [
    movement({ id: 'manual', amountCents: 5000, paidDate: '2026-10-28' }), movement({ categoryId: outside, amountCents: 2000 }),
  ] })
  await page.goto('/#resumen')
  await page.getByRole('button', { name: 'Añadir movimiento' }).click()
  await scan(page, text)
  await page.getByLabel(/Ya hay gastos/).selectOption('link-manual')
  await page.getByRole('button', { name: 'Vincular sin sumar' }).click()
  await expect(page.getByRole('region', { name: 'Presupuesto de compras' }).getByText('70,00 €', { exact: true })).toBeVisible()
  await expect(page.getByText(/Ticket vinculado sin sumar/)).toBeVisible()
  const linked = (await accounts(page)).movements
  expect(linked).toHaveLength(2)
  expect(linked.find(m => m.id === 'manual')?.purchase?.detail?.lines[0].quantity).toBe(1)
  await scan(page, text)
  await expect(page.getByText(/Este ticket ya está apuntado/)).toBeVisible()
  await page.getByRole('button', { name: 'Ver compra' }).click()
  await scan(page, text.replace('19:24', '20:00'))
  await page.getByLabel(/Ya hay gastos/).selectOption('new')
  await page.getByLabel('Guardar solo la cabecera').check()
  await confirm(page)
  await expect(page.getByText('120,00 €', { exact: true })).toBeVisible()
  expect((await accounts(page)).movements.filter(m => m.purchase && !m.purchase.detail)).toHaveLength(1)
  await page.getByRole('button', { name: 'Fijar presupuesto' }).click()
  await page.getByLabel(/Presupuesto mensual para/).fill('0')
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(page.getByText(/Te has pasado 120,00/)).toBeVisible()
})

test('sin líneas, categoría renombrada, cancelar, reintentar tras respuesta perdida y ver el mes anterior', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await prepare(page, { categories: food(1000).map(c => c.id === 'g-alimentacion' ? { ...c, name: 'Comer' } : c),
    recurring: [], movements: [] })
  await page.goto('/#compras')
  const header = 'LIDL\n24/09/2026 18:05'
  await scan(page, header)
  await page.keyboard.press('Escape')
  expect((await accounts(page)).movements).toEqual([])
  await scan(page, header)
  await confirm(page)
  await expect(page.getByLabel('Total pagado')).toBeFocused()
  await page.getByLabel('Total pagado').fill('12,50')
  await expect(page.getByText(/Comer en septiembre/)).toBeVisible()
  await page.route('**/api/compras', async route => {
    await route.fetch()
    await route.abort()
  }, { times: 1 })
  await confirm(page)
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible()
  await confirm(page)
  await expect(page.getByText(/Te has pasado 2,50/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Pagado en septiembre de 2026' })).toBeVisible()
  expect((await accounts(page)).movements).toHaveLength(1)
  await page.getByRole('button', { name: 'Mes actual' }).click()
  await expect(page.getByText(/Quedan 10,00/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('sin sesión no hay vista previa ni registro y perderla descarta el borrador', async ({ page, request }) => {
  await page.goto('/#compras')
  await scan(page, text)
  await page.request.post('/api/auth/logout')
  await confirm(page)
  await expect(page.getByRole('heading', { name: 'Despensa', level: 1 })).toBeVisible()
  expect((await page.request.put('/api/compras/x', { data: {} })).status()).toBe(401)
  for (const path of ['/api/compras/leer', '/api/compras']) {
    expect((await page.request.post(path, { data: { texto: text } })).status()).toBe(401)
  }
  expect((await (await request.get('/api/data')).json()).data.movements).toEqual([])
})

test('un total dudoso exige comprobarlo y sin Supermercado se elige la categoría', async ({ page }) => {
  await prepare(page, { categories: categories().filter(c => c.id !== 'g-alimentacion-supermercado'),
    movements: [], recurring: [] })
  await page.goto('/#compras')
  await scan(page, text.replace('PAN BARRA   50,00', 'PAN BARRA   15,00'))
  await expect(page.getByLabel('Categoría', { exact: true })).toHaveValue('')
  await page.getByLabel('Categoría', { exact: true }).selectOption(outside)
  await page.getByRole('button', { name: 'Confirmar compra' }).click()
  await expect(page.getByRole('checkbox', { name: /He comprobado/ })).toBeFocused()
  expect((await accounts(page)).movements).toEqual([])
  await page.getByText(/Revisar detalle del ticket/).waitFor()
  await expect(page.getByText(/PAN BARRA.*15,00/)).toBeVisible()
  await confirm(page)
  await expect(page.getByText(/Compra registrada/)).toBeVisible()
  expect((await accounts(page)).movements).toMatchObject([{ amountCents: 5000, categoryId: outside }])
})

test('Productos compara formatos y conserva filtros y alias privados al revisar', async ({ page }) => {
  const cola = { rawName: 'Coca-Cola Original 1,5 l', alias: null, quantity: 2, content: 1.5,
    unit: 'l' as const, amountCents: 450, discountCents: 0, unitPriceCents: 225, needsReview: false }
  const jan = movement({ id: 'enero', paidDate: '2026-01-03', amountCents: 450,
    purchase: { importId: 'uno', sourceFingerprint: 'ab'.repeat(32), storeName: 'Lidl',
      detail: { lines: [cola], adjustments: [] } } })
  const mar = movement({ id: 'marzo', paidDate: '2026-03-08', amountCents: 340,
    purchase: { importId: 'dos', sourceFingerprint: 'cd'.repeat(32), storeName: 'Barrio',
      detail: { lines: [{ ...cola, rawName: 'Refresco', amountCents: 340, content: 2, quantity: 1, unitPriceCents: 340 }], adjustments: [] } } })
  await prepare(page, { categories: categories(), movements: [jan, mar], recurring: [] })
  await page.goto('/#compras')
  await page.getByRole('link', { name: 'Productos' }).click()
  const history = page.getByRole('region', { name: 'Consulta de tickets' })
  const compare = page.getByRole('region', { name: 'Comparar precios' })
  await expect(compare).toContainText('0 de 1')
  async function alias(value: string) {
    await history.getByRole('article').filter({ hasText: 'Barrio' }).getByText('Editar artículos').click()
    const dialog = page.getByRole('dialog')
    await dialog.locator('summary').first().click()
    await dialog.getByLabel('Alias privado').fill(value)
    await dialog.getByText('Guardar detalle').click()
    await expect(dialog).toBeHidden()
  }
  await alias('Coca-Cola Original')
  await expect(compare).toContainText('1,50 €/l')
  await expect(compare).toContainText('1,70 €/l (+0,20 € +13,3 %)')
  await expect(compare).toContainText('1,10 €')
  await history.getByRole('combobox', { name: 'Producto', exact: true }).selectOption('coca cola original')
  await history.getByLabel('Supermercado').selectOption('barrio')
  await history.getByLabel('Mes de pago').selectOption('03')
  await history.getByLabel('Año de pago').selectOption('2026')
  await page.getByText('Volver a Compras').click()
  await expect(history.getByRole('article')).toHaveCount(1)
  await expect(history).toContainText('Subtotal filtrado · 3,40 €')
  await page.getByRole('link', { name: 'Productos' }).click()
  await alias('Coca-Cola Zero')
  await expect(compare).toContainText('0 de 1')
  expect((await accounts(page)).movements.find(m => m.id === 'marzo')?.amountCents).toBe(340)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('cesta fija anual con descuento por línea, cupón general y cobertura parcial', async ({ page }) => {
  const rice = { rawName: 'Arroz', alias: null, quantity: 2, content: 500, unit: 'g' as const,
    amountCents: 450, discountCents: 50, unitPriceCents: 225, needsReview: false }
  const old = movement({ id: 'antes', paidDate: '2025-01-03', amountCents: 1100, purchase: {
    importId: 'antes', sourceFingerprint: 'aa'.repeat(32), storeName: 'Mercado',
    detail: { lines: [rice, rice, { ...rice, rawName: 'Harina' }],
      adjustments: [{ label: 'Cupón', amountCents: -100, needsReview: false }] } } })
  const current = movement({ id: 'ahora', paidDate: '2026-03-08', amountCents: 500, purchase: {
    importId: 'ahora', sourceFingerprint: 'bb'.repeat(32), storeName: 'Mercado',
    detail: { lines: [{ ...rice, quantity: 1, content: 1000, amountCents: 500, unitPriceCents: 500, discountCents: 0 }], adjustments: [] } } })
  await prepare(page, { categories: categories(), movements: [old, current], recurring: [] })
  await page.goto('/#productos')
  await page.getByRole('combobox', { name: 'Agrupar precios' }).selectOption('4')
  const comparison = page.getByRole('region', { name: 'Comparar precios' })
  await expect(comparison).toContainText('Cesta fija · 1 de 2')
  await expect(comparison).toContainText('8,00 € → 10,00 € (+2,00 € +25 %)')
  await expect(comparison).toContainText('5,00 €/kg (+1,00 € +25 %)')
  await expect(page.getByText(/Ajuste general · Cupón/)).toBeVisible()
})
