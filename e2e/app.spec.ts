import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from './test.ts'
import { DEFAULT_CATEGORIES } from '../shared/finance/categories.ts'
import type { FinanceData, Movement } from '../shared/finance/types.ts'
import { resetDatabase, signIn } from './auth.ts'

/**
 * Comprobaciones pedidas, hechas como lo haría una persona: con la interfaz y
 * en un navegador real. Los datos van a la base MySQL del servidor de pruebas
 * (cuentas_test_e2e_dotnet, ver playwright.dotnet.config.ts), que se vacía antes de cada prueba.
 *
 * Son pruebas de las funciones financieras: el navegador inicia sesión con el
 * código antes de cada una (las de la pantalla de entrada están en acceso.spec.ts).
 */

test.beforeEach(async ({ request, page }) => {
  await resetDatabase(request)
  await signIn(page.request)
})

/** Importe de una fila de la cuenta del resumen ("Gastos pagados", "Resultado previsto"…). */
function ledgerValue(page: Page, label: string): Locator {
  return page.locator('.ledger__row', { has: page.locator('.ledger__label', { hasText: label }) }).locator('dd')
}

/** Abre el formulario de nuevo movimiento (botón lateral en escritorio, botón flotante en móvil). */
async function openNewMovement(page: Page) {
  await page.getByRole('button', { name: 'Añadir movimiento' }).click()
  await expect(page.getByRole('dialog', { name: 'Nuevo movimiento' })).toBeVisible()
}

async function addExpense(page: Page, { amount, concept, category, pending = false }: { amount: string; concept: string; category: string; pending?: boolean }) {
  await openNewMovement(page)
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Importe').fill(amount)
  await dialog.getByLabel('Concepto').fill(concept)
  await dialog.getByLabel('Categoría').selectOption({ label: category })
  if (pending) {
    // El estado va plegado en «Más opciones».
    await dialog.getByText('Más opciones', { exact: true }).click()
    await dialog.getByRole('radio', { name: 'Pendiente' }).check()
  }
  await dialog.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(dialog).toBeHidden()
}

/** Número de movimientos guardados en la base de datos (lo que hay de verdad en el servidor). */
async function storedMovements(page: Page): Promise<number> {
  const response = await page.request.get('/api/data')
  const body = (await response.json()) as { data: FinanceData }
  return body.data.movements.length
}

/** Lo que dejaba guardado en el navegador (IndexedDB) la versión anterior de la app. */
function seedBrowserStorage(page: Page, data: FinanceData): Promise<void> {
  return page.evaluate(
    (data) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('cuentas-claras', 1)
        request.onupgradeneeded = () => {
          const db = request.result
          db.createObjectStore('categories', { keyPath: 'id' })
          const movements = db.createObjectStore('movements', { keyPath: 'id' })
          movements.createIndex('byRecurring', 'recurringId')
          movements.createIndex('byOccurrence', ['recurringId', 'occurrenceDate'], { unique: true })
          db.createObjectStore('recurring', { keyPath: 'id' })
          db.createObjectStore('meta', { keyPath: 'key' })
        }
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction(['categories', 'movements', 'recurring'], 'readwrite')
          for (const category of data.categories) tx.objectStore('categories').put(category)
          for (const movement of data.movements) tx.objectStore('movements').put(movement)
          for (const rule of data.recurring) tx.objectStore('recurring').put(rule)
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    data,
  )
}

/** Número de movimientos que siguen guardados en el navegador (IndexedDB). */
function browserStoredMovements(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const request = indexedDB.open('cuentas-claras')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const count = db.transaction('movements').objectStore('movements').count()
          count.onsuccess = () => {
            resolve(count.result)
            db.close()
          }
          count.onerror = () => reject(count.error)
        }
      }),
  )
}

test('empieza vacía y explica cómo añadir el primer movimiento', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Empieza apuntando tu primer gasto' })).toBeVisible()
  await expect(ledgerValue(page, 'Gastos pagados')).toHaveText('0,00 €')
  await page.goto('/#movimientos')
  await expect(page.getByRole('heading', { name: 'Todavía no has apuntado ningún movimiento' })).toBeVisible()
  expect(await storedMovements(page)).toBe(0)
})

test('registra un gasto en pocos pasos y se conserva después de recargar', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Añadir un gasto' }).click()
  const dialog = page.getByRole('dialog', { name: 'Nuevo movimiento' })
  // El importe recibe el foco directamente.
  await expect(dialog.getByLabel('Importe')).toBeFocused()
  await page.keyboard.type('12,50')
  await dialog.getByLabel('Concepto').fill('Panadería')
  await dialog.getByLabel('Categoría').selectOption({ label: 'Alimentación › Supermercado' })
  await dialog.getByRole('button', { name: 'Guardar gasto' }).click()

  await expect(page.getByText('Gasto guardado')).toBeVisible()
  await expect(ledgerValue(page, 'Gastos pagados')).toHaveText('12,50 €')

  await page.reload()
  await expect(ledgerValue(page, 'Gastos pagados')).toHaveText('12,50 €')
  await page.goto('/#movimientos')
  await expect(page.getByRole('button', { name: /Panadería/ })).toBeVisible()
})

