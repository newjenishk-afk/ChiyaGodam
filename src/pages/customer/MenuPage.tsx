import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, QrCode, AlertTriangle, Plus, ReceiptText } from 'lucide-react';
import { CustomerShell } from '../../components/CustomerShell';
import { ProductVisual } from '../../components/ProductVisual';
import { ProductOptionModal } from '../../components/ProductOptionModal';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useApp } from '../../context/AppContext';
import { dataService } from '../../services/dataService';
import { HERO_IMAGE_URL } from '../../lib/seedData';
import { formatNPR } from '../../lib/money';
import { t, UI_COPY } from '../../lib/i18n';
import type { Product, SelectedOptionSnapshot } from '../../types/domain';

export const MenuPage: React.FC = () => {
  const { tableToken } = useParams<{ tableToken?: string }>();
  const navigate = useNavigate();
  const {
    language,
    guestBinding,
    setGuestBinding,
    cartTableId,
    openQrScanner,
    addToCart,
    replaceCartWithTable,
    toast,
    markSynced,
  } = useApp();

  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
  const [pendingSwitchItem, setPendingSwitchItem] = useState<{
    product: Product;
    quantity: number;
    options: SelectedOptionSnapshot[];
    notes: string;
    newTableId: string;
  } | null>(null);
  const [tableError, setTableError] = useState<string | null>(null);
  const detachedTokenRef = useRef<string | null>(null);

  useEffect(() => {
    if (!tableToken) {
      detachedTokenRef.current = null;
    }
  }, [tableToken]);

  const isExistingBindingForRoute = Boolean(
    tableToken && guestBinding && guestBinding.tableToken === tableToken && guestBinding.guestSessionId
  );
  const isDetachedRoute = Boolean(tableToken && detachedTokenRef.current === tableToken);

  // When visiting /t/:tableToken:
  // - If this phone is NOT yet bound to this token, open a fresh guest session (QR scan).
  // - If already bound, poll with getGuestSnapshot so a revoked session (bill paid / udharo / QR rotated)
  //   is detected and REMOVED immediately instead of silently re-creating a new session!
  const guestQuery = useQuery({
    queryKey: ['guest-snapshot', tableToken || 'public', isExistingBindingForRoute ? guestBinding?.guestSessionId : null],
    enabled: !isDetachedRoute,
    queryFn: async () => {
      if (tableToken) {
        if (isExistingBindingForRoute && guestBinding) {
          const snap = await dataService.getGuestSnapshot(guestBinding.guestSessionId, tableToken);
          markSynced(snap.syncedAt);
          return snap;
        }
        const snap = await dataService.openGuestTable(tableToken, null);
        markSynced(snap.syncedAt);
        return snap;
      }
      const snap = await dataService.getPublicMenu();
      markSynced(snap.syncedAt);
      return snap;
    },
    retry: false,
    refetchInterval: tableToken && !isDetachedRoute ? 3500 : false,
  });

  useEffect(() => {
    if (!tableToken) {
      setTableError(null);
      return;
    }
    if (detachedTokenRef.current === tableToken) {
      return;
    }
    if (guestQuery.error) {
      const message = guestQuery.error instanceof Error ? guestQuery.error.message : 'Invalid QR code.';
      if (isExistingBindingForRoute) {
        // Bill paid / visit closed / QR rotated -> detach table cleanly ONCE and prevent re-opening
        detachedTokenRef.current = tableToken;
        if (cartTableId === guestBinding?.tableId) {
          replaceCartWithTable(null, true);
        }
        setGuestBinding(null);
        setTableError(null);
        toast({
          tone: 'info',
          title: t(language, 'Your table session has ended', 'तपाईंको टेबल सत्र समाप्त भयो'),
          description: t(
            language,
            'Thank you for visiting! Scan a table QR code to order again.',
            'धन्यवाद! फेरि अर्डर गर्न टेबलको QR स्क्यान गर्नुहोस्।'
          ),
        });
        navigate('/', { replace: true });
        return;
      }
      setTableError(message);
      // Never accidentally retain a previous table session on invalid QR!
      setGuestBinding(null);
      return;
    }
    const snap = guestQuery.data;
    if (snap?.table && snap.guestSession) {
      setTableError(null);
      setGuestBinding({
        tableId: snap.table.id,
        tableName: snap.table.name,
        tableNameNe: snap.table.nameNe,
        tableToken,
        guestSessionId: snap.guestSession.id,
        visitGeneration: snap.guestSession.visitGeneration,
        guestRef: snap.guestSession.guestRef,
      });
    }
  }, [tableToken, guestQuery.data, guestQuery.error, isExistingBindingForRoute, guestBinding?.tableId, cartTableId, setGuestBinding, replaceCartWithTable, navigate, toast, language]);

  const snap = guestQuery.data;
  const hasValidTable = Boolean(tableToken && !tableError && snap?.table && snap?.guestSession);
  const activeTable = hasValidTable ? snap!.table! : null;
  const orderingPaused = Boolean(snap && (!snap.shop.shopOpen || !snap.shop.onlineOrderingEnabled));

  const categories = snap?.categories || [];
  const allProducts = snap?.products || [];
  const featuredProducts = useMemo(
    () => allProducts.filter((p) => p.isFeatured && p.isAvailable),
    [allProducts]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allProducts.filter((p) => {
      if (selectedCategory !== 'all' && p.categoryId !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.nameNe.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      );
    });
  }, [allProducts, selectedCategory, search]);

  const handleAdd = (payload: {
    product: Product;
    quantity: number;
    options: SelectedOptionSnapshot[];
    notes: string;
  }) => {
    if (!hasValidTable || !activeTable) {
      toast({
        tone: 'info',
        title: t(language, 'Scan your table QR first', 'पहिला आफ्नो टेबलको QR स्क्यान गर्नुहोस्'),
        description: t(language, 'Ordering opens once a table is linked.', 'टेबल जोडिएपछि मात्र अर्डर गर्न सकिन्छ।'),
      });
      return;
    }
    const cartItem = {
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
    };
    const res = addToCart(cartItem, activeTable.id);
    if (res.needsConfirmSwitch) {
      setPendingSwitchItem({ ...payload, newTableId: activeTable.id });
      return;
    }
    toast({
      tone: 'success',
      title: `${payload.quantity}× ${language === 'ne' ? payload.product.nameNe : payload.product.name}`,
      description: t(language, 'Added to your cart', 'कार्टमा थपियो'),
    });
  };

  const handleRequestBill = async () => {
    if (!guestBinding) return;
    try {
      const req = await dataService.createWaiterRequest({
        guestSessionId: guestBinding.guestSessionId,
        tableToken: guestBinding.tableToken,
        reason: 'request_bill',
      });
      toast({
        tone: 'success',
        title: t(language, `Bill requested (${req.requestNumber})`, `बिल मागियो (${req.requestNumber})`),
        description: t(language, 'Staff will bring your bill shortly.', 'कर्मचारीले छिट्टै बिल ल्याउनुहुनेछ।'),
      });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof Error ? err.message : 'Unable to request bill.' });
    }
  };

  return (
    <CustomerShell activeTableName={activeTable?.name} hasValidTable={hasValidTable}>
      <div className="max-w-6xl mx-auto px-4 lg:px-8 pt-4 lg:pt-6 space-y-6 lg:space-y-8">
        {/* Hero Split */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-stretch">
          <div className="lg:col-span-7 rounded-3xl bg-[#10382C] text-[#F8F5EE] p-5 sm:p-7 lg:p-10 flex flex-col justify-between min-h-[200px] lg:min-h-[260px]">
            <div>
              <p className="text-xs font-medium tracking-wide text-[#D6A65D]">
                {activeTable
                  ? `${language === 'ne' ? activeTable.nameNe : activeTable.name} · ${t(language, UI_COPY.tableReadOnly.en, UI_COPY.tableReadOnly.ne)}`
                  : t(language, 'Patan Durbar Road · Lalitpur', 'पाटन दरबार रोड · ललितपुर')}
              </p>
              <h1 className="mt-2.5 text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight leading-tight text-white">
                {activeTable
                  ? t(language, `Welcome to ${activeTable.name}`, `${activeTable.nameNe} मा स्वागत छ`)
                  : t(language, 'Warm Himalayan chiya, poured fresh to your table.', 'तातो हिमाली चिया, तपाईंको टेबलमै ताजा।')}
              </h1>
              <p className="mt-2.5 text-sm lg:text-base text-[#F8F5EE]/80 max-w-lg leading-relaxed">
                {t(
                  language,
                  'Browse our daily Ilam teas, clay-cup matka chiya, Nepali Arabica coffee, and hot snacks made to order.',
                  'इलामको दूध चिया, मटका चिया, नेपाली कफी र ताजा खाजा हेर्नुहोस्।'
                )}
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              {hasValidTable ? (
                <>
                  <Link
                    to="/cart"
                    className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-[#D6A65D] px-5 py-2 text-sm font-semibold text-[#10382C] hover:bg-[#c8964a] transition-colors"
                  >
                    {t(language, 'View cart', 'कार्ट हेर्नुहोस्')}
                  </Link>
                  <button
                    type="button"
                    onClick={handleRequestBill}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/25 px-4 py-2 text-sm font-medium text-white hover:bg-white/10 transition-colors"
                  >
                    <ReceiptText className="h-4 w-4" />
                    {t(language, UI_COPY.requestBill.en, UI_COPY.requestBill.ne)}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={openQrScanner}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#D6A65D] px-5 py-2.5 text-sm font-semibold text-[#10382C] hover:bg-[#c8964a] transition-colors"
                  >
                    <QrCode className="h-4 w-4" />
                    {t(language, 'Scan for Table', 'टेबल QR स्क्यान')}
                  </button>
                  <a
                    href="#menu-grid"
                    className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-white/25 px-5 py-2.5 text-sm font-medium text-white hover:bg-white/10 transition-colors"
                  >
                    {t(language, 'Explore menu', 'मेनु हेर्नुहोस्')}
                  </a>
                </>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 relative rounded-3xl overflow-hidden h-[190px] sm:h-[240px] lg:h-full bg-[#174A3A]">
            <img
              src={HERO_IMAGE_URL}
              alt="Steaming Nepali masala tea being poured from a brass kettle"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
          </div>
        </section>

        {/* Invalid QR Error OR Scan Guidance Banner (NEVER shows a table picker!) */}
        {tableError ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-red-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-red-900">
                  {t(language, 'Unable to open table session', 'टेबल सत्र खोल्न सकिएन')}
                </h2>
                <p className="mt-1 text-sm text-red-800">{tableError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={openQrScanner}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[#174A3A] px-4 text-xs font-semibold text-white hover:bg-[#10382C]"
            >
              <QrCode className="h-4 w-4" />
              {t(language, 'Scan for Table', 'QR स्क्यान')}
            </button>
          </div>
        ) : !hasValidTable && !guestQuery.isLoading ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#174A3A]/10 text-[#174A3A]">
                <QrCode className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[#202824]">
                  {t(language, UI_COPY.scanPromptTitle.en, UI_COPY.scanPromptTitle.ne)}
                </h2>
                <p className="mt-1 text-sm text-stone-600 leading-relaxed">
                  {t(language, UI_COPY.scanPromptBody.en, UI_COPY.scanPromptBody.ne)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={openQrScanner}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-[#174A3A] px-4 text-sm font-semibold text-white hover:bg-[#10382C] shrink-0"
            >
              <QrCode className="h-4 w-4" />
              {t(language, 'Scan for Table', 'टेबल QR स्क्यान')}
            </button>
          </div>
        ) : orderingPaused ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-amber-950">
                {t(language, 'Online QR ordering is temporarily paused', 'QR अर्डर अस्थायी रूपमा रोकिएको छ')}
              </h2>
              <p className="mt-1 text-sm text-amber-900">
                {t(language, 'You can still browse the menu or call a waiter to order.', 'मेनु हेर्नुहोस् वा अर्डरका लागि वेटर बोलाउनुहोस्।')}
              </p>
            </div>
          </div>
        ) : null}

        {/* Popular items */}
        {featuredProducts.length > 0 && !search && selectedCategory === 'all' && (
          <section className="space-y-4">
            <h2 className="text-xl font-semibold tracking-tight text-[#202824]">
              {t(language, UI_COPY.popular.en, UI_COPY.popular.ne)}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {featuredProducts.slice(0, 3).map((product) => (
                <article
                  key={product.id}
                  className="group rounded-2xl border border-stone-200 bg-white overflow-hidden flex flex-col transition-transform duration-150 hover:-translate-y-0.5"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-stone-100">
                    <ProductVisual
                      imageUrl={product.imageUrl}
                      visualKey={product.visualKey}
                      alt={product.name}
                    />
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-base font-semibold text-[#202824]">
                          {language === 'ne' ? product.nameNe : product.name}
                        </h3>
                        <span className="font-mono text-sm font-semibold text-[#174A3A] tabular-nums shrink-0">
                          {formatNPR(product.pricePaisa)}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-stone-600 line-clamp-2">
                        {language === 'ne' ? product.descriptionNe : product.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!hasValidTable || !product.isAvailable || orderingPaused}
                      onClick={() => setActiveProduct(product)}
                      className="w-full min-h-[42px] rounded-xl bg-[#174A3A] px-4 py-2 text-sm font-medium text-white hover:bg-[#10382C] disabled:bg-stone-200 disabled:text-stone-500 transition-colors inline-flex items-center justify-center gap-1.5"
                    >
                      <Plus className="h-4 w-4" />
                      {product.isAvailable
                        ? hasValidTable
                          ? t(language, 'Add to order', 'अर्डरमा थप्नुहोस्')
                          : t(language, 'Scan table QR to order', 'QR स्क्यान गरी अर्डर गर्नुहोस्')
                        : t(language, UI_COPY.outOfStock.en, UI_COPY.outOfStock.ne)}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* Full Menu Grid */}
        <section id="menu-grid" className="space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <h2 className="text-xl font-semibold tracking-tight text-[#202824]">
              {t(language, 'Full Menu', 'पूर्ण मेनु')}
            </h2>
            <div className="relative w-full md:w-72">
              <Search className="h-4 w-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t(language, UI_COPY.searchMenu.en, UI_COPY.searchMenu.ne)}
                className="w-full min-h-[42px] rounded-xl border border-stone-300 bg-white pl-10 pr-4 text-sm focus:border-[#174A3A] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`min-h-[38px] rounded-xl px-4 py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                selectedCategory === 'all'
                  ? 'bg-[#174A3A] text-white'
                  : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
              }`}
            >
              {t(language, UI_COPY.allCategories.en, UI_COPY.allCategories.ne)}
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`min-h-[38px] rounded-xl px-4 py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                  selectedCategory === cat.id
                    ? 'bg-[#174A3A] text-white'
                    : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
                }`}
              >
                {language === 'ne' ? cat.nameNe : cat.name}
              </button>
            ))}
          </div>

          {guestQuery.isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="h-72 rounded-2xl border border-stone-200 bg-white animate-pulse" />
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center">
              <p className="text-sm text-stone-600">{t(language, 'No items match your search.', 'खोजिएको परिकार फेला परेन।')}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredProducts.map((product) => {
                const cat = categories.find((c) => c.id === product.categoryId);
                return (
                  <article
                    key={product.id}
                    className={`rounded-2xl border border-stone-200 bg-white overflow-hidden flex flex-col ${
                      !product.isAvailable ? 'opacity-70' : ''
                    }`}
                  >
                    <div className="aspect-[4/3] w-full overflow-hidden bg-stone-100">
                      <ProductVisual
                        imageUrl={product.imageUrl}
                        visualKey={product.visualKey}
                        alt={product.name}
                      />
                    </div>
                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div>
                        <p className="text-xs text-stone-500">
                          {cat ? (language === 'ne' ? cat.nameNe : cat.name) : ''}
                          {!product.isAvailable ? ` · ${t(language, 'Sold out', 'सकियो')}` : ''}
                        </p>
                        <div className="mt-1 flex items-baseline justify-between gap-2">
                          <h3 className="text-base font-semibold text-[#202824]">
                            {language === 'ne' ? product.nameNe : product.name}
                          </h3>
                          <span className="font-mono text-sm font-semibold text-[#174A3A] tabular-nums shrink-0">
                            {formatNPR(product.pricePaisa)}
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-stone-600 line-clamp-2">
                          {language === 'ne' ? product.descriptionNe : product.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={!hasValidTable || !product.isAvailable || orderingPaused}
                        onClick={() => setActiveProduct(product)}
                        className="w-full min-h-[42px] rounded-xl border border-[#174A3A]/20 bg-[#F8F5EE] px-4 py-2 text-sm font-medium text-[#174A3A] hover:bg-[#174A3A] hover:text-white disabled:border-stone-200 disabled:bg-stone-100 disabled:text-stone-400 transition-colors"
                      >
                        {product.isAvailable
                          ? hasValidTable
                            ? t(language, 'Customize & add', 'छान्नुहोस् र थप्नुहोस्')
                            : t(language, 'Scan table QR', 'QR स्क्यान गर्नुहोस्')
                          : t(language, 'Sold out', 'सकियो')}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <ProductOptionModal
        product={activeProduct}
        onClose={() => setActiveProduct(null)}
        onAdd={handleAdd}
      />

      <ConfirmDialog
        open={Boolean(pendingSwitchItem)}
        title={t(language, 'Start cart for this table?', 'नयाँ टेबलको लागि कार्ट सुरु गर्ने?')}
        description={t(
          language,
          'Your cart has items from a different table. Clear the old cart before adding items here?',
          'तपाईंको कार्टमा अर्को टेबलको परिकार छ। पुरानो कार्ट खाली गरेर यहाँ थप्ने?'
        )}
        confirmLabel={t(language, 'Clear & add item', 'खाली गरी थप्नुहोस्')}
        onCancel={() => setPendingSwitchItem(null)}
        onConfirm={() => {
          if (!pendingSwitchItem) return;
          replaceCartWithTable(pendingSwitchItem.newTableId, true);
          addToCart(
            {
              productId: pendingSwitchItem.product.id,
              productName: pendingSwitchItem.product.name,
              productNameNe: pendingSwitchItem.product.nameNe,
              unitPricePaisa: pendingSwitchItem.product.pricePaisa,
              quantity: pendingSwitchItem.quantity,
              options: pendingSwitchItem.options,
              optionsTotalPaisa: pendingSwitchItem.options.reduce((s, o) => s + o.priceDeltaPaisa, 0),
              notes: pendingSwitchItem.notes,
              imageUrl: pendingSwitchItem.product.imageUrl,
              visualKey: pendingSwitchItem.product.visualKey,
            },
            pendingSwitchItem.newTableId
          );
          setPendingSwitchItem(null);
        }}
      />
    </CustomerShell>
  );
};
