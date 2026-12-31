import React, { useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Lock, Unlock, Printer, BookOpenCheck, CheckCircle2, Search, Clock, Plus, Phone, X } from 'lucide-react';
import { StaffShell } from '../../components/StaffShell';
import { ReceiptModal } from '../../components/ReceiptModal';
import { useAdminCounts } from './AdminDashboardAndPos';
import { useApp } from '../../context/AppContext';
import { calculateBillTotals, calculateChange, formatNPR, rupeesToPaisa } from '../../lib/money';
import { formatKathmanduDateTime, isCreditOverdue } from '../../lib/dates';
import { deriveTableSummary } from '../../lib/tableStatus';
import { labelOrderStatus, labelPaymentMethod, t } from '../../lib/i18n';
import { dataService } from '../../services/dataService';
import type { Bill, CustomerCredit, DiscountType, Payment, PaymentMethod } from '../../types/domain';

const METHODS: PaymentMethod[] = ['cash', 'esewa', 'khalti', 'bank_qr', 'other'];

export const AdminBillingPage: React.FC = () => {
  const { mode, language, toast, triggerSyncNow } = useApp();
  const [params] = useSearchParams();
  const { snap, pendingOrdersCount, openRequestsCount, unreadNotificationsCount } = useAdminCounts();

  const activeVisits = useMemo(() => {
    if (!snap) return [];
    return snap.tables
      .map((tb) => deriveTableSummary(tb, snap.sessions, snap.orders, snap.waiterRequests))
      .filter((s) => s.session !== null);
  }, [snap]);

  const [selectedTableId, setSelectedTableId] = useState<string>(params.get('tableId') || '');
  const current =
    activeVisits.find((v) => v.table.id === selectedTableId) || activeVisits[0] || null;

  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [receivedInput, setReceivedInput] = useState<string>('');
  const [digitalVerified, setDigitalVerified] = useState(false);
  const [busy, setBusy] = useState(false);

  // Credit form state (supports full credit OR partial pay + remaining credit)
  const [showCreditForm, setShowCreditForm] = useState(false);
  const [customerRef, setCustomerRef] = useState('');
  const [dueDate, setDueDate] = useState<string>('');
  const [creditPaidInput, setCreditPaidInput] = useState<string>('');
  const [creditPaidMethod, setCreditPaidMethod] = useState<PaymentMethod>('cash');
  const [creditDigitalVerified, setCreditDigitalVerified] = useState(false);

  const [receiptState, setReceiptState] = useState<{
    bill: Bill;
    payment?: Payment | null;
    credit?: CustomerCredit | null;
    isDraft?: boolean;
  } | null>(null);

  const settleKeyRef = useRef<string | null>(null);
  const creditKeyRef = useRef<string | null>(null);

  const calc = useMemo(() => {
    if (!current || !snap || !current.session) return null;
    try {
      return calculateBillTotals({
        subtotalPaisa: current.subtotalPaisa,
        discountType: current.session.discountType,
        discountValue: current.session.discountValue,
        serviceEnabled: snap.shop.serviceEnabled,
        serviceRateBps: snap.shop.serviceRateBps,
        taxEnabled: snap.shop.taxEnabled,
        vatRateBps: snap.shop.vatRateBps,
      });
    } catch {
      return null;
    }
  }, [current, snap]);

  const receivedPaisa = method === 'cash' ? rupeesToPaisa(receivedInput || '0') : calc?.grandTotalPaisa || 0;
  let changePaisa: number | null = null;
  if (calc && method === 'cash' && receivedInput.trim() !== '') {
    try {
      changePaisa = calculateChange(calc.grandTotalPaisa, receivedPaisa);
    } catch {
      changePaisa = null;
    }
  }

  const handleDiscount = async (type: DiscountType, rawVal: string) => {
    if (!current) return;
    const num = Number(rawVal || 0);
    if (!Number.isFinite(num) || num < 0) return;
    const value = type === 'percent' ? Math.round(num * 100) : type === 'fixed' ? rupeesToPaisa(num) : 0;
    try {
      await dataService.setDiscount(current.table.id, type, value);
      triggerSyncNow();
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Invalid discount.' });
    }
  };

  const handleLockToggle = async () => {
    if (!current?.session) return;
    setBusy(true);
    try {
      if (current.session.status === 'checkout_locked') {
        await dataService.reopenCheckout(current.table.id);
        toast({ tone: 'info', title: `${current.table.name} reopened for edits.` });
      } else {
        await dataService.lockCheckout(current.table.id);
        toast({ tone: 'success', title: `${current.table.name} locked for checkout.` });
      }
      triggerSyncNow();
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Action failed.' });
    } finally {
      setBusy(false);
    }
  };

  const openDraftPreview = () => {
    if (!current || !snap || !calc || !current.session) return;
    const draftBill: Bill = {
      id: 'draft',
      billNumber: 'DRAFT',
      sessionId: current.session.id,
      tableId: current.table.id,
      tableName: current.table.name,
      items: current.orders
        .filter((o) => o.status !== 'cancelled')
        .flatMap((o) =>
          o.items
            .filter((i) => !i.isCancelled)
            .map((i) => ({
              id: i.id,
              productId: i.productId,
              productName: i.productName,
              productNameNe: i.productNameNe,
              unitPricePaisa: i.unitPricePaisa + i.optionsTotalPaisa,
              quantity: i.quantity,
              optionsLabel: i.options.map((op) => op.label).join(', '),
              lineTotalPaisa: i.lineTotalPaisa,
            }))
        ),
      subtotalPaisa: calc.subtotalPaisa,
      discountType: calc.discountType,
      discountValue: calc.discountValue,
      discountPaisa: calc.discountPaisa,
      serviceEnabled: calc.serviceEnabled,
      serviceRateBps: calc.serviceRateBps,
      servicePaisa: calc.servicePaisa,
      taxEnabled: calc.taxEnabled,
      vatRateBps: calc.vatRateBps,
      vatPaisa: calc.vatPaisa,
      grandTotalPaisa: calc.grandTotalPaisa,
      status: 'draft',
      issuedById: 'draft',
      issuedByName: 'Cashier',
      businessDate: snap.businessDate,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setReceiptState({ bill: draftBill, isDraft: true });
  };

  const handleSettlePayment = async () => {
    if (!current || !calc || busy) return;
    setBusy(true);
    if (!settleKeyRef.current) {
      settleKeyRef.current = `pay-${current.session?.id}-${Date.now()}`;
    }
    try {
      const res = await dataService.settleCheckout(current.table.id, {
        method,
        amountReceivedPaisa: method === 'cash' ? receivedPaisa : calc.grandTotalPaisa,
        digitalVerified: method === 'cash' ? true : digitalVerified,
        idempotencyKey: settleKeyRef.current,
      });
      settleKeyRef.current = null;
      setReceivedInput('');
      setDigitalVerified(false);
      triggerSyncNow();
      setReceiptState({ bill: res.bill, payment: res.payment });
      toast({
        tone: 'success',
        title: `Paid · ${res.payment.receiptNumber}`,
        description: `${current.table.name} released cleanly.`,
      });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Payment failed.' });
    } finally {
      setBusy(false);
    }
  };

  const creditPaidNowPaisa = useMemo(() => {
    const raw = creditPaidInput.trim();
    if (!raw) return 0;
    try {
      const p = rupeesToPaisa(raw);
      return p < 0 ? 0 : p;
    } catch {
      return 0;
    }
  }, [creditPaidInput]);
  const creditRemainingPaisa = calc ? Math.max(0, calc.grandTotalPaisa - creditPaidNowPaisa) : 0;
  const creditPaidCoversAll = Boolean(calc && creditPaidNowPaisa >= calc.grandTotalPaisa);
  const creditNeedsDigitalVerify = creditPaidNowPaisa > 0 && creditPaidMethod !== 'cash' && !creditDigitalVerified;

  const handleIssueCredit = async () => {
    if (!current || !snap || !calc || busy) return;
    if (creditPaidCoversAll) {
      toast({
        tone: 'error',
        title: 'Paid amount covers the full bill',
        description: 'Use regular payment instead of credit.',
      });
      return;
    }
    setBusy(true);
    if (!creditKeyRef.current) {
      creditKeyRef.current = `crd-${current.session?.id}-${Date.now()}`;
    }
    try {
      const res = await dataService.issueCredit(current.table.id, {
        customerRef: customerRef.trim(),
        dueDate: dueDate.trim() || null,
        paidNowPaisa: creditPaidNowPaisa,
        paidNowMethod: creditPaidNowPaisa > 0 ? creditPaidMethod : undefined,
        digitalVerified: creditPaidNowPaisa > 0 && creditPaidMethod !== 'cash' ? creditDigitalVerified : true,
        idempotencyKey: creditKeyRef.current,
      });
      creditKeyRef.current = null;
      setShowCreditForm(false);
      setCustomerRef('');
      setDueDate('');
      setCreditPaidInput('');
      setCreditDigitalVerified(false);
      triggerSyncNow();
      setReceiptState({ bill: res.bill, credit: res.credit, payment: res.payment || null });
      toast({
        tone: 'success',
        title:
          creditPaidNowPaisa > 0
            ? `Partial udharo · ${res.credit.creditNumber}`
            : `Udharo issued · ${res.credit.creditNumber}`,
        description:
          creditPaidNowPaisa > 0
            ? `${formatNPR(creditPaidNowPaisa)} paid now, ${formatNPR(res.credit.amountPaisa)} remaining on credit.`
            : `${current.table.name} released. Revenue counts when collected.`,
      });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Could not issue credit.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <StaffShell
      role="admin"
      title={t(language, 'Billing & Checkout', 'बिलिङ र भुक्तानी')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
      unreadNotificationsCount={unreadNotificationsCount}
    >
      {activeVisits.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-12 text-center space-y-2">
          <h2 className="text-lg font-semibold text-[#202824]">
            {t(language, 'No active tables to bill', 'बिलिङको लागि कुनै सक्रिय टेबल छैन')}
          </h2>
          <p className="text-sm text-stone-600">
            {t(language, 'Active dining visits with orders will appear here.', 'अर्डर भएका टेबलहरू यहाँ देखिनेछन्।')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Active Visits Selector */}
          <div className="lg:col-span-4 space-y-2.5">
            {activeVisits.map((v) => {
              const selected = current?.table.id === v.table.id;
              return (
                <button
                  key={v.table.id}
                  type="button"
                  onClick={() => {
                    setSelectedTableId(v.table.id);
                    setShowCreditForm(false);
                    settleKeyRef.current = null;
                    creditKeyRef.current = null;
                  }}
                  className={`w-full text-left rounded-2xl border p-4 transition-colors ${
                    selected
                      ? 'border-[#174A3A] bg-white shadow-sm'
                      : 'border-stone-200 bg-white/70 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#202824]">{v.table.name}</span>
                    <span className="font-mono font-bold text-[#174A3A] tabular-nums">{formatNPR(v.subtotalPaisa)}</span>
                  </div>
                  <p className="mt-1 text-xs text-stone-500">
                    {v.activeOrderCount} rounds · {v.session?.status === 'checkout_locked' ? 'Locked for checkout' : v.allOrdersSettled ? 'Ready to lock' : 'Pending / preparing'}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Checkout Panel */}
          {current && current.session && calc && (
            <div className="lg:col-span-8 rounded-2xl border border-stone-200 bg-white p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-stone-100">
                <div>
                  <h2 className="text-xl font-bold text-[#202824]">{current.table.name} · Visit #{current.session.visitNumber}</h2>
                  <p className="text-xs text-stone-500 mt-0.5">
                    {current.session.status === 'checkout_locked'
                      ? `Locked by ${current.session.lockedByName}`
                      : current.allOrdersSettled
                      ? 'All orders served. Lock table to finalize payment or udharo.'
                      : 'Every order must be served or cancelled before checkout.'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={openDraftPreview}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 text-xs font-semibold text-[#202824] hover:bg-stone-50"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Draft bill
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleLockToggle}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white ${
                      current.session.status === 'checkout_locked'
                        ? 'bg-amber-700 hover:bg-amber-800'
                        : 'bg-[#174A3A] hover:bg-[#10382C]'
                    }`}
                  >
                    {current.session.status === 'checkout_locked' ? (
                      <>
                        <Unlock className="h-3.5 w-3.5" /> Reopen
                      </>
                    ) : (
                      <>
                        <Lock className="h-3.5 w-3.5" /> Lock for checkout
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Rounds Breakdown */}
              <div className="space-y-2">
                {current.orders.filter((o) => o.status !== 'cancelled').map((ord) => (
                  <div key={ord.id} className="rounded-xl bg-[#F8F5EE] px-4 py-3 text-sm">
                    <div className="flex items-center justify-between text-xs text-stone-600 mb-1.5">
                      <span className="font-mono font-semibold">{ord.orderNumber} · {ord.source}</span>
                      <span className="font-semibold text-[#95603D]">{labelOrderStatus(ord.status, language)}</span>
                    </div>
                    {ord.items.filter((i) => !i.isCancelled).map((item) => (
                      <div key={item.id} className="flex items-center justify-between py-0.5 text-xs">
                        <span>{item.quantity}× {item.productName}</span>
                        <span className="font-mono tabular-nums">{formatNPR(item.lineTotalPaisa)}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>

              {/* Discount Controls */}
              <div className="rounded-xl border border-stone-200 p-4 space-y-3">
                <p className="text-xs font-semibold text-stone-700">Discount</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleDiscount('none', '0')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold border ${current.session.discountType === 'none' ? 'bg-[#174A3A] text-white border-[#174A3A]' : 'bg-white border-stone-300'}`}
                  >
                    None
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDiscount('percent', '10')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold border ${current.session.discountType === 'percent' && current.session.discountValue === 1000 ? 'bg-[#174A3A] text-white border-[#174A3A]' : 'bg-white border-stone-300'}`}
                  >
                    10% off
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDiscount('fixed', '20')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold border ${current.session.discountType === 'fixed' && current.session.discountValue === 2000 ? 'bg-[#174A3A] text-white border-[#174A3A]' : 'bg-white border-stone-300'}`}
                  >
                    Rs. 20 off
                  </button>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      placeholder="Custom %"
                      onBlur={(e) => e.target.value && handleDiscount('percent', e.target.value)}
                      className="w-24 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Authoritative Totals */}
              <div className="space-y-1.5 text-sm font-mono tabular-nums border-t border-stone-100 pt-4">
                <div className="flex justify-between text-stone-600">
                  <span>Subtotal</span>
                  <span>{formatNPR(calc.subtotalPaisa)}</span>
                </div>
                {calc.discountPaisa > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount</span>
                    <span>-{formatNPR(calc.discountPaisa)}</span>
                  </div>
                )}
                {calc.serviceEnabled && (
                  <div className="flex justify-between text-stone-600">
                    <span>Service ({calc.serviceRateBps / 100}%)</span>
                    <span>{formatNPR(calc.servicePaisa)}</span>
                  </div>
                )}
                {calc.taxEnabled && (
                  <div className="flex justify-between text-stone-600">
                    <span>VAT ({calc.vatRateBps / 100}%)</span>
                    <span>{formatNPR(calc.vatPaisa)}</span>
                  </div>
                )}
                <div className="flex justify-between text-xl font-bold text-[#174A3A] pt-2 border-t border-stone-200">
                  <span>Grand Total</span>
                  <span>{formatNPR(calc.grandTotalPaisa)}</span>
                </div>
              </div>

              {/* Payment & Udharo Actions (only enabled when locked) */}
              {current.session.status === 'checkout_locked' && !showCreditForm && (
                <div className="space-y-4 pt-3 border-t border-stone-200">
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {METHODS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setMethod(m);
                          setDigitalVerified(false);
                        }}
                        className={`min-h-[42px] rounded-xl border text-xs font-semibold transition-colors ${
                          method === m
                            ? 'border-[#174A3A] bg-[#174A3A] text-white'
                            : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                        }`}
                      >
                        {labelPaymentMethod(m, language)}
                      </button>
                    ))}
                  </div>

                  {method === 'cash' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                      <div>
                        <label htmlFor="cash-received" className="block text-xs font-semibold text-stone-600 mb-1">
                          Cash received (Rs.)
                        </label>
                        <input
                          id="cash-received"
                          type="number"
                          min={0}
                          value={receivedInput}
                          onChange={(e) => setReceivedInput(e.target.value)}
                          placeholder={String(calc.grandTotalPaisa / 100)}
                          className="w-full min-h-[44px] rounded-xl border border-stone-300 px-3.5 font-mono text-base font-semibold"
                        />
                      </div>
                      <div className="rounded-xl bg-[#F8F5EE] border border-stone-200 px-4 py-2.5 flex items-center justify-between min-h-[44px]">
                        <span className="text-xs text-stone-600">Change</span>
                        <span className="font-mono text-base font-bold text-[#174A3A] tabular-nums">
                          {changePaisa !== null ? formatNPR(changePaisa) : '—'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <label className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={digitalVerified}
                        onChange={(e) => setDigitalVerified(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#174A3A]"
                      />
                      <span>
                        I have explicitly verified receipt of {formatNPR(calc.grandTotalPaisa)} via {labelPaymentMethod(method, language)}
                        {mode !== 'supabase' ? ' (simulated in demo).' : '.'}
                      </span>
                    </label>
                  )}

                  <div className="flex flex-col sm:flex-row gap-3">
                    <button
                      type="button"
                      disabled={busy || (method === 'cash' ? changePaisa === null : !digitalVerified)}
                      onClick={handleSettlePayment}
                      className="flex-1 min-h-[48px] rounded-xl bg-[#174A3A] text-white text-sm font-semibold hover:bg-[#10382C] disabled:bg-stone-200 disabled:text-stone-500 transition-colors inline-flex items-center justify-center gap-2"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {mode !== 'supabase' ? 'Confirm simulated payment' : 'Confirm payment & release table'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDueDate('');
                        setCreditPaidInput('');
                        setCreditPaidMethod('cash');
                        setCreditDigitalVerified(false);
                        setShowCreditForm(true);
                      }}
                      className="min-h-[48px] rounded-xl border border-[#95603D] bg-[#F8F5EE] px-4 text-sm font-semibold text-[#95603D] hover:bg-[#95603D] hover:text-white transition-colors inline-flex items-center justify-center gap-2"
                    >
                      <BookOpenCheck className="h-4 w-4" />
                      Put on credit · Split
                    </button>
                  </div>
                </div>
              )}

              {/* Separate Udharo Credit Panel (full credit OR pay part now + rest credit) */}
              {current.session.status === 'checkout_locked' && showCreditForm && (
                <div className="rounded-2xl border border-[#95603D]/30 bg-[#F8F5EE] p-5 space-y-4">
                  <div>
                    <h3 className="text-base font-bold text-[#202824]">Udharo · Credit or Split Payment</h3>
                    <p className="text-xs text-stone-600 mt-0.5">
                      Releases {current.table.name} immediately. Record any amount paid now and keep the remaining balance on credit.
                    </p>
                  </div>

                  <div>
                    <label htmlFor="credit-ref" className="block text-xs font-semibold text-stone-700 mb-1">
                      {mode === 'shared-demo' ? 'Three-digit Guest reference (sandbox only)' : 'Customer name / account reference'}
                    </label>
                    <input
                      id="credit-ref"
                      type="text"
                      value={customerRef}
                      onChange={(e) => setCustomerRef(e.target.value)}
                      placeholder={mode === 'shared-demo' ? 'e.g. 104' : 'e.g. Ram Bahadur'}
                      className="w-full min-h-[44px] rounded-xl border border-stone-300 bg-white px-3.5 text-sm"
                    />
                  </div>

                  {/* Partial Payment Controls */}
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-stone-700">Paid now (optional)</p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCreditPaidInput('');
                          setCreditDigitalVerified(false);
                        }}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold border transition-colors ${
                          creditPaidNowPaisa === 0 ? 'bg-[#95603D] text-white border-[#95603D]' : 'bg-white border-stone-300 text-stone-700'
                        }`}
                      >
                        Full credit ({formatNPR(0)})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const halfPaisa = Math.floor(calc.grandTotalPaisa / 2);
                          setCreditPaidInput(String(halfPaisa / 100));
                        }}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold border transition-colors ${
                          creditPaidNowPaisa === Math.floor(calc.grandTotalPaisa / 2) && creditPaidNowPaisa > 0
                            ? 'bg-[#174A3A] text-white border-[#174A3A]'
                            : 'bg-white border-stone-300 text-stone-700'
                        }`}
                      >
                        Pay half ({formatNPR(Math.floor(calc.grandTotalPaisa / 2))})
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                      <div>
                        <label htmlFor="credit-paid-now" className="block text-[11px] font-medium text-stone-600 mb-1">
                          Custom amount paid now (Rs.)
                        </label>
                        <input
                          id="credit-paid-now"
                          type="number"
                          min={0}
                          step="any"
                          value={creditPaidInput}
                          onChange={(e) => setCreditPaidInput(e.target.value)}
                          placeholder="0"
                          className="w-full min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-sm font-mono font-semibold"
                        />
                      </div>
                      <div className="rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-mono tabular-nums space-y-0.5">
                        <div className="flex justify-between text-emerald-800">
                          <span>Paid today</span>
                          <span>{formatNPR(Math.min(creditPaidNowPaisa, calc.grandTotalPaisa))}</span>
                        </div>
                        <div className="flex justify-between font-bold text-[#95603D]">
                          <span>On udharo</span>
                          <span>{formatNPR(creditRemainingPaisa)}</span>
                        </div>
                      </div>
                    </div>

                    {creditPaidNowPaisa > 0 && !creditPaidCoversAll && (
                      <div className="space-y-2.5 pt-1">
                        <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                          {METHODS.map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => {
                                setCreditPaidMethod(m);
                                setCreditDigitalVerified(false);
                              }}
                              className={`min-h-[38px] rounded-lg border text-[11px] font-semibold transition-colors ${
                                creditPaidMethod === m
                                  ? 'border-[#174A3A] bg-[#174A3A] text-white'
                                  : 'border-stone-200 bg-white text-stone-700'
                              }`}
                            >
                              {labelPaymentMethod(m, language)}
                            </button>
                          ))}
                        </div>
                        {creditPaidMethod !== 'cash' && (
                          <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={creditDigitalVerified}
                              onChange={(e) => setCreditDigitalVerified(e.target.checked)}
                              className="mt-0.5 h-4 w-4 accent-[#174A3A]"
                            />
                            <span>
                              I have verified receipt of {formatNPR(creditPaidNowPaisa)} via {labelPaymentMethod(creditPaidMethod, language)}
                              {mode !== 'supabase' ? ' (simulated in demo).' : '.'}
                            </span>
                          </label>
                        )}
                      </div>
                    )}

                    {creditPaidCoversAll && (
                      <p className="text-xs font-medium text-red-700">
                        Paid amount covers the full bill. Use regular payment instead.
                      </p>
                    )}
                  </div>

                  {/* Optional Due Date — no 2/3/7 day preset shortcuts */}
                  <div>
                    <label htmlFor="credit-due-date" className="block text-xs font-semibold text-stone-700 mb-1">
                      Due date (optional)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="credit-due-date"
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-sm font-mono"
                      />
                      {dueDate && (
                        <button
                          type="button"
                          onClick={() => setDueDate('')}
                          className="text-xs font-medium text-stone-600 hover:text-stone-900 underline"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setShowCreditForm(false)} className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-medium">Cancel</button>
                    <button
                      type="button"
                      disabled={busy || creditPaidCoversAll || creditNeedsDigitalVerify}
                      onClick={handleIssueCredit}
                      className="rounded-xl bg-[#95603D] px-5 py-2 text-sm font-semibold text-white hover:opacity-95 disabled:bg-stone-300 disabled:text-stone-500"
                    >
                      {creditPaidNowPaisa > 0 && !creditPaidCoversAll
                        ? `Confirm split & release table`
                        : `Confirm udharo & release table`}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {receiptState && snap && (
        <ReceiptModal
          open={Boolean(receiptState)}
          onClose={() => setReceiptState(null)}
          shop={snap.shop}
          bill={receiptState.bill}
          payment={receiptState.payment}
          credit={receiptState.credit}
          isDraft={receiptState.isDraft}
        />
      )}
    </StaffShell>
  );
};

export const AdminPaymentsPage: React.FC = () => {
  const { language } = useApp();
  const { snap, pendingOrdersCount, openRequestsCount, unreadNotificationsCount } = useAdminCounts();
  const [selected, setSelected] = useState<{ bill: Bill; payment: Payment } | null>(null);

  const payments = [...(snap?.payments || [])].reverse();

  return (
    <StaffShell
      role="admin"
      title={t(language, 'Payments', 'भुक्तानी इतिहास')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
      unreadNotificationsCount={unreadNotificationsCount}
    >
      <div className="rounded-2xl border border-stone-200 bg-white overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-stone-200 bg-[#F8F5EE] text-left text-xs text-stone-600">
            <tr>
              <th className="px-4 py-3 font-semibold">Receipt</th>
              <th className="px-4 py-3 font-semibold">Table</th>
              <th className="px-4 py-3 font-semibold">Method</th>
              <th className="px-4 py-3 font-semibold">Date (NPT)</th>
              <th className="px-4 py-3 font-semibold text-right">Amount</th>
              <th className="px-4 py-3 font-semibold text-right">Receipt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {payments.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-stone-500">No payments recorded yet.</td>
              </tr>
            ) : (
              payments.map((p) => (
                <tr key={p.id} className="hover:bg-stone-50">
                  <td className="px-4 py-3 font-mono font-semibold text-[#174A3A]">{p.receiptNumber}</td>
                  <td className="px-4 py-3">{p.tableName}</td>
                  <td className="px-4 py-3">{labelPaymentMethod(p.method, language)}{p.isSimulated ? ' · Sim' : ''}</td>
                  <td className="px-4 py-3 font-mono text-xs text-stone-600">{formatKathmanduDateTime(p.createdAt, 'en')}</td>
                  <td className="px-4 py-3 font-mono font-semibold text-right tabular-nums">{formatNPR(p.amountDuePaisa)}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        const bill = snap?.bills.find((b) => b.id === p.billId);
                        if (bill) setSelected({ bill, payment: p });
                      }}
                      className="text-xs font-semibold text-[#174A3A] hover:underline"
                    >
                      Reprint
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {selected && snap && (
        <ReceiptModal open onClose={() => setSelected(null)} shop={snap.shop} bill={selected.bill} payment={selected.payment} />
      )}
    </StaffShell>
  );
};

export const AdminCreditsPage: React.FC = () => {
  const { mode, language, toast, triggerSyncNow } = useApp();
  const { snap, pendingOrdersCount, openRequestsCount, unreadNotificationsCount } = useAdminCounts();
  const [tab, setTab] = useState<'outstanding' | 'paid'>('outstanding');
  const [search, setSearch] = useState('');
  const [collecting, setCollecting] = useState<CustomerCredit | null>(null);
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [verified, setVerified] = useState(false);
  const [receiptState, setReceiptState] = useState<{ bill: Bill; credit: CustomerCredit; payment?: Payment | null } | null>(null);
  const settleKeyRef = useRef<string | null>(null);

  // Manual credit creation modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualAmount, setManualAmount] = useState('');
  const [manualDueDate, setManualDueDate] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [creatingManual, setCreatingManual] = useState(false);
  const manualKeyRef = useRef<string | null>(null);

  const today = snap?.businessDate || '2026-12-30';
  const allCredits = snap?.credits || [];
  const outstanding = allCredits.filter((c) => c.status === 'outstanding');
  const overdue = outstanding.filter((c) => isCreditOverdue(c.dueDate, today, c.status));
  const totalOutstandingPaisa = outstanding.reduce((s, c) => s + c.amountPaisa, 0);

  const filtered = allCredits
    .filter((c) => c.status === tab)
    .filter((c) => {
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        c.customerRef.toLowerCase().includes(q) ||
        (c.customerPhone || '').toLowerCase().includes(q) ||
        (c.notes || '').toLowerCase().includes(q) ||
        c.tableName.toLowerCase().includes(q) ||
        c.creditNumber.toLowerCase().includes(q)
      );
    });

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingManual) return;
    let amountPaisa = 0;
    try {
      amountPaisa = rupeesToPaisa(manualAmount);
    } catch {
      toast({ tone: 'error', title: t(language, 'Enter a valid amount in Rs.', 'सही रकम हाल्नुहोस्।') });
      return;
    }
    if (amountPaisa <= 0) {
      toast({ tone: 'error', title: t(language, 'Enter an amount greater than Rs. 0.', 'रु ० भन्दा बढी रकम हाल्नुहोस्।') });
      return;
    }
    setCreatingManual(true);
    if (!manualKeyRef.current) manualKeyRef.current = `mcrd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    try {
      const created = await dataService.createManualCredit({
        customerName: manualName.trim(),
        customerPhone: manualPhone.trim() || null,
        amountPaisa,
        dueDate: manualDueDate.trim() || null,
        notes: manualNotes.trim(),
        idempotencyKey: manualKeyRef.current,
      });
      manualKeyRef.current = null;
      setShowCreateModal(false);
      setManualName('');
      setManualPhone('');
      setManualAmount('');
      setManualDueDate('');
      setManualNotes('');
      setTab('outstanding');
      triggerSyncNow();
      toast({
        tone: 'success',
        title: t(language, `Udharo created · ${created.creditNumber}`, `उधारो बन्यो · ${created.creditNumber}`),
        description: `${created.customerRef} · ${formatNPR(created.amountPaisa)}`,
      });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Could not create credit.' });
    } finally {
      setCreatingManual(false);
    }
  };

  const handleSettle = async () => {
    if (!collecting) return;
    if (!settleKeyRef.current) settleKeyRef.current = `settle-${collecting.id}-${Date.now()}`;
    try {
      const res = await dataService.settleCredit(collecting.id, {
        method,
        digitalVerified: method === 'cash' ? true : verified,
        idempotencyKey: settleKeyRef.current,
      });
      settleKeyRef.current = null;
      setCollecting(null);
      setVerified(false);
      triggerSyncNow();
      setReceiptState({ bill: res.credit.billSnapshot, credit: res.credit, payment: res.payment });
      toast({
        tone: 'success',
        title: `Credit collected · ${res.payment.receiptNumber}`,
        description: `Counted on ${res.payment.businessDate}.`,
      });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Settlement failed.' });
    }
  };

  return (
    <StaffShell
      role="admin"
      title={t(language, 'Customer Credit (Udharo)', 'ग्राहक उधारो खाता')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
      unreadNotificationsCount={unreadNotificationsCount}
    >
      <div className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <p className="text-xs text-stone-500">Total outstanding</p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#95603D] tabular-nums">{formatNPR(totalOutstandingPaisa)}</p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <p className="text-xs text-stone-500">Unpaid accounts</p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#202824] tabular-nums">{outstanding.length}</p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-5 flex items-center justify-between gap-2">
            <div>
              <p className="text-xs text-stone-500">Overdue (as of {today})</p>
              <p className="mt-1 font-mono text-2xl font-bold text-red-700 tabular-nums">{overdue.length}</p>
            </div>
            {mode !== 'supabase' && (
              <button
                type="button"
                onClick={async () => {
                  const res = await dataService.advanceDemoClock(3);
                  triggerSyncNow();
                  toast({ tone: 'info', title: `Sandbox clock moved to ${res.businessDate}` });
                }}
                className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1"
              >
                <Clock className="h-3 w-3" /> +3d test
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 justify-between sm:items-center">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1.5 bg-stone-200/70 p-1 rounded-xl w-fit">
              <button
                type="button"
                onClick={() => setTab('outstanding')}
                className={`rounded-lg px-4 py-1.5 text-xs font-semibold ${tab === 'outstanding' ? 'bg-white text-[#174A3A] shadow-sm' : 'text-stone-600'}`}
              >
                {t(language, `Outstanding (${outstanding.length})`, `बाँकी (${outstanding.length})`)}
              </button>
              <button
                type="button"
                onClick={() => setTab('paid')}
                className={`rounded-lg px-4 py-1.5 text-xs font-semibold ${tab === 'paid' ? 'bg-white text-[#174A3A] shadow-sm' : 'text-stone-600'}`}
              >
                {t(language, `Paid (${allCredits.length - outstanding.length})`, `तिरिएको (${allCredits.length - outstanding.length})`)}
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                manualKeyRef.current = null;
                setShowCreateModal(true);
              }}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[#95603D] px-4 py-1.5 text-xs font-semibold text-white hover:opacity-95"
            >
              <Plus className="h-3.5 w-3.5" />
              {t(language, 'Create Udharo', 'उधारो बनाउनुहोस्')}
            </button>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="h-4 w-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(language, 'Search name, phone, credit #...', 'नाम, फोन, क्रेडिट # खोज्नुहोस्...')}
              className="w-full min-h-[40px] rounded-xl border border-stone-300 bg-white pl-10 pr-3 text-sm"
            />
          </div>
        </div>

        <div className="space-y-3">
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-500">
              No {tab} credit records.
            </div>
          ) : (
            filtered.map((crd) => {
              const isLate = isCreditOverdue(crd.dueDate, today, crd.status);
              return (
                <div key={crd.id} className="rounded-2xl border border-stone-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="font-semibold text-[#202824]">
                      {crd.customerRef} · <span className="font-mono text-xs text-stone-500">{crd.creditNumber}</span>
                      {isLate && <span className="ml-2 text-xs font-semibold text-red-700">Overdue</span>}
                    </p>
                    <p className="text-xs text-stone-500 mt-0.5 font-mono flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{crd.tableName} · Issued {crd.issueDate} by {crd.issuedByName}{crd.dueDate ? ` · Due ${crd.dueDate}` : ''}</span>
                      {crd.customerPhone && (
                        <a
                          href={`tel:${crd.customerPhone}`}
                          className="inline-flex items-center gap-1 text-[#174A3A] font-semibold hover:underline"
                        >
                          <Phone className="h-3 w-3" /> {crd.customerPhone}
                        </a>
                      )}
                    </p>
                    {crd.notes && (
                      <p className="text-xs text-stone-600 mt-1">{crd.notes}</p>
                    )}
                    {(crd.paidUpfrontPaisa || 0) > 0 && (
                      <p className="text-xs text-stone-600 mt-0.5 font-mono">
                        Bill {formatNPR(crd.billSnapshot.grandTotalPaisa)} · Paid upfront {formatNPR(crd.paidUpfrontPaisa || 0)}
                      </p>
                    )}
                    {crd.status === 'paid' && (
                      <p className="text-xs text-emerald-700 mt-1 font-mono">
                        Settled {crd.settledBusinessDate} · {crd.settledReceiptNumber} · {crd.settledMethod} by {crd.settledByName}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-lg font-bold text-[#174A3A] tabular-nums">{formatNPR(crd.amountPaisa)}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setReceiptState({
                          bill: crd.billSnapshot,
                          credit: crd,
                          payment: snap?.payments.find(
                            (p) => p.id === (crd.status === 'paid' ? crd.settledPaymentId : crd.upfrontPaymentId)
                          ),
                        })
                      }
                      className="rounded-xl border border-stone-300 px-3 py-2 text-xs font-semibold hover:bg-stone-50"
                    >
                      View bill
                    </button>
                    {crd.status === 'outstanding' && (
                      <button
                        type="button"
                        onClick={() => {
                          setCollecting(crd);
                          setMethod('cash');
                          setVerified(false);
                        }}
                        className="rounded-xl bg-[#174A3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#10382C]"
                      >
                        Collect full balance
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {collecting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 space-y-4 shadow-xl">
            <h3 className="text-lg font-bold">Collect {collecting.creditNumber}</h3>
            <p className="text-sm text-stone-600">
              {collecting.customerRef} · Exact balance <strong className="font-mono">{formatNPR(collecting.amountPaisa)}</strong>. Will count on <strong>{today}</strong>.
            </p>
            <div className="grid grid-cols-3 gap-2">
              {METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => { setMethod(m); setVerified(false); }}
                  className={`rounded-xl border py-2 text-xs font-semibold ${method === m ? 'bg-[#174A3A] text-white border-[#174A3A]' : 'border-stone-200'}`}
                >
                  {labelPaymentMethod(m, language)}
                </button>
              ))}
            </div>
            {method !== 'cash' && (
              <label className="flex items-start gap-2 text-xs text-stone-700 bg-amber-50 p-3 rounded-xl border border-amber-200">
                <input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} className="mt-0.5 accent-[#174A3A]" />
                Confirm digital payment received.
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCollecting(null)} className="rounded-xl border border-stone-300 px-4 py-2 text-sm">Cancel</button>
              <button
                type="button"
                disabled={method !== 'cash' && !verified}
                onClick={handleSettle}
                className="rounded-xl bg-[#174A3A] px-4 py-2 text-sm font-semibold text-white disabled:bg-stone-200 disabled:text-stone-500"
              >
                Confirm collection
              </button>
            </div>
          </div>
        </div>
      )}

      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCreateManual} className="w-full max-w-md rounded-2xl bg-white p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold text-[#202824]">
                  {t(language, 'Create Udharo (Credit)', 'नयाँ उधारो बनाउनुहोस्')}
                </h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  {t(language, 'Add a credit entry directly with customer name and phone number.', 'ग्राहकको नाम, फोन नम्बर र रकम हालेर उधारो राख्नुहोस्।')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Close"
                className="p-1 text-stone-400 hover:text-stone-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label htmlFor="manual-crd-name" className="block text-xs font-semibold text-stone-700 mb-1">
                  {t(language, 'Customer name *', 'ग्राहकको नाम *')}
                </label>
                <input
                  id="manual-crd-name"
                  required
                  minLength={2}
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder={t(language, 'e.g. Ram Bahadur', 'जस्तै: राम बहादुर')}
                  className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
                />
              </div>

              <div>
                <label htmlFor="manual-crd-phone" className="block text-xs font-semibold text-stone-700 mb-1">
                  {t(language, 'Phone number (optional)', 'फोन नम्बर (ऐच्छिक)')}
                </label>
                <input
                  id="manual-crd-phone"
                  type="tel"
                  value={manualPhone}
                  onChange={(e) => setManualPhone(e.target.value)}
                  placeholder="98XXXXXXXX"
                  className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm font-mono"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="manual-crd-amount" className="block text-xs font-semibold text-stone-700 mb-1">
                    {t(language, 'Amount (Rs.) *', 'रकम (रु) *')}
                  </label>
                  <input
                    id="manual-crd-amount"
                    required
                    type="number"
                    min={1}
                    step="any"
                    value={manualAmount}
                    onChange={(e) => setManualAmount(e.target.value)}
                    placeholder="250"
                    className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm font-mono font-semibold"
                  />
                </div>
                <div>
                  <label htmlFor="manual-crd-due" className="block text-xs font-semibold text-stone-700 mb-1">
                    {t(language, 'Due date (optional)', 'तिर्ने मिति (ऐच्छिक)')}
                  </label>
                  <input
                    id="manual-crd-due"
                    type="date"
                    value={manualDueDate}
                    onChange={(e) => setManualDueDate(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm font-mono"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="manual-crd-notes" className="block text-xs font-semibold text-stone-700 mb-1">
                  {t(language, 'Note / Items (optional)', 'विवरण (ऐच्छिक)')}
                </label>
                <input
                  id="manual-crd-notes"
                  maxLength={180}
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  placeholder={t(language, 'e.g. 2 milk tea, 1 samosa', 'जस्तै: २ दूध चिया, १ समोसा')}
                  className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium"
              >
                {t(language, 'Cancel', 'रद्द')}
              </button>
              <button
                type="submit"
                disabled={creatingManual}
                className="rounded-xl bg-[#95603D] px-5 py-2 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-60"
              >
                {creatingManual ? t(language, 'Saving...', 'सेभ हुँदै...') : t(language, 'Save Udharo', 'उधारो सेभ गर्नुहोस्')}
              </button>
            </div>
          </form>
        </div>
      )}

      {receiptState && snap && (
        <ReceiptModal
          open
          onClose={() => setReceiptState(null)}
          shop={snap.shop}
          bill={receiptState.bill}
          credit={receiptState.credit}
          payment={receiptState.payment}
        />
      )}
    </StaffShell>
  );
};
