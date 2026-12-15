import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2, Upload, X } from 'lucide-react';
import type { PromoRecord, RollProductRecord } from '../../types.ts';
import { appUrl } from '../../lib/url.ts';
import { formatIdr, formatNumber } from '../Formatters.tsx';
import { RollLogo } from '../RollLogo.tsx';

interface AdminProductsTabProps {
  token: string;
  onAuthError: () => void;
}

export function AdminProductsTab({ token, onAuthError }: AdminProductsTabProps) {
  const [products, setProducts] = useState<RollProductRecord[]>([]);
  const [promos, setPromos] = useState<PromoRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [editingProduct, setEditingProduct] = useState<Partial<RollProductRecord> | null>(null);
  const [uploadingQris, setUploadingQris] = useState(false);

  const [newPromo, setNewPromo] = useState({
    code: '',
    discount_type: 'PERCENT' as 'PERCENT' | 'FIXED',
    discount_value: '10',
    max_discount: '50000',
    min_purchase: '25000',
    quota_limit: '100',
  });
  const [feedback, setFeedback] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(appUrl('/api/admin/products'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        onAuthError();
        return;
      }
      if (res.ok) {
        const d = await res.json();
        setProducts(d.products || []);
        setPromos(d.promos || []);
      }
    } finally {
      setLoading(false);
    }
  }, [token, onAuthError]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleUploadQris(file: File | null) {
    if (!file || !editingProduct) return;
    setUploadingQris(true);
    try {
      const fd = new FormData();
      fd.append('qris_file', file);
      const res = await fetch(appUrl('/api/admin/products/upload-qris'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const d = await res.json();
      if (res.ok) {
        setEditingProduct({ ...editingProduct, qris_image: d.path });
      } else {
        setFeedback(d.error || 'Gagal mengunggah gambar QRIS.');
      }
    } finally {
      setUploadingQris(false);
    }
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!editingProduct) return;
    const isEdit = Boolean(editingProduct.product_id);
    const url = isEdit
      ? `/api/admin/products/${editingProduct.product_id}`
      : '/api/admin/products';
    const res = await fetch(appUrl(url), {
      method: isEdit ? 'PUT' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(editingProduct),
    });
    if (res.ok) {
      setEditingProduct(null);
      setFeedback('Produk paket rol berhasil disimpan.');
      loadData();
    }
  }

  async function handleDeleteProduct(id: number) {
    const res = await fetch(appUrl(`/api/admin/products/${id}`), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      loadData();
    }
  }

  async function handleCreatePromo(e: React.FormEvent) {
    e.preventDefault();
    setFeedback('');
    const res = await fetch(appUrl('/api/admin/promos'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        code: newPromo.code,
        discount_type: newPromo.discount_type,
        discount_value: Number(newPromo.discount_value),
        max_discount: newPromo.max_discount ? Number(newPromo.max_discount) : null,
        min_purchase: Number(newPromo.min_purchase || 0),
        quota_limit: Number(newPromo.quota_limit || 0),
      }),
    });
    const d = await res.json();
    if (res.ok) {
      setNewPromo({
        code: '',
        discount_type: 'PERCENT',
        discount_value: '10',
        max_discount: '50000',
        min_purchase: '25000',
        quota_limit: '100',
      });
      setFeedback('Kode promo berhasil ditambahkan.');
      loadData();
    } else {
      setFeedback(d.error || 'Gagal menambah promo.');
    }
  }

  async function togglePromoActive(p: PromoRecord) {
    await fetch(appUrl(`/api/admin/promos/${p.promo_id}`), {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ is_active: p.is_active ? 0 : 1 }),
    });
    loadData();
  }

  async function deletePromo(id: number) {
    await fetch(appUrl(`/api/admin/promos/${id}`), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    loadData();
  }

  return (
    <div className="space-y-8">
      {feedback && (
        <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-4 py-2.5 text-xs font-semibold text-[#0F294A] dark:text-blue-200">
          {feedback}
        </div>
      )}

      {/* Products Section */}
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-[#0F294A] dark:text-white">
              Manajemen Paket Rol &amp; QRIS Per Produk
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Paket Isi Ulang Rol dan Paket Unlimited dikelompokkan terpisah. Setiap paket dapat memiliki gambar QRIS &amp; nama merchant berbeda.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setEditingProduct({
                  name: '',
                  subtitle: '',
                  roll_amount: 500,
                  bonus_rolls: 50,
                  is_unlimited: 0,
                  duration_days: 0,
                  price: 45000,
                  original_price: 60000,
                  qris_merchant_name: 'ROLL MERCHANT',
                  badge_text: 'Isi Ulang',
                  is_featured: 0,
                  sort_order: products.length + 1,
                  is_active: 1,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-semibold text-white hover:bg-[#E11D48] whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Tambah Isi Ulang Rol
            </button>
            <button
              type="button"
              onClick={() =>
                setEditingProduct({
                  name: '',
                  subtitle: '',
                  roll_amount: 0,
                  bonus_rolls: 0,
                  is_unlimited: 1,
                  duration_days: 30,
                  price: 99000,
                  original_price: 149000,
                  qris_merchant_name: 'UNLIMITED PASS',
                  badge_text: 'Unlimited',
                  is_featured: 0,
                  sort_order: products.length + 1,
                  is_active: 1,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] dark:bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] dark:hover:bg-blue-600 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Tambah Paket Unlimited
            </button>
          </div>
        </div>

        {loading ? (
          <div className="h-40 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
        ) : (
          (() => {
            const regularProducts = products.filter((p) => p.is_unlimited !== 1);
            const unlimitedProducts = products.filter((p) => p.is_unlimited === 1);

            const renderProductCard = (prod: RollProductRecord) => (
              <div
                key={prod.product_id}
                className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 ${
                  prod.is_active ? '' : 'opacity-60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <RollLogo size={32} />
                    <div>
                      <h3 className="text-sm font-bold text-[#0F294A] dark:text-white">
                        {prod.name}
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {prod.qris_merchant_name || 'QRIS Fallback'} · Urutan #{prod.sort_order}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setEditingProduct({ ...prod })}
                      className="rounded p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-[#0F294A] dark:hover:text-white"
                      title="Edit Paket"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteProduct(prod.product_id)}
                      className="rounded p-1.5 text-slate-500 dark:text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-[#DC2626] dark:hover:text-red-400"
                      title="Hapus / Nonaktifkan"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {prod.qris_image && (
                  <div className="h-28 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center overflow-hidden p-2">
                    <img
                      src={appUrl(prod.qris_image)}
                      alt={`QRIS ${prod.name}`}
                      className="h-full object-contain"
                    />
                  </div>
                )}

                <div className="text-xs space-y-1 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      {prod.is_unlimited === 1 ? 'Masa Aktif' : 'Kuota'}
                    </span>
                    <span className="font-mono font-bold text-[#0F294A] dark:text-blue-300">
                      {prod.is_unlimited === 1
                        ? `Unlimited (${prod.duration_days || 30} Hari)`
                        : `${formatNumber(prod.roll_amount)} + ${formatNumber(prod.bonus_rolls)} Bonus`}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Harga</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {formatIdr(prod.price)}
                    </span>
                  </div>
                </div>
              </div>
            );

            return (
              <div className="space-y-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                    <h3 className="text-sm font-bold text-[#0F294A] dark:text-white">
                      01. Paket Isi Ulang Rol ({regularProducts.length})
                    </h3>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Kuota transaksi permanen
                    </span>
                  </div>
                  {regularProducts.length === 0 ? (
                    <p className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs text-slate-500 dark:text-slate-400">
                      Belum ada paket isi ulang rol.
                    </p>
                  ) : (
                    <div className="grid gap-4 md:grid-cols-3">
                      {regularProducts.map(renderProductCard)}
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                    <h3 className="text-sm font-bold text-[#0F294A] dark:text-white">
                      02. Paket Unlimited ({unlimitedProducts.length})
                    </h3>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Berbasis masa aktif harian/bulanan
                    </span>
                  </div>
                  {unlimitedProducts.length === 0 ? (
                    <p className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs text-slate-500 dark:text-slate-400">
                      Belum ada paket unlimited.
                    </p>
                  ) : (
                    <div className="grid gap-4 md:grid-cols-4">
                      {unlimitedProducts.map(renderProductCard)}
                    </div>
                  )}
                </div>
              </div>
            );
          })()
        )}
      </div>

      {/* Promos Section */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <h3 className="text-base font-bold text-[#0F294A] dark:text-white">
          Manajemen Kode Promo &amp; Diskon
        </h3>

        <form
          onSubmit={handleCreatePromo}
          className="grid gap-3 sm:grid-cols-6 items-end rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-4"
        >
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Kode
            </label>
            <input
              type="text"
              required
              value={newPromo.code}
              onChange={(e) => setNewPromo({ ...newPromo, code: e.target.value.toUpperCase() })}
              placeholder="PROMO20"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2.5 py-2 font-mono text-xs uppercase"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Tipe
            </label>
            <select
              value={newPromo.discount_type}
              onChange={(e) =>
                setNewPromo({ ...newPromo, discount_type: e.target.value as 'PERCENT' | 'FIXED' })
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2.5 py-2 text-xs"
            >
              <option value="PERCENT">Persen (%)</option>
              <option value="FIXED">Nominal (Rp)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Nilai
            </label>
            <input
              type="number"
              required
              value={newPromo.discount_value}
              onChange={(e) => setNewPromo({ ...newPromo, discount_value: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2.5 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Min Beli
            </label>
            <input
              type="number"
              value={newPromo.min_purchase}
              onChange={(e) => setNewPromo({ ...newPromo, min_purchase: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2.5 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Kuota
            </label>
            <input
              type="number"
              value={newPromo.quota_limit}
              onChange={(e) => setNewPromo({ ...newPromo, quota_limit: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2.5 py-2 font-mono text-xs"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-[#0F294A] dark:bg-[#1D4ED8] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] dark:hover:bg-blue-600"
          >
            Tambah Promo
          </button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-2 pr-3 font-semibold">Kode</th>
                <th className="py-2 pr-3 font-semibold">Diskon</th>
                <th className="py-2 pr-3 font-semibold">Min Belanja</th>
                <th className="py-2 pr-3 font-semibold">Terpakai / Kuota</th>
                <th className="py-2 pr-3 font-semibold">Status</th>
                <th className="py-2 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {promos.map((p) => (
                <tr key={p.promo_id}>
                  <td className="py-2.5 pr-3 font-mono font-bold text-[#0F294A] dark:text-blue-300">
                    {p.code}
                  </td>
                  <td className="py-2.5 pr-3 font-mono">
                    {p.discount_type === 'PERCENT' ? `${p.discount_value}%` : formatIdr(p.discount_value)}
                  </td>
                  <td className="py-2.5 pr-3 font-mono">{formatIdr(p.min_purchase)}</td>
                  <td className="py-2.5 pr-3 font-mono tabular-nums">
                    {p.used_count} / {p.quota_limit || '∞'}
                  </td>
                  <td className="py-2.5 pr-3">
                    <button
                      type="button"
                      onClick={() => togglePromoActive(p)}
                      className={`font-semibold ${
                        p.is_active
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {p.is_active ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </td>
                  <td className="py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => deletePromo(p.promo_id)}
                      className="text-red-600 dark:text-red-400 hover:underline font-semibold"
                    >
                      Hapus
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Product Edit Modal */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveProduct}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-[#0F294A] px-6 py-4 text-white">
              <h3 className="text-base font-bold">
                {editingProduct.product_id ? 'Edit Paket Rol' : 'Tambah Paket Rol Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="rounded-lg p-1.5 text-blue-100 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Nama Paket
                </label>
                <input
                  type="text"
                  required
                  value={editingProduct.name || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Subjudul
                </label>
                <input
                  type="text"
                  value={editingProduct.subtitle || ''}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, subtitle: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2"
                />
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-3">
                <label className="inline-flex items-center gap-2 font-semibold text-[#0F294A] dark:text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.is_unlimited)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setEditingProduct({
                        ...editingProduct,
                        is_unlimited: checked ? 1 : 0,
                        duration_days: checked ? editingProduct.duration_days || 30 : 0,
                        roll_amount: checked ? 0 : editingProduct.roll_amount || 100,
                        bonus_rolls: checked ? 0 : editingProduct.bonus_rolls || 0,
                      });
                    }}
                  />
                  Paket Unlimited Bulanan (Berbasis Durasi)
                </label>

                {Boolean(editingProduct.is_unlimited) ? (
                  <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-slate-700">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Durasi Aktif (Hari)
                      </label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={editingProduct.duration_days ?? 30}
                        onChange={(e) =>
                          setEditingProduct({
                            ...editingProduct,
                            duration_days: Math.max(1, Number(e.target.value)),
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 font-mono"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { days: 30, label: '30 Hari (1 Bln)' },
                        { days: 90, label: '90 Hari (3 Bln)' },
                        { days: 150, label: '150 Hari (5 Bln)' },
                        { days: 365, label: '365 Hari (1 Thn)' },
                      ].map((preset) => (
                        <button
                          key={preset.days}
                          type="button"
                          onClick={() =>
                            setEditingProduct({ ...editingProduct, duration_days: preset.days })
                          }
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                            editingProduct.duration_days === preset.days
                              ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 pt-1 border-t border-slate-200 dark:border-slate-700">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Jumlah Rol
                      </label>
                      <input
                        type="number"
                        required
                        value={editingProduct.roll_amount ?? 100}
                        onChange={(e) =>
                          setEditingProduct({
                            ...editingProduct,
                            roll_amount: Number(e.target.value),
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Bonus Rol
                      </label>
                      <input
                        type="number"
                        value={editingProduct.bonus_rolls ?? 0}
                        onChange={(e) =>
                          setEditingProduct({
                            ...editingProduct,
                            bonus_rolls: Number(e.target.value),
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Harga Jual (Rp)
                  </label>
                  <input
                    type="number"
                    required
                    value={editingProduct.price ?? 25000}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, price: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Harga Coret (Opsional)
                  </label>
                  <input
                    type="number"
                    value={editingProduct.original_price ?? ''}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        original_price: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Nama Merchant QRIS
                  </label>
                  <input
                    type="text"
                    value={editingProduct.qris_merchant_name || ''}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        qris_merchant_name: e.target.value,
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Badge Teks
                  </label>
                  <input
                    type="text"
                    value={editingProduct.badge_text || ''}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, badge_text: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Gambar QRIS Khusus Produk Ini (Opsional)
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  {editingProduct.qris_image && (
                    <img
                      src={appUrl(editingProduct.qris_image)}
                      alt="QRIS"
                      className="h-16 w-16 rounded border border-slate-200 dark:border-slate-700 object-contain bg-slate-50 dark:bg-slate-800"
                    />
                  )}
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700">
                    <Upload className="h-4 w-4" />
                    {uploadingQris ? 'Mengunggah...' : 'Upload Gambar QRIS'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      onChange={(e) => handleUploadQris(e.target.files?.[0] || null)}
                    />
                  </label>
                  {editingProduct.qris_image && (
                    <button
                      type="button"
                      onClick={() => setEditingProduct({ ...editingProduct, qris_image: '' })}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Pakai QRIS Fallback Pusat
                    </button>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Jika dikosongkan, produk otomatis memakai QRIS Fallback pusat dari menu Server &amp; Pengaturan.
                </p>
              </div>

              <div className="flex items-center gap-5 pt-1">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.is_featured)}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, is_featured: e.target.checked ? 1 : 0 })
                    }
                  />
                  Paket Unggulan (Featured)
                </label>
                <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={editingProduct.is_active !== 0}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, is_active: e.target.checked ? 1 : 0 })
                    }
                  />
                  Aktif di Storefront
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#DC2626] px-5 py-2 font-semibold text-white hover:bg-[#E11D48]"
                >
                  Simpan Paket
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
