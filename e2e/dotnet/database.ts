import { readFileSync } from 'node:fs'
import mysql from 'mysql2/promise'
import { DEFAULT_CATEGORIES } from '../../shared/finance/categories.ts'

/**
 * La base de la app completa contra .NET (playwright.dotnet.config.ts): solo esta, que cubren los permisos de
 * pruebas (`cuentas\_test\_%`, README «Pruebas»). El host .NET no tiene ruta de reinicio, así que las pruebas la
 * preparan y la vacían desde aquí, con SQL directo y fuera de la API. Nunca toca otra base.
 */
export const DOTNET_E2E_DATABASE = 'cuentas_test_e2e_dotnet'

/** La cuenta de ensayo de `fixtures/e2e-cuenta.json` (datos inventados): su correo, su contraseña y el hash de Identity. */
export interface E2eAccount {
  correo: string
  contrasena: string
  hash: string
}

/** Se lee desde la raíz del repositorio, donde Playwright ejecuta las pruebas. */
export const E2E_ACCOUNT: E2eAccount = JSON.parse(readFileSync('fixtures/e2e-cuenta.json', 'utf8')) as E2eAccount

interface DatabaseConfig {
  host: string
  port: number
  user: string
  password: string
  database: string
}

/**
 * El servidor, el usuario y la contraseña de CUENTAS_DB_* (del entorno o de .env, que carga playwright.dotnet.config.ts),
 * con los mismos valores por defecto que el host .NET; la base es siempre la del ensayo, nunca CUENTAS_DB_NAME.
 */
function config(): DatabaseConfig {
  const text = (name: string) => process.env[name]?.trim() || undefined
  const portText = text('CUENTAS_DB_PORT')
  const port = portText === undefined ? 3306 : Number(portText)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('[e2e .NET] CUENTAS_DB_PORT debe ser un número de puerto entre 1 y 65535.')
  const user = text('CUENTAS_DB_USER')
  if (!user) throw new Error('[e2e .NET] Falta CUENTAS_DB_USER: el usuario de MySQL de las pruebas (README, «Pruebas»).')
  // La contraseña no se recorta: puede empezar o terminar con espacios.
  return { host: text('CUENTAS_DB_HOST') ?? '127.0.0.1', port, user, password: process.env.CUENTAS_DB_PASSWORD ?? '', database: DOTNET_E2E_DATABASE }
}

async function withServer<T>(work: (connection: mysql.Connection) => Promise<T>): Promise<T> {
  const { database: _database, ...server } = config()
  const connection = await mysql.createConnection({ ...server, multipleStatements: false })
  try {
    return await work(connection)
  } finally {
    await connection.end()
  }
}

/** Antes de arrancar el host: la base vacía, con la colación de la aplicación. Sus tablas las crea el host al migrar. */
export function createDotnetDatabase(): Promise<void> {
  // El nombre es la constante de arriba: no viene de fuera.
  return withServer(async (connection) => {
    await connection.query(`CREATE DATABASE IF NOT EXISTS \`${DOTNET_E2E_DATABASE}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin`)
  })
}

/** Al terminar la suite. */
export function dropDotnetDatabase(): Promise<void> {
  return withServer(async (connection) => {
    await connection.query(`DROP DATABASE IF EXISTS \`${DOTNET_E2E_DATABASE}\``)
  })
}

/**
 * Las tablas en el orden de sus claves foráneas: primero lo que apunta a otras. Las pantry_* de la Despensa retirada
 * siguen en el esquema, pero la app ya no las escribe: no hace falta vaciarlas.
 */
const TABLES = [
  'purchase_adjustments', 'purchase_lines', 'purchases', 'movements', 'recurring_excluded_dates', 'recurring_rules', 'categories', 'meta',
] as const

