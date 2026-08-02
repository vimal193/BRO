-- BRO · Migration 004: money movement between accounts
--
-- Sales and expenses already move money in and out of an account via their
-- payment mode. What was missing is movement that is not a sale or an expense:
--   deposit    cash from the shop paid into the bank
--   withdrawal cash taken out of the bank
--   capital_in family money added to the business
--   capital_out money returned to family
--
-- Balances are never stored. They are derived from an account's opening
-- balance plus everything that has moved since, so a corrected entry
-- corrects the balance automatically.

CREATE TABLE money_movements (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  move_date DATE NOT NULL,
  kind ENUM('deposit','withdrawal','capital_in','capital_out') NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  from_account_id INT UNSIGNED NULL,   -- NULL for capital_in (money enters from outside)
  to_account_id INT UNSIGNED NULL,     -- NULL for capital_out (money leaves the business)
  party VARCHAR(60) NULL,              -- who provided or received capital
  note VARCHAR(255) NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NULL,
  is_deleted TINYINT(1) NOT NULL DEFAULT 0,
  deleted_by INT UNSIGNED NULL,
  deleted_at DATETIME NULL,
  delete_reason VARCHAR(255) NULL,
  INDEX idx_mm_date (move_date),
  CONSTRAINT fk_mm_from FOREIGN KEY (from_account_id) REFERENCES accounts(id),
  CONSTRAINT fk_mm_to FOREIGN KEY (to_account_id) REFERENCES accounts(id),
  CONSTRAINT fk_mm_cby FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Opening balances are unset until go-live. A NULL opening_date means
-- "balance not established yet" and the app says so rather than showing
-- a number that would be wrong.
ALTER TABLE accounts
  MODIFY COLUMN opening_date DATE NULL,
  MODIFY COLUMN opening_balance DECIMAL(12,2) NULL;

UPDATE accounts SET opening_date = NULL, opening_balance = NULL;
