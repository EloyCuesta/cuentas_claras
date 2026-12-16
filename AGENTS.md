# Cuentas claras — Guía para agentes

## Qué es
Una app web de cuentas personales y despensa compartida. Con sesión permite registrar ingresos, gastos y próximos pagos y confirmar tickets en Compras para ver el presupuesto del mes. Sin código se puede usar la Despensa de casa, sus productos, tickets, repaso y lista. El OCR es local. Se usa desde el ordenador o el móvil por la red de casa. Los recorridos están en `README.md`.

## Antes de tocar nada
1. Este archivo.
2. `docs/convenciones.md`: cómo se escribe el código.
3. El AGENTS.md de cada zona que vas a tocar y el de sus dependencias (tabla de abajo).
4. Sus tests.
5. `npm run check`, para saber de qué estado partes.

## De Despensa a Compras
Para este cambio sigue el [plan de Compras](docs/compras.md). Autoriza los textos, la navegación y los contratos privados necesarios para registrar la compra con sesión. Conserva los enlaces y contratos públicos existentes. El responsable de directrices mantiene las guías y el integrador de Compras implementa con la sesión principal. Ambos perfiles existen en Claude y Codex.

## Migración a ASP.NET Core y MySQL
La app usa .NET sobre MySQL. Express, el importador y el esquema SQLite se quitaron en RET-04; la vuelta atrás es la etiqueta git express-final. Para el contexto y la verificación del corte, lee [la entrada de migración](docs/migration/README.md) y [STATUS.md](docs/migration/STATUS.md), y después arquitectura, datos y módulos según la tarea. Elige la primera tarea pendiente con dependencias verificadas y contrasta siempre el diseño con el código de esta rama. Registra resultados reales y validaciones pendientes; no confundas el destino propuesto con una implementación disponible. Las reglas actuales de este archivo siguen vigentes.

## Terminar el proyecto
El plan para terminar (arreglar el último push de tickets, una interfaz más fácil y rápida, el corte a .NET y la identidad en todas las pantallas), con la revisión, lo que autoriza la persona, las tareas y el prompt, está en [docs/terminar-el-proyecto.md](docs/terminar-el-proyecto.md). Sus excepciones a las reglas de «Interfaz» valen solo para esas tareas.

## Mapa del repositorio
```
backend/       la API: ASP.NET Core + MySQL, el backend por defecto (backend/AGENTS.md)
  src/         Domain · Application · Infrastructure · Api; cada módulo (Auth · Finance · Health · Pantry · Tickets)
               tiene su AGENTS.md en src/CuentasClaras.Application/<Módulo>/
  tests/       las pruebas de .NET
database/      el esquema de MySQL: migraciones .sql y su historial (database/mysql/AGENTS.md)
server/data/   cuentas.db: los datos de antes de MySQL (fuera de git; no se lee ni se toca)
ocr/           el OCR de los tickets: lo lanza .NET como proceso Node (ocr/AGENTS.md)
tools/banco-tickets/  el banco de medida de la lectura de tickets (tools/banco-tickets/AGENTS.md)
shared/        lógica pura en TypeScript que usa la web, con su versión en C# (shared/AGENTS.md)
src/           la web: React por funcionalidades (src/AGENTS.md)
  features/    auth · finance · pantry · tickets, cada una con su AGENTS.md
e2e/           pruebas en el navegador (e2e/AGENTS.md)
tests/         tests de arquitectura y de documentación
fixtures/      tickets de prueba y contratos de migración con datos de ensayo
docs/          lo transversal: convenciones, arquitectura, api, base de datos, pruebas, frontend, glosario y decisiones
.claude/       permisos de los agentes y reglas por tipo de archivo
```

