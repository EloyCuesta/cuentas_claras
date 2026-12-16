-- El detalle privado de la compra: los artículos y los ajustes del ticket confirmado, en su orden, colgados del gasto.
-- Las compras existentes se conservan como solo la cabecera (sin líneas) y su revisión empieza en 0. Borrar el gasto
-- (o su compra) retira sus líneas y ajustes en cascada. Los CHECK son los de readDetail (shared/finance/backup.ts):
-- textos de 1 a 200, cantidad y contenido > 0 con 6 decimales, unidad conocida y descuento >= 0.
ALTER TABLE purchases ADD COLUMN revision INT NOT NULL DEFAULT 0;

ALTER TABLE purchases ADD CONSTRAINT purchases_revision_chk CHECK (revision >= 0);

CREATE TABLE purchase_lines (
  movement_id      VARCHAR(100)  NOT NULL,
  position         INT           NOT NULL,
  raw_name         VARCHAR(200)  NOT NULL,
  alias            VARCHAR(200)  NULL,
  quantity         DECIMAL(13,6) NOT NULL,
  unit             VARCHAR(3)    NOT NULL,
  content          DECIMAL(13,6) NULL,
  unit_price_cents BIGINT        NULL,
  amount_cents     BIGINT        NULL,
  discount_cents   BIGINT        NOT NULL,
  needs_review     TINYINT(1)    NOT NULL,
  PRIMARY KEY (movement_id, position),
  CONSTRAINT purchase_lines_purchase_fk FOREIGN KEY (movement_id) REFERENCES purchases (movement_id) ON DELETE CASCADE,
  CONSTRAINT purchase_lines_position_chk CHECK (position >= 0),
  CONSTRAINT purchase_lines_raw_name_chk CHECK (raw_name <> ''),
  CONSTRAINT purchase_lines_alias_chk CHECK (alias IS NULL OR alias <> ''),
  CONSTRAINT purchase_lines_quantity_chk CHECK (quantity > 0),
  CONSTRAINT purchase_lines_unit_chk CHECK (unit IN ('ud', 'kg', 'g', 'l', 'ml')),
  CONSTRAINT purchase_lines_content_chk CHECK (content IS NULL OR content > 0),
  CONSTRAINT purchase_lines_discount_chk CHECK (discount_cents >= 0),
  CONSTRAINT purchase_lines_review_chk CHECK (needs_review IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE purchase_adjustments (
  movement_id  VARCHAR(100) NOT NULL,
  position     INT          NOT NULL,
  label        VARCHAR(200) NOT NULL,
  amount_cents BIGINT       NULL,
  needs_review TINYINT(1)   NOT NULL,
  PRIMARY KEY (movement_id, position),
  CONSTRAINT purchase_adjustments_purchase_fk FOREIGN KEY (movement_id) REFERENCES purchases (movement_id) ON DELETE CASCADE,
  CONSTRAINT purchase_adjustments_position_chk CHECK (position >= 0),
  CONSTRAINT purchase_adjustments_label_chk CHECK (label <> ''),
  CONSTRAINT purchase_adjustments_review_chk CHECK (needs_review IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
