import { readFileSync } from 'node:fs'
import type { APIRequestContext } from '@playwright/test'
import { similarity } from '#shared/tickets/ticketText.ts'
import { expect, test, type Locator, type Page } from './test.ts'
import { resetDatabase, signIn } from './auth.ts'

type Truth = { lines: { rawName: string; amountCents: number }[] }
/** Lo que dice de verdad cada ticket (para resolver las dudas del OCR como lo haría una persona mirando la imagen). */
const TRUTH = JSON.parse(readFileSync('fixtures/tickets/ticket-lidl-ejemplo.json', 'utf8')) as Truth
const BANCO = 'fixtures/tickets/banco/'
const MEDIANO = JSON.parse(readFileSync(`${BANCO}mediano.json`, 'utf8')) as Truth
const euros = (cents: number) => `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')}`

/**
 * Resuelve cada línea dudosa desde su tarjeta: si el lector ofrece el importe
 * correcto, «Usar …»; si no, «Editar» y escribirlo. Así la prueba no depende de
 * qué cifras exactas confunda el OCR en este navegador. La línea de la verdad es
 * la de nombre más parecido (el OCR puede confundir una letra del nombre).
 */
async function resolveDoubts(page: Page, review: Locator, truthOf: Truth = TRUTH) {
  for (let round = 0; round < 40; round++) {
    const open = review.locator('.ticket-line-check--sugerido, .ticket-line-check--pendiente').first()
    if (await open.count() === 0) return
    const name = (await open.locator('.ticket-line-check__head strong').innerText()).trim()
    const truth = [...truthOf.lines].sort((a, b) => similarity(b.rawName, name) - similarity(a.rawName, name))[0]
    expect(truth && similarity(truth.rawName, name) >= 0.7, `línea inesperada: ${name}`).toBeTruthy()
    const amount = euros(truth!.amountCents)
    // La línea se ve en la imagen, junto a lo que leyó el OCR.
    await expect(open.getByRole('img', { name: `Línea ${name} en la imagen del ticket` })).toBeVisible()
    const use = open.getByRole('button', { name: new RegExp(`^Usar ${amount} €`) })
    if (await use.count()) {
      await use.click()
    } else {
      await open.getByRole('button', { name: 'Editar' }).click()
      const editor = review.locator('.ticket-editor .ticket-line-editor').filter({ has: page.getByLabel(`Confirmar línea ${name}`, { exact: true }) }).first()
      await editor.getByLabel(/^Importe/).first().fill(amount)
      await editor.getByLabel(`Confirmar línea ${name}`, { exact: true }).check()
      await review.getByRole('button', { name: 'Listo' }).click()
    }
  }
  throw new Error('Quedan líneas dudosas sin resolver')
}

/**
 * Tickets de la compra y ritmo de compra, como invitado (sin el código): leer
 * la captura de un ticket de Lidl (ficticio), revisarlo y guardarlo; y lo que
 * toca revisar días después, con «Queda», «Se acabó» y la lista de la compra.
 */

test.beforeEach(async ({ request }) => {
  await resetDatabase(request)
})

const item = (page: Page, name: string) => page.locator('.pantry-item', { has: page.getByRole('button', { name: `Editar ${name}`, exact: true }) })

