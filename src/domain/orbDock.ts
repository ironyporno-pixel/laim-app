/**
 * 하단 유리 도크 + 솟아오른 오브 퀵 액션 (2026-12-31 대표님 확정 — `IMG_5392`)
 *
 *  · 도크 5칸: `홈 · 구인구직 · [오브] · 채팅 · 마이`
 *    - `커뮤니티`·`도구` 는 탭 라우트(`(tabs)/community` · `(tabs)/tools`)로는 남아 있고 도크에는 그리지 않는다.
 *  · 활성 탭 표시는 풍선(알약 배경) 없이 **라임 아이콘·라임 라벨 + 아래 얇은 라임 언더라인 + 바닥 라임 글로우**만.
 *  · 가운데 오브가 도크 윗선 위로 17pt 솟아 있고(ORB_METRICS.rise), 누르면 5줄 퀵 액션 메뉴가 아래→위로 올라온다.
 *  · 오브는 도크 정중앙(화면 정중앙)에 선다 — orbCenterX === dockCenterX === orbSlotCenterX.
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
 * 도크 4탭 크기 토큰 (`IMG_5392` — 5칸이 되며 탭 한 칸이 넓어져 아이콘·라벨을 키웠다)
 *  · 아이콘 22 · 라벨 10.5 · 아이콘–라벨 간격 2
 */
export const DOCK_METRICS = {
  labelSize: 10.5,
  labelLineHeight: 13,
  iconSize: 21,
  iconGap: 2,
} as const;

/**
 * 오브 · 언더라인 · 글로우 크기 (단위 pt)
 *  · 오브 지름 62 · 도크 윗선 위로 17 솟는다 (도크 높이 62 기준 — `IMG_5392` 비율)
 *  · 스크롤로 도크가 줄면(compact 50) 오브는 48 로 줄며 8 만큼만 솟는다 — 48 미만으로는 줄이지 않는다
 */
export const ORB_METRICS = {
  size: 62,
  rise: 17,
  miniSize: 48,
  miniRise: 8,
  /** 오브 자리(5칸 중 가운데) 너비 */
  slotWidth: 72,
  /** 활성 탭 아래 작은 라임 점 (지름 5 · 막대·알약 풍선 없음 — 2026-12-31 대표님 "원래있던 점이 더 예뻐") */
  dotSize: 5,
  /** 도크 안쪽(테두리 제외) 바닥에서 점 아래 모서리까지 — 라벨 아래 6pt 자리(dotSlot)의 가운데에 온다 */
  dotBottom: 7.5,
  /** 오브 둘레의 호흡 글로우 — 방사형 그라디언트 PNG 지름 (가장자리 alpha 0) */
  haloSize: 108,
  /** 스크롤 축소: 도크 높이 62 → 50 (48 미만 금지) */
  compactHeight: 50,
  expandedHeight: 62,
  minHeight: 48,
} as const;

/** 스크롤 축소/복원 문턱 — 아래로 30 넘게 내리면 줄이고, 10 아래로 올리면 되돌린다 */
export const DOCK_SHRINK = {
  shrinkAt: 30,
  restoreAt: 10,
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
  /** 도크가 50 으로 줄 때 점이 함께 올라오는 거리 (점 자리 중심 유지) */
  dotLiftCompact: 6,
  /** 도크 테두리 두께 */
  border: 1,
  /** 활성 점 받침 지름 — 도크 바탕색 원 위에 5×5 점이 얹힌다 */
  backingSize: 9,
} as const;

/** 도크 안쪽(테두리 제외) 높이 */
export function dockInnerHeight(compact: boolean): number {
  return dockHeight(compact) - DOCK_TAB_CELL.border * 2;
}

/** 점 자리(아이콘·라벨 아래 6pt)의 세로 중심 — 도크 안쪽 좌표 */
export function dockDotSlotCenterY(compact: boolean): number {
  const c = DOCK_TAB_CELL;
  const contentH = c.iconWrapH + c.gap + c.labelH + c.gap + c.dotSlotH;
  const top = (dockInnerHeight(compact) - contentH) / 2;
  return top + c.iconWrapH + c.gap + c.labelH + c.gap + c.dotSlotH / 2;
}

/** 활성 점의 세로 중심 — 도크 안쪽 바닥에서 dotBottom 만큼 띄운 위치 (축소 시 dotLiftCompact 만큼 내려온다) */
export function dockDotCenterY(compact: boolean): number {
  const lift = compact ? DOCK_TAB_CELL.dotLiftCompact : 0;
  return dockInnerHeight(compact) - (ORB_METRICS.dotBottom - lift) - ORB_METRICS.dotSize / 2;
}

/** 스크롤 위치 → 도크 축소 여부 (문턱에 걸치면 그대로 둔다 — 히스테리시스) */
export function nextDockCompact(compact: boolean, y: number): boolean {
  if (!compact && y > DOCK_SHRINK.shrinkAt) return true;
  if (compact && y < DOCK_SHRINK.restoreAt) return false;
  return compact;
}

/** 오브가 도크 윗선 위로 솟은 높이 */
export function orbRise(compact: boolean): number {
  return compact ? ORB_METRICS.miniRise : ORB_METRICS.rise;
}

