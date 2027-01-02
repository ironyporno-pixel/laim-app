// 실행: node --experimental-strip-types --test tests/shopCart.test.mjs
// 자재 편집샵 앱 안 네이티브 전환(2027-01-02) —
//  · 장바구니 순수 로직(src/domain/shopCart.ts) · 카탈로그 파싱/검색(src/domain/shopCatalog.ts)
//  · 주문/견적 요청 폼 검증(서버 validateShopOrder 와 같은 규칙)
//  · 네이티브 라우트 /shop · 오브/마이 입구 · API 클라이언트 · 대비 검사 목록 소스 검사
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  SHOP_CART_KEY,
  SHOP_FORM_LIMITS,
  SHOP_MAX_LINES,
  SHOP_MAX_QTY,
  SHOP_MAX_TOTAL_QTY,
  SHOP_ORDER_FIELDS,
  SHOP_ORDER_FORM_EMPTY,
  cartAdd,
  cartClear,
  cartCount,
  cartLimitError,
  cartLineCount,
  cartRemove,
  cartSetQty,
  cartSubtotal,
  isShopEmail,
  isShopPhone,
  parseShopCart,
  serializeShopCart,
  shopOrderMemoWithPayment,
  shopOrderPayload,
  shopPaymentMemoTag,
  shopPhoneDigits,
  validateShopOrderForm,
} from '../src/domain/shopCart.ts';
import {
  SHOP_ALL_CATEGORY,
  SHOP_BANK_EMPTY_TEXT,
  SHOP_BANK_INFO,
  SHOP_BANK_PENDING_TEXT,
  SHOP_PAYMENT_NOTE,
  SHOP_PRICE_NOTICE,
  SHOP_WEB_BASE,
  filterShopProducts,
  parseShopCatalog,
  parseShopBankInfo,
  shopBankInfoReady,
  shopBankInfoText,
  shopCategoryByKey,
  shopImageUrl,
  shopUnitShort,
} from '../src/domain/shopCatalog.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const sampleCatalog = {
  ok: true,
  count: 2,
  notice: SHOP_PRICE_NOTICE,
  paymentNote: SHOP_PAYMENT_NOTE,
  version: '2027-01-02.1',
  categories: [
    {
      key: 'hardware',
      label: '하드웨어',
      en: 'HARDWARE',
      brands: 'Häfele · Blum',
      blurb: '손잡이·경첩·레일 — 가구와 문을 움직이는 모든 금속.',
      image: '/shop/img/cat-hardware.webp',
      count: 99, // 응답 숫자가 틀려도 실제 상품 수로 다시 센다
    },
    {
      key: 'lighting',
      label: '조명',
      en: 'LIGHTING',
      brands: 'Flos · Artemide',
      blurb: '빛의 모양까지 고른 디자인 조명 셀렉트.',
      image: '/shop/img/cat-lighting.webp',
      count: 1,
    },
  ],
  items: [
    {
      sku: 'LM-HW-01',
      category: 'hardware',
      categoryLabel: '하드웨어',
      brand: 'Häfele',
      name: '가구 손잡이 — 아키텍처 바 풀 192',
      spec: '브러시드 스테인리스 · 192mm · 센터 160mm',
      unit: '개',
      refPriceKrw: 24000,
      leadTime: '2~3일',
      image: '/shop/img/p-hw-01.webp',
      isSamplePrice: true,
      description: '가구 전면에 한 줄의 긴장감을 주는 브러시드 스테인리스 바 손잡이.',
      details: [
        { label: '재질', value: '브러시드 스테인리스' },
        { label: '길이', value: '192mm (센터 피치 160mm)' },
      ],
    },
    {
      sku: 'LM-LT-01',
      category: 'lighting',
      categoryLabel: '조명',
      brand: 'Flos',
      name: '펜던트 조명 — IC Lights S',
      spec: '오팔 글라스 · 브러시드 브라스 · Ø200mm',
      unit: '개',
      refPriceKrw: 1180000,
      leadTime: '7~10일',
      image: '/shop/img/p-lt-01.webp',
      isSamplePrice: true,
      description: '빛을 품은 오팔 글라스 구가 가는 황동 프레임 위에 떠 있는 아이코닉 펜던트.',
      details: [{ label: '글라스', value: '오팔 화이트' }],
    },
  ],
};

/* ───────────── 카탈로그 ───────────── */

test('카탈로그 상수 — 기준 주소 · 문구', () => {
  assert.equal(SHOP_WEB_BASE, 'https://laim.co.kr');
  assert.equal(SHOP_ALL_CATEGORY, 'all');
  assert.equal(SHOP_PRICE_NOTICE, '참고가(예시) 기준 · 확정 견적 별도 안내');
  assert.ok(SHOP_PAYMENT_NOTE.includes('온라인 결제는 받지 않습니다'));
});

test('parseShopCatalog — API 응답을 앱 카탈로그로 (카테고리 개수 재계산 · bySku · 기본 문구)', () => {
  const c = parseShopCatalog(sampleCatalog);
  assert.equal(c.items.length, 2);
  assert.equal(c.categories.length, 2);
  assert.equal(c.categories[0].count, 1, '하드웨어 1종 — 응답의 99 를 믿지 않는다');
  assert.equal(c.categories[1].count, 1);
  assert.equal(c.bySku['LM-HW-01'].refPriceKrw, 24000);
  assert.equal(c.bySku['LM-HW-01'].details.length, 2);
  assert.equal(c.bySku['LM-LT-01'].name, '펜던트 조명 — IC Lights S');
  assert.equal(c.notice, SHOP_PRICE_NOTICE);
  assert.equal(c.paymentNote, SHOP_PAYMENT_NOTE);
  assert.equal(c.version, '2027-01-02.1');
});

