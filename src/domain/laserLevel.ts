/**
 * 카메라 레이저 레벨 — 순수 계산 모듈 (UI·센서·카메라와 분리)
 *
 * expo-sensors Accelerometer 가 주는 중력 가속도(단위 g)를 기기 좌표에서 읽어
 * 화면 회전 없이 **세로(portrait)** 기준으로 기울기를 계산한다.
 *
 * 기기 좌표 (expo-sensors / iOS CoreMotion, 세로로 들고 화면이 나를 향할 때)
 *   +x = 화면 오른쪽, +y = 화면 위쪽, +z = 화면 바깥(나 쪽)
 *   세로로 바로 세우면 중력이 아래(−y)로만 걸려 (0, −1, 0),
 *   화면을 위로 눕히면 (0, 0, −1) 이 온다.
 *
 * 각도 정의
 *   roll(좌우 기울기)  = atan2(x, −y)
 *       카메라 화면이 제자리에서 좌우로 도는 각. 수평선(가로 십자선)이 세계의 수평과
 *       맞는지는 이 각이 0인지로 본다. 오른쪽이 아래로 내려가면 +.
 *       화면이 바닥과 거의 평행하면(눕혀지면) 값이 정의되지 않으므로 flat 으로 표시한다.
 *   pitch(앞뒤 기울기) = atan2(−z, hypot(x, y))
 *       폰을 세운 상태에서 위쪽이 뒤로 젖혀지면 +, 앞으로 숙이면 −, 눕히면 ±90.
 *   수직 편차(vertical) = acos(|y|) (→ 0..90°)
 *       화면의 세로축(기기 y축)이 중력 방향과 얼마나 어긋났는지. 세로십자선이
 *       지면에 수직인지는 roll·pitch 가 모두 0에 가까운지와 같다.
 *       부호는 roll·pitch 방향을 따라 +/− 를 붙인다.
 *
 * 모드
 *   horizontal : 수평 오차 = roll
 *   vertical   : 수직 오차 = vertical (부호 포함)
 *
 * 진동은 ±tol 안에 "들어올 때" 한 번만 울리고, exit(기본 1.2°) 밖으로 벗어났다가
 * 다시 들어오면 또 울린다(히스테리시스).
 */

export type LevelMode = 'horizontal' | 'vertical';

export interface AccelSample {
  x: number;
  y: number;
  z: number;
}

export interface LevelReading {
  /** 좌우 기울기(°) — + 오른쪽이 아래로. 수평 모드의 오차 */
  roll: number;
  /** 앞뒤 기울기(°) — + 위쪽이 뒤로, 눕히면 ±90 */
  pitch: number;
  /** 현재 모드의 오차(°) — 수평 모드 = roll, 수직 모드 = 수직 편차(부호 포함) */
  error: number;
  /** |error| ≤ 허용 오차이고 눕혀지지 않은 상태 */
  inTolerance: boolean;
  /** 화면이 바닥과 거의 평행(눕혀짐) — 이때 수평 오차는 믿을 수 없다 */
  flat: boolean;
  /** 가속도 값이 정상(0 벡터·NaN 아님) */
  valid: boolean;
}

export const LEVEL_TOLERANCE_DEG = 0.5;
export const LEVEL_EXIT_TOLERANCE_DEG = 1.2;
/** |pitch| 가 이 값 이상이면 눕혀진 것(카메라가 바닥·천장을 향함)으로 본다 */
export const LEVEL_FLAT_PITCH_DEG = 80;
/** Accelerometer 업데이트 주기(ms) */
export const LEVEL_SENSOR_INTERVAL_MS = 80;
/** 저역 통과 필터 계수 — 새 값에 이만큼 무게를 준다 */
export const LEVEL_SMOOTH_ALPHA = 0.25;

const RAD_TO_DEG = 180 / Math.PI;
const MIN_GRAVITY = 0.2;
/** 화면 평면에 드리운 중력의 최소 크기 — 이보다 작으면 화면이 완전히 누운 상태 */
const MIN_PLANAR = 0.1;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export const EMPTY_LEVEL_READING: LevelReading = {
  roll: 0,
  pitch: 0,
  error: 0,
  inTolerance: false,
  flat: false,
  valid: false,
};

