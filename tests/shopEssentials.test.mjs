// 실행: node --experimental-strip-types --test tests/shopEssentials.test.mjs
// 자재 편집샵 필수 기본기 6가지 (2027-01-02 · 0043) — 앱 순수 로직 + 화면 연결 확인
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  SHOP_SHIPPING_DEFAULT,
  parseShopCatalog,
  parseShopShipping,
  shopShippingHint,
  shopShippingSummary,
} from '../src/domain/shopCatalog.ts';
import {
  SHOP_RECEIPT_EMPTY,
  SHOP_RECEIPT_OPTIONS,
  shopBizNoDigits,
  shopCashIdentifyDigits,
  shopReceiptPayload,
  shopReceiptSummary,
  validateShopReceiptForm,
} from '../src/domain/shopReceipt.ts';
import { shopOrderPayload, SHOP_ORDER_FORM_EMPTY } from '../src/domain/shopCart.ts';
import {
  parseShopOrders,
  shopOrderAmount,
  shopOrderFromApi,
  shopOrderFromSubmitResponse,
  shopOrderShippingText,
  shopOrderTrackingText,
  upsertShopOrder,
} from '../src/domain/shopOrders.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('배송비 설정 파싱 — 기본값 3,000원 · 100,000원 이상 무료배송 · 망가진 값은 기본값', () => {
  assert.deepEqual(SHOP_SHIPPING_DEFAULT, { shippingFeeKrw: 3000, freeShippingThresholdKrw: 100000 });
  assert.deepEqual(parseShopShipping({ shippingFeeKrw: 5000, freeShippingThresholdKrw: 60000 }), {
    shippingFeeKrw: 5000,
    freeShippingThresholdKrw: 60000,
  });
  assert.deepEqual(parseShopShipping(null), SHOP_SHIPPING_DEFAULT);
  assert.deepEqual(parseShopShipping({ shippingFeeKrw: -1, freeShippingThresholdKrw: 'abc' }), SHOP_SHIPPING_DEFAULT);
  assert.deepEqual(parseShopShipping({ shippingFeeKrw: 0, freeShippingThresholdKrw: 0 }), {
    shippingFeeKrw: 0,
    freeShippingThresholdKrw: 0,
  });
});

test('배송비 계산 — 서버와 같은 규칙 (기준 미만 배송비 · 기준 이상 무료 · 배송비 0/기준 0)', () => {
  // 48,000원 → 배송비 3,000 · 총 51,000
  const a = shopShippingSummary(48000);
  assert.equal(a.shippingFeeKrw, 3000);
  assert.equal(a.totalKrw, 51000);
  assert.equal(a.isFreeShipping, false);
  assert.equal(a.freeShippingRemainingKrw, 52000);
  assert.equal(shopShippingHint(a), '무료배송까지 52,000원');
  // 경계값 — 정확히 100,000원이면 무료
  const b = shopShippingSummary(100000);
  assert.equal(b.shippingFeeKrw, 0);
  assert.equal(b.totalKrw, 100000);
  assert.equal(b.isFreeShipping, true);
  assert.equal(b.freeShippingRemainingKrw, 0);
  assert.equal(shopShippingHint(b), '무료배송');
  // 99,999원은 아직 배송비
  assert.equal(shopShippingSummary(99999).shippingFeeKrw, 3000);
  // 관리자 설정 — 배송비 5,000 · 60,000 이상 무료
  assert.equal(shopShippingSummary(9800, { shippingFeeKrw: 5000, freeShippingThresholdKrw: 60000 }).totalKrw, 14800);
  assert.equal(shopShippingSummary(60000, { shippingFeeKrw: 5000, freeShippingThresholdKrw: 60000 }).shippingFeeKrw, 0);
  // 배송비 0원 = 배송비 없음
  assert.equal(shopShippingSummary(9800, { shippingFeeKrw: 0, freeShippingThresholdKrw: 100000 }).shippingFeeKrw, 0);
  // 무료배송 기준 0 = 기준 없음(항상 배송비)
  const noThr = shopShippingSummary(500000, { shippingFeeKrw: 3000, freeShippingThresholdKrw: 0 });
  assert.equal(noThr.shippingFeeKrw, 3000);
  assert.equal(noThr.freeShippingRemainingKrw, 0);
  assert.equal(shopShippingHint(noThr), '');
});

