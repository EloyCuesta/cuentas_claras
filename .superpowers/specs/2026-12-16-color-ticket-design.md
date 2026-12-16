# Color «Ticket» y respuesta al pulsar «Tinta»: diseño

Fecha: 16 dic 2026. Tamaño: cambio pequeño-intermedio (un archivo de estilos, iconos y documentación).

## Intención
La persona: «modificar el color de la app entera; el diseño de etiqueta está bien, el color actualmente es pésimo; valorar mejoras en la animación de los botones». Encargo al agente de diseño (`disenador-producto-ui`), que propuso tres paletas y tres animaciones en `.medidas-interfaz/color/propuestas.html` (fuera de git). La persona eligió **lo recomendado**: paleta **Ticket · bolígrafo azul** y animación **A «Tinta»**, con el ojal que gira de la B para el «ocupado» de la acción principal.

## Objetivos
- Cambiar los colores de toda la app, en claro y en oscuro, a la paleta Ticket: lo impreso en negro sobre blanco, lo que haces tú en azul, Hoy en amarillo subrayador, grises neutros.
- **La acción no pinta datos**: los gastos y lo pagado van en tinta, los ingresos en verde (con contorno), lo pendiente en gris con su rayado. El azul queda para acciones y enlaces.
- Respuesta al pulsar que se note en un toque rápido, igual en claro, oscuro y sobre un botón oscuro, sin retrasar la acción.

## No objetivos
- No cambia la forma de la Etiqueta colgante (chaflán, ojal, corte de la acción principal), ni textos, roles, `data-testid`, rutas, API ni datos.
- No se rediseñan pantallas ni componentes; no se añaden dependencias.

## Anti-objetivos
- Que lo pendiente o un contorno pierdan contraste (la paleta propuesta dejaba las barras pendientes en ~2:1 en claro).
- Que pulsar retrase la acción o que el botón «ocupado» se ensanche y mueva a sus vecinos.
- Que algo dependa solo del color (lo pendiente sigue con rayado y el ojal con su forma).

## Enfoques considerados
1. **Ticket (azul, neutra)** — la más legible y el azul se distingue del rojo con cualquier visión del color; riesgo: el azul es convencional (bancos, enlaces) y la identidad descansa más en la forma. **Elegida.**
2. Manila (verde botella, cálida) — más personalidad; el par verde-rojo es el que peor se distingue con daltonismo.
3. Pizarra (tinta y lima, fría) — máximo contraste; la acción comparte tinta con la etiqueta «Real» y puede resultar fría.

Animación: **A «Tinta»** (tinte hacia el color del texto + hundimiento proporcional) **elegida**; B «Ojal» (sin escala, el ojal crece) solo aporta el ojal que gira al guardar; C «Plano» (solo color) se descarta por poco física.

## Diseño

### Colores (tokens de `:root` en `src/styles.css`)
Los de la paleta Ticket de `paletas.json`, con un ajuste propio (marcado ⚑) para que lo pendiente cumpla 3:1 sobre la hoja en claro:

| Token | Claro | Oscuro |
| --- | --- | --- |
| --paper / --sheet / --sheet-2 | #f0f0ee / #ffffff / #f6f6f4 | #121212 / #1c1c1c / #282827 |
| --ink / --ink-2 / --pencil | #141414 / #3d3d3b / #5c5c59 | #f2f2f0 / #cfcfcb / #a6a6a2 |
| --rule / --rule-strong | #d5d5d1 / #737371 | #3a3a38 / #878783 |
| --accent / --accent-hover / --on-accent / --accent-soft | #1f47b0 / #173a93 / #ffffff / #e4eaf8 | #86aef2 / #a8c5f7 / #121212 / #1e2b44 |
| --today / --on-today | #f7c21a / #141414 | #f7c21a / #121212 |
| --focus | #0b57d0 | #8ab4ff |
| --veil | rgb(20 20 20 / .55) | rgb(0 0 0 / .6) |
| --bar-paid / --bar-expense | #1e1e1d | #e6e6e2 |
| --bar-pending / --bar-expense-pending | ⚑ #858581 (era #b3b3ae: 2,11:1) | #6a6a66 |
| --bar-income | #2b7a4b | #6fcd8f |
| --bar-income-pending | ⚑ #5f9a74 (era #8fbf9f: 2,07:1) | #3d7552 |
| --positive | #3d3d3b | #f2f2f0 |
| --negative / --on-negative / --negative-soft | #b3211a / #ffffff / #fbe4e1 | #ff8a80 / #121212 / #3b1a18 |
| --warning-ink / --warning-soft | #8a4d00 / #fdefd2 | #efb65f / #3a2a12 |
| --shadow-raised | 0 1px 2px rgb(20 20 20 / 0.08), 0 8px 24px rgb(20 20 20 / 0.08) | igual que hoy |
| --shadow-dialog | 0 24px 64px rgb(20 20 20 / 0.24) | igual que hoy |

