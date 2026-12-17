import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Vigila las reglas de dependencia del código TypeScript (docs/arquitectura.md y docs/frontend.md) leyendo los imports
 * de cada archivo .ts y .tsx de ocr/, shared/, src/ y tools/. Si falla, el mensaje dice qué archivo, qué import y qué
 * regla se rompe. También que Express, el importador y el esquema SQLite no vuelven (RET-04) y cómo arranca .NET.
 *
 * Los tests y shared/testing/ quedan fuera de las reglas.
 * La API .NET se vigila al compilar y con backend/tests/CuentasClaras.Tests/ArchitectureTests.cs:
 * referencias de ensamblados, firmas y cuerpos IL; Vitest conserva las reglas de TypeScript.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url)).split('\\').join('/')

/** Archivos .ts y .tsx de una carpeta, con su ruta desde la raíz y con «/». */
function sourceFiles(folder: string): string[] {
  const found: string[] = []
  const walk = (dir: string) => {
    if (!existsSync(`${ROOT}${dir}`)) return
    for (const entry of readdirSync(`${ROOT}${dir}`, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && path !== 'server/data') walk(path)
      } else if (/\.tsx?$/.test(entry.name)) {
        found.push(path)
      }
    }
  }
  walk(folder)
  return found.sort()
}

/** El código sin comentarios (respetando las cadenas), para no confundir un ejemplo con un import. */
function stripComments(code: string): string {
  let out = ''
  let quote: string | null = null
  for (let i = 0; i < code.length; i++) {
    const char = code[i]
    if (quote) {
      out += char
      if (char === '\\') out += code[++i] ?? ''
      else if (char === quote) quote = null
    } else if (char === '/' && code[i + 1] === '/') {
      while (i < code.length && code[i] !== '\n') i++
      out += '\n'
    } else if (char === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2)
      out += code.slice(i, end === -1 ? code.length : end + 2).replace(/[^\n]/g, ' ')
      i = end === -1 ? code.length : end + 1
    } else {
      if (char === "'" || char === '"' || char === '`') quote = char
      out += char
    }
  }
  return out
}

interface Import {
  specifier: string
  /** Ruta desde la raíz para los imports del repositorio (relativos o #shared/), o null para los paquetes. */
  target: string | null
  /** Los nombres importados entre llaves, si los hay. */
  names: string[]
}

