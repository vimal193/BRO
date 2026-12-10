-- Preserve BRO access for accounts that exist at this migration checkpoint.
-- New accounts receive app access explicitly through the user scripts.
CREATE TABLE bro_user_access (
  user_id INT UNSIGNED PRIMARY KEY,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_bro_access_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO bro_user_access (user_id)
SELECT id FROM users;
