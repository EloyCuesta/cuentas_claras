# Módulo Tickets (.NET) — Tickets de la compra

> Lee antes: /AGENTS.md, `backend/AGENTS.md`, el AGENTS.md del módulo Pantry (`backend/src/CuentasClaras.Application/Pantry/AGENTS.md`), del que depende, `ocr/AGENTS.md` (el lector) y `shared/AGENTS.md` (la lectura de las líneas, también en TypeScript). Depende de: Pantry, solo a través de sus contratos (IPantryCatalog). Lo usa: solo la composición.

## Qué hace
Lee un ticket (captura, foto o texto pegado) con OCR en este equipo, propone qué producto es cada línea y si ya estaba guardado, y lo guarda una vez revisado. Además aprende lo que es cada nombre en cada tienda y da a la despensa el historial de compras para el ritmo.

## Acceso
Las rutas de Despensa son públicas. La vista previa de Compras exige `RouteAccess.Session`. Ninguna lectura guarda imágenes ni escribe en las cuentas.

## API pública
| Capa | Carpeta | Qué hay |
| --- | --- | --- |
| Domain | `backend/src/CuentasClaras.Domain/Tickets/` | Las reglas puras: lectura del OCR (TicketParser), evidencia, aritmética, emparejamiento, compra (TicketPurchaseRules), identidad y huellas (TicketIdentity) e historial (PurchaseHistory) |
| Application | esta carpeta | ReadTicket, SaveTicket, los de `TicketUseCases.cs` (TicketQueries, SetLineItem, DeleteTicket), la petición de lectura (TicketReadRequest), los duplicados (TicketDuplicates), la validación del cuerpo (TicketRequests), las vistas y los puertos (`TicketPorts.cs`) |
| Infrastructure | `backend/src/CuentasClaras.Infrastructure/Tickets/` | MySqlTicketStore, MySqlTicketPurchaseHistory (el historial que lee la despensa), Sha256Hasher y NodeTicketReader (el OCR) |
| Api | `backend/src/CuentasClaras.Api/Tickets/` | TicketRoutes |

## Casos de uso y rutas
Las rutas que empiezan por /tickets o /actividad llevan el prefijo /api/despensa.

| Ruta | Caso de uso | Cuerpo → respuesta | Errores |
| --- | --- | --- | --- |
| POST /api/compras/leer | ReadTicket.Preview | Misma entrada que la lectura compartida → borrador con `ticket`, `sourceFingerprint`, `importId`, `suggestions` vacío y ambos indicadores de duplicado a null. Acepta una cabecera sin productos y no consulta la Despensa. | 401 sin sesión · 400 entrada inválida o fallo de OCR |
| POST /tickets/leer | ReadTicket; la petición la valida TicketReadRequest y los duplicados los busca TicketDuplicates | `{ imagenes }`, `{ franjas }` o `{ texto }`, y `{ hoy }` → el borrador (no guarda nada) | 400: sin imágenes, demasiadas, no PNG/JPEG, demasiado grandes, franjas desordenadas, texto vacío, OCR fallido o «ningún producto» |
| POST /tickets | SaveTicket | TicketSaveInput → 201 `{ ticket, items }` | 400 (decisiones, productos que no existen) · 409 ya guardado o posible duplicado sin confirmar |
| GET /tickets | TicketQueries (ListTickets) | → los últimos 100 (resumen) | — |
| GET /tickets/:id | TicketQueries | → el ticket con sus líneas | 404 «Ese ticket ya no existe.» |
| PUT /tickets/:id/lineas/:lineId | SetLineItem | `{ itemId }` o `{ itemId: null }` → el ticket; cambia también las líneas iguales y lo aprende | 400 producto que no existe · 404 |
| DELETE /tickets/:id | DeleteTicket | → `null`; quita sus compras de la actividad y deja productos y cantidades | 404 |

La actividad (GET /actividad) es de Pantry: la sirve PantryActivityQueries con las compras que le da MySqlTicketPurchaseHistory.

## Puertos
| Puerto (`TicketPorts.cs`) | Para qué | Adaptador real | En las pruebas |
| --- | --- | --- | --- |
| ITicketStore | Tickets, líneas y lo aprendido | MySqlTicketStore | una base MySQL `cuentas_test_*` |
| ITicketReader | OCR de las imágenes | NodeTicketReader: el worker de `ocr/ocrWorker.ts` en un proceso Node (`ocr/AGENTS.md`) | un lector falso con el OCR guardado del ticket de ejemplo; OcrWorkerTests lanza el real |
| IHasher | SHA-256 de las huellas | Sha256Hasher | el real |
| IPantryCatalog (contrato de Pantry) | Bloquear, leer y crear productos, y aplicar el precio y la cantidad de un ticket | PantryCatalog | el de verdad |
| IClock, IIdGenerator, IUnitOfWork (comunes) | Fechas, ids e `importId`, y transacciones con el bloqueo tickets | SystemClock, UuidGenerator y MySqlUnitOfWork | reloj e ids fijos |

