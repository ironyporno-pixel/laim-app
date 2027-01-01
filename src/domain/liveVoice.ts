/**
 * 매핑 AI 코치 목소리 (Gemini Live 1 · 확장 음성 라이브러리 ko-KR) — 순수 헬퍼 · React Native 의존 없음
 *
 *  ※ 목소리는 클라이언트 setup 메시지로 바꿀 수 없다 (2026-12-26 실측):
 *    서버(laim-web · POST /api/mapping/live-token)가 임시 토큰에 bidiGenerateContentSetup 을 fieldMask 없이 잠근다.
 *    Google AuthToken.fieldMask 문서: "field_mask 가 비어 있고 bidi_generate_content_setup 이 있으면
 *    effective setup 은 그 토큰의 setup 을 그대로 쓰고 Live 연결의 setup 메시지는 무시된다."
 *    실측: 클라이언트 setup 에 없는 목소리 이름을 넣어도 setupComplete 가 그대로 돌아왔다.
 *    → 목소리는 토큰을 받을 때 요청 본문 { voice } 로 보내고, 서버가 토큰의
 *      speechConfig.voiceConfig.voice 에 넣어 잠근다. 앱의 setup 은 예전처럼 {} 만 보낸다.
 *
 *  · 목소리 ID · 설명은 Google 음성 목록(GET /v1beta/voices?type=prebuilt&languageCode=ko-KR)의
 *    공식 메타데이터(나이 · 직업 · 서울말 · 성별 · 음 높이 · 설명)를 그대로 옮긴 것이다.
 *  · 맨 앞이 기본값 — 예전 기본 목소리 대신 밝고 상냥한 '미스리 같은' 서울 여성 목소리(ko-kr-concierge-1).
 */

export type LiveVoiceOption = {
  /** Gemini 음성 라이브러리 ID — 서버가 토큰의 speechConfig.voiceConfig.voice 에 넣는다 */
  id: string;
  /** 화면에서 고르는 짧은 한국어 이름 */
  name: string;
  /** Google 음성 메타데이터를 한국어로 옮긴 느낌 설명 */
  description: string;
};

/** 기본 목소리 — 미스리 같은 밝은 목소리 (서울 투어 가이드 36세 여성 · bright, breezy, youthful) */
export const LIVE_DEFAULT_VOICE_ID = 'ko-kr-concierge-1';

/** 화면에 보여 주는 목소리 목록 — 첫 항목이 기본값이다 (서버 화이트리스트와 같은 목록 · 같은 순서) */
export const LIVE_VOICE_OPTIONS: LiveVoiceOption[] = [
  {
    id: LIVE_DEFAULT_VOICE_ID,
    name: '미스리 같은 밝은 목소리',
    description: '서울 투어 가이드(36세 여성) · 밝고 산뜻하고 생기 있는 목소리 · 중간 높이',
  },
  {
    id: 'ko-kr-podcaster-4',
    name: '활기차고 재미있는 목소리',
    description: '서울 저널리스트(41세 여성) · 열정적이고 사람을 끄는 재미있는 말투 · 높은 목소리',
  },
  {
    id: 'ko-kr-storyteller-4',
    name: '따뜻하고 다정한 목소리',
    description: '자연 다큐 내레이터(27세 여성) · 따뜻하고 정답게 이어 가는 목소리 · 중간 높이',
  },
  {
    id: 'ko-kr-csagent-9',
    name: '또렷하고 친절한 목소리',
    description: '서울 상담원(33세 여성) · 맑고 또렷하며 친절한 목소리',
  },
  {
    id: 'ko-kr-podcaster-8',
    name: '차분한 남성 목소리',
    description: '서울 저널리스트(35세 남성) · 편안하고 다가가기 쉬운 목소리 · 낮은 목소리',
  },
];

/** AsyncStorage 키 — 마지막으로 고른 목소리 ID 를 문자열 그대로 저장한다 */
export const LIVE_VOICE_STORAGE_KEY = 'laim:mapping:live-voice:v1';

/** 고른 목소리 ID 가 목록에 있는지 */
export function isSupportedLiveVoiceId(value: unknown): value is string {
  return typeof value === 'string' && LIVE_VOICE_OPTIONS.some((v) => v.id === value);
}

/** 저장값 · 요청값 → 화면에서 쓸 목소리 ID. 빈 문자열 · 미지원 값이면 기본 목소리로 되돌린다 */
export function resolveLiveVoiceId(value: unknown): string {
  if (typeof value !== 'string') return LIVE_DEFAULT_VOICE_ID;
  const id = value.trim();
  return isSupportedLiveVoiceId(id) ? id : LIVE_DEFAULT_VOICE_ID;
}

