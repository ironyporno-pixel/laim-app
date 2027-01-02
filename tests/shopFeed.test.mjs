// 실행: node --experimental-strip-types --test tests/shopFeed.test.mjs
// 자재 편집샵 피드 — 카드 배지(B안) · 정렬 · 가까운 순 위치 안내 · 최근 본 상품 · 공지/세일 설정 (2027-01-02)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  SHOP_CARD_BADGE_MAX,
  SHOP_RECENT_KEY,
  SHOP_RECENT_MAX,
  SHOP_SORTS,
  parseRecentSkus,
  parseShopFeedConfig,
  pushRecentSku,
  recentShopProducts,
  shopDistanceKm,
  shopDistanceText,
  shopNearBlockReason,
  shopProductBadges,
  shopSaleItems,
  shopSortLabel,
  shopSortOption,
  shopSortQuery,
  sortShopProducts,
} from '../src/domain/shopFeed.ts';
import { parseShopCatalog, shopBasePrice, shopStockShortage, shopUnitPrice } from '../src/domain/shopCatalog.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const product = (over = {}) => ({
  sku: 'LM-HW-01',
  category: 'hardware',
  categoryLabel: '하드웨어',
  brand: 'Häfele',
  name: '가구 손잡이',
  spec: '',
  unit: '개',
  refPriceKrw: 24000,
  leadTime: '',
  image: '',
  isSamplePrice: true,
  description: '',
  details: [],
  options: [],
  isSoldOut: false,
  listPriceKrw: 24000,
  sellingPriceKrw: 24000,
  isOnSale: false,
  discountPercent: 0,
  saleLabel: '',
  pointRate: 0,
  stock: null,
  vendorId: null,
  vendorName: null,
  ...over,
});

test('배지 B안 — 세일 N%(라임) · 적립 N% · 픽업 가능, 두 개까지 (세일 > 적립 > 픽업)', () => {
  assert.equal(SHOP_CARD_BADGE_MAX, 2);
  const sale = product({ isOnSale: true, discountPercent: 17, listPriceKrw: 48000, sellingPriceKrw: 39800 });
  assert.deepEqual(shopProductBadges(sale, true).map((b) => b.label), ['세일 17%', '픽업 가능']);
  assert.equal(shopProductBadges(sale, true)[0].kind, 'sale');
  const point = product({ pointRate: 2 });
  assert.deepEqual(shopProductBadges(point, false).map((b) => b.kind), ['point']);
  assert.deepEqual(shopProductBadges(point, true).map((b) => b.label), ['적립 2%', '픽업 가능']);
  const all = product({ isOnSale: true, discountPercent: 16, pointRate: 3 });
  assert.deepEqual(shopProductBadges(all, true).map((b) => b.kind), ['sale', 'point']);
  // 배지 없는 상품은 클린 (픽업 창고가 없으면 빈 배열)
  assert.deepEqual(shopProductBadges(product(), false), []);
  // 품절 상품은 사진 위 「품절」만 — 혜택 배지를 하나도 붙이지 않는다
  assert.deepEqual(shopProductBadges(product({ isSoldOut: true, isOnSale: true, discountPercent: 20, pointRate: 3 }), true), []);
  assert.deepEqual(shopProductBadges(null, true), []);
});

test('정렬 — 다섯 가지 (추천순 · 가까운 순 · 날짜 순 · 낮은 가격순 · 높은 가격순) + 서버 질의값', () => {
  assert.deepEqual(SHOP_SORTS.map((s) => s.label), ['추천순', '가까운 순', '날짜 순', '낮은 가격순', '높은 가격순']);
  assert.deepEqual(SHOP_SORTS.map((s) => s.key), ['recommended', 'near', 'date', 'price_asc', 'price_desc']);
  assert.equal(shopSortLabel('near'), '가까운 순');
  assert.equal(shopSortLabel('nope'), '추천순');
  assert.equal(shopSortQuery('price_desc'), 'price_desc');
  assert.equal(shopSortQuery('near'), 'near');
  assert.equal(shopSortOption('date').key, 'date');
  // 낮은/높은 가격순 — 판매 단가(세일 중이면 할인가) 기준
  const a = product({ sku: 'A', sellingPriceKrw: 30000, refPriceKrw: 30000 });
  const b = product({ sku: 'B', sellingPriceKrw: 12000, refPriceKrw: 48000, isOnSale: true, discountPercent: 75 });
  const c = product({ sku: 'C', sellingPriceKrw: 20000, refPriceKrw: 20000 });
  assert.deepEqual(sortShopProducts([a, b, c], 'price_asc').map((p) => p.sku), ['B', 'C', 'A']);
  assert.deepEqual(sortShopProducts([a, b, c], 'price_desc').map((p) => p.sku), ['A', 'C', 'B']);
  assert.deepEqual(sortShopProducts([a, b, c], 'recommended').map((p) => p.sku), ['A', 'B', 'C']);
});

