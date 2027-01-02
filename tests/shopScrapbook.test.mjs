// 실행: node --experimental-strip-types --test tests/shopScrapbook.test.mjs
// 자재 편집샵 — 현장별 스크랩북 (자재 찜 폴더 · 2027-01-02 · 3차)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  SHOP_SCRAPBOOKS_KEY,
  SHOP_SCRAPBOOK_LIMITS,
  SHOP_SCRAP_DEFAULT_ID,
  SHOP_SCRAP_DEFAULT_NAME,
  addScrapItem,
  createScrapbook,
  defaultFolder,
  deleteScrapbook,
  isItemScrapped,
  parseShopScrapbooks,
  removeScrapItem,
  renameScrapbook,
  scrapCartNotice,
  scrapCount,
  scrapFoldersForItem,
  scrapItemKey,
  scrapItemToCartLine,
  scrapItemsForCart,
  serializeShopScrapbooks,
  validateScrapbookName,
} from '../src/domain/shopScrapbook.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('기본 폴더 — 처음이면 「기본 찜」 하나 · 망가진 값도 안전하게', () => {
  assert.equal(SHOP_SCRAPBOOKS_KEY, 'laim:shop:scrapbooks:v1');
  assert.equal(SHOP_SCRAP_DEFAULT_ID, 'default');
  assert.equal(SHOP_SCRAP_DEFAULT_NAME, '기본 찜');
  for (const raw of [null, '', 'not json', '{}', '[]', '123']) {
    const list = parseShopScrapbooks(raw);
    assert.equal(list.length, 1, String(raw));
    assert.equal(list[0].id, 'default');
    assert.equal(list[0].name, '기본 찜');
    assert.deepEqual(list[0].items, []);
  }
  // 기본 폴더가 없는 저장값이면 맨 앞에 만들어 준다
  const noDefault = parseShopScrapbooks(JSON.stringify([{ id: 'sb-a', name: '잠실 17평', items: [] }]));
  assert.equal(noDefault[0].id, 'default');
  assert.equal(noDefault[1].name, '잠실 17평');
  // 잘못된 자재·중복 id·중복 자재는 버린다
  const messy = parseShopScrapbooks(
    JSON.stringify([
      { id: 'sb-a', name: '  잠실   17평 ', items: [{ sku: 'lm-hw-01', qty: 2, options: { size: '192', finish: 'steel' } }, { sku: 'LM-HW-01', qty: 5, options: { finish: 'steel', size: '192' } }, { sku: '' }, null, { sku: 'LM-HW-02', qty: 0 }] },
      { id: 'sb-a', name: '중복 id' },
      { id: 'sb-b', name: '' },
    ]),
  );
  assert.equal(messy.length, 3, 'default + sb-a + sb-b');
  const a = messy.find((f) => f.id === 'sb-a');
  assert.equal(a.name, '잠실 17평');
  assert.equal(a.items.length, 2, '같은 상품·옵션 중복은 한 번만');
  assert.equal(a.items[0].sku, 'LM-HW-01');
  assert.deepEqual(a.items[0].options, { finish: 'steel', size: '192' });
  assert.equal(a.items[1].qty, 1, '수량 0 은 1 로');
  assert.equal(messy.find((f) => f.id === 'sb-b').name, '스크랩');
});

test('폴더 만들기 · 이름 바꾸기 · 지우기 — 검증과 기본 폴더 보호', () => {
  const base = parseShopScrapbooks(null);
  assert.equal(validateScrapbookName(base, '').ok, false);
  assert.ok(validateScrapbookName(base, '').error.includes('이름을 입력'));
  assert.equal(validateScrapbookName(base, '가'.repeat(25)).ok, false);
  assert.equal(validateScrapbookName(base, '가'.repeat(24)).ok, true);
  assert.equal(validateScrapbookName(base, '기본 찜').ok, false, '같은 이름');
  assert.ok(validateScrapbookName(base, '기본 찜').error.includes('같은 이름'));

  const c1 = createScrapbook(base, '잠실 17평');
  assert.equal(c1.error, '');
  assert.equal(c1.list.length, 2);
  assert.equal(c1.folder.name, '잠실 17평');
  assert.notEqual(c1.folder.id, 'default');
  const c1dup = createScrapbook(c1.list, '잠실 17평');
  assert.equal(c1dup.folder, null);
  assert.ok(c1dup.error.includes('같은 이름'));
  const c2 = createScrapbook(c1.list, '충인동 현장');
  assert.equal(c2.list.length, 3);

  // 이름 바꾸기 — 자기 이름 그대로는 허용, 다른 폴더 이름은 불가, 기본 폴더도 이름은 바꿀 수 있다
  assert.equal(renameScrapbook(c2.list, c1.folder.id, '잠실 17평').error, '');
  assert.ok(renameScrapbook(c2.list, c1.folder.id, '충인동 현장').error.includes('같은 이름'));
  const renamed = renameScrapbook(c2.list, 'default', '사무실 찜');
  assert.equal(renamed.error, '');
  assert.equal(renamed.list.find((f) => f.id === 'default').name, '사무실 찜');

  // 기본 폴더는 지울 수 없다 · 사용자 폴더는 지운다
  assert.ok(deleteScrapbook(c2.list, 'default').error.includes('기본 폴더'));
  const del = deleteScrapbook(c2.list, c1.folder.id);
  assert.equal(del.error, '');
  assert.equal(del.list.length, 2);
  assert.equal(del.list.some((f) => f.id === c1.folder.id), false);

  // 폴더 상한
  let many = base;
  for (let i = 0; i < SHOP_SCRAPBOOK_LIMITS.foldersMax; i++) many = createScrapbook(many, `현장 ${i}`).list;
  assert.equal(many.length, SHOP_SCRAPBOOK_LIMITS.foldersMax);
  assert.ok(createScrapbook(many, '하나 더').error.includes('까지 만들 수'));
});

