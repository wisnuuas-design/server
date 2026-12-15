<?php
declare(strict_types=1);
require_once dirname(__DIR__) . '/v1/bootstrap.php';

$route = trim((string)($_GET['route'] ?? ''), '/');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$pdo = roll_db();

// Public Auth Routes
if ($route === 'auth/status' && $method === 'GET') {
    $count = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role = 'super_admin' AND is_active = 1")->fetchColumn();
    $authenticated = false;
    $adminEmail = null;
    $adminName = null;
    $tok = get_bearer_token();
    if ($tok) {
        $st = $pdo->prepare(
            "SELECT u.email, u.name FROM user_sessions us
             JOIN users u ON u.user_id = us.user_id
             WHERE us.token_hash = ? AND us.expires_at > UTC_TIMESTAMP() AND u.role = 'super_admin' AND u.is_active = 1
             LIMIT 1"
        );
        $st->execute([hash_hmac('sha256', $tok, ROLL_SESSION_SECRET)]);
        $adm = $st->fetch();
        if ($adm) {
            $authenticated = true;
            $adminEmail = $adm['email'];
            $adminName = $adm['name'];
        }
    }
    json_response(200, [
        'requires_first_run_claim' => $count === 0,
        'authenticated' => $authenticated,
        'admin_email' => $adminEmail,
        'admin_name' => $adminName,
    ]);
}

if ($route === 'auth/claim-first-run' && $method === 'POST') {
    $count = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role = 'super_admin'")->fetchColumn();
    if ($count > 0) json_response(403, ['error' => 'SUPER_ADMIN_ALREADY_CLAIMED']);
    $b = get_json_body();
    $name = trim((string)($b['name'] ?? 'Super Admin'));
    $email = strtolower(trim((string)($b['email'] ?? '')));
    $pass = (string)($b['password'] ?? '');
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($pass) < 8) {
        json_response(400, ['error' => 'Email valid dan password minimal 8 karakter wajib diisi.']);
    }
    $uid = gen_uuid_v4();
    $token = bin2hex(random_bytes(32));
    $pdo->prepare(
        "INSERT INTO users (user_id, store_id, name, role, email, password_hash, is_active, created_at)
         VALUES (?, NULL, ?, 'super_admin', ?, ?, 1, UTC_TIMESTAMP())"
    )->execute([$uid, $name, $email, password_hash($pass, PASSWORD_DEFAULT)]);
    $pdo->prepare(
        "INSERT INTO user_sessions (user_id, store_id, token_hash, device_info, ip_address, expires_at, last_active_at)
         VALUES (?, NULL, ?, 'Admin Command Center', ?, '2099-12-31 23:59:59', UTC_TIMESTAMP())"
    )->execute([$uid, hash_hmac('sha256', $token, ROLL_SESSION_SECRET), $_SERVER['REMOTE_ADDR'] ?? null]);
    json_response(201, ['token' => $token, 'email' => $email, 'name' => $name]);
}

if ($route === 'auth/login' && $method === 'POST') {
    $b = get_json_body();
    $email = strtolower(trim((string)($b['email'] ?? '')));
    $pass = (string)($b['password'] ?? '');
    $st = $pdo->prepare("SELECT * FROM users WHERE LOWER(email) = ? AND role = 'super_admin' AND is_active = 1 LIMIT 1");
    $st->execute([$email]);
    $user = $st->fetch();
    if (!$user || !verify_admin_password($pass, (string)$user['password_hash'])) {
        json_response(401, ['error' => 'Email atau password Super Admin salah.']);
    }
    $token = bin2hex(random_bytes(32));
    $pdo->prepare(
        "INSERT INTO user_sessions (user_id, store_id, token_hash, device_info, ip_address, expires_at, last_active_at)
         VALUES (?, NULL, ?, 'Admin Command Center', ?, '2099-12-31 23:59:59', UTC_TIMESTAMP())"
    )->execute([$user['user_id'], hash_hmac('sha256', $token, ROLL_SESSION_SECRET), $_SERVER['REMOTE_ADDR'] ?? null]);
    json_response(200, ['token' => $token, 'email' => $user['email'], 'name' => $user['name']]);
}

