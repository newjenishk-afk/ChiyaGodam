import type {
  RestaurantTable,
  TableSession,
  Order,
  WaiterRequest,
  TableVisualStatus,
} from '../types/domain';

export interface TableSummary {
  table: RestaurantTable;
  session: TableSession | null;
  visualStatus: TableVisualStatus;
  orders: Order[];
  activeOrderCount: number;
  pendingCount: number;
  readyCount: number;
  subtotalPaisa: number;
  openRequests: WaiterRequest[];
  billRequested: boolean;
  allOrdersSettled: boolean; // all served or cancelled
}

export function deriveTableSummary(
  table: RestaurantTable,
  sessions: TableSession[],
  orders: Order[],
  requests: WaiterRequest[]
): TableSummary {
  const session = table.activeSessionId
    ? sessions.find((s) => s.id === table.activeSessionId && s.status !== 'closed') || null
    : null;

  const sessionOrders = session
    ? orders.filter((o) => o.sessionId === session.id)
    : [];
  const validOrders = sessionOrders.filter((o) => o.status !== 'cancelled');
  const openRequests = requests.filter(
    (r) => r.tableId === table.id && r.status !== 'completed'
  );
  const billRequested = openRequests.some((r) => r.reason === 'request_bill');
  const pendingCount = validOrders.filter((o) => o.status === 'pending').length;
  const preparingCount = validOrders.filter((o) => o.status === 'accepted' || o.status === 'preparing').length;
  const readyCount = validOrders.filter((o) => o.status === 'ready').length;
  const subtotalPaisa = validOrders.reduce((sum, o) => sum + o.subtotalPaisa, 0);
  const allOrdersSettled =
    validOrders.length > 0 && validOrders.every((o) => o.status === 'served');

  let visualStatus: TableVisualStatus = 'available';
  if (table.lifecycleStatus === 'archived') {
    visualStatus = 'archived';
  } else if (table.lifecycleStatus === 'disabled') {
    visualStatus = 'disabled';
  } else if (session?.status === 'checkout_locked' || pendingCount > 0 || readyCount > 0) {
    visualStatus = session?.status === 'checkout_locked' ? 'bill_requested' : 'attention';
  } else if (billRequested) {
    visualStatus = 'bill_requested';
  } else if (openRequests.length > 0) {
    visualStatus = 'assistance';
  } else if (preparingCount > 0) {
    visualStatus = 'preparing';
  } else if (session) {
    visualStatus = 'occupied';
  }

  return {
    table,
    session,
    visualStatus,
    orders: sessionOrders,
    activeOrderCount: validOrders.length,
    pendingCount,
    readyCount,
    subtotalPaisa,
    openRequests,
    billRequested,
    allOrdersSettled,
  };
}
