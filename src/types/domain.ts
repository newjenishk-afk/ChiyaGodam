export type DataMode = 'demo' | 'shared-demo' | 'supabase';
export type UserRole = 'admin' | 'waiter';
export type Language = 'en' | 'ne';

export type OrderStatus =
  | 'pending'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'served'
  | 'cancelled';

export type OrderSource = 'qr' | 'waiter' | 'admin_pos';

export type WaiterRequestReason =
  | 'take_order'
  | 'bring_water'
  | 'need_assistance'
  | 'modify_order'
  | 'request_bill';

export type WaiterRequestStatus = 'open' | 'acknowledged' | 'completed';

export type PaymentMethod = 'cash' | 'esewa' | 'khalti' | 'bank_qr' | 'other';

export type TableLifecycleStatus = 'active' | 'disabled' | 'archived';

export type VisitStatus = 'open' | 'checkout_locked' | 'closed';

export type TableVisualStatus =
  | 'available'
  | 'occupied'
  | 'preparing'
  | 'assistance'
  | 'bill_requested'
  | 'attention'
  | 'disabled'
  | 'archived';

export type DiscountType = 'none' | 'fixed' | 'percent';

export type NotificationType =
  | 'new_order'
  | 'order_updated'
  | 'order_cancelled'
  | 'order_ready'
  | 'waiter_request'
  | 'bill_requested'
  | 'payment_completed'
  | 'credit_issued'
  | 'credit_collected';

