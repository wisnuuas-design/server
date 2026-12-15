<?php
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