test('lee la captura de un ticket de Lidl, se revisa y se guarda', async ({ page }) => {
  // La imagen se lee en el propio servidor (OCR local): tarda unos segundos.
  test.setTimeout(120_000)
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00+01:00'))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Empieza escaneando un ticket' })).toBeVisible()

  await page.getByRole('button', { name: 'Escanear ticket' }).click()
  await page.getByRole('dialog', { name: 'Escanear un ticket' }).getByTestId('ticket-input').setInputFiles('fixtures/tickets/ticket-lidl-ejemplo.png')
  await page.getByRole('button', { name: 'Leer', exact: true }).click()
  const review = page.getByRole('dialog', { name: 'Revisar el ticket' })
  await expect(review).toBeVisible({ timeout: 90_000 })

  await expect(review.getByLabel('Tienda')).toHaveValue('Lidl')
  await expect(review.getByLabel('Fecha de la compra')).toHaveValue('2026-10-24')
  await expect(review.getByLabel('Total del ticket')).toHaveValue('52,51')
  // El OCR real del navegador deja alguna cifra dudosa: nunca se acepta en silencio.
  const status = review.getByTestId('ticket-check')
  await expect(status).not.toHaveAttribute('data-status', 'cuadra')
  await expect(review.getByRole('heading', { name: /^Para revisar \(\d+\)$/ })).toBeVisible()
  await resolveDoubts(page, review)
  await expect(review.getByText(/Cuadra con el total: 18 líneas suman 52,51/)).toBeVisible()
  await expect(status).toHaveAttribute('data-status', 'cuadra')

  // Con todo resuelto, los productos van plegados. Las dos líneas de macarrones van juntas.
  await review.getByRole('button', { name: /^Ver los productos/ }).click()
  await expect(review.getByRole('button', { name: /^Macarrones.*2 líneas/ })).toBeVisible()
  // La PROMO LIDL PLUS va sangrada bajo el café: es su descuento (confirmado al resolver la línea), no un ajuste general.
  await expect(review.getByRole('button', { name: /^Café molido natural.*desc\. 0,33/ })).toBeVisible()
  await expect(review.getByRole('region', { name: 'Ajustes generales' })).toHaveCount(0)

  // Un producto con otro nombre y una línea que no se sigue.
  await review.getByRole('button', { name: /^Huevos camperos L/ }).click()
  await review.getByLabel('Nombre del producto nuevo').fill('Huevos')
  await review.getByRole('button', { name: 'Listo' }).click()
  await review.getByRole('button', { name: /^Papel higiénico 12r/ }).click()
  await review.getByLabel('Es el producto').selectOption({ label: 'No seguir esta línea (bolsas, envases…)' })
  await review.getByRole('button', { name: 'Listo' }).click()
  await expect(review.getByRole('button', { name: /^PAPEL HIGIÉNICO 12R.*No se sigue/ })).toBeVisible()

  await review.getByRole('button', { name: 'Guardar ticket' }).click()
  await expect(review).toBeHidden()
  await expect(page.getByText('Ticket guardado: 16 productos apuntados')).toBeVisible()

  const recent = await recentTickets(page)
  await expect(recent).toContainText('Lidl · 24/10/2026')
  await expect(recent).toContainText('16 productos · 18:05')
  await expect(recent).toContainText('52,51 €')

  await expect(item(page, 'Leche semidesnatada')).toContainText('Comprado hace 5 días en Lidl (6 ud)')
  await expect(item(page, 'Leche semidesnatada')).toContainText('0,95 €/ud')
  await expect(item(page, 'Plátano canario')).toContainText('(0,812 kg)')
  await expect(item(page, 'Huevos')).toBeVisible()
  await expect(item(page, 'Papel higiénico 12r')).toHaveCount(0)
  // Cinco días después de comprar, aún no toca revisar nada.
  await expect(page.getByRole('heading', { name: /Para revisar/ })).toHaveCount(0)

  // El ticket guardado: sus líneas y a qué producto va cada una.
  await recent.getByRole('button', { name: /Lidl · 24\/10\/2026/ }).click()
  const detail = page.getByRole('dialog', { name: 'Lidl · 24/10/2026' })
  await expect(detail.getByLabel('Producto de LECHE SEMIDESNATADA')).toHaveValue(/.+/)
  await expect(detail.getByLabel('Producto de PAPEL HIGIÉNICO 12R')).toHaveValue('')
  await detail.getByRole('button', { name: 'Cerrar', exact: true }).last().click()
  await expect(detail).toBeHidden()

  // El mismo ticket no se puede guardar dos veces.
  await page.getByRole('button', { name: 'Escanear ticket' }).click()
  await page.getByRole('dialog', { name: 'Escanear un ticket' }).getByTestId('ticket-input').setInputFiles('fixtures/tickets/ticket-lidl-ejemplo.png')
  await page.getByRole('button', { name: 'Leer', exact: true }).click()
  await expect(review.getByText(/Este ticket ya está guardado/)).toBeVisible({ timeout: 90_000 })
  // Vuelven las dudas de la primera lectura: con líneas por revisar, los productos no se pliegan.
  await expect(review.getByRole('heading', { name: /^Para revisar \(\d+\)$/ })).toBeVisible()
  await expect(review.getByRole('button', { name: /^Leche semidesnatada.*Ya lo tienes/ })).toBeVisible()
  await expect(review.getByRole('button', { name: 'Guardar ticket' })).toBeDisabled()
})