test('증빙 — 세금계산서(사업자번호 10자리 · 상호 · 이메일) 검증', () => {
  assert.deepEqual(
    SHOP_RECEIPT_OPTIONS.map((o) => o.label),
    ['신청 안 함', '세금계산서', '현금영수증'],
  );
  assert.equal(validateShopReceiptForm(SHOP_RECEIPT_EMPTY).ok, true);
  const ok = validateShopReceiptForm({ type: 'tax_invoice', bizNo: '123-45-67890', bizName: '수공간', email: 'tax@laim.co.kr' });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.bizNo, '1234567890');
  assert.equal(validateShopReceiptForm({ type: 'tax_invoice', bizNo: '12345', bizName: '수공간', email: 'tax@laim.co.kr' }).errors.bizNo.length > 0, true);
  assert.equal(validateShopReceiptForm({ type: 'tax_invoice', bizNo: '1234567890', bizName: '', email: 'tax@laim.co.kr' }).errors.bizName.length > 0, true);
  assert.equal(validateShopReceiptForm({ type: 'tax_invoice', bizNo: '1234567890', bizName: '수공간', email: 'nope' }).errors.email.length > 0, true);
  assert.equal(shopBizNoDigits('12a3-4567 890'), '1234567890');
  assert.equal(shopCashIdentifyDigits('010-9497-8540'), '01094978540');
});

test('증빙 — 현금영수증(휴대폰 또는 사업자번호 · 소득공제/지출증빙) 검증과 본문', () => {
  const phone = validateShopReceiptForm({ type: 'cash_receipt', cashIdentify: '010-9497-8540', cashUsage: 'income' });
  assert.equal(phone.ok, true);
  assert.equal(phone.value.cashIdentify, '01094978540');
  const biz = validateShopReceiptForm({ type: 'cash_receipt', cashIdentify: '1234567890', cashUsage: 'expense' });
  assert.equal(biz.ok, true, '사업자등록번호 10자리도 현금영수증 번호');
  assert.equal(validateShopReceiptForm({ type: 'cash_receipt', cashIdentify: '123', cashUsage: 'income' }).errors.cashIdentify.length > 0, true);
  assert.equal(validateShopReceiptForm({ type: 'cash_receipt', cashIdentify: '01094978540', cashUsage: '' }).errors.cashUsage.length > 0, true);
  assert.equal(validateShopReceiptForm({ type: 'cash_receipt', cashIdentify: '01094978540', cashUsage: 'other' }).ok, false);

  assert.deepEqual(shopReceiptPayload(SHOP_RECEIPT_EMPTY), { type: 'none' });
  assert.deepEqual(shopReceiptPayload({ type: 'tax_invoice', bizNo: '1234567890', bizName: '수공간', email: 'tax@laim.co.kr' }), {
    type: 'tax_invoice',
    bizNo: '1234567890',
    bizName: '수공간',
    email: 'tax@laim.co.kr',
  });
  assert.deepEqual(shopReceiptPayload({ type: 'cash_receipt', cashIdentify: '01094978540', cashUsage: 'expense' }), {
    type: 'cash_receipt',
    cashIdentify: '01094978540',
    cashUsage: 'expense',
  });
  assert.equal(shopReceiptSummary({ type: 'tax_invoice', bizNo: '1234567890', bizName: '수공간', email: 'tax@laim.co.kr' }), '세금계산서 신청 · 수공간');
  assert.equal(shopReceiptSummary({ type: 'cash_receipt', cashIdentify: '01094978540', cashUsage: 'income' }), '현금영수증 신청 · 소득공제');
  assert.equal(shopReceiptSummary(SHOP_RECEIPT_EMPTY), '');
});

test('주문 본문 — 증빙은 신청할 때만 싣는다 (기존 본문 모양 유지)', () => {
  const form = { ...SHOP_ORDER_FORM_EMPTY, customerName: '강경민', phone: '010-9497-8540' };
  const lines = [{ sku: 'LM-HW-01', qty: 2 }];
  const plain = shopOrderPayload(lines, form);
  assert.equal('receipt' in plain, false);
  assert.equal('receipt' in shopOrderPayload(lines, form, null, { type: 'none' }), false);
  const withTax = shopOrderPayload(lines, form, { method: 'bank_transfer', depositorName: '' }, {
    type: 'tax_invoice', bizNo: '1234567890', bizName: '수공간', email: 'tax@laim.co.kr',
  });
  assert.deepEqual(withTax.receipt, { type: 'tax_invoice', bizNo: '1234567890', bizName: '수공간', email: 'tax@laim.co.kr' });
  assert.equal(withTax.items[0].qty, 2);
});

test('품절 — 카탈로그 파싱 isSoldOut (기본 false)', () => {
  const cat = parseShopCatalog({
    items: [
      { sku: 'LM-HW-01', name: '손잡이', refPriceKrw: 24000 },
      { sku: 'LM-HW-02', name: '손잡이 소', refPriceKrw: 9800, isSoldOut: true },
    ],
  });
  assert.equal(cat.bySku['LM-HW-01'].isSoldOut, false);
  assert.equal(cat.bySku['LM-HW-02'].isSoldOut, true);
  assert.equal(cat.items.length, 2, '품절 상품도 목록에 남는다');
});

