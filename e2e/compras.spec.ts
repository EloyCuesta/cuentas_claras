import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from './test.ts'
import { invite, lastMailLink, resetDatabase, signIn } from './auth.ts'
import { categories, movement, NOW } from '../shared/testing/factories.ts'
import { serializeBackup } from '../shared/finance/backup.ts'
import type { FinanceData, PurchaseLine } from '../shared/finance/types.ts'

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

test('ticket de 52,51 € con OCR real, de 300 € quedan 47,49 €', async ({ page }) => {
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
  // El Resumen también enseña 70,00 € hasta que se abre Compras: se busca en su presupuesto.
  const budget = page.getByRole('region', { name: 'Presupuesto de compras' })
  await expect(budget.getByText('70,00 €', { exact: true })).toBeVisible()
  await expect(page.getByText(/Ticket vinculado sin sumar/)).toBeVisible()
  expect((await accounts(page)).movements).toHaveLength(2)
  await scan(page, text)
  await expect(page.getByText(/Este ticket ya está apuntado/)).toBeVisible()
  await page.getByRole('button', { name: 'Ver compra' }).click()
  await scan(page, text.replace('19:24', '20:00'))
  await page.getByLabel(/Ya hay gastos/).selectOption('new')
  await confirm(page)
  await expect(budget.getByText('120,00 €', { exact: true })).toBeVisible()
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
  await expect(page.getByRole('heading', { name: 'Cuentas claras', level: 1 })).toBeVisible()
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
  await expect(page.getByText(/Gasto guardado/)).toBeVisible()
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
  await expect(page.getByText(/Gasto guardado/)).toBeVisible()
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
  // El otro móvil también corrige el total: tras «Volver a abrir», la cabecera y el aviso usan el gasto de ahora.
  const [changed] = (await accounts(page)).movements
  expect((await page.request.put('/api/movements/' + saved.id, { data: { ...changed, amountCents: 6000 } })).ok()).toBe(true)
  const save = detail.getByRole('button', { name: 'Guardar artículos' })
  await save.click()
  await expect(detail.getByText('Esta compra ha cambiado en otro dispositivo. Vuelve a abrirla.')).toBeVisible()
  await expect(detail.getByLabel('Cantidad')).toHaveValue('2')
  await expect(save).toBeDisabled()
  await detail.getByRole('button', { name: 'Volver a abrir' }).click()
  await expect(detail).toContainText('Gasto de 60,00 €')
  const mismatch = detail.getByText('Los artículos suman 50,00 €; el gasto es 60,00 €.')
  await expect(mismatch).toBeVisible()
  await expect(mismatch).not.toHaveAttribute('role', 'status')
  await detail.getByRole('button', { name: /Barra del otro móvil/ }).click()
  await expect(detail.getByLabel('Cantidad')).toHaveValue('1')
  await detail.getByLabel('Cantidad').fill('2')
  await save.click()
  await expect(page.getByText('Artículos guardados')).toBeVisible()
  await expect(detail).toBeHidden()
  expect((await accounts(page)).movements).toMatchObject([{ id: saved.id, amountCents: 6000, paidDate: saved.paidDate,
    categoryId: saved.categoryId, purchase: { revision: 2, detail: { lines: [{ alias: 'Barra del otro móvil', quantity: 2 }] } } }])
})

test('sin «Guardar los artículos» solo se guarda la cabecera', async ({ page }) => {
  await prepare(page, { categories: categories(), movements: [], recurring: [] })
  await page.goto('/#compras')
  await scan(page, text)
  await page.getByRole('checkbox', { name: 'Guardar los artículos' }).uncheck()
  await confirm(page)
  await expect(page.getByText(/Gasto guardado/)).toBeVisible()
  const [saved] = (await accounts(page)).movements
  expect(saved.purchase?.detail).toBeUndefined()
  await expect(page.getByRole('button', { name: /Ver artículos/ })).toHaveCount(0)
})

/** Un artículo sintético de una compra guardada, como lo devuelve GET /api/data. */
const article = (rawName: string, quantity: number, amountCents: number | null, extra: Partial<PurchaseLine> = {}): PurchaseLine => ({
  rawName, alias: null, quantity, unit: 'ud', content: null, unitPriceCents: null, amountCents, discountCents: 0,
  needsReview: false, ...extra,
})

