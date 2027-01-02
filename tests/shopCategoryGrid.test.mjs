// 실행: node --experimental-strip-types --test tests/shopCategoryGrid.test.mjs
// 자재 편집샵 카테고리 격자 펼침 (2027-01-02 대표님 통화) — 열 수·칸 너비 계산 + 화면 소스 검증
//
//  대표님: "여기에서 메뉴(카테고리)를 계속 추가했을 때 그거를 사용자들이 편하게 볼 수 있는 방법을 만들어야 될 것 같아."
//  → 알약 줄 오른쪽 ▾(shop-cat-more)을 누르면 전체 카테고리 격자(shop-cat-grid)가 펼쳐진다 —
//    구인구직 공정 바(ProcessBar)의 펼침 격자와 같은 방식(바깥 탭으로 닫힘 · 하나 고르면 필터 + 접힘).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  SHOP_CAT_GRID_EDGE,
  SHOP_CAT_GRID_GAP,
  shopCategoryCellWidth,
  shopCategoryCols,
  shopCategoryInnerWidth,
  shopCategoryRows,
} from '../src/domain/shopCategoryGrid.ts';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('열 수 — 좁은 폰 2 · 보통 폰 3 · 큰 폰/작은 태블릿 4 · 넓은 화면 5', () => {
  assert.equal(shopCategoryCols(320), 2); // iPhone SE 1세대 폭
  assert.equal(shopCategoryCols(360), 3);
  assert.equal(shopCategoryCols(390), 3); // iPhone 16e/14
  assert.equal(shopCategoryCols(402), 3); // iPhone 16 Pro
  assert.equal(shopCategoryCols(430), 3);
  assert.equal(shopCategoryCols(600), 4);
  assert.equal(shopCategoryCols(768), 5); // iPad 세로
  assert.equal(shopCategoryCols(1024), 5); // 내용은 760 으로 묶여 그 이상 늘지 않는다
  assert.equal(shopCategoryCols(0), 2);
});

test('칸 너비 — 안쪽 너비 안에서 간격을 빼고 열 수로 나눈다 (넘치지 않는다)', () => {
  for (const winW of [320, 390, 402, 430, 600, 768, 1024]) {
    const cols = shopCategoryCols(winW);
    // 격자 카드 안쪽 너비(내용 안쪽 너비 − 여백 10 − 테두리 1, 양쪽)
    const inner = shopCategoryInnerWidth(winW) - SHOP_CAT_GRID_EDGE * 2;
    const cellW = shopCategoryCellWidth(winW);
    assert.ok(cellW > 0, `${winW}: cellW`);
    // 칸 수 × 너비 + 간격 ≤ 격자 카드 안쪽 너비 (한 줄에 정확히 cols 개가 들어간다 — 줄바꿈 없음)
    assert.ok(cols * cellW + SHOP_CAT_GRID_GAP * (cols - 1) <= inner, `${winW}: ${cols}×${cellW}`);
    assert.ok(inner - (cols * cellW + SHOP_CAT_GRID_GAP * (cols - 1)) < cols, `${winW}: 나머지는 한 칸 미만`);
    // 한 칸을 더 넣으면 넘친다 — 그래야 화면 폭이 바뀌어도 cols 열이 유지된다
    assert.ok(cols * cellW + cols + SHOP_CAT_GRID_GAP * cols > inner, `${winW}: ${cols}열 유지`);
  }
  assert.equal(shopCategoryInnerWidth(390), 358);
  assert.equal(shopCategoryCellWidth(390), Math.floor((358 - 22 - 8 * 2) / 3)); // 106
  assert.equal(shopCategoryCellWidth(768), Math.floor((728 - 22 - 8 * 4) / 5)); // 134
});

