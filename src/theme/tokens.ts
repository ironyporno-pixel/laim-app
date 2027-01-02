/**
 * 라임 (LAIM) 디자인 토큰
 *
 * 스킨 3종을 지원한다 — 관리자 콘솔(/ops-k9m2)의 스킨 스위치가 /api/config 로 내려 주는
 * themeSkin 값에 따라 앱 전체가 실시간으로 바뀐다.
 *  · black-lime : 딥 차콜(#0E0F10) + 애시드 라임(#C8FF3E) — 기본 스킨
 *  · white-lime : 미니멀 라이트 오로라(2027-01-02 재설계) — 은은히 움직이는 파스텔 오로라 배경(AuroraBackground) 위 화이트 반투명 유리 카드 + 얇은 흰 림 + 차분한 차콜 글씨(#2E3841/#56616B/#5E6974) · 라임 액센트는 배경 오로라와 오브 액체에만 남기고 UI 강조는 잉크·그레이·화이트(중성)로
 *  · laser      : 매트 옵시디언 블랙(#090A0B) + 그린 레이저 레벨 빔(#B9FF1E / #C8FF3E) — 정밀 장비 감성
 *
 * `colors` 와 `type` 은 현재 스킨을 읽는 동적 프록시다.
 * 모듈 범위의 StyleSheet 는 `themedStyles(() => StyleSheet.create({...}))` 로 감싸 두면
 * 스킨이 바뀐 뒤 다음 렌더에서 새 팔레트로 다시 만들어진다.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { Platform, TextStyle } from 'react-native';

export type ThemeSkin = 'black-lime' | 'white-lime' | 'laser';

export interface Palette {
  bg: string;
  bg2: string;
  /** 화면 루트 바탕 — 다크 스킨은 bg 그대로, white-lime 은 transparent(뒤에 깔린 오로라 배경이 비친다) */
  screen: string;
  surface: string;
  surface2: string;
  surface3: string;
  /** 박스·카드 외곽선 — black-lime 은 은은한 선, white-lime 은 완전히 없앤다(transparent) */
  cardBorder: string;
  /** 빈 상태 점선 박스 외곽선 — black-lime 은 line2, white-lime 은 transparent */
  cardBorder2: string;
  /** 강조 박스(홍보·미읽음·리뷰 요청·안내) 외곽선 — black-lime 은 limeLine, white-lime 은 transparent */
  cardAccent: string;
  /** 빈 상태·보조 박스 바탕 — black-lime 은 bg2, white-lime 은 순백 화이트 */
  boxBg: string;
  /** 카드 안의 보조 박스 바탕 — black-lime 은 bg2(어두운 면), white-lime 은 아주 연한 미색 */
  inset: string;
  line: string;
  line2: string;
  ink: string;
  ink2: string;
  ink3: string;
  ink4: string;
  lime: string;
  lime2: string;
  /** 글씨·아이콘용 라임 — black-lime 에서는 lime 과 같고, white-lime 에서는 고대비 진한 올리브-라임(#3E6800) */
  limeInk: string;
  /** 공정 바·펼침 격자의 비선택 칸 — 채도를 낮춘 은은한 어두운 라임 (2027-01-01 04:35 대표님: 흰/회색은 색이 빠져 보인다) */
  limeMute: string;
  limeDim: string;
  limeLine: string;
  onLime: string;
  danger: string;
  dangerDim: string;
  gold: string;
  goldInk: string;
  scrim: string;
  kakao: string;
  kakaoInk: string;
  naver: string;
  naverInk: string;
  appleBg: string;
  appleInk: string;
  /** 하단 유리 도크 (2026-12-31 IMG_5392) — 블랙은 어두운 유리 .84, 화이트는 밝은 유리 .90 */
  dockBg: string;
  dockBorder: string;
  /** 도크 윗선 가운데의 얇은 림 하이라이트 */
  dockRim: string;
  /** 오브 퀵 액션 메뉴 판 바탕 · 테두리 */
  dockPanel: string;
  dockPanelBorder: string;
  /** 도크 뒤 그라데이션 스크림의 바탕색(스킨 배경색 계열) — 검정 0%→88%→100% · 화이트는 미색 계열 (2027-01-01) */
  dockScrim: string;
}