if ($route === 'auth/logout' && $method === 'POST') {
    $tok = get_bearer_token();
    if ($tok) {
        $pdo->prepare("DELETE FROM user_sessions WHERE token_hash = ?")
            ->execute([hash_hmac('sha256', $tok, ROLL_SESSION_SECRET)]);
    }
    json_response(200, ['ok' => true]);
}

// Protected Super Admin Routes
$admin = authenticate_super_admin($pdo);

if ($route === 'analytics' && $method === 'GET') {
    $rev = (float)$pdo->query("SELECT COALESCE(SUM(final_amount),0) FROM roll_orders WHERE status='APPROVED'")->fetchColumn();
    $pend = (int)$pdo->query("SELECT COUNT(*) FROM roll_orders WHERE status='PENDING'")->fetchColumn();
    $activeSt = (int)$pdo->query("SELECT COUNT(*) FROM stores WHERE status='ACTIVE'")->fetchColumn();
    $archSt = (int)$pdo->query("SELECT COUNT(*) FROM stores WHERE status='ARCHIVED'")->fetchColumn();
    $mainSum = (int)$pdo->query("SELECT COALESCE(SUM(roll_balance),0) FROM stores WHERE status='ACTIVE'")->fetchColumn();
    $resSum = (int)$pdo->query("SELECT COALESCE(SUM(reserve_roll_balance),0) FROM stores WHERE status='ACTIVE'")->fetchColumn();
    $todayTx = (int)$pdo->query("SELECT COUNT(*) FROM roll_ledger WHERE type='USAGE' AND DATE(created_at)=UTC_DATE()")->fetchColumn();

    $stores = $pdo->query("SELECT * FROM stores ORDER BY roll_balance ASC, created_at DESC")->fetchAll();
    foreach ($stores as &$s) {
        $s['is_verified'] = (int)$s['is_verified'];
        $s['roll_balance'] = (int)$s['roll_balance'];
        $s['reserve_roll_balance'] = (int)$s['reserve_roll_balance'];
        $s['total_approved_orders'] = (int)$s['total_approved_orders'];
        $s['ledger_version'] = (int)$s['ledger_version'];
    }
    $ledger = $pdo->query("SELECT l.*, s.store_code, s.store_name FROM roll_ledger l JOIN stores s ON s.store_id=l.store_id ORDER BY l.created_at DESC LIMIT 60")->fetchAll();
    foreach ($ledger as &$l) {
        $l['ledger_id'] = (int)$l['ledger_id'];
        $l['amount'] = (int)$l['amount'];
        $l['balance_before'] = (int)$l['balance_before'];
        $l['balance_after'] = (int)$l['balance_after'];
    }
    $summaries = $pdo->query("SELECT m.*, s.store_code, s.store_name FROM roll_monthly_summaries m JOIN stores s ON s.store_id=m.store_id ORDER BY m.year_month DESC LIMIT 60")->fetchAll();
    foreach ($summaries as &$sm) {
        $sm['summary_id'] = (int)$sm['summary_id'];
        $sm['total_tx_count'] = (int)$sm['total_tx_count'];
        $sm['main_rolls_used'] = (int)$sm['main_rolls_used'];
        $sm['reserve_rolls_used'] = (int)$sm['reserve_rolls_used'];
        $sm['rolls_topped_up'] = (int)$sm['rolls_topped_up'];
    }

    $trends = [];
    for ($i = 5; $i >= 0; $i--) {
        $ym = gmdate('Y-m', strtotime("-{$i} months"));
        $trends[] = [
            'month' => $ym,
            'new_stores' => (int)$pdo->query("SELECT COUNT(*) FROM stores WHERE DATE_FORMAT(created_at,'%Y-%m')='{$ym}'")->fetchColumn(),
            'main_used' => (int)$pdo->query("SELECT COALESCE(SUM(ABS(amount)),0) FROM roll_ledger WHERE type='USAGE' AND wallet_type='MAIN' AND DATE_FORMAT(created_at,'%Y-%m')='{$ym}'")->fetchColumn(),
            'reserve_used' => (int)$pdo->query("SELECT COALESCE(SUM(ABS(amount)),0) FROM roll_ledger WHERE type='USAGE' AND wallet_type='RESERVE' AND DATE_FORMAT(created_at,'%Y-%m')='{$ym}'")->fetchColumn(),
            'revenue_idr' => (float)$pdo->query("SELECT COALESCE(SUM(final_amount),0) FROM roll_orders WHERE status='APPROVED' AND DATE_FORMAT(created_at,'%Y-%m')='{$ym}'")->fetchColumn(),
        ];
    }

    json_response(200, [
        'kpis' => [
            'approved_revenue' => $rev, 'pending_orders_count' => $pend,
            'active_stores_count' => $activeSt, 'archived_stores_count' => $archSt,
            'total_main_rolls' => $mainSum, 'total_reserve_rolls' => $resSum, 'today_tx_count' => $todayTx,
        ],
        'trends' => $trends, 'stores' => $stores, 'recent_ledger' => $ledger, 'monthly_summaries' => $summaries,
    ]);
}

