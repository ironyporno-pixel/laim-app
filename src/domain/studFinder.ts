/**
 * 벽 속 각재 찾기(스터드 파인더) — 자기 센서 신호 처리 순수 함수
 *
 *  React Native · Expo 의존이 없다 (화면 src/app/stud-finder.tsx 와 테스트 tests/studFinder.test.mjs 가 그대로 쓴다).
 *
 *  흐름:
 *  1. 아이폰 자기 센서(Magnetometer)가 80ms 간격으로 x·y·z(μT)를 준다 → `magneticMagnitude` 로 크기(μT)로 만든다.
 *  2. 평탄한 벽에서 몇 초(8샘플 ≈ 0.64초) 모은 크기의 평균을 기준값(영점)으로 잡는다 → `summarizeSamples`
 *  3. 매 샘플의 편차 = 현재 크기 − 기준값 (`deviationOf`). 편차가 문턱(`enterDelta`)을 넘어 올라갔다가
 *     해제 문턱(`exitDelta`) 아래로 내려오면 "금속 발견" 1건으로 판정한다 (`stepDetector`).
 *     · 히스테리시스(enter > exit): 문턱 근처에서 흔들려도 한 번만 울린다.
 *     · 쿨다운(cooldownMs): 같은 자리에서 연속으로 울리지 않게 한다.
 *  4. 발견 기록은 편차 최댓값·시각·기준값을 남겨, 벽면을 훑은 순서대로 시간 간격을 대강 볼 수 있다.
 *  5. "삑" 소리는 짧은 사인파 PCM + 44바이트 WAV 헤더를 직접 만든다 (`buildBeepWavBytes`).
 */

/* ─────────────────────────── 상수 ─────────────────────────── */

/** 자기 센서 샘플 간격 (ms) — 12.5Hz */
export const STUD_SAMPLE_INTERVAL_MS = 80;
/** 기준(영점) 보정에 모으는 샘플 수 — 80ms × 8 = 약 0.64초 */
export const STUD_CALIBRATION_SAMPLES = 8;
/** 기준 보정으로 인정할 최소 샘플 수 */
export const STUD_CALIBRATION_MIN_SAMPLES = 3;
/** 발견 뒤 이 시간(ms) 동안은 같은 자리에서 다시 울리지 않는다 */
export const STUD_COOLDOWN_MS = 900;
/** 보관하는 발견 기록 최대 개수 */
export const STUD_MAX_FINDINGS = 50;
/** 기준이 이보다 흔들리면(표준편차 μT) 다시 보정하라고 안내한다 */
export const STUD_BASELINE_NOISY_STD = 2.5;

export type StudSensitivityKey = 'high' | 'normal' | 'low';

export interface StudSensitivity {
  key: StudSensitivityKey;
  label: string;
  /** 이 편차(μT) 이상으로 올라서면 "반응 감지" 시작 */
  enterDelta: number;
  /** 이 편차(μT) 아래로 내려오면 한 번의 발견으로 확정 (히스테리시스) */
  exitDelta: number;
  note: string;
}

/** 민감도 3단계 — 기본은 표준(7 μT) */
export const STUD_SENSITIVITY: Record<StudSensitivityKey, StudSensitivity> = {
  high: { key: 'high', label: '예민', enterDelta: 4, exitDelta: 1.5, note: '4 μT 부터 반응' },
  normal: { key: 'normal', label: '표준', enterDelta: 7, exitDelta: 2.5, note: '7 μT 부터 반응' },
  low: { key: 'low', label: '둔감', enterDelta: 12, exitDelta: 4, note: '12 μT 부터 반응' },
};

export const STUD_SENSITIVITY_KEYS: StudSensitivityKey[] = ['high', 'normal', 'low'];
export const STUD_DEFAULT_SENSITIVITY: StudSensitivityKey = 'normal';

/** 화면에 그대로 보여 주는 사용법·한계 안내 */
export const STUD_USAGE_TIP =
  '벽에 폰을 편평하게 대고 천천히 상하·좌우로 훑으세요. 철·나사못의 금속에만 반응하고, 콘크리트 벽이나 금속이 없는 각재는 잘 잡지 못합니다. 정확한 위치는 시공 전 확인용 참고로만 쓰세요.';
/** 오작동 주의 안내 */
export const STUD_CAUTION_TIP =
  '나침반·금속 물체(폰 케이스 자석, 차키 등) 가까이서는 오작동할 수 있어요. 케이스 자석이나 금속 액세서리를 벗기고, 벽에서 손을 떼지 말고 천천히 움직이세요.';

/* ─────────────────────────── 샘플 · 기준값 ─────────────────────────── */

/** 자기장 크기(μT) = √(x² + y² + z²). 값이 유효하지 않으면 0 */
export function magneticMagnitude(x: number, y: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return 0;
  return Math.sqrt(x * x + y * y + z * z);
}

export interface Baseline {
  mean: number;
  std: number;
  count: number;
}

