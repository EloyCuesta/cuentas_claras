-- Migración 10: espacios personal y compartido.
--
-- Cada cuenta tendrá, además de su hogar compartido, un hogar personal: un
-- household más, solo suyo, con sus propios gastos, categorías y compras. La
-- 010 solo prepara el esquema; los hogares personales los crea la aplicación
-- (la primera vez que la cuenta entra en su espacio) y no mueve ni borra
-- ninguna fila.
--
-- households.kind distingue los dos tipos: «compartido» (el de siempre; las
-- filas que ya existen, «hogar-inicial» incluido, lo son por el DEFAULT) y
-- «personal». users.personal_household_id apunta al hogar personal de la
-- cuenta: NULL hasta que lo tiene, único (un hogar personal es de una sola
-- cuenta) y con clave foránea a households.
--
-- La 009 se salta a propósito: queda reservada para la migración propuesta de
-- la Despensa retirada (docs/base-de-datos.md), que pasará a ser la 011 si esta
-- se aplica antes. MySqlMigrations admite huecos en la numeración.
--
-- Cómo se escribe (lo lee .NET, MySqlMigrations):
-- - comentarios solo en líneas propias que empiezan por «--»;
-- - cada sentencia termina con «;» al final de una línea;
-- - el DDL de MySQL se confirma solo: si algo falla a medias, la fila de
--   schema_migrations queda sin applied_at y la aplicación no continúa.

ALTER TABLE households
  ADD COLUMN kind VARCHAR(10) NOT NULL DEFAULT 'compartido' AFTER name,
  ADD CONSTRAINT households_kind_chk CHECK (kind IN ('compartido', 'personal'));

ALTER TABLE users
  ADD COLUMN personal_household_id VARCHAR(100) NULL AFTER role,
  ADD UNIQUE KEY users_personal_household (personal_household_id),
  ADD CONSTRAINT users_personal_household_fk FOREIGN KEY (personal_household_id) REFERENCES households (id);
