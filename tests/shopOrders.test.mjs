// 실행: node --experimental-strip-types --test tests/shopOrders.test.mjs
// 자재 편집샵 「내 주문」 로컬 기록(src/domain/shopOrders.ts) + 앱 입구(오브 퀵 메뉴 · 마이 타일) 테스트 (2027-01-02)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  SHOP_MAX_RECORDS,
  SHOP_OPEN_URL,
  SHOP_ORDERS_KEY,
  SHOP_ORDER_STATUS_LABEL,
  SHOP_RETURN_URL,
  SHOP_URL,
  isShopOrderNo,
  parseShopOrders,
  serializeShopOrders,
  shopOrderDateText,
  shopOrderFromApi,
  shopOrderFromSubmitResponse,
  shopOrderSummaryText,
  shopOrderTileSub,
  shopReturnOrderNo,
  upsertShopOrder,
  wonText,
} from '../src/domain/shopOrders.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const sampleApiOrder = {
  orderNo: 'LM-20270102-W95Y',
  createdAt: 1798819275574,
  status: 'requested',
  statusLabel: SHOP_ORDER_STATUS_LABEL,
  isSamplePrice: true,
  lineCount: 2,
  itemCount: 3,
  subtotalKrw: 69000,
  items: [
    { sku: 'LM-HW-01', brand: 'Häfele', name: '가구 손잡이 — 아키텍처 바 풀 192', unit: '개', qty: 2, unitRefPriceKrw: 24000, lineRefPriceKrw: 48000 },
    { sku: 'LM-SW-01', brand: 'JUNG', name: 'LS 990 화이트 스위치 — 1구', unit: '개', qty: 1, unitRefPriceKrw: 21000, lineRefPriceKrw: 21000 },
  ],
};

test('상수 — 저장 키 · 자재 편집샵 주소 · 앱 복귀 딥링크', () => {
  assert.equal(SHOP_ORDERS_KEY, 'laim:shop:orders:v1');
  assert.equal(SHOP_URL, 'https://laim.co.kr/shop/');
  assert.equal(SHOP_RETURN_URL, 'laim://shop-return');
  assert.equal(SHOP_OPEN_URL, 'https://laim.co.kr/shop/?return=laim%3A%2F%2Fshop-return');
  assert.equal(SHOP_ORDER_STATUS_LABEL, '접수됨 · 확정 견적 안내 예정');
});

test('shopOrderFromApi — API 요약을 앱 기록으로 (연락처 없음)', () => {
  const rec = shopOrderFromApi(sampleApiOrder);
  assert.ok(rec);
  assert.equal(rec.orderNo, 'LM-20270102-W95Y');
  assert.equal(rec.itemCount, 3);
  assert.equal(rec.lineCount, 2);
  assert.equal(rec.subtotalKrw, 69000);
  assert.equal(rec.items.length, 2);
  assert.deepEqual(rec.items[0], { brand: 'Häfele', name: '가구 손잡이 — 아키텍처 바 풀 192', qty: 2, sku: 'LM-HW-01' }); // 6차 — 리뷰 자격용 sku 포함
  assert.equal('phone' in rec, false);
  assert.equal('siteAddress' in rec, false);
  assert.equal(shopOrderFromApi(null), null);
  assert.equal(shopOrderFromApi({ orderNo: 'BAD' }), null);
  assert.equal(shopOrderFromApi({ orderNo: 'LM-20270102-W95Y', items: 'nope' }).items.length, 0);
});

test('shopOrderFromSubmitResponse — POST /api/shop/orders 응답에서 기록 만들기', () => {
  const rec = shopOrderFromSubmitResponse({
    ok: true,
    orderNo: 'LM-20270102-W95Y',
    createdAt: 1798819275574,
    status: 'requested',
    statusLabel: SHOP_ORDER_STATUS_LABEL,
    summary: { items: sampleApiOrder.items, itemCount: 3, lineCount: 2, subtotalKrw: 69000 },
  });
  assert.ok(rec);
  assert.equal(rec.subtotalKrw, 69000);
  assert.equal(rec.items[1].name, 'LS 990 화이트 스위치 — 1구');
  assert.equal(shopOrderFromSubmitResponse({ ok: true }), null);
});