## Si vas a tocar… lee…
| Si vas a tocar… | Lee |
| --- | --- |
| `backend/` | su AGENTS.md, `docs/arquitectura.md`, `docs/migration/STATUS.md` y `docs/migration/ARCHITECTURE.md`; después, el AGENTS.md del módulo .NET (abajo) |
| `backend/src/CuentasClaras.Application/Auth/` (y Auth en los demás proyectos) | su AGENTS.md, `backend/AGENTS.md`, `src/features/auth/AGENTS.md` y `docs/api.md` (acceso) |
| `backend/src/CuentasClaras.Application/Finance/` (y Finance en los demás proyectos) | su AGENTS.md, `backend/AGENTS.md`, `shared/AGENTS.md` y `docs/base-de-datos.md` |
| `backend/src/CuentasClaras.Application/Pantry/` (y Pantry en los demás proyectos) | su AGENTS.md, `backend/AGENTS.md` y el del módulo Tickets (usa los contratos de Pantry) |
| `backend/src/CuentasClaras.Application/Tickets/` (y Tickets en los demás proyectos) | su AGENTS.md, `backend/AGENTS.md`, el del módulo Pantry (del que depende), `ocr/AGENTS.md` y `docs/decisiones.md` (OCR local) |
| `backend/src/CuentasClaras.Application/Health/` (y Health en Infrastructure) | su AGENTS.md y `backend/AGENTS.md` |
| `ocr/` | su AGENTS.md, `backend/AGENTS.md` (cómo lo lanza .NET) y `tools/banco-tickets/AGENTS.md` (cómo se mide) |
| `tools/banco-tickets/` | su AGENTS.md, `docs/pruebas.md` (el banco) y los AGENTS.md de `src/features/tickets/` y `ocr/` |
| `database/mysql/` o `backend/src/CuentasClaras.Infrastructure/Common/MySql/` | `database/mysql/AGENTS.md`, `docs/base-de-datos.md` y `docs/migration/DATA.md` |
| `shared/` | `shared/AGENTS.md`: el cambio afecta a la web y al servidor |
| `src/features/auth/` | su AGENTS.md y `src/AGENTS.md` |
| `src/features/finance/` | su AGENTS.md, `src/AGENTS.md` y `backend/src/CuentasClaras.Application/Finance/AGENTS.md`. Para Compras, también el de `src/features/tickets/` |
| `src/features/pantry/` | su AGENTS.md, el de `src/features/tickets/` (abre sus diálogos) y `backend/src/CuentasClaras.Application/Pantry/AGENTS.md` |
| `src/features/tickets/` | su AGENTS.md, el de `src/features/pantry/` (acciones compartidas), el de `src/features/finance/` (lectura privada) y `backend/src/CuentasClaras.Application/Tickets/AGENTS.md` |
| `src/ui/`, `src/api/` o la raíz de `src/` | `src/AGENTS.md` y `docs/frontend.md` |
| `src/styles.css` | `docs/frontend.md` (estilos) y `docs/convenciones.md` (CSS) |
| `e2e/` o `playwright.dotnet.config.ts` | `e2e/AGENTS.md` y `docs/pruebas.md` |
| un test (`*.test.ts`) | `docs/pruebas.md` |
| `docs/`, un AGENTS.md o `.claude/` | la sección «Mantener la documentación», abajo |

## Reglas que no se rompen
- **Mismo comportamiento.** Mismas rutas, métodos, cuerpos, respuestas y códigos HTTP. El sobre es siempre `{ ok, data }` / `{ ok: false, error: { code, message } }`, con los mensajes en español (`docs/api.md`).
- **Acceso.** Salud, acceso, Despensa y sus tickets compartidos son públicos. Lo financiero exige `RouteAccess.Session`, incluida la vista previa de Compras. Las rutas públicas nunca revelan vínculos privados ni cambian movimientos.
  - Cookie HttpOnly `cc_sesion`, con sesiones en memoria de 12 h.
  - 5 fallos desde una IP bloquean 15 minutos, y el proxy solo es de confianza desde loopback.
  - Sin un `CUENTAS_CODIGO` válido, el servidor no arranca.
- **Base de datos.** MySQL: una migración publicada no se edita; los cambios van en una nueva (`docs/base-de-datos.md`). Ningún test ni agente toca la base `cuentas_claras` ni `server/data/`: las pruebas usan bases `cuentas_test_*`.
- **Atomicidad.** Cada operación que escribe es una transacción async con una sola conexión (UnitOfWork), y bloquea lo que va a cambiar antes de leer nada: la fila `finance` o `tickets` y los productos con `FOR UPDATE`, en orden de id (`docs/arquitectura.md`).
  - + y − suman sobre el valor del servidor, también desde dos móviles a la vez.
  - «Deshacer» comprueba `version` (409).
  - Un vencimiento no existe dos veces.
  - Guardar un ticket es todo o nada.
- **Datos.** Importes en céntimos enteros y fechas `AAAA-MM-DD`. La fecha de hoy la manda el navegador. El OCR es local, las imágenes no se guardan y nada sale a Internet.
- **Interfaz.** Mismos textos, etiquetas, roles y `data-testid`, mismo aspecto en claro y oscuro, y navegación con `#` (`docs/frontend.md`).
- **Arquitectura.** Las capas y quién usa a quién (`docs/arquitectura.md`, `docs/frontend.md`) las vigilan `backend/tests/CuentasClaras.Tests/ArchitectureTests.cs` y `tests/architecture.test.ts`.
- **Dependencias.** Ninguna nueva sin preguntar. Nada de contenedores de inyección, ORM ni librerías de estado o de rutas. MySQL con un driver (MySqlConnector en .NET; mysql2, de desarrollo, solo para los e2e) y SQL explícito.
- **TypeScript.**
  - `strict`, `erasableSyntaxOnly`: sin `enum`, `namespace` ni propiedades en el constructor.
  - `verbatimModuleSyntax`: `import type` para los tipos.
  - Imports con extensión `.ts`.

