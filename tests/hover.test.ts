import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Pasar por encima solo cambia algo con ratón (docs/frontend.md, «Estilos»): en el móvil, tras tocar, nada se queda
 * resaltado. Toda regla de `src/styles.css` con `:hover` va dentro de `@media (hover: hover) and (pointer: fine)`.
 */

const CSS = readFileSync(fileURLToPath(new URL('../src/styles.css', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')

/** Los selectores con `:hover` que no están dentro de un bloque de ratón, con su línea. */
function hoverFueraDelRaton(css: string): string[] {
  // Los comentarios se vacían conservando los saltos de línea, para no perder la numeración.
  const limpio = css.replace(/\/\*[\s\S]*?\*\//g, (comentario) => comentario.replace(/[^\n]/g, ' '))
  const abiertos: string[] = []
  const fuera: string[] = []
  let texto = ''
  let linea = 1
  for (const caracter of limpio) {
    if (caracter === '\n') linea++
    if (caracter === '{') {
      const selector = texto.trim().replace(/\s+/g, ' ')
      const conRaton = abiertos.some((bloque) => /^@media\b.*\(hover: hover\) and \(pointer: fine\)/.test(bloque))
      if (selector.includes(':hover') && !conRaton) fuera.push(`${linea}: ${selector}`)
      abiertos.push(selector)
      texto = ''
    } else if (caracter === '}') {
      abiertos.pop()
      texto = ''
    } else if (caracter === ';') {
      texto = ''
    } else {
      texto += caracter
    }
  }
  return fuera
}

describe('pasar por encima', () => {
  it('solo cambia algo con ratón', () => {
    expect(hoverFueraDelRaton(CSS)).toEqual([])
  })
})
