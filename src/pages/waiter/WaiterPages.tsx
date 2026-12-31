import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BellRing, Check, Clock, PlusSquare, Search, Volume2, VolumeX, LogOut, Minus, Plus, Trash2, RotateCcw, XCircle } from 'lucide-react';
import { StaffShell } from '../../components/StaffShell';
import { PosOrderWorkspace } from '../../components/PosOrderWorkspace';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useStaffSnapshot } from '../../hooks/useStaffSnapshot';
import { useApp } from '../../context/AppContext';
import { deriveTableSummary } from '../../lib/tableStatus';
import { formatNPR } from '../../lib/money';
import { formatElapsed, formatKathmanduTime } from '../../lib/dates';
import { playLoudBell, unlockBellAudio } from '../../lib/bellSound';
import {
  getNextOrderStatus,
  getTableStatusClasses,
  labelOrderStatus,
  labelRequestReason,
  labelRequestStatus,
  labelTableStatus,
  t,
} from '../../lib/i18n';
import { dataService } from '../../services/dataService';
import type { Order, OrderStatus } from '../../types/domain';

function useWaiterCounts() {
  const query = useStaffSnapshot();
  const snap = query.data;
  const pendingOrdersCount = snap ? snap.orders.filter((o) => o.status === 'pending').length : 0;
  const openRequestsCount = snap ? snap.waiterRequests.filter((r) => r.status !== 'completed').length : 0;
  return { query, snap, pendingOrdersCount, openRequestsCount };
}

