// 실행: node --experimental-strip-types --test tests/shopCheckout.test.mjs
// 자재 편집샵 주문 폼 확장 — 받는 방법 · 수령 희망일 · 픽업 시간대 · 쿠폰 · 미리보기 · 내 적립금/재입고 (2027-01-02)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  SHOP_CHECKOUT_EMPTY,
  SHOP_DELIVERY_OPTIONS,
  SHOP_PICKUP_SLOTS,
  isValidShopDate,
  normalizeShopCouponCode,
  parseShopPreview,
  shopAddDays,
  shopDateChoices,
  shopDateShortLabel,
  shopDeliveryLabel,
  shopDesiredDateError,
  shopKstToday,
  shopPickupSlotLabel,
  shopPickupSlots,
  shopPreviewPayload,
  validateShopCheckout,
} from '../src/domain/shopCheckout.ts';
import { shopOrderPayload, SHOP_ORDER_FORM_EMPTY } from '../src/domain/shopCart.ts';
import {
  parseShopPoints,
  parseShopRestockList,
  shopPointAmountText,
  shopPointTypeLabel,
  shopRestockMessage,
  SHOP_RESTOCK_LOGIN_REQUIRED,
} from '../src/domain/shopMy.ts';
import { shopOrdersFromMeApi } from '../src/domain/shopOrders.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('받는 방법 — 택배 배송 / 현장 직접 방문 픽업 · 픽업 시간대 4개', () => {
  assert.deepEqual(SHOP_DELIVERY_OPTIONS.map((o) => o.key), ['courier', 'pickup']);
  assert.equal(shopDeliveryLabel('pickup'), '현장 직접 방문 픽업');
  assert.equal(shopDeliveryLabel('courier'), '택배 배송');
  assert.equal(shopDeliveryLabel('x'), '택배 배송');
  assert.deepEqual(SHOP_PICKUP_SLOTS.map((s) => s.code), ['10-12', '12-14', '14-16', '16-18']);
  assert.equal(shopPickupSlotLabel('10-12'), '10~12시');
  assert.deepEqual(shopPickupSlots(null).map((s) => s.code), ['10-12', '12-14', '14-16', '16-18']);
  assert.deepEqual(shopPickupSlots(['12-14']), [{ code: '12-14', label: '12~14시' }]);
});

test('수령 희망일 — KST 오늘 기준 · 과거 날짜 불가 · 실제 있는 날짜만', () => {
  // 2027-01-02 00:10 KST = 2027-01-01 15:10 UTC → KST 날짜는 1/2
  assert.equal(shopKstToday(Date.UTC(2027, 0, 1, 15, 10)), '2027-01-02');
  assert.equal(shopKstToday(Date.UTC(2027, 0, 1, 14, 59)), '2027-01-01');
  assert.equal(shopAddDays('2027-01-31', 1), '2027-02-01');
  assert.equal(shopAddDays('2026-12-31', 1), '2027-01-01');
  assert.equal(isValidShopDate('2027-02-29'), false);
  assert.equal(isValidShopDate('2028-02-29'), true);
  assert.equal(isValidShopDate('2027-1-2'), false);
  assert.equal(shopDesiredDateError('', '2027-01-02'), '');
  assert.match(shopDesiredDateError('2027-01-01', '2027-01-02'), /오늘 이후/);
  assert.equal(shopDesiredDateError('2027-01-02', '2027-01-02'), '');
  assert.equal(shopDesiredDateError('2027-01-05', '2027-01-02'), '');
  assert.match(shopDesiredDateError('2027-13-40', '2027-01-02'), /날짜/);
  const choices = shopDateChoices('2027-01-02', 7);
  assert.equal(choices.length, 7);
  assert.equal(choices[0].ymd, '2027-01-02');
  assert.equal(choices[0].label, '오늘');
  assert.equal(choices[1].label, '내일');
  assert.equal(choices[2].label, '1/4 (월)');
  assert.equal(choices[6].ymd, '2027-01-08');
  assert.equal(shopDateShortLabel('2027-01-03', '2027-01-02'), '내일');
});

