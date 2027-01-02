/**
 * 자재 편집샵 카테고리 격자(펼침) — 순수 계산 (2027-01-02 대표님 통화)
 *
 *  대표님: "전체 누르면 칸은 그대로고 카테고리는 그대로고 상품만 전체로 보이는데, 여기에서 메뉴(카테고리)를
 *  계속 추가했을 때 그거를 사용자들이 편하게 볼 수 있는 방법을 만들어야 될 것 같아."
 *  → 알약 줄 오른쪽 ▾ 을 누르면 전체 카테고리가 격자로 펼쳐진다 (구인구직 공정 바의 펼침 격자와 같은 방식).
 *
 *  · 화면 폭에 맞춰 열 수를 정한다: 좁은 폰 2열 · 보통 폰 3열 · 큰 폰/작은 태블릿 4열 · 넓은 화면 5열.
 *  · 카테고리가 8~12개(+전체)로 늘어도 스크롤 없이 한눈에 들어온다 (3열 기준 5행 · 5열 기준 3행).
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/shopCategoryGrid.test.mjs`.
 */

/** 격자 칸 사이 간격 (px) */
export const SHOP_CAT_GRID_GAP = 8;
/** 펼친 격자 카드의 안쪽 여백 — 테두리 1px 포함해 양쪽에서 이만큼 빠진다(top/bottom 도 10) */
export const SHOP_CAT_GRID_PAD = 10;
/** 격자 카드 안쪽 빼기 — 여백 10 + 테두리 1, 양쪽 */
export const SHOP_CAT_GRID_EDGE = SHOP_CAT_GRID_PAD + 1;
/** 목록 내용의 최대 너비 · 좌우 여백 — shop.tsx 의 CONTENT_MAX(760) · paddingHorizontal 16 과 같은 값 */
export const SHOP_CAT_CONTENT_MAX = 760;
export const SHOP_CAT_CONTENT_PAD = 16;

/** 목록 내용이 실제로 쓰는 안쪽 너비 (px) */
export function shopCategoryInnerWidth(winW: number, maxContent = SHOP_CAT_CONTENT_MAX): number {
  const w = Math.max(0, Number(winW) || 0);
  const capped = Math.min(w, maxContent);
  return Math.max(0, capped - SHOP_CAT_CONTENT_PAD * 2);
}

/** 격자 열 수 — 2 · 3 · 4 · 5 */
export function shopCategoryCols(winW: number, maxContent = SHOP_CAT_CONTENT_MAX): number {
  const w = shopCategoryInnerWidth(winW, maxContent);
  if (w >= 680) return 5;
  if (w >= 520) return 4;
  if (w >= 320) return 3;
  return 2;
}

/** 칸 하나 너비 (px) — 안쪽 너비에서 격자 카드 여백(10+테두리 1)을 빼고, 간격을 빼고 열 수로 나눈다 */
export function shopCategoryCellWidth(
  winW: number,
  maxContent = SHOP_CAT_CONTENT_MAX,
  gap = SHOP_CAT_GRID_GAP,
  edge = SHOP_CAT_GRID_EDGE,
): number {
  const cols = shopCategoryCols(winW, maxContent);
  const g = Math.max(0, gap);
  const e = Math.max(0, edge);
  const w = Math.max(0, shopCategoryInnerWidth(winW, maxContent) - e * 2);
  return Math.max(0, Math.floor((w - g * (cols - 1)) / cols));
}

/** 격자 행 수 — 전체 포함 카테고리 수를 열 수로 나눈 올림 (빈 목록이어도 0행) */
export function shopCategoryRows(count: number, winW: number, maxContent = SHOP_CAT_CONTENT_MAX): number {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (n === 0) return 0;
  return Math.ceil(n / shopCategoryCols(winW, maxContent));
}
