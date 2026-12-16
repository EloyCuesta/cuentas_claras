import { expect, newPhone, test, type Page } from './test.ts'
import { E2E_CODE, resetDatabase, signIn } from './auth.ts'

/**
 * Invitado y despensa, en un navegador real. El navegador de cada prueba
 * empieza sin sesión (nadie ha escrito el código); solo el cliente de API
 * `request` inicia sesión para vaciar la base de datos de pruebas.
 */

test.beforeEach(async ({ request }) => {
  await resetDatabase(request)
})

/** Peticiones financieras que no deben salir nunca de la vista de invitado. */
const FINANCE_REQUEST = /\/api\/(data|import|movements|categories|recurring|occurrences|meta|summary)\b/

function recordApiRequests(page: Page): string[] {
  const seen: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/')) seen.push(`${request.method()} ${url.pathname}`)
  })
  return seen
}

async function addPerson(page: Page, name: string) {
  await page.getByRole('button', { name: 'Personas' }).click()
  const dialog = page.getByRole('dialog', { name: 'Personas de casa' })
  await dialog.getByLabel('Nombre de la persona nueva').fill(name)
  await dialog.getByRole('button', { name: 'Añadir persona' }).click()
  await expect(dialog.getByLabel(`Nombre de ${name}`)).toBeVisible()
  await dialog.getByRole('button', { name: 'Cerrar', exact: true }).last().click()
  await expect(dialog).toBeHidden()
}

async function addProduct(
  page: Page,
  product: { name: string; owner?: string; unit: string; quantity: string; target: string; frequency: RegExp; price?: string },
) {
  await page.getByRole('button', { name: 'Nuevo producto' }).click()
  const dialog = page.getByRole('dialog', { name: 'Nuevo producto' })
  await dialog.getByLabel('Nombre').fill(product.name)
  if (product.owner) await dialog.getByLabel('De quién es').selectOption({ label: product.owner })
  await dialog.getByLabel('Unidad').selectOption({ label: product.unit })
  // Los productos nuevos se siguen por compras; para contar lo que hay se elige «Contando».
  await expect(dialog.getByRole('radio', { name: 'Por compras' })).toBeChecked()
  await expect(dialog.getByLabel('Hay ahora')).toHaveCount(0)
  await dialog.getByRole('radio', { name: 'Contando' }).check()
  await dialog.getByLabel('Hay ahora').fill(product.quantity)
  await dialog.getByLabel('Quiero tener').fill(product.target)
  const frequency = dialog.getByLabel('Cada cuánto se compra')
  const option = await frequency.locator('option').filter({ hasText: product.frequency }).first().getAttribute('value')
  await frequency.selectOption(option ?? '')
  if (product.price) {
    // El precio y las notas van plegados en «Más detalles».
    await dialog.getByText('Más detalles', { exact: true }).click()
    await dialog.getByLabel(/Precio estimado/).fill(product.price)
  }
  await dialog.getByRole('button', { name: 'Guardar producto' }).click()
  await expect(dialog).toBeHidden()
}

const item = (page: Page, name: string) => page.locator('.pantry-item', { has: page.getByRole('button', { name: `Editar ${name}` }) })

