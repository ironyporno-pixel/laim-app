/**
 * 하단 유리 도크 + 솟아오른 오브 퀵 액션 (2026-12-31 대표님 확정 — `IMG_5392`)
 *
 *  · 도크 5칸: `홈 · 구인구직 · [오브] · 채팅 · 마이`
 *    - `커뮤니티`·`도구` 는 탭 라우트(`(tabs)/community` · `(tabs)/tools`)로는 남아 있고 도크에는 그리지 않는다.
 *  · 활성 탭 표시는 풍선(알약 배경) 없이 **라임 아이콘·라임 라벨 + 아래 작은 라임 점**만.
 *  · 가운데 오브가 도크 윗선 위로 17pt 솟아 있고(ORB_METRICS.rise), 누르면 3줄 퀵 액션 메뉴가 아래→위로 올라온다.
 *  · 오브는 도크 정중앙(화면 정중앙)에 선다 — orbCenterX === dockCenterX === orbSlotCenterX.
 *  · 2027-01-01 대표님 "내려가면서 사이즈 줄어드는것도 불필요" — 스크롤 축소(도크 62→50 · 오브 62→48 ·
 *    콘텐츠 0.806배)는 제거됐다. 사이즈 함수들은 호환을 위해 compact 인자를 받지만 항상 원래 크기(62pt·17pt)를 돌려준다.
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/orbDock.test.mjs`.
 */

/** 도크 5칸 자리 (왼→오): 홈 · 구인구직 · [오브] · 채팅 · 마이 */
export const DOCK_SLOTS = ['home', 'jobs', 'orb', 'chats', 'my'] as const;
export type DockSlot = (typeof DOCK_SLOTS)[number];

/** 도크에서 직접 누르는 탭 4개 */
export const DOCK_TAB_NAMES = ['home', 'jobs', 'chats', 'my'] as const;
export type DockTabName = (typeof DOCK_TAB_NAMES)[number];

/** 도크에서는 빠지고 오브 메뉴로 들어가는 두 탭 — 라우트는 (tabs) 안에 그대로 있다 */
export const ORB_ROUTE_TABS = ['community', 'tools'] as const;
export type OrbRouteTab = (typeof ORB_ROUTE_TABS)[number];

/** 탭 라우트 6개 이름 (도크 4 + 오브로 들어가는 2) */
export const ALL_TAB_NAMES = ['home', 'jobs', 'community', 'tools', 'chats', 'my'] as const;
export type LaimTabName = (typeof ALL_TAB_NAMES)[number];

export const TAB_LABELS: Record<LaimTabName, string> = {
  home: '홈',
  jobs: '구인구직',
  community: '커뮤니티',
  tools: '도구',
  chats: '채팅',
  my: '마이',
};

/**
 * 도크 4탭 크기 토큰 (2027-01-01 대표님 `IMG_5404` — "아이콘도 너무커서 / 도크에 다")
 *  · 아이콘 18 · 라벨 10(lineHeight 13) · 아이콘–라벨 간격 2 — 62pt 유리 알약 안에서 여백이 숨 쉰다
 */
export const DOCK_METRICS = {
  labelSize: 10,
  labelLineHeight: 13,
  iconSize: 18,
  iconGap: 2,
} as const;

/**
 * 오브 · 인디케이터 점 · 글로우 크기 (단위 pt)
 *  · 오브 지름 62 · 도크 윗선 위로 17 솟는다 (도크 높이 62 기준 — `IMG_5392` 비율)
 *  · 2027-01-01 스크롤 축소 제거 — 도크·오브는 스크롤과 무관하게 항상 62pt, 17pt 솟음 그대로 고정
 *  · 활성 탭 점은 4×4 — 도크 바닥 테두리에 걸치지 않게 안쪽 바닥에서 9.5pt 위에 뜬다
 */
export const ORB_METRICS = {
  size: 62,
  rise: 17,
  /** 오브 자리(5칸 중 가운데) 너비 */
  slotWidth: 72,
  /** 활성 탭 아래 작은 라임 점 (지름 4 · 막대·알약 풍선 없음 — 2027-01-01 대표님 정확 수치 4×4) */
  dotSize: 4,
  /** 도크 안쪽(테두리 제외) 바닥에서 점 아래 모서리까지 — 9.5 */
  dotBottom: 9.5,
  /** 오브 둘레의 호흡 글로우 — 방사형 그라디언트 PNG 지름 (가장자리 alpha 0) */
  haloSize: 108,
  /** 도크 높이 — 항상 62 고정 (스크롤 축소 없음) */
  expandedHeight: 62,
} as const;

/**
 * 도크 탭 세로 구성 — [아이콘][간격][라벨][간격][점 자리].
 *  활성 라임 점은 이 '점 자리' 가운데에 와야 라벨이나 도크 테두리에 겹치지 않는다 (2026-12-31 `IMG_5401`).
 */
