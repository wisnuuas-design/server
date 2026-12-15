import { useCallback, useEffect, useState } from 'react';
import {
  KeyRound,
  LogOut,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { RollLedgerRecord, StoreRecord, StoreStatus } from '../../types.ts';
import { appUrl } from '../../lib/url.ts';
import { daysUntil, formatNumber, formatWib } from '../Formatters.tsx';
import { RollLogo } from '../RollLogo.tsx';

interface StoreAuditPayload {
  store: StoreRecord;
  users: {
    user_id: string;
    name: string;
    role: string;
    email: string | null;
    cashier_code: string | null;
    is_active: number;
    created_at: string;
  }[];
  ledger: RollLedgerRecord[];
  active_sessions_count: number;
}

interface AdminStoresTabProps {
  token: string;
  onAuthError: () => void;
}

export function AdminStoresTab({ token, onAuthError }: AdminStoresTabProps) {
  const [stores, setStores] = useState<StoreRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [auditData, setAuditData] = useState<StoreAuditPayload | null>(null);
  const [adjWallet, setAdjWallet] = useState<'MAIN' | 'RESERVE'>('MAIN');
  const [adjAmount, setAdjAmount] = useState('50');
  const [adjNote, setAdjNote] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);

  const loadStores = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(appUrl('/api/admin/analytics'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        onAuthError();
        return;
      }
      if (res.ok) {
        const d = await res.json();
        setStores(d.stores || []);
      }
    } finally {
      setLoading(false);
    }
  }, [token, onAuthError]);

  useEffect(() => {
    loadStores();
  }, [loadStores]);

  async function openStoreAudit(storeId: string) {
    setFeedback('');
    const res = await fetch(appUrl(`/api/admin/stores/${storeId}/audit`), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      setAuditData(await res.json());
    }
  }

  async function handleAdjustBalance(e: React.FormEvent) {
    e.preventDefault();
    if (!auditData) return;
    setBusy(true);
    setFeedback('');
    try {
      const res = await fetch(appUrl(`/api/admin/stores/${auditData.store.store_id}/adjust`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          wallet_type: adjWallet,
          amount: Number(adjAmount),
          note: adjNote,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setFeedback(d.error || 'Gagal menyesuaikan saldo.');
      } else {
        setAdjNote('');
        setFeedback('Penyesuaian saldo berhasil dicatat ke buku besar.');
        await openStoreAudit(auditData.store.store_id);
        loadStores();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleChangeStatus(status: StoreStatus) {
    if (!auditData) return;
    setBusy(true);
    try {
      const res = await fetch(appUrl(`/api/admin/stores/${auditData.store.store_id}/status`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        setFeedback(`Status toko berhasil diubah menjadi ${status}.`);
        await openStoreAudit(auditData.store.store_id);
        loadStores();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword() {
    if (!auditData || newPassword.length < 6) {
      setFeedback('Password baru minimal 6 karakter.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(appUrl(`/api/admin/stores/${auditData.store.store_id}/reset-password`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ new_password: newPassword }),
      });
      const d = await res.json();
      if (res.ok) {
        setNewPassword('');
        setFeedback(`Password admin toko (${d.email}) berhasil direset.`);
      } else {
        setFeedback(d.error || 'Gagal mereset password.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeSessions() {
    if (!auditData) return;
    setBusy(true);
    try {
      const res = await fetch(appUrl(`/api/admin/stores/${auditData.store.store_id}/revoke-sessions`), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const d = await res.json();
      if (res.ok) {
        setFeedback(`Berhasil mencabut ${d.revoked_count} sesi perangkat aktif.`);
        await openStoreAudit(auditData.store.store_id);
      }
    } finally {
      setBusy(false);
    }
  }

  const filtered = stores.filter((s) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      s.store_code.toLowerCase().includes(q) ||
      s.store_name.toLowerCase().includes(q) ||
      s.owner_phone.includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0F294A] dark:text-white">
            Manajemen Pelanggan Multi-Tenant
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Pantau saldo Rol Utama &amp; Rol Cadangan 3 bulanan, verifikasi OTP, status retensi, dan audit mutasi per toko.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kode KSR-... atau nama toko"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 pl-9 pr-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
          />
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">Kode &amp; Nama Toko</th>
                <th className="px-4 py-3 font-semibold">Verifikasi OTP</th>
                <th className="px-4 py-3 font-semibold text-right">Rol Utama</th>
                <th className="px-4 py-3 font-semibold text-right">Rol Cadangan</th>
                <th className="px-4 py-3 font-semibold">Reset Berikutnya</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Audit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    Memuat data toko...
                  </td>
                </tr>
              ) : (
                filtered.map((st) => (
                  <tr key={st.store_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-4 py-3">
                      <p className="font-mono font-bold text-[#0F294A] dark:text-blue-300">
                        {st.store_code}
                      </p>
                      <p className="font-medium text-slate-800 dark:text-slate-100">
                        {st.store_name}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={
                          st.is_verified
                            ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }
                      >
                        {st.is_verified ? 'Terverifikasi (50)' : 'Belum OTP (15)'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-col items-end">
                        <span className="inline-flex items-center gap-1.5 font-mono font-bold text-[#0F294A] dark:text-white tabular-nums">
                          <RollLogo size={16} />
                          {formatNumber(st.roll_balance)}
                        </span>
                        {st.unlimited_until &&
                          new Date(st.unlimited_until).getTime() > Date.now() && (
                            <span className="text-[11px] font-mono font-semibold text-[#1D4ED8] dark:text-blue-400 tabular-nums">
                              Unlimited · {daysUntil(st.unlimited_until)} hr lagi
                            </span>
                          )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="inline-flex items-center gap-1.5 font-mono font-bold text-[#1D4ED8] dark:text-blue-400 tabular-nums">
                        <RollLogo size={16} />
                        {formatNumber(st.reserve_roll_balance)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      <span className="font-mono tabular-nums">
                        {daysUntil(st.reserve_reset_at)} hari lagi
                      </span>
                    </td>
                    <td className="px-4 py-3 font-bold">
                      <span
                        className={
                          st.status === 'ACTIVE'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : st.status === 'ARCHIVED'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                        }
                      >
                        {st.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openStoreAudit(st.store_id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-[#0F294A] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        Kelola
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Store Audit Modal */}
      {auditData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-[#0F294A] px-6 py-4 text-white">
              <div className="flex items-center gap-3">
                <RollLogo size={30} />
                <div>
                  <h3 className="text-base font-bold">
                    {auditData.store.store_name} ({auditData.store.store_code})
                  </h3>
                  <p className="text-xs text-blue-200">
                    Status: {auditData.store.status} · Sesi Aktif: {auditData.active_sessions_count} · Order Disetujui: {auditData.store.total_approved_orders}
                    {auditData.store.unlimited_until &&
                      new Date(auditData.store.unlimited_until).getTime() > Date.now() &&
                      ` · Unlimited s/d ${formatWib(auditData.store.unlimited_until)}`}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setAuditData(null)}
                className="rounded-lg p-1.5 text-blue-100 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {feedback && (
                <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-4 py-2.5 text-xs font-semibold text-[#0F294A] dark:text-blue-200">
                  {feedback}
                </div>
              )}

              <div className="grid gap-5 md:grid-cols-2">
                {/* Manual Balance Adjustment */}
                <form
                  onSubmit={handleAdjustBalance}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-4 space-y-3"
                >
                  <h4 className="text-xs font-bold text-[#0F294A] dark:text-white">
                    Penyesuaian Saldo Manual (Tercatat Audit)
                  </h4>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={adjWallet}
                      onChange={(e) => setAdjWallet(e.target.value as 'MAIN' | 'RESERVE')}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 text-xs font-semibold"
                    >
                      <option value="MAIN">Rol Utama ({auditData.store.roll_balance})</option>
                      <option value="RESERVE">
                        Rol Cadangan ({auditData.store.reserve_roll_balance})
                      </option>
                    </select>
                    <input
                      type="number"
                      value={adjAmount}
                      onChange={(e) => setAdjAmount(e.target.value)}
                      placeholder="+50 atau -10"
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <input
                    type="text"
                    required
                    value={adjNote}
                    onChange={(e) => setAdjNote(e.target.value)}
                    placeholder="Catatan audit wajib (misal: Kompensasi kendala teknis)"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full rounded-lg bg-[#0F294A] dark:bg-[#1D4ED8] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] dark:hover:bg-blue-600"
                  >
                    Terapkan Penyesuaian Saldo
                  </button>
                </form>

                {/* Status, Password Reset & Force Logout */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-4 space-y-3">
                  <h4 className="text-xs font-bold text-[#0F294A] dark:text-white">
                    Kontrol Keamanan &amp; Sesi
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {(['ACTIVE', 'SUSPENDED', 'ARCHIVED'] as StoreStatus[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={busy || auditData.store.status === st}
                        onClick={() => handleChangeStatus(st)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold border transition-colors ${
                          auditData.store.status === st
                            ? 'bg-[#0F294A] dark:bg-[#1D4ED8] text-white border-[#0F294A] dark:border-[#1D4ED8]'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {st === 'ACTIVE'
                          ? 'Aktifkan'
                          : st === 'SUSPENDED'
                            ? 'Tangguhkan'
                            : 'Arsipkan'}
                      </button>
                    ))}
                  </div>

                  <div className="flex gap-2 pt-1">
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Password baru admin toko..."
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleResetPassword}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Reset Password
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRevokeSessions}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-[#DC2626] dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Cabut Semua Sesi Perangkat (Force Logout)
                  </button>
                </div>
              </div>

              {/* Cashiers & Users */}
              <div>
                <h4 className="text-xs font-bold text-[#0F294A] dark:text-white mb-2">
                  Pengguna &amp; Kasir Terdaftar
                </h4>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2">Nama</th>
                        <th className="px-3 py-2">Peran</th>
                        <th className="px-3 py-2">Email / Kode Kasir</th>
                        <th className="px-3 py-2">Terdaftar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {auditData.users.map((u) => (
                        <tr key={u.user_id}>
                          <td className="px-3 py-2 font-medium">{u.name}</td>
                          <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-400">
                            {u.role}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-400">
                            {u.email || u.cashier_code || '-'}
                          </td>
                          <td className="px-3 py-2 text-slate-500 dark:text-slate-400">
                            {formatWib(u.created_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Store Ledger */}
              <div>
                <h4 className="text-xs font-bold text-[#0F294A] dark:text-white mb-2">
                  Riwayat Mutasi Terbaru
                </h4>
                <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 sticky top-0">
                      <tr>
                        <th className="px-3 py-2">Waktu</th>
                        <th className="px-3 py-2">Dompet</th>
                        <th className="px-3 py-2">Tipe</th>
                        <th className="px-3 py-2 text-right">Jumlah</th>
                        <th className="px-3 py-2 text-right">Akhir</th>
                        <th className="px-3 py-2">Catatan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {auditData.ledger.map((l) => (
                        <tr key={l.ledger_id}>
                          <td className="px-3 py-2 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {formatWib(l.created_at)}
                          </td>
                          <td className="px-3 py-2 font-semibold">{l.wallet_type}</td>
                          <td className="px-3 py-2 font-mono">{l.type}</td>
                          <td
                            className={`px-3 py-2 text-right font-mono font-bold tabular-nums ${
                              l.amount >= 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-[#DC2626] dark:text-red-400'
                            }`}
                          >
                            {l.amount > 0 ? `+${l.amount}` : l.amount}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {l.balance_after}
                          </td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{l.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
