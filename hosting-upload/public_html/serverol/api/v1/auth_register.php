<?php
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