test('un gasto en tres toques: Intro al concepto, la categoría habitual en un botón y «Guardar y añadir otro»', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-28T12:00:00+01:00'))
  await page.goto('/')
  await addExpense(page, { amount: '3,10', concept: 'Mercadona', category: 'Alimentación › Supermercado' })
  // «n» abre el diálogo (fuera de un campo).
  await page.keyboard.press('n')
  const dialog = page.getByRole('dialog', { name: 'Nuevo movimiento' })
  const amount = dialog.getByLabel('Importe')
  await expect(amount).toBeFocused()
  await page.keyboard.type('12,50')
  // Cambiar a ingreso y volver, con el ratón, no le quita el foco al importe.
  await dialog.getByRole('radio', { name: 'Ingreso' }).click()
  await expect(amount).toBeFocused()
  await dialog.getByRole('radio', { name: 'Gasto' }).click()
  await expect(amount).toBeFocused()
  // Intro pasa al concepto; «Merc» ya propone la categoría de «Mercadona».
  await page.keyboard.press('Enter')
  await expect(dialog.getByLabel('Concepto')).toBeFocused()
  await page.keyboard.type('Merc')
  await expect(dialog.getByLabel('Categoría')).toHaveValue(/./)
  const usual = dialog.getByRole('group', { name: 'Más usadas' })
  await expect(usual.getByRole('button', { name: 'Supermercado' })).toHaveAttribute('aria-pressed', 'true')
  // «Hoy» y «Ayer» junto a la fecha; una fecha futura propone «Pendiente».
  await dialog.getByRole('button', { name: 'Ayer', exact: true }).click()
  await expect(dialog.getByLabel('Fecha de pago')).toHaveValue('2026-10-27')
  await dialog.getByLabel('Fecha de pago').fill('2026-11-05')
  await dialog.getByRole('button', { name: 'Marcar como pendiente' }).click()
  await expect(dialog.getByRole('radio', { name: 'Pendiente' })).toBeChecked()
  await expect(dialog.getByLabel('Fecha prevista o de vencimiento')).toHaveValue('2026-11-05')
  await dialog.getByRole('radio', { name: 'Pagado' }).check()
  await dialog.getByRole('button', { name: 'Hoy', exact: true }).click()
  // «Guardar y añadir otro»: se guarda y el diálogo sigue, vacío y con el foco en el importe.
  await dialog.getByRole('button', { name: 'Guardar y añadir otro' }).click()
  await expect(page.getByText('Gasto guardado').last()).toBeVisible()
  await expect(dialog).toBeVisible()
  await expect(amount).toHaveValue('')
  await expect(amount).toBeFocused()
  await page.keyboard.type('2')
  await dialog.getByLabel('Concepto').fill('Pan')
  await usual.getByRole('button', { name: 'Supermercado' }).click()
  await dialog.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(dialog).toBeHidden()
  expect(await storedMovements(page)).toBe(3)
})

test('con el teclado: «Saltar al contenido», la tecla «n», Escape devuelve el foco y cada parada se ve', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.ledger')).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Saltar al contenido' })).toBeFocused()
  await page.keyboard.press('Enter')
  const main = page.getByRole('main')
  await expect(main).toBeFocused()

  // «n» abre «Nuevo movimiento» con el foco en el importe; Escape la cierra y el foco vuelve adonde estaba.
  await page.keyboard.press('n')
  const dialog = page.getByRole('dialog', { name: 'Nuevo movimiento' })
  await expect(dialog.getByLabel('Importe')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(main).toBeFocused()

  // Cada parada del tabulador tiene un contorno visible (:focus-visible).
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('Tab')
    const focused = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement
      const style = getComputedStyle(element)
      return { what: `${element.tagName} ${element.textContent?.trim().slice(0, 30)}`, outline: style.outlineStyle, width: parseFloat(style.outlineWidth) }
    })
    expect(focused.outline, focused.what).not.toBe('none')
    expect(focused.width, focused.what).toBeGreaterThanOrEqual(2)
  }
})

test('valida los campos obligatorios', async ({ page }) => {
  await page.goto('/')
  await openNewMovement(page)
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(dialog.getByText('Escribe el importe.')).toBeVisible()
  await expect(dialog.getByText(/Escribe un concepto/)).toBeVisible()
  await expect(dialog.getByText('Elige una categoría.')).toBeVisible()
  await expect(dialog.getByLabel('Importe')).toBeFocused()
  await expect(dialog.getByLabel('Importe')).toHaveAttribute('aria-invalid', 'true')
  expect(await storedMovements(page)).toBe(0)
})