`--highlight-*` (sobre la foto del ticket) no cambia. Fuera del CSS: `theme-color` de `index.html` (#f0f0ee / #121212), `public/manifest.webmanifest` (background #f0f0ee, theme #1f47b0), `public/favicon.svg` (relleno #1f47b0) y los PNG de `public/` (hoy son el azul de UX-06 sin el ojal): se regeneran con el dibujo del favicon (ojal y dos rayas en blanco) sobre #1f47b0, con Chrome y Playwright, sin dependencias nuevas (⚑).

Comprobación: un test nuevo (`src/styles.test.ts`, ⚑) lee los tokens de `src/styles.css` en claro y en oscuro y exige 4,5:1 en texto (ink, ink-2, pencil, accent, negative y warning-ink sobre paper, sheet y sheet-2; on-accent sobre accent y accent-hover; on-today sobre today; on-negative sobre negative), 3:1 en contornos y marcas de gráfico (rule-strong, accent y las barras sobre sheet) y que la acción no pinte datos (`--bar-expense` y `--bar-paid` distintos de `--accent`). El de Hoy sobre la hoja (~1,7:1) queda fuera, como hoy: el chip lleva texto con 4,5:1.

### Respuesta al pulsar (variante A)
- **Al pulsar** (0 s): el fondo se tiñe hacia el color de su texto — secundario: hoja + 10 % de tinta; fantasma: 14 % de acción; «Pagar»: hoja + 16 % de acción; peligro: hoja + 16 % de rojo; acción principal y `.fab`: `--action` hacia `--on-accent` 14 %; barra de navegación: 8 % de tinta; etiquetas pulsables: `--fill` hacia la tinta 8 %. Se hunde `translateY(1px) scale(var(--press))`: .97 en general, .95 en pequeños y pestañas, .985 en filas; nunca con `:focus-visible` (el anillo de foco no se mueve).
- **Al soltar**: posición en 160 ms y color en 140 ms con `--ease-out`; es una transición, se puede interrumpir.
- **Pulsar y salir con el ratón** (`(hover: hover) and (pointer: fine)`): vuelve a reposo en 160 ms.
- **Hover** solo con `(hover: hover) and (pointer: fine)`: en táctil deja de quedarse pegado.
- El resto de lo pulsable (enlaces de texto, `summary`, `.segmented__option`, `.ticket-pick`, botones de icono sin variante) conserva el `brightness(.86)` de hoy (⚑: alcance acotado a los botones que diseñó la variante A); la acción principal y `.fab` dejan de llevarlo (les quitaba la sombra).
- `--action` y `--fill` se registran con `@property` (`<color>`) para que el color transicione.
- **Ocupado**: el botón ya no baja al 80 %. En la acción principal el ojal se convierte en un aro que gira (el botón no cambia de ancho); en los demás el círculo aparece a los 150 ms (no parpadea si guarda antes).
- **Movimiento reducido**: solo el tinte, sin transiciones; el aro del ocupado queda quieto y discontinuo (hueco = pendiente).

### Documentación
- `docs/frontend.md`, «Estilos»: reescribir «Papel cálido… ciruela… Mostaza…» y «La presión cambia el brillo…»; añadir «la acción no pinta datos» y «pulsar tiñe hacia el color del texto».
- `docs/decisiones.md`: la decisión (paleta Ticket y respuesta Tinta) con su porqué.
- `docs/pruebas.md`: el test de contraste.
- `.claude/agents/disenador-producto-ui.md`: su resumen de la identidad nombra ciruela y mostaza; pasa a «azul para acciones, amarillo solo para Hoy».
- Comentarios de los tokens en `src/styles.css`.

## Lo que queda al constructor
Los selectores exactos de cada tinte y de los hovers que hay que acotar, cómo se dibuja el punto del ojal en `::after` sin romper el corte, y si alguna regla de `src/styles.css` usa `var(--fill, …)` o `var(--action, …)` con respaldo (el `@property` cambia su valor inicial).
