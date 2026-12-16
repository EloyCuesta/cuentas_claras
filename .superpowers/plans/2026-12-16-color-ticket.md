# Color «Ticket» y respuesta al pulsar «Tinta»: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objetivo original (la persona):** «que modifique el color de la app entera, el diseño de etiqueta está bien, el color actualmente es pésimo, y valorar nuevas mejoras en la animación de los botones». Eligió «el recomendado».

**Requisitos aprobados:** paleta Ticket (azul para acciones, amarillo para Hoy, grises neutros, la acción no pinta datos) en claro y oscuro; respuesta al pulsar A «Tinta», con el ojal que gira al guardar en la acción principal; la forma de la Etiqueta no cambia.

**Decisiones propias (⚑ en el diseño):** grises de lo pendiente oscurecidos a ≥3:1; test de contraste en Vitest; el tinte solo en los botones que diseñó la variante A (el resto conserva el brillo); PNG regenerados con el dibujo del favicon.

**Arquitectura:** solo CSS (tokens de `:root` y reglas de pulsación), metadatos de color fuera del CSS, iconos y documentación. Sin cambios de componentes React, textos, roles ni `data-testid`.

**Tecnología:** CSS (`color-mix`, `@property`), Vitest, Playwright (con `CUENTAS_E2E_CHANNEL=chrome`).

**Diseño:** `.superpowers/specs/2026-12-16-color-ticket-design.md` (valores exactos de cada token y de cada tinte). Prototipo de referencia, fuera de git: `.medidas-interfaz/color/propuestas.html` (líneas 355-420: el CSS de la variante A y del ojal de la B).

**Rama:** `color-ticket`, desde `main` en esta misma copia (sin worktree). Commits locales; nada de merge ni push sin permiso.

## Restricciones globales
- Sin dependencias nuevas. Sin tocar la base `cuentas_claras` ni `server/data/`.
- Mismos textos, roles, `data-testid` y navegación con `#`.
- Los componentes nunca usan un color suelto: todo color nuevo es un token o un `color-mix` de tokens.
- Contraste: 4,5:1 texto, 3:1 contornos y marcas de gráfico, en claro y en oscuro.
- Con `prefers-reduced-motion: reduce`, sin transiciones ni giros: solo el cambio de estado.
- `npm run check` en verde al final de cada tarea; nombres de tests en español.

## Lo que más puede fallar (Review Focus)
1. **El botón «ocupado» se ensancha o mueve a sus vecinos**: se espera el mismo ancho mientras guarda → test e2e en la tarea 3.
2. **`@property --fill/--action` cambia el valor inicial** (`transparent` en vez de inválido): una regla con `var(--fill, …)` o una etiqueta sin `--fill` quedaría sin fondo → comprobación con grep y capturas en las tareas 3 y 4.
3. **Hover pegado en el móvil** tras tocar un botón: se espera que vuelva a reposo → revisión manual con las capturas del móvil (tarea 4); no hay forma fiable de probarlo en Playwright.
4. **Movimiento reducido**: pulsar no debe mover ni hacer transición, y el aro del «ocupado» queda quieto → test e2e en la tarea 3.
5. **Modo oscuro**: el tinte de los fantasmas y la barra no debe dejar el texto por debajo de 4,5:1 → el tinte es como mucho un 16 %, y el test de la tarea 1 cubre las bases; capturas en oscuro en la tarea 4.

---

### Tarea 1: Tokens de la paleta Ticket y test de contraste

**Archivos:**
- Crear: `src/styles.test.ts`
- Modificar: `src/styles.css:42-123` (tokens y sus comentarios), cabecera de `src/styles.css`
- Modificar: `docs/frontend.md` («Estilos»: el punto «Papel cálido…»), `docs/pruebas.md` (tabla «Niveles», fila Web), `.claude/agents/disenador-producto-ui.md` (punto 2 de «Identidad visual»)

**Interfaces:**
- Produce: `src/styles.test.ts` con `tokens(css: string, tema: 'claro' | 'oscuro'): Record<string, string>` y `contraste(a: string, b: string): number` (WCAG 2.x, hex de 6 cifras), locales al test.

