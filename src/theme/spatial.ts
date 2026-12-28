/**
 * 라임 공간형 AI OS 홈(1단계) — '깊은 옵시디언 + 에메랄드-라임 글로우' 전용 팔레트
 *
 * 홈 첫 화면(Spatial Canvas)과 유리 카드 덱은 스킨과 무관하게 이 어두운 톤 위에 그린다.
 * (관리자 콘솔 스킨이 white-lime 이어도 홈의 공간 캔버스는 옵시디언 그대로 유지 — 다른 탭은 기존 스킨 토큰 사용)
 */
export const SPATIAL = {
  /** 첫 화면 바닥 — 깊은 옵시디언 */
  bg: '#050608',
  /** 유리 카드 바탕 (고정 영상이 은은히 비치는 다크 반투명 글래스) */
  panel: 'rgba(14,16,20,0.80)',
  panelSolid: '#0D120F',
  panelSoft: 'rgba(255,255,255,0.045)',
  border: 'rgba(255,255,255,0.11)',
  borderSoft: 'rgba(255,255,255,0.07)',
  borderLime: 'rgba(200,255,62,0.30)',
  lime: '#C8FF3E',
  limeSoft: '#D8FF7E',
  limeDim: 'rgba(200,255,62,0.13)',
  limeLine: 'rgba(200,255,62,0.42)',
  onLime: '#0A0D07',
  emerald: '#34D399',
  text: '#FFFFFF',
  text2: 'rgba(255,255,255,0.78)',
  text3: 'rgba(255,255,255,0.55)',
  text4: 'rgba(255,255,255,0.38)',
  danger: '#FF8A7A',
  dangerDim: 'rgba(255,138,122,0.14)',
  scrim: 'rgba(0,0,0,0.66)',
} as const;

/** 320000 → '32만' (금액이 100만 이상이면 반올림한 만원 단위) */
export function payManShort(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '협의';
  const man = amount / 10000;
  if (man >= 100) return `${Math.round(man)}만`;
  const text = Number.isInteger(man) ? String(man) : man.toFixed(1);
  return `${text}만`;
}
