import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import zlib from 'zlib';
import { createServer as createViteServer } from 'vite';
import type {
  AnalyticsTrendPoint,
  EnrichedOrder,
  FraudMatchInfo,
  PromoRecord,
  RollOrderRecord,
  RollProductRecord,
  StoreStatus,
  SystemSettingsMap,
} from './src/types.ts';
import {
  applyReserveResetIfDue,
  buildOfflineAllowance,
  isUnlimitedActive,
  runMaintenanceCycle,
} from './server/automation.ts';
import {
  addDaysUtc,
  addMonthsUtc,
  formatWib,
  generateSqlDump,
  nowUtcIso,
  readDb,
  UPLOADS_DIR,
  withTransaction,
  type DatabaseSchema,
} from './server/db.ts';
import {
  computePerceptualHash,
  computePhashSimilarityPct,
  computeSha256,
  detectImageMagic,
} from './server/phash.ts';
import {
  buildTarGzArchive,
  getClientInjectionSnippets,
  getPhpMysqlHostingFiles,
  getUploadBundleEntries,
} from './server/phpBundle.ts';
import {
  checkRateLimit,
  generateOpaqueToken,
  hashOtp,
  hashPassword,
  hashToken,
  maskStoreName,
  resetRateLimit,
  verifyPassword,
} from './server/security.ts';

dotenv.config();

const PORT = 3000;
const app = express();
app.set('trust proxy', true);

app.use(express.json({ limit: '2mb' }));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
app.use(
  '/uploads',
  express.static(UPLOADS_DIR, {
    dotfiles: 'deny',
    index: false,
    maxAge: '1d',
  })
);

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || '127.0.0.1';
}

function getBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth) return null;
  const m = auth.match(/^Bearer\s+([a-f0-9]{64})$/i);
  return m ? m[1] : null;
}

function getBaseUrl(req: Request): string {
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

// ============================================================================
// AUTHENTICATION MIDDLEWARE
// ============================================================================
interface AuthedRequest extends Request {
  authAdminId?: string;
  authAdminEmail?: string;
  authStoreId?: string;
  authUserId?: string;
}

function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'ADMIN_AUTH_REQUIRED' });
    return;
  }
  const tokenHash = hashToken(token);
  const db = readDb();
  const nowMs = Date.now();
  const session = db.user_sessions.find(
    (s) => s.token_hash === tokenHash && new Date(s.expires_at).getTime() > nowMs
  );
  if (!session) {
    res.status(401).json({ error: 'SESSION_EXPIRED_OR_INVALID' });
    return;
  }
  const user = db.users.find(
    (u) => u.user_id === session.user_id && u.role === 'super_admin' && u.is_active === 1
  );
  if (!user) {
    res.status(403).json({ error: 'SUPER_ADMIN_ONLY' });
    return;
  }
  req.authAdminId = user.user_id;
  req.authAdminEmail = user.email || 'admin';
  next();
}

function computeOrderFraudInfo(
  order: RollOrderRecord,
  allOrders: RollOrderRecord[]
): FraudMatchInfo {
  const exactMatches: string[] = [];
  const phashMatches: string[] = [];
  let maxSim = 0;

  for (const other of allOrders) {
    if (other.order_id === order.order_id) continue;
    if (order.proof_file_hash && other.proof_file_hash === order.proof_file_hash) {
      exactMatches.push(other.order_code);
      maxSim = 100;
    } else if (order.proof_phash && other.proof_phash) {
      const sim = computePhashSimilarityPct(order.proof_phash, other.proof_phash);
      if (sim >= 90) {
        phashMatches.push(other.order_code);
        if (sim > maxSim) maxSim = sim;
      }
    }
  }

  if (exactMatches.length > 0) {
    return {
      is_duplicate: true,
      match_type: 'EXACT_SHA256',
      similarity_pct: 100,
      matched_order_codes: exactMatches,
    };
  }
  if (phashMatches.length > 0) {
    return {
      is_duplicate: true,
      match_type: 'PHASH_SIMILAR',
      similarity_pct: maxSim,
      matched_order_codes: phashMatches,
    };
  }
  return {
    is_duplicate: false,
    match_type: null,
    similarity_pct: 0,
    matched_order_codes: [],
  };
}

function enrichOrders(db: DatabaseSchema): EnrichedOrder[] {
  const storeMap = new Map(db.stores.map((s) => [s.store_id, s]));
  const productMap = new Map(db.roll_products.map((p) => [p.product_id, p]));
  const promoMap = new Map(db.promos.map((p) => [p.promo_id, p]));

  return db.roll_orders
    .slice()
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map((o) => ({
      ...o,
      store_name: storeMap.get(o.store_id)?.store_name || `Toko ${o.store_code_snapshot}`,
      product_name: productMap.get(o.product_id)?.name || `Paket #${o.product_id}`,
      promo_code: o.promo_id ? promoMap.get(o.promo_id)?.code || null : null,
      fraud: computeOrderFraudInfo(o, db.roll_orders),
    }));
}

// ============================================================================
// 1. PUBLIC STOREFRONT & CHECKOUT QRIS PER PRODUK
// ============================================================================
app.get('/api/storefront/bootstrap', (_req, res) => {
  const db = readDb();
  const activeProducts = db.roll_products
    .filter((p) => p.is_active === 1)
    .sort((a, b) => a.sort_order - b.sort_order);

  res.json({
    products: activeProducts,
    policy: {
      instant_welcome_rolls: Number(db.system_settings.instant_welcome_rolls || 15),
      verified_bonus_rolls: Number(db.system_settings.verified_bonus_rolls || 35),
      reserve_rolls_amount: Number(db.system_settings.reserve_rolls_amount || 30),
      reserve_cycle_months: Number(db.system_settings.reserve_cycle_months || 3),
    },
    whatsapp_admin_number: db.system_settings.whatsapp_admin_number,
    fallback_qris_image: db.system_settings.fallback_qris_image,
    fallback_qris_merchant: db.system_settings.fallback_qris_merchant,
    maintenance_mode: db.system_settings.maintenance_mode === '1',
    server_time_wib: formatWib(nowUtcIso()),
  });
});

app.get('/api/storefront/store-check', async (req, res) => {
  const code = String(req.query.code || '').trim().toUpperCase();
  if (!/^KSR-[A-Z0-9]{3,8}$/.test(code)) {
    res.status(400).json({ error: 'Format kode toko harus seperti KSR-4821.' });
    return;
  }

  const result = await withTransaction((db) => {
    const store = db.stores.find((s) => s.store_code.toUpperCase() === code);
    if (!store) return null;
    applyReserveResetIfDue(db, store);
    return store;
  });

  if (!result) {
    res.status(404).json({ error: 'Kode toko tidak ditemukan.' });
    return;
  }

  res.json({
    store_code: result.store_code,
    masked_name: maskStoreName(result.store_name),
    is_verified: result.is_verified === 1,
    roll_balance: result.roll_balance,
    reserve_roll_balance: result.reserve_roll_balance,
    total_available: result.roll_balance + result.reserve_roll_balance,
    reserve_reset_at: result.reserve_reset_at,
    reserve_reset_wib: formatWib(result.reserve_reset_at),
    unlimited_active: isUnlimitedActive(result),
    unlimited_until: result.unlimited_until,
    unlimited_until_wib: result.unlimited_until ? formatWib(result.unlimited_until) : null,
    status: result.status,
  });
});

app.post('/api/storefront/validate-promo', (req, res) => {
  const code = String(req.body?.promo_code || '').trim().toUpperCase();
  const productId = Number(req.body?.product_id || 0);
  const db = readDb();

  const product = db.roll_products.find((p) => p.product_id === productId && p.is_active === 1);
  if (!product) {
    res.status(404).json({ error: 'Produk tidak ditemukan.' });
    return;
  }
  if (!code) {
    res.status(400).json({ error: 'Masukkan kode promo.' });
    return;
  }

  const promo = db.promos.find((p) => p.code.toUpperCase() === code && p.is_active === 1);
  if (!promo) {
    res.status(404).json({ error: 'Kode promo tidak valid atau sudah nonaktif.' });
    return;
  }
  if (promo.valid_until && new Date(promo.valid_until).getTime() < Date.now()) {
    res.status(400).json({ error: 'Masa berlaku kode promo telah berakhir.' });
    return;
  }
  if (promo.quota_limit > 0 && promo.used_count >= promo.quota_limit) {
    res.status(400).json({ error: 'Kuota kode promo sudah habis.' });
    return;
  }
  if (product.price < promo.min_purchase) {
    res.status(400).json({
      error: `Minimal pembelian Rp ${promo.min_purchase.toLocaleString('id-ID')} untuk kode ini.`,
    });
    return;
  }

  let discount = 0;
  if (promo.discount_type === 'PERCENT') {
    discount = Math.floor((product.price * promo.discount_value) / 100);
    if (promo.max_discount !== null && discount > promo.max_discount) {
      discount = promo.max_discount;
    }
  } else {
    discount = promo.discount_value;
  }
  discount = Math.min(discount, product.price);

  res.json({
    promo_id: promo.promo_id,
    code: promo.code,
    discount_amount: discount,
    discounted_subtotal: Math.max(0, product.price - discount),
  });
});

