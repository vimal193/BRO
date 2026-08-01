-- BRO · Solai Aqua Farms · Migration 001: Phase 1 schema + seed data
-- Matches Design Document v1.0 Section 4

SET NAMES utf8mb4;

-- ── Users & masters ─────────────────────────────────────────
CREATE TABLE users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  phone VARCHAR(15) NOT NULL UNIQUE,
  pin_hash VARCHAR(255) NOT NULL,
  role ENUM('admin','staff') NOT NULL DEFAULT 'staff',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE accounts (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(60) NOT NULL,
  type ENUM('bank','cash','wallet') NOT NULL,
  opening_balance DECIMAL(12,2) NOT NULL DEFAULT 0,
  opening_date DATE NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE payment_modes (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(40) NOT NULL,
  account_id INT UNSIGNED NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  CONSTRAINT fk_pm_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE item_types (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(40) NOT NULL,
  display_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE expense_categories (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(40) NOT NULL,
  display_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE suppliers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  place VARCHAR(80) NULL,
  phone VARCHAR(15) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sup_user FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE supplier_aliases (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  supplier_id INT UNSIGNED NOT NULL,
  alias VARCHAR(100) NOT NULL UNIQUE,
  CONSTRAINT fk_sa_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ── Scans (created before expenses for FK) ──────────────────
CREATE TABLE scans (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  s3_key VARCHAR(255) NOT NULL,
  status ENUM('uploaded','extracted','confirmed','discarded') NOT NULL DEFAULT 'uploaded',
  extracted_json JSON NULL,
  uploaded_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  confirmed_at DATETIME NULL,
  CONSTRAINT fk_scan_user FOREIGN KEY (uploaded_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ── Transactions ────────────────────────────────────────────
CREATE TABLE sales (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  sale_date DATE NOT NULL,
  payment_mode_id INT UNSIGNED NOT NULL,
  total_amount DECIMAL(12,2) NOT NULL,
  note VARCHAR(255) NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NULL,
  is_deleted TINYINT(1) NOT NULL DEFAULT 0,
  deleted_by INT UNSIGNED NULL,
  deleted_at DATETIME NULL,
  delete_reason VARCHAR(255) NULL,
  INDEX idx_sales_date (sale_date),
  CONSTRAINT fk_sale_pm FOREIGN KEY (payment_mode_id) REFERENCES payment_modes(id),
  CONSTRAINT fk_sale_cby FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE sale_items (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  sale_id INT UNSIGNED NOT NULL,
  item_type_id INT UNSIGNED NOT NULL,
  item_id INT UNSIGNED NULL,
  amount DECIMAL(12,2) NOT NULL,
  CONSTRAINT fk_si_sale FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE,
  CONSTRAINT fk_si_type FOREIGN KEY (item_type_id) REFERENCES item_types(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE expenses (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  exp_date DATE NOT NULL,
  head VARCHAR(150) NOT NULL,
  expense_category_id INT UNSIGNED NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  payment_mode_id INT UNSIGNED NOT NULL,
  done_by VARCHAR(60) NULL,
  note VARCHAR(255) NULL,
  source ENUM('manual','scan','purchase') NOT NULL DEFAULT 'manual',
  scan_id INT UNSIGNED NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NULL,
  is_deleted TINYINT(1) NOT NULL DEFAULT 0,
  deleted_by INT UNSIGNED NULL,
  deleted_at DATETIME NULL,
  delete_reason VARCHAR(255) NULL,
  INDEX idx_exp_date (exp_date),
  CONSTRAINT fk_exp_cat FOREIGN KEY (expense_category_id) REFERENCES expense_categories(id),
  CONSTRAINT fk_exp_pm FOREIGN KEY (payment_mode_id) REFERENCES payment_modes(id),
  CONSTRAINT fk_exp_scan FOREIGN KEY (scan_id) REFERENCES scans(id),
  CONSTRAINT fk_exp_cby FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE funds (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  fund_date DATE NOT NULL,
  contributor VARCHAR(60) NOT NULL,
  direction ENUM('in','out') NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  account_id INT UNSIGNED NOT NULL,
  note VARCHAR(255) NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NULL,
  is_deleted TINYINT(1) NOT NULL DEFAULT 0,
  deleted_by INT UNSIGNED NULL,
  deleted_at DATETIME NULL,
  delete_reason VARCHAR(255) NULL,
  CONSTRAINT fk_fund_acct FOREIGN KEY (account_id) REFERENCES accounts(id),
  CONSTRAINT fk_fund_cby FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE account_reconciliations (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  account_id INT UNSIGNED NOT NULL,
  as_of_date DATE NOT NULL,
  actual_balance DECIMAL(12,2) NOT NULL,
  computed_balance DECIMAL(12,2) NOT NULL,
  difference DECIMAL(12,2) NOT NULL,
  noted_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_rec_acct FOREIGN KEY (account_id) REFERENCES accounts(id),
  CONSTRAINT fk_rec_user FOREIGN KEY (noted_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ── Audit ───────────────────────────────────────────────────
CREATE TABLE audit_log (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  entity VARCHAR(30) NOT NULL,
  entity_id INT UNSIGNED NOT NULL,
  action ENUM('create','update','delete','restore') NOT NULL,
  old_data JSON NULL,
  new_data JSON NULL,
  user_id INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_entity (entity, entity_id),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ── Seed data (from SAF.xlsx) ───────────────────────────────
INSERT INTO accounts (name, type, opening_balance, opening_date) VALUES
  ('Canara A/C', 'bank', 0.00, '2024-06-01'),
  ('Cash in Hand', 'cash', 0.00, '2024-06-01');

INSERT INTO payment_modes (name, account_id) VALUES
  ('UPI - GPay', 1),
  ('UPI - PhonePe', 1),
  ('Cash', 2);

INSERT INTO item_types (name, display_order) VALUES
  ('Fish', 1), ('Accessories', 2), ('Tank', 3), ('Food', 4), ('Plants', 5);

INSERT INTO expense_categories (name, display_order) VALUES
  ('Operations', 1), ('Shop Purchase', 2), ('Setup', 3), ('BUS', 4), ('Land Dev', 5);

INSERT INTO suppliers (name, place) VALUES
  ('Muthu Pandi Fish', 'Madurai'),
  ('Sea Star', NULL),
  ('Best Aquarium', NULL),
  ('Chinnasamy', NULL);