test('parseShopCatalog — 깨진 응답 · 중복 sku · 빈 값은 조용히 버리고 기본값으로 채운다', () => {
  const empty = parseShopCatalog(null);
  assert.deepEqual(empty.items, []);
  assert.deepEqual(empty.categories, []);
  assert.deepEqual(empty.bySku, {});
  assert.equal(empty.notice, SHOP_PRICE_NOTICE);
  assert.equal(empty.paymentNote, SHOP_PAYMENT_NOTE);
  assert.deepEqual(parseShopCatalog('nope').items, []);
  assert.deepEqual(parseShopCatalog([]).items, []);

  const dirty = parseShopCatalog({
    items: [
      { sku: 'lm-hw-01', category: 'hardware', name: '손잡이', refPriceKrw: '24000', details: [{ label: '재질', value: '스테인리스' }, { label: '', value: 'x' }, null] },
      { sku: 'LM-HW-01', name: '중복 sku' }, // 같은 sku — 버린다
      { sku: '', name: 'sku 없음' },
      { sku: 'LM-X', name: '' },
      null,
    ],
    categories: [
      { key: 'hardware', label: '하드웨어' },
      { key: 'hardware', label: '중복' },
      { key: '' },
    ],
  });
  assert.equal(dirty.items.length, 1);
  assert.equal(dirty.items[0].sku, 'LM-HW-01');
  assert.equal(dirty.items[0].refPriceKrw, 24000);
  assert.equal(dirty.items[0].isSamplePrice, true);
  assert.equal(dirty.items[0].categoryLabel, 'hardware', '분류 이름이 없으면 키로 대신한다');
  assert.equal(dirty.items[0].details.length, 1);
  assert.equal(dirty.categories.length, 1);
  assert.equal(dirty.categories[0].count, 1);
});

test('shopImageUrl · shopUnitShort — 상대 경로를 절대 주소로, 단위는 괄호 앞만', () => {
  assert.equal(shopImageUrl('/shop/img/p-hw-01.webp'), 'https://laim.co.kr/shop/img/p-hw-01.webp');
  assert.equal(shopImageUrl('shop/img/p-hw-01.webp'), 'https://laim.co.kr/shop/img/p-hw-01.webp');
  assert.equal(shopImageUrl('https://cdn.example/a.webp'), 'https://cdn.example/a.webp');
  assert.equal(shopImageUrl(''), '');
  assert.equal(shopImageUrl(null), '');
  assert.equal(shopUnitShort('세트(좌우 1쌍)'), '세트');
  assert.equal(shopUnitShort('개'), '개');
  assert.equal(shopUnitShort(''), '');
});

test('filterShopProducts — 카테고리 + 다중 검색어(대소문자 무시 · 브랜드/이름/규격/설명/SKU)', () => {
  const items = parseShopCatalog(sampleCatalog).items;
  assert.equal(filterShopProducts(items, 'all', '').length, 2);
  assert.equal(filterShopProducts(items, '', '').length, 2);
  assert.deepEqual(filterShopProducts(items, 'hardware', '').map((p) => p.sku), ['LM-HW-01']);
  assert.deepEqual(filterShopProducts(items, 'all', 'flos').map((p) => p.sku), ['LM-LT-01']);
  assert.deepEqual(filterShopProducts(items, 'all', 'häfele 192').map((p) => p.sku), ['LM-HW-01']);
  assert.deepEqual(filterShopProducts(items, 'all', 'lm-lt').map((p) => p.sku), ['LM-LT-01']);
  assert.deepEqual(filterShopProducts(items, 'lighting', '손잡이'), []);
  assert.deepEqual(filterShopProducts(items, 'all', '  ').length, 2);
  assert.equal(shopCategoryByKey(parseShopCatalog(sampleCatalog), 'hardware').label, '하드웨어');
  assert.equal(shopCategoryByKey(parseShopCatalog(sampleCatalog), 'nope'), null);
  assert.equal(shopCategoryByKey(null, 'hardware'), null);
});

/* ───────────── 장바구니 ───────────── */

test('장바구니 상수 — 저장 키 · 한도 (서버 SHOP_ORDER_LIMITS 와 같은 값)', () => {
  assert.equal(SHOP_CART_KEY, 'laim:shop:cart:v1');
  assert.equal(SHOP_MAX_QTY, 999);
  assert.equal(SHOP_MAX_TOTAL_QTY, 2000);
  assert.equal(SHOP_MAX_LINES, 40);
  assert.equal(SHOP_FORM_LIMITS.nameMin, 2);
  assert.equal(SHOP_FORM_LIMITS.nameMax, 40);
  assert.equal(SHOP_FORM_LIMITS.memoMax, 500);
});

test('parseShopCart — 망가진 값 · 수량 1 미만 · 중복 sku 합치기 · 아는 sku 만', () => {
  assert.deepEqual(parseShopCart(null), []);
  assert.deepEqual(parseShopCart(''), []);
  assert.deepEqual(parseShopCart('not json'), []);
  assert.deepEqual(parseShopCart('{"a":1}'), []);
  const raw = JSON.stringify([
    { sku: 'lm-hw-01', qty: 2 },
    { sku: 'LM-HW-01', qty: 3 }, // 같은 sku — 합친다
    { sku: 'BAD-QTY', qty: 0 },
    { sku: 'NEG', qty: -2 },
    { sku: 'TEXT-QTY', qty: 'abc' },
    { sku: 123, qty: 1 },
    null,
    { sku: 'BIG', qty: 1500 }, // 최대 999
  ]);
  const parsed = parseShopCart(raw);
  assert.deepEqual(parsed, [
    { sku: 'LM-HW-01', qty: 5 },
    { sku: 'BIG', qty: 999 },
  ]);
  assert.deepEqual(parseShopCart(raw, ['LM-HW-01']), [{ sku: 'LM-HW-01', qty: 5 }], '카탈로그에 없는 sku 는 버린다');
  assert.deepEqual(parseShopCart(serializeShopCart(parsed)), parsed);
});

test('serializeShopCart — 소문자 sku 는 대문자로 · 저장 모양은 [{sku, qty}]', () => {
  assert.equal(serializeShopCart([{ sku: 'lm-hw-01', qty: 2 }]), '[{"sku":"LM-HW-01","qty":2}]');
  assert.equal(serializeShopCart([{ sku: 'X', qty: 0 }]), '[]');
  assert.equal(serializeShopCart(null), '[]');
});