app.post(
  '/api/storefront/checkout',
  uploadMemory.single('payment_proof'),
  async (req, res) => {
    try {
      const storeCode = String(req.body?.store_code || '').trim().toUpperCase();
      const productId = Number(req.body?.product_id || 0);
      const promoCode = String(req.body?.promo_code || '').trim().toUpperCase();
      const file = req.file;

      if (!/^KSR-[A-Z0-9]{3,8}$/.test(storeCode)) {
        res.status(400).json({ error: 'Kode toko tidak valid.' });
        return;
      }
      if (!file) {
        res.status(400).json({ error: 'Wajib unggah bukti transfer QRIS (JPG/PNG/WEBP).' });
        return;
      }
      const format = detectImageMagic(file.buffer);
      if (!format) {
        res.status(400).json({ error: 'File bukti harus berupa gambar asli JPG, PNG, atau WEBP.' });
        return;
      }

      const proofSha = computeSha256(file.buffer);
      const proofPhash = computePerceptualHash(file.buffer, format);
      const ext = format === 'jpeg' ? 'jpg' : format;
      const safeName = `proof_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${ext}`;
      const diskPath = path.join(UPLOADS_DIR, safeName);
      fs.writeFileSync(diskPath, file.buffer);

      const created = await withTransaction((db) => {
        if (db.system_settings.maintenance_mode === '1') {
          throw new Error('MAINTENANCE_MODE');
        }
        const store = db.stores.find((s) => s.store_code.toUpperCase() === storeCode);
        if (!store) throw new Error('STORE_NOT_FOUND');
        if (store.status === 'SUSPENDED') throw new Error('STORE_SUSPENDED');

        const product = db.roll_products.find(
          (p) => p.product_id === productId && p.is_active === 1
        );
        if (!product) throw new Error('PRODUCT_NOT_FOUND');

        let promo: PromoRecord | undefined;
        let discountAmount = 0;
        if (promoCode) {
          promo = db.promos.find((p) => p.code.toUpperCase() === promoCode && p.is_active === 1);
          if (
            promo &&
            (!promo.valid_until || new Date(promo.valid_until).getTime() >= Date.now()) &&
            (promo.quota_limit === 0 || promo.used_count < promo.quota_limit) &&
            product.price >= promo.min_purchase
          ) {
            if (promo.discount_type === 'PERCENT') {
              discountAmount = Math.floor((product.price * promo.discount_value) / 100);
              if (promo.max_discount !== null && discountAmount > promo.max_discount) {
                discountAmount = promo.max_discount;
              }
            } else {
              discountAmount = promo.discount_value;
            }
            discountAmount = Math.min(discountAmount, product.price);
            promo.used_count += 1;
          }
        }

        // Generate 3-digit unique code avoiding collision with active PENDING orders
        const minCode = Math.max(1, parseInt(db.system_settings.unique_code_min || '1', 10));
        const maxCode = Math.min(499, parseInt(db.system_settings.unique_code_max || '499', 10));
        const usedPendingCodes = new Set(
          db.roll_orders
            .filter((o) => o.status === 'PENDING')
            .map((o) => o.unique_code)
        );
        let uniqueCode = minCode + crypto.randomInt(Math.max(1, maxCode - minCode + 1));
        for (let attempt = 0; attempt < 25 && usedPendingCodes.has(uniqueCode); attempt++) {
          uniqueCode = minCode + crypto.randomInt(Math.max(1, maxCode - minCode + 1));
        }

        const subtotal = product.price;
        const finalAmount = Math.max(0, subtotal - discountAmount) + uniqueCode;
        const now = nowUtcIso();
        const orderCode = `ORD-${now.slice(2, 10).replace(/-/g, '')}-${crypto.randomInt(1000, 9999)}`;

        const order: RollOrderRecord = {
          order_id: db.counters.order_id++,
          order_code: orderCode,
          store_id: store.store_id,
          store_code_snapshot: store.store_code,
          product_id: product.product_id,
          promo_id: promo ? promo.promo_id : null,
          rolls_purchased: product.is_unlimited ? 0 : product.roll_amount,
          bonus_rolls: product.is_unlimited ? 0 : product.bonus_rolls,
          is_unlimited: product.is_unlimited ? 1 : 0,
          duration_days: product.is_unlimited ? Math.max(1, product.duration_days || 30) : 0,
          subtotal,
          discount_amount: discountAmount,
          unique_code: uniqueCode,
          final_amount: finalAmount,
          payment_proof_path: `/uploads/${safeName}`,
          proof_file_hash: proofSha,
          proof_phash: proofPhash,
          status: 'PENDING',
          admin_note: null,
          approved_by: null,
          approved_at: null,
          created_at: now,
        };
        db.roll_orders.push(order);

        return {
          order,
          product,
          whatsapp_admin_number: db.system_settings.whatsapp_admin_number,
          qris_image: product.qris_image || db.system_settings.fallback_qris_image,
          qris_merchant_name:
            product.qris_merchant_name || db.system_settings.fallback_qris_merchant,
        };
      });

      res.status(201).json({
        order_code: created.order.order_code,
        store_code: created.order.store_code_snapshot,
        product_name: created.product.name,
        rolls_total: created.order.rolls_purchased + created.order.bonus_rolls,
        is_unlimited: created.order.is_unlimited === 1,
        duration_days: created.order.duration_days,
        subtotal: created.order.subtotal,
        discount_amount: created.order.discount_amount,
        unique_code: created.order.unique_code,
        final_amount: created.order.final_amount,
        status: created.order.status,
        qris_image: created.qris_image,
        qris_merchant_name: created.qris_merchant_name,
        whatsapp_admin_number: created.whatsapp_admin_number,
        created_at_wib: formatWib(created.order.created_at),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'CHECKOUT_FAILED';
      const statusMap: Record<string, [number, string]> = {
        MAINTENANCE_MODE: [503, 'Server sedang dalam mode pemeliharaan sementara.'],
        STORE_NOT_FOUND: [404, 'Kode toko tidak ditemukan.'],
        STORE_SUSPENDED: [403, 'Akun toko sedang ditangguhkan. Hubungi admin.'],
        PRODUCT_NOT_FOUND: [404, 'Paket rol tidak ditemukan.'],
      };
      const mapped = statusMap[msg];
      if (mapped) {
        res.status(mapped[0]).json({ error: mapped[1] });
        return;
      }
      res.status(500).json({ error: 'Gagal memproses checkout.' });
    }
  }
);

app.get('/api/storefront/orders/track', (req, res) => {
  const q = String(req.query.q || '').trim().toUpperCase();
  if (!q) {
    res.status(400).json({ error: 'Masukkan kode pesanan (ORD-...) atau kode toko (KSR-...).' });
    return;
  }
  const db = readDb();
  const productMap = new Map(db.roll_products.map((p) => [p.product_id, p]));
  const storeMap = new Map(db.stores.map((s) => [s.store_id, s]));

  const matches = db.roll_orders
    .filter(
      (o) =>
        o.order_code.toUpperCase() === q || o.store_code_snapshot.toUpperCase() === q
    )
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 10)
    .map((o) => {
      const st = storeMap.get(o.store_id);
      return {
        order_code: o.order_code,
        store_code: o.store_code_snapshot,
        masked_store_name: st ? maskStoreName(st.store_name) : o.store_code_snapshot,
        product_name: productMap.get(o.product_id)?.name || `Paket #${o.product_id}`,
        rolls_total: o.rolls_purchased + o.bonus_rolls,
        is_unlimited: o.is_unlimited === 1,
        duration_days: o.duration_days || 0,
        unique_code: o.unique_code,
        final_amount: o.final_amount,
        status: o.status,
        admin_note: o.admin_note,
        created_at_wib: formatWib(o.created_at),
        approved_at_wib: o.approved_at ? formatWib(o.approved_at) : null,
      };
    });

  res.json({ orders: matches });
});

// ============================================================================
// 2. CLIENT POS API v1 (ZERO session_start, DELTA SYNC, HMAC OFFLINE ALLOWANCE)
// ============================================================================
app.post('/api/v1/auth/register', async (req, res) => {
  const storeName = String(req.body?.store_name || '').trim();
  const ownerPhone = String(req.body?.owner_phone || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (storeName.length < 2 || !email.includes('@') || password.length < 6) {
    res.status(400).json({ error: 'INVALID_REGISTRATION_PAYLOAD' });
    return;
  }

  try {
    const created = await withTransaction((db) => {
      if (db.users.some((u) => u.email?.toLowerCase() === email)) {
        throw new Error('EMAIL_ALREADY_EXISTS');
      }
      const now = nowUtcIso();
      const instantRolls = Math.max(0, parseInt(db.system_settings.instant_welcome_rolls || '15', 10));
      const reserveRolls = Math.max(0, parseInt(db.system_settings.reserve_rolls_amount || '30', 10));
      const cycleMonths = Math.max(1, parseInt(db.system_settings.reserve_cycle_months || '3', 10));

      let storeCode = `KSR-${crypto.randomInt(1000, 9999)}`;
      while (db.stores.some((s) => s.store_code === storeCode)) {
        storeCode = `KSR-${crypto.randomInt(1000, 9999)}`;
      }
      const storeId = crypto.randomUUID();
      const userId = crypto.randomUUID();
      const otpPlain = String(crypto.randomInt(100000, 999999));

      const store = {
        store_id: storeId,
        store_code: storeCode,
        store_name: storeName,
        owner_phone: ownerPhone || '628000000000',
        is_verified: 0,
        roll_balance: instantRolls,
        reserve_roll_balance: reserveRolls,
        reserve_reset_at: addMonthsUtc(now, cycleMonths),
        total_approved_orders: 0,
        ledger_version: 1,
        last_usage_at: null,
        last_activity_at: now,
        unlimited_until: null,
        status: 'ACTIVE' as const,
        created_at: now,
      };
      db.stores.push(store);

      db.users.push({
        user_id: userId,
        store_id: storeId,
        name: `${storeName} Admin`,
        role: 'store_admin',
        email,
        password_hash: hashPassword(password),
        cashier_code: null,
        otp_code_hash: hashOtp(otpPlain),
        otp_expires_at: addDaysUtc(now, 1),
        is_active: 1,
        created_at: now,
      });

      db.roll_ledger.push({
        ledger_id: db.counters.ledger_id++,
        store_id: storeId,
        actor_user_id: userId,
        reference_uuid: `reg-instant-${storeCode}`,
        wallet_type: 'MAIN',
        type: 'WELCOME_BONUS',
        amount: instantRolls,
        balance_before: 0,
        balance_after: instantRolls,
        note: `${instantRolls} Rol Utama instan saat registrasi (Verifikasi OTP untuk tambahan +${db.system_settings.verified_bonus_rolls} Rol)`,
        created_at: now,
      });

      return {
        store,
        otp_preview: otpPlain,
        verified_bonus_rolls: Number(db.system_settings.verified_bonus_rolls || 35),
      };
    });

    res.status(201).json({
      store_id: created.store.store_id,
      store_code: created.store.store_code,
      is_verified: false,
      roll_balance: created.store.roll_balance,
      reserve_roll_balance: created.store.reserve_roll_balance,
      pending_otp_bonus_rolls: created.verified_bonus_rolls,
      sandbox_otp_code: created.otp_preview,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'REGISTER_ERROR';
    res.status(msg === 'EMAIL_ALREADY_EXISTS' ? 409 : 500).json({ error: msg });
  }
});

app.post('/api/v1/auth/verify-otp', async (req, res) => {
  const storeCode = String(req.body?.store_code || '').trim().toUpperCase();
  const otp = String(req.body?.otp || '').trim();
  if (!storeCode || !otp) {
    res.status(400).json({ error: 'STORE_CODE_AND_OTP_REQUIRED' });
    return;
  }

  try {
    const result = await withTransaction((db) => {
      const store = db.stores.find((s) => s.store_code === storeCode);
      if (!store) throw new Error('STORE_NOT_FOUND');
      const owner = db.users.find(
        (u) => u.store_id === store.store_id && u.role === 'store_admin'
      );
      if (!owner) throw new Error('OWNER_NOT_FOUND');

      if (store.is_verified === 1) {
        return {
          already_verified: true,
          store_code: store.store_code,
          roll_balance: store.roll_balance,
          reserve_roll_balance: store.reserve_roll_balance,
          ledger_version: store.ledger_version,
        };
      }

      if (
        !owner.otp_code_hash ||
        !owner.otp_expires_at ||
        new Date(owner.otp_expires_at).getTime() < Date.now() ||
        owner.otp_code_hash !== hashOtp(otp)
      ) {
        throw new Error('INVALID_OR_EXPIRED_OTP');
      }

      const bonus = Math.max(0, parseInt(db.system_settings.verified_bonus_rolls || '35', 10));
      const before = store.roll_balance;
      const after = before + bonus;
      const now = nowUtcIso();

      store.is_verified = 1;
      store.roll_balance = after;
      store.ledger_version += 1;
      store.last_activity_at = now;
      owner.otp_code_hash = null;
      owner.otp_expires_at = null;

      db.roll_ledger.push({
        ledger_id: db.counters.ledger_id++,
        store_id: store.store_id,
        actor_user_id: owner.user_id,
        reference_uuid: `welcome-verified-${store.store_code}`,
        wallet_type: 'MAIN',
        type: 'WELCOME_BONUS',
        amount: bonus,
        balance_before: before,
        balance_after: after,
        note: `WELCOME_BONUS_VERIFIED (+${bonus} Rol Utama setelah verifikasi OTP)`,
        created_at: now,
      });

      return {
        already_verified: false,
        store_code: store.store_code,
        roll_balance: store.roll_balance,
        reserve_roll_balance: store.reserve_roll_balance,
        ledger_version: store.ledger_version,
      };
    });

    res.json({ verified: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'OTP_FAILED';
    res.status(msg === 'STORE_NOT_FOUND' ? 404 : 400).json({ error: msg });
  }
});

app.post('/api/v1/auth/login', async (req, res) => {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`client_login:${ip}`, 15, 10 * 60 * 1000);
  if (!rl.allowed) {
    res.status(429).json({ error: 'TOO_MANY_ATTEMPTS', retry_after_sec: rl.retryAfterSec });
    return;
  }

  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const cashierCode = String(req.body?.cashier_code || '').trim().toUpperCase();
  const deviceInfo = String(req.body?.device_info || 'POS Terminal').slice(0, 120);

  try {
    const authResult = await withTransaction((db) => {
      let user = null;
      if (cashierCode) {
        user = db.users.find(
          (u) => u.cashier_code?.toUpperCase() === cashierCode && u.is_active === 1
        );
      } else if (email && password) {
        user = db.users.find(
          (u) =>
            u.email?.toLowerCase() === email &&
            u.is_active === 1 &&
            u.role !== 'super_admin' &&
            verifyPassword(password, u.password_hash)
        );
      }

      if (!user || !user.store_id) {
        throw new Error('INVALID_CREDENTIALS');
      }
      const store = db.stores.find((s) => s.store_id === user.store_id);
      if (!store || store.status === 'SUSPENDED') {
        throw new Error('STORE_SUSPENDED_OR_MISSING');
      }
      if (store.status === 'ARCHIVED') {
        store.status = 'ACTIVE';
      }

      applyReserveResetIfDue(db, store);
      const now = nowUtcIso();
      store.last_activity_at = now;

      const rawToken = generateOpaqueToken();
      db.user_sessions.push({
        session_id: db.counters.session_id++,
        user_id: user.user_id,
        store_id: store.store_id,
        token_hash: hashToken(rawToken),
        device_info: deviceInfo,
        ip_address: ip,
        expires_at: addDaysUtc(now, 30),
        last_active_at: now,
      });

      return {
        token: rawToken,
        user: {
          user_id: user.user_id,
          name: user.name,
          role: user.role,
        },
        store: {
          store_id: store.store_id,
          store_code: store.store_code,
          store_name: store.store_name,
          roll_balance: store.roll_balance,
          reserve_roll_balance: store.reserve_roll_balance,
          reserve_reset_at: store.reserve_reset_at,
          ledger_version: store.ledger_version,
        },
        offline_allowance: buildOfflineAllowance(db, store),
      };
    });

    resetRateLimit(`client_login:${ip}`);
    res.json(authResult);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'LOGIN_FAILED';
    res.status(401).json({ error: msg });
  }
});

async function resolveClientSession(req: Request, db: DatabaseSchema) {
  const token = getBearerToken(req);
  if (!token) throw new Error('MISSING_BEARER_TOKEN');
  const hash = hashToken(token);
  const nowMs = Date.now();
  const sess = db.user_sessions.find(
    (s) => s.token_hash === hash && new Date(s.expires_at).getTime() > nowMs
  );
  if (!sess || !sess.store_id) throw new Error('INVALID_OR_EXPIRED_SESSION');
  const user = db.users.find((u) => u.user_id === sess.user_id && u.is_active === 1);
  const store = db.stores.find((s) => s.store_id === sess.store_id);
  if (!user || !store) throw new Error('STORE_OR_USER_MISSING');
  if (store.status !== 'ACTIVE') throw new Error(`STORE_${store.status}`);
  sess.last_active_at = nowUtcIso();
  return { sess, user, store };
}

app.get('/api/v1/rolls/sync', async (req, res) => {
  const clientVersion = Number(req.query.v || 0);
  try {
    const payload = await withTransaction(async (db) => {
      const { store } = await resolveClientSession(req, db);
      applyReserveResetIfDue(db, store);
      store.last_activity_at = nowUtcIso();

      return {
        changed: clientVersion !== store.ledger_version,
        store_code: store.store_code,
        roll_balance: store.roll_balance,
        reserve_roll_balance: store.reserve_roll_balance,
        reserve_reset_at: store.reserve_reset_at,
        reserve_reset_wib: formatWib(store.reserve_reset_at),
        unlimited_active: isUnlimitedActive(store),
        unlimited_until: store.unlimited_until,
        unlimited_until_wib: store.unlimited_until ? formatWib(store.unlimited_until) : null,
        ledger_version: store.ledger_version,
        offline_allowance: buildOfflineAllowance(db, store),
      };
    });
    res.json(payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SYNC_ERROR';
    res.status(401).json({ error: msg });
  }
});

app.post('/api/v1/rolls/consume', async (req, res) => {
  const referenceUuid = String(req.body?.reference_uuid || '').trim();
  const note = String(req.body?.note || 'Transaksi POS').slice(0, 250);
  if (!referenceUuid) {
    res.status(400).json({ error: 'REFERENCE_UUID_REQUIRED' });
    return;
  }

  try {
    const payload = await withTransaction(async (db) => {
      const { user, store } = await resolveClientSession(req, db);
      applyReserveResetIfDue(db, store);

      const dup = db.roll_ledger.find((l) => l.reference_uuid === referenceUuid);
      if (dup) {
        return {
          idempotent: true,
          deducted_from: dup.wallet_type,
          roll_balance: store.roll_balance,
          reserve_roll_balance: store.reserve_roll_balance,
          ledger_version: store.ledger_version,
          offline_allowance: buildOfflineAllowance(db, store),
        };
      }

      const now = nowUtcIso();
      let walletType: 'MAIN' | 'RESERVE' = 'MAIN';
      let before = store.roll_balance;
      let after = store.roll_balance;
      let amountDelta = -1;
      let ledgerNote = note;

      if (isUnlimitedActive(store)) {
        amountDelta = 0;
        ledgerNote = `${note} (Paket Unlimited Aktif s/d ${formatWib(store.unlimited_until)})`;
      } else if (store.roll_balance > 0) {
        walletType = 'MAIN';
        before = store.roll_balance;
        after = before - 1;
        store.roll_balance = after;
      } else if (store.reserve_roll_balance > 0) {
        walletType = 'RESERVE';
        before = store.reserve_roll_balance;
        after = before - 1;
        store.reserve_roll_balance = after;
      } else {
        throw new Error('INSUFFICIENT_ROLLS');
      }

      store.ledger_version += 1;
      store.last_usage_at = now;
      store.last_activity_at = now;

      db.roll_ledger.push({
        ledger_id: db.counters.ledger_id++,
        store_id: store.store_id,
        actor_user_id: user.user_id,
        reference_uuid: referenceUuid,
        wallet_type: walletType,
        type: 'USAGE',
        amount: amountDelta,
        balance_before: before,
        balance_after: after,
        note: ledgerNote,
        created_at: now,
      });

      return {
        idempotent: false,
        deducted_from: isUnlimitedActive(store) ? 'UNLIMITED' : walletType,
        unlimited_active: isUnlimitedActive(store),
        unlimited_until: store.unlimited_until,
        roll_balance: store.roll_balance,
        reserve_roll_balance: store.reserve_roll_balance,
        ledger_version: store.ledger_version,
        offline_allowance: buildOfflineAllowance(db, store),
      };
    });

    res.json(payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'CONSUME_ERROR';
    if (msg === 'INSUFFICIENT_ROLLS') {
      res.status(402).json({ error: 'INSUFFICIENT_ROLLS' });
      return;
    }
    res.status(401).json({ error: msg });
  }
});

app.post('/api/v1/rolls/sync-batch', async (req, res) => {
  const transactions = Array.isArray(req.body?.transactions) ? req.body.transactions : [];
  if (transactions.length > 100) {
    res.status(400).json({ error: 'BATCH_MAX_100' });
    return;
  }

  try {
    const payload = await withTransaction(async (db) => {
      const { user, store } = await resolveClientSession(req, db);
      applyReserveResetIfDue(db, store);

      let processed = 0;
      let skippedDuplicate = 0;
      let rejectedInsufficient = 0;
      const now = nowUtcIso();

      for (const item of transactions) {
        const ref = String(item?.reference_uuid || '').trim();
        const note = String(item?.note || 'Batch Sync Offline POS').slice(0, 240);
        if (!ref) {
          rejectedInsufficient += 1;
          continue;
        }
        if (db.roll_ledger.some((l) => l.reference_uuid === ref)) {
          skippedDuplicate += 1;
          continue;
        }
        if (isUnlimitedActive(store)) {
          store.ledger_version += 1;
          db.roll_ledger.push({
            ledger_id: db.counters.ledger_id++,
            store_id: store.store_id,
            actor_user_id: user.user_id,
            reference_uuid: ref,
            wallet_type: 'MAIN',
            type: 'USAGE',
            amount: 0,
            balance_before: store.roll_balance,
            balance_after: store.roll_balance,
            note: `${note} (Unlimited Aktif)`,
            created_at: now,
          });
          processed += 1;
        } else if (store.roll_balance > 0) {
          const before = store.roll_balance;
          store.roll_balance -= 1;
          store.ledger_version += 1;
          db.roll_ledger.push({
            ledger_id: db.counters.ledger_id++,
            store_id: store.store_id,
            actor_user_id: user.user_id,
            reference_uuid: ref,
            wallet_type: 'MAIN',
            type: 'USAGE',
            amount: -1,
            balance_before: before,
            balance_after: store.roll_balance,
            note,
            created_at: now,
          });
          processed += 1;
        } else if (store.reserve_roll_balance > 0) {
          const before = store.reserve_roll_balance;
          store.reserve_roll_balance -= 1;
          store.ledger_version += 1;
          db.roll_ledger.push({
            ledger_id: db.counters.ledger_id++,
            store_id: store.store_id,
            actor_user_id: user.user_id,
            reference_uuid: ref,
            wallet_type: 'RESERVE',
            type: 'USAGE',
            amount: -1,
            balance_before: before,
            balance_after: store.reserve_roll_balance,
            note: `${note} (Rol Cadangan)`,
            created_at: now,
          });
          processed += 1;
        } else {
          rejectedInsufficient += 1;
        }
      }

      if (processed > 0) {
        store.last_usage_at = now;
      }
      store.last_activity_at = now;

      return {
        processed,
        skipped_duplicate: skippedDuplicate,
        rejected_insufficient: rejectedInsufficient,
        roll_balance: store.roll_balance,
        reserve_roll_balance: store.reserve_roll_balance,
        ledger_version: store.ledger_version,
        offline_allowance: buildOfflineAllowance(db, store),
      };
    });

    res.json(payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'BATCH_ERROR';
    res.status(401).json({ error: msg });
  }
});

// ============================================================================
// 3. SUPER ADMIN AUTHENTICATION (FIRST-RUN CLAIM + SCRYPT EMAIL/PASS LOGIN)
// ============================================================================
app.get('/api/admin/auth/status', (req, res) => {
  const db = readDb();
  const hasDbAdmin = db.users.some(
    (u) => u.role === 'super_admin' && u.password_hash !== null && u.is_active === 1
  );
  const envPassConfigured = Boolean(
    process.env.ADMIN_BOOTSTRAP_PASSCODE && process.env.ADMIN_BOOTSTRAP_PASSCODE.trim().length >= 6
  );

  let authenticated = false;
  let adminEmail: string | null = null;
  let adminName: string | null = null;
  const token = getBearerToken(req);
  if (token) {
    const th = hashToken(token);
    const sess = db.user_sessions.find(
      (s) => s.token_hash === th && new Date(s.expires_at).getTime() > Date.now()
    );
    if (sess) {
      const adm = db.users.find(
        (u) => u.user_id === sess.user_id && u.role === 'super_admin' && u.is_active === 1
      );
      if (adm) {
        authenticated = true;
        adminEmail = adm.email;
        adminName = adm.name;
      }
    }
  }

  res.json({
    requires_first_run_claim: !hasDbAdmin && !envPassConfigured,
    authenticated,
    admin_email: adminEmail,
    admin_name: adminName,
  });
});

app.post('/api/admin/auth/claim-first-run', async (req, res) => {
  const name = String(req.body?.name || 'Super Admin').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!email.includes('@') || password.length < 8) {
    res.status(400).json({ error: 'Gunakan email valid dan password minimal 8 karakter.' });
    return;
  }

  try {
    const result = await withTransaction((db) => {
      const envPassConfigured = Boolean(
        process.env.ADMIN_BOOTSTRAP_PASSCODE &&
          process.env.ADMIN_BOOTSTRAP_PASSCODE.trim().length >= 6
      );
      const alreadyClaimed = db.users.some(
        (u) => u.role === 'super_admin' && u.password_hash !== null
      );
      if (alreadyClaimed || envPassConfigured) {
        throw new Error('ADMIN_ALREADY_CLAIMED');
      }

      const now = nowUtcIso();
      const adminId = crypto.randomUUID();
      db.users.push({
        user_id: adminId,
        store_id: null,
        name,
        role: 'super_admin',
        email,
        password_hash: hashPassword(password),
        cashier_code: null,
        otp_code_hash: null,
        otp_expires_at: null,
        is_active: 1,
        created_at: now,
      });

      const rawToken = generateOpaqueToken();
      db.user_sessions.push({
        session_id: db.counters.session_id++,
        user_id: adminId,
        store_id: null,
        token_hash: hashToken(rawToken),
        device_info: 'Admin Command Center (First-Run Claim)',
        ip_address: getClientIp(req),
        expires_at: '2099-12-31T23:59:59.000Z',
        last_active_at: now,
      });

      db.admin_audit_logs.unshift({
        log_id: db.counters.log_id++,
        admin_id: adminId,
        action_type: 'FIRST_RUN_ADMIN_CLAIM',
        target_ref: email,
        detail: 'Aktivasi akun Super Admin pertama kali selesai.',
        ip_address: getClientIp(req),
        created_at: now,
      });

      return { token: rawToken, email, name };
    });

    res.status(201).json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'CLAIM_FAILED';
    res.status(msg === 'ADMIN_ALREADY_CLAIMED' ? 409 : 500).json({
      error:
        msg === 'ADMIN_ALREADY_CLAIMED'
          ? 'Super Admin sudah diaktivasi sebelumnya. Silakan login.'
          : msg,
    });
  }
});

app.post('/api/admin/auth/login', async (req, res) => {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`admin_login:${ip}`, 6, 15 * 60 * 1000);
  if (!rl.allowed) {
    res.status(429).json({
      error: `Terlalu banyak percobaan login. Coba lagi dalam ${rl.retryAfterSec} detik.`,
    });
    return;
  }

  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!email || !password) {
    res.status(400).json({ error: 'Email dan password wajib diisi.' });
    return;
  }

  try {
    const session = await withTransaction((db) => {
      const envPass = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();
      let admin = db.users.find(
        (u) => u.role === 'super_admin' && u.email?.toLowerCase() === email && u.is_active === 1
      );

      let valid = false;
      if (envPass && envPass.length >= 6 && password === envPass) {
        valid = true;
        if (!admin) {
          admin = {
            user_id: crypto.randomUUID(),
            store_id: null,
            name: 'Super Admin',
            role: 'super_admin',
            email,
            password_hash: hashPassword(envPass),
            cashier_code: null,
            otp_code_hash: null,
            otp_expires_at: null,
            is_active: 1,
            created_at: nowUtcIso(),
          };
          db.users.push(admin);
        }
      } else if (admin && verifyPassword(password, admin.password_hash)) {
        valid = true;
      }

      if (!valid || !admin) {
        throw new Error('INVALID_CREDENTIALS');
      }

      const now = nowUtcIso();
      const rawToken = generateOpaqueToken();
      db.user_sessions.push({
        session_id: db.counters.session_id++,
        user_id: admin.user_id,
        store_id: null,
        token_hash: hashToken(rawToken),
        device_info: 'Admin Command Center',
        ip_address: ip,
        expires_at: '2099-12-31T23:59:59.000Z',
        last_active_at: now,
      });

      db.admin_audit_logs.unshift({
        log_id: db.counters.log_id++,
        admin_id: admin.user_id,
        action_type: 'ADMIN_LOGIN',
        target_ref: email,
        detail: 'Login Super Admin berhasil.',
        ip_address: ip,
        created_at: now,
      });

      return { token: rawToken, email: admin.email || email, name: admin.name };
    });

    resetRateLimit(`admin_login:${ip}`);
    res.json(session);
  } catch {
    res.status(401).json({ error: 'Email atau password Super Admin salah.' });
  }
});

app.post('/api/admin/auth/logout', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const token = getBearerToken(req);
  if (token) {
    const th = hashToken(token);
    await withTransaction((db) => {
      db.user_sessions = db.user_sessions.filter((s) => s.token_hash !== th);
    });
  }
  res.json({ ok: true });
});

// ============================================================================
// 4. ADMIN COMMAND CENTER — MODULE 1: ANALYTICS & LEDGER
// ============================================================================
app.get('/api/admin/analytics', requireSuperAdmin, (_req, res) => {
  const db = readDb();
  const approvedOrders = db.roll_orders.filter((o) => o.status === 'APPROVED');
  const pendingOrders = db.roll_orders.filter((o) => o.status === 'PENDING');
  const activeStores = db.stores.filter((s) => s.status === 'ACTIVE');
  const archivedStores = db.stores.filter((s) => s.status === 'ARCHIVED');

  const todayPrefix = nowUtcIso().slice(0, 10);
  const todayTx = db.roll_ledger.filter(
    (l) => l.type === 'USAGE' && l.created_at.startsWith(todayPrefix)
  ).length;

  const storeMap = new Map(db.stores.map((s) => [s.store_id, s]));

  // Build 6-month trend points combining summaries, ledger, orders, and registrations
  const months: string[] = [];
  const baseDate = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth() - i, 1));
    months.push(d.toISOString().slice(0, 7));
  }

  const trends: AnalyticsTrendPoint[] = months.map((ym) => {
    const newStores = db.stores.filter((s) => s.created_at.startsWith(ym)).length;
    const sumRows = db.roll_monthly_summaries.filter((m) => m.year_month === ym);
    const ledgerUsage = db.roll_ledger.filter(
      (l) => l.type === 'USAGE' && l.created_at.startsWith(ym)
    );
    const mainUsed =
      sumRows.reduce((acc, r) => acc + r.main_rolls_used, 0) +
      ledgerUsage
        .filter((l) => l.wallet_type === 'MAIN')
        .reduce((acc, l) => acc + Math.abs(l.amount), 0);
    const reserveUsed =
      sumRows.reduce((acc, r) => acc + r.reserve_rolls_used, 0) +
      ledgerUsage
        .filter((l) => l.wallet_type === 'RESERVE')
        .reduce((acc, l) => acc + Math.abs(l.amount), 0);
    const revenueIdr = approvedOrders
      .filter((o) => (o.approved_at || o.created_at).startsWith(ym))
      .reduce((acc, o) => acc + o.final_amount, 0);

    return {
      month: ym,
      new_stores: newStores,
      main_used: mainUsed,
      reserve_used: reserveUsed,
      revenue_idr: revenueIdr,
    };
  });

  res.json({
    kpis: {
      approved_revenue: approvedOrders.reduce((acc, o) => acc + o.final_amount, 0),
      pending_orders_count: pendingOrders.length,
      active_stores_count: activeStores.length,
      archived_stores_count: archivedStores.length,
      total_main_rolls: db.stores.reduce((acc, s) => acc + s.roll_balance, 0),
      total_reserve_rolls: db.stores
        .filter((s) => s.status === 'ACTIVE')
        .reduce((acc, s) => acc + s.reserve_roll_balance, 0),
      today_tx_count: todayTx,
    },
    trends,
    stores: db.stores.slice().sort((a, b) => a.roll_balance - b.roll_balance),
    recent_ledger: db.roll_ledger
      .slice()
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 60)
      .map((l) => ({
        ...l,
        store_code: storeMap.get(l.store_id)?.store_code || '-',
        store_name: storeMap.get(l.store_id)?.store_name || '-',
      })),
    monthly_summaries: db.roll_monthly_summaries.map((m) => ({
      ...m,
      store_code: storeMap.get(m.store_id)?.store_code || '-',
      store_name: storeMap.get(m.store_id)?.store_name || '-',
    })),
  });
});

