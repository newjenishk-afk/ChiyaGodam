import React, { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Minus, Plus, Trash2, QrCode, CheckCircle2, ArrowLeft } from 'lucide-react';
import { CustomerShell } from '../../components/CustomerShell';
import { ProductVisual } from '../../components/ProductVisual';
import { useApp } from '../../context/AppContext';
import { calculateCartSubtotalPaisa, formatNPR } from '../../lib/money';
import { dataService } from '../../services/dataService';
import { t, UI_COPY } from '../../lib/i18n';

export const CartPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    language,
    guestBinding,
    openQrScanner,
    cart,
    updateCartQty,
    removeCartItem,
    clearCart,
    toast,
    triggerSyncNow,
  } = useApp();

  const [submitting, setSubmitting] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<{ orderNumber: string; tableName: string } | null>(null);
  const retryKeyRef = useRef<string | null>(null);

  const subtotalPaisa = calculateCartSubtotalPaisa(cart);
  const hasValidTable = Boolean(guestBinding?.tableToken && guestBinding?.guestSessionId);

  const handleSubmit = async () => {
    if (!hasValidTable || !guestBinding || cart.length === 0 || submitting) return;
    setSubmitting(true);
    // Stable retry key protects against double-tap and network retries
    if (!retryKeyRef.current) {
      retryKeyRef.current = `qr-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    }
    try {
      const order = await dataService.placeGuestOrder({
        guestSessionId: guestBinding.guestSessionId,
        tableToken: guestBinding.tableToken,
        idempotencyKey: retryKeyRef.current,
        items: cart.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          optionIds: item.options.map((o) => o.optionId),
          notes: item.notes,
        })),
      });
      retryKeyRef.current = null;
      clearCart();
      triggerSyncNow();
      setConfirmedOrder({ orderNumber: order.orderNumber, tableName: order.tableName });
      toast({
        tone: 'success',
        title: t(language, `Order ${order.orderNumber} sent`, `अर्डर ${order.orderNumber} पठाइयो`),
        description: t(language, 'Waiting for staff acceptance.', 'कर्मचारीको स्वीकृतिको प्रतीक्षामा।'),
      });
    } catch (err) {
      // Keep the cart intact on any error!
      toast({
        tone: 'error',
        title: t(language, 'Could not place order', 'अर्डर पठाउन सकिएन'),
        description: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <CustomerShell activeTableName={guestBinding?.tableName} hasValidTable={hasValidTable}>
      <div className="max-w-3xl mx-auto px-4 lg:px-8 pt-6 space-y-6">
        <div className="flex items-center justify-between">
          <Link
            to={guestBinding ? `/t/${guestBinding.tableToken}` : '/'}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#174A3A] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            {t(language, 'Back to menu', 'मेनुमा फर्कनुहोस्')}
          </Link>
          {guestBinding && (
            <span className="text-xs font-medium text-stone-600">
              {language === 'ne' ? guestBinding.tableNameNe : guestBinding.tableName}
            </span>
          )}
        </div>

        <h1 className="text-2xl font-bold tracking-tight text-[#202824]">
          {t(language, 'Your Cart', 'तपाईंको कार्ट')}
        </h1>

        {confirmedOrder ? (
          <div className="rounded-2xl border border-emerald-200 bg-white p-8 text-center space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-[#202824]">
                {t(language, 'Order sent successfully', 'अर्डर सफलतापूर्वक पठाइयो')}
              </h2>
              <p className="mt-1 text-sm text-stone-600">
                <span className="font-mono font-semibold text-[#174A3A]">{confirmedOrder.orderNumber}</span> · {confirmedOrder.tableName}
              </p>
              <p className="mt-2 text-xs text-stone-500">
                {t(language, 'Staff will accept and prepare your order shortly.', 'कर्मचारीले तपाईंको अर्डर छिट्टै स्वीकार गरी तयार गर्नुहुनेछ।')}
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate('/my-orders')}
                className="min-h-[44px] rounded-xl bg-[#174A3A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#10382C]"
              >
                {t(language, 'Track my order', 'मेरो अर्डर हेर्नुहोस्')}
              </button>
              <button
                type="button"
                onClick={() => navigate(guestBinding ? `/t/${guestBinding.tableToken}` : '/')}
                className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-5 py-2.5 text-sm font-medium text-[#202824]"
              >
                {t(language, 'Add more items', 'थप परिकार थप्नुहोस्')}
              </button>
            </div>
          </div>
        ) : cart.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center space-y-4">
            <p className="text-stone-600">{t(language, 'Your cart is empty.', 'तपाईंको कार्ट खाली छ।')}</p>
            <Link
              to={guestBinding ? `/t/${guestBinding.tableToken}` : '/'}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#174A3A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#10382C]"
            >
              {t(language, 'Browse menu', 'मेनु हेर्नुहोस्')}
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {!hasValidTable && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <QrCode className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
                  <p className="text-sm text-amber-900">
                    {t(language, UI_COPY.scanPromptTitle.en, UI_COPY.scanPromptTitle.ne)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openQrScanner}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[#174A3A] px-3.5 text-xs font-semibold text-white hover:bg-[#10382C]"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  {t(language, 'Scan for Table', 'QR स्क्यान')}
                </button>
              </div>
            )}

            <div className="rounded-2xl border border-stone-200 bg-white divide-y divide-stone-100">
              {cart.map((item) => {
                const lineTotal = (item.unitPricePaisa + item.optionsTotalPaisa) * item.quantity;
                return (
                  <div key={item.key} className="p-4 flex items-center gap-4">
                    <div className="h-16 w-16 rounded-xl overflow-hidden shrink-0 bg-stone-100">
                      <ProductVisual imageUrl={item.imageUrl} visualKey={item.visualKey} alt={item.productName} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-sm text-[#202824]">
                        {language === 'ne' ? item.productNameNe : item.productName}
                      </p>
                      {item.options.length > 0 && (
                        <p className="text-xs text-stone-500 mt-0.5">
                          {item.options.map((o) => (language === 'ne' ? o.labelNe : o.label)).join(' · ')}
                        </p>
                      )}
                      {item.notes && <p className="text-xs text-stone-500 mt-0.5 italic">“{item.notes}”</p>}
                      <p className="font-mono text-xs text-[#174A3A] mt-1 tabular-nums">{formatNPR(lineTotal)}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.key, item.quantity - 1)}
                        aria-label={`Decrease ${item.productName}`}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 hover:bg-stone-50"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-6 text-center font-mono text-sm font-semibold tabular-nums">{item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.key, item.quantity + 1)}
                        aria-label={`Increase ${item.productName}`}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 hover:bg-stone-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeCartItem(item.key)}
                        aria-label={`Remove ${item.productName}`}
                        className="ml-1 flex h-9 w-9 items-center justify-center rounded-lg text-stone-400 hover:text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
              {hasValidTable && guestBinding && (
                <div className="flex items-center justify-between text-xs text-stone-600 pb-3 border-b border-stone-100">
                  <span>{t(language, 'Table (read-only)', 'टेबल (स्वतः चयनित)')}</span>
                  <span className="font-semibold text-[#202824]">
                    {language === 'ne' ? guestBinding.tableNameNe : guestBinding.tableName}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-sm text-stone-600">{t(language, UI_COPY.subtotal.en, UI_COPY.subtotal.ne)}</span>
                <span className="font-mono text-xl font-bold text-[#174A3A] tabular-nums">{formatNPR(subtotalPaisa)}</span>
              </div>
              <button
                type="button"
                disabled={!hasValidTable || submitting}
                onClick={handleSubmit}
                className="w-full min-h-[48px] rounded-xl bg-[#174A3A] px-5 py-3 text-sm font-semibold text-white hover:bg-[#10382C] disabled:bg-stone-200 disabled:text-stone-500 transition-colors"
              >
                {submitting
                  ? t(language, 'Sending order...', 'अर्डर पठाउँदै...')
                  : t(language, UI_COPY.placeOrder.en, UI_COPY.placeOrder.ne)}
              </button>
            </div>
          </div>
        )}
      </div>
    </CustomerShell>
  );
};
