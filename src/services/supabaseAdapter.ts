import { getSupabaseClient } from './supabaseClient';
import { rupeesToPaisa } from '../lib/money';
import type {
  AuthSession,
  Bill,
  Category,
  CustomerCredit,
  CustomerTableSnapshot,
  DiscountType,
  Order,
  OrderSource,
  OrderStatus,
  Payment,
  PaymentMethod,
  Product,
  Profile,
  RestaurantTable,
  ShopSettings,
  StaffSnapshot,
  TableSession,
  WaiterRequest,
  WaiterRequestReason,
  WaiterRequestStatus,
} from '../types/domain';

function assertNoError(error: { message: string } | null, fallback: string): void {
  if (error) {
    throw new Error(error.message || fallback);
  }
}

async function callRpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const sb = getSupabaseClient();
  const { data, error } = await sb.rpc(fn, args);
  assertNoError(error, `Supabase RPC ${fn} failed.`);
  return data as T;
}

function mapProfileRow(row: {
  id: string;
  username: string;
  display_name: string;
  role: 'admin' | 'waiter';
  is_active: boolean;
  created_at: string;
  updated_at: string;
}): Profile {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    isActive: row.is_active,
    isDemoSample: false,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const supabaseAdapter = {
  async getSession(): Promise<AuthSession | null> {
    const sb = getSupabaseClient();
    const { data, error } = await sb.auth.getSession();
    assertNoError(error, 'Unable to read Supabase session.');
    const sess = data.session;
    if (!sess?.user) return null;

    const { data: prof, error: profErr } = await sb
      .from('profiles')
      .select('id, username, display_name, role, is_active, created_at, updated_at')
      .eq('id', sess.user.id)
      .maybeSingle();

    assertNoError(profErr, 'Unable to load staff profile.');
    if (!prof || !prof.is_active) {
      await sb.auth.signOut();
      return null;
    }

    return {
      token: sess.access_token,
      user: mapProfileRow(prof),
      mode: 'supabase',
    };
  },

  async login(params: { username?: string; passcode?: string }): Promise<AuthSession> {
    const sb = getSupabaseClient();
    const email = (params.username || '').trim();
    const password = params.passcode || '';
    if (!email || !password) {
      throw new Error('Enter both your staff email and password.');
    }

    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    assertNoError(error, 'Invalid email or password.');
    if (!data.session?.user) {
      throw new Error('Sign-in failed. No session returned.');
    }

    const { data: prof, error: profErr } = await sb
      .from('profiles')
      .select('id, username, display_name, role, is_active, created_at, updated_at')
      .eq('id', data.session.user.id)
      .maybeSingle();

    assertNoError(profErr, 'Unable to load staff profile.');
    if (!prof || !prof.is_active) {
      await sb.auth.signOut();
      throw new Error('This account is not linked to an active Chiya Godam staff profile.');
    }

    return {
      token: data.session.access_token,
      user: mapProfileRow(prof),
      mode: 'supabase',
    };
  },

  async logout(): Promise<void> {
    const sb = getSupabaseClient();
    const { error } = await sb.auth.signOut();
    assertNoError(error, 'Unable to sign out.');
  },

  async getPublicMenu(): Promise<CustomerTableSnapshot> {
    return callRpc<CustomerTableSnapshot>('rpc_get_public_menu');
  },

  async openGuestTable(tableToken: string, guestSessionId: string | null): Promise<CustomerTableSnapshot> {
    return callRpc<CustomerTableSnapshot>('rpc_open_guest_table', {
      p_table_token: tableToken,
      p_guest_session_id: guestSessionId || null,
    });
  },

  async getGuestSnapshot(guestSessionId: string, tableToken: string): Promise<CustomerTableSnapshot> {
    return callRpc<CustomerTableSnapshot>('rpc_get_guest_snapshot', {
      p_guest_session_id: guestSessionId,
      p_table_token: tableToken,
    });
  },

  async placeGuestOrder(params: {
    guestSessionId: string;
    tableToken: string;
    idempotencyKey: string;
    items: Array<{ productId: string; quantity: number; optionIds?: string[]; notes?: string }>;
    notes?: string;
  }): Promise<Order> {
    return callRpc<Order>('rpc_place_guest_order', {
      p_guest_session_id: params.guestSessionId,
      p_table_token: params.tableToken,
      p_items: params.items,
      p_idempotency_key: params.idempotencyKey,
      p_notes: params.notes || '',
    });
  },

  async createWaiterRequest(params: {
    guestSessionId: string;
    tableToken: string;
    reason: WaiterRequestReason;
  }): Promise<WaiterRequest> {
    return callRpc<WaiterRequest>('rpc_create_waiter_request', {
      p_guest_session_id: params.guestSessionId,
      p_table_token: params.tableToken,
      p_reason: params.reason,
    });
  },

  async getStaffSnapshot(): Promise<StaffSnapshot> {
    return callRpc<StaffSnapshot>('rpc_get_staff_snapshot');
  },

  async placeStaffOrder(params: {
    tableId: string;
    source: Exclude<OrderSource, 'qr'>;
    idempotencyKey: string;
    items: Array<{ productId: string; quantity: number; optionIds?: string[]; notes?: string }>;
    notes?: string;
  }): Promise<Order> {
    return callRpc<Order>('rpc_place_staff_order', {
      p_table_id: params.tableId,
      p_source: params.source,
      p_items: params.items,
      p_idempotency_key: params.idempotencyKey,
      p_notes: params.notes || '',
    });
  },

  async updateOrderStatus(orderId: string, status: OrderStatus, reason?: string): Promise<Order> {
    return callRpc<Order>('rpc_update_order_status', {
      p_order_id: orderId,
      p_status: status,
      p_reason: reason || null,
    });
  },

  async editOrderItem(
    orderId: string,
    itemId: string,
    patch: { quantity?: number; isCancelled?: boolean; reason?: string }
  ): Promise<Order> {
    return callRpc<Order>('rpc_edit_order_item', {
      p_order_id: orderId,
      p_item_id: itemId,
      p_quantity: patch.quantity ?? null,
      p_is_cancelled: patch.isCancelled ?? null,
      p_reason: patch.reason || null,
    });
  },

  async transferOrder(orderId: string, targetTableId: string): Promise<Order> {
    return callRpc<Order>('rpc_transfer_order', {
      p_order_id: orderId,
      p_target_table_id: targetTableId,
    });
  },

  async updateWaiterRequest(requestId: string, status: WaiterRequestStatus): Promise<WaiterRequest> {
    return callRpc<WaiterRequest>('rpc_update_waiter_request', {
      p_request_id: requestId,
      p_status: status,
    });
  },

  async markNotificationsRead(id?: string): Promise<void> {
    await callRpc<void>('rpc_mark_notifications_read', { p_id: id || null });
  },

  async createTable(data: { name?: string; seats: number }): Promise<RestaurantTable> {
    return callRpc<RestaurantTable>('rpc_create_table', {
      p_name: data.name || null,
      p_seats: data.seats,
    });
  },

  async updateTable(
    tableId: string,
    patch: Partial<Pick<RestaurantTable, 'name' | 'nameNe' | 'seats' | 'lifecycleStatus'>>
  ): Promise<RestaurantTable> {
    return callRpc<RestaurantTable>('rpc_update_table', {
      p_table_id: tableId,
      p_name: patch.name || null,
      p_name_ne: patch.nameNe || null,
      p_seats: patch.seats ?? null,
      p_lifecycle_status: patch.lifecycleStatus || null,
    });
  },

  async rotateTableQr(tableId: string): Promise<RestaurantTable> {
    return callRpc<RestaurantTable>('rpc_rotate_table_qr', { p_table_id: tableId });
  },

  async openOrCloseEmptyVisit(tableId: string, action: 'open' | 'close'): Promise<TableSession | null> {
    return callRpc<TableSession | null>('rpc_manage_empty_visit', {
      p_table_id: tableId,
      p_action: action,
    });
  },

  async mergeVisits(sourceTableId: string, targetTableId: string): Promise<TableSession> {
    return callRpc<TableSession>('rpc_merge_visits', {
      p_source_table_id: sourceTableId,
      p_target_table_id: targetTableId,
    });
  },

  async lockCheckout(tableId: string): Promise<TableSession> {
    return callRpc<TableSession>('rpc_lock_checkout', { p_table_id: tableId });
  },

  async reopenCheckout(tableId: string): Promise<TableSession> {
    return callRpc<TableSession>('rpc_reopen_checkout', { p_table_id: tableId });
  },

  async setDiscount(tableId: string, discountType: DiscountType, discountValue: number): Promise<TableSession> {
    return callRpc<TableSession>('rpc_set_discount', {
      p_table_id: tableId,
      p_discount_type: discountType,
      p_discount_value: discountValue,
    });
  },

  async settleCheckout(
    tableId: string,
    params: {
      method: PaymentMethod;
      amountReceivedPaisa: number;
      digitalVerified?: boolean;
      idempotencyKey: string;
    }
  ): Promise<{ bill: Bill; payment: Payment }> {
    return callRpc<{ bill: Bill; payment: Payment }>('rpc_settle_checkout', {
      p_table_id: tableId,
      p_method: params.method,
      p_amount_received_paisa: params.amountReceivedPaisa,
      p_digital_verified: Boolean(params.digitalVerified),
      p_idempotency_key: params.idempotencyKey,
    });
  },

  async issueCredit(
    tableId: string,
    params: {
      customerRef: string;
      dueDate?: string | null;
      paidNowPaisa?: number;
      paidNowMethod?: PaymentMethod;
      digitalVerified?: boolean;
      idempotencyKey: string;
    }
  ): Promise<{ bill: Bill; credit: CustomerCredit; payment?: Payment | null }> {
    return callRpc<{ bill: Bill; credit: CustomerCredit; payment?: Payment | null }>('rpc_issue_credit', {
      p_table_id: tableId,
      p_customer_ref: params.customerRef,
      p_due_date: params.dueDate || null,
      p_paid_now_paisa: params.paidNowPaisa ?? 0,
      p_paid_now_method: params.paidNowMethod || 'cash',
      p_digital_verified: Boolean(params.digitalVerified),
      p_idempotency_key: params.idempotencyKey,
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
    return callRpc<CustomerCredit>('rpc_create_manual_credit', {
      p_customer_name: params.customerName,
      p_customer_phone: params.customerPhone || null,
      p_amount_paisa: params.amountPaisa,
      p_due_date: params.dueDate || null,
      p_notes: params.notes || '',
      p_idempotency_key: params.idempotencyKey,
    });
  },

  async settleCredit(
    creditId: string,
    params: {
      method: PaymentMethod;
      digitalVerified?: boolean;
      idempotencyKey: string;
    }
  ): Promise<{ credit: CustomerCredit; payment: Payment }> {
    return callRpc<{ credit: CustomerCredit; payment: Payment }>('rpc_settle_credit', {
      p_credit_id: creditId,
      p_method: params.method,
      p_digital_verified: Boolean(params.digitalVerified),
      p_idempotency_key: params.idempotencyKey,
    });
  },

  async upsertProduct(
    product: Partial<Product> & { name: string; categoryId: string; priceRs?: number }
  ): Promise<Product> {
    const sb = getSupabaseClient();
    const pricePaisa =
      typeof product.priceRs === 'number'
        ? rupeesToPaisa(product.priceRs)
        : typeof product.pricePaisa === 'number'
        ? product.pricePaisa
        : 0;
    const payload = {
      category_id: product.categoryId,
      name: product.name.trim(),
      name_ne: (product.nameNe || product.name).trim(),
      description: product.description || '',
      description_ne: product.descriptionNe || product.description || '',
      price_paisa: pricePaisa,
      image_url: product.imageUrl ?? null,
      visual_key: product.visualKey || 'milk_tea',
      is_available: product.isAvailable ?? true,
      is_featured: product.isFeatured ?? false,
      is_archived: product.isArchived ?? false,
      supports_sugar_options: product.supportsSugarOptions ?? true,
      supports_tea_options: product.supportsTeaOptions ?? false,
      sort_order: product.sortOrder ?? 10,
      updated_at: new Date().toISOString(),
    };
    const query = product.id
      ? sb.from('products').update(payload).eq('id', product.id).select().single()
      : sb.from('products').insert(payload).select().single();
    const { data, error } = await query;
    assertNoError(error, 'Failed to save product.');
    return {
      id: data.id,
      categoryId: data.category_id,
      name: data.name,
      nameNe: data.name_ne,
      description: data.description,
      descriptionNe: data.description_ne,
      pricePaisa: data.price_paisa,
      imageUrl: data.image_url,
      visualKey: data.visual_key,
      isAvailable: data.is_available,
      isFeatured: data.is_featured,
      isArchived: data.is_archived,
      sortOrder: data.sort_order,
      supportsTeaOptions: data.supports_tea_options,
      supportsSugarOptions: data.supports_sugar_options,
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    };
  },

  async upsertCategory(category: Partial<Category> & { name: string }): Promise<Category> {
    const sb = getSupabaseClient();
    const payload = {
      name: category.name.trim(),
      name_ne: (category.nameNe || category.name).trim(),
      sort_order: category.sortOrder ?? 10,
      is_active: category.isActive ?? true,
      is_archived: category.isArchived ?? false,
      updated_at: new Date().toISOString(),
    };
    const query = category.id
      ? sb.from('categories').update(payload).eq('id', category.id).select().single()
      : sb.from('categories').insert(payload).select().single();
    const { data, error } = await query;
    assertNoError(error, 'Failed to save category.');
    return {
      id: data.id,
      name: data.name,
      nameNe: data.name_ne,
      sortOrder: data.sort_order,
      isActive: data.is_active,
      isArchived: data.is_archived,
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    };
  },

  async createStaffAccount(input: {
    email: string;
    password: string;
    username: string;
    displayName: string;
    role: 'admin' | 'waiter';
  }): Promise<Profile> {
    const sb = getSupabaseClient();
    const { data, error } = await sb.rpc('rpc_admin_create_staff', {
      p_email: input.email.trim(),
      p_password: input.password,
      p_username: input.username.trim().toLowerCase(),
      p_display_name: input.displayName.trim(),
      p_role: input.role,
    });
    assertNoError(error, 'Failed to create staff login.');
    return data as Profile;
  },

  async resetStaffPassword(staffId: string, newPassword: string): Promise<void> {
    const sb = getSupabaseClient();
    const { error } = await sb.rpc('rpc_admin_reset_staff_password', {
      p_staff_id: staffId,
      p_new_password: newPassword,
    });
    assertNoError(error, 'Failed to reset password.');
  },

  async setStaffActive(staffId: string, isActive: boolean): Promise<Profile> {
    const sb = getSupabaseClient();
    const { data, error } = await sb.rpc('rpc_admin_toggle_staff_active', {
      p_staff_id: staffId,
      p_is_active: isActive,
    });
    assertNoError(error, 'Failed to update staff status.');
    return data as Profile;
  },

  async upsertStaff(staff: {
    id?: string;
    username: string;
    displayName: string;
    role: 'admin' | 'waiter';
    isActive: boolean;
  }): Promise<Profile> {
    if (!staff.id) {
      throw new Error('Use the Create staff login form with email and password.');
    }
    const sb = getSupabaseClient();
    const { data, error } = await sb
      .from('profiles')
      .update({
        username: staff.username.trim(),
        display_name: staff.displayName.trim(),
        role: staff.role,
        is_active: staff.isActive,
        updated_at: new Date().toISOString(),
      })
      .eq('id', staff.id)
      .select('id, username, display_name, role, is_active, created_at, updated_at')
      .single();
    assertNoError(error, 'Failed to update staff profile.');
    if (!data) throw new Error('Staff profile not found.');
    return mapProfileRow(data);
  },

  async updateSettings(patch: Partial<ShopSettings>): Promise<ShopSettings> {
    const sb = getSupabaseClient();
    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.shopName !== undefined) update.shop_name = patch.shopName;
    if (patch.shopNameNe !== undefined) update.shop_name_ne = patch.shopNameNe;
    if (patch.address !== undefined) update.address = patch.address;
    if (patch.phone !== undefined) update.phone = patch.phone;
    if (patch.openingHours !== undefined) update.opening_hours = patch.openingHours;
    if (patch.taxEnabled !== undefined) update.tax_enabled = patch.taxEnabled;
    if (patch.vatRateBps !== undefined) update.vat_rate_bps = patch.vatRateBps;
    if (patch.serviceEnabled !== undefined) update.service_enabled = patch.serviceEnabled;
    if (patch.serviceRateBps !== undefined) update.service_rate_bps = patch.serviceRateBps;
    if (patch.publicOrigin !== undefined) update.public_origin = patch.publicOrigin;
    if (patch.receiptFooter !== undefined) update.receipt_footer = patch.receiptFooter;
    if (patch.receiptFooterNe !== undefined) update.receipt_footer_ne = patch.receiptFooterNe;
    if (patch.shopOpen !== undefined) update.shop_open = patch.shopOpen;
    if (patch.onlineOrderingEnabled !== undefined) update.online_ordering_enabled = patch.onlineOrderingEnabled;

    const { error } = await sb.from('shop_settings').update(update).eq('id', 1);
    assertNoError(error, 'Failed to save shop settings.');
    return callRpc<ShopSettings>('json_shop');
  },
};