/** 가속도 샘플(중력 포함, 단위 g) → 현재 모드의 기울기 읽기 */
export function levelFromAccel(
  sample: AccelSample,
  mode: LevelMode,
  tolerance: number = LEVEL_TOLERANCE_DEG,
): LevelReading {
  const x = Number(sample?.x);
  const y = Number(sample?.y);
  const z = Number(sample?.z);
  const mag = Math.hypot(x, y, z);
  if (!Number.isFinite(mag) || mag < MIN_GRAVITY) return { ...EMPTY_LEVEL_READING };

  const nx = x / mag;
  const ny = y / mag;
  const nz = z / mag;

  // 화면 평면(x-y)에 드리운 중력의 크기. 0 이면 화면이 바닥/천장과 평행(눕혀짐)
  const planar = Math.hypot(nx, ny);
  // |pitch| ≥ 80° ⇔ |sin pitch| ≥ sin 80° ⇔ |nz| ≥ sin 80°
  const flat = Math.abs(nz) >= Math.sin((LEVEL_FLAT_PITCH_DEG * Math.PI) / 180);

  // roll: 화면 평면 안에서 아래 방향이 −y 에서 얼마나 돌았는지.
  // (눕혀지기 직전까지는 pitch 와 무관하게 유지되고, 완전히 눕으면 정의 불가 → 0 으로 둔다)
  const roll = planar < MIN_PLANAR ? 0 : Math.atan2(nx, -ny) * RAD_TO_DEG;

  // pitch: 위쪽이 얼마나 젖혀졌는지(roll 과 무관하게 안정적인 식)
  const pitch = Math.atan2(-nz, planar) * RAD_TO_DEG;

  // 수직 편차: 화면의 세로축(기기 y축)이 중력과 어긋난 각
  const verticalMag = Math.acos(clamp(Math.abs(ny), 0, 1)) * RAD_TO_DEG;
  const verticalError = (roll + pitch < 0 ? -1 : 1) * verticalMag;

  const error = mode === 'vertical' ? verticalError : roll;
  const usable = !flat;
  const inTolerance = usable && Math.abs(error) <= tolerance;

  return { roll, pitch, error, inTolerance, flat, valid: true };
}

export interface LevelTickResult {
  inside: boolean;
  tick: boolean;
}

/**
 * 진동 히스테리시스.
 *  - 밖에 있다가 |error| ≤ tolerance 로 들어오면 tick = true
 *  - 안에 있는 동안은 |error| ≤ exitTolerance 까지 머문다(경계에서 떨려도 다시 울리지 않음)
 *  - exitTolerance 를 넘어 나가면 inside = false
 * error 가 NaN/Infinity 면 밖으로 본다.
 */
export function nextLevelTick(
  inside: boolean,
  error: number,
  tolerance: number = LEVEL_TOLERANCE_DEG,
  exitTolerance: number = LEVEL_EXIT_TOLERANCE_DEG,
): LevelTickResult {
  const abs = Math.abs(error);
  const exit = Math.max(exitTolerance, tolerance);
  if (inside) {
    return { inside: abs <= exit, tick: false };
  }
  if (abs <= tolerance) return { inside: true, tick: true };
  return { inside: false, tick: false };
}

/** 모드 전환 */
export function toggleLevelMode(mode: LevelMode): LevelMode {
  return mode === 'horizontal' ? 'vertical' : 'horizontal';
}

export function levelModeLabel(mode: LevelMode): string {
  return mode === 'horizontal' ? '수평' : '수직';
}

/** 숫자를 소수점 한 자리 + 부호 + ° 로. 0.05 미만은 부호 없이 0.0° */
export function formatDegrees(deg: number): string {
  if (!Number.isFinite(deg)) return '– –';
  const rounded = Math.round(deg * 10) / 10;
  if (rounded === 0) return '0.0°';
  const sign = rounded > 0 ? '+' : '-';
  return `${sign}${Math.abs(rounded).toFixed(1)}°`;
}

/** 화면 아래 안내 문구 — 지금 어떻게 움직여야 하는지 */
export function levelHint(reading: LevelReading, mode: LevelMode): string {
  if (!reading.valid) return '기울기를 읽는 중…';
  if (reading.inTolerance) return mode === 'horizontal' ? '수평 맞음' : '수직 맞음';
  if (mode === 'horizontal') {
    if (reading.flat) return '폰을 세워서 수평을 맞춰 주세요';
    return reading.error > 0 ? '오른쪽이 조금 내려가 있어요' : '왼쪽이 조금 내려가 있어요';
  }
  if (Math.abs(reading.pitch) >= Math.abs(reading.roll)) {
    return reading.pitch > 0 ? '위쪽이 뒤로 젖혀져 있어요' : '위쪽이 앞으로 숙어 있어요';
  }
  return reading.roll > 0 ? '오른쪽이 조금 내려가 있어요' : '왼쪽이 조금 내려가 있어요';
}

/** 가속도 저역 통과 필터 — 손 떨림으로 숫자가 튀지 않게 */
export function lowPassAccel(prev: AccelSample | null, next: AccelSample, alpha: number = LEVEL_SMOOTH_ALPHA): AccelSample {
  if (!prev) return { x: next.x, y: next.y, z: next.z };
  const a = clamp(alpha, 0.01, 1);
  return {
    x: prev.x + (next.x - prev.x) * a,
    y: prev.y + (next.y - prev.y) * a,
    z: prev.z + (next.z - prev.z) * a,
  };
}
