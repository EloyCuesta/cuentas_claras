---
name: impeccable
description: "Taller Impeccable de Cuentas Claras. Sirve para simplificar la identidad visual que ya existe (auditar lo que se repite o solo decora, calmar y unificar) y, solo si el encargo lo pide expresamente, para crear una identidad nueva con prototipos de varias pantallas y una guía DESIGN.md."
license: Apache-2.0
---

# Impeccable para Cuentas Claras

En Codex, úsala como guía local de diseño cuando se solicite explícitamente, preferentemente con el perfil disenador-producto-ui. No presupongas que se abre otra sesión automáticamente.

Adaptación local sin ejecutables de Impeccable de Paul Bakaus (upstream f62fb69834780a3794a15656a1121ed51e915c05). La licencia está en LICENSE. UPSTREAM.md conserva el texto de la skill original como referencia; esta adaptación gobierna la ejecución. No se incluyen ni deben instalarse el lanzador, hooks, catálogos, servicios remotos ni telemetría. Lo que cambia respecto al original está al final.

El diseño de la app se decide por las cuatro prioridades de docs/frontend.md («Prioridades de diseño»): sencillez, comodidad en el móvil y en el ordenador, consistencia entre pantallas y, al servicio de lo anterior, identidad. Por eso el taller tiene dos modos, y el primero es el habitual.

## Simplificar la identidad que hay

Es el modo por defecto: vale siempre que el encargo no pida expresamente una identidad nueva. Una identidad aprobada no se rehace, se depura, porque el problema casi nunca es la idea sino los sitios donde se repite sin distinguir nada.

1. Lee las guías del producto y el código de las pantallas del encargo. Separa lo que es contrato (textos, roles, datos y comportamiento), que se mantiene, de lo que es decisión visual.
2. Di en una frase cuál es la idea principal de cada pantalla. Todo lo demás se juzga contra esa frase.
3. Lista lo que se repite sin aportar, con archivo y línea (docs/frontend.md, «Reiteraciones»), y los colores cuyo significado no sepas decir («Color»). Para cada cosa propón quitarla, unificarla o dejarla, con el motivo.
4. Calma lo que queda antes de añadir nada: fuera los bordes, sombras y fondos que no ordenan, menos tamaños y pesos, y un solo aspecto para cada función. Lo que la identidad distingue de verdad, como lo confirmado frente a lo pendiente, se conserva.
5. Comprueba que no has quitado de más. Se quedan la acción principal, las etiquetas claras, lo que hace falta para decidir, la accesibilidad y algo de jerarquía: una pantalla con menos cosas no es mejor si hay que adivinarla.
6. Presenta el antes y el después con datos ficticios, en el móvil y en el ordenador, y anota lo que quitas para que se pueda recuperar. Si la propuesta se aprueba, la guía que se pone al día es docs/frontend.md; en este modo no se crea un DESIGN.md.

## Crear una identidad nueva

Solo cuando el encargo lo pida expresamente: cambiar de identidad o de paleta lo decide la persona. Las cuatro prioridades siguen mandando, y una identidad nueva que cueste sencillez no sirve.

1. Lee las guías del producto y el código presentado como fuente. Separa las decisiones visuales de los contratos y datos que se mantienen. Toma la interfaz actual como contraste, no como plantilla.
2. Explora direcciones visuales realmente distintas a partir de escenas y objetos vinculados al uso cotidiano. Define una lógica reconocible de forma, proporción, bordes y materiales, no un catálogo de efectos. Usa un acento con propósito, profundidad escasa, estados visibles y elementos de interacción consistentes.
3. En una maqueta con datos ficticios, pon a prueba la firma en varias pantallas y estados. Revisa qué distingue, si lo sigue distinguiendo en escala de grises y si aparece solo donde marca una diferencia; comprueba el tacto de los componentes al activar, abrir, cerrar y cancelar. Conserva la interacción convencional donde evita dudas.
4. De las direcciones que funcionan, escoge la más sencilla. Construye el prototipo navegable aprobado por el encargo y documenta solo lo que realmente se vea en un DESIGN.md junto al prototipo: color por función, tipografía, disposición, profundidad, siluetas, componentes y estados, efectos y usos a evitar. No presentes como aprobado por la persona lo que es una propuesta.

## En los dos modos

Contrasta capturas, tamaños de texto, contraste, foco, móvil estrecho, teclado y movimiento reducido con las herramientas disponibles. Si no puedes comprobar un comportamiento, indícalo. No uses datos reales y no publiques ni cambies la aplicación salvo mandato independiente.

Flujos de referencia del original. Para simplificar: https://github.com/pbakaus/impeccable/blob/f62fb69834780a3794a15656a1121ed51e915c05/skill/reference/distill.md y https://github.com/pbakaus/impeccable/blob/f62fb69834780a3794a15656a1121ed51e915c05/skill/reference/quieter.md. Para una identidad nueva: https://github.com/pbakaus/impeccable/blob/f62fb69834780a3794a15656a1121ed51e915c05/skill/reference/new-work.md y https://github.com/pbakaus/impeccable/blob/f62fb69834780a3794a15656a1121ed51e915c05/skill/reference/document.md.

## Cambios respecto al original

El original (UPSTREAM.md) es un sistema de órdenes con lanzador, referencias y scripts. Esta adaptación no incluye ejecutables y resume en pasos propios, en español, los flujos que usa. Desde el 17 de diciembre de 2026 su modo por defecto es simplificar la identidad que hay, a partir de los flujos distill y quieter del original; crear una identidad nueva (new-work y document) queda para cuando el encargo lo pide. El original reserva el trabajo «bold, distinct» para las superficies que persuaden y pide precisión y contención donde se hace una tarea, que es el caso de esta app; aquí, además, lo distintivo no puede costar sencillez.

Encargo: el que se indique al pedir este taller.