test('cartAdd — 새 줄은 맨 뒤에 · 있으면 수량 더하기 · 999 상한 · 입력 배열을 바꾸지 않는다', () => {
  const empty = [];
  const one = cartAdd(empty, 'lm-hw-01', 2);
  assert.deepEqual(one, [{ sku: 'LM-HW-01', qty: 2 }]);
  assert.equal(empty.length, 0, '원본 불변');
  const two = cartAdd(one, 'LM-HW-01', 3);
  assert.deepEqual(two, [{ sku: 'LM-HW-01', qty: 5 }]);
  assert.notEqual(two, one);
  assert.deepEqual(cartAdd(two, 'LM-HW-01', 999), [{ sku: 'LM-HW-01', qty: 999 }]);
  assert.deepEqual(cartAdd(two, 'LM-LT-01', 1), [{ sku: 'LM-HW-01', qty: 5 }, { sku: 'LM-LT-01', qty: 1 }]);
  assert.deepEqual(cartAdd(two, 'LM-HW-01', 0), two);
  assert.deepEqual(cartAdd(two, '', 1), two);
});

test('cartAdd — 품목은 40종까지', () => {
  let lines = [];
  for (let i = 0; i < SHOP_MAX_LINES + 5; i++) lines = cartAdd(lines, `SKU-${i}`, 1);
  assert.equal(lines.length, SHOP_MAX_LINES);
  assert.equal(cartAdd(lines, 'SKU-NEW', 1).length, SHOP_MAX_LINES);
  assert.equal(cartAdd(lines, 'SKU-0', 1).length, SHOP_MAX_LINES, '이미 담긴 품목의 수량은 더한다');
});

test('cartSetQty · cartRemove · cartClear — 1 미만은 빼기 · 999 상한', () => {
  const base = [{ sku: 'A', qty: 2 }, { sku: 'B', qty: 1 }];
  assert.deepEqual(cartSetQty(base, 'A', 5), [{ sku: 'A', qty: 5 }, { sku: 'B', qty: 1 }]);
  assert.deepEqual(cartSetQty(base, 'A', 1000), [{ sku: 'A', qty: 999 }, { sku: 'B', qty: 1 }]);
  assert.deepEqual(cartSetQty(base, 'A', 0), [{ sku: 'B', qty: 1 }]);
  assert.deepEqual(cartSetQty(base, 'B', -3), [{ sku: 'A', qty: 2 }]);
  assert.deepEqual(cartSetQty(base, 'NOPE', 3), base);
  assert.deepEqual(cartRemove(base, 'b'), [{ sku: 'A', qty: 2 }]);
  assert.deepEqual(cartRemove(base, 'NOPE'), base);
  assert.deepEqual(cartClear(), []);
});

test('cartCount · cartLineCount · cartSubtotal — 참고가 합계 · 모르는 sku 는 0', () => {
  const lines = [{ sku: 'LM-HW-01', qty: 2 }, { sku: 'LM-LT-01', qty: 1 }, { sku: 'UNKNOWN', qty: 3 }];
  const bySku = { 'LM-HW-01': { refPriceKrw: 24000 }, 'LM-LT-01': { refPriceKrw: 1180000 } };
  assert.equal(cartCount(lines), 6);
  assert.equal(cartLineCount(lines), 3);
  assert.equal(cartSubtotal(lines, bySku), 24000 * 2 + 1180000);
  assert.equal(cartSubtotal([], bySku), 0);
  assert.equal(cartSubtotal(null, bySku), 0);
  assert.equal(cartSubtotal(lines, null), 0);
  assert.equal(cartCount(null), 0);
});

test('cartLimitError — 빈 장바구니 · 총 수량 2000 초과', () => {
  assert.ok(cartLimitError([]));
  assert.ok(cartLimitError([{ sku: 'A', qty: 1 }]) === null);
  const over = [
    { sku: 'A', qty: 999 },
    { sku: 'B', qty: 999 },
    { sku: 'C', qty: 3 },
  ];
  assert.ok((cartLimitError(over) || '').includes('2000'));
});

/* ───────────── 주문/견적 요청 폼 ───────────── */

test('shopPhoneDigits — 숫자만 남기고 +82 는 0 으로', () => {
  assert.equal(shopPhoneDigits('010-9497-8540'), '01094978540');
  assert.equal(shopPhoneDigits('+82 10-9497-8540'), '01094978540');
  assert.equal(shopPhoneDigits('821094978540'), '01094978540');
  assert.equal(shopPhoneDigits(''), '');
  assert.equal(shopPhoneDigits(null), '');
});

test('isShopPhone · isShopEmail — 서버와 같은 규칙', () => {
  assert.equal(isShopPhone('010-9497-8540'), true);
  assert.equal(isShopPhone('02-123-4567'), true);
  assert.equal(isShopPhone('0101234'), false);
  assert.equal(isShopPhone('abc'), false);
  assert.equal(isShopPhone(''), false);
  assert.equal(isShopEmail('laimadmin@gmail.com'), true);
  assert.equal(isShopEmail('a@b.co'), true);
  assert.equal(isShopEmail('bad@'), false);
  assert.equal(isShopEmail('a@b.c'), false);
  assert.equal(isShopEmail(''), false);
  assert.equal(isShopEmail('a'.repeat(120) + '@b.co'), false);
});

