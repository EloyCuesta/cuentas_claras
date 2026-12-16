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
