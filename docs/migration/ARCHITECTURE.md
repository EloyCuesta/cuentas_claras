# Arquitectura objetivo y decisiones de migración

Estado: diseño ya implementado. La app usa .NET sobre MySQL desde el corte (CUT-01, verificado el 15 de diciembre de 2026). Consulta [STATUS.md](STATUS.md) para saber qué existe; lo que este documento dice de Express es historia (se quitó en RET-04).

> **La Despensa se retiró el 16 de diciembre de 2026** ([decisiones](../decisiones.md)). Lo que este documento dice de Pantry, de la despensa y de los tickets públicos es historia: el módulo y sus rutas se quitaron, y Tickets se quedó en la lectura que usa Compras.

Cómo funciona hoy el host .NET (la petición de principio a fin, los módulos, las transacciones y la composición) está en [la arquitectura](../arquitectura.md), y lo de cada módulo, en su AGENTS.md; este documento guarda las decisiones y los límites que se fijaron al diseñarlo. El acceso a MySQL desde .NET es MySqlConnector 2.6.2 con SQL explícito (autorizado en DATA-01), como hacía Express desde la fase MYSQL, porque AGENTS.md prohíbe los ORM y Pomelo.EntityFrameworkCore.MySql no tiene versión para EF Core 10.

## Producto y límites

Cuentas Claras sirve para registrar ingresos, gastos y próximos pagos, distinguir realizado de previsto, consultar meses y años y gestionar la despensa doméstica mediante productos, compras, repaso semanal y tickets. La instalación será local, con una web, una API y MySQL. Se mantiene un repositorio y un monolito modular.

Finanzas y despensa son ámbitos separados. Los tickets pertenecen al flujo de compra de la despensa y no generan gastos financieros. El presupuesto de despensa es una estimación doméstica, independiente del presupuesto por categorías de finanzas. No se añade un sistema multiusuario.

## Stack propuesto

| Pieza | Destino | Decisión pendiente de comprobar |
| --- | --- | --- |
| API | ASP.NET Core 10 | SDK estable y configuración de arranque en el equipo |
| Negocio y aplicación | C# | Equivalencia con reglas y fixtures TypeScript |
| Persistencia | SQL explícito con MySqlConnector 2.6.2 (DATA-01) sobre el esquema y las migraciones de `database/mysql/` | Aceptación en MySQL 8.4; probado en 8.0.36 (STATUS) |
| Base de datos | MySQL Server 8.4, InnoDB, utf8mb4 | JSON, precisión, collations, restricciones y concurrencia |
| Administración | MySQL Workbench | Conexión al servidor local; no sustituye al servidor |
| Interfaz | React + TypeScript + Vite existentes | Ajustar consumidores y conservar experiencia de escritorio/móvil |
| OCR | Adaptador local detrás de `ITicketReader` | Ensayo con fixtures antes de elegir implementación definitiva |

El proveedor se eligió en `DATA-01`: MySqlConnector 2.6.2, la última estable al ejecutarla, con versión exacta y sin previews; un cambio de versión se autoriza y se registra en STATUS. El esquema ya existe: .NET aplica las mismas migraciones .sql, incrustadas en Infrastructure, y el mismo `schema_migrations`.

## Organización propuesta

Los cuatro proyectos y el de pruebas ya existen en `backend/` (BASE-02), con el acceso; lo que describe cada uno para finanzas, despensa y tickets es destino. React puede permanecer en `src/` durante toda la sustitución.

| Proyecto bajo backend/ | Responsabilidad | Referencias permitidas |
| --- | --- | --- |
| `CuentasClaras.Domain` | Entidades, valores y reglas puras; carpetas Finance, Pantry, Tickets y un núcleo común pequeño | Biblioteca estándar |
| `CuentasClaras.Application` | Casos de uso, puertos, DTO de aplicación, contratos públicos entre módulos | Domain |
| `CuentasClaras.Infrastructure` | MySQL con SQL explícito, transacciones, OCR y adaptadores de configuración/acceso | Application y Domain |
| `CuentasClaras.Api` | HTTP, políticas, serialización y composición | Application; Infrastructure para registrar adaptadores |

