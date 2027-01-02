/**
 * 홈 첫 화면 인사말 (2027-01-02 대표님 확정)
 *
 *  · 비로그인: 기존 문구 `현장을 스캔하고,\n바로 연결하세요.` 그대로 (로그인 인사는 이 모듈을 쓰지 않는다).
 *  · 로그인: 기기 로컬 시각 기준 시간대 인사 — `{이름} 님, …`
 *      - 05:00–11:59  `{이름} 님, 좋은 아침이에요.`
 *      - 12:00–17:59  `{이름} 님, 오늘도 만나서 반가워요.`
 *      - 18:00–23:59  `{이름} 님, 오늘 하루도 수고 많으셨어요.`
 *      - 00:00–04:59  `{이름} 님, 늦은 밤에도 반가워요.`
 *  · 이름은 닉네임 우선, 없으면 계정 이름(me.name). `님` 앞에 띄어쓰기, 끝에 마침표를 그대로 둔다.
 *  · 2027-01-02 추가: 홈 화면은 두 줄(`greetingLines`) + 글자 수 기반 크기 배율(`greetingFontScale`)로 그린다.
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/homeGreeting.test.mjs`.
 */

export const HOME_HEADLINE_LOGGED_OUT = '현장을 스캔하고,\n바로 연결하세요.';

export type HomeGreetingPart = 'dawn' | 'morning' | 'afternoon' | 'evening';

/** 시(0~23) → 시간대 — 경계값 그대로: 0~4 늦은 밤 · 5~11 아침 · 12~17 낮 · 18~23 저녁 */
export function homeGreetingPart(hour: number): HomeGreetingPart {
  const h = Math.floor(Number(hour));
  if (!Number.isFinite(h)) return 'morning';
  if (h >= 5 && h <= 11) return 'morning';
  if (h >= 12 && h <= 17) return 'afternoon';
  if (h >= 18 && h <= 23) return 'evening';
  return 'dawn'; // 0~4 (24·음수 포함 — 하루 안의 시각으로 맞춘다)
}

/** 시간대별 인사 뒷말 (이름 앞에 붙이지 않고 `{이름} 님, ` 뒤에 온다) */
export function homeGreetingPhrase(part: HomeGreetingPart): string {
  switch (part) {
    case 'morning':
      return '좋은 아침이에요.';
    case 'afternoon':
      return '오늘도 만나서 반가워요.';
    case 'evening':
      return '오늘 하루도 수고 많으셨어요.';
    default:
      return '늦은 밤에도 반가워요.';
  }
}

/** Date 에서 기기 로컬 시각의 시(0~23) — UTC 가 아닌 로컬 기준 */
export function localHourOf(now: Date | number = new Date()): number {
  const d = now instanceof Date ? now : new Date(now);
  return d.getHours();
}

/** 이름 — 닉네임 우선, 없으면 계정 이름. 둘 다 없으면 빈 문자열 */
export function greetingName(profile: { nickname?: string | null; name?: string | null } | null | undefined): string {
  if (!profile) return '';
  const nick = String(profile.nickname ?? '').trim();
  if (nick) return nick;
  return String(profile.name ?? '').trim();
}

/** 로그인 홈 인사 문장 — 예) `경민 님, 좋은 아침이에요.` */
export function homeGreetingFor(hour: number, rawName: string | null | undefined): string {
  const name = String(rawName ?? '').trim();
  const phrase = homeGreetingPhrase(homeGreetingPart(hour));
  return name ? `${name} 님, ${phrase}` : phrase;
}

/** 홈 첫 화면 머리글 — 비로그인이면 기존 문구, 로그인이면 시간대 인사 */
export function homeHeadline(opts: {
  loggedIn: boolean;
  hour: number;
  name?: string | null;
}): string {
  if (!opts.loggedIn) return HOME_HEADLINE_LOGGED_OUT;
  return homeGreetingFor(opts.hour, opts.name);
}

/**
 * 로그인 홈 인사를 두 줄로 나눈다 (2027-01-02 대표님: "글씨 크기도 글자 수에 맞춰서 조절").
 *  · 1줄: `{이름} 님,` (이름이 없으면 빈 문자열 — 그 줄은 그리지 않는다) · 2줄: 시간대 문구
 *  · `테스트업체담당 님,` 처럼 긴 닉네임도 어절 중간에서 꺾이지 않고 한 줄 안에 들어가게, 화면은
 *    `numberOfLines={1}` + `adjustsFontSizeToFit` + 아래 글자 수 배율을 함께 쓴다.
 */
export function greetingLines(hour: number, rawName: string | null | undefined): { line1: string; line2: string } {
  const name = String(rawName ?? '').trim();
  return { line1: name ? `${name} 님,` : '', line2: homeGreetingPhrase(homeGreetingPart(hour)) };
}

/** 글자 수 기반 글씨 크기 배율 — 6자 이하 1.0 · 7~10자 0.88 · 11자 이상 0.78 (한글 음절 포함 코드 포인트 수로 센다) */
export function greetingFontScale(text: string | null | undefined): number {
  const n = [...String(text ?? '').trim()].length;
  if (n <= 6) return 1;
  if (n <= 10) return 0.88;
  return 0.78;
}

/** 기준 글씨 크기 × 글자 수 배율 (내림) — 예) 31px · `테스트업체담당 님,`(10자) → 27px */
export function greetingFontSize(baseSize: number, text: string | null | undefined): number {
  const base = Number(baseSize) || 0;
  return Math.round(base * greetingFontScale(text) * 10) / 10;
}
