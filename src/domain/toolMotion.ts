/**
 * 현장 도구함 모션 수치 — 박스 누름 · 도구 화면 열기/닫기 · 스캔라인
 *
 *  · 도구 메뉴 그리드((tabs)/tools.tsx)의 박스와, 도구 전체 화면 공통 틀(ToolFrame.tsx)이 함께 쓴다.
 *  · 화면 전환은 전부 짧게 끝난다 — 열기 340ms(+ 스캔라인 460ms, 기다림 없음), 닫기 240ms, 누름 140ms.
 *  · 무한 반복 없음. transform·opacity 만 움직여 모두 useNativeDriver 로 돌릴 수 있다.
 *  · 기기 '동작 줄이기'(Reduce Motion)가 켜져 있으면 toolMotion(true) 로 크기·이동·스캔라인을 빼고
 *    닫기 페이드(140ms)만 남긴다.
 *  · 이 파일은 React Native 를 쓰지 않는 순수 모듈이라 node 테스트(tests/toolMotion.test.mjs)로 검증한다.
 */

export type ToolMotionSpec = {
  /** 박스를 누르는 순간 라임 글로우가 켜지는 시간 */
  pressInMs: number;
  /** 손을 떼면 글로우가 꺼지는 시간 */
  pressOutMs: number;
  /** 누른 동안 아이콘이 살짝 커지는 배율 */
  pressGlyphScale: number;
  /** 도구 화면이 열리는 시간 (스케일 0.92→1 + 페이드 + 살짝 상승) */
  openMs: number;
  /** 열릴 때 시작 스케일 */
  openScaleFrom: number;
  /** 열릴 때 아래에서 올라오는 거리(px) */
  openRisePx: number;
  /** 상단 도구 아이콘이 커지며 나타나는 시작 배율 */
  glyphFrom: number;
  /** 스캔라인이 훑기 시작하기 전 지연 */
  scanDelayMs: number;
  /** 스캔라인이 위에서 아래로 훑는 시간 */
  scanMs: number;
  /** 스캔라인이 내려가는 거리(px) */
  scanTravelPx: number;
  /** 전원 버튼으로 닫힐 때 작아지며 내려가는 시간 */
  closeMs: number;
  /** 닫힐 때 끝 스케일 */
  closeScaleTo: number;
  /** 닫힐 때 화면 높이 대비 내려가는 비율 */
  closeDropRatio: number;
};

export const TOOL_MOTION: ToolMotionSpec = {
  pressInMs: 140,
  pressOutMs: 220,
  pressGlyphScale: 1.06,
  openMs: 340,
  openScaleFrom: 0.92,
  openRisePx: 28,
  glyphFrom: 0.4,
  scanDelayMs: 50,
  scanMs: 460,
  scanTravelPx: 150,
  closeMs: 240,
  closeScaleTo: 0.94,
  closeDropRatio: 0.14,
};

export const REDUCED_TOOL_MOTION: ToolMotionSpec = {
  pressInMs: 0,
  pressOutMs: 0,
  pressGlyphScale: 1,
  openMs: 0,
  openScaleFrom: 1,
  openRisePx: 0,
  glyphFrom: 1,
  scanDelayMs: 0,
  scanMs: 0,
  scanTravelPx: 0,
  closeMs: 140,
  closeScaleTo: 1,
  closeDropRatio: 0,
};

export function toolMotion(reduceMotion: boolean): ToolMotionSpec {
  return reduceMotion ? REDUCED_TOOL_MOTION : TOOL_MOTION;
}

/** 스캔라인 키프레임 — 값은 0~1 진행도에 대한 비율 (Animated.interpolate inputRange/outputRange 와 같은 모양) */
export const SCANLINE_FRAMES = {
  input: [0, 0.15, 0.75, 1] as const,
  opacity: [0, 1, 0.65, 0] as const,
  scaleXFrom: 0.35,
};

export function clamp01(t: number): number {
  if (!Number.isFinite(t) || t < 0) return 0;
  if (t > 1) return 1;
  return t;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function easeOutCubic(t: number): number {
  const p = clamp01(t);
  return 1 - Math.pow(1 - p, 3);
}

/** 스캔라인 진행도(0~1) → 내려간 거리 · 불투명도 · 가로 배율 */
export function scanlineMotion(
  t: number,
  travelPx: number,
): { translateY: number; opacity: number; scaleX: number } {
  const p = clamp01(t);
  const [i0, i1, i2, i3] = SCANLINE_FRAMES.input;
  const [o0, o1, o2, o3] = SCANLINE_FRAMES.opacity;
  let opacity: number;
  if (p <= i1) opacity = lerp(o0, o1, (p - i0) / (i1 - i0));
  else if (p <= i2) opacity = lerp(o1, o2, (p - i1) / (i2 - i1));
  else opacity = lerp(o2, o3, (p - i2) / (i3 - i2));
  return {
    translateY: p * travelPx,
    opacity,
    scaleX: lerp(SCANLINE_FRAMES.scaleXFrom, 1, easeOutCubic(p)),
  };
}

/** 박스 누름 진행도(0~1) → 라임 글로우 불투명도 · 아이콘 배율 */
export function boxPressMotion(
  t: number,
  glyphScale: number,
): { glowOpacity: number; glyphScale: number } {
  const p = clamp01(t);
  return {
    glowOpacity: p,
    glyphScale: lerp(1, glyphScale, easeOutCubic(p)),
  };
}