test('8~12개(+전체)가 돼도 스크롤 없이 한눈에 — 행 수', () => {
  // 지금(전체 + 5개 = 6칸) — 폰 3열 2행
  assert.equal(shopCategoryRows(6, 390), 2);
  // 카테고리가 12개(전체 포함 13칸)로 늘어도 폰 3열 5행 · 태블릿 5열 3행
  assert.equal(shopCategoryRows(13, 390), 5);
  assert.equal(shopCategoryRows(13, 768), 3);
  // 12개(전체 없이)도 같다
  assert.equal(shopCategoryRows(12, 390), 4);
  assert.equal(shopCategoryRows(0, 390), 0);
});

test('소스 — 알약 줄 오른쪽 ▾ 펼침 버튼 · 전체 카테고리 격자 · 접힘 동작', () => {
  const shop = read('src/app/shop.tsx');
  // 펼침 상태는 화면이 소유한다 (바깥 탭으로 닫히는 배경을 화면에 그린다 — 구인구직 공정 바와 같은 패턴)
  assert.ok(shop.includes('const [catOpen, setCatOpen] = useState(false);'));
  // 고정 펼침 버튼 — 알약 줄 오른쪽, ▾/▴, 접근성 이름
  assert.ok(shop.includes('testID="shop-cat-more"'));
  assert.ok(shop.includes('accessibilityLabel="카테고리 전체 보기"'));
  assert.ok(shop.includes('accessibilityState={{ expanded: catOpen }}'));
  assert.ok(shop.includes("name={catOpen ? 'chevron-up' : 'chevron-down'}"));
  assert.ok(shop.includes('style={[styles.catMoreBtn, catOpen && styles.catMoreBtnOn]}'));
  // 가로 스크롤 알약은 그대로 + 오른쪽 펼침 버튼이 한 줄에 선다
  assert.ok(shop.includes('<View style={styles.catRow}>'));
  assert.ok(shop.includes('contentContainerStyle={styles.pillRow}'));
  assert.ok(shop.includes('style={styles.pillScroll}'));
  assert.ok(shop.includes('styles.pillOn'));
  // 펼친 격자 — 전체 포함 pills 전부 · 이름 + 종수 · 선택 강조 · 누르면 필터 + 접힘
  const grid = shop.slice(shop.indexOf('testID="shop-cat-grid"'));
  assert.ok(grid.includes('pills.map((c) => {'));
  assert.ok(grid.includes('testID={`shop-cat-cell-${c.key}`}'));
  assert.ok(grid.includes('{c.label}'));
  assert.ok(grid.includes('{c.count}종'));
  assert.ok(grid.includes('style={[styles.catCell, { width: catCellW }, on && styles.catCellOn]}'));
  assert.ok(grid.includes('setCat(c.key);'));
  assert.ok(grid.includes('setCatOpen(false);'));
  // 칸 너비·열 수는 순수 모듈에서
  assert.ok(shop.includes('const catCols = shopCategoryCols(winW, CONTENT_MAX);'));
  assert.ok(shop.includes('const catCellW = shopCategoryCellWidth(winW, CONTENT_MAX);'));
  // 바깥(배경) 탭으로 접힘 — 구인구직 panelBackdrop 과 같은 zIndex 5 / 카테고리 바는 zIndex 10
  assert.ok(shop.includes('style={styles.catBackdrop}'));
  assert.ok(shop.includes('accessibilityLabel="카테고리 선택 닫기"'));
  assert.ok(shop.includes('catBar: { marginTop: 10, marginBottom: 12, zIndex: 10 }'));
  assert.ok(shop.includes('zIndex: 5,'));
  // 검색(입력·포커스) 이면 접힘
  assert.ok(shop.includes('if (catOpen) setCatOpen(false);'));
  // 시트(상세 · 장바구니 · 스크랩)가 열리면 접힘
  assert.ok(shop.includes('if (detail || cartOpen || scrapOpen) setCatOpen(false);'));
  // 기존 검색·카테고리 필터·상품 목록 동작은 그대로
  // 2027-01-02: 세일 필터까지 적용 — filterShopProducts 기본 목록은 그대로 쓴다
  assert.ok(shop.includes('const base = filterShopProducts(items, activeCat, query);'));
  assert.ok(shop.includes('placeholder="브랜드 · 상품명 · 규격 검색"'));
});