test('una fecha prevista a medio escribir no cierra la ventana al pasar el gasto a pagado', async ({ page }) => {
  await page.goto('/')
  await openNewMovement(page)
  const dialog = page.getByRole('dialog', { name: 'Nuevo movimiento' })
  await dialog.getByText('Más opciones', { exact: true }).click()
  await dialog.getByRole('radio', { name: 'Pendiente' }).check()
  // Al escribir el año cifra a cifra, el selector de fecha pasa por «0002-…».
  await dialog.getByLabel('Fecha prevista o de vencimiento').fill('0002-11-30')
  await dialog.getByRole('radio', { name: 'Pagado' }).check()
  await expect(dialog.getByLabel('Fecha de pago')).toBeVisible()
  await expect(dialog.getByText(/Vencimiento previsto/)).toHaveCount(0)
  await dialog.getByRole('radio', { name: 'Pendiente' }).check()
  await dialog.getByLabel('Fecha prevista o de vencimiento').fill('2026-11-30')
  await dialog.getByRole('radio', { name: 'Pagado' }).check()
  await expect(dialog.getByText('Vencimiento previsto: 30/11/2026.')).toBeVisible()
})

test('si se guarda pero la pantalla no se puede recargar, avisa y no hay que repetirlo', async ({ page }) => {
  await page.goto('/')
  let failNextReload = false
  // La relectura de después de guardar falla una vez (por ejemplo, un corte de red justo después).
  await page.route('**/api/data', async (route) => {
    if (route.request().method() === 'GET' && failNextReload) {
      failNextReload = false
      await route.abort('failed')
      return
    }
    await route.fallback()
  })
  await openNewMovement(page)
  const dialog = page.getByRole('dialog', { name: 'Nuevo movimiento' })
  await dialog.getByLabel('Importe').fill('12,50')
  await dialog.getByLabel('Concepto').fill('Panadería')
  await dialog.getByLabel('Categoría').selectOption({ label: 'Alimentación › Supermercado' })
  failNextReload = true
  await dialog.getByRole('button', { name: 'Guardar gasto' }).click()
  // Se guardó: el diálogo se cierra y avisa de que la pantalla no está al día, sin pedir que se repita.
  await expect(dialog).toBeHidden()
  await expect(page.getByText(/Se ha guardado, pero la pantalla no se ha podido actualizar\. No hace falta repetirlo/)).toBeVisible()
  expect(await storedMovements(page)).toBe(1)
  await page.reload()
  await expect(ledgerValue(page, 'Gastos pagados')).toHaveText('12,50 €')
})

test('si se pierde la respuesta del guardado, reintentar no duplica el movimiento', async ({ page }) => {
  await page.goto('/')
  let loseNextResponse = true
  // El servidor recibe y guarda el alta, pero la respuesta no llega al navegador.
  await page.route('**/api/movements/*', async (route) => {
    if (route.request().method() === 'PUT' && loseNextResponse) {
      loseNextResponse = false
      await route.fetch()
      await route.abort('failed')
      return
    }
    await route.fallback()
  })
  await openNewMovement(page)
  const dialog = page.getByRole('dialog', { name: 'Nuevo movimiento' })
  await dialog.getByLabel('Importe').fill('8')
  await dialog.getByLabel('Concepto').fill('Fruta')
  await dialog.getByLabel('Categoría').selectOption({ label: 'Alimentación › Supermercado' })
  await dialog.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(dialog.getByRole('alert')).toContainText('No se puede conectar con el servidor de Cuentas claras.')
  expect(await storedMovements(page)).toBe(1)
  // Reintentar desde el mismo diálogo envía el mismo movimiento (mismo id): sigue habiendo uno.
  await dialog.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Gasto guardado')).toBeVisible()
  expect(await storedMovements(page)).toBe(1)
  await expect(ledgerValue(page, 'Gastos pagados')).toHaveText('8,00 €')
})

test('mientras guarda, la acción principal no cambia de ancho', async ({ page }) => {
  await page.goto('/')
  // El servidor tarda en contestar: el botón se queda «ocupado» hasta que se suelta la petición.
  let soltar: () => void = () => {}
  const respuesta = new Promise<void>((resolve) => { soltar = resolve })
  await page.route('**/api/movements/*', async (route) => {
    if (route.request().method() === 'PUT') await respuesta
    await route.fallback()
  })
  await openNewMovement(page)
  const dialog = page.getByRole('dialog', { name: 'Nuevo movimiento' })
  await dialog.getByLabel('Importe').fill('3,20')
  await dialog.getByLabel('Concepto').fill('Pan')
  await dialog.getByLabel('Categoría').selectOption({ label: 'Alimentación › Supermercado' })
  const guardar = dialog.getByRole('button', { name: 'Guardar gasto' })
  // El ancho de maqueta (sin la escala de la pulsación): el que movería a los botones de al lado.
  const ancho = () => guardar.evaluate((element) => (element as HTMLElement).offsetWidth)
  const antes = await ancho()
  await guardar.click()
  await expect(guardar).toHaveAttribute('aria-busy', 'true')
  const durante = await ancho()
  expect(Math.abs(durante - antes), `ancho antes ${antes} y mientras guarda ${durante}`).toBeLessThanOrEqual(0.5)
  soltar()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Gasto guardado')).toBeVisible()
})