## Reglas que no se rompen
- Guardar es todo o nada, en una transacción con el bloqueo tickets (también cambiar una línea y borrar): dos guardados a la vez van uno detrás de otro. Crea los productos nuevos, lo aprendido y las líneas, y actualiza los productos con IPantryCatalog, en transacciones anidadas.
- Dentro del bloqueo, antes de leer nada, se bloquean los productos que ya existen (en orden de id); después se comprueban el duplicado y el posible duplicado. Así el segundo de dos guardados iguales recibe 409 sin efectos dobles, y un + a la vez sobre un producto del ticket no se pierde. El OCR (ReadTicket) queda fuera del bloqueo y de la transacción.
- Un ticket no se guarda dos veces (409). Lo impiden la misma lectura (`importId`), el mismo origen (huella del texto o de las imágenes), la misma huella de contenido o, en los antiguos, el mismo contenido. Las huellas no pueden cambiar: hay tres golden en el corpus.
- Solo las líneas fiables crean productos, cambian precios y cantidades, enseñan lo aprendido y cuentan para el ritmo. Las dudosas se guardan pendientes, con lo que leyó el OCR.
- Un producto nuevo por nombre y persona, aunque venga en varias líneas.
- El total del ticket nunca decide un importe.
- El OCR es local y nada sale a Internet. Las imágenes no se guardan.
- Límites: el cuerpo de cada ruta de lectura hasta 30 MiB (descomprimido); cada imagen hasta 8 MB, 20 MB en total, 6 imágenes o 24 franjas, y el texto hasta 20 000 caracteres. Cada imagen, hasta 8000 px de ancho, 40 000 de alto y 40 millones de píxeles, y 4096 de alto por franja (TicketReadRequest); el decodificador PNG del worker los vuelve a aplicar.
- Domain.Tickets no usa Domain.Pantry, y sus reglas no leen el reloj ni el azar (ArchitectureTests).

## Datos
- `pantry_tickets`: la huella es única. También guarda `import_id` y `source_fingerprint`, sin imágenes.
- `pantry_ticket_lines`: se borran con su ticket, y quedan sin producto si se borra el producto.
- `pantry_aliases`: lo aprendido, por tienda y nombre normalizado; se borra con su producto.

Son de `database/mysql/migrations/005-esquema-inicial.sql`: ver `docs/base-de-datos.md`. Ajustes, avisos y evidencia van en `MEDIUMTEXT` con el JSON tal cual, y se devuelven tal cual, también los que guardó Express.

## Pruebas
- `backend/tests/CuentasClaras.Tests/TicketReadHttpTests.cs` (MySql): la vista previa privada sin productos, la lectura con un lector falso, el primer paso de `fixtures/migration/http-tickets.json` exacto, los límites de imágenes y franjas, y los duplicados por origen, por contenido y posibles. En el mismo archivo, OcrWorkerTests (categoría Ocr): el worker real con las dos imágenes de `fixtures/tickets/`; necesita Node y node_modules.
- `backend/tests/CuentasClaras.Tests/TicketSaveHttpTests.cs` (MySql): guardar (productos nuevos, lo aprendido, precio y cantidad, decisiones, líneas dudosas, huellas golden), un fallo real de MySQL en la segunda línea que no deja nada, dos guardados iguales a la vez (201 y 409, también sin productos que bloquear), un ticket y un + a la vez, y cambiar una línea y borrar tickets.
- `backend/tests/CuentasClaras.Tests/TicketRulesCorpusTests.cs`: las reglas de Domain dan exactamente `fixtures/migration/rules-tickets.json` (545 casos, con las tres huellas golden). `backend/tests/CuentasClaras.Tests/TicketReadCorpusTests.cs`: `fixtures/migration/rules-ticket-read.json`.
- `fixtures/migration/http-tickets.json`, en HttpContractTests; y en el navegador, `e2e/tickets.spec.ts`, con el OCR real.

## Trampas y decisiones
- El cuerpo se pasa a TicketRequests como JsonElement (sin cuerpo = Undefined). JsonInput lee los sustitutos sueltos que GetString rechaza. Al responder, un objeto de JavaScript (Record) pone primero las claves que son índices enteros.
- El Hasher pasa los textos a UTF-8 con U+FFFD en los sustitutos sueltos, como Node: Encoding.UTF8, no un codificador que lance.
- Qué líneas cuentan para el ritmo (con producto, verificadas y no «para una ocasión») se filtra en el SQL del historial, para no leer todas las líneas; las devoluciones y la agrupación por ticket y producto están en PurchaseHistory.
- Al encontrar un duplicado comparando contenido se devuelve el ticket entero (con líneas); en los demás casos, solo el resumen. Así era antes y la web lo acepta.
- Las consultas de varios tickets llevan un ORDER BY completo (al final, por id).
- El worker se busca desde la raíz del repositorio (`CUENTAS_OCR_WORKER` cambia la ruta) y se arranca la primera vez que hace falta; si muere, se reinicia. Cambiar el lector cambia lo que lee la app: se mide con el banco (`tools/banco-tickets/AGENTS.md`).
- Desde RET-02 los casos de las reglas de Domain que venían del dominio de Express quedan fijos en el corpus: el cambio se hace en C# y, a mano, en el corpus (`docs/pruebas.md`).
- Por qué el OCR es local y por compras en lugar de inventario: ver `docs/decisiones.md`.

## Si cambias este módulo
- Rutas o mensajes: `docs/api.md`, la web (`src/features/tickets/` y el lector de Compras, `src/features/finance/api.ts`) y `e2e/tickets.spec.ts`.
- Lo que usa de la despensa: los contratos de Pantry y PantryCatalog, a la vez.
- La huella: no la cambies; si no queda más remedio, hace falta una migración que recalcule las guardadas.
- Una regla de lectura que también está en `shared/tickets/`: las dos a la vez, con el corpus (`shared/AGENTS.md`).