if ($route === 'ledger/export.csv' && $method === 'GET') {
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="roll_ledger.csv"');
    echo "ledger_id,created_wib,store_code,store_name,wallet_type,type,amount,balance_before,balance_after,reference_uuid,note\n";
    $rows = $pdo->query("SELECT l.*, s.store_code, s.store_name FROM roll_ledger l JOIN stores s ON s.store_id=l.store_id ORDER BY l.ledger_id DESC LIMIT 5000");
    $out = fopen('php://output', 'w');
    while ($r = $rows->fetch()) {
        fputcsv($out, [
            $r['ledger_id'], format_wib($r['created_at']), $r['store_code'], $r['store_name'],
            $r['wallet_type'], $r['type'], $r['amount'], $r['balance_before'], $r['balance_after'],
            $r['reference_uuid'], $r['note'],
        ]);
    }
    fclose($out);
    exit;
}

if ($route === 'orders' && $method === 'GET') {
    $all = $pdo->query(
        "SELECT o.*, s.store_name, p.name AS product_name, pr.code AS promo_code
         FROM roll_orders o
         LEFT JOIN stores s ON s.store_id = o.store_id
         LEFT JOIN roll_products p ON p.product_id = o.product_id
         LEFT JOIN promos pr ON pr.promo_id = o.promo_id
         ORDER BY o.created_at DESC LIMIT 200"
    )->fetchAll();
    foreach ($all as &$o) {
        $matches = [];
        $matchType = null;
        $maxSim = 0;
        foreach ($all as $other) {
            if ($other['order_id'] === $o['order_id']) continue;
            if (!empty($o['proof_file_hash']) && $o['proof_file_hash'] === $other['proof_file_hash']) {
                $matches[] = $other['order_code'];
                $matchType = 'EXACT_SHA256';
                $maxSim = 100;
            } else {
                $sim = phash_similarity_pct($o['proof_phash'] ?? null, $other['proof_phash'] ?? null);
                if ($sim >= 90) {
                    $matches[] = $other['order_code'];
                    if ($matchType !== 'EXACT_SHA256') $matchType = 'PHASH_SIMILAR';
                    if ($sim > $maxSim) $maxSim = $sim;
                }
            }
        }
        $o['order_id'] = (int)$o['order_id'];
        $o['rolls_purchased'] = (int)$o['rolls_purchased'];
        $o['bonus_rolls'] = (int)$o['bonus_rolls'];
        $o['is_unlimited'] = (int)$o['is_unlimited'];
        $o['duration_days'] = (int)$o['duration_days'];
        $o['unique_code'] = (int)$o['unique_code'];
        $o['subtotal'] = (float)$o['subtotal'];
        $o['discount_amount'] = (float)$o['discount_amount'];
        $o['final_amount'] = (float)$o['final_amount'];
        $o['fraud'] = [
            'is_duplicate' => count($matches) > 0,
            'match_type' => $matchType,
            'similarity_pct' => $maxSim,
            'matched_order_codes' => $matches,
        ];
    }
    json_response(200, ['orders' => $all]);
}