test('el invitado solo ve la despensa y no pide datos financieros ni migra el navegador', async ({ page }) => {
  const requests = recordApiRequests(page)
  await page.goto('/')
  // Datos de una versión anterior guardados en este navegador: como invitado no se tocan.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('cuentas-claras', 1)
        open.onupgradeneeded = () => {
          for (const store of ['categories', 'movements', 'recurring', 'meta']) open.result.createObjectStore(store, { keyPath: store === 'meta' ? 'key' : 'id' })
        }
        open.onsuccess = () => {
          open.result.close()
          resolve()
        }
        open.onerror = () => reject(open.error)
      }),
  )
  await page.reload()

  await expect(page.getByRole('heading', { name: 'Despensa', level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Tengo el código' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Resumen' })).toHaveCount(0)
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Empieza escaneando un ticket' })).toBeVisible()

  // Un enlace directo a una sección financiera también lleva a la despensa.
  await page.goto('/#resumen')
  await expect(page.getByRole('heading', { name: 'Despensa', level: 1 })).toBeVisible()
  await expect(page).toHaveURL(/#despensa$/)
  await page.goto('/#ajustes')
  await expect(page.getByRole('heading', { name: 'Despensa', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Ajustes' })).toHaveCount(0)

  expect(requests.filter((r) => FINANCE_REQUEST.test(r))).toEqual([])
  expect(requests).toContain('GET /api/auth/me')
  expect(await page.evaluate(() => localStorage.getItem('cuentas-claras:datos-del-navegador'))).toBeNull()
  // Y aunque se intente a mano, el servidor no da los datos.
  expect((await page.request.get('/api/data')).status()).toBe(401)
})

test('crea una persona y un producto que falta, y lo envía en la lista de WhatsApp', async ({ page }) => {
  await page.goto('/')
  await addPerson(page, 'Eloy')
  await addProduct(page, { name: 'Proteína', owner: 'Eloy', unit: 'bolsa', quantity: '0', target: '1', frequency: /Mensual/, price: '12' })
  await addProduct(page, { name: 'Leche', unit: 'l', quantity: '2', target: '6', frequency: /Semanal/, price: '0,95' })

  await expect(item(page, 'Proteína')).toContainText('Falta 1 bolsa')
  await expect(item(page, 'Proteína')).toContainText('Eloy')
  // El resumen va plegado al final, con el presupuesto (UX-05).
  await page.getByText('Resumen y presupuesto', { exact: true }).click()
  await expect(page.getByText('Faltan 2 productos en toda la casa.')).toBeVisible()
  await expect(page.getByText('Compra pendiente estimada: 15,80 €.')).toBeVisible()

  // Solo lo de Eloy.
  await page.getByRole('radio', { name: 'Eloy' }).check()
  await expect(item(page, 'Leche')).toHaveCount(0)
  await expect(page.getByText('Falta 1 producto de Eloy.')).toBeVisible()

  await page.getByRole('radio', { name: 'Todo' }).check()
  await page.getByRole('button', { name: 'Lista de la compra' }).click()
  const dialog = page.getByRole('dialog', { name: 'Lista de la compra' })
  await expect(dialog.getByLabel('Texto de la lista')).toHaveValue(/\*Compartido\*\n• Leche — 4 l\n\n\*Eloy\*\n• Proteína — 1 bolsa\n\nTotal estimado: 15,80 €$/)

  const href = await dialog.getByRole('link', { name: 'Enviar por WhatsApp' }).getAttribute('href')
  expect(href).toMatch(/^https:\/\/wa\.me\/\?text=/)
  const sent = decodeURIComponent((href ?? '').slice('https://wa.me/?text='.length))
  expect(sent).toContain('• Proteína — 1 bolsa')
  expect(sent).toContain('*Eloy*')

  // Filtros: solo lo semanal.
  await dialog.getByRole('checkbox', { name: 'Cada mes' }).uncheck()
  await expect(dialog.getByLabel('Texto de la lista')).not.toHaveValue(/Proteína/)
  await dialog.getByRole('checkbox', { name: 'Cada semana' }).uncheck()
  await dialog.getByRole('checkbox', { name: 'De vez en cuando' }).uncheck()
  await expect(dialog.getByText(/No falta nada con estos filtros/)).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Marcar todo como comprado' })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Enviar por WhatsApp' })).toBeDisabled()
})

test('el buscador lleva a + y − de cualquier producto, los bloques vacíos no se ven y la persona elegida se recuerda', async ({ page, request }) => {
  const person = (await (await request.post('/api/despensa/personas', { data: { name: 'Eloy' } })).json()) as { data: { id: string } }
  for (const [name, ownerId, frequency] of [
    ['Leche entera', null, 'semanal'],
    ['Café molido', person.data.id, 'mensual'],
    ['Arroz', null, 'mensual'],
  ] as const) {
    await request.post('/api/despensa/productos', { data: { name, ownerId, unit: 'ud', quantity: 1, target: 2, frequency, priceCents: 120, notes: '' } })
  }
  await page.goto('/')
  await expect(item(page, 'Leche entera')).toBeVisible()
  // Sin productos ocasionales, su bloque no aparece.
  await expect(page.getByRole('heading', { name: 'Cada semana' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'De vez en cuando' })).toHaveCount(0)

  // Sin tildes ni mayúsculas: «cafe» encuentra «Café molido», y su + está a mano.
  const search = page.getByLabel('Buscar producto')
  await search.fill('cafe')
  await expect(item(page, 'Café molido')).toBeVisible()
  await expect(item(page, 'Leche entera')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Cada semana' })).toHaveCount(0)
  await item(page, 'Café molido').getByRole('button', { name: 'Añadir 1 ud a Café molido' }).click()
  await expect(item(page, 'Café molido').locator('.stepper__value')).toHaveText('2 ud')
  await search.fill('pan')
  await expect(page.getByText('Ningún producto se llama «pan».')).toBeVisible()
  await search.fill('')
  await expect(item(page, 'Arroz')).toBeVisible()

  // La persona elegida sigue elegida al volver a abrir la app.
  await page.getByRole('radio', { name: 'Eloy' }).check()
  await expect(item(page, 'Arroz')).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('radio', { name: 'Eloy' })).toBeChecked()
  await expect(item(page, 'Café molido')).toBeVisible()
  await expect(item(page, 'Arroz')).toHaveCount(0)
})

