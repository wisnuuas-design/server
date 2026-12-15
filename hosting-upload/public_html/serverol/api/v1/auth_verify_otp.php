<?php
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
