# Web (frontend)

React 19 con TypeScript, servida por Vite. Está organizada por funcionalidades, con pocas capas, sin librerías de estado ni de rutas y sin arquitectura hexagonal: React con Context y hooks, y la navegación con `#`.

## Estructura

```
src/
├── main.tsx       arranque: estilos, ToastProvider, AuthProvider, LoadBoundary y Root
├── Root.tsx       con sesión, AdminApp (se descarga aparte); sin ella, GuestApp
├── AdminApp.tsx   FinanceProvider + App (y la migración del navegador), en su propio archivo JS
├── App.tsx        la app completa: menú, páginas y diálogos de movimientos
├── GuestApp.tsx   la pantalla de entrada (la landing), sin sesión: «Iniciar sesión», «Tengo una invitación» y un ticket de ejemplo; y #invitacion/, #recuperar y #restablecer/
├── styles.css     todos los estilos
├── api/           el cliente de la API y los mensajes de sus errores
├── ui/            componentes y utilidades genéricos
├── features/      auth · finance · tickets (cada una con su AGENTS.md)
└── test/setup.ts  IndexedDB en memoria para Vitest
```

## Reglas de la web

| Código en… | Puede importar | No puede importar |
| --- | --- | --- |
| `src/api/` | `src/api/`, `shared/` | features ni `src/ui/` |
| `src/ui/` | `src/ui/`, `shared/` y React | features ni `src/api/` |
| `src/features/<f>/` | lo suyo, `src/ui/`, `src/api/` y `shared/`; de otra feature, solo su `index.ts` | el interior de otra feature |
| `main`, `Root`, `AdminApp`, `App`, `GuestApp` | las features por su `index.ts`, `src/ui/`, `src/api/` y `shared/` | el interior de las features |
| todo `src/` | — | nada de `ocr/` |

Además, solo `src/api/client.ts` y el cliente de cada feature (`api.ts`, o `ApiFinanceRepository.ts` en finanzas) hacen peticiones: los componentes usan hooks o providers. Lo vigila `tests/architecture.test.ts`.

Finance usa Auth para SessionPanel (el panel «Hogar», HouseholdPanel, se lo pasa App por props para no acoplar las finanzas a él) y Tickets para leer compras privadas: abre el escáner por `src/features/tickets/index.ts`.

## Estado

- **Sesión** (`src/features/auth/`): AuthProvider pregunta a `/api/auth/me` al abrir y da `role`, `login` y `logout` con `useAuth()`. Cualquier 401 de la API devuelve a la pantalla de entrada.
- **Espacio** (`src/api/space.ts`): «Personal» o «Hogar», el abierto en la pestaña. `useSpace()` (con `useSyncExternalStore`) lo da y `setSpace` lo cambia. Se guarda en localStorage (`cuentas-espacio`; si falta o no vale, Hogar) y se lee una vez al abrir la pestaña: después vive en memoria, así que cada pestaña sigue en el suyo. Sin localStorage, Hogar y en memoria. Al cambiarlo, AdminApp vuelve a montar FinanceProvider (`key={space}`) con el repositorio del espacio nuevo.
- **Finanzas** (`src/features/finance/`): FinanceProvider solo se monta con sesión. Genera los vencimientos de los dos espacios al abrir y al cambiar de día (un fallo en el otro no impide abrir), lee todo el espacio abierto, guarda en el otro o pasa un movimiento a él desde el formulario (`saveMovementIn`, `moveMovement`), da los datos y las acciones con `useFinance()` y vuelve a leer tras cada escritura (en segundo plano: el cambio entra antes en pantalla, UX-01) y cuando otra pestaña del mismo espacio avisa (BroadcastChannel, con el mensaje `{ type: 'changed', space }`).
- **Avisos**: ToastProvider (`src/ui/`) y `useToast()`, con acción opcional («Deshacer») y tres tonos: `success`, `warning` (algo quedó a medias pero no hay que repetirlo, con los colores de aviso) y `error`.
- Patrón de los contextos: `xContext.ts` (el contexto y su hook) + `XProvider.tsx` (el componente), como pide `react/only-export-components`.

## Carga y peso (UX-06)

