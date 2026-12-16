# Web (frontend)

React 19 con TypeScript, servida por Vite. Está organizada por funcionalidades, con pocas capas, sin librerías de estado ni de rutas y sin arquitectura hexagonal: React con Context y hooks, y la navegación con `#`.

## Estructura

```
src/
├── main.tsx       arranque: estilos, ToastProvider, AuthProvider, LoadBoundary y Root
├── Root.tsx       con el código, AdminApp (se descarga aparte); sin él, GuestApp
├── AdminApp.tsx   FinanceProvider + App (y la migración del navegador), en su propio archivo JS
├── App.tsx        la app completa: menú, páginas y diálogos de movimientos
├── GuestApp.tsx   el invitado: solo la Despensa y «Tengo el código»
├── styles.css     todos los estilos
├── api/           el cliente de la API y los mensajes de sus errores
├── ui/            componentes y utilidades genéricos
├── features/      auth · finance · pantry · tickets (cada una con su AGENTS.md)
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

Finance usa Auth para SessionPanel y Tickets para leer compras privadas. Pantry usa Tickets para los diálogos compartidos. Los dos recorridos abren el escáner por `src/features/tickets/index.ts`.

## Estado

- **Sesión** (`src/features/auth/`): AuthProvider pregunta a `/api/auth/me` al abrir y da `role`, `login` y `logout` con `useAuth()`. Cualquier 401 de la API devuelve al modo invitado.
- **Finanzas** (`src/features/finance/`): FinanceProvider solo se monta con el código. Genera los vencimientos al abrir y al cambiar de día, lee todo, da los datos y las acciones con `useFinance()` y vuelve a leer tras cada escritura (en segundo plano: el cambio entra antes en pantalla, UX-01) y cuando otra pestaña avisa (BroadcastChannel).
- **Despensa** (`src/features/pantry/`): PantryProvider (montado en App y en GuestApp) y `usePantry()`, el mismo para invitado y administrador. Dura entre secciones; + / − y las revisiones se ven al momento y van al servidor en una cola por producto; al volver a la Despensa o a la pestaña se relee en segundo plano (UX-02).
- **Avisos**: ToastProvider (`src/ui/`) y `useToast()`, con acción opcional («Deshacer») y tres tonos: `success`, `warning` (algo quedó a medias pero no hay que repetirlo, con los colores de aviso) y `error`.
- Patrón de los contextos: `xContext.ts` (el contexto y su hook) + `XProvider.tsx` (el componente), como pide `react/only-export-components`.

## Carga y peso (UX-06)

- **Archivos aparte**, con `lazyComponent` (`src/ui/lazyComponent.tsx`):
  - AdminApp (las cuentas y App): el invitado no descarga las finanzas;
  - los diálogos de tickets: `src/features/tickets/index.ts` los exporta ya así, y la Despensa sigue entrando por el `index.ts`;
  - el formulario de un recurrente, las copias de seguridad y el editor de categorías, dentro de la propia feature finance.

  `lazyComponent` hace lo mismo que React.lazy: un `import()` dinámico, y Vite saca un archivo aparte. La diferencia es que no usa `<Suspense>`, porque React retrasa unos 300 ms (FALLBACK_THROTTLE_MS) lo que llega después del «fallback»: con React.lazy, abrir las cuentas pasaba de unos 90 ms a unos 860 ms. Las páginas no se cargan así, porque al cambiar de sección el foco va a su título.
- **Mientras carga**: `src/ui/Loading.tsx` tiene los esqueletos, con el texto de carga de siempre visible y con `role="status"` («Abriendo Cuentas claras…», «Abriendo tus cuentas…», «Cargando la despensa…», «Cargando las copias de seguridad…», «Cargando las categorías…»), y LoadBoundary, para cuando un archivo no llega.
- **La fuente**: solo el subconjunto latino de Atkinson Hyperlegible Next, declarado en `src/styles.css` (sección 1) y con `preload` en `index.html`. Los dos apuntan al mismo archivo del paquete, y Vite les da el mismo nombre con su huella.
- **`index.html`**:
  - la descripción, `theme-color` en claro y oscuro;
  - el manifest (`public/manifest.webmanifest`), con el icono SVG, los PNG de 192 y 512 px, uno «maskable» y el `apple-touch-icon`.

  Sin service worker: la app va por HTTP en casa (`docs/decisiones.md`).
- **Listas**:
  - Movimientos filtra con `useDeferredValue`: lo escrito en la búsqueda se ve al momento y la lista llega después;
  - en la Despensa, cada cálculo depende solo de lo que usa, no de todo el estado.

## Cliente de la API

`src/api/client.ts`: `apiRequest(método, ruta, cuerpo)` desempaqueta el sobre `{ ok, data }` (`docs/api.md`) y lanza `ApiError` (con el mensaje del servidor, en español), o `ServerUnavailableError` si no hay servidor. `onUnauthorized` avisa de los 401 que no son de `/auth`. `describeStorageError` (`src/api/storageErrors.ts`) convierte cualquier error en un mensaje para la persona. La cookie de sesión es HttpOnly: la página no la ve.

## Navegación

Con el `#` de la URL (`src/ui/useHashRoute.ts`): `#resumen`, `#anual`, `#movimientos`, `#recurrentes`, `#presupuestos`, `#compras`, `#productos`, `#despensa` y `#ajustes`; cualquier otra lleva al resumen. El invitado siempre acaba en `#despensa`. Al cambiar de sección se actualiza el título de la pestaña, se sube arriba y el foco va al título de la página.

