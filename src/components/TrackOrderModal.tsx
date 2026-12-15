import { useState } from 'react';
import { Search, X } from 'lucide-react';
import { appUrl } from '../lib/url.ts';
import { formatIdr, formatNumber } from './Formatters.tsx';
import { RollLogo } from './RollLogo.tsx';

interface TrackedOrder {
  order_code: string;
  store_code: string;
  masked_store_name: string;
  product_name: string;
  rolls_total: number;
  is_unlimited?: boolean;
  duration_days?: number;
  unique_code: number;
  final_amount: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  admin_note: string | null;
  created_at_wib: string;
  approved_at_wib: string | null;
}

interface TrackOrderModalProps {
  onClose: () => void;
}

export function TrackOrderModal({ onClose }: TrackOrderModalProps) {
  const [query, setQuery] = useState('ORD-261214-3910');
  const [orders, setOrders] = useState<TrackedOrder[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSearch(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(
        appUrl(`/api/storefront/orders/track?q=${encodeURIComponent(query.trim())}`)
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Gagal mencari pesanan.');
      } else {
        setOrders(data.orders || []);
      }
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm animate-backdrop-in">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden animate-modal-in">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-[#0F294A] px-6 py-4 text-white">
          <div className="flex items-center gap-3">
            <RollLogo size={28} />
            <h3 className="text-base font-bold">Cek Status Pesanan Rol</h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-blue-100 hover:bg-white/10"
            aria-label="Tutup pelacakan pesanan"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <form onSubmit={handleSearch} className="flex gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value.toUpperCase())}
              placeholder="Kode Order (ORD-...) atau Kode Toko (KSR-...)"
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-slate-900 dark:text-slate-100 uppercase focus:border-[#1D4ED8] focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg bg-[#DC2626] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#E11D48] whitespace-nowrap shrink-0"
            >
              <Search className="h-4 w-4" />
              {loading ? 'Mencari...' : 'Lacak'}
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span>Contoh:</span>
            {['ORD-261214-3910', 'ORD-261201-8812', 'KSR-4821'].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => setQuery(sample)}
                className="font-mono font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline"
              >
                {sample}
              </button>
            ))}
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-4 py-3 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {orders !== null && orders.length === 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-6 text-center text-sm text-slate-600 dark:text-slate-400">
              Tidak ada pesanan yang cocok dengan pencarian tersebut.
            </div>
          )}

          {orders && orders.length > 0 && (
            <div className="max-h-80 space-y-3 overflow-y-auto pr-1 animate-panel-in">
              {orders.map((ord) => (
                <div
                  key={ord.order_code}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-bold text-[#0F294A] dark:text-white">
                      {ord.order_code}
                    </span>
                    <span
                      className={`text-xs font-bold ${
                        ord.status === 'APPROVED'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : ord.status === 'REJECTED'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {ord.status === 'APPROVED'
                        ? 'DISETUJUI'
                        : ord.status === 'REJECTED'
                          ? 'DITOLAK'
                          : 'MENUNGGU VERIFIKASI'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-2">
                    <span>{ord.masked_store_name}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{ord.store_code}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {ord.product_name} (
                      {ord.is_unlimited
                        ? `Unlimited ${ord.duration_days || 30} Hari`
                        : `+${formatNumber(ord.rolls_total)} Rol`}
                      )
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500 dark:text-slate-400">{ord.created_at_wib}</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                      {formatIdr(ord.final_amount)} (Kode Unik {ord.unique_code})
                    </span>
                  </div>
                  {ord.admin_note && (
                    <p className="text-xs text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3 py-2">
                      Catatan Admin: {ord.admin_note}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