test('쿠폰 코드 — 공백 제거 · 대문자 · 영문/숫자/-/_ · 24자', () => {
  assert.equal(normalizeShopCouponCode('  winter10 '), 'WINTER10');
  assert.equal(normalizeShopCouponCode('sale-2027_봄!'), 'SALE-2027_');
  assert.equal(normalizeShopCouponCode(''), '');
  assert.equal(normalizeShopCouponCode(null), '');
  assert.equal(normalizeShopCouponCode('a'.repeat(40)).length, 24);
});

test('주문 폼 검사 — 픽업은 희망일·시간대 필수 · 택배는 희망일 선택 · 과거 날짜 거부', () => {
  const today = '2027-01-02';
  // 기본(택배 · 비어 있음)은 통과
  const ok = validateShopCheckout(SHOP_CHECKOUT_EMPTY, today);
  assert.equal(ok.ok, true);
  assert.equal(ok.value.deliveryType, 'courier');
  assert.equal(ok.value.pickupTime, '');
  // 픽업인데 희망일·시간대 없음
  const pick = validateShopCheckout({ deliveryType: 'pickup' }, today);
  assert.equal(pick.ok, false);
  assert.equal(pick.firstError, 'desiredDate');
  assert.match(pick.errors.desiredDate, /픽업 방문 희망일/);
  assert.match(pick.errors.pickupTime, /픽업 시간대/);
  // 픽업 — 희망일·시간대를 고르면 통과
  const pickOk = validateShopCheckout({ deliveryType: 'pickup', desiredDate: '2027-01-03', pickupTime: '14-16' }, today);
  assert.equal(pickOk.ok, true);
  assert.equal(pickOk.value.pickupTime, '14-16');
  // 픽업 시간대가 목록에 없으면 거부
  const badSlot = validateShopCheckout({ deliveryType: 'pickup', desiredDate: '2027-01-03', pickupTime: '18-20' }, today);
  assert.equal(badSlot.ok, false);
  assert.equal(badSlot.firstError, 'pickupTime');
  // 택배 — 과거 희망일은 거부, 오늘은 허용
  assert.equal(validateShopCheckout({ deliveryType: 'courier', desiredDate: '2027-01-01' }, today).ok, false);
  assert.equal(validateShopCheckout({ deliveryType: 'courier', desiredDate: '2027-01-02' }, today).ok, true);
  // 택배에 시간대가 남아 있어도 보내지 않는다
  const courier = validateShopCheckout({ deliveryType: 'courier', desiredDate: '2027-01-05', pickupTime: '10-12' }, today);
  assert.equal(courier.value.pickupTime, '');
  // 쿠폰은 대문자로 다듬는다
  assert.equal(validateShopCheckout({ couponCode: ' winter10 ' }, today).value.couponCode, 'WINTER10');
});

test('주문 본문 — 받는 방법 · 수령 희망일 · 픽업 시간대 · 쿠폰을 싣는다 (checkout 없으면 예전 모양 그대로)', () => {
  const form = { ...SHOP_ORDER_FORM_EMPTY, customerName: '강경민', phone: '010-1234-5678' };
  const lines = [{ sku: 'LM-HW-01', qty: 2 }];
  const base = shopOrderPayload(lines, form);
  assert.equal('deliveryType' in base, false);
  const pick = shopOrderPayload(lines, form, null, null, {
    deliveryType: 'pickup', desiredDate: '2027-01-03', pickupTime: '10-12', couponCode: 'winter10',
  });
  assert.equal(pick.deliveryType, 'pickup');
  assert.equal(pick.desiredDate, '2027-01-03');
  assert.equal(pick.pickupTime, '10-12');
  assert.equal(pick.couponCode, 'WINTER10');
  // 택배 — pickupTime 은 싣지 않는다
  const courier = shopOrderPayload(lines, form, null, null, { deliveryType: 'courier', desiredDate: '', pickupTime: '10-12', couponCode: '' });
  assert.equal(courier.deliveryType, 'courier');
  assert.equal('pickupTime' in courier, false);
  assert.equal('desiredDate' in courier, false);
  assert.equal('couponCode' in courier, false);
});

