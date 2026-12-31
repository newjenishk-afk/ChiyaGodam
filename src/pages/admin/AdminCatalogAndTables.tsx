import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import { Plus, RotateCw, Download, Printer, ExternalLink, Search, Merge } from 'lucide-react';
import { StaffShell } from '../../components/StaffShell';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { BrandMark } from '../../components/BrandMark';
import { ProductVisual } from '../../components/ProductVisual';
import { useAdminCounts } from './AdminDashboardAndPos';
import { useApp } from '../../context/AppContext';
import { formatNPR, paisaToRupees } from '../../lib/money';
import { deriveTableSummary } from '../../lib/tableStatus';
import { labelTableStatus, t } from '../../lib/i18n';
import { dataService } from '../../services/dataService';
import type { Product, RestaurantTable } from '../../types/domain';

export const AdminTablesPage: React.FC = () => {
  const { language, toast, triggerSyncNow } = useApp();
  const { snap, pendingOrdersCount, openRequestsCount, unreadNotificationsCount } = useAdminCounts();
  const [newSeats, setNewSeats] = useState(4);
  const [newName, setNewName] = useState('');
  const [mergeSrc, setMergeSrc] = useState('');
  const [mergeDst, setMergeDst] = useState('');

  const handleAddTable = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const tb = await dataService.createTable({ name: newName.trim() || undefined, seats: newSeats });
      setNewName('');
      triggerSyncNow();
      toast({ tone: 'success', title: `Added ${tb.name}`, description: 'QR token generated automatically.' });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Unable to add table.' });
    }
  };

  const handleLifecycle = async (tb: RestaurantTable, lifecycleStatus: RestaurantTable['lifecycleStatus']) => {
    try {
      await dataService.updateTable(tb.id, { lifecycleStatus });
      triggerSyncNow();
      toast({ tone: 'success', title: `${tb.name} marked ${lifecycleStatus}` });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Update failed.' });
    }
  };

  const handleMerge = async () => {
    if (!mergeSrc || !mergeDst) return;
    try {
      await dataService.mergeVisits(mergeSrc, mergeDst);
      setMergeSrc('');
      setMergeDst('');
      triggerSyncNow();
      toast({ tone: 'success', title: 'Visits merged cleanly' });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Merge failed.' });
    }
  };

  const activeVisits = (snap?.tables || []).filter((tb) => tb.activeSessionId);

  return (
    <StaffShell
      role="admin"
      title={t(language, 'Tables Management', 'टेबल व्यवस्थापन')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
      unreadNotificationsCount={unreadNotificationsCount}
    >
      <div className="space-y-6">
        <form onSubmit={handleAddTable} className="rounded-2xl border border-stone-200 bg-white p-5 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="new-table-name" className="block text-xs font-semibold text-stone-600 mb-1">Table name (optional)</label>
            <input
              id="new-table-name"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Auto (e.g. Table 08)"
              className="min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="new-table-seats" className="block text-xs font-semibold text-stone-600 mb-1">Seats</label>
            <input
              id="new-table-seats"
              type="number"
              min={1}
              max={20}
              value={newSeats}
              onChange={(e) => setNewSeats(Number(e.target.value))}
              className="w-24 min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm font-mono"
            />
          </div>
          <button
            type="submit"
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-[#174A3A] px-4 text-sm font-semibold text-white hover:bg-[#10382C]"
          >
            <Plus className="h-4 w-4" />
            Add table
          </button>
        </form>

        {activeVisits.length >= 2 && (
          <div className="rounded-2xl border border-stone-200 bg-white p-4 flex flex-wrap items-center gap-3 text-sm">
            <span className="font-semibold inline-flex items-center gap-1.5"><Merge className="h-4 w-4" /> Merge unpaid visits:</span>
            <select value={mergeSrc} onChange={(e) => setMergeSrc(e.target.value)} className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs">
              <option value="">From table...</option>
              {activeVisits.map((tb) => <option key={tb.id} value={tb.id}>{tb.name}</option>)}
            </select>
            <span>→</span>
            <select value={mergeDst} onChange={(e) => setMergeDst(e.target.value)} className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs">
              <option value="">Into table...</option>
              {activeVisits.filter((tb) => tb.id !== mergeSrc).map((tb) => <option key={tb.id} value={tb.id}>{tb.name}</option>)}
            </select>
            <button type="button" onClick={handleMerge} className="rounded-lg bg-[#174A3A] px-3 py-1.5 text-xs font-semibold text-white">Merge</button>
          </div>
        )}

        <div className="rounded-2xl border border-stone-200 bg-white overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-stone-200 bg-[#F8F5EE] text-left text-xs text-stone-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Table</th>
                <th className="px-4 py-3 font-semibold">Seats</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Visit Total</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {(snap?.tables || []).map((tb) => {
                const s = deriveTableSummary(tb, snap!.sessions, snap!.orders, snap!.waiterRequests);
                return (
                  <tr key={tb.id}>
                    <td className="px-4 py-3 font-semibold">{tb.name} <span className="text-xs text-stone-500 font-normal">· {tb.nameNe}</span></td>
                    <td className="px-4 py-3 font-mono tabular-nums">{tb.seats}</td>
                    <td className="px-4 py-3 text-xs font-medium">{labelTableStatus(s.visualStatus, language)}</td>
                    <td className="px-4 py-3 font-mono tabular-nums">{s.subtotalPaisa > 0 ? formatNPR(s.subtotalPaisa) : '—'}</td>
                    <td className="px-4 py-3 text-right space-x-2">
                      {tb.activeSessionId && s.activeOrderCount === 0 && (
                        <button
                          type="button"
                          onClick={async () => {
                            await dataService.openOrCloseEmptyVisit(tb.id, 'close');
                            triggerSyncNow();
                          }}
                          className="text-xs font-medium text-amber-800 hover:underline"
                        >
                          Close empty
                        </button>
                      )}
                      {tb.lifecycleStatus === 'active' ? (
                        <button
                          type="button"
                          onClick={() => handleLifecycle(tb, 'disabled')}
                          className="text-xs font-medium text-stone-600 hover:text-red-700"
                        >
                          Disable
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleLifecycle(tb, 'active')}
                          className="text-xs font-medium text-[#174A3A] hover:underline"
                        >
                          Reactivate
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </StaffShell>
  );
};

export const AdminMenuPage: React.FC = () => {
  const { language, toast, triggerSyncNow } = useApp();
  const { snap, pendingOrdersCount, openRequestsCount, unreadNotificationsCount } = useAdminCounts();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Partial<Product> & { priceRs?: number } | null>(null);

  const products = (snap?.products || []).filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return p.name.toLowerCase().includes(q) || p.nameNe.toLowerCase().includes(q);
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing?.name || !editing.categoryId) return;
    try {
      await dataService.upsertProduct({
        id: editing.id,
        categoryId: editing.categoryId,
        name: editing.name,
        nameNe: editing.nameNe || editing.name,
        description: editing.description || '',
        descriptionNe: editing.descriptionNe || '',
        priceRs: editing.priceRs ?? paisaToRupees(editing.pricePaisa || 0),
        isAvailable: editing.isAvailable ?? true,
        isFeatured: editing.isFeatured ?? false,
        supportsSugarOptions: editing.supportsSugarOptions ?? true,
        supportsTeaOptions: editing.supportsTeaOptions ?? false,
      });
      setEditing(null);
      triggerSyncNow();
      toast({ tone: 'success', title: 'Menu item saved' });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Save failed.' });
    }
  };

  return (
    <StaffShell
      role="admin"
      title={t(language, 'Menu Management', 'मेनु व्यवस्थापन')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
      unreadNotificationsCount={unreadNotificationsCount}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:w-72">
            <Search className="h-4 w-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search items..."
              className="w-full min-h-[42px] rounded-xl border border-stone-300 bg-white pl-10 pr-3 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={() => setEditing({ categoryId: snap?.categories[0]?.id || '', name: '', priceRs: 50, isAvailable: true, supportsSugarOptions: true })}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-[#174A3A] px-4 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" />
            Add product
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {products.map((p) => (
            <div key={p.id} className="rounded-2xl border border-stone-200 bg-white overflow-hidden flex flex-col">
              <div className="h-36 bg-stone-100">
                <ProductVisual imageUrl={p.imageUrl} visualKey={p.visualKey} alt={p.name} />
              </div>
              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-semibold text-[#202824]">{p.name}</h3>
                    <span className="font-mono text-sm font-bold text-[#174A3A] tabular-nums">{formatNPR(p.pricePaisa)}</span>
                  </div>
                  <p className="text-xs text-stone-500 mt-0.5">{p.nameNe}</p>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-stone-100">
                  <button
                    type="button"
                    onClick={async () => {
                      await dataService.upsertProduct({
                        id: p.id,
                        name: p.name,
                        categoryId: p.categoryId,
                        isAvailable: !p.isAvailable,
                      });
                      triggerSyncNow();
                    }}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                      p.isAvailable ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'
                    }`}
                  >
                    {p.isAvailable ? 'In stock' : 'Sold out'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing({ ...p, priceRs: paisaToRupees(p.pricePaisa) })}
                    className="text-xs font-semibold text-[#174A3A] hover:underline"
                  >
                    Edit
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSave} className="w-full max-w-md rounded-2xl bg-white p-6 space-y-4 shadow-xl">
            <h3 className="text-lg font-bold">{editing.id ? 'Edit product' : 'New product'}</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Name (EN)</label>
                <input required value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Name (NE)</label>
                <input value={editing.nameNe || ''} onChange={(e) => setEditing({ ...editing, nameNe: e.target.value })} className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Category</label>
                <select value={editing.categoryId || ''} onChange={(e) => setEditing({ ...editing, categoryId: e.target.value })} className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm">
                  {(snap?.categories || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Price (Rs.)</label>
                <input required type="number" min={1} step="0.5" value={editing.priceRs ?? ''} onChange={(e) => setEditing({ ...editing, priceRs: Number(e.target.value) })} className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm font-mono" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Description</label>
              <textarea value={editing.description || ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} rows={2} className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm" />
            </div>
            <div className="flex items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={Boolean(editing.isAvailable)} onChange={(e) => setEditing({ ...editing, isAvailable: e.target.checked })} />
                Available
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={Boolean(editing.isFeatured)} onChange={(e) => setEditing({ ...editing, isFeatured: e.target.checked })} />
                Featured
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={Boolean(editing.supportsSugarOptions)} onChange={(e) => setEditing({ ...editing, supportsSugarOptions: e.target.checked })} />
                Sugar options
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="rounded-xl border border-stone-300 px-4 py-2 text-sm">Cancel</button>
              <button type="submit" className="rounded-xl bg-[#174A3A] px-4 py-2 text-sm font-semibold text-white">Save</button>
            </div>
          </form>
        </div>
      )}
    </StaffShell>
  );
};

export const AdminCategoriesPage: React.FC = () => {
  const { language, toast, triggerSyncNow } = useApp();
  const { snap, pendingOrdersCount, openRequestsCount, unreadNotificationsCount } = useAdminCounts();
  const [name, setName] = useState('');
  const [nameNe, setNameNe] = useState('');

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await dataService.upsertCategory({ name: name.trim(), nameNe: nameNe.trim() || name.trim() });
      setName('');
      setNameNe('');
      triggerSyncNow();
      toast({ tone: 'success', title: 'Category added' });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Error' });
    }
  };

  return (
    <StaffShell
      role="admin"
      title={t(language, 'Categories', 'वर्गहरू')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
      unreadNotificationsCount={unreadNotificationsCount}
    >
      <div className="max-w-3xl space-y-5">
        <form onSubmit={handleAdd} className="rounded-2xl border border-stone-200 bg-white p-5 flex flex-wrap gap-3 items-end">
          <div className="flex-1 min-w-[160px]">
            <label className="block text-xs font-semibold mb-1">Category (EN)</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Momo" className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm" />
          </div>
          <div className="flex-1 min-w-[160px]">
            <label className="block text-xs font-semibold mb-1">Category (NE)</label>
            <input value={nameNe} onChange={(e) => setNameNe(e.target.value)} placeholder="जस्तै: मःमः" className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm" />
          </div>
          <button type="submit" className="min-h-[42px] rounded-xl bg-[#174A3A] px-4 text-sm font-semibold text-white">Add</button>
        </form>

        <div className="rounded-2xl border border-stone-200 bg-white divide-y divide-stone-100">
          {(snap?.categories || []).map((cat) => (
            <div key={cat.id} className="px-5 py-3.5 flex items-center justify-between text-sm">
              <div>
                <span className="font-semibold">{cat.name}</span>
                <span className="text-stone-500 ml-2">{cat.nameNe}</span>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await dataService.upsertCategory({ id: cat.id, name: cat.name, isActive: !cat.isActive });
                  triggerSyncNow();
                }}
                className={`text-xs font-semibold ${cat.isActive ? 'text-emerald-700' : 'text-stone-400'}`}
              >
                {cat.isActive ? 'Active' : 'Hidden'}
              </button>
            </div>
          ))}
        </div>
      </div>
    </StaffShell>
  );
};

export const AdminQrCodesPage: React.FC = () => {
  const { language, toast, triggerSyncNow } = useApp();
  const { snap, pendingOrdersCount, openRequestsCount, unreadNotificationsCount } = useAdminCounts();
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [rotateTarget, setRotateTarget] = useState<RestaurantTable | null>(null);

  const publicOrigin =
    snap?.shop.publicOrigin?.trim() ||
    (import.meta.env.VITE_PUBLIC_ORIGIN as string | undefined)?.trim() ||
    window.location.origin;

  useEffect(() => {
    if (!snap) return;
    let active = true;
    const generateAll = async () => {
      const next: Record<string, string> = {};
      for (const tb of snap.tables) {
        const url = `${publicOrigin.replace(/\/$/, '')}/t/${tb.qrToken}`;
        next[tb.id] = await QRCode.toDataURL(url, { width: 480, margin: 3, color: { dark: '#10382C', light: '#FFFFFF' } });
      }
      if (active) setQrMap(next);
    };
    generateAll();
    return () => { active = false; };
  }, [snap, publicOrigin]);

  const downloadPng = (tb: RestaurantTable) => {
    const src = qrMap[tb.id];
    if (!src) return;
    const a = document.createElement('a');
    a.href = src;
    a.download = `chiya-godam-${tb.code}-qr.png`;
    a.click();
  };

  const downloadPdf = async (tb: RestaurantTable) => {
    const src = qrMap[tb.id];
    if (!src) return;
    const doc = new jsPDF({ unit: 'mm', format: 'a5' });
    doc.setFillColor(248, 245, 238);
    doc.rect(0, 0, 148, 210, 'F');
    doc.setTextColor(23, 74, 58);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.text(snap?.shop.shopName || 'Chiya Godam', 74, 28, { align: 'center' });
    doc.setFontSize(28);
    doc.text(tb.name, 74, 48, { align: 'center' });
    doc.addImage(src, 'PNG', 29, 58, 90, 90);
    doc.setFontSize(14);
    doc.text('Scan to Order', 74, 162, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(80, 80, 80);
    doc.text('Open your phone camera and point at the QR code.', 74, 172, { align: 'center' });
    doc.save(`chiya-godam-${tb.code}-card.pdf`);
  };

  return (
    <StaffShell
      role="admin"
      title={t(language, 'Table QR Codes', 'टेबल QR कोडहरू')}
      pendingOrdersCount={pendingOrdersCount}
      openRequestsCount={openRequestsCount}
      unreadNotificationsCount={unreadNotificationsCount}
    >
      <div className="space-y-5">
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4">
          <div className="text-xs text-stone-600">
            <span className="font-semibold text-[#202824]">QR Origin:</span> <span className="font-mono">{publicOrigin}</span>
            {publicOrigin.includes('localhost') && (
              <span className="ml-2 text-amber-700 font-medium">Set a public origin in Settings before printing for guests.</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#174A3A] px-4 text-xs font-semibold text-white"
          >
            <Printer className="h-4 w-4" />
            Print A4 Table Cards
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {(snap?.tables || []).map((tb) => {
            const url = `${publicOrigin.replace(/\/$/, '')}/t/${tb.qrToken}`;
            return (
              <div key={tb.id} className="rounded-2xl border border-stone-200 bg-white p-6 flex flex-col items-center text-center break-inside-avoid">
                <div className="flex items-center gap-2 text-[#174A3A]">
                  <BrandMark size={24} />
                  <span className="font-bold tracking-tight">{snap?.shop.shopName}</span>
                </div>
                <h2 className="mt-2 text-xl font-bold text-[#202824]">{tb.name}</h2>
                <p className="text-xs text-stone-500">v{tb.qrTokenVersion} · {tb.lifecycleStatus}</p>

                <div className="mt-4 rounded-xl border border-stone-200 p-2 bg-white">
                  {qrMap[tb.id] ? (
                    <img src={qrMap[tb.id]} alt={`QR code for ${tb.name}`} className="h-44 w-44" />
                  ) : (
                    <div className="h-44 w-44 bg-stone-100 animate-pulse rounded-lg" />
                  )}
                </div>

                <p className="mt-3 text-sm font-semibold text-[#174A3A]">Scan to Order</p>
                <p className="text-[11px] text-stone-500 mt-0.5">Point your phone camera at this card</p>

                <div className="no-print mt-4 flex flex-wrap justify-center gap-2 w-full">
                  <a
                    href={`/t/${tb.qrToken}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-medium hover:bg-stone-50"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Test
                  </a>
                  <button
                    type="button"
                    onClick={() => downloadPng(tb)}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-medium hover:bg-stone-50"
                  >
                    <Download className="h-3.5 w-3.5" /> PNG
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadPdf(tb)}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-medium hover:bg-stone-50"
                  >
                    <Download className="h-3.5 w-3.5" /> PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setRotateTarget(tb)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    <RotateCw className="h-3.5 w-3.5" /> Rotate
                  </button>
                </div>
                <p className="no-print mt-2 text-[10px] font-mono text-stone-400 truncate max-w-full">{url}</p>
              </div>
            );
          })}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(rotateTarget)}
        destructive
        title={`Rotate QR for ${rotateTarget?.name}?`}
        description="The previous printed QR code and any open guest sessions for it will stop working immediately."
        confirmLabel="Rotate QR"
        onCancel={() => setRotateTarget(null)}
        onConfirm={async () => {
          if (!rotateTarget) return;
          try {
            await dataService.rotateTableQr(rotateTarget.id);
            triggerSyncNow();
            toast({ tone: 'success', title: `QR rotated for ${rotateTarget.name}` });
          } catch (err) {
            toast({ tone: 'error', title: err instanceof Error ? err.message : 'Failed.' });
          }
          setRotateTarget(null);
        }}
      />
    </StaffShell>
  );
};