/** ID → 목록의 항목 (없으면 기본 목소리 항목) */
export function liveVoiceOptionById(value: unknown): LiveVoiceOption {
  const id = resolveLiveVoiceId(value);
  return LIVE_VOICE_OPTIONS.find((v) => v.id === id) ?? LIVE_VOICE_OPTIONS[0];
}

/**
 * 토큰 요청 본문에 실을 목소리 — 지원하는 값일 때만 voice 를 넣는다.
 *  · 빈 문자열 · 미지원 값이면 voice 를 아예 보내지 않는다 → 서버 기본 목소리로 연결(안전 폴백)
 */
export function buildLiveTokenVoicePayload(value: unknown): { voice?: string } {
  if (typeof value !== 'string') return {};
  const id = value.trim();
  return isSupportedLiveVoiceId(id) ? { voice: id } : {};
}

/* ─────────────────────────── 홈 AI 비서(현장비서 라임) 목소리 ─────────────────────────── */

/**
 * 홈 AI 비서 기본 목소리 — laim-web `POST /api/home/live-token` 의 기본값과 같은
 * '또렷하고 친절한 서울 상담원(33세 여성)' 목소리(ko-kr-csagent-9).
 *  · 매핑 코치 기본값(LIVE_DEFAULT_VOICE_ID = ko-kr-concierge-1)과는 다른 기본값이라
 *    목록은 같은 5종(LIVE_VOICE_OPTIONS)을 그대로 쓰고, 기본값 · 저장 키만 홈 전용으로 따로 둔다.
 */
export const HOME_LIVE_DEFAULT_VOICE_ID = 'ko-kr-csagent-9';

/** AsyncStorage 키 — 홈 AI 비서가 마지막으로 고른 목소리 ID (매핑 코치 키와 따로 저장한다) */
export const HOME_LIVE_VOICE_STORAGE_KEY = 'laim:home:live-voice:v1';

/** 헤더 알약 · 목소리 목록에 쓰는 짧은 이름 (ID → 짧은 이름) — 설명은 LIVE_VOICE_OPTIONS.description 그대로 */
export const HOME_LIVE_VOICE_SHORT_NAMES: Record<string, string> = {
  'ko-kr-concierge-1': '밝은 가이드',
  'ko-kr-podcaster-4': '활기찬 리포터',
  'ko-kr-storyteller-4': '따뜻한 내레이터',
  'ko-kr-csagent-9': '맑은 상담원',
  'ko-kr-podcaster-8': '차분한 남성',
};

export type HomeLiveVoiceOption = LiveVoiceOption & {
  /** 헤더 알약 · 목록 제목의 짧은 이름 */
  shortName: string;
  /** 홈 AI 비서 기본 목소리인지 (맑은 상담원) */
  isDefault: boolean;
};

/** 홈 AI 시트 목소리 5종 — 매핑 코치와 같은 목록 · 같은 순서(서버 화이트리스트와 동일)에 짧은 이름 · 기본 표시만 붙인다 */
export const HOME_LIVE_VOICE_OPTIONS: HomeLiveVoiceOption[] = LIVE_VOICE_OPTIONS.map((opt) => ({
  ...opt,
  shortName: HOME_LIVE_VOICE_SHORT_NAMES[opt.id] ?? opt.name,
  isDefault: opt.id === HOME_LIVE_DEFAULT_VOICE_ID,
}));

/** 저장값 · 요청값 → 홈 AI 비서 목소리 ID. 빈 문자열 · 미지원 값이면 기본(맑은 상담원)으로 되돌린다 */
export function resolveHomeLiveVoiceId(value: unknown): string {
  if (typeof value !== 'string') return HOME_LIVE_DEFAULT_VOICE_ID;
  const id = value.trim();
  return isSupportedLiveVoiceId(id) ? id : HOME_LIVE_DEFAULT_VOICE_ID;
}

/** ID → 홈 목록의 항목 (없으면 기본 '맑은 상담원' 항목) */
export function homeLiveVoiceOptionById(value: unknown): HomeLiveVoiceOption {
  const id = resolveHomeLiveVoiceId(value);
  return HOME_LIVE_VOICE_OPTIONS.find((v) => v.id === id) ?? HOME_LIVE_VOICE_OPTIONS.find((v) => v.isDefault) ?? HOME_LIVE_VOICE_OPTIONS[0];
}
