import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Download, MessageCircle, RefreshCw } from 'lucide-react';
import type { AnalyticsDashboardData, StoreRecord } from '../../types.ts';
import { appUrl } from '../../lib/url.ts';
import { daysSince, daysUntil, formatIdr, formatNumber, formatWib } from '../Formatters.tsx';
import { RollLogo } from '../RollLogo.tsx';

type HealthFilter = 'ALL' | 'LOW' | 'RESERVE' | 'PASSIVE_30' | 'ARCHIVE_SOON';
type ChartMetric = 'USAGE' | 'REGISTRATIONS' | 'REVENUE';

interface AdminAnalyticsTabProps {
  token: string;
  onAuthError: () => void;
  onOpenPendingOrders?: () => void;
}

export function AdminAnalyticsTab({
  token,
  onAuthError,
  onOpenPendingOrders,
}: AdminAnalyticsTabProps) {
  const [data, setData] = useState<AnalyticsDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [healthFilter, setHealthFilter] = useState<HealthFilter>('ALL');
  const [chartMetric, setChartMetric] = useState<ChartMetric>('USAGE');
  const [ledgerTab, setLedgerTab] = useState<'DETAIL' | 'ARCHIVE'>('DETAIL');

  const fetchAnalytics = useCallback(async () => {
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
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, [token, onAuthError]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  async function handleExportCsv() {
    const res = await fetch(appUrl('/api/admin/ledger/export.csv'), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `roll_ledger_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
      </div>
    );
  }

  if (!data) return null;

  const filteredStores = data.stores.filter((s: StoreRecord) => {
    const idleDays = daysSince(s.last_usage_at || s.last_activity_at);
    if (healthFilter === 'LOW') return s.status === 'ACTIVE' && s.roll_balance < 15;
    if (healthFilter === 'RESERVE') return s.status === 'ACTIVE' && s.roll_balance === 0;
    if (healthFilter === 'PASSIVE_30') return s.status === 'ACTIVE' && idleDays >= 30;
    if (healthFilter === 'ARCHIVE_SOON') return s.status === 'ACTIVE' && idleDays >= 330;
    return true;
  });

  const maxChartVal = Math.max(
    1,
    ...data.trends.map((t) => {
      if (chartMetric === 'USAGE') return Math.max(t.main_used, t.reserve_used, 10);
      if (chartMetric === 'REGISTRATIONS') return Math.max(t.new_stores, 1);
      return Math.max(t.revenue_idr, 10000);
    })
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0F294A] dark:text-white">
            Dashboard Analitik &amp; Buku Besar
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ringkasan operasional Dual-Wallet, kesehatan toko, dan arus kas QRIS (Waktu WIB).
          </p>
        </div>
        <button
          type="button"
          onClick={fetchAnalytics}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Muat Ulang Data
        </button>
      </div>

      {/* 7 KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Pendapatan QRIS Disetujui</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#0F294A] dark:text-white tabular-nums">
            {formatIdr(data.kpis.approved_revenue)}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenPendingOrders}
          className={`group text-left w-full rounded-xl border p-4 transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:shadow-md active:scale-[0.98] cursor-pointer ${
            data.kpis.pending_orders_count > 0
              ? 'border-[#DC2626] bg-red-50/50 dark:bg-red-950/30 hover:bg-red-50 dark:hover:bg-red-950/50'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#1D4ED8]/50'
          }`}
          title="Klik untuk melihat data Order Pending"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">Order Pending</p>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#DC2626] dark:text-red-400 group-hover:translate-x-0.5 transition-transform">
              Lihat Data
              <ArrowRight className="h-3 w-3" />
            </span>
          </div>
          <p className="mt-1 font-mono text-xl font-bold text-[#DC2626] dark:text-red-400 tabular-nums">
            {formatNumber(data.kpis.pending_orders_count)} Order
          </p>
        </button>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Toko Aktif / Terarsip</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#0F294A] dark:text-white tabular-nums">
            {formatNumber(data.kpis.active_stores_count)}{' '}
            <span className="text-sm font-medium text-slate-400 dark:text-slate-500">
              / {formatNumber(data.kpis.archived_stores_count)} Arsip
            </span>
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Transaksi Hari Ini (UTC)</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#1D4ED8] dark:text-blue-400 tabular-nums">
            {formatNumber(data.kpis.today_tx_count)} Tx
          </p>
        </div>

        <div className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <RollLogo size={36} />
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Total Rol Utama Beredar</p>
              <p className="font-mono text-xl font-bold text-[#0F294A] dark:text-white tabular-nums">
                {formatNumber(data.kpis.total_main_rolls)} Rol
              </p>
            </div>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">Dompet Utama</span>
        </div>

        <div className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <RollLogo size={36} />
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Total Rol Cadangan Aktif (3 Bulanan)
              </p>
              <p className="font-mono text-xl font-bold text-[#1D4ED8] dark:text-blue-400 tabular-nums">
                {formatNumber(data.kpis.total_reserve_rolls)} Rol
              </p>
            </div>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">Dompet Cadangan</span>
        </div>
      </div>

      {/* Interactive Trend Chart */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#0F294A] dark:text-white">
              Grafik Tren 6 Bulan Terakhir
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Menggabungkan buku besar aktif dan rangkuman arsip bulanan.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 text-xs font-semibold">
            {(
              [
                { id: 'USAGE', label: 'Utama vs Cadangan' },
                { id: 'REGISTRATIONS', label: 'Pendaftaran Client' },
                { id: 'REVENUE', label: 'Pendapatan QRIS' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setChartMetric(tab.id)}
                className={`rounded-md px-3 py-1.5 transition-colors whitespace-nowrap ${
                  chartMetric === tab.id
                    ? 'bg-white dark:bg-slate-700 text-[#0F294A] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-6 gap-3 items-end h-48 pt-4 border-t border-slate-100 dark:border-slate-800">
          {data.trends.map((pt) => {
            if (chartMetric === 'USAGE') {
              const hMain = Math.max(6, Math.round((pt.main_used / maxChartVal) * 140));
              const hRes = Math.max(4, Math.round((pt.reserve_used / maxChartVal) * 140));
              return (
                <div key={pt.month} className="flex flex-col items-center gap-2">
                  <div className="flex items-end gap-1.5 h-36">
                    <div
                      className="w-4 sm:w-6 rounded-t bg-[#0F294A] dark:bg-blue-500 transition-all"
                      style={{ height: `${hMain}px` }}
                      title={`Rol Utama: ${pt.main_used}`}
                    />
                    <div
                      className="w-4 sm:w-6 rounded-t bg-[#F59E0B] transition-all"
                      style={{ height: `${hRes}px` }}
                      title={`Rol Cadangan: ${pt.reserve_used}`}
                    />
                  </div>
                  <div className="text-center">
                    <p className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      {pt.month}
                    </p>
                    <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {pt.main_used}/{pt.reserve_used}
                    </p>
                  </div>
                </div>
              );
            }

            const val = chartMetric === 'REGISTRATIONS' ? pt.new_stores : pt.revenue_idr;
            const barH = Math.max(6, Math.round((val / maxChartVal) * 140));
            return (
              <div key={pt.month} className="flex flex-col items-center gap-2">
                <div className="flex items-end h-36">
                  <div
                    className={`w-8 sm:w-10 rounded-t transition-all ${
                      chartMetric === 'REGISTRATIONS' ? 'bg-[#1D4ED8]' : 'bg-[#DC2626]'
                    }`}
                    style={{ height: `${barH}px` }}
                  />
                </div>
                <div className="text-center">
                  <p className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    {pt.month}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {chartMetric === 'REGISTRATIONS'
                      ? `${val} toko`
                      : formatIdr(val)}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Client Health Segmentation */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-[#0F294A] dark:text-white">
            Segmentasi Kesehatan Client
          </h3>
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 text-xs font-semibold">
            {(
              [
                { id: 'ALL', label: 'Semua Toko' },
                { id: 'LOW', label: 'Rol Menipis < 15' },
                { id: 'RESERVE', label: 'Memakai Cadangan' },
                { id: 'PASSIVE_30', label: 'Pasif > 30 Hari' },
                { id: 'ARCHIVE_SOON', label: 'Akan Diarsip > 330 Hari' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setHealthFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 transition-colors whitespace-nowrap ${
                  healthFilter === tab.id
                    ? 'bg-white dark:bg-slate-700 text-[#0F294A] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-2.5 pr-4 font-semibold">Kode</th>
                <th className="py-2.5 pr-4 font-semibold">Nama Toko</th>
                <th className="py-2.5 pr-4 font-semibold text-right">Rol Utama</th>
                <th className="py-2.5 pr-4 font-semibold text-right">Cadangan</th>
                <th className="py-2.5 pr-4 font-semibold">Pasif</th>
                <th className="py-2.5 pr-4 font-semibold">Status</th>
                <th className="py-2.5 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredStores.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    Tidak ada toko dalam segmen ini.
                  </td>
                </tr>
              ) : (
                filteredStores.map((st) => {
                  const idle = daysSince(st.last_usage_at || st.last_activity_at);
                  const waText = encodeURIComponent(
                    `Halo pemilik ${st.store_name} (${st.store_code}), sisa Rol Utama Anda saat ini ${st.roll_balance} rol dan Rol Cadangan ${st.reserve_roll_balance} rol. Segera isi ulang via Storefront QRIS agar operasional kasir tetap lancar.`
                  );
                  return (
                    <tr key={st.store_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="py-2.5 pr-4 font-mono font-semibold text-[#0F294A] dark:text-blue-300">
                        {st.store_code}
                      </td>
                      <td className="py-2.5 pr-4 font-medium text-slate-800 dark:text-slate-100">
                        {st.store_name}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono font-bold tabular-nums">
                        {formatNumber(st.roll_balance)}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#1D4ED8] dark:text-blue-400">
                        {formatNumber(st.reserve_roll_balance)} ({daysUntil(st.reserve_reset_at)}h)
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {idle} hari
                      </td>
                      <td className="py-2.5 pr-4 font-semibold">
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
                      <td className="py-2.5 text-right">
                        <a
                          href={`https://wa.me/${st.owner_phone}?text=${waText}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold text-[#0F294A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <MessageCircle className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          WhatsApp
                        </a>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Ledger & Monthly Archive Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <RollLogo size={26} />
            <h3 className="text-sm font-bold text-[#0F294A] dark:text-white">
              Buku Besar Mutasi &amp; Arsip Bulanan
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setLedgerTab('DETAIL')}
                className={`rounded-md px-3 py-1 ${
                  ledgerTab === 'DETAIL'
                    ? 'bg-white dark:bg-slate-700 text-[#0F294A] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Mutasi Rinci
              </button>
              <button
                type="button"
                onClick={() => setLedgerTab('ARCHIVE')}
                className={`rounded-md px-3 py-1 ${
                  ledgerTab === 'ARCHIVE'
                    ? 'bg-white dark:bg-slate-700 text-[#0F294A] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Arsip Bulanan (&gt;180h)
              </button>
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] dark:hover:bg-blue-600"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        {ledgerTab === 'DETAIL' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Waktu (WIB)</th>
                  <th className="py-2 pr-3 font-semibold">Toko</th>
                  <th className="py-2 pr-3 font-semibold">Dompet</th>
                  <th className="py-2 pr-3 font-semibold">Tipe</th>
                  <th className="py-2 pr-3 font-semibold text-right">Mutasi</th>
                  <th className="py-2 pr-3 font-semibold text-right">Saldo Akhir</th>
                  <th className="py-2 font-semibold">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.recent_ledger.map((row) => (
                  <tr key={row.ledger_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="py-2 pr-3 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatWib(row.created_at)}
                    </td>
                    <td className="py-2 pr-3 font-mono font-semibold text-[#0F294A] dark:text-blue-300">
                      {row.store_code}
                    </td>
                    <td className="py-2 pr-3 font-semibold text-slate-700 dark:text-slate-200">
                      {row.wallet_type}
                    </td>
                    <td className="py-2 pr-3 font-mono text-slate-600 dark:text-slate-400">
                      {row.type}
                    </td>
                    <td
                      className={`py-2 pr-3 text-right font-mono font-bold tabular-nums ${
                        row.amount >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-[#DC2626] dark:text-red-400'
                      }`}
                    >
                      {row.amount > 0 ? `+${row.amount}` : row.amount}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums font-semibold">
                      {formatNumber(row.balance_after)}
                    </td>
                    <td className="py-2 text-slate-600 dark:text-slate-300">{row.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Bulan</th>
                  <th className="py-2 pr-3 font-semibold">Toko</th>
                  <th className="py-2 pr-3 font-semibold text-right">Total Tx</th>
                  <th className="py-2 pr-3 font-semibold text-right">Rol Utama Dipakai</th>
                  <th className="py-2 pr-3 font-semibold text-right">Rol Cadangan Dipakai</th>
                  <th className="py-2 font-semibold text-right">Diarsipkan (WIB)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.monthly_summaries.map((m) => (
                  <tr key={m.summary_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="py-2 pr-3 font-mono font-bold text-[#0F294A] dark:text-blue-300">
                      {m.year_month}
                    </td>
                    <td className="py-2 pr-3 font-medium">
                      <span className="font-mono">{m.store_code}</span> · {m.store_name}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">
                      {formatNumber(m.total_tx_count)}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">
                      {formatNumber(m.main_rolls_used)}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums">
                      {formatNumber(m.reserve_rolls_used)}
                    </td>
                    <td className="py-2 text-right font-mono text-slate-500 dark:text-slate-400">
                      {formatWib(m.archived_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