app.get('/api/admin/ledger/export.csv', requireSuperAdmin, (_req, res) => {
  const db = readDb();
  const storeMap = new Map(db.stores.map((s) => [s.store_id, s]));
  const header = 'ledger_id,created_wib,store_code,store_name,wallet_type,type,amount,balance_before,balance_after,reference_uuid,note\n';
  const rows = db.roll_ledger
    .slice()
    .sort((a, b) => b.ledger_id - a.ledger_id)
    .map((l) => {
      const st = storeMap.get(l.store_id);
      const esc = (v: string | number | null) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      return [
        l.ledger_id,
        esc(formatWib(l.created_at)),
        esc(st?.store_code || ''),
        esc(st?.store_name || ''),
        l.wallet_type,
        l.type,
        l.amount,
        l.balance_before,
        l.balance_after,
        esc(l.reference_uuid),
        esc(l.note),
      ].join(',');
    })
    .join('\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="roll_ledger.csv"');
  res.send(header + rows);
});

// ============================================================================
// 5. ADMIN COMMAND CENTER — MODULE 2: ORDER MASUK & ANTI-FRAUD QRIS
// ============================================================================
app.get('/api/admin/orders', requireSuperAdmin, (_req, res) => {
  const db = readDb();
  res.json({ orders: enrichOrders(db) });
});

