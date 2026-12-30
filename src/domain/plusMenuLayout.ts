/**
 * + 메뉴 시트 · 하단 도크 공통 레이아웃 상수 (2026-12-28 개편)
 *
 *  · 도크(하단 떠 있는 필)와 + 메뉴 시트 판은 좌우 여백을 똑같이 맞춘다 (대표님: "하단 탭 가로 사이즈를 위에 나오는 박스 가로 사이즈와 똑같이").
 *  · + 메뉴 시트는 스크롤 없이 한 화면에 다 들어와야 한다 — 작은 화면(iPhone SE 667pt, 568pt)까지
 *    여기 계산으로 맞는지 단위 테스트(tests/plusMenuLayout.test.mjs)로 지킨다.
 *  · React Native 를 쓰지 않는 순수 모듈.
 */

/** 시트 판과 하단 도크가 함께 쓰는 좌우 여백 */
export const DOCK_SIDE = 16;

/** 떠 있는 필 도크의 높이 (안쪽 탭 54 + 위아래 패딩 4×2) */
export const DOCK_HEIGHT = 62;

/** 도크 아래 최소 여백 (세이프 에어리어가 없는 기기 포함) */
export const DOCK_PAD_BOTTOM_MIN = 10;

/** + 메뉴 시트 판 바닥과 도크 윗선 사이의 여백 */
export const DOCK_GAP_ABOVE = 12;

/** 탭 화면 우하단에 뜨는 플로팅 글쓰기 버튼(커뮤니티·구인구직) 크기와 도크 윗선과의 간격 — 2026-12-30 모션 A안 시안에서 56→48 */
export const TAB_FAB_SIZE = 48;
export const TAB_FAB_GAP = 14;

/**
 * 도크에 표시하는 탭 이름 — 6칸 (2026-12-30 개편: `+`를 빼고 6칸으로 되돌림)
 *  홈 · 구인구직 · 커뮤니티 · 도구 · 채팅 · 마이
 */
export const DOCK_TAB_NAMES = ['home', 'jobs', 'community', 'tools', 'chats', 'my'] as const;
export type DockTabName = (typeof DOCK_TAB_NAMES)[number];

/** 도크 탭 라벨 */
export const DOCK_TAB_LABELS: Record<DockTabName, string> = {
  home: '홈',
  jobs: '구인구직',
  community: '커뮤니티',
  tools: '도구',
  chats: '채팅',
  my: '마이',
};

/**
 * 도크 6칸 크기 토큰 (2026-12-30 시안 v2 `laim-write-fab-mock-v2.png` 확정)
 *  · 아이콘 18 · 라벨 9.5 · 아이콘–라벨 간격 1
 */
export const DOCK_METRICS = {
  labelSize: 9.5,
  labelLineHeight: 11.5,
  iconSize: 18,
  iconGap: 1,
} as const;

/** 활성 탭 점(탭바 인디케이터) 크기 — 비활성 탭도 같은 자리를 비워 둔다 */
export const DOCK_DOT_SIZE = 4;

/**
 * 글쓰기 FAB 위 3줄 메뉴(홈·도구·채팅·마이에서 누를 때) — 도크 오른쪽 끝과 같은 선(DOCK_SIDE)에 맞춘다
 * 2026-12-30 모션 A안 확정 시안(가벼운 팝): 줄 카드 모서리 16 · 줄 간격 6 · 머리말 칩이 줄1 위 2px 에 뜬다
 */
export const WRITE_MENU_METRICS = {
  width: 244,
  /** FAB 윗선과 맨 아래 줄 바닥 사이 간격 — 메뉴 바닥 = FAB 바닥 + 48 + 12 */
  gapAboveFab: 12,
  radius: 16,
  /** 머리말 칩이 줄1 윗선에서 떠 있는 거리 */
  headGap: 2,
  rowHeight: 58,
  rowGap: 6,
  rowIcon: 36,
  rowIconGlyph: 18,
} as const;

/** 3줄 메뉴 기둥 높이 (줄 3개 + 줄 사이 간격 2개) — 3×58 + 2×6 = 186 */
export function writeMenuColumnHeight(): number {
  return WRITE_MENU_METRICS.rowHeight * 3 + WRITE_MENU_METRICS.rowGap * 2;
}

