import test from 'node:test';
import assert from 'node:assert/strict';
import { ChiyaGodamStore } from './store';
import { addDaysToDateKey } from '../lib/dates';

const admin = { id: 'staff-admin-1', name: 'Bikash Shrestha', role: 'admin' as const };
const waiter = { id: 'staff-waiter-1', name: 'Sita Gurung', role: 'waiter' as const };

test('acceptance test 1 & 2: QR isolation, scan leaves table available, 4 rounds sum to Rs. 360', async () => {
  const store = new ChiyaGodamStore(null);
  const table04 = store.getStaffSnapshot(admin, 'shared-demo').tables.find((t) => t.code === '04')!;

  // Invalid token fails safely
  await assert.rejects(() => store.openGuestTableSession('invalid-token', null, 'shared-demo'));

  // Scan alone leaves table available (no active session)
  const scanA = await store.openGuestTableSession(table04.qrToken, null, 'shared-demo');
  assert.equal(scanA.table?.name, 'Table 04');
  assert.equal(scanA.table?.visitStatus, 'available');
  assert.equal(store.getStaffSnapshot(admin, 'shared-demo').tables.find((t) => t.id === table04.id)?.activeSessionId, null);

  // Guest A orders 4 Milk Teas (Rs. 120)
  const ord1 = await store.placeOrder({
    source: 'qr',
    guestSessionId: scanA.guestSession!.id,
    tableToken: table04.qrToken,
    actor: { id: scanA.guestSession!.id, name: scanA.guestSession!.guestRef, role: 'guest' },
    items: [{ productId: 'prod-milk-tea', quantity: 4, optionIds: ['sugar_normal'] }],
    idempotencyKey: 'key-round-1',
  });
  assert.equal(ord1.status, 'pending'); // Requires acceptance
  assert.equal(ord1.subtotalPaisa, 12000);

  // Duplicate retry returns same order without duplicating
  const ord1Retry = await store.placeOrder({
    source: 'qr',
    guestSessionId: scanA.guestSession!.id,
    tableToken: table04.qrToken,
    actor: { id: scanA.guestSession!.id, name: scanA.guestSession!.guestRef, role: 'guest' },
    items: [{ productId: 'prod-milk-tea', quantity: 4, optionIds: ['sugar_normal'] }],
    idempotencyKey: 'key-round-1',
  });
  assert.equal(ord1Retry.id, ord1.id);

  // Waiter adds 2 Samosa Plates (Rs. 100)
  const ord2 = await store.placeOrder({
    source: 'waiter',
    tableId: table04.id,
    actor: waiter,
    items: [{ productId: 'prod-samosa-plate', quantity: 2 }],
    idempotencyKey: 'key-round-2',
  });
  assert.equal(ord2.subtotalPaisa, 10000);

  // Guest B scans same table and orders 2 Black Teas (Rs. 40)
  const scanB = await store.openGuestTableSession(table04.qrToken, null, 'shared-demo');
  assert.notEqual(scanB.guestSession!.id, scanA.guestSession!.id);
  const ord3 = await store.placeOrder({
    source: 'qr',
    guestSessionId: scanB.guestSession!.id,
    tableToken: table04.qrToken,
    actor: { id: scanB.guestSession!.id, name: scanB.guestSession!.guestRef, role: 'guest' },
    items: [{ productId: 'prod-black-tea', quantity: 2 }],
    idempotencyKey: 'key-round-3',
  });
  assert.equal(ord3.subtotalPaisa, 4000);

  // Admin adds 1 Milk Coffee (Rs. 100)
  const ord4 = await store.placeOrder({
    source: 'admin_pos',
    tableId: table04.id,
    actor: admin,
    items: [{ productId: 'prod-milk-coffee', quantity: 1 }],
    idempotencyKey: 'key-round-4',
  });
  assert.equal(ord4.subtotalPaisa, 10000);

  // Isolation check: Guest A sees only ord1, Guest B sees only ord3
  const snapA = store.getGuestSnapshot(scanA.guestSession!.id, table04.qrToken, 'shared-demo');
  const snapB = store.getGuestSnapshot(scanB.guestSession!.id, table04.qrToken, 'shared-demo');
  assert.equal(snapA.myOrders.length, 1);
  assert.equal(snapA.myOrders[0].id, ord1.id);
  assert.equal(snapB.myOrders.length, 1);
  assert.equal(snapB.myOrders[0].id, ord3.id);

  // Both staff panels see all 4 orders summing to Rs. 360 in one visit
  const staffSnap = store.getStaffSnapshot(waiter, 'shared-demo');
  const t4Orders = staffSnap.orders.filter((o) => o.tableId === table04.id);
  assert.equal(t4Orders.length, 4);
  assert.equal(t4Orders.reduce((s, o) => s + o.subtotalPaisa, 0), 36000);

  // Serve all 4 orders, lock, apply 10% discount, settle Rs. 400 cash -> Rs. 76 change
  for (const ord of t4Orders) {
    if (ord.status === 'pending') await store.updateOrderStatus(ord.id, 'accepted', waiter);
    await store.updateOrderStatus(ord.id, 'preparing', waiter);
    await store.updateOrderStatus(ord.id, 'ready', waiter);
    await store.updateOrderStatus(ord.id, 'served', waiter);
  }
  await store.lockTableForCheckout(table04.id, admin);
  await store.setSessionDiscount(table04.id, 'percent', 1000, admin);
  const settled = await store.settleCheckout({
    tableId: table04.id,
    method: 'cash',
    amountReceivedPaisa: 40000,
    isSimulated: true,
    idempotencyKey: 'checkout-t4-1',
    actor: admin,
  });
  assert.equal(settled.bill.grandTotalPaisa, 32400);
  assert.equal(settled.payment.changePaisa, 7600);

  // Repeating checkout idempotency key returns identical result without double charge
  const settledAgain = await store.settleCheckout({
    tableId: table04.id,
    method: 'cash',
    amountReceivedPaisa: 40000,
    isSimulated: true,
    idempotencyKey: 'checkout-t4-1',
    actor: admin,
  });
  assert.equal(settledAgain.payment.id, settled.payment.id);
  assert.equal(store.getStaffSnapshot(admin, 'shared-demo').payments.length, 1);

  // Guest session is now revoked after checkout
  assert.throws(() => store.getGuestSnapshot(scanA.guestSession!.id, table04.qrToken, 'shared-demo'));
});