test('가까운 순 — 기기 위치가 없으면 안내 · 픽업 창고 좌표가 없으면 안내 · 둘 다 있으면 통과', () => {
  assert.match(shopNearBlockReason({ hasLocation: false, pickupReady: true, pickupLat: 37.5, pickupLng: 127.0 }), /위치/);
  assert.match(shopNearBlockReason({ hasLocation: true, pickupReady: false, pickupLat: 0, pickupLng: 0 }), /픽업 창고/);
  assert.match(shopNearBlockReason({ hasLocation: true, pickupReady: true, pickupLat: 0, pickupLng: 0 }), /픽업 창고/);
  assert.equal(shopNearBlockReason({ hasLocation: true, pickupReady: true, pickupLat: 37.5, pickupLng: 127.0 }), '');
  // 거리 — 서울시청 ↔ 강남역 약 8~9km
  const km = shopDistanceKm(37.5665, 126.978, 37.4979, 127.0276);
  assert.ok(km > 7.5 && km < 9.5, `km=${km}`);
  assert.equal(shopDistanceText(0.42), '420m');
  assert.equal(shopDistanceText(3.24), '3.2km');
  assert.equal(shopDistanceText(-1), '');
});

test('최근 본 상품 — 최대 10개 · 최근 것이 앞 · 중복은 앞으로 · 카탈로그에 있는 것만', () => {
  assert.equal(SHOP_RECENT_MAX, 10);
  assert.equal(SHOP_RECENT_KEY, 'laim:shop:recent:v1');
  assert.deepEqual(parseRecentSkus(null), []);
  assert.deepEqual(parseRecentSkus('not json'), []);
  assert.deepEqual(parseRecentSkus(JSON.stringify(['lm-hw-01', 'LM-HW-01', '', 'LM-SW-02'])), ['LM-HW-01', 'LM-SW-02']);
  let list = [];
  list = pushRecentSku(list, 'A');
  list = pushRecentSku(list, 'B');
  list = pushRecentSku(list, 'A');
  assert.deepEqual(list, ['A', 'B']);
  for (let i = 0; i < 15; i += 1) list = pushRecentSku(list, `SKU-${i}`);
  assert.equal(list.length, 10);
  assert.equal(list[0], 'SKU-14');
  assert.equal(list[9], 'SKU-5');
  // 카탈로그에서 사라진 상품은 빼고, 최근 순서는 유지
  const items = [product({ sku: 'A' }), product({ sku: 'B' })];
  assert.deepEqual(recentShopProducts(items, ['X', 'B', 'A']).map((p) => p.sku), ['B', 'A']);
});

test('세일 필터 — 기간 한정 세일 중이고 품절이 아닌 상품만', () => {
  const items = [
    product({ sku: 'A', isOnSale: true, discountPercent: 10 }),
    product({ sku: 'B' }),
    product({ sku: 'C', isOnSale: true, discountPercent: 20, isSoldOut: true }),
  ];
  assert.deepEqual(shopSaleItems(items).map((p) => p.sku), ['A']);
});

test('GET /api/shop/config 피드 설정 — 공지 · 이벤트 · 대량 할인 · 추가 배송비 · 픽업 · 기본 적립률', () => {
  const cfg = parseShopFeedConfig({
    pickup: { address: '서울 송파구 잠실동 1', guide: '정문에서 전화', hours: '평일 10~18시', lat: 37.5, lng: 127.1, ready: true, slots: ['10-12', '12-14'] },
    notice: { text: '설 연휴 배송 안내', active: true },
    event: { name: '겨울 시공 특가', text: '최대 20% 할인', active: true },
    bulk: { qty: 10, percent: 5, ruleText: '10개 이상 5% 할인' },
    extraShipping: { jeju: 4000, island: 6000 },
    defaultPointRate: 1,
  });
  assert.equal(cfg.pickup.ready, true);
  assert.equal(cfg.pickup.address, '서울 송파구 잠실동 1');
  assert.deepEqual(cfg.pickup.slots, ['10-12', '12-14']);
  assert.equal(cfg.notice.active, true);
  assert.equal(cfg.event.name, '겨울 시공 특가');
  assert.equal(cfg.bulk.ruleText, '10개 이상 5% 할인');
  assert.equal(cfg.extraShipping.jeju, 4000);
  assert.equal(cfg.defaultPointRate, 1);
  // 꺼진 배너 · 빈 문구 · 주소 없는 픽업은 꺼짐으로 다듬는다
  const off = parseShopFeedConfig({ pickup: { ready: true, address: '' }, notice: { active: true, text: '' }, event: { active: true, name: '', text: '' } });
  assert.equal(off.pickup.ready, false);
  assert.equal(off.notice.active, false);
  assert.equal(off.event.active, false);
  assert.deepEqual(parseShopFeedConfig(null).pickup.ready, false);
});

