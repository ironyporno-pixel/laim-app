/**
 * 급구(urgent) 구인 카드 테두리를 한 바퀴 도는 보더 빔(border beam) — 파란 빛줄기.
 *
 * 카드 둥근 테두리(두께 2px)를 위(왼→오) → 오른쪽(위→아래) → 아래(오→왼) → 왼쪽(아래→위) 순서로
 * 빛줄기 하나가 천천히 돈다. 네 변의 빛줄기 띠는 같은 진행률 p(0~1) 하나로 움직인다.
 * 무거운 네이티브 모듈(SVG 등) 없이 View + expo-linear-gradient + reanimated 만 쓴다(JS/OTA).
 */
export const BORDER_BEAM = {
  /** 한 바퀴 도는 시간(ms) — 3~4초로 느긋하게 */
  periodMs: 3600,
  /** 카드 테두리 두께(px) — 이 두께의 고리만 보이게 안쪽을 가린다 */
  rimPx: 2,
  /** 변마다 빛줄기 띠가 드나드는 깊이(px) — 모서리 둥근 부분(반지름 18)까지 덮는다 */
  stripDepth: 18,
  /** 빛줄기 길이(px) */
  cometPx: 104,
  /** 빛줄기 색 — 파랑(#4AA8FF)에서 밝은 하늘색(#8FD8FF)·흰빛 하늘색까지, 양 끝은 투명 */
  colors: [
    'rgba(74,168,255,0)',
    'rgba(74,168,255,0.45)',
    'rgba(110,190,255,0.90)',
    'rgba(143,216,255,1)',
    'rgba(206,236,255,1)',
    'rgba(143,216,255,0.95)',
    'rgba(110,190,255,0.55)',
    'rgba(74,168,255,0)',
  ] as const,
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
 * 각 띠는 자기 변 구간을 지날 때는 변을 따라가고, 구간 밖에서는 같은 속도로 계속 흘러가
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
