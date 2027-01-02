/**
 * 글쓰기 FAB 모션 — A안 '가벼운 팝' (2026-12-30 대표님 선택).
 *
 * 스펙: `downloads/laim-fab-motion-spec.md` · 시안 영상 `downloads/laim-fab-motion-a.mp4`.
 * 누름 0ms 기준 총 0.42초:
 *   · FAB 스케일 1.0 → 0.88(60ms) → 1.085(170ms) → 0.985(260ms) → 1.0(340ms)
 *   · 라임 링 물결 한 번 — 20~440ms, 반지름 24→68 (easeOutCubic), 두께 2.6→1.2
 *   · 글로우 펄스 — 0 → 0.55(60ms) → 0.24(200ms) → 0(480ms), 스케일 1→1.55
 *   · 펜 ↔ X 아이콘 90° 회전 크로스페이드 — 30~200ms (easeOutCubic)
 *   · 3줄 메뉴 — 아래에서 살짝 튀어 오름 (translateY 14→0, scale 0.955→1), 스프링 f 3.6Hz · ζ 0.50, 줄별 22ms 지연
 *   · 머리말 — 딜레이 80ms, 스프링 f 3.6Hz · ζ 0.62, translateY 8→0
 *   · 스크림 — 50~270ms easeOutCubic 0 → 0.64
 *   · 닫힘 — 220ms easeInOutCubic 되감기 (링·글로우는 닫힘에서 표시하지 않음)
 *
 * React Native·Reanimated 를 쓰지 않는 순수 모듈(단위 테스트 `tests/writeFabMotion.test.mjs`).
 */

/** A안 스펙 값 (ms · px · 무단위). Reanimated 매핑도 여기 값으로 만든다 */
export const WRITE_FAB_MOTION = {
  /** FAB 지름(px) — 48 → 2027-01-02 「연필 위 · 글쓰기 아래」 세로 배치로 60 (TAB_FAB_SIZE 와 같은 값이어야 한다) */
  fabSize: 60,
  /** FAB 연필 아이콘 크기(px) — 22 (아래 「글쓰기」 글자와 세로로 얹는다) */
  iconSize: 22,
  /** FAB 스케일 키프레임 — atMs 시각에 scale. 구간 이징은 아래 SCALE_EASINGS 순서 */
  scaleFrames: [
    { atMs: 0, scale: 1 },
    { atMs: 60, scale: 0.88 },
    { atMs: 170, scale: 1.085 },
    { atMs: 260, scale: 0.985 },
    { atMs: 340, scale: 1 },
  ],
  /** 구간별 이징 — [0→60 outQuad, 60→170 outCubic, 170→260 inOutCubic, 260→340 inOutCubic] */
  scaleEasings: ['outQuad', 'outCubic', 'inOutCubic', 'inOutCubic'],
  /** 라임 링 물결 한 번 — 20~440ms. 반지름 24→68(easeOutCubic), 투명도 (1-u)^1.7 × 0.92, 두께 2.6→1.2 */
  ring: {
    delayMs: 20,
    durationMs: 420,
    radiusFrom: 24,
    radiusTo: 68,
    maxOpacity: 0.92,
    fadePower: 1.7,
    /** 링 뷰 기본 두께(px) — transform scale 로 반지름을 키우므로 중간값을 기준 두께로 쓴다 */
    strokePx: 1.9,
  },
  /** 글로우 펄스 — 0→0.55(60ms)→0.24(200ms)→0(480ms), 스케일 1→1.55(420ms easeOutCubic) */
  glow: {
    peakMs: 60,
    peakOpacity: 0.55,
    midMs: 200,
    midOpacity: 0.24,
    endMs: 480,
    scaleTo: 1.55,
    scaleMs: 420,
  },
  /** 펜 → X 아이콘 : 30~200ms easeOutCubic, 회전 0→+90°(펜) / −90°→0°(X) */
  icon: {
    delayMs: 30,
    durationMs: 170,
    rotateDeg: 90,
    /** 펜·X 투명도 계수 — 펜 1−p×1.15, X p×1.15−0.15 */
    fadeGain: 1.15,
  },
  /** 3줄 메뉴 — 딜레이 100 + i×22ms, 스프링 f 3.6Hz · ζ 0.50 (stiffness 512 · damping 22.6) */
  rows: {
    firstDelayMs: 100,
    staggerMs: 22,
    fromY: 14,
    fromScale: 0.955,
    fadeMs: 80,
    /** 투명도는 딜레이보다 20ms 먼저 시작한다 (스펙: tau − d + 0.02) */
    fadeLeadMs: 20,
    stiffness: 512,
    damping: 22.6,
  },
  /** 메뉴 머리말 — 딜레이 80ms, 스프링 f 3.6Hz · ζ 0.62 (stiffness 512 · damping 28.0), translateY 8→0, 페이드 100ms */
  head: {
    delayMs: 80,
    fromY: 8,
    fadeDelayMs: 60,
    fadeMs: 100,
    stiffness: 512,
    damping: 28.0,
  },
  /** 스크림 — 50~270ms easeOutCubic 0 → 0.64 */
  scrim: {
    delayMs: 50,
    durationMs: 270,
    maxOpacity: 0.64,
  },
  /** 닫힘 되감기 — 220ms easeInOutCubic */
  closeMs: 220,
} as const;