/** 도크에서 빠진 커뮤니티는 + 시트 '바로 가기' 한 줄로 이동한다 (탭 라우트 자체는 그대로 유지) */
export const PLUS_MENU_SHORTCUTS = [
  { tab: 'community', label: '커뮤니티', icon: 'people-outline' },
] as const;
export type PlusMenuShortcutTab = (typeof PLUS_MENU_SHORTCUTS)[number]['tab'];

/** + 메뉴 시트 '현장 도구' 3×2 그리드 6칸 — 모두 기존 toolsCatalog 에 있는 도구 id */
export const PLUS_MENU_TOOL_IDS = ['scan', 'calc', 'level', 'ruler', 'pay', 'docscan'] as const;

export const PLUS_MENU_METRICS = {
  regular: {
    /** 상단 손잡이만 있는 슬림 행 (X 버튼 제거 — BottomSheet floatTopSlim 28 과 같은 값) */
    topRow: 28,
    aiPill: 52,
    aiGap: 12,
    /** 섹션 제목(17/24)·전체 보기(13/19)가 잘리지 않을 최소 높이 */
    sectionHead: 28,
    sectionGap: 8,
    toolCard: 70,
    gap: 8,
    optionRow: 52,
    /** 바로 가기 1줄(커뮤니티) */
    shortcutRow: 52,
    /** 등록 섹션 줄 수 — 구인 등록 · 구직글 쓰기 · 커뮤니티 글쓰기 (2026-12-28 3줄, 부제 없이 제목 한 줄) */
    optionRows: 3,
    sectionBetween: 14,
    panelBottom: 14,
  },
  compact: {
    topRow: 28,
    aiPill: 48,
    aiGap: 10,
    sectionHead: 28,
    sectionGap: 6,
    toolCard: 60,
    gap: 8,
    optionRow: 44,
    shortcutRow: 44,
    optionRows: 3,
    sectionBetween: 12,
    panelBottom: 12,
  },
} as const;

/** 화면 높이가 이보다 작으면 compact 수치를 쓴다 (SE 667pt 는 regular) */
export const PLUS_MENU_COMPACT_MAX_H = 640;

export function isCompactPlusMenu(winH: number): boolean {
  return winH < PLUS_MENU_COMPACT_MAX_H;
}

/** + 메뉴 시트 판의 내용 높이 (상단 손잡이 행 + AI 입력칸 + 도구 2줄 + 바로 가기 1줄 + 등록 3줄) */
export function plusMenuPanelHeight(compact: boolean): number {
  const m = compact ? PLUS_MENU_METRICS.compact : PLUS_MENU_METRICS.regular;
  return (
    m.topRow +
    m.aiPill +
    m.aiGap +
    m.sectionHead +
    m.sectionGap +
    (m.toolCard * 2 + m.gap) +
    m.sectionBetween +
    m.sectionHead +
    m.sectionGap +
    m.shortcutRow +
    m.gap +
    m.sectionHead +
    m.sectionGap +
    (m.optionRow * m.optionRows + m.gap * (m.optionRows - 1)) +
    m.panelBottom
  );
}

/** 도크 아랫선이 화면 바닥에서 떠 있는 거리 (세이프 에어리어 + 최소 여백) */
export function dockBottomSpace(safeBottom: number): number {
  return Math.max(Number.isFinite(safeBottom) ? safeBottom : 0, DOCK_PAD_BOTTOM_MIN);
}

/** 도크를 감싼 래퍼의 위쪽 여백(TabBar dockWrap paddingTop) — 도크를 덮는 떠 있는 시트의 '도크 탭 영역' 이 같은 자리를 쓰도록 맞춘다 */
export const DOCK_WRAP_PAD_TOP = 6;

/** + 메뉴 시트 판의 아래 여백 — 도크를 덮지 않고 바로 위에 뜨게 한다 */
export function floatingSheetBottomMargin(safeBottom: number): number {
  return dockBottomSpace(safeBottom) + DOCK_HEIGHT + DOCK_GAP_ABOVE;
}