/** 오브 지름 */
export function orbSize(compact: boolean): number {
  return compact ? ORB_METRICS.miniSize : ORB_METRICS.size;
}

/** 도크 높이 */
export function dockHeight(compact: boolean): number {
  return compact ? ORB_METRICS.compactHeight : ORB_METRICS.expandedHeight;
}

/** 도크 아래 여백(dockBottomSpace)을 아는 상태에서, 오브 아래 모서리가 화면 바닥에서 떠 있는 거리 */
export function orbBottomOffset(bottomSpace: number, compact: boolean): number {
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

/** 퀵 액션 메뉴 판의 바닥(화면 바닥 기준) — 도크 위 14pt */
export const ORB_MENU_GAP_ABOVE = 14;
export function orbMenuBottom(bottomSpace: number): number {
  return bottomSpace + ORB_METRICS.expandedHeight + ORB_MENU_GAP_ABOVE;
}

/** 오브 퀵 액션 5줄 — 위→아래 순서 (이동 2 · 쓰기 3) */
export const ORB_QUICK_ACTIONS = [
  {
    key: 'community',
    group: '이동',
    label: '커뮤니티',
    sub: '현장 이야기·질문 나누기',
    icon: 'people-outline',
    route: '/(tabs)/community',
  },
  {
    key: 'tools',
    group: '이동',
    label: '도구',
    sub: '현장 도구 열기',
    icon: 'construct-outline',
    route: '/(tabs)/tools',
  },
  {
    key: 'register',
    group: '쓰기',
    label: '구인 등록',
    sub: '일당 공고 올리기',
    icon: 'briefcase-outline',
    route: '/register',
  },
  {
    key: 'seeker',
    group: '쓰기',
    label: '구직글 쓰기',
    sub: '작업자 구직 등록',
    icon: 'person-add-outline',
    route: '/seeker',
  },
  {
    key: 'site',
    group: '쓰기',
    label: '새 현장',
    sub: '내 현장 노트 만들기',
    icon: 'add-circle-outline',
    route: '/site?new=1',
  },
] as const;
export type OrbQuickKey = (typeof ORB_QUICK_ACTIONS)[number]['key'];

/** 쓰기 3줄은 체험 모드에서 회원가입(LoginSheet)부터 — 탭 라우트 이동(커뮤니티·도구)은 누구나 */
export const ORB_WRITE_KEYS: OrbQuickKey[] = ['register', 'seeker', 'site'];

/** 퀵 액션 모션 — 줄은 아래→위 순서로 200ms 안에 떠오른다 (총 ~260ms) */
export const ORB_MENU_MOTION = {
  fromY: 24,
  fromScale: 0.96,
  durationMs: 200,
  staggerMs: 14,
  closeMs: 160,
} as const;

/** 위→아래 index 기준 지연 — 맨 아래 줄(4)이 0ms, 맨 위 줄(0)이 가장 늦다 */
export function orbRowDelayMs(indexFromTop: number, count: number = ORB_QUICK_ACTIONS.length): number {
  return (count - 1 - indexFromTop) * ORB_MENU_MOTION.staggerMs;
}

/** 메뉴가 다 올라오는 데 걸리는 시간 (가장 늦은 줄의 지연 + 줄 모션) */
export function orbMenuTotalMs(count: number = ORB_QUICK_ACTIONS.length): number {
  return (count - 1) * ORB_MENU_MOTION.staggerMs + ORB_MENU_MOTION.durationMs;
}

/** 퀵 액션 메뉴 판 크기 — 맨 위 검색 바(44) + 이동 2줄 + 쓰기 3줄(줄 52 + 그룹 머리 26) + 여백 */
export const ORB_MENU_METRICS = {
  rowHeight: 52,
  rowGap: 4,
  rowIcon: 34,
  rowIconGlyph: 18,
  groupHead: 26,
  /** 맨 위 검색 바 + 닫기(X) 한 줄 */
  head: 44,
  searchHeight: 38,
  panelPadTop: 4,
  panelPadBottom: 10,
  panelGapAboveDock: ORB_MENU_GAP_ABOVE,
  radius: 26,
} as const;

/** 퀵 액션 메뉴 판 전체 높이 (그룹 머리 2개 + 줄 5개) */
export function orbMenuPanelHeight(): number {
  const groups = new Set(ORB_QUICK_ACTIONS.map((a) => a.group)).size;
  const rows = ORB_QUICK_ACTIONS.length;
  return (
    ORB_MENU_METRICS.head +
    ORB_MENU_METRICS.panelPadTop +
    ORB_MENU_METRICS.groupHead * groups +
    ORB_MENU_METRICS.rowHeight * rows +
    ORB_MENU_METRICS.rowGap * rows +
    ORB_MENU_METRICS.panelPadBottom
  );
}

/** 390×844 화면에서 메뉴 판 윗선이 화면 위(헤더 54 + 상태바 47) 아래로 들어오는지 */
export function orbMenuFits(winH: number, bottomSpace: number, topSafe = 47): boolean {
  return orbMenuBottom(bottomSpace) + orbMenuPanelHeight() <= winH - topSafe - 54;
}