app.post('/api/admin/orders/:id/approve', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const orderId = Number(req.params.id);
  const note = String(req.body?.admin_note || 'Pembayaran QRIS terverifikasi').slice(0, 250);

  try {
    const approved = await withTransaction((db) => {
      const order = db.roll_orders.find((o) => o.order_id === orderId);
      if (!order) throw new Error('ORDER_NOT_FOUND');
      if (order.status !== 'PENDING') throw new Error('ORDER_ALREADY_PROCESSED');

      const store = db.stores.find((s) => s.store_id === order.store_id);
      if (!store) throw new Error('STORE_NOT_FOUND');

      const now = nowUtcIso();
      const before = store.roll_balance;
      let after = before;
      let totalAdded = 0;
      let ledgerNote = '';
      let auditDetail = '';

      if (order.is_unlimited === 1 && order.duration_days > 0) {
        const baseIso =
          store.unlimited_until && new Date(store.unlimited_until).getTime() > Date.now()
            ? store.unlimited_until
            : now;
        store.unlimited_until = addDaysUtc(baseIso, order.duration_days);
        ledgerNote = `Aktivasi Paket Unlimited ${order.duration_days} hari (Order ${order.order_code}) s/d ${formatWib(store.unlimited_until)}`;
        auditDetail = `Menyetujui order Unlimited ${order.order_code} (${store.store_code}) ${order.duration_days} hari s/d ${formatWib(store.unlimited_until)}`;
      } else {
        totalAdded = order.rolls_purchased + order.bonus_rolls;
        after = before + totalAdded;
        store.roll_balance = after;
        ledgerNote = `Topup Order ${order.order_code} (+${order.rolls_purchased} + ${order.bonus_rolls} bonus)`;
        auditDetail = `Menyetujui order ${order.order_code} (${store.store_code}) +${totalAdded} Rol Utama. Saldo: ${before} -> ${after}`;
      }

      store.total_approved_orders += 1;
      store.ledger_version += 1;
      store.last_activity_at = now;
      if (store.status === 'ARCHIVED') {
        store.status = 'ACTIVE';
      }

      order.status = 'APPROVED';
      order.admin_note = note;
      order.approved_by = req.authAdminId || 'ADMIN';
      order.approved_at = now;

      db.roll_ledger.push({
        ledger_id: db.counters.ledger_id++,
        store_id: store.store_id,
        actor_user_id: req.authAdminId || null,
        reference_uuid: `order-topup-${order.order_code}`,
        wallet_type: 'MAIN',
        type: 'TOPUP',
        amount: totalAdded,
        balance_before: before,
        balance_after: after,
        note: ledgerNote,
        created_at: now,
      });

      db.admin_audit_logs.unshift({
        log_id: db.counters.log_id++,
        admin_id: req.authAdminId || null,
        action_type: 'ORDER_APPROVED',
        target_ref: order.order_code,
        detail: auditDetail,
        ip_address: getClientIp(req),
        created_at: now,
      });

      return { order, store };
    });

    res.json({ ok: true, ...approved });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'APPROVE_FAILED';
    res.status(400).json({ error: msg });
  }
});

