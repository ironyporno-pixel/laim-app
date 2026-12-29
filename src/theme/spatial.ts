/**
 * 라임 공간형 AI OS 홈(1단계) — '깊은 옵시디언 + 에메랄드-라임 글로우' 전용 팔레트
 *
 * 홈 첫 화면(Spatial Canvas)과 유리 카드 덱은 스킨과 무관하게 이 어두운 톤 위에 그린다.
 * (관리자 콘솔 스킨이 white-lime 이어도 홈의 공간 캔버스는 옵시디언 그대로 유지 — 다른 탭은 기존 스킨 토큰 사용)
 */
export const SPATIAL = {
  /** 첫 화면 바닥 — 깊은 옵시디언 */
  bg: '#050608',
  /** 유리 카드 바탕 (고정 영상이 은은히 비치는 다크 에메랄드 반투명 글래스 · 2026-12-28 6탭 디자인 패키지: 0.80 → 0.60) */
  panel: 'rgba(10,18,13,0.60)',
  panelSolid: '#0A120D',
  panelSoft: 'rgba(255,255,255,0.045)',
  border: 'rgba(200,255,62,0.16)',
  borderSoft: 'rgba(255,255,255,0.11)',
  borderLime: 'rgba(200,255,62,0.58)',
  lime: '#C8FF3E',
  limeSoft: '#D8FF7E',
  limeDim: 'rgba(200,255,62,0.13)',
  limeLine: 'rgba(200,255,62,0.58)',
  onLime: '#050608',
  emerald: '#34D399',
  text: '#FFFFFF',
  text2: 'rgba(255,255,255,0.80)',
  text3: 'rgba(255,255,255,0.58)',
  text4: 'rgba(255,255,255,0.40)',
  danger: '#FF8A7A',
  dangerDim: 'rgba(255,138,122,0.14)',
  scrim: 'rgba(0,0,0,0.66)',
} as const;

/**
 * 다크 에메랄드 반투명 유리 + 1px 라임 림 글로우 — 2026-12-28 확정 6탭 디자인 패키지 토큰
 *  · 카드/버튼 바탕: rgba(10,18,13,0.60) ~ rgba(12,22,16,0.68)
 *  · 헤어라인: 기본 rgba(200,255,62,0.16) 또는 rgba(255,255,255,0.11) · 활성/강조 rgba(200,255,62,0.58)
 *  · 쨍한 라임 솔리드(#C8FF3E)는 화면 핵심 CTA 1개 · 활성 칩/탭 · 하단 중앙 + 버튼에만 절제해 쓴다
 */
export const GLASS = {
  bg: '#050608',
  card: 'rgba(10,18,13,0.60)',
  cardStrong: 'rgba(12,22,16,0.68)',
  inset: 'rgba(255,255,255,0.045)',
  border: 'rgba(200,255,62,0.16)',
  borderSoft: 'rgba(255,255,255,0.11)',
  borderActive: 'rgba(200,255,62,0.58)',
  /** 카드 상단 1px 라임 림 글로우 (가운데가 밟고 양끝으로 사라짐) */
  rim: ['rgba(200,255,62,0)', 'rgba(200,255,62,0.55)', 'rgba(200,255,62,0)'] as const,
  /** 유리 결(위에서 아래로 스치는 밝은 광택) */
  sheen: ['rgba(255,255,255,0.07)', 'rgba(255,255,255,0.015)', 'rgba(255,255,255,0)'] as const,
  lime: '#C8FF3E',
  limeDim: 'rgba(200,255,62,0.13)',
  onLime: '#050608',
  text: '#FFFFFF',
  text2: '#DCE3DD',
  text3: '#B7C1B9',
  text4: '#8D9A91',
  /** 경고 · 마감 임박 D-day · 삭제 버튼 (현장 노트 · 2026-12-29) */
  danger: '#FF8A7A',
  dangerDim: 'rgba(255,138,122,0.14)',
  /**
   * 하단 탭 바 — 어두운 유리 + 얇은 상단 라인
   * 스크롤 본문이 도크 뒤로 지나갈 때 글씨가 비쳐 산만하지 않도록 불투명도를 높였다(0.88 → 0.97).
   * 유리 결(sheen)·라임 림·테두리는 그대로 살아 있다.
   */
  tabBar: 'rgba(8,12,10,0.97)',
  tabBarLine: 'rgba(200,255,62,0.16)',
} as const;

/** 320000 → '32만' (금액이 100만 이상이면 반올림한 만원 단위) */
export function payManShort(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '협의';
  const man = amount / 10000;
  if (man >= 100) return `${Math.round(man)}만`;
  const text = Number.isInteger(man) ? String(man) : man.toFixed(1);
  return `${text}만`;
}