test('자재 담기 · 빼기 — 고른 옵션까지 저장 · 같은 자재는 한 번만', () => {
  let list = parseShopScrapbooks(null);
  const before = Date.now();
  const r1 = addScrapItem(list, 'default', { sku: 'lm-hw-01', qty: 2, options: { size: '192', finish: 'matte-black' } }, before + 1);
  assert.equal(r1.added, true);
  list = r1.list;
  assert.equal(list[0].items.length, 1);
  assert.deepEqual(list[0].items[0], { sku: 'LM-HW-01', qty: 2, options: { finish: 'matte-black', size: '192' }, addedAt: before + 1 });
  // 같은 자재·옵션 다시 → 새로 넣지 않는다
  const r2 = addScrapItem(list, 'default', { sku: 'LM-HW-01', qty: 1, options: { finish: 'matte-black', size: '192' } }, before + 2);
  assert.equal(r2.added, false);
  assert.equal(r2.error, '');
  assert.equal(r2.list[0].items.length, 1);
  // 옵션이 다르면 다른 자재
  const r3 = addScrapItem(r2.list, 'default', { sku: 'LM-HW-01', qty: 1, options: { finish: 'steel', size: '192' } }, before + 3);
  assert.equal(r3.added, true);
  list = r3.list;
  assert.equal(list[0].items.length, 2);
  assert.equal(list[0].items[0].addedAt, before + 3, '새로 담은 것이 맨 앞');
  // 옵션 없는 자재 · 없는 폴더 · 빈 sku
  list = addScrapItem(list, 'default', { sku: 'LM-TL-01', qty: 9999 }).list;
  assert.equal(list[0].items[0].qty, SHOP_SCRAPBOOK_LIMITS.itemQtyMax);
  assert.equal(addScrapItem(list, 'nope', { sku: 'LM-TL-01' }).error, '폴더를 찾을 수 없어요.');
  assert.equal(addScrapItem(list, 'default', { sku: '' }).error, '상품을 찾을 수 없어요.');

  // 다른 폴더로 나눠 담기
  const made = createScrapbook(list, '충인동 현장');
  list = addScrapItem(made.list, made.folder.id, { sku: 'LM-LT-01', qty: 1 }).list;
  assert.equal(scrapCount(list), 4);
  assert.equal(defaultFolder(list).id, 'default');
  const k1 = scrapItemKey({ sku: 'LM-HW-01', options: { finish: 'matte-black', size: '192' } });
  assert.equal(k1, scrapItemKey({ sku: 'lm-hw-01', options: { size: '192', finish: 'matte-black' } }), '옵션 순서 무관');
  assert.notEqual(k1, scrapItemKey({ sku: 'LM-HW-01', options: { finish: 'steel', size: '192' } }));
  assert.equal(isItemScrapped(list, { sku: 'LM-HW-01', options: { finish: 'matte-black', size: '192' } }), true);
  assert.equal(isItemScrapped(list, { sku: 'LM-LT-01' }), true);
  assert.equal(isItemScrapped(list, { sku: 'LM-SW-01' }), false);
  assert.deepEqual(scrapFoldersForItem(list, { sku: 'LM-LT-01' }).map((f) => f.name), ['충인동 현장']);

  // 빼기 — 그 자재만
  const removed = removeScrapItem(list, 'default', k1);
  assert.equal(removed.find((f) => f.id === 'default').items.length, 2);
  assert.equal(removed.find((f) => f.name === '충인동 현장').items.length, 1);
  // 저장 → 다시 읽기 그대로
  const again = parseShopScrapbooks(serializeShopScrapbooks(removed));
  assert.equal(scrapCount(again), 3);
  assert.equal(again.find((f) => f.name === '충인동 현장').items[0].sku, 'LM-LT-01');
});

