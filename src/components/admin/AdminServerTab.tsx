import { useCallback, useEffect, useState } from 'react';
import { Download, Play, QrCode, Save, Server, Upload } from 'lucide-react';
import type {
  AdminAuditLogRecord,
  MaintenanceReport,
  SystemSettingsMap,
} from '../../types.ts';
import { appUrl } from '../../lib/url.ts';
import { formatWib } from '../Formatters.tsx';

interface HostingFileEntry {
  path: string;
  description: string;
  content: string;
}

interface ServerHealthPayload {
  utc_time: string;
  wib_time: string;
  node_version: string;
  uptime_seconds: number;
  memory_rss_mb: number;
  storage: {
    db_size_kb: number;
    uploads_size_kb: number;
    uploads_file_count: number;
  };
  table_counts: Record<string, number>;
  php_target_spec: {
    php_min: string;
    mysql_engine: string;
    cron_schedule: string;
  };
  php_bundle_files: HostingFileEntry[];
  audit_logs: AdminAuditLogRecord[];
}

interface AdminServerTabProps {
  token: string;
  onAuthError: () => void;
}

export function AdminServerTab({ token, onAuthError }: AdminServerTabProps) {
  const [settings, setSettings] = useState<SystemSettingsMap | null>(null);
  const [health, setHealth] = useState<ServerHealthPayload | null>(null);
  const [selectedPhpFile, setSelectedPhpFile] = useState<string>('database/schema.sql');
  const [cronReport, setCronReport] = useState<MaintenanceReport | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingFallbackQris, setUploadingFallbackQris] = useState(false);
  const [runningCron, setRunningCron] = useState(false);
  const [feedback, setFeedback] = useState('');

  const loadAll = useCallback(async () => {
    const [sRes, hRes] = await Promise.all([
      fetch(appUrl('/api/admin/settings'), { headers: { Authorization: `Bearer ${token}` } }),
      fetch(appUrl('/api/admin/server/health'), { headers: { Authorization: `Bearer ${token}` } }),
    ]);
    if (sRes.status === 401 || hRes.status === 401) {
      onAuthError();
      return;
    }
    if (sRes.ok) {
      const sd = await sRes.json();
      setSettings(sd.settings);
    }
    if (hRes.ok) {
      setHealth(await hRes.json());
    }
  }, [token, onAuthError]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleUploadFallbackQris(file: File | null) {
    if (!file || !settings) return;
    setUploadingFallbackQris(true);
    setFeedback('');
    try {
      const fd = new FormData();
      fd.append('qris_file', file);
      const res = await fetch(appUrl('/api/admin/products/upload-qris'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const d = await res.json();
      if (!res.ok || !d.path) {
        setFeedback(d.error || 'Gagal mengunggah gambar QRIS Fallback pusat.');
        return;
      }
      const nextSettings: SystemSettingsMap = {
        ...settings,
        fallback_qris_image: d.path,
      };
      setSettings(nextSettings);
      const saveRes = await fetch(appUrl('/api/admin/settings'), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ settings: nextSettings }),
      });
      if (saveRes.ok) {
        setFeedback('Gambar QRIS Fallback pusat berhasil diunggah dan disimpan.');
        loadAll();
      } else {
        setFeedback('Gambar terunggah, klik Simpan Pengaturan untuk menerapkan.');
      }
    } finally {
      setUploadingFallbackQris(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setFeedback('');
    try {
      const res = await fetch(appUrl('/api/admin/settings'), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ settings }),
      });
      if (res.ok) {
        setFeedback('Konfigurasi kebijakan server berhasil disimpan.');
        loadAll();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleRunCron() {
    setRunningCron(true);
    setFeedback('');
    try {
      const res = await fetch(appUrl('/api/admin/server/run-cron'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const d = await res.json();
      if (res.ok) {
        setCronReport(d.report);
        loadAll();
      }
    } finally {
      setRunningCron(false);
    }
  }

  async function downloadProtectedFile(endpoint: string, filename: string) {
    const res = await fetch(appUrl(endpoint), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!settings || !health) {
    return <div className="h-64 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />;
  }

  const activeFile =
    health.php_bundle_files.find((f) => f.path === selectedPhpFile) ||
    health.php_bundle_files[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0F294A] dark:text-white">
            Pengaturan Kebijakan &amp; Server Profesional
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Atur kebijakan Dual-Wallet, retensi jangka panjang, jalankan Cron Maintenance, backup SQL, serta ekspor paket PHP 8.2+ &amp; MySQL.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              downloadProtectedFile(
                '/api/admin/server/backup.sql.gz',
                `roll_backup_${health.utc_time.slice(0, 10)}.sql.gz`
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-[#0F294A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            Backup DB (.sql.gz)
          </button>
          <button
            type="button"
            onClick={() =>
              downloadProtectedFile(
                '/api/admin/server/php-bundle.tar.gz',
                'serverol-php-mysql.tar.gz'
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] dark:hover:bg-blue-600"
          >
            <Download className="h-3.5 w-3.5" />
            Paket PHP + MySQL (.tar.gz)
          </button>
        </div>
      </div>

      {feedback && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {/* Server Health & Cron Runner */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-[#1D4ED8] dark:text-blue-400" />
              <h3 className="text-sm font-bold text-[#0F294A] dark:text-white">
                Kesehatan Server &amp; Zona Waktu
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              {health.wib_time}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 p-3">
              <p className="text-slate-500 dark:text-slate-400">Database UTC</p>
              <p className="font-mono font-bold text-[#0F294A] dark:text-white mt-0.5">
                {health.utc_time.slice(0, 19).replace('T', ' ')}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 p-3">
              <p className="text-slate-500 dark:text-slate-400">Ukuran DB / Uploads</p>
              <p className="font-mono font-bold text-[#0F294A] dark:text-white mt-0.5 tabular-nums">
                {health.storage.db_size_kb} KB / {health.storage.uploads_size_kb} KB
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 p-3">
              <p className="text-slate-500 dark:text-slate-400">Target Produksi</p>
              <p className="font-semibold text-[#0F294A] dark:text-white mt-0.5">
                PHP 8.2+ · InnoDB
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 p-3">
              <p className="text-slate-500 dark:text-slate-400">Total Toko / Order</p>
              <p className="font-mono font-bold text-[#0F294A] dark:text-white mt-0.5 tabular-nums">
                {health.table_counts.stores} / {health.table_counts.roll_orders}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 p-3">
              <p className="text-slate-500 dark:text-slate-400">Baris Ledger / Arsip</p>
              <p className="font-mono font-bold text-[#0F294A] dark:text-white mt-0.5 tabular-nums">
                {health.table_counts.roll_ledger} / {health.table_counts.roll_monthly_summaries}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 p-3">
              <p className="text-slate-500 dark:text-slate-400">Memori Proses</p>
              <p className="font-mono font-bold text-[#0F294A] dark:text-white mt-0.5 tabular-nums">
                {health.memory_rss_mb} MB
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 flex flex-col justify-between">
          <div className="space-y-1.5">
            <h3 className="text-sm font-bold text-[#0F294A] dark:text-white">
              Scheduler Cron Maintenance (02:00 WIB)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Menjalankan reset 3 bulanan Rol Cadangan, merangkum ledger &gt; 180 hari ke arsip bulanan, mengarsipkan toko berbayar pasif &gt; 365 hari, serta membersihkan akun gratis pasif (maks 100/batch).
            </p>
          </div>

          {cronReport && (
            <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 p-3 text-[11px] font-mono text-[#0F294A] dark:text-blue-200 space-y-0.5">
              <p>Eksekusi: {cronReport.executed_at_wib}</p>
              <p>
                Reset Cadangan: {cronReport.reserve_resets_count} · Arsip Ledger:{' '}
                {cronReport.ledger_rows_archived}
              </p>
              <p>
                Toko Berbayar Diarsip: {cronReport.paid_stores_archived} · Akun Gratis Dihapus:{' '}
                {cronReport.free_stores_deleted}
              </p>
            </div>
          )}

          <button
            type="button"
            disabled={runningCron}
            onClick={handleRunCron}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#DC2626] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#E11D48] disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {runningCron ? 'Menjalankan Siklus Maintenance...' : 'Jalankan Siklus Maintenance Sekarang'}
          </button>
        </div>
      </div>

      {/* Policy Settings Form */}
      <form
        onSubmit={handleSaveSettings}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-[#0F294A] dark:text-white">
            Konfigurasi Kebijakan Sistem &amp; Parameter Rol
          </h3>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] dark:hover:bg-blue-600"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>

        {/* QRIS Fallback Pusat */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 p-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="h-24 w-24 shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden p-1.5">
              {settings.fallback_qris_image ? (
                <img
                  src={appUrl(settings.fallback_qris_image)}
                  alt="QRIS Fallback Pusat"
                  className="h-full w-full object-contain"
                />
              ) : (
                <QrCode className="h-8 w-8 text-slate-400" />
              )}
            </div>
            <div className="flex-1 space-y-2.5 text-xs min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-[#0F294A] dark:text-white flex items-center gap-1.5">
                    <QrCode className="h-3.5 w-3.5 text-[#1D4ED8] dark:text-blue-400" />
                    QRIS Fallback Pusat (Default Semua Produk)
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Dipakai otomatis saat checkout untuk produk yang tidak memasang QRIS khusus per produk.
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors active:scale-95 whitespace-nowrap">
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingFallbackQris ? 'Mengunggah...' : 'Upload QRIS Fallback'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    disabled={uploadingFallbackQris}
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      e.target.value = '';
                      handleUploadFallbackQris(file);
                    }}
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Nama Merchant QRIS Fallback
                  </label>
                  <input
                    type="text"
                    value={settings.fallback_qris_merchant}
                    onChange={(e) =>
                      setSettings({ ...settings, fallback_qris_merchant: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Path Gambar Aktif
                  </label>
                  <input
                    type="text"
                    value={settings.fallback_qris_image}
                    onChange={(e) =>
                      setSettings({ ...settings, fallback_qris_image: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 font-mono text-xs"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          {(
            [
              ['instant_welcome_rolls', 'Rol Awal Instan'],
              ['verified_bonus_rolls', 'Bonus Verifikasi OTP'],
              ['reserve_rolls_amount', 'Rol Cadangan Periodik'],
              ['reserve_cycle_months', 'Siklus Cadangan (Bulan)'],
              ['passive_retention_days', 'Batas Pasif Retensi (Hari)'],
              ['ledger_retention_days', 'Arsip Ledger (Hari)'],
              ['max_offline_rolls', 'Batas Offline Maksimal'],
              ['whatsapp_admin_number', 'WhatsApp CS Admin'],
              ['unique_code_min', 'Kode Unik Min'],
              ['unique_code_max', 'Kode Unik Maks'],
              ['client_api_key', 'Client API Key'],
            ] as [keyof SystemSettingsMap, string][]
          ).map(([key, label]) => (
            <div key={key}>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {label}
              </label>
              <input
                type="text"
                value={settings[key]}
                onChange={(e) => setSettings({ ...settings, [key]: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 font-mono text-xs"
              />
            </div>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-3 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
              URL Hosting Produksi
            </label>
            <input
              type="text"
              value={settings.hosting_base_url || ''}
              onChange={(e) =>
                setSettings({ ...settings, hosting_base_url: e.target.value })
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Allowed CORS Origins
            </label>
            <input
              type="text"
              value={settings.allowed_cors_origins}
              onChange={(e) =>
                setSettings({ ...settings, allowed_cors_origins: e.target.value })
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div className="flex items-end pb-1">
            <label className="inline-flex items-center gap-2 font-semibold text-[#DC2626] dark:text-red-400">
              <input
                type="checkbox"
                checked={settings.maintenance_mode === '1'}
                onChange={(e) =>
                  setSettings({ ...settings, maintenance_mode: e.target.checked ? '1' : '0' })
                }
              />
              Aktifkan Maintenance Mode (Hentikan Checkout Storefront Sementara)
            </label>
          </div>
        </div>
      </form>

      {/* PHP 8.2+ & MySQL InnoDB Hosting Bundle Inspector */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#0F294A] dark:text-white">
              Arsitektur Kode Hosting PHP 8.2+ (PDO) &amp; MySQL (InnoDB)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Inspeksi langsung struktur file produksi untuk shared hosting, atau unduh seluruh arsip via tombol Paket PHP + MySQL di atas.
            </p>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-4 space-y-1 max-h-80 overflow-y-auto pr-1">
            {health.php_bundle_files.map((f) => (
              <button
                key={f.path}
                type="button"
                onClick={() => setSelectedPhpFile(f.path)}
                className={`w-full text-left rounded-lg border px-3 py-2 transition-colors ${
                  activeFile?.path === f.path
                    ? 'border-[#1D4ED8] bg-blue-50 dark:bg-blue-950/50 text-[#0F294A] dark:text-white'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <p className="font-mono text-xs font-bold truncate">{f.path}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {f.description}
                </p>
              </button>
            ))}
          </div>
          <div className="lg:col-span-8">
            <pre className="h-80 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-slate-100">
              {activeFile?.content}
            </pre>
          </div>
        </div>
      </div>

      {/* Audit Logs */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <h3 className="text-sm font-bold text-[#0F294A] dark:text-white">
          Log Audit Admin (admin_audit_logs)
        </h3>
        <div className="max-h-64 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 sticky top-0 bg-white dark:bg-slate-900">
              <tr>
                <th className="py-2 pr-3 font-semibold">Waktu (WIB)</th>
                <th className="py-2 pr-3 font-semibold">Aksi</th>
                <th className="py-2 pr-3 font-semibold">Target</th>
                <th className="py-2 pr-3 font-semibold">Detail</th>
                <th className="py-2 font-semibold text-right">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {health.audit_logs.map((log) => (
                <tr key={log.log_id}>
                  <td className="py-2 pr-3 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {formatWib(log.created_at)}
                  </td>
                  <td className="py-2 pr-3 font-mono font-semibold text-[#0F294A] dark:text-blue-300">
                    {log.action_type}
                  </td>
                  <td className="py-2 pr-3 font-mono text-slate-700 dark:text-slate-200">
                    {log.target_ref}
                  </td>
                  <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">{log.detail}</td>
                  <td className="py-2 text-right font-mono text-slate-400 dark:text-slate-500">
                    {log.ip_address || '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
