// 실행: node --experimental-strip-types --test tests/shopAddress.test.mjs
// 자재 편집샵 저장 배송지 · 주소 합치기(src/domain/shopAddress.ts) + 주소 검색 화면 연결 (2027-01-02)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  SHOP_ADDRESSES_KEY,
  SHOP_ADDRESS_DEFAULT_LABEL,
  SHOP_ADDRESS_LIMITS,
  SHOP_MAX_ADDRESSES,
  composeShopAddress,
  defaultShopAddress,
  newShopAddressId,
  parseShopAddresses,
  removeShopAddress,
  serializeShopAddresses,
  setDefaultShopAddress,
  shopAddressDraftFromForm,
  shopAddressFormFill,
  shopAddressLine,
  shopPostcodeFromSiteAddress,
  upsertShopAddress,
  validateShopAddressInput,
} from '../src/domain/shopAddress.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const addr = (over = {}) => ({
  id: 'a1',
  label: '사무실',
  recipient: '강경민',
  phone: '010-9497-8540',
  postcode: '04634',
  address: '서울시 중랑구 용마산로 670',
  detail: '3층',
  isDefault: true,
  ...over,
});

test('상수 — 저장 키 · 최대 개수 · 한도', () => {
  assert.equal(SHOP_ADDRESSES_KEY, 'laim:shop:addresses:v1');
  assert.equal(SHOP_MAX_ADDRESSES, 20);
  assert.equal(SHOP_ADDRESS_DEFAULT_LABEL, '배송지');
  assert.equal(SHOP_ADDRESS_LIMITS.siteAddressMax, 200);
});

test('composeShopAddress — [우편번호] 도로명주소 상세주소 · 서버 200자 안으로', () => {
  assert.equal(composeShopAddress('04634', '서울시 중랑구 용마산로 670', '3층'), '[04634] 서울시 중랑구 용마산로 670 3층');
  assert.equal(composeShopAddress('', '서울시 중랑구 용마산로 670', '3층'), '서울시 중랑구 용마산로 670 3층');
  assert.equal(composeShopAddress('04634', '서울시 중랑구 용마산로 670', ''), '[04634] 서울시 중랑구 용마산로 670');
  assert.equal(composeShopAddress('', '', ''), '');
  assert.equal(composeShopAddress(' 046-34 ', '주소', '층'), '[04634] 주소 층');
  assert.ok(composeShopAddress('04634', '가'.repeat(120), '나'.repeat(100)).length <= 200);
  assert.equal(shopPostcodeFromSiteAddress('[04634] 서울시'), '04634');
  assert.equal(shopPostcodeFromSiteAddress('서울시'), '');
  assert.equal(shopAddressLine(addr()), '[04634] 서울시 중랑구 용마산로 670 3층');
  assert.equal(shopAddressLine(null), '');
});

test('parseShopAddresses — 망가진 값 버림 · 기본 배송지는 언제나 하나 · 최신 id 보정', () => {
  assert.deepEqual(parseShopAddresses(null), []);
  assert.deepEqual(parseShopAddresses('nope'), []);
  assert.deepEqual(parseShopAddresses('{"a":1}'), []);
  const list = parseShopAddresses(
    JSON.stringify([
      addr({ id: 'a1', isDefault: false }),
      addr({ id: '', label: '충인동 현장', address: '서울시 중구 충인동 1', isDefault: true }),
      { label: '주소 없음' },
      addr({ id: 'a1', label: '중복 id', isDefault: false }),
      addr({ id: 'a3', label: '집', address: '서울시 송파구', isDefault: true }),
    ]),
  );
  assert.equal(list.length, 3, '주소 없는 항목·중복 id 는 버린다');
  assert.equal(list.filter((a) => a.isDefault).length, 1, '기본은 하나만');
  assert.equal(list.find((a) => a.isDefault).label, '충인동 현장', '여러 개가 기본으로 표시되면 첫 번째 것만');
  for (const a of list) assert.ok(a.id, 'id 가 비면 채운다');
  const noDefault = parseShopAddresses(JSON.stringify([addr({ isDefault: false }), addr({ id: 'a2', isDefault: false })]));
  assert.equal(noDefault[0].isDefault, true, '표시된 기본이 없으면 첫 항목');
  assert.equal(noDefault.filter((a) => a.isDefault).length, 1);
  const round = parseShopAddresses(serializeShopAddresses([addr()]));
  assert.deepEqual(round[0], addr());
  const many = Array.from({ length: SHOP_MAX_ADDRESSES + 5 }, (_, i) => addr({ id: `x${i}`, label: `배송지${i}` }));
  assert.equal(parseShopAddresses(JSON.stringify(many)).length, SHOP_MAX_ADDRESSES);
});

