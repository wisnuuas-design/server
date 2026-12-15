import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

export interface HostingFileEntry {
  path: string;
  description: string;
  content: string;
}

export interface ArchiveFileEntry {
  path: string;
  content: string | Buffer;
}

export function getPhpMysqlHostingFiles(baseUrl: string): HostingFileEntry[] {
  const cleanBase = (baseUrl || 'https://mahika.mitraweb.it/serverol').replace(/\/+$/, '');
  let subPath = '/serverol';
  try {
    const parsed = new URL(cleanBase);
    const p = parsed.pathname.replace(/\/+$/, '');
    subPath = p || '/';
  } catch {
    subPath = '/serverol';
  }
  const rewriteBase = subPath === '/' ? '/' : `${subPath}/`;
  const folderName = subPath === '/' ? 'public_html' : `public_html${subPath}`;

  const schemaSql = `-- ============================================================================
-- ROLL SERVER — MYSQL 8.0+ (InnoDB, UTC) MASS-SCALE SCHEMA & SEED
-- Target Hosting: ${cleanBase}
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
('hosting_base_url', '${cleanBase}'),
('maintenance_mode', '0');
`;

  const databasePhp = `<?php
declare(strict_types=1);

// Simpan file ini di LUAR public_html (serverol_private/config/database.php)
// atau di dalam public_html/serverol/private/config/database.php (terproteksi .htaccess)
// WAJIB sesuaikan kredensial MySQL & secret acak sebelum digunakan di produksi!

if (!defined('ROLL_HMAC_SECRET')) {
    define('ROLL_HMAC_SECRET', getenv('HMAC_OFFLINE_SECRET') ?: 'GANTI_DENGAN_64_KARAKTER_ACAK_OFFLINE_SECRET');
}
if (!defined('ROLL_SESSION_SECRET')) {
    define('ROLL_SESSION_SECRET', getenv('SESSION_SECRET') ?: 'GANTI_DENGAN_64_KARAKTER_ACAK_SESSION_SECRET');
}

function roll_db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $host = getenv('DB_HOST') ?: '127.0.0.1';
    $name = getenv('DB_NAME') ?: 'NAMA_DATABASE_MYSQL_ANDA';
    $user = getenv('DB_USER') ?: 'USERNAME_MYSQL_ANDA';
    $pass = getenv('DB_PASS') ?: 'PASSWORD_MYSQL_ANDA';

    $dsn = "mysql:host={$host};dbname={$name};charset=utf8mb4";
    $pdo = new PDO($dsn, $user, $pass, [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
        PDO::ATTR_TIMEOUT            => 3,
    ]);
    $pdo->exec("SET time_zone = '+00:00'");
    return $pdo;
}
`;

  const rootHtaccess = `# Roll Server — Konfigurasi Apache Subfolder (${rewriteBase})
Options -Indexes
RewriteEngine On
RewriteBase ${rewriteBase}

# Teruskan header Authorization ke PHP (aman untuk CGI/FastCGI/LiteSpeed)
SetEnvIf Authorization "(.*)" HTTP_AUTHORIZATION=$1

# Kompresi GZIP
<IfModule mod_deflate.c>
  AddOutputFilterByType DEFLATE application/json text/html text/plain text/css application/javascript image/svg+xml application/font-woff2
</IfModule>

# Browser Caching Aset Statis (Loading Cepat)
<IfModule mod_expires.c>
  ExpiresActive On
  ExpiresByType text/html "access plus 0 seconds"
  ExpiresByType text/css "access plus 1 year"
  ExpiresByType application/javascript "access plus 1 year"
  ExpiresByType image/jpeg "access plus 1 month"
  ExpiresByType image/png "access plus 1 month"
  ExpiresByType image/webp "access plus 1 month"
  ExpiresByType image/svg+xml "access plus 1 month"
</IfModule>

<IfModule mod_headers.c>
  Header set Connection keep-alive
  Header always set X-Content-Type-Options "nosniff"
  <FilesMatch "^index\\.html$">
    Header set Cache-Control "no-cache, no-store, must-revalidate"
  </FilesMatch>
  <FilesMatch "\\.(js|css|woff2)$">
    Header set Cache-Control "public, max-age=31536000, immutable"
  </FilesMatch>
</IfModule>

# API v1 Client POS (Zero session_start)
RewriteRule ^api/v1/rolls/sync$ api/v1/rolls_sync.php [L,QSA]
RewriteRule ^api/v1/rolls/consume$ api/v1/rolls_consume.php [L,QSA]
RewriteRule ^api/v1/rolls/sync-batch$ api/v1/rolls_sync_batch.php [L,QSA]
RewriteRule ^api/v1/auth/register$ api/v1/auth_register.php [L,QSA]
RewriteRule ^api/v1/auth/verify-otp$ api/v1/auth_verify_otp.php [L,QSA]
RewriteRule ^api/v1/auth/login$ api/v1/auth_login.php [L,QSA]

# API Storefront & Admin Command Center
RewriteRule ^api/storefront/(.*)$ api/storefront/index.php?route=$1 [L,QSA]
RewriteRule ^api/admin/(.*)$ api/admin/index.php?route=$1 [L,QSA]

# SPA Fallback ke index.html
RewriteCond %{REQUEST_FILENAME} !-f
RewriteCond %{REQUEST_FILENAME} !-d
RewriteRule . index.html [L]
`;

  const uploadsHtaccess = `# Blokir eksekusi PHP & CGI di dalam folder uploads/
<IfModule mod_php.c>
  php_flag engine off
</IfModule>
RemoveHandler .php .phtml .php3 .php4 .php5 .php7 .php8 .phar
RemoveType .php .phtml .php3 .php4 .php5 .php7 .php8 .phar
Options -ExecCGI -Indexes
<FilesMatch "\\.(php|phtml|phar|cgi|pl|py|sh)$">
  Require all denied
</FilesMatch>
`;

  const privateHtaccess = `# Proteksi penuh folder konfigurasi private jika diletakkan di dalam public_html/serverol/private
Require all denied
`;

  const bootstrapPhp = `<?php
declare(strict_types=1);

// ZERO session_start() untuk mencegah file session lock!
// Otomatis mencari config/database.php di luar public_html/ atau di private/
$candidates = [
    dirname(__DIR__, 4) . '/serverol_private/config/database.php',
    dirname(__DIR__, 3) . '/serverol_private/config/database.php',
    dirname(__DIR__, 3) . '/config/database.php',
    dirname(__DIR__, 2) . '/private/config/database.php',
];
$loadedConfig = false;
foreach ($candidates as $cfg) {
    if (is_file($cfg)) {
        require_once $cfg;
        $loadedConfig = true;
        break;
    }
}
if (!$loadedConfig) {
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'DATABASE_CONFIG_NOT_FOUND']);
    exit;
}

if (!headers_sent()) {
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
}

function json_response(int $status, array $data): never
{
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function get_json_body(): array
{
    $raw = file_get_contents('php://input');
    if (!$raw) return [];
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function get_bearer_token(): ?string
{
    $hdr = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (preg_match('/^Bearer\\s+([a-f0-9]{64})$/i', trim((string)$hdr), $m)) {
        return $m[1];
    }
    return null;
}

function gen_uuid_v4(): string
{
    return sprintf(
        '%04x%04x-%04x-%04x-%04x-%04x%04x%04x',
        random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff),
        random_int(0, 0x0fff) | 0x4000, random_int(0, 0x3fff) | 0x8000,
        random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff)
    );
}

function format_wib(?string $utcDatetime): ?string
{
    if (!$utcDatetime) return null;
    try {
        $dt = new DateTimeImmutable($utcDatetime, new DateTimeZone('UTC'));
        $wib = $dt->setTimezone(new DateTimeZone('Asia/Jakarta'));
        return $wib->format('d M Y H:i') . ' WIB';
    } catch (Throwable $e) {
        return $utcDatetime;
    }
}

function mask_store_name(string $name): string
{
    $words = preg_split('/\\s+/', trim($name)) ?: [];
    $out = [];
    foreach ($words as $w) {
        $len = mb_strlen($w);
        $out[] = $len <= 2 ? $w : mb_substr($w, 0, 2) . str_repeat('*', min(5, $len - 2));
    }
    return implode(' ', $out);
}

function get_settings_map(PDO $pdo): array
{
    $rows = $pdo->query("SELECT setting_key, setting_value FROM system_settings")->fetchAll();
    $map = [];
    foreach ($rows as $r) {
        $map[$r['setting_key']] = $r['setting_value'];
    }
    return $map;
}

function sign_offline_allowance(string $storeId, int $maxOffline, int $ledgerVer, string $expiresUtc): array
{
    $canonical = "{$storeId}|{$maxOffline}|{$ledgerVer}|{$expiresUtc}";
    $sig = hash_hmac('sha256', $canonical, ROLL_HMAC_SECRET);
    return [
        'store_id'          => $storeId,
        'max_offline_rolls' => $maxOffline,
        'ledger_version'    => $ledgerVer,
        'expires_at'        => $expiresUtc,
        'signature'         => $sig,
    ];
}

function verify_admin_password(string $pass, string $stored): bool
{
    if ($stored === '') return false;
    if (str_starts_with($stored, 'pbkdf2_sha256:')) {
        $parts = explode(':', $stored);
        if (count($parts) !== 4) return false;
        $iter = max(1, (int)$parts[1]);
        $salt = $parts[2];
        $expected = $parts[3];
        $calc = hash_pbkdf2('sha256', $pass, $salt, $iter, 32);
        return hash_equals($expected, $calc);
    }
    return password_verify($pass, $stored);
}

function is_unlimited_active(array $store): bool
{
    if (empty($store['unlimited_until'])) {
        return false;
    }
    return (string)$store['unlimited_until'] > gmdate('Y-m-d H:i:s');
}

function lazy_reset_reserve_if_due(PDO $pdo, array &$store): void
{
    $now = gmdate('Y-m-d H:i:s');
    if ($store['status'] !== 'ACTIVE' || $store['reserve_reset_at'] > $now) {
        return;
    }

    $target = 30;
    $months = 3;
    $nextReset = gmdate('Y-m-d H:i:s', strtotime($store['reserve_reset_at'] . " +{$months} months"));
    while ($nextReset <= $now) {
        $nextReset = gmdate('Y-m-d H:i:s', strtotime($nextReset . " +{$months} months"));
    }

    $before = (int)$store['reserve_roll_balance'];
    $pdo->prepare(
        "UPDATE stores SET reserve_roll_balance = ?, reserve_reset_at = ?, ledger_version = ledger_version + 1 WHERE store_id = ?"
    )->execute([$target, $nextReset, $store['store_id']]);

    $pdo->prepare(
        "INSERT INTO roll_ledger (store_id, reference_uuid, wallet_type, type, amount, balance_before, balance_after, note, created_at)
         VALUES (?, ?, 'RESERVE', 'RESERVE_RESET', ?, ?, ?, ?, ?)"
    )->execute([
        $store['store_id'],
        'reserve-reset-' . $store['store_code'] . '-' . time(),
        $target - $before,
        $before,
        $target,
        "Reset otomatis {$months} bulanan Rol Cadangan kembali ke {$target}",
        $now,
    ]);

    $store['reserve_roll_balance'] = $target;
    $store['reserve_reset_at'] = $nextReset;
    $store['ledger_version'] = (int)$store['ledger_version'] + 1;
}

function authenticate_client(PDO $pdo): array
{
    $token = get_bearer_token();
    if (!$token) {
        json_response(401, ['error' => 'MISSING_BEARER_TOKEN']);
    }
    $hash = hash_hmac('sha256', $token, ROLL_SESSION_SECRET);
    $stmt = $pdo->prepare(
        "SELECT s.*, u.user_id, u.role, u.name AS user_name
         FROM user_sessions us
         JOIN users u ON u.user_id = us.user_id
         JOIN stores s ON s.store_id = us.store_id
         WHERE us.token_hash = ? AND us.expires_at > UTC_TIMESTAMP() AND u.is_active = 1
         LIMIT 1"
    );
    $stmt->execute([$hash]);
    $row = $stmt->fetch();
    if (!$row) {
        json_response(401, ['error' => 'INVALID_OR_EXPIRED_SESSION']);
    }
    return $row;
}

function authenticate_super_admin(PDO $pdo): array
{
    $token = get_bearer_token();
    if (!$token) {
        json_response(401, ['error' => 'ADMIN_AUTH_REQUIRED']);
    }
    $hash = hash_hmac('sha256', $token, ROLL_SESSION_SECRET);
    $stmt = $pdo->prepare(
        "SELECT u.* FROM user_sessions us
         JOIN users u ON u.user_id = us.user_id
         WHERE us.token_hash = ? AND us.expires_at > UTC_TIMESTAMP() AND u.role = 'super_admin' AND u.is_active = 1
         LIMIT 1"
    );
    $stmt->execute([$hash]);
    $admin = $stmt->fetch();
    if (!$admin) {
        json_response(401, ['error' => 'SESSION_EXPIRED_OR_INVALID']);
    }
    return $admin;
}

function detect_image_ext(string $bytes): ?string
{
    if (strlen($bytes) < 12) return null;
    if (substr($bytes, 0, 3) === "\\xFF\\xD8\\xFF") return 'jpg';
    if (substr($bytes, 0, 4) === "\\x89PNG") return 'png';
    if (substr($bytes, 0, 4) === 'RIFF' && substr($bytes, 8, 4) === 'WEBP') return 'webp';
    return null;
}

function compute_phash_hex(string $bytes): string
{
    if (!function_exists('imagecreatefromstring')) {
        return substr(hash('sha256', $bytes), 0, 16);
    }
    $img = @imagecreatefromstring($bytes);
    if (!$img) {
        return substr(hash('sha256', $bytes), 0, 16);
    }
    $small = imagecreatetruecolor(8, 8);
    imagecopyresampled($small, $img, 0, 0, 0, 0, 8, 8, imagesx($img), imagesy($img));
    $grays = [];
    $sum = 0.0;
    for ($y = 0; $y < 8; $y++) {
        for ($x = 0; $x < 8; $x++) {
            $rgb = imagecolorat($small, $x, $y);
            $r = ($rgb >> 16) & 0xFF;
            $g = ($rgb >> 8) & 0xFF;
            $b = $rgb & 0xFF;
            $l = 0.299 * $r + 0.587 * $g + 0.114 * $b;
            $grays[] = $l;
            $sum += $l;
        }
    }
    imagedestroy($small);
    imagedestroy($img);
    $avg = $sum / 64.0;
    $bits = '';
    foreach ($grays as $v) {
        $bits .= ($v >= $avg) ? '1' : '0';
    }
    $hex = '';
    for ($i = 0; $i < 64; $i += 4) {
        $hex .= dechex((int)bindec(substr($bits, $i, 4)));
    }
    return $hex;
}

function phash_similarity_pct(?string $h1, ?string $h2): int
{
    if (!$h1 || !$h2 || strlen($h1) !== 16 || strlen($h2) !== 16) return 0;
    $diff = 0;
    for ($i = 0; $i < 16; $i++) {
        $xor = hexdec($h1[$i]) ^ hexdec($h2[$i]);
        while ($xor > 0) {
            $diff += ($xor & 1);
            $xor >>= 1;
        }
    }
    return (int)round(((64 - $diff) / 64) * 100);
}
`;

  const rollsSyncPhp = `<?php
declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';

$pdo = roll_db();
$clientVer = isset($_GET['v']) ? (int)$_GET['v'] : 0;

$pdo->beginTransaction();
$store = authenticate_client($pdo);
lazy_reset_reserve_if_due($pdo, $store);
$pdo->commit();

$serverVer = (int)$store['ledger_version'];
$unlimitedActive = is_unlimited_active($store);
$total = (int)$store['roll_balance'] + (int)$store['reserve_roll_balance'];
$maxOffline = $store['status'] === 'ACTIVE' ? ($unlimitedActive ? 25 : min($total, 25)) : 0;
$expiresUtc = gmdate('Y-m-d\\TH:i:s\\Z', time() + 7 * 86400);

json_response(200, [
    'changed'              => $clientVer !== $serverVer,
    'store_code'           => $store['store_code'],
    'roll_balance'         => (int)$store['roll_balance'],
    'reserve_roll_balance' => (int)$store['reserve_roll_balance'],
    'reserve_reset_at'     => $store['reserve_reset_at'],
    'unlimited_active'     => $unlimitedActive,
    'unlimited_until'      => $store['unlimited_until'] ?? null,
    'ledger_version'       => $serverVer,
    'offline_allowance'    => sign_offline_allowance($store['store_id'], $maxOffline, $serverVer, $expiresUtc),
]);
`;

  const rollsConsumePhp = `<?php
declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';

$body = get_json_body();
$refUuid = trim((string)($body['reference_uuid'] ?? ''));
$note = substr(trim((string)($body['note'] ?? 'Transaksi POS')), 0, 250);
if ($refUuid === '') {
    json_response(400, ['error' => 'REFERENCE_UUID_REQUIRED']);
}

$pdo = roll_db();
$pdo->beginTransaction();

try {
    $ctx = authenticate_client($pdo);
    $lock = $pdo->prepare("SELECT * FROM stores WHERE store_id = ? FOR UPDATE");
    $lock->execute([$ctx['store_id']]);
    $store = $lock->fetch();
    if (!$store || $store['status'] !== 'ACTIVE') {
        $pdo->rollBack();
        json_response(403, ['error' => 'STORE_NOT_ACTIVE']);
    }

    lazy_reset_reserve_if_due($pdo, $store);
    $unlimitedActive = is_unlimited_active($store);

    $dup = $pdo->prepare("SELECT ledger_id FROM roll_ledger WHERE reference_uuid = ? LIMIT 1");
    $dup->execute([$refUuid]);
    if ($dup->fetch()) {
        $pdo->commit();
        $total = (int)$store['roll_balance'] + (int)$store['reserve_roll_balance'];
        $maxOffline = $unlimitedActive ? 25 : min($total, 25);
        $expiresUtc = gmdate('Y-m-d\\TH:i:s\\Z', time() + 7 * 86400);
        json_response(200, [
            'idempotent'           => true,
            'roll_balance'         => (int)$store['roll_balance'],
            'reserve_roll_balance' => (int)$store['reserve_roll_balance'],
            'unlimited_active'     => $unlimitedActive,
            'unlimited_until'      => $store['unlimited_until'] ?? null,
            'ledger_version'       => (int)$store['ledger_version'],
            'offline_allowance'    => sign_offline_allowance($store['store_id'], $maxOffline, (int)$store['ledger_version'], $expiresUtc),
        ]);
    }

    $walletType = 'MAIN';
    $deductedFrom = null;
    $amountDelta = -1;
    $before = 0;
    $after = 0;
    if ($unlimitedActive) {
        $deductedFrom = 'UNLIMITED';
        $amountDelta = 0;
        $before = (int)$store['roll_balance'];
        $after = $before;
        $pdo->prepare("UPDATE stores SET ledger_version = ledger_version + 1, last_usage_at = UTC_TIMESTAMP(), last_activity_at = UTC_TIMESTAMP() WHERE store_id = ?")
            ->execute([$store['store_id']]);
    } elseif ((int)$store['roll_balance'] > 0) {
        $walletType = 'MAIN';
        $deductedFrom = 'MAIN';
        $before = (int)$store['roll_balance'];
        $after = $before - 1;
        $pdo->prepare("UPDATE stores SET roll_balance = ?, ledger_version = ledger_version + 1, last_usage_at = UTC_TIMESTAMP(), last_activity_at = UTC_TIMESTAMP() WHERE store_id = ?")
            ->execute([$after, $store['store_id']]);
        $store['roll_balance'] = $after;
    } elseif ((int)$store['reserve_roll_balance'] > 0) {
        $walletType = 'RESERVE';
        $deductedFrom = 'RESERVE';
        $before = (int)$store['reserve_roll_balance'];
        $after = $before - 1;
        $pdo->prepare("UPDATE stores SET reserve_roll_balance = ?, ledger_version = ledger_version + 1, last_usage_at = UTC_TIMESTAMP(), last_activity_at = UTC_TIMESTAMP() WHERE store_id = ?")
            ->execute([$after, $store['store_id']]);
        $store['reserve_roll_balance'] = $after;
    } else {
        $pdo->rollBack();
        json_response(402, ['error' => 'INSUFFICIENT_ROLLS']);
    }

    $pdo->prepare(
        "INSERT INTO roll_ledger (store_id, actor_user_id, reference_uuid, wallet_type, type, amount, balance_before, balance_after, note, created_at)
         VALUES (?, ?, ?, ?, 'USAGE', ?, ?, ?, ?, UTC_TIMESTAMP())"
    )->execute([$store['store_id'], $ctx['user_id'], $refUuid, $walletType, $amountDelta, $before, $after, $unlimitedActive ? 'Unlimited Pass: ' . $note : $note]);

    $newVer = (int)$store['ledger_version'] + 1;
    $pdo->commit();

    $total = (int)$store['roll_balance'] + (int)$store['reserve_roll_balance'];
    $maxOffline = $unlimitedActive ? 25 : min($total, 25);
    $expiresUtc = gmdate('Y-m-d\\TH:i:s\\Z', time() + 7 * 86400);

    json_response(200, [
        'deducted_from'        => $deductedFrom,
        'roll_balance'         => (int)$store['roll_balance'],
        'reserve_roll_balance' => (int)$store['reserve_roll_balance'],
        'unlimited_active'     => $unlimitedActive,
        'unlimited_until'      => $store['unlimited_until'] ?? null,
        'ledger_version'       => $newVer,
        'offline_allowance'    => sign_offline_allowance($store['store_id'], $maxOffline, $newVer, $expiresUtc),
    ]);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    json_response(500, ['error' => 'TRANSACTION_FAILED']);
}
`;

  const rollsSyncBatchPhp = `<?php
declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';

$body = get_json_body();
$items = is_array($body['transactions'] ?? null) ? $body['transactions'] : [];
if (count($items) > 100) {
    json_response(400, ['error' => 'BATCH_LIMIT_EXCEEDED']);
}

$pdo = roll_db();
$pdo->beginTransaction();

try {
    $ctx = authenticate_client($pdo);
    $lock = $pdo->prepare("SELECT * FROM stores WHERE store_id = ? FOR UPDATE");
    $lock->execute([$ctx['store_id']]);
    $store = $lock->fetch();
    if (!$store || $store['status'] !== 'ACTIVE') {
        $pdo->rollBack();
        json_response(403, ['error' => 'STORE_NOT_ACTIVE']);
    }

    lazy_reset_reserve_if_due($pdo, $store);

    $unlimitedActive = is_unlimited_active($store);
    $processed = 0;
    $skippedDup = 0;
    $rejected = 0;
    $mainBal = (int)$store['roll_balance'];
    $resBal = (int)$store['reserve_roll_balance'];
    $ver = (int)$store['ledger_version'];

    $checkDup = $pdo->prepare("SELECT ledger_id FROM roll_ledger WHERE reference_uuid = ? LIMIT 1");
    $insLedger = $pdo->prepare(
        "INSERT INTO roll_ledger (store_id, actor_user_id, reference_uuid, wallet_type, type, amount, balance_before, balance_after, note, created_at)
         VALUES (?, ?, ?, ?, 'USAGE', ?, ?, ?, ?, UTC_TIMESTAMP())"
    );

    foreach ($items as $tx) {
        $ref = trim((string)($tx['reference_uuid'] ?? ''));
        if ($ref === '') { $rejected++; continue; }
        $checkDup->execute([$ref]);
        if ($checkDup->fetch()) { $skippedDup++; continue; }

        if ($unlimitedActive) {
            $insLedger->execute([$store['store_id'], $ctx['user_id'], $ref, 'MAIN', 0, $mainBal, $mainBal, 'Batch sync offline POS (Unlimited)']);
            $ver++;
            $processed++;
        } elseif ($mainBal > 0) {
            $before = $mainBal;
            $mainBal -= 1;
            $insLedger->execute([$store['store_id'], $ctx['user_id'], $ref, 'MAIN', -1, $before, $mainBal, 'Batch sync offline POS']);
            $ver++;
            $processed++;
        } elseif ($resBal > 0) {
            $before = $resBal;
            $resBal -= 1;
            $insLedger->execute([$store['store_id'], $ctx['user_id'], $ref, 'RESERVE', -1, $before, $resBal, 'Batch sync offline POS (Cadangan)']);
            $ver++;
            $processed++;
        } else {
            $rejected++;
        }
    }

    $pdo->prepare("UPDATE stores SET roll_balance = ?, reserve_roll_balance = ?, ledger_version = ?, last_usage_at = UTC_TIMESTAMP(), last_activity_at = UTC_TIMESTAMP() WHERE store_id = ?")
        ->execute([$mainBal, $resBal, $ver, $store['store_id']]);

    $pdo->commit();
    $maxOffline = $unlimitedActive ? 25 : min($mainBal + $resBal, 25);
    $expiresUtc = gmdate('Y-m-d\\TH:i:s\\Z', time() + 7 * 86400);

    json_response(200, [
        'processed'             => $processed,
        'skipped_duplicate'     => $skippedDup,
        'rejected_insufficient' => $rejected,
        'roll_balance'          => $mainBal,
        'reserve_roll_balance'  => $resBal,
        'unlimited_active'      => $unlimitedActive,
        'unlimited_until'       => $store['unlimited_until'] ?? null,
        'ledger_version'        => $ver,
        'offline_allowance'     => sign_offline_allowance($store['store_id'], $maxOffline, $ver, $expiresUtc),
    ]);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) { $pdo->rollBack(); }
    json_response(500, ['error' => 'BATCH_SYNC_FAILED']);
}
`;

  const authRegisterPhp = `<?php
declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';

$body = get_json_body();
$storeName = trim((string)($body['store_name'] ?? ''));
$phone = trim((string)($body['owner_phone'] ?? ''));
$email = trim((string)($body['email'] ?? ''));
$pass = (string)($body['password'] ?? '');

if ($storeName === '' || $email === '' || strlen($pass) < 6) {
    json_response(400, ['error' => 'INVALID_REGISTRATION_DATA']);
}

$pdo = roll_db();
$pdo->beginTransaction();
try {
    $storeId = gen_uuid_v4();
    $storeCode = 'KSR-' . random_int(1000, 9999);
    $resetAt = gmdate('Y-m-d H:i:s', strtotime('+3 months'));

    $pdo->prepare(
        "INSERT INTO stores (store_id, store_code, store_name, owner_phone, is_verified, roll_balance, reserve_roll_balance, reserve_reset_at, last_activity_at, created_at)
         VALUES (?, ?, ?, ?, 0, 15, 30, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())"
    )->execute([$storeId, $storeCode, $storeName, $phone ?: '628000000000', $resetAt]);

    $userId = gen_uuid_v4();
    $otp = (string)random_int(100000, 999999);

    $pdo->prepare(
        "INSERT INTO users (user_id, store_id, name, role, email, password_hash, otp_code_hash, otp_expires_at, created_at)
         VALUES (?, ?, ?, 'store_admin', ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 DAY), UTC_TIMESTAMP())"
    )->execute([$userId, $storeId, $storeName . ' Owner', $email, password_hash($pass, PASSWORD_DEFAULT), hash('sha256', $otp)]);

    $pdo->prepare(
        "INSERT INTO roll_ledger (store_id, actor_user_id, reference_uuid, wallet_type, type, amount, balance_before, balance_after, note, created_at)
         VALUES (?, ?, ?, 'MAIN', 'WELCOME_BONUS', 15, 0, 15, '15 Rol Utama instan saat registrasi', UTC_TIMESTAMP())"
    )->execute([$storeId, $userId, 'reg-' . $storeCode]);

    $pdo->commit();
    json_response(201, [
        'store_id'             => $storeId,
        'store_code'           => $storeCode,
        'roll_balance'         => 15,
        'reserve_roll_balance' => 30,
        'otp_required_for_35'  => true,
    ]);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) { $pdo->rollBack(); }
    json_response(409, ['error' => 'REGISTRATION_FAILED']);
}
`;

  const authVerifyOtpPhp = `<?php
declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';

$body = get_json_body();
$storeCode = strtoupper(trim((string)($body['store_code'] ?? '')));
$otp = trim((string)($body['otp'] ?? ''));

$pdo = roll_db();
$pdo->beginTransaction();
try {
    $stmt = $pdo->prepare(
        "SELECT s.*, u.user_id, u.otp_code_hash, u.otp_expires_at
         FROM stores s JOIN users u ON u.store_id = s.store_id
         WHERE s.store_code = ? AND u.role = 'store_admin' FOR UPDATE"
    );
    $stmt->execute([$storeCode]);
    $row = $stmt->fetch();
    if (!$row) {
        $pdo->rollBack();
        json_response(404, ['error' => 'STORE_NOT_FOUND']);
    }
    if ((int)$row['is_verified'] === 1) {
        $pdo->commit();
        json_response(200, ['already_verified' => true, 'roll_balance' => (int)$row['roll_balance']]);
    }
    if (!$row['otp_code_hash'] || !hash_equals($row['otp_code_hash'], hash('sha256', $otp))) {
        $pdo->rollBack();
        json_response(400, ['error' => 'INVALID_OTP']);
    }

    $before = (int)$row['roll_balance'];
    $after = $before + 35;
    $pdo->prepare("UPDATE stores SET is_verified = 1, roll_balance = ?, ledger_version = ledger_version + 1 WHERE store_id = ?")
        ->execute([$after, $row['store_id']]);
    $pdo->prepare("UPDATE users SET otp_code_hash = NULL, otp_expires_at = NULL WHERE user_id = ?")
        ->execute([$row['user_id']]);
    $pdo->prepare(
        "INSERT INTO roll_ledger (store_id, actor_user_id, reference_uuid, wallet_type, type, amount, balance_before, balance_after, note, created_at)
         VALUES (?, ?, ?, 'MAIN', 'WELCOME_BONUS', 35, ?, ?, 'WELCOME_BONUS_VERIFIED (+35 Rol OTP)', UTC_TIMESTAMP())"
    )->execute([$row['store_id'], $row['user_id'], 'otp-bonus-' . $storeCode, $before, $after]);

    $pdo->commit();
    json_response(200, ['verified' => true, 'roll_balance' => $after, 'reserve_roll_balance' => (int)$row['reserve_roll_balance']]);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) { $pdo->rollBack(); }
    json_response(500, ['error' => 'OTP_VERIFY_FAILED']);
}
`;

  const authLoginPhp = `<?php
declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';

$body = get_json_body();
$email = trim((string)($body['email'] ?? ''));
$pass = (string)($body['password'] ?? '');
$device = substr(trim((string)($body['device_info'] ?? 'POS Terminal')), 0, 120);

$pdo = roll_db();
$stmt = $pdo->prepare("SELECT * FROM users WHERE email = ? AND is_active = 1 LIMIT 1");
$stmt->execute([$email]);
$user = $stmt->fetch();
if (!$user || !verify_admin_password($pass, (string)$user['password_hash'])) {
    json_response(401, ['error' => 'INVALID_CREDENTIALS']);
}

$token = bin2hex(random_bytes(32));
$tokenHash = hash_hmac('sha256', $token, ROLL_SESSION_SECRET);
$pdo->prepare(
    "INSERT INTO user_sessions (user_id, store_id, token_hash, device_info, ip_address, expires_at, last_active_at)
     VALUES (?, ?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 30 DAY), UTC_TIMESTAMP())"
)->execute([$user['user_id'], $user['store_id'], $tokenHash, $device, $_SERVER['REMOTE_ADDR'] ?? null]);

json_response(200, ['token' => $token, 'store_id' => $user['store_id'], 'role' => $user['role']]);
`;

  const storefrontIndexPhp = `<?php
declare(strict_types=1);
require_once dirname(__DIR__) . '/v1/bootstrap.php';

$route = trim((string)($_GET['route'] ?? ''), '/');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$pdo = roll_db();
$settings = get_settings_map($pdo);

if ($route === 'bootstrap' && $method === 'GET') {
    $products = $pdo->query("SELECT * FROM roll_products WHERE is_active = 1 ORDER BY sort_order ASC, product_id ASC")->fetchAll();
    foreach ($products as &$p) {
        $p['product_id'] = (int)$p['product_id'];
        $p['roll_amount'] = (int)$p['roll_amount'];
        $p['bonus_rolls'] = (int)$p['bonus_rolls'];
        $p['is_unlimited'] = (int)$p['is_unlimited'];
        $p['duration_days'] = (int)$p['duration_days'];
        $p['price'] = (float)$p['price'];
        $p['original_price'] = $p['original_price'] !== null ? (float)$p['original_price'] : null;
        $p['is_featured'] = (int)$p['is_featured'];
        $p['sort_order'] = (int)$p['sort_order'];
        $p['is_active'] = (int)$p['is_active'];
    }
    json_response(200, [
        'products' => $products,
        'policy' => [
            'instant_welcome_rolls' => (int)($settings['instant_welcome_rolls'] ?? 15),
            'verified_bonus_rolls'  => (int)($settings['verified_bonus_rolls'] ?? 35),
            'reserve_rolls_amount'  => (int)($settings['reserve_rolls_amount'] ?? 30),
            'reserve_cycle_months'  => (int)($settings['reserve_cycle_months'] ?? 3),
        ],
        'whatsapp_admin_number'  => $settings['whatsapp_admin_number'] ?? '6281234567890',
        'fallback_qris_image'    => $settings['fallback_qris_image'] ?? '/src/assets/images/qris_business_card_1797257795343.jpg',
        'fallback_qris_merchant' => $settings['fallback_qris_merchant'] ?? 'CENTRAL MERCHANT',
        'maintenance_mode'       => ($settings['maintenance_mode'] ?? '0') === '1',
        'server_time_wib'        => format_wib(gmdate('Y-m-d H:i:s')),
    ]);
}

if ($route === 'store-check' && $method === 'GET') {
    $code = strtoupper(trim((string)($_GET['code'] ?? '')));
    if (!preg_match('/^KSR-[A-Z0-9]{3,8}$/', $code)) {
        json_response(400, ['error' => 'Format kode toko harus seperti KSR-4821.']);
    }
    $pdo->beginTransaction();
    $st = $pdo->prepare("SELECT * FROM stores WHERE store_code = ? LIMIT 1");
    $st->execute([$code]);
    $store = $st->fetch();
    if (!$store) {
        $pdo->rollBack();
        json_response(404, ['error' => 'Kode toko tidak ditemukan.']);
    }
    lazy_reset_reserve_if_due($pdo, $store);
    $pdo->commit();

    json_response(200, [
        'store_code'           => $store['store_code'],
        'masked_name'          => mask_store_name($store['store_name']),
        'is_verified'          => (int)$store['is_verified'] === 1,
        'roll_balance'         => (int)$store['roll_balance'],
        'reserve_roll_balance' => (int)$store['reserve_roll_balance'],
        'total_available'      => (int)$store['roll_balance'] + (int)$store['reserve_roll_balance'],
        'reserve_reset_at'     => $store['reserve_reset_at'],
        'reserve_reset_wib'    => format_wib($store['reserve_reset_at']),
        'unlimited_active'     => is_unlimited_active($store),
        'unlimited_until'      => $store['unlimited_until'],
        'unlimited_until_wib'  => format_wib($store['unlimited_until'] ?? null),
        'status'               => $store['status'],
    ]);
}

if ($route === 'validate-promo' && $method === 'POST') {
    $body = get_json_body();
    $code = strtoupper(trim((string)($body['promo_code'] ?? '')));
    $productId = (int)($body['product_id'] ?? 0);

    $pStmt = $pdo->prepare("SELECT * FROM roll_products WHERE product_id = ? AND is_active = 1 LIMIT 1");
    $pStmt->execute([$productId]);
    $product = $pStmt->fetch();
    if (!$product) json_response(404, ['error' => 'Produk tidak ditemukan.']);
    if ($code === '') json_response(400, ['error' => 'Masukkan kode promo.']);

    $prStmt = $pdo->prepare("SELECT * FROM promos WHERE code = ? AND is_active = 1 LIMIT 1");
    $prStmt->execute([$code]);
    $promo = $prStmt->fetch();
    if (!$promo) json_response(404, ['error' => 'Kode promo tidak valid atau sudah nonaktif.']);
    if (!empty($promo['valid_until']) && $promo['valid_until'] < gmdate('Y-m-d H:i:s')) {
        json_response(400, ['error' => 'Masa berlaku kode promo telah berakhir.']);
    }
    if ((int)$promo['quota_limit'] > 0 && (int)$promo['used_count'] >= (int)$promo['quota_limit']) {
        json_response(400, ['error' => 'Kuota kode promo sudah habis.']);
    }
    $price = (float)$product['price'];
    if ($price < (float)$promo['min_purchase']) {
        json_response(400, ['error' => 'Minimal pembelian Rp ' . number_format((float)$promo['min_purchase'], 0, ',', '.') . ' untuk kode ini.']);
    }

    $discount = $promo['discount_type'] === 'PERCENT'
        ? floor(($price * (float)$promo['discount_value']) / 100)
        : (float)$promo['discount_value'];
    if ($promo['discount_type'] === 'PERCENT' && $promo['max_discount'] !== null) {
        $discount = min($discount, (float)$promo['max_discount']);
    }
    $discount = min($discount, $price);

    json_response(200, [
        'promo_id'            => (int)$promo['promo_id'],
        'code'                => $promo['code'],
        'discount_amount'     => $discount,
        'discounted_subtotal' => max(0, $price - $discount),
    ]);
}

if ($route === 'checkout' && $method === 'POST') {
    if (($settings['maintenance_mode'] ?? '0') === '1') {
        json_response(503, ['error' => 'Server sedang dalam mode pemeliharaan sementara.']);
    }
    $storeCode = strtoupper(trim((string)($_POST['store_code'] ?? '')));
    $productId = (int)($_POST['product_id'] ?? 0);
    $promoCode = strtoupper(trim((string)($_POST['promo_code'] ?? '')));
    if (!preg_match('/^KSR-[A-Z0-9]{3,8}$/', $storeCode)) {
        json_response(400, ['error' => 'Kode toko tidak valid.']);
    }
    if (empty($_FILES['payment_proof']['tmp_name'])) {
        json_response(400, ['error' => 'Wajib unggah bukti transfer QRIS (JPG/PNG/WEBP).']);
    }
    $bytes = file_get_contents($_FILES['payment_proof']['tmp_name']);
    if ($bytes === false || strlen($bytes) > 5 * 1024 * 1024) {
        json_response(400, ['error' => 'Ukuran file bukti maksimal 5 MB.']);
    }
    $ext = detect_image_ext($bytes);
    if (!$ext) {
        json_response(400, ['error' => 'File bukti harus berupa gambar asli JPG, PNG, atau WEBP.']);
    }

    $uploadsDir = dirname(__DIR__, 2) . '/uploads';
    if (!is_dir($uploadsDir)) mkdir($uploadsDir, 0755, true);
    $safeName = 'proof_' . time() . '_' . bin2hex(random_bytes(6)) . '.' . $ext;
    file_put_contents($uploadsDir . '/' . $safeName, $bytes);

    $sha = hash('sha256', $bytes);
    $phash = compute_phash_hex($bytes);

    $pdo->beginTransaction();
    try {
        $sStmt = $pdo->prepare("SELECT * FROM stores WHERE store_code = ? LIMIT 1");
        $sStmt->execute([$storeCode]);
        $store = $sStmt->fetch();
        if (!$store) { $pdo->rollBack(); json_response(404, ['error' => 'Kode toko tidak ditemukan.']); }
        if ($store['status'] === 'SUSPENDED') { $pdo->rollBack(); json_response(403, ['error' => 'Akun toko sedang ditangguhkan.']); }

        $pStmt = $pdo->prepare("SELECT * FROM roll_products WHERE product_id = ? AND is_active = 1 LIMIT 1");
        $pStmt->execute([$productId]);
        $product = $pStmt->fetch();
        if (!$product) { $pdo->rollBack(); json_response(404, ['error' => 'Paket rol tidak ditemukan.']); }

        $price = (float)$product['price'];
        $promoId = null;
        $discount = 0.0;
        if ($promoCode !== '') {
            $prStmt = $pdo->prepare("SELECT * FROM promos WHERE code = ? AND is_active = 1 FOR UPDATE");
            $prStmt->execute([$promoCode]);
            $promo = $prStmt->fetch();
            if ($promo && (empty($promo['valid_until']) || $promo['valid_until'] >= gmdate('Y-m-d H:i:s'))
                && ((int)$promo['quota_limit'] === 0 || (int)$promo['used_count'] < (int)$promo['quota_limit'])
                && $price >= (float)$promo['min_purchase']) {
                $promoId = (int)$promo['promo_id'];
                $discount = $promo['discount_type'] === 'PERCENT'
                    ? floor(($price * (float)$promo['discount_value']) / 100)
                    : (float)$promo['discount_value'];
                if ($promo['discount_type'] === 'PERCENT' && $promo['max_discount'] !== null) {
                    $discount = min($discount, (float)$promo['max_discount']);
                }
                $discount = min($discount, $price);
                $pdo->prepare("UPDATE promos SET used_count = used_count + 1 WHERE promo_id = ?")->execute([$promoId]);
            }
        }

        $minCode = max(1, (int)($settings['unique_code_min'] ?? 1));
        $maxCode = min(499, (int)($settings['unique_code_max'] ?? 499));
        $used = $pdo->query("SELECT unique_code FROM roll_orders WHERE status = 'PENDING'")->fetchAll(PDO::FETCH_COLUMN);
        $usedSet = array_flip(array_map('intval', $used));
        $uniqueCode = random_int($minCode, max($minCode, $maxCode));
        for ($i = 0; $i < 25 && isset($usedSet[$uniqueCode]); $i++) {
            $uniqueCode = random_int($minCode, max($minCode, $maxCode));
        }

        $finalAmount = max(0, $price - $discount) + $uniqueCode;
        $orderCode = 'ORD-' . gmdate('ymd') . '-' . random_int(1000, 9999);
        $isUnlim = (int)$product['is_unlimited'] === 1 ? 1 : 0;
        $durDays = $isUnlim ? max(1, (int)$product['duration_days']) : 0;
        $rollsPurchased = $isUnlim ? 0 : (int)$product['roll_amount'];
        $bonusRolls = $isUnlim ? 0 : (int)$product['bonus_rolls'];
        $now = gmdate('Y-m-d H:i:s');

        $pdo->prepare(
            "INSERT INTO roll_orders (order_code, store_id, store_code_snapshot, product_id, promo_id, rolls_purchased, bonus_rolls, is_unlimited, duration_days, subtotal, discount_amount, unique_code, final_amount, payment_proof_path, proof_file_hash, proof_phash, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)"
        )->execute([
            $orderCode, $store['store_id'], $store['store_code'], $product['product_id'], $promoId,
            $rollsPurchased, $bonusRolls, $isUnlim, $durDays, $price, $discount, $uniqueCode,
            $finalAmount, '/uploads/' . $safeName, $sha, $phash, $now,
        ]);
        $pdo->commit();

        json_response(201, [
            'order_code'            => $orderCode,
            'store_code'            => $store['store_code'],
            'product_name'          => $product['name'],
            'rolls_total'           => $rollsPurchased + $bonusRolls,
            'is_unlimited'          => $isUnlim === 1,
            'duration_days'         => $durDays,
            'subtotal'              => $price,
            'discount_amount'       => $discount,
            'unique_code'           => $uniqueCode,
            'final_amount'          => $finalAmount,
            'status'                => 'PENDING',
            'qris_image'            => $product['qris_image'] ?: ($settings['fallback_qris_image'] ?? ''),
            'qris_merchant_name'    => $product['qris_merchant_name'] ?: ($settings['fallback_qris_merchant'] ?? 'ROLL SERVER'),
            'whatsapp_admin_number' => $settings['whatsapp_admin_number'] ?? '6281234567890',
            'created_at_wib'        => format_wib($now),
        ]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        json_response(500, ['error' => 'Gagal memproses checkout.']);
    }
}

if ($route === 'orders/track' && $method === 'GET') {
    $q = strtoupper(trim((string)($_GET['q'] ?? '')));
    if ($q === '') json_response(400, ['error' => 'Masukkan kode pesanan atau kode toko.']);
    $stmt = $pdo->prepare(
        "SELECT o.*, p.name AS product_name, s.store_name
         FROM roll_orders o
         JOIN roll_products p ON p.product_id = o.product_id
         LEFT JOIN stores s ON s.store_id = o.store_id
         WHERE UPPER(o.order_code) = ? OR UPPER(o.store_code_snapshot) = ?
         ORDER BY o.created_at DESC LIMIT 10"
    );
    $stmt->execute([$q, $q]);
    $out = [];
    foreach ($stmt->fetchAll() as $o) {
        $out[] = [
            'order_code'        => $o['order_code'],
            'store_code'        => $o['store_code_snapshot'],
            'masked_store_name' => $o['store_name'] ? mask_store_name($o['store_name']) : $o['store_code_snapshot'],
            'product_name'      => $o['product_name'],
            'rolls_total'       => (int)$o['rolls_purchased'] + (int)$o['bonus_rolls'],
            'is_unlimited'      => (int)$o['is_unlimited'] === 1,
            'duration_days'     => (int)$o['duration_days'],
            'unique_code'       => (int)$o['unique_code'],
            'final_amount'      => (float)$o['final_amount'],
            'status'            => $o['status'],
            'admin_note'        => $o['admin_note'],
            'created_at_wib'    => format_wib($o['created_at']),
            'approved_at_wib'   => format_wib($o['approved_at'] ?? null),
        ];
    }
    json_response(200, ['orders' => $out]);
}

json_response(404, ['error' => 'STOREFRONT_ROUTE_NOT_FOUND']);
`;

  const adminIndexPhp = `<?php
declare(strict_types=1);
require_once dirname(__DIR__) . '/v1/bootstrap.php';

$route = trim((string)($_GET['route'] ?? ''), '/');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$pdo = roll_db();

// Public Auth Routes
if ($route === 'auth/status' && $method === 'GET') {
    $count = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role = 'super_admin' AND is_active = 1")->fetchColumn();
    $authenticated = false;
    $adminEmail = null;
    $adminName = null;
    $tok = get_bearer_token();
    if ($tok) {
        $st = $pdo->prepare(
            "SELECT u.email, u.name FROM user_sessions us
             JOIN users u ON u.user_id = us.user_id
             WHERE us.token_hash = ? AND us.expires_at > UTC_TIMESTAMP() AND u.role = 'super_admin' AND u.is_active = 1
             LIMIT 1"
        );
        $st->execute([hash_hmac('sha256', $tok, ROLL_SESSION_SECRET)]);
        $adm = $st->fetch();
        if ($adm) {
            $authenticated = true;
            $adminEmail = $adm['email'];
            $adminName = $adm['name'];
        }
    }
    json_response(200, [
        'requires_first_run_claim' => $count === 0,
        'authenticated' => $authenticated,
        'admin_email' => $adminEmail,
        'admin_name' => $adminName,
    ]);
}

if ($route === 'auth/claim-first-run' && $method === 'POST') {
    $count = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role = 'super_admin'")->fetchColumn();
    if ($count > 0) json_response(403, ['error' => 'SUPER_ADMIN_ALREADY_CLAIMED']);
    $b = get_json_body();
    $name = trim((string)($b['name'] ?? 'Super Admin'));
    $email = strtolower(trim((string)($b['email'] ?? '')));
    $pass = (string)($b['password'] ?? '');
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($pass) < 8) {
        json_response(400, ['error' => 'Email valid dan password minimal 8 karakter wajib diisi.']);
    }
    $uid = gen_uuid_v4();
    $token = bin2hex(random_bytes(32));
    $pdo->prepare(
        "INSERT INTO users (user_id, store_id, name, role, email, password_hash, is_active, created_at)
         VALUES (?, NULL, ?, 'super_admin', ?, ?, 1, UTC_TIMESTAMP())"
    )->execute([$uid, $name, $email, password_hash($pass, PASSWORD_DEFAULT)]);
    $pdo->prepare(
        "INSERT INTO user_sessions (user_id, store_id, token_hash, device_info, ip_address, expires_at, last_active_at)
         VALUES (?, NULL, ?, 'Admin Command Center', ?, '2099-12-31 23:59:59', UTC_TIMESTAMP())"
    )->execute([$uid, hash_hmac('sha256', $token, ROLL_SESSION_SECRET), $_SERVER['REMOTE_ADDR'] ?? null]);
    json_response(201, ['token' => $token, 'email' => $email, 'name' => $name]);
}

if ($route === 'auth/login' && $method === 'POST') {
    $b = get_json_body();
    $email = strtolower(trim((string)($b['email'] ?? '')));
    $pass = (string)($b['password'] ?? '');
    $st = $pdo->prepare("SELECT * FROM users WHERE LOWER(email) = ? AND role = 'super_admin' AND is_active = 1 LIMIT 1");
    $st->execute([$email]);
    $user = $st->fetch();
    if (!$user || !verify_admin_password($pass, (string)$user['password_hash'])) {
        json_response(401, ['error' => 'Email atau password Super Admin salah.']);
    }
    $token = bin2hex(random_bytes(32));
    $pdo->prepare(
        "INSERT INTO user_sessions (user_id, store_id, token_hash, device_info, ip_address, expires_at, last_active_at)
         VALUES (?, NULL, ?, 'Admin Command Center', ?, '2099-12-31 23:59:59', UTC_TIMESTAMP())"
    )->execute([$user['user_id'], hash_hmac('sha256', $token, ROLL_SESSION_SECRET), $_SERVER['REMOTE_ADDR'] ?? null]);
    json_response(200, ['token' => $token, 'email' => $user['email'], 'name' => $user['name']]);
}

if ($route === 'auth/logout' && $method === 'POST') {
    $tok = get_bearer_token();
    if ($tok) {
        $pdo->prepare("DELETE FROM user_sessions WHERE token_hash = ?")
            ->execute([hash_hmac('sha256', $tok, ROLL_SESSION_SECRET)]);
    }
    json_response(200, ['ok' => true]);
}

// Protected Super Admin Routes
$admin = authenticate_super_admin($pdo);

if ($route === 'analytics' && $method === 'GET') {
    $rev = (float)$pdo->query("SELECT COALESCE(SUM(final_amount),0) FROM roll_orders WHERE status='APPROVED'")->fetchColumn();
    $pend = (int)$pdo->query("SELECT COUNT(*) FROM roll_orders WHERE status='PENDING'")->fetchColumn();
    $activeSt = (int)$pdo->query("SELECT COUNT(*) FROM stores WHERE status='ACTIVE'")->fetchColumn();
    $archSt = (int)$pdo->query("SELECT COUNT(*) FROM stores WHERE status='ARCHIVED'")->fetchColumn();
    $mainSum = (int)$pdo->query("SELECT COALESCE(SUM(roll_balance),0) FROM stores WHERE status='ACTIVE'")->fetchColumn();
    $resSum = (int)$pdo->query("SELECT COALESCE(SUM(reserve_roll_balance),0) FROM stores WHERE status='ACTIVE'")->fetchColumn();
    $todayTx = (int)$pdo->query("SELECT COUNT(*) FROM roll_ledger WHERE type='USAGE' AND DATE(created_at)=UTC_DATE()")->fetchColumn();

    $stores = $pdo->query("SELECT * FROM stores ORDER BY roll_balance ASC, created_at DESC")->fetchAll();
    foreach ($stores as &$s) {
        $s['is_verified'] = (int)$s['is_verified'];
        $s['roll_balance'] = (int)$s['roll_balance'];
        $s['reserve_roll_balance'] = (int)$s['reserve_roll_balance'];
        $s['total_approved_orders'] = (int)$s['total_approved_orders'];
        $s['ledger_version'] = (int)$s['ledger_version'];
    }
    $ledger = $pdo->query("SELECT l.*, s.store_code, s.store_name FROM roll_ledger l JOIN stores s ON s.store_id=l.store_id ORDER BY l.created_at DESC LIMIT 60")->fetchAll();
    foreach ($ledger as &$l) {
        $l['ledger_id'] = (int)$l['ledger_id'];
        $l['amount'] = (int)$l['amount'];
        $l['balance_before'] = (int)$l['balance_before'];
        $l['balance_after'] = (int)$l['balance_after'];
    }
    $summaries = $pdo->query("SELECT m.*, s.store_code, s.store_name FROM roll_monthly_summaries m JOIN stores s ON s.store_id=m.store_id ORDER BY m.year_month DESC LIMIT 60")->fetchAll();
    foreach ($summaries as &$sm) {
        $sm['summary_id'] = (int)$sm['summary_id'];
        $sm['total_tx_count'] = (int)$sm['total_tx_count'];
        $sm['main_rolls_used'] = (int)$sm['main_rolls_used'];
        $sm['reserve_rolls_used'] = (int)$sm['reserve_rolls_used'];
        $sm['rolls_topped_up'] = (int)$sm['rolls_topped_up'];
    }

    $trends = [];
    for ($i = 5; $i >= 0; $i--) {
        $ym = gmdate('Y-m', strtotime("-{$i} months"));
        $trends[] = [
            'month' => $ym,
            'new_stores' => (int)$pdo->query("SELECT COUNT(*) FROM stores WHERE DATE_FORMAT(created_at,'%Y-%m')='{$ym}'")->fetchColumn(),
            'main_used' => (int)$pdo->query("SELECT COALESCE(SUM(ABS(amount)),0) FROM roll_ledger WHERE type='USAGE' AND wallet_type='MAIN' AND DATE_FORMAT(created_at,'%Y-%m')='{$ym}'")->fetchColumn(),
            'reserve_used' => (int)$pdo->query("SELECT COALESCE(SUM(ABS(amount)),0) FROM roll_ledger WHERE type='USAGE' AND wallet_type='RESERVE' AND DATE_FORMAT(created_at,'%Y-%m')='{$ym}'")->fetchColumn(),
            'revenue_idr' => (float)$pdo->query("SELECT COALESCE(SUM(final_amount),0) FROM roll_orders WHERE status='APPROVED' AND DATE_FORMAT(created_at,'%Y-%m')='{$ym}'")->fetchColumn(),
        ];
    }

    json_response(200, [
        'kpis' => [
            'approved_revenue' => $rev, 'pending_orders_count' => $pend,
            'active_stores_count' => $activeSt, 'archived_stores_count' => $archSt,
            'total_main_rolls' => $mainSum, 'total_reserve_rolls' => $resSum, 'today_tx_count' => $todayTx,
        ],
        'trends' => $trends, 'stores' => $stores, 'recent_ledger' => $ledger, 'monthly_summaries' => $summaries,
    ]);
}

if ($route === 'ledger/export.csv' && $method === 'GET') {
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="roll_ledger.csv"');
    echo "ledger_id,created_wib,store_code,store_name,wallet_type,type,amount,balance_before,balance_after,reference_uuid,note\\n";
    $rows = $pdo->query("SELECT l.*, s.store_code, s.store_name FROM roll_ledger l JOIN stores s ON s.store_id=l.store_id ORDER BY l.ledger_id DESC LIMIT 5000");
    $out = fopen('php://output', 'w');
    while ($r = $rows->fetch()) {
        fputcsv($out, [
            $r['ledger_id'], format_wib($r['created_at']), $r['store_code'], $r['store_name'],
            $r['wallet_type'], $r['type'], $r['amount'], $r['balance_before'], $r['balance_after'],
            $r['reference_uuid'], $r['note'],
        ]);
    }
    fclose($out);
    exit;
}

if ($route === 'orders' && $method === 'GET') {
    $all = $pdo->query(
        "SELECT o.*, s.store_name, p.name AS product_name, pr.code AS promo_code
         FROM roll_orders o
         LEFT JOIN stores s ON s.store_id = o.store_id
         LEFT JOIN roll_products p ON p.product_id = o.product_id
         LEFT JOIN promos pr ON pr.promo_id = o.promo_id
         ORDER BY o.created_at DESC LIMIT 200"
    )->fetchAll();
    foreach ($all as &$o) {
        $matches = [];
        $matchType = null;
        $maxSim = 0;
        foreach ($all as $other) {
            if ($other['order_id'] === $o['order_id']) continue;
            if (!empty($o['proof_file_hash']) && $o['proof_file_hash'] === $other['proof_file_hash']) {
                $matches[] = $other['order_code'];
                $matchType = 'EXACT_SHA256';
                $maxSim = 100;
            } else {
                $sim = phash_similarity_pct($o['proof_phash'] ?? null, $other['proof_phash'] ?? null);
                if ($sim >= 90) {
                    $matches[] = $other['order_code'];
                    if ($matchType !== 'EXACT_SHA256') $matchType = 'PHASH_SIMILAR';
                    if ($sim > $maxSim) $maxSim = $sim;
                }
            }
        }
        $o['order_id'] = (int)$o['order_id'];
        $o['rolls_purchased'] = (int)$o['rolls_purchased'];
        $o['bonus_rolls'] = (int)$o['bonus_rolls'];
        $o['is_unlimited'] = (int)$o['is_unlimited'];
        $o['duration_days'] = (int)$o['duration_days'];
        $o['unique_code'] = (int)$o['unique_code'];
        $o['subtotal'] = (float)$o['subtotal'];
        $o['discount_amount'] = (float)$o['discount_amount'];
        $o['final_amount'] = (float)$o['final_amount'];
        $o['fraud'] = [
            'is_duplicate' => count($matches) > 0,
            'match_type' => $matchType,
            'similarity_pct' => $maxSim,
            'matched_order_codes' => $matches,
        ];
    }
    json_response(200, ['orders' => $all]);
}

if (preg_match('#^orders/(\\d+)/(approve|reject)$#', $route, $m) && $method === 'POST') {
    $oid = (int)$m[1];
    $action = $m[2];
    $b = get_json_body();
    $note = substr(trim((string)($b['admin_note'] ?? '')), 0, 250);

    $pdo->beginTransaction();
    $st = $pdo->prepare("SELECT * FROM roll_orders WHERE order_id = ? FOR UPDATE");
    $st->execute([$oid]);
    $ord = $st->fetch();
    if (!$ord || $ord['status'] !== 'PENDING') {
        $pdo->rollBack();
        json_response(400, ['error' => 'ORDER_NOT_FOUND_OR_PROCESSED']);
    }

    if ($action === 'reject') {
        if (strlen($note) < 4) { $pdo->rollBack(); json_response(400, ['error' => 'Alasan penolakan minimal 4 karakter.']); }
        $pdo->prepare("UPDATE roll_orders SET status='REJECTED', admin_note=?, approved_by=?, approved_at=UTC_TIMESTAMP() WHERE order_id=?")
            ->execute([$note, $admin['user_id'], $oid]);
        $pdo->commit();
        json_response(200, ['ok' => true]);
    }

    $sLock = $pdo->prepare("SELECT * FROM stores WHERE store_id = ? FOR UPDATE");
    $sLock->execute([$ord['store_id']]);
    $store = $sLock->fetch();
    $before = (int)$store['roll_balance'];
    $after = $before;
    $added = 0;
    $now = gmdate('Y-m-d H:i:s');

    if ((int)$ord['is_unlimited'] === 1) {
        $days = max(1, (int)$ord['duration_days']);
        $base = (!empty($store['unlimited_until']) && $store['unlimited_until'] > $now) ? $store['unlimited_until'] : $now;
        $nextUntil = gmdate('Y-m-d H:i:s', strtotime($base . " +{$days} days"));
        $pdo->prepare("UPDATE stores SET unlimited_until=?, total_approved_orders=total_approved_orders+1, ledger_version=ledger_version+1, last_activity_at=UTC_TIMESTAMP(), status='ACTIVE' WHERE store_id=?")
            ->execute([$nextUntil, $store['store_id']]);
        $ledgerNote = "Aktivasi Unlimited {$days} hari via {$ord['order_code']} s/d " . format_wib($nextUntil);
    } else {
        $added = (int)$ord['rolls_purchased'] + (int)$ord['bonus_rolls'];
        $after = $before + $added;
        $pdo->prepare("UPDATE stores SET roll_balance=?, total_approved_orders=total_approved_orders+1, ledger_version=ledger_version+1, last_activity_at=UTC_TIMESTAMP(), status='ACTIVE' WHERE store_id=?")
            ->execute([$after, $store['store_id']]);
        $ledgerNote = "Top-up {$ord['order_code']} (+{$added} Rol)";
    }

    $pdo->prepare("UPDATE roll_orders SET status='APPROVED', admin_note=?, approved_by=?, approved_at=UTC_TIMESTAMP() WHERE order_id=?")
        ->execute([$note ?: 'Disetujui admin', $admin['user_id'], $oid]);
    $pdo->prepare("INSERT INTO roll_ledger (store_id, actor_user_id, reference_uuid, wallet_type, type, amount, balance_before, balance_after, note, created_at) VALUES (?, ?, ?, 'MAIN', 'TOPUP', ?, ?, ?, ?, UTC_TIMESTAMP())")
        ->execute([$store['store_id'], $admin['user_id'], 'order-' . $ord['order_code'], $added, $before, $after, $ledgerNote]);
    $pdo->commit();
    json_response(200, ['ok' => true]);
}

if (preg_match('#^stores/([^/]+)/audit$#', $route, $m) && $method === 'GET') {
    $sid = $m[1];
    $st = $pdo->prepare("SELECT * FROM stores WHERE store_id = ? LIMIT 1");
    $st->execute([$sid]);
    $store = $st->fetch();
    if (!$store) json_response(404, ['error' => 'STORE_NOT_FOUND']);
    $store['roll_balance'] = (int)$store['roll_balance'];
    $store['reserve_roll_balance'] = (int)$store['reserve_roll_balance'];
    $store['is_verified'] = (int)$store['is_verified'];
    $uSt = $pdo->prepare("SELECT user_id, name, role, email, cashier_code, is_active, created_at FROM users WHERE store_id = ?");
    $uSt->execute([$sid]);
    $lSt = $pdo->prepare("SELECT * FROM roll_ledger WHERE store_id = ? ORDER BY created_at DESC LIMIT 80");
    $lSt->execute([$sid]);
    $sSt = $pdo->prepare("SELECT COUNT(*) FROM user_sessions WHERE store_id = ? AND expires_at > UTC_TIMESTAMP()");
    $sSt->execute([$sid]);
    json_response(200, [
        'store' => $store,
        'users' => $uSt->fetchAll(),
        'ledger' => $lSt->fetchAll(),
        'active_sessions_count' => (int)$sSt->fetchColumn(),
    ]);
}

if (preg_match('#^stores/([^/]+)/adjust$#', $route, $m) && $method === 'POST') {
    $sid = $m[1];
    $b = get_json_body();
    $wallet = ($b['wallet_type'] ?? '') === 'RESERVE' ? 'RESERVE' : 'MAIN';
    $delta = (int)($b['amount'] ?? 0);
    $note = substr(trim((string)($b['note'] ?? '')), 0, 240);
    if ($delta === 0 || strlen($note) < 4) json_response(400, ['error' => 'Nominal dan catatan minimal 4 karakter wajib diisi.']);
    $pdo->beginTransaction();
    $st = $pdo->prepare("SELECT * FROM stores WHERE store_id = ? FOR UPDATE");
    $st->execute([$sid]);
    $store = $st->fetch();
    if (!$store) { $pdo->rollBack(); json_response(404, ['error' => 'STORE_NOT_FOUND']); }
    $before = $wallet === 'MAIN' ? (int)$store['roll_balance'] : (int)$store['reserve_roll_balance'];
    $after = max(0, $before + $delta);
    $col = $wallet === 'MAIN' ? 'roll_balance' : 'reserve_roll_balance';
    $pdo->prepare("UPDATE stores SET {$col} = ?, ledger_version = ledger_version + 1 WHERE store_id = ?")->execute([$after, $sid]);
    $pdo->prepare("INSERT INTO roll_ledger (store_id, actor_user_id, reference_uuid, wallet_type, type, amount, balance_before, balance_after, note, created_at) VALUES (?, ?, ?, ?, 'ADMIN_ADJUSTMENT', ?, ?, ?, ?, UTC_TIMESTAMP())")
        ->execute([$sid, $admin['user_id'], 'adj-' . $store['store_code'] . '-' . time(), $wallet, $after - $before, $before, $after, $note]);
    $pdo->commit();
    json_response(200, ['ok' => true]);
}

if (preg_match('#^stores/([^/]+)/status$#', $route, $m) && $method === 'POST') {
    $sid = $m[1];
    $b = get_json_body();
    $status = (string)($b['status'] ?? '');
    if (!in_array($status, ['ACTIVE', 'SUSPENDED', 'ARCHIVED'], true)) json_response(400, ['error' => 'Status tidak valid.']);
    $pdo->prepare("UPDATE stores SET status = ?, ledger_version = ledger_version + 1, last_activity_at = UTC_TIMESTAMP() WHERE store_id = ?")
        ->execute([$status, $sid]);
    json_response(200, ['ok' => true]);
}

if (preg_match('#^stores/([^/]+)/reset-password$#', $route, $m) && $method === 'POST') {
    $sid = $m[1];
    $b = get_json_body();
    $pass = (string)($b['new_password'] ?? '');
    if (strlen($pass) < 6) json_response(400, ['error' => 'Password minimal 6 karakter.']);
    $pdo->prepare("UPDATE users SET password_hash = ? WHERE store_id = ? AND role = 'store_admin'")
        ->execute([password_hash($pass, PASSWORD_DEFAULT), $sid]);
    json_response(200, ['ok' => true]);
}

if (preg_match('#^stores/([^/]+)/revoke-sessions$#', $route, $m) && $method === 'POST') {
    $sid = $m[1];
    $st = $pdo->prepare("DELETE FROM user_sessions WHERE store_id = ?");
    $st->execute([$sid]);
    json_response(200, ['ok' => true, 'revoked_count' => $st->rowCount()]);
}

if ($route === 'products' && $method === 'GET') {
    $products = $pdo->query("SELECT * FROM roll_products ORDER BY sort_order ASC, product_id ASC")->fetchAll();
    foreach ($products as &$p) {
        $p['product_id'] = (int)$p['product_id'];
        $p['roll_amount'] = (int)$p['roll_amount'];
        $p['bonus_rolls'] = (int)$p['bonus_rolls'];
        $p['is_unlimited'] = (int)$p['is_unlimited'];
        $p['duration_days'] = (int)$p['duration_days'];
        $p['price'] = (float)$p['price'];
        $p['original_price'] = $p['original_price'] !== null ? (float)$p['original_price'] : null;
        $p['is_featured'] = (int)$p['is_featured'];
        $p['sort_order'] = (int)$p['sort_order'];
        $p['is_active'] = (int)$p['is_active'];
    }
    $promos = $pdo->query("SELECT * FROM promos ORDER BY promo_id DESC")->fetchAll();
    foreach ($promos as &$pr) {
        $pr['promo_id'] = (int)$pr['promo_id'];
        $pr['discount_value'] = (float)$pr['discount_value'];
        $pr['max_discount'] = $pr['max_discount'] !== null ? (float)$pr['max_discount'] : null;
        $pr['min_purchase'] = (float)$pr['min_purchase'];
        $pr['quota_limit'] = (int)$pr['quota_limit'];
        $pr['used_count'] = (int)$pr['used_count'];
        $pr['is_active'] = (int)$pr['is_active'];
    }
    json_response(200, ['products' => $products, 'promos' => $promos]);
}

if ($route === 'products/upload-qris' && $method === 'POST') {
    if (empty($_FILES['qris_file']['tmp_name'])) json_response(400, ['error' => 'File QRIS wajib diunggah.']);
    $bytes = file_get_contents($_FILES['qris_file']['tmp_name']);
    $ext = $bytes !== false ? detect_image_ext($bytes) : null;
    if (!$ext) json_response(400, ['error' => 'Gambar QRIS harus berformat JPG, PNG, atau WEBP asli.']);
    $uploadsDir = dirname(__DIR__, 2) . '/uploads';
    if (!is_dir($uploadsDir)) mkdir($uploadsDir, 0755, true);
    $safeName = 'qris_prod_' . time() . '_' . bin2hex(random_bytes(4)) . '.' . $ext;
    file_put_contents($uploadsDir . '/' . $safeName, $bytes);
    json_response(200, ['path' => '/uploads/' . $safeName]);
}

if ($route === 'products' && $method === 'POST') {
    $b = get_json_body();
    $isUnlim = !empty($b['is_unlimited']) ? 1 : 0;
    $dur = $isUnlim ? max(1, (int)($b['duration_days'] ?? 30)) : 0;
    $rollAmt = $isUnlim ? 0 : max(1, (int)($b['roll_amount'] ?? 100));
    $bonus = $isUnlim ? 0 : max(0, (int)($b['bonus_rolls'] ?? 0));
    $pdo->prepare("INSERT INTO roll_products (name, subtitle, roll_amount, bonus_rolls, is_unlimited, duration_days, price, original_price, qris_image, qris_merchant_name, badge_text, is_featured, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        ->execute([
            substr((string)($b['name'] ?? 'Paket'), 0, 100), substr((string)($b['subtitle'] ?? ''), 0, 150),
            $rollAmt, $bonus, $isUnlim, $dur, max(1000, (float)($b['price'] ?? 10000)),
            !empty($b['original_price']) ? (float)$b['original_price'] : null,
            $b['qris_image'] ?? null, $b['qris_merchant_name'] ?? null,
            $b['badge_text'] ?? null, !empty($b['is_featured']) ? 1 : 0, (int)($b['sort_order'] ?? 1), 1,
        ]);
    json_response(201, ['ok' => true]);
}

if (preg_match('#^products/(\\d+)$#', $route, $m) && $method === 'PUT') {
    $id = (int)$m[1];
    $b = get_json_body();
    $isUnlim = !empty($b['is_unlimited']) ? 1 : 0;
    $dur = $isUnlim ? max(1, (int)($b['duration_days'] ?? 30)) : 0;
    $rollAmt = $isUnlim ? 0 : max(1, (int)($b['roll_amount'] ?? 100));
    $bonus = $isUnlim ? 0 : max(0, (int)($b['bonus_rolls'] ?? 0));
    $pdo->prepare("UPDATE roll_products SET name=?, subtitle=?, roll_amount=?, bonus_rolls=?, is_unlimited=?, duration_days=?, price=?, original_price=?, qris_image=?, qris_merchant_name=?, badge_text=?, is_featured=?, sort_order=?, is_active=? WHERE product_id=?")
        ->execute([
            substr((string)($b['name'] ?? 'Paket'), 0, 100), substr((string)($b['subtitle'] ?? ''), 0, 150),
            $rollAmt, $bonus, $isUnlim, $dur, max(1000, (float)($b['price'] ?? 10000)),
            !empty($b['original_price']) ? (float)$b['original_price'] : null,
            $b['qris_image'] ?? null, $b['qris_merchant_name'] ?? null,
            $b['badge_text'] ?? null, !empty($b['is_featured']) ? 1 : 0, (int)($b['sort_order'] ?? 1),
            isset($b['is_active']) ? ((int)$b['is_active'] ? 1 : 0) : 1, $id,
        ]);
    json_response(200, ['ok' => true]);
}

if (preg_match('#^products/(\\d+)$#', $route, $m) && $method === 'DELETE') {
    $id = (int)$m[1];
    $used = (int)$pdo->query("SELECT COUNT(*) FROM roll_orders WHERE product_id = {$id}")->fetchColumn();
    if ($used > 0) {
        $pdo->prepare("UPDATE roll_products SET is_active = 0 WHERE product_id = ?")->execute([$id]);
    } else {
        $pdo->prepare("DELETE FROM roll_products WHERE product_id = ?")->execute([$id]);
    }
    json_response(200, ['ok' => true]);
}

if ($route === 'promos' && $method === 'POST') {
    $b = get_json_body();
    $code = strtoupper(substr(trim((string)($b['code'] ?? '')), 0, 32));
    if ($code === '') json_response(400, ['error' => 'Kode promo wajib diisi.']);
    $pdo->prepare("INSERT INTO promos (code, discount_type, discount_value, max_discount, min_purchase, quota_limit, used_count, valid_until, is_active) VALUES (?, ?, ?, ?, ?, ?, 0, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 90 DAY), 1)")
        ->execute([
            $code,
            ($b['discount_type'] ?? '') === 'FIXED' ? 'FIXED' : 'PERCENT',
            max(1, (float)($b['discount_value'] ?? 10)),
            !empty($b['max_discount']) ? (float)$b['max_discount'] : null,
            max(0, (float)($b['min_purchase'] ?? 0)),
            max(0, (int)($b['quota_limit'] ?? 0)),
        ]);
    json_response(201, ['ok' => true]);
}

if (preg_match('#^promos/(\\d+)$#', $route, $m) && $method === 'PUT') {
    $id = (int)$m[1];
    $b = get_json_body();
    if (isset($b['is_active'])) {
        $pdo->prepare("UPDATE promos SET is_active = ? WHERE promo_id = ?")->execute([(int)$b['is_active'] ? 1 : 0, $id]);
    }
    json_response(200, ['ok' => true]);
}

if (preg_match('#^promos/(\\d+)$#', $route, $m) && $method === 'DELETE') {
    $pdo->prepare("DELETE FROM promos WHERE promo_id = ?")->execute([(int)$m[1]]);
    json_response(200, ['ok' => true]);
}

if ($route === 'settings' && $method === 'GET') {
    json_response(200, ['settings' => get_settings_map($pdo)]);
}

if ($route === 'settings' && $method === 'PUT') {
    $b = get_json_body();
    $incoming = is_array($b['settings'] ?? null) ? $b['settings'] : [];
    $stmt = $pdo->prepare("INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)");
    foreach ($incoming as $k => $v) {
        $stmt->execute([(string)$k, trim((string)$v)]);
    }
    json_response(200, ['settings' => get_settings_map($pdo)]);
}

if ($route === 'connection-kit' && $method === 'GET') {
    $settings = get_settings_map($pdo);
    $base = rtrim((string)($settings['hosting_base_url'] ?? '${cleanBase}'), '/');
    json_response(200, [
        'base_url' => $base,
        'api_base_url' => $base . '/api/v1',
        'client_api_key' => $settings['client_api_key'] ?? '',
        'policy' => [
            'instant_welcome_rolls' => $settings['instant_welcome_rolls'] ?? '15',
            'verified_bonus_rolls'  => $settings['verified_bonus_rolls'] ?? '35',
            'reserve_rolls_amount'  => $settings['reserve_rolls_amount'] ?? '30',
            'reserve_cycle_months'  => $settings['reserve_cycle_months'] ?? '3',
            'max_offline_rolls'     => $settings['max_offline_rolls'] ?? '25',
        ],
        'snippets' => [
            'js'     => "// Base URL: {$base}/api/v1",
            'kotlin' => "// Base URL: {$base}/api/v1/",
            'php'    => "// Base URL: {$base}/api/v1",
        ],
    ]);
}

if ($route === 'server/health' && $method === 'GET') {
    $uploadsDir = dirname(__DIR__, 2) . '/uploads';
    $upBytes = 0; $upCount = 0;
    if (is_dir($uploadsDir)) {
        foreach (scandir($uploadsDir) ?: [] as $f) {
            if ($f === '.' || $f === '..' || $f === '.htaccess') continue;
            $p = $uploadsDir . '/' . $f;
            if (is_file($p)) { $upBytes += filesize($p) ?: 0; $upCount++; }
        }
    }
    json_response(200, [
        'utc_time' => gmdate('c'),
        'wib_time' => format_wib(gmdate('Y-m-d H:i:s')),
        'node_version' => 'PHP ' . PHP_VERSION,
        'uptime_seconds' => 0,
        'memory_rss_mb' => round(memory_get_usage(true) / 1048576),
        'storage' => ['db_size_kb' => 0, 'uploads_size_kb' => round($upBytes / 1024), 'uploads_file_count' => $upCount],
        'table_counts' => [
            'stores' => (int)$pdo->query("SELECT COUNT(*) FROM stores")->fetchColumn(),
            'users' => (int)$pdo->query("SELECT COUNT(*) FROM users")->fetchColumn(),
            'user_sessions' => (int)$pdo->query("SELECT COUNT(*) FROM user_sessions")->fetchColumn(),
            'roll_products' => (int)$pdo->query("SELECT COUNT(*) FROM roll_products")->fetchColumn(),
            'roll_orders' => (int)$pdo->query("SELECT COUNT(*) FROM roll_orders")->fetchColumn(),
            'roll_ledger' => (int)$pdo->query("SELECT COUNT(*) FROM roll_ledger")->fetchColumn(),
            'roll_monthly_summaries' => (int)$pdo->query("SELECT COUNT(*) FROM roll_monthly_summaries")->fetchColumn(),
            'admin_audit_logs' => (int)$pdo->query("SELECT COUNT(*) FROM admin_audit_logs")->fetchColumn(),
        ],
        'php_target_spec' => ['php_min' => '8.2+', 'mysql_engine' => 'InnoDB UTC', 'cron_schedule' => '0 19 * * *'],
        'php_bundle_files' => [],
        'audit_logs' => $pdo->query("SELECT * FROM admin_audit_logs ORDER BY log_id DESC LIMIT 50")->fetchAll(),
    ]);
}

if ($route === 'server/run-cron' && $method === 'POST') {
    $cronCandidates = [
        dirname(__DIR__, 4) . '/serverol_private/cron/cron_maintenance.php',
        dirname(__DIR__, 3) . '/serverol_private/cron/cron_maintenance.php',
        dirname(__DIR__, 2) . '/private/cron/cron_maintenance.php',
    ];
    foreach ($cronCandidates as $c) {
        if (is_file($c)) {
            ob_start();
            include $c;
            $out = ob_get_clean();
            json_response(200, ['report' => ['status' => 'OK', 'output' => trim((string)$out), 'executed_at_wib' => format_wib(gmdate('Y-m-d H:i:s'))]]);
        }
    }
    json_response(200, ['report' => ['status' => 'SKIPPED', 'output' => 'cron_maintenance.php tidak ditemukan.']]);
}

json_response(404, ['error' => 'ADMIN_ROUTE_NOT_FOUND']);
`;

  const cronMaintenancePhp = `<?php
declare(strict_types=1);
// Cron Job Harian 02:00 WIB (19:00 UTC) di cPanel / DirectAdmin:
// 0 19 * * * /usr/bin/php /home/USER_HOSTING/serverol_private/cron/cron_maintenance.php >/dev/null 2>&1

$dbCandidates = [
    dirname(__DIR__) . '/config/database.php',
    dirname(__DIR__, 2) . '/serverol_private/config/database.php',
];
foreach ($dbCandidates as $cfg) {
    if (is_file($cfg)) {
        require_once $cfg;
        break;
    }
}

$pdo = roll_db();
$nowUtc = gmdate('Y-m-d H:i:s');

// 1. Reset 3 Bulanan Rol Cadangan (kembali ke 30, tidak akumulatif)
$dueStmt = $pdo->query("SELECT * FROM stores WHERE status = 'ACTIVE' AND reserve_reset_at <= UTC_TIMESTAMP() LIMIT 200");
while ($store = $dueStmt->fetch()) {
    $pdo->beginTransaction();
    try {
        $nextReset = gmdate('Y-m-d H:i:s', strtotime($store['reserve_reset_at'] . ' +3 months'));
        $before = (int)$store['reserve_roll_balance'];
        $pdo->prepare("UPDATE stores SET reserve_roll_balance = 30, reserve_reset_at = ?, ledger_version = ledger_version + 1 WHERE store_id = ?")
            ->execute([$nextReset, $store['store_id']]);
        $pdo->prepare("INSERT INTO roll_ledger (store_id, reference_uuid, wallet_type, type, amount, balance_before, balance_after, note, created_at) VALUES (?, ?, 'RESERVE', 'RESERVE_RESET', ?, ?, 30, 'Cron 3-bulanan reset Rol Cadangan', ?)")
            ->execute([$store['store_id'], 'cron-res-' . $store['store_code'] . '-' . date('Ymd'), 30 - $before, $before, $nowUtc]);
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
    }
}

// 2. Rolling Ledger Archival (> 180 hari -> roll_monthly_summaries)
$pdo->exec("
    INSERT INTO roll_monthly_summaries (store_id, year_month, total_tx_count, main_rolls_used, reserve_rolls_used, rolls_topped_up, archived_at)
    SELECT store_id, DATE_FORMAT(created_at, '%Y-%m') AS ym, COUNT(*),
           SUM(CASE WHEN wallet_type = 'MAIN' THEN ABS(amount) ELSE 0 END),
           SUM(CASE WHEN wallet_type = 'RESERVE' THEN ABS(amount) ELSE 0 END),
           0, UTC_TIMESTAMP()
    FROM roll_ledger
    WHERE type = 'USAGE' AND created_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 180 DAY)
    GROUP BY store_id, ym
    ON DUPLICATE KEY UPDATE
      total_tx_count = total_tx_count + VALUES(total_tx_count),
      main_rolls_used = main_rolls_used + VALUES(main_rolls_used),
      reserve_rolls_used = reserve_rolls_used + VALUES(reserve_rolls_used),
      archived_at = UTC_TIMESTAMP()
");
$pdo->exec("DELETE FROM roll_ledger WHERE type = 'USAGE' AND created_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 180 DAY) LIMIT 5000");

// 3. Arsip Aman Toko Berbayar Pasif (> 365 hari -> ARCHIVED, roll_orders TIDAK pernah dihapus)
$pdo->exec("
    UPDATE stores SET status = 'ARCHIVED'
    WHERE status = 'ACTIVE'
      AND (total_approved_orders > 0 OR roll_balance > 50)
      AND (unlimited_until IS NULL OR unlimited_until < UTC_TIMESTAMP())
      AND COALESCE(last_usage_at, last_activity_at) < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 365 DAY)
");

// 4. Hapus Bertahap Toko Gratis Pasif (> 365 hari, max 100 toko/eksekusi)
$pdo->exec("
    DELETE FROM stores
    WHERE status = 'ACTIVE'
      AND total_approved_orders = 0
      AND roll_balance <= 50
      AND (unlimited_until IS NULL OR unlimited_until < UTC_TIMESTAMP())
      AND COALESCE(last_usage_at, last_activity_at) < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 365 DAY)
    LIMIT 100
");

// 5. Unlink gambar bukti pembayaran REJECTED > 365 hari
$oldProofs = $pdo->query("SELECT order_id, payment_proof_path FROM roll_orders WHERE status = 'REJECTED' AND payment_proof_path IS NOT NULL AND created_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 365 DAY) LIMIT 100");
$uploadsBase = realpath(dirname(__DIR__, 2) . '/${folderName}/uploads');
while ($ord = $oldProofs->fetch()) {
    $file = $uploadsBase ? realpath($uploadsBase . '/' . basename($ord['payment_proof_path'])) : false;
    if ($file && $uploadsBase && str_starts_with($file, $uploadsBase . DIRECTORY_SEPARATOR) && is_file($file)) {
        @unlink($file);
    }
    $pdo->prepare("UPDATE roll_orders SET payment_proof_path = NULL WHERE order_id = ?")->execute([$ord['order_id']]);
}

// 6. Purge expired client sessions (keep Super Admin sessions until explicit logout)
$pdo->exec("DELETE FROM user_sessions WHERE store_id IS NOT NULL AND expires_at <= UTC_TIMESTAMP() LIMIT 5000");
echo "Cron Maintenance completed at UTC {$nowUtc}\\n";
`;

  const readmeHosting = `# Roll Server — Panduan Upload ke ${cleanBase}
Nama Folder Web di Hosting Anda: \`serverol\` (di dalam \`public_html/\` -> \`${folderName}/\`)

## Struktur Upload:
1. **\`${folderName}/\`** (Upload seluruh isi folder \`public_html/serverol/\` ke dalam folder **\`public_html/serverol\`** pada cPanel/DirectAdmin/FTP Anda):
   - \`index.html\`, \`assets/\`, \`src/assets/images/\` (tampilan Storefront & Admin Command Center)
   - \`.htaccess\` (sudah diset \`RewriteBase ${rewriteBase}\`)
   - \`api/v1/*.php\`, \`api/storefront/index.php\`, \`api/admin/index.php\`
   - \`uploads/.htaccess\` (folder bukti bayar & QRIS produk)
2. **\`serverol_private/\`** (Upload di LUAR \`public_html\`, sejajar dengan folder \`public_html\`):
   - \`serverol_private/config/database.php\` -> Isi \`DB_NAME\`, \`DB_USER\`, \`DB_PASS\`, dan secret HMAC Anda.
   - \`serverol_private/cron/cron_maintenance.php\`
   *(Jika akun hosting Anda hanya memberi akses ke dalam \`public_html/serverol\`, Anda juga bisa menaruhnya di \`${folderName}/private/config/database.php\` karena sudah dilindungi \`private/.htaccess\`).*
3. **\`database/schema.sql\`**:
   - Buat database MySQL baru di cPanel/DirectAdmin, lalu import \`database/schema.sql\` lewat phpMyAdmin (sudah termasuk 7 paket rol kuota & Unlimited 1 Bln, 3 Bln, 5 Bln, 1 Thn serta akun Super Admin \`admin@mahika.id\`).
4. **Cron Job Harian (02:00 WIB / 19:00 UTC)**:
   - \`0 19 * * * /usr/bin/php /home/USER_ANDA/serverol_private/cron/cron_maintenance.php >/dev/null 2>&1\`
5. **Login Admin Command Center**:
   - Buka \`${cleanBase}\`, klik tombol **Admin**, lalu masuk menggunakan email \`admin@mahika.id\`.
`;

  const files: HostingFileEntry[] = [
    { path: 'README_HOSTING.md', description: `Panduan deploy ke ${cleanBase} (folder serverol)`, content: readmeHosting },
    { path: 'database/schema.sql', description: 'DDL MySQL 8.0 InnoDB UTC + Seed 7 Paket Rol & Unlimited', content: schemaSql },
    { path: 'serverol_private/config/database.php', description: 'Koneksi PDO 3s (letakkan di luar public_html)', content: databasePhp },
    { path: 'serverol_private/cron/cron_maintenance.php', description: 'Cron harian 02:00 WIB (Reset, Arsip 180h, Retensi 365h)', content: cronMaintenancePhp },
    { path: `${folderName}/.htaccess`, description: `Apache RewriteBase ${rewriteBase}, GZIP & Authorization passthrough`, content: rootHtaccess },
    { path: `${folderName}/uploads/.htaccess`, description: 'Blokir eksekusi skrip PHP di folder uploads', content: uploadsHtaccess },
    { path: `${folderName}/private/.htaccess`, description: 'Blokir akses HTTP langsung ke folder private', content: privateHtaccess },
    { path: `${folderName}/api/v1/bootstrap.php`, description: 'Bootstrap API PHP + HMAC offline signer + helper pHash', content: bootstrapPhp },
    { path: `${folderName}/api/v1/auth_register.php`, description: 'Registrasi toko baru (15 Rol instan + OTP)', content: authRegisterPhp },
    { path: `${folderName}/api/v1/auth_verify_otp.php`, description: 'Verifikasi OTP untuk +35 Rol bonus (total 50 Rol)', content: authVerifyOtpPhp },
    { path: `${folderName}/api/v1/auth_login.php`, description: 'Login admin toko / kasir & terbitkan Bearer token', content: authLoginPhp },
    { path: `${folderName}/api/v1/rolls_sync.php`, description: 'Delta-Sync event-driven + lazy reset + status Unlimited', content: rollsSyncPhp },
    { path: `${folderName}/api/v1/rolls_consume.php`, description: 'Pemotongan -1 rol atomik atau 0 rol saat Unlimited aktif', content: rollsConsumePhp },
    { path: `${folderName}/api/v1/rolls_sync_batch.php`, description: 'Sinkronisasi antrean transaksi offline dalam 1 batch', content: rollsSyncBatchPhp },
    { path: `${folderName}/api/storefront/index.php`, description: 'API Storefront PHP (katalog, cek saldo, promo, checkout QRIS, lacak)', content: storefrontIndexPhp },
    { path: `${folderName}/api/admin/index.php`, description: 'API Admin Command Center PHP (auth, analitik, order approve, produk, pengaturan)', content: adminIndexPhp },
  ];

  return files;
}