test('borrar una persona y quitar el presupuesto se confirman antes', async ({ page, request }) => {
  await request.post('/api/despensa/personas', { data: { name: 'Eloy' } })
  await request.put('/api/despensa/presupuesto', { data: { monthlyBudgetCents: 25000 } })
  await request.post('/api/despensa/productos', {
    data: { name: 'Arroz', ownerId: null, unit: 'kg', quantity: 1, target: 2, frequency: 'mensual', priceCents: 120, notes: '' },
  })
  await page.goto('/')

  await page.getByRole('button', { name: 'Personas' }).click()
  await page.getByRole('dialog', { name: 'Personas de casa' }).getByRole('button', { name: 'Eliminar a Eloy' }).click()
  const confirmPerson = page.getByRole('dialog', { name: 'Eliminar persona' })
  await expect(confirmPerson).toContainText('Vas a eliminar a «Eloy»')
  await confirmPerson.getByRole('button', { name: 'Cancelar' }).click()
  const people = page.getByRole('dialog', { name: 'Personas de casa' })
  await expect(people.getByLabel('Nombre de Eloy')).toBeVisible()
  await people.getByRole('button', { name: 'Eliminar a Eloy' }).click()
  await page.getByRole('dialog', { name: 'Eliminar persona' }).getByRole('button', { name: 'Eliminar persona' }).click()
  await expect(people.getByText('Todavía no hay nadie.', { exact: false })).toBeVisible()
  await people.getByRole('button', { name: 'Cerrar', exact: true }).last().click()

  // El presupuesto va plegado con el resumen; «Quitar presupuesto» pregunta antes.
  await page.getByText('Resumen y presupuesto', { exact: true }).click()
  await page.getByRole('button', { name: 'Quitar presupuesto' }).click()
  const confirmBudget = page.getByRole('dialog', { name: 'Quitar el presupuesto' })
  await expect(confirmBudget).toContainText('250,00 €')
  await confirmBudget.getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.getByRole('button', { name: 'Cambiar presupuesto' })).toBeVisible()
  await page.getByRole('button', { name: 'Quitar presupuesto' }).click()
  await page.getByRole('dialog', { name: 'Quitar el presupuesto' }).getByRole('button', { name: 'Quitar presupuesto' }).click()
  await expect(page.getByText('Presupuesto de la despensa quitado')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Fijar presupuesto' })).toBeVisible()
  const settings = (await (await request.get('/api/despensa/presupuesto')).json()) as { data: { monthlyBudgetCents: number | null } }
  expect(settings.data.monthlyBudgetCents).toBeNull()
})

