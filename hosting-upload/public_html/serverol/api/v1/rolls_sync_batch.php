<?php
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
    $expiresUtc = gmdate('Y-m-d\TH:i:s\Z', time() + 7 * 86400);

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
