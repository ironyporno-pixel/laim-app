/**
 * 홈 화면 구성(home_config) — 순수 파서 · 기본값 (React Native 의존 없음)
 *
 * GET https://laim.co.kr/api/home-config (laim-web 관리자 콘솔 '홈 화면 구성') 가 내려 주는 값을
 * 앱이 화면에 쓰기 전에 한 번 더 정리한다. 서버 normalize(laim-web functions/_lib/home-config.ts)와
 * 같은 규칙이라, 예전 응답·깨진 응답·오프라인에서도 항상 쓸 수 있는 기본값이 나온다.
 *
 *   {
 *     sections: [ { key, visible, count }, ... ],       // 배열 순서 = 화면 섹션 순서
 *     motionEnabled: boolean,                            // 홈·메뉴 모션 ON/OFF (기본 true)
 *     heroBanner: { enabled, badge, title, subtitle, imageUrl, ctaLabel, ctaRoute },
 *     menuVisuals: { showImages, style: 'lime-glow' | 'minimal' | 'photo' },
 *     toolImages: Record<string, string>                 // 도구 키별 https 이미지 주소 (빈 값 = 앱 기본 일러스트)
 *   }
 *
 *  · 이미지 주소는 https:// 만 허용한다 (javascript: · http: · data: 등 전부 차단, 실패하면 빈 문자열 → 앱 기본 그림)
 *  · CTA 경로는 '' · '/' 로 시작하는 앱 내부 경로 · https:// 주소만 허용한다
 *  · 이 파일은 tests/homeConfig.test.mjs 가 node --experimental-strip-types 로 직접 import 한다 — RN import 금지!
 */

export type HomeSectionKey = 'info' | 'tools' | 'jobs' | 'community';

/** 홈 섹션 하나의 배치 설정 — 서버가 내려 주는 순서가 곧 화면 순서다 */
export interface HomeSectionConfig {
  key: HomeSectionKey;
  visible: boolean;
  /** 그 섹션에 보여 줄 개수 (1~10) */
  count: number;
}

/** 도구/메뉴 카드 비주얼 스타일 — lime-glow(라임 글로우) · minimal(미니멀) · photo(사진 강조) */
export type HomeVisualStyle = 'lime-glow' | 'minimal' | 'photo';

export interface HomeHeroBanner {
  enabled: boolean;
  badge: string;
  title: string;
  subtitle: string;
  /** 빈 문자열이면 앱 기본 일러스트(assets/home/hero-site.jpg)를 쓴다 */
  imageUrl: string;
  ctaLabel: string;
  /** '' · '/…' 앱 내부 경로 · 'https://…' 외부 주소만 유효 */
  ctaRoute: string;
}

export interface HomeMenuVisuals {
  showImages: boolean;
  style: HomeVisualStyle;
}

export interface HomeConfig {
  sections: HomeSectionConfig[];
  motionEnabled: boolean;
  heroBanner: HomeHeroBanner;
  menuVisuals: HomeMenuVisuals;
  toolImages: Record<string, string>;
}

export const HOME_SECTION_KEYS: HomeSectionKey[] = ['info', 'tools', 'jobs', 'community'];

/** 홈 섹션 최소·최대 개수 */
export const HOME_SECTION_MIN_COUNT = 1;
export const HOME_SECTION_MAX_COUNT = 10;

export const HOME_VISUAL_STYLES: HomeVisualStyle[] = ['lime-glow', 'minimal', 'photo'];

/** 히어로 배너 글자·주소 길이 상한 (서버 HOME_HERO_LIMITS 와 동일) */
export const HOME_HERO_LIMITS = {
  badge: 40,
  title: 120,
  subtitle: 200,
  imageUrl: 500,
  ctaLabel: 30,
  ctaRoute: 200,
} as const;

/** 도구 이미지 키: 영문 소문자·숫자로 시작, 소문자·숫자·-·_ 1~24자 (예: scan, mapping, pay) */
export const HOME_TOOL_IMAGE_KEY_RE = /^[a-z0-9][a-z0-9_-]{0,23}$/;
export const HOME_TOOL_IMAGES_MAX = 30;

/** 서버 설정이 없거나 잘못됐을 때 쓰는 기본 배치 — 정보 → 도구 → 구인구직 → 커뮤니티 */
export const DEFAULT_HOME_SECTIONS: HomeSectionConfig[] = [
  { key: 'info', visible: true, count: 3 },
  { key: 'tools', visible: true, count: 3 },
  { key: 'jobs', visible: true, count: 3 },
  { key: 'community', visible: true, count: 2 },
];