/** El estado y «Guardar ticket» se ven sin desplazarse, y la página no es más alta que `screens` pantallas. */
async function expectFitsOnPhone(page: Page, review: Locator, screens: number) {
  const viewport = page.viewportSize()!
  const status = await review.getByTestId('ticket-check').boundingBox()
  const save = await review.getByRole('button', { name: 'Guardar ticket' }).boundingBox()
  expect(status!.y + status!.height).toBeLessThanOrEqual(viewport.height)
  expect(save!.y + save!.height).toBeLessThanOrEqual(viewport.height)
  const height = await review.locator('.dialog__body').evaluate((el) => el.scrollHeight)
  expect(height, 'la revisión no cabe en las pantallas previstas').toBeLessThanOrEqual(screens * viewport.height)
}

test('lee la imagen completa que da Lidl Plus: en el móvil, el estado y «Guardar ticket» a la vista', async ({ page }, info) => {
  test.setTimeout(150_000)
  await page.clock.setFixedTime(new Date('2026-11-13T10:00:00+01:00'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Escanear ticket' }).click()
  await page.getByRole('dialog', { name: 'Escanear un ticket' }).getByTestId('ticket-input').setInputFiles(`${BANCO}mediano-completa.png`)
  await page.getByRole('button', { name: 'Leer', exact: true }).click()
  const review = page.getByRole('dialog', { name: 'Revisar el ticket' })
  await expect(review).toBeVisible({ timeout: 120_000 })
  await expect(review.getByLabel('Total del ticket')).toHaveValue('91,73')
  await expect(review.getByLabel('Fecha de la compra')).toHaveValue('2026-11-12')
  await expect(review.getByLabel('Hora de la compra')).toHaveValue('13:05')
  const phone = info.project.name.includes('movil')
  if (phone) {
    const viewport = page.viewportSize()!
    await expectFitsOnPhone(page, review, 6)
    // Cada línea dudosa ocupa como mucho un tercio de la pantalla.
    for (const card of await review.locator('.ticket-line-check').all()) {
      expect((await card.boundingBox())!.height).toBeLessThanOrEqual(viewport.height / 3)
    }
  }
  await resolveDoubts(page, review, MEDIANO)
  await expect(review.getByText(/41 líneas suman 91,73/)).toBeVisible()
  await expect(review.getByTestId('ticket-check')).toHaveAttribute('data-status', 'cuadra')
  if (phone) await expectFitsOnPhone(page, review, 3)
  await review.getByRole('button', { name: 'Guardar ticket' }).click()
  await expect(review).toBeHidden()
  await expect(page.getByText(/Ticket guardado: \d+ productos apuntados/)).toBeVisible()
})

test('une varias capturas con la app alrededor: ni productos repetidos ni texto de la app', async ({ page }) => {
  test.setTimeout(150_000)
  await page.clock.setFixedTime(new Date('2026-11-13T10:00:00+01:00'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Escanear ticket' }).click()
  const scan = page.getByRole('dialog', { name: 'Escanear un ticket' })
  await scan.getByTestId('ticket-input').setInputFiles([1, 2, 3, 4].map(i => `${BANCO}mediano-captura-${i}.png`))
  await expect(scan.getByRole('img', { name: 'Imagen 4' })).toBeVisible()
  // Antes de leer ya se sabe que se solapan.
  await expect(scan.getByText('Las 4 capturas se solapan: se unirán en una sola imagen.')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Leer', exact: true }).click()
  const review = page.getByRole('dialog', { name: 'Revisar el ticket' })
  await expect(review).toBeVisible({ timeout: 120_000 })
  await expect(review.getByLabel('Total del ticket')).toHaveValue('91,73')
  await resolveDoubts(page, review, MEDIANO)
  await expect(review.getByText(/41 líneas suman 91,73/)).toBeVisible()
  await expect(review.getByTestId('ticket-check')).toHaveAttribute('data-status', 'cuadra')
  await review.getByRole('button', { name: /^Ver los productos/ }).click()
  await expect(review.getByRole('button', { name: /^Ticket de compra/ })).toHaveCount(0)
  await expect(review.getByRole('button', { name: /^Pan barra rústica.*2 líneas/ })).toBeVisible()
})

test('avisa antes de leer cuando las capturas no se pueden unir: sin solape o de distinto tamaño', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Escanear ticket' }).click()
  const scan = page.getByRole('dialog', { name: 'Escanear un ticket' })
  const input = scan.getByTestId('ticket-input')
  // Con una sola imagen no hay nada que comparar.
  await input.setInputFiles(`${BANCO}mediano-captura-1.png`)
  await expect(scan.getByRole('img', { name: 'Imagen 1' })).toBeVisible()
  await expect(scan.getByText(/se solapan|Comprobando/)).toHaveCount(0)
  // La 1.ª y la 3.ª no se tocan: falta la del medio.
  await input.setInputFiles([1, 3].map(i => `${BANCO}mediano-captura-${i}.png`))
  await expect(scan.getByText('Las capturas 1 y 2 no se solapan: puede faltar una parte del ticket.')).toBeVisible({ timeout: 30_000 })
  // Una captura y la imagen completa no se pueden unir.
  await input.setInputFiles([`${BANCO}mediano-captura-1.png`, `${BANCO}mediano-completa.png`])
  await expect(scan.getByText('Las imágenes no tienen el mismo tamaño y no se pueden unir: se leen por separado, revisa si hay productos repetidos o que falten.'))
    .toBeVisible({ timeout: 30_000 })
  // Quitar una deja la otra con su imagen, y ya no hay aviso.
  await scan.getByRole('button', { name: 'Quitar imagen 2' }).click()
  await expect(scan.getByRole('img', { name: 'Imagen 1' })).toBeVisible()
  await expect(scan.getByRole('img', { name: 'Imagen 2' })).toHaveCount(0)
  await expect(scan.getByText(/no se pueden unir/)).toHaveCount(0)
})

test('una línea emparejada solo por parecido: su tarjeta pregunta si es ese producto, y el foco pasa a la siguiente', async ({ page, request }) => {
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00+01:00'))
  await request.post('/api/despensa/productos', {
    data: { name: 'Leche semidesnatada', ownerId: null, unit: 'ud', quantity: 1, target: 6, frequency: 'semanal', priceCents: 95, notes: '' },
  })
  await page.goto('/')
  const review = await pasteTicket(page, ['LIDL SUPERMERCADOS S.A.U.', 'EUR', 'LECHE SEMIDESNAT.   0,95 A', 'PATATA NUEVA 5 KG   4,95X   2   92,90 A',
    'TOTAL 10,85', 'Lidl Pay 10,85', 'FECHA: 28/10/26', 'HORA: 19:24:38'])
  // Las dos cuentan como pendientes, y la lista de productos sigue abierta mientras queden.
  await expect(review.getByText('Faltan 2 líneas por revisar')).toBeVisible()
  await expect(review.getByRole('button', { name: /^Ver los productos/ })).toHaveCount(0)
  const milk = review.getByRole('group', { name: 'Comprobar LECHE SEMIDESNAT.' })
  await expect(milk).toContainText('Se parece a tu producto Leche semidesnatada. ¿Es el mismo?')
  await milk.getByRole('button', { name: 'Sí, es Leche semidesnatada' }).click()
  await expect(milk).toHaveCount(0)
  await expect(review.getByText('Falta 1 línea por revisar')).toBeVisible()
  // El foco va a la siguiente tarjeta, y al resolverla, al resumen.
  const potato = review.getByRole('group', { name: 'Comprobar PATATA NUEVA 5 KG' })
  await expect(potato).toBeFocused()
  await potato.getByRole('button', { name: 'Usar 9,90 €', exact: true }).click()
  await expect(review.getByRole('region', { name: 'Resumen del ticket' })).toBeFocused()
  await expect(review.getByTestId('ticket-check')).toHaveAttribute('data-status', 'cuadra')
  await review.getByRole('button', { name: 'Guardar ticket' }).click()
  await expect(review).toBeHidden()
  await expect(page.getByText('Ticket guardado: 2 productos apuntados')).toBeVisible()
  // La leche del ticket va al producto que ya había: tenía 1 y ahora hay 2.
  await expect(item(page, 'Leche semidesnatada')).toContainText('Hay 2 ud de 6 ud')
})

test('los errores de la cabecera al guardar: se abre «Editar datos del ticket», el foco va al campo y el error se ve', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00+01:00'))
  await page.goto('/')
  const review = await pasteTicket(page, POTATO_TICKET)
  await review.getByRole('group', { name: 'Comprobar PATATA NUEVA 5 KG' }).getByRole('button', { name: 'Usar 9,90 €', exact: true }).click()
  const edit = review.getByText('Editar datos del ticket', { exact: true })
  await edit.click()
  await review.getByLabel('Tienda').fill('')
  await review.getByLabel('Total del ticket').fill('doce')
  await edit.click()
  // Una tienda vacía se ve como lo que falta, no como «Tienda».
  await expect(review.getByRole('region', { name: 'Resumen del ticket' })).toContainText('Falta la tienda')

  await review.getByRole('button', { name: 'Guardar ticket' }).click()
  const store = review.getByLabel('Tienda')
  await expect(store).toBeVisible()
  await expect(store).toBeFocused()
  await expect(review.getByText('Escribe el nombre de la tienda.')).toBeVisible()
  await store.fill('Lidl')
  await expect(review.getByText('Escribe el nombre de la tienda.')).toHaveCount(0)

  await review.getByRole('button', { name: 'Guardar ticket' }).click()
  await expect(review.getByLabel('Total del ticket')).toBeFocused()
  await expect(review.getByText('El total del ticket no es un importe válido.')).toBeVisible()
  await review.getByLabel('Total del ticket').fill('15,58')
  await review.getByRole('button', { name: 'Guardar ticket' }).click()
  await expect(review).toBeHidden()
  await expect(page.getByText('Ticket guardado: 2 productos apuntados')).toBeVisible()
})

/** El límite de lienzo de Safari en el iPhone (unos 16,7 millones de píxeles): uno más grande no da contexto. */
const SAFARI_CANVAS_PIXELS = 16_777_216

test('una foto de 24 MP de lado se gira y se lee sin pasar el límite de lienzo de Safari', async ({ page }) => {
  test.setTimeout(150_000)
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00+01:00'))
  await page.goto('/')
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
  const review = page.getByRole('dialog', { name: 'Revisar el ticket' })
  await expect(review).toBeVisible({ timeout: 120_000 })
  // Girada hacia el lado bueno: se lee el ticket.
  await expect(review.getByLabel('Tienda')).toHaveValue('Lidl')
  await expect(review.getByLabel('Total del ticket')).toHaveValue('52,51')
})

async function pasteTicket(page: Page, lines: string[]) {
  await page.getByRole('button', { name: 'Escanear ticket' }).click()
  const scan = page.getByRole('dialog', { name: 'Escanear un ticket' })
  await scan.getByRole('button', { name: 'O pega el texto del ticket' }).click()
  await scan.getByLabel('Texto del ticket').fill(lines.join('\n'))
  await scan.getByRole('button', { name: 'Leer el texto' }).click()
  const review = page.getByRole('dialog', { name: 'Revisar el ticket' })
  await expect(review).toBeVisible()
  return review
}

// «PATATA NUEVA 5 KG 4,95X 2 9,90 A» leído como «92,90»: el caso real que motivó la revisión.
const POTATO_TICKET = ['LIDL SUPERMERCADOS S.A.U.', 'EUR', 'PATATA NUEVA 5 KG   4,95X   2   92,90 A', 'HUEVOS MEDIANOS M   2,84X   2   5,68 A',
  'TOTAL 15,58', 'Lidl Pay 15,58', 'FECHA: 28/10/26', 'HORA: 19:24:38']

test('un importe mal leído: se ve la discrepancia y se usa el calculado', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00+01:00'))
  await page.goto('/')
  const review = await pasteTicket(page, POTATO_TICKET)
  const status = review.getByTestId('ticket-check')
  // Con 9,90 propuesto la suma coincide, pero la línea aún no está confirmada.
  await expect(status).toHaveAttribute('data-status', 'pendiente')

  const check = review.getByRole('group', { name: 'Comprobar PATATA NUEVA 5 KG' })
  await expect(check).toContainText('Leído 92,90 €')
  await expect(check).toContainText('2 × 4,95 € = 9,90 €')
  await expect(check).toContainText('Sugerido: confírmalo')
  await expect(check).toContainText('Se explica por una cifra de más en el importe')
  // La línea de los huevos cuadra y no pide nada.
  await expect(review.getByRole('group', { name: 'Comprobar HUEVOS MEDIANOS M' })).toHaveCount(0)

  // Elegir la lectura del OCR deja la incoherencia a la vista.
  await check.getByRole('button', { name: 'Usar 92,90 € (leído)' }).click()
  await expect(check).toContainText('no coincide')
  await expect(check).toContainText('Pendiente')
  await expect(status).toHaveAttribute('data-status', 'no_cuadra')

  await check.getByRole('button', { name: 'Usar 9,90 €', exact: true }).click()
  await expect(check).toContainText('Confirmado')
  await expect(status).toHaveAttribute('data-status', 'cuadra')
  let saves = 0
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/despensa/tickets') saves++
  })
  // Dos activaciones en el mismo turno, antes de que React desactive el botón.
  await review.getByRole('button', { name: 'Guardar ticket' }).evaluate((button: HTMLButtonElement) => {
    button.click()
    button.click()
  })
  await expect(review).toBeHidden()
  expect(saves).toBe(1)
  await expect(page.getByText('Ticket guardado: 2 productos apuntados')).toBeVisible()
  // El precio que aprende la despensa sale de 9,90 € (4,95 € cada una), nunca de 92,90 €.
  await expect(item(page, 'Patata nueva 5 kg')).toContainText('4,95 €/ud')
})

