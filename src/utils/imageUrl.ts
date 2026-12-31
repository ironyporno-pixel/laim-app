/**
 * 사진 자동 해상도(썸네일) 규칙 — 순수 모듈 (2026-12-31 대표님 지시 "작게 보이는 사진은 자동으로")
 *
 * 화면에 보이는 크기(pt, 가로·세로 중 큰 쪽)를 기준으로 어떤 해상도의 사진을 쓸지 자동으로 고른다.
 *  · ≤ 96px  (프로필 아바타·댓글·채팅 얼굴)            → avatar 티어 (200px)
 *  · ≤ 220px (구인·구직·커뮤니티·현장 목록 카드 썸네일) → thumb  티어 (400px)
 *  · 그 이상 (상세 화면·전체 보기·커버)                 → full   티어 (원본 / 1280px)
 *
 * 서버가 아직 사진마다 작은 썸네일을 따로 내려주지 않아도 깨지지 않는다 —
 * `{ uri, thumb?, avatar? }` 처럼 변형이 함께 오면 티어에 맞는 것을 쓰고,
 * 없으면(지금 대부분의 data URL · 기존 서버/샘플/외부 주소) 원본 uri 를 그대로 돌려준다.
 * (캐시·재활용은 AppImage 가 cachePolicy="memory-disk" · recyclingKey 로 항상 걸어 준다.)
 */

export type ImageTier = 'avatar' | 'thumb' | 'full';

/** 자동 분기 기준 (표시 크기 pt · 가로세로 중 큰 쪽) */
export const TIER_SIZE_LIMIT = { avatar: 96, thumb: 220 } as const;

/** 티어별 목표 해상도 (긴 변 px) — avatar 200 · thumb 400 · full 1280 */
export const TIER_TARGET_PX: Record<ImageTier, number> = {
  avatar: 200,
  thumb: 400,
  full: 1280,
};

/** 같은 사진의 여러 해상도 변형 — 서버가 내려주면 티어에 맞는 주소를 고른다 */
export interface ImageVariants {
  /** 원본(상세·전체 보기용) 주소 */
  uri?: string | null;
  /** 목록용 400px 썸네일 주소 — 없으면 원본으로 폴백 */
  thumb?: string | null;
  /** 프로필·댓글용 200px 썸네일 주소 — 없으면 thumb → 원본 순으로 폴백 */
  avatar?: string | null;
}

/** AppImage 가 받는 사진 입력 — 주소 문자열 · require() 에셋 번호 · 변형 묶음 */
export type ImageInput = string | number | ImageVariants | null | undefined;

function toFiniteSize(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** 표시 크기(긴 변, pt) 하나로 티어 고르기 — 96 이하 avatar · 220 이하 thumb · 그 이상 full */
export function tierForSize(sizePx: number | null | undefined): ImageTier {
  const n = toFiniteSize(sizePx);
  if (n <= 0) return 'full';
  if (n <= TIER_SIZE_LIMIT.avatar) return 'avatar';
  if (n <= TIER_SIZE_LIMIT.thumb) return 'thumb';
  return 'full';
}

/** 가로·세로(px/pt) 중 큰 쪽으로 티어 고르기 — 퍼센트·미지정은 full */
export function tierForBox(width: number | null | undefined, height: number | null | undefined): ImageTier {
  const w = toFiniteSize(width);
  const h = toFiniteSize(height);
  const max = Math.max(w, h);
  return max > 0 ? tierForSize(max) : 'full';
}

/** RN style(숫자·배열·중첩 객체)에서 숫자 width·height 만 읽는다 — 퍼센트('100%')·auto 는 무시 */
function readStyleBox(style: unknown): { width: number; height: number } | null {
  let width = 0;
  let height = 0;
  let found = false;
  const visit = (s: unknown): void => {
    if (!s) return;
    if (Array.isArray(s)) {
      for (const item of s) visit(item);
      return;
    }
    if (typeof s !== 'object') return;
    const o = s as { width?: unknown; height?: unknown };
    if (typeof o.width === 'number' && Number.isFinite(o.width) && o.width > 0) {
      width = Math.max(width, o.width);
      found = true;
    }
    if (typeof o.height === 'number' && Number.isFinite(o.height) && o.height > 0) {
      height = Math.max(height, o.height);
      found = true;
    }
  };
  visit(style);
  return found ? { width, height } : null;
}

/**
 * 티어 결정 — 직접 지정한 tier > sizeHint(긴 변) > style 의 width·height 숫자 > full
 * (그래서 화면마다 크기를 일일이 안 넘겨도, style 에 크기가 있으면 자동으로 잡힌다)
 */
export function resolveTier(input: {
  tier?: ImageTier | null;
  sizeHint?: number | null;
  style?: unknown;
}): ImageTier {
  if (input.tier) return input.tier;
  if (input.sizeHint != null && toFiniteSize(input.sizeHint) > 0) return tierForSize(input.sizeHint);
  const box = readStyleBox(input.style);
  if (box) return tierForBox(box.width, box.height);
  return 'full';
}

/** 티어의 목표 해상도(긴 변 px) */
export function tierTargetPx(tier: ImageTier): number {
  return TIER_TARGET_PX[tier];
}

function clean(v: string | null | undefined): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s.length ? s : null;
}

/**
 * 티어에 맞는 최종 주소 고르기
 *  · 번호(require 에셋) → 그대로
 *  · 문자열 주소 → 그대로 (data URL 은 한 장뿐이므로 썸네일 변형이 없다 — 깨지지 않는 폴백)
 *  · 변형 묶음 { uri, thumb, avatar } →
 *      avatar: avatar ?? thumb ?? uri
 *      thumb : thumb ?? uri
 *      full  : uri ?? thumb ?? avatar
 *  아무것도 없으면 null (그리지 않는다)
 */
export function resolveImageUri(source: ImageInput, tier: ImageTier): string | number | null {
  if (source == null) return null;
  if (typeof source === 'number') return Number.isFinite(source) ? source : null;
  if (typeof source === 'string') return clean(source);
  if (typeof source !== 'object') return null;
  const uri = clean(source.uri);
  const thumb = clean(source.thumb);
  const avatar = clean(source.avatar);
  if (tier === 'avatar') return avatar ?? thumb ?? uri;
  if (tier === 'thumb') return thumb ?? uri;
  return uri ?? thumb ?? avatar;
}

/**
 * 목록 재활용(FlashList/FlatList recycling) 때 이전 사진이 잠깐 남지 않게 하는 키.
 * data URL 은 수십~수백 KB 라 통째로 쓰지 않고 길이+꼬리(24자)로 짧게 만든다 (O(1)).
 */
export function recyclingKeyFor(source: string | number | null | undefined): string | undefined {
  if (source == null) return undefined;
  if (typeof source === 'number') return `asset-${source}`;
  const uri = source;
  if (!uri) return undefined;
  if (uri.startsWith('data:')) return `data-${uri.length.toString(36)}-${uri.slice(-24)}`;
  return uri.length <= 72 ? uri : `${uri.slice(0, 36)}…${uri.slice(-24)}`;
}