export const DEFAULT_HERO_BANNER: HomeHeroBanner = {
  enabled: true,
  badge: 'LIVE · 현장 플랫폼',
  title: '오늘의 현장,\n라임 하나로 끝.',
  subtitle: '3D 스캔부터 AI 매핑·구인구직까지',
  imageUrl: '',
  ctaLabel: '도구 열기',
  ctaRoute: '/(tabs)/tools',
};

export const DEFAULT_MENU_VISUALS: HomeMenuVisuals = {
  showImages: true,
  style: 'lime-glow',
};

function defaultOf(key: HomeSectionKey): HomeSectionConfig {
  return DEFAULT_HOME_SECTIONS.find((s) => s.key === key) ?? DEFAULT_HOME_SECTIONS[0];
}

export function isHomeSectionKey(value: unknown): value is HomeSectionKey {
  return typeof value === 'string' && (HOME_SECTION_KEYS as string[]).includes(value);
}

export function isHomeVisualStyle(value: unknown): value is HomeVisualStyle {
  return typeof value === 'string' && (HOME_VISUAL_STYLES as string[]).includes(value);
}

/** 값이 없으면 fallback, 'false'·'0'·'off'·'no' 는 false 로 읽는다 */
function toBool(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const s = value.trim().toLowerCase();
    if (s === 'false' || s === '0' || s === 'off' || s === 'no' || s === '') return false;
    if (s === 'true' || s === '1' || s === 'on' || s === 'yes') return true;
  }
  return fallback;
}

/** 텍스트 정리 — 문자열이 아니면 fallback, 제어문자 제거, 앞뒤 공백 제거, 길이 상한 */
export function cleanHomeText(value: unknown, fallback: string, max: number): string {
  if (typeof value !== 'string') return fallback;
  const s = value
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  return s.length > max ? s.slice(0, max) : s;
}

function clampCount(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(HOME_SECTION_MAX_COUNT, Math.max(HOME_SECTION_MIN_COUNT, Math.floor(n)));
}

/* ───────────── 이미지 · CTA 주소 검증 ───────────── */

