/**
 * 하단 유리 도크 뒤 그라데이션 스크림 (2027-01-01 대표님 확정 — 무료 OTA)
 *
 *  대표님 지적: 스크롤되는 본문 글씨(특히 구인구직 탭의 '구인' 같은 글자)가 반투명 유리 도크 뒤로 비쳐 지저분하다.
 *  대표님이 정한 방식: 도크를 불투명하게 막지 말고, **도크 밑에 어두운 그라데이션을 한 겹 깔아** 스크롤 글씨가
 *  도크에 닿기 전에 자연스럽게 가라앉게 한다. 유리(블러·틴트·림) 느낌은 그대로.
 *
 *  · 도크 윗선보다 `fadeAbove`(56pt) 위에서 투명(alpha 0)으로 시작해 → 도크 윗선에서 `peakAlpha`(55%).
 *    (2027-01-01 02:00 대표님: 88%는 도크 유리 뒤가 거의 0으로 막혀 유리 느낌이 죽었다 → 55%로 옅게.
 *     도크 유리 뒤로 지나는 글씨 비침은 black-lime 7.2% · white-lime 4.5% · laser 6.3% — 유리는 살고 글씨는 읽히지 않는다.)
 *    오브가 도크 윗선 위로 17pt 솟아 있으니 오브 꼭대기보다 39pt 더 위에서 페이드가 시작된다.
 *  · 페이드 곡선은 `t^curve`(ease-in) — 위쪽은 아주 옅고 도크에 가까워질수록 빠르게 가라앉는다.
 *  · 도크 윗선 아래(도크 뒤 ~ 화면 맨 아래 홈 인디케이터)는 `peakAlpha`(55%) → `bottomAlpha`(100%)로 이어져
 *    화면 맨 끝(세이프 에어리어)에서는 스크롤 글씨가 완전히 가려진다.
 *  · 스크림 바탕색은 스킨 배경색 계열(`colors.dockScrim` — black-lime·laser `#050608`, white-lime `#E9EDF0`).
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/dockScrim.test.mjs`.
 */
import { DOCK_HEIGHT } from './plusMenuLayout.ts';

export const DOCK_SCRIM = {
  /** 페이드가 시작되는 높이 — 도크 윗선보다 이만큼 위(오브가 17pt 솟으므로 오브 꼭대기 위 39pt) */
  fadeAbove: 56,
  /** 페이드가 끝나는 곳(도크 윗선)의 스크림 농도 — 0 → 55% (2027-01-01 02:00 "유리 느낌이 안 난다" → 옅게) */
  peakAlpha: 0.55,
  /** 화면 맨 아래(홈 인디케이터 자리)에서의 농도 — 맨 끝은 완전히 덮어 세이프 에어리어 아래로 지나가는 글씨도 남지 않는다 */
  bottomAlpha: 1,
  /** 페이드 곡선 지수 — 1이면 직선, 클수록 위쪽은 옅고 도크 근처에서 빠르게 가라앉는다 */
  curve: 1.7,
  /** 페이드 구간의 색 정지 간격(pt) — 8pt 마다 한 점(곡선을 촘촘히 따라간다) */
  stopStep: 8,
} as const;

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** '#RRGGBB' → { r, g, b } — 잘못된 값이면 스크린 배경 기본값(#050608) */
export function hexRgb(hex: string): Rgb {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(String(hex ?? '').trim());
  if (!m) return { r: 5, g: 6, b: 8 };
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** 알파를 소수 넷째 자리까지로 정리한 rgba() 문자열 */
export function scrimRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexRgb(hex);
  const a = Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 0));
  return `rgba(${r},${g},${b},${Math.round(a * 10000) / 10000})`;
}

/**
 * 도크 윗선 위로 `rise` 만큼 떨어진 지점의 스크림 알파.
 *  · rise ≤ 0 (도크 윗선 및 그 아래) → peakAlpha
 *  · rise ≥ fadeAbove (페이드 맨 위) → 0
 */
export function scrimAlphaAt(rise: number, peak: number = DOCK_SCRIM.peakAlpha, curve: number = DOCK_SCRIM.curve): number {
  const fade = DOCK_SCRIM.fadeAbove;
  if (!Number.isFinite(rise) || rise >= fade) return 0;
  if (rise <= 0) return peak;
  const t = 1 - rise / fade;
  return peak * Math.pow(t, curve);
}

export interface DockScrimSpec {
  /** 스크림 높이 = fadeAbove + 도크 높이(62) + 도크 아래 여백(bottomSpace) — 화면 맨 아래까지 덮는다 */
  height: number;
  /** 위(투명) → 도크 윗선(peak) → 화면 맨 아래(bottomAlpha) */
  colors: readonly [string, string, ...string[]];
  /** 0..1 오름차순 — colors 와 길이가 같다 */
  locations: readonly [number, number, ...number[]];
}

/**
 * 도크 스크림 그라데이션 한 벌.
 *  · bottomSpace: 도크 아래 여백(dockBottomSpace(insets.bottom))
 *  · baseHex: 스킨 스크림 바탕색(colors.dockScrim)
 */
export function buildDockScrim(bottomSpace: number, baseHex: string): DockScrimSpec {
  const padBottom = Math.max(Number.isFinite(bottomSpace) ? bottomSpace : 0, 0);
  const fade = DOCK_SCRIM.fadeAbove;
  const height = fade + DOCK_HEIGHT + padBottom;

  const colors: string[] = [];
  const locations: number[] = [];

  // 페이드 구간 — 맨 위(alpha 0)에서 도크 윗선(peak)까지 stopStep 간격으로 곡선을 따라간다
  const rises: number[] = [];
  for (let rise = fade; rise > 0; rise -= DOCK_SCRIM.stopStep) rises.push(rise);
  rises.push(0);
  for (const rise of rises) {
    colors.push(scrimRgba(baseHex, rise === fade ? 0 : scrimAlphaAt(rise)));
    locations.push(Math.round(((fade - rise) / height) * 100000) / 100000);
  }
  // 도크 뒤 ~ 화면 맨 아래(세이프 에어리어 · 홈 인디케이터)
  colors.push(scrimRgba(baseHex, DOCK_SCRIM.bottomAlpha));
  locations.push(1);

  return {
    height,
    colors: colors as [string, string, ...string[]],
    locations: locations as [number, number, ...number[]],
  };
}

/**
 * 도크 윗선 아래(도크 유리 + 스크림 뒤)로 남아 비치는 글씨의 세기 — 0이면 완전히 가려짐, 1이면 그대로 비침.
 *  스크림(alpha s) → 도크 유리(alpha g) 순서로 덮이므로 남는 비침은 (1−s)(1−g).
 */
export function bleedThrough(peakAlpha: number, dockBgAlpha: number): number {
  return (1 - peakAlpha) * (1 - dockBgAlpha);
}