test('주문 기록 — 상품 금액 · 배송비 · 총 결제 금액 · 배송 정보 · 상태', () => {
  const rec = shopOrderFromApi({
    orderNo: 'LM-20270102-SHPZ', createdAt: 1798860000000, status: 'shipping', statusLabel: '배송 중',
    itemCount: 2, lineCount: 1, subtotalKrw: 48000, itemsSubtotalKrw: 48000, shippingFeeKrw: 3000, totalKrw: 51000,
    carrierName: 'CJ대한통운', trackingNo: '1234-5678-9012', trackingUrl: 'https://trace.cjlogistics.com/next/tracking.html?wblNo=1234-5678-9012',
    shippedAt: 1798860100000, items: [{ name: '가구 손잡이', qty: 2 }],
  });
  assert.equal(rec.shippingFeeKrw, 3000);
  assert.equal(rec.totalKrw, 51000);
  assert.equal(shopOrderAmount(rec), 51000);
  assert.equal(shopOrderShippingText(rec), '3,000원');
  assert.equal(shopOrderTrackingText(rec), 'CJ대한통운 1234-5678-9012');
  assert.ok(rec.trackingUrl.includes('wblNo=1234-5678-9012'));
  // 무료배송 · 옛 기록(totalKrw 없음 → subtotalKrw)
  const old = shopOrderFromApi({ orderNo: 'LM-20270102-XLDZ', createdAt: 1, status: 'requested', subtotalKrw: 12000, items: [{ name: 'x', qty: 1 }] });
  assert.equal(shopOrderAmount(old), 12000);
  assert.equal(shopOrderShippingText(old), '무료');
  assert.equal(shopOrderTrackingText(old), '');
  assert.equal(old.trackingUrl, '');
  // 저장 → 다시 읽기 (값 유지)
  const [again] = parseShopOrders(JSON.stringify([rec]));
  assert.equal(again.totalKrw, 51000);
  assert.equal(again.carrierName, 'CJ대한통운');
  assert.equal(again.trackingNo, '1234-5678-9012');
  // 접수 응답 — summary 의 금액 · 배송비
  const submitted = shopOrderFromSubmitResponse({
    orderNo: 'LM-20270102-NEWZ', createdAt: 5, status: 'requested', statusLabel: '접수됨',
    summary: { items: [{ name: '손잡이', qty: 2 }], itemCount: 2, lineCount: 1, subtotalKrw: 48000, itemsSubtotalKrw: 48000, shippingFeeKrw: 3000, totalKrw: 51000 },
  });
  assert.equal(submitted.shippingFeeKrw, 3000);
  assert.equal(submitted.totalKrw, 51000);
  // 새로 고침해도 기기에만 있는 휴대폰 번호 유지
  const merged = upsertShopOrder([{ ...rec, phone: '01094978540' }], rec);
  assert.equal(merged[0].phone, '01094978540');
});

test('소스 — 앱 화면에 배송비·증빙·품절·배송조회·주문번호 조회가 붙어 있다', () => {
  const cart = read('src/components/ShopCartSheet.tsx');
  for (const s of [
    '상품 금액', '배송비', '총 결제 금액', '무료', 'shop-receipt-box', '증빙 (세금계산서 · 현금영수증)',
    'shop-receipt-bizno', 'shop-receipt-bizname', 'shop-receipt-email', 'shop-receipt-cash', 'shop-receipt-tax',
    '현금영수증 용도', 'shop-cart-totals', 'shop-form-total', 'shop-done-totals', '품절된 품목이에요',
    'shopReceiptPayload', 'shippingInfo',
  ]) assert.ok(cart.includes(s), `ShopCartSheet: ${s}`);
  const orders = read('src/components/ShopOrdersSheet.tsx');
  for (const s of [
    '상품 금액', '배송비', '총 결제 금액', 'shopOrderTrackingText', '배송 정보', '배송 조회',
    'Linking.openURL', '주문번호로 조회', 'shop-lookup-no', 'shop-lookup-phone', '주문 불러오기',
    'lookupShopOrder', 'shop-order-totals-', 'shop-order-ship-',
  ]) assert.ok(orders.includes(s), `ShopOrdersSheet: ${s}`);
  assert.ok(!orders.includes("import { StyleSheet, Text, TextInput, View } from 'react-native'"), 'Linking 포함');
  const detail = read('src/components/ShopDetailSheet.tsx');
  assert.ok(detail.includes('품절된 상품이에요') && detail.includes('shop-detail-soldout'));
  const shop = read('src/app/shop.tsx');
  // 2027-01-02 카드 최종안: 담기·북마크 버튼 없음 · 사진 위 「품절」 알약
  for (const s of ['parseShopShipping', 'shippingInfo={shippingInfo}', 'feedConfig={feedConfig}', 'shop-soldout-', 'cardSoldPillText', 'isSoldOut']) {
    assert.ok(shop.includes(s), `shop.tsx: ${s}`);
  }
  const utils = read('src/utils/shop.ts');
  assert.ok(utils.includes('lookupShopOrder') && utils.includes('apiGetShopOrder(no, digits)'));
  const client = read('src/api/client.ts');
  assert.ok(client.includes('&phone=') && client.includes('shipping?: {'));
});
