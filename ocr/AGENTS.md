# ocr — El OCR de los tickets

> Lee antes: /AGENTS.md, `backend/AGENTS.md` (cómo lanza .NET el worker), `shared/AGENTS.md` (la lectura de las líneas) y `tools/banco-tickets/AGENTS.md` (cómo se mide). Lo usan: .NET (el worker, como proceso), el banco de tickets y, mientras exista, Express (server/modules/tickets/index.ts y la validación de la petición).

## Qué hace
Reconoce el texto de las imágenes de un ticket con Tesseract (tesseract.js), en este mismo equipo, y devuelve sus líneas con palabras, cajas y relecturas de los importes. No interpreta el ticket: eso lo hace `shared/tickets/ticketParse.ts` (y su versión en C#). No abre la base de datos ni la red, y no guarda las imágenes.

Salió del servidor de Express en RET-01 para que el OCR de .NET no dependiera de él.

## API pública (index.ts)
- `createTesseractReader({ idleMs })` → OcrReader (`read(images, segments)` y `close()`). Era el contrato del puerto TicketReader de Express; hoy lo usan el worker y el banco.
- `imageInfo(buffer)` e IMAGE_LIMITS: tipo y tamaño de un PNG o JPEG leyendo solo la cabecera, y lo más grande que se lee.

`ocrWorker.ts` no se importa: es la entrada del proceso que lanza .NET.

## Archivos
| Archivo | Qué es |
| --- | --- |
| `ocr/ocrWorker.ts` | El proceso del OCR para .NET: una petición JSON por línea en stdin y una respuesta por línea en stdout (el protocolo, en su comentario). Lo lanza `backend/src/CuentasClaras.Infrastructure/Tickets/NodeTicketReader.cs` con `node --import tsx` desde la raíz; `CUENTAS_OCR_WORKER` cambia la ruta. |
| `ocr/TesseractTicketReader.ts` | El lector: las dos pasadas, la relectura de la banda de importes y la tercera lectura con franjas PNG. Un solo worker de Tesseract, de una petición en una, que se cierra tras un rato sin uso. |
| `ocr/amountColumn.ts` | `amountBand`: dónde está la banda de importes, calculada con todas las líneas de la imagen. |
| `ocr/pngImage.ts` | Decodificar, reescalar y codificar PNG en gris, sin dependencias, para la tercera lectura. |
| `ocr/imageInfo.ts` | `imageInfo` e IMAGE_LIMITS. |

## Reglas que no se rompen
- **Local**: tesseract.js con el modelo de español de node_modules (@tesseract.js-data/spa). Nada sale a Internet y las imágenes no se guardan.
- **Solo imágenes ya validadas**: PNG o JPEG dentro de IMAGE_LIMITS (8000 px de ancho, 40 000 de alto, 40 millones de píxeles y 4096 de alto por franja). Los comprueba la petición: en .NET, `backend/src/CuentasClaras.Application/Tickets/TicketReadRequest.cs`, con los mismos números y la misma lectura de la cabecera (lo fija `fixtures/migration/rules-ticket-read.json`).
- **El PNG se vuelve a comprobar**: la ruta es pública, así que el decodificador de la tercera lectura (`ocr/pngImage.ts`) vuelve a aplicar los límites con la misma cabecera que validó la petición (el primer bloque, un IHDR de 13 bytes, y uno solo). No descomprime más de lo que dice esa cabecera y da null ante cualquier PNG malformado. El lector usa `decodePngRows`: solo las filas de la banda que relee (más una por arriba y otra por abajo), descomprimidas por partes en el hilo de zlib, así que una franja nunca se guarda entera (hasta 131 MB en color) ni bloquea el proceso.
- **stdout es del protocolo**: en el worker, la consola va a stderr.
- **Dependencias** (`tests/architecture.test.ts`): ocr/ solo importa su carpeta, `shared/` y librerías. Desde fuera se importa solo `ocr/index.ts`, y la web no lo importa.

## Pruebas
- `ocr/amountColumn.test.ts`: la banda de importes (empieza tras las 20 columnas del nombre, sale aunque falten importes en muchas líneas y no cuenta los precios por kilo).
- `ocr/pngImage.test.ts`: el PNG en gris (leer, reescalar y codificar); que un PNG malformado (IHDR corto o repetido, bloques que se salen, filtros que no existen), fuera de los límites o una «bomba» de compresión da null sin lanzar; y que `decodePngRows` solo da las filas pedidas (iguales que las de la imagen entera) y se para en cuanto las tiene.
- `ocr/ocrWorker.test.ts`: el worker responde por stdin/stdout lo mismo que el lector, explica los errores y termina al cerrar stdin.
- Las de .NET de la categoría Ocr (`backend/tests/CuentasClaras.Tests/TicketReadHttpTests.cs`) lanzan este worker de verdad.
- `ocr/realTickets.test.ts`: el OCR real (Tesseract) con las imágenes de `fixtures/tickets/`, interpretado con parseTicket: los importes del ticket o marcados (vino de las pruebas de Express en RET-04; unos segundos cada una).
- El efecto en tickets enteros se mide con el banco (`tools/banco-tickets/`).

Solo estas: `npx vitest run ocr`.

## Trampas y decisiones
- **Lo que lee lo ven todos**: cambiar el lector cambia lo que lee .NET y lo que mide el banco.
- **La banda de importes** se calcula con todas las líneas de la imagen (`ocr/amountColumn.ts`), no con las palabras de cada una: Tesseract a veces no devuelve la columna de importes de un trozo del ticket, y así la relectura no la pierde ni lee el nombre. Sin columna clara (otro formato de tienda), relee como antes el final numérico. Con franjas PNG hay además una tercera lectura de la banda, a 1,5 veces su tamaño y de una vez (`rereads` de cada línea): para votar el importe.
- **El margen de la relectura importa**: sin banda de importes, si la relectura del final no trae ningún importe, se repite una vez con uno más ajustado (TAIL_RETRY_PAD, con la medición en el comentario).
- **Cómo se mide un cambio**: con OCR real en todas las imágenes de `fixtures/tickets/`, también reducidas y preparadas como en el navegador, y con el banco. Ninguna cifra puede quedar mal sin marcar y las limpias del banco no pueden bajar. Una línea de las imágenes de prueba puede pasar de bien a marcada solo si el banco no empeora, y se anota en su test: así quedó la 1.ª «INSTANT NOODLES» de la captura con cupones (decidido en FIX-02). La captura real de Lidl Plus no está en el repositorio; de ella solo queda lo que leyó el lector (`fixtures/tickets/ocr-real/lidl-plus-captura-422px.json`).
- **tsx en ejecución**: el worker se lanza con `node --import tsx`, así que tsx es una dependencia de ejecución (`docs/decisiones.md`).
- Por qué el OCR es local y en un proceso Node aparte: `docs/decisiones.md`.

## Si cambias esta carpeta
- El lector: mide con el banco (`npm run generar:tickets` y `npm run medir:tickets -- --solo-sinteticos`) y pasa `npm run test:dotnet`.
- El protocolo del worker: a la vez que NodeTicketReader y sus pruebas en .NET.
- IMAGE_LIMITS o `imageInfo`: a la vez que TicketReadRequest.cs, y regenera el corpus con `tests/generateTicketReadRules.ts`.
- Un archivo nuevo o que cambia de nombre: este AGENTS.md y las reglas de `tests/architecture.test.ts`.