test('los botones + y −, marcar como comprado y deshacer', async ({ page, request }) => {
  await request.post('/api/despensa/productos', {
    data: { name: 'Arroz', ownerId: null, unit: 'kg', quantity: 1, target: 2, frequency: 'mensual', priceCents: 120, notes: '' },
  })
  await page.goto('/')
  const rice = item(page, 'Arroz')
  await expect(rice).toContainText('Falta 1 kg')

  await rice.getByRole('button', { name: 'Añadir 0,5 kg a Arroz' }).click()
  await expect(rice.locator('.stepper__value')).toHaveText('1,5 kg')
  await rice.getByRole('button', { name: 'Quitar 0,5 kg de Arroz' }).click()
  await rice.getByRole('button', { name: 'Quitar 0,5 kg de Arroz' }).click()
  await expect(rice.locator('.stepper__value')).toHaveText('0,5 kg')
  await rice.getByRole('button', { name: 'Quitar 0,5 kg de Arroz' }).click()
  await expect(rice.locator('.stepper__value')).toHaveText('0 kg')
  await expect(rice.getByRole('button', { name: 'Quitar 0,5 kg de Arroz' })).toBeDisabled()

  await page.getByRole('button', { name: 'Lista de la compra' }).click()
  const dialog = page.getByRole('dialog', { name: 'Lista de la compra' })
  await expect(dialog.getByLabel('Texto de la lista')).toHaveValue(/• Arroz — 2 kg\n\nTotal estimado: 2,40 €$/)
  await dialog.getByRole('button', { name: 'Marcar todo como comprado' }).click()
  await expect(dialog).toBeHidden()
  await expect(rice.locator('.stepper__value')).toHaveText('2 kg')
  await expect(rice).toContainText('Completo')

  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByText(/Compra deshecha/)).toBeVisible()
  await expect(rice.locator('.stepper__value')).toHaveText('0 kg')
  // Deshecho de verdad en el servidor, no solo en pantalla.
  await page.reload()
  await expect(item(page, 'Arroz').locator('.stepper__value')).toHaveText('0 kg')
})

test('+ tres veces seguidas suma tres al momento, y un + que falla se deshace y avisa', async ({ page, request }) => {
  await request.post('/api/despensa/productos', {
    data: { name: 'Arroz', ownerId: null, unit: 'kg', quantity: 1, target: 4, frequency: 'mensual', priceCents: 120, notes: '' },
  })
  // El servidor tarda en contestar: lo pulsado se ve antes de que llegue la respuesta.
  await page.route('**/ajustar', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400))
    await route.fallback()
  })
  let answered = 0
  page.on('response', (response) => {
    if (response.url().endsWith('/ajustar')) answered++
  })
  await page.goto('/')
  const rice = item(page, 'Arroz')
  const plus = rice.getByRole('button', { name: 'Añadir 0,5 kg a Arroz' })
  await expect(rice.locator('.stepper__value')).toHaveText('1 kg')
  await plus.click()
  await plus.click()
  await plus.click()
  await expect(rice.locator('.stepper__value')).toHaveText('2,5 kg', { timeout: 300 })
  // Los tres pasos van al servidor de uno en uno, y lo de pantalla no cambia al llegar las respuestas.
  await expect.poll(() => answered, { timeout: 5000 }).toBe(3)
  await expect(rice.locator('.stepper__value')).toHaveText('2,5 kg')
  await page.reload()
  await expect(item(page, 'Arroz').locator('.stepper__value')).toHaveText('2,5 kg')

  await page.unroute('**/ajustar')
  await page.route('**/ajustar', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: '{"ok":false,"error":{"code":"CONFLICT","message":"No disponible"}}' }))
  await item(page, 'Arroz').getByRole('button', { name: 'Añadir 0,5 kg a Arroz' }).click()
  // Se ve, falla, se deshace y se avisa.
  await expect(page.getByText('No disponible')).toBeVisible()
  await expect(item(page, 'Arroz').locator('.stepper__value')).toHaveText('2,5 kg')
})

test('con el código, volver a la Despensa la enseña al momento, sin «Cargando la despensa…»', async ({ page, request }) => {
  await request.post('/api/despensa/productos', {
    data: { name: 'Arroz', ownerId: null, unit: 'kg', quantity: 1, target: 2, frequency: 'mensual', priceCents: 120, notes: '' },
  })
  await signIn(page.request)
  await page.goto('/#despensa')
  await expect(item(page, 'Arroz')).toBeVisible()
  await page.getByRole('link', { name: 'Resumen' }).first().click()
  await expect(page).toHaveURL(/#resumen$/)
  // La relectura de la despensa tarda: lo de antes se ve igual, al momento.
  await page.route('**/api/despensa/productos', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.fallback()
  })
  await page.getByRole('link', { name: 'Ajustes' }).click()
  await page.getByRole('link', { name: 'Despensa compartida' }).click()
  await expect(item(page, 'Arroz')).toBeVisible({ timeout: 500 })
  await expect(page.getByText('Cargando la despensa…')).toHaveCount(0)
})