test('validateShopOrderForm — 필수(이름·휴대폰) · 선택 칸 · 다듬은 값', () => {
  assert.equal(SHOP_ORDER_FIELDS.length, 6);
  assert.deepEqual(SHOP_ORDER_FORM_EMPTY, {
    customerName: '',
    phone: '',
    email: '',
    companyName: '',
    siteAddress: '',
    memo: '',
  });

  const ok = validateShopOrderForm({
    customerName: '  강경민 ',
    phone: '010-9497-8540',
    email: 'laimadmin@gmail.com',
    companyName: ' 수공간 ',
    siteAddress: '서울시 중랑구 용마산로 670',
    memo: '주방 하부장 손잡이 12개',
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.firstError, null);
  assert.equal(ok.value.customerName, '강경민');
  assert.equal(ok.value.phone, '01094978540');
  assert.equal(ok.value.companyName, '수공간');
  assert.deepEqual(ok.errors, {});

  const minimal = validateShopOrderForm({ customerName: '강경민', phone: '01094978540' });
  assert.equal(minimal.ok, true, '이메일·업체명·주소·메모는 선택');
  assert.equal(minimal.value.email, '');
});

test('validateShopOrderForm — 칸별 오류 문구와 첫 오류 칸', () => {
  const short = validateShopOrderForm({ customerName: '강', phone: '010-9497-8540' });
  assert.equal(short.ok, false);
  assert.equal(short.firstError, 'customerName');
  assert.match(short.errors.customerName, /2자 이상/);

  const badPhone = validateShopOrderForm({ customerName: '강경민', phone: '123' });
  assert.equal(badPhone.ok, false);
  assert.equal(badPhone.firstError, 'phone');
  assert.match(badPhone.errors.phone, /휴대폰 번호 형태/);

  const badEmail = validateShopOrderForm({ customerName: '강경민', phone: '010-9497-8540', email: 'nope' });
  assert.equal(badEmail.ok, false);
  assert.match(badEmail.errors.email, /이메일 주소 형식/);

  const tooLong = validateShopOrderForm({
    customerName: '가'.repeat(41),
    phone: '010-9497-8540',
    companyName: '가'.repeat(61),
    siteAddress: '가'.repeat(201),
    memo: '가'.repeat(501),
  });
  assert.equal(tooLong.ok, false);
  assert.deepEqual(Object.keys(tooLong.errors).sort(), ['companyName', 'customerName', 'memo', 'siteAddress']);
  assert.equal(tooLong.firstError, 'customerName');
  assert.match(tooLong.errors.customerName, /40자 이하/);
  assert.match(tooLong.errors.companyName, /60자 이하/);
  assert.match(tooLong.errors.siteAddress, /200자 이하/);
  assert.match(tooLong.errors.memo, /500자 이하/);

  const both = validateShopOrderForm({ customerName: '', phone: '1' });
  assert.equal(both.firstError, 'customerName', '화면 순서상 이름이 먼저');
});

test('shopOrderPayload — 가격 없이 sku·qty·연락처만 보낸다', () => {
  const payload = shopOrderPayload(
    [{ sku: 'LM-HW-01', qty: 2 }, { sku: 'LM-LT-01', qty: 1 }],
    {
      customerName: ' 강경민 ',
      phone: '010-9497-8540',
      email: ' laimadmin@gmail.com ',
      companyName: '수공간',
      siteAddress: '서울시 중랑구',
      memo: ' 메모 ',
    },
  );
  assert.deepEqual(payload, {
    items: [{ sku: 'LM-HW-01', qty: 2 }, { sku: 'LM-LT-01', qty: 1 }],
    customerName: '강경민',
    phone: '01094978540',
    email: 'laimadmin@gmail.com',
    companyName: '수공간',
    siteAddress: '서울시 중랑구',
    memo: '메모',
  });
  assert.deepEqual(Object.keys(payload).sort(), [
    'companyName',
    'customerName',
    'email',
    'items',
    'memo',
    'phone',
    'siteAddress',
  ]);
  assert.equal('subtotalKrw' in payload, false, '합계는 서버가 다시 계산 — 보내지 않는다');
});

test('순수 도메인 모듈 — React Native 를 쓰지 않는다', () => {
  const a = read('src/domain/shopCart.ts');
  const b = read('src/domain/shopCatalog.ts');
  assert.ok(!/from 'react-native'/.test(a));
  assert.ok(!/from 'react-native'/.test(b));
});

/* ───────────── 네이티브 /shop 소스 검사 ───────────── */

test('네이티브 라우트 /shop — 스택 등록 · 화면 · API 재사용 · WebBrowser 없음', () => {
  const layout = read('src/app/_layout.tsx');
  assert.ok(layout.includes('<Stack.Screen name="shop" />'));
  const shop = read('src/app/shop.tsx');
  assert.ok(shop.includes('export default function ShopScreen'));
  assert.ok(shop.includes('apiGetShopProducts'));
  assert.ok(shop.includes('parseShopCatalog'));
  assert.ok(shop.includes('filterShopProducts'));
  assert.ok(shop.includes("testID=\"shop-cart-pill\""));
  assert.ok(shop.includes('<ShopDetailSheet'));
  assert.ok(shop.includes('<ShopCartSheet'));
  assert.ok(shop.includes('useThemedStyles'));
  assert.ok(shop.includes('useThemeVersion'));
  assert.ok(shop.includes('hydrateShopCart'));
  assert.ok(shop.includes('addShopCartItem'));
  assert.ok(shop.includes('router.back()'));
  assert.ok(!shop.includes('expo-web-browser'));
  assert.ok(!shop.includes('openShopInApp'));
  // 2열 그리드 · 검색 · 카테고리 알약
  assert.ok(shop.includes('flexWrap: \'wrap\''));
  assert.ok(shop.includes('placeholder="브랜드 · 상품명 · 규격 검색"'));
  assert.ok(shop.includes('accessibilityState={{ selected: on }}'));
  assert.ok(shop.includes('자재를 고르고 견적을 요청하세요'));
  // 2027-01-02 디자인 지시 — 화면에 참고가(예시) 단서 문구를 두지 않는다
  assert.ok(!shop.includes('참고가(예시)'));
  assert.ok(!shop.includes('cardPriceLabel'));
});

test('입구 — 오브 퀵 메뉴 · 마이 「내 주문」 모두 네이티브 router.push(\'/shop\')', () => {
  const tab = read('src/components/TabBar.tsx');
  assert.ok(tab.includes("if (key === 'shop')"));
  assert.ok(tab.includes("router.push('/shop' as never)"));
  assert.ok(!tab.includes('openShopInApp'));
  assert.ok(!tab.includes('expo-web-browser'));
  const host = read('src/components/HeaderOverlayHost.tsx');
  assert.ok(host.includes("onOpenShop={() => router.push('/shop' as never)}"));
  assert.ok(!host.includes('openShopInApp'));
  const util = read('src/utils/shop.ts');
  assert.ok(!util.includes('expo-web-browser'));
  assert.ok(!util.includes('openShopInApp'));
  assert.ok(util.includes('AsyncStorage.getItem(SHOP_ORDERS_KEY)'));
  assert.ok(util.includes('apiGetShopOrder'));
  assert.ok(util.includes('export async function saveShopOrder'));
  const dock = read('src/domain/orbDock.ts');
  assert.ok(dock.includes("route: '/shop'"));
  assert.ok(!dock.includes("route: 'https://laim.co.kr/shop/'"));
});

test('API 클라이언트 — 상품 목록 · 주문 접수 · 오류의 칸별 안내', () => {
  const client = read('src/api/client.ts');
  assert.ok(client.includes('apiGetShopProducts'));
  // 정렬 질의(?sort=)를 붙일 수 있어 템플릿 문자열이다 (2027-01-02)
  assert.ok(client.includes("request<ShopProductsResponse>(`/shop/products${q}`"));
  assert.ok(client.includes("?sort=${encodeURIComponent(sort)}"));
  assert.ok(client.includes('apiCreateShopOrder'));
  assert.ok(client.includes("'/shop/orders'"));
  assert.ok(client.includes("method: 'POST'"));
  assert.ok(client.includes('apiGetShopOrder'));
  assert.ok(client.includes('fields?: Record<string, string>'));
});

test('장바구니 스토어 — AsyncStorage 저장 · 구독 · 비우기', () => {
  const store = read('src/store/ShopCartStore.ts');
  assert.ok(store.includes('SHOP_CART_KEY'));
  assert.ok(store.includes("AsyncStorage.getItem(SHOP_CART_KEY)"));
  assert.ok(store.includes("AsyncStorage.setItem(SHOP_CART_KEY"));
  assert.ok(store.includes('useSyncExternalStore'));
  assert.ok(store.includes('export async function hydrateShopCart') || store.includes('export function hydrateShopCart'));
  assert.ok(store.includes('export function addShopCartItem'));
  assert.ok(store.includes('export function clearShopCart'));
  assert.ok(store.includes('export function useShopCartLines'));
});

test('「내 주문 보기」 — 자재 편집샵 화면에서 신호를 남기고 탭 화면 호스트가 받는다', () => {
  const store = read('src/store/ShopOrdersStore.ts');
  assert.ok(store.includes('export function requestShopOrdersOpen'));
  assert.ok(store.includes('export function consumeShopOrdersPendingOpen'));
  const host = read('src/components/HeaderOverlayHost.tsx');
  assert.ok(host.includes('consumeShopOrdersPendingOpen()'));
  assert.ok(host.includes('setShopOrdersOpen(true)'));
  const shop = read('src/app/shop.tsx');
  assert.ok(shop.includes('requestShopOrdersOpen()'));
  assert.ok(shop.includes('router.canGoBack()'));
  assert.ok(shop.includes("router.replace('/(tabs)/home' as never)"));
  const cart = read('src/components/ShopCartSheet.tsx');
  assert.ok(cart.includes('내 주문 보기'));
  assert.ok(cart.includes('onViewOrders'));
});

test('상세 시트 · 장바구니/주문 시트 — 요구한 구성이 모두 있다', () => {
  const detail = read('src/components/ShopDetailSheet.tsx');
  for (const s of ['BottomSheet', 'ShopPhoto', '입고 예상', '수량 줄이기', '수량 늘리기', '장바구니 담기', '바로구매', 'onBuyNow', 'p.sku', 'p.categoryLabel', 'p.details', 'optionGroups', 'shopDefaultOptions', 'shopOptionDelta', 'optChipOn', '✓ ']) {
    assert.ok(detail.includes(s), `ShopDetailSheet: ${s}`);
  }
  // 하단 버튼 두 개 나란히 — 장바구니 담기(보조 유리 GhostButton) + 바로구매(라임 PrimaryButton)
  assert.ok(detail.includes('<GhostButton'));
  assert.ok(detail.includes('label="바로구매"'));
  assert.ok(detail.includes('onPress={() => onBuyNow(p.sku, qty, optsForSave)}'));
  assert.ok(detail.includes('onPress={() => onAdd(p.sku, qty, optsForSave)}'));
  // 참고가(예시) 단서 문구는 화면에서 뺐다 · 금액은 '원' 표기
  assert.ok(!detail.includes('참고가(예시)'));
  assert.ok(detail.includes('✓ '));
  const cart = read('src/components/ShopCartSheet.tsx');
  for (const s of [
    'BottomSheet',
    '주문/견적 요청하기',
    '주문·견적 요청 접수',
    '내 주문 보기',
    '계속 둘러보기',
    '결제 방법',
    '계좌이체 (무통장 입금)',
    '카드·간편결제',
    '준비 중 (PG 연동 후 오픈)',
    '입금자명',
    '비워 두면 주문자 이름과 동일하게 접수돼요.',
    '입금 계좌 안내 대기 · 접수번호로 확인',
    'shop-pay-methods',
    'shop-done-pay',
    'directLine',
    '바로구매 · 연락처와 배송지를 남겨 주세요',
    'apiCreateShopOrder',
    'saveShopOrder',
    'clearShopCart',
    'validateShopOrderForm',
    'shopOrderPayload',
    '주문번호',
    '장바구니로 돌아가기',
    '휴대폰 번호',
    '업체명',
    '배송지 주소',
    '요청 메모',
  ]) {
    assert.ok(cart.includes(s), `ShopCartSheet: ${s}`);
  }
  assert.ok(cart.includes("view === 'cart'"));
  assert.ok(cart.includes("view === 'form'"));
  assert.ok(cart.includes("view === 'done'"));
  assert.ok(cart.includes('setShopCartQty'));
  assert.ok(cart.includes('removeShopCartItem'));
  // 바로구매(단건)로 연 주문은 기존 장바구니를 비우지 않는다
  assert.ok(cart.includes('if (!direct) clearShopCart();'));
  assert.ok(cart.includes("setView(directLine ? 'form' : 'cart')"));
  assert.ok(cart.includes("payMethod === 'bank_transfer'"));
  assert.ok(!cart.includes('expo-web-browser'));
  // 가짜 계좌 금지 — 계좌이체는 요청 접수 후 안내, 카드·간편결제는 선택 불가
  assert.ok(cart.includes('SHOP_BANK_INFO'));
  assert.ok(cart.includes('SHOP_BANK_PENDING_TEXT'));
  assert.ok(cart.includes('shopBankInfoReady'));
});

test('바로구매 — 상세에서 연 단건 주문은 기존 장바구니를 건드리지 않는다 (소스 검사)', () => {
  const shop = read('src/app/shop.tsx');
  assert.ok(shop.includes('const [directLine, setDirectLine] = useState<ShopCartLine | null>(null)'));
  assert.ok(shop.includes('const buyNowFromDetail = (sku: string, qty: number, options?: Record<string, string>) => {'));
  // 2027-01-02 iOS 모달 겹침 핫픽스 — 누른 품목을 대기 자리에 담아 두고, 상세 시트가 완전히 내려간 뒤에 연다
  assert.ok(shop.includes('pendingBuyRef.current = options ? { sku, qty, options } : { sku, qty };'));
  assert.ok(shop.includes('setDirectLine(line);'));
  assert.ok(shop.includes('onBuyNow={buyNowFromDetail}'));
  assert.ok(shop.includes('directLine={directLine}'));
  // 장바구니 알약을 누르면 바로구매 단건 상태를 지운다
  assert.ok(shop.includes('setDirectLine(null);'));
  assert.ok(shop.includes('const openCart = () => {'));
  assert.ok(shop.includes('onPress={openCart}'));
});

test('SHOP_BANK_INFO — 계좌는 비어 있다(가짜 계좌 금지) · 계좌주는 법인명 · 비면 정직한 안내', () => {
  // 임의 계좌번호를 넣지 않는다 — 실제 계좌가 정해지기 전까지 비어 있어야 한다
  assert.equal(SHOP_BANK_INFO.bankName, '');
  assert.equal(SHOP_BANK_INFO.accountNumber, '');
  assert.equal(SHOP_BANK_INFO.accountHolder, '주식회사 아무것도두려워말라');
  assert.equal(shopBankInfoReady(SHOP_BANK_INFO), false);
  assert.equal(shopBankInfoText(SHOP_BANK_INFO), SHOP_BANK_EMPTY_TEXT);
  assert.equal(SHOP_BANK_EMPTY_TEXT, '주문 접수 후 입금 계좌를 안내해 드려요');
  assert.equal(SHOP_BANK_PENDING_TEXT, '입금 계좌 준비 중 · 접수 시 안내');

  // 계좌가 채워지면 그대로 보여 준다
  const filled = { bankName: '○○은행', accountNumber: '000-000-000000', accountHolder: '주식회사 아무것도두려워말라' };
  assert.equal(shopBankInfoReady(filled), true);
  assert.equal(shopBankInfoText(filled), '○○은행 000-000-000000 (주식회사 아무것도두려워말라)');
  // 은행명·계좌번호 중 하나만 있으면 아직 안내 전
  assert.equal(shopBankInfoReady({ ...filled, accountNumber: '  ' }), false);
  assert.equal(shopBankInfoReady(null), false);
});

test('shopPaymentMemoTag · shopOrderMemoWithPayment — 메모 끝에 [결제: 계좌이체 / 입금자: …] 를 붙인다', () => {
  assert.equal(shopPaymentMemoTag({ method: 'bank_transfer', depositorName: '강경민' }), '[결제: 계좌이체 / 입금자: 강경민]');
  // 입금자명이 비면 주문자 이름과 동일하게
  assert.equal(shopPaymentMemoTag({ method: 'bank_transfer', depositorName: '  ', customerName: '강경민' }), '[결제: 계좌이체 / 입금자: 강경민]');
  assert.equal(shopOrderMemoWithPayment('주방 손잡이 12개', { method: 'bank_transfer', depositorName: '', customerName: '강경민' }), '주방 손잡이 12개\n[결제: 계좌이체 / 입금자: 강경민]');
  // 메모가 비어 있으면 표식만
  assert.equal(shopOrderMemoWithPayment('', { method: 'bank_transfer', customerName: '강경민' }), '[결제: 계좌이체 / 입금자: 강경민]');
  // 다른 분이 입금하는 경우
  assert.equal(shopOrderMemoWithPayment('메모', { method: 'bank_transfer', depositorName: '김철수', customerName: '강경민' }), '메모\n[결제: 계좌이체 / 입금자: 김철수]');

  // 긴 메모는 앞쪽 메모만 잘라 전체 500자 안에 맞추고 표식은 반드시 남긴다
  const long = shopOrderMemoWithPayment('가'.repeat(600), { method: 'bank_transfer', depositorName: '강경민' });
  assert.ok(long.length <= 500, `길이 ${long.length}`);
  assert.ok(long.endsWith('\n[결제: 계좌이체 / 입금자: 강경민]'));
  assert.equal(long.length, 500);
});

test('shopOrderPayload — 결제(계좌이체)를 주면 memo 에만 표식이 붙는다(새 필드 없음)', () => {
  const form = {
    customerName: '강경민',
    phone: '010-9497-8540',
    email: '',
    companyName: '수공간',
    siteAddress: '',
    memo: '주방 하부장 손잡이 12개',
  };
  const payload = shopOrderPayload([{ sku: 'LM-HW-01', qty: 1 }], form, { method: 'bank_transfer', depositorName: '' });
  assert.deepEqual(Object.keys(payload).sort(), ['companyName', 'customerName', 'email', 'items', 'memo', 'phone', 'siteAddress']);
  assert.equal(payload.memo, '주방 하부장 손잡이 12개\n[결제: 계좌이체 / 입금자: 강경민]');
  // 입금자명을 적으면 그 이름으로
  const withDep = shopOrderPayload([{ sku: 'LM-HW-01', qty: 1 }], form, { method: 'bank_transfer', depositorName: '김철수' });
  assert.ok(withDep.memo.endsWith('[결제: 계좌이체 / 입금자: 김철수]'));
  // payment 를 주지 않으면 예전과 똑같다
  const plain = shopOrderPayload([{ sku: 'LM-HW-01', qty: 1 }], form);
  assert.equal(plain.memo, '주방 하부장 손잡이 12개');
});

test('대비 검사 목록에 새 자재 편집샵 화면이 들어 있다', () => {
  const script = read('scripts/check-contrast.mjs');
  for (const f of [
    'src/app/shop.tsx',
    'src/components/ShopDetailSheet.tsx',
    'src/components/ShopCartSheet.tsx',
    'src/components/ShopPhoto.tsx',
  ]) {
    assert.ok(script.includes(`'${f}'`), f);
  }
});

/* ───────────── 옵션 (2027-01-02) ───────────── */

import {
  shopDefaultOptions,
  shopNormalizeOptions,
  shopOptionDelta,
  shopOptionKey,
  shopOptionText,
  shopSelectedOptions,
  shopUnitPrice,
} from '../src/domain/shopCatalog.ts';
import { cartLineKey, normalizeShopLineOptions } from '../src/domain/shopCart.ts';
import { shopOrderFromApi } from '../src/domain/shopOrders.ts';

const hwOpts = [
  { id: 'finish', label: '마감', choices: [
    { id: 'steel', label: '브러시드 스테인리스', priceDeltaKrw: 0 },
    { id: 'matte-black', label: '무광 블랙', priceDeltaKrw: 2000 },
    { id: 'brass', label: '브러시드 브라스', priceDeltaKrw: 6000 },
  ] },
  { id: 'size', label: '규격', choices: [
    { id: '192', label: '192mm (센터 160mm)', priceDeltaKrw: 0 },
    { id: '256', label: '256mm (센터 224mm)', priceDeltaKrw: 4000 },
  ] },
];
const hw = { sku: 'LM-HW-01', refPriceKrw: 24000, options: hwOpts };

test('카탈로그 파서 — 옵션 그룹/선택지 파싱 · 망가진 값은 버림 · 옵션 없는 상품은 []', () => {
  const cat = parseShopCatalog({
    ok: true,
    items: [
      { sku: 'LM-HW-01', name: '손잡이', refPriceKrw: 24000, options: hwOpts },
      { sku: 'LM-TL-01', name: '타일', refPriceKrw: 34000 },
      { sku: 'LM-X-01', name: '이상한 옵션', refPriceKrw: 1000, options: [
        { id: 'g1', label: '그룹', choices: [{ id: 'a', label: 'A', priceDeltaKrw: -500 }, { id: 'a', label: '중복', priceDeltaKrw: 9 }, { id: 'b', label: 'B', priceDeltaKrw: '3000' }, { id: 'c', label: '' }, null] },
        { id: 'g2', label: '빈그룹', choices: [] },
        { id: '', label: 'id 없음', choices: [{ id: 'x', label: 'X' }] },
        'nope',
      ] },
    ],
  });
  const h = cat.bySku['LM-HW-01'];
  assert.equal(h.options.length, 2);
  assert.deepEqual(h.options[0].choices.map((c) => c.id), ['steel', 'matte-black', 'brass']);
  assert.equal(h.options[1].choices[1].priceDeltaKrw, 4000);
  assert.deepEqual(cat.bySku['LM-TL-01'].options, [], '옵션 없는 상품');
  const x = cat.bySku['LM-X-01'];
  assert.equal(x.options.length, 1);
  assert.deepEqual(x.options[0].choices.map((c) => [c.id, c.priceDeltaKrw]), [['a', 0], ['b', 3000]], '음수는 0 · 중복 id 제거 · 빈 label 버림');
  // 서버 응답에 모르는 새 필드가 와도 파서가 견딘다 (앱 OTA 없이 상품 추가 대비)
  const cat2 = parseShopCatalog({ ok: true, items: [{ sku: 'LM-NEW-01', name: '신상품', refPriceKrw: 5000, tags: ['new'], stock: 3, options: [{ id: 'g', label: '컬러', extra: { a: 1 }, choices: [{ id: 'a', label: 'A', stock: 5 }] }] }] });
  assert.equal(cat2.items.length, 1);
  assert.equal(cat2.bySku['LM-NEW-01'].options[0].choices[0].priceDeltaKrw, 0);
});

test('옵션 기본값 · 정규화 · 단가 · 옵션 글자', () => {
  assert.deepEqual(shopDefaultOptions(hw), { finish: 'steel', size: '192' });
  assert.deepEqual(shopDefaultOptions({ refPriceKrw: 1, options: [] }), {});
  assert.deepEqual(shopNormalizeOptions(hw, { finish: 'brass', bogus: 'x' }), { finish: 'brass', size: '192' });
  assert.deepEqual(shopNormalizeOptions(hw, { finish: 'nope', size: '256' }), { finish: 'steel', size: '256' });
  assert.equal(shopOptionDelta(hw, undefined), 0);
  assert.equal(shopOptionDelta(hw, { finish: 'matte-black', size: '256' }), 6000);
  assert.equal(shopOptionDelta(hw, { finish: 'matte-black', priceDeltaKrw: 999 }), 2000, '모르는 키·금액은 무시');
  assert.equal(shopUnitPrice(hw), 24000);
  assert.equal(shopUnitPrice(hw, { finish: 'brass', size: '256' }), 24000 + 6000 + 4000);
  assert.equal(shopUnitPrice(null), 0);
  assert.equal(shopSelectedOptions(hw, { finish: 'matte-black' }).length, 2);
  assert.equal(shopOptionText(hw, { finish: 'matte-black', size: '256' }), '마감: 무광 블랙 (+2,000원) · 규격: 256mm (센터 224mm) (+4,000원)');
  assert.equal(shopOptionText(hw, {}), '마감: 브러시드 스테인리스 · 규격: 192mm (센터 160mm)');
  assert.equal(shopOptionText({ refPriceKrw: 1, options: [] }, {}), '');
  assert.equal(shopOptionKey('LM-HW-01', { size: '192', finish: 'steel' }), 'LM-HW-01#finish=steel&size=192');
  assert.notEqual(shopOptionKey('LM-HW-01', { finish: 'steel' }), shopOptionKey('LM-HW-01', { finish: 'brass' }));
});

test('장바구니 — 같은 SKU 라도 옵션이 다르면 별도 줄 · 같은 옵션은 수량 합침', () => {
  const a = cartAdd([], 'LM-HW-01', 1, { finish: 'matte-black', size: '192' });
  const b = cartAdd(a, 'lm-hw-01', 2, { size: '192', finish: 'matte-black' });
  assert.equal(b.length, 1, '같은 옵션(순서 달라도)은 한 줄로 합침');
  assert.equal(b[0].qty, 3);
  const c = cartAdd(b, 'LM-HW-01', 1, { finish: 'steel', size: '192' });
  assert.equal(c.length, 2, '옵션이 다르면 별도 줄');
  // 화면은 카드·상세 모두 기본 옵션을 명시해 보낸다 — 같은 기본 옵션이면 한 줄로 합쳐진다
  const d = cartAdd(c, 'LM-HW-01', 1, { finish: 'steel', size: '192' });
  assert.equal(d.length, 2);
  assert.equal(d[1].qty, 2);
  const keyA = cartLineKey({ sku: 'LM-HW-01', options: { finish: 'matte-black', size: '192' } });
  assert.equal(keyA, 'LM-HW-01#finish=matte-black&size=192');
  const keyB = cartLineKey({ sku: 'LM-HW-01', options: { finish: 'steel', size: '192' } });
  assert.notEqual(keyA, keyB);
  // 수량 변경 · 삭제는 줄 키로
  const q = cartSetQty(c, keyB, 4);
  assert.equal(q.find((l) => cartLineKey(l) === keyB).qty, 4);
  assert.equal(q.find((l) => cartLineKey(l) === keyA).qty, 3, '다른 옵션 줄은 그대로');
  assert.equal(cartSetQty(c, keyB, 0).length, 1, '0이면 그 줄만 삭제');
  assert.equal(cartRemove(c, keyA).length, 1);
  assert.equal(cartLineKey(cartRemove(c, keyA)[0]), keyB);
});

test('장바구니 저장 — 옵션 포함해 저장·복원 · 같은 옵션 합침 · 모르는 값은 버림', () => {
  const lines = [
    { sku: 'LM-HW-01', qty: 1, options: { finish: 'matte-black', size: '192' } },
    { sku: 'LM-HW-01', qty: 2, options: { finish: 'steel', size: '192' } },
    { sku: 'LM-HW-01', qty: 4, options: { finish: 'matte-black', size: '192' } },
    { sku: 'LM-TL-01', qty: 3 },
  ];
  const raw = serializeShopCart(lines);
  const parsed = parseShopCart(raw);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].qty, 5, '같은 옵션 줄 합침');
  assert.deepEqual(parsed[0].options, { finish: 'matte-black', size: '192' });
  assert.equal(parsed[2].options, undefined);
  // 옛 장바구니(옵션 없음)도 그대로 읽는다
  assert.deepEqual(parseShopCart('[{"sku":"LM-HW-01","qty":2}]'), [{ sku: 'LM-HW-01', qty: 2 }]);
  // 망가진 옵션 값은 버린다
  assert.equal(normalizeShopLineOptions({ finish: 5, size: '' }), undefined);
  assert.equal(parseShopCart('[{"sku":"LM-HW-01","qty":1,"options":"bad"}]')[0].options, undefined);
});

