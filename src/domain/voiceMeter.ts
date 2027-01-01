/**
 * AI 음성 검색 — 목소리 반응 오브의 레벨 계산 (순수 함수 · 단위 테스트 가능)
 *
 *  · expo-audio `useAudioRecorderState(...).metering` 은 iOS 에서 dBFS 로 들어온다.
 *      완전 무음 -160 · 보통 말소리 -40 ~ -5 · 아주 큰 소리 0
 *  · 이 값을 오브가 움직이는 0~1 레벨로 정규화하고(normalizeMeteringDb),
 *    녹음 폴링 간격(80ms)마다 급격히 튀지 않게 비대칭 지수 스무딩한다(smoothVoiceLevel).
 *      소리가 커질 때(attack)는 빠르게, 작아질 때(release)는 천천히 — 말의 음절이 살아 있으면서도
 *      구슬이 떨리지 않는 비율.
 *  · metering 을 지원하지 않는 기기·웹(undefined)에서는 hasMetering 이 false 라
 *    화면은 은은한 호흡(폴백) 애니메이션으로 살아 있게 둔다.
 *
 *  새 네이티브 모듈 없음 — 이미 빌드 23 에 들어 있는 expo-audio 만 쓴다 (무료 OTA).
 */

/** 이 값 이하(무음 -160 포함)는 레벨 0 */
export const VOICE_METER_DB_FLOOR = -50;
/** 이 값 이상은 레벨 1 — 보통 말소리(-40~-5)가 0.2~1.0 사이를 고르게 채운다 */
export const VOICE_METER_DB_CEIL = -6;
/** iOS 무음 기본값 (dBFS) */
export const VOICE_METER_SILENCE_DB = -160;

/** 녹음 상태 폴링 간격(ms) — 200ms(5Hz) → 80ms(12.5Hz) 로 목소리 반응을 부드럽고 빠르게 */
export const VOICE_POLL_MS = 80;
/** 소리가 커질 때의 스무딩 시상수(ms) — 빠르게 따라붙는다 */
export const VOICE_ATTACK_TAU_MS = 45;
/** 소리가 작아질 때의 스무딩 시상수(ms) — 천천히 가라앉는다 */
export const VOICE_RELEASE_TAU_MS = 210;

/** 말소리 레벨 0~1 에 따른 구슬 배율 — 조용할 때 1.00 · 가득 찰 때 1.18 */
export const VOICE_ORB_MIN_SCALE = 1;
export const VOICE_ORB_MAX_SCALE = 1.18;

/** metering 이 없는 기기·웹의 폴백 호흡 — 0.14 ↔ 0.42 를 1.1초씩 오간다 */
export const VOICE_FALLBACK_MIN = 0.14;
export const VOICE_FALLBACK_MAX = 0.42;
export const VOICE_FALLBACK_HALF_MS = 1100;
/** 폴백 호흡 폭 — 레벨 1 위상마다 오르내리는 구슬 배율 변화 (0.14→0.42 = 약 5%) */
export const VOICE_FALLBACK_SWING = VOICE_ORB_MAX_SCALE - VOICE_ORB_MIN_SCALE;

/** metering 값이 실제 숫자인지 — undefined · null · NaN · Infinity 는 없는 것으로 본다 */
export function hasMetering(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * dBFS(-160 ~ 0) → 0~1 정규화 레벨
 *  · -50 이하 = 0 · -6 이상 = 1 · 그 사이는 선형
 *  · 없는 값(undefined/null/NaN)은 0
 */
export function normalizeMeteringDb(db: number | null | undefined): number {
  if (!hasMetering(db)) return 0;
  const t = (db - VOICE_METER_DB_FLOOR) / (VOICE_METER_DB_CEIL - VOICE_METER_DB_FLOOR);
  return t <= 0 ? 0 : t >= 1 ? 1 : t;
}

/**
 * 직전 레벨(prev)에서 목표 레벨(target)로 dtMs 동안 지수 스무딩한 값
 *  · 상승(attack)은 VOICE_ATTACK_TAU_MS · 하강(release)은 VOICE_RELEASE_TAU_MS 시상수
 *  · 결과는 항상 prev 와 target 사이(0~1) — 튀거나 지나치지 않는다
 */
export function smoothVoiceLevel(
  prev: number | null | undefined,
  target: number | null | undefined,
  dtMs: number = VOICE_POLL_MS,
): number {
  const p = hasMetering(prev) ? (prev <= 0 ? 0 : prev >= 1 ? 1 : prev) : 0;
  const t = hasMetering(target) ? (target <= 0 ? 0 : target >= 1 ? 1 : target) : 0;
  const dt = hasMetering(dtMs) && dtMs > 0 ? dtMs : VOICE_POLL_MS;
  const tau = t > p ? VOICE_ATTACK_TAU_MS : VOICE_RELEASE_TAU_MS;
  const k = 1 - Math.exp(-dt / tau);
  const next = p + (t - p) * k;
  return next <= 0 ? 0 : next >= 1 ? 1 : next;
}

/** 레벨 0~1 → 구슬 배율 1.00 ~ 1.18 (범위 밖은 클램프 · 없는 값은 1.00) */
export function voiceOrbScale(level: number | null | undefined): number {
  const l = hasMetering(level) ? (level <= 0 ? 0 : level >= 1 ? 1 : level) : 0;
  return VOICE_ORB_MIN_SCALE + (VOICE_ORB_MAX_SCALE - VOICE_ORB_MIN_SCALE) * l;
}
