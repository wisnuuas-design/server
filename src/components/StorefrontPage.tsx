import { Suspense, lazy, useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  WifiOff,
} from 'lucide-react';
import type { ThemeMode } from '../App.tsx';
import type { RollProductRecord } from '../types.ts';
import { appUrl } from '../lib/url.ts';
import { daysUntil, formatIdr, formatNumber } from './Formatters.tsx';
import { RollLogo } from './RollLogo.tsx';

const loadCheckoutModal = () =>
  import('./CheckoutModal.tsx').then((m) => ({ default: m.CheckoutModal }));
const loadTrackOrderModal = () =>
  import('./TrackOrderModal.tsx').then((m) => ({ default: m.TrackOrderModal }));

const CheckoutModal = lazy(loadCheckoutModal);
const TrackOrderModal = lazy(loadTrackOrderModal);

const BOOTSTRAP_CACHE_KEY = 'roll_storefront_bootstrap_v1';

function readCachedBootstrap(): StorefrontBootstrap | null {
  try {
    const raw = sessionStorage.getItem(BOOTSTRAP_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StorefrontBootstrap;
    if (parsed && Array.isArray(parsed.products)) return parsed;
  } catch {
    // Ignore storage read errors
  }
  return null;
}

interface StorefrontBootstrap {
  products: RollProductRecord[];
  policy: {
    instant_welcome_rolls: number;
    verified_bonus_rolls: number;
    reserve_rolls_amount: number;
    reserve_cycle_months: number;
  };
  whatsapp_admin_number: string;
  fallback_qris_image: string;
  fallback_qris_merchant: string;
  maintenance_mode: boolean;
  server_time_wib: string;
}

interface CheckedStoreResult {
  store_code: string;
  masked_name: string;
  is_verified: boolean;
  roll_balance: number;
  reserve_roll_balance: number;
  total_available: number;
  reserve_reset_at: string;
  reserve_reset_wib: string;
  unlimited_active?: boolean;
  unlimited_until?: string | null;
  unlimited_until_wib?: string | null;
  status: string;
}

interface StorefrontPageProps {
  onOpenAdmin: () => void;
  onPrefetchAdmin?: () => void;
  isAdminAuthed: boolean;
  theme?: ThemeMode;
  onChangeTheme?: (theme: ThemeMode) => void;
}

export function StorefrontPage({
  onOpenAdmin,
  onPrefetchAdmin,
  isAdminAuthed,
  theme = 'light',
  onChangeTheme,
}: StorefrontPageProps) {
  const [data, setData] = useState<StorefrontBootstrap | null>(() => readCachedBootstrap());
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const [lookupCode, setLookupCode] = useState('KSR-4821');
  const [lookupResult, setLookupResult] = useState<CheckedStoreResult | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);

  const [selectedProduct, setSelectedProduct] = useState<RollProductRecord | null>(null);
  const [showTrackModal, setShowTrackModal] = useState(false);
  const [catalogTab, setCatalogTab] = useState<'all' | 'regular' | 'unlimited'>('all');

  useEffect(() => {
    let active = true;
    fetch(appUrl('/api/storefront/bootstrap'))
      .then((r) => r.json())
      .then((d: StorefrontBootstrap) => {
        if (!active) return;
        setData(d);
        try {
          sessionStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(d));
        } catch {
          // Ignore cache write errors
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function handleLookupStore(e?: React.FormEvent, overrideCode?: string) {
    if (e) e.preventDefault();
    const target = (overrideCode || lookupCode).trim().toUpperCase();
    if (!target) return;
    setLookupCode(target);
    setLookupLoading(true);
    setLookupError('');
    try {
      const res = await fetch(
        appUrl(`/api/storefront/store-check?code=${encodeURIComponent(target)}`)
      );
      const json = await res.json();
      if (!res.ok) {
        setLookupError(json.error || 'Kode toko tidak ditemukan.');
        setLookupResult(null);
      } else {
        setLookupResult(json);
      }
    } catch {
      setLookupError('Gagal memeriksa saldo toko.');
    } finally {
      setLookupLoading(false);
    }
  }

  useEffect(() => {
    handleLookupStore(undefined, 'KSR-4821');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const policy = data?.policy || {
    instant_welcome_rolls: 15,
    verified_bonus_rolls: 35,
    reserve_rolls_amount: 30,
    reserve_cycle_months: 3,
  };
  const totalWelcome = policy.instant_welcome_rolls + policy.verified_bonus_rolls;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-3.5">
          <a
            href="#top"
            className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-[#0F294A] dark:text-white whitespace-nowrap shrink-0"
          >
            <RollLogo size={34} />
            <span>Roll Server</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-semibold text-slate-600 dark:text-slate-300">
            <a
              href="#paket-rol"
              onClick={() => setCatalogTab('all')}
              className="hover:text-[#0F294A] dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Isi Ulang Rol
            </a>
            <a
              href="#paket-unlimited"
              onClick={() => setCatalogTab('all')}
              className="hover:text-[#0F294A] dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Paket Unlimited
            </a>
            <a
              href="#skema"
              className="hover:text-[#0F294A] dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Skema Rol
            </a>
            <button
              type="button"
              onClick={() => setShowTrackModal(true)}
              onMouseEnter={() => void loadTrackOrderModal()}
              className="hover:text-[#0F294A] dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Cek Status Pesanan
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            {onChangeTheme && (
              <button
                type="button"
                onClick={() => onChangeTheme(theme === 'dark' ? 'light' : 'dark')}
                title={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
                aria-label={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-all duration-150 active:scale-95 whitespace-nowrap shrink-0"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="h-3.5 w-3.5 text-amber-400" />
                    <span className="hidden sm:inline">Terang</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5 text-[#0F294A]" />
                    <span className="hidden sm:inline">Gelap</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onOpenAdmin}
              onMouseEnter={onPrefetchAdmin}
              onFocus={onPrefetchAdmin}
              className="rounded-lg bg-[#0F294A] dark:bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] dark:hover:bg-blue-600 transition-all duration-150 active:scale-95 whitespace-nowrap shrink-0"
            >
              {isAdminAuthed ? 'Command Center' : 'Admin'}
            </button>
          </div>
        </div>
      </header>

      {data?.maintenance_mode && (
        <div className="bg-[#DC2626] px-4 py-2 text-center text-xs font-semibold text-white">
          Server sedang dalam mode pemeliharaan sementara. Pembelian paket baru ditunda hingga selesai.
        </div>
      )}

      <main id="top" className="flex-1">
        {/* HERO SECTION */}
        <section className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="mx-auto max-w-6xl px-6 py-12 lg:py-16 grid gap-10 lg:grid-cols-12 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <p className="text-xs font-semibold tracking-wide text-[#1D4ED8] dark:text-blue-400">
                  Ekosistem Transaksi POS · Dual-Wallet Otomatis
                </p>
                <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-[#0F294A] dark:text-white leading-[1.12] [text-wrap:balance]">
                  1 Rol Transaksi = 1 Transaksi Berhasil
                </h1>
                <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                  Mulai berjualan langsung dengan{' '}
                  <strong className="text-[#0F294A] dark:text-white">Gratis {totalWelcome} Rol Utama</strong>{' '}
                  ({policy.instant_welcome_rolls} rol aktif instan + {policy.verified_bonus_rolls} rol setelah verifikasi OTP), ditambah{' '}
                  <strong className="text-[#0F294A] dark:text-white">{policy.reserve_rolls_amount} Rol Cadangan</strong>{' '}
                  yang otomatis diisi ulang setiap {policy.reserve_cycle_months} bulan.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <a
                    href="#paket"
                    className="inline-flex items-center gap-2 rounded-lg bg-[#DC2626] px-5 py-3 text-sm font-semibold text-white hover:bg-[#E11D48] transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0"
                  >
                    Beli Paket Rol
                    <ArrowRight className="h-4 w-4" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setShowTrackModal(true)}
                    onMouseEnter={() => void loadTrackOrderModal()}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3 text-sm font-semibold text-[#0F294A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0"
                  >
                    Cek Status Pesanan
                  </button>
                </div>
              </div>

              {/* Interactive Store Lookup Widget */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-[#0F294A] dark:text-white">
                      Cek Saldo Rol Toko (Kode Toko)
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Pantau sisa Rol Utama, Rol Cadangan, dan jadwal reset 3 bulanan.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>Uji cepat:</span>
                    {['KSR-4821', 'KSR-7740', 'KSR-3195'].map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => handleLookupStore(undefined, sample)}
                        className="font-mono font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                </div>

                <form onSubmit={(e) => handleLookupStore(e)} className="flex gap-2">
                  <input
                    type="text"
                    value={lookupCode}
                    onChange={(e) => setLookupCode(e.target.value.toUpperCase())}
                    placeholder="Masukkan Kode Toko, misal KSR-4821"
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 font-mono text-sm text-slate-900 dark:text-slate-100 uppercase focus:border-[#1D4ED8] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={lookupLoading}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0F294A] dark:bg-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] dark:hover:bg-blue-600 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Search className="h-4 w-4" />
                    {lookupLoading ? 'Mengecek...' : 'Cek Saldo'}
                  </button>
                </form>

                {lookupError && (
                  <p className="text-xs font-medium text-red-600 dark:text-red-400">{lookupError}</p>
                )}

                {lookupResult && (
                  <div key={lookupResult.store_code} className="space-y-3 pt-1 animate-panel-in">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <RollLogo size={36} />
                          <div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">Rol Utama</p>
                            <p className="font-mono text-xl font-bold text-[#0F294A] dark:text-white tabular-nums">
                              {formatNumber(lookupResult.roll_balance)}
                            </p>
                          </div>
                        </div>
                        <div className="text-right text-xs">
                          <p className="font-semibold text-slate-800 dark:text-slate-100">{lookupResult.masked_name}</p>
                          <p className="text-slate-500 dark:text-slate-400 font-mono">
                            {lookupResult.store_code} · {lookupResult.is_verified ? 'OTP Terverifikasi' : 'Belum OTP'}
                          </p>
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <RollLogo size={36} />
                          <div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">Rol Cadangan (3 Bln)</p>
                            <p className="font-mono text-xl font-bold text-[#1D4ED8] dark:text-blue-400 tabular-nums">
                              {formatNumber(lookupResult.reserve_roll_balance)}
                            </p>
                          </div>
                        </div>
                        <div className="text-right text-xs text-slate-500 dark:text-slate-400">
                          <p className="font-semibold text-slate-700 dark:text-slate-200">
                            Reset {daysUntil(lookupResult.reserve_reset_at)} hari lagi
                          </p>
                          <p className="tabular-nums">{lookupResult.reserve_reset_wib}</p>
                        </div>
                      </div>
                    </div>

                    {lookupResult.unlimited_active && lookupResult.unlimited_until_wib && (
                      <div className="rounded-xl border border-[#1D4ED8]/30 dark:border-blue-700/60 bg-blue-50/70 dark:bg-blue-950/50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2.5">
                          <RollLogo size={22} />
                          <span className="font-bold text-[#0F294A] dark:text-white">
                            Paket Unlimited Rol Aktif
                          </span>
                          <span className="text-slate-600 dark:text-slate-300">
                            Transaksi kasir tidak memotong saldo rol
                          </span>
                        </div>
                        <span className="font-mono font-semibold text-[#1D4ED8] dark:text-blue-400 tabular-nums">
                          s/d {lookupResult.unlimited_until_wib} ({daysUntil(lookupResult.unlimited_until || '')} hari lagi)
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Hero Photo */}
            <div className="lg:col-span-5 flex">
              <div className="relative w-full overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#0F294A] min-h-[320px]">
                {!heroImgFailed ? (
                  <img
                    src={appUrl('/src/assets/images/hero_pos_1797257794691.jpg')}
                    alt="Terminal POS di meja kasir modern"
                    referrerPolicy="no-referrer"
                    fetchPriority="high"
                    decoding="async"
                    onError={() => setHeroImgFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center text-white">
                    <RollLogo size={72} />
                    <p className="mt-4 text-lg font-bold">Roll Server</p>
                    <p className="text-xs text-blue-200 mt-1">
                      Sinkronisasi Transaksi Real-Time &amp; Offline HMAC
                    </p>
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0F294A]/90 via-[#0F294A]/50 to-transparent p-5 text-white">
                  <div className="flex items-center gap-3">
                    <RollLogo size={34} />
                    <div>
                      <p className="text-sm font-bold">Arsitektur Siap Skala Massal</p>
                      <p className="text-xs text-blue-100">
                        Waktu UTC Konsisten · Zero-Polling Delta Sync · Audit Ledger Permanen
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* BENTO GRID SKEMA & KEUNGGULAN */}
        <section id="skema" className="mx-auto max-w-6xl px-6 py-14 space-y-8">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F294A] dark:text-white">
              Arsitektur Dual-Wallet &amp; Ketahanan Operasional
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300">
              Dirancang untuk ribuan toko aktif dalam jangka panjang tanpa biaya server membengkak dan tetap aman dari penyalahgunaan kuota.
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-12">
            <div className="md:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400">
                  01. Anti-Abuse Verifikasi Bertahap
                </span>
                <ShieldCheck className="h-5 w-5 text-[#0F294A] dark:text-blue-300" />
              </div>
              <h3 className="text-lg font-bold text-[#0F294A] dark:text-white">
                Gratis {totalWelcome} Rol Utama ({policy.instant_welcome_rolls} Instan +{' '}
                {policy.verified_bonus_rolls} Verifikasi OTP)
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Setiap toko baru langsung menerima {policy.instant_welcome_rolls} Rol Utama saat registrasi agar bisa langsung bertransaksi, lalu {policy.verified_bonus_rolls} Rol tambahan otomatis masuk setelah verifikasi OTP Email/WhatsApp untuk mencegah pembuatan akun palsu massal.
              </p>
            </div>

            <div className="md:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#DC2626] dark:text-red-400">
                  02. Cadangan Otomatis
                </span>
                <Clock className="h-5 w-5 text-[#DC2626] dark:text-red-400" />
              </div>
              <h3 className="text-lg font-bold text-[#0F294A] dark:text-white">
                {policy.reserve_rolls_amount} Rol Cadangan Reset Tiap {policy.reserve_cycle_months} Bulan
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Saat Rol Utama habis (0), transaksi otomatis memotong Rol Cadangan. Setiap {policy.reserve_cycle_months} bulan, saldo cadangan dikembalikan tepat ke {policy.reserve_rolls_amount} rol secara otomatis tanpa akumulasi berlebih.
              </p>
            </div>

            <div className="md:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400">
                  03. Hemat Koneksi Hosting
                </span>
                <CheckCircle2 className="h-5 w-5 text-[#1D4ED8] dark:text-blue-400" />
              </div>
              <h3 className="text-lg font-bold text-[#0F294A] dark:text-white">
                Zero-Polling Event-Driven Delta Sync
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Aplikasi kasir hanya menyinkronkan saldo via <span className="font-mono text-xs">ledger_version</span> saat aplikasi dibuka, selesai top-up, atau tombol refresh ditekan — mencegah lonjakan koneksi database.
              </p>
            </div>

            <div className="md:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#0F294A] dark:text-slate-300">
                  04. Tahan Gangguan Jaringan
                </span>
                <WifiOff className="h-5 w-5 text-[#0F294A] dark:text-slate-300" />
              </div>
              <h3 className="text-lg font-bold text-[#0F294A] dark:text-white">
                Kuota Offline Terkunci Saldo &amp; Tanda Tangan HMAC-SHA256
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Jika jaringan terputus atau timeout lebih dari 3 detik, kasir tetap dapat mencatat transaksi ke antrean lokal sesuai jatah <span className="font-mono text-xs">offline_allowance</span> yang ditandatangani server. Begitu online kembali, seluruh antrean dikirim dalam 1 kali batch sync idempotent.
              </p>
            </div>
          </div>
        </section>

        {/* KATALOG PRODUK ROL DINAMIS (DIPISAH: ISI ULANG ROL vs UNLIMITED) */}
        <section id="paket" className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="mx-auto max-w-6xl px-6 py-14 space-y-10">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-2 max-w-2xl">
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F294A] dark:text-white">
                  Katalog Paket Transaksi
                </h2>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300">
                  Pilih antara paket isi ulang kuota rol permanen atau paket Unlimited berbasis masa aktif. Setiap pembayaran QRIS dilengkapi kode unik 3 digit otomatis.
                </p>
              </div>

              <div
                role="tablist"
                aria-label="Filter kategori paket"
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1"
              >
                {[
                  { id: 'all' as const, label: 'Semua Paket' },
                  { id: 'regular' as const, label: 'Isi Ulang Rol' },
                  { id: 'unlimited' as const, label: 'Paket Unlimited' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={catalogTab === tab.id}
                    onClick={() => setCatalogTab(tab.id)}
                    className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-all duration-150 active:scale-95 whitespace-nowrap shrink-0 ${
                      catalogTab === tab.id
                        ? 'bg-white dark:bg-slate-950 text-[#0F294A] dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#0F294A] dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {!data ? (
              <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-72 animate-pulse rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800"
                  />
                ))}
              </div>
            ) : (
              (() => {
                const regularProducts = data.products.filter((p) => p.is_unlimited !== 1);
                const unlimitedProducts = data.products.filter((p) => p.is_unlimited === 1);
                const showRegular = catalogTab === 'all' || catalogTab === 'regular';
                const showUnlimited = catalogTab === 'all' || catalogTab === 'unlimited';

                return (
                  <div key={catalogTab} className="space-y-12 animate-panel-in">
                    {/* BAGIAN 1: PAKET ISI ULANG ROL */}
                    {showRegular && (
                      <div id="paket-rol" className="space-y-5 scroll-mt-24">
                        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                          <div className="space-y-0.5">
                            <h3 className="text-lg sm:text-xl font-bold text-[#0F294A] dark:text-white">
                              01. Paket Isi Ulang Kuota Rol
                            </h3>
                            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                              Saldo rol permanen tanpa masa hangus · 1 Rol terpakai setiap 1 transaksi berhasil.
                            </p>
                          </div>
                          <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                            {regularProducts.length} Paket Tersedia
                          </span>
                        </div>

                        {regularProducts.length === 0 ? (
                          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                            Belum ada paket isi ulang rol yang aktif saat ini.
                          </div>
                        ) : (
                          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                            {regularProducts.map((product) => {
                              const totalRolls = product.roll_amount + (product.bonus_rolls || 0);
                              const pricePerRoll =
                                totalRolls > 0 ? Math.round(product.price / totalRolls) : product.price;
                              return (
                                <div
                                  key={product.product_id}
                                  className={`flex flex-col justify-between rounded-2xl border p-5 transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:shadow-md dark:hover:shadow-black/30 ${
                                    product.is_featured
                                      ? 'border-[#1D4ED8] bg-blue-50/30 dark:bg-blue-950/30'
                                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60'
                                  }`}
                                >
                                  <div className="space-y-4">
                                    <div className="flex items-start justify-between gap-3">
                                      <div className="flex items-center gap-3">
                                        <RollLogo size={40} />
                                        <div>
                                          <h4 className="text-base font-bold text-[#0F294A] dark:text-white">
                                            {product.name}
                                          </h4>
                                          <p className="text-xs text-slate-500 dark:text-slate-400">
                                            {product.badge_text || 'Isi Ulang Kuota'} ·{' '}
                                            {product.qris_merchant_name || data.fallback_qris_merchant}
                                          </p>
                                        </div>
                                      </div>
                                    </div>

                                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed min-h-[44px]">
                                      {product.subtitle}
                                    </p>

                                    <div className="border-y border-slate-200 dark:border-slate-800 py-3.5 space-y-1.5">
                                      <div className="flex items-baseline justify-between gap-2">
                                        <span className="text-xs text-slate-500 dark:text-slate-400">Kuota Rol</span>
                                        <span className="font-mono text-sm font-bold text-[#0F294A] dark:text-white tabular-nums text-right">
                                          {formatNumber(product.roll_amount)} Rol
                                          {product.bonus_rolls > 0
                                            ? ` + ${formatNumber(product.bonus_rolls)} Bonus`
                                            : ''}
                                        </span>
                                      </div>
                                      <div className="flex items-baseline justify-between gap-2">
                                        <span className="text-xs text-slate-500 dark:text-slate-400">Efektif</span>
                                        <span className="font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                                          {formatIdr(pricePerRoll)} / rol
                                        </span>
                                      </div>
                                      <div className="flex items-baseline justify-between gap-2 pt-0.5">
                                        <span className="text-xs text-slate-500 dark:text-slate-400">Harga</span>
                                        <div className="text-right">
                                          {product.original_price && (
                                            <span className="mr-1.5 font-mono text-[11px] text-slate-400 dark:text-slate-500 line-through tabular-nums">
                                              {formatIdr(product.original_price)}
                                            </span>
                                          )}
                                          <span className="font-mono text-lg font-extrabold text-[#0F294A] dark:text-white tabular-nums">
                                            {formatIdr(product.price)}
                                          </span>
                                        </div>
                                      </div>
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    disabled={data.maintenance_mode}
                                    onClick={() => setSelectedProduct(product)}
                                    onMouseEnter={() => void loadCheckoutModal()}
                                    onFocus={() => void loadCheckoutModal()}
                                    className={`mt-5 w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition-all duration-150 active:scale-[0.98] disabled:opacity-40 whitespace-nowrap ${
                                      product.is_featured
                                        ? 'bg-[#DC2626] hover:bg-[#E11D48]'
                                        : 'bg-[#0F294A] dark:bg-[#1D4ED8] hover:bg-[#1D4ED8] dark:hover:bg-blue-600'
                                    }`}
                                  >
                                    Beli Isi Ulang Rol
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* BAGIAN 2: PAKET UNLIMITED */}
                    {showUnlimited && (
                      <div
                        id="paket-unlimited"
                        className={`space-y-5 scroll-mt-24 ${
                          showRegular ? 'pt-6 border-t border-slate-200 dark:border-slate-800' : ''
                        }`}
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                          <div className="space-y-0.5">
                            <h3 className="text-lg sm:text-xl font-bold text-[#0F294A] dark:text-white">
                              02. Paket Unlimited (Bebas Transaksi Berbasis Durasi)
                            </h3>
                            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                              Transaksi tanpa batas selama masa aktif — saldo Rol Utama dan Rol Cadangan Anda tidak terpotong.
                            </p>
                          </div>
                          <span className="font-mono text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 tabular-nums">
                            {unlimitedProducts.length} Paket Durasi
                          </span>
                        </div>

                        {unlimitedProducts.length === 0 ? (
                          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                            Belum ada paket unlimited yang aktif saat ini.
                          </div>
                        ) : (
                          <div
                            className={`grid gap-6 md:grid-cols-2 ${
                              unlimitedProducts.length <= 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'
                            }`}
                          >
                            {unlimitedProducts.map((product) => {
                              const days = product.duration_days || 30;
                              const durationShort =
                                days >= 365
                                  ? `${Math.round(days / 365)} Tahun`
                                  : `${Math.max(1, Math.round(days / 30))} Bulan`;
                              return (
                                <div
                                  key={product.product_id}
                                  className={`flex flex-col justify-between rounded-2xl border p-5 transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:shadow-md dark:hover:shadow-black/30 ${
                                    product.is_featured
                                      ? 'border-[#0F294A] dark:border-blue-600 bg-[#0F294A] text-white'
                                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-900 dark:text-slate-100'
                                  }`}
                                >
                                  <div className="space-y-4">
                                    <div className="flex items-start justify-between gap-3">
                                      <div className="flex items-center gap-3">
                                        <RollLogo size={40} />
                                        <div>
                                          <h4
                                            className={`text-base font-bold ${
                                              product.is_featured ? 'text-white' : 'text-[#0F294A] dark:text-white'
                                            }`}
                                          >
                                            {product.name}
                                          </h4>
                                          <p
                                            className={`text-xs ${
                                              product.is_featured ? 'text-blue-200' : 'text-slate-500 dark:text-slate-400'
                                            }`}
                                          >
                                            {product.badge_text || 'Bebas Kuota'} ·{' '}
                                            {product.qris_merchant_name || data.fallback_qris_merchant}
                                          </p>
                                        </div>
                                      </div>
                                    </div>

                                    <p
                                      className={`text-sm leading-relaxed min-h-[44px] ${
                                        product.is_featured ? 'text-blue-100' : 'text-slate-600 dark:text-slate-300'
                                      }`}
                                    >
                                      {product.subtitle}
                                    </p>

                                    <div
                                      className={`border-y py-3.5 space-y-1.5 ${
                                        product.is_featured
                                          ? 'border-white/15'
                                          : 'border-slate-200 dark:border-slate-800'
                                      }`}
                                    >
                                      <div className="flex items-baseline justify-between gap-2">
                                        <span
                                          className={`text-xs ${
                                            product.is_featured ? 'text-blue-200' : 'text-slate-500 dark:text-slate-400'
                                          }`}
                                        >
                                          Masa Aktif
                                        </span>
                                        <span
                                          className={`font-mono text-sm font-bold tabular-nums text-right ${
                                            product.is_featured ? 'text-white' : 'text-[#0F294A] dark:text-white'
                                          }`}
                                        >
                                          {durationShort} ({days} Hari)
                                        </span>
                                      </div>
                                      <div className="flex items-baseline justify-between gap-2">
                                        <span
                                          className={`text-xs ${
                                            product.is_featured ? 'text-blue-200' : 'text-slate-500 dark:text-slate-400'
                                          }`}
                                        >
                                          Kuota Transaksi
                                        </span>
                                        <span
                                          className={`font-mono text-xs font-semibold ${
                                            product.is_featured ? 'text-amber-300' : 'text-[#1D4ED8] dark:text-blue-400'
                                          }`}
                                        >
                                          Tanpa Batas
                                        </span>
                                      </div>
                                      <div className="flex items-baseline justify-between gap-2 pt-0.5">
                                        <span
                                          className={`text-xs ${
                                            product.is_featured ? 'text-blue-200' : 'text-slate-500 dark:text-slate-400'
                                          }`}
                                        >
                                          Harga
                                        </span>
                                        <div className="text-right">
                                          {product.original_price && (
                                            <span
                                              className={`mr-1.5 font-mono text-[11px] line-through tabular-nums ${
                                                product.is_featured
                                                  ? 'text-blue-300/70'
                                                  : 'text-slate-400 dark:text-slate-500'
                                              }`}
                                            >
                                              {formatIdr(product.original_price)}
                                            </span>
                                          )}
                                          <span
                                            className={`font-mono text-lg font-extrabold tabular-nums ${
                                              product.is_featured ? 'text-white' : 'text-[#0F294A] dark:text-white'
                                            }`}
                                          >
                                            {formatIdr(product.price)}
                                          </span>
                                        </div>
                                      </div>
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    disabled={data.maintenance_mode}
                                    onClick={() => setSelectedProduct(product)}
                                    onMouseEnter={() => void loadCheckoutModal()}
                                    onFocus={() => void loadCheckoutModal()}
                                    className={`mt-5 w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition-all duration-150 active:scale-[0.98] disabled:opacity-40 whitespace-nowrap ${
                                      product.is_featured
                                        ? 'bg-[#DC2626] hover:bg-[#E11D48]'
                                        : 'bg-[#1D4ED8] hover:bg-[#0F294A] dark:hover:bg-blue-600'
                                    }`}
                                  >
                                    Aktifkan Unlimited
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()
            )}
          </div>
        </section>
      </main>

      {/* QUIET FOOTER */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-6 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2.5">
            <RollLogo size={22} />
            <span className="font-semibold text-[#0F294A] dark:text-white">Roll Server</span>
            <span aria-hidden="true">·</span>
            <span>Standar Waktu WIB (Database UTC)</span>
          </div>
          <div className="flex items-center gap-5">
            <a href="#paket" className="hover:text-[#0F294A] dark:hover:text-white">
              Paket Rol
            </a>
            <button
              type="button"
              onClick={() => setShowTrackModal(true)}
              className="hover:text-[#0F294A] dark:hover:text-white"
            >
              Cek Status Pesanan
            </button>
            <button type="button" onClick={onOpenAdmin} className="hover:text-[#0F294A] dark:hover:text-white">
              Portal Admin
            </button>
          </div>
        </div>
      </footer>

      {selectedProduct && data && (
        <Suspense fallback={null}>
          <CheckoutModal
            product={selectedProduct}
            fallbackQrisImage={data.fallback_qris_image}
            fallbackQrisMerchant={data.fallback_qris_merchant}
            whatsappAdminNumber={data.whatsapp_admin_number}
            initialStoreCode={lookupResult?.store_code || lookupCode}
            onClose={() => setSelectedProduct(null)}
          />
        </Suspense>
      )}

      {showTrackModal && (
        <Suspense fallback={null}>
          <TrackOrderModal onClose={() => setShowTrackModal(false)} />
        </Suspense>
      )}
    </div>
  );
}
