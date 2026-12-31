import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  StoreState,
  Order,
  OrderItem,
  OrderSource,
  OrderStatus,
  SelectedOptionSnapshot,
  WaiterRequest,
  WaiterRequestReason,
  WaiterRequestStatus,
  TableSession,
  GuestSession,
  Profile,
  PaymentMethod,
  DiscountType,
  Bill,
  Payment,
  CustomerCredit,
  Product,
  Category,
  RestaurantTable,
  ShopSettings,
  CustomerTableSnapshot,
  StaffSnapshot,
} from '../types/domain';
import { createInitialSeedState, generateSecureToken } from '../lib/seedData';
import { calculateBillTotals, calculateChange, rupeesToPaisa } from '../lib/money';
import { addDaysToDateKey, getKathmanduDateKey, toNepaliDigits } from '../lib/dates';
import { canTransitionOrderStatus, SUGAR_OPTIONS, TEA_MODIFIER_OPTIONS } from '../lib/i18n';

export class DomainError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = 'BAD_REQUEST') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface Actor {
  id: string;
  name: string;
  role: 'admin' | 'waiter' | 'guest' | 'system';
}

export interface StoreEvent {
  type:
    | 'order:created'
    | 'order:updated'
    | 'request:created'
    | 'request:updated'
    | 'table:updated'
    | 'bill:updated'
    | 'payment:completed'
    | 'credit:updated'
    | 'menu:updated'
    | 'settings:updated'
    | 'staff:updated'
    | 'snapshot:refresh';
  tableId?: string;
  guestSessionId?: string;
  entityId?: string;
  at: string;
}

const VALID_OPTIONS = new Map<string, { groupId: string; label: string; labelNe: string; priceDeltaPaisa: number }>([
  ...SUGAR_OPTIONS.map((o) => [o.id, { groupId: 'sugar', label: o.label, labelNe: o.labelNe, priceDeltaPaisa: o.priceDeltaPaisa }] as const),
  ...TEA_MODIFIER_OPTIONS.map((o) => [o.id, { groupId: 'modifier', label: o.label, labelNe: o.labelNe, priceDeltaPaisa: o.priceDeltaPaisa }] as const),
]);

