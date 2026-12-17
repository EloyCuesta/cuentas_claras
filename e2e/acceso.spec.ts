import { expect, test, type Page } from './test.ts'
import { E2E_ACCOUNT, invite, lastMailLink, resetDatabase } from './auth.ts'
import { expireInvitations } from './dotnet/database.ts'

/**
 * El acceso en un navegador real: sin sesión solo está la pantalla de entrada (y, desde ella, la invitación y la
 * recuperación de la contraseña); con la cuenta, toda la app. El navegador de cada prueba empieza sin sesión. Solo el
 * cliente de API `request` inicia sesión, para vaciar la base de datos de pruebas. Los enlaces se leen del buzón del host.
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
const FIRST_EXPENSE = 'Empieza apuntando tu primer gasto'
const NEW_PASSWORD = 'otra-contraseña-de-ensayo'

async function expectEntryScreen(page: Page) {
  await expect(page.getByRole('heading', { name: 'Cuentas claras', level: 1 })).toBeVisible()
  await expect(page.getByText(LANDING_SENTENCE)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible()
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await expect(page.getByText(/Despensa/)).toHaveCount(0)
}

/** Abre «Iniciar sesión» desde la pantalla de entrada y entra con esa contraseña. */
async function signInWithForm(page: Page, password: string) {
  await page.getByRole('button', { name: 'Iniciar sesión' }).click()
  const dialog = page.getByRole('dialog', { name: 'Iniciar sesión' })
  await dialog.getByLabel('Correo').fill(E2E_ACCOUNT.correo)
  await dialog.getByLabel('Contraseña').fill(password)
  await dialog.getByRole('button', { name: 'Entrar' }).click()
  return dialog
}