const BLACK_LIME: Palette = {
  // 2026-12-28 6탭 디자인 패키지 — 깊은 옵시디언 배경 + 다크 에메랄드 반투명 유리 + 1px 라임 림 헤어라인
  bg: '#050608',
  bg2: '#070B09',
  screen: '#050608',
  surface: 'rgba(10,18,13,0.60)',
  surface2: 'rgba(12,22,16,0.68)',
  surface3: 'rgba(255,255,255,0.07)',
  cardBorder: 'rgba(200,255,62,0.16)',
  cardBorder2: 'rgba(255,255,255,0.11)',
  cardAccent: 'rgba(200,255,62,0.58)',
  boxBg: 'rgba(10,18,13,0.55)',
  inset: 'rgba(255,255,255,0.045)',
  line: 'rgba(200,255,62,0.10)',
  line2: 'rgba(200,255,62,0.18)',
  ink: '#FFFFFF',
  ink2: '#DCE3DD',
  ink3: '#B7C1B9',
  ink4: '#8D9A91',
  lime: '#C8FF3E',
  lime2: '#D8FF6A',
  limeInk: '#C8FF3E',
  limeMute: '#8E9E63',
  limeDim: 'rgba(200,255,62,0.13)',
  limeLine: 'rgba(200,255,62,0.58)',
  onLime: '#050608',
  danger: '#FF8072',
  dangerDim: 'rgba(255,128,114,0.14)',
  gold: '#F2E3A6',
  goldInk: '#1B1706',
  scrim: 'rgba(0,0,0,0.62)',
  kakao: '#FEE500',
  kakaoInk: '#191600',
  naver: '#03C75A',
  naverInk: '#FFFFFF',
  appleBg: '#FFFFFF',
  appleInk: '#050608',
  dockBg: 'rgba(8,13,10,0.84)',
  dockBorder: 'rgba(200,255,62,0.22)',
  dockRim: 'rgba(200,255,62,0.55)',
  dockPanel: 'rgba(10,18,13,0.90)',
  dockPanelBorder: 'rgba(200,255,62,0.20)',
  dockScrim: '#050608',
};

const WHITE_LIME: Palette = {
  // 라이트(white-lime) — 2027-01-02 대표님 확정 C안(유리·타이포·문구 정리) 최종 수치
  //  · 바탕은 쿨 화이트(#F1F3F5) + 화면 뒤 은은한 파스텔 오로라(AuroraBackground — 라임은 .40 으로 더 옅게)
  //  · 유리: 낮은 흰 불투명도(0.42~0.58 그라데이션) + 1px 흰 테두리(.72) + 안쪽 흰 림 + 쿨 그림자(rgba(60,80,100,.10))
  //    (GlassCard·LightGlass 가 expo-glass-effect GlassView 위에 이 값을 얹는다 — 미지원 환경은 같은 값의 그라데이션 폴백)
  //  · 글씨: 제목 #2B343C · 본문 #4E5963 · 보조 #57626C · 흐린 보조 #5A6570 (바탕 대비 모두 4.5:1 이상)
  //  · 라임은 배경 오로라와 오브 액체에만 — UI 강조는 차콜(#262F37)·잉크(#2B343C)·화이트
  bg: '#F1F3F5',
  bg2: '#E9EDF0',
  screen: 'transparent',
  surface: 'rgba(255,255,255,0.46)',
  surface2: 'rgba(255,255,255,0.42)',
  surface3: 'rgba(43,52,60,0.09)',
  // 유리 림 — 1px 흰 테두리(.72)
  cardBorder: 'rgba(255,255,255,0.72)',
  cardBorder2: 'rgba(255,255,255,0.62)',
  cardAccent: 'rgba(43,52,60,0.14)',
  boxBg: 'rgba(255,255,255,0.46)',
  inset: 'rgba(43,52,60,0.055)',
  line: 'rgba(43,52,60,0.075)',
  line2: 'rgba(43,52,60,0.14)',
  ink: '#2B343C',
  ink2: '#4E5963',
  ink3: '#57626C',
  ink4: '#5A6570',
  lime: '#262F37',
  lime2: '#35414B',
  limeInk: '#2B343C',
  limeMute: '#5E6974',
  limeDim: 'rgba(43,52,60,0.06)',
  limeLine: 'rgba(43,52,60,0.28)',
  onLime: '#FFFFFF',
  danger: '#B3261E',
  dangerDim: 'rgba(179,38,30,0.10)',
  gold: '#7A5A00',
  goldInk: '#FFFFFF',
  scrim: 'rgba(43,52,60,0.16)',
  kakao: '#FEE500',
  kakaoInk: '#191600',
  naver: '#03C75A',
  naverInk: '#FFFFFF',
  appleBg: '#FFFFFF',
  appleInk: '#2B343C',
  dockBg: 'rgba(255,255,255,0.84)',
  dockBorder: 'rgba(255,255,255,0.80)',
  dockRim: 'rgba(255,255,255,0.99)',
  dockPanel: 'rgba(255,255,255,0.50)',
  dockPanelBorder: 'rgba(255,255,255,0.72)',
  dockScrim: '#F1F3F5',
};