test('acceptance test 6: credit (udharo) releases table with zero revenue, overdue works, single settlement', async () => {
  const store = new ChiyaGodamStore(null);
  const table02 = store.getStaffSnapshot(admin, 'shared-demo').tables.find((t) => t.code === '02')!;

  const ord = await store.placeOrder({
    source: 'admin_pos',
    tableId: table02.id,
    actor: admin,
    items: [{ productId: 'prod-matka-tea', quantity: 2 }, { productId: 'prod-milk-coffee', quantity: 2 }],
    idempotencyKey: 'credit-ord-1',
  });
  assert.equal(ord.subtotalPaisa, 36000);
  await store.updateOrderStatus(ord.id, 'preparing', admin);
  await store.updateOrderStatus(ord.id, 'ready', admin);
  await store.updateOrderStatus(ord.id, 'served', admin);
  await store.lockTableForCheckout(table02.id, admin);

  const due = addDaysToDateKey(store.getBusinessDate(), 3);
  const { credit } = await store.issueCredit({
    tableId: table02.id,
    customerRef: '104',
    dueDate: due,
    idempotencyKey: 'issue-crd-1',
    actor: admin,
    isSharedDemo: true,
  });
  assert.equal(credit.customerRef, 'Guest 104');
  assert.equal(credit.status, 'outstanding');
  assert.equal(store.getStaffSnapshot(admin, 'shared-demo').tables.find((t) => t.id === table02.id)?.activeSessionId, null);
  assert.equal(store.getStaffSnapshot(admin, 'shared-demo').payments.length, 0);

  // Waiter cannot view credit or settle it
  assert.equal(store.getStaffSnapshot(waiter, 'shared-demo').credits.length, 0);
  await assert.rejects(() =>
    store.settleCredit({
      creditId: credit.id,
      method: 'cash',
      isSimulated: true,
      idempotencyKey: 'waiter-hack',
      actor: waiter,
    })
  );

  // Advance clock 4 days and settle once
  await store.advanceDemoClock(4, admin);
  const settled = await store.settleCredit({
    creditId: credit.id,
    method: 'esewa',
    digitalVerified: true,
    isSimulated: true,
    idempotencyKey: 'settle-crd-1',
    actor: admin,
  });
  assert.equal(settled.credit.status, 'paid');
  assert.equal(settled.payment.amountDuePaisa, 36000);
  assert.equal(settled.payment.businessDate, store.getBusinessDate());

  // Duplicate settlement fails
  await assert.rejects(() =>
    store.settleCredit({
      creditId: credit.id,
      method: 'cash',
      isSimulated: true,
      idempotencyKey: 'settle-crd-2',
      actor: admin,
    })
  );
});

