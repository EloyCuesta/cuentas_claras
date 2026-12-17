import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Vigila la documentación para agentes, sus enlaces y el orden de la migración.
 * Recorre también los subdirectorios de docs/. Si falla, indica el archivo y el problema.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url)).split('\\').join('/')
const read = (path: string) => readFileSync(`${ROOT}${path}`, 'utf8').replace(/\r\n/g, '\n')
const exists = (path: string) => existsSync(`${ROOT}${path}`)
const subfolders = (path: string) =>
  readdirSync(`${ROOT}${path}`, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()

const FEATURES = subfolders('src/features')
/**
 * Los módulos (de .NET): una carpeta por módulo en Application, con su AGENTS.md (RET-03). Common no es un módulo, y bin/
 * y obj/ son de la compilación (empiezan en minúscula).
 */
const DOTNET_APPLICATION = 'backend/src/CuentasClaras.Application'
const DOTNET_MODULES = subfolders(DOTNET_APPLICATION).filter((name) => /^[A-Z]/.test(name) && name !== 'Common')
const dotnetModule = (module: string) => `${DOTNET_APPLICATION}/${module}/`

/** Zonas con su propio AGENTS.md: la raíz, las carpetas principales, cada módulo y cada feature. */
const ZONES = ['', 'backend/', 'database/mysql/', 'shared/', 'src/', 'e2e/', 'tools/banco-tickets/', 'ocr/', ...DOTNET_MODULES.map(dotnetModule), ...FEATURES.map((f) => `src/features/${f}/`)]

/** La plantilla de un módulo; su API pública son sus carpetas en cada proyecto. */
const MODULE_SECTIONS = [
  'Qué hace',
  'Acceso',
  'API pública',
  'Casos de uso y rutas',
  'Puertos',
  'Reglas que no se rompen',
  'Datos',
  'Pruebas',
  'Trampas y decisiones',
  'Si cambias este módulo',
]
const FEATURE_SECTIONS = ['Qué ve la persona', 'Componentes', 'Estado y datos', 'Textos y accesibilidad', 'Pruebas', 'Trampas', 'Si cambias esta pantalla']

/** Rutas que solo existen al usar o compilar la app (están en .gitignore): se pueden citar aunque no estén en un clon nuevo. */
const RUNTIME_PATHS = ['server/data/cuentas.db', 'dist/']
/** Texto entre comillas invertidas con «/» que no es una ruta del repositorio. */
const NOT_PATHS = ['react/only-export-components']

/** El cuerpo de una sección «## Título», hasta la siguiente sección del mismo nivel. */
function section(markdown: string, title: string): string | null {
  const lines = markdown.split('\n')
  const start = lines.findIndex((line) => line.trim() === `## ${title}`)
  if (start === -1) return null
  const end = lines.findIndex((line, i) => i > start && line.startsWith('## '))
  return lines.slice(start + 1, end === -1 ? undefined : end).join('\n')
}

/** Archivos de documentación cuyas rutas citadas se comprueban. */
function documentationFiles(): string[] {
  const agents = ZONES.map((zone) => `${zone}AGENTS.md`).filter(exists)
  const docs = markdownFiles('docs')
  const rules = exists('.claude/rules') ? markdownFiles('.claude/rules') : []
  return [...agents, ...docs, ...rules]
}

/** Markdown de una carpeta y sus subcarpetas, sin depender de que exista un índice. */
function markdownFiles(folder: string): string[] {
  return readdirSync(`${ROOT}${folder}`, { withFileTypes: true }).flatMap((entry) => {
    const path = `${folder}/${entry.name}`
    if (entry.isDirectory()) return markdownFiles(path)
    return entry.name.endsWith('.md') ? [path] : []
  }).sort()
}

/** No trata los ejemplos de código como enlaces ni rutas de la documentación. */
function withoutCodeBlocks(markdown: string): string {
  return markdown.replace(/^\s*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\s*\1\s*$/gm, '')
}

/** Rutas citadas entre comillas invertidas (fuera de los bloques de código) que no existen. */
function missingPaths(file: string): string[] {
  const text = withoutCodeBlocks(read(file))
  const missing: string[] = []
  for (const [, span] of text.matchAll(/`([^`\n]+)`/g)) {
    // Una ruta: sin espacios ni comodines, con «/», que empieza por una letra (no ./, ../, /api, #shared, @paquete…).
    const path = span.replace(/#[\w-]*$/, '').replace(/:\d+$/, '')
    if (!/^[A-Za-z0-9_][A-Za-z0-9._\-/]*$/.test(path) || !path.includes('/') || NOT_PATHS.includes(path)) continue
    const fromFile = posix.normalize(posix.join(posix.dirname(file), path))
    if (exists(fromFile) || exists(path) || RUNTIME_PATHS.includes(path)) continue
    missing.push(`${file}: «${span}» no existe`)
  }
  return missing
}

/** Destinos de enlaces e imágenes, incluidos los definidos al pie por referencia. */
function linkTargets(markdown: string): string[] {
  const text = withoutCodeBlocks(markdown).replace(/`[^`\n]*`/g, '')
  const inline = /!?\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+["'][^"'\n]*["'])?\s*\)/g
  const references = /^\s*\[[^\]\n]+\]:\s*(?:<([^>\n]+)>|(\S+))/gm
  return [...text.matchAll(inline), ...text.matchAll(references)].map((match) => match[1] ?? match[2])
}