test('defaultShopAddress · upsertShopAddress — 새 배송지 추가 · 기본 지정 · 기존 갱신', () => {
  assert.equal(defaultShopAddress([]), null);
  let list = upsertShopAddress([], { label: '사무실', recipient: '강경민', phone: '010-9497-8540', postcode: '04634', address: '서울시 중랑구', detail: '3층' });
  assert.equal(list.length, 1);
  assert.equal(list[0].isDefault, true, '첫 배송지는 자동으로 기본');
  assert.ok(list[0].id);
  list = upsertShopAddress(list, { label: '충인동 현장', recipient: '강경민', phone: '01094978540', postcode: '04555', address: '서울시 중구 충인동 1', detail: '' });
  assert.equal(list.length, 2);
  assert.equal(list[0].label, '충인동 현장', '새 배송지는 맨 앞');
  assert.equal(list.filter((a) => a.isDefault).length, 1);
  assert.equal(defaultShopAddress(list).label, '사무실', '기본은 그대로');
  list = upsertShopAddress(list, { label: '충인동 현장', recipient: '강경민', phone: '01094978540', postcode: '04555', address: '서울시 중구 충인동 1', detail: '2층', isDefault: true });
  assert.equal(list.length, 2, '같은 id/주소는 교체');
  assert.equal(list[0].detail, '2층');
  assert.equal(list.filter((a) => a.isDefault).length, 1);
  assert.equal(list.find((a) => a.isDefault).label, '충인동 현장', 'isDefault 를 주면 그 항목만 기본');
  const id = list[0].id;
  list = upsertShopAddress(list, { ...list[0], detail: '4층' });
  assert.equal(list.find((a) => a.id === id).detail, '4층', '기존 항목 갱신');
  assert.equal(list.find((a) => a.id === id).isDefault, true, '기본 여부 유지');
  assert.equal(newShopAddressId(1798819275574, 0.5).startsWith('addr-'), true);
});

test('removeShopAddress · setDefaultShopAddress — 삭제하면 기본이 옮겨간다', () => {
  let list = [addr({ id: 'a1', isDefault: true }), addr({ id: 'a2', label: '충인동 현장', isDefault: false })];
  list = removeShopAddress(list, 'zzz');
  assert.equal(list.length, 2);
  list = removeShopAddress(list, 'a1');
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'a2');
  assert.equal(list[0].isDefault, true, '기본을 지우면 남은 첫 항목이 기본');
  list = [addr({ id: 'a1', isDefault: true }), addr({ id: 'a2', isDefault: false })];
  list = setDefaultShopAddress(list, 'a2');
  assert.equal(list.find((a) => a.id === 'a2').isDefault, true);
  assert.equal(list.find((a) => a.id === 'a1').isDefault, false);
  assert.equal(setDefaultShopAddress(list, 'nope').filter((a) => a.isDefault).length, 1, '없는 id 는 그대로');
});

