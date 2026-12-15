import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { PNG } from 'pngjs';
import type {
  AdminAuditLogRecord,
  PromoRecord,
  RollLedgerRecord,
  RollMonthlySummaryRecord,
  RollOrderRecord,
  RollProductRecord,
  StoreRecord,
  SystemSettingsMap,
  UserRecord,
  UserSessionRecord,
} from '../src/types.ts';
import { computePerceptualHash, computeSha256 } from './phash.ts';

export interface DatabaseSchema {
  stores: StoreRecord[];
  users: UserRecord[];
  user_sessions: UserSessionRecord[];
  roll_products: RollProductRecord[];
  promos: PromoRecord[];
  roll_orders: RollOrderRecord[];
  roll_ledger: RollLedgerRecord[];
  roll_monthly_summaries: RollMonthlySummaryRecord[];
  system_settings: SystemSettingsMap;
  admin_audit_logs: AdminAuditLogRecord[];
  counters: {
    session_id: number;
    product_id: number;
    promo_id: number;
    order_id: number;
    ledger_id: number;
    summary_id: number;
    log_id: number;
  };
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const LEGACY_DB_FILE = path.join(DATA_DIR, 'kasirku_db.json');
const DB_FILE = path.join(DATA_DIR, 'roll_server_db.json');
export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');

export function nowUtcIso(): string {
  return new Date().toISOString();
}

export function addDaysUtc(iso: string, days: number): string {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

export function addMonthsUtc(iso: string, months: number): string {
  const d = new Date(iso);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString();
}

export function toUtcSql(iso: string | null): string {
  if (!iso) return 'NULL';
  return `'${iso.replace('T', ' ').slice(0, 19)}'`;
}

export function formatWib(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  return (
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d) + ' WIB'
  );
}

function createSampleProofPng(filename: string, seedVariant: number): {
  relPath: string;
  sha256: string;
  phash: string;
} {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const filePath = path.join(UPLOADS_DIR, filename);
  const width = 420;
  const height = 560;
  const png = new PNG({ width, height });

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (width * y + x) << 2;
      // Clean receipt white card with deep navy header & crimson badge stripe
      let r = 248;
      let g = 250;
      let b = 252;
      if (y < 92) {
        r = 15;
        g = 41;
        b = 74;
      } else if (y >= 92 && y < 100) {
        r = 220;
        g = 38;
        b = 38;
      } else if (x > 40 && x < 380 && y > 130 && y < 480) {
        r = 255;
        g = 255;
        b = 255;
        // Draw receipt text lines & QRIS checkmark blocks
        if (
          (y > 160 && y < 176 && x > 70 && x < 240) ||
          (y > 205 && y < 218 && x > 70 && x < 320) ||
          (y > 240 && y < 252 && x > 70 && x < 280) ||
          (y > 280 && y < 312 && x > 70 && x < 250) ||
          (y > 350 && y < 362 && x > 70 && x < 340) ||
          (y > 380 && y < 392 && x > 70 && x < 290)
        ) {
          r = 30;
          g = 41;
          b = 59;
        }
        if (seedVariant === 2 && y > 420 && y < 455 && x > 70 && x < 220) {
          r = 29;
          g = 78;
          b = 216;
        }
      }
      png.data[idx] = r;
      png.data[idx + 1] = g;
      png.data[idx + 2] = b;
      png.data[idx + 3] = 255;
    }
  }

  const buffer = PNG.sync.write(png);
  fs.writeFileSync(filePath, buffer);
  return {
    relPath: `/uploads/${filename}`,
    sha256: computeSha256(buffer),
    phash: computePerceptualHash(buffer, 'png'),
  };
}