test('«Dejar pendiente»: la línea se guarda en el ticket, pero no toca la despensa', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00+01:00'))
  await page.goto('/')
  const review = await pasteTicket(page, POTATO_TICKET)
  const check = review.getByRole('group', { name: 'Comprobar PATATA NUEVA 5 KG' })
  await check.getByRole('button', { name: 'Dejar pendiente' }).click()
  await expect(check.getByRole('button', { name: 'Quitar de pendientes' })).toHaveAttribute('aria-pressed', 'true')
  await expect(check).toContainText('no cambia la despensa')
  await review.getByRole('button', { name: 'Guardar ticket' }).click()
  const confirm = page.getByRole('dialog', { name: 'Guardar con advertencias' })
  await expect(confirm).toContainText('1 líneas quedarán pendientes y no actualizarán la despensa')
  await confirm.getByRole('button', { name: 'Guardar solo líneas fiables en la despensa' }).click()
  await expect(page.getByText('Ticket guardado: 1 producto apuntado')).toBeVisible()
  await expect(item(page, 'Patata nueva 5 kg')).toHaveCount(0)
  await expect(item(page, 'Huevos medianos M')).toBeVisible()

  // En el ticket guardado se conservan la línea, su estado y lo que leyó el OCR.
  const recent = await recentTickets(page)
  await recent.getByRole('button', { name: /Lidl · 28\/10\/2026/ }).click()
  const detail = page.getByRole('dialog', { name: 'Lidl · 28/10/2026' })
  await expect(detail).toContainText('pendiente: no actualiza la despensa')
  await expect(detail).toContainText('Leído por el OCR: 92,90 € · calculado: 9,90 €')
})