/** Espera a que acaben las transiciones de un elemento (las animaciones infinitas no cuentan). */
async function sinTransiciones(boton: Locator) {
  await boton.evaluate((element) => Promise.all(element.getAnimations({ subtree: true })
    .filter((animacion) => animacion.effect?.getTiming().iterations !== Infinity)
    .map((animacion) => animacion.finished)))
}

/** Pone el puntero encima de un botón y devuelve lo que se lee en reposo (ya sin transiciones) y mientras se mantiene pulsado. */
async function pulsarYMantener<T>(page: Page, boton: Locator, leer: (element: HTMLElement) => T): Promise<{ reposo: T; pulsado: T }> {
  const caja = await boton.boundingBox()
  if (!caja) throw new Error('No se ve el botón')
  await page.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2)
  await sinTransiciones(boton)
  const reposo = await boton.evaluate(leer)
  await page.mouse.down()
  const pulsado = await boton.evaluate(leer)
  await page.mouse.up()
  return { reposo, pulsado }
}

test('con movimiento reducido, pulsar no mueve los botones', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const anadir = page.getByRole('button', { name: 'Añadir movimiento' })
  const { reposo, pulsado } = await pulsarYMantener(page, anadir, (element) => {
    const calculado = getComputedStyle(element)
    return { transform: calculado.transform, transicion: calculado.transitionDuration, tinte: calculado.getPropertyValue('--action') }
  })
  // Está pulsado de verdad: cambia el tinte (solo eso).
  expect(pulsado.tinte, 'el tinte al pulsar').not.toBe(reposo.tinte)
  expect(pulsado.transform).toBe('none')
  expect(pulsado.transicion.split(',').every((duracion) => parseFloat(duracion) === 0), pulsado.transicion).toBe(true)
})

test('al pulsar, la acción principal se tiñe hacia el color de su texto', async ({ page }) => {
  await page.goto('/')
  const tinte = (element: HTMLElement) => getComputedStyle(element).getPropertyValue('--action')
  // «Añadir movimiento» (el botón flotante en el móvil) y una acción principal de un diálogo.
  const anadir = await pulsarYMantener(page, page.getByRole('button', { name: 'Añadir movimiento' }), tinte)
  expect(anadir.pulsado, 'el tinte de «Añadir movimiento»').not.toBe(anadir.reposo)
  await expect(page.getByRole('dialog', { name: 'Nuevo movimiento' })).toBeVisible()
  const guardar = await pulsarYMantener(page, page.getByRole('dialog').getByRole('button', { name: 'Guardar gasto' }), tinte)
  expect(guardar.pulsado, 'el tinte de «Guardar gasto»').not.toBe(guardar.reposo)
})

test('al pasar el ratón, la acción principal no pinta fondo fuera de su silueta', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Sin ratón no hay «pasar por encima»')
  await page.goto('/')
  const anadir = page.getByRole('button', { name: 'Añadir movimiento' })
  await anadir.hover()
  await sinTransiciones(anadir)
  // La silueta con chaflán la dibuja ::before; el botón no puede tener fondo propio o asoma por las esquinas.
  expect(await anadir.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
})