test('adding Table 08 and rotating QR works dynamically without code changes', async () => {
  const store = new ChiyaGodamStore(null);
  const t8 = await store.createTable({ seats: 4 }, admin);
  assert.equal(t8.code, '08');
  assert.equal(t8.name, 'Table 08');
  const oldToken = t8.qrToken;
  const scan = await store.openGuestTableSession(oldToken, null, 'shared-demo');
  await store.rotateTableQr(t8.id, admin);
  assert.throws(() => store.getGuestSnapshot(scan.guestSession!.id, oldToken, 'shared-demo'));
});

test('split credit: half paid upfront and half on udharo with no due date', async () => {
  const store = new ChiyaGodamStore(null);
  const table03 = store.getStaffSnapshot(admin, 'shared-demo').tables.find((t) => t.code === '03')!;

  const ord = await store.placeOrder({
    source: 'admin_pos',
    tableId: table03.id,
    actor: admin,
    items: [{ productId: 'prod-matka-tea', quantity: 2 }, { productId: 'prod-milk-coffee', quantity: 2 }],
    idempotencyKey: 'split-ord-1',
  });
  assert.equal(ord.subtotalPaisa, 36000);
  await store.updateOrderStatus(ord.id, 'preparing', admin);
  await store.updateOrderStatus(ord.id, 'ready', admin);
  await store.updateOrderStatus(ord.id, 'served', admin);
  await store.lockTableForCheckout(table03.id, admin);

  const issued = await store.issueCredit({
    tableId: table03.id,
    customerRef: '205',
    dueDate: null,
    paidNowPaisa: 18000,
    paidNowMethod: 'cash',
    idempotencyKey: 'split-crd-1',
    actor: admin,
    isSharedDemo: true,
  });

  // Table released immediately, Rs. 180 counted today, Rs. 180 remaining udharo, no dueDate
  assert.equal(store.getStaffSnapshot(admin, 'shared-demo').tables.find((t) => t.id === table03.id)?.activeSessionId, null);
  assert.equal(issued.credit.dueDate, null);
  assert.equal(issued.credit.paidUpfrontPaisa, 18000);
  assert.equal(issued.credit.amountPaisa, 18000);
  assert.equal(issued.payment?.amountDuePaisa, 18000);
  assert.equal(store.getStaffSnapshot(admin, 'shared-demo').payments.length, 1);

  // Settle remaining Rs. 180 later
  const settled = await store.settleCredit({
    creditId: issued.credit.id,
    method: 'khalti',
    digitalVerified: true,
    isSimulated: true,
    idempotencyKey: 'split-settle-1',
    actor: admin,
  });
  assert.equal(settled.credit.status, 'paid');
  assert.equal(settled.payment.amountDuePaisa, 18000);
  const allPayments = store.getStaffSnapshot(admin, 'shared-demo').payments;
  assert.equal(allPayments.length, 2);
  assert.equal(allPayments.reduce((s, p) => s + p.amountDuePaisa, 0), 36000);
});