app.post('/api/admin/orders/:id/reject', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const orderId = Number(req.params.id);
  const note = String(req.body?.admin_note || '').trim().slice(0, 250);
  if (note.length < 4) {
    res.status(400).json({ error: 'Alasan penolakan minimal 4 karakter wajib diisi.' });
    return;
  }

  try {
    const rejected = await withTransaction((db) => {
      const order = db.roll_orders.find((o) => o.order_id === orderId);
      if (!order) throw new Error('ORDER_NOT_FOUND');
      if (order.status !== 'PENDING') throw new Error('ORDER_ALREADY_PROCESSED');
      const now = nowUtcIso();
      order.status = 'REJECTED';
      order.admin_note = note;
      order.approved_by = req.authAdminId || 'ADMIN';
      order.approved_at = now;

      db.admin_audit_logs.unshift({
        log_id: db.counters.log_id++,
        admin_id: req.authAdminId || null,
        action_type: 'ORDER_REJECTED',
        target_ref: order.order_code,
        detail: `Menolak order ${order.order_code}: ${note}`,
        ip_address: getClientIp(req),
        created_at: now,
      });
      return order;
    });

    res.json({ ok: true, order: rejected });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'REJECT_FAILED' });
  }
});

// ============================================================================
// 6. ADMIN COMMAND CENTER — MODULE 3: MULTI-TENANT STORE CONTROL
// ============================================================================
app.get('/api/admin/stores/:id/audit', requireSuperAdmin, (req, res) => {
  const storeId = String(req.params.id);
  const db = readDb();
  const store = db.stores.find((s) => s.store_id === storeId);
  if (!store) {
    res.status(404).json({ error: 'STORE_NOT_FOUND' });
    return;
  }
  const users = db.users
    .filter((u) => u.store_id === storeId)
    .map((u) => ({
      user_id: u.user_id,
      name: u.name,
      role: u.role,
      email: u.email,
      cashier_code: u.cashier_code,
      is_active: u.is_active,
      created_at: u.created_at,
    }));
  const ledger = db.roll_ledger
    .filter((l) => l.store_id === storeId)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 80);
  const sessions = db.user_sessions.filter(
    (s) => s.store_id === storeId && new Date(s.expires_at).getTime() > Date.now()
  ).length;

  res.json({ store, users, ledger, active_sessions_count: sessions });
});