test('cartSubtotal — 옵션 추가금까지 단가에 반영', () => {
  const bySku = { 'LM-HW-01': hw, 'LM-TL-01': { refPriceKrw: 34000 } };
  const lines = [
    { sku: 'LM-HW-01', qty: 2, options: { finish: 'matte-black', size: '256' } }, // 30,000 × 2 = 60,000
    { sku: 'LM-HW-01', qty: 1 }, // 24,000
    { sku: 'LM-TL-01', qty: 3 }, // 102,000
  ];
  assert.equal(cartSubtotal(lines, bySku), 60000 + 24000 + 102000);
});

test('shopOrderPayload — 옵션을 {sku,qty,options} 로 보낸다 · 가격은 보내지 않는다', () => {
  const form = { ...SHOP_ORDER_FORM_EMPTY, customerName: '강경민', phone: '010-9497-8540' };
  const p = shopOrderPayload(
    [
      { sku: 'LM-HW-01', qty: 1, options: { finish: 'matte-black', size: '192' } },
      { sku: 'LM-TL-01', qty: 2 },
    ],
    form,
  );
  assert.deepEqual(p.items, [
    { sku: 'LM-HW-01', qty: 1, options: { finish: 'matte-black', size: '192' } },
    { sku: 'LM-TL-01', qty: 2 },
  ]);
  assert.ok(!('subtotalKrw' in p) && !JSON.stringify(p).includes('price'));
});

