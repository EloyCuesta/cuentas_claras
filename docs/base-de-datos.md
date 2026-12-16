# Base de datos

La aplicación usa MySQL local. La base y su usuario deben existir antes de arrancar (README, «Preparar MySQL»). El backend .NET crea las tablas y al arrancar
- lee la conexión de `CUENTAS_DB_*` (`backend/src/CuentasClaras.Infrastructure/Common/MySql/MySqlSettings.cs`) y comprueba que MySQL responde;
- fija la sesión de cada conexión: utf8mb4 con `utf8mb4_0900_bin`, el modo estricto y REPEATABLE READ;
- aplica las migraciones pendientes de `database/mysql/` (`backend/src/CuentasClaras.Infrastructure/Common/MySql/MySqlMigrations.cs`).

Nunca borra ni sobrescribe datos al abrir. Si MySQL no responde, rechaza el usuario o la base no existe, el servidor no arranca y explica qué revisar. Ningún test ni ningún agente toca `cuentas_claras`: las pruebas usan bases `cuentas_test_*`.

Antes de MySQL los datos estaban en un archivo SQLite, server/data/cuentas.db. Su esquema (migraciones 001 a 005) y el importador que pasaba una copia a MySQL se retiraron en RET-04 (están en la etiqueta git express-final); la copia que había solo tenía pruebas (DATA-02).

## Tablas

Ocho tablas de la aplicación, siete de la Despensa retirada (abajo) y dos técnicas. Cada módulo accede a sus tablas mediante su adaptador MySQL.

| Tabla | Módulo | Contenido |
| --- | --- | --- |
| `categories` | finance | Categorías y subcategorías (`parent_id`, un solo nivel). El presupuesto mensual es una columna (`budget_cents`). |
| `movements` | finance | Ingresos y gastos, realizados o pendientes. Incluye los vencimientos de los recurrentes (`recurring_id`, `occurrence_date`) y el número de cuota. |
| `purchases` | finance | Un vínculo privado por gasto. `movement_id` es clave primaria y foránea a `movements` con borrado en cascada. `import_id` y `source_fingerprint` son únicos por separado. Solo añade la tienda (`store_name`), sin repetir fecha, importe ni categoría y sin referencias a la Despensa. `revision` (desde la 7) empieza en 0 y sube con cada cambio del detalle. |
| `purchase_lines` | finance | El detalle privado de la compra: sus artículos en el orden del ticket (`position`, clave con `movement_id`). Nombre leído, alias, cantidad y contenido en `DECIMAL(13,6)` (> 0), unidad (`ud`, `kg`, `g`, `l` o `ml`), precio unitario, importe antes de descuentos, descuento (≥ 0) y si falta revisarlo. Se borran con su compra, y esta con su gasto. Sin líneas ni ajustes, la compra es solo la cabecera. |
| `purchase_adjustments` | finance | Los ajustes del ticket privado (cupones, redondeos…) en su orden, con su importe si se leyó y si falta revisarlo. Se borran con su compra. |
| `recurring_rules` | finance | Pagos y cobros recurrentes. Las financiaciones son recurrentes con un número de cuotas (`installments`). |
| `recurring_excluded_dates` | finance | Vencimientos eliminados que no deben volver a crearse. |
| `meta` | finance | Datos auxiliares: fecha de la última copia y de la importación desde el navegador. |
| `schema_migrations` | migraciones | Migraciones de MySQL aplicadas: versión, nombre, cuándo empezó y cuándo terminó (`applied_at` NULL = a medias). |
| `app_locks` | transacciones | Dos filas, `finance` y `tickets`, que ponen en serie las escrituras de cada zona (`docs/arquitectura.md`). La de `tickets` era de la Despensa y queda sin uso. No son datos de la persona. |

## Decisiones del modelo