test('waiter and admin can edit qty, return/remove items, undo removal, and cancel mistaken orders on open visits', async () => {
  const store = new ChiyaGodamStore(null);
  const table05 = store.getStaffSnapshot(admin, 'shared-demo').tables.find((t) => t.code === '05')!;

  const ord = await store.placeOrder({
    source: 'waiter',
    tableId: table05.id,
    actor: waiter,
    items: [
      { productId: 'prod-milk-tea', quantity: 2 },
      { productId: 'prod-samosa-plate', quantity: 1 },
    ],
    idempotencyKey: 'waiter-edit-ord-1',
  });
  assert.equal(ord.subtotalPaisa, 11000);
  const teaItem = ord.items.find((i) => i.productId === 'prod-milk-tea')!;
  const samosaItem = ord.items.find((i) => i.productId === 'prod-samosa-plate')!;

  // Waiter reduces Milk Tea from 2 -> 1
  const afterReduce = await store.editOrderItem(
    ord.id,
    teaItem.id,
    { quantity: 1, reason: 'Customer returned 1 cup' },
    waiter
  );
  assert.equal(afterReduce.subtotalPaisa, 8000);

  // Waiter removes/returns Samosa Plate (isCancelled: true)
  const afterRemove = await store.editOrderItem(
    ord.id,
    samosaItem.id,
    { isCancelled: true, reason: 'Ordered by mistake' },
    waiter
  );
  assert.equal(afterRemove.subtotalPaisa, 3000);
  assert.equal(afterRemove.items.find((i) => i.id === samosaItem.id)?.isCancelled, true);

  // Waiter removes the last remaining item -> order auto-cancels with subtotal 0
  const afterRemoveAll = await store.editOrderItem(
    ord.id,
    teaItem.id,
    { isCancelled: true, reason: 'Cancelled table item' },
    waiter
  );
  assert.equal(afterRemoveAll.status, 'cancelled');
  assert.equal(afterRemoveAll.subtotalPaisa, 0);

  // Waiter undoes/restores the Milk Tea -> order auto-restores to accepted
  const afterUndo = await store.editOrderItem(
    ord.id,
    teaItem.id,
    { isCancelled: false, reason: 'Undo item removal' },
    waiter
  );
  assert.equal(afterUndo.status, 'accepted');
  assert.equal(afterUndo.subtotalPaisa, 3000);

  // Waiter can cancel an unserved order directly
  const afterCancel = await store.updateOrderStatus(ord.id, 'cancelled', waiter, 'Customer cancelled order');
  assert.equal(afterCancel.status, 'cancelled');
  assert.equal(afterCancel.subtotalPaisa, 0);

  // Waiter can restore again, then once checkout is locked, editing is blocked
  await store.editOrderItem(
    ord.id,
    teaItem.id,
    { isCancelled: false, reason: 'Re-add for checkout lock test' },
    waiter
  );
  await store.updateOrderStatus(ord.id, 'preparing', waiter);
  await store.updateOrderStatus(ord.id, 'ready', waiter);
  await store.updateOrderStatus(ord.id, 'served', waiter);
  await store.lockTableForCheckout(table05.id, admin);

  await assert.rejects(() =>
    store.editOrderItem(
      ord.id,
      teaItem.id,
      { isCancelled: true, reason: 'Should fail after lock' },
      waiter
    )
  );
});

test('admin can manually create udharo with name and phone number, waiter cannot, and it settles cleanly', async () => {
  const store = new ChiyaGodamStore(null);

  await assert.rejects(() =>
    store.createManualCredit({
      customerName: 'Ram Bahadur',
      customerPhone: '9801234567',
      amountPaisa: 25000,
      notes: '2 milk tea',
      idempotencyKey: 'waiter-manual-deny',
      actor: waiter,
    })
  );

  const created = await store.createManualCredit({
    customerName: 'Ram Bahadur',
    customerPhone: '9801234567',
    amountPaisa: 25000,
    dueDate: addDaysToDateKey(store.getBusinessDate(), 5),
    notes: '2 milk tea, 1 samosa',
    idempotencyKey: 'admin-manual-crd-1',
    actor: admin,
  });
  assert.equal(created.customerRef, 'Ram Bahadur');
  assert.equal(created.customerPhone, '9801234567');
  assert.equal(created.amountPaisa, 25000);
  assert.equal(created.tableName, 'Manual Entry');
  assert.equal(created.status, 'outstanding');

  // Idempotent retry returns same credit
  const retry = await store.createManualCredit({
    customerName: 'Ram Bahadur',
    customerPhone: '9801234567',
    amountPaisa: 25000,
    idempotencyKey: 'admin-manual-crd-1',
    actor: admin,
  });
  assert.equal(retry.id, created.id);

  // Settle manually created credit once
  const settled = await store.settleCredit({
    creditId: created.id,
    method: 'cash',
    isSimulated: true,
    idempotencyKey: 'settle-manual-1',
    actor: admin,
  });
  assert.equal(settled.credit.status, 'paid');
  assert.equal(settled.payment.amountDuePaisa, 25000);
});