test('shopReturnOrderNo — laim://shop-return?orderNo=LM-… 만 받는다', () => {
  assert.equal(shopReturnOrderNo('laim://shop-return?orderNo=LM-20270102-W95Y'), 'LM-20270102-W95Y');
  assert.equal(shopReturnOrderNo('laim://shop-return?foo=1&orderNo=lm-20270102-w95y'), 'LM-20270102-W95Y');
  assert.equal(shopReturnOrderNo('laim://shop-return?orderNo=LM-20270102-W95Y&x=1'), 'LM-20270102-W95Y');
  assert.equal(shopReturnOrderNo('laim://shop-return?orderNo=LM-20270102-W95Y%20'), 'LM-20270102-W95Y');
  assert.equal(shopReturnOrderNo('laim://shop-return'), null);
  assert.equal(shopReturnOrderNo('laim://shop-return?orderNo=HACK'), null);
  assert.equal(shopReturnOrderNo('https://evil.example/?orderNo=LM-20270102-W95Y'), null);
  assert.equal(shopReturnOrderNo('laim://other?orderNo=LM-20270102-W95Y'), null);
  assert.equal(shopReturnOrderNo(undefined), null);
  assert.equal(isShopOrderNo('LM-20270102-W95Y'), true);
  assert.equal(isShopOrderNo('LM-20270102-W95'), false);
});

test('parseShopOrders / serializeShopOrders — 망가진 값 · 중복 · 최신순 · 상한', () => {
  assert.deepEqual(parseShopOrders(null), []);
  assert.deepEqual(parseShopOrders('not json'), []);
  assert.deepEqual(parseShopOrders('{"a":1}'), []);
  const list = [
    { ...sampleApiOrder, orderNo: 'LM-20270101-AAAA', createdAt: 1000 },
    { ...sampleApiOrder, orderNo: 'LM-20270101-AAAA', createdAt: 1000 }, // 중복
    { orderNo: 'NOPE' },
    { ...sampleApiOrder, orderNo: 'LM-20270102-BBBB', createdAt: 3000 },
    { ...sampleApiOrder, orderNo: 'LM-20270102-CCCC', createdAt: 2000 },
  ];
  const parsed = parseShopOrders(JSON.stringify(list));
  assert.deepEqual(parsed.map((o) => o.orderNo), ['LM-20270102-BBBB', 'LM-20270102-CCCC', 'LM-20270101-AAAA']);
  const many = Array.from({ length: SHOP_MAX_RECORDS + 10 }, (_, i) => ({
    ...sampleApiOrder,
    orderNo: `LM-20270102-${String(i).padStart(4, 'A').replace(/[01IO]/g, 'A').slice(0, 4)}`,
    createdAt: 1000 + i,
  }));
  assert.ok(parseShopOrders(serializeShopOrders(many)).length <= SHOP_MAX_RECORDS);
});

test('upsertShopOrder — 새 요청은 맨 앞, 같은 주문번호는 교체(상태 새로고침)', () => {
  const a = shopOrderFromApi({ ...sampleApiOrder, orderNo: 'LM-20270101-AAAA', createdAt: 1000 });
  const b = shopOrderFromApi({ ...sampleApiOrder, orderNo: 'LM-20270102-BBBB', createdAt: 2000 });
  let list = upsertShopOrder([], a);
  list = upsertShopOrder(list, b);
  assert.deepEqual(list.map((o) => o.orderNo), ['LM-20270102-BBBB', 'LM-20270101-AAAA']);
  const bUpdated = { ...b, statusLabel: '견적 안내 완료', subtotalKrw: 12345 };
  list = upsertShopOrder(list, bUpdated);
  assert.equal(list.length, 2);
  assert.equal(list[0].subtotalKrw, 12345);
  assert.equal(list[0].statusLabel, '견적 안내 완료');
});