function buildSeedDatabase(): DatabaseSchema {
  const now = nowUtcIso();
  const proofA = createSampleProofPng('proof_sample_approved_01.png', 1);
  const proofB = createSampleProofPng('proof_sample_pending_dup_02.png', 1); // Identical visual receipt to trigger anti-fraud alert!
  const proofC = createSampleProofPng('proof_sample_pending_clean_03.png', 2);

  const stores: StoreRecord[] = [
    {
      store_id: '11111111-1111-4111-8111-111111111101',
      store_code: 'KSR-4821',
      store_name: 'Toko Berkah Mandiri',
      owner_phone: '6281234567801',
      is_verified: 1,
      roll_balance: 482,
      reserve_roll_balance: 30,
      reserve_reset_at: addMonthsUtc(now, 2),
      total_approved_orders: 4,
      ledger_version: 18,
      last_usage_at: addDaysUtc(now, -0.1),
      last_activity_at: addDaysUtc(now, -0.1),
      unlimited_until: null,
      status: 'ACTIVE',
      created_at: addDaysUtc(now, -160),
    },
    {
      store_id: '11111111-1111-4111-8111-111111111102',
      store_code: 'KSR-7740',
      store_name: 'Kopi Kenangan Senja',
      owner_phone: '6281298765402',
      is_verified: 1,
      roll_balance: 9,
      reserve_roll_balance: 30,
      reserve_reset_at: addDaysUtc(now, 14),
      total_approved_orders: 2,
      ledger_version: 11,
      last_usage_at: addDaysUtc(now, -0.2),
      last_activity_at: addDaysUtc(now, -0.2),
      unlimited_until: null,
      status: 'ACTIVE',
      created_at: addDaysUtc(now, -120),
    },
    {
      store_id: '11111111-1111-4111-8111-111111111103',
      store_code: 'KSR-3195',
      store_name: 'Apotek Sehat Nusantara',
      owner_phone: '6281377889903',
      is_verified: 1,
      roll_balance: 0,
      reserve_roll_balance: 17,
      reserve_reset_at: addDaysUtc(now, 22),
      total_approved_orders: 1,
      ledger_version: 9,
      last_usage_at: addDaysUtc(now, -0.4),
      last_activity_at: addDaysUtc(now, -0.4),
      unlimited_until: null,
      status: 'ACTIVE',
      created_at: addDaysUtc(now, -110),
    },
    {
      store_id: '11111111-1111-4111-8111-111111111104',
      store_code: 'KSR-9012',
      store_name: 'Martabak Sultan Raya',
      owner_phone: '6281555667704',
      is_verified: 0,
      roll_balance: 15,
      reserve_roll_balance: 30,
      reserve_reset_at: addMonthsUtc(now, 3),
      total_approved_orders: 0,
      ledger_version: 1,
      last_usage_at: null,
      last_activity_at: addDaysUtc(now, -2),
      unlimited_until: null,
      status: 'ACTIVE',
      created_at: addDaysUtc(now, -2),
    },
    {
      store_id: '11111111-1111-4111-8111-111111111105',
      store_code: 'KSR-6204',
      store_name: 'Minimarket Maju Jaya',
      owner_phone: '6281622334405',
      is_verified: 1,
      roll_balance: 1240,
      reserve_roll_balance: 30,
      reserve_reset_at: addDaysUtc(now, -1), // Due for lazy auto-reset!
      total_approved_orders: 6,
      ledger_version: 24,
      last_usage_at: addDaysUtc(now, -0.5),
      last_activity_at: addDaysUtc(now, -0.5),
      unlimited_until: null,
      status: 'ACTIVE',
      created_at: addDaysUtc(now, -240),
    },
    {
      store_id: '11111111-1111-4111-8111-111111111106',
      store_code: 'KSR-5518',
      store_name: 'Laundry Kilat Express',
      owner_phone: '6281799001106',
      is_verified: 1,
      roll_balance: 34,
      reserve_roll_balance: 30,
      reserve_reset_at: addMonthsUtc(now, 1),
      total_approved_orders: 1,
      ledger_version: 5,
      last_usage_at: addDaysUtc(now, -48),
      last_activity_at: addDaysUtc(now, -45),
      unlimited_until: null,
      status: 'ACTIVE',
      created_at: addDaysUtc(now, -140),
    },
    {
      store_id: '11111111-1111-4111-8111-111111111107',
      store_code: 'KSR-1884',
      store_name: 'Warung Bakmi Harmoni',
      owner_phone: '6281833445507',
      is_verified: 1,
      roll_balance: 28,
      reserve_roll_balance: 30,
      reserve_reset_at: addMonthsUtc(now, 2),
      total_approved_orders: 0,
      ledger_version: 3,
      last_usage_at: addDaysUtc(now, -342),
      last_activity_at: addDaysUtc(now, -340),
      unlimited_until: null,
      status: 'ACTIVE',
      created_at: addDaysUtc(now, -350),
    },
    {
      store_id: '11111111-1111-4111-8111-111111111108',
      store_code: 'KSR-2409',
      store_name: 'Boutique Anggrek Studio',
      owner_phone: '6281911223308',
      is_verified: 1,
      roll_balance: 195,
      reserve_roll_balance: 30,
      reserve_reset_at: addMonthsUtc(now, 2),
      total_approved_orders: 3,
      ledger_version: 14,
      last_usage_at: addDaysUtc(now, -370),
      last_activity_at: addDaysUtc(now, -370),
      unlimited_until: null,
      status: 'ARCHIVED',
      created_at: addDaysUtc(now, -410),
    },
  ];

  const DEFAULT_ADMIN_SCRYPT =
    'scrypt:d80f318fcbaa57a2818539cc45310b6c:8a73918b9dd2b812cf3a26762e3e3a8b6117e431e331acfeb308c458f995dc7df32bb00999bd0d8b0044594c9d2f3ceab06f3facd535cdc5045cd2c4d6b51fcb';

  const users: UserRecord[] = [
    {
      user_id: '22222222-2222-4222-8222-222222222200',
      store_id: null,
      name: 'Super Admin',
      role: 'super_admin',
      email: 'admin@mahika.id',
      password_hash: DEFAULT_ADMIN_SCRYPT,
      cashier_code: null,
      otp_code_hash: null,
      otp_expires_at: null,
      is_active: 1,
      created_at: addDaysUtc(now, -180),
    },
    {
      user_id: '22222222-2222-4222-8222-222222222201',
      store_id: '11111111-1111-4111-8111-111111111101',
      name: 'Budi Santoso',
      role: 'store_admin',
      email: 'budi@berkahmandiri.id',
      password_hash: null,
      cashier_code: null,
      otp_code_hash: null,
      otp_expires_at: null,
      is_active: 1,
      created_at: addDaysUtc(now, -160),
    },
    {
      user_id: '22222222-2222-4222-8222-222222222202',
      store_id: '11111111-1111-4111-8111-111111111101',
      name: 'Siti Rahma (Kasir 1)',
      role: 'cashier',
      email: null,
      password_hash: null,
      cashier_code: 'KASIR-4821-01',
      otp_code_hash: null,
      otp_expires_at: null,
      is_active: 1,
      created_at: addDaysUtc(now, -158),
    },
    {
      user_id: '22222222-2222-4222-8222-222222222203',
      store_id: '11111111-1111-4111-8111-111111111102',
      name: 'Rina Wijaya',
      role: 'store_admin',
      email: 'rina@kopisenja.id',
      password_hash: null,
      cashier_code: null,
      otp_code_hash: null,
      otp_expires_at: null,
      is_active: 1,
      created_at: addDaysUtc(now, -120),
    },
    {
      user_id: '22222222-2222-4222-8222-222222222204',
      store_id: '11111111-1111-4111-8111-111111111104',
      name: 'Agus Pratama',
      role: 'store_admin',
      email: 'agus@martabaksultan.id',
      password_hash: null,
      cashier_code: null,
      otp_code_hash: crypto.createHash('sha256').update('482910').digest('hex'),
      otp_expires_at: addDaysUtc(now, 1),
      is_active: 1,
      created_at: addDaysUtc(now, -2),
    },
  ];

  const roll_products: RollProductRecord[] = [
    {
      product_id: 1,
      name: 'Paket Starter 250 Rol',
      subtitle: 'Ideal untuk warung, kedai kopi & kios harian baru',
      roll_amount: 250,
      bonus_rolls: 25,
      is_unlimited: 0,
      duration_days: 0,
      price: 25000,
      original_price: 35000,
      qris_image: '/src/assets/images/qris_starter_card_1797257795195.jpg',
      qris_merchant_name: 'STARTER PAY',
      badge_text: 'Hemat 28%',
      is_featured: 0,
      sort_order: 1,
      is_active: 1,
    },
    {
      product_id: 2,
      name: 'Paket Bisnis 1.000 Rol',
      subtitle: 'Paling laris untuk minimarket, apotek & resto ramai',
      roll_amount: 1000,
      bonus_rolls: 150,
      is_unlimited: 0,
      duration_days: 0,
      price: 85000,
      original_price: 120000,
      qris_image: '/src/assets/images/qris_business_card_1797257795343.jpg',
      qris_merchant_name: 'BISNIS OFFICIAL',
      badge_text: 'Terlaris',
      is_featured: 1,
      sort_order: 2,
      is_active: 1,
    },
    {
      product_id: 3,
      name: 'Paket Enterprise 5.000 Rol',
      subtitle: 'Untuk jaringan multi-kasir & toko volume transaksi tinggi',
      roll_amount: 5000,
      bonus_rolls: 1000,
      is_unlimited: 0,
      duration_days: 0,
      price: 360000,
      original_price: 500000,
      qris_image: '/src/assets/images/qris_enterprise_card_1797257797586.jpg',
      qris_merchant_name: 'ENTERPRISE HUB',
      badge_text: 'Bonus 1.000 Rol',
      is_featured: 0,
      sort_order: 3,
      is_active: 1,
    },
    {
      product_id: 4,
      name: 'Paket Unlimited 1 Bulan',
      subtitle: 'Transaksi POS tanpa batas rol selama 30 hari penuh per aktivasi',
      roll_amount: 0,
      bonus_rolls: 0,
      is_unlimited: 1,
      duration_days: 30,
      price: 149000,
      original_price: 200000,
      qris_image: '/src/assets/images/qris_enterprise_card_1797257797586.jpg',
      qris_merchant_name: 'UNLIMITED 1B',
      badge_text: 'Unlimited 1 Bulan',
      is_featured: 0,
      sort_order: 4,
      is_active: 1,
    },
    {
      product_id: 5,
      name: 'Paket Unlimited 3 Bulan',
      subtitle: 'Bebas transaksi tanpa batas rol selama 90 hari berturut-turut',
      roll_amount: 0,
      bonus_rolls: 0,
      is_unlimited: 1,
      duration_days: 90,
      price: 399000,
      original_price: 447000,
      qris_image: '/src/assets/images/qris_enterprise_card_1797257797586.jpg',
      qris_merchant_name: 'UNLIMITED 3B',
      badge_text: 'Hemat 11% · 3 Bln',
      is_featured: 0,
      sort_order: 5,
      is_active: 1,
    },
    {
      product_id: 6,
      name: 'Paket Unlimited 5 Bulan',
      subtitle: 'Operasional toko lancar tanpa batas rol selama 150 hari penuh',
      roll_amount: 0,
      bonus_rolls: 0,
      is_unlimited: 1,
      duration_days: 150,
      price: 625000,
      original_price: 745000,
      qris_image: '/src/assets/images/qris_enterprise_card_1797257797586.jpg',
      qris_merchant_name: 'UNLIMITED 5B',
      badge_text: 'Hemat 16% · 5 Bln',
      is_featured: 0,
      sort_order: 6,
      is_active: 1,
    },
    {
      product_id: 7,
      name: 'Paket Unlimited 1 Tahun',
      subtitle: 'Solusi paling hemat bebas transaksi setahun penuh (365 hari)',
      roll_amount: 0,
      bonus_rolls: 0,
      is_unlimited: 1,
      duration_days: 365,
      price: 1290000,
      original_price: 1788000,
      qris_image: '/src/assets/images/qris_enterprise_card_1797257797586.jpg',
      qris_merchant_name: 'UNLIMITED 1TH',
      badge_text: 'Paling Hemat · 1 Thn',
      is_featured: 1,
      sort_order: 7,
      is_active: 1,
    },
  ];

  const promos: PromoRecord[] = [
    {
      promo_id: 1,
      code: 'ROLL10',
      discount_type: 'PERCENT',
      discount_value: 10,
      max_discount: 50000,
      min_purchase: 25000,
      quota_limit: 500,
      used_count: 42,
      valid_until: addDaysUtc(now, 180),
      is_active: 1,
    },
    {
      promo_id: 2,
      code: 'HEMAT15K',
      discount_type: 'FIXED',
      discount_value: 15000,
      max_discount: null,
      min_purchase: 80000,
      quota_limit: 200,
      used_count: 19,
      valid_until: addDaysUtc(now, 90),
      is_active: 1,
    },
  ];

  const roll_orders: RollOrderRecord[] = [
    {
      order_id: 1,
      order_code: 'ORD-261201-8812',
      store_id: '11111111-1111-4111-8111-111111111101',
      store_code_snapshot: 'KSR-4821',
      product_id: 2,
      promo_id: 1,
      rolls_purchased: 1000,
      bonus_rolls: 150,
      is_unlimited: 0,
      duration_days: 0,
      subtotal: 85000,
      discount_amount: 8500,
      unique_code: 214,
      final_amount: 76714,
      payment_proof_path: proofA.relPath,
      proof_file_hash: proofA.sha256,
      proof_phash: proofA.phash,
      status: 'APPROVED',
      admin_note: 'Mutasi QRIS terverifikasi cocok dengan kode unik 214.',
      approved_by: 'SYSTEM_SEED',
      approved_at: addDaysUtc(now, -12),
      created_at: addDaysUtc(now, -12),
    },
    {
      order_id: 2,
      order_code: 'ORD-261214-3910',
      store_id: '11111111-1111-4111-8111-111111111102',
      store_code_snapshot: 'KSR-7740',
      product_id: 2,
      promo_id: null,
      rolls_purchased: 1000,
      bonus_rolls: 150,
      is_unlimited: 0,
      duration_days: 0,
      subtotal: 85000,
      discount_amount: 0,
      unique_code: 347,
      final_amount: 85347,
      payment_proof_path: proofC.relPath,
      proof_file_hash: proofC.sha256,
      proof_phash: proofC.phash,
      status: 'PENDING',
      admin_note: null,
      approved_by: null,
      approved_at: null,
      created_at: addDaysUtc(now, -0.08),
    },
    {
      order_id: 3,
      order_code: 'ORD-261214-4099',
      store_id: '11111111-1111-4111-8111-111111111103',
      store_code_snapshot: 'KSR-3195',
      product_id: 1,
      promo_id: null,
      rolls_purchased: 250,
      bonus_rolls: 25,
      is_unlimited: 0,
      duration_days: 0,
      subtotal: 25000,
      discount_amount: 0,
      unique_code: 128,
      final_amount: 25128,
      payment_proof_path: proofB.relPath,
      proof_file_hash: proofB.sha256,
      proof_phash: proofB.phash,
      status: 'PENDING',
      admin_note: null,
      approved_by: null,
      approved_at: null,
      created_at: addDaysUtc(now, -0.02),
    },
    {
      order_id: 4,
      order_code: 'ORD-261125-7731',
      store_id: '11111111-1111-4111-8111-111111111105',
      store_code_snapshot: 'KSR-6204',
      product_id: 3,
      promo_id: 2,
      rolls_purchased: 5000,
      bonus_rolls: 1000,
      is_unlimited: 0,
      duration_days: 0,
      subtotal: 360000,
      discount_amount: 15000,
      unique_code: 419,
      final_amount: 345419,
      payment_proof_path: proofC.relPath,
      proof_file_hash: 'legacy-seed-hash-04',
      proof_phash: '00ff00ff00ff00ff',
      status: 'APPROVED',
      admin_note: 'Pembayaran Enterprise terkonfirmasi.',
      approved_by: 'SYSTEM_SEED',
      approved_at: addDaysUtc(now, -19),
      created_at: addDaysUtc(now, -19),
    },
  ];

  const roll_ledger: RollLedgerRecord[] = [
    {
      ledger_id: 1,
      store_id: '11111111-1111-4111-8111-111111111101',
      actor_user_id: '22222222-2222-4222-8222-222222222201',
      reference_uuid: 'topup-seed-001',
      wallet_type: 'MAIN',
      type: 'TOPUP',
      amount: 1150,
      balance_before: 120,
      balance_after: 1270,
      note: 'Order ORD-261201-8812 disetujui (1.000 + 150 bonus)',
      created_at: addDaysUtc(now, -12),
    },
    {
      ledger_id: 2,
      store_id: '11111111-1111-4111-8111-111111111101',
      actor_user_id: '22222222-2222-4222-8222-222222222202',
      reference_uuid: 'tx-seed-101',
      wallet_type: 'MAIN',
      type: 'USAGE',
      amount: -1,
      balance_before: 483,
      balance_after: 482,
      note: 'Transaksi POS #INV-88241',
      created_at: addDaysUtc(now, -0.1),
    },
    {
      ledger_id: 3,
      store_id: '11111111-1111-4111-8111-111111111103',
      actor_user_id: null,
      reference_uuid: 'tx-seed-102',
      wallet_type: 'RESERVE',
      type: 'USAGE',
      amount: -1,
      balance_before: 18,
      balance_after: 17,
      note: 'Transaksi POS #INV-44019 (Rol Utama habis, otomatis potong Rol Cadangan)',
      created_at: addDaysUtc(now, -0.4),
    },
    {
      ledger_id: 4,
      store_id: '11111111-1111-4111-8111-111111111104',
      actor_user_id: '22222222-2222-4222-8222-222222222204',
      reference_uuid: 'reg-seed-104',
      wallet_type: 'MAIN',
      type: 'WELCOME_BONUS',
      amount: 15,
      balance_before: 0,
      balance_after: 15,
      note: '15 Rol Utama instan saat registrasi (Menunggu verifikasi OTP untuk +35 Rol)',
      created_at: addDaysUtc(now, -2),
    },
    {
      ledger_id: 5,
      store_id: '11111111-1111-4111-8111-111111111105',
      actor_user_id: null,
      reference_uuid: 'topup-seed-105',
      wallet_type: 'MAIN',
      type: 'TOPUP',
      amount: 6000,
      balance_before: 410,
      balance_after: 6410,
      note: 'Order ORD-261125-7731 disetujui (5.000 + 1.000 bonus)',
      created_at: addDaysUtc(now, -19),
    },
    // Old usage record > 180 days to demonstrate Rolling Ledger Archival
    {
      ledger_id: 6,
      store_id: '11111111-1111-4111-8111-111111111105',
      actor_user_id: null,
      reference_uuid: 'tx-legacy-195d',
      wallet_type: 'MAIN',
      type: 'USAGE',
      amount: -1,
      balance_before: 411,
      balance_after: 410,
      note: 'Transaksi POS historis > 180 hari (siap dirangkum arsip bulanan)',
      created_at: addDaysUtc(now, -195),
    },
  ];

  const roll_monthly_summaries: RollMonthlySummaryRecord[] = [
    {
      summary_id: 1,
      store_id: '11111111-1111-4111-8111-111111111101',
      year_month: '2026-07',
      total_tx_count: 412,
      main_rolls_used: 398,
      reserve_rolls_used: 14,
      rolls_topped_up: 1150,
      archived_at: addDaysUtc(now, -60),
    },
    {
      summary_id: 2,
      store_id: '11111111-1111-4111-8111-111111111105',
      year_month: '2026-08',
      total_tx_count: 1180,
      main_rolls_used: 1150,
      reserve_rolls_used: 30,
      rolls_topped_up: 1000,
      archived_at: addDaysUtc(now, -30),
    },
  ];

  const system_settings: SystemSettingsMap = {
    instant_welcome_rolls: '15',
    verified_bonus_rolls: '35',
    reserve_rolls_amount: '30',
    reserve_cycle_months: '3',
    passive_retention_days: '365',
    ledger_retention_days: '180',
    max_offline_rolls: '25',
    unique_code_min: '1',
    unique_code_max: '499',
    fallback_qris_image: '/src/assets/images/qris_business_card_1797257795343.jpg',
    fallback_qris_merchant: 'CENTRAL MERCHANT',
    whatsapp_admin_number: '6281234567890',
    client_api_key: 'ksrk_live_' + crypto.randomBytes(12).toString('hex'),
    allowed_cors_origins: 'https://mahika.mitraweb.it,http://localhost:3000',
    hosting_base_url: 'https://mahika.mitraweb.it/serverol',
    maintenance_mode: '0',
  };

  const admin_audit_logs: AdminAuditLogRecord[] = [
    {
      log_id: 1,
      admin_id: 'SYSTEM_INIT',
      action_type: 'SYSTEM_SEED',
      target_ref: 'DATABASE',
      detail: 'Inisialisasi skema Dual-Wallet 50 Rol (15+35) + 30 Rol Cadangan 3 Bulanan.',
      ip_address: '127.0.0.1',
      created_at: addDaysUtc(now, -30),
    },
  ];

  return {
    stores,
    users,
    user_sessions: [],
    roll_products,
    promos,
    roll_orders,
    roll_ledger,
    roll_monthly_summaries,
    system_settings,
    admin_audit_logs,
    counters: {
      session_id: 1,
      product_id: 8,
      promo_id: 3,
      order_id: 5,
      ledger_id: 7,
      summary_id: 3,
      log_id: 2,
    },
  };
}