- [ ] **Paso 1: rama.** `git switch -c color-ticket` y commit del diseño y este plan (`.superpowers/specs/…`, `.superpowers/plans/…`).
- [ ] **Paso 2: test que falla.** `src/styles.test.ts` lee `src/styles.css`; `tokens` toma el primer bloque `:root { … }` (claro) y el `:root` dentro de `@media (prefers-color-scheme: dark)` (oscuro), con la regla de que el oscuro hereda del claro lo que no redefine. Tests (en los dos temas, con `it.each`):
  - `'lee los tokens de color'`: al menos 25 tokens hex en cada tema.
  - `'el texto tiene 4,5:1'`: `--ink`, `--ink-2`, `--pencil`, `--accent`, `--negative` y `--warning-ink` sobre `--paper`, `--sheet` y `--sheet-2`; `--on-accent` sobre `--accent` y `--accent-hover`; `--on-today` sobre `--today`; `--on-negative` sobre `--negative`; `--warning-ink` sobre `--warning-soft`; `--negative` sobre `--negative-soft`. El mensaje del fallo nombra el par y la razón.
  - `'contornos y marcas del gráfico tienen 3:1'`: `--rule-strong`, `--accent`, `--bar-paid`, `--bar-pending`, `--bar-income`, `--bar-income-pending`, `--bar-expense` y `--bar-expense-pending` sobre `--sheet`.
  - `'la acción no pinta datos'`: `--bar-paid` y `--bar-expense` distintos de `--accent`.
