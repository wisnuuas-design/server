<?php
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