/**
 * 떠 있는 시트(설정 카드 등)가 도크 자리를 눌러 탭을 옮길 때 쓰는 영역의 높이 —
 * 화면 바닥부터 도크 위 여백까지 = 도크 아래 여백 + 도크 높이 + 래퍼 위 여백.
 * 떠 있는 판의 아래 여백(floatingSheetBottomMargin)보다 DOCK_GAP_ABOVE - DOCK_WRAP_PAD_TOP(6) 만큼 낮게 끝나 판과 겹치지 않는다.
 */
export function dockTapZoneHeight(safeBottom: number): number {
  return dockBottomSpace(safeBottom) + DOCK_HEIGHT + DOCK_WRAP_PAD_TOP;
}

/**
 * 떠 있는 도크가 화면 위에 절대 위치로 뜨기 때문에, 탭 화면 스크롤 맨 끝이 도크에 가리지 않도록
 * 확보해야 하는 아래 여백 — 도크 높이 + 도크 아래 여백 + 18pt 여유.
 */
export function tabScrollPaddingBottom(safeBottom: number): number {
  return DOCK_HEIGHT + dockBottomSpace(safeBottom) + 18;
}

/**
 * 탭 화면 우하단 플로팅 글쓰기 버튼의 아래 여백 — 떠 있는 도크 바로 위(14pt 여유).
 * 도크가 화면 위에 절대 위치로 떠 있으므로 버튼도 도크 높이만큼 올려야 가리지 않는다.
 */
export function tabFabBottom(safeBottom: number): number {
  return dockBottomSpace(safeBottom) + DOCK_HEIGHT + TAB_FAB_GAP;
}

/**
 * 글쓰기 FAB(WriteFab)를 띄우는 탭 — 구인구직·커뮤니티에만 둔다 (2026-12-30 대표님 지시).
 * 홈·도구·채팅·마이에서는 그리지 않고 그 자리를 비워 둔다.
 */
export function tabHasWriteFab(tab: DockTabName): boolean {
  return tab === 'jobs' || tab === 'community';
}

/**
 * 플로팅 글쓰기 버튼이 있는 탭 화면(커뮤니티·구인구직)의 스크롤 끝 여백 —
 * 맨 끝 카드가 도크뿐 아니라 그 위에 뜬 버튼에도 가리지 않도록 버튼 높이만큼 더 잡는다.
 */
export function tabFabScrollPaddingBottom(safeBottom: number): number {
  return tabScrollPaddingBottom(safeBottom) + TAB_FAB_GAP + TAB_FAB_SIZE;
}

/** + 메뉴 시트 전체가 주어진 화면 높이 안에 (스크롤 없이) 들어가는지 */
export function plusMenuFits(winH: number, safeBottom: number, topInset = 20): boolean {
  const compact = isCompactPlusMenu(winH);
  return plusMenuPanelHeight(compact) + floatingSheetBottomMargin(safeBottom) + topInset <= winH;
}

/* ───── 도크 한 칸 너비 계산 (6+1 → 4+1 로 줄면서 여유가 생김) ───── */

/** 도크 안쪽에서 탭 하나가 차지하는 너비 — [좌우 여백][4탭][+ 버튼][4탭] */
export function dockTabSlotWidth(winW: number, innerPad = 4): number {
  const dockW = winW - DOCK_SIDE * 2;
  const inner = dockW - innerPad * 2;
  return Math.max(0, inner / DOCK_TAB_NAMES.length);
}

/** 3열 도구 카드 한 칸 너비 — 패널 좌우 여백(16)·테두리(1×2)·카드 간격(8)을 뺀 실제 안쪽 폭 기준 */
export function toolCardWidth(winW: number, panelPad = 16, gap = 8): number {
  // 패널 폭(winW - DOCK_SIDE×2) 에서 테두리 2 와 안쪽 패딩을 빼야 3장이 한 줄에 들어간다
  const inner = winW - DOCK_SIDE * 2 - 2 - panelPad * 2;
  return Math.floor((inner - gap * 2) / 3);
}