test('una fecha a medio escribir en «Editar datos del ticket» no tira la app, y la buena se guarda', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00+01:00'))
  await page.goto('/')
  const review = await pasteTicket(page, POTATO_TICKET)
  const summary = review.getByRole('region', { name: 'Resumen del ticket' })
  await expect(summary).toContainText('Lidl · 28/10/2026 · 19:24')
  await review.getByText('Editar datos del ticket', { exact: true }).click()
  const date = review.getByLabel('Fecha de la compra')
  // Al escribir el año cifra a cifra, el selector de fecha pasa por «0002-10-28»; y se puede vaciar.
  await date.fill('0002-10-28')
  await expect(summary).toContainText('Lidl · 19:24')
  await date.fill('')
  await expect(summary).toContainText('Lidl · 19:24')
  await date.fill('2026-10-27')
  await expect(summary).toContainText('Lidl · 27/10/2026 · 19:24')

  await review.getByRole('group', { name: 'Comprobar PATATA NUEVA 5 KG' }).getByRole('button', { name: 'Usar 9,90 €', exact: true }).click()
  await review.getByRole('button', { name: 'Guardar ticket' }).click()
  await expect(review).toBeHidden()
  await expect(await recentTickets(page)).toContainText('Lidl · 27/10/2026')
})