export interface Profile {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  isDemoSample?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ShopSettings {
  shopName: string;
  shopNameNe: string;
  tagline: string;
  taglineNe: string;
  address: string;
  addressNe: string;
  phone: string;
  openingHours: string;
  currency: 'NPR';
  defaultLanguage: Language;
  taxEnabled: boolean;
  vatRateBps: number; // e.g., 1300 = 13%
  serviceEnabled: boolean;
  serviceRateBps: number; // e.g., 1000 = 10%
  merchantQrUrl: string;
  logoUrl: string;
  receiptFooter: string;
  receiptFooterNe: string;
  soundEnabled: boolean;
  publicOrigin: string;
  shopOpen: boolean;
  onlineOrderingEnabled: boolean;
  demoClockOffsetDays?: number;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  nameNe: string;
  sortOrder: number;
  isActive: boolean;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProductOptionGroup {
  id: string;
  name: string;
  nameNe: string;
  selectionType: 'single' | 'multiple';
  required: boolean;
  options: ProductOption[];
}

export interface ProductOption {
  id: string;
  label: string;
  labelNe: string;
  priceDeltaPaisa: number;
  isDefault?: boolean;
}

export interface Product {
  id: string;
  categoryId: string;
  name: string;
  nameNe: string;
  description: string;
  descriptionNe: string;
  pricePaisa: number;
  imageUrl: string | null;
  visualKey: string;
  isAvailable: boolean;
  isFeatured: boolean;
  isArchived: boolean;
  sortOrder: number;
  supportsTeaOptions: boolean;
  supportsSugarOptions: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RestaurantTable {
  id: string;
  code: string; // e.g. "01", "02"
  name: string; // e.g. "Table 01"
  nameNe: string; // e.g. "टेबल ०१"
  seats: number;
  lifecycleStatus: TableLifecycleStatus;
  qrToken: string;
  qrTokenVersion: number;
  activeSessionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TableSession {
  id: string;
  tableId: string;
  tableName: string;
  visitNumber: number;
  generation: number;
  status: VisitStatus;
  openedAt: string;
  lockedAt: string | null;
  lockedById: string | null;
  lockedByName: string | null;
  closedAt: string | null;
  closedReason: 'paid' | 'credit' | 'empty_closed' | 'merged' | null;
  discountType: DiscountType;
  discountValue: number; // paisa if fixed, bps if percent
  createdAt: string;
  updatedAt: string;
}

export interface GuestSession {
  id: string;
  tableId: string;
  tableName: string;
  tableToken: string;
  visitGeneration: number;
  guestRef: string; // e.g. "G-104"
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

export interface SelectedOptionSnapshot {
  groupId: string;
  optionId: string;
  label: string;
  labelNe: string;
  priceDeltaPaisa: number;
}

export interface OrderItem {
  id: string;
  orderId: string;
  productId: string;
  productName: string;
  productNameNe: string;
  unitPricePaisa: number;
  quantity: number;
  options: SelectedOptionSnapshot[];
  optionsTotalPaisa: number;
  lineTotalPaisa: number;
  notes: string;
  isCancelled: boolean;
  cancelledReason?: string;
}

export interface Order {
  id: string;
  orderNumber: string; // e.g. "CG-0001"
  tableId: string;
  tableName: string;
  sessionId: string;
  guestSessionId: string | null;
  guestRef: string | null;
  source: OrderSource;
  createdByStaffId: string | null;
  createdByStaffName: string | null;
  status: OrderStatus;
  items: OrderItem[];
  subtotalPaisa: number;
  notes: string;
  idempotencyKey: string;
  cancelReason?: string;
  statusHistory: {
    status: OrderStatus;
    at: string;
    byName: string;
  }[];
  createdAt: string;
  updatedAt: string;
}

export interface WaiterRequest {
  id: string;
  requestNumber: string; // e.g. "REQ-001"
  tableId: string;
  tableName: string;
  sessionId: string | null;
  guestSessionId: string | null;
  reason: WaiterRequestReason;
  status: WaiterRequestStatus;
  acknowledgedById: string | null;
  acknowledgedByName: string | null;
  acknowledgedAt: string | null;
  completedById: string | null;
  completedByName: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BillItem {
  id: string;
  productId: string;
  productName: string;
  productNameNe: string;
  unitPricePaisa: number;
  quantity: number;
  optionsLabel: string;
  lineTotalPaisa: number;
}

export interface BillCalculation {
  subtotalPaisa: number;
  discountType: DiscountType;
  discountValue: number;
  discountPaisa: number;
  discountedSubtotalPaisa: number;
  serviceEnabled: boolean;
  serviceRateBps: number;
  servicePaisa: number;
  taxEnabled: boolean;
  vatRateBps: number;
  vatPaisa: number;
  grandTotalPaisa: number;
}

export interface Bill {
  id: string;
  billNumber: string; // e.g. "INV-0001"
  sessionId: string;
  tableId: string;
  tableName: string;
  items: BillItem[];
  subtotalPaisa: number;
  discountType: DiscountType;
  discountValue: number;
  discountPaisa: number;
  serviceEnabled: boolean;
  serviceRateBps: number;
  servicePaisa: number;
  taxEnabled: boolean;
  vatRateBps: number;
  vatPaisa: number;
  grandTotalPaisa: number;
  status: 'draft' | 'paid' | 'credit';
  issuedById: string;
  issuedByName: string;
  businessDate: string; // YYYY-MM-DD in Asia/Kathmandu
  createdAt: string;
  updatedAt: string;
}

export interface Payment {
  id: string;
  receiptNumber: string; // e.g. "RCP-0001"
  billId: string;
  billNumber: string;
  sessionId: string | null;
  creditId: string | null;
  tableName: string;
  method: PaymentMethod;
  amountDuePaisa: number;
  amountReceivedPaisa: number;
  changePaisa: number;
  isSimulated: boolean;
  digitalVerified: boolean;
  confirmedById: string;
  confirmedByName: string;
  businessDate: string; // Asia/Kathmandu YYYY-MM-DD
  createdAt: string;
}

export interface CustomerCredit {
  id: string;
  creditNumber: string; // e.g. "CRD-0001"
  billId: string;
  billNumber: string;
  tableId: string;
  tableName: string;
  customerRef: string; // Name in prod, "Guest 104" in shared-demo
  customerPhone?: string | null; // Optional phone number for manual/prod udharo entries
  notes?: string; // Optional description/note
  amountPaisa: number; // Remaining unpaid credit balance owed
  paidUpfrontPaisa?: number; // Amount paid immediately at checkout (e.g. half cash/digital)
  upfrontPaymentId?: string | null; // Payment ID if paidUpfrontPaisa > 0
  status: 'outstanding' | 'paid';
  issueDate: string; // YYYY-MM-DD Asia/Kathmandu
  dueDate: string | null; // Optional YYYY-MM-DD Asia/Kathmandu
  issuedById: string;
  issuedByName: string;
  billSnapshot: Bill;
  settledAt: string | null;
  settledBusinessDate: string | null;
  settledById: string | null;
  settledByName: string | null;
  settledMethod: PaymentMethod | null;
  settledPaymentId: string | null;
  settledReceiptNumber: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  titleNe: string;
  message: string;
  messageNe: string;
  tableId: string | null;
  tableName: string | null;
  refId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface ActivityLog {
  id: string;
  actorId: string | null;
  actorName: string;
  actorRole: UserRole | 'guest' | 'system';
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt: string;
}

export interface CartItem {
  key: string;
  productId: string;
  productName: string;
  productNameNe: string;
  unitPricePaisa: number;
  quantity: number;
  options: SelectedOptionSnapshot[];
  optionsTotalPaisa: number;
  notes: string;
  imageUrl: string | null;
  visualKey: string;
}

export interface AuthSession {
  token: string;
  user: Profile;
  mode: DataMode;
}

export interface CustomerTableSnapshot {
  mode: DataMode;
  shop: Pick<
    ShopSettings,
    | 'shopName'
    | 'shopNameNe'
    | 'tagline'
    | 'taglineNe'
    | 'address'
    | 'addressNe'
    | 'phone'
    | 'openingHours'
    | 'defaultLanguage'
    | 'shopOpen'
    | 'onlineOrderingEnabled'
    | 'logoUrl'
  >;
  categories: Category[];
  products: Product[];
  table: {
    id: string;
    name: string;
    nameNe: string;
    lifecycleStatus: TableLifecycleStatus;
    visitStatus: VisitStatus | 'available';
    visitGeneration: number;
  } | null;
  guestSession: GuestSession | null;
  myOrders: Order[];
  myRequests: WaiterRequest[];
  syncedAt: string;
}

export interface StaffSnapshot {
  mode: DataMode;
  shop: ShopSettings;
  categories: Category[];
  products: Product[];
  tables: RestaurantTable[];
  sessions: TableSession[];
  orders: Order[];
  waiterRequests: WaiterRequest[];
  bills: Bill[];
  payments: Payment[];
  credits: CustomerCredit[];
  notifications: AppNotification[];
  activityLogs: ActivityLog[];
  staffProfiles: Profile[];
  businessDate: string;
  syncedAt: string;
}

export interface StoreState {
  version: number;
  counters: {
    order: number;
    request: number;
    bill: number;
    receipt: number;
    credit: number;
    visit: number;
    guestRef: number;
  };
  shop: ShopSettings;
  categories: Category[];
  products: Product[];
  tables: RestaurantTable[];
  sessions: TableSession[];
  guestSessions: GuestSession[];
  orders: Order[];
  waiterRequests: WaiterRequest[];
  bills: Bill[];
  payments: Payment[];
  credits: CustomerCredit[];
  notifications: AppNotification[];
  activityLogs: ActivityLog[];
  staffProfiles: Profile[];
  idempotencyRecords: Record<string, unknown>;
}
