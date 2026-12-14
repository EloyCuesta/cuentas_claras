import { defineConfig, devices } from '@playwright/test'
import { E2E_CODE } from './e2e/auth.ts'

/**
 * Pruebas de extremo a extremo en un navegador real (Chromium).
 * Antes de la primera ejecución: npx playwright install chromium
 *
 * Usan su propio servidor de API (puerto 3101) con su propia base MySQL
 * (cuentas_claras_e2e, que e2e/prepareDatabase.ts crea si falta y cada prueba
 * vacía) y su propia web (puerto 4174) apuntada a él. Nunca se reutiliza un
 * servidor ya abierto, así que no pueden tocar los datos reales (la base
 * cuentas_claras) ni el servidor de npm run dev. Con CUENTAS_TEST=1 el
 * servidor se niega a arrancar contra otra base.
 *
 * El servidor, el usuario y la contraseña de MySQL son los de CUENTAS_DB_* (del
 * entorno o de .env). El servidor de pruebas usa su propio código de acceso
 * (E2E_CODE) y su propia base: estas variables tienen prioridad sobre un .env
 * personal.
 */
const API_PORT = 3101
const WEB_PORT = 4174
const E2E_DATABASE = 'cuentas_claras_e2e'

export default defineConfig({
  testDir: './e2e',
  // La sustitución parcial .NET se prueba con su propio host y página de acceso.
  testIgnore: '**/dotnet/**',
  timeout: 30_000,
  // Todas comparten la base de datos de pruebas: van de una en una y cada una la vacía al empezar.
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    ...(process.env.CUENTAS_E2E_CHANNEL ? { channel: process.env.CUENTAS_E2E_CHANNEL } : {}),
    baseURL: `http://localhost:${WEB_PORT}/`,
    locale: 'es-ES',
    timezoneId: 'Europe/Madrid',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'escritorio', use: { ...devices['Desktop Chrome'] } },
    { name: 'movil', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      command: 'node --env-file-if-exists=.env --import tsx e2e/prepareDatabase.ts && npm run server:express',
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      env: { CUENTAS_PORT: String(API_PORT), CUENTAS_DB_NAME: E2E_DATABASE, CUENTAS_TEST: '1', CUENTAS_CODIGO: E2E_CODE },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npm run build:web:express && npm run preview:express -- --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}/`,
      env: { CUENTAS_API_URL: `http://127.0.0.1:${API_PORT}` },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
})
