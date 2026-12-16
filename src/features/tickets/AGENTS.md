# Feature tickets — Escanear un ticket

> Lee antes la guía raíz y `src/AGENTS.md`. Usa `src/api/`, `src/ui/` y `shared/tickets/`. La usa la feature finance: «Escanear ticket» en Compras, con la [lectura privada](../../../backend/src/CuentasClaras.Application/Tickets/AGENTS.md#casos-de-uso-y-rutas).

## Qué ve la persona
«Escanear ticket», en Compras o al crear un gasto, abre «Escanear un ticket», pensado primero para el móvil.

Elegir:
- un consejo (mejor la imagen completa que da Lidl Plus; si no, capturas que se solapen un poco);
- las imágenes en fila, con su número, «Girar» y «Quitar» (girada, cada miniatura gira dentro de su marco);
- con dos o más, antes de leer, si las capturas se solapan («se unirán en una sola imagen») o no («Las capturas 2 y 3 no se solapan…»), si no se pueden unir (distinto tamaño, claras y oscuras, bordes distintos) o si una ya está dentro de otra; mientras se calcula, «Comprobando si las capturas se solapan…»;
- «Leer» en el pie, o se pega el texto.

Leyendo: el paso y los segundos («Uniendo 3 capturas», «Leyendo el ticket… 12 s»).

Leído, el escáner pasa el borrador a «Confirmar compra», que es de la feature finance (`src/features/finance/AGENTS.md`). Nada se guarda al leer.

## Componentes
| Componente | Archivo | Qué hace | Pruebas |
| --- | --- | --- | --- |
| TicketScanDialog | `TicketScanDialog.tsx` | Los pasos elegir (miniaturas, aviso de solape y «Leer» en el pie, o el texto pegado) → leyendo (paso y segundos) → `renderPurchase` con el borrador | `e2e/tickets.spec.ts` y `e2e/compras.spec.ts` |
| TicketReader | `ticketReader.ts` | Lo único que necesita el escáner: `readTicket`, que lee sin guardar nada | — |
| ticketImages | `ticketImages.ts` | Preparar las imágenes en el navegador (`prepareTicketImages`): girar, unir las capturas que se solapan, recortar al papel, escalar por la altura de las letras, franjas, invertir y contraste; `analyzeTicketImages` avisa antes de leer; `createTicketImageCache`, lo ya calculado para no repetirlo | `ticketImages.test.ts` |
| ticketPlan | `ticketPlan.ts` y `ticketPlan.worker.ts` | Qué imágenes se envían a leer (`planCaptures`, una función pura): unir las capturas que se solapan sin perder filas, tratar como repetida la que cabe en otra y avisar de lo que no se puede unir. El Web Worker la calcula fuera del hilo principal | `ticketPlan.test.ts` |
| ticketImageAnalysis | `ticketImageAnalysis.ts` | El cálculo, en funciones puras sobre píxeles en gris: tono y recorte del papel, altura de las letras, pantalla o foto, bandas fijas, solape (de grueso a fino) y orden de las capturas | `ticketImageAnalysis.test.ts` |

## Estado y datos
- El escáner no hace peticiones propias: recibe un `TicketReader`. Finance le da `purchaseReader` (`src/features/finance/api.ts`, POST /api/compras/leer, con sesión) y `renderPurchase`, que recibe el borrador, las imágenes elegidas (si se leyó de ellas) y una función para volver a «elegir». La dependencia va de Finance hacia Tickets.
- `index.ts` exporta TicketScanDialog con `lazyComponent` (UX-06): se descarga al abrirlo por primera vez, con la preparación y el análisis de las imágenes.

## Textos y accesibilidad
Los e2e usan estos nombres y atributos; no los cambies sin cambiar el test:
- botones: «Escanear ticket», «Leer» (en el pie), «O pega el texto del ticket», «Leer el texto», «Cancelar», y los de las imágenes, «Girar imagen N» y «Quitar imagen N»;
- el diálogo «Escanear un ticket», las imágenes elegidas «Imagen N» en la lista «Imágenes elegidas» y el campo «Texto del ticket»;
- textos: «Las 4 capturas se solapan: se unirán en una sola imagen.», «Las capturas 1 y 2 no se solapan: puede faltar una parte del ticket.» y «Las imágenes no tienen el mismo tamaño y no se pueden unir: …»;
- `data-testid="ticket-input"` (el selector de imágenes).

## Pruebas
- `ticketImages.test.ts`, `ticketPlan.test.ts` y `ticketImageAnalysis.test.ts` (Vitest).
- La preparación de verdad, en Chrome y con el OCR real: el banco de medida (`tools/banco-tickets/`, `npm run medir:tickets`).
- La lectura del texto, en `shared/tickets/`.
- En el navegador, `e2e/tickets.spec.ts` (desde Compras, con el OCR real del servidor de pruebas): `npx playwright test --config playwright.dotnet.config.ts e2e/tickets.spec.ts --project=app-escritorio`. En el móvil, con la imagen completa del ticket sintético «mediano», «Confirmar compra» queda a la vista.
- Capturas de la interfaz para comparar antes y después: `e2e/capturas-tickets.spec.ts` (solo con CUENTAS_CAPTURAS_DIR).

## Trampas
- Al servidor va una copia preparada, en franjas de como mucho 4096 px de alto; la imagen original no se toca y es la que recibe «Confirmar compra». Las capturas que se solapan se unen en una: el `imageIndex` de una franja es el de la imagen unida, no el de la captura elegida.
- La escala sale de la altura de las mayúsculas medida en la imagen (`TARGET_TEXT_HEIGHT`, elegida con el banco de `tools/banco-tickets/`): con letras más grandes Tesseract pierde la columna de importes. Cambiar la preparación puede cambiar la huella de origen calculada con los bytes de las franjas, que detecta las compras repetidas: revisa el [contrato privado de Compras](../../../backend/src/CuentasClaras.Application/Finance/AGENTS.md#reglas-que-no-se-rompen).
- El recorte a mano en porcentajes ya no se ofrece: lo sustituye el recorte automático al papel. La opción `crop` de TicketImageOptions sigue existiendo (y validándose) para quien la use.
- Las franjas pueden ser PNG (pantalla) o JPEG (fotos). Las URL locales de las imágenes elegidas se liberan al quitar una imagen y al cerrar.
- El análisis de solapes (con dos imágenes o más) va en un Web Worker (`ticketPlan.worker.ts`, que Vite empaqueta como módulo: `worker.format` en `vite.config.ts`). Si el navegador no puede crearlo, el mismo cálculo va en el hilo principal. Lo que calcula queda en la caché de la ventana (createTicketImageCache): «Leer» lo reutiliza y girar una imagen solo vuelve a preparar esa.
- Girar no crea nunca un lienzo del tamaño de la foto: el giro va en la transformación del lienzo al dibujar la copia de análisis y cada franja (`drawRotated`), y cada lienzo se libera en un `finally`. Safari no da contexto a un lienzo de más de unos 16,7 millones de píxeles, y una foto de iPhone tiene 24. El e2e lo emula en Chrome.

## Si cambias esta pantalla
- Textos o `data-testid`: `e2e/tickets.spec.ts` y `e2e/compras.spec.ts`.
- La lectura: `TicketReader`, `purchaseReader` en `src/features/finance/api.ts` y `backend/src/CuentasClaras.Application/Tickets/`.
