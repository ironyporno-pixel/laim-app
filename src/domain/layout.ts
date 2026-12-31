/**
 * 라임 앱 반응형 레이아웃 기준 (2026-12-31 — 태블릿·접는 폰·가로 화면)
 *
 *  · 휴대폰(<600)은 지금 레이아웃을 그대로 둔다 — 모든 값이 기존과 같아야 한다.
 *  · 접는 폰 펼침(≈700) · 작은 분할창(600~739): 2열 목록 · 3열 도구 · 여백 24
 *  · 태블릿(≥740): 2~3열 목록 · 4~5열 도구 · 여백 32 · 시트 최대 560
 *  · 넓은 화면(≥900): 하단 도크 대신 왼쪽 세로 레일 내비게이션(RAIL_WIDTH)
 *
 *  React Native 를 쓰지 않는 순수 모듈 — node 테스트(tests/layout.test.mjs)로 검증한다.
 */

/** 화면 폭 기준점 (pt) */
export const LAYOUT_BREAKS = {
  /** 접는 폰 펼침 · 작은 태블릿 분할창 시작 */
  fold: 600,
  /** 태블릿 시작 (아이패드 미니 744 · 일반 아이패드 820) */
  tablet: 740,
  /** 왼쪽 레일 내비게이션으로 전환 */
  rail: 900,
  /** 목록 3열 */
  threeCol: 1000,
  /** 도구 5열 */
  fiveCol: 1100,
} as const;

/** 왼쪽 세로 레일 내비게이션 폭 */
export const RAIL_WIDTH = 96;

export interface Layout {
  width: number;
  height: number;
  isLandscape: boolean;
  /** < 600 — 휴대폰(세로 고정). 기존 레이아웃 그대로 */
  phone: boolean;
  /** 600 ~ 739 — 접는 폰 펼침 · 좁은 분할창 */
  fold: boolean;
  /** ≥ 740 — 태블릿 */
  tablet: boolean;
  /** ≥ 900 — 탭 화면은 왼쪽 세로 레일 내비 */
  rail: boolean;
  /** 목록·피드 그리드 열 수 (1 · 2 · 3) */
  columns: number;
  /** 도구 그리드 열 수 (2 · 3 · 4 · 5) */
  toolColumns: number;
  /** 화면 좌우 기본 여백 */
  gutter: number;
  /** 글·상세 읽기 단의 최대 폭 */
  contentMax: number;
  /** 목록·그리드 단의 최대 폭 */
  gridMax: number;
  /** 레일이 차지하는 왼쪽 폭 (레일이 아니면 0) — 탭 화면이 이만큼 왼쪽을 비운다 */
  navWidth: number;
  /** 레일을 뺀 실제 화면 폭 */
  usableWidth: number;
  /** 바텀시트 판의 최대 폭 */
  sheetMaxWidth: number;
  /** 하단 도크 필의 최대 폭 (레일이면 0 — 도크를 그리지 않는다) */
  dockMaxWidth: number;
}

export function getLayout(width: number, height: number): Layout {
  const w = Number.isFinite(width) && width > 0 ? width : 390;
  const h = Number.isFinite(height) && height > 0 ? height : 844;
  const phone = w < LAYOUT_BREAKS.fold;
  const fold = w >= LAYOUT_BREAKS.fold && w < LAYOUT_BREAKS.tablet;
  const tablet = w >= LAYOUT_BREAKS.tablet;
  const rail = w >= LAYOUT_BREAKS.rail;
  const gutter = phone ? 16 : fold ? 24 : 32;
  const columns = w < LAYOUT_BREAKS.fold ? 1 : w < LAYOUT_BREAKS.threeCol ? 2 : 3;
  const toolColumns = w < LAYOUT_BREAKS.fold ? 2 : w < LAYOUT_BREAKS.tablet ? 3 : w < LAYOUT_BREAKS.fiveCol ? 4 : 5;
  const contentMax = phone ? 640 : 760;
  const gridMax = phone ? 640 : 1240;
  const navWidth = rail ? RAIL_WIDTH : 0;
  const usableWidth = Math.max(0, w - navWidth);
  const sheetMaxWidth = phone ? w : 560;
  const dockMaxWidth = rail ? 0 : phone ? w : 480;
  return {
    width: w,
    height: h,
    isLandscape: w > h,
    phone,
    fold,
    tablet,
    rail,
    columns,
    toolColumns,
    gutter,
    contentMax,
    gridMax,
    navWidth,
    usableWidth,
    sheetMaxWidth,
    dockMaxWidth,
  };
}

/** 그리드가 실제로 쓰는 안쪽 폭 (여백 제외) */
export function gridAreaWidth(layout: Layout, maxWidth: number = layout.gridMax): number {
  return Math.max(0, Math.min(layout.usableWidth, maxWidth) - layout.gutter * 2);
}

/** 목록 그리드 한 칸의 폭 — 1열(휴대폰)이면 0 (폭을 정하지 않고 원래 목록 그대로) */
export function gridItemWidth(layout: Layout, gap: number, maxWidth: number = layout.gridMax): number {
  if (layout.columns <= 1) return 0;
  const cols = Math.max(1, Math.floor(layout.columns));
  const inner = gridAreaWidth(layout, maxWidth) - gap * (cols - 1);
  return Math.floor(inner / cols);
}

/** 도구 그리드 한 칸의 폭 — 휴대폰은 기존처럼 최대 560 단 안에서 2열 */
export function toolBoxWidth(layout: Layout, gap: number, maxWidth: number = 1180): number {
  const cols = Math.max(1, Math.floor(layout.toolColumns));
  const cap = layout.phone ? 560 : maxWidth;
  const inner = Math.max(0, Math.min(layout.usableWidth, cap) - layout.gutter * 2) - gap * (cols - 1);
  return Math.floor(Math.max(0, inner) / cols);
}

/** 휴대폰을 세로로 고정할지 — 화면의 짧은 변이 600 미만이면 휴대폰(세로 고정), 이상이면 태블릿·폴드 펼침(자유 회전) */
export function shouldLockPortrait(screenWidth: number, screenHeight: number): boolean {
  return Math.min(screenWidth, screenHeight) < LAYOUT_BREAKS.fold;
}

/** 고정 하단 바가 읽기 단(contentMax) 밖으로 넘지 않게 좌우에 비울 폭 */
export function sideInsetFor(width: number, maxWidth: number): number {
  return Math.max(0, Math.round((width - maxWidth) / 2));
}