Al entrar sin ruta o tras el código se recupera Mes o Año. La clave local `cuentas-claras:vista-resumen` solo contiene `resumen` o `anual`. Por defecto se abre Mes. Una ruta explícita tiene prioridad. Al abrir un mes desde el año y volver, el foco regresa a su botón cuando llega la serie, salvo que ya se haya movido. El mes de origen solo vive en memoria.

El menú (`src/App.tsx`) tiene seis secciones en el lateral del escritorio. En la barra inferior del móvil hay cinco (Resumen, Movimientos, Recurrentes, Compras y Ajustes), con letra de 12 px y sin partir palabras. «Despensa compartida» abre `#despensa` desde el historial y mantiene resaltada Compras. Productos (`#productos`) se abre con «Compras | Productos», no tiene pestaña propia y también resalta Compras. Presupuestos se abre desde su bloque del Resumen, y mientras está abierta se resalta «Resumen» (`nav__link--within`), como en `#anual` (UX-04).

## Estilos

- Todo está en `src/styles.css`, en secciones numeradas: tokens, base, estructura, componentes, páginas, código de acceso y despensa, tickets y ritmo de compra, repaso de la semana, revisión de un ticket, pantallas táctiles, utilidades y respuesta al pulsar. El orden importa por la cascada: las tres últimas van al final para que prevalezcan (lo pulsado manda sobre el reposo, el hover y lo elegido).
- Con el dedo (`@media (pointer: coarse)`, la sección «Pantallas táctiles»), lo que se toca a menudo mide al menos 44 px: botones pequeños, enlaces con aspecto de botón, «Mes | Año», el nombre de un producto y lo que se pliega. Quedan fuera las 12 columnas del gráfico del año.
- Los avisos breves salen abajo en el móvil, encima del botón «Añadir» y de la barra; en el escritorio, abajo a la derecha.
- **Etiqueta colgante**. La clase `.label` dibuja el chaflán detrás de la fila. La cabeza `.label__head` lleva un ojal lleno para lo confirmado, hueco con rayado y corte discontinuo para lo pendiente, rojo si venció y medio lleno si conviven hechos y previsiones. Se acompaña siempre de texto. Las reglas y los nombres llevan chaflán sin ojal. Se mantienen separados los botones de editar y confirmar.
- **Dónde va la etiqueta (UX-08)**:
  - el ojal, en las filas con un estado que dice su texto: vencimientos, movimientos, meses del año, productos, tickets guardados, el pago que se confirma (siempre pendiente: su texto no dice «vencido») y las líneas y los ajustes de un ticket, al revisarlo y ya guardado;
  - un aviso que lleva a un estado usa la etiqueta de lo que señala: «N vencidos», vencida;
  - el chaflán sin ojal, en nombres y reglas: recurrentes, categorías, presupuestos (su página y los bloques del Resumen y del Año), personas, «Más usadas» y el número de cada captura de un ticket;
  - sin etiqueta: gráficos y tablas (lo pendiente va con el rayado del ojal en barras y medidores y, en las celdas del año, gris con subrayado discontinuo), formularios y el acceso (la identidad la pone la acción principal) y los totales de una página, que siguen en hoja para no parecer una fila más.