app.post('/api/admin/stores/:id/adjust', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const storeId = String(req.params.id);
  const walletType = req.body?.wallet_type === 'RESERVE' ? 'RESERVE' : 'MAIN';
  const delta = parseInt(String(req.body?.amount || '0'), 10);
  const note = String(req.body?.note || '').trim().slice(0, 240);

  if (!Number.isFinite(delta) || delta === 0 || note.length < 4) {
    res.status(400).json({ error: 'Nominal penyesuaian dan catatan audit minimal 4 karakter wajib diisi.' });
    return;
  }

  try {
    const store = await withTransaction((db) => {
      const s = db.stores.find((st) => st.store_id === storeId);
      if (!s) throw new Error('STORE_NOT_FOUND');

      const before = walletType === 'MAIN' ? s.roll_balance : s.reserve_roll_balance;
      const after = Math.max(0, before + delta);
      if (walletType === 'MAIN') {
        s.roll_balance = after;
      } else {
        s.reserve_roll_balance = after;
      }
      s.ledger_version += 1;
      const now = nowUtcIso();

      db.roll_ledger.push({
        ledger_id: db.counters.ledger_id++,
        store_id: s.store_id,
        actor_user_id: req.authAdminId || null,
        reference_uuid: `adj-${s.store_code}-${Date.now()}`,
        wallet_type: walletType,
        type: 'ADMIN_ADJUSTMENT',
        amount: after - before,
        balance_before: before,
        balance_after: after,
        note,
        created_at: now,
      });

      db.admin_audit_logs.unshift({
        log_id: db.counters.log_id++,
        admin_id: req.authAdminId || null,
        action_type: 'STORE_BALANCE_ADJUSTMENT',
        target_ref: s.store_code,
        detail: `${walletType} ${before} -> ${after} (${note})`,
        ip_address: getClientIp(req),
        created_at: now,
      });

      return s;
    });
    res.json({ ok: true, store });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'ADJUST_FAILED' });
  }
});

app.post('/api/admin/stores/:id/status', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const storeId = String(req.params.id);
  const nextStatus = String(req.body?.status || '') as StoreStatus;
  if (!['ACTIVE', 'SUSPENDED', 'ARCHIVED'].includes(nextStatus)) {
    res.status(400).json({ error: 'Status toko tidak valid.' });
    return;
  }

  const store = await withTransaction((db) => {
    const s = db.stores.find((st) => st.store_id === storeId);
    if (!s) return null;
    const prev = s.status;
    s.status = nextStatus;
    s.last_activity_at = nowUtcIso();
    s.ledger_version += 1;

    db.admin_audit_logs.unshift({
      log_id: db.counters.log_id++,
      admin_id: req.authAdminId || null,
      action_type: 'STORE_STATUS_CHANGED',
      target_ref: s.store_code,
      detail: `Status toko diubah: ${prev} -> ${nextStatus}`,
      ip_address: getClientIp(req),
      created_at: nowUtcIso(),
    });
    return s;
  });

  if (!store) {
    res.status(404).json({ error: 'STORE_NOT_FOUND' });
    return;
  }
  res.json({ ok: true, store });
});

