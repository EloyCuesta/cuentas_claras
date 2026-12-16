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
  const purchase = { storeName: 'Tienda del barrio', importId: 'lectura', sourceFingerprint: 'ab'.repeat(32) }
  await prepare(page, { ...before, movements: [{ ...original, purchase }] })
  await page.goto('/#movimientos')
  await page.getByRole('button', { name: /Ticket de Tienda del barrio/ }).click()
  const edit = page.getByRole('dialog', { name: 'Editar movimiento' })
  await expect(edit.getByRole('radio', { name: 'Ingreso' })).toHaveCount(0)
  await edit.getByLabel('Importe').fill('54,32')
  await edit.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(edit).toBeHidden()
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
  expect((await accounts(page)).movements).toHaveLength(4)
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
  await expect(page.getByText('70,00 €', { exact: true })).toBeVisible()
  await expect(page.getByText(/Ticket vinculado sin sumar/)).toBeVisible()
  expect((await accounts(page)).movements).toHaveLength(2)
  await scan(page, text)
  await expect(page.getByText(/Este ticket ya está apuntado/)).toBeVisible()
  await page.getByRole('button', { name: 'Ver compra' }).click()
  await scan(page, text.replace('19:24', '20:00'))
  await page.getByLabel(/Ya hay gastos/).selectOption('new')
  await confirm(page)
  await expect(page.getByText('120,00 €', { exact: true })).toBeVisible()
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
  await expect(page.getByText('Revisar detalle del ticket (1)')).toBeVisible()
  await expect(page.getByText(/PAN BARRA.*15,00/)).toBeVisible()
  await expect(page.getByText('Las imágenes no se guardan.')).toBeVisible()
  await confirm(page)
  await expect(page.getByText(/Compra registrada/)).toBeVisible()
  expect((await accounts(page)).movements).toMatchObject([{ amountCents: 5000, categoryId: outside }])
})

test('guarda los artículos con la compra y los revisa después sin tocar el gasto, también tras otro dispositivo', async ({ page }) => {
  await prepare(page, { categories: categories(), movements: [], recurring: [] })
  await page.goto('/#compras')
  await scan(page, text)
  const buy = page.getByRole('dialog', { name: 'Confirmar compra' })
  await expect(buy.getByRole('checkbox', { name: 'Guardar los artículos' })).toBeChecked()
  await buy.getByRole('button', { name: /PAN BARRA/ }).click()
  await buy.getByLabel('Producto').fill('Pan de barra')
  await confirm(page)
  await expect(page.getByText(/Compra registrada/)).toBeVisible()
  const [saved] = (await accounts(page)).movements
  expect(saved.purchase).toMatchObject({ revision: 0, detail: { adjustments: [],
    lines: [{ rawName: 'PAN BARRA', alias: 'Pan de barra', quantity: 1, unit: 'ud', amountCents: 5000 }] } })

  await page.getByRole('button', { name: /Ver artículos/ }).click()
  const detail = page.getByRole('dialog', { name: 'Detalle de la compra' })
  await detail.getByRole('button', { name: /Pan de barra/ }).click()
  await detail.getByLabel('Cantidad').fill('2')
  const other = await page.request.post('/api/compras/alias',
    { data: { alias: 'Barra del otro móvil', lines: [{ movementId: saved.id, revision: 0, position: 0 }] } })
  expect(other.ok()).toBe(true)
  const save = detail.getByRole('button', { name: 'Guardar artículos' })
  await save.click()
  await expect(detail.getByText('Esta compra ha cambiado en otro dispositivo. Vuelve a abrirla.')).toBeVisible()
  await expect(detail.getByLabel('Cantidad')).toHaveValue('2')
  await expect(save).toBeDisabled()
  await detail.getByRole('button', { name: 'Volver a abrir' }).click()
  await detail.getByRole('button', { name: /Barra del otro móvil/ }).click()
  await expect(detail.getByLabel('Cantidad')).toHaveValue('1')
  await detail.getByLabel('Cantidad').fill('2')
  await save.click()
  await expect(page.getByText('Artículos guardados')).toBeVisible()
  await expect(detail).toBeHidden()
  expect((await accounts(page)).movements).toMatchObject([{ id: saved.id, amountCents: 5000, paidDate: saved.paidDate,
    categoryId: saved.categoryId, purchase: { revision: 2, detail: { lines: [{ alias: 'Barra del otro móvil', quantity: 2 }] } } }])
})

test('sin «Guardar los artículos» solo se guarda la cabecera', async ({ page }) => {
  await prepare(page, { categories: categories(), movements: [], recurring: [] })
  await page.goto('/#compras')
  await scan(page, text)
  await page.getByRole('checkbox', { name: 'Guardar los artículos' }).uncheck()
  await confirm(page)
  await expect(page.getByText(/Compra registrada/)).toBeVisible()
  const [saved] = (await accounts(page)).movements
  expect(saved.purchase?.detail).toBeUndefined()
  await expect(page.getByRole('button', { name: /Ver artículos/ })).toHaveCount(0)
})
