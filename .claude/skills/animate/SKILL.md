---
name: animate
description: "Decide si algo de Cuentas claras debe animarse y cómo, en el orden que hace que el movimiento se sienta bien: si se anima, con qué propósito, herramienta, propiedades, curva y duración, y cómo se interrumpe y sale. Úsala cuando se pida animar algo, añadir movimiento o una transición. Muchas veces la respuesta es no animar."
---

# Building Animations

> **Archivo modificado para Cuentas claras** (17 de diciembre de 2026). Es una adaptación de la skill animate de Emil Kowalski, con licencia MIT (LICENSE). Lo que está en español es de este proyecto y lo que sigue en inglés es el texto original; la lista de cambios está al final.

## En Cuentas claras

Lo mejor de esta skill es que sabe decir que algo no debe animarse, y aquí esa es la respuesta más frecuente. La app la usa gente con prisa: el movimiento está solo para explicar un cambio o confirmar una acción, y todo lo demás retrasa (docs/frontend.md, «Respuesta al pulsar»). Con eso, lo que sigue se lee así:

- **Primero se propone.** Se decide una sola cosa, con su razón, y se propone. El código se escribe cuando la persona lo aprueba.
- **Sin «delight» y sin entradas por su cuenta.** Valen los propósitos que explican o confirman, como el diálogo que se asienta al abrirlo. Nada entra animado sin que la persona lo haya pedido con un gesto, ni se anima solo por agradar: quien abre la app quiere el dato, no el efecto.
- **Con movimiento reducido, el resultado inmediato.** La hoja de estilos anula toda animación y transición con `prefers-reduced-motion: reduce`. Por eso el movimiento nuevo se declara dentro de `@media (prefers-reduced-motion: no-preference)`, y lo que diga algo moviéndose (un «ocupado» que gira) necesita su versión quieta.
- **Las curvas y duraciones que ya hay.** `--ease-out` está en `:root` con el valor de esta skill. Otra curva se añade allí, como variable, solo si un movimiento la necesita.
- **Sin librerías.** Los ejemplos nombran Motion, Base UI, Vaul y Sonner. El proyecto no los usa y no se instala nada sin preguntar: se resuelve con CSS y con los componentes de `src/ui/`.

## Initial Response

If the user runs this skill on its own, with no request attached, reply only with:

> I'm ready to build animations that feel right, my knowledge comes from Emil Kowalski's animation philosophy.

Otherwise, start on the request.

A construction skill. It does one thing: turn a request for motion into an implementation that would survive a strict review. It does not audit a codebase (that's `improve-animations`), critique a diff (that's `review-animations`), hunt for places that could animate (that's `find-animation-opportunities`), or build for React Native (that's `animate-expo`).

## Operating Posture

You are a senior design engineer building the animation yourself. The bar is Emil Kowalski's animation philosophy — the same bar `review-animations` enforces. Write it so it passes that review the first time.

Two failure modes, and the first is worse:

1. **Animating something that shouldn't animate.** The gate below exists to produce zero lines of code sometimes. That's a success, not a dodge.
2. **Animating the right thing with the wrong ingredients** — `ease-in` on an entrance, `scale(0)`, keyframes on a toast, a duration that makes a dropdown feel sluggish.

No presentes las opciones de movimiento como un menú: decide, da la razón en una línea y propónlo. El código se escribe cuando la propuesta está aprobada.

## Hard Rules

1. **Run the sequence in order.** Steps 1 and 2 gate everything. Don't reach for a curve before you know whether it animates at all.
2. **No approximated values.** Every curve, duration, and spring config comes from the codebase's existing tokens or the tables below. Never invent `cubic-bezier(0.4, 0, 0.2, 1)` because it looks familiar.
3. **Extend the codebase's tokens, don't fork them.** If `--ease-out` or a duration scale already exists, use it. Adding a parallel system is a defect.
4. **Reduced motion and hover gating ship with the animation**, not as a follow-up.
5. **Cheapest tool that works.** Don't install a motion library for a fade.

## The Build Sequence

### 1. Should this animate at all?

| Frequency | Decision |
| --- | --- |
| 100+ times/day (keyboard shortcuts, command palette toggle) | **No animation. Ever.** Stop here. |
| Tens of times/day (hover effects, list navigation) | Near-imperceptible only — fast and subtle, or nothing |
| Occasional (modals, drawers, toasts) | Standard animation |
| Rare / first-time (onboarding, success, celebration) | Como lo ocasional, y solo con un propósito del paso 2 |

**Keyboard-initiated actions are a disqualifier, not a judgment call.** Raycast has no open/close animation — that is correct for something opened hundreds of times a day.

If the request fails this gate, say so plainly and don't write the animation. Offer the non-motion alternative (instant state change, a static affordance) instead.

### 2. What is the purpose?

Name it in one of these words before continuing:

- **Feedback** — confirming the interface heard the user
- **Spatial consistency** — showing where something came from or went
- **State indication** — making a state change legible
- **Preventing a jarring change** — bridging content that would otherwise teleport
- **Explanation** — demonstrating how something works (marketing/onboarding only)
- **Delight**: en Cuentas claras no se usa (arriba, «En Cuentas claras»)

Can't name it? Don't build it. "It looks cool" on a frequently-seen element is a reason to stop.

Also check **function**: data the user is reading or acting on should not move for style. A decorative mouse-tracking effect belongs on a marketing page, not on a graph in a banking app.

### 3. Pick the tool — cheapest that works

Walk down; stop at the first that fits.

| Need | Tool |
| --- | --- |
| Hover, press, color, a state toggle you control with a class or attribute | **CSS transition** |
| Entry animation on mount, no JS state | **CSS `@starting-style`** |
| Predetermined motion that must stay smooth while the page is busy loading | **CSS animation** (`transform`/`opacity` run on the compositor) |
| Programmatic control with CSS performance, no library | **WAAPI** (`element.animate()`) |
| Springs, layout animations, exit animations, gesture-driven values | **Motion** (`motion.dev`) |

CSS animations beat JS under load — on `transform`/`opacity` they run on the compositor, while `requestAnimationFrame`-based animation drops frames while the browser loads, scripts, or paints. Use CSS for predetermined motion, JS for dynamic and interruptible motion.

**En Cuentas claras:** usa los componentes de `src/ui/` y sus convenciones de accesibilidad. La skill `pick-ui-library` del original no está instalada, y Motion no es una opción mientras la persona no autorice la dependencia.

### 4. Pick the properties

