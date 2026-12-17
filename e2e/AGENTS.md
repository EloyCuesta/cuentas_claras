# e2e/ — Pruebas en el navegador

> Lee antes: /AGENTS.md, `docs/pruebas.md` y el AGENTS.md de la feature que pruebas (sus textos y `data-testid`).

Pruebas de extremo a extremo con Playwright, en Chromium, en escritorio y en móvil (Pixel 7), con la app real: el host .NET, una base MySQL de ensayo y la web construida. Desde RET-02 solo van contra .NET; Express ya no tiene e2e.

## Qué hay

| Archivo | Qué prueba |
| --- | --- |
| `e2e/app.spec.ts` | Las finanzas, con sesión: primer gasto, un gasto en tres toques (la tecla «n», el tipo sin perder el foco, Intro, «Más usadas», «Hoy» y «Ayer», la fecha futura y «Guardar y añadir otro»), el móvil (cinco pestañas enteras también en 360 px, «N vencidos» lleva a lo pendiente, los avisos abajo encima de «Añadir» y Presupuestos desde el Resumen), «Deshacer» tras marcar un pago, el teclado («Saltar al contenido», la tecla «n», Escape devuelve el foco y cada parada del tabulador se ve), validación, una fecha prevista a medio escribir, guardado con la relectura fallida y reintento tras perder la respuesta (sin duplicar), la respuesta al pulsar (la acción principal se tiñe, no cambia de ancho mientras guarda y no pinta fondo fuera de su silueta al pasar el ratón; un chip de «Más usadas» elegido conserva el contraste al pulsarlo; con «movimiento reducido», solo el tinte), categorías (crear, renombrar, borrar y pasar sus movimientos a otra), editar y borrar, pagar sin duplicar, vencimientos sin duplicar, copias, CSV, plantilla anual y migración del navegador |
| `e2e/compras.spec.ts` | En escritorio y móvil. OCR real y presupuesto conjunto, vinculación desde un gasto nuevo, compras iguales, importe ausente o dudoso, categoría ausente, mes anterior, reintento, cancelación, acceso sin sesión y caducidad. Editar y borrar gastos con ticket y restaurar copias con y sin vínculo. Guardar los artículos con la compra o solo la cabecera, y revisarlos en «Detalle de la compra» tras un cambio desde otro dispositivo (409). Productos (PRO-04): los artículos del OCR real con «n artículos», una línea corregida en «Detalle de la compra», un segundo ticket de ensayo por PUT /api/data, los filtros por tienda y mes con su subtotal, «Comparar precios», la «Cesta fija», agrupar y separar; 401 sin sesión en PUT /api/compras/:id y POST /api/compras/alias, y una copia de antes de los artículos, que avisa antes de sustituir y deja Productos vacío. Del ticket a Productos (Fase 3, con el OCR real y una segunda foto del mismo ticket recodificada en JPEG en el navegador): el aviso distingue «Gasto guardado» de los productos, guardar solo el total y añadir los productos después (por «Añadir productos», volviendo a escanear el mismo ticket o con otra foto) con PUT /api/compras/:id sin otro gasto ni otro presupuesto, una compra antigua dice «Sin productos guardados», tras recargar los artículos siguen en la compra y en Productos, el mismo ticket dos veces no crea otro gasto, dos pestañas (en «Detalle de la compra», en «Añadir productos» y volviendo a escanear el mismo ticket: la segunda recibe el 409, no pisa y conserva lo escrito), con «Añadir los productos a …» los campos del gasto desactivados y otro hogar, creado por invitación, no ve esos artículos. |
| `e2e/acceso.spec.ts` | La pantalla de entrada (la landing) y la cuenta: sin sesión solo se ven «Cuentas claras», su frase, «Iniciar sesión» y «Tengo una invitación» (también en `#resumen`, `#ajustes` o `#despensa`), sin peticiones financieras ni migración del navegador; el ticket de ejemplo sin nada pulsable, el teclado (Tab, Intro, Escape devuelve el foco) y sin desplazamiento lateral en escritorio y móvil; entrar con correo y contraseña, una contraseña mal, la recarga, `#despensa` con sesión lleva al Resumen, Compras sin enlace a la Despensa, cerrar sesión y la sesión caducada; crear la cuenta con la invitación del buzón, una invitación usada o caducada, y recuperar la contraseña con el enlace del buzón |
| `e2e/hogares.spec.ts` | Hogares en dos navegadores, en escritorio y móvil: dos hogares no ven lo del otro (Movimientos, Compras, Productos y la copia), el titular invita desde *Ajustes › Hogar* (y anula una invitación) y la persona invitada ve los mismos datos, al quitar a un miembro su pestaña abierta vuelve a la entrada con el aviso en la siguiente acción, y un miembro sale del hogar y ya no entra |
| `e2e/espacios.spec.ts` | Personal y Hogar, en escritorio y móvil: lo apuntado en Personal no aparece en el Hogar ni para otra persona del hogar (en sus dos espacios ni por la API), el selector se recuerda al recargar (con la línea de Ajustes), un alta desde el Hogar con «Espacio» en Personal se guarda allí («Guardado en Personal.»), pasar un gasto con ticket del Hogar a Personal (con sus artículos), cambiar el importe y el espacio a la vez (los dos cambios, sin nada a medias; cambiar el tipo quita «Espacio») y los avisos de quitar y salir del hogar |
| `e2e/tickets.spec.ts` | El escáner, desde Compras y con el OCR real: la imagen completa de Lidl Plus (en el móvil, «Confirmar compra» a la vista), varias capturas unidas sin repetir líneas ni texto de la app, el aviso antes de leer de las capturas que no se pueden unir y una foto de 24 MP girada con el límite de lienzo de Safari emulado |
| `e2e/capturas-tickets.spec.ts` | No es una prueba: capturas de la lectura de un ticket desde Compras (elegir, leyendo y «Confirmar compra» pantalla a pantalla, con el detalle abierto), en claro y oscuro, para comparar antes y después. Se salta (2 por proyecto) sin CUENTAS_CAPTURAS_DIR, la carpeta fuera de git donde se guardan |
| `e2e/medidas-interfaz.spec.ts` | No es una prueba: las medidas de la interfaz (capturas de cada pantalla y diálogo en claro y oscuro, toques de cada tarea, peticiones y tiempos, JS y CSS al abrir, objetivos de menos de 44 px y, en el móvil, la barra inferior), para la línea base y el cierre de [terminar-el-proyecto.md](../docs/terminar-el-proyecto.md). Se salta (1 por proyecto) sin CUENTAS_MEDIDAS_DIR (por ejemplo, .medidas-interfaz, fuera de git) |
| `e2e/auth.ts` | `signIn` (con la cuenta de ensayo de `fixtures/e2e-cuenta.json`), `resetDatabase` (con SQL directo, `e2e/dotnet/database.ts`: deja el hogar inicial con sus categorías y esa cuenta, y borra lo demás), `invite` (la orden `invitar` del host compilado contra la base de ensayo, nunca contra `cuentas_claras`) y `lastMailLink` (el último enlace del buzón de ensayo para un correo) |
| `e2e/test.ts` | El `test` de las pruebas de la app y `newPhone(browser)`, que abre otro móvil (otro contexto) en español y con la hora de Madrid |
| `e2e/dotnet/auth.spec.ts` | Acceso React real contra .NET: contraseña equivocada, entrar con la cuenta de ensayo, cookie, recarga y cierre, en claro y oscuro |
| `e2e/dotnet/database.ts` | La base de la app (`cuentas_test_e2e_dotnet`): crearla, vaciarla como hacía el reinicio de Express y borrarla, con las `CUENTAS_DB_*` leídas aquí (sin nada de `server/`) |
| `e2e/dotnet/prepareDatabase.ts` y `e2e/dotnet/teardown.ts` | Crean la base antes de arrancar el host y la borran al terminar |