/** 모은 샘플들의 평균·표준편차. 유효 샘플이 최소 수보다 적으면 null */
export function summarizeSamples(samples: number[]): Baseline | null {
  const valid = samples.filter((v) => Number.isFinite(v));
  if (valid.length < STUD_CALIBRATION_MIN_SAMPLES) return null;
  let sum = 0;
  for (const v of valid) sum += v;
  const mean = sum / valid.length;
  let variance = 0;
  for (const v of valid) variance += (v - mean) * (v - mean);
  variance /= valid.length;
  return { mean, std: Math.sqrt(variance), count: valid.length };
}

/** 기준값 대비 편차 (μT) — 양수면 기준보다 강한 자기장(금속 의심) */
export function deviationOf(magnitude: number, baseline: number): number {
  if (!Number.isFinite(magnitude) || !Number.isFinite(baseline)) return 0;
  return magnitude - baseline;
}

/** 기준값 대비 상대 편차 (%) — 기준이 0에 가까우면 0 */
export function relativePercent(delta: number, baseline: number): number {
  if (!Number.isFinite(delta) || !Number.isFinite(baseline) || Math.abs(baseline) < 0.01) return 0;
  return (delta / Math.abs(baseline)) * 100;
}

/* ─────────────────────────── 게이지 ─────────────────────────── */

/**
 * 0..1 게이지 — 편차 0이면 0, 문턱의 2배 이상이면 1.
 * 막대 길이와 색 단계에 쓴다.
 */
export function heatOf(delta: number, enterDelta: number): number {
  if (!Number.isFinite(delta) || delta <= 0) return 0;
  const top = Math.max(1, enterDelta * 2);
  return Math.min(1, delta / top);
}

export type HeatBand = 'calm' | 'warm' | 'hot';

/** 게이지 색 단계 — 낮으면 라임(calm), 문턱 근처면 주황(warm), 넘으면 빨강(hot) */
export function heatBand(heat: number): HeatBand {
  if (!Number.isFinite(heat) || heat < 0.28) return 'calm';
  if (heat < 0.62) return 'warm';
  return 'hot';
}

/* ─────────────────────────── 발견 판정 ─────────────────────────── */

export type DetectorPhase = 'idle' | 'rising';

export interface DetectorState {
  phase: DetectorPhase;
  /** rising 동안 기록한 편차 최댓값 */
  peakDelta: number;
  /** peakDelta 를 찍은 시각 (epoch ms) */
  peakAt: number;
  /** 마지막으로 발견을 확정한 시각 (epoch ms) */
  lastFoundAt: number | null;
  /** 다음 발견에 붙일 번호 (1부터) */
  nextId: number;
}

export const INITIAL_DETECTOR_STATE: DetectorState = {
  phase: 'idle',
  peakDelta: 0,
  peakAt: 0,
  lastFoundAt: null,
  nextId: 1,
};

export interface StudFinding {
  /** 1부터 차례로 붙는 번호 */
  id: number;
  /** 발견을 확정한 시각 (epoch ms) */
  at: number;
  /** 편차가 가장 컸던 시각 (epoch ms) */
  peakAt: number;
  /** 편차 최댓값 (μT) */
  peakDelta: number;
  /** 그때의 기준값 (μT) */
  baseline: number;
}

export type DetectorEvent = 'none' | 'rising' | 'found';

export interface DetectorStep {
  state: DetectorState;
  event: DetectorEvent;
  finding: StudFinding | null;
}

export interface DetectorOptions {
  enterDelta: number;
  exitDelta: number;
  cooldownMs?: number;
  baseline?: number;
}

/**
 * 샘플 하나로 발견 상태를 갱신한다 (순수 함수 — 새 state 를 돌려준다).
 *  · idle: delta ≥ enterDelta → phase 'rising' (event 'rising')
 *  · rising: 최댓값 갱신 → delta ≤ exitDelta 이면 확정.
 *      단 마지막 발견 뒤 cooldownMs 안이면 울리지 않고 조용히 idle 로 돌아간다.
 */
export function stepDetector(state: DetectorState, delta: number, nowMs: number, opts: DetectorOptions): DetectorStep {
  if (!Number.isFinite(delta) || !Number.isFinite(nowMs)) {
    return { state, event: 'none', finding: null };
  }
  const cooldown = opts.cooldownMs ?? STUD_COOLDOWN_MS;
  const exitDelta = Math.min(opts.exitDelta, opts.enterDelta - 0.001);

  if (state.phase === 'idle') {
    if (delta >= opts.enterDelta) {
      return {
        state: { ...state, phase: 'rising', peakDelta: delta, peakAt: nowMs },
        event: 'rising',
        finding: null,
      };
    }
    return { state, event: 'none', finding: null };
  }

  // phase === 'rising'
  const peakDelta = Math.max(state.peakDelta, delta);
  const peakAt = delta > state.peakDelta ? nowMs : state.peakAt;

  if (delta <= exitDelta) {
    const cooled = state.lastFoundAt === null || nowMs - state.lastFoundAt >= cooldown;
    if (!cooled || peakDelta < opts.enterDelta) {
      // 쿨다운 중 — 같은 자리에서 연속으로 울리지 않는다
      return {
        state: { ...state, phase: 'idle', peakDelta: 0, peakAt: 0 },
        event: 'none',
        finding: null,
      };
    }
    const finding: StudFinding = {
      id: state.nextId,
      at: nowMs,
      peakAt,
      peakDelta: round1(peakDelta),
      baseline: round1(opts.baseline ?? 0),
    };
    return {
      state: { phase: 'idle', peakDelta: 0, peakAt: 0, lastFoundAt: nowMs, nextId: state.nextId + 1 },
      event: 'found',
      finding,
    };
  }

  return {
    state: { ...state, peakDelta, peakAt },
    event: 'none',
    finding: null,
  };
}

