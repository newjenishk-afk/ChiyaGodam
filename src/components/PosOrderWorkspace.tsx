import React, { useMemo, useRef, useState } from 'react';
import { Search, Minus, Plus, Trash2, CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { StaffSnapshot, Product, CartItem, SelectedOptionSnapshot, OrderSource } from '../types/domain';
import { ProductVisual } from './ProductVisual';
import { ProductOptionModal } from './ProductOptionModal';
import { calculateCartSubtotalPaisa, formatNPR, mergeCartItem } from '../lib/money';
import { deriveTableSummary } from '../lib/tableStatus';
import { labelOrderStatus, labelTableStatus, t } from '../lib/i18n';
import { useApp } from '../context/AppContext';
import { dataService } from '../services/dataService';

interface PosOrderWorkspaceProps {
  snap: StaffSnapshot;
  source: Exclude<OrderSource, 'qr'>;
  initialTableId?: string;
}

export const PosOrderWorkspace: React.FC<PosOrderWorkspaceProps> = ({ snap, source, initialTableId }) => {
  const { language, toast, triggerSyncNow } = useApp();
  const activeTables = snap.tables.filter((tb) => tb.lifecycleStatus === 'active');
  const [selectedTableId, setSelectedTableId] = useState<string>(initialTableId || activeTables[0]?.id || '');
  const [selectedCat, setSelectedCat] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const retryKeyRef = useRef<string | null>(null);

  const selectedTable = activeTables.find((tb) => tb.id === selectedTableId) || activeTables[0];
  const tableSummary = selectedTable
    ? deriveTableSummary(selectedTable, snap.sessions, snap.orders, snap.waiterRequests)
    : null;

  const products = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snap.products.filter((p) => {
      if (p.isArchived) return false;
      if (selectedCat !== 'all' && p.categoryId !== selectedCat) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.nameNe.toLowerCase().includes(q);
    });
  }, [snap.products, selectedCat, search]);

  const addProduct = (payload: {
    product: Product;
    quantity: number;
    options: SelectedOptionSnapshot[];
    notes: string;
  }) => {
    setCart((prev) =>
      mergeCartItem(prev, {
        productId: payload.product.id,
        productName: payload.product.name,
        productNameNe: payload.product.nameNe,
        unitPricePaisa: payload.product.pricePaisa,
        quantity: payload.quantity,
        options: payload.options,
        optionsTotalPaisa: payload.options.reduce((s, o) => s + o.priceDeltaPaisa, 0),
        notes: payload.notes,
        imageUrl: payload.product.imageUrl,
        visualKey: payload.product.visualKey,
      })
    );
  };

  const quickAdd = (p: Product) => {
    if (!p.isAvailable) return;
    if (p.supportsSugarOptions || p.supportsTeaOptions) {
      setActiveProduct(p);
      return;
    }
    addProduct({ product: p, quantity: 1, options: [], notes: '' });
  };

  const updateQty = (key: string, qty: number) => {
    setCart((prev) =>
      qty <= 0 ? prev.filter((i) => i.key !== key) : prev.map((i) => (i.key === key ? { ...i, quantity: qty } : i))
    );
  };

  const subtotalPaisa = calculateCartSubtotalPaisa(cart);

  const handlePlaceOrder = async () => {
    if (!selectedTable || cart.length === 0 || submitting) return;
    setSubmitting(true);
    if (!retryKeyRef.current) {
      retryKeyRef.current = `${source}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    }
    try {
      const ord = await dataService.placeStaffOrder({
        tableId: selectedTable.id,
        source,
        idempotencyKey: retryKeyRef.current,
        items: cart.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          optionIds: i.options.map((o) => o.optionId),
          notes: i.notes,
        })),
      });
      retryKeyRef.current = null;
      setCart([]);
      triggerSyncNow();
      toast({
        tone: 'success',
        title: `${ord.orderNumber} added to ${selectedTable.name}`,
        description: formatNPR(ord.subtotalPaisa),
      });
    } catch (err) {
      toast({
        tone: 'error',
        title: err instanceof Error ? err.message : 'Unable to submit order.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* Left: Menu Grid */}
      <div className="xl:col-span-8 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(language, 'Search menu items...', 'मेनु खोज्नुहोस्...')}
              className="w-full min-h-[42px] rounded-xl border border-stone-300 bg-white pl-10 pr-4 text-sm focus:border-[#174A3A] focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            <button
              type="button"
              onClick={() => setSelectedCat('all')}
              className={`min-h-[40px] rounded-xl px-3.5 text-xs font-medium whitespace-nowrap ${
                selectedCat === 'all' ? 'bg-[#174A3A] text-white' : 'bg-white border border-stone-200 text-stone-700'
              }`}
            >
              {t(language, 'All', 'सबै')}
            </button>
            {snap.categories.filter((c) => !c.isArchived && c.isActive).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCat(cat.id)}
                className={`min-h-[40px] rounded-xl px-3.5 text-xs font-medium whitespace-nowrap ${
                  selectedCat === cat.id ? 'bg-[#174A3A] text-white' : 'bg-white border border-stone-200 text-stone-700'
                }`}
              >
                {language === 'ne' ? cat.nameNe : cat.name}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
          {products.map((product) => (
            <button
              key={product.id}
              type="button"
              disabled={!product.isAvailable}
              onClick={() => quickAdd(product)}
              className={`text-left rounded-2xl border border-stone-200 bg-white overflow-hidden transition-colors flex flex-col ${
                product.isAvailable ? 'hover:border-[#174A3A]' : 'opacity-55 cursor-not-allowed'
              }`}
            >
              <div className="aspect-[4/3] w-full bg-stone-100">
                <ProductVisual imageUrl={product.imageUrl} visualKey={product.visualKey} alt={product.name} />
              </div>
              <div className="p-3 w-full">
                <p className="text-sm font-semibold text-[#202824] truncate">
                  {language === 'ne' ? product.nameNe : product.name}
                </p>
                <div className="mt-1 flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold text-[#174A3A] tabular-nums">
                    {formatNPR(product.pricePaisa)}
                  </span>
                  <span className="text-stone-500">
                    {product.isAvailable ? t(language, 'Add', 'थप्नुहोस्') : t(language, 'Sold out', 'सकियो')}
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Right: Table, Existing Rounds & New Round Cart */}
      <aside className="xl:col-span-4 rounded-2xl border border-stone-200 bg-white p-5 space-y-5 xl:sticky xl:top-20">
        <div>
          <label htmlFor="pos-table-select" className="block text-xs font-semibold text-stone-600 mb-1.5">
            {t(language, 'Select table', 'टेबल छान्नुहोस्')}
          </label>
          <select
            id="pos-table-select"
            value={selectedTable?.id || ''}
            onChange={(e) => setSelectedTableId(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-stone-300 bg-[#F8F5EE] px-3 text-sm font-semibold text-[#202824] focus:border-[#174A3A] focus:outline-none"
          >
            {activeTables.map((tb) => {
              const s = deriveTableSummary(tb, snap.sessions, snap.orders, snap.waiterRequests);
              return (
                <option key={tb.id} value={tb.id}>
                  {tb.name} · {labelTableStatus(s.visualStatus, language)} {s.subtotalPaisa > 0 ? `(${formatNPR(s.subtotalPaisa)})` : ''}
                </option>
              );
            })}
          </select>
        </div>

        {tableSummary && tableSummary.session && (
          <div className="rounded-xl bg-[#F8F5EE] p-3.5 space-y-2 border border-stone-200/70">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#202824]">
                {t(language, 'Current visit rounds', 'हालको राउन्डहरू')} ({tableSummary.activeOrderCount})
              </span>
              <span className="font-mono font-semibold text-[#174A3A] tabular-nums">
                {formatNPR(tableSummary.subtotalPaisa)}
              </span>
            </div>
            <div className="max-h-32 overflow-y-auto space-y-1 text-xs text-stone-600">
              {tableSummary.orders.filter((o) => o.status !== 'cancelled').map((o) => (
                <div key={o.id} className="flex items-center justify-between">
                  <span className="font-mono">{o.orderNumber} · {labelOrderStatus(o.status, language)}</span>
                  <span className="font-mono tabular-nums">{formatNPR(o.subtotalPaisa)}</span>
                </div>
              ))}
            </div>
            {tableSummary.session.status === 'checkout_locked' && (
              <p className="text-xs font-medium text-amber-800 pt-1">
                {t(language, 'Table is locked for checkout.', 'टेबल बिलिङको लागि लक छ।')}
              </p>
            )}
          </div>
        )}

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#202824]">
              {t(language, 'New round', 'नयाँ राउन्ड')}
            </h2>
            {cart.length > 0 && (
              <button type="button" onClick={() => setCart([])} className="text-xs text-stone-500 hover:text-red-700">
                {t(language, 'Clear', 'खाली')}
              </button>
            )}
          </div>

          {cart.length === 0 ? (
            <p className="text-xs text-stone-500 py-4 text-center border border-dashed border-stone-200 rounded-xl">
              {t(language, 'Tap items on the left to add them to this round.', 'राउन्डमा थप्न बायाँतिरको परिकार थिच्नुहोस्।')}
            </p>
          ) : (
            <div className="divide-y divide-stone-100 max-h-64 overflow-y-auto">
              {cart.map((item) => (
                <div key={item.key} className="py-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#202824]">
                      {language === 'ne' ? item.productNameNe : item.productName}
                    </p>
                    {item.options.length > 0 && (
                      <p className="text-[11px] text-stone-500 truncate">
                        {item.options.map((o) => (language === 'ne' ? o.labelNe : o.label)).join(', ')}
                      </p>
                    )}
                    <p className="font-mono text-[11px] text-[#174A3A] tabular-nums mt-0.5">
                      {formatNPR((item.unitPricePaisa + item.optionsTotalPaisa) * item.quantity)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateQty(item.key, item.quantity - 1)}
                      aria-label={`Decrease ${item.productName}`}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-stone-200"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-5 text-center font-mono text-xs font-semibold tabular-nums">{item.quantity}</span>
                    <button
                      type="button"
                      onClick={() => updateQty(item.key, item.quantity + 1)}
                      aria-label={`Increase ${item.productName}`}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-stone-200"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => updateQty(item.key, 0)}
                      aria-label={`Remove ${item.productName}`}
                      className="flex h-7 w-7 items-center justify-center text-stone-400 hover:text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="border-t border-stone-200 pt-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm text-stone-600">{t(language, 'Round total', 'राउन्ड जम्मा')}</span>
            <span className="font-mono text-lg font-bold text-[#174A3A] tabular-nums">{formatNPR(subtotalPaisa)}</span>
          </div>
          <button
            type="button"
            disabled={!selectedTable || cart.length === 0 || submitting || tableSummary?.session?.status === 'checkout_locked'}
            onClick={handlePlaceOrder}
            className="w-full min-h-[46px] rounded-xl bg-[#174A3A] text-white text-sm font-semibold hover:bg-[#10382C] disabled:bg-stone-200 disabled:text-stone-500 transition-colors inline-flex items-center justify-center gap-2"
          >
            <CheckCircle2 className="h-4 w-4" />
            {submitting
              ? t(language, 'Submitting...', 'पठाउँदै...')
              : t(language, 'Send round to kitchen', 'अर्डर पठाउनुहोस्')}
          </button>

          {source === 'admin_pos' && selectedTable && tableSummary?.session && (
            <Link
              to={`/admin/billing?tableId=${selectedTable.id}`}
              className="block w-full text-center rounded-xl border border-[#174A3A]/25 bg-[#F8F5EE] py-2.5 text-xs font-semibold text-[#174A3A] hover:bg-[#174A3A] hover:text-white transition-colors"
            >
              {t(language, 'Open billing & checkout', 'बिलिङ र भुक्तानी खोल्नुहोस्')}
            </Link>
          )}
        </div>
      </aside>

      <ProductOptionModal
        product={activeProduct}
        onClose={() => setActiveProduct(null)}
        onAdd={addProduct}
      />
    </div>
  );
};
