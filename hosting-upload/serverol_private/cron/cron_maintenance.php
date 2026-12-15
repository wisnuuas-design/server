<?php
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
$uploadsBase = realpath(dirname(__DIR__, 2) . '/public_html/serverol/uploads');
while ($ord = $oldProofs->fetch()) {
    $file = $uploadsBase ? realpath($uploadsBase . '/' . basename($ord['payment_proof_path'])) : false;
    if ($file && $uploadsBase && str_starts_with($file, $uploadsBase . DIRECTORY_SEPARATOR) && is_file($file)) {
        @unlink($file);
    }
    $pdo->prepare("UPDATE roll_orders SET payment_proof_path = NULL WHERE order_id = ?")->execute([$ord['order_id']]);
}

// 6. Purge expired client sessions (keep Super Admin sessions until explicit logout)
$pdo->exec("DELETE FROM user_sessions WHERE store_id IS NOT NULL AND expires_at <= UTC_TIMESTAMP() LIMIT 5000");
echo "Cron Maintenance completed at UTC {$nowUtc}\n";