test('미리보기 — 응답 다듬기 · 잘못된 응답은 null · 요청 본문', () => {
  const pv = parseShopPreview({
    ok: true,
    itemsSubtotalKrw: 96000,
    bulkDiscountKrw: 4800,
    bulkRuleText: '10개 이상 5% 할인',
    couponCode: 'WINTER10',
    couponName: '겨울 10%',
    couponDiscountKrw: 9120,
    totalDiscountKrw: 13920,
    finalGoodsKrw: 82080,
    shippingFeeKrw: 3000,
    extraShippingFeeKrw: 4000,
    extraShippingRegionLabel: '제주 추가 배송비',
    totalKrw: 89080,
    isFreeShipping: false,
    freeShippingThresholdKrw: 100000,
    freeShippingRemainingKrw: 17920,
    deliveryType: 'courier',
    estimatedPoints: 820,
    pointsNote: '배송 완료 때 적립돼요.',
    lines: [{ sku: 'lm-hw-01', qty: 2, unitRefPriceKrw: 48000, lineRefPriceKrw: 96000, lineNetAmountKrw: 82080 }],
  });
  assert.equal(pv.ok, true);
  assert.equal(pv.itemsSubtotalKrw, 96000);
  assert.equal(pv.bulkDiscountKrw, 4800);
  assert.equal(pv.couponDiscountKrw, 9120);
  assert.equal(pv.extraShippingFeeKrw, 4000);
  assert.equal(pv.totalKrw, 89080);
  assert.equal(pv.estimatedPoints, 820);
  assert.equal(pv.lines[0].sku, 'LM-HW-01');
  assert.equal(parseShopPreview({ ok: false, code: 'invalid_coupon' }), null);
  assert.equal(parseShopPreview(null), null);

  const pickPayload = shopPreviewPayload(
    [{ sku: 'LM-HW-01', qty: 2, options: { finish: 'black' } }],
    { deliveryType: 'pickup', couponCode: ' winter10 ', siteAddress: '서울시 송파구' },
  );
  assert.equal(pickPayload.deliveryType, 'pickup');
  assert.equal(pickPayload.couponCode, 'WINTER10');
  // 픽업은 주소를 보내지 않는다
  assert.equal('siteAddress' in pickPayload, false);
  assert.deepEqual(pickPayload.items[0].options, { finish: 'black' });
  const courierPayload = shopPreviewPayload([{ sku: 'LM-HW-01', qty: 1 }], { deliveryType: 'courier', siteAddress: '제주시' });
  assert.equal(courierPayload.siteAddress, '제주시');
  assert.equal('couponCode' in courierPayload, false);
});

test('내 적립금 · 재입고 알림 — 응답 다듬기 · 표기', () => {
  const pts = parseShopPoints({
    balance: 1200,
    ledger: [
      { id: 2, orderNo: 'LM-20270102-ABCD', amount: 1200, type: 'earn', createdAt: 100 },
      { id: 1, orderNo: 'LM-20270101-EFGH', amount: -1200, type: 'cancel', createdAt: 50 },
    ],
  });
  assert.equal(pts.balance, 1200);
  assert.equal(pts.ledger[0].typeLabel, '적립');
  assert.equal(pts.ledger[1].typeLabel, '회수');
  assert.equal(shopPointTypeLabel('use'), '사용');
  assert.equal(shopPointAmountText(1200), '+1,200원');
  assert.equal(shopPointAmountText(-300), '-300원');
  assert.equal(shopPointAmountText(0), '0원');
  assert.deepEqual(parseShopPoints(null), { balance: 0, ledger: [] });

  const rs = parseShopRestockList({
    items: [
      { sku: 'lm-sw-01', name: '스위치', priceKrw: 21000, requestedAt: 100 },
      { sku: 'LM-SW-01', name: '중복', requestedAt: 90 },
      { sku: 'LM-LT-01', name: '조명', requestedAt: 200 },
    ],
  });
  assert.deepEqual(rs.map((r) => r.sku), ['LM-LT-01', 'LM-SW-01']);
  assert.equal(shopRestockMessage(true, '재입고되면 알려 드릴게요.'), '재입고되면 알려 드릴게요.');
  assert.match(shopRestockMessage(false), /취소/);
  assert.match(SHOP_RESTOCK_LOGIN_REQUIRED, /로그인/);
});

