import { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Image as ImageIcon,
  MessageCircle,
  Search,
  Tag,
  Upload,
  X,
} from 'lucide-react';
import type { RollProductRecord } from '../types.ts';
import { appUrl } from '../lib/url.ts';
import { formatIdr, formatNumber } from './Formatters.tsx';
import { RollLogo } from './RollLogo.tsx';

interface VerifiedStoreInfo {
  store_code: string;
  masked_name: string;
  is_verified: boolean;
  roll_balance: number;
  reserve_roll_balance: number;
  reserve_reset_wib: string;
  unlimited_active?: boolean;
  unlimited_until_wib?: string | null;
  status: string;
}

interface CheckoutReceipt {
  order_code: string;
  store_code: string;
  product_name: string;
  rolls_total: number;
  is_unlimited?: boolean;
  duration_days?: number;
  subtotal: number;
  discount_amount: number;
  unique_code: number;
  final_amount: number;
  status: string;
  qris_image: string;
  qris_merchant_name: string;
  whatsapp_admin_number: string;
  created_at_wib: string;
}

interface CheckoutModalProps {
  product: RollProductRecord;
  fallbackQrisImage: string;
  fallbackQrisMerchant: string;
  whatsappAdminNumber: string;
  initialStoreCode?: string;
  onClose: () => void;
}