/** `… from '…'` (imports y reexports), `import('…')` e `import '…'`. */
const SPECIFIERS = [/\bfrom\s*(['"])([^'"]+)\1/g, /\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g, /^\s*import\s*(['"])([^'"]+)\1/gm]
/** Los nombres entre llaves de `import { a, type B } from '…'`. */
const NAMED = /\bimport\s+(?:type\s+)?(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2/g

function importsOf(file: string): Import[] {
  const code = stripComments(readFileSync(`${ROOT}${file}`, 'utf8'))
  const names = new Map<string, string[]>()
  for (const match of code.matchAll(NAMED)) {
    const list = match[1].split(',').map((n) => n.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0])
    names.set(match[3], [...(names.get(match[3]) ?? []), ...list.filter(Boolean)])
  }
  const found: Import[] = []
  for (const pattern of SPECIFIERS) {
    for (const match of code.matchAll(pattern)) {
      const specifier = match[2]
      let target: string | null = null
      if (specifier.startsWith('.')) target = posix.normalize(posix.join(posix.dirname(file), specifier))
      else if (specifier.startsWith('#shared/')) target = specifier.slice(1)
      found.push({ specifier, target, names: names.get(specifier) ?? [] })
    }
  }
  return found
}

const isTest = (file: string) => /\.test\.tsx?$/.test(file)
const isExempt = (file: string) => isTest(file) || file.startsWith('shared/testing/') || file === 'src/test/setup.ts'

type Rule = (file: string, imp: Import) => string | null

/** Reglas de shared/, ocr/ y tools/ (docs/arquitectura.md, «El código TypeScript»). */
const CODE_RULES: Rule[] = [
  // shared/: solo shared/, sin paquetes ni node:*.
  (file, imp) => {
    if (!file.startsWith('shared/')) return null
    if (imp.target === null) return 'shared/ no importa paquetes ni node:* (es lógica pura que usan la web y las herramientas)'
    return imp.target.startsWith('shared/') ? null : 'shared/ solo importa de shared/'
  },
  // ocr/: el OCR de los tickets. Su carpeta, shared/ y librerías: ni tools/ ni la web.
  (file, imp) => {
    if (!file.startsWith('ocr/') || imp.target === null) return null
    return imp.target.startsWith('ocr/') || imp.target.startsWith('shared/') ? null : 'ocr/ solo importa su carpeta, shared/ y librerías'
  },
  // Desde fuera, ocr/ se usa por su index.ts (ocrWorker.ts no se importa: lo lanza .NET como proceso).
  (file, imp) => {
    if (file.startsWith('ocr/') || !imp.target?.startsWith('ocr/')) return null
    return imp.target === 'ocr/index.ts' ? null : 'de ocr/ solo se importa su index.ts'
  },
  // tools/banco-tickets/: el banco de medida de los tickets. El lector real (ocr/index.ts), shared/ y,
  // desde su página del navegador, la preparación de imágenes de la web: lo mismo que usa la app, nada más.
  (file, imp) => {
    if (!file.startsWith('tools/banco-tickets/') || imp.target === null) return null
    const allowed =
      imp.target.startsWith('tools/banco-tickets/') ||
      imp.target.startsWith('shared/') ||
      imp.target === 'ocr/index.ts' ||
      (file.startsWith('tools/banco-tickets/pagina/') && imp.target === 'src/features/tickets/ticketImages.ts')
    return allowed ? null : 'el banco de tickets importa su carpeta, shared/, ocr/index.ts y, desde su página, ticketImages.ts de la web'
  },
  // La web no importa el OCR: lo lanza la API.
  (file, imp) => (file.startsWith('src/') && imp.target?.startsWith('ocr/') ? 'src/ no importa nada de ocr/' : null),
]

/** Feature de un archivo de la web: src/features/<feature>/… */
const featureOf = (path: string) => /^src\/features\/([^/]+)\//.exec(path)?.[1] ?? null

/** Los únicos archivos que pueden pedir datos al servidor: el cliente y el de cada feature. */
const API_CLIENTS = /^src\/(api\/client\.ts|features\/[^/]+\/api\.ts|features\/finance\/ApiFinanceRepository\.ts)$/

/** Reglas de la web (docs/frontend.md, «Reglas de la web»). */
const WEB_RULES: Rule[] = [
  // api/: el cliente de la API, sin nada de la interfaz.
  (file, imp) => {
    if (!file.startsWith('src/api/') || imp.target === null) return null
    return imp.target.startsWith('src/api/') || imp.target.startsWith('shared/') ? null : 'src/api/ solo importa src/api/ y shared/'
  },
  // ui/: componentes genéricos, sin features ni API.
  (file, imp) => {
    if (!file.startsWith('src/ui/') || imp.target === null) return null
    return imp.target.startsWith('src/ui/') || imp.target.startsWith('shared/') ? null : 'src/ui/ solo importa src/ui/ y shared/ (nada de las features ni de la API)'
  },
  // Una feature: ui/, api/, shared/, lo suyo y, de otra feature, solo su index.ts.
  (file, imp) => {
    const own = featureOf(file)
    if (!own || imp.target === null) return null
    const other = featureOf(imp.target)
    if (other && other !== own) {
      if (own === 'tickets' && other === 'finance') {
        return 'el escáner no carga las cuentas: Finance le da la lectura (TicketReader) y no al revés'
      }
      return imp.target === `src/features/${other}/index.ts` ? null : `de otra feature solo se importa su index.ts (src/features/${other}/index.ts)`
    }
    const allowed =
      imp.target.startsWith(`src/features/${own}/`) ||
      imp.target.startsWith('src/ui/') ||
      imp.target.startsWith('src/api/') ||
      imp.target.startsWith('shared/')
    return allowed ? null : 'una feature importa src/ui/, src/api/, shared/, lo suyo y el index.ts de otras features'
  },
  // La raíz (main, Root, App, GuestApp): features por su index.ts, ui/, api/ y shared/.
  (file, imp) => {
    if (!/^src\/[^/]+\.tsx?$/.test(file) || imp.target === null) return null
    const allowed =
      /^src\/[^/]+$/.test(imp.target) ||
      /^src\/features\/[^/]+\/index\.ts$/.test(imp.target) ||
      imp.target.startsWith('src/ui/') ||
      imp.target.startsWith('src/api/') ||
      imp.target.startsWith('shared/')
    return allowed ? null : 'la raíz de la web importa las features por su index.ts, src/ui/, src/api/ y shared/'
  },
  // Solo los clientes de la API hacen peticiones.
  (file, imp) => {
    if (imp.target !== 'src/api/client.ts' || !imp.names.includes('apiRequest') || API_CLIENTS.test(file)) return null
    return 'solo src/api/client.ts y el cliente de cada feature (api.ts o ApiFinanceRepository.ts) hacen peticiones; los componentes usan hooks o providers'
  },
]

/** Node y sus globales fuera de shared/: es lógica pura, igual en el navegador. */
const NODE_GLOBALS = /\bBuffer\b|\bprocess\./

function violations(files: string[], rules: Rule[]): string[] {
  const found: string[] = []
  for (const file of files) {
    if (isExempt(file)) continue
    for (const imp of importsOf(file)) {
      for (const rule of rules) {
        const broken = rule(file, imp)
        if (broken) found.push(`${file}: importa '${imp.specifier}'${imp.target ? ` (${imp.target})` : ''}. Regla: ${broken}`)
      }
    }
  }
  return found
}

/** Lo que no se ve en los imports: los globales de Node en el código puro y fetch fuera del cliente de la API. */
function codeViolations(files: string[]): string[] {
  const found: string[] = []
  for (const file of files) {
    if (isExempt(file)) continue
    const code = stripComments(readFileSync(`${ROOT}${file}`, 'utf8'))
    if (file.startsWith('shared/') && NODE_GLOBALS.test(code)) {
      found.push(`${file}: usa Buffer o process. Regla: shared/ es lógica pura, sin Node`)
    }
    if (file.startsWith('src/') && file !== 'src/api/client.ts' && /\bfetch\s*\(/.test(code)) {
      found.push(`${file}: usa fetch. Regla: las peticiones salen de src/api/client.ts (apiRequest)`)
    }
  }
  return found
}

const ocrFiles = sourceFiles('ocr')
const sharedFiles = sourceFiles('shared')
const webFiles = sourceFiles('src')
const toolFiles = sourceFiles('tools')

type Package = Record<'dependencies' | 'devDependencies' | 'scripts', Record<string, string>>
const readPackage = () => JSON.parse(readFileSync(`${ROOT}package.json`, 'utf8')) as Package

describe('arquitectura', () => {
  it('encuentra el código que vigila (si no, el test pasaría sin comprobar nada)', () => {
    expect(sharedFiles.length).toBeGreaterThan(30)
    expect(webFiles.length).toBeGreaterThan(50)
    expect(toolFiles.length).toBeGreaterThan(5)
    expect(ocrFiles).toContain('ocr/index.ts')
    expect(ocrFiles).toContain('ocr/ocrWorker.ts')
    const features = [...new Set(webFiles.map(featureOf).filter(Boolean))].sort()
    expect(features).toEqual(['auth', 'finance', 'tickets'])
    for (const feature of features) expect(webFiles, `falta src/features/${feature}/index.ts`).toContain(`src/features/${feature}/index.ts`)
  })

  it('ocr/, shared/ y tools/ cumplen las reglas de dependencia', () => {
    const found = violations([...ocrFiles, ...sharedFiles, ...webFiles, ...toolFiles], CODE_RULES)
    expect(found, found.join('\n')).toEqual([])
  })

  it('Express, el importador y el esquema SQLite no vuelven (RET-04): de server/ solo queda data/, fuera de git', () => {
    expect(sourceFiles('server'), 'código en server/').toEqual([])
    for (const gone of ['tools/importer', 'tools/sqlite', 'tsconfig.server.json', 'playwright.config.ts']) {
      expect(existsSync(`${ROOT}${gone}`), `${gone} ya no existe`).toBe(false)
    }
    const pkg = readPackage()
    for (const name of ['express', '@types/express', 'better-sqlite3', '@types/better-sqlite3']) {
      expect(Object.keys(pkg.dependencies), name).not.toContain(name)
      expect(Object.keys(pkg.devDependencies), name).not.toContain(name)
    }
    expect(Object.keys(pkg.scripts).filter((name) => /express|sqlite/.test(name) || /server\/|tools\/(importer|sqlite)/.test(pkg.scripts[name]))).toEqual([])
    // Nada importa lo que se fue: ni los tests, ni las pruebas en navegador, ni la configuración.
    const everything = [...ocrFiles, ...sharedFiles, ...webFiles, ...toolFiles, ...sourceFiles('e2e'), ...sourceFiles('tests'),
      'vite.config.ts', 'playwright.dotnet.config.ts']
    const found = everything.filter((file) => importsOf(file).some((imp) =>
      /^(express|better-sqlite3)(\/|$)/.test(imp.specifier) || imp.target?.startsWith('server/') || imp.target?.startsWith('tools/importer/') || imp.target?.startsWith('tools/sqlite/')))
    expect(found, `importan lo retirado: ${found.join(', ')}`).toEqual([])
    // La web ya no se compila para dos backends.
    expect(readFileSync(`${ROOT}vite.config.ts`, 'utf8')).not.toMatch(/express|__CUENTAS_BACKEND__/)
  })

  it('mysql2 es de desarrollo: solo lo usan los ayudantes de las pruebas en navegador', () => {
    const pkg = readPackage()
    expect(Object.keys(pkg.dependencies)).not.toContain('mysql2')
    expect(Object.keys(pkg.devDependencies)).toContain('mysql2')
    const users = [...ocrFiles, ...sharedFiles, ...webFiles, ...toolFiles, ...sourceFiles('e2e'), ...sourceFiles('tests')]
      .filter((file) => importsOf(file).some((imp) => /^mysql2(\/|$)/.test(imp.specifier)))
    expect(users).toEqual(['e2e/dotnet/database.ts'])
  })

  it('tsx es una dependencia de ejecución: con él arranca el OCR del host .NET', () => {
    const pkg = readPackage()
    expect(Object.keys(pkg.dependencies)).toContain('tsx')
    expect(Object.keys(pkg.devDependencies)).not.toContain('tsx')
    // NodeTicketReader lanza el worker del OCR con «node --import tsx».
    const nodeReader = readFileSync(`${ROOT}backend/src/CuentasClaras.Infrastructure/Tickets/NodeTicketReader.cs`, 'utf8')
    expect(nodeReader).toContain('"tsx"')
    // Y busca el worker en ocr/ (RET-01).
    expect(nodeReader).toContain('DefaultScript = "ocr/ocrWorker.ts"')
  })

  it('arranca .NET: el desarrollo, el servidor y las pruebas en navegador', () => {
    const { scripts } = readPackage()
    expect(scripts.dev).toBe('npm run dev:dotnet')
    expect(scripts['dev:server']).toBe('npm run dev:dotnet:api')
    expect(scripts.server).toBe('npm run server:dotnet')
    expect(scripts['test:e2e']).toContain('npm run test:e2e:dotnet')
    // Los de .NET: la API con el .env (el entorno manda sobre él) y la web en el modo dotnet.
    const api = 'backend/src/CuentasClaras.Api/CuentasClaras.Api.csproj -- --env-file-if-exists=.env'
    expect(scripts['dev:dotnet']).toContain('npm:dev:dotnet:api')
    expect(scripts['dev:dotnet']).toContain('npm:dev:dotnet:web')
    // En el móvil: la API y la web abierta a la red en una sola orden (con dev:web solo, /api no responde).
    expect(scripts['dev:movil']).toContain('npm:dev:dotnet:api')
    expect(scripts['dev:movil']).toContain('vite --mode dotnet --host')
    expect(scripts['dev:dotnet:api']).toContain(api)
    expect(scripts['server:dotnet']).toContain(api)
    for (const name of ['dev:dotnet:web', 'build:web:dotnet', 'preview:dotnet']) expect(scripts[name]).toMatch(/--mode dotnet$/)
  })

  it('la web cumple las reglas de dependencia', () => {
    const found = violations(webFiles, WEB_RULES)
    expect(found, found.join('\n')).toEqual([])
  })

  it('Node fuera de shared/ y fetch solo en el cliente de la API', () => {
    const found = codeViolations([...sharedFiles, ...webFiles])
    expect(found, found.join('\n')).toEqual([])
  })
})