- **Color «Ticket»**: lo impreso en negro sobre blanco y lo que haces tú en azul de bolígrafo. Papel neutro, hojas planas y blancas, tinta negra y azul para acciones y enlaces. Amarillo subrayador solo para Hoy, rojo para vencimientos atrasados, negativos y errores. La acción no pinta datos: lo pagado y los gastos van en tinta, los ingresos en verde con contorno y lo pendiente en un tono más claro con su rayado. `tests/contraste.test.ts` vigila el contraste de los tokens en claro y en oscuro. La acción principal lleva el corte y un punto claro. Solo flotan acciones móviles, diálogos y avisos. El foco azul queda fuera del recorte.
- **Respuesta al pulsar «Tinta»**: al pulsar, el fondo de los botones, de la barra y de las etiquetas pulsables se tiñe al instante hacia el color de su texto y el botón se hunde un poco (más en los pequeños y en las pestañas, menos en las filas); al soltar vuelve en 160 ms. Con el ratón, salir del botón sin soltar lo devuelve a reposo. El resto de lo pulsable se oscurece un poco al pulsar. Pasar por encima solo cambia algo con ratón: en el móvil, tras tocar, nada se queda resaltado (todo `:hover` va en `@media (hover: hover) and (pointer: fine)`, lo vigila `tests/hover.test.ts`). Una etiqueta ya elegida (un chip de «Más usadas») se tiñe hacia su propio texto. Mientras guarda, el ojal de la acción principal gira y el botón no cambia de ancho; en los demás, el círculo aparece a los 150 ms. Los diálogos sin foco visible se asientan en 200 ms. Escape, cerrar y cancelar devuelven el control sin temporizadores. Con movimiento reducido solo cambia el estado.
- Colores, tipografía (Atkinson Hyperlegible, escala ×1,25) y radios son variables de `:root`; los componentes nunca usan un color suelto. El modo oscuro redefine las variables en `@media (prefers-color-scheme: dark)`.
- Clases `bloque__elemento--modificador` (`pantry-item__name`, `btn--primary`).

## Accesibilidad

- Cada campo tiene su etiqueta, y su error asociado (`aria-describedby`). Al enviar con errores, el foco va al primer campo con error (`focusFirstError` en `src/ui/helpers.ts`).
- Ventanas modales nativas (`<dialog>`, en `src/ui/Dialog.tsx`), con el foco dentro y Escape para cerrar. Si algo falla al pintar su contenido, la ventana se queda con el aviso «Algo ha fallado al mostrar esta ventana…» (`role="alert"`) y el botón «Cerrar esta ventana» (DialogBoundary), y el resto de la app sigue como estaba.
- Navegable con teclado, con «Saltar al contenido», y avisos con `role="status"` o `role="alert"`.
- Objetivo de contraste en claro y oscuro de 4,5:1 para texto y 3:1 para contornos de controles.
- Con el teclado: «Saltar al contenido» es la primera parada, cada parada del tabulador tiene contorno (`:focus-visible`) y al cerrar una ventana el foco vuelve a lo que la abrió (lo prueba `e2e/app.spec.ts`).
- Los e2e buscan por rol, nombre y etiqueta: un texto de la interfaz es parte del contrato con los tests (cada feature lista los suyos en su AGENTS.md).