const BAD_URL_CHARS_RE = /[\s"'<>\\^`{|}]/;

/**
 * 이미지 주소로 쓸 수 있는 https:// URL 인가.
 *   · https:// 로 시작하고, 점이 있는 호스트가 있고, 공백·따옴표·꺾쇠·백슬래시 같은 문자가 없어야 한다
 *   · javascript: · data: · http: · ftp: · //host 같은 값은 전부 거부
 *   · React Native(Hermes)에는 표준 URL 파서가 온전하지 않아 정규식으로만 검증한다
 */
export function isHttpsImageUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const url = value.trim();
  if (url.length === 0 || url.length > HOME_HERO_LIMITS.imageUrl) return false;
  if (BAD_URL_CHARS_RE.test(url)) return false;
  if (!/^https:\/\//i.test(url)) return false;
  // https:// + 호스트(점 포함) + 선택 포트 + 선택 경로/쿼리/해시
  return /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d{1,5})?(?:[/?#][^\s"'<>\\^`{|}]*)?$/i.test(url);
}

/** https URL 을 정리한다 — 스킴만 소문자 https:// 로 맞추고, 허용되지 않으면 빈 문자열 */
export function normalizeHttpsUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const url = value.trim();
  if (!isHttpsImageUrl(url)) return '';
  return url.replace(/^https:\/\//i, 'https://');
}

/** 버튼 이동 경로: 빈 문자열 · '/' 로 시작하는 앱 내부 경로 · https:// 주소만 허용 */
export function isSafeCtaRoute(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value === '') return true;
  if (value.length > HOME_HERO_LIMITS.ctaRoute) return false;
  if (BAD_URL_CHARS_RE.test(value)) return false;
  if (/^https:\/\//i.test(value)) return isHttpsImageUrl(value);
  if (!value.startsWith('/') || value.startsWith('//')) return false;
  // '/javascript:…' 처럼 경로 첫 조각에 스킴이 숨는 값은 거부
  if (/^\/[^/]*:/.test(value)) return false;
  return true;
}

export type HomeCtaTarget = { kind: 'app'; path: string } | { kind: 'external'; url: string } | null;

/** CTA 경로를 실제 이동 대상으로 바꾼다 — 허용되지 않는 값이면 null */
export function safeCtaTarget(route: unknown): HomeCtaTarget {
  if (typeof route !== 'string') return null;
  const r = route.trim();
  if (!r || !isSafeCtaRoute(r)) return null;
  if (/^https:\/\//i.test(r)) return { kind: 'external', url: normalizeHttpsUrl(r) };
  return { kind: 'app', path: r };
}

/* ───────────── 정규화 ───────────── */

/**
 * 서버가 내려 준 sections 를 화면에 쓸 수 있는 형태로 정리한다.
 * · 배열 순서 = 화면 순서 (모르는 key · 중복 key 는 버린다)
 * · 빠진 섹션은 기본값(보임 · 기본 개수)으로 뒤에 붙인다
 * · count 는 1~10 으로 맞춘다
 * · config 가 비었거나 보이는 섹션이 하나도 없으면 기본 배치로 통째로 폴백
 */
export function normalizeHomeSections(input: unknown): HomeSectionConfig[] {
  if (!Array.isArray(input)) return DEFAULT_HOME_SECTIONS.map((s) => ({ ...s }));
  const seen = new Set<HomeSectionKey>();
  const out: HomeSectionConfig[] = [];

  for (const raw of input) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const r = raw as Record<string, unknown>;
    if (!isHomeSectionKey(r.key) || seen.has(r.key)) continue;
    const key = r.key;
    const def = defaultOf(key);
    seen.add(key);
    out.push({
      key,
      visible: r.visible !== false,
      count: clampCount(r.count, def.count),
    });
  }

  for (const def of DEFAULT_HOME_SECTIONS) {
    if (!seen.has(def.key)) out.push({ ...def });
  }

  if (out.length === 0 || !out.some((s) => s.visible)) {
    return DEFAULT_HOME_SECTIONS.map((s) => ({ ...s }));
  }
  return out;
}

/** 히어로 배너 — 없거나 깨진 필드는 기본값으로 채운다 */
export function normalizeHeroBanner(raw: unknown): HomeHeroBanner {
  const def = DEFAULT_HERO_BANNER;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...def };
  const o = raw as Record<string, unknown>;
  const ctaRouteRaw = typeof o.ctaRoute === 'string' ? o.ctaRoute.trim() : def.ctaRoute;
  return {
    enabled: toBool(o.enabled, def.enabled),
    badge: cleanHomeText(o.badge, def.badge, HOME_HERO_LIMITS.badge),
    title: cleanHomeText(o.title, def.title, HOME_HERO_LIMITS.title),
    subtitle: cleanHomeText(o.subtitle, def.subtitle, HOME_HERO_LIMITS.subtitle),
    imageUrl: normalizeHttpsUrl(o.imageUrl),
    ctaLabel: cleanHomeText(o.ctaLabel, def.ctaLabel, HOME_HERO_LIMITS.ctaLabel),
    ctaRoute: isSafeCtaRoute(ctaRouteRaw) ? ctaRouteRaw : def.ctaRoute,
  };
}

/** 메뉴 비주얼 설정 — showImages 기본 true, style 기본 lime-glow */
export function normalizeMenuVisuals(raw: unknown): HomeMenuVisuals {
  const def = DEFAULT_MENU_VISUALS;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...def };
  const o = raw as Record<string, unknown>;
  return {
    showImages: toBool(o.showImages, def.showImages),
    style: isHomeVisualStyle(o.style) ? o.style : def.style,
  };
}

/** 도구별 이미지 주소 — 유효한 키 · https 주소만 남긴다 (최대 30개) */
export function normalizeToolImages(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= HOME_TOOL_IMAGES_MAX) break;
    if (!HOME_TOOL_IMAGE_KEY_RE.test(key)) continue;
    const url = normalizeHttpsUrl(value);
    if (!url) continue;
    out[key] = url;
    count += 1;
  }
  return out;
}

export function defaultHomeConfig(): HomeConfig {
  return {
    sections: DEFAULT_HOME_SECTIONS.map((s) => ({ ...s })),
    motionEnabled: true,
    heroBanner: { ...DEFAULT_HERO_BANNER },
    menuVisuals: { ...DEFAULT_MENU_VISUALS },
    toolImages: {},
  };
}

/**
 * 서버 응답(config) 전체를 안전한 HomeConfig 로 정리한다.
 * 예전 응답(sections 만 있음) · null · 깨진 값이어도 나머지 필드는 기본값으로 채운다.
 */
export function normalizeHomeConfig(raw: unknown): HomeConfig {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  return {
    sections: normalizeHomeSections(obj?.sections),
    motionEnabled: toBool(obj?.motionEnabled, true),
    heroBanner: normalizeHeroBanner(obj?.heroBanner),
    menuVisuals: normalizeMenuVisuals(obj?.menuVisuals),
    toolImages: normalizeToolImages(obj?.toolImages),
  };
}
