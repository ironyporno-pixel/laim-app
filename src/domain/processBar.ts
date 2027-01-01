/**
 * 공정 바(ProcessBar) · 펼침 공정 격자 레이아웃 상수와 한 화면 피트 계산.
 * React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/orbDock.test.mjs`.
 *
 * 2027-01-01 대표님 (01:17~01:31 통화):
 *  · `전체 ⌄` 는 캡슐 왼쪽 고정 — 다만 왼쪽 벽에 붙지 않게 안쪽 여백(10)을 두고 선다.
 *  · 선택 표시는 테두리 상자가 아니라 **동그란 라임 빛**(지름 54) — 칸 뒤에서 퍼지고 아이콘·글씨는 흰색.
 *  · 펼침은 별도 박스가 아니라 캡슐 아래로 **이어서 내려오는 한 덩어리** — 헤더 없음, 4열 격자 그대로.
 *  · 격자 칸 테두리 없음 · 비선택 칸은 차분한 톤(라임 절제).
 */

export const PROCESS_BAR_METRICS = {
  /** 한 줄 유리 캡슐 바 */
  capsuleH: 60,
  itemW: 64,
  divW: 1,
  /** 왼쪽 고정 `전체` 칸 — 캡슐 왼쪽 곡률 안쪽에 숨 쉴 자리(allInset)를 두고 선다 */
  allW: 66,
  allInset: 10,
  /** 선택 표시 — 칸 뒤에서 퍼지는 동그란 라임 빛의 지름 */
  glow: 54,
  /** 칸 글씨 10 · 아이콘 18 (전체 포함 모든 칸 통일) */
  labelSize: 10,
  iconSize: 18,
  /** 캡슐 아래로 이어서 내려오는 공정 격자 — 여백 (별도 박스 테두리·헤더 없음)
   *  2027-01-01 12:30 대표님: 첫 줄(목공…)이 캡슐 윗선에 너무 붙는다 → 위 숨 쉴 여백을 4→16 으로 넓힘 */
  panelPadX: 12,
  panelPadTop: 16,
  panelPadBottom: 14,
  /** 4×6 공정 격자 — 아이콘 17 · 칸 높이 54 · 줄 간격 6 (24개 공정만 — '전체' 첫 칸 없음) */
  gridRows: 6,
  gridCellH: 54,
  gridGap: 6,
  gridIcon: 17,
  gridIconGap: 4,
  /** 펼침 격자 아래 가운데 닫기 × — 조용한 유리 원 (marginTop 16 · 지름 34)
   *  격자↔× 사이가 너무 타이트했다 → closeMarginTop 2→16 (격자 아래 여백 panelPadBottom 14 + 16 = 30) */
  closeMarginTop: 16,
  closeBtnH: 34,
} as const;

/** 펼침 격자 위쪽에 쌓이는 구인구직 화면 요소 높이 (탭 헤더 · 상단 바[구인|구직 + 검색] · 캡슐 바) */
export const PROCESS_BAR_ABOVE = {
  /** tabTopHeaderContentPadTop(6) = TAB_HEADER_BAR(54) + 6 */
  contentPadTop: 60,
  /** 상단 바 한 줄 — 왼쪽 유리 세그먼트(구인·구직) + 오른쪽 검색 유리 버튼 */
  topBarH: 42,
  topBarMarginBottom: 2,
  rootMarginTop: 14,
} as const;

/** 하단 도크(62)와 오브 솟은 높이(17) — orbDock.ts 의 ORB_METRICS 와 같은 값 */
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

/** 펼침 격자 한 덩어리의 높이 (위아래 여백 + 격자, 헤더·바깥 테두리 없음) */
export function processPanelHeight(
  cellH: number = PROCESS_BAR_METRICS.gridCellH,
  gap: number = PROCESS_BAR_METRICS.gridGap,
  rows: number = PROCESS_BAR_METRICS.gridRows,
): number {
  const m = PROCESS_BAR_METRICS;
  return m.panelPadTop + processGridHeight(rows, cellH, gap) + m.panelPadBottom;
}

/** 펼침 격자 한 덩어리 + 격자 아래 닫기 × 자리까지 포함한 실제 펼침 높이 (ProcessBar 의 EXPAND_H) */
export function processExpandedHeight(
  cellH: number = PROCESS_BAR_METRICS.gridCellH,
  gap: number = PROCESS_BAR_METRICS.gridGap,
  rows: number = PROCESS_BAR_METRICS.gridRows,
): number {
  const m = PROCESS_BAR_METRICS;
  return processPanelHeight(cellH, gap, rows) + m.closeMarginTop + m.closeBtnH;
}

/** 세이프 에어리어 안에서 펼침 격자가 시작하는 화면 y — 캡슐 아랫선에 바로 이어 붙는다 */
export function processPanelTop(topInset: number): number {
  const a = PROCESS_BAR_ABOVE;
  const m = PROCESS_BAR_METRICS;
  return (
    topInset +
    a.contentPadTop +
    a.topBarH +
    a.topBarMarginBottom +
    a.rootMarginTop +
    m.capsuleH
  );
}

/** 펼침 격자 아랫선이 놓이는 화면 y */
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

/** 펼침 격자 전체(4×6 24개)가 도크 위로 다 올라오는가 */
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

/** 펼침 격자 아랫선과 '도크 위로 솟은 오브 윗선' 사이 여유 (음수면 오브가 격자를 가린다) */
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