La configuración está en `playwright.dotnet.config.ts`, en la raíz, en dos partes. Los proyectos acceso-* usan la página aislada de `e2e/dotnet/` (AuthProvider, LoginDialog y SessionPanel sin FinanceProvider) contra el host de la app, con su base de ensayo. Los proyectos app-* ejecutan todos los `e2e/*.spec.ts` (sin filtro ni respuestas simuladas) contra la app real compilada con CUENTAS_BACKEND=dotnet y el host .NET con MySQL y el OCR real, más las pruebas de `e2e/dotnet/app/`.

## Reglas que no se rompen

- Hosts y webs propios: nunca se reutiliza un servidor abierto, así que no tocan tus datos (la base `cuentas_claras`) ni tu `npm run dev`.
- Cada prueba de la app empieza con `resetDatabase`. Las pruebas van de una en una porque comparten la base de datos.
- El acceso contra .NET usa el puerto 4175 (con el host 3203 de la app), la cuenta de ensayo, navegador nuevo por prueba y ningún almacenamiento. Los correos de ensayo van a test-results/buzon-e2e.
- La app contra .NET usa los puertos 3203 y 4176, la cuenta de ensayo y la base `cuentas_test_e2e_dotnet`, que se crea al arrancar y se borra al terminar. Su host no expone reset ni otros atajos: `resetDatabase` vacía esa base con SQL directo (comprueba antes `SELECT DATABASE()`), nunca por la API. La web se construye en la carpeta dist-dotnet, aparte de `dist/`.
- Se busca por rol, nombre y etiqueta (`getByRole`, `getByLabel`), y solo en dos casos por `data-testid`: `restore-input` y `ticket-input`.
- Sin atajos de autenticación: se inicia sesión como el formulario.
- Los tickets de prueba están en `fixtures/tickets/`; nunca se usan datos reales.