test('내 주문 기록 — 항목에 옵션 글자(optionsText) 보존', () => {
  const rec = shopOrderFromApi({
    orderNo: 'LM-20270102-ABCD', createdAt: 1, status: 'requested', statusLabel: '접수됨',
    subtotalKrw: 60000, itemCount: 2, lineCount: 1,
    items: [{ brand: 'Häfele', name: '가구 손잡이', qty: 2, optionsText: '마감: 무광 블랙 (+2,000원)' }],
  });
  assert.equal(rec.items[0].optionsText, '마감: 무광 블랙 (+2,000원)');
  const noOpt = shopOrderFromApi({ orderNo: 'LM-20270102-ABCD', items: [{ brand: 'A', name: 'B', qty: 1 }] });
  assert.equal(noOpt.items[0].optionsText, undefined);
});

test('입금 계좌 설정(GET /api/shop/config) — parseShopBankInfo · 비면 빈 계좌(가짜 계좌 없음)', () => {
  assert.deepEqual(parseShopBankInfo({ bankName: '', accountNumber: '', accountHolder: '주식회사 아무것도두려워말라' }), { ...SHOP_BANK_INFO });
  assert.deepEqual(parseShopBankInfo(null), { ...SHOP_BANK_INFO });
  assert.deepEqual(parseShopBankInfo({ bankName: '국민은행', accountNumber: '' }), { ...SHOP_BANK_INFO }, '한쪽만 있으면 빈 계좌');
  const live = parseShopBankInfo({ bankName: ' 국민은행 ', accountNumber: ' 123-456 ', accountHolder: '' });
  assert.equal(live.bankName, '국민은행');
  assert.equal(live.accountNumber, '123-456');
  assert.equal(live.accountHolder, '주식회사 아무것도두려워말라');
  assert.equal(shopBankInfoReady(live), true);
  assert.equal(shopBankInfoText(live), '국민은행 123-456 (주식회사 아무것도두려워말라)');
  // 앱 소스 — 설정을 불러와 장바구니·주문 시트에 넘긴다
  const shop = read('src/app/shop.tsx');
  assert.ok(shop.includes('apiGetShopConfig'));
  assert.ok(shop.includes('parseShopBankInfo'));
  assert.ok(shop.includes('bankInfo={bankInfo}'));
  const cart = read('src/components/ShopCartSheet.tsx');
  assert.ok(cart.includes('bankInfo?: ShopBankInfo'));
  assert.ok(cart.includes('const bank = bankInfo || SHOP_BANK_INFO;'));
});
