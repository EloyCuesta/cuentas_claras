import { expect, test, type Page } from './test.ts'
import { E2E_CODE, resetDatabase } from './auth.ts'

/**
 * El acceso en un navegador real: sin el código solo está la pantalla de entrada; con él, toda
 * la app. El navegador de cada prueba empieza sin sesión. Solo el cliente de API `request`
 * inicia sesión, para vaciar la base de datos de pruebas.
 */

test.beforeEach(async ({ request }) => {
  await resetDatabase(request)
})

/** Peticiones financieras que no deben salir nunca de la pantalla de entrada. */
const FINANCE_REQUEST = /\/api\/(data|import|movements|categories|recurring|occurrences|meta|summary|compras)\b/

function recordApiRequests(page: Page): string[] {
  const seen: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/')) seen.push(`${request.method()} ${url.pathname}`)
  })
  return seen
}

const LANDING_SENTENCE = 'Apunta tus gastos e ingresos y lee los tickets de la compra para saber cada mes cuánto te queda.'

async function expectEntryScreen(page: Page) {
  await expect(page.getByRole('heading', { name: 'Cuentas claras', level: 1 })).toBeVisible()
  await expect(page.getByText(LANDING_SENTENCE)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible()
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await expect(page.getByText(/Despensa/)).toHaveCount(0)
}

test('sin el código solo se ve la pantalla de entrada y no pide datos financieros ni migra el navegador', async ({ page }) => {
  const requests = recordApiRequests(page)
  await page.goto('/')
  // Datos de una versión anterior guardados en este navegador: sin sesión no se tocan.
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
  await expectEntryScreen(page)
  await expect(page).toHaveTitle('Cuentas claras')

  // Un enlace directo a una sección, o el antiguo de la Despensa, también acaba en la pantalla de entrada.
  for (const hash of ['#resumen', '#ajustes', '#despensa']) {
    await page.goto(`/${hash}`)
    await expectEntryScreen(page)
  }

  expect(requests.filter((r) => FINANCE_REQUEST.test(r))).toEqual([])
  expect(requests).toContain('GET /api/auth/me')
  expect(await page.evaluate(() => localStorage.getItem('cuentas-claras:datos-del-navegador'))).toBeNull()
  // Y aunque se intente a mano, el servidor no da los datos.
  expect((await page.request.get('/api/data')).status()).toBe(401)
})

test('la landing explica la app con un ticket inventado y se usa con el teclado', async ({ page }) => {
  await page.goto('/')
  await expectEntryScreen(page)

  // La invitación aún no existe: se dice, sin enlace, botón ni formulario.
  const invitation = page.getByText('Tengo una invitación')
  await expect(invitation).toBeVisible()
  await expect(page.getByText('Aún no disponible')).toBeVisible()
  await expect(page.getByRole('link', { name: /invitación/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /invitación/ })).toHaveCount(0)
  await expect(page.getByRole('textbox')).toHaveCount(0)

  // El ejemplo: el ticket, el gasto apuntado y lo que queda de Alimentación, con datos inventados.
  const example = page.getByRole('region', { name: 'Un ticket de ejemplo' })
  await expect(example).toContainText('Datos inventados')
  await expect(example).toContainText('SUPERMERCADO DE EJEMPLO')
  await expect(example).toContainText(/Total\s*9,25\s€/)
  await expect(example).toContainText('Compra del supermercado')
  await expect(example).toContainText(/149,25\s€ de 300,00\s€/)
  await expect(example).toContainText(/Quedan 150,75\s€/)
  await expect(example.getByRole('img', { name: 'Gastado el 50 % del presupuesto' })).toBeVisible()
  // Lo comprueba «Productos: artículos del OCR real…» en e2e/compras.spec.ts.
  await expect(example).toContainText('Si guardas los artículos, cada producto queda en Productos con el precio de cada compra.')
  // Nada del ejemplo se puede pulsar ni enfocar.
  await expect(example.locator('a, button, input, select, textarea, [tabindex]')).toHaveCount(0)

  // Teclado: la primera parada es «Iniciar sesión», con contorno; Intro abre el código y Escape devuelve el foco.
  await page.keyboard.press('Tab')
  const signInButton = page.getByRole('button', { name: 'Iniciar sesión' })
  await expect(signInButton).toBeFocused()
  const outline = await signInButton.evaluate((el) => getComputedStyle(el).outlineStyle)
  expect(outline).not.toBe('none')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Código de acceso' })
  await expect(dialog.getByLabel('Código')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(signInButton).toBeFocused()

  // Ni en el móvil ni en el escritorio se desplaza a lo ancho.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

test('con el código se ve todo; al cerrar la sesión se vuelve a la pantalla de entrada', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Iniciar sesión' }).click()
  const dialog = page.getByRole('dialog', { name: 'Código de acceso' })
  const code = dialog.getByLabel('Código')
  await expect(code).toBeFocused()
  await expect(code).toHaveAttribute('type', 'password')
  await expect(code).toHaveAttribute('autocomplete', 'off')
  await expect(dialog.getByText('Con el código verás tus cuentas: resumen, movimientos, recurrentes, compras, presupuestos y ajustes.')).toBeVisible()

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

  // Compras ya no enlaza a la Despensa, y un marcador antiguo lleva al Resumen.
  await page.getByRole('link', { name: 'Compras' }).click()
  await expect(page.getByRole('heading', { name: 'Compras', level: 1 })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Despensa compartida' })).toHaveCount(0)
  await page.goto('/#despensa')
  await expect(page.getByRole('heading', { name: 'Empieza apuntando tu primer gasto' })).toBeVisible()
  await expect(page.getByText(/Despensa/)).toHaveCount(0)

  await page.getByRole('link', { name: 'Ajustes' }).click()
  await expect(page.getByText('Al cerrar la sesión se volverá a pedir el código.')).toBeVisible()
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expectEntryScreen(page)
  await expect(page.getByRole('link', { name: 'Resumen' })).toHaveCount(0)
  expect((await page.request.get('/api/data')).status()).toBe(401)
  expect(errors).toEqual([])
})

test('si la sesión deja de valer mientras se usa la app, vuelve a la pantalla de entrada', async ({ page }) => {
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
  await expectEntryScreen(page)
  await expect(page.getByRole('heading', { name: 'Movimientos' })).toHaveCount(0)
})