/** «Últimas compras» va plegado al final de la Despensa, con el resumen y el presupuesto (UX-05): lo abre si hace falta. */
async function recentTickets(page: Page) {
  const summary = page.getByText(/^(Últimas compras, resumen|Resumen) y presupuesto$/)
  if (!(await summary.evaluate((el) => (el.parentElement as HTMLDetailsElement).open))) await summary.click()
  return page.getByRole('region', { name: 'Últimas compras' })
}

/** Un ticket guardado directamente por la API (sin leer ninguna imagen). */
async function saveTicket(request: APIRequestContext, date: string, lines: { name: string; product: string; cents: number; quantity?: number; frequency: string }[]) {
  const response = await request.post('/api/despensa/tickets', {
    data: {
      store: 'lidl',
      storeName: 'Lidl',
      address: '',
      date,
      time: '19:00',
      totalCents: lines.reduce((sum, line) => sum + line.cents, 0),
      lines: lines.map((line) => ({
        rawName: line.name,
        quantity: line.quantity ?? 1,
        unitPriceCents: null,
        amountCents: line.cents,
        discountCents: 0,
        weightKg: null,
        pricePerKgCents: null,
        taxCode: 'A',
        occasional: false,
      })),
      decisions: Object.fromEntries(lines.map((line) => [line.name, { kind: 'new', name: line.product, ownerId: null, frequency: line.frequency }])),
    },
  })
  expect(response.status()).toBe(201)
}