- **Archivos aparte**, con `lazyComponent` (`src/ui/lazyComponent.tsx`):
  - AdminApp (las cuentas y App): la pantalla de entrada no descarga las finanzas;
  - el escáner de tickets: `src/features/tickets/index.ts` lo exporta ya así;
  - el formulario de un recurrente, las copias de seguridad y el editor de categorías, dentro de la propia feature finance.

  `lazyComponent` hace lo mismo que React.lazy: un `import()` dinámico, y Vite saca un archivo aparte. La diferencia es que no usa `<Suspense>`, porque React retrasa unos 300 ms (FALLBACK_THROTTLE_MS) lo que llega después del «fallback»: con React.lazy, abrir las cuentas pasaba de unos 90 ms a unos 860 ms. Las páginas no se cargan así, porque al cambiar de sección el foco va a su título.
- **Mientras carga**: `src/ui/Loading.tsx` tiene los esqueletos, con el texto de carga de siempre visible y con `role="status"` («Abriendo Cuentas claras…», «Abriendo tus cuentas…», «Cargando las copias de seguridad…», «Cargando las categorías…»), y LoadBoundary, para cuando un archivo no llega.
- **La fuente**: solo el subconjunto latino de Atkinson Hyperlegible Next, declarado en `src/styles.css` (sección 1) y con `preload` en `index.html`. Los dos apuntan al mismo archivo del paquete, y Vite les da el mismo nombre con su huella.
- **`index.html`**:
  - la descripción, `theme-color` en claro y oscuro;
  - el manifest (`public/manifest.webmanifest`), con el icono SVG, los PNG de 192 y 512 px, uno «maskable» y el `apple-touch-icon`.

  Sin service worker: la app va por HTTP en casa (`docs/decisiones.md`).
- **Listas**:
  - Movimientos filtra con `useDeferredValue`: lo escrito en la búsqueda se ve al momento y la lista llega después.

## Cliente de la API

`src/api/client.ts`: `apiRequest(método, ruta, cuerpo, { space })` manda siempre la cabecera `X-Cuentas-Espacio` (la de `space` o, sin ella, la del espacio abierto), desempaqueta el sobre `{ ok, data }` (`docs/api.md`) y lanza `ApiError` (con el mensaje del servidor, en español), o `ServerUnavailableError` si no hay servidor. `onUnauthorized` avisa de los 401 que no son de `/auth`. `describeStorageError` (`src/api/storageErrors.ts`) convierte cualquier error en un mensaje para la persona. La cookie de sesión es HttpOnly: la página no la ve.

## Navegación

Con el `#` de la URL (`src/ui/useHashRoute.ts`): `#resumen`, `#anual`, `#movimientos`, `#recurrentes`, `#presupuestos`, `#compras`, `#productos` y `#ajustes`; cualquier otra (también `#despensa`, que ya no existe) lleva al resumen. Sin sesión, `#invitacion/<token>`, `#recuperar` y `#restablecer/<token>` abren su pantalla de cuenta (GuestApp) y cualquier otro `#` muestra la pantalla de entrada. Al cambiar de sección se actualiza el título de la pestaña, se sube arriba y el foco va al título de la página.

Al entrar sin ruta o tras iniciar sesión se recupera Mes o Año. La clave local `cuentas-claras:vista-resumen` solo contiene `resumen` o `anual`. Por defecto se abre Mes. Una ruta explícita tiene prioridad. Al abrir un mes desde el año y volver, el foco regresa a su botón cuando llega la serie, salvo que ya se haya movido. El mes de origen solo vive en memoria.

El menú (`src/App.tsx`) tiene seis secciones en el lateral del escritorio. En la barra inferior del móvil hay cinco (Resumen, Movimientos, Recurrentes, Compras y Ajustes), con letra de 12 px y sin partir palabras. Productos (`#productos`) se abre con «Compras | Productos», no tiene pestaña propia y también resalta Compras. Presupuestos se abre desde su bloque del Resumen, y mientras está abierta se resalta «Resumen» (`nav__link--within`), como en `#anual` (UX-04).

## Estilos

Esta sección es la única fuente del sistema visual. El [agente de diseño](../.claude/agents/disenador-producto-ui.md), sus skills y `.claude/rules/estilos.md` la enlazan y no la copian. Lo único que el agente lleva también es el orden de las cuatro prioridades, resumido, porque decide con él: si cambia aquí, se cambia allí.

### Prioridades de diseño