export const WaiterDashboardPage: React.FC = () => {
  const { language, session, toast, triggerSyncNow } = useApp();
  const { query, snap, pendingOrdersCount, openRequestsCount } = useWaiterCounts();

  const tables = useMemo(
    () =>
      (snap?.tables || [])
        .filter((tb) => tb.lifecycleStatus === 'active')
        .map((tb) => deriveTableSummary(tb, snap!.sessions, snap!.orders, snap!.waiterRequests)),
    [snap]
  );

  const activeTablesCount = tables.filter((tb) => tb.session !== null).length;
  const availableTablesCount = tables.filter((tb) => tb.session === null).length;
  const readyOrdersCount = snap ? snap.orders.filter((o) => o.status === 'ready').length : 0;
  const billRequestsCount = snap
    ? snap.waiterRequests.filter((r) => r.status !== 'completed' && r.reason === 'request_bill').length
    : 0;
  const openRequests = snap ? snap.waiterRequests.filter((r) => r.status !== 'completed') : [];

  const handleRequestAction = async (id: string, status: 'acknowledged' | 'completed') => {
    try {
      await dataService.updateWaiterRequest(id, status);
      triggerSyncNow();
      toast({ tone: 'success', title: `Request ${status}` });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Failed to update request.' });
    }
  };

  return (
    <StaffShell
      role="waiter"
      title={t(language, 'Waiter Dashboard', 'वेटर ड्यासबोर्ड')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
    >
      {query.isLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-24 rounded-2xl bg-white border border-stone-200 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm text-stone-600">
                {t(language, 'Welcome back,', 'स्वागत छ,')} <span className="font-semibold text-[#202824]">{session?.user.displayName}</span>
              </p>
            </div>
            <Link
              to="/waiter/new-order"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#174A3A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#10382C]"
            >
              <PlusSquare className="h-4 w-4" />
              {t(language, 'New order', 'नयाँ अर्डर')}
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
            {[
              { label: t(language, 'Active tables', 'व्यस्त टेबल'), value: activeTablesCount },
              { label: t(language, 'Available', 'खाली'), value: availableTablesCount },
              { label: t(language, 'Pending orders', 'प्रतीक्षारत'), value: pendingOrdersCount },
              { label: t(language, 'Ready to serve', 'तयार अर्डर'), value: readyOrdersCount },
              { label: t(language, 'Open calls', 'खुला अनुरोध'), value: openRequestsCount },
              { label: t(language, 'Bill requests', 'बिल माग'), value: billRequestsCount },
            ].map((stat) => (
              <div key={stat.label} className="rounded-2xl border border-stone-200 bg-white p-4">
                <p className="text-xs text-stone-500">{stat.label}</p>
                <p className="mt-1 font-mono text-2xl font-bold text-[#174A3A] tabular-nums">{stat.value}</p>
              </div>
            ))}
          </div>

          {openRequests.length > 0 && (
            <section className="rounded-2xl border border-purple-200 bg-purple-50/50 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-purple-950 flex items-center gap-2">
                  <BellRing className="h-4 w-4 text-purple-700" />
                  {t(language, 'Active customer requests', 'सक्रिय ग्राहक अनुरोध')} ({openRequests.length})
                </h2>
                <Link to="/waiter/requests" className="text-xs font-medium text-purple-800 hover:underline">
                  {t(language, 'View all', 'सबै हेर्नुहोस्')}
                </Link>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {openRequests.slice(0, 4).map((req) => (
                  <div key={req.id} className="rounded-xl bg-white border border-purple-200 p-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[#202824]">
                        {req.tableName} · {labelRequestReason(req.reason, language)}
                      </p>
                      <p className="text-xs text-stone-500 font-mono">
                        {req.requestNumber} · {labelRequestStatus(req.status, language)} · {formatElapsed(req.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {req.status === 'open' && (
                        <button
                          type="button"
                          onClick={() => handleRequestAction(req.id, 'acknowledged')}
                          className="min-h-[38px] rounded-lg border border-sky-300 bg-sky-50 px-3 text-xs font-semibold text-sky-900"
                        >
                          {t(language, 'Acknowledge', 'जानकारी')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRequestAction(req.id, 'completed')}
                        className="min-h-[38px] rounded-lg bg-[#174A3A] px-3 text-xs font-semibold text-white"
                      >
                        {t(language, 'Done', 'पूरा')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="text-base font-semibold text-[#202824]">
              {t(language, 'Tables overview', 'टेबलहरूको अवस्था')}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {tables.map((ts) => {
                const cls = getTableStatusClasses(ts.visualStatus);
                return (
                  <Link
                    key={ts.table.id}
                    to={`/waiter/new-order?tableId=${ts.table.id}`}
                    className={`rounded-2xl border p-5 transition-colors flex flex-col justify-between min-h-[140px] ${cls.surface}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className={`text-lg font-bold ${cls.text}`}>
                          {language === 'ne' ? ts.table.nameNe : ts.table.name}
                        </p>
                        <p className={`text-xs font-medium mt-0.5 ${cls.badge}`}>
                          {labelTableStatus(ts.visualStatus, language)}
                        </p>
                      </div>
                      <span className="font-mono text-xs text-stone-600 tabular-nums">
                        {ts.table.seats} {t(language, 'seats', 'सिट')}
                      </span>
                    </div>
                    <div className="mt-4 flex items-end justify-between text-xs text-stone-700">
                      <div className="space-y-0.5">
                        <p>{ts.activeOrderCount} {t(language, 'rounds', 'राउन्ड')}</p>
                        {ts.session && <p>{formatElapsed(ts.session.openedAt)}</p>}
                      </div>
                      <span className="font-mono text-base font-bold text-[#174A3A] tabular-nums">
                        {formatNPR(ts.subtotalPaisa)}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </StaffShell>
  );
};

export const WaiterTablesPage: React.FC = () => {
  const { language } = useApp();
  const { snap, pendingOrdersCount, openRequestsCount } = useWaiterCounts();
  const tables = (snap?.tables || [])
    .filter((tb) => tb.lifecycleStatus === 'active')
    .map((tb) => deriveTableSummary(tb, snap!.sessions, snap!.orders, snap!.waiterRequests));

  return (
    <StaffShell
      role="waiter"
      title={t(language, 'Tables', 'टेबलहरू')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {tables.map((ts) => {
          const cls = getTableStatusClasses(ts.visualStatus);
          return (
            <div key={ts.table.id} className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 ${cls.surface}`}>
              <div className="flex items-start justify-between">
                <div>
                  <h2 className={`text-xl font-bold ${cls.text}`}>
                    {language === 'ne' ? ts.table.nameNe : ts.table.name}
                  </h2>
                  <p className={`text-xs font-semibold mt-0.5 ${cls.badge}`}>
                    {labelTableStatus(ts.visualStatus, language)}
                  </p>
                </div>
                <span className="font-mono text-lg font-bold text-[#174A3A] tabular-nums">
                  {formatNPR(ts.subtotalPaisa)}
                </span>
              </div>
              <div className="text-xs text-stone-700 flex items-center justify-between">
                <span>{ts.activeOrderCount} {t(language, 'rounds', 'राउन्ड')} · {ts.openRequests.length} {t(language, 'calls', 'अनुरोध')}</span>
                {ts.session && <span>{formatElapsed(ts.session.openedAt)}</span>}
              </div>
              <Link
                to={`/waiter/new-order?tableId=${ts.table.id}`}
                className="w-full text-center min-h-[42px] leading-[42px] rounded-xl bg-[#174A3A] text-white text-sm font-semibold hover:bg-[#10382C]"
              >
                {ts.session ? t(language, 'Add round', 'नयाँ राउन्ड थप्नुहोस्') : t(language, 'Start order', 'अर्डर सुरु गर्नुहोस्')}
              </Link>
            </div>
          );
        })}
      </div>
    </StaffShell>
  );
};

export const WaiterOrdersPage: React.FC = () => {
  const { language, toast, triggerSyncNow } = useApp();
  const { snap, pendingOrdersCount, openRequestsCount } = useWaiterCounts();
  const [filter, setFilter] = useState<'active' | 'all' | OrderStatus>('active');
  const [search, setSearch] = useState('');
  const [cancelOrder, setCancelOrder] = useState<Order | null>(null);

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

  const advance = async (orderId: string, nextStatus: OrderStatus, reason?: string) => {
    try {
      await dataService.updateOrderStatus(orderId, nextStatus, reason);
      triggerSyncNow();
      toast({
        tone: 'success',
        title: nextStatus === 'cancelled'
          ? t(language, 'Order cancelled', 'अर्डर रद्द गरियो')
          : `Order marked ${nextStatus}`,
      });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Unable to update order.' });
    }
  };

  const editQty = async (orderId: string, itemId: string, qty: number) => {
    try {
      await dataService.editOrderItem(
        orderId,
        itemId,
        qty <= 0 ? { isCancelled: true, reason: 'Returned / removed by waiter' } : { quantity: qty }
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

  return (
    <StaffShell
      role="waiter"
      title={t(language, 'Orders', 'अर्डरहरू')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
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
                {f === 'active' ? t(language, 'Active', 'सक्रिय') : f === 'all' ? t(language, 'All', 'सबै') : labelOrderStatus(f, language)}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-600">
            {t(language, 'No matching orders right now.', 'हाल कुनै अर्डर छैन।')}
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
                        {order.source === 'qr' ? 'QR' : order.createdByStaffName || order.source} · {formatKathmanduTime(order.createdAt)} · {formatElapsed(order.createdAt)}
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
                            <p className="text-[11px] text-stone-500">
                              {item.options.map((o) => (language === 'ne' ? o.labelNe : o.label)).join(', ')}
                            </p>
                          )}
                          {item.isCancelled && (
                            <p className="text-[11px] text-red-600">{t(language, 'Returned / removed', 'हटाइयो')}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isVisitOpen && !item.isCancelled && order.status !== 'cancelled' && (
                            <>
                              <button
                                type="button"
                                onClick={() => editQty(order.id, item.id, item.quantity - 1)}
                                aria-label={`Decrease ${item.productName}`}
                                className="h-7 w-7 rounded border border-stone-200 flex items-center justify-center hover:bg-stone-50"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <span className="w-5 text-center font-mono text-xs tabular-nums">{item.quantity}</span>
                              <button
                                type="button"
                                onClick={() => editQty(order.id, item.id, item.quantity + 1)}
                                aria-label={`Increase ${item.productName}`}
                                className="h-7 w-7 rounded border border-stone-200 flex items-center justify-center hover:bg-stone-50"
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
                            </>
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
                          <span className={`font-mono text-xs tabular-nums w-14 text-right ${item.isCancelled ? 'line-through text-stone-400' : ''}`}>{formatNPR(item.lineTotalPaisa)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100">
                    <span className="font-mono text-sm font-bold text-[#174A3A] tabular-nums">{formatNPR(order.subtotalPaisa)}</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isVisitOpen && order.status !== 'cancelled' && order.status !== 'served' && (
                        <button
                          type="button"
                          onClick={() => setCancelOrder(order)}
                          className="min-h-[38px] rounded-xl border border-red-200 px-3 text-xs font-medium text-red-700 hover:bg-red-50 inline-flex items-center gap-1"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          {t(language, 'Cancel', 'रद्द')}
                        </button>
                      )}
                      {next && (
                        <button
                          type="button"
                          onClick={() => advance(order.id, next)}
                          className="min-h-[38px] rounded-xl bg-[#174A3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#10382C]"
                        >
                          {t(language, 'Mark', 'अपडेट')}: {labelOrderStatus(next, language)}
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
        title={t(language, `Cancel ${cancelOrder?.orderNumber}?`, `${cancelOrder?.orderNumber} रद्द गर्ने?`)}
        description={t(
          language,
          'All items in this order will be removed from the table bill.',
          'यो अर्डरका सबै परिकार बिलबाट हटाइनेछन्।'
        )}
        confirmLabel={t(language, 'Cancel order', 'अर्डर रद्द गर्नुहोस्')}
        onCancel={() => setCancelOrder(null)}
        onConfirm={() => {
          if (cancelOrder) advance(cancelOrder.id, 'cancelled', 'Mistaken or returned order (waiter)');
          setCancelOrder(null);
        }}
      />
    </StaffShell>
  );
};

export const WaiterNewOrderPage: React.FC = () => {
  const { language } = useApp();
  const [params] = useSearchParams();
  const { snap, pendingOrdersCount, openRequestsCount } = useWaiterCounts();

  return (
    <StaffShell
      role="waiter"
      title={t(language, 'New Order', 'नयाँ अर्डर')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
    >
      {snap ? (
        <PosOrderWorkspace snap={snap} source="waiter" initialTableId={params.get('tableId') || undefined} />
      ) : (
        <div className="h-64 rounded-2xl bg-white border border-stone-200 animate-pulse" />
      )}
    </StaffShell>
  );
};

export const WaiterRequestsPage: React.FC = () => {
  const { language, toast, triggerSyncNow } = useApp();
  const { snap, pendingOrdersCount, openRequestsCount } = useWaiterCounts();
  const [tab, setTab] = useState<'active' | 'all'>('active');

  const requests = (snap?.waiterRequests || []).filter((r) => (tab === 'active' ? r.status !== 'completed' : true));

  const update = async (id: string, status: 'acknowledged' | 'completed') => {
    try {
      await dataService.updateWaiterRequest(id, status);
      triggerSyncNow();
      toast({ tone: 'success', title: `Request ${status}` });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Unable to update.' });
    }
  };

  return (
    <StaffShell
      role="waiter"
      title={t(language, 'Customer Requests', 'ग्राहक अनुरोधहरू')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
    >
      <div className="space-y-4">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('active')}
            className={`min-h-[40px] rounded-xl px-4 text-xs font-semibold ${
              tab === 'active' ? 'bg-[#174A3A] text-white' : 'bg-white border border-stone-200 text-stone-700'
            }`}
          >
            {t(language, 'Active', 'सक्रिय')} ({openRequestsCount})
          </button>
          <button
            type="button"
            onClick={() => setTab('all')}
            className={`min-h-[40px] rounded-xl px-4 text-xs font-semibold ${
              tab === 'all' ? 'bg-[#174A3A] text-white' : 'bg-white border border-stone-200 text-stone-700'
            }`}
          >
            {t(language, 'History', 'इतिहास')}
          </button>
        </div>

        {requests.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-600">
            {t(language, 'No active waiter requests.', 'हाल कुनै ग्राहक अनुरोध छैन।')}
          </div>
        ) : (
          <div className="space-y-3">
            {requests.map((req) => (
              <div key={req.id} className="rounded-2xl border border-stone-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-[#202824]">
                    {req.tableName} · {labelRequestReason(req.reason, language)}
                  </p>
                  <p className="text-xs text-stone-500 mt-0.5 font-mono">
                    {req.requestNumber} · {labelRequestStatus(req.status, language)} · {formatKathmanduTime(req.createdAt)}
                    {req.acknowledgedByName ? ` · Ack: ${req.acknowledgedByName}` : ''}
                    {req.completedByName ? ` · Done: ${req.completedByName}` : ''}
                  </p>
                </div>
                {req.status !== 'completed' ? (
                  <div className="flex items-center gap-2">
                    {req.status === 'open' && (
                      <button
                        type="button"
                        onClick={() => update(req.id, 'acknowledged')}
                        className="min-h-[40px] rounded-xl border border-sky-300 bg-sky-50 px-3.5 text-xs font-semibold text-sky-900"
                      >
                        <Clock className="inline h-3.5 w-3.5 mr-1" />
                        {t(language, 'Acknowledge', 'जानकारी')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => update(req.id, 'completed')}
                      className="min-h-[40px] rounded-xl bg-[#174A3A] px-3.5 text-xs font-semibold text-white"
                    >
                      <Check className="inline h-3.5 w-3.5 mr-1" />
                      {t(language, 'Complete', 'पूरा भयो')}
                    </button>
                  </div>
                ) : (
                  <span className="text-xs font-semibold text-emerald-700">{t(language, 'Completed', 'पूरा भयो')}</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </StaffShell>
  );
};

export const WaiterProfilePage: React.FC = () => {
  const { language, session, soundEnabled, setSoundEnabled, logout } = useApp();
  const { pendingOrdersCount, openRequestsCount } = useWaiterCounts();

  return (
    <StaffShell
      role="waiter"
      title={t(language, 'Profile', 'प्रोफाइल')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
    >
      <div className="max-w-lg rounded-2xl border border-stone-200 bg-white p-6 space-y-5">
        <div>
          <h2 className="text-xl font-bold text-[#202824]">{session?.user.displayName}</h2>
          <p className="text-sm text-stone-500">@{session?.user.username} · {t(language, 'Waiter', 'वेटर')}</p>
        </div>
        <div className="border-t border-stone-100 pt-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-[#202824]">{t(language, 'Notification sounds', 'सूचना आवाज')}</p>
            <p className="text-xs text-stone-500">
              {t(
                language,
                'Play a loud brass bell for new orders and calls.',
                'नयाँ अर्डर र अनुरोधमा ठूलो घण्टी बजाउनुहोस्।'
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                unlockBellAudio();
                playLoudBell('test');
              }}
              className="min-h-[40px] rounded-xl border border-[#C67B35]/40 bg-[#F8F5EE] px-3.5 text-xs font-semibold text-[#174A3A] hover:bg-[#EFE8D8] inline-flex items-center gap-1.5"
            >
              <BellRing className="h-3.5 w-3.5 text-[#C67B35]" />
              {t(language, 'Test bell', 'घण्टी टेस्ट')}
            </button>
            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              className={`min-h-[40px] rounded-xl px-4 text-xs font-semibold inline-flex items-center gap-1.5 ${
                soundEnabled ? 'bg-[#174A3A] text-white' : 'bg-stone-100 text-stone-700'
              }`}
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              {soundEnabled ? 'On' : 'Off'}
            </button>
          </div>
        </div>
        <p className="text-xs text-stone-500 border-t border-stone-100 pt-4 leading-relaxed">
          {t(
            language,
            'Waiters can take rounds, advance order statuses, and complete customer requests. Pricing, billing settlement, udharo credit, and staff management are restricted to administrators.',
            'वेटरले अर्डर थप्न, स्थिति अपडेट गर्न र ग्राहक अनुरोध पूरा गर्न सक्छन्। मूल्य, बिलिङ, उधारो खाता र सेटिङ्स प्रशासकका लागि मात्र सीमित छन्।'
          )}
        </p>
        <button
          type="button"
          onClick={logout}
          className="w-full min-h-[44px] rounded-xl border border-red-200 bg-red-50 text-red-800 text-sm font-semibold inline-flex items-center justify-center gap-2"
        >
          <LogOut className="h-4 w-4" />
          {t(language, 'Sign out', 'बाहिरिनुहोस्')}
        </button>
      </div>
    </StaffShell>
  );
};
