/**
 * 공정 바(ProcessBar) · 펼침 `공정 선택` 패널 레이아웃 상수와 한 화면 피트 계산.
 * React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/orbDock.test.mjs`.
 *
 * 2027-01-01 대표님 `IMG_5402`:
 *  · 선택 표시는 풍선(배경 채움 + 밑줄)이 아니라 **얇은 1px 라임 선택 테두리**만 — 절제된 정밀 기기 감성.
 *  · 펼친 4×6 그리드 맨 아래 줄(유리 · 설계 · 디자인 · 기타)이 반투명 하단 도크 뒤에 걸려 가려지던 문제 →
 *    칸 높이(54) · 줄 간격(6) · 아이콘(17)을 조여 390×844 · 402×874 화면에서 패널 전체가
 *    도크(와 도크 위로 솟은 오브)보다 위에 깔끔하게 들어오게 했다.
 */

export const PROCESS_BAR_METRICS = {
  /** 한 줄 유리 캡슐 바 */
  capsuleH: 60,
  itemW: 64,
  divW: 1,
  allW: 66,
  /** 선택 테두리 상자 — 풍선 채움 0%, 1px 라임 헤어라인 */
  selW: 56,
  selH: 44,
  selRadius: 15,
  selBorder: 1,
  /** 펼침 `공정 선택` 패널 */
  panelMarginTop: 10,
  panelPadX: 12,
  panelPadTop: 10,
  panelPadBottom: 10,
  panelBorder: 1,
  panelRadius: 20,
  panelHeadH: 34,
  panelHeadGap: 8,
  /** 4×6 공정 격자 — 아이콘 17 · 칸 높이 54 · 줄 간격 6 */
  gridRows: 6,
  gridCellH: 54,
  gridGap: 6,
  gridIcon: 17,
  gridIconGap: 4,
} as const;

/** 펼침 패널 위쪽에 쌓이는 구인구직 화면 요소 높이 (탭 헤더 · 상단 바 · 구인/구직 탭 · 캡슐 바) */
export const PROCESS_BAR_ABOVE = {
  /** tabTopHeaderContentPadTop(6) = TAB_HEADER_BAR(54) + 6 */
  contentPadTop: 60,
  topBarH: 42,
  topBarMarginBottom: 2,
  boardTabsH: 38,
  boardTabsMarginBottom: 8,
  rootMarginTop: 14,
} as const;

/** 하단 도크(펴짐 62 · 축소 50)와 오브 솟은 높이(17) — orbDock.ts 의 ORB_METRICS 와 같은 값 */
export const PROCESS_BAR_DOCK = {
  dockH: 62,
  orbRise: 17,
} as const;

/** 4×6 격자 전체 높이 */
export function processGridHeight(
  rows: number = PROCESS_BAR_METRICS.gridRows,
  cellH: number = PROCESS_BAR_METRICS.gridCellH,
  gap: number = PROCESS_BAR_METRICS.gridGap,
): number {
  return rows * cellH + (rows - 1) * gap;
}

/** 펼침 패널 전체 높이 (테두리 · 안쪽 여백 · 머리줄 · 격자 포함) */
export function processPanelHeight(
  cellH: number = PROCESS_BAR_METRICS.gridCellH,
  gap: number = PROCESS_BAR_METRICS.gridGap,
  rows: number = PROCESS_BAR_METRICS.gridRows,
): number {
  const m = PROCESS_BAR_METRICS;
  return (
    m.panelBorder * 2 +
    m.panelPadTop +
    m.panelHeadH +
    m.panelHeadGap +
    processGridHeight(rows, cellH, gap) +
    m.panelPadBottom
  );
}

/** 세이프 에어리어 안에서 펼침 패널 윗선이 놓이는 화면 y */
export function processPanelTop(topInset: number): number {
  const m = PROCESS_BAR_METRICS;
  const a = PROCESS_BAR_ABOVE;
  return (
    topInset +
    a.contentPadTop +
    a.topBarH +
    a.topBarMarginBottom +
    a.boardTabsH +
    a.boardTabsMarginBottom +
    a.rootMarginTop +
    m.capsuleH +
    m.panelMarginTop
  );
}

/** 펼침 패널 아랫선이 놓이는 화면 y */
export function processPanelBottom(
  topInset: number,
  cellH: number = PROCESS_BAR_METRICS.gridCellH,
  gap: number = PROCESS_BAR_METRICS.gridGap,
): number {
  return processPanelTop(topInset) + processPanelHeight(cellH, gap);
}

/** 도크 윗선 y */
export function processDockTop(
  screenH: number,
  bottomInset: number,
  dockH: number = PROCESS_BAR_DOCK.dockH,
): number {
  return screenH - bottomInset - dockH;
}

/** 펼침 패널 전체(4×6 24개)가 도크 위로 다 올라오는가 */
export function processPanelFits(
  screenH: number,
  topInset: number,
  bottomInset: number,
  dockH: number = PROCESS_BAR_DOCK.dockH,
  cellH: number = PROCESS_BAR_METRICS.gridCellH,
  gap: number = PROCESS_BAR_METRICS.gridGap,
): boolean {
  return processPanelBottom(topInset, cellH, gap) <= processDockTop(screenH, bottomInset, dockH);
}

/** 패널 아랫선과 '도크 위로 솟은 오브 윗선' 사이 여유 (음수면 오브가 패널을 가린다) */
export function processPanelOrbClearance(
  screenH: number,
  topInset: number,
  bottomInset: number,
  dockH: number = PROCESS_BAR_DOCK.dockH,
  orbRise: number = PROCESS_BAR_DOCK.orbRise,
): number {
  const orbTop = processDockTop(screenH, bottomInset, dockH) - orbRise;
  return orbTop - processPanelBottom(topInset);
}