- **Importes en céntimos enteros** (`BIGINT`, con `CHECK > 0` en las finanzas), cantidades en `DECIMAL(10,3)` (milésimas exactas) y fechas de calendario en `DATE`, que viajan como texto `AAAA-MM-DD`, igual que en la aplicación. Los tipos y tamaños de cada columna, con su porqué, están en [DATA.md](migration/DATA.md) y en la cabecera de `database/mysql/migrations/005-esquema-inicial.sql`.
- **InnoDB, utf8mb4 y `utf8mb4_0900_bin`** en todas las tablas: compara como SQLite («pina», «piña» y «PINA» son claves distintas, y «abc» no es «abc »).
- **Claves foráneas**: los movimientos y recurrentes apuntan a su categoría, y las subcategorías a su categoría principal.
- **Índice único** `(recurring_id, occurrence_date)`: un vencimiento no puede existir dos veces. Los movimientos normales tienen `NULL` y no chocan.
- `movements.recurring_id` **no** es clave foránea a propósito: al borrar un recurrente se conservan sus vencimientos ya pagados.
- **No hay tablas** de cuentas bancarias, vivienda, vehículos, seguros ni financiaciones, para no duplicar información:
  - la app no lleva saldos, así que no hay cuentas;
  - Vivienda, Coche o Seguros son categorías;
  - una financiación es un recurrente con cuotas.
- **Funcionamiento**:
  - cada operación es una transacción (UnitOfWork, ver `docs/arquitectura.md`): se guarda entera o no se guarda nada, y bloquea antes de leer lo que va a cambiar;
  - InnoDB protege la base de datos ante un corte; la copia completa se hace con MySQL Workbench o mysqldump (README);
  - todas las consultas usan parámetros, también las listas `IN (...)`, y una sentencia por llamada, así que el SQL no se puede inyectar.

## Tablas retiradas de la Despensa

La Despensa se retiró el 16 de diciembre de 2026 ([decisiones](decisiones.md)). Sus siete tablas siguen en la base con sus datos, tal como las creó la migración 5: la app no las lee ni las escribe, restaurar una copia o importar los datos del navegador no las toca (lo comprueba `backend/tests/CuentasClaras.Tests/ImportHttpTests.cs`), y la copia completa de MySQL las incluye.

| Tabla | Contenido |
| --- | --- |
| `pantry_people` | Personas de la despensa. |
| `pantry_items` | Productos: dueño (`owner_id`, `NULL` = Compartido, borrado restringido), unidad, cantidades, frecuencia, precio en céntimos (`NULL` = desconocido), cómo se sigue (`tracking`: `compras` o `cantidad`) y `version`, que sube en cada escritura para poder deshacer sin pisar cambios. |
| `pantry_settings` | Una sola fila con el presupuesto mensual de la despensa y el día del último repaso de la semana (`last_review_date`, `NULL` = ninguno todavía). |
| `pantry_events` | «Queda», «Queda poco», «Se acabó» y «Lo he comprado» de cada producto, con su fecha. Se borran con el producto. |
| `pantry_tickets` | Tickets guardados: tienda, dirección, fecha, hora, total, ajustes, avisos y una huella única (`fingerprint`) para no guardarlos dos veces. También el `import_id` de la lectura y la huella del origen (`source_fingerprint`), únicos si están. Sin imágenes. |
| `pantry_ticket_lines` | Las líneas de cada ticket tal como venían (nombre, cantidad, importes, descuento, peso, letra del IVA, «para una ocasión»), si están verificadas o pendientes (`review_status`), si se confirmaron, la evidencia de la lectura y su producto (`NULL` = no se sigue; si se borra el producto, la línea se queda). Se borran con su ticket. |
| `pantry_aliases` | Lo aprendido: qué producto es cada nombre de ticket en cada tienda, o que no se sigue. Se borra con su producto. |

### Propuesta: la migración 008 (pendiente)

Borrarlas destruye datos, así que no se hace sin la autorización expresa de la persona. Si la da:

1. **Antes, una copia comprobada** de `cuentas_claras` con mysqldump (README, «Copias de MySQL»), restaurada en una base de ensayo `cuentas_test_*` para ver que trae estas siete tablas con sus filas. Sin esa copia no hay vuelta atrás.
2. **La migración**, 008-retirar-despensa.sql en `database/mysql/migrations/`, con las tablas en este orden (primero las que apuntan a otras) y la fila de bloqueo que ya no se usa:

   ```sql
   DROP TABLE pantry_ticket_lines;
   DROP TABLE pantry_aliases;
   DROP TABLE pantry_tickets;
   DROP TABLE pantry_events;
   DROP TABLE pantry_items;
   DROP TABLE pantry_people;
   DROP TABLE pantry_settings;
   DELETE FROM app_locks WHERE name = 'tickets';
   ```

   El esquema pasa a la versión 8. MySQL confirma cada DROP por su cuenta: una 008 a medias se explica como cualquier otra (abajo) y se termina a mano.
3. **Las pruebas** que usan esas tablas cambian en la misma tarea: `backend/tests/CuentasClaras.Tests/ImportHttpTests.cs` (las deja intactas), `backend/tests/CuentasClaras.Tests/MySqlSchemaTests.cs` (sus restricciones), `backend/tests/CuentasClaras.Tests/MySqlMigrationTests.cs` (la huella de la 008 y una base de la versión 7 con datos) y `backend/tests/CuentasClaras.Tests/MySqlUnitOfWorkTests.cs` (el bloqueo por filas usa `pantry_items`), más la versión del esquema de `fixtures/migration/http-health.json` (de 7 a 8), con esta página y `database/mysql/AGENTS.md`.

Es la única excepción a «Nunca se borran datos» (abajo).

## Migraciones

Están en `database/mysql/migrations/`, como archivos `.sql` que aplica igual el backend .NET (`database/mysql/AGENTS.md`). Cada una se aplica una sola vez y queda anotada en `schema_migrations`. Una base de datos de una versión más nueva no se abre, y una migración a medias se explica en vez de continuar (el DDL de MySQL se confirma solo).

| Versión | Archivo | Qué hace |
| --- | --- | --- |
| 5 | `database/mysql/migrations/005-esquema-inicial.sql` | El esquema final de SQLite tras sus migraciones 001 a 005, con las mismas columnas en el mismo orden, sus claves, CHECK e índices, más `app_locks`. Las categorías iniciales las siembra el servidor solo en una base nueva, nunca al importar. |
| 6 | `database/mysql/migrations/006-compras.sql` | Crea `purchases` vacía. Conserva movimientos y tickets anteriores. |
| 7 | `database/mysql/migrations/007-productos.sql` | Añade `purchases.revision` (0 en las compras que ya había) y crea `purchase_lines` y `purchase_adjustments` vacías. Conserva las compras como solo la cabecera. |

Reglas:
- **Una migración publicada no se edita**: los cambios van en una migración nueva. `backend/tests/CuentasClaras.Tests/MySqlMigrationTests.cs` guarda la huella de cada archivo y falla si cambia.
- Nunca se borran datos: `ALTER TABLE`, tablas nuevas o copias de datos. La única excepción es la propuesta de la 008 (arriba), y solo con la autorización expresa de la persona.

### Cómo añadir una

1. Sigue la [guía de migraciones](../database/mysql/AGENTS.md) para el nombre y el formato del nuevo archivo.
2. Una prueba en `backend/tests/CuentasClaras.Tests/MySqlMigrationTests.cs` que parta de una base de la versión anterior con datos y compruebe que no se pierde nada, y las restricciones nuevas en `backend/tests/CuentasClaras.Tests/MySqlSchemaTests.cs`.
3. Actualiza el adaptador MySQL del módulo dueño, esta página y el AGENTS.md del módulo.
4. Cuando se publique, añade su huella al test de las migraciones publicadas.