if (preg_match('#^orders/(\d+)/(approve|reject)$#', $route, $m) && $method === 'POST') {
    $oid = (int)$m[1];
    $action = $m[2];
    $b = get_json_body();
    $note = substr(trim((string)($b['admin_note'] ?? '')), 0, 250);

    $pdo->beginTransaction();
    $st = $pdo->prepare("SELECT * FROM roll_orders WHERE order_id = ? FOR UPDATE");
    $st->execute([$oid]);
    $ord = $st->fetch();
    if (!$ord || $ord['status'] !== 'PENDING') {
        $pdo->rollBack();
        json_response(400, ['error' => 'ORDER_NOT_FOUND_OR_PROCESSED']);
    }

    if ($action === 'reject') {
        if (strlen($note) < 4) { $pdo->rollBack(); json_response(400, ['error' => 'Alasan penolakan minimal 4 karakter.']); }
        $pdo->prepare("UPDATE roll_orders SET status='REJECTED', admin_note=?, approved_by=?, approved_at=UTC_TIMESTAMP() WHERE order_id=?")
            ->execute([$note, $admin['user_id'], $oid]);
        $pdo->commit();
        json_response(200, ['ok' => true]);
    }

    $sLock = $pdo->prepare("SELECT * FROM stores WHERE store_id = ? FOR UPDATE");
    $sLock->execute([$ord['store_id']]);
    $store = $sLock->fetch();
    $before = (int)$store['roll_balance'];
    $after = $before;
    $added = 0;
    $now = gmdate('Y-m-d H:i:s');

    if ((int)$ord['is_unlimited'] === 1) {
        $days = max(1, (int)$ord['duration_days']);
        $base = (!empty($store['unlimited_until']) && $store['unlimited_until'] > $now) ? $store['unlimited_until'] : $now;
        $nextUntil = gmdate('Y-m-d H:i:s', strtotime($base . " +{$days} days"));
        $pdo->prepare("UPDATE stores SET unlimited_until=?, total_approved_orders=total_approved_orders+1, ledger_version=ledger_version+1, last_activity_at=UTC_TIMESTAMP(), status='ACTIVE' WHERE store_id=?")
            ->execute([$nextUntil, $store['store_id']]);
        $ledgerNote = "Aktivasi Unlimited {$days} hari via {$ord['order_code']} s/d " . format_wib($nextUntil);
    } else {
        $added = (int)$ord['rolls_purchased'] + (int)$ord['bonus_rolls'];
        $after = $before + $added;
        $pdo->prepare("UPDATE stores SET roll_balance=?, total_approved_orders=total_approved_orders+1, ledger_version=ledger_version+1, last_activity_at=UTC_TIMESTAMP(), status='ACTIVE' WHERE store_id=?")
            ->execute([$after, $store['store_id']]);
        $ledgerNote = "Top-up {$ord['order_code']} (+{$added} Rol)";
    }

    $pdo->prepare("UPDATE roll_orders SET status='APPROVED', admin_note=?, approved_by=?, approved_at=UTC_TIMESTAMP() WHERE order_id=?")
        ->execute([$note ?: 'Disetujui admin', $admin['user_id'], $oid]);
    $pdo->prepare("INSERT INTO roll_ledger (store_id, actor_user_id, reference_uuid, wallet_type, type, amount, balance_before, balance_after, note, created_at) VALUES (?, ?, ?, 'MAIN', 'TOPUP', ?, ?, ?, ?, UTC_TIMESTAMP())")
        ->execute([$store['store_id'], $admin['user_id'], 'order-' . $ord['order_code'], $added, $before, $after, $ledgerNote]);
    $pdo->commit();
    json_response(200, ['ok' => true]);
}