export const DOCK_TAB_CELL = {
  iconWrapH: DOCK_METRICS.iconSize + 2,
  gap: DOCK_METRICS.iconGap,
  labelH: DOCK_METRICS.labelLineHeight,
  /** 라벨 아래 활성 점이 들어가는 자리 높이 */
  dotSlotH: 6,
  /** 도크 테두리 두께 */
  border: 1,
  /** 활성 점 받침 지름 — 도크 바탕색 원 위에 4×4 점이 얹힌다 */
  backingSize: 8,
} as const;

/** 도크 안쪽(테두리 제외) 높이 — compact 인자는 호환용이며 무시된다 (항상 60) */
export function dockInnerHeight(_compact: boolean = false): number {
  return dockHeight(_compact) - DOCK_TAB_CELL.border * 2;
}

/** 점 자리(아이콘·라벨 아래 6pt)의 세로 중심 — 도크 안쪽 좌표 (항상 48.5) */
export function dockDotSlotCenterY(compact: boolean = false): number {
  const c = DOCK_TAB_CELL;
  const contentH = c.iconWrapH + c.gap + c.labelH + c.gap + c.dotSlotH;
  const top = (dockInnerHeight(compact) - contentH) / 2;
  return top + c.iconWrapH + c.gap + c.labelH + c.gap + c.dotSlotH / 2;
}

/** 도크 탭 콘텐츠(아이콘·라벨·점 자리) 높이 — 펴짐 기준 */
export const DOCK_TAB_CONTENT_H = DOCK_TAB_CELL.iconWrapH + DOCK_TAB_CELL.gap + DOCK_TAB_CELL.labelH + DOCK_TAB_CELL.gap + DOCK_TAB_CELL.dotSlotH;

/** 점 자리 가운데의 도크 안쪽 세로 중심에서의 오프셋 (18.5 — 콘텐츠가 가운데 정렬이라 내려간 거리) */
export const DOCK_DOT_SLOT_OFFSET = dockDotSlotCenterY(false) - dockInnerHeight(false) / 2;

/** 스크롤 축소 제거 — 콘텐츠 배율은 항상 1 (호환용 compact 인자 무시) */
export function dockContentScale(_compact: boolean = false): number {
  return 1;
}

/** 활성 점의 세로 중심(도크 안쪽, 위→아래) — 항상 48.5 */
export function dockDotCenterY(compact: boolean = false): number {
  return dockInnerHeight(compact) / 2 + dockContentScale(compact) * DOCK_DOT_SLOT_OFFSET;
}

/** 점 아래 모서리에서 도크 안쪽 바닥까지의 여유 — 항상 9.5 (테두리에 걸치지 않는다) */
export function dockDotBottomGap(compact: boolean = false): number {
  return dockInnerHeight(compact) - (dockDotCenterY(compact) + (ORB_METRICS.dotSize * dockContentScale(compact)) / 2);
}

/** 라벨 아래끝에서 점 윗 모서리까지의 여유 — 항상 3 */
export function dockDotLabelGap(compact: boolean = false): number {
  const k = dockContentScale(compact);
  // 라벨 아래끝 = 점 자리 윗선 − 간격 (콘텐츠 중심에서의 오프셋)
  const labelBottomRel =
    dockDotSlotCenterY(false) - DOCK_TAB_CELL.dotSlotH / 2 - DOCK_TAB_CELL.gap - dockInnerHeight(false) / 2;
  const labelBottom = dockInnerHeight(compact) / 2 + k * labelBottomRel;
  return dockDotCenterY(compact) - (ORB_METRICS.dotSize * k) / 2 - labelBottom;
}

/**
 * 스크롤 위치 → 도크 축소 여부 — 2027-01-01 대표님 "내려가면서 사이즈 줄어드는것도 불필요" 로 축소 제거.
 * 호출처(`DockScrollStore`) 호환을 위해 시그니처만 남기고 항상 false(축소 없음)를 돌려준다.
 */
export function nextDockCompact(_compact: boolean, _y: number): boolean {
  return false;
}

/** 오브가 도크 윗선 위로 솟은 높이 — 항상 17 (축소 없음) */
export function orbRise(_compact: boolean = false): number {
  return ORB_METRICS.rise;
}

/** 오브 지름 — 항상 62 (축소 없음) */
export function orbSize(_compact: boolean = false): number {
  return ORB_METRICS.size;
}

/** 도크 높이 — 항상 62 (축소 없음) */
export function dockHeight(_compact: boolean = false): number {
  return ORB_METRICS.expandedHeight;
}

