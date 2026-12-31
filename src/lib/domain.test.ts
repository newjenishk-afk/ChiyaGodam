import test from 'node:test';
import { extractTableTokenFromQr } from './qrScanner';
import assert from 'node:assert/strict';
import {
  calculateBillTotals,
  calculateChange,
  formatNPR,
  mergeCartItem,
  calculateCartSubtotalPaisa,
  rupeesToPaisa,
} from './money';
import { getKathmanduDateKey, addDaysToDateKey, isCreditOverdue } from './dates';
import { canTransitionOrderStatus } from './i18n';

test('money conversion and formatting use integer paisa', () => {
  assert.equal(rupeesToPaisa(30), 3000);
  assert.equal(rupeesToPaisa('120.50'), 12050);
  assert.equal(formatNPR(36000), 'Rs. 360');
  assert.equal(formatNPR(32450), 'Rs. 324.50');
  assert.equal(formatNPR(7600), 'Rs. 76');
});

test('acceptance test 5: 10% discount on Rs. 360 with tax and service off yields Rs. 324 due and Rs. 76 change for Rs. 400', () => {
  const bill = calculateBillTotals({
    subtotalPaisa: 36000,
    discountType: 'percent',
    discountValue: 1000, // 10% = 1000 bps
    serviceEnabled: false,
    serviceRateBps: 1000,
    taxEnabled: false,
    vatRateBps: 1300,
  });
  assert.equal(bill.discountPaisa, 3600);
  assert.equal(bill.discountedSubtotalPaisa, 32400);
  assert.equal(bill.servicePaisa, 0);
  assert.equal(bill.vatPaisa, 0);
  assert.equal(bill.grandTotalPaisa, 32400);
  assert.equal(calculateChange(bill.grandTotalPaisa, 40000), 7600);
});

test('service charge and VAT compute on discounted subtotal + service with nearest-paisa rounding', () => {
  const bill = calculateBillTotals({
    subtotalPaisa: 10000,
    discountType: 'fixed',
    discountValue: 1000, // Rs. 10 off -> Rs. 90
    serviceEnabled: true,
    serviceRateBps: 1000, // 10% of 90 = Rs. 9 -> Rs. 99
    taxEnabled: true,
    vatRateBps: 1300, // 13% of 99 = Rs. 12.87 -> Rs. 111.87
  });
  assert.equal(bill.discountedSubtotalPaisa, 9000);
  assert.equal(bill.servicePaisa, 900);
  assert.equal(bill.vatPaisa, 1287);
  assert.equal(bill.grandTotalPaisa, 11187);
});

test('excessive discount and insufficient payment are rejected', () => {
  assert.throws(() =>
    calculateBillTotals({
      subtotalPaisa: 10000,
      discountType: 'fixed',
      discountValue: 12000,
      serviceEnabled: false,
      serviceRateBps: 0,
      taxEnabled: false,
      vatRateBps: 0,
    })
  );
  assert.throws(() => calculateChange(32400, 30000));
});

test('cart merges only identical product, options, and notes', () => {
  const optNormal = [{ groupId: 'sugar', optionId: 'sugar_normal', label: 'Normal sugar', labelNe: 'सामान्य चिनी', priceDeltaPaisa: 0 }];
  const optNo = [{ groupId: 'sugar', optionId: 'sugar_none', label: 'No sugar', labelNe: 'चिनी बिना', priceDeltaPaisa: 0 }];

  let cart = mergeCartItem([], {
    productId: 'milk-tea',
    productName: 'Milk Tea',
    productNameNe: 'दूध चिया',
    unitPricePaisa: 3000,
    quantity: 2,
    options: optNormal,
    optionsTotalPaisa: 0,
    notes: '',
    imageUrl: null,
    visualKey: 'milk_tea',
  });
  cart = mergeCartItem(cart, {
    productId: 'milk-tea',
    productName: 'Milk Tea',
    productNameNe: 'दूध चिया',
    unitPricePaisa: 3000,
    quantity: 2,
    options: optNormal,
    optionsTotalPaisa: 0,
    notes: '',
    imageUrl: null,
    visualKey: 'milk_tea',
  });
  cart = mergeCartItem(cart, {
    productId: 'milk-tea',
    productName: 'Milk Tea',
    productNameNe: 'दूध चिया',
    unitPricePaisa: 3000,
    quantity: 1,
    options: optNo,
    optionsTotalPaisa: 0,
    notes: '',
    imageUrl: null,
    visualKey: 'milk_tea',
  });
  assert.equal(cart.length, 2);
  assert.equal(cart[0].quantity, 4);
  assert.equal(cart[1].quantity, 1);
  assert.equal(calculateCartSubtotalPaisa(cart), 15000);
});

test('Asia/Kathmandu business date boundary and credit overdue detection', () => {
  // 2026-12-30T19:00:00Z is 2026-12-31 00:45 in Asia/Kathmandu (+05:45)
  assert.equal(getKathmanduDateKey('2026-12-30T19:00:00Z'), '2026-12-31');
  const issue = '2026-12-30';
  const due = addDaysToDateKey(issue, 3);
  assert.equal(due, '2027-01-02');
  assert.equal(isCreditOverdue(due, '2027-01-02', 'outstanding'), false);
  assert.equal(isCreditOverdue(due, '2027-01-03', 'outstanding'), true);
  assert.equal(isCreditOverdue(due, '2027-01-03', 'paid'), false);
  assert.equal(isCreditOverdue(null, '2027-01-03', 'outstanding'), false);
  assert.equal(isCreditOverdue('', '2027-01-03', 'outstanding'), false);
});

test('order status workflow requires acceptance and prevents reverting served orders', () => {
  assert.equal(canTransitionOrderStatus('pending', 'accepted'), true);
  assert.equal(canTransitionOrderStatus('pending', 'preparing'), false);
  assert.equal(canTransitionOrderStatus('accepted', 'preparing'), true);
  assert.equal(canTransitionOrderStatus('preparing', 'ready'), true);
  assert.equal(canTransitionOrderStatus('ready', 'served'), true);
  assert.equal(canTransitionOrderStatus('served', 'cancelled'), false);
  assert.equal(canTransitionOrderStatus('cancelled', 'accepted'), false);
});

test('extractTableTokenFromQr parses valid table QR URLs and rejects unrelated codes', () => {
  assert.equal(extractTableTokenFromQr('https://chiyagodam.workers.dev/t/abc123def456'), 'abc123def456');
  assert.equal(extractTableTokenFromQr('https://chiyagodam.com.np/t/tbl_01_token99/?ref=qr#top'), 'tbl_01_token99');
  assert.equal(extractTableTokenFromQr('/t/local-token-888'), 'local-token-888');
  assert.equal(extractTableTokenFromQr('t/no-leading-slash-77'), 'no-leading-slash-77');
  assert.equal(extractTableTokenFromQr('https://example.com/other/path'), null);
  assert.equal(extractTableTokenFromQr('https://example.com/t/short'), null);
  assert.equal(extractTableTokenFromQr('not a url at all'), null);
  assert.equal(extractTableTokenFromQr(''), null);
});