test('validateShopAddressInput — 받는 사람 · 연락처 · 주소', () => {
  const ok = validateShopAddressInput({ label: '', recipient: '강경민', phone: '010-9497-8540', postcode: '04634', address: '서울시 중랑구 용마산로 670', detail: '3층' });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.label, '배송지');
  const noName = validateShopAddressInput({ recipient: '강', phone: '010-9497-8540', address: '주소' });
  assert.equal(noName.ok, false);
  assert.ok(noName.errors.recipient);
  const badPhone = validateShopAddressInput({ recipient: '강경민', phone: '1234', address: '주소' });
  assert.equal(badPhone.ok, false);
  assert.ok(badPhone.errors.phone);
  const noAddr = validateShopAddressInput({ recipient: '강경민', phone: '010-9497-8540', address: '' });
  assert.ok(noAddr.errors.address);
  const longDetail = validateShopAddressInput({ recipient: '강경민', phone: '010-9497-8540', address: '주소', detail: 'x'.repeat(101) });
  assert.ok(longDetail.errors.detail);
});

test('폼 ↔ 배송지 — 자동 채움 · 저장 초안(주소 검색 · 직접 입력)', () => {
  const a = addr();
  const fill = shopAddressFormFill(a);
  assert.equal(fill.customerName, '강경민');
  assert.equal(fill.phone, '010-9497-8540');
  assert.equal(fill.siteAddress, '[04634] 서울시 중랑구 용마산로 670 3층');
  assert.deepEqual(shopAddressFormFill(null), { customerName: '', phone: '', postcode: '', address: '', detail: '', siteAddress: '' });
  const draft = shopAddressDraftFromForm({
    label: '충인동', customerName: '강경민', phone: '010-9497-8540', postcode: '04555', address: '서울시 중구 충인동 1', detail: '2층', siteAddress: '[04555] 서울시 중구 충인동 1 2층',
  });
  assert.deepEqual(draft, { label: '충인동', recipient: '강경민', phone: '010-9497-8540', postcode: '04555', address: '서울시 중구 충인동 1', detail: '2층' });
  const manual = shopAddressDraftFromForm({
    label: '', customerName: '강경민', phone: '010-9497-8540', detail: '', siteAddress: '[04634] 서울시 중랑구 용마산로 670',
  });
  assert.equal(manual.address, '서울시 중랑구 용마산로 670');
  assert.equal(manual.postcode, '04634');
  assert.equal(manual.label, '배송지');
});

test('소스 — 주문 폼에 주소 검색 · 저장 배송지 · 다음에도 쓰기 · 바로구매 수량 스테퍼가 연결돼 있다', () => {
  const cart = read('src/components/ShopCartSheet.tsx');
  for (const s of [
    'ShopPostcodeView',
    'loadShopAddresses',
    'saveShopAddress',
    'deleteShopAddress',
    'makeDefaultShopAddress',
    'defaultShopAddress',
    'composeShopAddress',
    'shopAddressDraftFromForm',
    'shop-address-search',
    'shop-saved-addresses',
    'shop-address-save-toggle',
    'shop-direct-qty',
    '다음에도 쓰기',
    '주소 검색',
    '저장 배송지',
    "view === 'postcode'",
    'scrollEnabled={view !== \'postcode\'}',
  ]) {
    assert.ok(cart.includes(s), `ShopCartSheet: ${s}`);
  }
  // 바로구매 수량은 폼 안 상태(directQty)로만 바꾼다 — 장바구니(setShopCartQty)는 건드리지 않는다
  assert.ok(cart.includes('setDirectQty'));
  assert.ok(cart.includes('directQty'));
  assert.ok(cart.includes('qty: Math.max(1, Math.min(SHOP_MAX_QTY, Math.floor(Number(directQty) || 1)))'));
  const post = read('src/components/ShopPostcodeView.tsx');
  assert.ok(post.includes("from 'react-native-webview'"));
  assert.ok(post.includes('SHOP_POSTCODE_PAGE_URL'));
  assert.ok(post.includes('React.createElement(\'iframe\''));
  assert.ok(post.includes('parseShopPostcodeMessage'));
  const util = read('src/utils/shop.ts');
  assert.ok(util.includes('SHOP_ADDRESSES_KEY'));
  assert.ok(util.includes('loadShopAddresses'));
  assert.ok(util.includes('saveShopAddress'));
  const sheet = read('src/components/BottomSheet.tsx');
  assert.ok(sheet.includes('scrollEnabled?: boolean;'));
  assert.ok(sheet.includes('scrollEnabled={scrollEnabled}'));
});
