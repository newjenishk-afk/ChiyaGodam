import type { Language, OrderStatus, WaiterRequestReason, WaiterRequestStatus, PaymentMethod, TableVisualStatus } from '../types/domain';

export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['accepted', 'cancelled'],
  accepted: ['preparing', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['served', 'cancelled'],
  served: [],
  cancelled: [],
};

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_STATUS_TRANSITIONS[from].includes(to);
}

export function getNextOrderStatus(status: OrderStatus): OrderStatus | null {
  switch (status) {
    case 'pending': return 'accepted';
    case 'accepted': return 'preparing';
    case 'preparing': return 'ready';
    case 'ready': return 'served';
    default: return null;
  }
}

export function labelOrderStatus(status: OrderStatus, lang: Language): string {
  const map: Record<OrderStatus, [string, string]> = {
    pending: ['Pending', 'प्रतीक्षारत'],
    accepted: ['Accepted', 'स्वीकृत'],
    preparing: ['Preparing', 'तयार हुँदै'],
    ready: ['Ready', 'तयार'],
    served: ['Served', 'पस्कियो'],
    cancelled: ['Cancelled', 'रद्द'],
  };
  return lang === 'ne' ? map[status][1] : map[status][0];
}

export function labelRequestReason(reason: WaiterRequestReason, lang: Language): string {
  const map: Record<WaiterRequestReason, [string, string]> = {
    take_order: ['Take my order', 'अर्डर लिनुहोस्'],
    bring_water: ['Bring water', 'पानी ल्याउनुहोस्'],
    need_assistance: ['Need assistance', 'सहयोग चाहियो'],
    modify_order: ['Modify my order', 'अर्डर परिमार्जन'],
    request_bill: ['Request bill', 'बिल माग्नुहोस्'],
  };
  return lang === 'ne' ? map[reason][1] : map[reason][0];
}

export function labelRequestStatus(status: WaiterRequestStatus, lang: Language): string {
  const map: Record<WaiterRequestStatus, [string, string]> = {
    open: ['Open', 'खुला'],
    acknowledged: ['Acknowledged', 'जानकारी भयो'],
    completed: ['Completed', 'पूरा भयो'],
  };
  return lang === 'ne' ? map[status][1] : map[status][0];
}

export function labelPaymentMethod(method: PaymentMethod, lang: Language): string {
  const map: Record<PaymentMethod, [string, string]> = {
    cash: ['Cash', 'नगद'],
    esewa: ['eSewa', 'ई-सेवा'],
    khalti: ['Khalti', 'खल्ती'],
    bank_qr: ['Bank QR', 'बैंक QR'],
    other: ['Other', 'अन्य'],
  };
  return lang === 'ne' ? map[method][1] : map[method][0];
}

export function labelTableStatus(status: TableVisualStatus, lang: Language): string {
  const map: Record<TableVisualStatus, [string, string]> = {
    available: ['Available', 'खाली'],
    occupied: ['Occupied', 'व्यस्त'],
    preparing: ['Preparing', 'तयार हुँदै'],
    assistance: ['Assistance', 'सहयोग'],
    bill_requested: ['Bill requested', 'बिल माग'],
    attention: ['Attention', 'ध्यान दिनुहोस्'],
    disabled: ['Disabled', 'बन्द'],
    archived: ['Archived', 'संग्रहित'],
  };
  return lang === 'ne' ? map[status][1] : map[status][0];
}

export function getTableStatusClasses(status: TableVisualStatus): {
  surface: string;
  text: string;
  badge: string;
  dot: string;
} {
  switch (status) {
    case 'available':
      return {
        surface: 'bg-emerald-50/70 border-emerald-200 hover:border-emerald-400',
        text: 'text-emerald-900',
        badge: 'text-emerald-800',
        dot: 'bg-emerald-600',
      };
    case 'occupied':
      return {
        surface: 'bg-sky-50/70 border-sky-200 hover:border-sky-400',
        text: 'text-sky-900',
        badge: 'text-sky-800',
        dot: 'bg-sky-600',
      };
    case 'preparing':
      return {
        surface: 'bg-orange-50/70 border-orange-200 hover:border-orange-400',
        text: 'text-orange-900',
        badge: 'text-orange-800',
        dot: 'bg-orange-600',
      };
    case 'assistance':
      return {
        surface: 'bg-purple-50/70 border-purple-200 hover:border-purple-400',
        text: 'text-purple-900',
        badge: 'text-purple-800',
        dot: 'bg-purple-600',
      };
    case 'bill_requested':
      return {
        surface: 'bg-amber-50/80 border-amber-300 hover:border-amber-500',
        text: 'text-amber-950',
        badge: 'text-amber-900',
        dot: 'bg-amber-500',
      };
    case 'attention':
      return {
        surface: 'bg-red-50/80 border-red-200 hover:border-red-400',
        text: 'text-red-900',
        badge: 'text-red-800',
        dot: 'bg-red-600',
      };
    case 'disabled':
    case 'archived':
    default:
      return {
        surface: 'bg-stone-100 border-stone-200',
        text: 'text-stone-500',
        badge: 'text-stone-600',
        dot: 'bg-stone-400',
      };
  }
}