/** Enlaces relativos a archivos o carpetas; las URLs y los fragmentos no son rutas locales. */
function missingLinks(file: string): string[] {
  const problems: string[] = []
  for (const target of linkTargets(read(file))) {
    if (/^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(target)) continue
    let path: string
    try {
      path = decodeURIComponent(target.split(/[?#]/)[0])
    } catch {
      problems.push(`${file}: enlace «${target}» con escape no válido`)
      continue
    }
    if (!path) continue
    const resolved = posix.normalize(posix.join(posix.dirname(file), path))
    if (resolved === '..' || resolved.startsWith('../') || !exists(resolved)) {
      problems.push(`${file}: enlace «${target}» no existe dentro del repositorio`)
    }
  }
  return problems
}

interface MigrationTask {
  id: string
  dependencies: string[]
  state: string
}

const TASK_STATES = ['pendiente', 'en_curso', 'implementado', 'verificado', 'bloqueado']

/** Solo las filas del plan: los IDs repetidos en el registro histórico no son tareas nuevas. */
function migrationTasks(markdown: string): MigrationTask[] {
  const table = section(markdown, 'Plan por módulos y funcionalidades') ?? ''
  return table.split('\n').filter((line) => /^\|\s*[A-Z]+-\d+\s*\|/.test(line)).map((line) => {
    const [id, , dependencies, state] = line.split('|').slice(1, -1).map((cell) => cell.trim())
    return { id, dependencies: dependencies === '—' ? [] : dependencies.split(',').map((value) => value.trim()), state }
  })
}

/** Cada dependencia debe apuntar a otra tarea y el grafo debe permitir avanzar. */
function taskProblems(tasks: MigrationTask[]): string[] {
  const problems: string[] = []
  const byId = new Map<string, MigrationTask>()
  for (const task of tasks) {
    if (byId.has(task.id)) problems.push(`${task.id}: ID repetido`)
    byId.set(task.id, task)
    if (!TASK_STATES.includes(task.state)) problems.push(`${task.id}: estado no válido «${task.state}»`)
  }
  const visited = new Set<string>()
  function visit(task: MigrationTask, chain: string[]): void {
    if (chain.includes(task.id)) {
      problems.push(`dependencias cíclicas: ${[...chain, task.id].join(' → ')}`)
      return
    }
    if (visited.has(task.id)) return
    for (const id of task.dependencies) {
      const dependency = byId.get(id)
      if (!dependency) {
        problems.push(`${task.id}: dependencia desconocida «${id}»`)
        continue
      }
      if (task.state === 'verificado' && dependency.state !== 'verificado') {
        problems.push(`${task.id}: verificada con dependencia ${id} sin verificar`)
      }
      visit(dependency, [...chain, task.id])
    }
    visited.add(task.id)
  }
  for (const task of tasks) visit(task, [])
  return problems
}

describe('documentación para agentes', () => {
  it('cada zona, módulo y feature tiene su AGENTS.md y, al lado, un CLAUDE.md con @AGENTS.md', () => {
    expect(FEATURES).toEqual(['auth', 'finance', 'tickets'])
    expect(DOTNET_MODULES).toEqual(['Auth', 'Finance', 'Health', 'Tickets'])
    const problems: string[] = []
    for (const zone of ZONES) {
      if (!exists(`${zone}AGENTS.md`)) problems.push(`falta ${zone}AGENTS.md`)
      if (!exists(`${zone}CLAUDE.md`)) problems.push(`falta ${zone}CLAUDE.md`)
      else if (read(`${zone}CLAUDE.md`).trim() !== '@AGENTS.md') problems.push(`${zone}CLAUDE.md debe contener solo «@AGENTS.md»`)
    }
    expect(problems, problems.join('\n')).toEqual([])
  })

  it('el AGENTS.md de cada módulo y de cada feature tiene todas las secciones de su plantilla', () => {
    const problems: string[] = []
    for (const module of DOTNET_MODULES) {
      const text = read(`${dotnetModule(module)}AGENTS.md`)
      for (const title of MODULE_SECTIONS) if (section(text, title) === null) problems.push(`${dotnetModule(module)}AGENTS.md: falta «## ${title}»`)
    }
    for (const feature of FEATURES) {
      const text = read(`src/features/${feature}/AGENTS.md`)
      for (const title of FEATURE_SECTIONS) if (section(text, title) === null) problems.push(`src/features/${feature}/AGENTS.md: falta «## ${title}»`)
    }
    expect(problems, problems.join('\n')).toEqual([])
  })

  it('las rutas citadas entre comillas invertidas existen (si ya no existe, se escribe sin comillas invertidas)', () => {
    const files = documentationFiles()
    expect(files.length).toBeGreaterThan(20)
    const problems = files.flatMap(missingPaths)
    expect(problems, problems.join('\n')).toEqual([])
  })

  it('los enlaces relativos existen, también en los documentos de migración y el README', () => {
    const files = ['README.md', ...documentationFiles()]
    expect(files).toContain('docs/migration/STATUS.md')
    expect(files).toContain('docs/migration/MODULES.md')
    const problems = files.flatMap(missingLinks)
    expect(problems, problems.join('\n')).toEqual([])
  })

  it('el plan de migración tiene IDs únicos, estados conocidos y dependencias sin ciclos', () => {
    const tasks = migrationTasks(read('docs/migration/STATUS.md'))
    expect(tasks.length).toBeGreaterThanOrEqual(18)
    expect(tasks.map((task) => task.id)).toEqual(expect.arrayContaining(['DOC-01', 'BASE-01', 'CUT-01']))
    const problems = taskProblems(tasks)
    expect(problems, problems.join('\n')).toEqual([])
  })

  it('reconoce enlaces con título o por referencia sin interpretar ejemplos de código', () => {
    const markdown = [
      '[Guía](../README.md "Inicio")',
      '![Imagen](<imagen de prueba.png>)',
      '[Referencia][datos]',
      '[datos]: DATA.md#inventario',
      '`[Ejemplo](no-existe.md)`',
      '```md',
      '[Ejemplo en bloque](tampoco-existe.md)',
      '```',
    ].join('\n')
    expect(linkTargets(markdown)).toEqual(['../README.md', 'imagen de prueba.png', 'DATA.md#inventario'])
  })

  it('detecta registros de tareas duplicados, estados desconocidos y dependencias imposibles', () => {
    const problems = taskProblems([
      { id: 'BASE-01', state: 'pendiente', dependencies: ['BASE-02'] },
      { id: 'BASE-02', state: 'verificado', dependencies: ['BASE-01', 'NO-01'] },
      { id: 'BASE-01', state: 'terminado', dependencies: ['BASE-02'] },
    ])
    expect(problems).toEqual(expect.arrayContaining([
      'BASE-01: ID repetido',
      'BASE-01: estado no válido «terminado»',
      'BASE-02: dependencia desconocida «NO-01»',
      'BASE-02: verificada con dependencia BASE-01 sin verificar',
      'dependencias cíclicas: BASE-01 → BASE-02 → BASE-01',
    ]))
  })

  it('cada caso de uso de .NET (una clase pública de Application/<Módulo>/) aparece en la tabla de su módulo', () => {
    const problems: string[] = []
    let found = 0
    for (const module of DOTNET_MODULES) {
      const folder = dotnetModule(module)
      const table = section(read(`${folder}AGENTS.md`), 'Casos de uso y rutas') ?? ''
      // Solo los archivos de la carpeta del módulo, sin subcarpetas.
      const files = readdirSync(`${ROOT}${folder}`).filter((name) => name.endsWith('.cs'))
      for (const file of files) {
        for (const [, useCase] of read(`${folder}${file}`).matchAll(/^public sealed class (\w+)/gm)) {
          found++
          if (!new RegExp(`\\b${useCase}\\b`).test(table)) problems.push(`${folder}AGENTS.md: falta ${useCase} (${folder}${file})`)
        }
      }
    }
    // Sin la Despensa quedan 20 (Auth 3, Finance 15, Health 1 y Tickets 1): menos de 16 es que no los encuentra.
    expect(found, 'no encuentra los casos de uso de .NET').toBeGreaterThan(15)
    expect(problems, problems.join('\n')).toEqual([])
  })

  it('la tabla «Si vas a tocar… lee…» de la raíz nombra todos los módulos y features', () => {
    const table = section(read('AGENTS.md'), 'Si vas a tocar… lee…')
    expect(table, 'falta la sección «## Si vas a tocar… lee…» en AGENTS.md').not.toBeNull()
    const missing = [...DOTNET_MODULES.map(dotnetModule), ...FEATURES.map((f) => `src/features/${f}/`)].filter((path) => !table!.includes(path))
    expect(missing, `AGENTS.md no nombra: ${missing.join(', ')}`).toEqual([])
  })

  it('cada AGENTS.md cabe en 200 líneas (lo que sobre, a docs/ con un enlace)', () => {
    const long = ZONES.map((zone) => `${zone}AGENTS.md`)
      .filter(exists)
      .map((file) => [file, read(file).split('\n').length] as const)
      .filter(([, lines]) => lines > 200)
      .map(([file, lines]) => `${file}: ${lines} líneas`)
    expect(long, long.join('\n')).toEqual([])
  })
})

/**
 * Los agentes y las skills existen dos veces: para Claude (`.claude/`) y para Codex (`.codex/agents/` y
 * `.agents/skills/`). Tienen que decir lo mismo; lo propio de cada plataforma va en sitios fijos.
 */

/**
 * La cabecera («---» … «---») de un Markdown, clave a clave, y su cuerpo. Sin cabecera, todo es cuerpo. Las líneas
 * que siguen a una clave sin ser otra (un valor partido en varias) se le suman tal cual, para que también se comparen.
 */
function frontmatter(markdown: string): { header: Record<string, string>; body: string } {
  const match = markdown.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  if (!match) return { header: {}, body: markdown.trim() }
  const header: Record<string, string> = {}
  let key = ''
  for (const line of match[1].split('\n')) {
    const pair = line.match(/^([\w-]+):\s*(.*)$/)
    if (pair) {
      key = pair[1]
      header[key] = /^".*"$/.test(pair[2]) ? (JSON.parse(pair[2]) as string) : pair[2].trim()
    } else if (key) header[key] += `\n${line.trim()}`
  }
  return { header, body: match[2].trim() }
}

/**
 * Las claves de texto de un `.toml` de Codex, en sus dos formas: en una línea (`clave = "…"`, con `\n` para los
 * saltos) o en varias (`clave = """` … `"""`, donde el salto que sigue a la apertura no cuenta). No lee otros tipos
 * de valor ni la barra invertida de continuación de línea: los agentes no los usan.
 */
function tomlStrings(toml: string): Record<string, string> {
  const values: Record<string, string> = {}
  for (const [, key, multiline, line] of toml.matchAll(/^([\w-]+) = (?:"""\n?([\s\S]*?)"""|"((?:[^"\\\n]|\\.)*)")[ \t]*$/gm)) {
    // Para JSON.parse, lo que en TOML va sin escapar dentro de las comillas triples (saltos, tabuladores y comillas) se escapa.
    const raw = line ?? multiline.replace(/\\[\s\S]|[\n\t"]/g, (found) => ({ '\n': '\\n', '\t': '\\t', '"': '\\"' })[found] ?? found)
    values[key] = JSON.parse(`"${raw}"`) as string
  }
  return values
}

/**
 * La primera línea en la que dos textos dejan de coincidir, si la hay. `same` deja pasar las diferencias admitidas.
 * De una línea larga enseña el trozo donde empieza la diferencia, no su principio, que suele ser igual.
 */
function firstDifference(claude: string[], codex: string[], same: (a: string, b: string) => boolean = (a, b) => a === b): string | null {
  const length = Math.max(claude.length, codex.length)
  for (let i = 0; i < length; i++) {
    const [a, b] = [claude[i], codex[i]]
    if (a !== undefined && b !== undefined && same(a, b)) continue
    let at = 0
    while (a !== undefined && b !== undefined && at < a.length && a[at] === b[at]) at++
    const start = Math.max(0, at - 30)
    const say = (line: string | undefined) =>
      line === undefined ? 'nada' : `«${start > 0 ? '…' : ''}${line.slice(start, start + 80)}${line.length > start + 80 ? '…' : ''}»`
    return `línea ${i + 1} del cuerpo: Claude dice ${say(a)} y Codex ${say(b)}`
  }
  return null
}

/**
 * En qué se aparta de un agente de Claude su versión de Codex. Las `developer_instructions` empiezan por el cuerpo
 * de Claude, tal cual; lo que Codex añada va después, en una sección «## En Codex».
 */
function agentDifferences(claude: string, codex: string): string[] {
  const { header, body } = frontmatter(claude)
  const values = tomlStrings(codex)
  const problems = ['name', 'description'].filter((key) => values[key] !== header[key]).map((key) => `«${key}» no coincide`)
  const instructions = (values.developer_instructions ?? '').trim()
  if (!instructions.startsWith(body)) {
    const lines = body.split('\n')
    problems.push(firstDifference(lines, instructions.split('\n').slice(0, lines.length)) ?? 'el cuerpo no coincide')
  } else {
    const added = instructions.slice(body.length).trim()
    if (added && !added.startsWith('## En Codex')) problems.push('lo que añade Codex va en una sección «## En Codex» al final')
  }
  return problems
}

/** El cuerpo de una skill, línea a línea, sin los párrafos que empiezan por «En Codex» (solo los lleva la copia de Codex). */
function skillBody(markdown: string): string[] {
  return frontmatter(markdown).body.split(/\n{2,}/).filter((block) => !block.startsWith('En Codex')).join('\n\n').split('\n')
}

/**
 * Si una línea de un SKILL.md de Claude vale en la copia de Codex: igual o, donde Claude lleva `$ARGUMENTS`, con otro
 * texto solo en ese hueco, porque en Codex no hay argumentos. Lo que rodea al hueco tiene que seguir igual.
 */
function sameSkillLine(claude: string, codex: string): boolean {
  if (claude === codex) return true
  const around = claude.split(/`?\$ARGUMENTS`?/)
  if (around.length === 1) return false
  const escaped = around.map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(`^${escaped.join('.*')}$`).test(codex)
}

/**
 * En qué se aparta de un SKILL.md de Claude su copia de Codex. La cabecera de Claude puede tener más claves (el
 * agente, el contexto, los argumentos); las que tenga Codex, y siempre `name` y `description`, dicen lo mismo. Del
 * cuerpo solo puede cambiar el hueco de `$ARGUMENTS`.
 */
function skillDifferences(claude: string, codex: string): string[] {
  const [a, b] = [frontmatter(claude).header, frontmatter(codex).header]
  const keys = [...new Set(['name', 'description', ...Object.keys(b)])]
  const problems = keys.filter((key) => a[key] !== b[key]).map((key) => `«${key}» no coincide`)
  const difference = firstDifference(skillBody(claude), skillBody(codex), sameSkillLine)
  if (difference) problems.push(difference)
  return problems
}

/** Todos los archivos de una carpeta y sus subcarpetas, con la ruta desde ella. */
function filesIn(folder: string): string[] {
  return readdirSync(`${ROOT}${folder}`, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesIn(`${folder}/${entry.name}`).map((file) => `${entry.name}/${file}`) : [entry.name]).sort()
}

describe('agentes y skills en Claude y en Codex', () => {
  it('cada agente de Claude dice lo mismo en Codex, que solo añade su sección «## En Codex»', () => {
    const agents = readdirSync(`${ROOT}.claude/agents`).filter((name) => name.endsWith('.md')).map((name) => name.slice(0, -3)).sort()
    expect(agents.length, 'no encuentra los agentes de .claude/agents').toBeGreaterThan(0)
    expect(readdirSync(`${ROOT}.codex/agents`).filter((name) => name.endsWith('.toml')).map((name) => name.slice(0, -5)).sort()).toEqual(agents)
    const problems = agents.flatMap((agent) =>
      agentDifferences(read(`.claude/agents/${agent}.md`), read(`.codex/agents/${agent}.toml`)).map((problem) => `.codex/agents/${agent}.toml: ${problem}`))
    expect(problems, problems.join('\n')).toEqual([])
  })

  it('cada skill de Claude está igual en .agents, salvo la cabecera y lo propio de cada plataforma', () => {
    const skills = subfolders('.claude/skills')
    expect(skills.length, 'no encuentra las skills de .claude/skills').toBeGreaterThan(0)
    expect(subfolders('.agents/skills')).toEqual(skills)
    const problems: string[] = []
    for (const skill of skills) {
      const files = filesIn(`.claude/skills/${skill}`)
      if (filesIn(`.agents/skills/${skill}`).join('\n') !== files.join('\n')) {
        problems.push(`${skill}: no tiene los mismos archivos en .claude/skills y en .agents/skills`)
        continue
      }
      for (const file of files) {
        const [claude, codex] = [read(`.claude/skills/${skill}/${file}`), read(`.agents/skills/${skill}/${file}`)]
        if (file === 'SKILL.md') problems.push(...skillDifferences(claude, codex).map((problem) => `.agents/skills/${skill}/SKILL.md: ${problem}`))
        else if (claude !== codex) problems.push(`.agents/skills/${skill}/${file}: no es igual que en .claude/skills`)
      }
    }
    expect(problems, problems.join('\n')).toEqual([])
  })

  it('detecta un agente de Codex que ya no dice lo mismo que el de Claude', () => {
    const claude = ['---', 'name: prueba', 'description: "Agente de prueba"', 'tools: Read', '---', '', 'Primera regla.', 'Segunda regla.', ''].join('\n')
    const codex = (instructions: string) => `name = "prueba"\ndescription = "Agente de prueba"\ndeveloper_instructions = "${instructions}"\n`
    expect(agentDifferences(claude, codex('Primera regla.\\nSegunda regla.\\n'))).toEqual([])
    expect(agentDifferences(claude, codex('Primera regla.\\nSegunda regla.\\n\\n## En Codex\\nUna nota de Codex.\\n'))).toEqual([])
    // La otra forma de TOML: entre comillas triples, con los saltos tal cual y comillas sueltas dentro.
    const multiline = (instructions: string) => `name = "prueba"\ndescription = "Agente de prueba"\ndeveloper_instructions = """\n${instructions}"""\n`
    expect(agentDifferences(claude, multiline('Primera regla.\nSegunda regla.\n\n## En Codex\nUna nota con "comillas" y una barra \\\\.\n'))).toEqual([])
    expect(agentDifferences(claude, multiline('Primera regla.\nOtra "regla".\n'))).toEqual([
      'línea 2 del cuerpo: Claude dice «Segunda regla.» y Codex «Otra "regla".»',
    ])
    expect(agentDifferences(claude, codex('Primera regla.\\nOtra regla.\\n'))).toEqual([
      'línea 2 del cuerpo: Claude dice «Segunda regla.» y Codex «Otra regla.»',
    ])
    expect(agentDifferences(claude, codex('Primera regla.\\n'))).toEqual(['línea 2 del cuerpo: Claude dice «Segunda regla.» y Codex nada'])
    // De una línea larga se ve dónde cambia: es lo que pasó cuando la paleta se quedó sin poner al día en Codex.
    const long = (color: string) => `Aplica la identidad con el color Ticket: papel neutro, tinta negra y ${color} para las acciones, y nada más.`
    expect(agentDifferences(`${claude}${long('azul')}\n`, codex(`Primera regla.\\nSegunda regla.\\n${long('ciruela')}\\n`))).toEqual([
      'línea 3 del cuerpo: Claude dice «…: papel neutro, tinta negra y azul para las acciones, y nada más.» y Codex «…: papel neutro, tinta negra y ciruela para las acciones, y nada más.»',
    ])
    expect(agentDifferences(claude, codex('Primera regla.\\nSegunda regla.\\n\\nTercera regla.\\n'))).toEqual([
      'lo que añade Codex va en una sección «## En Codex» al final',
    ])
    expect(agentDifferences(claude, 'name = "otro"\ndescription = "Otra descripción"\ndeveloper_instructions = "Primera regla.\\nSegunda regla."\n')).toEqual([
      '«name» no coincide',
      '«description» no coincide',
    ])
  })

  it('detecta una skill de .agents que ya no dice lo mismo que la de Claude', () => {
    const claude = [
      '---', 'name: prueba', 'description: Skill de prueba', 'agent: prueba', 'license: MIT', '---', '',
      '# Prueba', '', 'Paso uno.', '', 'Encargo: `$ARGUMENTS`. Solo mide; no cambia el código.', '',
    ].join('\n')
    const codex = [
      '---', 'name: prueba', 'description: Skill de prueba', 'license: MIT', '---', '',
      '# Prueba', '', 'En Codex, solo por petición expresa.', '', 'Paso uno.', '', 'Encargo: el que se indique. Solo mide; no cambia el código.', '',
    ].join('\n')
    expect(skillDifferences(claude, codex)).toEqual([])
    expect(skillDifferences(claude, codex.replace('Paso uno.', 'Paso dos.'))).toEqual(['línea 3 del cuerpo: Claude dice «Paso uno.» y Codex «Paso dos.»'])
    // En la línea de `$ARGUMENTS` solo cambia el hueco del argumento: si Codex pierde lo que lo rodea, se nota.
    expect(skillDifferences(claude, codex.replace(' Solo mide; no cambia el código.', ''))).toEqual([
      'línea 5 del cuerpo: Claude dice «Encargo: `$ARGUMENTS`. Solo mide; no cambia el código.» y Codex «Encargo: el que se indique.»',
    ])
    expect(skillDifferences(claude, codex.replace('Paso uno.', 'Paso uno.\n\nPaso de más.'))).toEqual([
      'línea 5 del cuerpo: Claude dice «Encargo: `$ARGUMENTS`. Solo mide; no cambia el código.» y Codex «Paso de más.»',
    ])
    expect(skillDifferences(claude, codex.replace('description: Skill de prueba', 'description: Otra skill'))).toEqual(['«description» no coincide'])
    // Codex puede tener menos claves en la cabecera, pero las que tenga dicen lo mismo que en Claude.
    expect(skillDifferences(claude, codex.replace('license: MIT', 'license: Apache-2.0'))).toEqual(['«license» no coincide'])
    // Una descripción partida en varias líneas se compara entera, no solo su primera línea.
    const folded = (end: string) => ['---', 'name: prueba', 'description: >', '  Skill de prueba', `  ${end}`, '---', '', '# Prueba', ''].join('\n')
    expect(skillDifferences(folded('para las cuentas.'), folded('para las cuentas.'))).toEqual([])
    expect(skillDifferences(folded('para las cuentas.'), folded('para otra cosa.'))).toEqual(['«description» no coincide'])
  })
})
