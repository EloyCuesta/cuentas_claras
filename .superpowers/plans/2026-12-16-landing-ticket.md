# Landing Ticket — plan

**Objetivo original, requisitos y decisiones:** ver `.superpowers/specs/2026-12-16-landing-ticket-design.md`. Rama `landing-ticket` (desde `retirar-despensa`). Ejecución en línea, con un solo implementador (la sesión principal), sin subagentes.

## Tareas
1. **Comprobar el historial de productos.** Ejecutar la prueba de Productos de `e2e/compras.spec.ts` (app-escritorio) contra el MySQL de ensayo. Si pasa, la landing lo menciona; si no, no se menciona.
2. **e2e primero (TDD).** En `e2e/acceso.spec.ts`:
   - `expectEntryScreen` con los textos nuevos;
   - una prueba nueva de la landing: ejemplo, invitación no disponible, teclado y foco, y sin scroll horizontal;
   - «Tengo el código» pasa a «Iniciar sesión».
   
   También `e2e/medidas-interfaz.spec.ts`. Comprobar que fallan por los textos.
3. **GuestApp y estilos.** Reescribir `src/GuestApp.tsx`, reutilizando `BudgetMeter`, `.label`, `.btn--primary` y LogoMark. Añadir a `src/styles.css`, sección 6, los estilos `guest__*` y `example-ticket__*`, solo con tokens y con columnas en escritorio. Pasar las e2e en escritorio y móvil.
4. **Documentación:**
   - `src/AGENTS.md` y `src/features/auth/AGENTS.md`: textos;
   - `e2e/AGENTS.md`: la fila de acceso;
   - `docs/frontend.md`: el árbol y dónde va la etiqueta;
   - `README.md`: la sección de acceso y el uso en el móvil;
   - `docs/decisiones.md`: la landing es la pantalla de entrada y las invitaciones aún no están disponibles.
5. **Verificación:**
   - `npm run check`;
   - `npm run test:e2e`, completo;
   - capturas en móvil y escritorio, en claro y en oscuro, revisadas a mano.
   
   Commit local en `landing-ticket`.
