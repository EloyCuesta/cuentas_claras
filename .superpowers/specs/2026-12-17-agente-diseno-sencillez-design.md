# El agente de diseño, hacia la sencillez — diseño corto

**Objetivo original.** Cambiar cómo trabaja el agente de diseño (disenador-producto-ui) y sus skills, sin tocar la interfaz. La app la usa gente de casa, casi siempre en el móvil y con prisa. Hoy el agente da prioridad a la identidad «Etiqueta colgante» y el resultado tiene más adorno del que ayuda: el mismo motivo en cada fila, bordes dentro de bordes y bloques que cambian de sitio entre pantallas hermanas. La prioridad pasa a ser una app amable y muy sencilla, igual de cómoda en el móvil que en el ordenador, donde cada elemento visual está porque ayuda a entender algo.

**Requisitos aprobados.**
- Orden de prioridades del agente: 1) sencillez, 2) amable en móvil y en web, 3) consistencia entre pantallas, 4) identidad, al servicio de lo anterior (puede proponer simplificarla sin que el encargo lo pida).
- Dos capacidades nuevas: auditar y quitar reiteraciones visuales (con archivo y línea; quitar, unificar o dejar, con el motivo) y tratar el color como una decisión central (un significado por color, neutros predominantes, nunca la única señal, AA en claro y oscuro, solo variables de `:root`, revisar la paleta «Ticket» tal como está aplicada sin sustituirla sin preguntar).
- Se conservan los límites del agente, las «Reglas que no se rompen», la accesibilidad, `prefers-reduced-motion` y el movimiento con propósito.
- `docs/frontend.md` es la única fuente del sistema visual: las reglas nuevas van allí y el agente y las skills enlazan.
- Instrucciones en prosa y en español, con el porqué de cada regla, breves y sin listas de prohibiciones en mayúsculas.
- Terminado: Claude y Codex dicen lo mismo, ninguna instrucción contradice las cuatro prioridades, `docs/frontend.md` recoge las reglas y `npm run check` pasa. Sin commits hasta que la persona lo pida.

**Decisiones de la persona (17 de diciembre de 2026, con el resumen previo).**
- La interfaz actual no cumple todavía las reglas nuevas y esta tarea no la toca: `docs/frontend.md` dice la regla y, aparte, lo que hoy no la cumple, como pendiente de la primera auditoría, para que nadie lo tome por modelo.
- Se añade a `tests/docs.test.ts` un test de paridad entre Claude y Codex.
- No se lanza el agente con un encargo de prueba (por defecto no; no se pidió).
- Rama `agente-diseno-sencillez`, creada desde `origin/main` (441f236, con el PR #10 ya fusionado), sin tocar el `main` local.

## Lo que encontré
- Ningún test compara `.claude` con `.codex` ni con `.agents`. El convenio existe de hecho: el cuerpo de cada agente de Claude está tal cual en las `developer_instructions` de su `.toml`, que solo añade al final una sección «## En Codex». Lo cumplen cuatro de los cinco agentes; el de diseño no, porque su versión de Codex sigue con la paleta anterior (papel cálido, ciruela y mostaza).
- frontend-design es una copia exacta de la skill oficial de Anthropic (Apache-2.0). animate (MIT, Emil Kowalski) solo tiene un párrafo adaptado. impeccable (Apache-2.0, Paul Bakaus) es una adaptación en español con el texto original en UPSTREAM.md.
- `.claude/rules/estilos.md` habla de «Tinta y lápiz», el nombre anterior a la Etiqueta colgante.
- UX-08 (15 de diciembre) llevó la etiqueta a todas las pantallas a petición de la persona; esta tarea invierte ese orden, así que hay entrada en `docs/decisiones.md`.
- La paleta, tal como está aplicada en `src/styles.css`, tiene usos que no encajan con «un significado por color»: azul en cosas que no son acciones (el aviso informativo, la pista del medidor, el borde de la hoja de vencimientos, el número de cada captura, el círculo de «leyendo»), rojo también para borrar, un ámbar de avisos que no está en la lista de la paleta y dos variables sin uso (`--highlight-line` y `--highlight-fill`).

## Enfoques para las skills de terceros
- **A (elegido): sección local más sustituciones puntuales.** Una sección en español al principio que dice cómo se usa la skill aquí, se sustituyen solo las frases que mandan lo contrario y se cierra con la lista «Cambios respecto al original». Lo local queda en español y el original en inglés, así se distingue a simple vista.
- B (descartado): dejar el original intacto debajo de un prefacio que manda. Es el cambio más fácil de auditar, pero deja en el archivo órdenes contrarias a las prioridades, y quien las lee las sigue a ratos.
- C (descartado): reescribir las skills en español. Pierde la relación con el original y cambia mucho más de lo necesario.

## Qué cambia en cada archivo
- **El agente** (`.claude/agents/disenador-producto-ui.md` y `.codex/agents/disenador-producto-ui.toml`): se reescribe con las cuatro prioridades en orden y su porqué, la auditoría de reiteraciones antes de proponer, el color como decisión, y los límites, la accesibilidad y el movimiento de siempre. Se quitan la búsqueda de referencias como paso por defecto (con sus dos enlaces), la prueba «se reconoce sin logo», las «dos opciones realmente distintas» y la regla contra los patrones corrientes. Codex lleva el mismo cuerpo y conserva su sección «## En Codex».
- **frontend-design** (en `.claude/skills/` y `.agents/skills/`): sección local; se sustituyen el párrafo del estudio que vende identidades distintas, la tipografía y la paleta nuevas y la comprobación de que el plan es «único».
- **animate**: se amplía la adaptación que ya tiene (proponer antes de escribir, sin «deleite» ni entradas decorativas en la app, movimiento reducido con el resultado inmediato, las curvas y duraciones de `:root`).
- **impeccable**: dos modos. Simplificar la identidad que hay es el modo por defecto; crear una nueva, solo si el encargo lo pide.
- **`.claude/rules/estilos.md`**: al día con el color y la sencillez, enlazando.
- **`docs/frontend.md`** («Estilos»): prioridades de diseño, qué cuenta como reiteración, el color con el significado de cada uno, y lo que hoy no cumple (pendiente).
- **`docs/decisiones.md`**: «Sencillez antes que identidad», con su porqué.
- **`tests/docs.test.ts`**: el agente y las skills dicen lo mismo en Claude y en Codex.

## Fuera de alcance
La interfaz (`src/`), la paleta y sus valores, retirar chaflanes u otros adornos, los demás agentes y la skill de comparación del OCR (salvo que el test de paridad los lee).