test('dos móviles pulsan + a la vez y el servidor suma los dos', async ({ page, browser, request }) => {
  await request.post('/api/despensa/productos', {
    data: { name: 'Arroz', ownerId: null, unit: 'kg', quantity: 1, target: 3, frequency: 'mensual', priceCents: 120, notes: '' },
  })
  const otherContext = await newPhone(browser)
  const phones = [page, await otherContext.newPage()]
  await Promise.all(phones.map((phone) => phone.goto('/')))
  await Promise.all(phones.map((phone) => expect(item(phone, 'Arroz').locator('.stepper__value')).toHaveText('1 kg')))

  // Los dos ven 1 kg y pulsan a la vez: cada uno manda «+0,5» y el servidor lo suma a lo que tiene él.
  const answers = await Promise.all(
    phones.map(async (phone) => {
      const adjusted = phone.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/ajustar'))
      await item(phone, 'Arroz').getByRole('button', { name: 'Añadir 0,5 kg a Arroz' }).click()
      const response = await adjusted
      expect(response.status()).toBe(200)
      return ((await response.json()) as { data: { quantity: number } }).data.quantity
    }),
  )
  // Uno detrás de otro: 1,5 y 2. Si uno pisara al otro, los dos dirían 1,5.
  expect(answers.sort((a, b) => a - b)).toEqual([1.5, 2])

  await Promise.all(phones.map((phone) => phone.reload()))
  await Promise.all(phones.map((phone) => expect(item(phone, 'Arroz').locator('.stepper__value')).toHaveText('2 kg')))
  await otherContext.close()
})

test('dos móviles editan el mismo producto: el segundo no pisa el cambio, conserva lo escrito y lo vuelve a cargar', async ({
  page,
  browser,
  request,
}) => {
  await request.post('/api/despensa/productos', {
    data: { name: 'Arroz', ownerId: null, unit: 'kg', quantity: 1, target: 2, frequency: 'mensual', priceCents: 120, notes: '' },
  })
  const otherContext = await newPhone(browser)
  const phones = [page, await otherContext.newPage()]
  // Los dos abren «Editar Arroz» cuando está en la versión 1.
  const [first, second] = await Promise.all(
    phones.map(async (phone) => {
      await phone.goto('/')
      await phone.getByRole('button', { name: 'Editar Arroz' }).click()
      const dialog = phone.getByRole('dialog', { name: 'Editar producto' })
      await expect(dialog.getByLabel('Quiero tener')).toHaveValue('2')
      return dialog
    }),
  )
  await first.getByLabel('Quiero tener').fill('3')
  await first.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(first).toBeHidden()

  // El segundo lo abrió antes de ese cambio: no se guarda, se avisa y lo escrito sigue ahí.
  await second.getByLabel('Quiero tener').fill('5')
  await second.getByLabel(/^Notas/).fill('Integral')
  await second.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(second.getByRole('alert')).toHaveText(
    'Este producto ha cambiado desde que lo abriste (quizá desde otro dispositivo), así que no se ha guardado. Vuelve a cargarlo para ver cómo está ahora.',
  )
  await expect(second.getByLabel('Quiero tener')).toHaveValue('5')
  await expect(second.getByLabel(/^Notas/)).toHaveValue('Integral')
  const unchanged = (await (await request.get('/api/despensa/productos')).json()) as { data: unknown[] }
  expect(unchanged.data).toMatchObject([{ target: 3, notes: '', version: 2 }])

  // Volver a cargar trae el producto como está ahora; guardar después ya no pisa nada.
  await second.getByRole('button', { name: 'Volver a cargar el producto' }).click()
  await expect(second.getByText('Este es el producto tal como está ahora. Repite tus cambios y guarda.')).toBeVisible()
  await expect(second.getByRole('alert')).toHaveCount(0)
  await expect(second.getByLabel('Quiero tener')).toHaveValue('3')
  await expect(second.getByLabel(/^Notas/)).toHaveValue('')
  await second.getByLabel(/^Notas/).fill('Integral')
  await second.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(second).toBeHidden()
  const saved = (await (await request.get('/api/despensa/productos')).json()) as { data: unknown[] }
  expect(saved.data).toMatchObject([{ name: 'Arroz', target: 3, notes: 'Integral', version: 3 }])

  await phones[1].reload()
  await phones[1].getByRole('button', { name: 'Editar Arroz' }).click()
  await expect(phones[1].getByRole('dialog', { name: 'Editar producto' }).getByLabel(/^Notas/)).toHaveValue('Integral')
  await otherContext.close()
})