export const WRITE_FAB_ROW_COUNT = 3;

export type ScaleEasingName = (typeof WRITE_FAB_MOTION.scaleEasings)[number];

/** 오버슈트가 있는 2차 언더댐프 스프링을 reanimated `withSpring` 값으로 옮긴다: stiffness ω², damping 2ζω, mass 1 */
export function springFromFrequency(
  frequencyHz: number,
  dampingRatio: number,
): { stiffness: number; damping: number; mass: number } {
  const omega = 2 * Math.PI * frequencyHz;
  const stiffness = Math.round(omega * omega);
  const damping = Math.round(2 * dampingRatio * omega * 10) / 10;
  return { stiffness, damping, mass: 1 };
}

/** easeOutCubic — 1 − (1 − p)³ */
export function easeOutCubic(p: number): number {
  'worklet';
  const u = Math.min(1, Math.max(0, p));
  return 1 - Math.pow(1 - u, 3);
}

/** 링 물결 반지름(px) — 진행률 p(0~1, 선형)에서 easeOutCubic 으로 24 → 68 */
export function ringRadius(p: number): number {
  'worklet';
  const { radiusFrom, radiusTo } = WRITE_FAB_MOTION.ring;
  return radiusFrom + (radiusTo - radiusFrom) * easeOutCubic(p);
}

/** 링 물결 투명도 — 진행률 p(0~1)에서 (1 − p)^1.7 × 0.92 */
export function ringOpacity(p: number): number {
  'worklet';
  const u = Math.min(1, Math.max(0, p));
  return Math.pow(1 - u, WRITE_FAB_MOTION.ring.fadePower) * WRITE_FAB_MOTION.ring.maxOpacity;
}

/** 링 뷰(지름 = 2×radiusTo)의 transform scale — 반지름을 r 로 만들려면 r / radiusTo */
export function ringScale(p: number): number {
  'worklet';
  return ringRadius(p) / WRITE_FAB_MOTION.ring.radiusTo;
}

/** 펜 아이콘 불투명도 — p(0 펜 ~ 1 X)에서 1 − p×1.15 (0~1 로 자름) */
export function penOpacity(p: number): number {
  'worklet';
  return Math.min(1, Math.max(0, 1 - p * WRITE_FAB_MOTION.icon.fadeGain));
}

/** X 아이콘 불투명도 — p×1.15 − 0.15 (0~1 로 자름) */
export function xOpacity(p: number): number {
  'worklet';
  return Math.min(1, Math.max(0, p * WRITE_FAB_MOTION.icon.fadeGain - 0.15));
}

/** 줄 i 의 스프링 딜레이(ms) — 100 + i×22 */
export function rowDelayMs(index: number): number {
  return WRITE_FAB_MOTION.rows.firstDelayMs + index * WRITE_FAB_MOTION.rows.staggerMs;
}

export type CloseScaleStep = {
  /** 이 구간 길이(ms) */
  durationMs: number;
  /** 구간이 끝나는 스케일 */
  toScale: number;
  easing: 'inOutCubic' | 'inCubic' | 'inQuad';
};

/**
 * 닫힘(220ms)은 열림 스케일 키프레임을 뒤에서 앞으로 되감는다.
 * 열림: 1.0 →(60) 0.88 →(110) 1.085 →(90) 0.985 →(80) 1.0
 * 닫힘: 1.0 → 0.985 → 1.085 → 0.88 → 1.0, 각 구간 길이를 220/340 비율로 줄인다.
 */
export function closeScaleSteps(closeMs: number = WRITE_FAB_MOTION.closeMs): CloseScaleStep[] {
  const frames = WRITE_FAB_MOTION.scaleFrames;
  const totalMs = frames[frames.length - 1].atMs;
  const k = closeMs / totalMs;
  // 되감기 구간의 이징 — 앞 구간 이징의 역방향 (out→in, inOut→inOut)
  const reverseEasings: CloseScaleStep['easing'][] = ['inOutCubic', 'inOutCubic', 'inCubic', 'inQuad'];
  const steps: CloseScaleStep[] = [];
  let used = 0;
  for (let i = frames.length - 1; i > 0; i--) {
    const isLast = i === 1;
    const raw = (frames[i].atMs - frames[i - 1].atMs) * k;
    const durationMs = isLast ? closeMs - used : Math.round(raw);
    used += durationMs;
    steps.push({
      durationMs,
      toScale: frames[i - 1].scale,
      easing: reverseEasings[frames.length - 1 - i],
    });
  }
  return steps;
}