export function getUploadBundleEntries(baseUrl: string, distDir: string): ArchiveFileEntry[] {
  const cleanBase = (baseUrl || 'https://mahika.mitraweb.it/serverol').replace(/\/+$/, '');
  let subPath = '/serverol';
  try {
    const parsed = new URL(cleanBase);
    const p = parsed.pathname.replace(/\/+$/, '');
    subPath = p || '/';
  } catch {
    subPath = '/serverol';
  }
  const folderName = subPath === '/' ? 'public_html' : `public_html${subPath}`;

  const entries: ArchiveFileEntry[] = getPhpMysqlHostingFiles(cleanBase).map((f) => ({
    path: f.path,
    content: f.content,
  }));

  if (fs.existsSync(distDir)) {
    const walk = (dir: string, relBase: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const abs = path.join(dir, entry.name);
        const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          walk(abs, rel);
        } else if (entry.isFile()) {
          entries.push({
            path: `${folderName}/${rel}`,
            content: fs.readFileSync(abs),
          });
        }
      }
    };
    walk(distDir, '');
  }

  return entries;
}

export function buildTarGzArchive(files: ArchiveFileEntry[]): Buffer {
  const blocks: Buffer[] = [];
  const nowSec = Math.floor(Date.now() / 1000);

  for (const file of files) {
    const data = Buffer.isBuffer(file.content)
      ? file.content
      : Buffer.from(file.content, 'utf8');
    const header = Buffer.alloc(512, 0);
    const nameBytes = Buffer.from(file.path.slice(0, 99), 'utf8');
    nameBytes.copy(header, 0);

    header.write('0000644\0', 100, 8, 'ascii');
    header.write('0000000\0', 108, 8, 'ascii');
    header.write('0000000\0', 116, 8, 'ascii');
    header.write(data.length.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
    header.write(nowSec.toString(8).padStart(11, '0') + '\0', 136, 12, 'ascii');
    header.write('        ', 148, 8, 'ascii');
    header.write('0', 156, 1, 'ascii');
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');

    let checksum = 0;
    for (let i = 0; i < 512; i++) checksum += header[i];
    header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');

    blocks.push(header);
    blocks.push(data);
    const rem = data.length % 512;
    if (rem > 0) {
      blocks.push(Buffer.alloc(512 - rem, 0));
    }
  }
  blocks.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(blocks));
}