test('GET /api/me/shop-orders 응답 — 내 주문 목록으로 다듬는다 (받는 방법·픽업·할인·리뷰 여부)', () => {
  const list = shopOrdersFromMeApi({
    ok: true,
    orders: [
      {
        orderNo: 'LM-20270102-ABCD', createdAt: 200, status: 'completed', statusLabel: '배송 완료', itemCount: 2,
        subtotalKrw: 50000, shippingFeeKrw: 0, totalKrw: 45000, discountKrw: 5000, deliveryType: 'pickup',
        deliveryTypeLabel: '현장 직접 방문 픽업', desiredDate: '2027-01-03', pickupTime: '10-12', couponCode: 'WINTER10',
        reviewed: true,
        items: [{ sku: 'LM-HW-01', name: '손잡이', optionsText: '', qty: 2, lineRefPriceKrw: 50000, lineNetAmountKrw: 45000 }],
      },
      { orderNo: 'BAD', createdAt: 100 },
    ],
  });
  assert.equal(list.length, 1);
  const o = list[0];
  assert.equal(o.deliveryTypeLabel, '현장 직접 방문 픽업');
  assert.equal(o.desiredDate, '2027-01-03');
  assert.equal(o.pickupTime, '10-12');
  assert.equal(o.couponCode, 'WINTER10');
  assert.equal(o.discountKrw, 5000);
  assert.equal(o.reviewed, true);
  assert.equal(o.items[0].sku, 'LM-HW-01');
});

test('소스 — 주문 폼에 받는 방법·희망일·시간대·쿠폰·적립이 붙고, 내 주문에 적립금·재입고가 붙는다', () => {
  const cart = read('src/components/ShopCartSheet.tsx');
  for (const s of [
    'apiPreviewShopOrder', 'shop-delivery-box', 'shop-delivery-${opt.key}', 'shop-pickup-info',
    'shop-desired-date-chips', 'shop-pickup-time-chips', 'shop-coupon-input', 'shop-coupon-applied',
    'shop-form-bulk-discount', 'shop-form-coupon-discount', 'shop-form-extra-shipping', 'shop-form-points',
    'shop-form-stock-warn', 'validateShopCheckout', 'shopPreviewPayload', 'shopKstToday',
  ]) assert.ok(cart.includes(s), `ShopCartSheet: ${s}`);
  const orders = read('src/components/ShopOrdersSheet.tsx');
  for (const s of ['apiGetMyShopOrders', 'apiGetMyShopPoints', 'apiGetMyShopRestock', 'shop-points-balance', 'shop-restock-list', 'shopOrdersFromMeApi']) {
    assert.ok(orders.includes(s), `ShopOrdersSheet: ${s}`);
  }
  const detail = read('src/components/ShopDetailSheet.tsx');
  for (const s of ['apiShopRestock', 'shop-restock-toggle', 'apiGetMyShopRestock', '재입고 알림 받기', 'shop-review-video-soon', 'SHOP_REVIEW_VIDEO_NOTICE', 'apiGetShopVendor', 'apiShopVendorInquiry', 'shop-vendor-view', 'shop-vendor-link']) {
    assert.ok(detail.includes(s), `ShopDetailSheet: ${s}`);
  }
  const client = read('src/api/client.ts');
  for (const s of ['apiPreviewShopOrder', '/shop/coupons/preview', 'apiShopRestock', '/restock', 'apiGetMyShopOrders', '/me/shop-orders', 'apiGetMyShopPoints', '/me/shop-points', 'apiGetMyShopRestock', '/me/shop-restock', 'apiGetShopVendor', '/shop/vendor?id=', 'apiShopVendorInquiry', '/inquiry', 'apiVendorAppTicket', '/vendor/app-ticket']) {
    assert.ok(client.includes(s), `client: ${s}`);
  }
});