/** Una conexión a la base del ensayo, comprobando antes que lo es: nunca otra. */
async function withE2eDatabase<T>(work: (connection: mysql.Connection) => Promise<T>): Promise<T> {
  const connection = await mysql.createConnection({ ...config(), multipleStatements: false })
  try {
    const [rows] = await connection.query<mysql.RowDataPacket[]>('SELECT DATABASE() AS name')
    if (rows[0]?.name !== DOTNET_E2E_DATABASE) throw new Error(`[e2e .NET] La conexión no está en ${DOTNET_E2E_DATABASE}: no se toca nada.`)
    return await work(connection)
  } finally {
    await connection.end()
  }
}

/**
 * Lo que hacía POST /api/test/reset de Express: la base como recién creada, en una transacción con el bloqueo de
 * finanzas, que es la fila del hogar inicial. Vacía la base entera a propósito: en el ensayo solo queda el hogar inicial
 * con sus 27 categorías y la cuenta de ensayo (E2E_ACCOUNT) como su titular, con su contraseña de siempre y sin tocar sus
 * sesiones. Los hogares, las cuentas, las invitaciones y los enlaces que hayan creado las pruebas se borran.
 */
export async function resetDotnetDatabase(): Promise<void> {
  await withE2eDatabase(async (connection) => {
    await connection.beginTransaction()
    try {
      await connection.query("SELECT id FROM households WHERE id = 'hogar-inicial' FOR UPDATE")
      // Primero lo de las cuentas que crean las pruebas (sus sesiones se van con ellas), después las finanzas de todos
      // los hogares y, al final, los hogares que no son el inicial.
      await connection.query('DELETE FROM account_tokens')
      await connection.query("DELETE FROM users WHERE id <> 'usuario-e2e'")
      for (const table of TABLES) await connection.query(`DELETE FROM ${table}`)
      // La cuenta de ensayo suelta su hogar personal (lo crea la API en su primera petición con sesión) antes de borrarlo.
      await connection.query('UPDATE users SET personal_household_id = NULL')
      await connection.query("DELETE FROM households WHERE id <> 'hogar-inicial'")
      // DEFAULT_CATEGORIES pone cada principal antes que sus subcategorías (clave foránea parent_id).
      for (const category of DEFAULT_CATEGORIES) {
        await connection.execute(
          // Todas las filas son del hogar inicial, el que crea la migración 008.
          "INSERT INTO categories (household_id, id, name, type, parent_id, order_index, budget_cents) VALUES ('hogar-inicial', ?, ?, ?, ?, ?, ?)",
          [category.id, category.name, category.type, category.parentId, category.order, category.budgetCents],
        )
      }
      // La cuenta de ensayo, con su hash fijo: si ya está, se le devuelve la contraseña de siempre.
      await connection.execute(
        'INSERT INTO users (id, email, email_key, name, password_hash, security_stamp, email_confirmed, household_id, role, created_at) ' +
          "VALUES ('usuario-e2e', ?, ?, 'Persona de prueba', ?, 'sello-e2e', 1, 'hogar-inicial', 'titular', '2026-12-17T10:00:00.000Z') AS nueva " +
          'ON DUPLICATE KEY UPDATE password_hash = nueva.password_hash, name = nueva.name, household_id = nueva.household_id, role = nueva.role',
        [E2E_ACCOUNT.correo, E2E_ACCOUNT.correo, E2E_ACCOUNT.hash],
      )
      await connection.query("UPDATE households SET name = 'Mi hogar' WHERE id = 'hogar-inicial'")
      await connection.commit()
    } catch (error) {
      await connection.rollback()
      throw error
    }
  })
}

/** Hace caducar las invitaciones pendientes de ese correo (como si hubieran pasado sus 7 días). */
export async function expireInvitations(email: string): Promise<void> {
  await withE2eDatabase(async (connection) => {
    await connection.execute("UPDATE account_tokens SET expires_at = 1 WHERE purpose = 'invitacion' AND email_key = ?", [email])
  })
}