test('표시 문구 — 요약 · 금액 · 날짜 · 타일 부제', () => {
  const rec = shopOrderFromApi(sampleApiOrder);
  assert.equal(shopOrderSummaryText(rec), '가구 손잡이 — 아키텍처 바 풀 192 외 1종 · 수량 3개');
  assert.equal(shopOrderSummaryText({ ...rec, items: [], itemCount: 0 }), '주문/견적 요청');
  assert.equal(wonText(69000), '69,000원');
  assert.match(shopOrderDateText(1798819275574), /^\d{4}\.\d{2}\.\d{2} \d{2}:\d{2}$/);
  assert.equal(shopOrderDateText(0), '');
  assert.equal(shopOrderTileSub(0), '주문 · 견적 요청');
  assert.equal(shopOrderTileSub(3), '3건 · 견적 요청');
  assert.equal(shopOrderTileSub(-1), '주문 · 견적 요청');
});

test('오브 퀵 메뉴 — 맨 위 「자재 편집샵」 줄 · NEW 메달 · 앱 안 네이티브 /shop 으로 이동 (탭바)', () => {
  const dock = read('src/domain/orbDock.ts');
  assert.ok(dock.includes("key: 'shop'"));
  assert.ok(dock.includes("label: '자재 편집샵'"));
  assert.ok(dock.includes("route: '/shop'"));
  assert.ok(dock.indexOf("key: 'shop'") < dock.indexOf("key: 'tools'"), '자재 편집샵 줄이 맨 위');
  const menu = read('src/components/OrbQuickMenu.tsx');
  assert.ok(menu.includes('ORB_SHOP_KEY'));
  assert.ok(menu.includes('>NEW</Text>'));
  const tab = read('src/components/TabBar.tsx');
  assert.ok(tab.includes("if (key === 'shop')"));
  assert.ok(tab.includes("router.push('/shop' as never)"));
  assert.ok(!tab.includes('openShopInApp'), '앱 안 브라우저를 띄우지 않는다');
  const util = read('src/utils/shop.ts');
  assert.ok(!util.includes('expo-web-browser'), '앱 안 브라우저 없음 — 네이티브 /shop 화면');
  assert.ok(util.includes('AsyncStorage.getItem(SHOP_ORDERS_KEY)'));
  assert.ok(util.includes('apiGetShopOrder'));
  const client = read('src/api/client.ts');
  assert.ok(client.includes('apiGetShopOrder'));
  assert.ok(client.includes('/shop/orders?orderNo='));
});

test('마이 탭 「내 주문」 타일 — 내 현장·내 달력·내 지갑 같은 줄 + 시트 호스트', () => {
  const panel = read('src/components/MyPanel.tsx');
  assert.ok(panel.includes('onOpenOrders'));
  assert.ok(panel.includes('내 주문'));
  const order = ['내 현장', '내 달력', '내 지갑', '내 주문'].map((t) => panel.indexOf(`>${t}</Text>`));
  assert.ok(order.every((i) => i > 0), '네 타일 모두 있음');
  assert.ok(order[0] < order[1] && order[1] < order[2] && order[2] < order[3], '내 주문은 같은 줄 맨 끝');
  assert.ok(panel.includes('shopOrderTileSub(shopOrderCount)'));
  assert.ok(panel.includes('loadShopOrders'));
  assert.ok(panel.includes('onPress={() => onOpenOrders?.()}'));
  const my = read('src/app/(tabs)/my.tsx');
  assert.ok(my.includes('onOpenOrders={() => setShopOrdersOpen(true)}'));
  const host = read('src/components/HeaderOverlayHost.tsx');
  assert.ok(host.includes('<ShopOrdersSheet'));
  assert.ok(host.includes('onOpenOrders={() => fromSheet(() => setShopOrdersOpen(true))}'));
  const sheet = read('src/components/ShopOrdersSheet.tsx');
  assert.ok(sheet.includes('아직 요청한 주문이 없어요'));
  assert.ok(sheet.includes('자재 편집샵에서 담아 보기'));
  assert.ok(sheet.includes('refreshShopOrder'));
  assert.ok(sheet.includes('접수됨') || sheet.includes('SHOP_ORDER_STATUS_LABEL'));
  const store = read('src/store/ShopOrdersStore.ts');
  assert.ok(store.includes('setShopOrdersOpen'));
});