## Cómo ejecutar

- `npm run test:e2e`: todas. Compila la solución .NET y ejecuta `npm run test:e2e:dotnet` (este, solo, si ya está compilada con `npm run build:dotnet`). Necesita MySQL en marcha y las `CUENTAS_DB_*` de un usuario con permisos sobre `cuentas\_test\_%`, del entorno o de .env (README, «Pruebas»). Construye la web; tarda unos minutos.
- `npx playwright test --config playwright.dotnet.config.ts e2e/tickets.spec.ts --project=app-escritorio`: un archivo y un proyecto. Sin `--project`, también el acceso y el móvil.
- `CUENTAS_E2E_CHANNEL=chrome npm run test:e2e`: con el Chrome instalado, si no se puede descargar Chromium (`npx playwright install chromium`).
- Los comandos de compilación están en [pruebas](../docs/pruebas.md).

Las trazas de los fallos quedan en la carpeta test-results, fuera de git.

## Trampas

- Tienen que estar libres 3203, 4175 y 4176.
- Si el host no arranca (MySQL apagado, usuario o contraseña mal), Playwright enseña su mensaje, el mismo que daría `npm run server`.
- Las pruebas de la app importan `test` y `expect` de `e2e/test.ts`, no de @playwright/test. Un segundo contexto del navegador se abre con `newPhone(browser)`, con el idioma y la zona horaria de las demás pruebas.
- `e2e/tickets.spec.ts` usa Tesseract de verdad: una lectura tarda unos segundos.
- La zona horaria es Europe/Madrid y el idioma es-ES (`playwright.dotnet.config.ts`).
- En Chromium, una captura entera (`fullPage`) de una página larga deja de emular el dedo en el móvil: `(pointer: coarse)` pasa a fino y los objetivos vuelven a sus tamaños de escritorio. `e2e/medidas-interfaz.spec.ts` lo vuelve a activar tras cada captura con `Emulation.setTouchEmulationEnabled`.
- Playwright transforma estos archivos al ejecutarlos; los tipos los comprueba `npm run typecheck` con `tsconfig.e2e.json`, que incluye la librería DOM porque el código de `page.evaluate` se ejecuta en el navegador.

## Si cambias algo aquí

Si una prueba busca un texto nuevo, añádelo a la sección «Textos y accesibilidad» del AGENTS.md de su feature. Si cambian los puertos o el arranque, `playwright.dotnet.config.ts` y `docs/pruebas.md`.