La app la usa gente de casa, casi siempre en el móvil y con prisa, para apuntar un gasto y mirar cómo va el mes. El diseño se decide por este orden y, cuando dos prioridades chocan, gana la que va antes ([por qué](decisiones.md#de-la-interfaz-diciembre-de-2026)):

1. **Sencillez.** Cada pantalla tiene una idea principal, pocos niveles de jerarquía y aire entre los bloques, porque con prisa solo se lee lo que respira. Cada elemento visual está porque ayuda a entender algo o a actuar; lo que no, sobra. Ante la duda se quita: es más fácil volver a poner lo que se echa en falta que descubrir qué estorba. Un patrón que la gente ya conoce vale más que uno que hay que explicar.
2. **Amable en el móvil y en el ordenador.** Se diseña primero para el móvil y una mano: lo que se toca mide 44 px o más (abajo, «Con el dedo»), las acciones de cada día quedan al alcance del pulgar y el texto se lee sin ampliar: 16 px el de lectura (`--step-0`) y 14 px el secundario (`--step--1`). Por debajo solo quedan, a 12 px, las etiquetas de la barra inferior, los rótulos de los gráficos, la tabla del año y el mes de la hoja de vencimientos; no se añade más texto por debajo de 14 px. El ordenador enseña la misma pantalla con más espacio: los mismos bloques en el mismo orden, con más columnas o más margen, y no otra composición que haya que aprender aparte. El tono es cercano, de casa, nunca el de un banco ni el de un panel de administración.
3. **Consistencia entre pantallas.** Lo que se repite (el título, el selector de pestañas, los filtros y la acción principal) va en el mismo sitio y con el mismo tamaño en todas las pantallas, y al cambiar de pestaña solo cambia el contenido, para que la mano aprenda dónde está cada cosa. Una misma función tiene un solo aspecto: un estilo de botón, de selector o de filtro para cada cosa. «Compras | Productos» (abajo) es el ejemplo.
4. **Identidad, al servicio de lo anterior.** La Etiqueta colgante se conserva donde aporta significado, que es distinguir lo confirmado de lo pendiente sin depender del color (el ojal), y se retira donde solo decora o se repite. Simplificarla se puede proponer aunque el encargo no lo pida; cambiarla por otra lo decide la persona.

### Reiteraciones

Un adorno que aparece en todas las filas no distingue ninguna: tiene que quedar solo donde marca una diferencia. Por eso, antes de proponer algo nuevo en una pantalla se revisa lo que ya hay y se anota, con archivo y línea, lo que se repite sin aportar:

- el mismo motivo decorativo en cada fila de una lista;
- cajas dentro de cajas: un borde o un fondo dentro de otro;
- varios estilos de botón o de selector para la misma función;
- separadores duplicados: una línea junto a un borde o a un cambio de fondo que ya separa;
- etiquetas que repiten lo que ya dice el título;
- el mismo dato dos veces.

De cada una se decide si se quita, se unifica o se deja, con el motivo.

### Color

El color es una decisión central, no un acabado. La paleta es «Ticket»: lo impreso, en negro sobre blanco; lo que haces tú, en azul de bolígrafo; y Hoy, en amarillo subrayador.

- **Un significado por color.** Cada color significa una sola cosa en toda la app y se usa solo para eso: si el azul dice «esto se pulsa», un azul que no se pulsa engaña.
- **Mandan los neutros.** Papel, hoja y tinta llevan casi toda la pantalla; hay un color de acción y pocos acentos, porque el color que escasea es el que se ve.
- **Cada color se justifica.** De cada color de una pantalla hay que poder decir qué significa; si no se sabe, se quita.
- **Nunca es la única señal.** Va con texto, icono o forma (el ojal, el rayado, el contorno): no todo el mundo distingue los colores, ni se ven igual al sol.
- **Contraste AA como mínimo**, en claro y en oscuro, comprobados los dos (los valores, en «Accesibilidad»). `tests/contraste.test.ts` vigila los tokens.
- **Solo variables de `:root`**, nunca un color suelto. El modo oscuro redefine las variables en `@media (prefers-color-scheme: dark)`.
- **La paleta no se sustituye sin que la persona lo decida.** Un uso que rompe estas reglas se señala y se ajusta dentro de la paleta.

| Color | Qué significa | Variables |
| --- | --- | --- |
| Papel y hoja | El fondo, las superficies, sus líneas y el velo de los diálogos | `--paper`, `--sheet`, `--sheet-2`, `--rule`, `--rule-strong`, `--veil` |
| Tinta | Lo escrito: textos, cifras, lo pagado y los gastos. Más clara, a lápiz, lo secundario y lo pendiente, con su rayado | `--ink`, `--ink-2`, `--pencil`, `--positive`, `--bar-paid`, `--bar-expense`, `--bar-pending`, `--bar-expense-pending` |
| Azul | Lo que haces tú: acciones y enlaces. La acción no pinta datos | `--accent`, `--accent-hover`, `--on-accent`, `--accent-soft` |
| Amarillo | Hoy, y nada más | `--today`, `--on-today` |
| Rojo | Lo vencido, lo negativo y los errores | `--negative`, `--on-negative`, `--negative-soft` |
| Verde | Los ingresos en los gráficos, con contorno | `--bar-income`, `--bar-income-pending` |

Lo que hoy no cumple estas reglas está abajo, en «Pendiente de revisar».

### Pendiente de revisar

La interfaz es anterior a estas reglas, y esta lista recoge lo que ya se sabe que no las cumple (17 de diciembre de 2026). No es un modelo que seguir y no está completa: la termina la primera auditoría del agente de diseño, y cada cosa se resuelve con propuesta y visto bueno. Lo que no esté en la lista tampoco es un modelo si incumple una regla: manda la regla.

- Lo que la persona ya ha visto y falta localizar, con archivo y línea: el mismo motivo decorativo en cada fila, bordes dentro de bordes y bloques que cambian de sitio entre pantallas hermanas.
- El mismo selector con dos tamaños (`.period-switch`): «Compras | Productos» a todo el ancho y «Mes | Año» compacto dentro de su cabecera (abajo, «Cómo está hecho»).
- Cosas que se tocan y miden menos de 44 px: hoy «Con el dedo» (abajo) solo asegura ese tamaño en lo que se toca a menudo, y deja fuera las 12 columnas del gráfico del año.
- Texto a 12 px (prioridad 2): falta decidir si se lee sin ampliar donde está.
- Azul que no es una acción: el aviso informativo (`.notice`), la pista del medidor (`.meter`), el borde de la hoja de vencimientos (`.leaf`), el número de cada captura (`.ticket-thumbs__number`) y el círculo de «leyendo» (`.ticket-reading__spinner`).
- Azul para lo elegido y para el foco (la sección actual del menú, un chip marcado, `--focus`): falta decidir si «lo que haces tú» los incluye.
- Rojo también para borrar (`.btn--danger`, `.btn--danger-solid` y, con el ratón encima, `.icon-btn--danger`).
- Un ámbar para los avisos (`--warning-ink` y `--warning-soft`, en `.notice--warning`, `.toast--warning` y `.chip--warn`) que no está en la paleta.
- Dos variables sin uso: `--highlight-line` y `--highlight-fill`.
- El chaflán sin ojal de nombres y reglas (abajo, «Dónde va la etiqueta») no distingue nada. Qué se retira se decide pantalla a pantalla.

### Cómo está hecho

- La portada de `src/GuestApp.tsx` usa una sola hoja. Arriba están la cesta local (`src/basket.webp`), la marca, el inicio de sesión y la invitación. Bajo el corte se leen el ticket, el gasto y el presupuesto. En móvil van en orden y en escritorio el gasto y el presupuesto quedan a la derecha del ticket. El ejemplo usa tinta sobre papel y no tiene controles.
- Todo está en `src/styles.css`, en secciones numeradas: tokens, base, estructura, componentes, páginas, pantalla de entrada, escanear un ticket, artículos de un ticket, pantallas táctiles, utilidades y respuesta al pulsar. El orden importa por la cascada: las tres últimas van al final para que prevalezcan (lo pulsado manda sobre el reposo, el hover y lo elegido).
- **Con el dedo** (`@media (pointer: coarse)`, la sección «Pantallas táctiles»), lo que se toca a menudo mide al menos 44 px: botones pequeños, enlaces con aspecto de botón, «Mes | Año», el nombre de un producto y lo que se pliega. Quedan fuera las 12 columnas del gráfico del año.
- Compras y Productos comparten cabecera (`page-header--purchases`): el título con, en Compras, «Escanear ticket», y debajo «Compras | Productos» a todo el ancho. La cabecera reserva el alto de un botón aunque Productos no lo tenga, para que al cambiar de pestaña el título y el selector no se muevan; solo cambia lo de debajo. «Mes | Año» del Resumen sigue compacto dentro de su cabecera.
- **«Personal | Hogar»** (SpaceSwitch, en `shell__top` con la marca): el interruptor de opciones, compacto. En el móvil va en la fila de la marca y, si no cabe, baja debajo; en el escritorio, debajo de la marca en el lateral. En Personal, el shell (`data-espacio="personal"`) lleva arriba un borde perforado fijo, en tinta, para que se sepa el espacio aunque el selector quede fuera de la vista; Hogar no lleva nada.
- Los avisos breves salen abajo en el móvil, encima del botón «Añadir» y de la barra; en el escritorio, abajo a la derecha.
- **Etiqueta colgante**. La clase `.label` dibuja el chaflán detrás de la fila. La cabeza `.label__head` lleva un ojal lleno para lo confirmado, hueco con rayado y corte discontinuo para lo pendiente, rojo si venció y medio lleno si conviven hechos y previsiones. Se acompaña siempre de texto. Las reglas y los nombres llevan chaflán sin ojal. Se mantienen separados los botones de editar y confirmar.
- **Dónde va la etiqueta (UX-08)**. Así está aplicada hoy; con la prioridad 4, el ojal se queda y el chaflán sin ojal está pendiente de revisar (arriba):
  - el ojal, en las filas con un estado que dice su texto: vencimientos, movimientos, meses del año, productos, tickets guardados, el pago que se confirma (siempre pendiente: su texto no dice «vencido») y las líneas y los ajustes de un ticket, al revisarlo y ya guardado;
  - un aviso que lleva a un estado usa la etiqueta de lo que señala: «N vencidos», vencida;
  - el chaflán sin ojal, en nombres y reglas: recurrentes, categorías, presupuestos (su página y los bloques del Resumen y del Año), personas, «Más usadas» y el número de cada captura de un ticket;
  - en la landing, la fila del gasto del ticket de ejemplo lleva la etiqueta con el ojal lleno, como un movimiento pagado; el ticket de papel y el medidor, no;
  - sin etiqueta: gráficos y tablas (lo pendiente va con el rayado del ojal en barras y medidores y, en las celdas del año, gris con subrayado discontinuo), formularios y el acceso (la identidad la pone la acción principal) y los totales de una página, que siguen en hoja para no parecer una fila más.
- **Superficies**: hojas planas sobre el papel, blancas en el modo claro. La acción principal lleva el corte y un punto claro. Solo flotan acciones móviles, diálogos y avisos. El foco azul queda fuera del recorte.
- **Respuesta al pulsar «Tinta»**: al pulsar, el fondo de los botones, de la barra y de las etiquetas pulsables se tiñe al instante hacia el color de su texto y el botón se hunde un poco (más en los pequeños y en las pestañas, menos en las filas); al soltar vuelve en 160 ms. Con el ratón, salir del botón sin soltar lo devuelve a reposo. El resto de lo pulsable se oscurece un poco al pulsar. Pasar por encima solo cambia algo con ratón: en el móvil, tras tocar, nada se queda resaltado (todo `:hover` va en `@media (hover: hover) and (pointer: fine)`, lo vigila `tests/hover.test.ts`). Una etiqueta ya elegida (un chip de «Más usadas») se tiñe hacia su propio texto. Mientras guarda, el ojal de la acción principal gira y el botón no cambia de ancho; en los demás, el círculo aparece a los 150 ms. Los diálogos sin foco visible se asientan en 200 ms. Escape, cerrar y cancelar devuelven el control sin temporizadores. Con movimiento reducido solo cambia el estado.
- La tipografía (Atkinson Hyperlegible, escala ×1,25) y los radios son, como los colores, variables de `:root`.
- Clases `bloque__elemento--modificador` (`budget__status--over`, `btn--primary`).

## Accesibilidad

- Cada campo tiene su etiqueta, y su error asociado (`aria-describedby`). Al enviar con errores, el foco va al primer campo con error (`focusFirstError` en `src/ui/helpers.ts`).
- Ventanas modales nativas (`<dialog>`, en `src/ui/Dialog.tsx`), con el foco dentro y Escape para cerrar. Si algo falla al pintar su contenido, la ventana se queda con el aviso «Algo ha fallado al mostrar esta ventana…» (`role="alert"`) y el botón «Cerrar esta ventana» (DialogBoundary), y el resto de la app sigue como estaba.
- Navegable con teclado, con «Saltar al contenido», y avisos con `role="status"` o `role="alert"`.
- Objetivo de contraste en claro y oscuro de 4,5:1 para texto y 3:1 para contornos de controles.
- Con el teclado: «Saltar al contenido» es la primera parada, cada parada del tabulador tiene contorno (`:focus-visible`) y al cerrar una ventana el foco vuelve a lo que la abrió (lo prueba `e2e/app.spec.ts`).
- Los e2e buscan por rol, nombre y etiqueta: un texto de la interfaz es parte del contrato con los tests (cada feature lista los suyos en su AGENTS.md).
