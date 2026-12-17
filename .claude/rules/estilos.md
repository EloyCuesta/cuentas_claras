---
paths:
  - "src/**/*.css"
---
# Estilos
- El sistema visual está en docs/frontend.md («Estilos»): las prioridades de diseño, qué cuenta como reiteración y qué significa cada color. Léelo antes de tocar un estilo.
- No añadas adorno que no ayude a entender o a actuar. Si ves algo que se repite sin aportar, no lo quites por tu cuenta: propónlo, porque el aspecto solo cambia con el visto bueno de la persona.
- Colores, tipografía y radios solo con las variables de `:root`; nunca un color suelto. Cada color significa una sola cosa («Color»): antes de usar uno, mira cuál.
- El modo oscuro redefine las variables en `@media (prefers-color-scheme: dark)`: comprueba los dos modos y el contraste AA.
- Lo confirmado y lo pendiente se distinguen con forma y texto, no solo con color («Cómo está hecho»).
- Piensa primero en el móvil y en el dedo («Prioridades de diseño» y «Con el dedo»).
- Clases `bloque__elemento--modificador`, en la sección que les toca (tokens, base, estructura, componentes o páginas); el orden importa por la cascada.
- Detalle: docs/frontend.md y docs/convenciones.md
