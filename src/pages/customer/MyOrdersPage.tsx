import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, QrCode, CheckCircle2, Clock } from 'lucide-react';
import { CustomerShell } from '../../components/CustomerShell';
import { useApp } from '../../context/AppContext';
import { dataService } from '../../services/dataService';
import { formatNPR } from '../../lib/money';
import { formatKathmanduTime } from '../../lib/dates';
import { labelOrderStatus, labelRequestReason, labelRequestStatus, t } from '../../lib/i18n';
import type { OrderStatus } from '../../types/domain';

const TIMELINE_STEPS: OrderStatus[] = ['pending', 'accepted', 'preparing', 'ready', 'served'];

export const MyOrdersPage: React.FC = () => {
  const { language, guestBinding, setGuestBinding, cartTableId, replaceCartWithTable, openQrScanner, toast, markSynced } = useApp();
  const endedSessionIdRef = useRef<string | null>(null);

  const ordersQuery = useQuery({
    queryKey: ['guest-snapshot', guestBinding?.tableToken, guestBinding?.guestSessionId],
    enabled: Boolean(guestBinding?.tableToken && guestBinding?.guestSessionId),
    queryFn: async () => {
      const snap = await dataService.getGuestSnapshot(
        guestBinding!.guestSessionId,
        guestBinding!.tableToken
      );
      markSynced(snap.syncedAt);
      return snap;
    },
    retry: false,
    refetchInterval: 3000,
  });

  useEffect(() => {
    if (ordersQuery.error && guestBinding && endedSessionIdRef.current !== guestBinding.guestSessionId) {
      endedSessionIdRef.current = guestBinding.guestSessionId;
      if (cartTableId === guestBinding.tableId) {
        replaceCartWithTable(null, true);
      }
      setGuestBinding(null);
      toast({
        tone: 'info',
        title: t(language, 'Your table session has ended', 'तपाईंको टेबल सत्र समाप्त भयो'),
        description: t(
          language,
          'Bill paid or table closed. Scan a table QR to order again.',
          'बिल तिरियो वा टेबल बन्द भयो। फेरि अर्डर गर्न QR स्क्यान गर्नुहोस्।'
        ),
      });
    }
  }, [ordersQuery.error, guestBinding, cartTableId, replaceCartWithTable, setGuestBinding, toast, language]);

  const orders = ordersQuery.data?.myOrders || [];
  const requests = ordersQuery.data?.myRequests || [];

  return (
    <CustomerShell activeTableName={guestBinding?.tableName} hasValidTable={Boolean(guestBinding && !ordersQuery.error)}>
      <div className="max-w-3xl mx-auto px-4 lg:px-8 pt-6 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#202824]">
              {t(language, 'My Orders', 'मेरो अर्डर')}
            </h1>
            {guestBinding && (
              <p className="text-xs text-stone-500 mt-0.5">
                {language === 'ne' ? guestBinding.tableNameNe : guestBinding.tableName} · {guestBinding.guestRef}
              </p>
            )}
          </div>
          {guestBinding && (
            <button
              type="button"
              onClick={() => ordersQuery.refetch()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t(language, 'Refresh', 'रिफ्रेस')}
            </button>
          )}
        </div>

        {!guestBinding ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center space-y-4">
            <QrCode className="h-8 w-8 text-[#174A3A] mx-auto" />
            <p className="font-semibold text-[#202824]">
              {t(language, 'No active table session', 'कुनै सक्रिय टेबल सत्र छैन')}
            </p>
            <p className="text-sm text-stone-600">
              {t(language, 'Scan the QR code at your table to view your private order status.', 'आफ्नो अर्डर स्थिति हेर्न टेबलको QR स्क्यान गर्नुहोस्।')}
            </p>
            <button
              type="button"
              onClick={openQrScanner}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#174A3A] px-5 text-sm font-semibold text-white hover:bg-[#10382C]"
            >
              <QrCode className="h-4 w-4" />
              {t(language, 'Scan for Table', 'टेबल QR स्क्यान')}
            </button>
          </div>
        ) : ordersQuery.error ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
            {ordersQuery.error instanceof Error ? ordersQuery.error.message : 'Your visit has ended. Please scan again.'}
          </div>
        ) : (
          <>
            {requests.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="text-sm font-semibold text-stone-700">
                  {t(language, 'My waiter calls', 'मेरो वेटर अनुरोध')}
                </h2>
                <div className="space-y-2">
                  {requests.map((req) => (
                    <div key={req.id} className="rounded-xl border border-stone-200 bg-white px-4 py-3 flex items-center justify-between gap-3 text-sm">
                      <div>
                        <p className="font-medium text-[#202824]">
                          {labelRequestReason(req.reason, language)}
                        </p>
                        <p className="text-xs text-stone-500 font-mono">{req.requestNumber} · {formatKathmanduTime(req.createdAt)}</p>
                      </div>
                      <span className={`text-xs font-semibold ${
                        req.status === 'completed' ? 'text-emerald-700' : req.status === 'acknowledged' ? 'text-sky-700' : 'text-amber-700'
                      }`}>
                        {labelRequestStatus(req.status, language)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {orders.length === 0 ? (
              <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center space-y-4">
                <p className="text-sm text-stone-600">
                  {t(language, 'You have not placed an order yet.', 'तपाईंले अझै अर्डर गर्नुभएको छैन।')}
                </p>
                <Link
                  to={`/t/${guestBinding.tableToken}`}
                  className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-[#174A3A] px-5 py-2 text-sm font-semibold text-white"
                >
                  {t(language, 'Browse menu', 'मेनु हेर्नुहोस्')}
                </Link>
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((order) => {
                  const stepIdx = TIMELINE_STEPS.indexOf(order.status);
                  return (
                    <article key={order.id} className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-mono text-sm font-semibold text-[#174A3A]">{order.orderNumber}</p>
                          <p className="text-xs text-stone-500 mt-0.5">
                            {formatKathmanduTime(order.createdAt)} · {order.tableName}
                          </p>
                        </div>
                        <span className={`text-xs font-semibold ${
                          order.status === 'cancelled'
                            ? 'text-red-700'
                            : order.status === 'served'
                            ? 'text-emerald-700'
                            : 'text-[#95603D]'
                        }`}>
                          {labelOrderStatus(order.status, language)}
                        </span>
                      </div>

                      {order.status === 'cancelled' ? (
                        <p className="text-xs text-red-700 bg-red-50 rounded-lg px-3 py-2">
                          {order.cancelReason || t(language, 'Order cancelled by staff', 'कर्मचारीद्वारा अर्डर रद्द गरियो')}
                        </p>
                      ) : (
                        <div className="grid grid-cols-5 gap-1.5">
                          {TIMELINE_STEPS.map((st, idx) => {
                            const reached = stepIdx >= idx;
                            return (
                              <div key={st} className="text-center">
                                <div className={`h-1.5 rounded-full ${reached ? 'bg-[#174A3A]' : 'bg-stone-200'}`} />
                                <p className={`mt-1.5 text-[10px] font-medium truncate ${reached ? 'text-[#174A3A]' : 'text-stone-400'}`}>
                                  {labelOrderStatus(st, language)}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="divide-y divide-stone-100 border-t border-stone-100 pt-2">
                        {order.items.map((item) => (
                          <div key={item.id} className="py-2 flex items-center justify-between text-sm">
                            <div className={item.isCancelled ? 'line-through text-stone-400' : ''}>
                              <span className="font-medium">{item.quantity}× {language === 'ne' ? item.productNameNe : item.productName}</span>
                              {item.options.length > 0 && (
                                <p className="text-xs text-stone-500">
                                  {item.options.map((o) => (language === 'ne' ? o.labelNe : o.label)).join(' · ')}
                                </p>
                              )}
                            </div>
                            <span className="font-mono text-xs tabular-nums text-stone-700">
                              {formatNPR(item.lineTotalPaisa)}
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="flex items-center justify-between border-t border-stone-100 pt-3">
                        <span className="inline-flex items-center gap-1.5 text-xs text-stone-500">
                          {order.status === 'served' ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                          ) : (
                            <Clock className="h-3.5 w-3.5 text-[#95603D]" />
                          )}
                          {t(language, 'Round total', 'राउन्ड जम्मा')}
                        </span>
                        <span className="font-mono text-sm font-bold text-[#174A3A] tabular-nums">
                          {formatNPR(order.subtotalPaisa)}
                        </span>
                      </div>
                    </article>
                  );
                })}
                <Link
                  to={`/t/${guestBinding.tableToken}`}
                  className="block w-full text-center min-h-[46px] leading-[46px] rounded-xl border border-[#174A3A]/25 bg-white text-sm font-semibold text-[#174A3A] hover:bg-[#174A3A] hover:text-white transition-colors"
                >
                  {t(language, 'Order another round', 'अर्को राउन्ड अर्डर गर्नुहोस्')}
                </Link>
              </div>
            )}
          </>
        )}
      </div>
    </CustomerShell>
  );
};