function uid(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export class ChiyaGodamStore {
  private state: StoreState;
  private filePath: string | null;
  private mutex: Promise<void> = Promise.resolve();
  private listeners: Set<(event: StoreEvent) => void> = new Set();

  constructor(filePath: string | null = null) {
    this.filePath = filePath;
    this.state = this.loadInitialState();
  }

  private loadInitialState(): StoreState {
    if (this.filePath && fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw) as StoreState;
        if (parsed && typeof parsed.version === 'number' && Array.isArray(parsed.tables)) {
          return parsed;
        }
      } catch {
        // Fall through to seed if file corrupted
      }
    }
    const seed = createInitialSeedState();
    this.persistSync(seed);
    return seed;
  }

  private persistSync(state: StoreState): void {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.filePath);
  }

  public subscribe(listener: (event: StoreEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: Omit<StoreEvent, 'at'>): void {
    const full: StoreEvent = { ...event, at: new Date().toISOString() };
    for (const listener of this.listeners) {
      try {
        listener(full);
      } catch {
        // Ignore broken listener
      }
    }
  }

  /** Serializes concurrent mutations so table/session locks & idempotency checks are atomic */
  public async withLock<T>(fn: () => T | Promise<T>): Promise<T> {
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = this.mutex;
    this.mutex = prev.then(() => next);
    await prev;
    try {
      const result = await fn();
      this.persistSync(this.state);
      return result;
    } finally {
      release();
    }
  }

  public getBusinessDate(): string {
    return getKathmanduDateKey(new Date(), this.state.shop.demoClockOffsetDays || 0);
  }

  public getStateClone(): StoreState {
    return structuredClone(this.state);
  }

  public resetToSeed(): void {
    this.state = createInitialSeedState();
    this.persistSync(this.state);
    this.emit({ type: 'snapshot:refresh' });
  }

  private logActivity(actor: Actor, action: string, entityType: string, entityId: string, summary: string): void {
    this.state.activityLogs.unshift({
      id: uid('log'),
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      action,
      entityType,
      entityId,
      summary,
      createdAt: new Date().toISOString(),
    });
    if (this.state.activityLogs.length > 500) {
      this.state.activityLogs.length = 500;
    }
  }

  private pushNotification(
    type:
      | 'new_order'
      | 'order_updated'
      | 'order_cancelled'
      | 'order_ready'
      | 'waiter_request'
      | 'bill_requested'
      | 'payment_completed'
      | 'credit_issued'
      | 'credit_collected',
    title: string,
    titleNe: string,
    message: string,
    messageNe: string,
    tableId: string | null,
    tableName: string | null,
    refId: string | null
  ): void {
    this.state.notifications.unshift({
      id: uid('ntf'),
      type,
      title,
      titleNe,
      message,
      messageNe,
      tableId,
      tableName,
      refId,
      isRead: false,
      createdAt: new Date().toISOString(),
    });
    if (this.state.notifications.length > 300) {
      this.state.notifications.length = 300;
    }
  }

  private assertAdmin(actor: Actor): void {
    if (actor.role !== 'admin') {
      throw new DomainError('Admin permission required for this action.', 403, 'FORBIDDEN');
    }
  }

  private assertStaff(actor: Actor): void {
    if (actor.role !== 'admin' && actor.role !== 'waiter') {
      throw new DomainError('Staff sign-in required.', 401, 'UNAUTHORIZED');
    }
  }

  private getCurrentVisitGeneration(tableId: string): number {
    const table = this.state.tables.find((t) => t.id === tableId);
    if (!table || !table.activeSessionId) {
      const closed = this.state.sessions.filter((s) => s.tableId === tableId);
      return closed.reduce((max, s) => Math.max(max, s.generation), 0) + 1;
    }
    const active = this.state.sessions.find((s) => s.id === table.activeSessionId);
    return active ? active.generation : 1;
  }

  private getOrCreateActiveSession(table: RestaurantTable): TableSession {
    if (table.activeSessionId) {
      const existing = this.state.sessions.find((s) => s.id === table.activeSessionId);
      if (existing && existing.status === 'open') return existing;
      if (existing && existing.status === 'checkout_locked') {
        throw new DomainError(
          `${table.name} is locked for checkout. Please wait or reopen billing first.`,
          409,
          'CHECKOUT_LOCKED'
        );
      }
    }
    const now = new Date().toISOString();
    this.state.counters.visit += 1;
    const prevGen = this.state.sessions
      .filter((s) => s.tableId === table.id)
      .reduce((max, s) => Math.max(max, s.generation), 0);
    const session: TableSession = {
      id: uid('visit'),
      tableId: table.id,
      tableName: table.name,
      visitNumber: this.state.counters.visit,
      generation: prevGen + 1,
      status: 'open',
      openedAt: now,
      lockedAt: null,
      lockedById: null,
      lockedByName: null,
      closedAt: null,
      closedReason: null,
      discountType: 'none',
      discountValue: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.state.sessions.push(session);
    table.activeSessionId = session.id;
    table.updatedAt = now;
    return session;
  }

  // ==================== PUBLIC / CUSTOMER READS ====================

  public getPublicMenuSnapshot(mode: 'demo' | 'shared-demo' | 'supabase'): CustomerTableSnapshot {
    return {
      mode,
      shop: {
        shopName: this.state.shop.shopName,
        shopNameNe: this.state.shop.shopNameNe,
        tagline: this.state.shop.tagline,
        taglineNe: this.state.shop.taglineNe,
        address: this.state.shop.address,
        addressNe: this.state.shop.addressNe,
        phone: this.state.shop.phone,
        openingHours: this.state.shop.openingHours,
        defaultLanguage: this.state.shop.defaultLanguage,
        shopOpen: this.state.shop.shopOpen,
        onlineOrderingEnabled: this.state.shop.onlineOrderingEnabled,
        logoUrl: this.state.shop.logoUrl,
      },
      categories: this.state.categories.filter((c) => c.isActive && !c.isArchived).sort((a, b) => a.sortOrder - b.sortOrder),
      products: this.state.products.filter((p) => !p.isArchived).sort((a, b) => a.sortOrder - b.sortOrder),
      table: null,
      guestSession: null,
      myOrders: [],
      myRequests: [],
      syncedAt: new Date().toISOString(),
    };
  }

  public async openGuestTableSession(
    tableToken: string,
    existingGuestSessionId: string | null,
    mode: 'demo' | 'shared-demo' | 'supabase'
  ): Promise<CustomerTableSnapshot> {
    return this.withLock(() => {
      const table = this.state.tables.find((t) => t.qrToken === tableToken);
      if (!table) {
        throw new DomainError('This table QR code is invalid or has been replaced.', 404, 'INVALID_QR');
      }
      if (table.lifecycleStatus !== 'active') {
        throw new DomainError(
          `This table is currently ${table.lifecycleStatus}. Please ask staff for assistance.`,
          403,
          'TABLE_UNAVAILABLE'
        );
      }

      const activeSession = table.activeSessionId
        ? this.state.sessions.find((s) => s.id === table.activeSessionId && s.status !== 'closed')
        : null;
      const visitGeneration = activeSession ? activeSession.generation : this.getCurrentVisitGeneration(table.id);

      let guest: GuestSession | undefined;
      if (existingGuestSessionId) {
        const candidate = this.state.guestSessions.find((g) => g.id === existingGuestSessionId);
        if (
          candidate &&
          !candidate.revokedAt &&
          candidate.tableId === table.id &&
          candidate.tableToken === tableToken &&
          candidate.visitGeneration === visitGeneration &&
          new Date(candidate.expiresAt).getTime() > Date.now()
        ) {
          guest = candidate;
        }
      }

      if (!guest) {
        const now = new Date();
        this.state.counters.guestRef += 1;
        const refNum = String(this.state.counters.guestRef % 900 + 100);
        guest = {
          id: uid('guest'),
          tableId: table.id,
          tableName: table.name,
          tableToken,
          visitGeneration,
          guestRef: `Guest ${refNum}`,
          createdAt: now.toISOString(),
          expiresAt: new Date(now.getTime() + 6 * 3600 * 1000).toISOString(),
          revokedAt: null,
        };
        this.state.guestSessions.push(guest);
      }

      const myOrders = this.state.orders
        .filter((o) => o.guestSessionId === guest!.id)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const myRequests = this.state.waiterRequests
        .filter((r) => r.guestSessionId === guest!.id)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      // Scanning alone NEVER occupies a table!
      return {
        ...this.getPublicMenuSnapshot(mode),
        table: {
          id: table.id,
          name: table.name,
          nameNe: table.nameNe,
          lifecycleStatus: table.lifecycleStatus,
          visitStatus: activeSession ? activeSession.status : 'available',
          visitGeneration,
        },
        guestSession: guest,
        myOrders,
        myRequests,
      };
    });
  }

  public getGuestSnapshot(
    guestSessionId: string,
    tableToken: string,
    mode: 'demo' | 'shared-demo' | 'supabase'
  ): CustomerTableSnapshot {
    const guest = this.validateGuestAccess(guestSessionId, tableToken);
    const table = this.state.tables.find((t) => t.id === guest.tableId)!;
    const activeSession = table.activeSessionId
      ? this.state.sessions.find((s) => s.id === table.activeSessionId && s.status !== 'closed')
      : null;

    return {
      ...this.getPublicMenuSnapshot(mode),
      table: {
        id: table.id,
        name: table.name,
        nameNe: table.nameNe,
        lifecycleStatus: table.lifecycleStatus,
        visitStatus: activeSession ? activeSession.status : 'available',
        visitGeneration: guest.visitGeneration,
      },
      guestSession: guest,
      myOrders: this.state.orders
        .filter((o) => o.guestSessionId === guest.id)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      myRequests: this.state.waiterRequests
        .filter((r) => r.guestSessionId === guest.id)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    };
  }

  private validateGuestAccess(guestSessionId: string, tableToken: string): GuestSession {
    const guest = this.state.guestSessions.find((g) => g.id === guestSessionId);
    if (!guest || guest.revokedAt) {
      throw new DomainError('Your table visit has ended. Please scan the table QR again.', 401, 'GUEST_SESSION_ENDED');
    }
    if (new Date(guest.expiresAt).getTime() <= Date.now()) {
      throw new DomainError('Your session expired. Please scan the table QR again.', 401, 'GUEST_SESSION_EXPIRED');
    }
    const table = this.state.tables.find((t) => t.id === guest.tableId);
    if (!table || table.lifecycleStatus !== 'active') {
      throw new DomainError('This table is currently unavailable.', 403, 'TABLE_UNAVAILABLE');
    }
    if (table.qrToken !== tableToken || guest.tableToken !== tableToken) {
      throw new DomainError('This QR code has been rotated. Please scan the updated card.', 401, 'QR_ROTATED');
    }
    const currentGen = this.getCurrentVisitGeneration(table.id);
    if (guest.visitGeneration !== currentGen) {
      throw new DomainError('This visit has closed. Please scan again to start a fresh visit.', 401, 'VISIT_ENDED');
    }
    return guest;
  }

  // ==================== STAFF READS ====================

  public getStaffSnapshot(actor: Actor, mode: 'demo' | 'shared-demo' | 'supabase'): StaffSnapshot {
    this.assertStaff(actor);
    const isAdmin = actor.role === 'admin';
    return {
      mode,
      shop: this.state.shop,
      categories: [...this.state.categories].sort((a, b) => a.sortOrder - b.sortOrder),
      products: [...this.state.products].sort((a, b) => a.sortOrder - b.sortOrder),
      tables: [...this.state.tables].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })),
      sessions: [...this.state.sessions],
      orders: [...this.state.orders].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      waiterRequests: [...this.state.waiterRequests].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
      bills: isAdmin ? [...this.state.bills] : [],
      payments: isAdmin ? [...this.state.payments] : [],
      credits: isAdmin ? [...this.state.credits] : [],
      notifications: [...this.state.notifications].slice(0, 100),
      activityLogs: isAdmin ? [...this.state.activityLogs].slice(0, 150) : [],
      staffProfiles: isAdmin ? [...this.state.staffProfiles] : this.state.staffProfiles.filter((p) => p.id === actor.id),
      businessDate: this.getBusinessDate(),
      syncedAt: new Date().toISOString(),
    };
  }

  // ==================== ORDERS ====================

  public async placeOrder(params: {
    source: OrderSource;
    tableId?: string;
    guestSessionId?: string;
    tableToken?: string;
    actor: Actor;
    items: Array<{
      productId: string;
      quantity: number;
      optionIds?: string[];
      notes?: string;
    }>;
    notes?: string;
    idempotencyKey: string;
    disallowFreeText?: boolean;
  }): Promise<Order> {
    return this.withLock(() => {
      if (!params.idempotencyKey || params.idempotencyKey.trim().length < 6) {
        throw new DomainError('A valid idempotency key is required.', 400, 'MISSING_IDEMPOTENCY_KEY');
      }
      const existingResult = this.state.idempotencyRecords[`order:${params.idempotencyKey}`] as Order | undefined;
      if (existingResult) {
        return existingResult;
      }

      if (!Array.isArray(params.items) || params.items.length === 0) {
        throw new DomainError('Add at least one item before placing an order.', 400, 'EMPTY_ORDER');
      }

      let table: RestaurantTable | undefined;
      let guestSession: GuestSession | null = null;

      if (params.source === 'qr') {
        if (!this.state.shop.shopOpen || !this.state.shop.onlineOrderingEnabled) {
          throw new DomainError('Online QR ordering is currently paused. Please call a waiter.', 403, 'ORDERING_PAUSED');
        }
        if (!params.guestSessionId || !params.tableToken) {
          throw new DomainError('Scan a valid table QR code before ordering.', 401, 'MISSING_QR_SESSION');
        }
        guestSession = this.validateGuestAccess(params.guestSessionId, params.tableToken);
        table = this.state.tables.find((t) => t.id === guestSession!.tableId);
      } else {
        this.assertStaff(params.actor);
        if (params.source === 'admin_pos') {
          this.assertAdmin(params.actor);
        }
        table = this.state.tables.find((t) => t.id === params.tableId);
      }

      if (!table || table.lifecycleStatus !== 'active') {
        throw new DomainError('Selected table is not active.', 404, 'TABLE_UNAVAILABLE');
      }

      const session = this.getOrCreateActiveSession(table);
      const orderId = uid('ord');
      const items: OrderItem[] = [];
      let subtotalPaisa = 0;

      for (const reqItem of params.items) {
        const qty = Math.floor(Number(reqItem.quantity));
        if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
          throw new DomainError('Item quantity must be between 1 and 50.', 400, 'INVALID_QUANTITY');
        }
        const product = this.state.products.find((p) => p.id === reqItem.productId && !p.isArchived);
        if (!product) {
          throw new DomainError('One of the selected menu items no longer exists.', 400, 'INVALID_PRODUCT');
        }
        if (!product.isAvailable) {
          throw new DomainError(`${product.name} is currently sold out.`, 409, 'SOLD_OUT');
        }

        const selectedOptions: SelectedOptionSnapshot[] = [];
        let seenSugar = false;
        for (const optId of reqItem.optionIds || []) {
          const def = VALID_OPTIONS.get(optId);
          if (!def) {
            throw new DomainError(`Unsupported option selected for ${product.name}.`, 400, 'INVALID_OPTION');
          }
          if (def.groupId === 'sugar') {
            if (!product.supportsSugarOptions) {
              throw new DomainError(`${product.name} does not support sugar options.`, 400, 'INVALID_OPTION');
            }
            if (seenSugar) {
              throw new DomainError('Only one sugar option may be chosen per item.', 400, 'INVALID_OPTION');
            }
            seenSugar = true;
          }
          if (def.groupId === 'modifier' && !product.supportsTeaOptions) {
            throw new DomainError(`${product.name} does not support tea customization.`, 400, 'INVALID_OPTION');
          }
          selectedOptions.push({
            groupId: def.groupId,
            optionId: optId,
            label: def.label,
            labelNe: def.labelNe,
            priceDeltaPaisa: def.priceDeltaPaisa,
          });
        }

        const optionsTotalPaisa = selectedOptions.reduce((sum, o) => sum + o.priceDeltaPaisa, 0);
        const lineTotalPaisa = (product.pricePaisa + optionsTotalPaisa) * qty;
        subtotalPaisa += lineTotalPaisa;
        const cleanNotes = params.disallowFreeText ? '' : (reqItem.notes || '').trim().slice(0, 120);

        items.push({
          id: uid('oi'),
          orderId,
          productId: product.id,
          productName: product.name,
          productNameNe: product.nameNe,
          unitPricePaisa: product.pricePaisa,
          quantity: qty,
          options: selectedOptions,
          optionsTotalPaisa,
          lineTotalPaisa,
          notes: cleanNotes,
          isCancelled: false,
        });
      }

      this.state.counters.order += 1;
      const now = new Date().toISOString();
      const orderNumber = `CG-${String(this.state.counters.order).padStart(4, '0')}`;
      // QR orders ALWAYS require staff acceptance ('pending'). Staff orders start 'accepted'.
      const initialStatus: OrderStatus = params.source === 'qr' ? 'pending' : 'accepted';

      const order: Order = {
        id: orderId,
        orderNumber,
        tableId: table.id,
        tableName: table.name,
        sessionId: session.id,
        guestSessionId: guestSession ? guestSession.id : null,
        guestRef: guestSession ? guestSession.guestRef : null,
        source: params.source,
        createdByStaffId: params.source === 'qr' ? null : params.actor.id,
        createdByStaffName: params.source === 'qr' ? null : params.actor.name,
        status: initialStatus,
        items,
        subtotalPaisa,
        notes: params.disallowFreeText ? '' : (params.notes || '').trim().slice(0, 160),
        idempotencyKey: params.idempotencyKey,
        statusHistory: [{ status: initialStatus, at: now, byName: params.actor.name }],
        createdAt: now,
        updatedAt: now,
      };

      this.state.orders.push(order);
      this.state.idempotencyRecords[`order:${params.idempotencyKey}`] = order;

      this.pushNotification(
        'new_order',
        `New order ${orderNumber}`,
        `नयाँ अर्डर ${orderNumber}`,
        `${table.name} · ${items.reduce((s, i) => s + i.quantity, 0)} items · Rs. ${Math.round(subtotalPaisa / 100)}`,
        `${table.nameNe} · ${items.reduce((s, i) => s + i.quantity, 0)} परिकार · रु ${Math.round(subtotalPaisa / 100)}`,
        table.id,
        table.name,
        order.id
      );

      this.logActivity(
        params.actor,
        'order_created',
        'order',
        order.id,
        `${orderNumber} placed on ${table.name} via ${params.source} (Rs. ${Math.round(subtotalPaisa / 100)})`
      );

      this.emit({ type: 'order:created', tableId: table.id, guestSessionId: order.guestSessionId || undefined, entityId: order.id });
      return order;
    });
  }

  public async updateOrderStatus(orderId: string, nextStatus: OrderStatus, actor: Actor, reason?: string): Promise<Order> {
    return this.withLock(() => {
      this.assertStaff(actor);
      const order = this.state.orders.find((o) => o.id === orderId);
      if (!order) throw new DomainError('Order not found.', 404, 'NOT_FOUND');

      if (nextStatus === 'cancelled' && actor.role !== 'admin' && actor.role !== 'waiter') {
        throw new DomainError('Only staff can cancel an order.', 403, 'FORBIDDEN');
      }

      if (order.status === nextStatus) return order;
      if (!canTransitionOrderStatus(order.status, nextStatus)) {
        throw new DomainError(`Cannot move order from ${order.status} to ${nextStatus}.`, 409, 'INVALID_TRANSITION');
      }

      const session = this.state.sessions.find((s) => s.id === order.sessionId);
      if (session?.status === 'closed') {
        throw new DomainError('Cannot modify an order on a closed visit.', 409, 'VISIT_CLOSED');
      }

      const now = new Date().toISOString();
      order.status = nextStatus;
      order.updatedAt = now;
      if (nextStatus === 'cancelled') {
        order.cancelReason = (reason || 'Cancelled by staff').trim().slice(0, 120);
        for (const item of order.items) {
          item.isCancelled = true;
          item.cancelledReason = order.cancelReason;
        }
        order.subtotalPaisa = 0;
      }
      order.statusHistory.push({ status: nextStatus, at: now, byName: actor.name });

      if (nextStatus === 'ready') {
        this.pushNotification(
          'order_ready',
          `${order.orderNumber} ready`,
          `${order.orderNumber} तयार भयो`,
          `${order.tableName} is ready to serve.`,
          `${order.tableName} पस्कन तयार छ।`,
          order.tableId,
          order.tableName,
          order.id
        );
      } else if (nextStatus === 'cancelled') {
        this.pushNotification(
          'order_cancelled',
          `${order.orderNumber} cancelled`,
          `${order.orderNumber} रद्द गरियो`,
          `${order.tableName} cancelled by ${actor.name}.`,
          `${order.tableName} ${actor.name} द्वारा रद्द।`,
          order.tableId,
          order.tableName,
          order.id
        );
      }

      this.logActivity(actor, 'order_status_updated', 'order', order.id, `${order.orderNumber} -> ${nextStatus}`);
      this.emit({ type: 'order:updated', tableId: order.tableId, guestSessionId: order.guestSessionId || undefined, entityId: order.id });
      return order;
    });
  }

  public async editOrderItem(
    orderId: string,
    itemId: string,
    patch: { quantity?: number; isCancelled?: boolean; reason?: string },
    actor: Actor
  ): Promise<Order> {
    return this.withLock(() => {
      if (actor.role !== 'admin' && actor.role !== 'waiter') {
        throw new DomainError('Only staff can edit or return order items.', 403, 'FORBIDDEN');
      }
      const order = this.state.orders.find((o) => o.id === orderId);
      if (!order) throw new DomainError('Order not found.', 404, 'NOT_FOUND');
      const session = this.state.sessions.find((s) => s.id === order.sessionId);
      if (session && session.status !== 'open') {
        throw new DomainError('Reopen checkout before editing items.', 409, 'CHECKOUT_LOCKED');
      }
      const item = order.items.find((i) => i.id === itemId);
      if (!item) throw new DomainError('Order item not found.', 404, 'NOT_FOUND');

      if (typeof patch.isCancelled === 'boolean') {
        item.isCancelled = patch.isCancelled;
        item.cancelledReason = patch.isCancelled ? patch.reason || `Returned/removed by ${actor.name}` : undefined;
      }
      if (typeof patch.quantity === 'number') {
        const qty = Math.floor(patch.quantity);
        if (qty < 1 || qty > 50) throw new DomainError('Quantity must be between 1 and 50.', 400);
        item.quantity = qty;
        item.lineTotalPaisa = (item.unitPricePaisa + item.optionsTotalPaisa) * qty;
      }

      order.subtotalPaisa = order.items.filter((i) => !i.isCancelled).reduce((s, i) => s + i.lineTotalPaisa, 0);
      if (order.items.every((i) => i.isCancelled)) {
        order.status = 'cancelled';
        order.cancelReason = patch.reason || 'All items returned/removed';
      } else if (order.status === 'cancelled' && patch.isCancelled === false) {
        order.status = 'accepted';
        order.cancelReason = undefined;
      }
      order.updatedAt = new Date().toISOString();

      this.pushNotification(
        'order_updated',
        `${order.orderNumber} edited`,
        `${order.orderNumber} संशोधन गरियो`,
        `${actor.name} updated items on ${order.tableName}.`,
        `${actor.name} ले ${order.tableName} अर्डर संशोधन गर्नुभयो।`,
        order.tableId,
        order.tableName,
        order.id
      );
      this.logActivity(actor, 'order_edited', 'order', order.id, `${order.orderNumber} item ${item.productName} updated`);
      this.emit({ type: 'order:updated', tableId: order.tableId, guestSessionId: order.guestSessionId || undefined, entityId: order.id });
      return order;
    });
  }

  public async transferOrder(orderId: string, targetTableId: string, actor: Actor): Promise<Order> {
    return this.withLock(() => {
      this.assertAdmin(actor);
      const order = this.state.orders.find((o) => o.id === orderId);
      if (!order) throw new DomainError('Order not found.', 404);
      const sourceSession = this.state.sessions.find((s) => s.id === order.sessionId);
      if (!sourceSession || sourceSession.status !== 'open') {
        throw new DomainError('Source visit is locked or closed.', 409);
      }
      const targetTable = this.state.tables.find((t) => t.id === targetTableId && t.lifecycleStatus === 'active');
      if (!targetTable) throw new DomainError('Target table is not active.', 404);
      if (order.tableId === targetTable.id) return order;

      const targetSession = this.getOrCreateActiveSession(targetTable);
      const oldTableName = order.tableName;
      const oldTableId = order.tableId;
      order.tableId = targetTable.id;
      order.tableName = targetTable.name;
      order.sessionId = targetSession.id;
      order.updatedAt = new Date().toISOString();

      // If source session has no remaining orders, close it cleanly
      const remaining = this.state.orders.filter((o) => o.sessionId === sourceSession.id);
      if (remaining.length === 0) {
        this.closeSessionInternal(sourceSession, 'merged', actor);
      }

      this.logActivity(actor, 'order_transferred', 'order', order.id, `${order.orderNumber} moved ${oldTableName} -> ${targetTable.name}`);
      this.emit({ type: 'table:updated', tableId: oldTableId });
      this.emit({ type: 'order:updated', tableId: targetTable.id, entityId: order.id });
      return order;
    });
  }

  public async mergeVisits(sourceTableId: string, targetTableId: string, actor: Actor): Promise<TableSession> {
    return this.withLock(() => {
      this.assertAdmin(actor);
      if (sourceTableId === targetTableId) {
        throw new DomainError('Choose two different tables to merge.', 400);
      }
      const sourceTable = this.state.tables.find((t) => t.id === sourceTableId);
      const targetTable = this.state.tables.find((t) => t.id === targetTableId && t.lifecycleStatus === 'active');
      if (!sourceTable?.activeSessionId || !targetTable) {
        throw new DomainError('Source table has no active visit or target is unavailable.', 400);
      }
      const sourceSession = this.state.sessions.find((s) => s.id === sourceTable.activeSessionId);
      if (!sourceSession || sourceSession.status !== 'open') {
        throw new DomainError('Source visit is locked or closed.', 409);
      }
      const targetSession = this.getOrCreateActiveSession(targetTable);
      for (const order of this.state.orders.filter((o) => o.sessionId === sourceSession.id)) {
        order.tableId = targetTable.id;
        order.tableName = targetTable.name;
        order.sessionId = targetSession.id;
        order.updatedAt = new Date().toISOString();
      }
      for (const req of this.state.waiterRequests.filter((r) => r.sessionId === sourceSession.id && r.status !== 'completed')) {
        req.tableId = targetTable.id;
        req.tableName = targetTable.name;
        req.sessionId = targetSession.id;
        req.updatedAt = new Date().toISOString();
      }
      this.closeSessionInternal(sourceSession, 'merged', actor);
      this.logActivity(actor, 'visits_merged', 'table', targetTable.id, `Merged ${sourceTable.name} visit into ${targetTable.name}`);
      this.emit({ type: 'table:updated', tableId: sourceTable.id });
      this.emit({ type: 'table:updated', tableId: targetTable.id });
      return targetSession;
    });
  }

  // ==================== WAITER REQUESTS ====================

  public async createWaiterRequest(params: {
    guestSessionId: string;
    tableToken: string;
    reason: WaiterRequestReason;
  }): Promise<WaiterRequest> {
    return this.withLock(() => {
      const guest = this.validateGuestAccess(params.guestSessionId, params.tableToken);
      const table = this.state.tables.find((t) => t.id === guest.tableId)!;

      // Deduplicate active request for same table + reason
      const existing = this.state.waiterRequests.find(
        (r) => r.tableId === table.id && r.reason === params.reason && r.status !== 'completed'
      );
      if (existing) return existing;

      this.state.counters.request += 1;
      const now = new Date().toISOString();
      const requestNumber = `REQ-${String(this.state.counters.request).padStart(3, '0')}`;
      const activeSession = table.activeSessionId
        ? this.state.sessions.find((s) => s.id === table.activeSessionId && s.status !== 'closed')
        : null;

      const req: WaiterRequest = {
        id: uid('req'),
        requestNumber,
        tableId: table.id,
        tableName: table.name,
        sessionId: activeSession ? activeSession.id : null,
        guestSessionId: guest.id,
        reason: params.reason,
        status: 'open',
        acknowledgedById: null,
        acknowledgedByName: null,
        acknowledgedAt: null,
        completedById: null,
        completedByName: null,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      };

      this.state.waiterRequests.push(req);
      const reasonLabel = params.reason.replace(/_/g, ' ');
      this.pushNotification(
        params.reason === 'request_bill' ? 'bill_requested' : 'waiter_request',
        `${table.name} · ${requestNumber}`,
        `${table.nameNe} · ${requestNumber}`,
        `Guest requested: ${reasonLabel}`,
        `पाहुनाको अनुरोध: ${reasonLabel}`,
        table.id,
        table.name,
        req.id
      );

      this.logActivity(
        { id: guest.id, name: guest.guestRef, role: 'guest' },
        'waiter_request_created',
        'request',
        req.id,
        `${requestNumber} (${reasonLabel}) from ${table.name}`
      );
      this.emit({ type: 'request:created', tableId: table.id, guestSessionId: guest.id, entityId: req.id });
      return req;
    });
  }

  public async updateWaiterRequestStatus(
    requestId: string,
    status: WaiterRequestStatus,
    actor: Actor
  ): Promise<WaiterRequest> {
    return this.withLock(() => {
      this.assertStaff(actor);
      const req = this.state.waiterRequests.find((r) => r.id === requestId);
      if (!req) throw new DomainError('Request not found.', 404);
      const now = new Date().toISOString();
      if (status === 'acknowledged' && req.status === 'open') {
        req.status = 'acknowledged';
        req.acknowledgedById = actor.id;
        req.acknowledgedByName = actor.name;
        req.acknowledgedAt = now;
      } else if (status === 'completed' && req.status !== 'completed') {
        if (!req.acknowledgedAt) {
          req.acknowledgedById = actor.id;
          req.acknowledgedByName = actor.name;
          req.acknowledgedAt = now;
        }
        req.status = 'completed';
        req.completedById = actor.id;
        req.completedByName = actor.name;
        req.completedAt = now;
      }
      req.updatedAt = now;
      this.logActivity(actor, `request_${status}`, 'request', req.id, `${req.requestNumber} -> ${status}`);
      this.emit({ type: 'request:updated', tableId: req.tableId, guestSessionId: req.guestSessionId || undefined, entityId: req.id });
      return req;
    });
  }

  // ==================== BILLING, CHECKOUT & CREDIT ====================

  private buildBillFromSession(session: TableSession, actor: Actor, status: Bill['status'], billNumber: string): Bill {
    const orders = this.state.orders.filter((o) => o.sessionId === session.id && o.status !== 'cancelled');
    const items = orders.flatMap((order) =>
      order.items
        .filter((i) => !i.isCancelled)
        .map((item) => ({
          id: uid('bi'),
          productId: item.productId,
          productName: item.productName,
          productNameNe: item.productNameNe,
          unitPricePaisa: item.unitPricePaisa + item.optionsTotalPaisa,
          quantity: item.quantity,
          optionsLabel: item.options.map((o) => o.label).join(', '),
          lineTotalPaisa: item.lineTotalPaisa,
        }))
    );

    const subtotalPaisa = items.reduce((s, i) => s + i.lineTotalPaisa, 0);
    const calc = calculateBillTotals({
      subtotalPaisa,
      discountType: session.discountType,
      discountValue: session.discountValue,
      serviceEnabled: this.state.shop.serviceEnabled,
      serviceRateBps: this.state.shop.serviceRateBps,
      taxEnabled: this.state.shop.taxEnabled,
      vatRateBps: this.state.shop.vatRateBps,
    });

    const now = new Date().toISOString();
    return {
      id: uid('bill'),
      billNumber,
      sessionId: session.id,
      tableId: session.tableId,
      tableName: session.tableName,
      items,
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
      status,
      issuedById: actor.id,
      issuedByName: actor.name,
      businessDate: this.getBusinessDate(),
      createdAt: now,
      updatedAt: now,
    };
  }

  public async lockTableForCheckout(tableId: string, actor: Actor): Promise<TableSession> {
    return this.withLock(() => {
      this.assertAdmin(actor);
      const table = this.state.tables.find((t) => t.id === tableId);
      if (!table?.activeSessionId) {
        throw new DomainError('No active visit on this table.', 400, 'NO_ACTIVE_VISIT');
      }
      const session = this.state.sessions.find((s) => s.id === table.activeSessionId);
      if (!session || session.status === 'closed') {
        throw new DomainError('Visit is already closed.', 409, 'VISIT_CLOSED');
      }
      const orders = this.state.orders.filter((o) => o.sessionId === session.id && o.status !== 'cancelled');
      if (orders.length === 0) {
        throw new DomainError('No valid orders to bill. You can close this empty visit instead.', 400, 'EMPTY_VISIT');
      }
      const unserved = orders.filter((o) => o.status !== 'served');
      if (unserved.length > 0) {
        throw new DomainError(
          `Serve or cancel all remaining orders (${unserved.map((o) => o.orderNumber).join(', ')}) before checkout.`,
          409,
          'UNSERVED_ORDERS'
        );
      }
      const now = new Date().toISOString();
      session.status = 'checkout_locked';
      session.lockedAt = now;
      session.lockedById = actor.id;
      session.lockedByName = actor.name;
      session.updatedAt = now;

      this.logActivity(actor, 'checkout_locked', 'session', session.id, `Locked ${table.name} for checkout`);
      this.emit({ type: 'bill:updated', tableId: table.id, entityId: session.id });
      return session;
    });
  }

  public async reopenTableCheckout(tableId: string, actor: Actor): Promise<TableSession> {
    return this.withLock(() => {
      this.assertAdmin(actor);
      const table = this.state.tables.find((t) => t.id === tableId);
      if (!table?.activeSessionId) throw new DomainError('No active visit found.', 400);
      const session = this.state.sessions.find((s) => s.id === table.activeSessionId);
      if (!session || session.status !== 'checkout_locked') {
        throw new DomainError('Table is not currently locked for checkout.', 400);
      }
      session.status = 'open';
      session.lockedAt = null;
      session.lockedById = null;
      session.lockedByName = null;
      session.updatedAt = new Date().toISOString();
      this.logActivity(actor, 'checkout_reopened', 'session', session.id, `Reopened ${table.name} billing`);
      this.emit({ type: 'bill:updated', tableId: table.id, entityId: session.id });
      return session;
    });
  }

  public async setSessionDiscount(
    tableId: string,
    discountType: DiscountType,
    discountValue: number,
    actor: Actor
  ): Promise<TableSession> {
    return this.withLock(() => {
      this.assertAdmin(actor);
      const table = this.state.tables.find((t) => t.id === tableId);
      if (!table?.activeSessionId) throw new DomainError('No active visit found.', 400);
      const session = this.state.sessions.find((s) => s.id === table.activeSessionId);
      if (!session || session.status === 'closed') throw new DomainError('Visit is closed.', 409);

      const subtotalPaisa = this.state.orders
        .filter((o) => o.sessionId === session.id && o.status !== 'cancelled')
        .reduce((s, o) => s + o.subtotalPaisa, 0);

      // Validate discount does not exceed subtotal
      calculateBillTotals({
        subtotalPaisa,
        discountType,
        discountValue,
        serviceEnabled: this.state.shop.serviceEnabled,
        serviceRateBps: this.state.shop.serviceRateBps,
        taxEnabled: this.state.shop.taxEnabled,
        vatRateBps: this.state.shop.vatRateBps,
      });

      session.discountType = discountType;
      session.discountValue = Math.round(discountValue);
      session.updatedAt = new Date().toISOString();
      this.emit({ type: 'bill:updated', tableId: table.id, entityId: session.id });
      return session;
    });
  }

  private closeSessionInternal(session: TableSession, reason: NonNullable<TableSession['closedReason']>, actor: Actor): void {
    const now = new Date().toISOString();
    session.status = 'closed';
    session.closedAt = now;
    session.closedReason = reason;
    session.updatedAt = now;

    const table = this.state.tables.find((t) => t.id === session.tableId);
    if (table && table.activeSessionId === session.id) {
      table.activeSessionId = null;
      table.updatedAt = now;
    }

    // Complete all open requests on this table/session
    for (const req of this.state.waiterRequests) {
      if ((req.sessionId === session.id || req.tableId === session.tableId) && req.status !== 'completed') {
        req.status = 'completed';
        req.completedById = actor.id;
        req.completedByName = actor.name;
        req.completedAt = now;
        req.updatedAt = now;
      }
    }

    // Revoke all guest sessions for this table & visit generation
    for (const g of this.state.guestSessions) {
      if (g.tableId === session.tableId && g.visitGeneration <= session.generation && !g.revokedAt) {
        g.revokedAt = now;
      }
    }
  }

  public async settleCheckout(params: {
    tableId: string;
    method: PaymentMethod;
    amountReceivedPaisa: number;
    digitalVerified?: boolean;
    isSimulated: boolean;
    idempotencyKey: string;
    actor: Actor;
  }): Promise<{ bill: Bill; payment: Payment }> {
    return this.withLock(() => {
      this.assertAdmin(params.actor);
      const existing = this.state.idempotencyRecords[`checkout:${params.idempotencyKey}`] as
        | { bill: Bill; payment: Payment }
        | undefined;
      if (existing) return existing;

      const table = this.state.tables.find((t) => t.id === params.tableId);
      if (!table?.activeSessionId) {
        throw new DomainError('No active visit to settle.', 409, 'NO_ACTIVE_VISIT');
      }
      const session = this.state.sessions.find((s) => s.id === table.activeSessionId);
      if (!session || session.status !== 'checkout_locked') {
        throw new DomainError('Lock the table for checkout before confirming payment.', 409, 'NOT_LOCKED');
      }

      if (params.method !== 'cash' && !params.digitalVerified) {
        throw new DomainError('Confirm that the digital payment was verified before settling.', 400, 'VERIFY_DIGITAL');
      }

      this.state.counters.bill += 1;
      const billNumber = `INV-${String(this.state.counters.bill).padStart(4, '0')}`;
      const bill = this.buildBillFromSession(session, params.actor, 'paid', billNumber);
      const received = params.method === 'cash' ? params.amountReceivedPaisa : bill.grandTotalPaisa;
      const changePaisa = calculateChange(bill.grandTotalPaisa, received);

      this.state.counters.receipt += 1;
      const receiptNumber = `RCP-${String(this.state.counters.receipt).padStart(4, '0')}`;
      const now = new Date().toISOString();

      const payment: Payment = {
        id: uid('pay'),
        receiptNumber,
        billId: bill.id,
        billNumber: bill.billNumber,
        sessionId: session.id,
        creditId: null,
        tableName: table.name,
        method: params.method,
        amountDuePaisa: bill.grandTotalPaisa,
        amountReceivedPaisa: received,
        changePaisa,
        isSimulated: params.isSimulated,
        digitalVerified: params.method !== 'cash',
        confirmedById: params.actor.id,
        confirmedByName: params.actor.name,
        businessDate: this.getBusinessDate(),
        createdAt: now,
      };

      this.state.bills.push(bill);
      this.state.payments.push(payment);
      this.closeSessionInternal(session, 'paid', params.actor);

      const result = { bill, payment };
      this.state.idempotencyRecords[`checkout:${params.idempotencyKey}`] = result;

      this.pushNotification(
        'payment_completed',
        `Bill paid · ${receiptNumber}`,
        `बिल भुक्तानी · ${receiptNumber}`,
        `${table.name} settled Rs. ${Math.round(bill.grandTotalPaisa / 100)} (${params.method}).`,
        `${table.nameNe} रु ${Math.round(bill.grandTotalPaisa / 100)} भुक्तानी भयो।`,
        table.id,
        table.name,
        payment.id
      );
      this.logActivity(params.actor, 'bill_paid', 'payment', payment.id, `${receiptNumber} paid Rs. ${Math.round(bill.grandTotalPaisa / 100)} on ${table.name}`);
      this.emit({ type: 'payment:completed', tableId: table.id, entityId: payment.id });
      return result;
    });
  }

  public async issueCredit(params: {
    tableId: string;
    customerRef: string;
    dueDate?: string | null; // Optional YYYY-MM-DD
    paidNowPaisa?: number; // Optional upfront payment (e.g. half cash/digital)
    paidNowMethod?: PaymentMethod;
    digitalVerified?: boolean;
    isSimulated?: boolean;
    idempotencyKey: string;
    actor: Actor;
    isSharedDemo?: boolean;
  }): Promise<{ bill: Bill; credit: CustomerCredit; payment: Payment | null }> {
    return this.withLock(() => {
      this.assertAdmin(params.actor);
      const existing = this.state.idempotencyRecords[`credit:${params.idempotencyKey}`] as
        | { bill: Bill; credit: CustomerCredit; payment: Payment | null }
        | undefined;
      if (existing) return existing;

      const cleanRef = params.customerRef.trim();
      if (params.isSharedDemo) {
        if (!/^(Guest\s*)?\d{3}$/i.test(cleanRef)) {
          throw new DomainError('In public demo mode, enter a 3-digit Guest number (e.g. Guest 104).', 400, 'DEMO_REF_INVALID');
        }
      } else if (cleanRef.length < 2) {
        throw new DomainError('Enter a customer name or account reference.', 400, 'INVALID_CUSTOMER_REF');
      }

      const rawDue = (params.dueDate || '').trim();
      const dueDate = rawDue.length > 0 ? rawDue : null;
      if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
        throw new DomainError('Select a valid due date or leave it blank.', 400, 'INVALID_DUE_DATE');
      }

      const paidNowPaisa = params.paidNowPaisa ?? 0;
      if (!Number.isInteger(paidNowPaisa) || paidNowPaisa < 0) {
        throw new DomainError('Paid amount must be a valid non-negative amount.', 400, 'INVALID_PAID_AMOUNT');
      }

      const table = this.state.tables.find((t) => t.id === params.tableId);
      if (!table?.activeSessionId) {
        throw new DomainError('No active visit to put on credit.', 409);
      }
      const session = this.state.sessions.find((s) => s.id === table.activeSessionId);
      if (!session || session.status !== 'checkout_locked') {
        throw new DomainError('Lock the table for checkout before issuing credit.', 409, 'NOT_LOCKED');
      }

      this.state.counters.bill += 1;
      const billNumber = `INV-${String(this.state.counters.bill).padStart(4, '0')}`;
      const bill = this.buildBillFromSession(session, params.actor, 'credit', billNumber);

      if (paidNowPaisa >= bill.grandTotalPaisa) {
        throw new DomainError('Paid amount covers the full bill. Use regular payment instead of credit.', 400, 'FULL_AMOUNT_PAID');
      }

      const paidNowMethod: PaymentMethod = params.paidNowMethod || 'cash';
      if (paidNowPaisa > 0 && paidNowMethod !== 'cash' && !params.digitalVerified) {
        throw new DomainError('Verify digital payment for the upfront amount before completing checkout.', 400, 'VERIFY_DIGITAL');
      }

      const creditAmountPaisa = bill.grandTotalPaisa - paidNowPaisa;

      this.state.counters.credit += 1;
      const creditNumber = `CRD-${String(this.state.counters.credit).padStart(4, '0')}`;
      const issueDate = this.getBusinessDate();
      const normalizedRef = params.isSharedDemo
        ? `Guest ${cleanRef.replace(/\D/g, '').slice(-3)}`
        : cleanRef;
      const now = new Date().toISOString();

      let upfrontPayment: Payment | null = null;
      const creditId = uid('crd');

      if (paidNowPaisa > 0) {
        this.state.counters.receipt += 1;
        const receiptNumber = `RCP-${String(this.state.counters.receipt).padStart(4, '0')}`;
        upfrontPayment = {
          id: uid('pay'),
          receiptNumber,
          billId: bill.id,
          billNumber: bill.billNumber,
          sessionId: session.id,
          creditId,
          tableName: table.name,
          method: paidNowMethod,
          amountDuePaisa: paidNowPaisa,
          amountReceivedPaisa: paidNowPaisa,
          changePaisa: 0,
          isSimulated: params.isSimulated ?? Boolean(params.isSharedDemo),
          digitalVerified: paidNowMethod !== 'cash',
          confirmedById: params.actor.id,
          confirmedByName: params.actor.name,
          businessDate: issueDate,
          createdAt: now,
        };
        this.state.payments.push(upfrontPayment);
      }

      const credit: CustomerCredit = {
        id: creditId,
        creditNumber,
        billId: bill.id,
        billNumber: bill.billNumber,
        tableId: table.id,
        tableName: table.name,
        customerRef: normalizedRef,
        amountPaisa: creditAmountPaisa,
        paidUpfrontPaisa: paidNowPaisa,
        upfrontPaymentId: upfrontPayment ? upfrontPayment.id : null,
        status: 'outstanding',
        issueDate,
        dueDate,
        issuedById: params.actor.id,
        issuedByName: params.actor.name,
        billSnapshot: bill,
        settledAt: null,
        settledBusinessDate: null,
        settledById: null,
        settledByName: null,
        settledMethod: null,
        settledPaymentId: null,
        settledReceiptNumber: null,
        createdAt: now,
        updatedAt: now,
      };

      // Only the paidNowPaisa portion (if > 0) is recorded as revenue today; the credit balance counts only when collected later.
      this.state.bills.push(bill);
      this.state.credits.push(credit);
      this.closeSessionInternal(session, 'credit', params.actor);

      const result = { bill, credit, payment: upfrontPayment };
      this.state.idempotencyRecords[`credit:${params.idempotencyKey}`] = result;

      const creditRs = Math.round(credit.amountPaisa / 100);
      const paidRs = Math.round(paidNowPaisa / 100);
      const dueSuffixEn = dueDate ? ` (due ${dueDate})` : '';
      const dueSuffixNe = dueDate ? ` (${dueDate} सम्म)` : '';
      const msgEn =
        paidNowPaisa > 0
          ? `${normalizedRef} paid Rs. ${paidRs} now and owes Rs. ${creditRs} on udharo${dueSuffixEn}.`
          : `${normalizedRef} owes Rs. ${creditRs} on udharo${dueSuffixEn}.`;
      const msgNe =
        paidNowPaisa > 0
          ? `${normalizedRef} ले रु ${paidRs} तिर्नुभयो, बाँकी उधारो रु ${creditRs}${dueSuffixNe}।`
          : `${normalizedRef} को उधारो रु ${creditRs}${dueSuffixNe}।`;

      this.pushNotification(
        'credit_issued',
        paidNowPaisa > 0 ? `Partial udharo · ${creditNumber}` : `Udharo issued · ${creditNumber}`,
        paidNowPaisa > 0 ? `आंशिक उधारो · ${creditNumber}` : `उधारो जारी · ${creditNumber}`,
        msgEn,
        msgNe,
        table.id,
        table.name,
        credit.id
      );
      this.logActivity(
        params.actor,
        'credit_issued',
        'credit',
        credit.id,
        paidNowPaisa > 0
          ? `${creditNumber} issued to ${normalizedRef}: Rs. ${paidRs} paid now (${paidNowMethod}), Rs. ${creditRs} udharo`
          : `${creditNumber} issued to ${normalizedRef} for Rs. ${creditRs}`
      );
      this.emit({ type: 'credit:updated', tableId: table.id, entityId: credit.id });
      return result;
    });
  }

  public async createManualCredit(params: {
    customerName: string;
    customerPhone?: string | null;
    amountPaisa: number;
    dueDate?: string | null;
    notes?: string;
    idempotencyKey: string;
    actor: Actor;
  }): Promise<CustomerCredit> {
    return this.withLock(() => {
      this.assertAdmin(params.actor);
      const existing = this.state.idempotencyRecords[`manual-credit:${params.idempotencyKey}`] as
        | CustomerCredit
        | undefined;
      if (existing) return existing;

      const name = params.customerName.trim();
      if (name.length < 2) {
        throw new DomainError('Enter customer name (at least 2 characters).', 400, 'INVALID_CUSTOMER_NAME');
      }
      const phone = (params.customerPhone || '').trim() || null;
      if (phone && !/^[0-9+\-\s()]{5,20}$/.test(phone)) {
        throw new DomainError('Enter a valid phone number or leave it blank.', 400, 'INVALID_PHONE');
      }
      const amountPaisa = Math.round(params.amountPaisa);
      if (!Number.isInteger(amountPaisa) || amountPaisa <= 0) {
        throw new DomainError('Enter an amount greater than Rs. 0.', 400, 'INVALID_AMOUNT');
      }
      const rawDue = (params.dueDate || '').trim();
      const dueDate = rawDue.length > 0 ? rawDue : null;
      if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
        throw new DomainError('Select a valid due date or leave it blank.', 400, 'INVALID_DUE_DATE');
      }
      const notes = (params.notes || '').trim().slice(0, 180);

      this.state.counters.bill += 1;
      const billNumber = `INV-${String(this.state.counters.bill).padStart(4, '0')}`;
      this.state.counters.credit += 1;
      const creditNumber = `CRD-${String(this.state.counters.credit).padStart(4, '0')}`;
      const issueDate = this.getBusinessDate();
      const now = new Date().toISOString();
      const billId = uid('bill');
      const creditId = uid('crd');
      const itemLabel = notes || 'Manual Udharo Entry';

      const bill: Bill = {
        id: billId,
        billNumber,
        sessionId: '',
        tableId: '',
        tableName: 'Manual Entry',
        items: [
          {
            id: uid('bi'),
            productId: 'manual-udharo',
            productName: itemLabel,
            productNameNe: notes || 'म्यानुअल उधारो',
            unitPricePaisa: amountPaisa,
            quantity: 1,
            optionsLabel: '',
            lineTotalPaisa: amountPaisa,
          },
        ],
        subtotalPaisa: amountPaisa,
        discountType: 'none',
        discountValue: 0,
        discountPaisa: 0,
        serviceEnabled: false,
        serviceRateBps: 0,
        servicePaisa: 0,
        taxEnabled: false,
        vatRateBps: 0,
        vatPaisa: 0,
        grandTotalPaisa: amountPaisa,
        status: 'credit',
        issuedById: params.actor.id,
        issuedByName: params.actor.name,
        businessDate: issueDate,
        createdAt: now,
        updatedAt: now,
      };

      const credit: CustomerCredit = {
        id: creditId,
        creditNumber,
        billId,
        billNumber,
        tableId: '',
        tableName: 'Manual Entry',
        customerRef: name,
        customerPhone: phone,
        notes,
        amountPaisa,
        paidUpfrontPaisa: 0,
        upfrontPaymentId: null,
        status: 'outstanding',
        issueDate,
        dueDate,
        issuedById: params.actor.id,
        issuedByName: params.actor.name,
        billSnapshot: bill,
        settledAt: null,
        settledBusinessDate: null,
        settledById: null,
        settledByName: null,
        settledMethod: null,
        settledPaymentId: null,
        settledReceiptNumber: null,
        createdAt: now,
        updatedAt: now,
      };

      this.state.bills.push(bill);
      this.state.credits.push(credit);
      this.state.idempotencyRecords[`manual-credit:${params.idempotencyKey}`] = credit;

      const creditRs = Math.round(amountPaisa / 100);
      this.pushNotification(
        'credit_issued',
        `Manual udharo · ${creditNumber}`,
        `म्यानुअल उधारो · ${creditNumber}`,
        `${name}${phone ? ` (${phone})` : ''} owes Rs. ${creditRs}.`,
        `${name} को उधारो रु ${creditRs}।`,
        null,
        'Manual Entry',
        credit.id
      );
      this.logActivity(
        params.actor,
        'manual_credit_created',
        'credit',
        credit.id,
        `${creditNumber} created manually for ${name}${phone ? ` (${phone})` : ''} · Rs. ${creditRs}`
      );
      this.emit({ type: 'credit:updated', entityId: credit.id });
      return credit;
    });
  }

  public async settleCredit(params: {
    creditId: string;
    method: PaymentMethod;
    digitalVerified?: boolean;
    isSimulated: boolean;
    idempotencyKey: string;
    actor: Actor;
  }): Promise<{ credit: CustomerCredit; payment: Payment }> {
    return this.withLock(() => {
      this.assertAdmin(params.actor);
      const existing = this.state.idempotencyRecords[`settle-credit:${params.idempotencyKey}`] as
        | { credit: CustomerCredit; payment: Payment }
        | undefined;
      if (existing) return existing;

      const credit = this.state.credits.find((c) => c.id === params.creditId);
      if (!credit) throw new DomainError('Credit record not found.', 404);
      if (credit.status === 'paid') {
        throw new DomainError('This credit balance has already been settled.', 409, 'ALREADY_PAID');
      }
      if (params.method !== 'cash' && !params.digitalVerified) {
        throw new DomainError('Verify digital payment before collecting credit.', 400, 'VERIFY_DIGITAL');
      }

      this.state.counters.receipt += 1;
      const receiptNumber = `RCP-${String(this.state.counters.receipt).padStart(4, '0')}`;
      const settledDate = this.getBusinessDate();
      const now = new Date().toISOString();

      const payment: Payment = {
        id: uid('pay'),
        receiptNumber,
        billId: credit.billId,
        billNumber: credit.billNumber,
        sessionId: null,
        creditId: credit.id,
        tableName: credit.tableName,
        method: params.method,
        amountDuePaisa: credit.amountPaisa,
        amountReceivedPaisa: credit.amountPaisa,
        changePaisa: 0,
        isSimulated: params.isSimulated,
        digitalVerified: params.method !== 'cash',
        confirmedById: params.actor.id,
        confirmedByName: params.actor.name,
        businessDate: settledDate,
        createdAt: now,
      };

      credit.status = 'paid';
      credit.settledAt = now;
      credit.settledBusinessDate = settledDate;
      credit.settledById = params.actor.id;
      credit.settledByName = params.actor.name;
      credit.settledMethod = params.method;
      credit.settledPaymentId = payment.id;
      credit.settledReceiptNumber = receiptNumber;
      credit.updatedAt = now;

      const origBill = this.state.bills.find((b) => b.id === credit.billId);
      if (origBill) {
        origBill.status = 'paid';
        origBill.updatedAt = now;
      }

      this.state.payments.push(payment);
      const result = { credit, payment };
      this.state.idempotencyRecords[`settle-credit:${params.idempotencyKey}`] = result;

      this.pushNotification(
        'credit_collected',
        `Udharo collected · ${receiptNumber}`,
        `उधारो असुल · ${receiptNumber}`,
        `${credit.customerRef} paid Rs. ${Math.round(credit.amountPaisa / 100)} (${params.method}).`,
        `${credit.customerRef} बाट रु ${Math.round(credit.amountPaisa / 100)} प्राप्त।`,
        credit.tableId,
        credit.tableName,
        credit.id
      );
      this.logActivity(params.actor, 'credit_collected', 'credit', credit.id, `${credit.creditNumber} settled on ${settledDate} via ${params.method} (${receiptNumber})`);
      this.emit({ type: 'credit:updated', entityId: credit.id });
      this.emit({ type: 'payment:completed', entityId: payment.id });
      return result;
    });
  }

  public async advanceDemoClock(days: number, actor: Actor): Promise<{ businessDate: string; offsetDays: number }> {
    return this.withLock(() => {
      this.assertAdmin(actor);
      const nextOffset = Math.max(0, Math.min(30, (this.state.shop.demoClockOffsetDays || 0) + Math.floor(days)));
      this.state.shop.demoClockOffsetDays = nextOffset;
      this.state.shop.updatedAt = new Date().toISOString();
      this.emit({ type: 'settings:updated' });
      return { businessDate: this.getBusinessDate(), offsetDays: nextOffset };
    });
  }

  // ==================== TABLES, MENU, STAFF, SETTINGS ====================

  public async createTable(data: { name?: string; seats: number }, actor: Actor): Promise<RestaurantTable> {
    return this.withLock(() => {
      this.assertAdmin(actor);
      const maxCode = this.state.tables.reduce((max, t) => Math.max(max, parseInt(t.code, 10) || 0), 0);
      const nextNum = maxCode + 1;
      const code = String(nextNum).padStart(2, '0');
      const now = new Date().toISOString();
      const name = data.name?.trim() || `Table ${code}`;
      const table: RestaurantTable = {
        id: `table-${code}-${crypto.randomBytes(2).toString('hex')}`,
        code,
        name,
        nameNe: `टेबल ${toNepaliDigits(code)}`,
        seats: Math.max(1, Math.min(20, Math.floor(data.seats || 4))),
        lifecycleStatus: 'active',
        qrToken: `cg-t${code}-${generateSecureToken(12)}`,
        qrTokenVersion: 1,
        activeSessionId: null,
        createdAt: now,
        updatedAt: now,
      };
      this.state.tables.push(table);
      this.logActivity(actor, 'table_created', 'table', table.id, `Added ${table.name} (${table.seats} seats)`);
      this.emit({ type: 'table:updated', tableId: table.id });
      return table;
    });
  }

  public async updateTable(
    tableId: string,
    patch: { name?: string; nameNe?: string; seats?: number; lifecycleStatus?: RestaurantTable['lifecycleStatus'] },
    actor: Actor
  ): Promise<RestaurantTable> {
    return this.withLock(() => {
      this.assertAdmin(actor);
      const table = this.state.tables.find((t) => t.id === tableId);
      if (!table) throw new DomainError('Table not found.', 404);
      if (patch.lifecycleStatus && patch.lifecycleStatus !== 'active' && table.activeSessionId) {
        throw new DomainError('Close or transfer the active visit before disabling or archiving this table.', 409);
      }
      if (patch.name) table.name = patch.name.trim();
      if (patch.nameNe) table.nameNe = patch.nameNe.trim();
      if (typeof patch.seats === 'number') table.seats = Math.max(1, Math.min(20, Math.floor(patch.seats)));
      if (patch.lifecycleStatus) table.lifecycleStatus = patch.lifecycleStatus;
      table.updatedAt = new Date().toISOString();
      this.logActivity(actor, 'table_updated', 'table', table.id, `Updated ${table.name}`);
      this.emit({ type: 'table:updated', tableId: table.id });
      return table;
    });
  }

  public async rotateTableQr(tableId: string, actor: Actor): Promise<RestaurantTable> {
    return this.withLock(() => {
      this.assertAdmin(actor);
      const table = this.state.tables.find((t) => t.id === tableId);
      if (!table) throw new DomainError('Table not found.', 404);
      const now = new Date().toISOString();
      table.qrToken = `cg-t${table.code}-${generateSecureToken(12)}`;
      table.qrTokenVersion += 1;
      table.updatedAt = now;
      // Revoke existing guest sessions using the old QR
      for (const g of this.state.guestSessions) {
        if (g.tableId === table.id && !g.revokedAt) {
          g.revokedAt = now;
        }
      }
      this.logActivity(actor, 'qr_rotated', 'table', table.id, `Rotated QR for ${table.name} (v${table.qrTokenVersion})`);
      this.emit({ type: 'table:updated', tableId: table.id });
      return table;
    });
  }

  public async openOrCloseEmptyVisit(tableId: string, action: 'open' | 'close', actor: Actor): Promise<TableSession | null> {
    return this.withLock(() => {
      this.assertAdmin(actor);
      const table = this.state.tables.find((t) => t.id === tableId);
      if (!table) throw new DomainError('Table not found.', 404);
      if (action === 'open') {
        const session = this.getOrCreateActiveSession(table);
        this.emit({ type: 'table:updated', tableId: table.id });
        return session;
      }
      if (!table.activeSessionId) return null;
      const session = this.state.sessions.find((s) => s.id === table.activeSessionId);
      if (!session) return null;
      const validOrders = this.state.orders.filter((o) => o.sessionId === session.id && o.status !== 'cancelled');
      if (validOrders.length > 0) {
        throw new DomainError('Cannot close visit with active orders. Bill or cancel them first.', 409);
      }
      this.closeSessionInternal(session, 'empty_closed', actor);
      this.logActivity(actor, 'empty_visit_closed', 'table', table.id, `Closed empty visit on ${table.name}`);
      this.emit({ type: 'table:updated', tableId: table.id });
      return session;
    });
  }

  public async upsertProduct(
    data: Partial<Product> & { name: string; categoryId: string; priceRs?: number },
    actor: Actor
  ): Promise<Product> {
    return this.withLock(() => {
      this.assertAdmin(actor);
      const now = new Date().toISOString();
      if (data.id) {
        const existing = this.state.products.find((p) => p.id === data.id);
        if (!existing) throw new DomainError('Product not found.', 404);
        existing.name = data.name.trim();
        existing.nameNe = (data.nameNe || existing.nameNe).trim();
        existing.categoryId = data.categoryId;
        existing.description = (data.description ?? existing.description).trim();
        existing.descriptionNe = (data.descriptionNe ?? existing.descriptionNe).trim();
        if (typeof data.priceRs === 'number') existing.pricePaisa = rupeesToPaisa(data.priceRs);
        if (typeof data.pricePaisa === 'number') existing.pricePaisa = Math.round(data.pricePaisa);
        if (typeof data.isAvailable === 'boolean') existing.isAvailable = data.isAvailable;
        if (typeof data.isFeatured === 'boolean') existing.isFeatured = data.isFeatured;
        if (typeof data.isArchived === 'boolean') existing.isArchived = data.isArchived;
        if (data.imageUrl !== undefined) existing.imageUrl = data.imageUrl;
        existing.updatedAt = now;
        this.logActivity(actor, 'product_updated', 'product', existing.id, `Updated ${existing.name}`);
        this.emit({ type: 'menu:updated', entityId: existing.id });
        return existing;
      }

      const product: Product = {
        id: uid('prod'),
        categoryId: data.categoryId,
        name: data.name.trim(),
        nameNe: (data.nameNe || data.name).trim(),
        description: (data.description || '').trim(),
        descriptionNe: (data.descriptionNe || '').trim(),
        pricePaisa: typeof data.priceRs === 'number' ? rupeesToPaisa(data.priceRs) : Math.round(data.pricePaisa || 0),
        imageUrl: data.imageUrl || null,
        visualKey: data.visualKey || 'milk_tea',
        isAvailable: data.isAvailable ?? true,
        isFeatured: data.isFeatured ?? false,
        isArchived: false,
        sortOrder: this.state.products.length + 1,
        supportsTeaOptions: data.supportsTeaOptions ?? false,
        supportsSugarOptions: data.supportsSugarOptions ?? true,
        createdAt: now,
        updatedAt: now,
      };
      this.state.products.push(product);
      this.logActivity(actor, 'product_created', 'product', product.id, `Created ${product.name}`);
      this.emit({ type: 'menu:updated', entityId: product.id });
      return product;
    });
  }

  public async upsertCategory(data: Partial<Category> & { name: string }, actor: Actor): Promise<Category> {
    return this.withLock(() => {
      this.assertAdmin(actor);
      const now = new Date().toISOString();
      if (data.id) {
        const cat = this.state.categories.find((c) => c.id === data.id);
        if (!cat) throw new DomainError('Category not found.', 404);
        cat.name = data.name.trim();
        if (data.nameNe !== undefined) cat.nameNe = data.nameNe.trim();
        if (typeof data.sortOrder === 'number') cat.sortOrder = data.sortOrder;
        if (typeof data.isActive === 'boolean') cat.isActive = data.isActive;
        if (typeof data.isArchived === 'boolean') cat.isArchived = data.isArchived;
        cat.updatedAt = now;
        this.emit({ type: 'menu:updated', entityId: cat.id });
        return cat;
      }
      const cat: Category = {
        id: uid('cat'),
        name: data.name.trim(),
        nameNe: (data.nameNe || data.name).trim(),
        sortOrder: data.sortOrder ?? this.state.categories.length + 1,
        isActive: true,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
      };
      this.state.categories.push(cat);
      this.emit({ type: 'menu:updated', entityId: cat.id });
      return cat;
    });
  }

  public async updateSettings(patch: Partial<ShopSettings>, actor: Actor): Promise<ShopSettings> {
    return this.withLock(() => {
      this.assertAdmin(actor);
      this.state.shop = {
        ...this.state.shop,
        ...patch,
        currency: 'NPR',
        updatedAt: new Date().toISOString(),
      };
      this.logActivity(actor, 'settings_updated', 'shop', 'chiya-godam', 'Updated shop settings');
      this.emit({ type: 'settings:updated' });
      return this.state.shop;
    });
  }

  public async markNotificationsRead(actor: Actor, id?: string): Promise<void> {
    return this.withLock(() => {
      this.assertStaff(actor);
      for (const n of this.state.notifications) {
        if (!id || n.id === id) n.isRead = true;
      }
      this.emit({ type: 'snapshot:refresh' });
    });
  }

  public async upsertStaff(
    data: { id?: string; username: string; displayName: string; role: 'admin' | 'waiter'; isActive: boolean },
    actor: Actor
  ): Promise<Profile> {
    return this.withLock(() => {
      this.assertAdmin(actor);
      const now = new Date().toISOString();
      if (data.id) {
        const prof = this.state.staffProfiles.find((p) => p.id === data.id);
        if (!prof) throw new DomainError('Staff member not found.', 404);
        prof.displayName = data.displayName.trim();
        prof.role = data.role;
        prof.isActive = data.isActive;
        prof.updatedAt = now;
        this.emit({ type: 'staff:updated', entityId: prof.id });
        return prof;
      }
      const cleanUser = data.username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
      if (cleanUser.length < 3) throw new DomainError('Username must be at least 3 characters.', 400);
      if (this.state.staffProfiles.some((p) => p.username === cleanUser)) {
        throw new DomainError('Username is already in use.', 409);
      }
      const prof: Profile = {
        id: uid('staff'),
        username: cleanUser,
        displayName: data.displayName.trim(),
        role: data.role,
        isActive: data.isActive,
        isDemoSample: true,
        createdAt: now,
        updatedAt: now,
      };
      this.state.staffProfiles.push(prof);
      this.logActivity(actor, 'staff_created', 'staff', prof.id, `Added ${prof.displayName} (${prof.role})`);
      this.emit({ type: 'staff:updated', entityId: prof.id });
      return prof;
    });
  }

  public getDefaultDueDate(days = 3): string {
    return addDaysToDateKey(this.getBusinessDate(), days);
  }
}
