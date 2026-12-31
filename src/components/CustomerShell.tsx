import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ShoppingBag, ClipboardList, BellRing, UtensilsCrossed, X, Check, QrCode, ShieldCheck } from 'lucide-react';
import type { WaiterRequestReason } from '../types/domain';
import { useApp } from '../context/AppContext';
import { BrandMark } from './BrandMark';
import { PWAInstallButton } from './PWAInstallButton';
import { QrScannerModal } from './QrScannerModal';
import { labelRequestReason, t, UI_COPY } from '../lib/i18n';
import { dataService } from '../services/dataService';

const REASONS: WaiterRequestReason[] = [
  'take_order',
  'bring_water',
  'need_assistance',
  'modify_order',
  'request_bill',
];

export const CustomerShell: React.FC<{
  children: React.ReactNode;
  activeTableName?: string | null;
  hasValidTable?: boolean;
}> = ({ children, activeTableName, hasValidTable = false }) => {
  const location = useLocation();
  const {
    mode,
    language,
    setLanguage,
    cart,
    guestBinding,
    qrScannerOpen,
    openQrScanner,
    closeQrScanner,
    toast,
    triggerSyncNow,
  } = useApp();
  const [callModalOpen, setCallModalOpen] = useState(false);
  const [callingReason, setCallingReason] = useState<WaiterRequestReason | null>(null);

  const cartCount = cart.reduce((s, i) => s + i.quantity, 0);

  const handleCallWaiter = async (reason: WaiterRequestReason) => {
    if (!guestBinding) return;
    setCallingReason(reason);
    try {
      const req = await dataService.createWaiterRequest({
        guestSessionId: guestBinding.guestSessionId,
        tableToken: guestBinding.tableToken,
        reason,
      });
      toast({
        tone: 'success',
        title: t(language, `Staff notified (${req.requestNumber})`, `कर्मचारीलाई खबर गरियो (${req.requestNumber})`),
        description: labelRequestReason(reason, language),
      });
      setCallModalOpen(false);
      triggerSyncNow();
    } catch (err) {
      toast({
        tone: 'error',
        title: err instanceof Error ? err.message : 'Unable to reach staff right now.',
      });
    } finally {
      setCallingReason(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F5EE] text-[#202824] flex flex-col">
      {mode !== 'supabase' && (
        <div className="bg-[#10382C] text-[#F8F5EE] px-3 py-1 text-[10px] sm:text-[11px] leading-snug font-medium text-center">
          {mode === 'shared-demo'
            ? t(language, UI_COPY.sharedDemoBanner.en, UI_COPY.sharedDemoBanner.ne)
            : t(language, UI_COPY.localDemoBanner.en, UI_COPY.localDemoBanner.ne)}
        </div>
      )}

      {/* Clean 3-zone top header */}
      <header className="sticky top-0 z-30 h-14 bg-[#F8F5EE]/95 backdrop-blur border-b border-stone-200/80 px-3 sm:px-4 lg:px-8 flex items-center justify-between gap-2 sm:gap-4">
        <Link
          to={guestBinding ? `/t/${guestBinding.tableToken}` : '/'}
          className="inline-flex items-center gap-1.5 sm:gap-2 font-bold text-[#174A3A] tracking-tight whitespace-nowrap shrink-0"
        >
          <BrandMark size={22} />
          <span className="text-sm sm:text-base">{t(language, 'Chiya Godam', 'चिया गोदाम')}</span>
        </Link>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-stone-700">
          <Link to={guestBinding ? `/t/${guestBinding.tableToken}` : '/'} className="hover:text-[#174A3A] whitespace-nowrap">
            {t(language, UI_COPY.menu.en, UI_COPY.menu.ne)}
          </Link>
          <Link to="/my-orders" className="hover:text-[#174A3A] whitespace-nowrap">
            {t(language, UI_COPY.myOrders.en, UI_COPY.myOrders.ne)}
          </Link>
          {hasValidTable && (
            <button
              type="button"
              onClick={() => setCallModalOpen(true)}
              className="hover:text-[#174A3A] whitespace-nowrap"
            >
              {t(language, UI_COPY.callWaiter.en, UI_COPY.callWaiter.ne)}
            </button>
          )}
          <button
            type="button"
            onClick={() => setLanguage(language === 'en' ? 'ne' : 'en')}
            className="hover:text-[#174A3A] whitespace-nowrap font-semibold text-[#174A3A]"
          >
            {language === 'en' ? 'नेपाली' : 'EN'}
          </button>
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {!hasValidTable && (
            <button
              type="button"
              onClick={openQrScanner}
              className="inline-flex items-center gap-1 rounded-lg border border-[#174A3A]/30 bg-[#D6A65D]/20 px-2 sm:px-3 py-1.5 text-xs font-semibold text-[#10382C] hover:bg-[#D6A65D]/35 transition-colors whitespace-nowrap shrink-0"
            >
              <QrCode className="h-3.5 w-3.5 text-[#174A3A]" />
              <span className="sm:hidden">{t(language, 'Scan QR', 'QR स्क्यान')}</span>
              <span className="hidden sm:inline">{t(language, 'Scan for Table', 'टेबल QR स्क्यान')}</span>
            </button>
          )}
          <div className="md:hidden">
            <button
              type="button"
              onClick={() => setLanguage(language === 'en' ? 'ne' : 'en')}
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#174A3A] whitespace-nowrap"
            >
              {language === 'en' ? 'नेपाली' : 'EN'}
            </button>
          </div>
          <div className="hidden sm:block">
            <PWAInstallButton compact />
          </div>
          <Link
            to="/cart"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#174A3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#10382C] transition-colors whitespace-nowrap shrink-0"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t(language, UI_COPY.cart.en, UI_COPY.cart.ne)}</span>
            {cartCount > 0 && (
              <span className="font-mono tabular-nums text-[#D6A65D]">({cartCount})</span>
            )}
          </Link>
        </div>
      </header>

      <main className="flex-1 pb-6 md:pb-12">{children}</main>

      {/* Quiet footer (Desktop + Mobile Staff Login access) */}
      <footer className="border-t border-stone-200 bg-white py-4 md:py-6 px-4 md:px-8 pb-20 md:pb-6 text-xs text-stone-500">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="text-center sm:text-left">{t(language, 'Chiya Godam · Patan Durbar Road, Lalitpur', 'चिया गोदाम · पाटन दरबार रोड, ललितपुर')}</p>
          <div className="flex flex-wrap items-center justify-center gap-4 md:gap-5">
            <span className="hidden md:inline">{t(language, 'Open 06:30 AM – 08:30 PM', 'खुला ६:३० बिहान – ८:३० बेलुका')}</span>
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-[#F8F5EE] px-3 py-1.5 md:border-0 md:bg-transparent md:px-0 md:py-0 font-medium text-[#174A3A] md:text-stone-500 hover:text-[#174A3A]"
            >
              <ShieldCheck className="h-3.5 w-3.5 md:hidden" />
              {t(language, UI_COPY.staffLogin.en, UI_COPY.staffLogin.ne)}
            </Link>
          </div>
        </div>
      </footer>

      {/* Mobile sticky thumb bar */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 grid grid-cols-4 h-16 border-t border-stone-200 bg-white/95 backdrop-blur pb-safe">
        <Link
          to={guestBinding ? `/t/${guestBinding.tableToken}` : '/'}
          className={`flex flex-col items-center justify-center text-[11px] font-medium ${
            location.pathname === '/' || location.pathname.startsWith('/t/')
              ? 'text-[#174A3A]'
              : 'text-stone-500'
          }`}
        >
          <UtensilsCrossed className="h-5 w-5" />
          <span className="mt-0.5">{t(language, 'Menu', 'मेनु')}</span>
        </Link>
        <button
          type="button"
          disabled={!hasValidTable}
          onClick={() => setCallModalOpen(true)}
          className="flex flex-col items-center justify-center text-[11px] font-medium text-stone-600 disabled:opacity-40"
        >
          <BellRing className="h-5 w-5" />
          <span className="mt-0.5">{t(language, 'Call', 'बोलाउनुहोस्')}</span>
        </button>
        <Link
          to="/my-orders"
          className={`flex flex-col items-center justify-center text-[11px] font-medium ${
            location.pathname === '/my-orders' ? 'text-[#174A3A]' : 'text-stone-500'
          }`}
        >
          <ClipboardList className="h-5 w-5" />
          <span className="mt-0.5">{t(language, 'Orders', 'अर्डर')}</span>
        </Link>
        <Link
          to="/cart"
          className={`relative flex flex-col items-center justify-center text-[11px] font-medium ${
            location.pathname === '/cart' ? 'text-[#174A3A]' : 'text-stone-500'
          }`}
        >
          <ShoppingBag className="h-5 w-5" />
          <span className="mt-0.5">{t(language, 'Cart', 'कार्ट')}</span>
          {cartCount > 0 && (
            <span className="absolute top-1.5 right-[22%] min-w-[16px] h-4 px-1 rounded-full bg-[#174A3A] text-white text-[10px] font-mono tabular-nums flex items-center justify-center">
              {cartCount}
            </span>
          )}
        </Link>
      </nav>

      {/* Call Waiter Sheet */}
      {callModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-2 mb-4">
              <div>
                <h3 className="text-lg font-semibold text-[#202824]">
                  {t(language, 'Call waiter', 'वेटर बोलाउनुहोस्')}
                </h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  {activeTableName || guestBinding?.tableName}
                </p>
              </div>
              <button type="button" onClick={() => setCallModalOpen(false)} aria-label="Close" className="p-1.5 text-stone-400 hover:text-stone-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2">
              {REASONS.map((reason) => (
                <button
                  key={reason}
                  type="button"
                  disabled={callingReason !== null}
                  onClick={() => handleCallWaiter(reason)}
                  className="w-full min-h-[48px] flex items-center justify-between rounded-xl border border-stone-200 bg-[#F8F5EE]/60 px-4 py-3 text-sm font-medium text-[#202824] hover:border-[#174A3A] hover:bg-[#174A3A]/5 transition-colors disabled:opacity-60"
                >
                  <span>{labelRequestReason(reason, language)}</span>
                  {callingReason === reason ? (
                    <span className="text-xs text-[#174A3A]">Sending...</span>
                  ) : (
                    <Check className="h-4 w-4 text-stone-300" />
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      <QrScannerModal open={qrScannerOpen} onClose={closeQrScanner} />
    </div>
  );
};