app.post('/api/admin/stores/:id/reset-password', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const storeId = String(req.params.id);
  const newPassword = String(req.body?.new_password || '');
  if (newPassword.length < 6) {
    res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
    return;
  }

  const updated = await withTransaction((db) => {
    const owner = db.users.find(
      (u) => u.store_id === storeId && u.role === 'store_admin'
    );
    const store = db.stores.find((s) => s.store_id === storeId);
    if (!owner || !store) return null;
    owner.password_hash = hashPassword(newPassword);

    db.admin_audit_logs.unshift({
      log_id: db.counters.log_id++,
      admin_id: req.authAdminId || null,
      action_type: 'STORE_PASSWORD_RESET',
      target_ref: store.store_code,
      detail: `Password admin toko (${owner.email}) direset oleh Super Admin.`,
      ip_address: getClientIp(req),
      created_at: nowUtcIso(),
    });
    return owner.email;
  });

  if (!updated) {
    res.status(404).json({ error: 'STORE_ADMIN_NOT_FOUND' });
    return;
  }
  res.json({ ok: true, email: updated });
});

app.post('/api/admin/stores/:id/revoke-sessions', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const storeId = String(req.params.id);
  const count = await withTransaction((db) => {
    const store = db.stores.find((s) => s.store_id === storeId);
    const before = db.user_sessions.length;
    db.user_sessions = db.user_sessions.filter((s) => s.store_id !== storeId);
    const removed = before - db.user_sessions.length;

    db.admin_audit_logs.unshift({
      log_id: db.counters.log_id++,
      admin_id: req.authAdminId || null,
      action_type: 'STORE_FORCE_LOGOUT',
      target_ref: store?.store_code || storeId,
      detail: `Mencabut seluruh sesi perangkat aktif (${removed} sesi).`,
      ip_address: getClientIp(req),
      created_at: nowUtcIso(),
    });
    return removed;
  });
  res.json({ ok: true, revoked_count: count });
});

// ============================================================================
// 7. ADMIN COMMAND CENTER — MODULE 4: PRODUCTS (QRIS PER PRODUK) & PROMOS
// ============================================================================
app.get('/api/admin/products', requireSuperAdmin, (_req, res) => {
  const db = readDb();
  res.json({
    products: db.roll_products.slice().sort((a, b) => a.sort_order - b.sort_order),
    promos: db.promos.slice().sort((a, b) => b.promo_id - a.promo_id),
  });
});

app.post(
  '/api/admin/products/upload-qris',
  requireSuperAdmin,
  uploadMemory.single('qris_file'),
  (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'File QRIS wajib diunggah.' });
      return;
    }
    const format = detectImageMagic(file.buffer);
    if (!format) {
      res.status(400).json({ error: 'Gambar QRIS harus berformat JPG, PNG, atau WEBP asli.' });
      return;
    }
    const ext = format === 'jpeg' ? 'jpg' : format;
    const filename = `qris_prod_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, filename), file.buffer);
    res.json({ path: `/uploads/${filename}` });
  }
);

app.post('/api/admin/products', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  const isUnlimited = b.is_unlimited ? 1 : 0;
  const durationDays = isUnlimited ? Math.max(1, Number(b.duration_days || 30)) : 0;
  const created = await withTransaction((db) => {
    const item: RollProductRecord = {
      product_id: db.counters.product_id++,
      name: String(b.name || 'Paket Baru').slice(0, 100),
      subtitle: String(b.subtitle || '').slice(0, 150),
      roll_amount: isUnlimited ? 0 : Math.max(1, Number(b.roll_amount || 100)),
      bonus_rolls: isUnlimited ? 0 : Math.max(0, Number(b.bonus_rolls || 0)),
      is_unlimited: isUnlimited,
      duration_days: durationDays,
      price: Math.max(1000, Number(b.price || 10000)),
      original_price: b.original_price ? Number(b.original_price) : null,
      qris_image: b.qris_image ? String(b.qris_image) : null,
      qris_merchant_name: b.qris_merchant_name ? String(b.qris_merchant_name) : null,
      badge_text: b.badge_text ? String(b.badge_text).slice(0, 40) : null,
      is_featured: b.is_featured ? 1 : 0,
      sort_order: Number(b.sort_order || db.roll_products.length + 1),
      is_active: b.is_active === false || b.is_active === 0 ? 0 : 1,
    };
    db.roll_products.push(item);
    db.admin_audit_logs.unshift({
      log_id: db.counters.log_id++,
      admin_id: req.authAdminId || null,
      action_type: 'PRODUCT_CREATED',
      target_ref: item.name,
      detail: item.is_unlimited
        ? `Tambah paket Unlimited ${item.name} (${item.duration_days} hari, Rp ${item.price})`
        : `Tambah paket ${item.name} (${item.roll_amount}+${item.bonus_rolls} Rol, Rp ${item.price})`,
      ip_address: getClientIp(req),
      created_at: nowUtcIso(),
    });
    return item;
  });
  res.status(201).json({ product: created });
});

app.put('/api/admin/products/:id', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  const updated = await withTransaction((db) => {
    const p = db.roll_products.find((item) => item.product_id === id);
    if (!p) return null;
    if (b.name !== undefined) p.name = String(b.name).slice(0, 100);
    if (b.subtitle !== undefined) p.subtitle = String(b.subtitle).slice(0, 150);
    if (b.is_unlimited !== undefined) p.is_unlimited = b.is_unlimited ? 1 : 0;
    if (b.duration_days !== undefined) {
      p.duration_days = p.is_unlimited ? Math.max(1, Number(b.duration_days || 30)) : 0;
    }
    if (b.roll_amount !== undefined) {
      p.roll_amount = p.is_unlimited ? 0 : Math.max(1, Number(b.roll_amount));
    }
    if (b.bonus_rolls !== undefined) {
      p.bonus_rolls = p.is_unlimited ? 0 : Math.max(0, Number(b.bonus_rolls));
    }
    if (b.price !== undefined) p.price = Math.max(1000, Number(b.price));
    if (b.original_price !== undefined) {
      p.original_price = b.original_price ? Number(b.original_price) : null;
    }
    if (b.qris_image !== undefined) p.qris_image = b.qris_image ? String(b.qris_image) : null;
    if (b.qris_merchant_name !== undefined) {
      p.qris_merchant_name = b.qris_merchant_name ? String(b.qris_merchant_name) : null;
    }
    if (b.badge_text !== undefined) {
      p.badge_text = b.badge_text ? String(b.badge_text).slice(0, 40) : null;
    }
    if (b.is_featured !== undefined) p.is_featured = b.is_featured ? 1 : 0;
    if (b.sort_order !== undefined) p.sort_order = Number(b.sort_order);
    if (b.is_active !== undefined) p.is_active = b.is_active ? 1 : 0;

    db.admin_audit_logs.unshift({
      log_id: db.counters.log_id++,
      admin_id: req.authAdminId || null,
      action_type: 'PRODUCT_UPDATED',
      target_ref: p.name,
      detail: `Perbarui paket #${p.product_id} (${p.name})`,
      ip_address: getClientIp(req),
      created_at: nowUtcIso(),
    });
    return p;
  });
  if (!updated) {
    res.status(404).json({ error: 'PRODUCT_NOT_FOUND' });
    return;
  }
  res.json({ product: updated });
});

app.delete('/api/admin/products/:id', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const removed = await withTransaction((db) => {
    const idx = db.roll_products.findIndex((p) => p.product_id === id);
    if (idx === -1) return false;
    const hasOrders = db.roll_orders.some((o) => o.product_id === id);
    if (hasOrders) {
      db.roll_products[idx].is_active = 0;
    } else {
      db.roll_products.splice(idx, 1);
    }
    return true;
  });
  res.json({ ok: removed });
});

app.post('/api/admin/promos', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  const code = String(b.code || '').trim().toUpperCase().slice(0, 32);
  if (!code) {
    res.status(400).json({ error: 'Kode promo wajib diisi.' });
    return;
  }
  try {
    const promo = await withTransaction((db) => {
      if (db.promos.some((p) => p.code.toUpperCase() === code)) {
        throw new Error('PROMO_CODE_EXISTS');
      }
      const created: PromoRecord = {
        promo_id: db.counters.promo_id++,
        code,
        discount_type: b.discount_type === 'FIXED' ? 'FIXED' : 'PERCENT',
        discount_value: Math.max(1, Number(b.discount_value || 10)),
        max_discount: b.max_discount ? Number(b.max_discount) : null,
        min_purchase: Math.max(0, Number(b.min_purchase || 0)),
        quota_limit: Math.max(0, Number(b.quota_limit || 0)),
        used_count: 0,
        valid_until: b.valid_until ? String(b.valid_until) : addDaysUtc(nowUtcIso(), 90),
        is_active: b.is_active === false || b.is_active === 0 ? 0 : 1,
      };
      db.promos.push(created);
      db.admin_audit_logs.unshift({
        log_id: db.counters.log_id++,
        admin_id: req.authAdminId || null,
        action_type: 'PROMO_CREATED',
        target_ref: code,
        detail: `Promo ${code} (${created.discount_type} ${created.discount_value}) dibuat.`,
        ip_address: getClientIp(req),
        created_at: nowUtcIso(),
      });
      return created;
    });
    res.status(201).json({ promo });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'PROMO_CREATE_FAILED' });
  }
});