test('sin sesión solo se ve la pantalla de entrada y no pide datos financieros ni migra el navegador', async ({ page }) => {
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

  // La invitación es un botón, sin el chip de «Aún no disponible», y la entrada no pide nada hasta abrir un formulario.
  await expect(page.getByRole('button', { name: 'Tengo una invitación' })).toBeVisible()
  await expect(page.getByText('Aún no disponible')).toHaveCount(0)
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

  // Teclado: la primera parada es «Iniciar sesión», con contorno; Intro abre el formulario y Escape devuelve el foco.
  await page.keyboard.press('Tab')
  const signInButton = page.getByRole('button', { name: 'Iniciar sesión' })
  await expect(signInButton).toBeFocused()
  const outline = await signInButton.evaluate((el) => getComputedStyle(el).outlineStyle)
  expect(outline).not.toBe('none')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Iniciar sesión' })
  await expect(dialog.getByLabel('Correo')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(signInButton).toBeFocused()

  // El ejemplo sigue cabiendo en un móvil estrecho, también con la letra ampliada.
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(await overflow()).toBeLessThanOrEqual(0)
  await page.setViewportSize({ width: 320, height: 640 })
  await page.addStyleTag({ content: 'html { font-size: 150% }' })
  await page.evaluate(() => document.fonts.ready)
  expect(await overflow()).toBeLessThanOrEqual(0)
  await expect(signInButton).toBeInViewport()
})

test('entra con correo y contraseña y cierra sesión', async ({ page, context }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Iniciar sesión' }).click()
  const dialog = page.getByRole('dialog', { name: 'Iniciar sesión' })
  const email = dialog.getByLabel('Correo')
  const password = dialog.getByLabel('Contraseña')
  await expect(email).toBeFocused()
  await expect(email).toHaveAttribute('type', 'email')
  await expect(email).toHaveAttribute('autocomplete', 'username')
  await expect(password).toHaveAttribute('type', 'password')
  await expect(password).toHaveAttribute('autocomplete', 'current-password')
  await expect(dialog.getByRole('button', { name: '¿Has olvidado la contraseña?' })).toBeVisible()

  // El correo, con mayúsculas y espacios: encuentra la cuenta igual.
  await email.fill(` ${E2E_ACCOUNT.correo.toUpperCase()} `)
  await password.fill(E2E_ACCOUNT.contrasena)
  await dialog.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('heading', { name: FIRST_EXPENSE })).toBeVisible()
  await expect(page).toHaveURL(/#resumen$/)
  await expect(page.getByRole('link', { name: 'Compras' })).toBeVisible()
  expect((await context.cookies()).find((cookie) => cookie.name === 'cc_sesion')).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/api' })
  // La sesión sobrevive a recargar.
  await page.reload()
  await expect(page.getByRole('heading', { name: FIRST_EXPENSE })).toBeVisible()
  // La contraseña no se guarda en el navegador.
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie)
  expect(stored).not.toContain(E2E_ACCOUNT.contrasena)

  // Compras ya no enlaza a la Despensa, y un marcador antiguo lleva al Resumen.
  await page.getByRole('link', { name: 'Compras' }).click()
  await expect(page.getByRole('heading', { name: 'Compras', level: 1 })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Despensa compartida' })).toHaveCount(0)
  await page.goto('/#despensa')
  await expect(page.getByRole('heading', { name: FIRST_EXPENSE })).toBeVisible()
  await expect(page.getByText(/Despensa/)).toHaveCount(0)

  // En Ajustes, quién ha entrado y en qué hogar.
  await page.getByRole('link', { name: 'Ajustes' }).click()
  const session = page.getByRole('region', { name: 'Sesión' })
  await expect(session).toContainText('Persona de prueba · Mi hogar')
  await expect(session).toContainText('Al cerrar la sesión se volverán a pedir tu correo y tu contraseña.')
  await session.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expectEntryScreen(page)
  await expect(page.getByRole('link', { name: 'Resumen' })).toHaveCount(0)
  expect((await page.request.get('/api/data')).status()).toBe(401)
  expect(errors).toEqual([])
})

test('una contraseña mal dice el error y no entra', async ({ page, context }) => {
  await page.goto('/')
  const dialog = await signInWithForm(page, 'no-es-esta-contraseña')
  await expect(dialog.getByRole('alert')).toHaveText('El correo o la contraseña no son correctos.')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Contraseña')).toBeFocused()
  expect((await context.cookies()).filter((cookie) => cookie.name === 'cc_sesion')).toEqual([])
  expect(await (await page.request.get('/api/auth/me')).json()).toEqual({ ok: true, data: { rol: 'invitado' } })
  // Sin correo ni contraseña, el mensaje del servidor.
  await dialog.getByLabel('Correo').fill('')
  await dialog.getByLabel('Contraseña').fill('')
  await dialog.getByRole('button', { name: 'Entrar' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Escribe tu correo y tu contraseña.')
  await page.keyboard.press('Escape')
  await expectEntryScreen(page)
})

test('crear cuenta desde una invitación del buzón', async ({ page }) => {
  await invite('nueva@ejemplo.test')
  const { url } = await lastMailLink('nueva@ejemplo.test', 'invitacion')
  // Desde la entrada: «Tengo una invitación» pide pegar el enlace del correo.
  await page.goto('/')
  await page.getByRole('button', { name: 'Tengo una invitación' }).click()
  await expect(page).toHaveURL(/#invitacion\/$/)
  await expect(page.getByRole('heading', { name: 'Tengo una invitación', level: 1 })).toBeVisible()
  await page.getByLabel('Enlace de la invitación').fill(url)
  await page.getByRole('button', { name: 'Abrir invitación' }).click()

  await expect(page.getByRole('heading', { name: 'Crear tu cuenta', level: 1 })).toBeVisible()
  await expect(page.getByText('nueva@ejemplo.test')).toBeVisible()
  // Es a un hogar nuevo: pide su nombre. La contraseña se valida en el servidor.
  await page.getByLabel('Nombre', { exact: true }).fill('Nueva')
  await page.getByLabel('Contraseña').fill('corta')
  await page.getByLabel('Nombre del hogar').fill('Casa nueva')
  await page.getByRole('button', { name: 'Crear cuenta' }).click()
  await expect(page.getByRole('alert')).toHaveText('La contraseña necesita al menos 12 caracteres.')
  await page.getByLabel('Contraseña').fill(NEW_PASSWORD)
  await page.getByRole('button', { name: 'Crear cuenta' }).click()

  await expect(page.getByRole('heading', { name: FIRST_EXPENSE })).toBeVisible()
  await expect(page).toHaveURL(/#resumen$/)
  await page.getByRole('link', { name: 'Ajustes' }).click()
  await expect(page.getByRole('region', { name: 'Sesión' })).toContainText('Nueva · Casa nueva')
})

test('una invitación usada o caducada dice que no es válida', async ({ page, playwright }) => {
  // Usada: otra persona (otro cliente) ya creó la cuenta con ella.
  await invite('usada@ejemplo.test')
  const used = await lastMailLink('usada@ejemplo.test', 'invitacion')
  const other = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL })
  expect((await other.post('/api/auth/registro', { data: { token: used.token, nombre: 'Usada', contrasena: NEW_PASSWORD } })).status()).toBe(200)
  await other.dispose()
  await page.goto(`/#invitacion/${used.token}`)
  await expect(page.getByRole('alert')).toHaveText('La invitación no es válida o ha caducado.')
  await expect(page.getByRole('button', { name: 'Crear cuenta' })).toHaveCount(0)

  // Caducada: han pasado sus 7 días.
  await invite('caducada@ejemplo.test')
  const expired = await lastMailLink('caducada@ejemplo.test', 'invitacion')
  await expireInvitations('caducada@ejemplo.test')
  await page.goto(`/#invitacion/${expired.token}`)
  await expect(page.getByRole('alert')).toHaveText('La invitación no es válida o ha caducado.')
  await expect(page.getByRole('button', { name: 'Crear cuenta' })).toHaveCount(0)
  // Y se vuelve a la entrada.
  await page.getByRole('link', { name: 'Volver a la entrada' }).click()
  await expectEntryScreen(page)
})

test('recuperar la contraseña con el enlace del buzón', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Iniciar sesión' }).click()
  await page.getByRole('dialog', { name: 'Iniciar sesión' }).getByRole('button', { name: '¿Has olvidado la contraseña?' }).click()
  await expect(page).toHaveURL(/#recuperar$/)
  await expect(page.getByRole('heading', { name: 'Recuperar la contraseña', level: 1 })).toBeVisible()
  await page.getByLabel('Correo').fill(E2E_ACCOUNT.correo)
  await page.getByRole('button', { name: 'Enviar enlace' }).click()
  await expect(page.getByRole('main').getByRole('status')).toHaveText('Si ese correo tiene cuenta, te hemos enviado un enlace.')

  const { token } = await lastMailLink(E2E_ACCOUNT.correo, 'restablecer')
  await page.goto(`/#restablecer/${token}`)
  await expect(page.getByRole('heading', { name: 'Nueva contraseña', level: 1 })).toBeVisible()
  await page.getByLabel('Contraseña', { exact: true }).fill('corta')
  await page.getByRole('button', { name: 'Guardar contraseña' }).click()
  await expect(page.getByRole('alert')).toHaveText('La contraseña necesita al menos 12 caracteres.')
  await page.getByLabel('Contraseña', { exact: true }).fill(NEW_PASSWORD)
  await page.getByRole('button', { name: 'Guardar contraseña' }).click()
  await expect(page.getByRole('main').getByRole('status')).toHaveText('Contraseña cambiada. Ya puedes entrar.')

  // El enlace ya no vale otra vez.
  await page.reload()
  await page.getByLabel('Contraseña', { exact: true }).fill('una-tercera-contraseña')
  await page.getByRole('button', { name: 'Guardar contraseña' }).click()
  await expect(page.getByRole('alert')).toHaveText('El enlace no es válido o ha caducado.')

  // Con la contraseña nueva se entra; la antigua ya no vale.
  await page.getByRole('link', { name: 'Volver a la entrada' }).click()
  const dialog = await signInWithForm(page, E2E_ACCOUNT.contrasena)
  await expect(dialog.getByRole('alert')).toHaveText('El correo o la contraseña no son correctos.')
  await dialog.getByLabel('Contraseña').fill(NEW_PASSWORD)
  await dialog.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('heading', { name: FIRST_EXPENSE })).toBeVisible()
})

test('si la sesión deja de valer mientras se usa la app, vuelve a la pantalla de entrada', async ({ page }) => {
  await page.request.post('/api/auth/login', { data: { correo: E2E_ACCOUNT.correo, contrasena: E2E_ACCOUNT.contrasena } })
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
