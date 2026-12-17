-- Migración 8: hogares, usuarios, tokens y sesiones.
--
-- Las finanzas dejan de ser de una sola instalación y pasan a ser de un hogar.
-- Crea households con su primera fila, «hogar-inicial» («Mi hogar»), y añade
-- household_id a las ocho tablas de Finance: categories, recurring_rules,
-- recurring_excluded_dates, movements, meta, purchases, purchase_lines y
-- purchase_adjustments. Cada fila que ya existe pasa al hogar inicial con
-- todas sus columnas intactas: no se borra ni se copia nada. La 008 no crea
-- usuarios; la primera cuenta llega con la primera invitación.
--
-- Cómo se escribe (lo lee .NET, MySqlMigrations):
-- - comentarios solo en líneas propias que empiezan por «--»;
-- - cada sentencia termina con «;» al final de una línea;
-- - el DDL de MySQL se confirma solo: si algo falla a medias, la fila de
--   schema_migrations queda sin applied_at y la aplicación no continúa.
--
-- Orden: households y su fila; después se quitan las claves foráneas de
-- Finance (las nuevas claves primarias las sustituyen); por tabla, la columna
-- household_id con DEFAULT 'hogar-inicial' (rellena las filas existentes), sin
-- DEFAULT después (cada INSERT dice de qué hogar es) y las claves nuevas; las
-- claves foráneas compuestas, de las tablas padre a las hijas; y al final
-- users, account_tokens y sessions.
--
-- Claves: las primarias son (household_id, id); la de meta,
-- (household_id, `key`); las de (movement_id, position) pasan a
-- (household_id, movement_id, position). Las únicas se comprueban dentro del
-- hogar: un vencimiento (recurring_id, occurrence_date), una lectura
-- (import_id) y un ticket (source_fingerprint). Así el ticket de otro hogar no
-- choca ni delata que existe. Los nombres de índice se conservan:
-- MySqlFinanceStore traduce movements_occurrence a su 409 propio. Cada clave
-- foránea incluye household_id, así que ninguna fila apunta a otro hogar.
--
-- Las pantry_* de la Despensa retirada y app_locks no cambian.

-- Hogares --------------------------------------------------------------------

