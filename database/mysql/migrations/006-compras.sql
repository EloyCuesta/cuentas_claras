-- Un ticket privado identifica un solo gasto. La fecha, el importe y la categoría
-- pertenecen al movimiento. No se convierte ningún ticket de la despensa compartida.
CREATE TABLE purchases (
  movement_id        VARCHAR(100) NOT NULL,
  import_id          VARCHAR(100) NOT NULL,
  source_fingerprint VARCHAR(64)  NOT NULL,
  store_name         VARCHAR(200) NOT NULL,
  PRIMARY KEY (movement_id),
  UNIQUE KEY purchases_import (import_id),
  UNIQUE KEY purchases_source (source_fingerprint),
  CONSTRAINT purchases_movement_fk FOREIGN KEY (movement_id) REFERENCES movements (id) ON DELETE CASCADE,
  CONSTRAINT purchases_import_chk CHECK (import_id <> ''),
  CONSTRAINT purchases_source_chk CHECK (CHAR_LENGTH(source_fingerprint) = 64),
  CONSTRAINT purchases_store_chk CHECK (store_name <> '')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