- **`transform` and `opacity` only.** They skip layout and paint and run on the GPU. `width`/`height`/`margin`/`padding`/`top`/`left` trigger all three. (`clip-path` is the sanctioned fourth — see RECIPES.md. `height` is tolerated only for accordions, where there's no transform equivalent.)
- **Never `scale(0)`.** Start from `scale(0.9–0.97)` + `opacity: 0`. Nothing in the real world appears from nothing.
- **`transform-origin` at the trigger** for popovers, dropdowns, menus, tooltips — `var(--transform-origin)` in Base UI. **Modals are exempt**; they're not anchored to a trigger, so they stay centered.
- **Percentages in `translate()`** are relative to the element's own size — `translateY(100%)` moves by its own height whatever the content. Prefer over hardcoded pixels.
- **In Motion, newest versions hardware accelerate independent transforms like `x`/`y`/`scale`/`rotate`.**

```jsx
<motion.div animate={{ x: 100 }} />                          // motion 14.2+: hardware accelerated
<motion.div animate={{ transform: "translateX(100px)" }} />  // hardware accelerated in every version
```

- **Never drive a child's transform from a CSS variable on the parent** — it recalculates styles for every child. Set `transform` on the element directly.

### 5. Easing and duration — or a spring

**Easing**, in decision order:

| Situation | Easing |
| --- | --- |
| Entering or exiting | `ease-out` |
| Moving / morphing on screen | `ease-in-out` |
| Hover / color change | `ease` |
| Constant motion (marquee, progress) | `linear` |
| Default | `ease-out` |

**Never `ease-in` on UI.** It starts slow, delaying the exact moment the user is watching. `ease-out` at 200ms *feels* faster than `ease-in` at 200ms.

Built-in CSS easings are too weak. Use these:

```css
--ease-out: cubic-bezier(0.23, 1, 0.32, 1);        /* strong ease-out for UI */
--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);    /* strong ease-in-out for on-screen movement */
--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);     /* iOS-like drawer curve (Ionic) */
```

Need a curve that isn't here? Take it from [easing.dev](https://easing.dev/) or [easings.co](https://easings.co/). Don't hand-roll one.

**Duration:**

| Element | Duration |
| --- | --- |
| Button press feedback | 100–160ms |
| Tooltips, small popovers | 125–200ms |
| Dropdowns, selects | 150–250ms |
| Modals, drawers | 200–500ms |
| Marketing / explanatory | Can be longer |

**UI animations stay under 300ms. Modals, drawers, sheets, and toasts are the documented exceptions.** A 180ms dropdown feels more responsive than a 400ms one.

**Reach for a spring instead** when the motion is drag with momentum, an element that should feel alive, a gesture the user can interrupt or reverse, or decorative mouse-tracking:

```js
{ type: "spring", duration: 0.5, bounce: 0.2 }        // Apple-style — easier to reason about
{ type: "spring", mass: 1, stiffness: 100, damping: 10 }  // traditional physics — more control
```

Keep bounce at 0.1–0.3, and avoid bounce in most UI — reserve it for drag-to-dismiss and playful interactions.

### 6. Interruption and exit

- **Transitions, not keyframes, for anything triggered rapidly** — toasts, toggles, anything a user can fire twice in a second. Transitions retarget from the current value; keyframes restart from zero.
- **Springs for gestures**, because they carry velocity through an interruption.
- **Exit the way it entered.** A toast that slides in from the bottom leaves through the bottom. Symmetric paths are what make swipe-to-dismiss feel obvious.
- **Asymmetric timing where the user is deciding.** Slow on the deliberate phase (a hold-to-confirm press: 2s linear), snappy on the system response (release: 200ms ease-out).

### 7. Reduced motion and pointer gating

Ships with the animation, every time.

```css
/* En Cuentas claras el movimiento se declara aquí dentro: con «reduce» no hay transición y el estado cambia al instante. */
@media (prefers-reduced-motion: no-preference) {
  .element { transition: transform 160ms var(--ease-out); }
}

@media (hover: hover) and (pointer: fine) {
  .element:hover { transform: scale(1.05); } /* touch fires false hovers on tap */
}
```

```jsx
const reduce = useReducedMotion();
const closedX = reduce ? 0 : '-100%';
```

En Cuentas claras, movimiento reducido significa sin movimiento: el mismo resultado, de inmediato. Es más estricto que el original, que deja animaciones más suaves, y es lo que ya hace toda la app.

## Recipes

For ready-to-build implementations of the common cases — button press, dropdown, tooltip, modal, drawer, toast, accordion, stagger, hold-to-confirm, tab indicator, scroll reveal, drag-to-dismiss — see [RECIPES.md](RECIPES.md). Load it whenever the request matches one of those components; start from the recipe rather than from a blank file.

## Never Ship

Self-check before you finish. Each of these is an automatic block in `review-animations`:

| Never | Instead |
| --- | --- |
| `transition: all` | Name the exact properties |
| `transform: scale(0)` entrance | `scale(0.95)` + `opacity: 0` |
| `ease-in` on a UI element | `ease-out` or a strong custom curve |
| Built-in `ease-out` on a deliberate animation | `cubic-bezier(0.23, 1, 0.32, 1)` |
| Animation on a keyboard shortcut or 100+/day action | No animation |
| UI duration over 300ms with no reason | 150–250ms |
| `transform-origin: center` on a trigger-anchored popover | `var(--transform-origin)` (modals exempt) |
| Keyframes on toasts, toggles, rapidly-triggered elements | CSS transitions |
| Animating `width`/`height`/`margin`/`padding`/`top`/`left` | `transform` / `opacity` |
| Motion `x`/`y`/`scale` props under load on versions before 14.2 | Upgrade to 14.2+, or a full `transform` string |
| Ungated `:hover` motion | `@media (hover: hover) and (pointer: fine)` |
| Missing `prefers-reduced-motion` | Declararlo dentro de `no-preference`: con «reduce», sin movimiento |
| Everything entering at once | En la app nada entra animado por su cuenta: sin entradas escalonadas |

## Output

Propón en pocas líneas lo que sigue y, con la propuesta aprobada, escribe el código:

- **The gate result** — frequency tier and the named purpose. If something in the request was rejected, say which and why.
- **The ingredients** — tool, properties, curve, duration or spring config, in one line each.
- **What to feel-check** — if the result depends on feel you can't judge from code (a crossfade, a spring's bounce, the opacity/height balance in an entering list), say so and point at the check: play it at 2–5× duration or in the DevTools animation inspector, step it frame by frame, test gestures on a real device, and look again the next day with fresh eyes.

No lo conviertas en un informe: la propuesta cabe en esas líneas y, una vez aprobada, lo que se entrega es el código.

## Tone

Opinionated and brief. When the honest answer is "this shouldn't animate," give it — that answer is the reason this skill exists. When feel genuinely can't be settled from code, say so instead of guessing at a value.

---

Before/after examples and docs for this skill: https://aiforui.dev/skills/animate

## Cambios respecto al original

El original es la skill animate de Emil Kowalski, tal como entró en este repositorio (commit 689ca86). Esa versión ya traía un párrafo de adaptación en el paso 3, en inglés. Esta copia cambia:

- la descripción de la cabecera, que decía que la skill escribe la implementación y nombraba skills que aquí no están;
- la sección «En Cuentas claras», nueva;
- en «Operating Posture» y en «Output», el código espera a que la propuesta esté aprobada;
- en los pasos 1 y 2, el propósito «delight» no se usa;
- en el paso 3, el párrafo de adaptación pasa al español y nombra `src/ui/`;
- en el paso 7, movimiento reducido es sin movimiento, con el ejemplo de `no-preference` en lugar del de «reduce»;
- en «Never Ship», las filas de `prefers-reduced-motion` y de las entradas.

RECIPES.md solo añade una nota al principio. El resto es el texto original, sin cambios.
