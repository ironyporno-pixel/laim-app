/**
 * 50번 「2축 물방울 수평계」 + 56번 배수 구배 모드 · 180° 영점 보정 — 순수 계산 모듈
 *
 * expo-sensors Accelerometer 가 주는 중력 가속도(단위 g)를 읽어, 폰을 평평하게 눕힌 상태에서
 * 가로(x) · 세로(y) 두 축의 기울기(°)를 계산한다(기기 좌표: +x 오른쪽, +y 위쪽, +z 화면 바깥 —
 * 화면을 위로 눕히면 z ≈ −1).
 *
 *   · tiltFromAccel : 가로 기울기 = atan2(x, √(y²+z²)) · 세로 기울기 = atan2(y, √(x²+z²)) · 전체 기울기 = atan2(√(x²+y²), |z|)
 *   · applyZero     : 「0° 잡기」 — 지금 자세를 영점으로 저장하고 뺀 값(폰을 180° 돌려 놓아도 영점이 맞는다)
 *   · bubbleOffset  : 원형 물방울 위치(−1~1) — 기울어진 쪽(낮은 쪽)의 반대(높은 쪽)로 기포가 뜬다
 *   · isLevel       : 두 축 |기울기| ≤ 허용(기본 0.5°) → 0° 수평
 *   · slopePercentFromTilt : 배수 구배 모드 — 두 축 중 큰 기울기로 tan(각)×100 (%) · 1/N 비율 · 1m당 mm
 *   · gradeVerdict  : 목표 구배(1/50 · 1/100 …)와 비교한 판정(목표 ±0.25%p 안이면 맞음)
 *
 * React Native 를 쓰지 않아 node 테스트(tests/bubbleLevel.test.mjs)로 검증한다.
 */

export type AccelSample = { x: number; y: number; z: number };

export type TiltReading = {
  /** 가로 기울기(°) — + 오른쪽이 아래로 */
  xDeg: number;
  /** 세로 기울기(°) — + 위쪽이 아래로 */
  yDeg: number;
  /** 수평에서 전체 기울기(°) — 항상 0 이상 */
  totalDeg: number;
  /** 가속도 값이 정상인지 */
  valid: boolean;
};

export type TiltZero = { xDeg: number; yDeg: number };

/** 원형 물방울이 가리키는 최대 기울기(°) — 이보다 기울면 가장자리에 붙는다 */
export const BUBBLE_RANGE_DEG = 5;
/** 0° 수평 판정 허용 오차(°) */
export const LEVEL_TOLERANCE_DEG = 0.5;
/** 수평 판정 해제(히스테리시스) — ±0.8° 밖으로 벗어나야 '벗어남' */
export const LEVEL_EXIT_DEG = 0.8;
/** Accelerometer 업데이트 주기(ms) */
export const BUBBLE_SENSOR_INTERVAL_MS = 60;
/** 저역 통과 필터 계수 — 새 값에 이만큼 무게 */
export const BUBBLE_SMOOTH_ALPHA = 0.25;
/** 구배 판정 허용 폭(%p) — 목표 2% 면 1.75~2.25% 안이면 '맞음' */
export const SLOPE_TOLERANCE_PP = 0.25;

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;
const MIN_GRAVITY = 0.2;