export function getClientInjectionSnippets(baseUrl: string, apiKey: string): {
  js: string;
  kotlin: string;
  php: string;
} {
  const cleanUrl = (baseUrl || 'https://mahika.mitraweb.it/serverol').replace(/\/+$/, '');
  return {
    js: `// rollClient.js — Zero-Polling Event-Driven + HMAC-Locked Offline Outbox
const BASE_URL = '${cleanUrl}/api/v1';
const STORAGE_KEY = 'roll_server_state_v1';

export class RollClient {
  constructor() {
    this.lastSyncAt = 0;
    this.state = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{"ledger_version":0,"roll_balance":0,"reserve_roll_balance":0,"outbox":[],"offline_allowance":null}');
  }

  save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state)); }

  async syncOnResume(token, force = false) {
    if (!force && Date.now() - this.lastSyncAt < 5000) return this.state;
    this.lastSyncAt = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    try {
      if (this.state.outbox.length > 0) {
        await this.flushOutbox(token);
      }
      const res = await fetch(\`\${BASE_URL}/rolls/sync?v=\${this.state.ledger_version}\`, {
        headers: { Authorization: \`Bearer \${token}\`, 'X-Roll-Key': '${apiKey}' },
        signal: ctrl.signal
      });
      if (res.ok) {
        const data = await res.json();
        Object.assign(this.state, data);
        this.save();
      }
    } finally { clearTimeout(timer); }
    return this.state;
  }

  async consumeRoll(token, referenceUuid, note = 'Transaksi POS') {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    try {
      const res = await fetch(\`\${BASE_URL}/rolls/consume\`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: \`Bearer \${token}\` },
        body: JSON.stringify({ reference_uuid: referenceUuid, note }),
        signal: ctrl.signal
      });
      if (res.ok) {
        const data = await res.json();
        Object.assign(this.state, data);
        this.save();
        return { online: true, ...data };
      }
      throw new Error(await res.text());
    } catch {
      const allowance = this.state.offline_allowance;
      const validExpiry = allowance && new Date(allowance.expires_at).getTime() > Date.now();
      if (!validExpiry || this.state.outbox.length >= allowance.max_offline_rolls) {
        throw new Error('KUOTA_OFFLINE_HABIS_ATAU_SALDO_NOL');
      }
      this.state.outbox.push({ reference_uuid: referenceUuid, note, queued_at: new Date().toISOString() });
      this.save();
      return { online: false, queued: this.state.outbox.length, max_offline: allowance.max_offline_rolls };
    } finally { clearTimeout(timer); }
  }

  async flushOutbox(token) {
    if (this.state.outbox.length === 0) return;
    const res = await fetch(\`\${BASE_URL}/rolls/sync-batch\`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: \`Bearer \${token}\` },
      body: JSON.stringify({ transactions: this.state.outbox })
    });
    if (res.ok) {
      const data = await res.json();
      this.state.outbox = [];
      Object.assign(this.state, data);
      this.save();
    }
  }
}`,
    kotlin: `// RollApiService.kt — Android POS (Retrofit + 3s Fast-Fail + Outbox)
package id.rollserver.pos.roll

import retrofit2.Response
import retrofit2.http.*

data class ConsumeReq(val reference_uuid: String, val note: String)
data class BatchReq(val transactions: List<ConsumeReq>)
data class OfflineAllowanceDto(
    val store_id: String,
    val max_offline_rolls: Int,
    val ledger_version: Long,
    val expires_at: String,
    val signature: String
)
data class RollStateDto(
    val roll_balance: Int,
    val reserve_roll_balance: Int,
    val ledger_version: Long,
    val unlimited_active: Boolean = false,
    val unlimited_until: String? = null,
    val offline_allowance: OfflineAllowanceDto
)

interface RollApiService {
    @GET("api/v1/rolls/sync")
    suspend fun syncDelta(
        @Header("Authorization") bearer: String,
        @Query("v") ledgerVersion: Long
    ): Response<RollStateDto>

    @POST("api/v1/rolls/consume")
    suspend fun consumeOne(
        @Header("Authorization") bearer: String,
        @Body body: ConsumeReq
    ): Response<RollStateDto>

    @POST("api/v1/rolls/sync-batch")
    suspend fun syncBatch(
        @Header("Authorization") bearer: String,
        @Body body: BatchReq
    ): Response<RollStateDto>
}
// Base URL Retrofit: ${cleanUrl}/
// Konfigurasi OkHttpClient: connectTimeout(3, SECONDS), readTimeout(3, SECONDS)`,
    php: `<?php
// RollBridge.php — Integrasi Web POS PHP ke Roll Server
class RollBridge {
    private string $baseUrl = '${cleanUrl}/api/v1';

    public function request(string $method, string $path, string $bearerToken, ?array $payload = null): array {
        $ch = curl_init($this->baseUrl . $path);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CUSTOMREQUEST  => $method,
            CURLOPT_CONNECTTIMEOUT => 3,
            CURLOPT_TIMEOUT        => 3,
            CURLOPT_HTTPHEADER     => [
                'Accept: application/json',
                'Content-Type: application/json',
                'Authorization: Bearer ' . $bearerToken,
                'X-Roll-Key: ${apiKey}',
            ],
        ]);
        if ($payload !== null) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($payload));
        }
        $raw = curl_exec($ch);
        $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        return ['status' => $code, 'data' => json_decode((string)$raw, true)];
    }
}`,
  };
}