export function CheckoutModal({
  product,
  fallbackQrisImage,
  fallbackQrisMerchant,
  whatsappAdminNumber,
  initialStoreCode = '',
  onClose,
}: CheckoutModalProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [storeCode, setStoreCode] = useState(initialStoreCode || 'KSR-4821');
  const [storeInfo, setStoreInfo] = useState<VerifiedStoreInfo | null>(null);
  const [storeError, setStoreError] = useState('');
  const [checkingStore, setCheckingStore] = useState(false);

  const [promoCode, setPromoCode] = useState('');
  const [promoDiscount, setPromoDiscount] = useState(0);
  const [appliedPromo, setAppliedPromo] = useState('');
  const [promoMsg, setPromoMsg] = useState('');
  const [checkingPromo, setCheckingPromo] = useState(false);

  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [receipt, setReceipt] = useState<CheckoutReceipt | null>(null);
  const [copied, setCopied] = useState(false);

  const qrisSrc = appUrl(product.qris_image || fallbackQrisImage);
  const merchantName = product.qris_merchant_name || fallbackQrisMerchant;
  const discountedSubtotal = Math.max(0, product.price - promoDiscount);

  async function handleVerifyStore() {
    setCheckingStore(true);
    setStoreError('');
    try {
      const res = await fetch(
        appUrl(`/api/storefront/store-check?code=${encodeURIComponent(storeCode.trim())}`)
      );
      const data = await res.json();
      if (!res.ok) {
        setStoreError(data.error || 'Kode toko tidak ditemukan.');
        setStoreInfo(null);
      } else {
        setStoreInfo(data);
      }
    } catch {
      setStoreError('Gagal terhubung ke server.');
    } finally {
      setCheckingStore(false);
    }
  }

  async function handleApplyPromo() {
    if (!promoCode.trim()) return;
    setCheckingPromo(true);
    setPromoMsg('');
    try {
      const res = await fetch(appUrl('/api/storefront/validate-promo'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          promo_code: promoCode.trim(),
          product_id: product.product_id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPromoMsg(data.error || 'Kode promo tidak berlaku.');
        setPromoDiscount(0);
        setAppliedPromo('');
      } else {
        setPromoDiscount(data.discount_amount);
        setAppliedPromo(data.code);
        setPromoMsg(`Diskon ${formatIdr(data.discount_amount)} diterapkan.`);
      }
    } catch {
      setPromoMsg('Gagal memvalidasi promo.');
    } finally {
      setCheckingPromo(false);
    }
  }

  function handleFileChange(file: File | null) {
    setSubmitError('');
    if (!file) {
      setProofFile(null);
      setProofPreview(null);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setSubmitError('Ukuran file bukti maksimal 5 MB.');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setSubmitError('Format gambar harus JPG, PNG, atau WEBP.');
      return;
    }
    setProofFile(file);
    const reader = new FileReader();
    reader.onload = () => setProofPreview(String(reader.result));
    reader.readAsDataURL(file);
  }

  async function handleSubmitOrder() {
    if (!storeInfo || !proofFile) {
      setSubmitError('Lengkapi verifikasi toko dan unggah bukti transfer QRIS.');
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    try {
      const fd = new FormData();
      fd.append('store_code', storeInfo.store_code);
      fd.append('product_id', String(product.product_id));
      if (appliedPromo) fd.append('promo_code', appliedPromo);
      fd.append('payment_proof', proofFile);

      const res = await fetch(appUrl('/api/storefront/checkout'), {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        setSubmitError(data.error || 'Checkout gagal diproses.');
      } else {
        setReceipt(data);
        setStep(4);
      }
    } catch {
      setSubmitError('Gagal mengirim pesanan.');
    } finally {
      setSubmitting(false);
    }
  }

  function copyAmount(amount: number) {
    navigator.clipboard.writeText(String(amount));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const waMessage = receipt
    ? encodeURIComponent(
        `Halo Admin, saya sudah bayar QRIS untuk Order ${receipt.order_code} (Toko ${receipt.store_code}) senilai ${formatIdr(receipt.final_amount)} termasuk kode unik ${receipt.unique_code}. Mohon dicek dan disetujui. Terima kasih.`
      )
    : encodeURIComponent(
        `Halo Admin, saya ingin konfirmasi pembelian ${product.name} untuk toko ${storeCode}.`
      );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm animate-backdrop-in">
      <div className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl animate-modal-in">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-[#0F294A] px-6 py-4 text-white">
          <div className="flex items-center gap-3">
            <RollLogo size={32} />
            <div>
              <h3 className="text-base font-bold leading-tight">{product.name}</h3>
              <p className="text-xs text-blue-200">
                {product.is_unlimited === 1
                  ? `Unlimited Transaksi · Masa Aktif ${product.duration_days} Hari`
                  : `${formatNumber(product.roll_amount)} Rol Utama${
                      product.bonus_rolls > 0 ? ` + ${formatNumber(product.bonus_rolls)} Bonus` : ''
                    }`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-blue-100 hover:bg-white/10 transition-colors"
            aria-label="Tutup checkout"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Stepper Bar */}
        {step < 4 && (
          <div className="grid grid-cols-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-semibold">
            {[
              { id: 1, label: '1. Verifikasi Toko' },
              { id: 2, label: '2. Kode Promo' },
              { id: 3, label: '3. QRIS & Bukti' },
            ].map((item) => (
              <div
                key={item.id}
                className={`px-4 py-3 text-center border-b-2 transition-colors ${
                  step === item.id
                    ? 'border-[#1D4ED8] bg-white dark:bg-slate-900 text-[#0F294A] dark:text-white'
                    : step > item.id
                      ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400'
                      : 'border-transparent text-slate-400 dark:text-slate-500'
                }`}
              >
                {item.label}
              </div>
            ))}
          </div>
        )}

        <div key={step} className="p-6 space-y-5 animate-panel-in">
          {/* STEP 1: Store Verification */}
          {step === 1 && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  Masukkan Kode Toko
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={storeCode}
                    onChange={(e) => setStoreCode(e.target.value.toUpperCase())}
                    placeholder="Contoh: KSR-4821"
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-slate-900 dark:text-slate-100 uppercase focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                  />
                  <button
                    type="button"
                    onClick={handleVerifyStore}
                    disabled={checkingStore}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0F294A] dark:bg-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] dark:hover:bg-blue-600 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Search className="h-4 w-4" />
                    {checkingStore ? 'Memeriksa...' : 'Cek Toko'}
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>Contoh kode toko aktif:</span>
                  {['KSR-4821', 'KSR-7740', 'KSR-3195'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setStoreCode(c)}
                      className="font-mono font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline"
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              {storeError && (
                <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-4 py-3 text-sm text-red-700 dark:text-red-300">
                  {storeError}
                </div>
              )}

              {storeInfo && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">Toko Terverifikasi</p>
                      <p className="text-base font-bold text-[#0F294A] dark:text-white">
                        {storeInfo.masked_name} — <span className="font-mono">{storeInfo.store_code}</span>
                      </p>
                    </div>
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Rol Utama Saat Ini</span>
                      <p className="font-mono text-base font-bold text-slate-900 dark:text-white tabular-nums">
                        {formatNumber(storeInfo.roll_balance)} Rol
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Rol Cadangan 3 Bulanan</span>
                      <p className="font-mono text-base font-bold text-slate-900 dark:text-white tabular-nums">
                        {formatNumber(storeInfo.reserve_roll_balance)} Rol
                      </p>
                    </div>
                  </div>
                  {storeInfo.unlimited_active && storeInfo.unlimited_until_wib && (
                    <p className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs font-medium text-[#1D4ED8] dark:text-blue-400">
                      Unlimited aktif s/d {storeInfo.unlimited_until_wib} (pembelian paket unlimited akan memperpanjang durasi).
                    </p>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!storeInfo}
                  onClick={() => setStep(2)}
                  className="rounded-lg bg-[#DC2626] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#E11D48] disabled:opacity-40 transition-colors"
                >
                  Lanjut ke Kode Promo
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: Promo Code */}
          {step === 2 && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  Kode Promo (Opsional)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                    placeholder="Masukkan kode misal ROLL10"
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-slate-900 dark:text-slate-100 uppercase focus:border-[#1D4ED8] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleApplyPromo}
                    disabled={checkingPromo}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0F294A] dark:bg-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] dark:hover:bg-blue-600 whitespace-nowrap shrink-0"
                  >
                    <Tag className="h-4 w-4" />
                    {checkingPromo ? 'Cek...' : 'Gunakan'}
                  </button>
                </div>
                <div className="mt-2 flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                  <span>Promo aktif:</span>
                  {['ROLL10', 'HEMAT15K'].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPromoCode(p)}
                      className="font-mono font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline"
                    >
                      {p}
                    </button>
                  ))}
                </div>
                {promoMsg && (
                  <p
                    className={`mt-2 text-xs font-medium ${
                      appliedPromo ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {promoMsg}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-2 text-sm">
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Harga Paket</span>
                  <span className="font-mono tabular-nums">{formatIdr(product.price)}</span>
                </div>
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Diskon Promo {appliedPromo ? `(${appliedPromo})` : ''}</span>
                  <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    -{formatIdr(promoDiscount)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-200 dark:border-slate-800 pt-2 font-bold text-[#0F294A] dark:text-white">
                  <span>Subtotal Sebelum Kode Unik</span>
                  <span className="font-mono tabular-nums">{formatIdr(discountedSubtotal)}</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Kode unik 3 digit (Rp 1 – Rp 499) akan ditambahkan saat pembayaran QRIS untuk verifikasi mutasi otomatis.
                </p>
              </div>

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Kembali
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="rounded-lg bg-[#DC2626] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#E11D48] transition-colors"
                >
                  Lanjut ke Pembayaran QRIS
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Product QRIS & Proof Upload */}
          {step === 3 && (
            <div className="space-y-5">
              <div className="grid gap-5 md:grid-cols-2 items-start">
                {/* Product-Specific QRIS Card */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 text-center space-y-2">
                  <p className="text-xs font-semibold text-[#0F294A] dark:text-white">{merchantName}</p>
                  <div className="mx-auto w-48 h-48 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white flex items-center justify-center">
                    <img
                      src={qrisSrc}
                      alt={`QRIS ${merchantName}`}
                      referrerPolicy="no-referrer"
                      decoding="async"
                      className="h-full w-full object-contain"
                    />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    QRIS khusus paket <span className="font-semibold text-slate-800 dark:text-slate-100">{product.name}</span>
                  </p>
                </div>

                {/* Transfer Instruction + Upload */}
                <div className="space-y-3">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-4 space-y-1.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Estimasi Nominal Dasar</p>
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xl font-bold text-[#0F294A] dark:text-white tabular-nums">
                        {formatIdr(discountedSubtotal)}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyAmount(discountedSubtotal)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        {copied ? 'Disalin' : 'Salin'}
                      </button>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Sistem akan menempelkan Kode Unik 3 Digit otomatis saat bukti diunggah untuk mempermudah audit mutasi QRIS.
                    </p>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                      Unggah Bukti Transfer QRIS (JPG/PNG/WEBP, Maks 5MB)
                    </label>
                    <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 py-5 text-center hover:border-[#1D4ED8] hover:bg-blue-50/40 dark:hover:bg-blue-950/30 transition-colors">
                      {proofPreview ? (
                        <div className="space-y-2">
                          <img
                            src={proofPreview}
                            alt="Pratinjau bukti bayar"
                            className="mx-auto max-h-32 rounded-lg border border-slate-200 dark:border-slate-700 object-contain"
                          />
                          <p className="text-xs font-medium text-[#1D4ED8] dark:text-blue-400">{proofFile?.name}</p>
                        </div>
                      ) : (
                        <>
                          <Upload className="h-6 w-6 text-slate-400 mb-1.5" />
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                            Pilih Screenshot Bukti Bayar
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Dilindungi deteksi duplikat SHA-256 & pHash
                          </span>
                        </>
                      )}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="sr-only"
                        onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
                      />
                    </label>
                  </div>
                </div>
              </div>

              {submitError && (
                <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-4 py-3 text-sm text-red-700 dark:text-red-300">
                  {submitError}
                </div>
              )}

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Kembali
                </button>
                <button
                  type="button"
                  disabled={!proofFile || submitting}
                  onClick={handleSubmitOrder}
                  className="rounded-lg bg-[#DC2626] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#E11D48] disabled:opacity-40 transition-colors"
                >
                  {submitting ? 'Memproses...' : 'Kirim Order & Bukti Bayar'}
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: Confirmation Receipt */}
          {step === 4 && receipt && (
            <div className="space-y-5">
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-4 flex items-start gap-3">
                <CheckCircle2 className="h-6 w-6 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-base font-bold text-emerald-950 dark:text-emerald-200">
                    Pesanan Diterima — Menunggu Verifikasi Admin
                  </h4>
                  <p className="text-sm text-emerald-800 dark:text-emerald-300 mt-0.5">
                    Simpan Kode Pesanan <span className="font-mono font-bold">{receipt.order_code}</span> untuk melacak status persetujuan.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-2.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Kode Pesanan</span>
                  <span className="font-mono font-bold text-[#0F294A] dark:text-white">{receipt.order_code}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Toko Tujuan</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{receipt.store_code}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">
                    {receipt.is_unlimited ? 'Aktivasi Paket' : 'Total Rol Masuk Setelah Disetujui'}
                  </span>
                  <span className="font-mono font-bold text-[#0F294A] dark:text-white tabular-nums">
                    {receipt.is_unlimited
                      ? `Unlimited (${receipt.duration_days} Hari)`
                      : `+${formatNumber(receipt.rolls_total)} Rol Utama`}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Kode Unik 3 Digit</span>
                  <span className="font-mono font-bold text-[#DC2626] dark:text-red-400 tabular-nums">
                    +{receipt.unique_code}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 pt-2.5">
                  <span className="font-bold text-slate-900 dark:text-white">Nominal Akhir (Dengan Kode Unik)</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-lg font-bold text-[#0F294A] dark:text-white tabular-nums">
                      {formatIdr(receipt.final_amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyAmount(receipt.final_amount)}
                      className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      {copied ? 'Disalin' : 'Salin'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <a
                  href={`https://wa.me/${whatsappAdminNumber}?text=${waMessage}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0F294A] dark:bg-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] dark:hover:bg-blue-600 transition-colors"
                >
                  <MessageCircle className="h-4 w-4" />
                  Konfirmasi via WhatsApp Admin
                </a>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-[#DC2626] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#E11D48] transition-colors"
                >
                  Selesai
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