- [ ] **Paso 3: ver que falla.** `npx vitest run src/styles.test.ts` (desde PowerShell) → falla solo «la acción no pinta datos» (hoy `--bar-expense` = `--accent` = #6e2b5f).
- [ ] **Paso 4: los tokens.** Sustituir los valores de `:root` y de su versión oscura por la tabla del diseño (con #858581 y #5f9a74 en claro). Reescribir los comentarios «Ciruela: …» y «Gráfico del año: ingresos (grafito) y gastos (ciruela)…» («Azul: acciones y enlaces»; «Gráfico: gastos y lo pagado en tinta, ingresos en verde con contorno, lo pendiente en gris con rayado»).
- [ ] **Paso 5: ver que pasa.** `npx vitest run src/styles.test.ts` → todo en verde.
- [ ] **Paso 6: documentación.** `docs/frontend.md`: «Papel neutro, hojas blancas, tinta negra y azul para acciones y enlaces. Amarillo solo para Hoy, rojo para vencimientos atrasados, negativos y errores. La acción no pinta datos: gastos y lo pagado en tinta, ingresos en verde y lo pendiente en gris con rayado. …» (el resto del punto igual). `docs/pruebas.md`: añadir `src/styles.test.ts` (contraste de los tokens) a la fila Web. Agente de diseño: «papel neutro, tinta negra, azul para acciones, amarillo solo para Hoy».
- [ ] **Paso 7: `npm run check`** → verde.
- [ ] **Paso 8: commit** «Cambia la paleta a Ticket: tinta negra y azul para acciones».

### Tarea 2: Color fuera del CSS e iconos

**Archivos:**
- Modificar: `index.html:10-11` (theme-color #f0f0ee y #121212), `public/manifest.webmanifest:9-10` (background #f0f0ee, theme #1f47b0), `public/favicon.svg` (relleno #1f47b0)
- Regenerar: `public/icono-180.png`, `public/icono-192.png`, `public/icono-512.png`, `public/icono-maskable-512.png`

- [ ] **Paso 1:** cambiar los tres archivos de texto.
- [ ] **Paso 2: PNG.** Script de un solo uso en el scratchpad (no entra en el repo): Playwright con `channel: 'chrome'` pinta un SVG del tamaño exacto y hace `screenshot` del elemento. Dibujo: el del favicon (ojal y dos rayas en blanco, con su misma proporción) sobre #1f47b0; 180, 192 y 512 con las esquinas redondeadas de los PNG de ahora; el maskable a sangre, con el dibujo dentro del 80 % central.
- [ ] **Paso 3: comprobar.** Mirar los cuatro PNG (tamaño en píxeles exacto y aspecto) y que `e2e/app.spec.ts` (abre `/favicon.svg`) sigue sirviendo el SVG. `npm run check` → verde.
- [ ] **Paso 4: commit** «Lleva la paleta Ticket al icono y al color del navegador».

### Tarea 3: Respuesta al pulsar «Tinta» y ocupado con el ojal

**Archivos:**
- Modificar: `src/styles.css` sección 2 (243-268: pulsación y movimiento reducido), sección 4 (`.btn` 655-800: hovers, ocupado, principal y `.fab`), `.nav__link:hover` (457), `.period-switch__link:hover` (1603), `.icon-btn:hover` y `--danger` (777-790)
- Test: `e2e/app.spec.ts`
- Modificar: `docs/frontend.md` («Estilos»: el punto «La presión cambia el brillo…»), `docs/decisiones.md` (sección nueva «De la interfaz (diciembre de 2026)» antes de «Pendiente»)

**Interfaces:**
- Consume: los tokens de la tarea 1.
- Produce: `@property --action` y `@property --fill` (`syntax: '<color>'; inherits: true; initial-value: transparent`) y la variable `--press` (escala al pulsar).

- [ ] **Paso 1: tests que fallan** en `e2e/app.spec.ts`:
  - `'mientras guarda, la acción principal no cambia de ancho'`: retener el `PUT` de `**/api/movements/*` con una promesa; rellenar un gasto; medir el ancho de «Guardar gasto»; pulsar; esperar `aria-busy="true"`; el ancho es el mismo (±0,5 px); soltar la promesa y esperar «Gasto guardado».
  - `'con movimiento reducido, pulsar no mueve los botones'`: `page.emulateMedia({ reducedMotion: 'reduce' })`; `mouse.down()` sobre «Añadir movimiento» (o el `.fab` en el móvil); `transform` calculado es `none` y `transition-duration` es `0s`; `mouse.up()`.
- [ ] **Paso 2: ver que fallan.** `CUENTAS_E2E_CHANNEL=chrome npx playwright test --config playwright.dotnet.config.ts e2e/app.spec.ts -g "no cambia de ancho|movimiento reducido, pulsar" --project=app-escritorio` (con el MySQL de ensayo en marcha) → el primero falla (el círculo se añade al lado y ensancha el botón); el segundo puede pasar ya: queda como guarda.
- [ ] **Paso 3: grep previo.** `grep -n "var(--fill,\|var(--action," src/styles.css`: si aparece alguno, ajustar su respaldo antes de registrar las propiedades.
- [ ] **Paso 4: implementar**, con los valores del diseño y el CSS de la variante A del prototipo traducido a los selectores reales:
  - `@property --action` y `--fill` en la sección 1.
  - Sección 2: el `brightness(.86)` sigue solo para lo pulsable que no es `.btn`, `.fab`, `.nav__link` ni `.label`; las transiciones de reposo (transform 160 ms, `background-color`, `--action` y `--fill` 140 ms, `--ease-out`) y al pulsar 0 s; `transform: translateY(1px) scale(var(--press))` con `:not(:focus-visible)`; `--press` .97, .95 en `.btn--small` y `.nav__link`, .985 en `.label`; con `(hover: hover) and (pointer: fine)`, `:active:not(:hover):not(:focus-visible)` vuelve a reposo.
  - Tintes al pulsar (`:active`): los seis del diseño.
  - Hovers de `.btn`, `.btn--ghost`, `.btn--danger`, `.btn--danger-solid`, `.btn--pay`, `.icon-btn`, `.icon-btn--danger`, `.nav__link` y `.period-switch__link`, dentro de `@media (hover: hover) and (pointer: fine)`.
  - Ocupado: sin `opacity: .8`; en `.btn--primary` el punto pasa del `radial-gradient` de `::before` a un `::after` absoluto (`left: .78rem`, `.44rem`, `z-index: -1`), que con `aria-busy` se vuelve un aro de `.9rem` que gira (`btn-busy .8s`); en los demás, el círculo aparece a los 150 ms (`animation-delay` en su opacidad). Con movimiento reducido, aro quieto y discontinuo.
- [ ] **Paso 5: ver que pasan** los dos tests, en `app-escritorio` y en `app-movil`.
- [ ] **Paso 6: documentación.** `docs/frontend.md`: «Al pulsar, el fondo se tiñe al instante hacia el color de su texto y el botón se hunde un poco (más en los pequeños); al soltar vuelve en 160 ms. El hover solo existe con ratón. Mientras guarda, el ojal de la acción principal gira y el botón no cambia de ancho. Los diálogos…» (el resto igual). `docs/decisiones.md`: la decisión de la paleta Ticket y la respuesta Tinta, con su porqué (legibilidad, la acción no pinta datos, el brillo no se notaba sobre negro ni en oscuro) y las alternativas descartadas (Manila, Pizarra; B y C).
- [ ] **Paso 7: `npm run check`** → verde.
- [ ] **Paso 8: commit** «Cambia la respuesta al pulsar: tinte, hundimiento y ojal que gira».

### Tarea 4: Verificación final

- [ ] **Paso 1:** `npm run check` y `CUENTAS_E2E_CHANNEL=chrome npm run test:e2e` (MySQL 8.4 de ensayo en el 3307) → verde, con al menos los tests de antes más los nuevos.
- [ ] **Paso 2: capturas.** `CUENTAS_MEDIDAS_DIR=.medidas-interfaz/color-despues npx playwright test --config playwright.dotnet.config.ts e2e/medidas-interfaz.spec.ts` en claro, y repasarlas: Resumen, Año, Movimientos, Despensa, un diálogo y un aviso; en oscuro con `colorScheme: 'dark'` si la spec lo permite (si no, una captura a mano de las mismas pantallas). Buscar etiquetas sin fondo (Review Focus 2) y textos con poco contraste.
- [ ] **Paso 3: revisión.** El `verificador-calidad` revisa los recorridos en escritorio y en móvil, sin editar; arreglar lo que encuentre y repetir el paso 1.
- [ ] **Paso 4:** resumen para la persona (qué cambió, qué no, errores y lo que no se pudo comprobar, como el tacto en un móvil real). Merge y push, solo si los pide.
