import fs from 'fs';
import path from 'path';
import type { MaintenanceReport, OfflineAllowance, StoreRecord } from '../src/types.ts';
import {
  addDaysUtc,
  addMonthsUtc,
  formatWib,
  nowUtcIso,
  UPLOADS_DIR,
  withTransaction,
  type DatabaseSchema,
} from './db.ts';
import { isPathInsideDir, signOfflineAllowance } from './security.ts';

/**
 * Lazy Auto-Trigger: checks if a store's 3-monthly reserve reset is due
 * and applies non-accumulative reset back to reserve_rolls_amount.
 */
export function applyReserveResetIfDue(db: DatabaseSchema, store: StoreRecord): boolean {
  if (store.status !== 'ACTIVE') return false;
  const now = nowUtcIso();
  if (new Date(store.reserve_reset_at).getTime() > new Date(now).getTime()) {
    return false;
  }

  const targetReserve = Math.max(0, parseInt(db.system_settings.reserve_rolls_amount || '30', 10));
  const cycleMonths = Math.max(1, parseInt(db.system_settings.reserve_cycle_months || '3', 10));

  let nextReset = addMonthsUtc(store.reserve_reset_at, cycleMonths);
  while (new Date(nextReset).getTime() <= new Date(now).getTime()) {
    nextReset = addMonthsUtc(nextReset, cycleMonths);
  }

  const before = store.reserve_roll_balance;
  store.reserve_roll_balance = targetReserve;
  store.reserve_reset_at = nextReset;
  store.ledger_version += 1;

  db.roll_ledger.push({
    ledger_id: db.counters.ledger_id++,
    store_id: store.store_id,
    actor_user_id: null,
    reference_uuid: `reserve-reset-${store.store_code}-${Date.now()}-${db.counters.ledger_id}`,
    wallet_type: 'RESERVE',
    type: 'RESERVE_RESET',
    amount: targetReserve - before,
    balance_before: before,
    balance_after: targetReserve,
    note: `Reset otomatis ${cycleMonths} bulanan Rol Cadangan kembali menjadi ${targetReserve}`,
    created_at: now,
  });

  return true;
}

export function isUnlimitedActive(store: StoreRecord): boolean {
  return Boolean(
    store.unlimited_until && new Date(store.unlimited_until).getTime() > Date.now()
  );
}

export function buildOfflineAllowance(db: DatabaseSchema, store: StoreRecord): OfflineAllowance {
  const maxServer = Math.max(0, parseInt(db.system_settings.max_offline_rolls || '25', 10));
  const totalBalance = Math.max(0, store.roll_balance + store.reserve_roll_balance);
  const unlimited = isUnlimitedActive(store);
  const maxOfflineRolls =
    store.status === 'ACTIVE'
      ? unlimited
        ? maxServer
        : Math.min(totalBalance, maxServer)
      : 0;
  const expiresAt = addDaysUtc(nowUtcIso(), 7);
  const signature = signOfflineAllowance({
    store_id: store.store_id,
    max_offline_rolls: maxOfflineRolls,
    ledger_version: store.ledger_version,
    expires_at: expiresAt,
  });
  return {
    store_id: store.store_id,
    max_offline_rolls: maxOfflineRolls,
    ledger_version: store.ledger_version,
    expires_at: expiresAt,
    signature,
  };
}

/**
 * Full Hybrid Cron Maintenance Cycle (mirrors cron_maintenance.php at 02:00 WIB):
 * 1. Batch 3-monthly Reserve Roll reset (non-accumulative)
 * 2. Rolling Ledger Archival (> 180 days) into roll_monthly_summaries
 * 3. Safe Passive Client Retention (> 365 days):
 *    - Paid stores (total_approved_orders > 0 or roll_balance > 50): status -> ARCHIVED (never deleted)
 *    - Free passive stores: deleted max 100 per run + unlink old proof files safely
 * 4. Purge expired user_sessions
 */
