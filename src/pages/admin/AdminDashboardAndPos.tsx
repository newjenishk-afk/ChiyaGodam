import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Search, ArrowRightLeft, XCircle, Minus, Plus, Receipt, QrCode, ShoppingBag, BookOpenCheck, Trash2, RotateCcw } from 'lucide-react';
import { StaffShell } from '../../components/StaffShell';
import { PosOrderWorkspace } from '../../components/PosOrderWorkspace';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useStaffSnapshot } from '../../hooks/useStaffSnapshot';
import { useApp } from '../../context/AppContext';
import { formatNPR } from '../../lib/money';
import { addDaysToDateKey, formatElapsed, formatKathmanduTime, isCreditOverdue } from '../../lib/dates';
import { deriveTableSummary } from '../../lib/tableStatus';
import { getNextOrderStatus, getTableStatusClasses, labelOrderStatus, labelPaymentMethod, labelTableStatus, t } from '../../lib/i18n';
import { dataService } from '../../services/dataService';
import type { Order, OrderStatus } from '../../types/domain';

export function useAdminCounts() {
  const query = useStaffSnapshot();
  const snap = query.data;
  const pendingOrdersCount = snap ? snap.orders.filter((o) => o.status === 'pending').length : 0;
  const openRequestsCount = snap ? snap.waiterRequests.filter((r) => r.status !== 'completed').length : 0;
  const unreadNotificationsCount = snap ? snap.notifications.filter((n) => !n.isRead).length : 0;
  return { query, snap, pendingOrdersCount, openRequestsCount, unreadNotificationsCount };
}

