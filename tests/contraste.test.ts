import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Vigila los colores de `src/styles.css` (docs/frontend.md, «Estilos» y «Accesibilidad»): 4,5:1 para el texto y
 * 3:1 para contornos y marcas del gráfico, en claro y en oscuro, y que el color de las acciones no pinte datos.
 * Lee los tokens de `:root` (claro) y los de su versión en `@media (prefers-color-scheme: dark)` (oscuro).
 */

const CSS = readFileSync(fileURLToPath(new URL('../src/styles.css', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')

type Tema = 'claro' | 'oscuro'

/** Las variables hex de un bloque `:root { … }`. */
function variables(bloque: string): Record<string, string> {
  const resultado: Record<string, string> = {}
  for (const [, nombre, valor] of bloque.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) resultado[nombre] = valor.toLowerCase()
  return resultado
}

/** Los tokens de color de un tema: el oscuro hereda del claro lo que no redefine. */
function tokens(css: string, tema: Tema): Record<string, string> {
  const claro = css.match(/^:root \{\n([\s\S]*?)\n\}/m)
  const oscuro = css.match(/@media \(prefers-color-scheme: dark\) \{\n\s*:root \{\n([\s\S]*?)\n\s*\}\n\}/)
  if (!claro || !oscuro) throw new Error('No se encuentran los bloques :root de claro y oscuro en src/styles.css')
  const base = variables(claro[1])
  return tema === 'claro' ? base : { ...base, ...variables(oscuro[1]) }
}

/** Relación de contraste de WCAG 2.x entre dos colores hex de 6 cifras. */
function contraste(a: string, b: string): number {
  const luminancia = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [claro, oscuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x)
  return (claro + 0.05) / (oscuro + 0.05)
}

/** Los pares que no llegan al mínimo, con su razón, para que el fallo diga cuál es. */
function porDebajo(t: Record<string, string>, pares: [string, string][], minimo: number): string[] {
  return pares.flatMap(([color, fondo]) => {
    if (!t[color] || !t[fondo]) return [`${color} sobre ${fondo}: falta un token`]
    const razon = contraste(t[color], t[fondo])
    return razon < minimo ? [`${color} sobre ${fondo}: ${razon.toFixed(2)}:1`] : []
  })
}

const TEXTO: [string, string][] = [
  ...['--ink', '--ink-2', '--pencil', '--accent', '--negative', '--warning-ink'].flatMap((color) =>
    ['--paper', '--sheet', '--sheet-2'].map((fondo): [string, string] => [color, fondo])),
  ['--ink', '--accent-soft'],
  ['--ink-2', '--accent-soft'],
  ['--accent', '--accent-soft'],
  ['--on-accent', '--accent'],
  ['--on-accent', '--accent-hover'],
  ['--on-today', '--today'],
  ['--on-negative', '--negative'],
  ['--warning-ink', '--warning-soft'],
  ['--negative', '--negative-soft'],
]

const MARCAS: [string, string][] = ['--rule-strong', '--accent', '--bar-paid', '--bar-pending', '--bar-income',
  '--bar-income-pending', '--bar-expense', '--bar-expense-pending'].map((color) => [color, '--sheet'])

describe.each<Tema>(['claro', 'oscuro'])('los colores en %s', (tema) => {
  const t = tokens(CSS, tema)

  it('lee los tokens de color', () => {
    expect(Object.keys(t).length).toBeGreaterThanOrEqual(25)
  })

  it('el texto tiene 4,5:1', () => {
    expect(porDebajo(t, TEXTO, 4.5)).toEqual([])
  })

  it('contornos y marcas del gráfico tienen 3:1', () => {
    expect(porDebajo(t, MARCAS, 3)).toEqual([])
  })

  it('la acción no pinta datos', () => {
    expect(t['--bar-paid'], '--bar-paid').not.toBe(t['--accent'])
    expect(t['--bar-expense'], '--bar-expense').not.toBe(t['--accent'])
  })
})