export async function runMaintenanceCycle(
  actorAdminId: string | null,
  ipAddress: string | null
): Promise<MaintenanceReport> {
  return withTransaction((db) => {
    const now = nowUtcIso();
    let reserveResetsCount = 0;
    let ledgerRowsArchived = 0;
    let monthlySummariesUpdated = 0;
    let paidStoresArchived = 0;
    let freeStoresDeleted = 0;
    let proofFilesUnlinked = 0;
    let expiredSessionsPurged = 0;

    // 1. Reserve Roll Reset
    for (const store of db.stores) {
      if (applyReserveResetIfDue(db, store)) {
        reserveResetsCount += 1;
      }
    }

    // 2. Rolling Ledger Archival (> 180 days USAGE rows)
    const ledgerRetentionDays = Math.max(
      30,
      parseInt(db.system_settings.ledger_retention_days || '180', 10)
    );
    const ledgerCutoff = new Date(addDaysUtc(now, -ledgerRetentionDays)).getTime();
    const keepLedger: typeof db.roll_ledger = [];

    for (const entry of db.roll_ledger) {
      const ts = new Date(entry.created_at).getTime();
      if (entry.type === 'USAGE' && ts < ledgerCutoff) {
        const ym = entry.created_at.slice(0, 7);
        let summary = db.roll_monthly_summaries.find(
          (s) => s.store_id === entry.store_id && s.year_month === ym
        );
        if (!summary) {
          summary = {
            summary_id: db.counters.summary_id++,
            store_id: entry.store_id,
            year_month: ym,
            total_tx_count: 0,
            main_rolls_used: 0,
            reserve_rolls_used: 0,
            rolls_topped_up: 0,
            archived_at: now,
          };
          db.roll_monthly_summaries.push(summary);
          monthlySummariesUpdated += 1;
        } else {
          summary.archived_at = now;
        }
        summary.total_tx_count += 1;
        if (entry.wallet_type === 'MAIN') {
          summary.main_rolls_used += Math.abs(entry.amount);
        } else {
          summary.reserve_rolls_used += Math.abs(entry.amount);
        }
        ledgerRowsArchived += 1;
      } else {
        keepLedger.push(entry);
      }
    }
    db.roll_ledger = keepLedger;

    // 3. Passive Store Retention (> 365 days)
    const retentionDays = Math.max(
      90,
      parseInt(db.system_settings.passive_retention_days || '365', 10)
    );
    const retentionCutoff = new Date(addDaysUtc(now, -retentionDays)).getTime();
    const maxFreeRolls =
      parseInt(db.system_settings.instant_welcome_rolls || '15', 10) +
      parseInt(db.system_settings.verified_bonus_rolls || '35', 10);

    const idsToDelete = new Set<string>();
    for (const store of db.stores) {
      if (store.status !== 'ACTIVE') continue;
      if (isUnlimitedActive(store)) continue;
      const lastTouch = new Date(store.last_usage_at || store.last_activity_at).getTime();
      if (lastTouch >= retentionCutoff) continue;

      if (store.total_approved_orders > 0 || store.roll_balance > maxFreeRolls) {
        store.status = 'ARCHIVED';
        paidStoresArchived += 1;
      } else if (freeStoresDeleted < 100) {
        idsToDelete.add(store.store_id);
        freeStoresDeleted += 1;
      }
    }

    if (idsToDelete.size > 0) {
      db.stores = db.stores.filter((s) => !idsToDelete.has(s.store_id));
      db.users = db.users.filter((u) => !u.store_id || !idsToDelete.has(u.store_id));
      db.user_sessions = db.user_sessions.filter(
        (sess) => !sess.store_id || !idsToDelete.has(sess.store_id)
      );
      db.roll_ledger = db.roll_ledger.filter((l) => !idsToDelete.has(l.store_id));
      // IMPORTANT: Never delete roll_orders! Keep financial history intact.
    }

    // Clean up rejected/expired old proof files > 365 days safely inside UPLOADS_DIR
    for (const order of db.roll_orders) {
      if (
        order.status === 'REJECTED' &&
        order.payment_proof_path &&
        new Date(order.created_at).getTime() < retentionCutoff
      ) {
        const filename = path.basename(order.payment_proof_path);
        const target = path.resolve(UPLOADS_DIR, filename);
        if (isPathInsideDir(target, UPLOADS_DIR) && fs.existsSync(target)) {
          fs.unlinkSync(target);
          order.payment_proof_path = null;
          proofFilesUnlinked += 1;
        }
      }
    }

    // 4. Purge expired client sessions (keep persistent Super Admin sessions until explicit logout)
    const nowMs = new Date(now).getTime();
    const beforeSess = db.user_sessions.length;
    db.user_sessions = db.user_sessions.filter(
      (s) => s.store_id === null || new Date(s.expires_at).getTime() > nowMs
    );
    expiredSessionsPurged = beforeSess - db.user_sessions.length;

    db.admin_audit_logs.unshift({
      log_id: db.counters.log_id++,
      admin_id: actorAdminId || 'CRON_SCHEDULER',
      action_type: 'CRON_MAINTENANCE_RUN',
      target_ref: 'SYSTEM',
      detail: `ReserveReset=${reserveResetsCount}, LedgerArchived=${ledgerRowsArchived}, PaidArchived=${paidStoresArchived}, FreeDeleted=${freeStoresDeleted}, SessionsPurged=${expiredSessionsPurged}`,
      ip_address: ipAddress,
      created_at: now,
    });

    return {
      executed_at_utc: now,
      executed_at_wib: formatWib(now),
      reserve_resets_count: reserveResetsCount,
      ledger_rows_archived: ledgerRowsArchived,
      monthly_summaries_updated: monthlySummariesUpdated,
      paid_stores_archived: paidStoresArchived,
      free_stores_deleted: freeStoresDeleted,
      proof_files_unlinked: proofFilesUnlinked,
      expired_sessions_purged: expiredSessionsPurged,
    };
  });
}