test('카탈로그 — 세일·적립·재고·업체 필드를 읽고 판매 단가(할인가)로 계산한다', () => {
  const cat = parseShopCatalog({
    items: [
      {
        sku: 'LM-HW-01', brand: 'Blum', name: '언더마운트 레일', refPriceKrw: 48000,
        listPriceKrw: 48000, sellingPriceKrw: 39800, isOnSale: true, discountPercent: 17, saleLabel: '겨울 시공 특가',
        pointRate: 3, stock: 5, vendorId: 'v1', vendorName: '한성하드웨어',
      },
      { sku: 'LM-HW-02', brand: 'JUNG', name: '스위치', refPriceKrw: 21000, stock: 0 },
      { sku: 'LM-HW-03', brand: 'JUNG', name: '콘센트', refPriceKrw: 26000, pointRate: 2 },
    ],
  });
  const a = cat.bySku['LM-HW-01'];
  assert.equal(a.isOnSale, true);
  assert.equal(a.sellingPriceKrw, 39800);
  assert.equal(a.discountPercent, 17);
  assert.equal(a.saleLabel, '겨울 시공 특가');
  assert.equal(a.pointRate, 3);
  assert.equal(a.stock, 5);
  assert.equal(a.vendorId, 'v1');
  assert.equal(a.vendorName, '한성하드웨어');
  assert.equal(shopBasePrice(a), 39800);
  assert.equal(shopUnitPrice(a), 39800);
  // 재고 0 이면 품절로 본다
  assert.equal(cat.bySku['LM-HW-02'].isSoldOut, true);
  // 재고 한도 — null(무제한)은 항상 여유
  assert.deepEqual(shopStockShortage(a, 5), { ok: true, left: 5 });
  assert.deepEqual(shopStockShortage(a, 6), { ok: false, left: 5 });
  assert.deepEqual(shopStockShortage(cat.bySku['LM-HW-03'], 999), { ok: true, left: null });
  // 세일이 아니면 sellingPriceKrw 는 기준가로 돌아온다
  assert.equal(cat.bySku['LM-HW-03'].sellingPriceKrw, 26000);
  assert.equal(cat.bySku['LM-HW-03'].isOnSale, false);
});

test('소스 — 목록 카드 최종안(E 유리 카드 + B 글자 줄 배지 · + 담기/북마크 없음 · 4:5 사진 · 가격 45 높이)', () => {
  const shop = read('src/app/shop.tsx');
  for (const s of [
    'shopProductBadges', 'shop-badge-', 'cardSoldPill', 'cardWas', 'cardNow', 'cardNowSale',
    'aspectRatio: 4 / 5', 'borderRadius: 22', 'minHeight: 45', 'cardPriceBox', 'minHeight: 38',
    'adjustsFontSizeToFit', "numberOfLines={1}\n              adjustsFontSizeToFit",
    'pickupReady={pickupReady}', 'shopSortLabel(sortKey)', 'shop-sort-pill', 'ShopSortSheet',
    'shop-notice-banner', 'shop-event-banner', 'shop-sale-filter', 'shop-recent-row', 'rememberShopRecent',
  ]) assert.ok(shop.includes(s), `shop.tsx: ${s}`);
  // 카드에서 + 담기 · 북마크 버튼을 뺐다
  assert.ok(!shop.includes('addBtnText'), '+ 담기 버튼 제거');
  assert.ok(!shop.includes('cardCatText'), '카테고리 배지 제거');
  // 사진 위 배지는 품절만
  const card = shop.slice(shop.indexOf('function ProductCard'));
  assert.ok(card.indexOf('shopProductBadges') > 0);
  assert.ok(!card.includes('categoryLabel'), '카드에 카테고리 배지 없음');
});

test('소스 — 정렬 시트는 구인구직과 같은 알약(FilterChip) 스타일 · 다섯 정렬', () => {
  const sheet = read('src/components/ShopSortSheet.tsx');
  assert.ok(sheet.includes('SHOP_SORTS.map'));
  assert.ok(sheet.includes('<FilterChip'));
  assert.ok(sheet.includes('shop-sort-sheet'));
  assert.ok(sheet.includes('onChange(s.key)'));
});