export const AdminDashboardPage: React.FC = () => {
  const { language } = useApp();
  const { query, snap, pendingOrdersCount, openRequestsCount, unreadNotificationsCount } = useAdminCounts();
  const [chartPeriod, setChartPeriod] = useState<'7d' | '14d'>('7d');

  const today = snap?.businessDate || '';
  const todayPayments = useMemo(
    () => (snap?.payments || []).filter((p) => p.businessDate === today),
    [snap?.payments, today]
  );
  const todayCollectionsPaisa = todayPayments.reduce((s, p) => s + p.amountDuePaisa, 0);
  const cashPaisa = todayPayments.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amountDuePaisa, 0);
  const digitalPaisa = todayCollectionsPaisa - cashPaisa;

  const outstandingCredits = (snap?.credits || []).filter((c) => c.status === 'outstanding');
  const outstandingCreditPaisa = outstandingCredits.reduce((s, c) => s + c.amountPaisa, 0);
  const overdueCreditCount = outstandingCredits.filter((c) => isCreditOverdue(c.dueDate, today, c.status)).length;

  const activeTables = (snap?.tables || []).filter((tb) => tb.lifecycleStatus === 'active');
  const summaries = activeTables.map((tb) =>
    deriveTableSummary(tb, snap!.sessions, snap!.orders, snap!.waiterRequests)
  );
  const occupiedCount = summaries.filter((s) => s.session !== null).length;
  const unpaidSubtotalPaisa = summaries.reduce((s, tb) => s + tb.subtotalPaisa, 0);
  const avgBillPaisa = todayPayments.length > 0 ? Math.round(todayCollectionsPaisa / todayPayments.length) : 0;

  const chartData = useMemo(() => {
    if (!snap) return [];
    const days = chartPeriod === '7d' ? 7 : 14;
    const rows = [];
    for (let i = days - 1; i >= 0; i--) {
      const key = addDaysToDateKey(today, -i);
      const total = snap.payments
        .filter((p) => p.businessDate === key)
        .reduce((s, p) => s + p.amountDuePaisa, 0);
      rows.push({ date: key.slice(5), amount: Math.round(total / 100) });
    }
    return rows;
  }, [snap, chartPeriod, today]);

  const bestSellers = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; revenuePaisa: number }>();
    for (const ord of snap?.orders || []) {
      if (ord.status === 'cancelled') continue;
      for (const item of ord.items) {
        if (item.isCancelled) continue;
        const curr = map.get(item.productId) || { name: item.productName, qty: 0, revenuePaisa: 0 };
        curr.qty += item.quantity;
        curr.revenuePaisa += item.lineTotalPaisa;
        map.set(item.productId, curr);
      }
    }
    return [...map.values()].sort((a, b) => b.qty - a.qty).slice(0, 5);
  }, [snap?.orders]);

  return (
    <StaffShell
      role="admin"
      title={t(language, 'Admin Dashboard', 'प्रशासक ड्यासबोर्ड')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
      unreadNotificationsCount={unreadNotificationsCount}
    >
      {query.isLoading || !snap ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 rounded-2xl bg-white border border-stone-200 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Quick Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-stone-600 font-mono">
              Asia/Kathmandu · {snap.businessDate}
            </p>
            <div className="flex flex-wrap gap-2">
              <Link
                to="/admin/pos"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#174A3A] px-3.5 text-xs font-semibold text-white hover:bg-[#10382C]"
              >
                <ShoppingBag className="h-3.5 w-3.5" />
                {t(language, 'Counter POS', 'काउन्टर POS')}
              </Link>
              <Link
                to="/admin/billing"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 text-xs font-semibold text-[#202824] hover:bg-stone-50"
              >
                <Receipt className="h-3.5 w-3.5" />
                {t(language, 'Billing', 'बिलिङ')}
              </Link>
              <Link
                to="/admin/credits"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 text-xs font-semibold text-[#202824] hover:bg-stone-50"
              >
                <BookOpenCheck className="h-3.5 w-3.5" />
                {t(language, 'Udharo', 'उधारो')}
              </Link>
              <Link
                to="/admin/qr-codes"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 text-xs font-semibold text-[#202824] hover:bg-stone-50"
              >
                <QrCode className="h-3.5 w-3.5" />
                {t(language, 'Table QRs', 'QR कार्ड')}
              </Link>
            </div>
          </div>

          {/* Primary KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-stone-200 bg-white p-5">
              <p className="text-xs text-stone-500">{t(language, "Today's Collections", 'आजको संकलन')}</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#174A3A] tabular-nums">{formatNPR(todayCollectionsPaisa)}</p>
              <p className="mt-1 text-[11px] text-stone-500 font-mono tabular-nums">
                Cash {formatNPR(cashPaisa)} · Digital {formatNPR(digitalPaisa)}
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-5">
              <p className="text-xs text-stone-500">{t(language, 'Outstanding Udharo', 'बाँकी उधारो')}</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#95603D] tabular-nums">{formatNPR(outstandingCreditPaisa)}</p>
              <p className="mt-1 text-[11px] text-stone-500">
                {outstandingCredits.length} unpaid · {overdueCreditCount} overdue
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-5">
              <p className="text-xs text-stone-500">{t(language, 'Unpaid Active Tables', 'खुला टेबल बिल')}</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#202824] tabular-nums">{formatNPR(unpaidSubtotalPaisa)}</p>
              <p className="mt-1 text-[11px] text-stone-500">
                {occupiedCount} occupied · {activeTables.length - occupiedCount} available
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-5">
              <p className="text-xs text-stone-500">{t(language, 'Orders & Avg Bill', 'अर्डर र औसत बिल')}</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#202824] tabular-nums">{snap.orders.length}</p>
              <p className="mt-1 text-[11px] text-stone-500 font-mono tabular-nums">
                Avg bill {formatNPR(avgBillPaisa)} · {openRequestsCount} calls
              </p>
            </div>
          </div>

          {/* Chart + Best Sellers */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 rounded-2xl border border-stone-200 bg-white p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold text-[#202824]">
                  {t(language, 'Collected Revenue (NPR)', 'संकलित आम्दानी (रु)')}
                </h2>
                <div className="flex gap-1 bg-stone-100 p-0.5 rounded-lg text-xs font-medium">
                  {(['7d', '14d'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setChartPeriod(p)}
                      className={`px-2.5 py-1 rounded-md ${chartPeriod === p ? 'bg-white text-[#174A3A] shadow-sm' : 'text-stone-600'}`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              <div className="h-64 w-full">
                {chartData.every((d) => d.amount === 0) ? (
                  <div className="h-full w-full rounded-xl border border-dashed border-stone-200 bg-[#F8F5EE]/50 flex items-center justify-center p-6 text-center">
                    <p className="text-sm text-stone-500">
                      {t(
                        language,
                        'No collected payments in this range yet. Completed cash and digital bills appear here.',
                        'यस अवधिमा कुनै भुक्तानी संकलन भएको छैन। सम्पन्न नगद र डिजिटल बिलहरू यहाँ देखिनेछन्।'
                      )}
                    </p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#57534e' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#57534e' }} tickFormatter={(v) => `Rs. ${v}`} width={64} />
                      <Tooltip formatter={(val) => [`Rs. ${val}`, 'Collected']} />
                      <Bar dataKey="amount" fill="#174A3A" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="lg:col-span-4 rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
              <h2 className="text-base font-semibold text-[#202824]">
                {t(language, 'Best sellers', 'सर्वाधिक बिक्री')}
              </h2>
              {bestSellers.length === 0 ? (
                <p className="text-xs text-stone-500 py-8 text-center">
                  {t(language, 'Orders placed today will appear here.', 'आजको अर्डरहरू यहाँ देखिनेछन्।')}
                </p>
              ) : (
                <div className="space-y-3">
                  {bestSellers.map((item) => (
                    <div key={item.name} className="flex items-center justify-between text-sm">
                      <span className="font-medium text-[#202824] truncate">{item.name}</span>
                      <span className="font-mono text-xs text-stone-600 tabular-nums shrink-0">
                        {item.qty} sold · {formatNPR(item.revenuePaisa)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Tables Overview + Recent Payments */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
              <h2 className="text-base font-semibold text-[#202824]">
                {t(language, 'Floor Overview', 'टेबलहरूको अवस्था')}
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {summaries.map((ts) => {
                  const cls = getTableStatusClasses(ts.visualStatus);
                  return (
                    <Link
                      key={ts.table.id}
                      to={ts.session ? `/admin/billing?tableId=${ts.table.id}` : `/admin/pos?tableId=${ts.table.id}`}
                      className={`rounded-xl border p-3.5 transition-colors ${cls.surface}`}
                    >
                      <p className={`text-sm font-bold ${cls.text}`}>{ts.table.name}</p>
                      <p className={`text-[11px] font-medium mt-0.5 ${cls.badge}`}>{labelTableStatus(ts.visualStatus, language)}</p>
                      <p className="mt-2 font-mono text-xs font-semibold text-[#174A3A] tabular-nums">
                        {ts.subtotalPaisa > 0 ? formatNPR(ts.subtotalPaisa) : '—'}
                      </p>
                    </Link>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
              <h2 className="text-base font-semibold text-[#202824]">
                {t(language, 'Recent Payments', 'हालका भुक्तानी')}
              </h2>
              {snap.payments.length === 0 ? (
                <p className="text-xs text-stone-500 py-8 text-center">
                  {t(language, 'No completed payments yet.', 'अझै भुक्तानी भएको छैन।')}
                </p>
              ) : (
                <div className="divide-y divide-stone-100">
                  {[...snap.payments].reverse().slice(0, 5).map((p) => (
                    <div key={p.id} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-mono font-semibold text-[#202824]">{p.receiptNumber} · {p.tableName}</p>
                        <p className="text-stone-500">{labelPaymentMethod(p.method, language)} · {p.businessDate}</p>
                      </div>
                      <span className="font-mono font-semibold text-[#174A3A] tabular-nums">{formatNPR(p.amountDuePaisa)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </StaffShell>
  );
};

export const AdminPosPage: React.FC = () => {
  const { language } = useApp();
  const [params] = useSearchParams();
  const { snap, pendingOrdersCount, openRequestsCount, unreadNotificationsCount } = useAdminCounts();

  return (
    <StaffShell
      role="admin"
      title={t(language, 'Point of Sale', 'काउन्टर POS')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
      unreadNotificationsCount={unreadNotificationsCount}
    >
      {snap ? (
        <PosOrderWorkspace snap={snap} source="admin_pos" initialTableId={params.get('tableId') || undefined} />
      ) : (
        <div className="h-64 rounded-2xl bg-white border border-stone-200 animate-pulse" />
      )}
    </StaffShell>
  );
};

export const AdminOrdersPage: React.FC = () => {
  const { language, toast, triggerSyncNow } = useApp();
  const { snap, pendingOrdersCount, openRequestsCount, unreadNotificationsCount } = useAdminCounts();
  const [filter, setFilter] = useState<'active' | 'all' | OrderStatus>('active');
  const [search, setSearch] = useState('');
  const [cancelOrder, setCancelOrder] = useState<Order | null>(null);
  const [transferOrder, setTransferOrder] = useState<Order | null>(null);
  const [targetTableId, setTargetTableId] = useState('');

  const openSessionIds = useMemo(() => {
    const set = new Set<string>();
    for (const s of snap?.sessions || []) {
      if (s.status === 'open') set.add(s.id);
    }
    return set;
  }, [snap?.sessions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (snap?.orders || []).filter((o) => {
      if (filter === 'active' && (o.status === 'served' || o.status === 'cancelled')) return false;
      if (filter !== 'active' && filter !== 'all' && o.status !== filter) return false;
      if (!q) return true;
      return o.orderNumber.toLowerCase().includes(q) || o.tableName.toLowerCase().includes(q);
    });
  }, [snap?.orders, filter, search]);

  const updateStatus = async (orderId: string, status: OrderStatus, reason?: string) => {
    try {
      await dataService.updateOrderStatus(orderId, status, reason);
      triggerSyncNow();
      toast({ tone: 'success', title: `Order updated to ${status}` });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Unable to update order.' });
    }
  };

  const editQty = async (orderId: string, itemId: string, qty: number) => {
    try {
      await dataService.editOrderItem(
        orderId,
        itemId,
        qty <= 0 ? { isCancelled: true, reason: 'Returned / removed by admin' } : { quantity: qty }
      );
      triggerSyncNow();
      if (qty <= 0) {
        toast({ tone: 'info', title: t(language, 'Item returned / removed', 'परिकार हटाइयो') });
      }
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Unable to edit item.' });
    }
  };

  const restoreItem = async (orderId: string, itemId: string) => {
    try {
      await dataService.editOrderItem(orderId, itemId, { isCancelled: false });
      triggerSyncNow();
      toast({ tone: 'success', title: t(language, 'Item restored', 'परिकार पुनः थपियो') });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Unable to restore item.' });
    }
  };

  const handleTransfer = async () => {
    if (!transferOrder || !targetTableId) return;
    try {
      await dataService.transferOrder(transferOrder.id, targetTableId);
      setTransferOrder(null);
      triggerSyncNow();
      toast({ tone: 'success', title: 'Order transferred successfully' });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Transfer failed.' });
    }
  };

  return (
    <StaffShell
      role="admin"
      title={t(language, 'Live Orders', 'लाइभ अर्डरहरू')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
      unreadNotificationsCount={unreadNotificationsCount}
    >
      <div className="space-y-4">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(language, 'Search order # or table...', 'अर्डर नं वा टेबल खोज्नुहोस्...')}
              className="w-full min-h-[42px] rounded-xl border border-stone-300 bg-white pl-10 pr-4 text-sm"
            />
          </div>
          <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
            {(['active', 'all', 'pending', 'accepted', 'preparing', 'ready', 'served', 'cancelled'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`min-h-[40px] rounded-xl px-3.5 text-xs font-medium capitalize whitespace-nowrap ${
                  filter === f ? 'bg-[#174A3A] text-white' : 'bg-white border border-stone-200 text-stone-700'
                }`}
              >
                {f === 'active' ? 'Active' : f === 'all' ? 'All' : labelOrderStatus(f, language)}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-600">
            {t(language, 'No orders match this filter.', 'कुनै अर्डर फेला परेन।')}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filtered.map((order) => {
              const next = getNextOrderStatus(order.status);
              const isVisitOpen = openSessionIds.has(order.sessionId);
              return (
                <article key={order.id} className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-sm font-bold text-[#174A3A]">{order.orderNumber} · {order.tableName}</p>
                      <p className="text-xs text-stone-500 mt-0.5">
                        {order.source} {order.createdByStaffName ? `(${order.createdByStaffName})` : order.guestRef ? `(${order.guestRef})` : ''} · {formatKathmanduTime(order.createdAt)} · {formatElapsed(order.createdAt)}
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-[#95603D]">{labelOrderStatus(order.status, language)}</span>
                  </div>

                  <div className="divide-y divide-stone-100 border-t border-stone-100 pt-2">
                    {order.items.map((item) => (
                      <div key={item.id} className="py-2 flex items-center justify-between gap-2 text-sm">
                        <div className="min-w-0">
                          <p className={`font-medium truncate ${item.isCancelled ? 'line-through text-stone-400' : ''}`}>
                            {language === 'ne' ? item.productNameNe : item.productName}
                          </p>
                          {item.options.length > 0 && (
                            <p className="text-[11px] text-stone-500">{item.options.map((o) => o.label).join(', ')}</p>
                          )}
                          {item.isCancelled && (
                            <p className="text-[11px] text-red-600">{t(language, 'Returned / removed', 'हटाइयो')}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isVisitOpen && order.status !== 'cancelled' && !item.isCancelled && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => editQty(order.id, item.id, item.quantity - 1)}
                                aria-label={`Decrease ${item.productName}`}
                                className="h-7 w-7 rounded border border-stone-200 flex items-center justify-center text-xs hover:bg-stone-50"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <span className="w-5 text-center font-mono text-xs tabular-nums">{item.quantity}</span>
                              <button
                                type="button"
                                onClick={() => editQty(order.id, item.id, item.quantity + 1)}
                                aria-label={`Increase ${item.productName}`}
                                className="h-7 w-7 rounded border border-stone-200 flex items-center justify-center text-xs hover:bg-stone-50"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => editQty(order.id, item.id, 0)}
                                aria-label={`Remove ${item.productName}`}
                                title={t(language, 'Return / remove item', 'हटाउनुहोस्')}
                                className="h-7 w-7 rounded border border-red-200 text-red-600 flex items-center justify-center hover:bg-red-50"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                          {isVisitOpen && item.isCancelled && (
                            <button
                              type="button"
                              onClick={() => restoreItem(order.id, item.id)}
                              className="h-7 px-2 rounded border border-stone-200 text-[11px] font-medium text-stone-600 hover:bg-stone-50 inline-flex items-center gap-1"
                            >
                              <RotateCcw className="h-3 w-3" />
                              {t(language, 'Undo', 'फर्काउ')}
                            </button>
                          )}
                          {!isVisitOpen && (
                            <span className="font-mono text-xs text-stone-500">×{item.quantity}</span>
                          )}
                          <span className={`font-mono text-xs tabular-nums w-16 text-right ${item.isCancelled ? 'line-through text-stone-400' : ''}`}>{formatNPR(item.lineTotalPaisa)}</span>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-stone-100">
                    <span className="font-mono text-sm font-bold text-[#174A3A] tabular-nums">{formatNPR(order.subtotalPaisa)}</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {order.status !== 'cancelled' && order.status !== 'served' && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setTransferOrder(order);
                              setTargetTableId(snap?.tables.find((tb) => tb.id !== order.tableId && tb.lifecycleStatus === 'active')?.id || '');
                            }}
                            className="min-h-[36px] rounded-lg border border-stone-200 px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1"
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                            Transfer
                          </button>
                          <button
                            type="button"
                            onClick={() => setCancelOrder(order)}
                            className="min-h-[36px] rounded-lg border border-red-200 px-2.5 text-xs font-medium text-red-700 hover:bg-red-50 inline-flex items-center gap-1"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Cancel
                          </button>
                        </>
                      )}
                      {next && (
                        <button
                          type="button"
                          onClick={() => updateStatus(order.id, next)}
                          className="min-h-[36px] rounded-lg bg-[#174A3A] px-3.5 text-xs font-semibold text-white hover:bg-[#10382C]"
                        >
                          {labelOrderStatus(next, language)}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(cancelOrder)}
        destructive
        title={`Cancel ${cancelOrder?.orderNumber}?`}
        description="All items in this order will be cancelled and removed from the visit subtotal."
        confirmLabel="Cancel order"
        onCancel={() => setCancelOrder(null)}
        onConfirm={() => {
          if (cancelOrder) updateStatus(cancelOrder.id, 'cancelled', 'Cancelled by admin');
          setCancelOrder(null);
        }}
      />

      {transferOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 space-y-4 shadow-xl">
            <h3 className="text-lg font-semibold">Transfer {transferOrder.orderNumber}</h3>
            <p className="text-xs text-stone-600">Move from {transferOrder.tableName} to another active table.</p>
            <select
              value={targetTableId}
              onChange={(e) => setTargetTableId(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
            >
              {(snap?.tables || [])
                .filter((tb) => tb.id !== transferOrder.tableId && tb.lifecycleStatus === 'active')
                .map((tb) => (
                  <option key={tb.id} value={tb.id}>{tb.name}</option>
                ))}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setTransferOrder(null)} className="rounded-xl border border-stone-300 px-4 py-2 text-sm">Cancel</button>
              <button type="button" onClick={handleTransfer} className="rounded-xl bg-[#174A3A] text-white px-4 py-2 text-sm font-semibold">Transfer</button>
            </div>
          </div>
        </div>
      )}
    </StaffShell>
  );
};