if (preg_match('#^stores/([^/]+)/audit$#', $route, $m) && $method === 'GET') {
    $sid = $m[1];
    $st = $pdo->prepare("SELECT * FROM stores WHERE store_id = ? LIMIT 1");
    $st->execute([$sid]);
    $store = $st->fetch();
    if (!$store) json_response(404, ['error' => 'STORE_NOT_FOUND']);
    $store['roll_balance'] = (int)$store['roll_balance'];
    $store['reserve_roll_balance'] = (int)$store['reserve_roll_balance'];
    $store['is_verified'] = (int)$store['is_verified'];
    $uSt = $pdo->prepare("SELECT user_id, name, role, email, cashier_code, is_active, created_at FROM users WHERE store_id = ?");
    $uSt->execute([$sid]);
    $lSt = $pdo->prepare("SELECT * FROM roll_ledger WHERE store_id = ? ORDER BY created_at DESC LIMIT 80");
    $lSt->execute([$sid]);
    $sSt = $pdo->prepare("SELECT COUNT(*) FROM user_sessions WHERE store_id = ? AND expires_at > UTC_TIMESTAMP()");
    $sSt->execute([$sid]);
    json_response(200, [
        'store' => $store,
        'users' => $uSt->fetchAll(),
        'ledger' => $lSt->fetchAll(),
        'active_sessions_count' => (int)$sSt->fetchColumn(),
    ]);
}

if (preg_match('#^stores/([^/]+)/adjust$#', $route, $m) && $method === 'POST') {
    $sid = $m[1];
    $b = get_json_body();
    $wallet = ($b['wallet_type'] ?? '') === 'RESERVE' ? 'RESERVE' : 'MAIN';
    $delta = (int)($b['amount'] ?? 0);
    $note = substr(trim((string)($b['note'] ?? '')), 0, 240);
    if ($delta === 0 || strlen($note) < 4) json_response(400, ['error' => 'Nominal dan catatan minimal 4 karakter wajib diisi.']);
    $pdo->beginTransaction();
    $st = $pdo->prepare("SELECT * FROM stores WHERE store_id = ? FOR UPDATE");
    $st->execute([$sid]);
    $store = $st->fetch();
    if (!$store) { $pdo->rollBack(); json_response(404, ['error' => 'STORE_NOT_FOUND']); }
    $before = $wallet === 'MAIN' ? (int)$store['roll_balance'] : (int)$store['reserve_roll_balance'];
    $after = max(0, $before + $delta);
    $col = $wallet === 'MAIN' ? 'roll_balance' : 'reserve_roll_balance';
    $pdo->prepare("UPDATE stores SET {$col} = ?, ledger_version = ledger_version + 1 WHERE store_id = ?")->execute([$after, $sid]);
    $pdo->prepare("INSERT INTO roll_ledger (store_id, actor_user_id, reference_uuid, wallet_type, type, amount, balance_before, balance_after, note, created_at) VALUES (?, ?, ?, ?, 'ADMIN_ADJUSTMENT', ?, ?, ?, ?, UTC_TIMESTAMP())")
        ->execute([$sid, $admin['user_id'], 'adj-' . $store['store_code'] . '-' . time(), $wallet, $after - $before, $before, $after, $note]);
    $pdo->commit();
    json_response(200, ['ok' => true]);
}

if (preg_match('#^stores/([^/]+)/status$#', $route, $m) && $method === 'POST') {
    $sid = $m[1];
    $b = get_json_body();
    $status = (string)($b['status'] ?? '');
    if (!in_array($status, ['ACTIVE', 'SUSPENDED', 'ARCHIVED'], true)) json_response(400, ['error' => 'Status tidak valid.']);
    $pdo->prepare("UPDATE stores SET status = ?, ledger_version = ledger_version + 1, last_activity_at = UTC_TIMESTAMP() WHERE store_id = ?")
        ->execute([$status, $sid]);
    json_response(200, ['ok' => true]);
}

if (preg_match('#^stores/([^/]+)/reset-password$#', $route, $m) && $method === 'POST') {
    $sid = $m[1];
    $b = get_json_body();
    $pass = (string)($b['new_password'] ?? '');
    if (strlen($pass) < 6) json_response(400, ['error' => 'Password minimal 6 karakter.']);
    $pdo->prepare("UPDATE users SET password_hash = ? WHERE store_id = ? AND role = 'store_admin'")
        ->execute([password_hash($pass, PASSWORD_DEFAULT), $sid]);
    json_response(200, ['ok' => true]);
}

