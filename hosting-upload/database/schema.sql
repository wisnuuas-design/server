-- ============================================================================
-- ROLL SERVER — MYSQL 8.0+ (InnoDB, UTC) MASS-SCALE SCHEMA & SEED
-- Target Hosting: https://mahika.mitraweb.it/serverol
-- Optimasi: CHAR(36) ASCII UUID, Composite Indexes, Financial Order Protection
-- ============================================================================
SET NAMES utf8mb4;
SET TIME_ZONE = '+00:00';

CREATE TABLE IF NOT EXISTS stores (
  store_id CHAR(36) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  store_code VARCHAR(12) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  store_name VARCHAR(120) NOT NULL,
  owner_phone VARCHAR(25) NOT NULL,
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  roll_balance INT UNSIGNED NOT NULL DEFAULT 15,
  reserve_roll_balance INT UNSIGNED NOT NULL DEFAULT 30,
  reserve_reset_at DATETIME NOT NULL,
  total_approved_orders INT UNSIGNED NOT NULL DEFAULT 0,
  ledger_version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  last_usage_at DATETIME NULL,
  last_activity_at DATETIME NOT NULL,
  unlimited_until DATETIME NULL,
  status ENUM('ACTIVE', 'SUSPENDED', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
  created_at DATETIME NOT NULL,
  PRIMARY KEY (store_id),
  UNIQUE KEY uq_stores_code (store_code),
  INDEX idx_retention_scan (status, total_approved_orders, last_usage_at, last_activity_at),
  INDEX idx_reserve_due (status, reserve_reset_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  store_id CHAR(36) CHARACTER SET ascii COLLATE ascii_general_ci NULL,
  name VARCHAR(100) NOT NULL,
  role ENUM('super_admin', 'store_admin', 'cashier') NOT NULL,
  email VARCHAR(150) NULL,
  password_hash VARCHAR(255) NULL,
  cashier_code VARCHAR(32) NULL,
  otp_code_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_general_ci NULL,
  otp_expires_at DATETIME NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_cashier_code (cashier_code),
  INDEX idx_users_store (store_id, role),
  CONSTRAINT fk_users_store FOREIGN KEY (store_id) REFERENCES stores(store_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_sessions (
  session_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  store_id CHAR(36) CHARACTER SET ascii COLLATE ascii_general_ci NULL,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  device_info VARCHAR(120) NOT NULL,
  ip_address VARCHAR(45) NULL,
  expires_at DATETIME NOT NULL,
  last_active_at DATETIME NOT NULL,
  PRIMARY KEY (session_id),
  UNIQUE KEY uq_session_token (token_hash),
  INDEX idx_sessions_expiry (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS roll_products (
  product_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  subtitle VARCHAR(150) NOT NULL,
  roll_amount INT UNSIGNED NOT NULL,
  bonus_rolls INT UNSIGNED NOT NULL DEFAULT 0,
  is_unlimited TINYINT(1) NOT NULL DEFAULT 0,
  duration_days INT UNSIGNED NOT NULL DEFAULT 0,
  price DECIMAL(12,2) NOT NULL,
  original_price DECIMAL(12,2) NULL,
  qris_image VARCHAR(255) NULL,
  qris_merchant_name VARCHAR(120) NULL,
  badge_text VARCHAR(40) NULL,
  is_featured TINYINT(1) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (product_id),
  INDEX idx_products_active (is_active, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS promos (
  promo_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(32) NOT NULL,
  discount_type ENUM('PERCENT', 'FIXED') NOT NULL,
  discount_value DECIMAL(12,2) NOT NULL,
  max_discount DECIMAL(12,2) NULL,
  min_purchase DECIMAL(12,2) NOT NULL DEFAULT 0,
  quota_limit INT UNSIGNED NOT NULL DEFAULT 0,
  used_count INT UNSIGNED NOT NULL DEFAULT 0,
  valid_until DATETIME NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (promo_id),
  UNIQUE KEY uq_promo_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS roll_orders (
  order_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_code VARCHAR(24) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  store_id CHAR(36) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  store_code_snapshot VARCHAR(12) NOT NULL,
  product_id INT UNSIGNED NOT NULL,
  promo_id INT UNSIGNED NULL,
  rolls_purchased INT UNSIGNED NOT NULL,
  bonus_rolls INT UNSIGNED NOT NULL DEFAULT 0,
  is_unlimited TINYINT(1) NOT NULL DEFAULT 0,
  duration_days INT UNSIGNED NOT NULL DEFAULT 0,
  subtotal DECIMAL(12,2) NOT NULL,
  discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  unique_code SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  final_amount DECIMAL(12,2) NOT NULL,
  payment_proof_path VARCHAR(255) NULL,
  proof_file_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_general_ci NULL,
  proof_phash CHAR(16) CHARACTER SET ascii COLLATE ascii_general_ci NULL,
  status ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
  admin_note VARCHAR(255) NULL,
  approved_by CHAR(36) CHARACTER SET ascii COLLATE ascii_general_ci NULL,
  approved_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (order_id),
  UNIQUE KEY uq_order_code (order_code),
  INDEX idx_orders_status_created (status, created_at),
  INDEX idx_orders_proof_sha (proof_file_hash),
  INDEX idx_orders_proof_phash (proof_phash),
  CONSTRAINT fk_orders_product FOREIGN KEY (product_id) REFERENCES roll_products(product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS roll_ledger (
  ledger_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  store_id CHAR(36) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  actor_user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_general_ci NULL,
  reference_uuid VARCHAR(64) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  wallet_type ENUM('MAIN', 'RESERVE') NOT NULL,
  type ENUM('TOPUP', 'USAGE', 'WELCOME_BONUS', 'RESERVE_RESET', 'ADMIN_ADJUSTMENT') NOT NULL,
  amount INT NOT NULL,
  balance_before INT UNSIGNED NOT NULL,
  balance_after INT UNSIGNED NOT NULL,
  note VARCHAR(255) NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (ledger_id),
  UNIQUE KEY uq_ledger_ref (reference_uuid),
  INDEX idx_ledger_store_time (store_id, created_at),
  INDEX idx_ledger_archival (type, created_at),
  CONSTRAINT fk_ledger_store FOREIGN KEY (store_id) REFERENCES stores(store_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS roll_monthly_summaries (
  summary_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  store_id CHAR(36) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  year_month CHAR(7) NOT NULL,
  total_tx_count INT UNSIGNED NOT NULL DEFAULT 0,
  main_rolls_used INT UNSIGNED NOT NULL DEFAULT 0,
  reserve_rolls_used INT UNSIGNED NOT NULL DEFAULT 0,
  rolls_topped_up INT UNSIGNED NOT NULL DEFAULT 0,
  archived_at DATETIME NOT NULL,
  PRIMARY KEY (summary_id),
  UNIQUE KEY uq_summary_store_month (store_id, year_month),
  CONSTRAINT fk_summary_store FOREIGN KEY (store_id) REFERENCES stores(store_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS system_settings (
  setting_key VARCHAR(64) NOT NULL,
  setting_value TEXT NOT NULL,
  PRIMARY KEY (setting_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  log_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  admin_id VARCHAR(36) NULL,
  action_type VARCHAR(50) NOT NULL,
  target_ref VARCHAR(64) NOT NULL,
  detail TEXT NOT NULL,
  ip_address VARCHAR(45) NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (log_id),
  INDEX idx_audit_time (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- DATA AWAL KATALOG PRODUK (KUOTA & UNLIMITED 1 BLN, 3 BLN, 5 BLN, 1 THN)
-- ============================================================================
INSERT IGNORE INTO roll_products (product_id, name, subtitle, roll_amount, bonus_rolls, is_unlimited, duration_days, price, original_price, qris_image, qris_merchant_name, badge_text, is_featured, sort_order, is_active) VALUES
(1, 'Paket Starter 250 Rol', 'Ideal untuk warung, kedai kopi & kios harian baru', 250, 25, 0, 0, 25000.00, 35000.00, '/src/assets/images/qris_starter_card_1797257795195.jpg', 'STARTER PAY', 'Hemat 28%', 0, 1, 1),
(2, 'Paket Bisnis 1.000 Rol', 'Paling laris untuk minimarket, apotek & resto ramai', 1000, 150, 0, 0, 85000.00, 120000.00, '/src/assets/images/qris_business_card_1797257795343.jpg', 'BISNIS OFFICIAL', 'Terlaris', 1, 2, 1),
(3, 'Paket Enterprise 5.000 Rol', 'Untuk jaringan multi-kasir & toko volume transaksi tinggi', 5000, 1000, 0, 0, 360000.00, 500000.00, '/src/assets/images/qris_enterprise_card_1797257797586.jpg', 'ENTERPRISE HUB', 'Bonus 1.000 Rol', 0, 3, 1),
(4, 'Paket Unlimited 1 Bulan', 'Transaksi POS tanpa batas rol selama 30 hari penuh per aktivasi', 0, 0, 1, 30, 149000.00, 200000.00, '/src/assets/images/qris_enterprise_card_1797257797586.jpg', 'UNLIMITED 1B', 'Unlimited 1 Bulan', 0, 4, 1),
(5, 'Paket Unlimited 3 Bulan', 'Bebas transaksi tanpa batas rol selama 90 hari berturut-turut', 0, 0, 1, 90, 399000.00, 447000.00, '/src/assets/images/qris_enterprise_card_1797257797586.jpg', 'UNLIMITED 3B', 'Hemat 11% · 3 Bln', 0, 5, 1),
(6, 'Paket Unlimited 5 Bulan', 'Operasional toko lancar tanpa batas rol selama 150 hari penuh', 0, 0, 1, 150, 625000.00, 745000.00, '/src/assets/images/qris_enterprise_card_1797257797586.jpg', 'UNLIMITED 5B', 'Hemat 16% · 5 Bln', 0, 6, 1),
(7, 'Paket Unlimited 1 Tahun', 'Solusi paling hemat bebas transaksi setahun penuh (365 hari)', 0, 0, 1, 365, 1290000.00, 1788000.00, '/src/assets/images/qris_enterprise_card_1797257797586.jpg', 'UNLIMITED 1TH', 'Paling Hemat · 1 Thn', 1, 7, 1);

INSERT IGNORE INTO promos (promo_id, code, discount_type, discount_value, max_discount, min_purchase, quota_limit, used_count, valid_until, is_active) VALUES
(1, 'ROLL10', 'PERCENT', 10.00, 50000.00, 25000.00, 500, 0, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 365 DAY), 1),
(2, 'HEMAT15K', 'FIXED', 15000.00, NULL, 80000.00, 200, 0, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 365 DAY), 1);

INSERT IGNORE INTO users (user_id, store_id, name, role, email, password_hash, is_active, created_at) VALUES
('22222222-2222-4222-8222-222222222200', NULL, 'Super Admin', 'super_admin', 'admin@mahika.id', 'pbkdf2_sha256:100000:33d678c1627654392eac44c949e5a6d1:cfd3b81ad42d332f65b18e99ec8e1147cc5dc345602e5c71f160f08760d57530', 1, UTC_TIMESTAMP());

INSERT IGNORE INTO system_settings (setting_key, setting_value) VALUES
('instant_welcome_rolls', '15'),
('verified_bonus_rolls', '35'),
('reserve_rolls_amount', '30'),
('reserve_cycle_months', '3'),
('passive_retention_days', '365'),
('ledger_retention_days', '180'),
('max_offline_rolls', '25'),
('unique_code_min', '1'),
('unique_code_max', '499'),
('fallback_qris_image', '/src/assets/images/qris_business_card_1797257795343.jpg'),
('fallback_qris_merchant', 'CENTRAL MERCHANT'),
('whatsapp_admin_number', '6281234567890'),
('client_api_key', 'ksrk_live_change_me_in_admin'),
('allowed_cors_origins', 'https://mahika.mitraweb.it'),
('hosting_base_url', 'https://mahika.mitraweb.it/serverol'),
('maintenance_mode', '0');