## Comandos
```bash
npm install                      # y copiar .env.example como .env con el código y MySQL (README)
npm run dev                      # web en :5173 y API .NET en :3201 (con TUS datos: la base cuentas_claras)
npm run check                    # tipos + oxlint + Vitest (sin MySQL): siempre en verde
npm run build:dotnet && npm run test:dotnet   # la API .NET y sus pruebas, contra MySQL
npm test                         # solo Vitest
npx vitest run shared/pantry     # una carpeta, un archivo o, con -t "nombre", un test
npm run build                    # tipos y la web en dist/
npm run test:e2e                 # navegador (CUENTAS_E2E_CHANNEL=chrome si no hay Chromium)
npm run generar:tickets && npm run medir:tickets    # el banco de medida de la lectura de tickets (tools/banco-tickets/)
npx playwright test --config playwright.dotnet.config.ts e2e/tickets.spec.ts --project=app-escritorio
```
Las pruebas de .NET y los e2e necesitan MySQL en marcha y las `CUENTAS_DB_*` de un usuario que pueda crear y borrar `cuentas_test_%` (README, «Pruebas»). Para probar la API a mano sin tocar tus datos, usa `CUENTAS_DB_NAME` con una base de pruebas (`docs/pruebas.md`).

## Terminado significa
- `npm run check` y `npm run test:e2e` en verde, con al menos los mismos tests que antes.
- Las reglas de arquitectura se cumplen (las comprueba `tests/architecture.test.ts`).
- Cada zona tiene su AGENTS.md al día, con su CLAUDE.md al lado, y `tests/docs.test.ts` pasa.
- Sin dependencias nuevas, sin cambios de comportamiento ni de textos de la interfaz que no se hayan pedido, y sin datos reales.
- La documentación afectada está al día en la misma tarea (ver «Mantener la documentación»). Si queda documentación desactualizada, la tarea no está terminada.
- Un resumen de lo que ha cambiado, lo que no, los errores encontrados, lo que no se ha podido comprobar y qué documentación se ha cambiado (o por qué no hacía falta cambiar ninguna).

## Mantener la documentación
- Antes de implementar, identifica la documentación afectada (la tabla de abajo). Actualízala en la misma tarea y quita lo que deje de ser cierto.
- Pon al día el estado si la tarea lo tiene: PRODUCTO.md y el plan o registro que la lleve (`docs/compras.md`, `docs/migration/STATUS.md`…).
- Las decisiones de diseño, con su porqué, van a `docs/decisiones.md`. El historial se conserva y no se reescribe.
- Antes de terminar, comprueba que lo escrito coincide con el código.
- Cada explicación vive en un solo sitio; los demás enlazan. No crees un documento si ya hay uno adecuado ni reescribas uno entero para cambiar una parte.
- Lee solo el contexto que necesita la tarea (la tabla «Si vas a tocar… lee…») y mantén breves las instrucciones permanentes.
- Estas reglas valen también para los subagentes. Quien delega lo recuerda en el encargo.
- Las rutas entre comillas invertidas deben existir: `tests/docs.test.ts` lo comprueba. Si citas algo que ya no existe, escríbelo sin comillas invertidas.

| Si cambias… | Actualiza |
| --- | --- |
| una ruta, un cuerpo o un mensaje de la API | el AGENTS.md del módulo, `docs/api.md` y el cliente de la feature |
| un caso de uso (nuevo o renombrado) | la tabla «Casos de uso y rutas» del AGENTS.md del módulo |
| una tabla o una migración | `docs/base-de-datos.md` y `database/mysql/AGENTS.md` |
| las capas o la composición | `docs/arquitectura.md`, `backend/tests/CuentasClaras.Tests/ArchitectureTests.cs` (.NET) y `tests/architecture.test.ts` (TypeScript) |
| un texto, rol o `data-testid` de la interfaz | el AGENTS.md de la feature y los e2e |
| un término | `docs/glosario.md` |
| una decisión de diseño | `docs/decisiones.md` |
| cómo se prueba | `docs/pruebas.md` |
| una regla de `shared/tickets/` | el corpus `fixtures/migration/rules-tickets.json` (con `tests/generateTicketRules.ts`) y su versión en C# (`shared/AGENTS.md`); las que solo tenía Express quedan fijas desde RET-02 y se cambian en C# |
| lo que hace la app para las personas | `README.md` |
| un módulo o una feature nuevos | su AGENTS.md y su CLAUDE.md, la tabla «Si vas a tocar… lee…» y `backend/tests/CuentasClaras.Tests/ArchitectureTests.cs` o `tests/architecture.test.ts` |

Plantilla del AGENTS.md de un módulo (en `backend/src/CuentasClaras.Application/<Módulo>/`, junto a sus casos de uso): Qué hace · Acceso · API pública (sus carpetas en cada proyecto) · Casos de uso y rutas · Puertos · Reglas que no se rompen · Datos · Pruebas · Trampas y decisiones · Si cambias este módulo. Plantilla del de una feature: Qué ve la persona · Componentes · Estado y datos · Textos y accesibilidad · Pruebas · Trampas · Si cambias esta pantalla. Junto a cada AGENTS.md va un CLAUDE.md que solo contiene `@AGENTS.md`: así Claude Code lo carga solo. No lo borres por parecer duplicado.