test('un chip de «Más usadas» ya elegido conserva el contraste al pulsarlo', async ({ page }) => {
  await page.goto('/')
  await addExpense(page, { amount: '3,10', concept: 'Mercadona', category: 'Alimentación › Supermercado' })
  await openNewMovement(page)
  const dialog = page.getByRole('dialog', { name: 'Nuevo movimiento' })
  await dialog.getByLabel('Concepto').fill('Merc')
  const chip = dialog.getByRole('group', { name: 'Más usadas' }).getByRole('button', { name: 'Supermercado' })
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  const { pulsado } = await pulsarYMantener(page, chip, (element) => {
    // Texto contra el relleno de la etiqueta (::after), pasados a sRGB con un lienzo.
    const lienzo = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    if (!lienzo) throw new Error('Sin lienzo')
    const rgb = (color: string) => {
      lienzo.clearRect(0, 0, 1, 1)
      lienzo.fillStyle = color
      lienzo.fillRect(0, 0, 1, 1)
      return [...lienzo.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((v) => v / 255)
    }
    const luz = (color: string) => {
      const [r, g, b] = rgb(color).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const [a, b] = [luz(getComputedStyle(element).color), luz(getComputedStyle(element, '::after').backgroundColor)].sort((x, y) => y - x)
    return (a + 0.05) / (b + 0.05)
  })
  expect(pulsado, 'contraste del texto del chip pulsado').toBeGreaterThanOrEqual(4.5)
})

/** Las categorías guardadas en el servidor (no lo que pinta la página). */
async function storedCategories(page: Page): Promise<FinanceData['categories']> {
  const response = await page.request.get('/api/data')
  return ((await response.json()) as { data: FinanceData }).data.categories
}

test('crea, renombra y elimina categorías, y se guardan en el servidor', async ({ page }) => {
  await page.goto('/#ajustes')
  const section = page.getByRole('region', { name: 'Categorías' })
  await section.getByRole('button', { name: 'Añadir categoría' }).click()
  await section.getByLabel('Nueva categoría de gastos').fill('Mascotas')
  await section.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByText('Categoría añadida')).toBeVisible()
  await section.getByRole('button', { name: 'Añadir subcategoría a Mascotas' }).click()
  await section.getByLabel('Nueva subcategoría de Mascotas').fill('Veterinario')
  await section.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByText('Subcategoría añadida')).toBeVisible()
  await section.getByRole('button', { name: 'Renombrar Mascotas', exact: true }).click()
  await section.getByLabel('Nuevo nombre para «Mascotas»').fill('Animales')
  await section.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByText('Categoría renombrada')).toBeVisible()

  // Siguen ahí al recargar: los guardó el servidor.
  await page.reload()
  await expect(section.getByRole('button', { name: 'Renombrar Animales › Veterinario' })).toBeVisible()
  const parent = (await storedCategories(page)).find((category) => category.name === 'Animales')
  expect(parent).toMatchObject({ type: 'gasto', parentId: null, budgetCents: null })
  expect((await storedCategories(page)).find((category) => category.name === 'Veterinario')?.parentId).toBe(parent?.id)

  // Sin movimientos se elimina con sus subcategorías, sin pedir destino.
  await section.getByRole('button', { name: 'Eliminar Animales', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Eliminar «Animales»' })
  await expect(dialog).toContainText('También se eliminarán sus subcategorías: Veterinario.')
  await expect(dialog).toContainText('No tiene movimientos.')
  await dialog.getByRole('button', { name: 'Eliminar categoría' }).click()
  await expect(page.getByText('Categoría «Animales» eliminada')).toBeVisible()
  await page.reload()
  await expect(section.getByRole('button', { name: 'Renombrar Ocio' })).toBeVisible()
  await expect(section.getByText('Animales')).toHaveCount(0)
  const names = (await storedCategories(page)).map((category) => category.name)
  expect(names).not.toContain('Animales')
  expect(names).not.toContain('Veterinario')
  expect(names).toHaveLength(DEFAULT_CATEGORIES.length)
})

test('eliminar una categoría con movimientos los pasa a la que se elija', async ({ page }) => {
  await page.goto('/')
  await addExpense(page, { amount: '12,00', concept: 'Entradas de cine', category: 'Ocio' })
  await page.goto('/#ajustes')
  const section = page.getByRole('region', { name: 'Categorías' })
  await section.getByRole('button', { name: 'Eliminar Ocio', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Eliminar «Ocio»' })
  await expect(dialog).toContainText('Tiene 1 movimiento. Elige a qué categoría pasan:')
  await dialog.getByLabel('Pasar a').selectOption({ label: 'Otros' })
  await dialog.getByRole('button', { name: 'Eliminar categoría' }).click()
  await expect(page.getByText('Categoría «Ocio» eliminada')).toBeVisible()

  await page.reload()
  const response = await page.request.get('/api/data')
  const { data } = (await response.json()) as { data: FinanceData }
  expect(data.categories.map((category) => category.id)).not.toContain('g-ocio')
  expect(data.movements).toHaveLength(1)
  expect(data.movements[0]).toMatchObject({ concept: 'Entradas de cine', categoryId: 'g-otros' })
})

test('editar o eliminar un movimiento actualiza los totales', async ({ page }) => {
  await page.goto('/')
  await addExpense(page, { amount: '10', concept: 'Café', category: 'Ocio' })
  await addExpense(page, { amount: '20,40', concept: 'Gasolina', category: 'Coche › Combustible' })
  await expect(ledgerValue(page, 'Gastos pagados')).toHaveText('30,40 €')

  await page.goto('/#movimientos')
  await page.getByRole('button', { name: /Café/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Editar movimiento' })
  await dialog.getByLabel('Importe').fill('15,00')
  await dialog.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(dialog).toBeHidden()

  await page.getByRole('button', { name: /Gasolina/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Eliminar' }).click()
  await page.getByRole('dialog', { name: 'Eliminar movimiento' }).getByRole('button', { name: 'Eliminar movimiento' }).click()
  await expect(page.getByText('Movimiento eliminado')).toBeVisible()

  await page.goto('/#resumen')
  await expect(ledgerValue(page, 'Gastos pagados')).toHaveText('15,00 €')
  expect(await storedMovements(page)).toBe(1)
})

test('marcar un pago pendiente como pagado no duplica el gasto', async ({ page }) => {
  await page.goto('/')
  // Pendiente con vencimiento hoy (la fecha prevista por defecto).
  await addExpense(page, { amount: '80', concept: 'Recibo del gas', category: 'Vivienda › Gas', pending: true })
  await expect(ledgerValue(page, 'Gastos pagados')).toHaveText('0,00 €')
  await expect(ledgerValue(page, 'Pagos pendientes del mes')).toHaveText('80,00 €')
  await expect(ledgerValue(page, 'Resultado previsto')).toHaveText('−80,00 €')

  await page.getByRole('button', { name: /Marcar pagado: Recibo del gas/ }).click()
  await page.getByRole('dialog', { name: 'Confirmar pago' }).getByRole('button', { name: 'Marcar como pagado' }).click()
  await expect(page.getByText('Pago confirmado')).toBeVisible()

  await expect(ledgerValue(page, 'Gastos pagados')).toHaveText('80,00 €')
  await expect(ledgerValue(page, 'Pagos pendientes del mes')).toHaveText('0,00 €')
  await expect(ledgerValue(page, 'Resultado previsto')).toHaveText('−80,00 €')
  expect(await storedMovements(page)).toBe(1)
})

test('en el móvil: cinco pestañas enteras, «N vencidos» lleva a lo pendiente, los avisos abajo y Presupuestos desde el Resumen', async ({ page, isMobile }) => {
  await page.clock.setFixedTime(new Date('2026-10-28T12:00:00+01:00'))
  await page.goto('/')
  // Un pago vencido: pendiente, con la fecha prevista de hace una semana.
  await openNewMovement(page)
  const dialog = page.getByRole('dialog', { name: 'Nuevo movimiento' })
  await dialog.getByLabel('Importe').fill('80')
  await dialog.getByLabel('Concepto').fill('Recibo del gas')
  await dialog.getByLabel('Categoría').selectOption({ label: 'Vivienda › Gas' })
  await dialog.getByText('Más opciones', { exact: true }).click()
  await dialog.getByRole('radio', { name: 'Pendiente' }).check()
  await dialog.getByLabel('Fecha prevista o de vencimiento').fill('2026-10-21')
  await dialog.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(dialog).toBeHidden()

  const nav = page.getByRole('navigation', { name: 'Secciones' })
  const overdue = page.getByText('1 vencido', { exact: true })
  if (!isMobile) {
    // En el escritorio siguen las seis secciones, y lo pendiente ya se ve arriba a la derecha.
    await expect(nav.getByRole('link')).toHaveCount(6)
    await expect(overdue).toBeHidden()
    return
  }

  // El aviso sale abajo, encima del botón «Añadir».
  const toast = page.locator('.toast', { hasText: 'Gasto guardado' })
  await expect(toast).toBeVisible()
  const toastBox = (await toast.boundingBox())!
  const fabBox = (await page.locator('.fab').boundingBox())!
  expect(toastBox.y).toBeGreaterThan(page.viewportSize()!.height / 2)
  expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(fabBox.y)

  // Cinco pestañas con letra de 12 px, sin partir palabras ni salirse, también en un móvil de 360 px.
  for (const width of [412, 360]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(nav.getByRole('link')).toHaveText(['Resumen', 'Movimientos', 'Recurrentes', 'Compras', 'Ajustes'])
    for (const link of await nav.getByRole('link').all()) {
      await expect(link).toHaveCSS('font-size', '12px')
      expect(await link.evaluate((el) => el.scrollWidth <= el.clientWidth && el.querySelector('span')!.getClientRects().length === 1)).toBe(true)
    }
  }

  // «1 vencido», arriba, lleva a lo pendiente.
  await expect(overdue).toBeVisible()
  await page.getByRole('button', { name: 'Ver los vencidos' }).click()
  await expect(page.getByRole('heading', { name: '¿Qué pagos tengo pendientes?' })).toBeFocused()

  // Presupuestos, desde su bloque del Resumen; mientras, «Resumen» sigue resaltado.
  await page.getByRole('region', { name: 'Presupuestos' }).getByRole('link', { name: 'Fijar presupuestos' }).click()
  await expect(page.getByRole('heading', { name: 'Presupuestos', level: 1 })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Resumen' })).toHaveClass(/nav__link--within/)
})

test('«Deshacer» tras marcar un pago lo deja pendiente como estaba', async ({ page }) => {
  await page.goto('/')
  await addExpense(page, { amount: '80', concept: 'Recibo del gas', category: 'Vivienda › Gas', pending: true })
  await page.getByRole('button', { name: /Marcar pagado: Recibo del gas/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Confirmar pago' })
  await dialog.getByLabel('Importe pagado').fill('82,40')
  await dialog.getByRole('button', { name: 'Marcar como pagado' }).click()
  await expect(ledgerValue(page, 'Gastos pagados')).toHaveText('82,40 €')

  await page.locator('.toast', { hasText: 'Pago confirmado' }).getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByText('Pago deshecho: vuelve a estar pendiente')).toBeVisible()
  await expect(ledgerValue(page, 'Gastos pagados')).toHaveText('0,00 €')
  await expect(ledgerValue(page, 'Pagos pendientes del mes')).toHaveText('80,00 €')
  const response = await page.request.get('/api/data')
  const { data } = (await response.json()) as { data: FinanceData }
  expect(data.movements).toMatchObject([{ concept: 'Recibo del gas', status: 'pendiente', amountCents: 8000, paidDate: null }])
})

test('abrir varias veces la aplicación no duplica vencimientos', async ({ page, context }) => {
  await page.goto('/#recurrentes')
  await page.getByRole('button', { name: 'Nuevo recurrente' }).click()
  const dialog = page.getByRole('dialog', { name: 'Nuevo recurrente' })
  await dialog.getByLabel('Concepto').fill('Alquiler')
  await dialog.getByLabel('Importe de cada vencimiento').fill('650')
  await dialog.getByLabel('Categoría').selectOption({ label: 'Vivienda › Alquiler o hipoteca' })
  await dialog.getByRole('button', { name: 'Guardar recurrente' }).click()
  await expect(page.getByText(/Recurrente guardado/)).toBeVisible()

  const created = await storedMovements(page)
  expect(created).toBeGreaterThan(0)

  // Recargar varias veces y abrir otras dos pestañas a la vez.
  for (let i = 0; i < 3; i++) {
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Recurrentes', level: 1 })).toBeVisible()
  }
  const [tab1, tab2] = await Promise.all([context.newPage(), context.newPage()])
  await Promise.all([tab1.goto('/'), tab2.goto('/')])
  await Promise.all([tab1, tab2].map((tab) => expect(tab.locator('.ledger')).toBeVisible()))

  expect(await storedMovements(page)).toBe(created)
  // Todos siguen pendientes hasta que se confirme su pago.
  await page.goto('/#movimientos')
  await expect(page.locator('.move--pending')).toHaveCount(created)
})

test('exportar y restaurar una copia conserva los datos', async ({ page, browser }) => {
  await page.goto('/')
  await addExpense(page, { amount: '54,30', concept: 'Mercadona; compra «semanal»', category: 'Alimentación › Supermercado' })
  await addExpense(page, { amount: '386,40', concept: 'Seguro del coche', category: 'Seguros › Coche', pending: true })

  await page.goto('/#ajustes')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Descargar copia (JSON)' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/^cuentas-claras-hogar-copia-\d{4}-\d{2}-\d{2}\.json$/)
  const original = JSON.parse(await readFile(await download.path(), 'utf8'))
  expect(original.data.movements).toHaveLength(2)

  // Instalación nueva (base de datos vacía) y otro navegador: restaurar la copia pide
  // confirmación y deja los mismos datos.
  await resetDatabase(page.request)
  const otherContext = await browser.newContext({ locale: 'es-ES', timezoneId: 'Europe/Madrid' })
  await signIn(otherContext.request)
  const other = await otherContext.newPage()
  await other.goto('/#ajustes')
  await other.locator('[data-testid=restore-input]').setInputFiles(await download.path())
  const confirm = other.getByRole('dialog', { name: 'Restaurar copia' })
  await expect(confirm).toContainText('Contiene 2 movimientos')
  await confirm.getByRole('button', { name: 'Sustituir mis datos' }).click()
  await expect(other.getByText('Copia restaurada')).toBeVisible()

  const [secondDownload] = await Promise.all([
    other.waitForEvent('download'),
    other.getByRole('button', { name: 'Descargar copia (JSON)' }).click(),
  ])
  const restored = JSON.parse(await readFile(await secondDownload.path(), 'utf8'))
  expect(restored.data).toEqual(original.data)
  await otherContext.close()
})

test('rechaza una copia no válida sin tocar los datos', async ({ page }) => {
  await page.goto('/')
  await addExpense(page, { amount: '5', concept: 'Pan', category: 'Alimentación › Supermercado' })
  await page.goto('/#ajustes')
  await page.locator('[data-testid=restore-input]').setInputFiles({
    name: 'copia.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ app: 'cuentas-claras', version: 1, data: { categories: [], movements: [{ id: 'x' }], recurring: [] } })),
  })
  await expect(page.getByRole('alert')).toContainText('No se ha restaurado nada')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await storedMovements(page)).toBe(1)
})

test('exporta los movimientos a CSV con formato español', async ({ page }) => {
  await page.goto('/')
  await addExpense(page, { amount: '1.234,56', concept: 'Ordenador', category: 'Otros' })
  await page.goto('/#ajustes')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exportar movimientos (CSV)' }).click(),
  ])
  const csv = await readFile(await download.path(), 'utf8')
  const lines = csv.replace(/^﻿/, '').trimEnd().split('\r\n')
  expect(lines[0]).toBe('Fecha;Tipo;Concepto;Categoría;Subcategoría;Importe (€);Estado;Fecha de pago o cobro;Fecha prevista;Recurrente;Notas')
  expect(lines[1]).toMatch(/^\d{2}\/\d{2}\/\d{4};Gasto;Ordenador;Otros;;-1234,56;Pagado;\d{2}\/\d{2}\/\d{4};;No;$/)
})

test('Resumen recuerda la vista y devuelve el foco al mes de origen incluso sin movimientos', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-28T12:00:00+01:00'))
  await page.goto('/')
  const year = page.getByRole('link', { name: 'Año', exact: true })
  await year.click()
  const june = page.getByRole('button', { name: 'Abrir junio' })
  await june.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Junio de 2026' })).toBeFocused()
  await year.click()
  await expect(june).toBeFocused()
  await page.goto('/')
  await expect(year).toHaveAttribute('aria-current', 'page')
  await june.click()
  await expect(page.getByRole('heading', { level: 1, name: 'Junio de 2026' })).toBeVisible()
  await page.goBack()
  await expect(june).toBeFocused()
  await page.goto('/#resumen')
  await expect(page.getByRole('link', { name: 'Mes', exact: true })).toHaveAttribute('aria-current', 'page')
})

test('la plantilla anual cuadra con la mensual y se descarga como hoja de cálculo', async ({ page }) => {
  // Los datos de ejemplo son de octubre de 2026: se fija el reloj para que la previsión no dependa del día.
  await page.clock.setFixedTime(new Date('2026-10-28T12:00:00+01:00'))
  await page.goto('/#ajustes')
  await page.locator('[data-testid=restore-input]').setInputFiles('ejemplo/copia-de-ejemplo.json')
  await page.getByRole('dialog', { name: 'Restaurar copia' }).getByRole('button', { name: 'Sustituir mis datos' }).click()
  await expect(page.getByText('Copia restaurada')).toBeVisible()

  await page.goto('/#resumen')
  await expect(page.getByRole('heading', { name: 'Octubre de 2026', level: 1 })).toBeVisible()
  await expect(ledgerValue(page, 'Resultado previsto')).toHaveText('+95,56 €')
  await expect(page.getByRole('table', { name: /por categoría en octubre de 2026/ })).toBeVisible()
  const stored = await storedMovements(page)

  await page.getByRole('link', { name: 'Año', exact: true }).click()
  await expect(page.getByRole('heading', { name: '2026', level: 1 })).toBeVisible()
  // Noviembre ya está creado; diciembre se proyecta desde los recurrentes sin guardarse.
  await expect(page.locator('.ledger__count', { hasText: /proyectados?$/ }).first()).toBeVisible()
  await expect(ledgerValue(page, 'Resultado previsto')).toHaveText('+725,67 €')
  const result = page.locator('.grid-table tfoot tr').locator('td')
  await expect(result.nth(9)).toHaveText('+95,56') // octubre, igual que en la vista mensual
  await expect(result.last()).toHaveText('+725,67')

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Descargar hoja de cálculo' }).click(),
  ])
  expect(download.suggestedFilename()).toBe('cuentas-claras-ano-2026.csv')
  const lines = (await readFile(await download.path(), 'utf8')).replace(/^﻿/, '').trimEnd().split('\r\n')
  expect(lines[0]).toBe('Tipo;Categoría;Ene;Feb;Mar;Abr;May;Jun;Jul;Ago;Sep;Oct;Nov;Dic;Total')
  expect(lines.find((line) => line.startsWith(';Resultado;'))).toMatch(/;95,56;.*;725,67$/)
  // Ver la previsión del año no guarda los vencimientos proyectados.
  expect(await storedMovements(page)).toBe(stored)
})

test('pasa a la base de datos los datos que había en el navegador y conserva la copia', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-28T12:00:00+01:00'))
  expect(await storedMovements(page)).toBe(0)

  // Lo que dejaba guardado en el navegador la versión anterior de la app, ya ahí antes de abrir esta por primera vez:
  // abrirla en un navegador sin base antigua guarda la marca y no se vuelve a mirar (UX-06). Se escribe desde otra
  // página del mismo origen, sin la app.
  await page.goto('/favicon.svg')
  const bread: Movement = {
    id: 'del-navegador',
    concept: 'Panadería',
    amountCents: 1250,
    type: 'gasto',
    categoryId: 'g-alimentacion-supermercado',
    status: 'realizado',
    paidDate: '2026-10-27',
    dueDate: null,
    notes: '',
    recurringId: null,
    occurrenceDate: null,
    installmentNumber: null,
    createdAt: '2026-10-27T09:00:00.000Z',
    updatedAt: '2026-10-27T09:00:00.000Z',
  }
  await seedBrowserStorage(page, { categories: [...DEFAULT_CATEGORIES], movements: [bread], recurring: [] })
  await page.goto('/')

  await expect(page.getByText('Se han pasado a la base de datos 1 movimiento y 0 recurrentes que había en este navegador.')).toBeVisible()
  await expect(ledgerValue(page, 'Gastos pagados')).toHaveText('12,50 €')
  expect(await storedMovements(page)).toBe(1)
  // La copia del navegador no se borra.
  expect(await browserStoredMovements(page)).toBe(1)

  // Al volver a abrir no se importa otra vez ni se duplica nada.
  await page.reload()
  await expect(ledgerValue(page, 'Gastos pagados')).toHaveText('12,50 €')
  expect(await storedMovements(page)).toBe(1)
})
