import type {
  DataMode,
  AuthSession,
  CustomerTableSnapshot,
  StaffSnapshot,
  Order,
  OrderSource,
  OrderStatus,
  WaiterRequest,
  WaiterRequestReason,
  WaiterRequestStatus,
  PaymentMethod,
  DiscountType,
  Bill,
  Payment,
  CustomerCredit,
  RestaurantTable,
  Product,
  Category,
  Profile,
  ShopSettings,
  TableSession,
} from '../types/domain';
import { createInitialSeedState } from '../lib/seedData';
import { getKathmanduDateKey } from '../lib/dates';
import { supabaseAdapter } from './supabaseAdapter';

const rawMode = (import.meta.env.VITE_DATA_MODE as string | undefined)?.trim();
export const DATA_MODE: DataMode =
  rawMode === 'demo' ? 'demo' : rawMode === 'supabase' ? 'supabase' : 'shared-demo';

// In-memory Bearer token for non-demo modes (never persisted to localStorage)
let memoryAuthToken: string | null = null;
export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}
export function getAuthToken(): string | null {
  return memoryAuthToken;
}

const DEMO_STORAGE_KEY = 'chiya_godam_local_demo_v1';

function buildHeaders(extra?: HeadersInit): HeadersInit {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'ChiyaGodamSPA',
  };
  if (memoryAuthToken) {
    headers.Authorization = `Bearer ${memoryAuthToken}`;
  }
  return { ...headers, ...(extra as Record<string, string> | undefined) };
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    cache: 'no-store',
    headers: buildHeaders(init?.headers),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: string }).error)
        : `Request failed (${res.status})`;
    const err = new Error(errMsg) as Error & { status?: number; code?: string };
    err.status = res.status;
    if (data && typeof data === 'object' && 'code' in data) {
      err.code = String((data as { code: string }).code);
    }
    throw err;
  }
  return data as T;
}

function assertSupabaseConfigured(): void {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const anon = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anon) {
    throw new Error(
      'Supabase mode is active, but VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY is missing. Please configure .env before launching production mode.'
    );
  }
}

// Local demo fallback helper (used ONLY when VITE_DATA_MODE=demo)
function loadLocalDemo() {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  const seed = createInitialSeedState();
  localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(seed));
  return seed;
}

function checkMode() {
  if (DATA_MODE === 'supabase') {
    assertSupabaseConfigured();
  }
}