/** 도크 아래 여백(dockBottomSpace)을 아는 상태에서, 오브 아래 모서리가 화면 바닥에서 떠 있는 거리 — 항상 bottomSpace + 17 */
export function orbBottomOffset(bottomSpace: number, compact: boolean = false): number {
  return bottomSpace + dockHeight(compact) - orbSize(compact) + orbRise(compact);
}

/**
 * 도크 알약 안쪽 여백 — `TabBar` 의 dock(paddingHorizontal: 4, borderWidth: 1)과 dockWrap 좌우 여백(16)과 같은 값.
 * `plusMenuLayout.ts` 가 orbDock 을 가져다 쓰므로 순환 import 를 피해 숫자만 여기 둔다 (plusMenuLayout.test 가 동일성 검사).
 */
export const DOCK_GEOM = {
  side: 16,
  padX: 4,
  border: 1,
} as const;

/** 화면 기준 도크 알약의 가운데 x (px) — 좌우 여백이 같아 화면 정중앙 */
export function dockCenterX(winW: number): number {
  return winW / 2;
}

/** 도크 안 오브 빈 칸(5칸 중 가운데)의 가운데 x (px) — 좌우 두 탭(홈·구인구직 / 채팅·마이)이 같아 도크 정중앙 */
export function orbSlotCenterX(winW: number): number {
  const dockW = winW - DOCK_GEOM.side * 2;
  const innerW = dockW - DOCK_GEOM.border * 2 - DOCK_GEOM.padX * 2;
  const tabs = DOCK_TAB_NAMES.length;
  const tabW = (innerW - ORB_METRICS.slotWidth) / tabs;
  const slotLeft = DOCK_GEOM.side + DOCK_GEOM.border + DOCK_GEOM.padX + tabW * (tabs / 2);
  return slotLeft + ORB_METRICS.slotWidth / 2;
}

/** 오브가 그려지는 래퍼(좌우 꽉 찬 가운데 정렬)의 가운데 x (px) — 화면 정중앙과 같다 */
export function orbCenterX(winW: number): number {
  return winW / 2;
}

/** 도크 탭 한 칸의 너비 (px) — 도크 안쪽에서 오브 자리를 뺀 나머지를 4등분 */
export function dockTabWidth(winW: number): number {
  const dockW = winW - DOCK_GEOM.side * 2;
  const innerW = dockW - DOCK_GEOM.border * 2 - DOCK_GEOM.padX * 2;
  return (innerW - ORB_METRICS.slotWidth) / DOCK_TAB_NAMES.length;
}

/** 탭 칸 onLayout x (도크 border-box 기준) — padding·테두리·오브 자리 건너뛰기를 포함 */
export function dockTabLayoutX(winW: number, name: DockTabName): number {
  const i = DOCK_TAB_NAMES.indexOf(name);
  const before = i >= DOCK_TAB_NAMES.indexOf('chats') ? ORB_METRICS.slotWidth : 0;
  return DOCK_GEOM.border + DOCK_GEOM.padX + i * dockTabWidth(winW) + before;
}

/** 탭 한 칸의 가운데 x (화면 기준, 도크 border-box 좌표) */
export function dockTabCenterX(winW: number, name: DockTabName): number {
  return DOCK_GEOM.side + dockTabLayoutX(winW, name) + dockTabWidth(winW) / 2;
}

/**
 * onLayout 이 주는 탭 x → 인디케이터 translateX.
 * 인디케이터는 도크 안쪽(padding box)에 absolute 로 놓여 원점이 테두리 두께만큼 오른쪽이다 —
 * 그 1px 을 빼야 점 가운데가 탭 가운데와 정확히 맞는다 (2027-01-01 `IMG_5404` 구인구직 점 1pt 쏠림 수정).
 */
export function dockIndicatorTranslateX(tabLayoutX: number): number {
  return tabLayoutX - DOCK_TAB_CELL.border;
}

/** 인디케이터 점의 가운데 x (화면 기준) — 탭 가운데와 같아야 한다 */
export function dockDotCenterX(winW: number, name: DockTabName): number {
  const layoutX = dockTabLayoutX(winW, name);
  const origin = DOCK_GEOM.side + DOCK_GEOM.border;
  return origin + dockIndicatorTranslateX(layoutX) + dockTabWidth(winW) / 2;
}

/** 퀵 액션 메뉴 판의 바닥(화면 바닥 기준) — 도크 위 14pt */
export const ORB_MENU_GAP_ABOVE = 14;
export function orbMenuBottom(bottomSpace: number): number {
  return bottomSpace + ORB_METRICS.expandedHeight + ORB_MENU_GAP_ABOVE;
}

