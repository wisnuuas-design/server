<?php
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