Los tests irán separados del código de ejecución y seguirán las necesidades reales: reglas puras, dependencias arquitectónicas, integración MySQL y contrato HTTP. Conserva y adapta los E2E de React.

Domain no conoce ASP.NET Core, React ni el proveedor MySQL. Application no devuelve conexiones, lectores ni tipos del proveedor. Los puertos pertenecen a la capa que los necesita y sus implementaciones a Infrastructure. Los DTO HTTP se mapean explícitamente; no se serializan entidades de dominio directamente.

Las capas quedan separadas por ensamblados y los módulos por namespaces dentro de ellos. Esa distribución no impide por sí sola referencias indebidas entre módulos: añade pruebas de arquitectura para verificar las reglas. No atribuyas al compilador una separación que todavía depende de convenciones.

## Límites de módulos

| Módulo | Posee | Colaboración permitida |
| --- | --- | --- |
| Finance | Categorías, movimientos, recurrentes, exclusiones, presupuestos financieros, previsión y copias financieras | Núcleo común y sus puertos |
| Pantry | Personas, catálogo, unidades, cantidades, versiones, revisiones, compras manuales y configuración de despensa | Puerto de lectura de actividad y contratos públicos de aplicación |
| Tickets | OCR, interpretación, revisión, tickets, líneas, equivalencias y deduplicación | Contratos públicos de Pantry para catálogo y efectos de compra |
| Servicios comunes | Reloj, IDs, errores, transacción y acceso | Solo abstracciones pequeñas compartidas de forma justificada |

Pantry no importa el dominio de Tickets. Su historial se obtiene mediante un puerto de lectura implementado en infraestructura. Tickets no llama a un repositorio concreto de Pantry; usa un contrato de aplicación. No sustituyas el acoplamiento actual por un ciclo de dependencias entre proyectos.

## Transacciones y concurrencia

Habrá una unidad de trabajo común con una conexión MySQL por operación, como la que tenía Express (server/common/mysql/MysqlUnitOfWork.ts, quitada en RET-04): las llamadas anidadas se unen a la transacción exterior y los bloqueos (`app_locks` y `SELECT … FOR UPDATE` de productos en orden de id) se toman antes de leer. Los repositorios no confirman independientemente una operación coordinada. El caso exterior decide cuándo guardar y confirmar.

`GuardarTicketRevisado` debe comprobar duplicados, consultar el catálogo vigente, calcular el plan, crear productos, guardar equivalencias, aplicar precios/cantidades e insertar cabecera/líneas dentro de una sola transacción. Todos los participantes comparten contexto y transacción. El OCR se ejecuta antes para no mantener bloqueos durante el reconocimiento. Un fallo debe revertir todos los efectos.

La edición de productos lleva `expectedVersion` en el DTO de actualización (desde `PAN-01`, en los dos backends), tomado de la versión leída al abrir el formulario. La escritura bloquea el producto, comprueba esa versión y la incrementa; un conflicto devuelve 409 y la UI conserva el borrador y permite recargar. Refrescar la versión a escondidas y reintentar sobrescribiendo eliminaría la protección. Es una mejora deliberada respecto al contrato anterior.

Para los ajustes relativos de cantidad, calcula sobre el valor actual y usa una actualización atómica o un mecanismo equivalente verificado con dos conexiones. Comprar/deshacer debe conservar su protección frente a cambios posteriores y su comportamiento de todo o nada.

Recurrentes y tickets requieren índices únicos, además de comprobaciones de aplicación. Prueba las carreras con dos conexiones MySQL; ejecutar una operación dos veces secuencialmente no demuestra ausencia de duplicados concurrentes.

En movimientos financieros conserva el mismo ID cuando se reintenta la misma operación. Desde FIN-02 la interfaz lo hace: cada alta decide su id al abrir el diálogo (movimiento, recurrente y categoría) y FinanceProvider distingue «no se guardó» de «guardado, pero la recarga falló» (`src/features/finance/confirmedWrite.ts`), con un aviso que dice que no hace falta repetirlo.

## HTTP, acceso y configuración

Mantén las rutas `/api`, nombres de campos, enums, nulabilidad y estados del código actual, descritos en [MODULES.md](MODULES.md). Conserva las respuestas:

```json
{ "ok": true, "data": null }
```

```json
{ "ok": false, "error": { "code": "VALIDATION", "message": "Mensaje en español" } }
```

Los errores automáticos de ASP.NET Core también necesitan adaptación: validación, JSON mal formado, cuerpo demasiado grande, autorización, rutas inexistentes y errores internos no deben introducir HTML, redirecciones o envoltorios distintos. Usa DTO JSON explícitos para conservar camelCase, valores como `realizado` y campos como `rol`.

La política que se conservó en la migración fue esta. Desde el plan de hogares (17 de diciembre de 2026) el acceso es con cuentas de usuario y sesiones en MySQL, y ya no hay código: el contrato vigente está en [api.md](../api.md#acceso) y el porqué, en [decisiones](../decisiones.md).

- Finanzas y metadatos requieren sesión; despensa, tickets y salud no requieren código.
- `POST /api/auth/login` recibe `{ codigo }`, devuelve `{ rol: 'admin' }` y cookie de sesión. `GET /api/auth/me` devuelve `admin` o `invitado`; logout devuelve éxito aunque no hubiera sesión.
- Sesiones de 12 horas, cookie `cc_sesion`, HttpOnly, SameSite=Strict y Path=/api. El servidor actual las invalida al reiniciar; no cambies esa semántica por adoptar cookies persistentes de framework sin documentar el cambio.
- Cinco códigos incorrectos bloquean los siguientes intentos durante 15 minutos por IP. Conserva 401/429 y `Retry-After`; confía solo en el proxy local observado, no en cabeceras de cualquier cliente.
- La configuración del código de acceso se valida antes de abrir/crear la base de datos. No puede quedar una API de finanzas abierta por faltar configuración.
- Las respuestas que atraviesan el router de `/api` llevan `Cache-Control: no-store`. Los errores del lector JSON de Express (400/413) se producían antes y carecían de esa cabecera. BASE-01 registró esa diferencia; el host .NET aplica la garantía también a esos errores (comprobado en BASE-02) y la diferencia desapareció al quitar Express (RET-04).

Vite ya permite seleccionar el servidor con `CUENTAS_API_URL`, y con `--mode dotnet` (scripts `*:dotnet`) va a .NET en 3201 y compila la web para él. Mantén el proxy del mismo origen para las cookies; al arrancar dos APIs de ensayo usa puertos distintos. (CUENTAS_CODIGO se retiró con las cuentas de usuario: [decisiones](../decisiones.md).) ASP.NET Core no lee el `.env` de Node por su cuenta. Desde CUT-PREP el host lo lee solo si el arranque lo pide con `--env-file-if-exists=.env`, como hacía Node en los scripts de Express (ya quitados): lo hacen los scripts `*:dotnet` de `package.json`, con el formato de Node y el entorno por delante (`backend/src/CuentasClaras.Api/Composition/EnvFile.cs`). Las pruebas y las e2e lo arrancan sin la opción. Sin secretos en git.

## React y retirada del backend anterior

Reutiliza `src/api/client.ts`, `src/features/finance/ApiFinanceRepository.ts` y src/features/pantry/api.ts. Adapta cada consumidor cuando cambie su contrato. No reescribas todas las pantallas para cambiar el motor de datos.

La migración de IndexedDB al servidor y `POST /api/import` siguen presentes en esta rama. Conserva el recorrido y sus pruebas mientras no se apruebe su retirada, pendiente en [las decisiones actuales](../decisiones.md).

`shared/` también contiene reglas consumidas por React. La proyección de recurrentes y los resúmenes no están todos en el servidor actual. Antes de retirarlos, porta las reglas y verifica equivalencia; después integra consultas de aplicación con contratos documentados. No inventes que esos endpoints nuevos ya existen.

Se puede mantener temporalmente el worker OCR Node como proceso local detrás de `ITicketReader`, sin acceso de escritura a la base. Registra esa dependencia y sus pasos de arranque. Mientras siga siendo necesario, la retirada de Node del backend está pendiente. Node continuará siendo necesario para desarrollar/compilar React.
