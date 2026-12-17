# El agente de diseño, hacia la sencillez — plan

**Objetivo original, requisitos aprobados y decisiones:** ver `.superpowers/specs/2026-12-17-agente-diseno-sencillez-design.md`. Rama `agente-diseno-sencillez` (desde `origin/main`, 441f236). Ejecución en línea, con la sesión principal y sin subagentes de implementación; la revisión final, con un revisor independiente de solo lectura. **Sin commits hasta que la persona lo pida.**

## Restricciones
- No se toca `src/` ni ningún valor de la paleta: solo instrucciones, guías y un test.
- Los archivos LICENSE y LICENSE.txt de las skills y el UPSTREAM.md de impeccable no cambian.
- Cada archivo de skill modificado lleva el aviso de que está modificado y la lista «Cambios respecto al original» (Apache-2.0, apartado 4.b; en animate, MIT, por decisión de la persona).
- Prosa en español con el porqué de cada regla; sin listas de prohibiciones en mayúsculas. Lo que ya esté en `docs/frontend.md` se enlaza.
- Las rutas entre comillas invertidas de `docs/` y `.claude/rules/` deben existir (`tests/docs.test.ts`).
- Ningún test se borra ni se debilita; el número sube (1006 de partida).

## Qué vigilar al revisar
- Que una frase del original que manda lo contrario siga en una skill sin que nadie la nombre (buscar «distinct», «unique», «risk», «delight», «the code is the deliverable»).
- Que `docs/frontend.md` afirme como hecho algo que la interfaz no cumple hoy: lo pendiente va aparte y dicho así.
- Que el test de paridad pase en vacío: una prueba con textos inventados demuestra que detecta la diferencia.
- Que el `.toml` de Codex deje de ser TOML válido (comillas y saltos escapados).
- Que el agente se quede sin sus límites al reescribirlo (comandos, commits, cálculos, permisos, API, base de datos, aprobación previa, datos reales).

## Tareas
1. **Test de paridad, primero (TDD).** En `tests/docs.test.ts`:
   - `agentParityProblems()`: por cada `.claude/agents/<nombre>.md`, su `.codex/agents/<nombre>.toml` tiene el mismo `name` y `description`, y sus `developer_instructions` empiezan por el cuerpo de Claude; lo que añadan va en una sección «## En Codex» al final.
   - `skillParityProblems()`: por cada carpeta de `.claude/skills/`, `.agents/skills/` tiene los mismos archivos; todos iguales salvo SKILL.md, donde coinciden `name`, `description` y el cuerpo, quitando en Codex los párrafos que empiezan por «En Codex» y dejando diferir solo las líneas que en Claude llevan `$ARGUMENTS`.
   - Tres tests: «cada agente de Claude dice lo mismo en Codex», «cada skill de Claude dice lo mismo en .agents» y «detecta un agente o una skill que ya no dicen lo mismo» (con textos inventados).
   - Ejecutar `npx vitest run tests/docs.test.ts`: falla el primero por disenador-producto-ui (la paleta anterior en Codex) y solo por eso.
   - `docs/pruebas.md`: la fila de los tests de documentación y el párrafo de la comprobación documental.
2. **La fuente: `docs/frontend.md` y `docs/decisiones.md`.**
   - En «Estilos», tres apartados nuevos antes de la lista actual: «Prioridades de diseño» (las cuatro, en orden, con su porqué), «Reiteraciones» (qué cuenta como tal y la regla del adorno que no distingue) y «Color» (reglas, la tabla del significado de cada color con sus variables y lo que hoy no cumple).
   - La lista actual se conserva como descripción de lo que hay; «Dónde va la etiqueta (UX-08)» dice que el chaflán sin ojal está pendiente de revisión con el criterio nuevo.
   - `docs/decisiones.md`: «Sencillez antes que identidad (17 de diciembre de 2026)», en «De la interfaz».
3. **El agente.** Reescribir `.claude/agents/disenador-producto-ui.md` (descripción y cuerpo) y generar `.codex/agents/disenador-producto-ui.toml` con el mismo cuerpo más su sección «## En Codex». Validar el TOML con `tomllib`. El test de paridad de agentes pasa.
4. **frontend-design** (`.claude/skills/` y `.agents/skills/`, idénticos): sección «En Cuentas claras», sustituciones puntuales y «Cambios respecto al original».
5. **animate** (idénticos en las dos carpetas): la adaptación ampliada en SKILL.md, una nota en RECIPES.md y «Cambios respecto al original».
6. **impeccable**: los dos modos (simplificar, por defecto; identidad nueva, a petición), con las diferencias de plataforma de siempre (cabecera, párrafo «En Codex» y la línea del encargo). Comprobar antes que existen en el original las referencias que se citen.
7. **`.claude/rules/estilos.md`**: color y sencillez, sin «Tinta y lápiz», enlazando.
8. **Verificación.**
   - `npm run check` completo (tipos, oxlint y Vitest), con más tests que antes.
   - `git diff --stat`: ningún LICENSE ni UPSTREAM.md, nada de `src/`.
   - Repasar cada archivo contra las cuatro prioridades y buscar las palabras de «Qué vigilar».
   - Informe: archivos cambiados, lo quitado y lo que no se ha podido comprobar.