export const dataService = {
  getMode(): DataMode {
    return DATA_MODE;
  },

  async getSession(): Promise<AuthSession | null> {
    if (DATA_MODE === 'demo') {
      const role = sessionStorage.getItem('cg_demo_role') as 'admin' | 'waiter' | null;
      if (!role) return null;
      const state = loadLocalDemo();
      const user = state.staffProfiles.find((p: Profile) => p.role === role);
      return user ? { token: `demo-${role}`, user, mode: 'demo' } : null;
    }
    checkMode();
    if (DATA_MODE === 'supabase') {
      return supabaseAdapter.getSession();
    }
    const res = await apiRequest<{ session: AuthSession | null }>('/api/auth/session');
    if (res.session?.token) setAuthToken(res.session.token);
    return res.session;
  },

  async login(params: { role?: 'admin' | 'waiter'; username?: string; passcode?: string }): Promise<AuthSession> {
    if (DATA_MODE === 'demo') {
      const role = params.role || (params.username === 'admin' ? 'admin' : 'waiter');
      const state = loadLocalDemo();
      const user = state.staffProfiles.find((p: Profile) => p.role === role) || state.staffProfiles[0];
      sessionStorage.setItem('cg_demo_role', user.role);
      return { token: `demo-${user.role}`, user, mode: 'demo' };
    }
    checkMode();
    if (DATA_MODE === 'supabase') {
      return supabaseAdapter.login(params);
    }
    const res = await apiRequest<{ session: AuthSession }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(params),
    });
    setAuthToken(res.session.token);
    return res.session;
  },

  async logout(): Promise<void> {
    if (DATA_MODE === 'demo') {
      sessionStorage.removeItem('cg_demo_role');
      return;
    }
    setAuthToken(null);
    if (DATA_MODE === 'supabase') {
      await supabaseAdapter.logout();
      return;
    }
    if (DATA_MODE === 'shared-demo') {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    }
  },

  async getPublicMenu(): Promise<CustomerTableSnapshot> {
    if (DATA_MODE === 'demo') {
      const s = loadLocalDemo();
      return {
        mode: 'demo',
        shop: s.shop,
        categories: s.categories.filter((c: Category) => c.isActive && !c.isArchived),
        products: s.products.filter((p: Product) => !p.isArchived),
        table: null,
        guestSession: null,
        myOrders: [],
        myRequests: [],
        syncedAt: new Date().toISOString(),
      };
    }
    checkMode();
    if (DATA_MODE === 'supabase') {
      return supabaseAdapter.getPublicMenu();
    }
    return apiRequest<CustomerTableSnapshot>('/api/menu');
  },

  async openGuestTable(tableToken: string, guestSessionId: string | null): Promise<CustomerTableSnapshot> {
    checkMode();
    if (DATA_MODE === 'supabase') {
      return supabaseAdapter.openGuestTable(tableToken, guestSessionId);
    }
    return apiRequest<CustomerTableSnapshot>('/api/guest/open-table', {
      method: 'POST',
      body: JSON.stringify({ tableToken, guestSessionId }),
    });
  },

  async getGuestSnapshot(guestSessionId: string, tableToken: string): Promise<CustomerTableSnapshot> {
    checkMode();
    if (DATA_MODE === 'supabase') {
      return supabaseAdapter.getGuestSnapshot(guestSessionId, tableToken);
    }
    return apiRequest<CustomerTableSnapshot>(
      `/api/guest/snapshot?guestSessionId=${encodeURIComponent(guestSessionId)}&tableToken=${encodeURIComponent(tableToken)}`
    );
  },

  async placeGuestOrder(params: {
    guestSessionId: string;
    tableToken: string;
    idempotencyKey: string;
    items: Array<{ productId: string; quantity: number; optionIds?: string[]; notes?: string }>;
    notes?: string;
  }): Promise<Order> {
    checkMode();
    if (DATA_MODE === 'supabase') {
      return supabaseAdapter.placeGuestOrder(params);
    }
    return apiRequest<Order>('/api/guest/orders', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async createWaiterRequest(params: {
    guestSessionId: string;
    tableToken: string;
    reason: WaiterRequestReason;
  }): Promise<WaiterRequest> {
    checkMode();
    if (DATA_MODE === 'supabase') {
      return supabaseAdapter.createWaiterRequest(params);
    }
    return apiRequest<WaiterRequest>('/api/guest/requests', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async getStaffSnapshot(): Promise<StaffSnapshot> {
    if (DATA_MODE === 'demo') {
      const s = loadLocalDemo();
      return {
        ...s,
        mode: 'demo',
        businessDate: getKathmanduDateKey(new Date(), s.shop.demoClockOffsetDays || 0),
        syncedAt: new Date().toISOString(),
      };
    }
    checkMode();
    if (DATA_MODE === 'supabase') {
      return supabaseAdapter.getStaffSnapshot();
    }
    return apiRequest<StaffSnapshot>('/api/staff/snapshot');
  },

  async placeStaffOrder(params: {
    tableId: string;
    source: Exclude<OrderSource, 'qr'>;
    idempotencyKey: string;
    items: Array<{ productId: string; quantity: number; optionIds?: string[]; notes?: string }>;
    notes?: string;
  }): Promise<Order> {
    checkMode();
    if (DATA_MODE === 'supabase') {
      return supabaseAdapter.placeStaffOrder(params);
    }
    return apiRequest<Order>('/api/staff/orders', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async updateOrderStatus(orderId: string, status: OrderStatus, reason?: string): Promise<Order> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.updateOrderStatus(orderId, status, reason);
    return apiRequest<Order>(`/api/staff/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, reason }),
    });
  },

  async editOrderItem(orderId: string, itemId: string, patch: { quantity?: number; isCancelled?: boolean; reason?: string }): Promise<Order> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.editOrderItem(orderId, itemId, patch);
    return apiRequest<Order>(`/api/staff/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  async transferOrder(orderId: string, targetTableId: string): Promise<Order> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.transferOrder(orderId, targetTableId);
    return apiRequest<Order>(`/api/staff/orders/${encodeURIComponent(orderId)}/transfer`, {
      method: 'POST',
      body: JSON.stringify({ targetTableId }),
    });
  },

  async updateWaiterRequest(requestId: string, status: WaiterRequestStatus): Promise<WaiterRequest> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.updateWaiterRequest(requestId, status);
    return apiRequest<WaiterRequest>(`/api/staff/requests/${encodeURIComponent(requestId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },

  async markNotificationsRead(id?: string): Promise<void> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.markNotificationsRead(id);
    await apiRequest('/api/staff/notifications/read', {
      method: 'POST',
      body: JSON.stringify({ id }),
    });
  },

  async createTable(data: { name?: string; seats: number }): Promise<RestaurantTable> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.createTable(data);
    return apiRequest<RestaurantTable>('/api/admin/tables', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateTable(tableId: string, patch: Partial<Pick<RestaurantTable, 'name' | 'nameNe' | 'seats' | 'lifecycleStatus'>>): Promise<RestaurantTable> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.updateTable(tableId, patch);
    return apiRequest<RestaurantTable>(`/api/admin/tables/${encodeURIComponent(tableId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  async rotateTableQr(tableId: string): Promise<RestaurantTable> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.rotateTableQr(tableId);
    return apiRequest<RestaurantTable>(`/api/admin/tables/${encodeURIComponent(tableId)}/rotate-qr`, {
      method: 'POST',
    });
  },

  async openOrCloseEmptyVisit(tableId: string, action: 'open' | 'close'): Promise<TableSession | null> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.openOrCloseEmptyVisit(tableId, action);
    return apiRequest<TableSession | null>(`/api/admin/tables/${encodeURIComponent(tableId)}/visit`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
  },

  async mergeVisits(sourceTableId: string, targetTableId: string): Promise<TableSession> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.mergeVisits(sourceTableId, targetTableId);
    return apiRequest<TableSession>('/api/admin/tables/merge', {
      method: 'POST',
      body: JSON.stringify({ sourceTableId, targetTableId }),
    });
  },

  async lockCheckout(tableId: string): Promise<TableSession> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.lockCheckout(tableId);
    return apiRequest<TableSession>(`/api/admin/billing/${encodeURIComponent(tableId)}/lock`, {
      method: 'POST',
    });
  },

  async reopenCheckout(tableId: string): Promise<TableSession> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.reopenCheckout(tableId);
    return apiRequest<TableSession>(`/api/admin/billing/${encodeURIComponent(tableId)}/reopen`, {
      method: 'POST',
    });
  },

  async setDiscount(tableId: string, discountType: DiscountType, discountValue: number): Promise<TableSession> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.setDiscount(tableId, discountType, discountValue);
    return apiRequest<TableSession>(`/api/admin/billing/${encodeURIComponent(tableId)}/discount`, {
      method: 'PATCH',
      body: JSON.stringify({ discountType, discountValue }),
    });
  },

  async settleCheckout(tableId: string, params: {
    method: PaymentMethod;
    amountReceivedPaisa: number;
    digitalVerified?: boolean;
    idempotencyKey: string;
  }): Promise<{ bill: Bill; payment: Payment }> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.settleCheckout(tableId, params);
    return apiRequest<{ bill: Bill; payment: Payment }>(`/api/admin/billing/${encodeURIComponent(tableId)}/settle`, {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async issueCredit(tableId: string, params: {
    customerRef: string;
    dueDate?: string | null;
    paidNowPaisa?: number;
    paidNowMethod?: PaymentMethod;
    digitalVerified?: boolean;
    idempotencyKey: string;
  }): Promise<{ bill: Bill; credit: CustomerCredit; payment?: Payment | null }> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.issueCredit(tableId, params);
    return apiRequest<{ bill: Bill; credit: CustomerCredit; payment?: Payment | null }>(`/api/admin/billing/${encodeURIComponent(tableId)}/credit`, {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async createManualCredit(params: {
    customerName: string;
    customerPhone?: string | null;
    amountPaisa: number;
    dueDate?: string | null;
    notes?: string;
    idempotencyKey: string;
  }): Promise<CustomerCredit> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.createManualCredit(params);
    return apiRequest<CustomerCredit>('/api/admin/credits/manual', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async settleCredit(creditId: string, params: {
    method: PaymentMethod;
    digitalVerified?: boolean;
    idempotencyKey: string;
  }): Promise<{ credit: CustomerCredit; payment: Payment }> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.settleCredit(creditId, params);
    return apiRequest<{ credit: CustomerCredit; payment: Payment }>(`/api/admin/credits/${encodeURIComponent(creditId)}/settle`, {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async upsertProduct(product: Partial<Product> & { name: string; categoryId: string; priceRs?: number }): Promise<Product> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.upsertProduct(product);
    return apiRequest<Product>('/api/admin/products', {
      method: 'POST',
      body: JSON.stringify(product),
    });
  },

  async upsertCategory(category: Partial<Category> & { name: string }): Promise<Category> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.upsertCategory(category);
    return apiRequest<Category>('/api/admin/categories', {
      method: 'POST',
      body: JSON.stringify(category),
    });
  },

  async createStaffAccount(input: {
    email: string;
    password: string;
    username: string;
    displayName: string;
    role: 'admin' | 'waiter';
  }): Promise<Profile> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.createStaffAccount(input);
    return apiRequest<Profile>('/api/admin/staff', {
      method: 'POST',
      body: JSON.stringify({
        username: input.username,
        displayName: input.displayName,
        role: input.role,
        isActive: true,
      }),
    });
  },

  async resetStaffPassword(staffId: string, newPassword: string): Promise<void> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.resetStaffPassword(staffId, newPassword);
    throw new Error('Password reset is only used in Supabase production mode.');
  },

  async setStaffActive(staffId: string, isActive: boolean): Promise<Profile> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.setStaffActive(staffId, isActive);
    throw new Error('Toggle active is only used in Supabase production mode.');
  },

  async upsertStaff(staff: { id?: string; username: string; displayName: string; role: 'admin' | 'waiter'; isActive: boolean }): Promise<Profile> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.upsertStaff(staff);
    return apiRequest<Profile>('/api/admin/staff', {
      method: 'POST',
      body: JSON.stringify(staff),
    });
  },

  async updateSettings(patch: Partial<ShopSettings>): Promise<ShopSettings> {
    if (DATA_MODE === 'supabase') return supabaseAdapter.updateSettings(patch);
    return apiRequest<ShopSettings>('/api/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  async advanceDemoClock(days: number): Promise<{ businessDate: string; offsetDays: number }> {
    if (DATA_MODE === 'supabase') throw new Error('Sandbox clock controls are disabled in production mode.');
    return apiRequest<{ businessDate: string; offsetDays: number }>('/api/admin/demo/advance-clock', {
      method: 'POST',
      body: JSON.stringify({ days }),
    });
  },

  async resetDemoData(): Promise<void> {
    if (DATA_MODE === 'supabase') throw new Error('Sandbox reset is disabled in production mode.');
    await apiRequest('/api/admin/demo/reset', { method: 'POST' });
  },
};