if (preg_match('#^stores/([^/]+)/revoke-sessions$#', $route, $m) && $method === 'POST') {
    $sid = $m[1];
    $st = $pdo->prepare("DELETE FROM user_sessions WHERE store_id = ?");
    $st->execute([$sid]);
    json_response(200, ['ok' => true, 'revoked_count' => $st->rowCount()]);
}

if ($route === 'products' && $method === 'GET') {
    $products = $pdo->query("SELECT * FROM roll_products ORDER BY sort_order ASC, product_id ASC")->fetchAll();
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
    $promos = $pdo->query("SELECT * FROM promos ORDER BY promo_id DESC")->fetchAll();
    foreach ($promos as &$pr) {
        $pr['promo_id'] = (int)$pr['promo_id'];
        $pr['discount_value'] = (float)$pr['discount_value'];
        $pr['max_discount'] = $pr['max_discount'] !== null ? (float)$pr['max_discount'] : null;
        $pr['min_purchase'] = (float)$pr['min_purchase'];
        $pr['quota_limit'] = (int)$pr['quota_limit'];
        $pr['used_count'] = (int)$pr['used_count'];
        $pr['is_active'] = (int)$pr['is_active'];
    }
    json_response(200, ['products' => $products, 'promos' => $promos]);
}

if ($route === 'products/upload-qris' && $method === 'POST') {
    if (empty($_FILES['qris_file']['tmp_name'])) json_response(400, ['error' => 'File QRIS wajib diunggah.']);
    $bytes = file_get_contents($_FILES['qris_file']['tmp_name']);
    $ext = $bytes !== false ? detect_image_ext($bytes) : null;
    if (!$ext) json_response(400, ['error' => 'Gambar QRIS harus berformat JPG, PNG, atau WEBP asli.']);
    $uploadsDir = dirname(__DIR__, 2) . '/uploads';
    if (!is_dir($uploadsDir)) mkdir($uploadsDir, 0755, true);
    $safeName = 'qris_prod_' . time() . '_' . bin2hex(random_bytes(4)) . '.' . $ext;
    file_put_contents($uploadsDir . '/' . $safeName, $bytes);
    json_response(200, ['path' => '/uploads/' . $safeName]);
}

if ($route === 'products' && $method === 'POST') {
    $b = get_json_body();
    $isUnlim = !empty($b['is_unlimited']) ? 1 : 0;
    $dur = $isUnlim ? max(1, (int)($b['duration_days'] ?? 30)) : 0;
    $rollAmt = $isUnlim ? 0 : max(1, (int)($b['roll_amount'] ?? 100));
    $bonus = $isUnlim ? 0 : max(0, (int)($b['bonus_rolls'] ?? 0));
    $pdo->prepare("INSERT INTO roll_products (name, subtitle, roll_amount, bonus_rolls, is_unlimited, duration_days, price, original_price, qris_image, qris_merchant_name, badge_text, is_featured, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        ->execute([
            substr((string)($b['name'] ?? 'Paket'), 0, 100), substr((string)($b['subtitle'] ?? ''), 0, 150),
            $rollAmt, $bonus, $isUnlim, $dur, max(1000, (float)($b['price'] ?? 10000)),
            !empty($b['original_price']) ? (float)$b['original_price'] : null,
            $b['qris_image'] ?? null, $b['qris_merchant_name'] ?? null,
            $b['badge_text'] ?? null, !empty($b['is_featured']) ? 1 : 0, (int)($b['sort_order'] ?? 1), 1,
        ]);
    json_response(201, ['ok' => true]);
}