test('장바구니에 한 번에 담기 — 품절·없는 상품은 자동 제외하고 안내', () => {
  const items = [
    { sku: 'LM-HW-01', qty: 2, options: { finish: 'steel', size: '192' }, addedAt: 1 },
    { sku: 'LM-HW-02', qty: 1, addedAt: 2 },
    { sku: 'LM-TL-01', qty: 3, addedAt: 3 },
    { sku: 'LM-GONE', qty: 1, addedAt: 4 },
  ];
  const bySku = {
    'LM-HW-01': { name: '가구 손잡이', isSoldOut: false },
    'LM-HW-02': { name: '가구 손잡이 소', isSoldOut: true },
    'LM-TL-01': { name: '포세린 타일', isSoldOut: false },
  };
  const res = scrapItemsForCart(items, bySku);
  assert.equal(res.added.length, 2);
  assert.deepEqual(res.added[0], { sku: 'LM-HW-01', qty: 2, options: { finish: 'steel', size: '192' } });
  assert.deepEqual(res.added[1], { sku: 'LM-TL-01', qty: 3 });
  assert.deepEqual(res.skippedSoldOut, ['가구 손잡이 소']);
  assert.deepEqual(res.skippedUnknown, ['LM-GONE']);
  assert.equal(scrapCartNotice(res), '2종을 장바구니에 담았어요 · 품절 1종은 빼고 담았어요 · 지금 취급하지 않는 1종은 뺐어요');
  // 모두 품절이면 담은 것 없음
  const none = scrapItemsForCart([items[1]], bySku);
  assert.equal(none.added.length, 0);
  assert.equal(scrapCartNotice(none), '품절 1종은 빼고 담았어요');
  assert.deepEqual(scrapItemToCartLine(items[0]), { sku: 'LM-HW-01', qty: 2, options: { finish: 'steel', size: '192' } });
  assert.deepEqual(scrapItemToCartLine(items[1]), { sku: 'LM-HW-02', qty: 1 });
  // 고른 것이 없으면 빈 안내
  assert.equal(scrapCartNotice({ added: [], skippedSoldOut: [], skippedUnknown: [] }), '');
});

test('소스 — 스크랩북이 앱 화면에 붙어 있다 (헤더 진입 · 카드/상세 북마크 · 폴더 고르기 · 장바구니 담기)', () => {
  const sheet = read('src/components/ShopScrapSheet.tsx');
  for (const s of [
    'laim:shop:scrapbooks',
    'shop-scrap-pick', 'shop-scrap-list', 'shop-scrap-new-toggle', 'shop-scrap-new-name',
    'shop-scrap-folder-add', 'shop-scrap-rename-input', 'shop-scrap-check-all', 'shop-scrap-item-',
    '새 폴더 만들어 담기', '폴더 이름 바꾸기', '폴더 지우기', '전체 선택', '장바구니에 담기',
    'scrapItemsForCart', 'addShopCartItem', '이름 바꾸기',
  ]) {
    if (s === 'laim:shop:scrapbooks') continue;
    assert.ok(sheet.includes(s), `ShopScrapSheet: ${s}`);
  }
  assert.ok(!sheet.includes('<Modal'), '시트 안에서만 화면을 바꾼다');
  const utils = read('src/utils/shop.ts');
  for (const s of ['SHOP_SCRAPBOOKS_KEY', 'loadShopScrapbooks', 'createShopScrapbook', 'renameShopScrapbook', 'deleteShopScrapbook', 'addShopScrapItem', 'removeShopScrapItem']) {
    assert.ok(utils.includes(s), `utils: ${s}`);
  }
  const domain = read('src/domain/shopScrapbook.ts');
  assert.ok(domain.includes("'laim:shop:scrapbooks:v1'") && domain.includes("'기본 찜'"));
  const shop = read('src/app/shop.tsx');
  for (const s of [
    'ShopScrapSheet', 'shop-scrap-pill', 'scrapFromDetail', 'openScrapList', 'pendingScrapRef', 'isItemScrapped',
  ]) {
    assert.ok(shop.includes(s), `shop.tsx: ${s}`);
  }
  // 2027-01-02 카드 최종안 — 목록 카드의 북마크 버튼은 뺐다(상세에서만). 스크랩 입구는 헤더 알약 + 상세 북마크
  assert.ok(!shop.includes('shop-scrap-add-'), '카드 북마크 버튼 제거');
  assert.ok(!shop.includes('scrapFromCard'), '카드 스크랩 함수 제거');
  const detail = read('src/components/ShopDetailSheet.tsx');
  for (const s of ['onScrap', 'shop-detail-scrap', 'bookmark-outline', '스크랩에 담기']) assert.ok(detail.includes(s), `ShopDetailSheet: ${s}`);
  const contrast = read('scripts/check-contrast.mjs');
  assert.ok(contrast.includes("'src/components/ShopScrapSheet.tsx'"));
});
