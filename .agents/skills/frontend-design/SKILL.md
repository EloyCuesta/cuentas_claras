---
name: frontend-design
description: "Guía para componer o retocar una pantalla de Cuentas claras con decisiones visuales deliberadas. Úsala al diseñar o cambiar la interfaz: jerarquía, composición, tipografía y textos. La identidad, la paleta y la tipografía ya están decididas, y lo distintivo no puede costar sencillez."
license: Complete terms in LICENSE.txt
---

# Frontend Design

> **Archivo modificado para Cuentas claras** (17 de diciembre de 2026). Es una adaptación de la skill frontend-design de Anthropic, con licencia Apache-2.0 (LICENSE.txt). Lo que está en español es de este proyecto y lo que sigue en inglés es el texto original; la lista de cambios está al final.

## En Cuentas claras

La skill original está pensada para dar a cada cliente una identidad que no se confunda con ninguna otra. Aquí el encargo es distinto. La app ya tiene identidad, paleta y tipografía, y la usa gente de casa, casi siempre en el móvil y con prisa: este cliente no paga por un punto de vista llamativo, sino por pantallas que se entienden de un vistazo.

El diseño se decide por las cuatro prioridades de docs/frontend.md («Prioridades de diseño»): sencillez, comodidad en el móvil y en el ordenador, consistencia entre pantallas y, al servicio de lo anterior, identidad. Lo distintivo no puede costar sencillez: si una decisión hace la pantalla más reconocible pero más lenta de entender o de usar, se descarta. Que algo sea corriente tampoco es motivo para cambiarlo, porque un patrón que la gente ya conoce le ahorra pensar.

Con eso, lo que sigue se lee así:

- **Lo que ya está decidido no se elige otra vez.** El tema son las cuentas de casa. El color sale de las variables de `:root`, con el significado que les da docs/frontend.md («Color»), y la tipografía es la que ya tiene la app; no se proponen otros sin que la persona lo pida.
- **La intención se gasta en quitar y en ordenar.** Antes de añadir nada se revisa lo que se repite sin aportar (docs/frontend.md, «Reiteraciones»). De todo lo que sigue, «Restraint and self-critique» es lo que más pesa, y lo memorable de una pantalla es su idea principal, no un adorno.
- **El «hero» solo existe en la pantalla de entrada**, y tampoco allí se abre con una animación. Dentro de la app, lo primero que se ve es la idea principal de la pantalla, en el mismo sitio que en sus pantallas hermanas.
- **«Real content» es contenido verosímil con datos inventados.** Los datos reales no se usan nunca. Los textos que ya tiene la interfaz no se cambian si el encargo no lo pide, porque las pruebas los buscan.
- **Primero la propuesta y después el código.** Nada cambia en la app hasta que la persona aprueba la propuesta.

## Ground your designs in the subject matter

If the brief does not identify what the product or subject matter is, identify it yourself before designing, and confirm with the client. You can come up with one concrete subject, the design's audience, and the design's primary job, as a proposal. If there's any information in your memory about the client's preferences or context about what they're building, use that as a hint. The subject's industry, subject matter, materials, and vernacular are where distinctive visual choices come from — a design for a toy for girls aged 8–11 will be very aesthetically different from a dashboard for financial analysts. Build with the brief's real content and subject matter throughout.

## Design principles

For web designs, the hero is the first thing viewers will see. Open with the most characteristic thing in the subject's world, in the form that is most appropriate: a headline, an image, an animation, a live demo, an interactive moment, or other treatments. Be deliberate with your choice: a big number with a small label, supporting stats, and a gradient accent is the default treatment, so only use it if that's truly the best option.

Typography carries the personality of the page. You don't need a different typeface for display or headline text and body content: use one family or two, and if two, make them clearly distinct.

La familia y la escala ya están elegidas: Atkinson Hyperlegible y los pasos de `:root` (docs/frontend.md). Se eligió por lo bien que se lee, y cambiarla no es una decisión de pantalla. La jerarquía se hace con esos pasos, con el peso y con el espacio, y con los menos niveles posibles.

Default to line lengths of less than 80 characters. Serif typefaces can have slightly longer line lengths; give serif body text slightly more line-height than a sans-serif.

Avoid these default typographic treatments; they are the commonest tells of a generated page:
- Accenting just a single word or phrase in a headline, like putting one word in italic/bold or a different color.
- Using all caps for labels.
- Adding unnecessary typographic labels above content.

Visual structure is information. Structural devices like outlines, borders, numbering, eyebrows, dividers, labels, etc., encode useful information about the content rather than decorate it. Many generic designs use numbered markers (01 / 02 / 03), but that's only appropriate if the content actually is a sequence — like a stepped process or a timeline. Before adding numbered markers, check the content really is a sequence.

El movimiento solo explica un cambio o confirma una acción (abrir, desplegar, confirmar). Nada se mueve por su cuenta al cargar una pantalla, porque retrasa a quien viene con prisa. Los detalles están en docs/frontend.md («Respuesta al pulsar») y en la skill animate.

Consider written content carefully. Often a design brief may not contain real content, and it's up to you to come up with copy and placeholder content. Copy can make a design feel as templated as the design itself. See the below section on writing for more guidance.

## Process: plan, review against the brief, build, critique