test('días después: qué toca revisar, «Queda», «Se acabó» y la lista de la compra', async ({ page, request }) => {
  await saveTicket(request, '2026-10-20', [
    { name: 'LECHE ENTERA', product: 'Leche entera', cents: 200, quantity: 2, frequency: 'semanal' },
    { name: 'PAN BARRA', product: 'Pan de barra', cents: 96, frequency: 'semanal' },
    { name: 'DETERGENTE', product: 'Detergente', cents: 499, frequency: 'mensual' },
  ])
  // Nueve días después: lo semanal probablemente se acabó; el detergente, no.
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00+01:00'))
  await page.goto('/')

  const toReview = page.getByRole('region', { name: /Para revisar/ })
  await expect(toReview.getByRole('heading', { name: 'Para revisar (2)' })).toBeVisible()
  await expect(toReview).toContainText('Leche entera')
  await expect(toReview).toContainText('Pan de barra')
  await expect(toReview).not.toContainText('Detergente')
  await expect(item(page, 'Detergente')).toContainText('Comprado hace 9 días en Lidl')
  await expect(page.getByRole('button', { name: 'Lista de la compra (2)' })).toBeVisible()

  await toReview.getByRole('button', { name: 'Queda Leche entera' }).click()
  await expect(page.getByText('Leche entera: queda. Te avisará más adelante.')).toBeVisible()
  await expect(toReview.getByRole('heading', { name: 'Para revisar (1)' })).toBeVisible()

  await toReview.getByRole('button', { name: 'Se acabó Pan de barra' }).click()
  await expect(page.getByText('Pan de barra: se acabó. Está en la lista de la compra.')).toBeVisible()
  await expect(page.getByRole('heading', { name: /Para revisar/ })).toHaveCount(0)
  await expect(item(page, 'Pan de barra').locator('.chip')).toHaveText('Se acabó')
  await expect(item(page, 'Leche entera').locator('.chip')).toHaveCount(0)

  await page.getByRole('button', { name: 'Lista de la compra (1)' }).click()
  const list = page.getByRole('dialog', { name: 'Lista de la compra' })
  await expect(list.getByLabel('Texto de la lista')).toHaveValue(/\*Compartido\*\n• Pan de barra — 1 ud\n\nTotal estimado: 0,96 €$/)
  await list.getByRole('button', { name: 'Marcar todo como comprado' }).click()
  await expect(list).toBeHidden()
  await expect(page.getByText('1 producto comprado')).toBeVisible()
  await expect(item(page, 'Pan de barra')).toContainText('Comprado hoy')
  await expect(page.getByRole('button', { name: 'Lista de la compra', exact: true })).toBeVisible()

  // Deshacer la compra la vuelve a poner en la lista, también en el servidor.
  await page.locator('.toast', { hasText: '1 producto comprado' }).getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByText('Compra deshecha')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Lista de la compra (1)' })).toBeVisible()
  await expect(item(page, 'Pan de barra')).toContainText('Comprado hace 9 días en Lidl')
})