test('sin portapapeles, «Copiar» selecciona el texto para copiarlo a mano', async ({ page, request }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
  })
  await request.post('/api/despensa/productos', {
    data: { name: 'Pan', ownerId: null, unit: 'ud', quantity: 0, target: 2, frequency: 'semanal', priceCents: null, notes: '' },
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Lista de la compra' }).click()
  const dialog = page.getByRole('dialog', { name: 'Lista de la compra' })
  await dialog.getByRole('button', { name: 'Copiar' }).click()
  await expect(dialog.getByText(/no deja copiar automáticamente/)).toBeVisible()
  await expect(dialog.getByText('Lista copiada. Pégala donde quieras.')).toHaveCount(0)
  const text = dialog.getByLabel('Texto de la lista')
  await expect(text).toBeFocused()
  const selection = await text.evaluate((area: HTMLTextAreaElement) => [area.selectionStart, area.selectionEnd, area.value.length])
  expect(selection).toEqual([0, selection[2], selection[2]])
  // Sin precio no hay total.
  await expect(text).not.toHaveValue(/Total/)
})

test('si el portapapeles rechaza la copia, tampoco dice que se ha copiado', async ({ page, request }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new DOMException('Denegado', 'NotAllowedError')) },
      configurable: true,
    })
  })
  await request.post('/api/despensa/productos', {
    data: { name: 'Pan', ownerId: null, unit: 'ud', quantity: 0, target: 2, frequency: 'semanal', priceCents: 100, notes: '' },
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Lista de la compra' }).click()
  const dialog = page.getByRole('dialog', { name: 'Lista de la compra' })
  await dialog.getByRole('button', { name: 'Copiar' }).click()
  await expect(dialog.getByText(/no deja copiar automáticamente/)).toBeVisible()
  await expect(dialog.getByLabel('Texto de la lista')).toBeFocused()
})

test('con el código se ve todo; al cerrar la sesión se vuelve a la despensa', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Tengo el código' }).click()
  const dialog = page.getByRole('dialog', { name: 'Código de acceso' })
  const code = dialog.getByLabel('Código')
  await expect(code).toBeFocused()
  await expect(code).toHaveAttribute('type', 'password')
  await expect(code).toHaveAttribute('autocomplete', 'off')

  await code.fill('no-es-este')
  await dialog.getByRole('button', { name: 'Entrar' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('El código no es correcto.')
  await expect(dialog).toBeVisible()

  await code.fill(E2E_CODE)
  await dialog.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('heading', { name: 'Empieza apuntando tu primer gasto' })).toBeVisible()
  await expect(page).toHaveURL(/#resumen$/)
  await expect(page.getByRole('link', { name: 'Compras' })).toBeVisible()
  // La sesión sobrevive a recargar.
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Empieza apuntando tu primer gasto' })).toBeVisible()
  // El código no se guarda en el navegador.
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie)
  expect(stored).not.toContain(E2E_CODE)

  await page.getByRole('link', { name: 'Ajustes' }).click()
  await page.getByRole('link', { name: 'Despensa compartida' }).click()
  await expect(page.getByRole('heading', { name: 'Despensa', level: 1 })).toBeVisible()

  await page.getByRole('link', { name: 'Ajustes' }).click()
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page.getByRole('button', { name: 'Tengo el código' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Despensa', level: 1 })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Resumen' })).toHaveCount(0)
  expect((await page.request.get('/api/data')).status()).toBe(401)
})

test('si la sesión deja de valer mientras se usa la app, vuelve a la despensa', async ({ page }) => {
  await page.request.post('/api/auth/login', { data: { codigo: E2E_CODE } })
  await page.goto('/#movimientos')
  await expect(page.getByRole('heading', { name: 'Movimientos', level: 1 })).toBeVisible()
  // La sesión se cierra en el servidor (por ejemplo, desde otra pestaña) sin que esta lo sepa.
  await page.request.post('/api/auth/logout')

  await page.getByRole('button', { name: 'Añadir movimiento' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Nuevo movimiento' })
  await dialog.getByLabel('Importe').fill('5')
  await dialog.getByLabel('Concepto').fill('Pan')
  await dialog.getByLabel('Categoría').selectOption({ label: 'Alimentación › Supermercado' })
  await dialog.getByRole('button', { name: 'Guardar gasto' }).click()

  await expect(page.getByText(/La sesión ha terminado/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Despensa', level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Tengo el código' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Movimientos' })).toHaveCount(0)
})
