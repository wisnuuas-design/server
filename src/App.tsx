import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { StorefrontPage } from './components/StorefrontPage.tsx';
import { appUrl } from './lib/url.ts';

const loadAdminShell = () =>
  import('./components/admin/AdminShell.tsx').then((m) => ({ default: m.AdminShell }));
const loadAdminAuthModal = () =>
  import('./components/AdminAuthModal.tsx').then((m) => ({ default: m.AdminAuthModal }));

const AdminShell = lazy(loadAdminShell);
const AdminAuthModal = lazy(loadAdminAuthModal);

interface AdminSession {
  token: string;
  email: string;
  name: string;
}

export type ThemeMode = 'light' | 'dark';

const ADMIN_SESSION_KEY = 'roll_admin_session_v1';
const ADMIN_VIEW_KEY = 'roll_admin_view_v1';
const ADMIN_TAB_KEY = 'roll_admin_tab_v1';
const THEME_KEY = 'roll_theme_v1';

function readStoredTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage read errors
  }
  return 'light';
}

function readStoredSession(): AdminSession | null {
  try {
    const raw = localStorage.getItem(ADMIN_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AdminSession>;
    if (parsed && typeof parsed.token === 'string' && parsed.token.length > 0) {
      return {
        token: parsed.token,
        email: parsed.email || 'admin@mahika.id',
        name: parsed.name || 'Super Admin',
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function readStoredView(hasSession: boolean): 'storefront' | 'admin' {
  if (!hasSession) return 'storefront';
  try {
    return localStorage.getItem(ADMIN_VIEW_KEY) === 'admin' ? 'admin' : 'storefront';
  } catch {
    return 'storefront';
  }
}

function ViewFallback() {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
      <div className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-3.5 shadow-sm">
        <span className="h-4 w-4 rounded-full border-2 border-[#1D4ED8] border-t-transparent animate-spin" />
        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          Memuat antarmuka...
        </span>
      </div>
    </div>
  );
}

export default function App() {
  const [adminSession, setAdminSession] = useState<AdminSession | null>(() => readStoredSession());
  const [view, setView] = useState<'storefront' | 'admin'>(() =>
    readStoredView(Boolean(readStoredSession()))
  );
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(() => readStoredTheme());
  const themeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const handleChangeTheme = useCallback((nextTheme: ThemeMode) => {
    const root = document.documentElement;
    root.classList.add('theme-transitioning');
    if (themeTimerRef.current) {
      window.clearTimeout(themeTimerRef.current);
    }
    themeTimerRef.current = window.setTimeout(() => {
      root.classList.remove('theme-transitioning');
      themeTimerRef.current = null;
    }, 260);
    setTheme(nextTheme);
  }, []);

  const clearLocalAdminState = useCallback(() => {
    try {
      localStorage.removeItem(ADMIN_SESSION_KEY);
      localStorage.removeItem(ADMIN_VIEW_KEY);
      localStorage.removeItem(ADMIN_TAB_KEY);
    } catch {
      // Ignore storage errors
    }
    setAdminSession(null);
    setView('storefront');
  }, []);

  const persistView = useCallback((nextView: 'storefront' | 'admin') => {
    setView(nextView);
    try {
      localStorage.setItem(ADMIN_VIEW_KEY, nextView);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const verifyStoredSession = useCallback(
    async (token: string) => {
      try {
        const res = await fetch(appUrl('/api/admin/auth/status'), {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as { authenticated?: boolean };
        if (data.authenticated === false) {
          clearLocalAdminState();
        }
      } catch {
        // Keep session active on transient network errors
      }
    },
    [clearLocalAdminState]
  );

  useEffect(() => {
    if (adminSession?.token) {
      verifyStoredSession(adminSession.token);
    }
  }, [adminSession?.token, verifyStoredSession]);

  const prefetchAdmin = useCallback(() => {
    if (adminSession) {
      void loadAdminShell();
    } else {
      void loadAdminAuthModal();
    }
  }, [adminSession]);

  function handleOpenAdmin() {
    if (adminSession) {
      persistView('admin');
    } else {
      setShowAuthModal(true);
    }
  }

  async function handleLogout() {
    if (adminSession) {
      fetch(appUrl('/api/admin/auth/logout'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminSession.token}` },
      }).catch(() => {});
    }
    clearLocalAdminState();
  }

  function handleAuthError() {
    if (adminSession?.token) {
      verifyStoredSession(adminSession.token);
    }
  }

  return (
    <>
      {view === 'admin' && adminSession ? (
        <Suspense fallback={<ViewFallback />}>
          <AdminShell
            token={adminSession.token}
            adminEmail={adminSession.email}
            adminName={adminSession.name}
            theme={theme}
            onChangeTheme={handleChangeTheme}
            onBackToStorefront={() => persistView('storefront')}
            onLogout={handleLogout}
            onAuthError={handleAuthError}
          />
        </Suspense>
      ) : (
        <StorefrontPage
          onOpenAdmin={handleOpenAdmin}
          onPrefetchAdmin={prefetchAdmin}
          isAdminAuthed={Boolean(adminSession)}
          theme={theme}
          onChangeTheme={handleChangeTheme}
        />
      )}

      {showAuthModal && (
        <Suspense fallback={null}>
          <AdminAuthModal
            onSuccess={(session) => {
              try {
                localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
                localStorage.setItem(ADMIN_VIEW_KEY, 'admin');
              } catch {
                // Ignore storage errors
              }
              setAdminSession(session);
              setShowAuthModal(false);
              setView('admin');
            }}
            onClose={() => setShowAuthModal(false)}
          />
        </Suspense>
      )}
    </>
  );
}
