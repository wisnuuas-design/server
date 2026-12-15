import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Play, Terminal } from 'lucide-react';
import { appUrl } from '../../lib/url.ts';

interface ConnectionKitData {
  base_url: string;
  api_base_url: string;
  client_api_key: string;
  policy: {
    instant_welcome_rolls: string;
    verified_bonus_rolls: string;
    reserve_rolls_amount: string;
    reserve_cycle_months: string;
    max_offline_rolls: string;
  };
  snippets: {
    js: string;
    kotlin: string;
    php: string;
  };
}

interface AdminConnectionTabProps {
  token: string;
  onAuthError: () => void;
}

export function AdminConnectionTab({ token, onAuthError }: AdminConnectionTabProps) {
  const [kit, setKit] = useState<ConnectionKitData | null>(null);
  const [snippetTab, setSnippetTab] = useState<'js' | 'kotlin' | 'php'>('js');
  const [copiedId, setCopiedId] = useState('');

  // Live API Sandbox State
  const [sbStoreName, setSbStoreName] = useState('Kedai Kopi Uji Coba');
  const [sbEmail, setSbEmail] = useState(`uji${Date.now().toString().slice(-4)}@mahika.test`);
  const [sbPassword, setSbPassword] = useState('demo1234');
  const [sbStoreCode, setSbStoreCode] = useState('');
  const [sbOtp, setSbOtp] = useState('');
  const [sbToken, setSbToken] = useState('');
  const [sbLedgerVersion, setSbLedgerVersion] = useState(0);
  const [sbOutput, setSbOutput] = useState<string>('Klik tombol endpoint di kiri untuk menjalankan pengujian langsung ke server...');
  const [sbBusy, setSbBusy] = useState(false);

  const loadKit = useCallback(async () => {
    const res = await fetch(appUrl('/api/admin/connection-kit'), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401 || res.status === 403) {
      onAuthError();
      return;
    }
    if (res.ok) setKit(await res.json());
  }, [token, onAuthError]);

  useEffect(() => {
    loadKit();
  }, [loadKit]);

  function copyText(id: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(''), 1800);
  }

  async function runSandbox(action: 'register' | 'verify' | 'login' | 'sync' | 'consume' | 'batch') {
    setSbBusy(true);
    try {
      let res: Response;
      if (action === 'register') {
        res = await fetch(appUrl('/api/v1/auth/register'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            store_name: sbStoreName,
            owner_phone: '6281234567899',
            email: sbEmail,
            password: sbPassword,
          }),
        });
      } else if (action === 'verify') {
        res = await fetch(appUrl('/api/v1/auth/verify-otp'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ store_code: sbStoreCode, otp: sbOtp }),
        });
      } else if (action === 'login') {
        res = await fetch(appUrl('/api/v1/auth/login'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: sbEmail,
            password: sbPassword,
            device_info: 'Sandbox POS Tester',
          }),
        });
      } else if (action === 'sync') {
        res = await fetch(appUrl(`/api/v1/rolls/sync?v=${sbLedgerVersion}`), {
          headers: { Authorization: `Bearer ${sbToken}` },
        });
      } else if (action === 'consume') {
        res = await fetch(appUrl('/api/v1/rolls/consume'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sbToken}`,
          },
          body: JSON.stringify({
            reference_uuid: `sb-tx-${Date.now()}`,
            note: 'Uji Coba Transaksi POS #1',
          }),
        });
      } else {
        res = await fetch(appUrl('/api/v1/rolls/sync-batch'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sbToken}`,
          },
          body: JSON.stringify({
            transactions: [
              { reference_uuid: `sb-batch-1-${Date.now()}`, note: 'Antrean Offline #1' },
              { reference_uuid: `sb-batch-2-${Date.now()}`, note: 'Antrean Offline #2' },
            ],
          }),
        });
      }

      const json = await res.json();
      setSbOutput(`HTTP ${res.status}\n${JSON.stringify(json, null, 2)}`);

      if (action === 'register' && res.ok) {
        setSbStoreCode(json.store_code);
        setSbOtp(json.sandbox_otp_code || '');
      }
      if (action === 'login' && res.ok) {
        setSbToken(json.token);
        setSbLedgerVersion(json.store?.ledger_version || 1);
      }
      if ((action === 'sync' || action === 'consume' || action === 'batch') && res.ok) {
        if (typeof json.ledger_version === 'number') {
          setSbLedgerVersion(json.ledger_version);
        }
      }
    } catch (err) {
      setSbOutput(`Network Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSbBusy(false);
    }
  }

  if (!kit) {
    return <div className="h-56 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />;
  }

  const totalWelcome =
    Number(kit.policy.instant_welcome_rolls) + Number(kit.policy.verified_bonus_rolls);

  const readyPrompt = `Buatkan modul koneksi Client POS yang terhubung ke Roll Server di:
Base API URL: ${kit.api_base_url}
API Key Header: X-Roll-Key: ${kit.client_api_key}

Aturan Bisnis & UI Wajib:
1. Skema Dual-Wallet: 1 Rol = 1 Transaksi Berhasil.
   - Toko baru mendapat ${totalWelcome} Rol Utama (${kit.policy.instant_welcome_rolls} instan saat /auth/register + ${kit.policy.verified_bonus_rolls} setelah /auth/verify-otp).
   - Ditambah ${kit.policy.reserve_rolls_amount} Rol Cadangan yang otomatis di-reset tiap ${kit.policy.reserve_cycle_months} bulan.
2. Tampilkan Logo Resmi "Rol Transaksi" berbentuk lingkaran kuning emas metalik (#FACC15 -> #F59E0B -> #B45309) dengan cincin #FEF08A dan huruf "R" deep navy pada indikator saldo Rol Utama & Rol Cadangan di POS.
3. Zero-Polling Delta Sync: Panggil GET /rolls/sync?v={ledger_version} hanya saat aplikasi onResume, setelah top-up, atau tombol Refresh (cooldown 5 detik).
4. Ketahanan Offline Terkunci HMAC: Simpan transaksi ke Outbox lokal saat timeout > 3 detik, hanya jika antrean < offline_allowance.max_offline_rolls (maks ${kit.policy.max_offline_rolls}) dan expires_at belum lewat. Kirim ulang via POST /rolls/sync-batch saat online.`;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#0F294A] dark:text-white">
          Koneksi Client POS, Sandbox API &amp; Generator Prompt
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Uji langsung API v1 tanpa session_start(), salin prompt siap pakai, atau injeksikan kode anti-trobel ke aplikasi kasir.
        </p>
      </div>

      {/* Live API Sandbox Tester */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-[#1D4ED8] dark:text-blue-400" />
          <h3 className="text-sm font-bold text-[#0F294A] dark:text-white">
            Live API v1 Sandbox Tester
          </h3>
        </div>

        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-6 space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Nama Toko Uji
                </label>
                <input
                  type="text"
                  value={sbStoreName}
                  onChange={(e) => setSbStoreName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Email Uji
                </label>
                <input
                  type="email"
                  value={sbEmail}
                  onChange={(e) => setSbEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Kode Toko
                </label>
                <input
                  type="text"
                  value={sbStoreCode}
                  onChange={(e) => setSbStoreCode(e.target.value.toUpperCase())}
                  placeholder="Otomatis setelah Register"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Kode OTP
                </label>
                <input
                  type="text"
                  value={sbOtp}
                  onChange={(e) => setSbOtp(e.target.value)}
                  placeholder="Otomatis setelah Register"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                disabled={sbBusy}
                onClick={() => runSandbox('register')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F294A] px-3 py-2 font-semibold text-white hover:bg-[#1D4ED8]"
              >
                <Play className="h-3 w-3" />
                1. Register (+15)
              </button>
              <button
                type="button"
                disabled={sbBusy || !sbStoreCode}
                onClick={() => runSandbox('verify')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-2 font-semibold text-white hover:bg-blue-800 disabled:opacity-40"
              >
                <Play className="h-3 w-3" />
                2. Verify OTP (+35)
              </button>
              <button
                type="button"
                disabled={sbBusy}
                onClick={() => runSandbox('login')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-800 dark:bg-slate-700 px-3 py-2 font-semibold text-white hover:bg-slate-900 dark:hover:bg-slate-600"
              >
                <Play className="h-3 w-3" />
                3. Login Token
              </button>
              <button
                type="button"
                disabled={sbBusy || !sbToken}
                onClick={() => runSandbox('sync')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40"
              >
                4. Delta Sync
              </button>
              <button
                type="button"
                disabled={sbBusy || !sbToken}
                onClick={() => runSandbox('consume')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#DC2626] px-3 py-2 font-semibold text-white hover:bg-[#E11D48] disabled:opacity-40"
              >
                5. Consume (-1)
              </button>
              <button
                type="button"
                disabled={sbBusy || !sbToken}
                onClick={() => runSandbox('batch')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40"
              >
                6. Batch Sync (-2)
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <pre className="h-56 overflow-auto rounded-xl bg-slate-950 border border-slate-800 p-4 font-mono text-[11px] leading-relaxed text-emerald-300">
              {sbOutput}
            </pre>
          </div>
        </div>
      </div>

      {/* Prompt Generator */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#0F294A] dark:text-white">
              Generator Prompt Siap Pakai (Integrasi Client POS)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Otomatis menyisipkan URL server aktif, skema 50+30 rol, logo lingkaran R kuning emas, dan aturan HMAC offline.
            </p>
          </div>
          <button
            type="button"
            onClick={() => copyText('prompt', readyPrompt)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] dark:hover:bg-blue-600 shrink-0"
          >
            {copiedId === 'prompt' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedId === 'prompt' ? 'Prompt Disalin' : 'Salin Prompt'}
          </button>
        </div>
        <pre className="max-h-56 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 font-mono text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
          {readyPrompt}
        </pre>
      </div>

      {/* Plug-and-Play Code Snippets */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 text-xs font-semibold">
            {(
              [
                { id: 'js', label: 'JavaScript / PWA (rollClient.js)' },
                { id: 'kotlin', label: 'Android Kotlin (RollApiService.kt)' },
                { id: 'php', label: 'PHP Client (RollBridge.php)' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSnippetTab(tab.id)}
                className={`rounded-md px-3 py-1.5 transition-colors ${
                  snippetTab === tab.id
                    ? 'bg-white dark:bg-slate-700 text-[#0F294A] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => copyText('snippet', kit.snippets[snippetTab])}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
          >
            {copiedId === 'snippet' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedId === 'snippet' ? 'Kode Disalin' : 'Salin Snippet'}
          </button>
        </div>

        <pre className="max-h-80 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
          {kit.snippets[snippetTab]}
        </pre>
      </div>
    </div>
  );
}
