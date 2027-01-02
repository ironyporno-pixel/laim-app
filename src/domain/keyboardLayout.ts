/**
 * 키보드가 올라온 화면의 시트 높이 계산 — 순수 함수 (2026-12-31 · 빌드 30)
 *
 *  왜 있나: 2026-12-31 실기기에서 「새 현장」 시트(글래스 판)에 제목을 치려고 키보드를 올리자,
 *  시트가 키보드 높이만큼 통째로 위로 올라가며 꼭대기(시트 제목·「현장 이름」 입력칸)가 화면 밖으로
 *  밀려 잘렸다. 키보드가 떠 있을 때는 시트 높이를 "화면 높이 − 키보드 높이 − 위쪽 여백(세이프 에어리어)"
 *  안으로 제한하고, 본문(ScrollView)이 안에서 스크롤되게 해야 제목과 첫 입력칸이 항상 화면 안에 남는다.
 *
 *  · 시트는 화면 아래에 붙어 있다(fromBottom = 0). 키보드가 뜨면 키보드 위로 올라온다:
 *      시트 아랫변 y = winH − kbHeight
 *      시트 높이 ≤ winH − kbHeight − topInset − gap  →  시트 꼭대기 y = winH − kbHeight − 높이 ≥ topInset + gap
 *  · window/native 의존 없음 → node 테스트(tests/keyboardLayout.test.mjs)로 수치 검증
 */

export interface KeyboardSheetInput {
  /** 화면 높이 (pt) */
  winH: number;
  /** 키보드 높이 (pt) — 0 이면 키보드 없음 */
  kbHeight: number;
  /** 위쪽 세이프 에어리어 (Dynamic Island/노치) */
  topInset: number;
  /** 시트 아랫변과 키보드 사이, 그리고 시트 꼭대기와 세이프 에어리어 사이에 남길 여백 (기본 12) */
  gap?: number;
  /** 아무리 낮아도 이 밑으로는 줄이지 않는다 (기본 220) */
  minHeight?: number;
}

/** 키보드가 떠 있을 때 시트가 차지할 수 있는 최고 높이 (화면 − 키보드 − 위 여백) */
export function sheetMaxHeightWithKeyboard(input: KeyboardSheetInput): number {
  const winH = Number(input.winH) || 0;
  const kb = Math.max(0, Number(input.kbHeight) || 0);
  const top = Math.max(0, Number(input.topInset) || 0);
  const gap = Math.max(0, input.gap ?? 12);
  const minH = Math.max(0, input.minHeight ?? 220);
  return Math.max(minH, Math.floor(winH - kb - top - gap));
}

/** 시트 꼭대기 y 좌표 — 시트 아랫변이 (화면 − 키보드 − bottomGap) 에 붙어 있을 때 */
export function sheetTopY(input: {
  winH: number;
  kbHeight: number;
  panelHeight: number;
  /** 시트 아랫변과 키보드 사이 여백 (기본 0) */
  bottomGap?: number;
}): number {
  const winH = Number(input.winH) || 0;
  const kb = Math.max(0, Number(input.kbHeight) || 0);
  const h = Math.max(0, Number(input.panelHeight) || 0);
  const bottomGap = Math.max(0, input.bottomGap ?? 0);
  return winH - kb - bottomGap - h;
}

/**
 * 자재 주문 폼의 「주소 검색」 화면(pcWrap)에서 WebView 가 아닌 부분의 높이 —
 *  본문 위·아래 여백(8 + 16) + 뒤로가기 버튼 40 + 간격 10×2 + 안내 문구 17 ≈ 101 → 여유 11
 */
export const POSTCODE_CHROME_HEIGHT = 112;

/**
 * 주소 검색 WebView 높이 — 키보드가 올라와 시트 본문이 줄면 그 안에 들어가게 줄인다 (2027-01-02 대표님 지시).
 *  · bodyMaxHeight 가 null(키보드 없음)이면 원래 높이 그대로.
 *  · 키보드가 떠 있으면 본문 높이에서 뒤로가기·안내 문구 자리(chromeHeight)를 뺀 만큼만 WebView 에 준다
 *    — scrollEnabled=false 인 화면이라 WebView 가 잘리면 검색칸·결과를 만질 수 없다.
 *  · 너무 작아지면 minHeight(기본 180) 아래로는 줄이지 않는다.
 */
export function postcodeViewHeight(input: {
  baseHeight: number;
  bodyMaxHeight?: number | null;
  chromeHeight?: number;
  minHeight?: number;
}): number {
  const base = Math.max(0, Number(input.baseHeight) || 0);
  const body = input.bodyMaxHeight;
  if (body == null || !Number.isFinite(Number(body))) return base;
  const chrome = Math.max(0, input.chromeHeight ?? POSTCODE_CHROME_HEIGHT);
  const minH = Math.max(0, input.minHeight ?? 180);
  return Math.max(minH, Math.min(base, Math.floor(Number(body) - chrome)));
}

/** 시트 꼭대기가 위쪽 세이프 에어리어 아래에 있는지 (화면 밖으로 밀려 잘리지 않았는지) */
export function sheetFitsAboveKeyboard(input: {
  winH: number;
  kbHeight: number;
  topInset: number;
  panelHeight: number;
  bottomGap?: number;
}): boolean {
  const topInset = Math.max(0, Number(input.topInset) || 0);
  return sheetTopY(input) >= topInset - 0.5;
}
