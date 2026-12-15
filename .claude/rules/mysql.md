---
paths:
  - "backend/src/CuentasClaras.Infrastructure/**"
---
# Adaptadores MySQL (.NET)
- Consultas siempre con parámetros (`?`), también las listas `IN (...)`; nunca datos concatenados en el SQL. Parámetros: texto, números finitos o null; nunca una fecha de .NET.
- Todo async, y sin transacciones propias: las abre el caso de uso con `unitOfWork.Run` (y su bloqueo), no el adaptador; dentro, el adaptador usa la conexión de la transacción.
- Una sentencia por llamada (MySqlConnector admite varias en un texto: no lo hagas).
- `key` va entre comillas invertidas; «IS ?» es `<=>`.
- Nunca `INSERT IGNORE` (se traga los fallos de clave foránea): `INSERT … ON DUPLICATE KEY UPDATE` sobre su propia clave, solo en tablas sin otra clave única.
- Una consulta de varias filas, o de la primera de varias, lleva un ORDER BY completo: MySQL no garantiza el orden de un GROUP BY.
- Solo SQL y conversión de filas; las comprobaciones y los mensajes van en Application. Fechas DATE con MySqlRead.Date, céntimos como long y milésimas como decimal.
- Los errores de restricción (1062, 1451, 1452, 3819, 1048) llegan como el 409 genérico (MySqlErrors.IsConstraintViolation); si un caso tiene su propio mensaje, se traduce a `AppError("CONFLICT", …)` mirando la clave (MySqlErrors.DuplicateKeyName).
- Cada tabla tiene un módulo dueño; las tablas nuevas, con una migración nueva en `database/mysql/migrations/`.
- Detalle: docs/base-de-datos.md, docs/arquitectura.md y database/mysql/AGENTS.md
