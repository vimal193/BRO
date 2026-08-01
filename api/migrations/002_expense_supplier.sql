-- BRO · Migration 002: link expenses to suppliers (optional on every category)

ALTER TABLE expenses
  ADD COLUMN supplier_id INT UNSIGNED NULL AFTER payment_mode_id,
  ADD CONSTRAINT fk_exp_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id);

CREATE INDEX idx_exp_supplier ON expenses (supplier_id);
