/**
 * 51번 「디지털 자석·금속 탐지기」 — 자기 센서(μT) 수치·파형·비프음/합틱으로 철근·철물·바닥 나사 위치를 찾는 순수 도메인
 *
 *  · expo-sensors Magnetometer 가 주는 x·y·z(μT)의 크기(magneticMagnitude)를 80ms 간격으로 모은다.
 *  · 「기준 잡기」 — 평평한 곳에서 몇 샘플(기본 8개)의 평균을 지구 자기장 기준값(baseline)으로 잡는다.
 *  · 편차(delta = 현재 μT − 기준 μT)로 반응 단계를 나눈다: 조용(<3) · 약한 반응(3~8) · 금속 반응(8~20) · 강한 반응(20+).
 *  · 파형 그래프용 최근 80샘플 히스토리 · 비프음 간격(강한 반응 220ms · 금속 반응 500ms) · 통계.
 *  · 각재 찾기(src/app/stud-finder.tsx)와 별개 도구 — 벽 속 각재(방향)·발견 기록이 아니라
 *    μT 수치·파형·비프음을 큰 계기 화면으로 보여 주는 '금속 탐지기'다(기존 buildBeepWavBytes 재사용).
 *  · React Native 를 쓰지 않아 node 테스트(tests/metalDetector.test.mjs)로 검증한다.
 */

export const METAL_SAMPLE_INTERVAL_MS = 80;
export const METAL_HISTORY_LENGTH = 80;
export const METAL_CALIBRATION_SAMPLES = 8;
export const METAL_CALIBRATION_MIN = 3;
/** 파형 그래프 세로 범위(μT) */
export const METAL_WAVE_MIN = 0;
export const METAL_WAVE_MAX = 150;

/** 편차(μT) 문턱 — 조용 / 약한 반응 / 금속 반응 / 강한 반응 */
export const METAL_THRESHOLDS = { notice: 3, found: 8, strong: 20 } as const;

export type MetalBandId = 'quiet' | 'notice' | 'found' | 'strong';

export type MetalBand = {
  id: MetalBandId;
  label: string;
  hint: string;
};

export function metalBand(delta: number): MetalBand {
  if (!Number.isFinite(delta) || delta < METAL_THRESHOLDS.notice) {
    return { id: 'quiet', label: '조용', hint: '주변 평소 자기장이에요. 천천히 훑어보세요.' };
  }
  if (delta < METAL_THRESHOLDS.found) {
    return { id: 'notice', label: '약한 반응', hint: '금속이 가까이 있을 수 있어요. 조금 더 천천히 움직여 보세요.' };
  }
  if (delta < METAL_THRESHOLDS.strong) {
    return { id: 'found', label: '금속 반응', hint: '철근·철물·나사가 가까워요. 이 근처를 천천히 오가 보세요.' };
  }
  return { id: 'strong', label: '강한 반응', hint: '바로 위·아래에 철물이 있어요. 이 자리를 표시해 두세요.' };
}

/** 자기장 크기(μT) */
export function magneticMagnitude(x: number, y: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return 0;
  return Math.hypot(x, y, z);
}

export type MetalBaseline = { mean: number; std: number; count: number };

/** 기준값 — 샘플 평균·표준편차. 최소 개수보다 적거나 이상한 값이면 null */
export function baselineFromSamples(samples: readonly number[], minCount: number = METAL_CALIBRATION_MIN): MetalBaseline | null {
  const vals = samples.filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0);
  if (vals.length < minCount) return null;
  const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
  const variance = vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length;
  return { mean: Math.round(mean * 10) / 10, std: Math.round(Math.sqrt(variance) * 10) / 10, count: vals.length };
}

export function deltaFromBaseline(magnitude: number, baseline: MetalBaseline | null | undefined): number {
  if (!baseline || !Number.isFinite(magnitude)) return 0;
  return Math.round((magnitude - baseline.mean) * 10) / 10;
}

/** 최근 max 개 샘플 히스토리 (이상한 값은 버림) */
export function pushHistory(history: readonly number[], magnitude: number, max: number = METAL_HISTORY_LENGTH): number[] {
  if (!Number.isFinite(magnitude) || magnitude < 0) return [...history];
  const limit = Math.max(1, Math.floor(max));
  const next = [...history, Math.round(magnitude * 10) / 10];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

/** 파형 막대 높이 비율 0~1 (0~150 μT) */
export function waveRatio(mag: number, min: number = METAL_WAVE_MIN, max: number = METAL_WAVE_MAX): number {
  if (!Number.isFinite(mag) || max <= min) return 0;
  return Math.min(1, Math.max(0, (mag - min) / (max - min)));
}

export type MetalStats = { min: number | null; max: number | null; avg: number | null };

export function historyStats(samples: readonly number[]): MetalStats {
  const vals = samples.filter((v) => Number.isFinite(v));
  if (vals.length === 0) return { min: null, max: null, avg: null };
  const sum = vals.reduce((s, v) => s + v, 0);
  return {
    min: Math.round(Math.min(...vals) * 10) / 10,
    max: Math.round(Math.max(...vals) * 10) / 10,
    avg: Math.round((sum / vals.length) * 10) / 10,
  };
}

/** 비프음 간격(ms) — 강한 반응 220ms · 금속 반응 500ms · 그 밖은 null(안 울림) */
export function chirpIntervalMs(delta: number): number | null {
  if (!Number.isFinite(delta)) return null;
  if (delta >= METAL_THRESHOLDS.strong) return 220;
  if (delta >= METAL_THRESHOLDS.found) return 500;
  return null;
}

/** 지금 비프음을 울려야 하는지 — 반응 문턱 이상이고 마지막 비프음에서 간격이 지났을 때 */
export function shouldChirp(delta: number, lastChirpAt: number, now: number): boolean {
  const interval = chirpIntervalMs(delta);
  if (interval === null) return false;
  if (!Number.isFinite(lastChirpAt)) return true;
  return now - lastChirpAt >= interval;
}

export function formatMicroTesla(v: number | null | undefined, digits = 1): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)} μT`;
}

export function formatDelta(delta: number | null | undefined, digits = 1): string {
  if (typeof delta !== 'number' || !Number.isFinite(delta)) return '—';
  const r = Math.round(delta * 10) / 10;
  return `${r > 0 ? '+' : ''}${r.toFixed(digits)} μT`;
}

export const METAL_USAGE_TIP =
  '폰을 벽·바닥에 편평하게 대고 천천히 상하·좌우로 훑으세요. 기준 잡기로 주변 자기장을 0으로 맞춘 뒤, 수치와 파형이 올라가는 자리를 찾으면 돼요.';
export const METAL_CAUTION =
  '자기 센서(나침반) 기반이라 폰 케이스 자석·신용카드·차키·스피커·전자기기 가까이에서는 잘못 반응해요. 철근·철물·나사에는 반응하지만 배관(플라스틱)·전선은 잘 못 잡아요. 타공 전에는 배관·전선 탐지기로 한 번 더 확인하세요.';
