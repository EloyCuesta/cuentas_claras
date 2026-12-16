import { readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page } from './test.ts'
import { resetDatabase, signIn } from './auth.ts'

/**
 * El escáner de tickets, desde Compras: elegir imágenes (unir capturas, avisos
 * antes de leer, girar) y leer con el OCR real hasta «Confirmar compra». Lo que
 * se hace después con la compra está en compras.spec.ts.
 */

const BANCO = 'fixtures/tickets/banco/'

test.beforeEach(async ({ request }) => {
  await resetDatabase(request)
})

/** El límite de lienzo de Safari en el iPhone (unos 16,7 millones de píxeles): uno más grande no da contexto. */
const SAFARI_CANVAS_PIXELS = 16_777_216

/**
 * El escáner compartido, desde Compras: iniciar sesión, abrir Compras y «Escanear ticket».
 * La lectura termina en «Confirmar compra», que recibe el borrador.
 */
async function openPurchaseScanner(page: Page): Promise<Locator> {
  await signIn(page.request)
  await page.goto('/#compras')
  await page.getByRole('button', { name: 'Escanear ticket' }).click()
  const scan = page.getByRole('dialog', { name: 'Escanear un ticket' })
  await expect(scan).toBeVisible()
  return scan
}

test('Compras: la imagen completa de Lidl Plus se lee y, en el móvil, «Confirmar compra» queda a la vista', async ({ page }, info) => {
  test.setTimeout(150_000)
  await page.clock.setFixedTime(new Date('2026-11-13T10:00:00+01:00'))
  const scan = await openPurchaseScanner(page)
  await scan.getByTestId('ticket-input').setInputFiles(`${BANCO}mediano-completa.png`)
  await page.getByRole('button', { name: 'Leer', exact: true }).click()
  const buy = page.getByRole('dialog', { name: 'Confirmar compra' })
  await expect(buy).toBeVisible({ timeout: 120_000 })
  await expect(buy.getByLabel('Total pagado')).toHaveValue('91,73')
  await expect(buy.getByLabel('Fecha de pago')).toHaveValue('2026-11-12')
  if (info.project.name.includes('movil')) {
    await expect(buy.getByRole('button', { name: 'Confirmar compra' })).toBeInViewport({ ratio: 1 })
  }
})

test('Compras: une varias capturas con la app alrededor sin repetir líneas ni texto de la app', async ({ page }) => {
  test.setTimeout(150_000)
  await page.clock.setFixedTime(new Date('2026-11-13T10:00:00+01:00'))
  const scan = await openPurchaseScanner(page)
  await scan.getByTestId('ticket-input').setInputFiles([1, 2, 3, 4].map(i => `${BANCO}mediano-captura-${i}.png`))
  await expect(scan.getByRole('img', { name: 'Imagen 4' })).toBeVisible()
  await expect(scan.getByText('Las 4 capturas se solapan: se unirán en una sola imagen.')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Leer', exact: true }).click()
  const buy = page.getByRole('dialog', { name: 'Confirmar compra' })
  await expect(buy).toBeVisible({ timeout: 120_000 })
  await expect(buy.getByLabel('Total pagado')).toHaveValue('91,73')
  // Con líneas, el detalle ya llega abierto.
  await expect(buy.getByText('Revisar detalle del ticket (41)')).toBeVisible()
  const lines = buy.getByRole('list', { name: 'Artículos' }).getByRole('listitem')
  await expect(lines).toHaveCount(41)
  await expect(lines.filter({ hasText: /Ticket de compra/i })).toHaveCount(0)
})

test('Compras: avisa antes de leer cuando las capturas no se pueden unir', async ({ page }) => {
  const scan = await openPurchaseScanner(page)
  const input = scan.getByTestId('ticket-input')
  await input.setInputFiles(`${BANCO}mediano-captura-1.png`)
  await expect(scan.getByRole('img', { name: 'Imagen 1' })).toBeVisible()
  await expect(scan.getByText(/se solapan|Comprobando/)).toHaveCount(0)
  await input.setInputFiles([1, 3].map(i => `${BANCO}mediano-captura-${i}.png`))
  await expect(scan.getByText('Las capturas 1 y 2 no se solapan: puede faltar una parte del ticket.')).toBeVisible({ timeout: 30_000 })
  await input.setInputFiles([`${BANCO}mediano-captura-1.png`, `${BANCO}mediano-completa.png`])
  await expect(scan.getByText('Las imágenes no tienen el mismo tamaño y no se pueden unir: se leen por separado, revisa si hay productos repetidos o que falten.'))
    .toBeVisible({ timeout: 30_000 })
  await scan.getByRole('button', { name: 'Quitar imagen 2' }).click()
  await expect(scan.getByRole('img', { name: 'Imagen 1' })).toBeVisible()
  await expect(scan.getByRole('img', { name: 'Imagen 2' })).toHaveCount(0)
  await expect(scan.getByText(/no se pueden unir/)).toHaveCount(0)
})

test('Compras: una foto de 24 MP de lado se gira y se lee sin pasar el límite de lienzo de Safari', async ({ page }) => {
  test.setTimeout(150_000)
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00+01:00'))
  await signIn(page.request)
  await page.goto('/#compras')
  // Una foto de 6000 × 4000 (24 MP, como la de un iPhone) con el ticket de ejemplo de lado, girado a la izquierda.
  const photo = await page.evaluate(async (png) => {
    const image = new Image()
    image.src = `data:image/png;base64,${png}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 6000
    canvas.height = 4000
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const scale = 0.95 * Math.min(canvas.width / image.height, canvas.height / image.width)
    ctx.translate(canvas.width / 2, canvas.height / 2)
    ctx.rotate(-Math.PI / 2)
    ctx.scale(scale, scale)
    ctx.drawImage(image, -image.width / 2, -image.height / 2)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    canvas.width = canvas.height = 0
    const bytes = new Uint8Array(await blob!.arrayBuffer())
    let binary = ''
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(binary)
  }, readFileSync('fixtures/tickets/ticket-lidl-ejemplo.png').toString('base64'))
  // Como Safari: un lienzo de más píxeles no da contexto, y preparar la imagen fallaría.
  await page.evaluate((limit) => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      return this.width * this.height > limit ? null : (getContext as (...a: unknown[]) => unknown).apply(this, args)
    } as typeof getContext
  }, SAFARI_CANVAS_PIXELS)

  await page.getByRole('button', { name: 'Escanear ticket' }).click()
  const scan = page.getByRole('dialog', { name: 'Escanear un ticket' })
  await scan.getByTestId('ticket-input').setInputFiles({ name: 'foto-de-lado.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo, 'base64') })
  await scan.getByRole('button', { name: 'Girar imagen 1' }).click()
  await page.getByRole('button', { name: 'Leer', exact: true }).click()
  const buy = page.getByRole('dialog', { name: 'Confirmar compra' })
  await expect(buy).toBeVisible({ timeout: 120_000 })
  await expect(buy.getByLabel('Tienda')).toHaveValue('Lidl')
  await expect(buy.getByLabel('Total pagado')).toHaveValue('52,51')
})
