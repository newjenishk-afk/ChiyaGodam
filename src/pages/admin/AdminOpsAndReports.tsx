import React, { useMemo, useState } from 'react';
import writeXlsxFile, { type Row } from 'write-excel-file/browser';
import { jsPDF } from 'jspdf';
import { Download, BellRing, Check, RotateCcw, Plus, Copy, KeyRound, Eye, EyeOff } from 'lucide-react';
import { StaffShell } from '../../components/StaffShell';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useAdminCounts } from './AdminDashboardAndPos';
import { useApp } from '../../context/AppContext';
import { formatNPR, paisaToRupees } from '../../lib/money';
import { formatKathmanduDateTime, getBusinessDateRange, isCreditOverdue } from '../../lib/dates';
import { labelPaymentMethod, labelRequestReason, labelRequestStatus, t } from '../../lib/i18n';
import { dataService } from '../../services/dataService';

export const AdminReportsPage: React.FC = () => {
  const { language, toast } = useApp();
  const { snap, pendingOrdersCount, openRequestsCount, unreadNotificationsCount } = useAdminCounts();
  const today = snap?.businessDate || '2026-12-30';
  const [preset, setPreset] = useState<'today' | 'yesterday' | 'week' | 'month' | 'year' | 'custom'>('today');
  const [customStart, setCustomStart] = useState(today);
  const [customEnd, setCustomEnd] = useState(today);

  const range = preset === 'custom' ? { start: customStart, end: customEnd } : getBusinessDateRange(preset, today);

  const paymentsInRange = useMemo(
    () => (snap?.payments || []).filter((p) => p.businessDate >= range.start && p.businessDate <= range.end),
    [snap?.payments, range.start, range.end]
  );
  const creditsIssuedInRange = useMemo(
    () => (snap?.credits || []).filter((c) => c.issueDate >= range.start && c.issueDate <= range.end),
    [snap?.credits, range.start, range.end]
  );
  const creditsCollectedInRange = useMemo(
    () => (snap?.credits || []).filter((c) => c.status === 'paid' && c.settledBusinessDate && c.settledBusinessDate >= range.start && c.settledBusinessDate <= range.end),
    [snap?.credits, range.start, range.end]
  );

  const collectedTotalPaisa = paymentsInRange.reduce((s, p) => s + p.amountDuePaisa, 0);
  const creditIssuedPaisa = creditsIssuedInRange.reduce((s, c) => s + c.amountPaisa, 0);
  const creditCollectedPaisa = creditsCollectedInRange.reduce((s, c) => s + c.amountPaisa, 0);
  const outstandingTotalPaisa = (snap?.credits || [])
    .filter((c) => c.status === 'outstanding')
    .reduce((s, c) => s + c.amountPaisa, 0);

  const byMethod = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of paymentsInRange) {
      map.set(p.method, (map.get(p.method) || 0) + p.amountDuePaisa);
    }
    return [...map.entries()];
  }, [paymentsInRange]);

  const exportExcel = async () => {
    try {
      const data: Row[] = [
        [
          { value: 'Receipt', fontWeight: 'bold' },
          { value: 'Table', fontWeight: 'bold' },
          { value: 'Method', fontWeight: 'bold' },
          { value: 'Date (NPT)', fontWeight: 'bold' },
          { value: 'Amount (Rs.)', fontWeight: 'bold' },
        ],
        ...paymentsInRange.map((p): Row => [
          { value: p.receiptNumber },
          { value: p.tableName },
          { value: p.method },
          { value: p.businessDate },
          { value: paisaToRupees(p.amountDuePaisa) },
        ]),
      ];
      await writeXlsxFile(data).toFile(`chiya-godam-report-${range.start}-to-${range.end}.xlsx`);
      toast({ tone: 'success', title: 'Spreadsheet exported' });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Export failed.' });
    }
  };

  const exportPdf = () => {
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text(`Chiya Godam Report (${range.start} to ${range.end})`, 14, 18);
    doc.setFontSize(10);
    doc.text(`Collected Revenue: ${formatNPR(collectedTotalPaisa)}`, 14, 30);
    doc.text(`Credit Issued: ${formatNPR(creditIssuedPaisa)}`, 14, 36);
    doc.text(`Credit Collected: ${formatNPR(creditCollectedPaisa)}`, 14, 42);
    doc.text(`Current Outstanding Udharo: ${formatNPR(outstandingTotalPaisa)}`, 14, 48);
    let y = 60;
    for (const p of paymentsInRange) {
      doc.text(`${p.receiptNumber}  ${p.tableName}  ${p.method}  ${p.businessDate}  ${formatNPR(p.amountDuePaisa)}`, 14, y);
      y += 6;
      if (y > 280) {
        doc.addPage();
        y = 18;
      }
    }
    doc.save(`chiya-godam-report-${range.start}.pdf`);
  };

  return (
    <StaffShell
      role="admin"
      title={t(language, 'Reports & Reconciliation', 'रिपोर्ट र हिसाब मिलान')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
      unreadNotificationsCount={unreadNotificationsCount}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4">
          <div className="flex flex-wrap gap-1.5">
            {(['today', 'yesterday', 'week', 'month', 'year', 'custom'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPreset(p)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold capitalize ${preset === p ? 'bg-[#174A3A] text-white' : 'bg-[#F8F5EE] text-stone-700'}`}
              >
                {p}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={exportPdf} className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-3 py-2 text-xs font-semibold hover:bg-stone-50">
              <Download className="h-3.5 w-3.5" /> PDF
            </button>
            <button type="button" onClick={exportExcel} className="inline-flex items-center gap-1.5 rounded-xl bg-[#174A3A] px-3 py-2 text-xs font-semibold text-white">
              <Download className="h-3.5 w-3.5" /> Excel (.xlsx)
            </button>
          </div>
        </div>

        {preset === 'custom' && (
          <div className="flex flex-wrap gap-3 items-center">
            <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-mono" />
            <span>to</span>
            <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-mono" />
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <p className="text-xs text-stone-500">Collected revenue</p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#174A3A] tabular-nums">{formatNPR(collectedTotalPaisa)}</p>
            <p className="text-[11px] text-stone-500 mt-1">{paymentsInRange.length} completed payments</p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <p className="text-xs text-stone-500">Credit issued (in range)</p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#95603D] tabular-nums">{formatNPR(creditIssuedPaisa)}</p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <p className="text-xs text-stone-500">Credit collected (in range)</p>
            <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">{formatNPR(creditCollectedPaisa)}</p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <p className="text-xs text-stone-500">Total outstanding now</p>
            <p className="mt-1 font-mono text-2xl font-bold text-red-700 tabular-nums">{formatNPR(outstandingTotalPaisa)}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
            <h2 className="text-base font-semibold">By Payment Method</h2>
            {byMethod.length === 0 ? (
              <p className="text-xs text-stone-500">No completed payments in selected range.</p>
            ) : (
              byMethod.map(([method, amt]) => (
                <div key={method} className="flex items-center justify-between text-sm py-1.5 border-b border-stone-100 last:border-0">
                  <span>{labelPaymentMethod(method as 'cash', language)}</span>
                  <span className="font-mono font-semibold tabular-nums">{formatNPR(amt)}</span>
                </div>
              ))
            )}
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
            <h2 className="text-base font-semibold">Overdue Udharo Watchlist</h2>
            {(snap?.credits || []).filter((c) => isCreditOverdue(c.dueDate, today, c.status)).length === 0 ? (
              <p className="text-xs text-stone-500">No overdue credit accounts.</p>
            ) : (
              (snap?.credits || [])
                .filter((c) => isCreditOverdue(c.dueDate, today, c.status))
                .map((c) => (
                  <div key={c.id} className="flex items-center justify-between text-sm py-1.5 border-b border-stone-100 last:border-0">
                    <span>{c.customerRef} · Due {c.dueDate}</span>
                    <span className="font-mono font-semibold text-red-700 tabular-nums">{formatNPR(c.amountPaisa)}</span>
                  </div>
                ))
            )}
          </div>
        </div>
      </div>
    </StaffShell>
  );
};

export const AdminStaffPage: React.FC = () => {
  const { mode, language, session, toast, triggerSyncNow } = useApp();
  const { snap, pendingOrdersCount, openRequestsCount, unreadNotificationsCount } = useAdminCounts();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<'admin' | 'waiter'>('waiter');
  const [saving, setSaving] = useState(false);
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState('');

  const waiterLoginUrl = `${(snap?.shop.publicOrigin || window.location.origin).replace(/\/+$/, '')}/waiter/login`;

  const handleCopyWaiterUrl = async () => {
    try {
      await navigator.clipboard.writeText(waiterLoginUrl);
      toast({ tone: 'success', title: t(language, 'Waiter login link copied', 'वेटर लगइन लिंक कपी भयो') });
    } catch {
      toast({ tone: 'error', title: waiterLoginUrl });
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (mode === 'supabase') {
        await dataService.createStaffAccount({
          email,
          password,
          username,
          displayName,
          role,
        });
        toast({
          tone: 'success',
          title: t(language, `${role === 'waiter' ? 'Waiter' : 'Admin'} login created`, 'नयाँ लगइन बन्यो'),
          description: t(language, `Share ${email} & password with the staff member.`, `${email} र पासवर्ड कर्मचारीलाई दिनुहोस्।`),
        });
        setEmail('');
        setPassword('');
      } else {
        await dataService.upsertStaff({ username, displayName, role, isActive: true });
        toast({ tone: 'success', title: 'Staff member added' });
      }
      setUsername('');
      setDisplayName('');
      triggerSyncNow();
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (staffId: string, nextActive: boolean) => {
    try {
      await dataService.setStaffActive(staffId, nextActive);
      triggerSyncNow();
      toast({ tone: 'success', title: nextActive ? 'Staff enabled' : 'Staff disabled' });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Failed.' });
    }
  };

  const handleResetPassword = async (staffId: string) => {
    try {
      await dataService.resetStaffPassword(staffId, resetPassword);
      setResetTargetId(null);
      setResetPassword('');
      toast({ tone: 'success', title: t(language, 'Password updated', 'पासवर्ड अपडेट भयो') });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Failed.' });
    }
  };

  return (
    <StaffShell
      role="admin"
      title={t(language, 'Staff & Activity', 'कर्मचारी र गतिविधि')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
      unreadNotificationsCount={unreadNotificationsCount}
    >
      <div className="space-y-6">
        <div className="rounded-2xl border border-stone-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
              {t(language, 'Waiter login page', 'वेटर लगइन लिंक')}
            </p>
            <p className="font-mono text-sm text-[#174A3A] break-all">{waiterLoginUrl}</p>
          </div>
          <button
            type="button"
            onClick={handleCopyWaiterUrl}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-3.5 text-sm font-semibold text-[#202824] hover:bg-stone-50"
          >
            <Copy className="h-4 w-4" /> {t(language, 'Copy link', 'लिंक कपी')}
          </button>
        </div>

        <form onSubmit={handleAdd} className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#202824]">
              {mode === 'supabase'
                ? t(language, 'Create waiter or admin login', 'नयाँ वेटर वा एडमिन लगइन बनाउनुहोस्')
                : t(language, 'Add sample staff member', 'नयाँ कर्मचारी थप्नुहोस्')}
            </h2>
            <span className="text-xs text-stone-500">
              {mode === 'supabase'
                ? t(language, 'Waiters cannot see bills, payments, or udharo.', 'वेटरले बिल र उधारो देख्दैनन्।')
                : ''}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold mb-1">{t(language, 'Full name', 'पूरा नाम')}</label>
              <input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Ramesh Thapa"
                className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">{t(language, 'Username', 'युजरनेम')}</label>
              <input
                required
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                placeholder="ramesh"
                className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">{t(language, 'Role', 'रोल')}</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as 'admin' | 'waiter')}
                className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm bg-white"
              >
                <option value="waiter">{t(language, 'Waiter', 'वेटर')}</option>
                <option value="admin">{t(language, 'Admin', 'एडमिन')}</option>
              </select>
            </div>
            {mode === 'supabase' && (
              <>
                <div>
                  <label className="block text-xs font-semibold mb-1">{t(language, 'Login email', 'लगइन इमेल')}</label>
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="waiter1@chiyagodam.com"
                    className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">{t(language, 'Password (min 6 chars)', 'पासवर्ड (कम्तीमा ६ अक्षर)')}</label>
                  <div className="relative">
                    <input
                      required
                      minLength={6}
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full min-h-[42px] rounded-xl border border-stone-300 pl-3 pr-10 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-500 hover:text-stone-800"
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </>
            )}
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#174A3A] px-4 text-sm font-semibold text-white hover:bg-[#10382C] disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {saving
                ? t(language, 'Creating...', 'बनाउँदै...')
                : mode === 'supabase'
                ? t(language, 'Create login', 'लगइन बनाउनुहोस्')
                : t(language, 'Add staff', 'कर्मचारी थप्नुहोस्')}
            </button>
          </div>
        </form>

        <div className="rounded-2xl border border-stone-200 bg-white divide-y divide-stone-100">
          {(snap?.staffProfiles || []).map((prof) => {
            const count = (snap?.orders || []).filter((o) => o.createdByStaffId === prof.id).length;
            const isSelf = session?.user?.id === prof.id;
            const isResetting = resetTargetId === prof.id;
            return (
              <div key={prof.id} className="px-5 py-3.5 space-y-2.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {prof.displayName} <span className="font-mono text-xs text-stone-500">@{prof.username}</span>
                      {isSelf && <span className="ml-2 text-xs font-normal text-stone-500">({t(language, 'You', 'तपाईं')})</span>}
                    </p>
                    <p className="text-xs text-stone-500 capitalize">{prof.role} · {count} orders entered</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`text-xs font-semibold ${prof.isActive ? 'text-emerald-700' : 'text-stone-400'}`}>
                      {prof.isActive ? t(language, 'Active', 'सक्रिय') : t(language, 'Disabled', 'बन्द')}
                    </span>
                    {mode === 'supabase' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setResetTargetId(isResetting ? null : prof.id);
                            setResetPassword('');
                          }}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                        >
                          <KeyRound className="h-3.5 w-3.5" /> {t(language, 'Reset password', 'पासवर्ड बदल्नुहोस्')}
                        </button>
                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => handleToggleActive(prof.id, !prof.isActive)}
                            className="min-h-[34px] rounded-lg border border-stone-200 px-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                          >
                            {prof.isActive ? t(language, 'Disable', 'बन्द गर्नुहोस्') : t(language, 'Enable', 'चालू गर्नुहोस्')}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
                {mode === 'supabase' && isResetting && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      minLength={6}
                      value={resetPassword}
                      onChange={(e) => setResetPassword(e.target.value)}
                      placeholder={t(language, 'New password (min 6 chars)', 'नयाँ पासवर्ड (६+ अक्षर)')}
                      className="min-h-[36px] flex-1 min-w-[200px] rounded-lg border border-stone-300 px-3 text-xs"
                    />
                    <button
                      type="button"
                      disabled={resetPassword.length < 6}
                      onClick={() => handleResetPassword(prof.id)}
                      className="min-h-[36px] rounded-lg bg-[#174A3A] px-3 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {t(language, 'Save password', 'सेभ गर्नुहोस्')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResetTargetId(null);
                        setResetPassword('');
                      }}
                      className="min-h-[36px] rounded-lg border border-stone-200 px-3 text-xs text-stone-600"
                    >
                      {t(language, 'Cancel', 'रद्द')}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-2.5">
          <h2 className="text-base font-semibold">Recent Activity Log</h2>
          <div className="max-h-80 overflow-y-auto divide-y divide-stone-100">
            {(snap?.activityLogs || []).slice(0, 30).map((log) => (
              <div key={log.id} className="py-2 text-xs flex items-center justify-between gap-3">
                <span><strong>{log.actorName}</strong> · {log.summary}</span>
                <span className="font-mono text-stone-400 shrink-0">{formatKathmanduDateTime(log.createdAt, 'en')}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </StaffShell>
  );
};

export const AdminNotificationsPage: React.FC = () => {
  const { language, toast, triggerSyncNow } = useApp();
  const { snap, pendingOrdersCount, openRequestsCount, unreadNotificationsCount } = useAdminCounts();

  const handleReq = async (id: string, status: 'acknowledged' | 'completed') => {
    try {
      await dataService.updateWaiterRequest(id, status);
      triggerSyncNow();
      toast({ tone: 'success', title: `Request ${status}` });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Failed.' });
    }
  };

  return (
    <StaffShell
      role="admin"
      title={t(language, 'Notifications & Requests', 'सूचना र ग्राहक अनुरोध')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
      unreadNotificationsCount={unreadNotificationsCount}
    >
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <BellRing className="h-4 w-4 text-purple-700" />
            Customer Requests ({openRequestsCount} open)
          </h2>
          {(snap?.waiterRequests || []).length === 0 ? (
            <p className="text-xs text-stone-500">No waiter calls yet.</p>
          ) : (
            (snap?.waiterRequests || []).slice(0, 20).map((req) => (
              <div key={req.id} className="rounded-xl border border-stone-200 p-3.5 flex items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-sm text-[#202824]">{req.tableName} · {labelRequestReason(req.reason, language)}</p>
                  <p className="font-mono text-stone-500">{req.requestNumber} · {labelRequestStatus(req.status, language)}</p>
                </div>
                {req.status !== 'completed' && (
                  <div className="flex gap-1.5">
                    {req.status === 'open' && (
                      <button type="button" onClick={() => handleReq(req.id, 'acknowledged')} className="rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 font-semibold text-sky-900">Ack</button>
                    )}
                    <button type="button" onClick={() => handleReq(req.id, 'completed')} className="rounded-lg bg-[#174A3A] px-2.5 py-1.5 font-semibold text-white">Done</button>
                  </div>
                )}
              </div>
            ))
          )}
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Activity Alerts</h2>
            <button
              type="button"
              onClick={async () => {
                await dataService.markNotificationsRead();
                triggerSyncNow();
              }}
              className="text-xs font-semibold text-[#174A3A] hover:underline inline-flex items-center gap-1"
            >
              <Check className="h-3.5 w-3.5" /> Mark all read
            </button>
          </div>
          <div className="divide-y divide-stone-100 max-h-[520px] overflow-y-auto">
            {(snap?.notifications || []).map((n) => (
              <div key={n.id} className={`py-2.5 text-xs ${n.isRead ? 'text-stone-500' : 'text-[#202824] font-medium'}`}>
                <p>{language === 'ne' ? n.titleNe : n.title}</p>
                <p className="text-stone-500 mt-0.5">{language === 'ne' ? n.messageNe : n.message}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </StaffShell>
  );
};

export const AdminSettingsPage: React.FC = () => {
  const { mode, language, toast, triggerSyncNow } = useApp();
  const { snap, pendingOrdersCount, openRequestsCount, unreadNotificationsCount } = useAdminCounts();
  const [confirmReset, setConfirmReset] = useState(false);

  const [form, setForm] = useState(() => snap?.shop || null);
  const current = form || snap?.shop;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!current) return;
    try {
      await dataService.updateSettings({
        shopName: current.shopName,
        shopNameNe: current.shopNameNe,
        address: current.address,
        phone: current.phone,
        openingHours: current.openingHours,
        taxEnabled: current.taxEnabled,
        vatRateBps: current.vatRateBps,
        serviceEnabled: current.serviceEnabled,
        serviceRateBps: current.serviceRateBps,
        publicOrigin: current.publicOrigin,
        receiptFooter: current.receiptFooter,
        receiptFooterNe: current.receiptFooterNe,
        shopOpen: current.shopOpen,
        onlineOrderingEnabled: current.onlineOrderingEnabled,
      });
      triggerSyncNow();
      toast({ tone: 'success', title: 'Settings saved' });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Save failed.' });
    }
  };

  return (
    <StaffShell
      role="admin"
      title={t(language, 'Settings', 'सेटिङ्स')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
      unreadNotificationsCount={unreadNotificationsCount}
    >
      {current && (
        <form onSubmit={save} className="max-w-3xl space-y-5">
          <div className="rounded-2xl border border-stone-200 bg-white p-6 space-y-4">
            <h2 className="text-base font-semibold">Shop Identity</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Shop Name (EN)</label>
                <input value={current.shopName} onChange={(e) => setForm({ ...current, shopName: e.target.value })} className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Shop Name (NE)</label>
                <input value={current.shopNameNe} onChange={(e) => setForm({ ...current, shopNameNe: e.target.value })} className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Address</label>
                <input value={current.address} onChange={(e) => setForm({ ...current, address: e.target.value })} className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Phone</label>
                <input value={current.phone} onChange={(e) => setForm({ ...current, phone: e.target.value })} className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">Public QR Origin (HTTPS URL for printed cards)</label>
                <input value={current.publicOrigin} onChange={(e) => setForm({ ...current, publicOrigin: e.target.value })} placeholder="https://chiyagodam.pages.dev" className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm font-mono" />
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-6 space-y-4">
            <h2 className="text-base font-semibold">Tax, Service & Ordering</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <label className="flex items-center justify-between rounded-xl border border-stone-200 p-3.5">
                <span>VAT ({current.vatRateBps / 100}%)</span>
                <input type="checkbox" checked={current.taxEnabled} onChange={(e) => setForm({ ...current, taxEnabled: e.target.checked })} className="h-4 w-4 accent-[#174A3A]" />
              </label>
              <label className="flex items-center justify-between rounded-xl border border-stone-200 p-3.5">
                <span>Service charge ({current.serviceRateBps / 100}%)</span>
                <input type="checkbox" checked={current.serviceEnabled} onChange={(e) => setForm({ ...current, serviceEnabled: e.target.checked })} className="h-4 w-4 accent-[#174A3A]" />
              </label>
              <label className="flex items-center justify-between rounded-xl border border-stone-200 p-3.5">
                <span>Shop open</span>
                <input type="checkbox" checked={current.shopOpen} onChange={(e) => setForm({ ...current, shopOpen: e.target.checked })} className="h-4 w-4 accent-[#174A3A]" />
              </label>
              <label className="flex items-center justify-between rounded-xl border border-stone-200 p-3.5">
                <span>Customer QR ordering enabled</span>
                <input type="checkbox" checked={current.onlineOrderingEnabled} onChange={(e) => setForm({ ...current, onlineOrderingEnabled: e.target.checked })} className="h-4 w-4 accent-[#174A3A]" />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="submit" className="min-h-[44px] rounded-xl bg-[#174A3A] px-6 text-sm font-semibold text-white hover:bg-[#10382C]">
              Save settings
            </button>
            {mode !== 'supabase' && (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-4 text-xs font-semibold text-red-800"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset sandbox data
              </button>
            )}
          </div>
        </form>
      )}

      <ConfirmDialog
        open={confirmReset}
        destructive
        title="Reset sandbox to initial seed?"
        description="This clears all orders, payments, and credits in the public sandbox and restores Tables 01–07."
        confirmLabel="Reset sandbox"
        onCancel={() => setConfirmReset(false)}
        onConfirm={async () => {
          await dataService.resetDemoData();
          setForm(null);
          setConfirmReset(false);
          triggerSyncNow();
          toast({ tone: 'info', title: 'Sandbox reset to fresh seed data.' });
        }}
      />
    </StaffShell>
  );
};
