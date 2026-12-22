/**
 * 라임 (LAIM) 디자인 토큰 — projects/laim-web/index.html 기준
 * · 배경 #0E0F10 · 카드 #181A1C · 애시드 라임 #C8FF3E
 * · 당근 SEED 타이포그래피 스케일 (t10 ~ t1)
 * · OS 글씨 크기 설정(Dynamic Type)을 그대로 존중한다 (Text 의 allowFontScaling 기본값 true 유지)
 */
import { Platform, TextStyle } from 'react-native';

export const colors = {
  bg: '#0E0F10',
  bg2: '#121416',
  surface: '#181A1C',
  surface2: '#202327',
  surface3: '#2A2E33',
  line: 'rgba(255,255,255,0.09)',
  line2: 'rgba(255,255,255,0.17)',
  ink: '#FFFFFF',
  ink2: '#D9DDE1',
  ink3: '#C4CAD0',
  ink4: '#B8BEC5',
  lime: '#C8FF3E',
  lime2: '#D8FF6A',
  limeDim: 'rgba(200,255,62,0.14)',
  limeLine: 'rgba(200,255,62,0.55)',
  onLime: '#0E0F10',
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
  appleInk: '#0E0F10',
} as const;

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

/** SEED 타이포그래피 스케일 (plan §8) */
export const type = {
  /** t10 · 화면 큰 제목 26/35 Bold */
  screenTitle: {
    fontSize: 26,
    lineHeight: 35,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.6,
  } satisfies TextStyle,
  /** t7 · 상단 헤더·핵심 일당 20/27 Bold */
  header: {
    fontSize: 20,
    lineHeight: 27,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.4,
  } satisfies TextStyle,
  /** t6 · 카드 제목·섹션 제목 18/24 Bold */
  cardTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.3,
  } satisfies TextStyle,
  /** t5 · 본문 16/24 */
  body: {
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '400',
    color: colors.ink2,
  } satisfies TextStyle,
  bodyBold: {
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '700',
    color: colors.ink,
  } satisfies TextStyle,
  /** t4 · 메뉴·칩·보조 버튼 14/19 Medium~Bold */
  chip: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
    color: colors.ink2,
  } satisfies TextStyle,
  /** t3 · 동네·거리·날짜·경력 13/18 */
  sub: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: colors.ink3,
  } satisfies TextStyle,
  /** t2 · 시간·작은 태그 12/16 Medium */
  small: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: colors.ink3,
  } satisfies TextStyle,
  /** t1 · 최소 배지 11/15 Medium */
  badge: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    color: colors.ink2,
  } satisfies TextStyle,
  /** 하단 탭 라벨 12.5px Medium (plan: 12~13px 이상 유지) */
  tab: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '600',
  } satisfies TextStyle,
} as const;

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