-- created_at como lo escribe la aplicación (toISOString): «2026-12-17T10:00:00.000Z».
CREATE TABLE households (
  id         VARCHAR(100) NOT NULL,
  name       VARCHAR(80)  NOT NULL,
  created_at VARCHAR(40)  NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT households_name_chk CHECK (CHAR_LENGTH(TRIM(name)) BETWEEN 1 AND 80)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

INSERT INTO households (id, name, created_at)
VALUES ('hogar-inicial', 'Mi hogar', CONCAT(DATE_FORMAT(UTC_TIMESTAMP(3), '%Y-%m-%dT%H:%i:%s.'), LPAD(MICROSECOND(UTC_TIMESTAMP(3)) DIV 1000, 3, '0'), 'Z'));

-- Sin las claves foráneas de Finance ---------------------------------------

ALTER TABLE purchase_adjustments DROP FOREIGN KEY purchase_adjustments_purchase_fk;

ALTER TABLE purchase_lines DROP FOREIGN KEY purchase_lines_purchase_fk;

ALTER TABLE purchases DROP FOREIGN KEY purchases_movement_fk;

ALTER TABLE movements DROP FOREIGN KEY movements_category_fk;

ALTER TABLE recurring_excluded_dates DROP FOREIGN KEY recurring_excluded_dates_rule_fk;

ALTER TABLE recurring_rules DROP FOREIGN KEY recurring_rules_category_fk;

ALTER TABLE categories DROP FOREIGN KEY categories_parent_fk;

-- household_id y las claves nuevas, tabla a tabla ---------------------------

ALTER TABLE categories ADD COLUMN household_id VARCHAR(100) NOT NULL DEFAULT 'hogar-inicial' FIRST;

ALTER TABLE categories ALTER COLUMN household_id DROP DEFAULT;

ALTER TABLE categories
  DROP PRIMARY KEY, ADD PRIMARY KEY (household_id, id),
  DROP INDEX categories_parent, ADD KEY categories_parent (household_id, parent_id);

ALTER TABLE recurring_rules ADD COLUMN household_id VARCHAR(100) NOT NULL DEFAULT 'hogar-inicial' FIRST;

ALTER TABLE recurring_rules ALTER COLUMN household_id DROP DEFAULT;

ALTER TABLE recurring_rules
  DROP PRIMARY KEY, ADD PRIMARY KEY (household_id, id),
  DROP INDEX recurring_rules_category, ADD KEY recurring_rules_category (household_id, category_id);

ALTER TABLE recurring_excluded_dates ADD COLUMN household_id VARCHAR(100) NOT NULL DEFAULT 'hogar-inicial' FIRST;

ALTER TABLE recurring_excluded_dates ALTER COLUMN household_id DROP DEFAULT;

ALTER TABLE recurring_excluded_dates DROP PRIMARY KEY, ADD PRIMARY KEY (household_id, rule_id, date);

ALTER TABLE movements ADD COLUMN household_id VARCHAR(100) NOT NULL DEFAULT 'hogar-inicial' FIRST;

ALTER TABLE movements ALTER COLUMN household_id DROP DEFAULT;

ALTER TABLE movements
  DROP PRIMARY KEY, ADD PRIMARY KEY (household_id, id),
  DROP INDEX movements_category, ADD KEY movements_category (household_id, category_id),
  DROP INDEX movements_recurring, ADD KEY movements_recurring (household_id, recurring_id),
  DROP INDEX movements_occurrence, ADD UNIQUE KEY movements_occurrence (household_id, recurring_id, occurrence_date);

ALTER TABLE meta ADD COLUMN household_id VARCHAR(100) NOT NULL DEFAULT 'hogar-inicial' FIRST;

ALTER TABLE meta ALTER COLUMN household_id DROP DEFAULT;

ALTER TABLE meta DROP PRIMARY KEY, ADD PRIMARY KEY (household_id, `key`);

ALTER TABLE purchases ADD COLUMN household_id VARCHAR(100) NOT NULL DEFAULT 'hogar-inicial' FIRST;

ALTER TABLE purchases ALTER COLUMN household_id DROP DEFAULT;

ALTER TABLE purchases
  DROP PRIMARY KEY, ADD PRIMARY KEY (household_id, movement_id),
  DROP INDEX purchases_import, ADD UNIQUE KEY purchases_import (household_id, import_id),
  DROP INDEX purchases_source, ADD UNIQUE KEY purchases_source (household_id, source_fingerprint);

ALTER TABLE purchase_lines ADD COLUMN household_id VARCHAR(100) NOT NULL DEFAULT 'hogar-inicial' FIRST;

ALTER TABLE purchase_lines ALTER COLUMN household_id DROP DEFAULT;

ALTER TABLE purchase_lines DROP PRIMARY KEY, ADD PRIMARY KEY (household_id, movement_id, position);

ALTER TABLE purchase_adjustments ADD COLUMN household_id VARCHAR(100) NOT NULL DEFAULT 'hogar-inicial' FIRST;

ALTER TABLE purchase_adjustments ALTER COLUMN household_id DROP DEFAULT;

ALTER TABLE purchase_adjustments DROP PRIMARY KEY, ADD PRIMARY KEY (household_id, movement_id, position);

-- Las claves foráneas compuestas, de las tablas padre a las hijas -----------

-- Las tablas de primer nivel apuntan a su hogar; las demás llegan a él por su
-- padre. Las acciones son las de antes: CASCADE donde lo había.
ALTER TABLE categories
  ADD CONSTRAINT categories_household_fk FOREIGN KEY (household_id) REFERENCES households (id),
  ADD CONSTRAINT categories_parent_fk FOREIGN KEY (household_id, parent_id) REFERENCES categories (household_id, id) ON DELETE CASCADE;

ALTER TABLE recurring_rules
  ADD CONSTRAINT recurring_rules_household_fk FOREIGN KEY (household_id) REFERENCES households (id),
  ADD CONSTRAINT recurring_rules_category_fk FOREIGN KEY (household_id, category_id) REFERENCES categories (household_id, id);

ALTER TABLE recurring_excluded_dates
  ADD CONSTRAINT recurring_excluded_dates_rule_fk FOREIGN KEY (household_id, rule_id) REFERENCES recurring_rules (household_id, id) ON DELETE CASCADE;

ALTER TABLE movements
  ADD CONSTRAINT movements_household_fk FOREIGN KEY (household_id) REFERENCES households (id),
  ADD CONSTRAINT movements_category_fk FOREIGN KEY (household_id, category_id) REFERENCES categories (household_id, id);

ALTER TABLE meta ADD CONSTRAINT meta_household_fk FOREIGN KEY (household_id) REFERENCES households (id);

ALTER TABLE purchases
  ADD CONSTRAINT purchases_movement_fk FOREIGN KEY (household_id, movement_id) REFERENCES movements (household_id, id) ON DELETE CASCADE;

ALTER TABLE purchase_lines
  ADD CONSTRAINT purchase_lines_purchase_fk FOREIGN KEY (household_id, movement_id) REFERENCES purchases (household_id, movement_id) ON DELETE CASCADE;

ALTER TABLE purchase_adjustments
  ADD CONSTRAINT purchase_adjustments_purchase_fk FOREIGN KEY (household_id, movement_id) REFERENCES purchases (household_id, movement_id) ON DELETE CASCADE;

-- Cuentas ----------------------------------------------------------------------

-- email es el correo de la cuenta, que se guarda ya normalizado, como
-- email_key (sin espacios y en minúsculas), único: «Ana@X.es » encuentra la
-- cuenta «ana@x.es». 254 es el máximo de una dirección de correo.
-- password_hash es el de ASP.NET Core Identity (Base64, holgado en 400) y
-- security_stamp cambia al cambiar la contraseña. email_confirmed (0/1, sin valor por defecto: cada INSERT lo
-- dice) es 1 si la cuenta demostró el correo, como quien entra con una
-- invitación que le llegó por correo. En la primera versión, un hogar por
-- usuario.
CREATE TABLE users (
  id              VARCHAR(100) NOT NULL,
  email           VARCHAR(254) NOT NULL,
  email_key       VARCHAR(254) NOT NULL,
  name            VARCHAR(80)  NOT NULL,
  password_hash   VARCHAR(400) NOT NULL,
  security_stamp  VARCHAR(64)  NOT NULL,
  email_confirmed TINYINT(1)   NOT NULL,
  household_id    VARCHAR(100) NOT NULL,
  role            VARCHAR(10)  NOT NULL,
  created_at      VARCHAR(40)  NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY users_email (email_key),
  KEY users_household (household_id),
  CONSTRAINT users_household_fk FOREIGN KEY (household_id) REFERENCES households (id),
  CONSTRAINT users_email_chk CHECK (email_key <> ''),
  CONSTRAINT users_email_confirmed_chk CHECK (email_confirmed IN (0, 1)),
  CONSTRAINT users_role_chk CHECK (role IN ('titular', 'miembro'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

-- Invitaciones (7 días) y enlaces de recuperación (1 hora), de un solo uso.
-- Solo se guarda el SHA-256 del token, en hexadecimal: nunca el token en
-- claro. household_id NULL es una invitación a un hogar nuevo; role es el que
-- tendrá quien la acepte (NULL en la recuperación). created_by queda NULL si
-- se borra a quien invitó. expires_at y used_at, en milisegundos.
CREATE TABLE account_tokens (
  token_hash   CHAR(64)     NOT NULL,
  purpose      VARCHAR(12)  NOT NULL,
  email_key    VARCHAR(254) NOT NULL,
  household_id VARCHAR(100) NULL,
  role         VARCHAR(10)  NULL,
  created_by   VARCHAR(100) NULL,
  created_at   VARCHAR(40)  NOT NULL,
  expires_at   BIGINT       NOT NULL,
  used_at      BIGINT       NULL,
  PRIMARY KEY (token_hash),
  KEY account_tokens_email (purpose, email_key),
  KEY account_tokens_household (household_id),
  KEY account_tokens_creator (created_by),
  CONSTRAINT account_tokens_household_fk FOREIGN KEY (household_id) REFERENCES households (id),
  CONSTRAINT account_tokens_creator_fk FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT account_tokens_hash_chk CHECK (CHAR_LENGTH(token_hash) = 64),
  CONSTRAINT account_tokens_purpose_chk CHECK (purpose IN ('invitacion', 'recuperacion')),
  CONSTRAINT account_tokens_role_chk CHECK (role IS NULL OR role IN ('titular', 'miembro'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

-- Las sesiones pasan de la memoria a MySQL: cerrar sesión, salir del hogar o
-- que te quiten corta el acceso al momento, y reiniciar no echa a nadie. Se
-- guarda el SHA-256 del token de la cookie cc_sesion. Borrar al usuario borra
-- sus sesiones. expires_at, en milisegundos.
CREATE TABLE sessions (
  token_hash   CHAR(64)     NOT NULL,
  user_id      VARCHAR(100) NOT NULL,
  household_id VARCHAR(100) NOT NULL,
  expires_at   BIGINT       NOT NULL,
  PRIMARY KEY (token_hash),
  KEY sessions_user (user_id),
  KEY sessions_household (household_id),
  CONSTRAINT sessions_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT sessions_household_fk FOREIGN KEY (household_id) REFERENCES households (id),
  CONSTRAINT sessions_hash_chk CHECK (CHAR_LENGTH(token_hash) = 64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