/** 새 발견을 맨 앞(최신순)에 넣고 max 개만 보관한다 */
export function appendFinding(list: StudFinding[], finding: StudFinding, max: number = STUD_MAX_FINDINGS): StudFinding[] {
  const next = [finding, ...list];
  return next.length > max ? next.slice(0, max) : next;
}

/**
 * 최신순 목록에서 newer 바로 다음(older)과의 시간 간격(초).
 * older 가 없으면(첫 발견) null.
 */
export function findingGapSec(newer: StudFinding, older: StudFinding | null | undefined): number | null {
  if (!older) return null;
  const gap = (newer.at - older.at) / 1000;
  if (!Number.isFinite(gap) || gap < 0) return null;
  return gap;
}

/* ─────────────────────────── 표기 ─────────────────────────── */

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/** "48.2 μT" */
export function formatMicroTesla(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return '— μT';
  return `${v.toFixed(digits)} μT`;
}

/** "+12.4 μT" · "−3.2 μT" */
export function formatDelta(delta: number, digits = 1): string {
  if (!Number.isFinite(delta)) return '— μT';
  const sign = delta > 0 ? '+' : delta < 0 ? '−' : '';
  return `${sign}${Math.abs(delta).toFixed(digits)} μT`;
}

/** "21:44:05" — 기기 로컬 시각 */
export function formatClock(atMs: number): string {
  const d = new Date(atMs);
  const p = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** "이전 대비 2.4초" / "첫 발견" */
export function formatGap(gapSec: number | null): string {
  if (gapSec === null || !Number.isFinite(gapSec)) return '첫 발견';
  return `이전 대비 ${gapSec.toFixed(1)}초`;
}

/** 발견 기록 제목 — "발견 3" */
export function findingTitle(id: number): string {
  return `발견 ${id}`;
}

/* ─────────────────────────── 삑 소리 (WAV) ─────────────────────────── */

export const STUD_BEEP_SAMPLE_RATE = 22050;
export const STUD_BEEP_HZ = 880;
export const STUD_BEEP_MS = 90;

/** 짧은 사인파 PCM (16bit mono, little-endian). 앞뒤를 부드럽게 페이드해 딸깍 소리를 줄인다 */
export function buildBeepPcm(
  freqHz: number = STUD_BEEP_HZ,
  durationMs: number = STUD_BEEP_MS,
  sampleRate: number = STUD_BEEP_SAMPLE_RATE,
): Uint8Array {
  const count = Math.max(1, Math.floor((sampleRate * durationMs) / 1000));
  const bytes = new Uint8Array(count * 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fadeIn = Math.max(1, Math.floor(sampleRate * 0.004));
  const fadeOut = Math.max(1, Math.floor(sampleRate * 0.008));
  for (let i = 0; i < count; i += 1) {
    const t = i / sampleRate;
    const fade = Math.min(1, i / fadeIn, (count - 1 - i) / fadeOut);
    const sample = Math.round(Math.sin(2 * Math.PI * freqHz * t) * 12000 * Math.max(0, fade));
    view.setInt16(i * 2, sample, true);
  }
  return bytes;
}

/** PCM(Uint8Array · 16bit mono) → 44바이트 WAV 헤더 + PCM 바이트 */
export function buildWavBytes(pcm: Uint8Array, sampleRate: number = STUD_BEEP_SAMPLE_RATE, channels = 1): Uint8Array {
  const dataLen = pcm.length - (pcm.length % 2);
  const out = new Uint8Array(44 + dataLen);
  const v = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const writeAscii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) v.setUint8(offset + i, s.charCodeAt(i));
  };
  writeAscii(0, 'RIFF');
  v.setUint32(4, 36 + dataLen, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  v.setUint32(16, 16, true); // fmt 청크 크기
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, channels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * channels * 2, true); // byteRate
  v.setUint16(32, channels * 2, true); // blockAlign
  v.setUint16(34, 16, true); // bitsPerSample
  writeAscii(36, 'data');
  v.setUint32(40, dataLen, true);
  out.set(pcm.subarray(0, dataLen), 44);
  return out;
}

/** 기본 삑 소리 WAV 한 벌 (expo-audio 가 재생할 파일 내용) */
export function buildBeepWavBytes(): Uint8Array {
  return buildWavBytes(buildBeepPcm(), STUD_BEEP_SAMPLE_RATE, 1);
}
