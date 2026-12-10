-- Temple management: separate records in the existing BRO database.
-- Only users is shared, for login identity. No BRO business tables are changed.
-- Access is granted explicitly later; existing users are not enrolled automatically.

SET NAMES utf8mb4;

CREATE TABLE temple_user_access (
  user_id INT UNSIGNED PRIMARY KEY,
  role ENUM('admin','manager') NOT NULL DEFAULT 'manager',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_temple_access_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE temple_expense_types (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  display_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NULL,
  CONSTRAINT fk_temple_type_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_temple_type_updater FOREIGN KEY (updated_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE temple_expense_categories (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  display_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NULL,
  CONSTRAINT fk_temple_category_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_temple_category_updater FOREIGN KEY (updated_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Payment modes are independent of BRO's payment modes and farm bank accounts.
CREATE TABLE temple_payment_modes (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(40) NOT NULL UNIQUE,
  display_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NULL,
  CONSTRAINT fk_temple_pm_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_temple_pm_updater FOREIGN KEY (updated_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE temple_contributors (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  phone VARCHAR(15) NULL,
  address VARCHAR(255) NULL,
  monthly_commitment DECIMAL(12,2) NULL,
  commitment_start_month DATE NULL,
  note VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NULL,
  INDEX idx_temple_contributor_name (name),
  CONSTRAINT fk_temple_contributor_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_temple_contributor_updater FOREIGN KEY (updated_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE temple_employees (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  designation VARCHAR(80) NULL,
  phone VARCHAR(15) NULL,
  monthly_salary DECIMAL(12,2) NOT NULL DEFAULT 0,
  joined_on DATE NULL,
  left_on DATE NULL,
  note VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NULL,
  INDEX idx_temple_employee_name (name),
  CONSTRAINT fk_temple_employee_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_temple_employee_updater FOREIGN KEY (updated_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Each occurrence is an event, e.g. Pournami December 2026 or Annual Celebration 2027.
CREATE TABLE temple_events (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  expense_category_id INT UNSIGNED NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  budget DECIMAL(12,2) NULL,
  note VARCHAR(255) NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NULL,
  is_deleted TINYINT(1) NOT NULL DEFAULT 0,
  deleted_by INT UNSIGNED NULL,
  deleted_at DATETIME NULL,
  delete_reason VARCHAR(255) NULL,
  UNIQUE KEY uq_temple_event_category (id, expense_category_id),
  INDEX idx_temple_event_dates (is_deleted, start_date, end_date),
  CONSTRAINT fk_temple_event_category FOREIGN KEY (expense_category_id) REFERENCES temple_expense_categories(id),
  CONSTRAINT fk_temple_event_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_temple_event_updater FOREIGN KEY (updated_by) REFERENCES users(id),
  CONSTRAINT fk_temple_event_deleter FOREIGN KEY (deleted_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Month fields use the first day of the applicable month, independently of payment date.
-- Multiple receipts per contributor/month are allowed for partial or advance payments.
CREATE TABLE temple_contributions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  contributor_id INT UNSIGNED NOT NULL,
  received_date DATE NOT NULL,
  kind ENUM('monthly','donation') NOT NULL DEFAULT 'monthly',
  contribution_month DATE NULL,
  amount DECIMAL(12,2) NOT NULL,
  payment_mode_id INT UNSIGNED NOT NULL,
  event_id INT UNSIGNED NULL,
  reference VARCHAR(100) NULL,
  note VARCHAR(255) NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NULL,
  is_deleted TINYINT(1) NOT NULL DEFAULT 0,
  deleted_by INT UNSIGNED NULL,
  deleted_at DATETIME NULL,
  delete_reason VARCHAR(255) NULL,
  INDEX idx_temple_receipt_date (is_deleted, received_date),
  INDEX idx_temple_contributor_month (contributor_id, contribution_month, is_deleted),
  CONSTRAINT fk_temple_receipt_contributor FOREIGN KEY (contributor_id) REFERENCES temple_contributors(id),
  CONSTRAINT fk_temple_receipt_pm FOREIGN KEY (payment_mode_id) REFERENCES temple_payment_modes(id),
  CONSTRAINT fk_temple_receipt_event FOREIGN KEY (event_id) REFERENCES temple_events(id),
  CONSTRAINT fk_temple_receipt_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_temple_receipt_updater FOREIGN KEY (updated_by) REFERENCES users(id),
  CONSTRAINT fk_temple_receipt_deleter FOREIGN KEY (deleted_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE temple_expenses (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  exp_date DATE NOT NULL,
  expense_type_id INT UNSIGNED NOT NULL,
  expense_category_id INT UNSIGNED NOT NULL,
  head VARCHAR(150) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  payment_mode_id INT UNSIGNED NOT NULL,
  employee_id INT UNSIGNED NULL,
  expense_month DATE NULL,
  event_id INT UNSIGNED NULL,
  payee VARCHAR(100) NULL,
  reference VARCHAR(100) NULL,
  note VARCHAR(255) NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME NULL,
  is_deleted TINYINT(1) NOT NULL DEFAULT 0,
  deleted_by INT UNSIGNED NULL,
  deleted_at DATETIME NULL,
  delete_reason VARCHAR(255) NULL,
  INDEX idx_temple_expense_date (is_deleted, exp_date),
  INDEX idx_temple_expense_category_date (expense_category_id, is_deleted, exp_date),
  INDEX idx_temple_expense_type_date (expense_type_id, is_deleted, exp_date),
  INDEX idx_temple_employee_month (employee_id, expense_month, is_deleted),
  CONSTRAINT fk_temple_expense_type FOREIGN KEY (expense_type_id) REFERENCES temple_expense_types(id),
  CONSTRAINT fk_temple_expense_category FOREIGN KEY (expense_category_id) REFERENCES temple_expense_categories(id),
  CONSTRAINT fk_temple_expense_pm FOREIGN KEY (payment_mode_id) REFERENCES temple_payment_modes(id),
  CONSTRAINT fk_temple_expense_employee FOREIGN KEY (employee_id) REFERENCES temple_employees(id),
  -- When an event is selected, its category must match the expense category.
  CONSTRAINT fk_temple_expense_event FOREIGN KEY (event_id, expense_category_id)
    REFERENCES temple_events(id, expense_category_id),
  CONSTRAINT fk_temple_expense_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_temple_expense_updater FOREIGN KEY (updated_by) REFERENCES users(id),
  CONSTRAINT fk_temple_expense_deleter FOREIGN KEY (deleted_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE temple_audit_log (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  entity VARCHAR(40) NOT NULL,
  entity_id INT UNSIGNED NOT NULL,
  action ENUM('create','update','delete','restore') NOT NULL,
  old_data JSON NULL,
  new_data JSON NULL,
  user_id INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_temple_audit_entity (entity, entity_id),
  CONSTRAINT fk_temple_audit_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO temple_expense_types (name, display_order) VALUES
  ('Flower', 1), ('Oil', 2), ('Salary', 3), ('Electricity', 4),
  ('Cleaning', 5), ('Provisions', 6), ('Other', 99);

INSERT INTO temple_expense_categories (name, display_order) VALUES
  ('Daily Pooja', 1), ('Weekly', 2), ('Pournami', 3),
  ('Annual Celebration', 4), ('Deepavali', 5), ('General Maintenance', 6);

INSERT INTO temple_payment_modes (name, display_order) VALUES
  ('Cash', 1), ('UPI', 2), ('Bank Transfer', 3);
