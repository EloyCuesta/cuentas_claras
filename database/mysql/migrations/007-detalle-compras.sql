-- Cada ticket conserva su propia revisión. Las compras anteriores siguen sin detalle.
ALTER TABLE purchases
    ADD COLUMN detail_json MEDIUMTEXT NULL,
    ADD COLUMN revision INT UNSIGNED NOT NULL DEFAULT 0,
    ADD CONSTRAINT purchases_valid_detail CHECK (detail_json IS NULL OR JSON_VALID(detail_json));
