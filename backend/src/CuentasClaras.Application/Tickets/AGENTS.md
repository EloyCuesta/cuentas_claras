# Módulo Tickets (.NET) — Leer un ticket para Compras

> Lee antes: /AGENTS.md, `backend/AGENTS.md`, `ocr/AGENTS.md` (el lector) y `shared/AGENTS.md` (la lectura de las líneas, también en TypeScript). No depende de ningún otro módulo. Lo usa: solo la composición; la web de Compras llama a su ruta (`src/features/finance/api.ts`).

## Qué hace
Lee un ticket (captura, foto o texto pegado) con OCR en este equipo y devuelve lo leído, la huella de su origen y un id de lectura, sin guardar nada. Lo que se guarda lo decide después Compras (`backend/src/CuentasClaras.Application/Finance/AGENTS.md`), con esa huella para no registrar dos veces la misma compra.

## Acceso
Su única ruta exige `RouteAccess.Session`, como lo financiero. Sin sesión, 401 antes de leer nada. No guarda imágenes ni escribe en la base.

## API pública
| Capa | Carpeta | Qué hay |
| --- | --- | --- |
| Domain | `backend/src/CuentasClaras.Domain/Tickets/` | Las reglas puras: lectura del OCR (TicketParser), evidencia, el redondeo (TicketArithmetic), la clave y el parecido de los nombres (TicketText) y la huella del origen (TicketIdentity) |
| Application | esta carpeta | ReadTicket, la petición de lectura (TicketReadRequest), las vistas de lo leído (TicketViews) y los puertos (`TicketPorts.cs`) |
| Infrastructure | `backend/src/CuentasClaras.Infrastructure/Tickets/` | Sha256Hasher y NodeTicketReader (el OCR) |
| Api | `backend/src/CuentasClaras.Api/Tickets/` | TicketRoutes |

## Casos de uso y rutas
| Ruta | Caso de uso | Cuerpo → respuesta | Errores |
| --- | --- | --- | --- |
| POST /api/compras/leer | ReadTicket.Preview; la petición la valida TicketReadRequest | `{ imagenes }`, `{ franjas }` o `{ texto }`, y `{ hoy }` → `{ ticket, suggestions: {}, duplicate: null, possibleDuplicate: null, sourceFingerprint, importId }`. Acepta una cabecera sin productos. No guarda nada | 401 sin sesión · 400 sin imágenes, demasiadas, no PNG/JPEG, demasiado grandes, franjas desordenadas, texto vacío o fallo del OCR |

`suggestions`, `duplicate` y `possibleDuplicate` siguen en la respuesta, siempre vacíos, para que no cambie su forma: eran de la Despensa.

## Puertos
| Puerto (`TicketPorts.cs`) | Para qué | Adaptador real | En las pruebas |
| --- | --- | --- | --- |
| ITicketReader | OCR de las imágenes | NodeTicketReader: el worker de `ocr/ocrWorker.ts` en un proceso Node (`ocr/AGENTS.md`) | un lector falso con el OCR guardado del ticket de ejemplo; OcrWorkerTests lanza el real |
| IHasher | SHA-256 de la huella del origen | Sha256Hasher | el real |
| IIdGenerator (común) | El `importId` de cada lectura | UuidGenerator | ids fijos |

## Reglas que no se rompen
- Leer no guarda nada ni toma bloqueos: el OCR tarda segundos y va fuera de cualquier transacción.
- La huella del origen (`sourceFingerprint`: la del texto pegado o la de los bytes de las imágenes, TicketIdentity) no puede cambiar: Compras la guarda en `purchases.source_fingerprint`, única, y con ella reconoce una compra repetida. Leer dos veces lo mismo da la misma huella y otro `importId`. Hay dos golden en el corpus (la del texto pegado y la de una imagen).
- El total del ticket nunca decide un importe.
- El OCR es local y nada sale a Internet. Las imágenes no se guardan.
- Límites: el cuerpo hasta 30 MiB (descomprimido); cada imagen hasta 8 MB, 20 MB en total, 6 imágenes o 24 franjas, y el texto hasta 20 000 caracteres. Cada imagen, hasta 8000 px de ancho, 40 000 de alto y 40 millones de píxeles, y 4096 de alto por franja (TicketReadRequest); el decodificador PNG del worker los vuelve a aplicar.
- Domain.Tickets y Application.Tickets no usan ningún otro módulo, y sus reglas no leen el reloj ni el azar (ArchitectureTests).

## Datos
No tiene tablas. Las de la Despensa retirada (`pantry_tickets`, `pantry_ticket_lines` y `pantry_aliases`) siguen en el esquema con sus datos y sin uso: ver `docs/base-de-datos.md`.

## Pruebas
- `backend/tests/CuentasClaras.Tests/TicketReadHttpTests.cs` (MySql): la lectura con sesión y un lector falso sin guardar nada, la foto sin productos, la misma huella al leer dos veces el mismo texto, y los límites de imágenes y franjas. En el mismo archivo, OcrWorkerTests (categoría Ocr): el worker real con las dos imágenes de `fixtures/tickets/`; necesita Node y node_modules.
- `backend/tests/CuentasClaras.Tests/HttpTests.cs`: las rutas de la Despensa ya no existen (401 sin sesión, 404 con ella).
- `backend/tests/CuentasClaras.Tests/TicketRulesCorpusTests.cs`: las reglas de Domain dan exactamente `fixtures/migration/rules-tickets.json`, con las huellas golden. `backend/tests/CuentasClaras.Tests/TicketReadCorpusTests.cs`: `fixtures/migration/rules-ticket-read.json`.
- En el navegador, `e2e/tickets.spec.ts` y `e2e/compras.spec.ts`, con el OCR real.

## Trampas y decisiones
- El cuerpo se pasa a TicketReadRequest como JsonElement (sin cuerpo = Undefined). JsonInput lee los sustitutos sueltos que GetString rechaza.
- El Hasher pasa los textos a UTF-8 con U+FFFD en los sustitutos sueltos, como Node: Encoding.UTF8, no un codificador que lance.
- El worker se busca desde la raíz del repositorio (`CUENTAS_OCR_WORKER` cambia la ruta) y se arranca la primera vez que hace falta; si muere, se reinicia. Cambiar el lector cambia lo que lee la app: se mide con el banco (`tools/banco-tickets/AGENTS.md`).
- Desde RET-02 los casos de la huella del origen, que venían del dominio de Express, quedan fijos en el corpus: el cambio se hace en C# y, a mano, en el corpus (`docs/pruebas.md`). Las reglas de la Despensa (emparejar con productos, validar el guardado, la huella del ticket guardado) se retiraron con ella.
- Por qué el OCR es local y por qué se retiró la Despensa: ver `docs/decisiones.md`.

## Si cambias este módulo
- La ruta o sus mensajes: `docs/api.md`, el lector de Compras (`src/features/finance/api.ts`), `e2e/tickets.spec.ts` y `e2e/compras.spec.ts`.
- La huella: no la cambies; si no queda más remedio, hace falta una migración que recalcule las guardadas en `purchases`.
- Una regla de lectura que también está en `shared/tickets/`: las dos a la vez, con el corpus (`shared/AGENTS.md`).