if (preg_match('#^products/(\d+)$#', $route, $m) && $method === 'PUT') {
    $id = (int)$m[1];
    $b = get_json_body();
    $isUnlim = !empty($b['is_unlimited']) ? 1 : 0;
    $dur = $isUnlim ? max(1, (int)($b['duration_days'] ?? 30)) : 0;
    $rollAmt = $isUnlim ? 0 : max(1, (int)($b['roll_amount'] ?? 100));
    $bonus = $isUnlim ? 0 : max(0, (int)($b['bonus_rolls'] ?? 0));
    $pdo->prepare("UPDATE roll_products SET name=?, subtitle=?, roll_amount=?, bonus_rolls=?, is_unlimited=?, duration_days=?, price=?, original_price=?, qris_image=?, qris_merchant_name=?, badge_text=?, is_featured=?, sort_order=?, is_active=? WHERE product_id=?")
        ->execute([
            substr((string)($b['name'] ?? 'Paket'), 0, 100), substr((string)($b['subtitle'] ?? ''), 0, 150),
            $rollAmt, $bonus, $isUnlim, $dur, max(1000, (float)($b['price'] ?? 10000)),
            !empty($b['original_price']) ? (float)$b['original_price'] : null,
            $b['qris_image'] ?? null, $b['qris_merchant_name'] ?? null,
            $b['badge_text'] ?? null, !empty($b['is_featured']) ? 1 : 0, (int)($b['sort_order'] ?? 1),
            isset($b['is_active']) ? ((int)$b['is_active'] ? 1 : 0) : 1, $id,
        ]);
    json_response(200, ['ok' => true]);
}

if (preg_match('#^products/(\d+)$#', $route, $m) && $method === 'DELETE') {
    $id = (int)$m[1];
    $used = (int)$pdo->query("SELECT COUNT(*) FROM roll_orders WHERE product_id = {$id}")->fetchColumn();
    if ($used > 0) {
        $pdo->prepare("UPDATE roll_products SET is_active = 0 WHERE product_id = ?")->execute([$id]);
    } else {
        $pdo->prepare("DELETE FROM roll_products WHERE product_id = ?")->execute([$id]);
    }
    json_response(200, ['ok' => true]);
}

if ($route === 'promos' && $method === 'POST') {
    $b = get_json_body();
    $code = strtoupper(substr(trim((string)($b['code'] ?? '')), 0, 32));
    if ($code === '') json_response(400, ['error' => 'Kode promo wajib diisi.']);
    $pdo->prepare("INSERT INTO promos (code, discount_type, discount_value, max_discount, min_purchase, quota_limit, used_count, valid_until, is_active) VALUES (?, ?, ?, ?, ?, ?, 0, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 90 DAY), 1)")
        ->execute([
            $code,
            ($b['discount_type'] ?? '') === 'FIXED' ? 'FIXED' : 'PERCENT',
            max(1, (float)($b['discount_value'] ?? 10)),
            !empty($b['max_discount']) ? (float)$b['max_discount'] : null,
            max(0, (float)($b['min_purchase'] ?? 0)),
            max(0, (int)($b['quota_limit'] ?? 0)),
        ]);
    json_response(201, ['ok' => true]);
}

if (preg_match('#^promos/(\d+)$#', $route, $m) && $method === 'PUT') {
    $id = (int)$m[1];
    $b = get_json_body();
    if (isset($b['is_active'])) {
        $pdo->prepare("UPDATE promos SET is_active = ? WHERE promo_id = ?")->execute([(int)$b['is_active'] ? 1 : 0, $id]);
    }
    json_response(200, ['ok' => true]);
}

if (preg_match('#^promos/(\d+)$#', $route, $m) && $method === 'DELETE') {
    $pdo->prepare("DELETE FROM promos WHERE promo_id = ?")->execute([(int)$m[1]]);
    json_response(200, ['ok' => true]);
}

if ($route === 'settings' && $method === 'GET') {
    json_response(200, ['settings' => get_settings_map($pdo)]);
}

if ($route === 'settings' && $method === 'PUT') {
    $b = get_json_body();
    $incoming = is_array($b['settings'] ?? null) ? $b['settings'] : [];
    $stmt = $pdo->prepare("INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)");
    foreach ($incoming as $k => $v) {
        $stmt->execute([(string)$k, trim((string)$v)]);
    }
    json_response(200, ['settings' => get_settings_map($pdo)]);
}

