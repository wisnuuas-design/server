export type StoreStatus = 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
export type UserRole = 'super_admin' | 'store_admin' | 'cashier';
export type DiscountType = 'PERCENT' | 'FIXED';
export type OrderStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type WalletType = 'MAIN' | 'RESERVE';
export type LedgerType =
  | 'TOPUP'
  | 'USAGE'
  | 'WELCOME_BONUS'
  | 'RESERVE_RESET'
  | 'ADMIN_ADJUSTMENT';

export interface StoreRecord {
  store_id: string;
  store_code: string;
  store_name: string;
  owner_phone: string;
  is_verified: number;
  roll_balance: number;
  reserve_roll_balance: number;
  reserve_reset_at: string; // UTC ISO
  total_approved_orders: number;
  ledger_version: number;
  last_usage_at: string | null;
  last_activity_at: string;
  unlimited_until: string | null;
  status: StoreStatus;
  created_at: string;
}

export interface UserRecord {
  user_id: string;
  store_id: string | null;
  name: string;
  role: UserRole;
  email: string | null;
  password_hash: string | null;
  cashier_code: string | null;
  otp_code_hash: string | null;
  otp_expires_at: string | null;
  is_active: number;
  created_at: string;
}

export interface UserSessionRecord {
  session_id: number;
  user_id: string;
  store_id: string | null;
  token_hash: string;
  device_info: string;
  ip_address: string | null;
  expires_at: string;
  last_active_at: string;
}

export interface RollProductRecord {
  product_id: number;
  name: string;
  subtitle: string;
  roll_amount: number;
  bonus_rolls: number;
  is_unlimited: number;
  duration_days: number;
  price: number;
  original_price: number | null;
  qris_image: string | null;
  qris_merchant_name: string | null;
  badge_text: string | null;
  is_featured: number;
  sort_order: number;
  is_active: number;
}

export interface PromoRecord {
  promo_id: number;
  code: string;
  discount_type: DiscountType;
  discount_value: number;
  max_discount: number | null;
  min_purchase: number;
  quota_limit: number;
  used_count: number;
  valid_until: string | null;
  is_active: number;
}

export interface RollOrderRecord {
  order_id: number;
  order_code: string;
  store_id: string;
  store_code_snapshot: string;
  product_id: number;
  promo_id: number | null;
  rolls_purchased: number;
  bonus_rolls: number;
  is_unlimited: number;
  duration_days: number;
  subtotal: number;
  discount_amount: number;
  unique_code: number;
  final_amount: number;
  payment_proof_path: string | null;
  proof_file_hash: string | null;
  proof_phash: string | null;
  status: OrderStatus;
  admin_note: string | null;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
}

export interface RollLedgerRecord {
  ledger_id: number;
  store_id: string;
  actor_user_id: string | null;
  reference_uuid: string;
  wallet_type: WalletType;
  type: LedgerType;
  amount: number;
  balance_before: number;
  balance_after: number;
  note: string | null;
  created_at: string;
}

export interface RollMonthlySummaryRecord {
  summary_id: number;
  store_id: string;
  year_month: string;
  total_tx_count: number;
  main_rolls_used: number;
  reserve_rolls_used: number;
  rolls_topped_up: number;
  archived_at: string;
}

export interface SystemSettingsMap {
  instant_welcome_rolls: string;
  verified_bonus_rolls: string;
  reserve_rolls_amount: string;
  reserve_cycle_months: string;
  passive_retention_days: string;
  ledger_retention_days: string;
  max_offline_rolls: string;
  unique_code_min: string;
  unique_code_max: string;
  fallback_qris_image: string;
  fallback_qris_merchant: string;
  whatsapp_admin_number: string;
  client_api_key: string;
  allowed_cors_origins: string;
  hosting_base_url: string;
  maintenance_mode: string;
}

export interface AdminAuditLogRecord {
  log_id: number;
  admin_id: string | null;
  action_type: string;
  target_ref: string;
  detail: string;
  ip_address: string | null;
  created_at: string;
}

export interface OfflineAllowance {
  store_id: string;
  max_offline_rolls: number;
  ledger_version: number;
  expires_at: string;
  signature: string;
}

export interface FraudMatchInfo {
  is_duplicate: boolean;
  match_type: 'EXACT_SHA256' | 'PHASH_SIMILAR' | null;
  similarity_pct: number;
  matched_order_codes: string[];
}

export interface EnrichedOrder extends RollOrderRecord {
  store_name: string;
  product_name: string;
  promo_code: string | null;
  fraud: FraudMatchInfo;
}

export interface MaintenanceReport {
  executed_at_utc: string;
  executed_at_wib: string;
  reserve_resets_count: number;
  ledger_rows_archived: number;
  monthly_summaries_updated: number;
  paid_stores_archived: number;
  free_stores_deleted: number;
  proof_files_unlinked: number;
  expired_sessions_purged: number;
}

export interface AnalyticsTrendPoint {
  month: string;
  new_stores: number;
  main_used: number;
  reserve_used: number;
  revenue_idr: number;
}

export interface AnalyticsDashboardData {
  kpis: {
    approved_revenue: number;
    pending_orders_count: number;
    active_stores_count: number;
    archived_stores_count: number;
    total_main_rolls: number;
    total_reserve_rolls: number;
    today_tx_count: number;
  };
  trends: AnalyticsTrendPoint[];
  stores: StoreRecord[];
  recent_ledger: (RollLedgerRecord & { store_code: string; store_name: string })[];
  monthly_summaries: (RollMonthlySummaryRecord & { store_code: string; store_name: string })[];
}
