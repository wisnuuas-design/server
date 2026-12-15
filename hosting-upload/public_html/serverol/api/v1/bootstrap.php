<?php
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
    if (preg_match('/^Bearer\s+([a-f0-9]{64})$/i', trim((string)$hdr), $m)) {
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
    $words = preg_split('/\s+/', trim($name)) ?: [];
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
    if (substr($bytes, 0, 3) === "\xFF\xD8\xFF") return 'jpg';
    if (substr($bytes, 0, 4) === "\x89PNG") return 'png';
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
