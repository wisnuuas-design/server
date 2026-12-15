import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Link2,
  LogOut,
  Menu,
  Moon,
  Package,
  Server,
  ShoppingBag,
  Store,
  Sun,
  X,
} from 'lucide-react';
import type { ThemeMode } from '../../App.tsx';
import { RollLogo } from '../RollLogo.tsx';

type AdminModule =
  | 'analytics'
  | 'orders'
  | 'stores'
  | 'products'
  | 'connection'
  | 'server';

const tabLoaders: Record<AdminModule, () => Promise<unknown>> = {
  analytics: () => import('./AdminAnalyticsTab.tsx'),
  orders: () => import('./AdminOrdersTab.tsx'),
  stores: () => import('./AdminStoresTab.tsx'),
  products: () => import('./AdminProductsTab.tsx'),
  connection: () => import('./AdminConnectionTab.tsx'),
  server: () => import('./AdminServerTab.tsx'),
};

const AdminAnalyticsTab = lazy(() =>
  import('./AdminAnalyticsTab.tsx').then((m) => ({ default: m.AdminAnalyticsTab }))
);
const AdminOrdersTab = lazy(() =>
  import('./AdminOrdersTab.tsx').then((m) => ({ default: m.AdminOrdersTab }))
);
const AdminStoresTab = lazy(() =>
  import('./AdminStoresTab.tsx').then((m) => ({ default: m.AdminStoresTab }))
);
const AdminProductsTab = lazy(() =>
  import('./AdminProductsTab.tsx').then((m) => ({ default: m.AdminProductsTab }))
);
const AdminConnectionTab = lazy(() =>
  import('./AdminConnectionTab.tsx').then((m) => ({ default: m.AdminConnectionTab }))
);
const AdminServerTab = lazy(() =>
  import('./AdminServerTab.tsx').then((m) => ({ default: m.AdminServerTab }))
);

interface AdminShellProps {
  token: string;
  adminEmail: string;
  adminName: string;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  onBackToStorefront: () => void;
  onLogout: () => void;
  onAuthError?: () => void;
}

const NAV_ITEMS: { id: AdminModule; label: string; icon: typeof BarChart3 }[] = [
  { id: 'analytics', label: 'Analitik & Ledger', icon: BarChart3 },
  { id: 'orders', label: 'Order Masuk', icon: ShoppingBag },
  { id: 'stores', label: 'Pelanggan & Saldo', icon: Store },
  { id: 'products', label: 'Produk & Promo', icon: Package },
  { id: 'connection', label: 'Koneksi Client API', icon: Link2 },
  { id: 'server', label: 'Server & Pengaturan', icon: Server },
];

function TabSkeleton() {
  return (
    <div className="space-y-4 animate-panel-in">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-24 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
          />
        ))}
      </div>
      <div className="h-64 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
    </div>
  );
}

