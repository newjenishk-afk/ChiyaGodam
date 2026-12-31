import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Grid2x2,
  ClipboardList,
  PlusSquare,
  Bell,
  UserCircle,
  ShoppingBag,
  UtensilsCrossed,
  FolderKanban,
  Receipt,
  CreditCard,
  BookOpenCheck,
  Users,
  BarChart3,
  QrCode,
  Settings,
  LogOut,
  Menu,
  X,
  Volume2,
  VolumeX,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BrandMark } from './BrandMark';
import { PWAInstallButton } from './PWAInstallButton';
import { formatKathmanduTime } from '../lib/dates';
import { t, UI_COPY } from '../lib/i18n';

interface NavItem {
  to: string;
  label: string;
  labelNe: string;
  icon: React.ReactNode;
  badge?: number;
}

export const StaffShell: React.FC<{
  role: 'admin' | 'waiter';
  title: string;
  pendingOrdersCount?: number;
  openRequestsCount?: number;
  unreadNotificationsCount?: number;
  children: React.ReactNode;
}> = ({
  role,
  title,
  pendingOrdersCount = 0,
  openRequestsCount = 0,
  unreadNotificationsCount = 0,
  children,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    mode,
    language,
    setLanguage,
    session,
    logout,
    soundEnabled,
    setSoundEnabled,
    syncStatus,
    lastSyncedAt,
    triggerSyncNow,
  } = useApp();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const adminNav: NavItem[] = [
    { to: '/admin/dashboard', label: 'Dashboard', labelNe: 'ड्यासबोर्ड', icon: <LayoutDashboard className="h-4 w-4" /> },
    { to: '/admin/pos', label: 'Point of Sale', labelNe: 'काउन्टर POS', icon: <ShoppingBag className="h-4 w-4" /> },
    { to: '/admin/orders', label: 'Live Orders', labelNe: 'लाइभ अर्डर', icon: <ClipboardList className="h-4 w-4" />, badge: pendingOrdersCount },
    { to: '/admin/tables', label: 'Tables', labelNe: 'टेबलहरू', icon: <Grid2x2 className="h-4 w-4" /> },
    { to: '/admin/billing', label: 'Billing', labelNe: 'बिलिङ', icon: <Receipt className="h-4 w-4" /> },
    { to: '/admin/payments', label: 'Payments', labelNe: 'भुक्तानी', icon: <CreditCard className="h-4 w-4" /> },
    { to: '/admin/credits', label: 'Udharo Credit', labelNe: 'उधारो खाता', icon: <BookOpenCheck className="h-4 w-4" /> },
    { to: '/admin/menu', label: 'Menu', labelNe: 'मेनु', icon: <UtensilsCrossed className="h-4 w-4" /> },
    { to: '/admin/categories', label: 'Categories', labelNe: 'वर्गहरू', icon: <FolderKanban className="h-4 w-4" /> },
    { to: '/admin/qr-codes', label: 'Table QR Codes', labelNe: 'QR कोडहरू', icon: <QrCode className="h-4 w-4" /> },
    { to: '/admin/notifications', label: 'Notifications', labelNe: 'सूचनाहरू', icon: <Bell className="h-4 w-4" />, badge: unreadNotificationsCount || openRequestsCount },
    { to: '/admin/reports', label: 'Reports', labelNe: 'रिपोर्ट', icon: <BarChart3 className="h-4 w-4" /> },
    { to: '/admin/staff', label: 'Staff', labelNe: 'कर्मचारी', icon: <Users className="h-4 w-4" /> },
    { to: '/admin/settings', label: 'Settings', labelNe: 'सेटिङ्स', icon: <Settings className="h-4 w-4" /> },
  ];

  const waiterNav: NavItem[] = [
    { to: '/waiter/dashboard', label: 'Dashboard', labelNe: 'ड्यासबोर्ड', icon: <LayoutDashboard className="h-4 w-4" /> },
    { to: '/waiter/tables', label: 'Tables', labelNe: 'टेबलहरू', icon: <Grid2x2 className="h-4 w-4" /> },
    { to: '/waiter/orders', label: 'Orders', labelNe: 'अर्डरहरू', icon: <ClipboardList className="h-4 w-4" />, badge: pendingOrdersCount },
    { to: '/waiter/new-order', label: 'New Order', labelNe: 'नयाँ अर्डर', icon: <PlusSquare className="h-4 w-4" /> },
    { to: '/waiter/requests', label: 'Requests', labelNe: 'अनुरोधहरू', icon: <Bell className="h-4 w-4" />, badge: openRequestsCount },
    { to: '/waiter/profile', label: 'Profile', labelNe: 'प्रोफाइल', icon: <UserCircle className="h-4 w-4" /> },
  ];

  const navItems = role === 'admin' ? adminNav : waiterNav;

  const handleLogout = async () => {
    await logout();
    navigate(role === 'admin' ? '/admin/login' : '/waiter/login');
  };

  return (
    <div className="min-h-screen bg-[#F8F5EE] text-[#202824] flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#10382C] text-[#F8F5EE]">
        <div className="flex items-center gap-2.5 px-5 h-16 border-b border-white/10">
          <BrandMark light size={26} />
          <span className="font-semibold tracking-tight text-base whitespace-nowrap">
            {t(language, 'Chiya Godam', 'चिया गोदाम')}
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const active = location.pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#174A3A] text-white'
                    : 'text-[#F8F5EE]/75 hover:bg-white/8 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  {item.icon}
                  <span className="truncate">{language === 'ne' ? item.labelNe : item.label}</span>
                </span>
                {item.badge && item.badge > 0 ? (
                  <span className="font-mono text-[11px] font-semibold bg-[#D6A65D] text-[#10382C] px-1.5 py-0.5 rounded-md tabular-nums">
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4 space-y-3">
          <div className="text-xs text-[#F8F5EE]/75">
            <p className="font-semibold text-white truncate">{session?.user.displayName}</p>
            <p className="capitalize mt-0.5">{role === 'admin' ? t(language, 'Administrator', 'प्रशासक') : t(language, 'Waiter', 'वेटर')}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 px-3 py-2 text-xs font-medium text-[#F8F5EE] hover:bg-white/10 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            {t(language, UI_COPY.logout.en, UI_COPY.logout.ne)}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setDrawerOpen(false)} />
          <div className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-[#10382C] text-[#F8F5EE] shadow-xl">
            <div className="flex items-center justify-between px-4 h-16 border-b border-white/10">
              <div className="flex items-center gap-2">
                <BrandMark light size={24} />
                <span className="font-semibold">{t(language, 'Chiya Godam', 'चिया गोदाम')}</span>
              </div>
              <button type="button" onClick={() => setDrawerOpen(false)} aria-label="Close navigation" className="p-2">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
              {navItems.map((item) => {
                const active = location.pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setDrawerOpen(false)}
                    className={`flex items-center justify-between rounded-xl px-3 py-3 text-sm font-medium ${
                      active ? 'bg-[#174A3A] text-white' : 'text-[#F8F5EE]/80 hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      {item.icon}
                      {language === 'ne' ? item.labelNe : item.label}
                    </span>
                    {item.badge && item.badge > 0 ? (
                      <span className="font-mono text-xs font-semibold bg-[#D6A65D] text-[#10382C] px-1.5 py-0.5 rounded-md tabular-nums">
                        {item.badge}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </nav>
            <div className="border-t border-white/10 p-4">
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/20 px-3 py-2.5 text-sm font-medium text-white"
              >
                <LogOut className="h-4 w-4" />
                {t(language, 'Sign out', 'बाहिरिनुहोस्')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64">
        {mode !== 'supabase' && (
          <div className="no-print bg-[#174A3A] text-[#F8F5EE] px-4 py-1.5 text-[11px] font-medium text-center">
            {mode === 'shared-demo'
              ? t(language, UI_COPY.sharedDemoBanner.en, UI_COPY.sharedDemoBanner.ne)
              : t(language, UI_COPY.localDemoBanner.en, UI_COPY.localDemoBanner.ne)}
          </div>
        )}

        <header className="no-print sticky top-0 z-30 h-16 bg-white/95 backdrop-blur border-b border-stone-200 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open menu"
              className="lg:hidden flex h-10 w-10 items-center justify-center rounded-xl border border-stone-200 text-[#202824]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-lg font-semibold tracking-tight text-[#202824] truncate">{title}</h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={triggerSyncNow}
              title={lastSyncedAt ? `Synced ${formatKathmanduTime(lastSyncedAt)}` : 'Sync now'}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-[#F8F5EE] px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 whitespace-nowrap"
            >
              {syncStatus === 'offline' ? (
                <WifiOff className="h-3.5 w-3.5 text-red-600" />
              ) : (
                <Wifi className={`h-3.5 w-3.5 ${syncStatus === 'live' ? 'text-emerald-700' : 'text-amber-600'}`} />
              )}
              <span>
                {syncStatus === 'live'
                  ? lastSyncedAt
                    ? formatKathmanduTime(lastSyncedAt)
                    : 'Live'
                  : syncStatus === 'demo'
                  ? 'Local Demo'
                  : syncStatus}
              </span>
              <RefreshCw className="h-3 w-3 text-stone-500" />
            </button>

            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              aria-label={soundEnabled ? 'Mute bell alerts' : 'Enable loud bell alerts'}
              title={soundEnabled ? 'Bell alerts ON (click to mute)' : 'Enable loud bell alerts'}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
            >
              {soundEnabled ? <Volume2 className="h-4 w-4 text-[#174A3A]" /> : <VolumeX className="h-4 w-4 text-stone-400" />}
            </button>

            <button
              type="button"
              onClick={() => setLanguage(language === 'en' ? 'ne' : 'en')}
              className="min-h-[36px] rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#174A3A] hover:bg-stone-50 whitespace-nowrap"
            >
              {language === 'en' ? 'नेपाली' : 'EN'}
            </button>

            <div className="hidden md:block">
              <PWAInstallButton compact />
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 pb-24 lg:pb-8 max-w-[1400px] w-full mx-auto">
          {children}
        </main>

        {/* Mobile Waiter Quick Bottom Bar */}
        {role === 'waiter' && (
          <nav className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-30 grid grid-cols-4 border-t border-stone-200 bg-white/95 backdrop-blur pb-safe">
            {[
              { to: '/waiter/dashboard', label: t(language, 'Home', 'गृह'), icon: <LayoutDashboard className="h-5 w-5" /> },
              { to: '/waiter/tables', label: t(language, 'Tables', 'टेबल'), icon: <Grid2x2 className="h-5 w-5" /> },
              { to: '/waiter/orders', label: t(language, 'Orders', 'अर्डर'), icon: <ClipboardList className="h-5 w-5" />, badge: pendingOrdersCount },
              { to: '/waiter/requests', label: t(language, 'Calls', 'अनुरोध'), icon: <Bell className="h-5 w-5" />, badge: openRequestsCount },
            ].map((tab) => {
              const active = location.pathname === tab.to;
              return (
                <Link
                  key={tab.to}
                  to={tab.to}
                  className={`relative flex flex-col items-center justify-center py-2.5 text-[11px] font-medium ${
                    active ? 'text-[#174A3A]' : 'text-stone-500'
                  }`}
                >
                  {tab.icon}
                  <span className="mt-0.5">{tab.label}</span>
                  {tab.badge && tab.badge > 0 ? (
                    <span className="absolute top-1.5 right-[22%] min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] flex items-center justify-center font-mono tabular-nums">
                      {tab.badge}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
};
