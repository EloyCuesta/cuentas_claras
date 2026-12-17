# database/mysql/ — Esquema de MySQL

> Lee antes: /AGENTS.md, `docs/base-de-datos.md` y `docs/migration/DATA.md`. Lo aplica el backend .NET (MySqlMigrations), que incrusta estos mismos archivos (`backend/src/CuentasClaras.Infrastructure/Common/MySql/MySqlMigrations.cs`).

El backend .NET aplica los archivos SQL y mantiene el historial en `schema_migrations` bajo un bloqueo GET_LOCK.

## Qué hay

| Archivo | Qué es |
| --- | --- |
| `schema_migrations.sql` | El historial: `CREATE TABLE IF NOT EXISTS`, antes de aplicar nada. `applied_at` NULL = migración a medias |
| `migrations/005-esquema-inicial.sql` | Versión 5: el esquema final de SQLite tras sus migraciones 001–005, más `app_locks` |
| `migrations/006-compras.sql` | Versión 6. Vínculos privados de Finance sin importar tickets compartidos. |
| `migrations/007-productos.sql` | Versión 7. El detalle privado de la compra (líneas y ajustes) y su revisión. |
| `migrations/008-hogares.sql` | Versión 8. Hogares (`households`, con `hogar-inicial`), `household_id` en las tablas de finanzas y `users`, `account_tokens` y `sessions`. |
| `migrations/010-espacios.sql` | Versión 10. `households.kind` y `users.personal_household_id` (el hogar personal de cada cuenta). Salta la 009, reservada a la propuesta de la Despensa (que pasaría a la 011). |

El historial de MySQL empieza en 5. Las migraciones de SQLite se retiraron con el importador en RET-04.

## Reglas que no se rompen

- **Una migración publicada no se edita**: los cambios van en una nueva. `backend/tests/CuentasClaras.Tests/MySqlMigrationTests.cs` guarda la huella de cada archivo.
- Se llaman `NNN-que-hace.sql` (minúsculas y guiones; NNN es la versión) y se aplican en orden, una sola vez.
- Formato que entiende .NET: comentarios solo en líneas propias que empiezan por `--`; cada sentencia termina con `;` al final de una línea; sin `DELIMITER` ni sentencias compuestas (`BEGIN … END`).
- Tablas InnoDB, utf8mb4 y `utf8mb4_0900_bin`, con las columnas en el orden del esquema de SQLite. Los VARCHAR se dimensionan con los validadores de `shared/` (la cabecera de la 005 explica cada uno).
- Nunca se borran datos: `ALTER TABLE`, tablas nuevas o copias completas. Las tablas `pantry_*` de la Despensa retirada siguen aquí con sus datos; borrarlas sería la 009 (la 011 si la 010 se aplica antes), que está [propuesta](../../docs/base-de-datos.md#tablas-retiradas-de-la-despensa) y no se escribe sin la autorización expresa de la persona.
- El DDL de MySQL se confirma solo: la migración se anota sin `applied_at` antes de empezar y se completa al final. Si se queda a medias, la aplicación lo explica y no continúa.
- Las categorías iniciales no están aquí: la API las siembra solo en una base nueva, desde `backend/src/CuentasClaras.Domain/Finance/DefaultCategories.cs` (las mismas que `shared/finance/categories.ts`).
- `app_locks` no son datos de la persona: sus filas (`finance`, `tickets`) las crea la migración y ya no se usan (el bloqueo de finanzas es la fila del hogar en `households`; la de `tickets` era de la Despensa). Tampoco `hogar-inicial` de `households` se borra: lo crea la 008.

## Trampas

- Para cambiar una clave primaria que usa una clave foránea, primero se quita la foránea (MySQL no deja borrar el índice que la sostiene) y se vuelve a crear al final, de las tablas padre a las hijas (la 008).
- Una columna NOT NULL nueva en una tabla con filas se añade con DEFAULT (rellena las existentes) y después `ALTER COLUMN … DROP DEFAULT` si cada INSERT debe dar su valor (`household_id` en la 008).
- MySQL no admite un CHECK sobre una columna con `ON DELETE SET NULL` (`pantry_ticket_lines.item_id`); con `ON DELETE CASCADE` sí (`pantry_aliases`).
- `key` es palabra reservada: va entre comillas invertidas también en las consultas.
- Un `MEDIUMTEXT` no admite `DEFAULT '[]'` literal: se escribe `DEFAULT ('[]')`.
- Un DECIMAL con decimales de más se redondea sin error: los validadores (y el importador) lo impiden antes.
- Un texto más largo que su VARCHAR da el error 1406, no el 3819 de un CHECK: una unidad desconocida de más de 3 letras no llega al CHECK de `purchase_lines.unit`.

## Cómo añadir una migración

1. Usa el siguiente número disponible y explica en un comentario qué cambia y por qué se conservan los datos.
2. Una prueba en `backend/tests/CuentasClaras.Tests/MySqlMigrationTests.cs` que parta de una base de la versión anterior con datos, y las restricciones nuevas en `backend/tests/CuentasClaras.Tests/MySqlSchemaTests.cs`. .NET la incrusta sola al compilar; añade su huella también en `backend/tests/CuentasClaras.Tests/MySqlMigrationTests.cs`.
3. El adaptador mysql del módulo dueño, `docs/base-de-datos.md` y el AGENTS.md del módulo.
4. Su huella en el test de migraciones publicadas.

## Cómo probar

`npm run build:dotnet` y `npm run test:dotnet -- --filter "Categoria=MySql"` (necesita MySQL: README, «Pruebas»).
