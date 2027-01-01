/**
 * 화면 테마 선택(마이 탭 [다크 | 라이트]) — 순수 함수 (단위 테스트 가능 · 2027-01-01 대표님 지시)
 *
 *  · 저장 키: laim.theme.pref.v1 · 값: 'dark' | 'light' (네이티브 AsyncStorage · 웹 localStorage)
 *  · 소비자 선택지는 2개만 노출한다 — 다크 = black-lime · 라이트 = white-lime.
 *  · 우선순위: 사용자 로컬 선택 > /api/config.themeSkin > 'black-lime'
 *      - 사용자가 고르지 않았으면(pref 없음) 서버 스킨을 그대로 존중한다 — laser 포함.
 *      - 3초마다 도는 /api/config 폴링은 resolveThemeSkin(서버값, 저장된 선택)으로 합쳐 적용하므로
 *        사용자가 고른 스킨을 덮어쓰지 않는다.
 */

/** 소비자가 고르는 화면 테마 — 'dark' = black-lime · 'light' = white-lime */
export type ThemePref = 'dark' | 'light';

/** 기기에 저장하는 키 — 값은 'dark' | 'light' 문자열 그대로 */
export const THEME_PREF_KEY = 'laim.theme.pref.v1';

/** 저장된 값(또는 아무 값)을 'dark' | 'light' 로 정리한다 — 그 밖의 값은 null(고르지 않음) */
export function normalizeThemePref(raw: unknown): ThemePref | null {
  if (raw === 'dark' || raw === 'light') return raw;
  if (typeof raw === 'string') {
    const v = raw.replace(/["'\s]/g, '').toLowerCase();
    if (v === 'dark' || v === 'light') return v;
  }
  return null;
}

/** 실제로 적용할 스킨 결정 — 우선순위: 사용자 로컬 선택 > 서버 /api/config.themeSkin > 'black-lime' */
export function resolveThemeSkin(
  serverSkin: string | null | undefined,
  pref: ThemePref | null | undefined,
): 'black-lime' | 'white-lime' | 'laser' {
  const p = normalizeThemePref(pref);
  if (p === 'light') return 'white-lime';
  if (p === 'dark') return 'black-lime';
  return serverSkin === 'white-lime' ? 'white-lime' : serverSkin === 'laser' ? 'laser' : 'black-lime';
}