let cachedDb: DatabaseSchema | null = null;
let writeMutex: Promise<void> = Promise.resolve();

function loadDbSync(): DatabaseSchema {
  if (cachedDb) return cachedDb;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    if (fs.existsSync(LEGACY_DB_FILE)) {
      fs.renameSync(LEGACY_DB_FILE, DB_FILE);
    } else {
      const seeded = buildSeedDatabase();
      const tmp = `${DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(seeded, null, 2), 'utf8');
      fs.renameSync(tmp, DB_FILE);
      cachedDb = seeded;
      return cachedDb;
    }
  }
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  const parsed = JSON.parse(raw) as DatabaseSchema;
  let migrated = false;

  const DEFAULT_ADMIN_SCRYPT =
    'scrypt:d80f318fcbaa57a2818539cc45310b6c:8a73918b9dd2b812cf3a26762e3e3a8b6117e431e331acfeb308c458f995dc7df32bb00999bd0d8b0044594c9d2f3ceab06f3facd535cdc5045cd2c4d6b51fcb';

  const existingSuperAdmin = parsed.users.find((u) => u.role === 'super_admin');
  if (!existingSuperAdmin) {
    parsed.users.unshift({
      user_id: '22222222-2222-4222-8222-222222222200',
      store_id: null,
      name: 'Super Admin',
      role: 'super_admin',
      email: 'admin@mahika.id',
      password_hash: DEFAULT_ADMIN_SCRYPT,
      cashier_code: null,
      otp_code_hash: null,
      otp_expires_at: null,
      is_active: 1,
      created_at: nowUtcIso(),
    });
    migrated = true;
  } else if (existingSuperAdmin.email !== 'admin@mahika.id') {
    existingSuperAdmin.email = 'admin@mahika.id';
    existingSuperAdmin.name = 'Super Admin';
    existingSuperAdmin.password_hash = DEFAULT_ADMIN_SCRYPT;
    migrated = true;
  }

  for (const s of parsed.stores) {
    if (s.unlimited_until === undefined) {
      s.unlimited_until = null;
      migrated = true;
    }
  }
  for (const p of parsed.roll_products) {
    if (p.is_unlimited === undefined) {
      p.is_unlimited = 0;
      p.duration_days = 0;
      migrated = true;
    }
    if (p.qris_merchant_name && /kasirku/i.test(p.qris_merchant_name)) {
      p.qris_merchant_name = p.qris_merchant_name.replace(/kasirku\s*/gi, '').trim() || 'ROLL MERCHANT';
      migrated = true;
    }
  }
  for (const pr of parsed.promos) {
    if (pr.code === 'KASIRKU10') {
      pr.code = 'ROLL10';
      migrated = true;
    }
  }
  for (const o of parsed.roll_orders) {
    if (o.is_unlimited === undefined) {
      o.is_unlimited = 0;
      o.duration_days = 0;
      migrated = true;
    }
  }
  if (!parsed.system_settings.hosting_base_url) {
    parsed.system_settings.hosting_base_url = 'https://mahika.mitraweb.it/serverol';
    migrated = true;
  }
  if (/kasirku/i.test(parsed.system_settings.fallback_qris_merchant || '')) {
    parsed.system_settings.fallback_qris_merchant = 'CENTRAL MERCHANT';
    migrated = true;
  }
  if (/kasirku/i.test(parsed.system_settings.allowed_cors_origins || '')) {
    parsed.system_settings.allowed_cors_origins = parsed.system_settings.allowed_cors_origins
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !/kasirku/i.test(s))
      .join(',');
    migrated = true;
  }
  if (!parsed.system_settings.allowed_cors_origins.includes('mahika.mitraweb.it')) {
    parsed.system_settings.allowed_cors_origins =
      'https://mahika.mitraweb.it,' + parsed.system_settings.allowed_cors_origins;
    migrated = true;
  }

  const unlimitedTiers = [
    {
      name: 'Paket Unlimited 1 Bulan',
      subtitle: 'Transaksi POS tanpa batas rol selama 30 hari penuh per aktivasi',
      duration_days: 30,
      price: 149000,
      original_price: 200000,
      qris_merchant_name: 'UNLIMITED 1B',
      badge_text: 'Unlimited 1 Bulan',
      is_featured: 0,
      sort_order: 4,
    },
    {
      name: 'Paket Unlimited 3 Bulan',
      subtitle: 'Bebas transaksi tanpa batas rol selama 90 hari berturut-turut',
      duration_days: 90,
      price: 399000,
      original_price: 447000,
      qris_merchant_name: 'UNLIMITED 3B',
      badge_text: 'Hemat 11% · 3 Bln',
      is_featured: 0,
      sort_order: 5,
    },
    {
      name: 'Paket Unlimited 5 Bulan',
      subtitle: 'Operasional toko lancar tanpa batas rol selama 150 hari penuh',
      duration_days: 150,
      price: 625000,
      original_price: 745000,
      qris_merchant_name: 'UNLIMITED 5B',
      badge_text: 'Hemat 16% · 5 Bln',
      is_featured: 0,
      sort_order: 6,
    },
    {
      name: 'Paket Unlimited 1 Tahun',
      subtitle: 'Solusi paling hemat bebas transaksi setahun penuh (365 hari)',
      duration_days: 365,
      price: 1290000,
      original_price: 1788000,
      qris_merchant_name: 'UNLIMITED 1TH',
      badge_text: 'Paling Hemat · 1 Thn',
      is_featured: 1,
      sort_order: 7,
    },
  ];

  for (const tier of unlimitedTiers) {
    const exists = parsed.roll_products.some(
      (p) => p.is_unlimited === 1 && p.duration_days === tier.duration_days
    );
    if (!exists) {
      const nextId = Math.max(
        parsed.counters.product_id || 1,
        ...parsed.roll_products.map((p) => p.product_id + 1)
      );
      parsed.roll_products.push({
        product_id: nextId,
        name: tier.name,
        subtitle: tier.subtitle,
        roll_amount: 0,
        bonus_rolls: 0,
        is_unlimited: 1,
        duration_days: tier.duration_days,
        price: tier.price,
        original_price: tier.original_price,
        qris_image: '/src/assets/images/qris_enterprise_card_1797257797586.jpg',
        qris_merchant_name: tier.qris_merchant_name,
        badge_text: tier.badge_text,
        is_featured: tier.is_featured,
        sort_order: tier.sort_order,
        is_active: 1,
      });
      parsed.counters.product_id = nextId + 1;
      migrated = true;
    }
  }

  cachedDb = parsed;
  if (migrated) {
    persistDbSync(parsed);
  }
  return cachedDb;
}

function persistDbSync(db: DatabaseSchema): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
  cachedDb = db;
}

export function readDb(): DatabaseSchema {
  return loadDbSync();
}

export async function withTransaction<T>(fn: (db: DatabaseSchema) => T | Promise<T>): Promise<T> {
  const previous = writeMutex;
  let release!: () => void;
  writeMutex = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    const db = loadDbSync();
    const snapshot = JSON.stringify(db);
    try {
      const result = await fn(db);
      persistDbSync(db);
      return result;
    } catch (err) {
      // Rollback in-memory state on transaction failure
      cachedDb = JSON.parse(snapshot) as DatabaseSchema;
      throw err;
    }
  } finally {
    release();
  }
}

function escSql(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '0';
  return `'${String(val).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

export function generateSqlDump(db: DatabaseSchema): string {
  const lines: string[] = [
    '-- Roll Server MySQL InnoDB Backup Dump (UTC)',
    `-- Generated At UTC: ${nowUtcIso()}`,
    `SET TIME_ZONE = '+00:00';`,
    'SET FOREIGN_KEY_CHECKS = 0;',
    '',
  ];

  for (const s of db.stores) {
    lines.push(
      `INSERT INTO stores (store_id, store_code, store_name, owner_phone, is_verified, roll_balance, reserve_roll_balance, reserve_reset_at, total_approved_orders, ledger_version, last_usage_at, last_activity_at, unlimited_until, status, created_at) VALUES (${escSql(s.store_id)}, ${escSql(s.store_code)}, ${escSql(s.store_name)}, ${escSql(s.owner_phone)}, ${s.is_verified}, ${s.roll_balance}, ${s.reserve_roll_balance}, ${toUtcSql(s.reserve_reset_at)}, ${s.total_approved_orders}, ${s.ledger_version}, ${toUtcSql(s.last_usage_at)}, ${toUtcSql(s.last_activity_at)}, ${toUtcSql(s.unlimited_until)}, ${escSql(s.status)}, ${toUtcSql(s.created_at)});`
    );
  }
  lines.push('');

  for (const p of db.roll_products) {
    lines.push(
      `INSERT INTO roll_products (product_id, name, subtitle, roll_amount, bonus_rolls, is_unlimited, duration_days, price, original_price, qris_image, qris_merchant_name, badge_text, is_featured, sort_order, is_active) VALUES (${p.product_id}, ${escSql(p.name)}, ${escSql(p.subtitle)}, ${p.roll_amount}, ${p.bonus_rolls}, ${p.is_unlimited}, ${p.duration_days}, ${p.price}, ${escSql(p.original_price)}, ${escSql(p.qris_image)}, ${escSql(p.qris_merchant_name)}, ${escSql(p.badge_text)}, ${p.is_featured}, ${p.sort_order}, ${p.is_active});`
    );
  }
  lines.push('');

  for (const o of db.roll_orders) {
    lines.push(
      `INSERT INTO roll_orders (order_id, order_code, store_id, store_code_snapshot, product_id, promo_id, rolls_purchased, bonus_rolls, is_unlimited, duration_days, subtotal, discount_amount, unique_code, final_amount, payment_proof_path, proof_file_hash, proof_phash, status, admin_note, approved_by, approved_at, created_at) VALUES (${o.order_id}, ${escSql(o.order_code)}, ${escSql(o.store_id)}, ${escSql(o.store_code_snapshot)}, ${o.product_id}, ${escSql(o.promo_id)}, ${o.rolls_purchased}, ${o.bonus_rolls}, ${o.is_unlimited}, ${o.duration_days}, ${o.subtotal}, ${o.discount_amount}, ${o.unique_code}, ${o.final_amount}, ${escSql(o.payment_proof_path)}, ${escSql(o.proof_file_hash)}, ${escSql(o.proof_phash)}, ${escSql(o.status)}, ${escSql(o.admin_note)}, ${escSql(o.approved_by)}, ${toUtcSql(o.approved_at)}, ${toUtcSql(o.created_at)});`
    );
  }
  lines.push('');

  for (const l of db.roll_ledger) {
    lines.push(
      `INSERT INTO roll_ledger (ledger_id, store_id, actor_user_id, reference_uuid, wallet_type, type, amount, balance_before, balance_after, note, created_at) VALUES (${l.ledger_id}, ${escSql(l.store_id)}, ${escSql(l.actor_user_id)}, ${escSql(l.reference_uuid)}, ${escSql(l.wallet_type)}, ${escSql(l.type)}, ${l.amount}, ${l.balance_before}, ${l.balance_after}, ${escSql(l.note)}, ${toUtcSql(l.created_at)});`
    );
  }

  lines.push('');
  lines.push('SET FOREIGN_KEY_CHECKS = 1;');
  return lines.join('\n');
}