test('repaso de la semana: «Hoy no», un producto cada vez, volver atrás y la lista hecha', async ({ page, request }) => {
  await saveTicket(request, '2026-10-20', [
    { name: 'LECHE ENTERA', product: 'Leche entera', cents: 200, quantity: 2, frequency: 'semanal' },
    { name: 'PAN BARRA', product: 'Pan de barra', cents: 96, frequency: 'semanal' },
    { name: 'DETERGENTE', product: 'Detergente', cents: 499, frequency: 'mensual' },
  ])
  const rice = await request.post('/api/despensa/productos', {
    data: { name: 'Arroz', ownerId: null, unit: 'kg', tracking: 'cantidad', quantity: 1, target: 2, frequency: 'mensual', priceCents: 120, notes: '' },
  })
  expect(rice.status()).toBe(201)
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00+01:00'))
  await page.goto('/')

  // Nunca se ha hecho y la primera compra fue hace 9 días: toca. «Hoy no» lo deja en una línea, también al recargar.
  await expect(page.getByRole('heading', { name: 'Toca el repaso de la semana' })).toBeVisible()
  await page.getByRole('button', { name: 'Hoy no' }).click()
  await expect(page.getByRole('heading', { name: 'Toca el repaso de la semana' })).toHaveCount(0)
  await expect(page.getByText('Repaso de la semana: te avisará cada 7 días.')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Repaso de la semana: te avisará cada 7 días.')).toBeVisible()

  await page.getByRole('button', { name: 'Repasar ahora' }).click()
  const review = page.getByRole('dialog', { name: 'Repaso de la semana' })
  // Lo semanal comprado hace 9 días y lo que se cuenta; el detergente (cada mes) todavía no hace falta mirarlo.
  await expect(review.getByText('1 de 3')).toBeVisible()
  await expect(review.getByRole('heading', { name: 'Leche entera' })).toBeFocused()
  await review.getByRole('button', { name: 'Queda poco', exact: true }).click()

  await expect(review.getByRole('heading', { name: 'Pan de barra' })).toBeVisible()
  await review.getByRole('button', { name: 'Se acabó', exact: true }).click()
  // Equivocado: atrás, se ve lo que se había contestado, y se cambia por «Queda».
  await expect(review.getByRole('heading', { name: 'Arroz' })).toBeVisible()
  await review.getByRole('button', { name: 'Atrás' }).click()
  await expect(review.getByRole('button', { name: 'Se acabó', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await review.getByRole('button', { name: 'Queda', exact: true }).click()

  // Lo que se cuenta se ajusta con − y + al momento.
  await review.getByRole('button', { name: 'Añadir 0,5 kg a Arroz' }).click()
  await expect(review.locator('.stepper__value')).toHaveText('1,5 kg')
  await review.getByRole('button', { name: 'Terminar' }).click()

  await expect(review.getByRole('heading', { name: 'Repaso hecho' })).toBeVisible()
  await expect(review).toContainText('Has repasado 3 productos; 1 ha pasado a la lista.')
  await expect(review).toContainText('La lista de la compra tiene 2 productos.')
  await review.getByRole('button', { name: 'Ver la lista de la compra' }).click()
  const list = page.getByRole('dialog', { name: 'Lista de la compra' })
  await expect(list.getByLabel('Texto de la lista')).toHaveValue(/\*Compartido\*\n• Leche entera — 2 ud\n• Arroz — 0,5 kg\n\nTotal estimado: 2,60 €$/)
  await list.getByRole('button', { name: 'Cerrar', exact: true }).last().click()
  await expect(list).toBeHidden()

  // Queda apuntado en el servidor: hasta dentro de una semana no vuelve a avisar.
  await expect(page.getByText('Último repaso: hoy.')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Último repaso: hoy.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Toca el repaso de la semana' })).toHaveCount(0)
  await expect(item(page, 'Leche entera').locator('.chip')).toHaveText('Queda poco')
  // El «Se acabó» del pan se sustituyó por «Queda»: no está en la lista ni cuenta como lo que duró.
  await expect(item(page, 'Pan de barra').locator('.chip')).toHaveCount(0)
  await expect(item(page, 'Pan de barra')).toContainText('Comprado hace 9 días en Lidl')
  await expect(item(page, 'Pan de barra')).not.toContainText('suele durar')
  await expect(page.getByRole('button', { name: 'Lista de la compra (2)' })).toBeVisible()
})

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
  // La misma foto de 6000 × 4000 (24 MP) con el ticket de ejemplo de lado que en la prueba de la Despensa.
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