const LASER: Palette = {
  // 매트 옵시디언 블랙 + 그린 레이저 레벨기 감성 (0.0° LEVEL 정밀 장비 톤)
  // 2026-12-28 6탭 디자인 패키지 — 깊은 옵시디언 #050608 + 다크 에메랄드 반투명 유리 + 1px 라임 림 헤어라인
  bg: '#050608',
  bg2: '#070B09',
  screen: '#050608',
  surface: 'rgba(10,18,13,0.60)',
  surface2: 'rgba(12,22,16,0.68)',
  surface3: 'rgba(255,255,255,0.07)',
  cardBorder: 'rgba(200,255,62,0.16)',
  cardBorder2: 'rgba(255,255,255,0.11)',
  cardAccent: 'rgba(200,255,62,0.58)',
  boxBg: 'rgba(10,18,13,0.55)',
  inset: 'rgba(255,255,255,0.045)',
  line: 'rgba(200,255,62,0.10)',
  line2: 'rgba(200,255,62,0.18)',
  ink: '#FFFFFF',
  ink2: '#DCE3DD',
  ink3: '#B7C1B9',
  ink4: '#8D9A91',
  lime: '#C8FF3E',
  lime2: '#B9FF1E',
  limeInk: '#C8FF3E',
  limeMute: '#8E9E63',
  limeDim: 'rgba(200,255,62,0.13)',
  limeLine: 'rgba(200,255,62,0.58)',
  onLime: '#050608',
  danger: '#FF8072',
  dangerDim: 'rgba(255,128,114,0.14)',
  gold: '#F2E3A6',
  goldInk: '#1B1706',
  scrim: 'rgba(0,0,0,0.68)',
  kakao: '#FEE500',
  kakaoInk: '#191600',
  naver: '#03C75A',
  naverInk: '#FFFFFF',
  appleBg: '#FFFFFF',
  appleInk: '#050608',
  dockBg: 'rgba(8,9,10,0.86)',
  dockBorder: 'rgba(200,255,62,0.20)',
  dockRim: 'rgba(200,255,62,0.55)',
  dockPanel: 'rgba(10,12,12,0.90)',
  dockPanelBorder: 'rgba(200,255,62,0.20)',
  dockScrim: '#050608',
};

/* ───────────── 테마 상태 (구독 가능한 작은 스토어) ───────────── */

let activeSkin: ThemeSkin = 'black-lime';
let activePalette: Palette = BLACK_LIME;
let themeVersion = 0;
const themeListeners = new Set<() => void>();

export function getThemeSkin(): ThemeSkin {
  return activeSkin;
}

export function getActivePalette(): Palette {
  return activePalette;
}

/**
 * '지금 라이트(white-lime) 스킨인가' — 스킨 버전을 인자로 받아 계산한다.
 * React Compiler 는 인자 없는 getThemeSkin() 호출을 마운트 때 한 번 계산해 캐시하므로,
 * 스킨이 바뀌면 즉시 따라가야 하는 컴포넌트는 useThemeVersion() 값을 넘겨 이 함수를 쓴다.
 */
export function isLightSkin(_themeVersion: number): boolean {
  void _themeVersion;
  return activeSkin === 'white-lime';
}

export function getThemeVersion(): number {
  return themeVersion;
}

export function subscribeTheme(listener: () => void): () => void {
  themeListeners.add(listener);
  return () => {
    themeListeners.delete(listener);
  };
}

/** 서버(/api/config)의 themeSkin 값을 적용한다. 값이 없거나 이상하면 기본 black-lime */
export function applyThemeSkin(skin: string | null | undefined): ThemeSkin {
  const next: ThemeSkin =
    skin === 'white-lime' ? 'white-lime' : skin === 'laser' ? 'laser' : 'black-lime';
  if (next === activeSkin) return activeSkin;
  activeSkin = next;
  activePalette = next === 'white-lime' ? WHITE_LIME : next === 'laser' ? LASER : BLACK_LIME;
  themeVersion += 1;
  // 웹 빌드에서는 html[data-theme] 도 함께 맞춰 둔다 (바탕색·상태바 메타 등 CSS 연동)
  try {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.setAttribute('data-theme', next);
    }
  } catch {
    /* 웹이 아니면 무시 */
  }
  themeListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      /* 리스너 오류가 테마 전환을 막지 않도록 무시 */
    }
  });
  return activeSkin;
}

