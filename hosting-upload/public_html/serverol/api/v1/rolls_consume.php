<?php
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
        $expiresUtc = gmdate('Y-m-d\TH:i:s\Z', time() + 7 * 86400);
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
    $expiresUtc = gmdate('Y-m-d\TH:i:s\Z', time() + 7 * 86400);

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
