import type { BillCalculation, DiscountType, SelectedOptionSnapshot, CartItem } from '../types/domain';

export const PAISA_PER_RUPEE = 100;
export const BPS_DENOMINATOR = 10000;

/** Round half-away-from-zero to nearest integer paisa using integer math */
export function multiplyBps(amountPaisa: number, bps: number): number {
  if (!Number.isFinite(amountPaisa) || !Number.isFinite(bps) || amountPaisa <= 0 || bps <= 0) {
    return 0;
  }
  return Math.floor((Math.round(amountPaisa) * Math.round(bps) + BPS_DENOMINATOR / 2) / BPS_DENOMINATOR);
}

/** Convert rupees (number or numeric string) safely to integer paisa */
export function rupeesToPaisa(rupees: number | string): number {
  const num = typeof rupees === 'string' ? Number(rupees.trim()) : rupees;
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * PAISA_PER_RUPEE);
}

/** Convert integer paisa to rupee decimal */
export function paisaToRupees(paisa: number): number {
  return Math.round(paisa) / PAISA_PER_RUPEE;
}

/** Format integer paisa as NPR currency string ("Rs. 120" or "Rs. 120.50") */
export function formatNPR(paisa: number, options?: { showZeroDecimals?: boolean; sign?: boolean }): string {
  const safe = Number.isFinite(paisa) ? Math.round(paisa) : 0;
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / PAISA_PER_RUPEE);
  const frac = abs % PAISA_PER_RUPEE;
  const formattedWhole = whole.toLocaleString('en-IN');
  const decimals = frac > 0 || options?.showZeroDecimals ? `.${String(frac).padStart(2, '0')}` : '';
  const prefix = negative ? '-Rs. ' : options?.sign && safe > 0 ? '+Rs. ' : 'Rs. ';
  return `${prefix}${formattedWhole}${decimals}`;
}

/** Calculate authoritative bill totals in integer paisa */
export function calculateBillTotals(params: {
  subtotalPaisa: number;
  discountType: DiscountType;
  discountValue: number; // paisa for 'fixed', basis points (0..10000) for 'percent'
  serviceEnabled: boolean;
  serviceRateBps: number;
  taxEnabled: boolean;
  vatRateBps: number;
}): BillCalculation {
  const subtotalPaisa = Math.max(0, Math.round(params.subtotalPaisa));
  let discountPaisa = 0;

  if (params.discountType === 'fixed') {
    const requested = Math.max(0, Math.round(params.discountValue));
    if (requested > subtotalPaisa) {
      throw new Error('Discount cannot exceed subtotal.');
    }
    discountPaisa = requested;
  } else if (params.discountType === 'percent') {
    const bps = Math.max(0, Math.round(params.discountValue));
    if (bps > BPS_DENOMINATOR) {
      throw new Error('Percentage discount cannot exceed 100%.');
    }
    discountPaisa = multiplyBps(subtotalPaisa, bps);
  }

  const discountedSubtotalPaisa = Math.max(0, subtotalPaisa - discountPaisa);
  const servicePaisa = params.serviceEnabled ? multiplyBps(discountedSubtotalPaisa, params.serviceRateBps) : 0;
  const taxableBase = discountedSubtotalPaisa + servicePaisa;
  const vatPaisa = params.taxEnabled ? multiplyBps(taxableBase, params.vatRateBps) : 0;
  const grandTotalPaisa = taxableBase + vatPaisa;

  return {
    subtotalPaisa,
    discountType: params.discountType,
    discountValue: Math.round(params.discountValue || 0),
    discountPaisa,
    discountedSubtotalPaisa,
    serviceEnabled: params.serviceEnabled,
    serviceRateBps: params.serviceRateBps,
    servicePaisa,
    taxEnabled: params.taxEnabled,
    vatRateBps: params.vatRateBps,
    vatPaisa,
    grandTotalPaisa,
  };
}

/** Validate payment received amount and return change in paisa */
export function calculateChange(amountDuePaisa: number, amountReceivedPaisa: number): number {
  const due = Math.round(amountDuePaisa);
  const received = Math.round(amountReceivedPaisa);
  if (due < 0 || received < 0) {
    throw new Error('Amounts cannot be negative.');
  }
  if (received < due) {
    throw new Error('Received amount is less than total due.');
  }
  return received - due;
}

/** Stable canonical key for merging cart items ONLY if product + exact options + notes match */
export function buildCartItemKey(
  productId: string,
  options: SelectedOptionSnapshot[],
  notes: string
): string {
  const sortedIds = [...options].map((o) => o.optionId).sort().join(',');
  const cleanNotes = notes.trim().toLowerCase();
  return `${productId}::[${sortedIds}]::${cleanNotes}`;
}

export function mergeCartItem(existing: CartItem[], incoming: Omit<CartItem, 'key'>): CartItem[] {
  const key = buildCartItemKey(incoming.productId, incoming.options, incoming.notes);
  const index = existing.findIndex((i) => i.key === key);
  if (index === -1) {
    return [...existing, { ...incoming, key }];
  }
  return existing.map((item, i) =>
    i === index ? { ...item, quantity: Math.min(99, item.quantity + incoming.quantity) } : item
  );
}

export function calculateCartSubtotalPaisa(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + (item.unitPricePaisa + item.optionsTotalPaisa) * item.quantity, 0);
}
