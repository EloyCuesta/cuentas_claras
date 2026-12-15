import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Vigila las reglas de dependencia de docs/arquitectura.md leyendo los imports
 * de cada archivo .ts y .tsx de server/, ocr/, shared/, src/ y tools/. Si falla, el
 * mensaje dice qué archivo, qué import y qué regla se rompe. También que los
 * puertos de persistencia son async (MySQL) y que better-sqlite3 solo lo usa
 * tools/, como dependencia de desarrollo.
 *
 * Los tests, server/common/testing/ y shared/testing/ quedan fuera de las reglas.
 * La API .NET se vigila al compilar y con backend/tests/CuentasClaras.Tests/ArchitectureTests.cs:
 * referencias de ensamblados, firmas y cuerpos IL; Vitest conserva las reglas de TypeScript.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url)).split('\\').join('/')

/** Archivos .ts y .tsx de una carpeta, con su ruta desde la raíz y con «/». */
function sourceFiles(folder: string): string[] {
  const found: string[] = []
  const walk = (dir: string) => {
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
const isExempt = (file: string) =>
  isTest(file) || file.startsWith('server/common/testing/') || file.startsWith('shared/testing/') || file === 'src/test/setup.ts'
/** Módulo del servidor y capa de un archivo: server/modules/<módulo>/<capa>/… */
function serverModule(path: string): { module: string; layer: string } | null {
  const match = /^server\/modules\/([^/]+)\/(?:([^/]+)\/)?/.exec(path)
  if (!match) return null
  return { module: match[1], layer: match[2] ?? (path.endsWith('/index.ts') ? 'index' : 'raíz') }
}

/** Carpeta de tecnología de un adaptador: server/modules/<m>/adapters/<tecnología>/… */
const adapterTech = (path: string) => /^server\/modules\/[^/]+\/adapters\/([^/]+)\//.exec(path)?.[1] ?? null

type Rule = (file: string, imp: Import) => string | null

/** Reglas del servidor y de shared/ (docs/arquitectura.md, «Reglas de dependencia»). */
const SERVER_RULES: Rule[] = [
  // shared/: solo shared/, sin paquetes ni node:*.
  (file, imp) => {
    if (!file.startsWith('shared/')) return null
    if (imp.target === null) return 'shared/ no importa paquetes ni node:* (es lógica pura que usan la web y el servidor)'
    return imp.target.startsWith('shared/') ? null : 'shared/ solo importa de shared/'
  },
  // domain/: shared/ y su propio domain/.
  (file, imp) => {
    const own = serverModule(file)
    if (!own || own.layer !== 'domain') return null
    if (imp.target === null) return 'domain/ no importa paquetes ni node:*'
    return imp.target.startsWith('shared/') || imp.target.startsWith(`server/modules/${own.module}/domain/`)
      ? null
      : 'domain/ solo importa shared/ y su propio domain/'
  },
  // application/: su domain, su application, shared/, common/errors.ts y common/ports.ts.
  (file, imp) => {
    const own = serverModule(file)
    if (!own || own.layer !== 'application') return null
    if (imp.target === null) return 'application/ no importa paquetes ni node:* (Express, mysql2, tesseract.js…): van en adapters/ o detrás de un puerto'
    const allowed =
      imp.target.startsWith('shared/') ||
      imp.target.startsWith(`server/modules/${own.module}/domain/`) ||
      imp.target.startsWith(`server/modules/${own.module}/application/`) ||
      imp.target === 'server/common/errors.ts' ||
      imp.target === 'server/common/ports.ts'
    return allowed ? null : 'application/ solo importa su domain/ y su application/, shared/, common/errors.ts y common/ports.ts'
  },
  // adapters/: su application y su domain, su propia carpeta de adaptador, shared/, common/ y librerías.
  (file, imp) => {
    const own = serverModule(file)
    if (!own || own.layer !== 'adapters' || imp.target === null) return null
    const allowed =
      imp.target.startsWith('shared/') ||
      imp.target === 'ocr/index.ts' ||
      (imp.target.startsWith('server/common/') && !imp.target.startsWith('server/common/testing/')) ||
      imp.target.startsWith(`server/modules/${own.module}/domain/`) ||
      imp.target.startsWith(`server/modules/${own.module}/application/`) ||
      imp.target.startsWith(`server/modules/${own.module}/adapters/${adapterTech(file)}/`)
    return allowed ? null : 'un adaptador importa su application/ y su domain/, shared/, common/, ocr/index.ts y librerías; ni otros módulos ni otros adaptadores'
  },
  // index.ts de un módulo: todo su módulo, common/, shared/ y librerías; de otro módulo, solo su index.ts.
  (file, imp) => {
    const own = serverModule(file)
    if (!own || own.layer !== 'index' || imp.target === null) return null
    const other = serverModule(imp.target)
    if (other && other.module !== own.module) {
      return imp.target === `server/modules/${other.module}/index.ts` ? null : `de otro módulo solo se importa su index.ts (server/modules/${other.module}/index.ts)`
    }
    const allowed =
      imp.target.startsWith(`server/modules/${own.module}/`) ||
      imp.target.startsWith('shared/') ||
      imp.target === 'ocr/index.ts' ||
      (imp.target.startsWith('server/common/') && !imp.target.startsWith('server/common/testing/'))
    return allowed ? null : 'el index.ts de un módulo importa su módulo, common/, shared/, ocr/index.ts y, de otros módulos, su index.ts'
  },
  // Cualquier archivo de un módulo: de otro módulo, nada (lo conecta app.ts).
  (file, imp) => {
    const own = serverModule(file)
    const other = imp.target ? serverModule(imp.target) : null
    if (!own || !other || own.module === other.module || own.layer === 'index') return null
    return `un módulo no usa el interior de otro (${imp.target}): app.ts conecta los módulos a través de su index.ts`
  },
  // Archivos sueltos en la raíz de un módulo (fuera de domain/, application/ y adapters/): no debería haberlos.
  (file) => {
    const own = serverModule(file)
    return own && own.layer === 'raíz' ? 'un módulo tiene index.ts, domain/, application/ y adapters/; nada más en su raíz' : null
  },
  // common/: transversal, sin módulos.
  (file, imp) => {
    if (!file.startsWith('server/common/') || imp.target === null) return null
    const allowed = imp.target.startsWith('server/common/') || imp.target.startsWith('shared/')
    return allowed ? null : 'common/ no importa módulos ni app.ts: es transversal y no sabe nada del negocio'
  },
  // Todo server/: nada de SQLite ni de las herramientas (el importador y el esquema de antes).
  (file, imp) => {
    if (!file.startsWith('server/')) return null
    if (imp.specifier === 'better-sqlite3') return 'el servidor no usa SQLite: better-sqlite3 solo está en tools/ (el importador y sus pruebas)'
    return imp.target?.startsWith('tools/') ? 'el servidor no importa tools/: las herramientas usan el servidor, no al revés' : null
  },
  // ocr/: el OCR de los tickets. Su carpeta, shared/ y librerías: ni el servidor, ni tools/, ni la web.
  (file, imp) => {
    if (!file.startsWith('ocr/') || imp.target === null) return null
    return imp.target.startsWith('ocr/') || imp.target.startsWith('shared/') ? null : 'ocr/ solo importa su carpeta, shared/ y librerías'
  },
  // Desde fuera, ocr/ se usa por su index.ts (ocrWorker.ts no se importa: lo lanza .NET como proceso).
  (file, imp) => {
    if (file.startsWith('ocr/') || !imp.target?.startsWith('ocr/')) return null
    return imp.target === 'ocr/index.ts' ? null : 'de ocr/ solo se importa su index.ts'
  },
  // tools/sqlite/: las migraciones de SQLite de antes; librerías, shared/ (las categorías iniciales) y sí misma.
  (file, imp) => {
    if (!file.startsWith('tools/sqlite/') || imp.target === null) return null
    return imp.target.startsWith('tools/sqlite/') || imp.target.startsWith('shared/') ? null : 'tools/sqlite/ solo importa librerías, shared/ y su propia carpeta'
  },
  // tools/importer/: usa la conexión de MySQL del servidor (server/common/) y el esquema de antes, nunca los módulos.
  (file, imp) => {
    if (!file.startsWith('tools/importer/') || imp.target === null) return null
    const allowed =
      imp.target.startsWith('tools/importer/') ||
      imp.target.startsWith('tools/sqlite/') ||
      imp.target.startsWith('shared/') ||
      (imp.target.startsWith('server/common/') && !imp.target.startsWith('server/common/testing/'))
    return allowed ? null : 'el importador importa su carpeta, tools/sqlite/, server/common/ y shared/: ni los módulos ni app.ts (carga las tablas tal cual, sin casos de uso)'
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
  // app.ts e index.ts: la raíz de composición solo conoce el index.ts de cada módulo y common/.
  (file, imp) => {
    if ((file !== 'server/app.ts' && file !== 'server/index.ts') || imp.target === null) return null
    const allowed =
      imp.target === 'server/app.ts' ||
      /^server\/modules\/[^/]+\/index\.ts$/.test(imp.target) ||
      (imp.target.startsWith('server/common/') && !imp.target.startsWith('server/common/testing/'))
    return allowed ? null : 'app.ts e index.ts solo importan el index.ts de cada módulo y common/'
  },
  // La web no importa nada del servidor.
  (file, imp) => (file.startsWith('src/') && (imp.target?.startsWith('server/') || imp.target?.startsWith('ocr/')) ? 'src/ no importa nada de server/ ni de ocr/' : null),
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

/** Node y sus globales fuera de shared/, domain/ y application/: van en adaptadores o detrás de un puerto. */
const NODE_GLOBALS = /\bBuffer\b|\bprocess\./

function pureLayer(file: string): boolean {
  const own = serverModule(file)
  return file.startsWith('shared/') || own?.layer === 'domain' || own?.layer === 'application'
}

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
    if (pureLayer(file) && NODE_GLOBALS.test(code)) {
      found.push(`${file}: usa Buffer o process. Regla: lo de Node va en un adaptador o detrás de un puerto`)
    }
    if (file.startsWith('src/') && file !== 'src/api/client.ts' && /\bfetch\s*\(/.test(code)) {
      found.push(`${file}: usa fetch. Regla: las peticiones salen de src/api/client.ts (apiRequest)`)
    }
  }
  return found
}

const serverFiles = sourceFiles('server')
const ocrFiles = sourceFiles('ocr')
const sharedFiles = sourceFiles('shared')
const webFiles = sourceFiles('src')
const toolFiles = sourceFiles('tools')

/** Métodos de una interfaz de application/ports.ts (o de common/ports.ts) que no devuelven Promise. */
function syncMethods(portsFile: string, name: string): string[] | null {
  const code = stripComments(readFileSync(`${ROOT}${portsFile}`, 'utf8'))
  const body = new RegExp(`export interface ${name}\\b[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(code)?.[1]
  if (body === undefined) return null
  // Cada método en una línea: «nombre(argumentos): Tipo».
  return [...body.matchAll(/^\s*(\w+)(?:<[^>]*>)?\((.*)\):\s*(.+)$/gm)].filter((m) => !m[3].startsWith('Promise<')).map((m) => m[1])
}

/** Los puertos que implementa cada adaptador mysql/ («class X implements Puerto»), con el archivo de su módulo. */
function mysqlPorts(): { adapter: string; port: string; portsFile: string }[] {
  return serverFiles
    .filter((file) => /^server\/modules\/[^/]+\/adapters\/mysql\//.test(file) && !isTest(file))
    .flatMap((file) => {
      const module = serverModule(file)!.module
      const code = stripComments(readFileSync(`${ROOT}${file}`, 'utf8'))
      return [...code.matchAll(/class\s+\w+\s+implements\s+(\w+)/g)].map((m) => ({
        adapter: file,
        port: m[1],
        portsFile: `server/modules/${module}/application/ports.ts`,
      }))
    })
}

describe('arquitectura', () => {
  it('encuentra el código que vigila (si no, el test pasaría sin comprobar nada)', () => {
    expect(serverFiles.length).toBeGreaterThan(80)
    expect(sharedFiles.length).toBeGreaterThan(30)
    expect(webFiles.length).toBeGreaterThan(50)
    const modules = [...new Set(serverFiles.map((f) => serverModule(f)?.module).filter(Boolean))].sort()
    expect(modules).toEqual(['auth', 'finance', 'health', 'pantry', 'tickets'])
    for (const module of modules) expect(serverFiles, `falta server/modules/${module}/index.ts`).toContain(`server/modules/${module}/index.ts`)
    const features = [...new Set(webFiles.map(featureOf).filter(Boolean))].sort()
    expect(features).toEqual(['auth', 'finance', 'pantry', 'tickets'])
    for (const feature of features) expect(webFiles, `falta src/features/${feature}/index.ts`).toContain(`src/features/${feature}/index.ts`)
  })

  it('el servidor, ocr/, shared/ y tools/ cumplen las reglas de dependencia', () => {
    expect(toolFiles.length).toBeGreaterThan(5)
    expect(ocrFiles).toContain('ocr/index.ts')
    expect(ocrFiles).toContain('ocr/ocrWorker.ts')
    const found = violations([...serverFiles, ...ocrFiles, ...sharedFiles, ...webFiles, ...toolFiles], SERVER_RULES)
    expect(found, found.join('\n')).toEqual([])
  })

  it('better-sqlite3 solo se importa en tools/, tampoco en los tests de fuera, y es una dependencia de desarrollo', () => {
    const isSqlite = (imp: Import) => imp.specifier === 'better-sqlite3' || imp.specifier.startsWith('better-sqlite3/')
    // Aquí no se salta nada: ni los tests ni sus ayudantes, ni las pruebas en navegador ni la configuración.
    const outside = [
      ...serverFiles,
      ...ocrFiles,
      ...sharedFiles,
      ...webFiles,
      ...sourceFiles('e2e'),
      ...sourceFiles('tests'),
      'vite.config.ts',
      'playwright.dotnet.config.ts',
    ]
    const found = outside.filter((file) => importsOf(file).some(isSqlite))
    expect(found, `importan better-sqlite3 fuera de tools/: ${found.join(', ')}`).toEqual([])
    // Y el comprobador lo ve donde sí está.
    expect(toolFiles.filter((file) => importsOf(file).some(isSqlite))).toContain('tools/sqlite/openSqlite.ts')

    const pkg = JSON.parse(readFileSync(`${ROOT}package.json`, 'utf8')) as Record<'dependencies' | 'devDependencies', Record<string, string>>
    expect(Object.keys(pkg.dependencies)).not.toContain('better-sqlite3')
    expect(Object.keys(pkg.devDependencies)).toContain('better-sqlite3')
    expect(Object.keys(pkg.dependencies)).toContain('mysql2')
  })

  it('tsx es una dependencia de ejecución: con él arrancan Express (npm run server:express) y el OCR del host .NET', () => {
    const pkg = JSON.parse(readFileSync(`${ROOT}package.json`, 'utf8')) as Record<'dependencies' | 'devDependencies' | 'scripts', Record<string, string>>
    expect(Object.keys(pkg.dependencies)).toContain('tsx')
    expect(Object.keys(pkg.devDependencies)).not.toContain('tsx')
    expect(pkg.scripts['server:express']).toMatch(/^tsx /)
    // NodeTicketReader lanza el worker del OCR con «node --import tsx».
    const nodeReader = readFileSync(`${ROOT}backend/src/CuentasClaras.Infrastructure/Tickets/NodeTicketReader.cs`, 'utf8')
    expect(nodeReader).toContain('"tsx"')
    // Y busca el worker en ocr/, fuera de server/ (RET-01).
    expect(nodeReader).toContain('DefaultScript = "ocr/ocrWorker.ts"')
  })

  it('las pruebas en navegador y las de tests/ no importan nada de server/ (RET-02)', () => {
    const files = [...sourceFiles('e2e'), ...sourceFiles('tests'), 'playwright.dotnet.config.ts']
    const found = files.filter((file) => importsOf(file).some((imp) => imp.target?.startsWith('server/')))
    expect(found, `importan server/: ${found.join(', ')}`).toEqual([])
    expect(existsSync(`${ROOT}playwright.config.ts`), 'la configuración de Playwright de Express ya no existe').toBe(false)
  })

  it('arranca .NET por defecto y conserva Express como vuelta atrás explícita', () => {
    const pkg = JSON.parse(readFileSync(`${ROOT}package.json`, 'utf8')) as Record<'scripts', Record<string, string>>
    const { scripts } = pkg
    expect(scripts.dev).toBe('npm run dev:dotnet')
    expect(scripts['dev:server']).toBe('npm run dev:dotnet:api')
    expect(scripts.server).toBe('npm run server:dotnet')
    expect(scripts['test:e2e']).toContain('npm run test:e2e:dotnet')
    expect(scripts['test:e2e:express']).toBeUndefined()
    expect(scripts['dev:express']).toContain('npm:dev:express:api')
    expect(scripts['dev:express']).toContain('npm:dev:express:web')
    expect(scripts['server:express']).toContain('server/index.ts')
    for (const name of ['dev:express:web', 'build:web:express', 'preview:express']) expect(scripts[name]).toMatch(/--mode express$/)
    // Los de .NET: la API con el .env (el entorno manda sobre él) y la web en el modo dotnet de vite.config.ts.
    const api = 'backend/src/CuentasClaras.Api/CuentasClaras.Api.csproj -- --env-file-if-exists=.env'
    expect(scripts['dev:dotnet']).toContain('npm:dev:dotnet:api')
    expect(scripts['dev:dotnet']).toContain('npm:dev:dotnet:web')
    expect(scripts['dev:dotnet:api']).toContain(api)
    expect(scripts['server:dotnet']).toContain(api)
    for (const name of ['dev:dotnet:web', 'build:web:dotnet', 'preview:dotnet']) expect(scripts[name]).toMatch(/--mode dotnet$/)
  })

  it('los puertos de persistencia y la unidad de trabajo son async: todos sus métodos devuelven Promise', () => {
    const ports = mysqlPorts()
    expect(ports.map((p) => p.port).sort()).toEqual(['FinanceStore', 'PantryRepository', 'TicketRepository'])
    const checked = [
      ...ports.map(({ port, portsFile }) => ({ port, portsFile })),
      { port: 'PantryGateway', portsFile: 'server/modules/tickets/application/ports.ts' },
      { port: 'UnitOfWork', portsFile: 'server/common/ports.ts' },
    ]
    const problems = checked.flatMap(({ port, portsFile }) => {
      const sync = syncMethods(portsFile, port)
      if (sync === null) return [`${portsFile}: no encuentro la interfaz ${port}`]
      return sync.map((method) => `${portsFile}: ${port}.${method} no devuelve Promise (con MySQL todo lo que toca la base de datos es async)`)
    })
    expect(problems, problems.join('\n')).toEqual([])
    // Y el comprobador detecta un método síncrono.
    expect(syncMethods('server/common/ports.ts', 'Clock')).toEqual(['nowMs', 'nowISO', 'today'])
  })

  it('la web cumple las reglas de dependencia', () => {
    const found = violations(webFiles, WEB_RULES)
    expect(found, found.join('\n')).toEqual([])
  })

  it('Node solo en adaptadores y fetch solo en el cliente de la API', () => {
    const found = codeViolations([...serverFiles, ...sharedFiles, ...webFiles])
    expect(found, found.join('\n')).toEqual([])
  })
})
