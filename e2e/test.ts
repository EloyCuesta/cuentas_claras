import { test as base, type Browser, type BrowserContext } from '@playwright/test'

export { expect, type Locator, type Page } from '@playwright/test'

/**
 * El `test` de las pruebas de la app, contra el host .NET. Desde TIC-04 tiene todas las rutas, así que no se responde
 * nada en el navegador: todo va al servidor de verdad.
 */
export const test = base

/** Otro móvil: un contexto nuevo del navegador, en español y con la hora de Madrid, como el de cada prueba. */
export async function newPhone(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ locale: 'es-ES', timezoneId: 'Europe/Madrid' })
}
