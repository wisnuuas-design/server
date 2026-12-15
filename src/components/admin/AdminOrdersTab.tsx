import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  RotateCw,
  Search,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { EnrichedOrder, OrderStatus } from '../../types.ts';
import { appUrl } from '../../lib/url.ts';
import { formatIdr, formatNumber, formatWib } from '../Formatters.tsx';

interface AdminOrdersTabProps {
  token: string;
  onAuthError: () => void;
  initialStatusFilter?: 'ALL' | OrderStatus;
  filterTriggerKey?: number;
}

export function AdminOrdersTab({
  token,
  onAuthError,
  initialStatusFilter = 'ALL',
  filterTriggerKey = 0,
}: AdminOrdersTabProps) {
  const [orders, setOrders] = useState<EnrichedOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | OrderStatus>(initialStatusFilter);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    setStatusFilter(initialStatusFilter);
  }, [initialStatusFilter, filterTriggerKey]);

  const [inspectOrder, setInspectOrder] = useState<EnrichedOrder | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [adminNote, setAdminNote] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(appUrl('/api/admin/orders'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        onAuthError();
        return;
      }
      if (res.ok) {
        const d = await res.json();
        setOrders(d.orders || []);
      }
    } finally {
      setLoading(false);
    }
  }, [token, onAuthError]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  function openInspector(order: EnrichedOrder) {
    setInspectOrder(order);
    setZoom(1);
    setRotation(0);
    setAdminNote(order.admin_note || '');
    setActionError('');
  }

  async function handleApprove() {
    if (!inspectOrder) return;
    setActionBusy(true);
    setActionError('');
    try {
      const res = await fetch(appUrl(`/api/admin/orders/${inspectOrder.order_id}/approve`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          admin_note: adminNote.trim() || `Mutasi QRIS cocok kode unik ${inspectOrder.unique_code}`,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setActionError(d.error || 'Gagal menyetujui order.');
      } else {
        setInspectOrder(null);
        fetchOrders();
      }
    } finally {
      setActionBusy(false);
    }
  }

  async function handleReject() {
    if (!inspectOrder) return;
    if (adminNote.trim().length < 4) {
      setActionError('Masukkan alasan penolakan minimal 4 karakter pada kolom catatan.');
      return;
    }
    setActionBusy(true);
    setActionError('');
    try {
      const res = await fetch(appUrl(`/api/admin/orders/${inspectOrder.order_id}/reject`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ admin_note: adminNote.trim() }),
      });
      const d = await res.json();
      if (!res.ok) {
        setActionError(d.error || 'Gagal menolak order.');
      } else {
        setInspectOrder(null);
        fetchOrders();
      }
    } finally {
      setActionBusy(false);
    }
  }

  const filtered = orders.filter((o) => {
    if (statusFilter !== 'ALL' && o.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return (
        o.order_code.toLowerCase().includes(q) ||
        o.store_code_snapshot.toLowerCase().includes(q) ||
        o.store_name.toLowerCase().includes(q) ||
        String(o.unique_code).includes(q) ||
        String(o.final_amount).includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0F294A] dark:text-white">
            Order Masuk &amp; Verifikasi QRIS
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Inspeksi bukti transfer, kode unik 3 digit, serta deteksi otomatis duplikasi SHA-256 &amp; pHash.
          </p>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 text-xs font-semibold">
          {(['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-md px-3 py-1.5 transition-colors ${
                statusFilter === st
                  ? 'bg-white dark:bg-slate-700 text-[#0F294A] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {st === 'ALL' ? 'Semua' : st}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari order_code, KSR-..., atau kode unik..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 pl-9 pr-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none"
          />
        </div>
      </div>

      {/* Orders Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">Order &amp; Waktu (WIB)</th>
                <th className="px-4 py-3 font-semibold">Toko</th>
                <th className="px-4 py-3 font-semibold">Paket</th>
                <th className="px-4 py-3 font-semibold text-right">Kode Unik</th>
                <th className="px-4 py-3 font-semibold text-right">Total Transfer</th>
                <th className="px-4 py-3 font-semibold">Keamanan Bukti</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    Memuat daftar order...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    Tidak ada order yang sesuai filter.
                  </td>
                </tr>
              ) : (
                filtered.map((ord) => (
                  <tr
                    key={ord.order_id}
                    onClick={() => openInspector(ord)}
                    className={`cursor-pointer transition-colors ${
                      ord.fraud.is_duplicate
                        ? 'bg-red-50/60 dark:bg-red-950/25 hover:bg-red-50 dark:hover:bg-red-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <td className="px-4 py-3">
                      <p className="font-mono font-bold text-[#0F294A] dark:text-blue-300">
                        {ord.order_code}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {formatWib(ord.created_at)}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-800 dark:text-slate-100">
                        {ord.store_name}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {ord.store_code_snapshot}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-800 dark:text-slate-100">
                        {ord.product_name}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {ord.is_unlimited === 1
                          ? `Unlimited (${ord.duration_days || 30} Hari)`
                          : `+${formatNumber(ord.rolls_purchased + ord.bonus_rolls)} Rol`}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-[#DC2626] dark:text-red-400 tabular-nums">
                      +{ord.unique_code}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-[#0F294A] dark:text-white tabular-nums">
                      {formatIdr(ord.final_amount)}
                    </td>
                    <td className="px-4 py-3">
                      {ord.fraud.is_duplicate ? (
                        <div className="inline-flex items-center gap-1.5 font-semibold text-[#DC2626] dark:text-red-400">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span>
                            Duplikat {ord.fraud.similarity_pct}% ({ord.fraud.matched_order_codes[0]})
                          </span>
                        </div>
                      ) : (
                        <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                          Unik / Aman
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-bold">
                      <span
                        className={
                          ord.status === 'APPROVED'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : ord.status === 'REJECTED'
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-amber-700 dark:text-amber-400'
                        }
                      >
                        {ord.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openInspector(ord)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] dark:hover:bg-blue-600"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Inspeksi
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inspection Modal */}
      {inspectOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm animate-backdrop-in">
          <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl animate-modal-in">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-[#0F294A] px-6 py-4 text-white">
              <div>
                <h3 className="text-base font-bold font-mono">{inspectOrder.order_code}</h3>
                <p className="text-xs text-blue-200">
                  {inspectOrder.store_name} ({inspectOrder.store_code_snapshot}) ·{' '}
                  {formatWib(inspectOrder.created_at)}
                </p>
              </div>
              <button
                onClick={() => setInspectOrder(null)}
                className="rounded-lg p-1.5 text-blue-100 hover:bg-white/10"
                aria-label="Tutup inspeksi"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 grid gap-6 md:grid-cols-12">
              {/* Left: Proof Image Viewer with Zoom & Rotate */}
              <div className="md:col-span-7 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Bukti Transfer QRIS
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                      className="rounded-md border border-slate-300 dark:border-slate-700 p-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Perkecil"
                    >
                      <ZoomOut className="h-4 w-4" />
                    </button>
                    <span className="font-mono text-xs text-slate-600 dark:text-slate-300 px-1.5">
                      {Math.round(zoom * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                      className="rounded-md border border-slate-300 dark:border-slate-700 p-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Perbesar"
                    >
                      <ZoomIn className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRotation((r) => (r + 90) % 360)}
                      className="rounded-md border border-slate-300 dark:border-slate-700 p-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Putar 90 derajat"
                    >
                      <RotateCw className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="h-96 overflow-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-900/95 flex items-center justify-center p-4">
                  {inspectOrder.payment_proof_path ? (
                    <img
                      src={appUrl(inspectOrder.payment_proof_path)}
                      alt={`Bukti ${inspectOrder.order_code}`}
                      style={{
                        transform: `scale(${zoom}) rotate(${rotation}deg)`,
                        transition: 'transform 160ms ease',
                      }}
                      className="max-h-80 object-contain rounded"
                    />
                  ) : (
                    <p className="text-xs text-slate-400">
                      File bukti sudah dibersihkan dari disk.
                    </p>
                  )}
                </div>
              </div>

              {/* Right: Breakdown, Fraud Alert, Actions */}
              <div className="md:col-span-5 space-y-4">
                {inspectOrder.fraud.is_duplicate && (
                  <div className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 p-4 text-xs text-red-900 dark:text-red-200 space-y-1">
                    <div className="flex items-center gap-2 font-bold text-[#DC2626] dark:text-red-400">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      Peringatan Duplikat Bukti Bayar
                    </div>
                    <p>
                      Deteksi {inspectOrder.fraud.match_type === 'EXACT_SHA256' ? 'SHA-256 Identik (100%)' : `Perceptual Hash (${inspectOrder.fraud.similarity_pct}% mirip)`} dengan order:{' '}
                      <span className="font-mono font-bold">
                        {inspectOrder.fraud.matched_order_codes.join(', ')}
                      </span>
                      .
                    </p>
                  </div>
                )}

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 p-4 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Paket Dipilih</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {inspectOrder.product_name}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      {inspectOrder.is_unlimited === 1 ? 'Aktivasi Paket' : 'Rol Masuk'}
                    </span>
                    <span className="font-mono font-bold text-[#0F294A] dark:text-blue-300 tabular-nums">
                      {inspectOrder.is_unlimited === 1
                        ? `Unlimited (${inspectOrder.duration_days || 30} Hari)`
                        : `+${formatNumber(inspectOrder.rolls_purchased + inspectOrder.bonus_rolls)} Rol`}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Subtotal</span>
                    <span className="font-mono tabular-nums">{formatIdr(inspectOrder.subtotal)}</span>
                  </div>
                  {inspectOrder.discount_amount > 0 && (
                    <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                      <span>Diskon ({inspectOrder.promo_code})</span>
                      <span className="font-mono tabular-nums">
                        -{formatIdr(inspectOrder.discount_amount)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-[#DC2626] dark:text-red-400 font-semibold">
                    <span>Kode Unik 3 Digit</span>
                    <span className="font-mono tabular-nums">+{inspectOrder.unique_code}</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 dark:border-slate-700 pt-2 text-sm font-bold text-[#0F294A] dark:text-white">
                    <span>Total Transfer Mutasi</span>
                    <span className="font-mono tabular-nums">
                      {formatIdr(inspectOrder.final_amount)}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Catatan Verifikasi / Alasan Penolakan
                  </label>
                  <textarea
                    rows={3}
                    value={adminNote}
                    onChange={(e) => setAdminNote(e.target.value)}
                    disabled={inspectOrder.status !== 'PENDING'}
                    placeholder="Contoh: Mutasi QRIS cocok kode unik, atau Bukti buram/duplikat..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 text-xs focus:border-[#1D4ED8] focus:outline-none disabled:bg-slate-100 dark:disabled:bg-slate-800"
                  />
                </div>

                {actionError && (
                  <p className="text-xs font-medium text-red-600 dark:text-red-400">{actionError}</p>
                )}

                {inspectOrder.status === 'PENDING' ? (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleReject}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs font-semibold text-[#DC2626] dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
                    >
                      <XCircle className="h-4 w-4" />
                      Tolak Order
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleApprove}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-[#1D4ED8] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] dark:hover:bg-blue-600 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {inspectOrder.is_unlimited === 1
                        ? 'Setujui & Aktifkan Unlimited'
                        : 'Setujui & Kirim Rol'}
                    </button>
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-300">
                    Order berstatus <strong>{inspectOrder.status}</strong> pada{' '}
                    {formatWib(inspectOrder.approved_at)}.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
