import { useEffect, useState } from 'react';
import { Lock, ShieldCheck, X } from 'lucide-react';
import { appUrl } from '../lib/url.ts';
import { RollLogo } from './RollLogo.tsx';

interface AdminAuthModalProps {
  onSuccess: (session: { token: string; email: string; name: string }) => void;
  onClose: () => void;
}

export function AdminAuthModal({ onSuccess, onClose }: AdminAuthModalProps) {
  const [requiresClaim, setRequiresClaim] = useState<boolean | null>(null);
  const [name, setName] = useState('Super Admin');
  const [email, setEmail] = useState('admin@mahika.id');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch(appUrl('/api/admin/auth/status'))
      .then((r) => r.json())
      .then((d) => setRequiresClaim(Boolean(d.requires_first_run_claim)))
      .catch(() => setRequiresClaim(false));
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const endpoint = requiresClaim
        ? '/api/admin/auth/claim-first-run'
        : '/api/admin/auth/login';
      const payload = requiresClaim ? { name, email, password } : { email, password };

      const res = await fetch(appUrl(endpoint), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Autentikasi gagal.');
      } else {
        onSuccess({
          token: data.token,
          email: data.email,
          name: data.name || 'Super Admin',
        });
      }
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm animate-backdrop-in">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden animate-modal-in">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-[#0F294A] px-6 py-4 text-white">
          <div className="flex items-center gap-3">
            <RollLogo size={30} />
            <div>
              <h3 className="text-base font-bold leading-tight">
                {requiresClaim ? 'Aktivasi Super Admin' : 'Login Admin Command Center'}
              </h3>
              <p className="text-xs text-blue-200">Roll Server</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-blue-100 hover:bg-white/10"
            aria-label="Tutup modal admin"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {requiresClaim === null ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-4 text-center">
              Memeriksa status server...
            </p>
          ) : (
            <>
              {requiresClaim && (
                <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 p-3.5 text-xs text-[#0F294A] dark:text-blue-200 flex gap-2.5">
                  <ShieldCheck className="h-5 w-5 text-[#1D4ED8] dark:text-blue-400 shrink-0" />
                  <p>
                    Server belum memiliki akun Super Admin. Tetapkan Email &amp; Password Super Admin pertama Anda sekarang (hanya dapat dilakukan satu kali).
                  </p>
                </div>
              )}

              {requiresClaim && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Nama Admin
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Email Super Admin
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@mahika.id"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Password {requiresClaim ? '(Minimal 8 karakter)' : ''}
                </label>
                <input
                  type="password"
                  required
                  minLength={requiresClaim ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              {error && (
                <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#DC2626] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#E11D48] transition-colors disabled:opacity-50"
              >
                <Lock className="h-4 w-4" />
                {loading
                  ? 'Memproses...'
                  : requiresClaim
                    ? 'Aktifkan & Masuk Command Center'
                    : 'Masuk Command Center'}
              </button>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