app.put('/api/admin/promos/:id', requireSuperAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  const promo = await withTransaction((db) => {
    const p = db.promos.find((item) => item.promo_id === id);
    if (!p) return null;
    if (b.is_active !== undefined) p.is_active = b.is_active ? 1 : 0;
    if (b.quota_limit !== undefined) p.quota_limit = Math.max(0, Number(b.quota_limit));
    if (b.discount_value !== undefined) p.discount_value = Math.max(1, Number(b.discount_value));
    return p;
  });
  if (!promo) {
    res.status(404).json({ error: 'PROMO_NOT_FOUND' });
    return;
  }
  res.json({ promo });
});

app.delete('/api/admin/promos/:id', requireSuperAdmin, async (req, res) => {
  const id = Number(req.params.id);
  await withTransaction((db) => {
    db.promos = db.promos.filter((p) => p.promo_id !== id);
  });
  res.json({ ok: true });
});

// ============================================================================
// 8. ADMIN COMMAND CENTER — MODULE 5: CONNECTION KIT & SANDBOX
// ============================================================================
app.get('/api/admin/connection-kit', requireSuperAdmin, (req, res) => {
  const db = readDb();
  const baseUrl = (db.system_settings.hosting_base_url || getBaseUrl(req)).replace(/\/+$/, '');
  const snippets = getClientInjectionSnippets(baseUrl, db.system_settings.client_api_key);

  res.json({
    base_url: baseUrl,
    api_base_url: `${baseUrl}/api/v1`,
    client_api_key: db.system_settings.client_api_key,
    policy: {
      instant_welcome_rolls: db.system_settings.instant_welcome_rolls,
      verified_bonus_rolls: db.system_settings.verified_bonus_rolls,
      reserve_rolls_amount: db.system_settings.reserve_rolls_amount,
      reserve_cycle_months: db.system_settings.reserve_cycle_months,
      max_offline_rolls: db.system_settings.max_offline_rolls,
    },
    snippets,
  });
});

// ============================================================================
// 9. ADMIN COMMAND CENTER — MODULE 6: SETTINGS, SERVER HEALTH, CRON, BACKUP
// ============================================================================
app.get('/api/admin/settings', requireSuperAdmin, (_req, res) => {
  const db = readDb();
  res.json({ settings: db.system_settings });
});

app.put('/api/admin/settings', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const incoming = (req.body?.settings || {}) as Partial<SystemSettingsMap>;
  const updated = await withTransaction((db) => {
    const allowedKeys: (keyof SystemSettingsMap)[] = [
      'instant_welcome_rolls',
      'verified_bonus_rolls',
      'reserve_rolls_amount',
      'reserve_cycle_months',
      'passive_retention_days',
      'ledger_retention_days',
      'max_offline_rolls',
      'unique_code_min',
      'unique_code_max',
      'fallback_qris_image',
      'fallback_qris_merchant',
      'whatsapp_admin_number',
      'client_api_key',
      'allowed_cors_origins',
      'hosting_base_url',
      'maintenance_mode',
    ];
    for (const k of allowedKeys) {
      if (incoming[k] !== undefined) {
        db.system_settings[k] = String(incoming[k]).trim();
      }
    }
    db.admin_audit_logs.unshift({
      log_id: db.counters.log_id++,
      admin_id: req.authAdminId || null,
      action_type: 'SETTINGS_UPDATED',
      target_ref: 'system_settings',
      detail: 'Konfigurasi kebijakan server & parameter rol diperbarui.',
      ip_address: getClientIp(req),
      created_at: nowUtcIso(),
    });
    return db.system_settings;
  });
  res.json({ settings: updated });
});

app.get('/api/admin/server/health', requireSuperAdmin, (req, res) => {
  const db = readDb();
  const now = nowUtcIso();
  let uploadsBytes = 0;
  let uploadsCount = 0;
  if (fs.existsSync(UPLOADS_DIR)) {
    for (const f of fs.readdirSync(UPLOADS_DIR)) {
      const stat = fs.statSync(path.join(UPLOADS_DIR, f));
      if (stat.isFile()) {
        uploadsBytes += stat.size;
        uploadsCount += 1;
      }
    }
  }
  const dbFilePath = path.resolve(process.cwd(), 'data', 'roll_server_db.json');
  const dbBytes = fs.existsSync(dbFilePath) ? fs.statSync(dbFilePath).size : 0;

  const baseUrl = (db.system_settings.hosting_base_url || getBaseUrl(req)).replace(/\/+$/, '');
  const phpFiles = getPhpMysqlHostingFiles(baseUrl);

  res.json({
    utc_time: now,
    wib_time: formatWib(now),
    node_version: process.version,
    uptime_seconds: Math.round(process.uptime()),
    memory_rss_mb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
    storage: {
      db_size_kb: Math.round(dbBytes / 1024),
      uploads_size_kb: Math.round(uploadsBytes / 1024),
      uploads_file_count: uploadsCount,
    },
    table_counts: {
      stores: db.stores.length,
      users: db.users.length,
      user_sessions: db.user_sessions.length,
      roll_products: db.roll_products.length,
      roll_orders: db.roll_orders.length,
      roll_ledger: db.roll_ledger.length,
      roll_monthly_summaries: db.roll_monthly_summaries.length,
      admin_audit_logs: db.admin_audit_logs.length,
    },
    php_target_spec: {
      php_min: '8.2+ (PDO MySQL, GD, OpenSSL)',
      mysql_engine: 'InnoDB utf8mb4 (UTC +00:00)',
      cron_schedule: '0 19 * * * (02:00 WIB)',
    },
    php_bundle_files: phpFiles,
    audit_logs: db.admin_audit_logs.slice(0, 80),
  });
});

app.post('/api/admin/server/run-cron', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const report = await runMaintenanceCycle(req.authAdminId || 'ADMIN', getClientIp(req));
  res.json({ report });
});

app.get('/api/admin/server/backup.sql.gz', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const db = readDb();
  const sql = generateSqlDump(db);
  const gz = zlib.gzipSync(Buffer.from(sql, 'utf8'));

  await withTransaction((txDb) => {
    txDb.admin_audit_logs.unshift({
      log_id: txDb.counters.log_id++,
      admin_id: req.authAdminId || null,
      action_type: 'DATABASE_BACKUP_DOWNLOADED',
      target_ref: 'roll_backup.sql.gz',
      detail: `Backup SQL terkompresi (${Math.round(gz.length / 1024)} KB) diunduh.`,
      ip_address: getClientIp(req),
      created_at: nowUtcIso(),
    });
  });

  res.setHeader('Content-Type', 'application/gzip');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="roll_backup_${nowUtcIso().slice(0, 10)}.sql.gz"`
  );
  res.send(gz);
});

app.get('/api/admin/server/php-bundle.tar.gz', requireSuperAdmin, (req, res) => {
  const db = readDb();
  const baseUrl = (db.system_settings.hosting_base_url || getBaseUrl(req)).replace(/\/+$/, '');
  const prebuiltBundle = path.resolve(process.cwd(), 'hosting-upload', 'serverol-upload.tar.gz');
  let archive: Buffer;
  if (baseUrl === 'https://mahika.mitraweb.it/serverol' && fs.existsSync(prebuiltBundle)) {
    archive = fs.readFileSync(prebuiltBundle);
  } else {
    const entries = getUploadBundleEntries(baseUrl, path.resolve(process.cwd(), 'dist'));
    archive = buildTarGzArchive(entries);
  }
  res.setHeader('Content-Type', 'application/gzip');
  res.setHeader(
    'Content-Disposition',
    'attachment; filename="serverol-upload.tar.gz"'
  );
  res.send(archive);
});

// ============================================================================
// SERVER STARTUP (VITE DEV MIDDLEWARE OR PRODUCTION DIST)
// ============================================================================
async function startServer() {
  // Ensure DB initialized on startup
  readDb();

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(
      '/assets',
      express.static(path.join(distPath, 'assets'), {
        maxAge: '365d',
        immutable: true,
      })
    );
    app.use(
      express.static(distPath, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Roll Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