export function AdminShell({
  token,
  adminEmail,
  adminName,
  theme,
  onChangeTheme,
  onBackToStorefront,
  onLogout,
  onAuthError,
}: AdminShellProps) {
  const [activeTab, setActiveTab] = useState<AdminModule>(() => {
    try {
      const saved = localStorage.getItem('roll_admin_tab_v1') as AdminModule | null;
      if (saved && NAV_ITEMS.some((n) => n.id === saved)) return saved;
    } catch {
      // Ignore storage errors
    }
    return 'analytics';
  });

  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('roll_admin_sidebar_v1');
      if (saved === '0') return false;
    } catch {
      // Ignore storage errors
    }
    return true;
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [orderPreset, setOrderPreset] = useState<{
    status: 'ALL' | 'PENDING';
    key: number;
  }>({ status: 'ALL', key: 0 });

  const preloadTab = useCallback((tab: AdminModule) => {
    void tabLoaders[tab]();
  }, []);

  useEffect(() => {
    const win = window as Window & { requestIdleCallback?: (cb: () => void) => number };
    const timer = window.setTimeout(() => {
      if (win.requestIdleCallback) {
        win.requestIdleCallback(() => {
          NAV_ITEMS.forEach((n) => preloadTab(n.id));
        });
      } else {
        NAV_ITEMS.forEach((n) => preloadTab(n.id));
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [preloadTab]);

  function handleSelectTab(tab: AdminModule) {
    if (tab === 'orders') {
      setOrderPreset((prev) => ({ status: 'ALL', key: prev.key + 1 }));
    }
    setActiveTab(tab);
    setMobileSidebarOpen(false);
    try {
      localStorage.setItem('roll_admin_tab_v1', tab);
    } catch {
      // Ignore storage errors
    }
  }

  function handleOpenPendingOrders() {
    setOrderPreset((prev) => ({ status: 'PENDING', key: prev.key + 1 }));
    setActiveTab('orders');
    setMobileSidebarOpen(false);
    try {
      localStorage.setItem('roll_admin_tab_v1', 'orders');
    } catch {
      // Ignore storage errors
    }
  }

  function handleToggleSidebar() {
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      setDesktopSidebarOpen((prev) => {
        const next = !prev;
        try {
          localStorage.setItem('roll_admin_sidebar_v1', next ? '1' : '0');
        } catch {
          // Ignore storage errors
        }
        return next;
      });
    } else {
      setMobileSidebarOpen((prev) => !prev);
    }
  }

  const handleAuthErr = onAuthError || onLogout;
  const currentLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Command Center';

  const sidebarContent = (isMobile: boolean) => (
    <div className="flex h-full w-64 shrink-0 flex-col justify-between overflow-y-auto">
      <div className="p-5 space-y-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <RollLogo size={36} />
            <div>
              <p className="text-sm font-bold leading-tight text-white">Roll Admin</p>
              <p className="text-[11px] text-blue-200">Command Center</p>
            </div>
          </div>
          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(false)}
              className="rounded-lg p-1.5 text-blue-100 hover:bg-white/10 transition-colors active:scale-95"
              aria-label="Tutup sidebar"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        <nav className="flex flex-col gap-1" aria-label="Menu Admin">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                onMouseEnter={() => preloadTab(item.id)}
                onFocus={() => preloadTab(item.id)}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-xs font-semibold transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.98] whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#1D4ED8] text-white shadow-sm'
                    : 'text-blue-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-white/10 p-4 space-y-4">
        {/* Theme Menu: Mode Terang & Mode Gelap */}
        <div className="space-y-2">
          <p className="text-[11px] font-semibold text-blue-200">Tema Tampilan</p>
          <div
            role="group"
            aria-label="Pilih tema tampilan"
            className="grid grid-cols-2 gap-1 rounded-lg bg-white/10 p-1"
          >
            <button
              type="button"
              onClick={() => onChangeTheme('light')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-95 whitespace-nowrap ${
                theme === 'light'
                  ? 'bg-white text-[#0F294A] shadow-sm'
                  : 'text-blue-100 hover:text-white'
              }`}
            >
              <Sun className="h-3.5 w-3.5 shrink-0" />
              <span>Terang</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTheme('dark')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-95 whitespace-nowrap ${
                theme === 'dark'
                  ? 'bg-[#1D4ED8] text-white shadow-sm'
                  : 'text-blue-100 hover:text-white'
              }`}
            >
              <Moon className="h-3.5 w-3.5 shrink-0" />
              <span>Gelap</span>
            </button>
          </div>
        </div>

        {/* Admin Account & Actions */}
        <div className="space-y-3 pt-2 border-t border-white/10">
          <div className="text-xs">
            <p className="font-semibold text-white truncate">{adminName}</p>
            <p className="text-blue-200 truncate text-[11px]">{adminEmail}</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setMobileSidebarOpen(false);
                onBackToStorefront();
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors active:scale-95 whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Storefront
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#DC2626] px-3 py-2 text-xs font-semibold text-white hover:bg-[#E11D48] transition-colors active:scale-95 whitespace-nowrap"
              title="Keluar"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="lg:hidden">Keluar</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex">
      {/* Desktop Frozen Left Sidebar with Smooth Slide Transition */}
      <aside
        aria-hidden={!desktopSidebarOpen}
        className={`hidden lg:flex lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:h-dvh w-64 bg-[#0F294A] dark:bg-[#0B1D36] text-white flex-col border-r border-slate-200 dark:border-slate-800 transition-transform duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          desktopSidebarOpen ? 'translate-x-0' : '-translate-x-full pointer-events-none'
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {/* Mobile Left Drawer Sidebar with Smooth Slide & Fade */}
      <div
        aria-hidden={!mobileSidebarOpen}
        className={`fixed inset-0 z-50 flex lg:hidden transition-opacity duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          mobileSidebarOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div
          className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setMobileSidebarOpen(false)}
        />
        <aside
          className={`relative z-10 w-64 max-w-[85vw] h-full bg-[#0F294A] dark:bg-[#0B1D36] text-white shadow-2xl border-r border-slate-800 transition-transform duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {sidebarContent(true)}
        </aside>
      </div>

      {/* Main Content Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding-left] duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          desktopSidebarOpen ? 'lg:pl-64' : 'lg:pl-0'
        }`}
      >
        <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleToggleSidebar}
              aria-label="Tampilkan atau sembunyikan sidebar"
              title="Tampilkan / Sembunyikan Sidebar"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[#0F294A] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-all duration-150 active:scale-95 shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 truncate">
              <span className="font-semibold text-[#0F294A] dark:text-white whitespace-nowrap">
                Command Center
              </span>
              <span aria-hidden="true">/</span>
              <span className="truncate">{currentLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Menu tema mode terang dan gelap"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1"
            >
              <button
                type="button"
                onClick={() => onChangeTheme('light')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-95 whitespace-nowrap ${
                  theme === 'light'
                    ? 'bg-white text-[#0F294A] shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0F294A] dark:hover:text-white'
                }`}
                title="Mode Terang"
              >
                <Sun className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Mode Terang</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeTheme('dark')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-95 whitespace-nowrap ${
                  theme === 'dark'
                    ? 'bg-slate-700 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0F294A] dark:hover:text-white'
                }`}
                title="Mode Gelap"
              >
                <Moon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Mode Gelap</span>
              </button>
            </div>

            {!desktopSidebarOpen && (
              <button
                type="button"
                onClick={onBackToStorefront}
                className="hidden lg:inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors active:scale-95 whitespace-nowrap"
              >
                Storefront
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          <Suspense fallback={<TabSkeleton />}>
            <div key={activeTab} className="animate-panel-in">
              {activeTab === 'analytics' && (
                <AdminAnalyticsTab
                  token={token}
                  onAuthError={handleAuthErr}
                  onOpenPendingOrders={handleOpenPendingOrders}
                />
              )}
              {activeTab === 'orders' && (
                <AdminOrdersTab
                  token={token}
                  onAuthError={handleAuthErr}
                  initialStatusFilter={orderPreset.status}
                  filterTriggerKey={orderPreset.key}
                />
              )}
              {activeTab === 'stores' && (
                <AdminStoresTab token={token} onAuthError={handleAuthErr} />
              )}
              {activeTab === 'products' && (
                <AdminProductsTab token={token} onAuthError={handleAuthErr} />
              )}
              {activeTab === 'connection' && (
                <AdminConnectionTab token={token} onAuthError={handleAuthErr} />
              )}
              {activeTab === 'server' && (
                <AdminServerTab token={token} onAuthError={handleAuthErr} />
              )}
            </div>
          </Suspense>
        </main>
      </div>
    </div>
  );
}