export const SUGAR_OPTIONS = [
  { id: 'sugar_normal', label: 'Normal sugar', labelNe: 'सामान्य चिनी', priceDeltaPaisa: 0, isDefault: true },
  { id: 'sugar_none', label: 'No sugar', labelNe: 'चिनी बिना', priceDeltaPaisa: 0 },
  { id: 'sugar_less', label: 'Less sugar', labelNe: 'कम चिनी', priceDeltaPaisa: 0 },
  { id: 'sugar_extra', label: 'Extra sugar', labelNe: 'धेरै चिनी', priceDeltaPaisa: 0 },
];

export const TEA_MODIFIER_OPTIONS = [
  { id: 'mod_extra_ginger', label: 'Extra ginger', labelNe: 'थप अदुवा', priceDeltaPaisa: 0 },
  { id: 'mod_strong', label: 'Strong tea', labelNe: 'कडा चिया', priceDeltaPaisa: 0 },
  { id: 'mod_less_milk', label: 'Less milk', labelNe: 'कम दूध', priceDeltaPaisa: 0 },
];

export function t(lang: Language, en: string, ne: string): string {
  return lang === 'ne' ? ne : en;
}

export const UI_COPY = {
  brand: { en: 'Chiya Godam', ne: 'चिया गोदाम' },
  menu: { en: 'Menu', ne: 'मेनु' },
  cart: { en: 'Cart', ne: 'कार्ट' },
  myOrders: { en: 'My Orders', ne: 'मेरो अर्डर' },
  callWaiter: { en: 'Call waiter', ne: 'वेटर बोलाउनुहोस्' },
  requestBill: { en: 'Request bill', ne: 'बिल माग्नुहोस्' },
  scanPromptTitle: {
    en: 'Scan the QR code at your table to order',
    ne: 'अर्डर गर्न आफ्नो टेबलको QR कोड स्क्यान गर्नुहोस्',
  },
  scanPromptBody: {
    en: 'Open your phone camera and scan the Chiya Godam card on your table. You can browse our full menu here anytime.',
    ne: 'फोनको क्यामेरा खोलेर टेबलमा रहेको चिया गोदाम कार्ड स्क्यान गर्नुहोस्। मेनु जुनसुकै बेला हेर्न सक्नुहुन्छ।',
  },
  placeOrder: { en: 'Place Order', ne: 'अर्डर पठाउनुहोस्' },
  addToCart: { en: 'Add', ne: 'थप्नुहोस्' },
  searchMenu: { en: 'Search tea, coffee, snacks...', ne: 'चिया, कफी, खाजा खोज्नुहोस्...' },
  popular: { en: 'Popular items', ne: 'लोकप्रिय परिकार' },
  allCategories: { en: 'All', ne: 'सबै' },
  outOfStock: { en: 'Sold out', ne: 'सकियो' },
  subtotal: { en: 'Subtotal', ne: 'जम्मा' },
  total: { en: 'Total', ne: 'कुल रकम' },
  staffLogin: { en: 'Staff Login', ne: 'कर्मचारी लगइन' },
  logout: { en: 'Sign out', ne: 'बाहिरिनुहोस्' },
  tableReadOnly: { en: 'Assigned automatically from your table QR', ne: 'तपाईंको टेबल QR बाट स्वतः चयन गरिएको' },
  sharedDemoBanner: {
    en: 'Public Sandbox · Simulated Payments Only · Sample Staff Access Enabled',
    ne: 'सार्वजनिक डेमो · नक्कली भुक्तानी मात्र · नमूना कर्मचारी पहुँच खुला',
  },
  localDemoBanner: {
    en: 'Local Demo Mode · Saved only in this browser',
    ne: 'लोकल डेमो मोड · यही ब्राउजरमा मात्र सुरक्षित',
  },
};