For calibration, AI-generated design right now clusters around some traits:
1. a warm cream background (near #F4F1EA) with a high-contrast serif display and a terracotta or warm-clay accent (often near #D97757 — Anthropic's own Claude-interaction accent, so on a user's brief it reads as a tell);
2. a near-black background with a single bright acid-green or vermilion accent;
3. a broadsheet-style layout with hairline rules, zero border-radius, and dense newspaper-like columns;
4. the SaaS-card kit: content chopped into identical rounded cards, one border-radius on everything regardless of hierarchy, the same soft grey shadow (rgba(0,0,0,.1)) under each, and gradient washes as decoration;
5. template chrome that appears whatever the subject: a tracked-out ALL-CAPS eyebrow label above every heading; meta strings joined with middle dots ('A · B · C'); labels built as 'WORD — fragment' with a spaced em dash; tinted near-black (#0B0B0B, #111) standing in for black; a monospace face for small data labels; a '→' appended to link and button text.

All traits are legitimate for some briefs, but they are defaults rather than choices, and they appear regardless of subject. Where the brief pins down a visual direction, follow it exactly — the brief's own words always win, including when it asks for one of these looks.

En Cuentas claras esa dirección ya está fijada, y la lista sirve para otra cosa: reconocer el adorno que se pone por costumbre (la etiqueta encima de cada título, la tarjeta para todo, el degradado) y quitarlo. No es motivo para apartarse de un patrón que la gente ya conoce.

Trabaja en dos pasadas. Primero, un plan corto para la pantalla:
- Qué sobra: lo que se repite sin aportar, con archivo y línea, y si se quita, se unifica o se deja.
- Color: qué colores de la paleta aparecen y qué significa cada uno. Ninguno nuevo.
- Tipografía: qué pasos de la escala se usan y para qué.
- Composición: la idea principal de la pantalla y un esquema en texto para el móvil y para el ordenador, que es la misma pantalla con más espacio, con lo común en el mismo sitio que en las pantallas hermanas.
- Principio: qué tiene que entender la persona en cinco segundos.

Después repasa el plan contra las cuatro prioridades antes de construir nada. Si una parte está por costumbre o por lucir, y no porque ayude a entender o a actuar, quítala y di qué has cambiado y por qué. El código llega cuando la persona aprueba la propuesta.

When writing the code, be careful of structuring your CSS selector specificities. It's easy to generate CSS classes that cancel each other out (especially with a type-based selector like .section and an element-based selector like .cta). This can happen often with padding/margin between sections.

## Restraint and self-critique

Spend your boldness in one place. Let one element be the memorable thing, keep everything around it quiet and disciplined, and cut any decoration that does not serve the brief. Build to a quality floor without announcing it: responsive down to mobile, visible keyboard focus, reduced motion respected, visually accessible, harmonious color palettes. Critique your own work as you build, taking screenshots to review if your environment supports it — a picture is worth 1000 tokens. Consider Chanel's advice: before leaving the house, take a look in the mirror and remove one accessory.

Si tienes dónde apuntar lo que has probado y lo que has quitado, apúntalo: ayuda en la pasada siguiente.

## More on writing in design

Words appear in a design for one reason: to make it easier to understand and use. They are design content, not decoration. Bring the same intentionality and minimalism to copywriting that you would bring to spacing and color. Before writing anything, ask what the design needs to say, and how it can best be said to help the person navigate the experience.

Write from the end user's perspective. Name things by what users will understand in simple language, not by how the system is built. A user manages notifications, not webhook config. Describe what something is or does in plain terms rather than selling it. Being specific and legible to new users is always better than being clever.

Use active voice as default. A CTA says exactly what happens when it is used: "Save changes," not "Submit." An action keeps the same name through the whole flow, so the button that says "Publish" produces a toast that says "Published." The vocabulary of an interface is the signposting for someone navigating the product. Cohesion and consistency are how people learn their way around.

Treat failure and emptiness as moments for direction, not mood. Explain what went wrong and how to fix it, in the interface's voice rather than a person's. Errors don't apologize, and they are never vague about what happened. An empty screen is an invitation to act.

Keep the tone conversational: plain verbs, sentence case, no filler, with tone matched to the brand and the audience. Let each written element do exactly one job.

## Cambios respecto al original

El original es la skill frontend-design del plugin oficial de Anthropic, tal como entró en este repositorio (commit 689ca86). Esta copia cambia:

- la descripción de la cabecera, que hablaba de un diseño «distintivo»;
- el párrafo inicial (el estudio que da a cada cliente una identidad que no se confunde con ninguna otra), sustituido por «En Cuentas claras»;
- el párrafo «Choose your typefaces deliberately…», porque la tipografía ya está elegida;
- el párrafo «Use non-user-triggered motion sparingly…», que admitía una secuencia al cargar la página;
- el plan en dos pasadas: ya no se crea una paleta de 4–6 colores ni se eligen tipografías, y se añaden la revisión de lo que sobra y el significado de cada color;
- la revisión del plan: en vez de confirmar que es «único», se repasa contra las cuatro prioridades, y el código espera a la aprobación;
- el final del párrafo que sigue a la lista de rasgos del diseño generado («Where it leaves an axis free…»), que pedía no gastar la libertad en lo corriente y tomar cada proyecto como una ocasión de experimentar;
- la última frase de «Restraint and self-critique» («Human creatives… always try to do something new…»).

El resto es el texto original, sin cambios.