/**
 * 오브 퀵 액션 4줄 — 위→아래 순서 (자재 편집샵 · 도구 · 커뮤니티 · 현장노트 — 2027-01-02 대표님 "라임 오브에 붙히자")
 *  · 대표님이 새로 붙인 것은 맨 위 첫 줄 「자재 편집샵」 — 앱 안 브라우저로 https://laim.co.kr/shop/ 을 연다(route 는 안내용 주소).
 *  · 나머지 3줄(도구 · 커뮤니티 · 현장노트)은 그대로 — 큰 제몰 왼쪽 · 라임 선 아이콘 오른쪽.
 *  · shop 은 체험 모드에서도 로그인 없이 바로 열린다(ORB_WRITE_KEYS 에 넣지 않는다).
 */
export const ORB_QUICK_ACTIONS = [
  {
    key: 'shop',
    label: '자재 편집샵',
    icon: 'bag-handle-outline',
    route: 'https://laim.co.kr/shop/',
  },
  {
    key: 'tools',
    label: '도구',
    icon: 'construct-outline',
    route: '/(tabs)/tools',
  },
  {
    key: 'community',
    label: '커뮤니티',
    icon: 'people-outline',
    route: '/(tabs)/community',
  },
  {
    key: 'site',
    label: '현장노트',
    icon: 'document-text-outline',
    route: '/site',
  },
] as const;
export type OrbQuickKey = (typeof ORB_QUICK_ACTIONS)[number]['key'];

/** 맨 위 「자재 편집샵」 줄에만 붙는 라임 NEW 메달 — 새로 붙인 입구임을 눈에 띄게 */
export const ORB_SHOP_KEY: OrbQuickKey = 'shop';

/** 체험 모드에서 회원가입(LoginSheet)을 먼저 거치는 줄 — 탭 라우트 이동(도구·커뮤니티)은 누구나 */
export const ORB_WRITE_KEYS: OrbQuickKey[] = ['site'];

/** 퀵 액션 모션 — 아래 줄부터 위로 45ms 간격(현장노트 → 커뮤니티 → 도구 → 자재 편집샵 → 검색창), 닫힘 160ms */
export const ORB_MENU_MOTION = {
  fromY: 24,
  fromScale: 0.96,
  durationMs: 200,
  staggerMs: 45,
  closeMs: 160,
} as const;

/** 위→아래 index 기준 지연 — 맨 아래 줄(현장노트)이 0ms, 위로 갈수록 45ms 씩 늦다 */
export function orbRowDelayMs(indexFromTop: number, count: number = ORB_QUICK_ACTIONS.length): number {
  return (count - 1 - indexFromTop) * ORB_MENU_MOTION.staggerMs;
}

/** 맨 위 검색 바는 마지막에 안착 — 줄 4개 뒤 45ms 간격 */
export function orbMenuSearchDelayMs(count: number = ORB_QUICK_ACTIONS.length): number {
  return count * ORB_MENU_MOTION.staggerMs;
}

/** 메뉴가 다 올라오는 데 걸리는 시간 (검색창까지 포함한 가장 늦은 지연 + 모션) */
export function orbMenuTotalMs(count: number = ORB_QUICK_ACTIONS.length): number {
  return count * ORB_MENU_MOTION.staggerMs + ORB_MENU_MOTION.durationMs;
}

/** 퀵 액션 메뉴 판 크기 — 맨 위 검색 바(44) + 4줄(줄 60) + 여백 — 5번 에디토리얼 다크 유리 카드 (2027-01-01) */
export const ORB_MENU_METRICS = {
  rowHeight: 60,
  rowGap: 2,
  /** 오른쪽 라임 선 아이콘 크기 */
  rowIconGlyph: 21,
  /** 맨 위 검색 바 한 줄 — X 버튼 없이 가로를 꽉 채운다 */
  head: 44,
  searchHeight: 40,
  panelPadTop: 14,
  panelPadBottom: 12,
  panelGapAboveDock: ORB_MENU_GAP_ABOVE,
  radius: 24,
} as const;

/** 퀵 액션 메뉴 판 전체 높이 (검색 바 + 줄 4개, 섹션 헤더·행 박스 없음) */
export function orbMenuPanelHeight(): number {
  const rows = ORB_QUICK_ACTIONS.length;
  return (
    ORB_MENU_METRICS.panelPadTop +
    ORB_MENU_METRICS.head +
    ORB_MENU_METRICS.rowHeight * rows +
    ORB_MENU_METRICS.rowGap * (rows - 1) +
    ORB_MENU_METRICS.panelPadBottom
  );
}

/** 390×844 화면에서 메뉴 판 윗선이 화면 위(헤더 54 + 상태바 47) 아래로 들어오는지 */
export function orbMenuFits(winH: number, bottomSpace: number, topSafe = 47): boolean {
  return orbMenuBottom(bottomSpace) + orbMenuPanelHeight() <= winH - topSafe - 54;
}