export const EMPTY_TILT: TiltReading = { xDeg: 0, yDeg: 0, totalDeg: 0, valid: false };

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function isAccelValid(sample: AccelSample | null | undefined): boolean {
  if (!sample) return false;
  const { x, y, z } = sample;
  if (typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number') return false;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return false;
  return Math.hypot(x, y, z) >= MIN_GRAVITY;
}

/** 가속도(중력 포함, g) → 두 축 기울기(°) */
export function tiltFromAccel(sample: AccelSample | null | undefined): TiltReading {
  if (!sample || !isAccelValid(sample)) return EMPTY_TILT;
  const { x, y, z } = sample;
  const xDeg = Math.atan2(x, Math.hypot(y, z)) * RAD_TO_DEG;
  const yDeg = Math.atan2(y, Math.hypot(x, z)) * RAD_TO_DEG;
  const totalDeg = Math.atan2(Math.hypot(x, y), Math.abs(z)) * RAD_TO_DEG;
  return { xDeg: round2(xDeg), yDeg: round2(yDeg), totalDeg: round2(totalDeg), valid: true };
}

/** 지금 자세를 영점(0°)으로 저장 — 「0° 잡기」 */
export function makeZero(reading: TiltReading): TiltZero | null {
  if (!reading.valid) return null;
  return { xDeg: reading.xDeg, yDeg: reading.yDeg };
}

/** 영점 보정 적용 — 표시 기울기 = 현재 − 영점. 영점이 없으면 그대로 */
export function applyZero(reading: TiltReading, zero: TiltZero | null | undefined): TiltReading {
  if (!reading.valid) return EMPTY_TILT;
  if (!zero) return reading;
  const xDeg = round2(reading.xDeg - zero.xDeg);
  const yDeg = round2(reading.yDeg - zero.yDeg);
  return { xDeg, yDeg, totalDeg: round2(Math.hypot(xDeg, yDeg)), valid: true };
}

/** 원형 물방울 위치 — 물방울은 높은 쪽으로 뜬다(기울기 부호의 반대). −1~1 로 자른다 */
export function bubbleOffset(reading: TiltReading, rangeDeg: number = BUBBLE_RANGE_DEG): { x: number; y: number } {
  const range = Math.max(0.1, rangeDeg);
  if (!reading.valid) return { x: 0, y: 0 };
  const clamp = (v: number) => Math.min(1, Math.max(-1, v));
  // 세로(yDeg +)는 폰 위쪽이 아래로 → 기포는 아래(화면 아래 = +y 픽셀)로? 화면 좌표(y 아래로 +)로 돌려준다.
  //   · xDeg + (오른쪽이 아래) → 기포는 왼쪽(−x)
  //   · yDeg + (위쪽이 아래) → 기포는 아래쪽(화면 좌표 +y)
  return { x: round2(clamp(-reading.xDeg / range)), y: round2(clamp(reading.yDeg / range)) };
}

/** 0° 수평 판정 — 두 축 모두 허용 오차 안 */
export function isLevel(reading: TiltReading, toleranceDeg: number = LEVEL_TOLERANCE_DEG): boolean {
  if (!reading.valid) return false;
  const tol = Math.max(0.01, toleranceDeg);
  return Math.abs(reading.xDeg) <= tol && Math.abs(reading.yDeg) <= tol;
}

/** 수평 판정 히스테리시스 — 들어올 때 tolerance, 나갈 때 exit */
export function levelHysteresis(prevLevel: boolean, reading: TiltReading, toleranceDeg: number = LEVEL_TOLERANCE_DEG, exitDeg: number = LEVEL_EXIT_DEG): boolean {
  if (!reading.valid) return false;
  if (prevLevel) {
    return Math.abs(reading.xDeg) <= exitDeg && Math.abs(reading.yDeg) <= exitDeg;
  }
  return isLevel(reading, toleranceDeg);
}

/* ───── 배수 구배 모드 (56번) ───── */

export type SlopePreset = {
  id: string;
  /** 1:N 의 N */
  n: number;
  ratio: number;
  percent: number;
  label: string;
  angleDeg: number;
  mmPerM: number;
};

function preset(id: string, n: number): SlopePreset {
  const ratio = 1 / n;
  const percent = round2(ratio * 100);
  return {
    id,
    n,
    ratio,
    percent,
    label: `1/${n} · ${percent}%`,
    angleDeg: round2(Math.atan(ratio) * RAD_TO_DEG),
    mmPerM: round1(ratio * 1000),
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** 자주 쓰는 바닥 배수 구배 — 1/50(2%) · 1/80(1.25%) · 1/100(1%) · 1/200(0.5%) */
export const SLOPE_PRESETS: readonly SlopePreset[] = [preset('1/50', 50), preset('1/80', 80), preset('1/100', 100), preset('1/200', 200)];
export const DEFAULT_SLOPE_PRESET = SLOPE_PRESETS[0];

/** 두 축 중 큰 기울기의 tan(%) — 구배(%) */
export function slopePercentFromTilt(reading: TiltReading): number {
  if (!reading.valid) return 0;
  const px = Math.abs(Math.tan(reading.xDeg * DEG_TO_RAD));
  const py = Math.abs(Math.tan(reading.yDeg * DEG_TO_RAD));
  return Math.round(Math.max(px, py) * 10000) / 100;
}

/** 기울어진 방향 — 어느 축이 더 큰지와 부호(화면 위/아래·왼쪽/오른쪽) */
export function slopeDirection(reading: TiltReading): { axis: 'x' | 'y'; sign: 1 | -1 } {
  if (Math.abs(reading.yDeg) > Math.abs(reading.xDeg)) {
    return { axis: 'y', sign: reading.yDeg >= 0 ? 1 : -1 };
  }
  return { axis: 'x', sign: reading.xDeg >= 0 ? 1 : -1 };
}

export function slopeDirectionLabel(reading: TiltReading): string {
  const { axis, sign } = slopeDirection(reading);
  if (axis === 'x') return sign > 0 ? '오른쪽이 낮음' : '왼쪽이 낮음';
  return sign > 0 ? '위쪽이 낮음' : '아래쪽이 낮음';
}

/** 구배(%) → 1/N 비율 표기 — 2.08% → "1/48" (1% 미만은 소수 그대로) */
export function ratioLabelFromPercent(percent: number): string {
  if (!Number.isFinite(percent) || percent <= 0.01) return '평평';
  const n = 100 / percent;
  if (n >= 10) return `1/${Math.round(n)}`;
  return `1/${Math.round(n * 10) / 10}`;
}

/** 구배(%) → 1m당 높이 차(mm) */
export function mmPerMeter(percent: number): number {
  // 1m(1000mm) × 구배% → mm (2% = 20mm/m)
  return Math.round(percent * 100) / 10;
}

export type GradeStatus = 'ok' | 'steep' | 'flat' | 'invalid';

export type GradeVerdict = {
  status: GradeStatus;
  /** 실측 − 목표 (%p) — +면 목표보다 기울어짐 */
  diffPp: number;
  label: string;
  hint: string;
};

/** 목표 구배와 비교 — ±tolPp 안이면 ok, 크면 steep(빠름), 작으면 flat(완만) */
export function gradeVerdict(measuredPct: number, targetPct: number, tolPp: number = SLOPE_TOLERANCE_PP): GradeVerdict {
  if (!Number.isFinite(measuredPct) || measuredPct < 0 || !Number.isFinite(targetPct) || targetPct <= 0) {
    return { status: 'invalid', diffPp: 0, label: '측정값 없음', hint: '폰을 바닥에 평평하게 눕혀 주세요.' };
  }
  const diffPp = Math.round((measuredPct - targetPct) * 100) / 100;
  if (Math.abs(diffPp) <= tolPp) {
    return { status: 'ok', diffPp, label: '목표 구배에 맞아요', hint: `목표 ±${tolPp}%p 안이에요.` };
  }
  if (diffPp > 0) {
    return { status: 'steep', diffPp, label: '목표보다 기울어요', hint: `목표보다 ${Math.abs(diffPp)}%p 높아요 — 물이 빠르게 흐를 수 있어요.` };
  }
  return { status: 'flat', diffPp, label: '목표보다 완만해요', hint: `목표보다 ${Math.abs(diffPp)}%p 낮아요 — 물이 고일 수 있어요.` };
}

/** 표시용 — "0.0°" · "2.1%" · "+0.8°" */
export function formatDeg(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return '—';
  return `${Math.abs(v) < 0.05 ? '0.0' : v.toFixed(digits)}°`;
}

export function formatSignedDeg(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v) < 0.05 ? 0 : v;
  return `${a > 0 ? '+' : ''}${a.toFixed(digits)}°`;
}

export function formatPct(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)}%`;
}