/** El segundo ticket, de otra tienda y del mes anterior, escrito a mano: leche más barata y el arroz con su formato. */
const mercadona = movement({
  id: 'mercadona', concept: 'Compra en Mercadona', amountCents: 599, paidDate: '2026-09-15',
  purchase: {
    storeName: 'Mercadona', importId: 'mercadona-septiembre', sourceFingerprint: 'cd'.repeat(32), revision: 0,
    detail: {
      lines: [article('LECHE SEMIDESNATADA', 6, 540), article('ARROZ REDONDO 1KG', 1, 109),
        article('MANZANA GOLDEN', 1, null, { needsReview: true })],
      adjustments: [{ label: 'CUPÓN DESCUENTO', amountCents: -50, needsReview: true }],
    },
  },
})

test('Productos: artículos del OCR real, detalle corregido, filtros, precios, cesta fija, agrupar y separar', async ({ page }) => {
  test.setTimeout(120000)
  await prepare(page, { categories: categories(), movements: [], recurring: [] })
  await page.goto('/#compras')
  await page.getByRole('button', { name: 'Escanear ticket' }).click()
  await page.getByTestId('ticket-input').setInputFiles('fixtures/tickets/ticket-lidl-ejemplo.png')
  await page.getByRole('button', { name: 'Leer', exact: true }).click()
  await expect(page.getByLabel('Total pagado')).toHaveValue('52,51', { timeout: 60000 })
  await expect(page.getByRole('checkbox', { name: 'Guardar los artículos' })).toBeChecked()
  await confirm(page)
  await expect(page.getByText(/Gasto guardado/)).toBeVisible()
  const [ticket] = (await accounts(page)).movements
  const lines = ticket.purchase!.detail!.lines
  expect(lines).toEqual(expect.arrayContaining([
    expect.objectContaining({ rawName: 'LECHE SEMIDESNATADA', alias: null, quantity: 6, unit: 'ud', amountCents: 570, discountCents: 0, needsReview: false }),
    expect.objectContaining({ rawName: 'ARROZ REDONDO', alias: null, quantity: 1, unit: 'ud', amountCents: 115, discountCents: 0, needsReview: true }),
    expect.objectContaining({ rawName: 'HUEVOS CAMPEROS L', alias: null }),
  ]))
  await expect(page.getByText(`${lines.length} artículos`, { exact: true })).toBeVisible()

  // «Ver artículos» corrige las líneas sin tocar el gasto: el arroz ya está revisado y los huevos tienen nombre propio.
  await page.getByRole('button', { name: /Ver artículos/ }).click()
  const detail = page.getByRole('dialog', { name: 'Detalle de la compra' })
  await detail.getByRole('button', { name: /^ARROZ REDONDO/ }).click()
  await detail.getByRole('checkbox', { name: 'Revisar más tarde' }).uncheck()
  await detail.getByRole('button', { name: /HUEVOS CAMPEROS L/ }).click()
  await detail.getByLabel('Producto').fill('Huevos camperos')
  await detail.getByRole('button', { name: 'Guardar artículos' }).click()
  await expect(page.getByText('Artículos guardados')).toBeVisible()
  await expect(detail).toBeHidden()
  const [revised] = (await accounts(page)).movements
  expect(revised).toMatchObject({ id: ticket.id, amountCents: 5251, paidDate: ticket.paidDate, purchase: { revision: 1 } })
  expect(revised.purchase!.detail!.lines.find(l => l.rawName === 'HUEVOS CAMPEROS L')).toMatchObject({ alias: 'Huevos camperos' })
  expect(revised.purchase!.detail!.lines.find(l => l.rawName === 'ARROZ REDONDO')).toMatchObject({ alias: null, needsReview: false })

  // El segundo ticket, comparable, llega por PUT /api/data con datos de ensayo.
  await prepare(page, { categories: categories(), recurring: [], movements: [revised, mercadona] })
  await page.reload()
  // Hay dos enlaces «Compras» (menú y selector): se usa el del selector.
  await page.getByRole('navigation', { name: 'Compras o productos' }).getByRole('link', { name: 'Productos' }).click()
  await expect(page.getByRole('heading', { name: 'Productos', level: 1 })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Huevos camperos', exact: true })).toBeVisible()

  // Tienda y mes: el subtotal suma lo filtrado con importe y el total, lo pagado en esos tickets.
  await page.getByLabel('Supermercado', { exact: true }).selectOption('Mercadona')
  await page.getByLabel('Mes', { exact: true }).selectOption({ label: 'Septiembre' })
  const totals = page.getByRole('region', { name: 'Totales de lo filtrado' })
  await expect(totals).toContainText(/Subtotal de lo filtrado\s*6,49\s€/)
  await expect(totals).toContainText(/Total de los tickets\s*5,99\s€/)
  await expect(page.getByRole('region', { name: 'Huevos camperos', exact: true })).toHaveCount(0)
  // «Por revisar» sale también en los ajustes del ticket: se busca dentro del producto.
  const apple = page.getByRole('region', { name: 'MANZANA GOLDEN', exact: true })
  await expect(apple.getByText('Por revisar', { exact: true })).toBeVisible()
  await expect(apple.getByText('Sin importe', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Ajustes sin asignar a un producto' })).toContainText('CUPÓN DESCUENTO')
  await page.getByLabel('Supermercado', { exact: true }).selectOption({ label: 'Todos' })
  await page.getByLabel('Mes', { exact: true }).selectOption({ label: 'Octubre' })
  await expect(totals).toContainText(/Total de los tickets\s*52,51\s€/)
  await page.getByRole('button', { name: 'Quitar filtros' }).click()

  // Comparar precios de la leche entre tiendas y meses, con la más antigua como referencia.
  const milk = page.getByRole('region', { name: 'LECHE SEMIDESNATADA', exact: true })
  await milk.getByText('Comparar precios').click()
  await expect(milk).toContainText(/0,90\s€\/ud/)
  await expect(milk).toContainText('Referencia')
  await expect(milk).toContainText(/\+0,05\s€\/ud · \+5,6 %/)
  await expect(milk).toContainText('Cambiar de tienda no demuestra una subida en la misma tienda.')

  // La cesta fija de septiembre a precios de octubre: el arroz con formato aún es otro producto.
  const basket = page.getByRole('region', { name: 'Cesta fija' })
  await expect(basket).toContainText('Comparados 1 de 2 productos')
  await expect(basket).toContainText('Sin precio en el periodo comparado: ARROZ REDONDO 1KG.')

  // Agrupar los dos arroces y volver a separarlos.
  await page.getByRole('region', { name: 'Para revisar' })
    .getByRole('button', { name: 'Es el mismo producto: «ARROZ REDONDO» y «ARROZ REDONDO 1KG»' }).click()
  await expect(page.getByText('Productos agrupados')).toBeVisible()
  const rice = page.getByRole('region', { name: 'ARROZ REDONDO', exact: true })
  await expect(rice.getByRole('listitem')).toHaveCount(2)
  await expect(page.getByRole('region', { name: 'ARROZ REDONDO 1KG', exact: true })).toHaveCount(0)
  await expect(basket).toContainText('Comparados 2 de 2 productos')
  await expect(basket).toContainText(/\+0,36\s€ · \+5,5 %/)
  expect((await accounts(page)).movements.find(m => m.id === 'mercadona')!.purchase)
    .toMatchObject({ revision: 1, detail: { lines: [{ alias: null }, { rawName: 'ARROZ REDONDO 1KG', alias: 'ARROZ REDONDO' }, { alias: null }] } })
  await rice.getByRole('button', { name: 'Separar' }).click()
  await rice.getByRole('button', { name: 'Sí, separar' }).click()
  await expect(page.getByText('Producto separado')).toBeVisible()
  await expect(page.getByRole('region', { name: 'ARROZ REDONDO 1KG', exact: true })).toBeVisible()
  expect((await accounts(page)).movements.find(m => m.id === 'mercadona')!.purchase)
    .toMatchObject({ revision: 2, detail: { lines: [{ alias: null }, { alias: null }, { alias: null }] } })
  expect((await accounts(page)).movements.find(m => m.id === ticket.id)!.purchase).toMatchObject({ revision: 1 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('sin sesión, revisar el detalle y agrupar productos dan 401 y no cambian la compra', async ({ page }) => {
  await prepare(page, { categories: categories(), recurring: [], movements: [mercadona] })
  await page.request.post('/api/auth/logout')
  const line = { movementId: 'mercadona', revision: 0, position: 1 }
  for (const [method, path, data] of [
    ['PUT', '/api/compras/mercadona', { revision: 0, detail: mercadona.purchase!.detail }],
    ['POST', '/api/compras/alias', { alias: 'Arroz', lines: [line] }],
    ['GET', '/api/data', undefined],
  ] as const) {
    const response = await page.request.fetch(path, { method, data })
    expect(response.status(), `${method} ${path}`).toBe(401)
    expect((await response.json()).ok).toBe(false)
  }
  await signIn(page.request)
  expect((await accounts(page)).movements).toEqual([mercadona])
})

test('restaurar una copia de antes de los artículos avisa y deja Productos vacío sin errores', async ({ page }) => {
  await prepare(page, { categories: categories(), recurring: [], movements: [mercadona] })
  await page.goto('/#productos')
  await expect(page.getByRole('region', { name: 'LECHE SEMIDESNATADA', exact: true })).toBeVisible()
  const { detail: _detail, revision: _revision, ...header } = mercadona.purchase!
  const old = { categories: categories(), recurring: [], movements: [{ ...mercadona, purchase: header }] }
  await page.goto('/#ajustes')
  await page.getByTestId('restore-input').setInputFiles({
    name: 'antes-de-productos.json', mimeType: 'application/json', buffer: Buffer.from(serializeBackup(old, NOW)),
  })
  const restore = page.getByRole('dialog', { name: 'Restaurar copia' })
  await expect(restore).toContainText('La copia no incluye todos los vínculos o artículos actuales de los tickets.')
  await restore.getByRole('button', { name: 'Sustituir mis datos' }).click()
  await expect(restore).toBeHidden()
  const [restored] = (await accounts(page)).movements
  expect(restored.purchase).toEqual({ ...header, revision: 0 })
  await page.goto('/#productos')
  await expect(page.getByRole('heading', { name: 'Productos', level: 1 })).toBeVisible()
  await expect(page.getByText('Todavía no hay artículos guardados')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

// Del ticket a Productos (Fase 3): el gasto y sus productos, guardar solo el total y añadirlos después sin duplicar.
/** Lidl, 28/10/2026, 57,51 €, 16 artículos con el OCR real. */
const A_IMG = 'fixtures/tickets/ticket-torrelavega-sintetico.png'
/** Lidl, 21/11/2026, 12,37 €, 9 artículos con el OCR real. */
const B_IMG = 'fixtures/tickets/ticket-lidl-plus-cupones-sintetico.png'
type ImageFile = string | { name: string; mimeType: string; buffer: Buffer }

/** Con el escáner abierto: elige la imagen, la lee con el OCR real y espera el diálogo siguiente. */
async function readImage(page: Page, file: ImageFile, title = 'Confirmar compra') {
  await page.getByTestId('ticket-input').setInputFiles(file)
  await page.getByRole('button', { name: 'Leer', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: title })
  await expect(dialog).toBeVisible({ timeout: 60000 })
  return dialog
}

async function scanImage(page: Page, file: ImageFile) {
  await page.getByRole('button', { name: 'Escanear ticket' }).click()
  return readImage(page, file)
}

/** Otra foto del mismo papel: la imagen A vuelta a codificar en JPEG en el navegador (otros bytes, otra huella). */
async function otherPhoto(page: Page): Promise<ImageFile> {
  const jpeg = await page.evaluate(async (png) => {
    const image = new Image()
    image.src = `data:image/png;base64,${png}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    canvas.getContext('2d')!.drawImage(image, 0, 0)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.95))
    const bytes = new Uint8Array(await blob!.arrayBuffer())
    let text = ''
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(text)
  }, (await readFile(A_IMG)).toString('base64'))
  return { name: 'otra-foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') }
}

/** El ticket A solo con el total («Guardar los artículos» desmarcada): un gasto con ticket y sin productos. */
async function saveTotalOnly(page: Page) {
  const buy = await scanImage(page, A_IMG)
  await buy.getByRole('checkbox', { name: 'Guardar los artículos' }).uncheck()
  await confirm(page)
  await expect(buy).toBeHidden()
}

/** Las escrituras de Compras (sin la lectura): «PUT /api/compras/<id>», «POST /api/compras»… */
function purchaseWrites(page: Page): string[] {
  const writes: string[] = []
  page.on('request', request => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith('/api/compras') && pathname !== '/api/compras/leer' && request.method() !== 'GET') {
      writes.push(`${request.method()} ${pathname}`)
    }
  })
  return writes
}

const budgetRegion = (page: Page) => page.getByRole('region', { name: 'Presupuesto de compras' })
const ticketRow = (page: Page, store: string) => page.getByRole('listitem').filter({ hasText: `Ticket de ${store}` })
const productsSaved = (page: Page) => page.getByText('Productos guardados', { exact: true })

test('tras confirmar, el aviso distingue el gasto guardado de los productos guardados y dice el paso siguiente', async ({ page }) => {
  test.setTimeout(150000)
  await page.clock.setFixedTime(new Date('2026-11-28T12:00:00+01:00'))
  await prepare(page, { categories: food(30000), movements: [], recurring: [] })
  await page.goto('/#compras')
  const notice = page.getByRole('status').filter({ hasText: 'Gasto guardado' })
  await saveTotalOnly(page)
  await expect(notice).toHaveText('Gasto guardado · Sin productos guardados · Lidl · 57,51 €. Para añadirlos, pulsa «Añadir productos» en la compra.')
  await expect(notice).toBeInViewport()
  await scanImage(page, B_IMG)
  await confirm(page)
  await expect(notice).toHaveText('Gasto guardado · Productos guardados (9) · Lidl · 12,37 €')
  await expect(notice).toBeInViewport()
})

test('guardar solo el total y añadir los productos después no duplica el gasto ni cambia el presupuesto', async ({ page }) => {
  test.setTimeout(150000)
  await prepare(page, { categories: food(30000), movements: [], recurring: [] })
  await page.goto('/#compras')
  await saveTotalOnly(page)
  await expect(budgetRegion(page)).toContainText('57,51 € de 300,00 €')
  const [saved] = (await accounts(page)).movements
  expect(saved.purchase?.detail).toBeUndefined()
  const row = ticketRow(page, 'Lidl')
  await expect(row).toContainText('Sin productos guardados')
  const writes = purchaseWrites(page)
  await row.getByRole('button', { name: 'Añadir productos: Lidl' }).click()
  const add = await readImage(page, await otherPhoto(page), 'Añadir productos')
  await expect(add).toContainText('Lidl · 28/10/2026 · Gasto de 57,51 €')
  await expect(add).toContainText('Cambiar los artículos no cambia el gasto ni el presupuesto.')
  await expect(add.getByText(/Este ticket no parece/)).toHaveCount(0)
  await expect(add.getByRole('list', { name: 'Artículos' }).getByRole('listitem')).toHaveCount(16)
  await add.getByRole('button', { name: 'Guardar los productos' }).click()
  await expect(productsSaved(page)).toBeVisible()
  await expect(add).toBeHidden()
  expect(writes).toEqual([`PUT /api/compras/${saved.id}`])
  const movements = (await accounts(page)).movements
  expect(movements).toHaveLength(1)
  expect(movements[0]).toMatchObject({ id: saved.id, amountCents: 5751, paidDate: saved.paidDate, categoryId: saved.categoryId,
    purchase: { importId: saved.purchase!.importId, sourceFingerprint: saved.purchase!.sourceFingerprint, revision: 1 } })
  expect(movements[0].purchase!.detail!.lines).toHaveLength(16)
  await expect(budgetRegion(page)).toContainText('57,51 € de 300,00 €')
  await expect(row).toContainText('16 artículos')
  await expect(row.getByRole('button', { name: /Añadir productos/ })).toHaveCount(0)
})

/** Una compra de antes de los artículos: el vínculo con el ticket, sin detalle ni revisión. */
const { detail: _oldDetail, revision: _oldRevision, ...oldHeader } = mercadona.purchase!
const oldPurchase = movement({ id: 'antigua', concept: 'Compra en Mercadona', amountCents: 599, paidDate: '2026-10-15', purchase: oldHeader })

test('una compra antigua sin artículos dice «Sin productos guardados»', async ({ page }) => {
  await prepare(page, { categories: categories(), recurring: [], movements: [
    oldPurchase, movement({ concept: 'Pan suelto', amountCents: 120, paidDate: '2026-10-14' }),
  ] })
  await page.goto('/#compras')
  const row = ticketRow(page, 'Mercadona')
  await expect(row).toContainText('Sin productos guardados')
  await expect(row.getByRole('button', { name: 'Añadir productos: Compra en Mercadona' })).toBeVisible()
  await expect(row.getByText(/\d+ artículos?$/)).toHaveCount(0)
  await expect(row.getByRole('button', { name: /Ver artículos/ })).toHaveCount(0)
  const manual = page.getByRole('listitem').filter({ hasText: 'Pan suelto' })
  await expect(manual).toBeVisible()
  await expect(manual).not.toContainText('Sin productos guardados')
  await expect(manual.getByRole('button', { name: /Añadir productos/ })).toHaveCount(0)
  expect((await accounts(page)).movements.find(m => m.id === 'antigua')!.purchase!.detail).toBeUndefined()
})

test('guardar artículos desde dos pestañas: la segunda recibe el aviso de cambio y no pisa', async ({ page }) => {
  const october = { ...mercadona, paidDate: '2026-10-15' }
  await prepare(page, { categories: categories(), recurring: [], movements: [october] })
  const second = await page.context().newPage()
  await second.clock.setFixedTime(new Date('2026-10-28T12:00:00+01:00'))
  const dialogs: Locator[] = []
  for (const [tab, alias] of [[page, 'Leche de la pestaña 1'], [second, 'Leche de la pestaña 2']] as const) {
    await tab.goto('/#compras')
    await ticketRow(tab, 'Mercadona').getByRole('button', { name: 'Ver artículos: Compra en Mercadona' }).click()
    const detail = tab.getByRole('dialog', { name: 'Detalle de la compra' })
    await detail.getByRole('button', { name: /LECHE SEMIDESNATADA/ }).click()
    await detail.getByLabel('Producto', { exact: true }).fill(alias)
    dialogs.push(detail)
  }
  await dialogs[0]!.getByRole('button', { name: 'Guardar artículos' }).click()
  await expect(page.getByText('Artículos guardados')).toBeVisible()
  const save = dialogs[1]!.getByRole('button', { name: 'Guardar artículos' })
  await save.click()
  await expect(dialogs[1]!.getByRole('alert')).toHaveText('Esta compra ha cambiado en otro dispositivo. Vuelve a abrirla.')
  await expect(save).toBeDisabled()
  const movements = (await accounts(page)).movements
  expect(movements).toHaveLength(1)
  expect(movements[0]).toMatchObject({ id: 'mercadona', amountCents: 599, purchase: { revision: 1 } })
  expect(movements[0].purchase!.detail!.lines[0]).toMatchObject({ rawName: 'LECHE SEMIDESNATADA', alias: 'Leche de la pestaña 1' })
  await second.close()
})

test('añadir productos desde dos pestañas: la segunda recibe el aviso de cambio y no pisa', async ({ page }) => {
  await prepare(page, { categories: categories(), recurring: [], movements: [oldPurchase] })
  const second = await page.context().newPage()
  await second.clock.setFixedTime(new Date('2026-10-28T12:00:00+01:00'))
  const dialogs: Locator[] = []
  for (const [tab, alias] of [[page, 'Pan de la pestaña 1'], [second, 'Pan de la pestaña 2']] as const) {
    await tab.goto('/#compras')
    await ticketRow(tab, 'Mercadona').getByRole('button', { name: 'Añadir productos: Compra en Mercadona' }).click()
    await tab.getByText('O pega el texto del ticket').click()
    await tab.getByLabel('Texto del ticket').fill(text)
    await tab.getByRole('button', { name: 'Leer el texto' }).click()
    const add = tab.getByRole('dialog', { name: 'Añadir productos' })
    // El ticket pegado es de otro día y otro total: se avisa, pero no se bloquea.
    await expect(add.getByText('Este ticket no parece el de este gasto: Mercadona, 50,00 € el 28/10/2026.')).toBeVisible()
    await add.getByRole('button', { name: /PAN BARRA/ }).click()
    await add.getByLabel('Producto', { exact: true }).fill(alias)
    dialogs.push(add)
  }
  await dialogs[0]!.getByRole('button', { name: 'Guardar los productos' }).click()
  await expect(productsSaved(page)).toBeVisible()
  const save = dialogs[1]!.getByRole('button', { name: 'Guardar los productos' })
  await save.click()
  await expect(dialogs[1]!.getByRole('alert')).toHaveText('Esta compra ha cambiado en otro dispositivo. Vuelve a abrirla.')
  await expect(save).toBeDisabled()
  await expect(dialogs[1]!.getByLabel('Producto', { exact: true })).toHaveValue('Pan de la pestaña 2')
  const movements = (await accounts(page)).movements
  expect(movements).toHaveLength(1)
  expect(movements[0]).toMatchObject({ id: 'antigua', amountCents: 599, paidDate: '2026-10-15',
    purchase: { revision: 1, detail: { lines: [{ rawName: 'PAN BARRA', alias: 'Pan de la pestaña 1' }] } } })
  await second.close()
})

test('volver a escanear el mismo ticket sin productos deja guardarlos sin crear otro gasto', async ({ page }) => {
  test.setTimeout(150000)
  await prepare(page, { categories: food(30000), movements: [], recurring: [] })
  await page.goto('/#compras')
  await saveTotalOnly(page)
  const [saved] = (await accounts(page)).movements
  const writes = purchaseWrites(page)
  const again = await scanImage(page, A_IMG)
  await expect(again.getByText('Este ticket ya está apuntado. Lidl, 57,51 € el 28/10/2026.')).toBeVisible()
  await expect(again.getByText('Sin productos guardados.', { exact: true })).toBeVisible()
  await expect(again.getByRole('list', { name: 'Artículos' }).getByRole('listitem')).toHaveCount(16)
  await expect(again.getByRole('button', { name: 'Ver compra' })).toHaveCount(0)
  await again.getByRole('button', { name: 'Guardar los productos' }).click()
  await expect(productsSaved(page)).toBeVisible()
  await expect(again).toBeHidden()
  expect(writes).toEqual([`PUT /api/compras/${saved.id}`])
  const movements = (await accounts(page)).movements
  expect(movements).toHaveLength(1)
  expect(movements[0]).toMatchObject({ id: saved.id, amountCents: 5751, purchase: { revision: 1 } })
  expect(movements[0].purchase!.detail!.lines).toHaveLength(16)
  await expect(budgetRegion(page)).toContainText('57,51 € de 300,00 €')
  // Con los productos ya guardados, volver a escanearlo solo deja ver la compra.
  const third = await scanImage(page, A_IMG)
  await expect(third.getByText(/Este ticket ya está apuntado/)).toBeVisible()
  await expect(third.getByRole('button', { name: 'Guardar los productos' })).toHaveCount(0)
  await third.getByRole('button', { name: 'Ver compra' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Compra ya registrada' }))
    .toHaveText('Compra ya registrada · Productos guardados (16) · Lidl · 57,51 €')
})

test('volver a escanear el mismo ticket desde dos pestañas: la segunda recibe el aviso de cambio y conserva lo escrito', async ({ page }) => {
  await prepare(page, { categories: categories(), movements: [], recurring: [] })
  await page.goto('/#compras')
  await scan(page, text)
  await page.getByRole('checkbox', { name: 'Guardar los artículos' }).uncheck()
  await confirm(page)
  await expect(page.getByRole('dialog', { name: 'Confirmar compra' })).toBeHidden()
  const [saved] = (await accounts(page)).movements
  const second = await page.context().newPage()
  await second.clock.setFixedTime(new Date('2026-10-28T12:00:00+01:00'))
  await second.goto('/#compras')
  const dialogs: Locator[] = []
  for (const [tab, alias] of [[page, 'Pan de la pestaña 1'], [second, 'Pan de la pestaña 2']] as const) {
    await scan(tab, text)
    const again = tab.getByRole('dialog', { name: 'Confirmar compra' })
    await expect(again.getByText('Sin productos guardados.', { exact: true })).toBeVisible()
    await again.getByRole('button', { name: /PAN BARRA/ }).click()
    await again.getByLabel('Producto', { exact: true }).fill(alias)
    dialogs.push(again)
  }
  await dialogs[0]!.getByRole('button', { name: 'Guardar los productos' }).click()
  await expect(productsSaved(page)).toBeVisible()
  const save = dialogs[1]!.getByRole('button', { name: 'Guardar los productos' })
  await save.click()
  await expect(dialogs[1]!.getByRole('alert')).toHaveText('Esta compra ha cambiado en otro dispositivo. Vuelve a abrirla.')
  await expect(save).toBeDisabled()
  await expect(dialogs[1]!.getByLabel('Producto', { exact: true })).toHaveValue('Pan de la pestaña 2')
  await expect(dialogs[1]!.getByRole('button', { name: 'Ver compra' })).toHaveCount(0)
  const movements = (await accounts(page)).movements
  expect(movements).toHaveLength(1)
  expect(movements[0]).toMatchObject({ id: saved.id, amountCents: 5000, purchase: { revision: 1 } })
  expect(movements[0].purchase!.detail!.lines[0]).toMatchObject({ rawName: 'PAN BARRA', alias: 'Pan de la pestaña 1' })
  await second.close()
})

test('otra foto del mismo ticket ofrece añadir los productos al gasto que ya tiene el total', async ({ page }) => {
  test.setTimeout(150000)
  await prepare(page, { categories: food(30000), movements: [], recurring: [] })
  await page.goto('/#compras')
  await saveTotalOnly(page)
  const [saved] = (await accounts(page)).movements
  const writes = purchaseWrites(page)
  const buy = await scanImage(page, await otherPhoto(page))
  const choice = buy.getByLabel(/Ya hay gastos/)
  await expect(choice.getByRole('option', { name: 'Es otra compra distinta' })).toBeAttached()
  await choice.selectOption({ label: 'Añadir los productos a Lidl · Alimentación › Supermercado' })
  // El gasto ya existe: su total, tienda, fecha y categoría no se cambian desde aquí.
  for (const field of [buy.getByLabel('Total pagado'), buy.getByLabel('Tienda'), buy.getByLabel('Fecha de pago'),
    buy.getByLabel('Categoría', { exact: true })]) await expect(field).toBeDisabled()
  await buy.getByRole('button', { name: 'Guardar los productos' }).click()
  await expect(productsSaved(page)).toBeVisible()
  await expect(buy).toBeHidden()
  expect(writes).toEqual([`PUT /api/compras/${saved.id}`])
  const movements = (await accounts(page)).movements
  expect(movements).toHaveLength(1)
  expect(movements[0]).toMatchObject({ id: saved.id, amountCents: 5751, purchase: { revision: 1 } })
  expect(movements[0].purchase!.detail!.lines).toHaveLength(16)
  await expect(budgetRegion(page)).toContainText('57,51 € de 300,00 €')
})

test('tras recargar, los artículos están en la compra y en Productos', async ({ page }) => {
  test.setTimeout(150000)
  await page.clock.setFixedTime(new Date('2026-11-28T12:00:00+01:00'))
  await prepare(page, { categories: categories(), movements: [], recurring: [] })
  await page.goto('/#compras')
  const buy = await scanImage(page, B_IMG)
  await confirm(page)
  await expect(buy).toBeHidden()
  await page.reload()
  const row = ticketRow(page, 'Lidl')
  await expect(row).toContainText('9 artículos')
  await row.getByRole('button', { name: 'Ver artículos: Lidl' }).click()
  const detail = page.getByRole('dialog', { name: 'Detalle de la compra' })
  await expect(detail.getByRole('list', { name: 'Artículos' }).getByRole('listitem')).toHaveCount(9)
  await expect(detail.getByRole('button', { name: /CAFE CON LECHE/ })).toBeVisible()
  await detail.getByRole('button', { name: 'Cancelar' }).click()
  await page.getByRole('navigation', { name: 'Compras o productos' }).getByRole('link', { name: 'Productos' }).click()
  await expect(page.getByRole('region', { name: 'CAFE CON LECHE', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('region', { name: 'CAFE CON LECHE', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Totales de lo filtrado' })).toContainText(/Total de los tickets\s*12,37\s€/)
})

test('confirmar el mismo ticket dos veces no crea otro gasto', async ({ page }) => {
  test.setTimeout(150000)
  await prepare(page, { categories: food(30000), movements: [], recurring: [] })
  await page.goto('/#compras')
  const buy = await scanImage(page, A_IMG)
  await confirm(page)
  await expect(buy).toBeHidden()
  const [saved] = (await accounts(page)).movements
  const again = await scanImage(page, A_IMG)
  await expect(again.getByText('Este ticket ya está apuntado. Lidl, 57,51 € el 28/10/2026.')).toBeVisible()
  await expect(again.getByRole('button', { name: 'Confirmar compra' })).toHaveCount(0)
  await again.getByRole('button', { name: 'Ver compra' }).click()
  await expect(page.getByText(/Compra ya registrada/)).toBeVisible()
  expect((await accounts(page)).movements).toEqual([saved])
  await expect(budgetRegion(page)).toContainText('57,51 € de 300,00 €')
})

test('otro hogar no ve esos artículos', async ({ page, browser }) => {
  test.setTimeout(120000)
  await prepare(page, { categories: categories(), movements: [], recurring: [] })
  await page.goto('/#compras')
  await scan(page, text)
  const buy = page.getByRole('dialog', { name: 'Confirmar compra' })
  await buy.getByRole('button', { name: /PAN BARRA/ }).click()
  await buy.getByLabel('Producto', { exact: true }).fill('Pan del hogar A')
  await confirm(page)
  await expect(buy).toBeHidden()
  await page.goto('/#productos')
  await expect(page.getByRole('region', { name: 'Pan del hogar A', exact: true })).toBeVisible()

  await invite('otro@ejemplo.es')
  const { token } = await lastMailLink('otro@ejemplo.es', 'invitacion')
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL } = test.info().project.use
  const context = await browser.newContext({
    viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL, locale: 'es-ES', timezoneId: 'Europe/Madrid',
  })
  const other = await context.newPage()
  await other.clock.setFixedTime(new Date('2026-10-28T12:00:00+01:00'))
  await other.goto(`/#invitacion/${token}`)
  await other.getByLabel('Nombre', { exact: true }).fill('Otra persona')
  await other.getByLabel('Contraseña', { exact: true }).fill('contraseña-de-ensayo-b')
  await other.getByRole('button', { name: 'Crear cuenta' }).click()
  await expect(other.getByRole('navigation').first()).toBeVisible()
  await other.goto('/#productos')
  await expect(other.getByText('Todavía no hay artículos guardados')).toBeVisible()
  await expect(other.getByText(/Pan del hogar A|PAN BARRA/)).toHaveCount(0)
  await other.goto('/#compras')
  await expect(other.getByRole('heading', { name: 'Compras', level: 1 })).toBeVisible()
  await expect(other.getByText(/Ticket de/)).toHaveCount(0)
  const response = await other.request.get('/api/data')
  expect((await response.json()).data.movements).toEqual([])
  await context.close()
})