if ($route === 'connection-kit' && $method === 'GET') {
    $settings = get_settings_map($pdo);
    $base = rtrim((string)($settings['hosting_base_url'] ?? 'https://mahika.mitraweb.it/serverol'), '/');
    json_response(200, [
        'base_url' => $base,
        'api_base_url' => $base . '/api/v1',
        'client_api_key' => $settings['client_api_key'] ?? '',
        'policy' => [
            'instant_welcome_rolls' => $settings['instant_welcome_rolls'] ?? '15',
            'verified_bonus_rolls'  => $settings['verified_bonus_rolls'] ?? '35',
            'reserve_rolls_amount'  => $settings['reserve_rolls_amount'] ?? '30',
            'reserve_cycle_months'  => $settings['reserve_cycle_months'] ?? '3',
            'max_offline_rolls'     => $settings['max_offline_rolls'] ?? '25',
        ],
        'snippets' => [
            'js'     => "// Base URL: {$base}/api/v1",
            'kotlin' => "// Base URL: {$base}/api/v1/",
            'php'    => "// Base URL: {$base}/api/v1",
        ],
    ]);
}

if ($route === 'server/health' && $method === 'GET') {
    $uploadsDir = dirname(__DIR__, 2) . '/uploads';
    $upBytes = 0; $upCount = 0;
    if (is_dir($uploadsDir)) {
        foreach (scandir($uploadsDir) ?: [] as $f) {
            if ($f === '.' || $f === '..' || $f === '.htaccess') continue;
            $p = $uploadsDir . '/' . $f;
            if (is_file($p)) { $upBytes += filesize($p) ?: 0; $upCount++; }
        }
    }
    json_response(200, [
        'utc_time' => gmdate('c'),
        'wib_time' => format_wib(gmdate('Y-m-d H:i:s')),
        'node_version' => 'PHP ' . PHP_VERSION,
        'uptime_seconds' => 0,
        'memory_rss_mb' => round(memory_get_usage(true) / 1048576),
        'storage' => ['db_size_kb' => 0, 'uploads_size_kb' => round($upBytes / 1024), 'uploads_file_count' => $upCount],
        'table_counts' => [
            'stores' => (int)$pdo->query("SELECT COUNT(*) FROM stores")->fetchColumn(),
            'users' => (int)$pdo->query("SELECT COUNT(*) FROM users")->fetchColumn(),
            'user_sessions' => (int)$pdo->query("SELECT COUNT(*) FROM user_sessions")->fetchColumn(),
            'roll_products' => (int)$pdo->query("SELECT COUNT(*) FROM roll_products")->fetchColumn(),
            'roll_orders' => (int)$pdo->query("SELECT COUNT(*) FROM roll_orders")->fetchColumn(),
            'roll_ledger' => (int)$pdo->query("SELECT COUNT(*) FROM roll_ledger")->fetchColumn(),
            'roll_monthly_summaries' => (int)$pdo->query("SELECT COUNT(*) FROM roll_monthly_summaries")->fetchColumn(),
            'admin_audit_logs' => (int)$pdo->query("SELECT COUNT(*) FROM admin_audit_logs")->fetchColumn(),
        ],
        'php_target_spec' => ['php_min' => '8.2+', 'mysql_engine' => 'InnoDB UTC', 'cron_schedule' => '0 19 * * *'],
        'php_bundle_files' => [],
        'audit_logs' => $pdo->query("SELECT * FROM admin_audit_logs ORDER BY log_id DESC LIMIT 50")->fetchAll(),
    ]);
}

if ($route === 'server/run-cron' && $method === 'POST') {
    $cronCandidates = [
        dirname(__DIR__, 4) . '/serverol_private/cron/cron_maintenance.php',
        dirname(__DIR__, 3) . '/serverol_private/cron/cron_maintenance.php',
        dirname(__DIR__, 2) . '/private/cron/cron_maintenance.php',
    ];
    foreach ($cronCandidates as $c) {
        if (is_file($c)) {
            ob_start();
            include $c;
            $out = ob_get_clean();
            json_response(200, ['report' => ['status' => 'OK', 'output' => trim((string)$out), 'executed_at_wib' => format_wib(gmdate('Y-m-d H:i:s'))]]);
        }
    }
    json_response(200, ['report' => ['status' => 'SKIPPED', 'output' => 'cron_maintenance.php tidak ditemukan.']]);
}

json_response(404, ['error' => 'ADMIN_ROUTE_NOT_FOUND']);