/** 현재 스킨 버전을 구독한다 — 스킨이 바뀌면 컴포넌트가 다시 렌더된다 */
export function useThemeVersion(): number {
  return useSyncExternalStore(subscribeTheme, getThemeVersion, getThemeVersion);
}

/* ───────────── 화면 테마 선택 (마이 탭 [다크 | 라이트] 스위치) ───────────── */
// 순수 함수는 domain/themePref.ts 에 두고(단위 테스트 가능) 여기서는 그대로 다시 내보낸다.
export { THEME_PREF_KEY, normalizeThemePref, resolveThemeSkin } from '../domain/themePref';
export type { ThemePref } from '../domain/themePref';

/* ───────────── 동적 팔레트 · 타이포 ───────────── */

/** 현재 스킨의 색을 읽는 동적 프록시 — 렌더 중에 읽으면 항상 최신 스킨 값이다 */
export const colors: Palette = new Proxy({} as Palette, {
  get(_target, prop: PropertyKey) {
    return (activePalette as unknown as Record<PropertyKey, string>)[prop];
  },
  ownKeys() {
    return Reflect.ownKeys(activePalette);
  },
  getOwnPropertyDescriptor(_target, prop: PropertyKey) {
    return {
      configurable: true,
      enumerable: true,
      value: (activePalette as unknown as Record<PropertyKey, string>)[prop],
    };
  },
});

export const sp = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radius = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 22,
  xxl: 26,
  pill: 999,
} as const;

type TypeSpec = {
  fontSize: number;
  lineHeight: number;
  fontWeight: TextStyle['fontWeight'];
  letterSpacing?: number;
  colorKey?: keyof Palette;
};

/** SEED 타이포그래피 스케일 (plan §8) */
const TYPE_SPECS = {
  /** t10 · 화면 큰 제목 26/35 Bold */
  screenTitle: { fontSize: 26, lineHeight: 35, fontWeight: '700', letterSpacing: -0.6, colorKey: 'ink' },
  /** t7 · 상단 헤더·핵심 일당 20/27 Bold */
  header: { fontSize: 20, lineHeight: 27, fontWeight: '700', letterSpacing: -0.4, colorKey: 'ink' },
  /** t6 · 카드 제목·섹션 제목 18/24 Bold */
  cardTitle: { fontSize: 18, lineHeight: 24, fontWeight: '700', letterSpacing: -0.3, colorKey: 'ink' },
  /** t5 · 본문 16/24 */
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400', colorKey: 'ink2' },
  bodyBold: { fontSize: 16, lineHeight: 24, fontWeight: '700', colorKey: 'ink' },
  /** t4 · 메뉴·칩·보조 버튼 14/19 Medium~Bold */
  chip: { fontSize: 14, lineHeight: 19, fontWeight: '700', colorKey: 'ink2' },
  /** t3 · 동네·거리·날짜·경력 13/18 */
  sub: { fontSize: 13, lineHeight: 18, fontWeight: '500', colorKey: 'ink3' },
  /** t2 · 시간·작은 태그 12/16 Medium */
  small: { fontSize: 12, lineHeight: 16, fontWeight: '500', colorKey: 'ink3' },
  /** t1 · 최소 배지 11/15 Medium */
  badge: { fontSize: 11, lineHeight: 15, fontWeight: '700', colorKey: 'ink2' },
  /** 하단 탭 라벨 12.5px Medium (plan: 12~13px 이상 유지) */
  tab: { fontSize: 12.5, lineHeight: 16, fontWeight: '600' },
} as const satisfies Record<string, TypeSpec>;

export type TypeKey = keyof typeof TYPE_SPECS;

/**
 * 2027-01-02 C안 — 라이트(white-lime) 타이포그래피.
 * 제목을 한 단계 가볍게(700→600)하고 큰 제목 자간을 -.032em(글자 크기 비례 pt)으로 조인다.
 * 다크 스킨(black-lime · laser)은 TYPE_SPECS 그대로다.
 */
