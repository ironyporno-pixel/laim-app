/**
 * 급구(urgent) 구인 카드 테두리를 한 바퀴 도는 보더 빔(border beam) — 밝은 라임 빛줄기.
 *
 * 카드의 라임 고리(두께 2px) 위를 위(왼→오) → 오른쪽(위→아래) → 아래(오→왼) → 왼쪽(아래→위) 순서로
 * 빛줄기 하나가 천천히(6.5초/바퀴) 돈다. 빛줄기는 고리 폭(2px) 안에만 머물고 밖으로 번지지 않는다.
 * 네 변의 빛줄기 띠와 네 모서리 원호 조각이 같은 진행률 p(0~1) 하나로 움직인다.
 * 무거운 네이티브 모듈(SVG 등) 없이 View + expo-linear-gradient + reanimated 만 쓴다(JS/OTA).
 */
export type BeamStop = { at: number; r: number; g: number; b: number; a: number };

/**
 * 빛줄기 그라데이션 — u=0(꼬리 끝)에서 u=1(머리 끝)까지.
 * 꼬리는 길고 부드럽게 번지며, 머리 쪽에서 라임 고리를 살짝 밝힌 뒤(밝은 라임, 흰색 아님) 빠르게 사라진다.
 */
export const BEAM_STOPS: readonly BeamStop[] = [
  { at: 0.0, r: 200, g: 255, b: 62, a: 0 },
  { at: 0.18, r: 200, g: 255, b: 62, a: 0.05 },
  { at: 0.36, r: 206, g: 255, b: 72, a: 0.11 },
  { at: 0.54, r: 216, g: 255, b: 96, a: 0.2 },
  { at: 0.7, r: 226, g: 255, b: 128, a: 0.32 },
  { at: 0.83, r: 234, g: 255, b: 160, a: 0.44 },
  { at: 0.93, r: 238, g: 255, b: 186, a: 0.55 },
  { at: 0.975, r: 240, g: 255, b: 198, a: 0.4 },
  { at: 1.0, r: 240, g: 255, b: 198, a: 0 },
];

/** expo-linear-gradient colors — 꼬리(u=0) → 머리(u=1) 순 */
export const BEAM_COLORS = BEAM_STOPS.map((s) => `rgba(${s.r},${s.g},${s.b},${s.a})`) as unknown as readonly [
  string,
  string,
  ...string[],
];

/** reanimated interpolateColor 입력 구간 — BEAM_STOPS 의 at 값들 */
export const BEAM_INPUTS: readonly number[] = BEAM_STOPS.map((s) => s.at);

export const BORDER_BEAM = {
  /** 한 바퀴 도는 시간(ms) — 6.5초로 느긋하게 */
  periodMs: 6500,
  /** 빛줄기가 도는 라임 고리 두께(px) — 빛줄기는 이 폭(2px) 안에서만 보인다 */
  rimPx: 2,
  /** 카드 테두리 두께(px) — 고리는 그 안쪽에 그려지므로 반지름에서 뺀다 */
  cardBorderPx: 1,
  /** 빛줄기 길이(px) — 꼬리를 길게 길어 은은하게 지나간다 */
  cometPx: 260,
  colors: BEAM_COLORS,
} as const;

export type BeamOffsets = {
  /** 위 변 빛줄기의 가로 위치(translateX) */
  top: number;
  /** 오른쪽 변 빛줄기의 세로 위치(translateY) */
  right: number;
  /** 아래 변 빛줄기의 가로 위치(translateX) */
  bottom: number;
  /** 왼쪽 변 빛줄기의 세로 위치(translateY) */
  left: number;
};

/**
 * 진행률 p(0~1)에서 네 변 빛줄기 띠의 이동값(px)을 계산한다.
 * 각 띠는 자기 변 구간을 지날 때는 변을 따라가고, 구간 밖에서는 같은 속도로 계속 흘러
 * 화면 밖으로 나간다(overflow hidden). 모서리에서는 앞 변의 꼬리와 다음 변의 머리가 만난다.
 * reanimated 작업릿(useAnimatedStyle) 안에서도 그대로 부를 수 있다.
 */
export function beamOffsets(p: number, w: number, h: number, cometPx: number = BORDER_BEAM.cometPx): BeamOffsets {
  'worklet';
  const half = cometPx / 2;
  if (!(w > 0) || !(h > 0) || !(cometPx > 0) || !Number.isFinite(p)) {
    const off = -BORDER_BEAM.cometPx;
    return { top: off, right: off, bottom: off, left: off };
  }
  const s = p * 2 * (w + h); // 테두리를 따라간 거리(px)
  return {
    top: s - half, // 0..w → -half .. w-half
    right: s - w - half, // w..w+h → -half .. h-half
    bottom: w - (s - (w + h)) - half, // w+h..2w+h → w-half .. -half
    left: h - (s - (2 * w + h)) - half, // 2w+h..2w+2h → h-half .. -half
  };
}

/** 모서리 원호 조각의 번호 — 0: 왼쪽 위, 1: 오른쪽 위, 2: 오른쪽 아래, 3: 왼쪽 아래 */
export type BeamCorner = 0 | 1 | 2 | 3;

/**
 * 모서리 원호 조각이 받을 빛줄기 안 위치 u(0~1)를 계산한다.
 * 모서리 꼭짓점의 경로 위치(왼쪽 위 0 → 오른쪽 위 w → 오른쪽 아래 w+h → 왼쪽 아래 2w+h)를
 * 빛줄기 띠와 같은 식으로 u 로 바꾼다. 빛줄기가 모서리에서 먼 동안은 0 또는 1 로 잘리는데,
 * 그라데이션 양 끝의 알파가 0 이라 그대로 투명하다.
 * reanimated 작업릿(useAnimatedStyle) 안에서 그대로 부를 수 있다.
 */
export function beamCornerU(
  p: number,
  w: number,
  h: number,
  corner: BeamCorner,
  cometPx: number = BORDER_BEAM.cometPx,
): number {
  'worklet';
  if (!(w > 0) || !(h > 0) || !(cometPx > 0) || !Number.isFinite(p)) return 1;
  const L = 2 * (w + h);
  const s = p * L;
  const sv = corner === 0 ? 0 : corner === 1 ? w : corner === 2 ? w + h : 2 * w + h;
  // 모서리와 빛줄기 중심 사이의 거리를 테두리 한 바퀴 기준으로 감싼다(-L/2 .. L/2)
  let d = (sv - s + L / 2) % L;
  if (d < 0) d += L;
  d -= L / 2;
  const u = (d + cometPx / 2) / cometPx;
  return u < 0 ? 0 : u > 1 ? 1 : u;
}
