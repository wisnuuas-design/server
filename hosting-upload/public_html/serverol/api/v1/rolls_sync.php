<?php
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
$expiresUtc = gmdate('Y-m-d\TH:i:s\Z', time() + 7 * 86400);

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