const LIGHT_TYPE_SPECS: Partial<Record<TypeKey, Partial<Omit<TypeSpec, 'colorKey'>>>> = {
  // 화면 제목("마이") 28 / 600 / -.032em / 1.2
  screenTitle: { fontSize: 28, lineHeight: 34, fontWeight: '600', letterSpacing: -0.9 },
  // 섹션 제목 21 / 600 / -.03em / 1.26
  header: { fontSize: 21, lineHeight: 26, fontWeight: '600', letterSpacing: -0.63 },
  // 카드 제목 16.5 / 600 / -.022em / 1.32
  cardTitle: { fontSize: 16.5, lineHeight: 22, fontWeight: '600', letterSpacing: -0.36 },
  // 본문 15 / -.01em / 1.4
  body: { fontSize: 15, lineHeight: 21, fontWeight: '400', letterSpacing: -0.15 },
  bodyBold: { fontSize: 15, lineHeight: 21, fontWeight: '600', letterSpacing: -0.15 },
  // 메뉴·작은 라벨 13 / 500 / -.005em
  chip: { fontSize: 13, lineHeight: 18, fontWeight: '500', letterSpacing: -0.07 },
  sub: { fontSize: 13, lineHeight: 18, fontWeight: '500', letterSpacing: -0.065 },
  small: { fontSize: 12, lineHeight: 16, fontWeight: '500', letterSpacing: -0.04 },
  // 배지·칩 12.5 / 600 / -.01em
  badge: { fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: -0.1 },
  tab: { fontSize: 11, lineHeight: 14, fontWeight: '500', letterSpacing: -0.05 },
};

/** 라이트 스킨이면 LIGHT_TYPE_SPECS 를 얹은 스펙, 아니면 다크 스펙 그대로 */
function typeSpecFor(key: TypeKey): TypeSpec | undefined {
  const base = (TYPE_SPECS as Record<string, TypeSpec>)[key as string];
  if (!base) return undefined;
  const over = activeSkin === 'white-lime' ? LIGHT_TYPE_SPECS[key] : undefined;
  return over ? { ...base, ...over } : base;
}

function styledSpec(spec: TypeSpec): TextStyle {
  const { colorKey, ...rest } = spec;
  return colorKey ? { ...rest, color: activePalette[colorKey] } : { ...rest };
}

/** 현재 스킨의 글씨 색을 입혀 돌려주는 타이포그래피 — 스프레드(`...type.body`)해서 쓴다 */
export const type: Record<TypeKey, TextStyle> = new Proxy({} as Record<TypeKey, TextStyle>, {
  get(_target, prop: PropertyKey) {
    const spec = typeSpecFor(prop as TypeKey);
    return spec ? styledSpec(spec) : undefined;
  },
  ownKeys() {
    return Reflect.ownKeys(TYPE_SPECS);
  },
  getOwnPropertyDescriptor(_target, prop: PropertyKey) {
    const spec = typeSpecFor(prop as TypeKey);
    if (!spec) return undefined;
    return {
      configurable: true,
      enumerable: true,
      value: styledSpec(spec),
    };
  },
});

/**
 * 모듈 범위 스타일시트를 스킨에 반응하게 만든다.
 *
 *   const styles = themedStyles(() => StyleSheet.create({ root: { backgroundColor: colors.bg } }));
 *
 * 스킨 버전이 바뀌면 다음에 `styles.xxx` 를 읽는 순간 팩토리를 다시 실행해 새 팔레트로 만든다.
 */
export function themedStyles<T extends object>(factory: () => T): T {
  let builtVersion = -1;
  let built!: T;
  const ensure = (): T => {
    if (builtVersion !== themeVersion) {
      built = factory();
      builtVersion = themeVersion;
    }
    return built;
  };
  return new Proxy({} as T, {
    get(_target, prop: PropertyKey) {
      return (ensure() as unknown as Record<PropertyKey, unknown>)[prop];
    },
    ownKeys() {
      return Reflect.ownKeys(ensure());
    },
    getOwnPropertyDescriptor(_target, prop: PropertyKey) {
      return {
        configurable: true,
        enumerable: true,
        value: (ensure() as unknown as Record<PropertyKey, unknown>)[prop],
      };
    },
  });
}

/** 스킨 변경을 구독하면서 팩토리로 스타일을 만든다 (컴포넌트 안에서 쓰는 선택지) */
export function useThemedStyles<T>(factory: () => T): T {
  const version = useThemeVersion();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => factory(), [version, factory]);
}

export const shadow = Platform.select({
  ios: {
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
  },
  android: { elevation: 8 },
  default: {},
}) as object;

export const HAIRLINE = Platform.select({ ios: 0.5, default: 1 }) as number;
