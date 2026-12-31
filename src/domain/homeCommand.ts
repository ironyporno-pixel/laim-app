/**
 * 홈 하이브리드 AI 검색 · 음성 커맨드(2단계) — 순수 도메인 모듈 (React Native 없음)
 *
 *  1) parseHomeCommand()      : 단순 검색 · 빠른 명령을 앱 안 규칙으로 0원·즉시 해석
 *                               (3D 스캔 · 레이저 레벨 · AR 줄자 · 물량 계산 · 일당 · 공고 쓰기 ·
 *                                "송파 도배 급구" 같은 지역·공정·급구 키워드 파싱)
 *  2) normalizeAiHomeIntent() : laim-web POST /api/home/command (Gemini) 응답을 앱이 믿고 쓸 값만 남겨 정리
 *  3) describeHomeIntent()    : 실행 제안 카드 문구 (예: "송파 · 도배 · 급구 구인 보기", "목공 공고 초안 열기")
 *  4) resolveDongNames()      : "송파" → ['잠실동','가락동'] 처럼 구 이름·별칭을 라임 동네 이름으로 펼침
 *  5) readRegisterPrefill()   : 공고 초안(draft_job) 파라미터 → /register 화면 초기값
 *
 *  · AI가 호출되기 전에 이 규칙 파서가 먼저 처리할 수 있으면 AI 를 부르지 않는다(비용 0).
 *  · 이 파일은 node --experimental-strip-types 로 바로 테스트한다(tests/homeCommand.test.mjs).
 */

import { getTool, isToolId, type ToolId } from './toolsCatalog.ts';
import type { Process, WorkerRole } from './types.ts';

export type HomeCommandAction = 'search' | 'open_tool' | 'filter_jobs' | 'draft_job' | 'open_tab' | 'answer';

export type HomeCommandTab =
  | 'home'
  | 'jobs'
  | 'community'
  | 'tools'
  | 'chats'
  | 'my'
  | 'info'
  | 'notifications'
  | 'profile'
  | 'register'
  | 'ledger';

export type HomeDateFilter = '오늘' | '내일' | '이번 주';
export type HomeDraftDate = '오늘' | '내일' | '2일 후' | '3일 후' | '1주일 후';

export interface HomeCommandIntent {
  action: HomeCommandAction;
  query?: string;
  dong?: string;
  process?: string;
  role?: string;
  urgent?: boolean;
  toolId?: ToolId;
  tab?: HomeCommandTab;
  draftTitle?: string;
  draftPay?: number;
  draftDate?: string;
  dateFilter?: HomeDateFilter;
  reply?: string;
}

export interface HomeCommandMatch {
  intent: HomeCommandIntent;
  source: 'rule' | 'ai';
}

/** 구인구직 탭에 걸 조건 — home.tsx 가 AppStore 필터에 반영한다 */
export interface HomeJobFilter {
  dong?: string;
  dongs: string[];
  process?: string;
  role?: string;
  urgent: boolean;
  dateFilter?: HomeDateFilter;
  query?: string;
}

/** 공고 초안 — /register 화면 파라미터로 넘긴다 */
export interface HomeJobDraft {
  title?: string;
  process?: string;
  role?: string;
  pay?: number;
  date?: string;
  dong?: string;
  urgent?: boolean;
}

export const HOME_PROCESSES = [
  '목공', '전기', '타일', '도배', '설비', '철거', '필름', '페인트', '마루', '장판', '가구', '창호',
  '금속', '방수', '미장', '에어컨', '양중', '청소', '폐기물', '보양', '유리', '설계', '디자인', '기타',
] as const;

export const HOME_ROLES = ['반장/팀', '기공', '준기공', '조공', '인부'] as const;

export const HOME_TABS: readonly HomeCommandTab[] = [
  'home', 'jobs', 'community', 'tools', 'chats', 'my', 'info', 'notifications', 'profile', 'register', 'ledger',
];

export const HOME_DATE_FILTERS: readonly HomeDateFilter[] = ['오늘', '내일', '이번 주'];
export const HOME_DRAFT_DATES: readonly HomeDraftDate[] = ['오늘', '내일', '2일 후', '3일 후', '1주일 후'];

export const HOME_TAB_LABELS: Record<HomeCommandTab, string> = {
  home: '홈',
  jobs: '구인구직',
  community: '커뮤니티',
  tools: '도구',
  chats: '채팅',
  my: '마이',
  info: '현장 소식',
  notifications: '알림',
  profile: '내 프로필',
  register: '공고 등록',
  ledger: '현장 일지',
};

/** 구·별칭 → 라임 동네 이름 (src/data/seed.ts DONG_LIST 와 같은 동네) */
export const DONG_DISTRICTS: Record<string, string[]> = {
  송파: ['잠실동', '가락동'],
  강동: ['천호동', '성내동'],
  강남: ['삼성동', '대치동', '압구정동', '역삼동'],
  서초: ['반포동', '방배동'],
  동작: ['사당동'],
  용산: ['한남동', '한강로동'],
  마포: ['공덕동', '서교동'],
  영등포: ['여의도동', '당산동'],
  종로: ['관철동'],
  성동: ['성수동'],
  성북: ['길음동'],
  노원: ['상계동'],
  강서: ['마곡동', '화곡동'],
  관악: ['봉천동'],
  광진: ['자양동'],
  분당: ['정자동', '판교동'],
  성남: ['정자동', '판교동'],
  수원: ['영통동'],
  인천: ['송도동', '부평동'],
  부천: ['중동'],
  고양: ['장항동'],
  잠실: ['잠실동'],
  가락: ['가락동'],
  천호: ['천호동'],
  성내: ['성내동'],
  삼성: ['삼성동'],
  대치: ['대치동'],
  압구정: ['압구정동'],
  역삼: ['역삼동'],
  반포: ['반포동'],
  사당: ['사당동'],
  한남: ['한남동'],
  한강로: ['한강로동'],
  공덕: ['공덕동'],
  서교: ['서교동'],
  여의도: ['여의도동'],
  관철: ['관철동'],
  성수: ['성수동'],
  길음: ['길음동'],
  상계: ['상계동'],
  마곡: ['마곡동'],
  봉천: ['봉천동'],
  정자: ['정자동'],
};

const DONG_KEYS = Object.keys(DONG_DISTRICTS).sort((a, b) => b.length - a.length);

/** "송파" · "잠실" · "잠실동" · "송파구" → 라임 동네 이름 목록 */
export function resolveDongNames(raw: string | undefined | null): string[] {
  const s = (raw ?? '').replace(/\s+/g, '').replace(/(구|시)$/, '');
  if (!s) return [];
  const out: string[] = [];
  const add = (d: string) => {
    if (d && !out.includes(d)) out.push(d);
  };
  // 구·별칭(예: '강동'·'성동'처럼 동으로 끝나는 구 이름 포함)을 먼저 찾는다
  const exact = DONG_DISTRICTS[s];
  if (exact) {
    exact.forEach(add);
    return out;
  }
  if (s.endsWith('동') && s.length >= 2) return [s];
  for (const k of DONG_KEYS) {
    if (s.includes(k)) DONG_DISTRICTS[k].forEach(add);
  }
  if (out.length === 0 && s.length >= 2) add(`${s}동`);
  return out;
}

/* ───────────── 규칙 파서 ───────────── */

type ProcessName = (typeof HOME_PROCESSES)[number];
type RoleName = (typeof HOME_ROLES)[number];

interface Hit<T> {
  value: T;
  alias: string;
}

const PROCESS_ALIASES: [string, ProcessName][] = [
  ['에어컨', '에어컨'],
  ['에어콘', '에어컨'],
  ['폐기물', '폐기물'],
  ['철거', '철거'],
  ['목수', '목공'],
  ['목공', '목공'],
  ['전기', '전기'],
  ['타일', '타일'],
  ['도배', '도배'],
  ['설비', '설비'],
  ['배관', '설비'],
  ['필름', '필름'],
  ['페인트', '페인트'],
  ['도장', '페인트'],
  ['마루', '마루'],
  ['장판', '장판'],
  ['가구', '가구'],
  ['창호', '창호'],
  ['샤시', '창호'],
  ['금속', '금속'],
  ['방수', '방수'],
  ['미장', '미장'],
  ['양중', '양중'],
  ['청소', '청소'],
  ['보양', '보양'],
  ['유리', '유리'],
  ['설계', '설계'],
  ['디자인', '디자인'],
].sort((a, b) => b[0].length - a[0].length) as [string, ProcessName][];

const ROLE_ALIASES: [string, RoleName][] = [
  ['준기공', '준기공'],
  ['반장/팀', '반장/팀'],
  ['반장', '반장/팀'],
  ['팀장', '반장/팀'],
  ['기공', '기공'],
  ['조공', '조공'],
  ['보조', '조공'],
  ['인부', '인부'],
];

interface ToolPhrase {
  toolId: ToolId;
  words: string[];
}

/** 긴 표현이 먼저 — '문서 스캔' 이 '스캔' 보다 먼저 잡히게 */
const TOOL_PHRASES: ToolPhrase[] = [
  { toolId: 'receipt', words: ['영수증지출', '영수증스캔', '영수증찍', '영수증'] },
  { toolId: 'pipemap', words: ['배관전선지도', '배관지도', '배선지도', '전선지도', '배관전선'] },
  { toolId: 'defect', words: ['하자검수표', '하자검수', '하자표', '하자찍', '하자체크'] },
  { toolId: 'bolt', words: ['볼트규격체커', '볼트규격', '규격체커', '볼트체커', '피스규격', '경첩규격', '볼트'] },
  { toolId: 'counter', words: ['자재카운터', '자재개수', '개수세기', '자재세기', '카운터'] },
  { toolId: 'bubble', words: ['물방울수평계', '2축수평계', '배수구배', '물방울', '수평계', '구배', '물매'] },
  { toolId: 'magnet', words: ['금속탐지기', '금속탐지', '자석탐지기', '자석탐지', '철근찾기', '탐지기'] },
  { toolId: 'docscan', words: ['문서스캔', '계약서스캔', '명함스캔', 'ocr'] },
  { toolId: 'noise', words: ['소음측정기', '소음측정', '데시벨', '소음계'] },
  { toolId: 'scan', words: ['3d스캔', '방스캔', '스캔열어', '스캔열기', '스캔시작', '스캔해', '스캔'] },
  { toolId: 'mapping', words: ['프로젝터매핑', '프로젝터', '매핑'] },
  { toolId: 'stud', words: ['각재찾기', '각재', '스터드'] },
  { toolId: 'level', words: ['레이저레벨', '카메라레벨', '레벨기', '수평기', '레벨'] },
  { toolId: 'ruler', words: ['ar줄자', '줄자', '거리재기', '거리측정'] },
  { toolId: 'calc', words: ['물량계산', '물량', '자재계산', '자재물량'] },
  { toolId: 'pay', words: ['일당정산', '일당계산', '일당', '정산', '품셈', '공수계산'] },
  { toolId: 'unit', words: ['평수계산', '평수', '헤베', '루베', '평계산', '면적계산'] },
  { toolId: 'stair', words: ['계단경사', '계단계산', '계단', '경사도'] },
  { toolId: 'tile', words: ['타일분할', '타일계산'] },
];

const TAB_WORDS: { tab: HomeCommandTab; words: string[] }[] = [
  { tab: 'jobs', words: ['구인구직', '일자리탭'] },
  { tab: 'community', words: ['커뮤니티'] },
  { tab: 'chats', words: ['채팅목록', '채팅방', '채팅'] },
  { tab: 'my', words: ['마이페이지', '마이', '내정보', '내프로필'] },
  { tab: 'tools', words: ['도구함', '도구전체', '도구목록', '도구탭', '현장도구', '도구'] },
  { tab: 'home', words: ['홈으로', '홈화면', '홈'] },
  { tab: 'info', words: ['현장소식', '소식'] },
  { tab: 'notifications', words: ['알림함', '알림'] },
  { tab: 'ledger', words: ['현장일지', '일지', '장부'] },
  { tab: 'profile', words: ['프로필'] },
  { tab: 'register', words: ['공고등록', '구인등록'] },
];

const URGENT_RE = /급구|급한|급하게|급히|당장|빨리|시급|오늘부터/;
const URGENT_RE_G = /급구|급한|급하게|급히|당장|빨리|시급|오늘부터/g;
const JOB_WORDS = ['구인', '공고', '일자리', '일감', '구해', '뽑', '사람', '인력', '모집', '지원', '일할', '일하는', '높은', '많은', '가까운', '근처', '주변'];
/** 공고 찾기 외의 보조 말(있어·알려줘·보여줘…)은 필터를 단독으로 켜지 않는다 — 도구 명령인지 AI 로 판단 */
const COMMAND_VERB_RE = /(열어|열기|켜줘|켜|시작|해줘|보여줘|보여|실행|으로|가줘|화면|틀어)$/;
const DRAFT_VERB_RE = /(올려|올리|등록|쓰기|작성|써줘|써|내줘|게시|만들)/;
const DRAFT_NOUN_RE = /(공고|구인|작업|일감|모집)/;

const STOP_WORDS = [
  '높은', '많은', '가까운', '근처', '주변', '좋은', '괜찮은', '빨리', '급한', '급하게', '급히', '당장',
  '구해줘', '구해요', '구해', '찾아줘', '찾아봐', '찾아요', '찾아', '보여줘', '보여', '추천해줘', '추천해', '추천',
  '알려줘', '알려', '있어', '있나', '있냐', '없나', '없어', '사람', '인력', '공고', '구인', '구인구직', '일자리',
  '일감', '일할', '일하는', '일을', '일이', '일', '일당', '노임', '좀', '해줘', '해요', '해', '요', '어때', '뭐', '뭐가', '누가',
  '우리', '동네', '에서', '에', '서', '쪽', '근방', '하는', '할', '있는', '곳', '데', '거', '것', '부탁해요', '부탁해', '부탁',
  '오늘부터', '시급', '모집',
];

function normalizeText(raw: string): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

function compact(raw: string): string {
  return raw.replace(/\s+/g, '').toLowerCase();
}

function findAlias<T>(text: string, aliases: [string, T][]): Hit<T> | null {
  const c = compact(text);
  for (const [alias, value] of aliases) {
    if (c.includes(compact(alias))) return { value, alias };
  }
  return null;
}

function detectProcess(text: string): Hit<ProcessName> | null {
  return findAlias(text, PROCESS_ALIASES);
}

function detectRole(text: string): Hit<RoleName> | null {
  return findAlias(text, ROLE_ALIASES);
}

const DONG_FALLBACK_STOP = [
  '운동', '행동', '공동', '자동', '노동', '활동', '이동', '감동', '합동', '진동', '변동', '충동',
  '작동', '가동', '연동', '시동', '부동', '유동', '대동', '소동', '동네',
];

function detectDong(text: string): string | null {
  const c = compact(text);
  for (const k of DONG_KEYS) {
    if (c.includes(compact(k))) return k;
  }
  // 목록에 없는 동 이름도 "○○동" 처럼 낱말이 동으로 끝나면 지역으로 본다 ("화곡동 도배")
  const m = text.match(/(?:^|[\s,~·])([가-힣]{1,4}동)(?=에서|에|은|는|이|로|의|도|만|에서부터|\s|$)/);
  if (m) {
    const word = m[1];
    if (word.length >= 2 && !DONG_FALLBACK_STOP.includes(word) && !word.endsWith('작업동')) return word;
  }
  return null;
}

function detectTabExact(c: string): HomeCommandTab | null {
  for (const { tab, words } of TAB_WORDS) {
    for (const w of words) {
      const wc = compact(w);
      if (wc.length <= 2) {
        if (c === wc || (c.startsWith(wc) && c.length <= wc.length + 3)) return tab;
      } else if (c.includes(wc)) {
        return tab;
      }
    }
  }
  return null;
}

function matchToolPhrase(text: string): { toolId: ToolId; word: string } | null {
  const c = compact(text);
  for (const t of TOOL_PHRASES) {
    for (const w of t.words) {
      if (c.includes(compact(w))) return { toolId: t.toolId, word: w };
    }
  }
  return null;
}

function hasJobWords(text: string): boolean {
  const c = compact(text);
  return JOB_WORDS.some((w) => c.includes(compact(w)));
}

function detectDateFilter(text: string): HomeDateFilter | undefined {
  if (/내일|명일/.test(text)) return '내일';
  if (/오늘|당일|지금/.test(text)) return '오늘';
  if (/이번\s*주|주말/.test(text)) return '이번 주';
  return undefined;
}

function detectDraftDate(text: string, now: number): string | undefined {
  if (/모레|이틀\s*뒤|2일\s*후/.test(text)) return '2일 후';
  if (/사흘|3일\s*후/.test(text)) return '3일 후';
  if (/일주일\s*후|1주일\s*후|다음\s*주|차주/.test(text)) return '1주일 후';
  if (/오늘/.test(text)) return '오늘';
  if (/내일/.test(text)) return '내일';
  const iso = text.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const md = text.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (md) {
    const month = Number(md[1]);
    const day = Number(md[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const base = new Date(now);
      let year = base.getFullYear();
      const target = new Date(year, month - 1, day);
      const today = new Date(year, base.getMonth(), base.getDate());
      if (target.getTime() < today.getTime()) year += 1;
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return undefined;
}

/** "25만원" · "32만" · "250,000원" → 원 단위 숫자 (없으면 null) */
export function parsePayAmount(text: string): number | null {
  const m = text.match(/(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(만\s*원?|천\s*원|원)?/);
  if (!m) return null;
  const num = Number(m[1].replace(/,/g, ''));
  if (!Number.isFinite(num) || num <= 0) return null;
  const unit = (m[2] ?? '').replace(/\s+/g, '');
  let won = 0;
  if (unit.startsWith('만')) won = num * 10000;
  else if (unit.startsWith('천')) won = num * 1000;
  else if (unit === '원') won = num;
  else if (num >= 10000) won = num;
  else return null;
  if (won < 10000 || won > 10_000_000) return null;
  return Math.round(won / 100) * 100;
}

function isDraftJobCommand(text: string, c: string): boolean {
  if (c === '공고쓰기' || c === '공고작성' || c === '공고등록' || c === '작업등록' || c === '구인등록') return true;
  return DRAFT_VERB_RE.test(c) && DRAFT_NOUN_RE.test(c);
}

function buildFilterIntent(text: string): HomeCommandIntent {
  const proc = detectProcess(text);
  const role = detectRole(text);
  const dong = detectDong(text);
  const urgent = URGENT_RE.test(text);
  const dateFilter = detectDateFilter(text);

  let rest = text;
  const strip = (kw?: string | null) => {
    if (kw) rest = rest.split(kw).join(' ');
  };
  if (proc) strip(proc.alias);
  if (role) strip(role.alias);
  strip(dong);
  strip(dateFilter);
  rest = rest.replace(URGENT_RE_G, ' ').replace(/[?!.,~·…]+/g, ' ');
  for (const w of STOP_WORDS) rest = rest.split(w).join(' ');
  rest = rest.replace(/\s+/g, ' ').trim();

  const out: HomeCommandIntent = { action: 'filter_jobs' };
  if (dong) out.dong = dong;
  if (proc) out.process = proc.value;
  if (role) out.role = role.value;
  if (urgent) out.urgent = true;
  if (dateFilter) out.dateFilter = dateFilter;
  // 남은 말이 짧은 명사구일 때만 검색어로 (조사·어미가 붙은 말은 버린다)
  const looksLikeVerb = /(할|하는|해|해요|해줘|줘|요|다|까|나|냐|어|아|지|데|게|면|고|며|서|쪽|등|중)$/.test(rest);
  if (rest.length >= 2 && rest.length <= 12 && !looksLikeVerb) out.query = rest;
  return out;
}

function buildDraftIntent(text: string, now: number): HomeCommandIntent {
  const proc = detectProcess(text);
  const role = detectRole(text);
  const dong = detectDong(text);
  const urgent = URGENT_RE.test(text);
  const draftDate = detectDraftDate(text, now);
  const pay = parsePayAmount(text);

  const out: HomeCommandIntent = { action: 'draft_job' };
  if (proc) out.process = proc.value;
  if (role) out.role = role.value;
  if (dong) out.dong = dong;
  if (urgent) out.urgent = true;
  if (draftDate) out.draftDate = draftDate;
  if (pay) out.draftPay = pay;
  if (proc) {
    const head = draftDate && draftDate !== '오늘' ? `${draftDate} ` : '';
    out.draftTitle = `${head}${proc.value} 작업자 모집`.slice(0, 50);
  }
  return out;
}

/**
 * 앱 안 규칙 파서 — 단순 검색 · 빠른 명령을 0원·즉시 해석한다.
 * 규칙으로 확실히 처리할 수 없으면 null (→ UI 가 잠시 뒤 AI 해석을 부른다).
 */
export function parseHomeCommand(raw: string, now: number = Date.now()): HomeCommandIntent | null {
  const text = normalizeText(raw);
  if (!text) return null;
  const c = compact(text);

  // 1) 공고 쓰기/등록 → 초안
  if (isDraftJobCommand(text, c)) return buildDraftIntent(text, now);

  const proc = detectProcess(text);
  const dong = detectDong(text);
  const role = detectRole(text);
  const urgent = URGENT_RE.test(text);
  const jobWords = hasJobWords(text);
  const strongJobWords = /구인|공고|일자리|일감|구해|뽑|사람|인력|모집|추천/.test(c);
  const toolHit = matchToolPhrase(text);
  const commandVerb = COMMAND_VERB_RE.test(c);

  // 2) 명확한 도구 명령 — 구인 조건(동네·급구·역할·공정 단독·공고 찾기 말)이 없을 때
  const jobContext = !!dong || urgent || !!role || (strongJobWords && !commandVerb) || (!!proc && !toolHit);
  if (toolHit && !jobContext) return { action: 'open_tool', toolId: toolHit.toolId };

  // 3) 탭 열기 — 탭 이름만 있고 구인 조건이 없을 때 ("커뮤니티", "구인구직", "채팅")
  const tab = detectTabExact(c);
  if (tab && !proc && !dong && !urgent && !role) return { action: 'open_tab', tab };

  // 4) 구인 필터 — 지역 · 공정 · 역할 · 급구 · 날짜 · 구인/공고 같은 말
  if (proc || dong || role || urgent || jobWords) return buildFilterIntent(text);

  // 5) 도구 명령 + "보여줘" 같은 말이 섞인 경우
  if (toolHit) return { action: 'open_tool', toolId: toolHit.toolId };

  return null;
}

/* ───────────── AI 응답 정규화 (방어) ───────────── */

export function isHomeProcess(v: unknown): v is ProcessName {
  return typeof v === 'string' && (HOME_PROCESSES as readonly string[]).includes(v);
}

export function isHomeRole(v: unknown): v is RoleName {
  return typeof v === 'string' && (HOME_ROLES as readonly string[]).includes(v);
}

export function isHomeTab(v: unknown): v is HomeCommandTab {
  return typeof v === 'string' && (HOME_TABS as readonly string[]).includes(v);
}

export function isHomeDateFilter(v: unknown): v is HomeDateFilter {
  return typeof v === 'string' && (HOME_DATE_FILTERS as readonly string[]).includes(v);
}

export function normalizeDraftDate(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw.trim();
  if ((HOME_DRAFT_DATES as readonly string[]).includes(s)) return s;
  if (s === '모레') return '2일 후';
  if (s === '일주일 후' || s === '일주일뒤' || s === '다음 주') return '1주일 후';
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(s)) {
    const [y, m, d] = s.split('-');
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  return undefined;
}

/**
 * laim-web POST /api/home/command 응답(또는 AI 의도 JSON)을 앱이 믿고 쓸 수 있는 값만 남긴다.
 * 형식이 어긋나면 null — UI 는 기존 글자 검색 결과 + 안내 문구로 폴백한다.
 */
export function normalizeAiHomeIntent(raw: unknown, fallbackText = ''): HomeCommandIntent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const action = typeof r.action === 'string' ? r.action.trim() : '';
  const s = (v: unknown, max: number) =>
    typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '';
  const fallbackQuery = fallbackText.trim().replace(/\s+/g, ' ').slice(0, 60);

  if (action === 'open_tool') {
    const toolId = s(r.toolId, 20);
    return isToolId(toolId) ? { action, toolId } : null;
  }

  if (action === 'filter_jobs') {
    const query = s(r.query, 60);
    const dong = s(r.dong, 20);
    const procRaw = s(r.process, 12);
    const roleRaw = s(r.role, 12);
    const dateRaw = s(r.dateFilter, 10);
    const out: HomeCommandIntent = { action };
    if (query) out.query = query;
    if (dong) out.dong = dong;
    if (isHomeProcess(procRaw)) out.process = procRaw;
    if (isHomeRole(roleRaw)) out.role = roleRaw;
    if (r.urgent === true) out.urgent = true;
    if (isHomeDateFilter(dateRaw)) out.dateFilter = dateRaw;
    if (!out.query && !out.dong && !out.process && !out.role && !out.urgent && !out.dateFilter) {
      return fallbackQuery ? { action: 'search', query: fallbackQuery } : null;
    }
    return out;
  }

  if (action === 'draft_job') {
    const draftTitle = s(r.draftTitle, 50);
    const payNum = typeof r.draftPay === 'number' ? r.draftPay : Number(r.draftPay);
    const draftPay = Number.isFinite(payNum) && payNum >= 10000 && payNum <= 10_000_000 ? Math.round(payNum / 100) * 100 : 0;
    const draftDate = normalizeDraftDate(r.draftDate);
    const procRaw = s(r.process, 12);
    const roleRaw = s(r.role, 12);
    const dong = s(r.dong, 20);
    const out: HomeCommandIntent = { action };
    if (draftTitle) out.draftTitle = draftTitle;
    if (draftPay) out.draftPay = draftPay;
    if (draftDate) out.draftDate = draftDate;
    if (isHomeProcess(procRaw)) out.process = procRaw;
    if (isHomeRole(roleRaw)) out.role = roleRaw;
    if (dong) out.dong = dong;
    if (r.urgent === true) out.urgent = true;
    return out;
  }

  if (action === 'open_tab') {
    const tab = s(r.tab, 20);
    return isHomeTab(tab) ? { action, tab } : null;
  }

  if (action === 'answer') {
    const reply = s(r.reply, 200);
    return reply ? { action, reply } : null;
  }

  if (action === 'search') {
    const query = s(r.query, 60) || fallbackQuery;
    return query ? { action: 'search', query } : null;
  }

  return null;
}

/* ───────────── 제안 카드 문구 ───────────── */

function payManText(won: number): string {
  const man = won / 10000;
  const text = Number.isInteger(man) ? String(man) : man.toFixed(1);
  return `일당 ${text}만`;
}

export interface HomeIntentCard {
  title: string;
  detail: string;
  cta: string;
}

/** 제안 카드 제목 · 설명 · 버튼 문구 */
export function describeHomeIntent(intent: HomeCommandIntent): HomeIntentCard {
  switch (intent.action) {
    case 'open_tool': {
      const label = intent.toolId ? getTool(intent.toolId).label : '도구';
      return { title: `${label} 열기`, detail: '탭하면 바로 열려요', cta: '바로 열기' };
    }
    case 'filter_jobs': {
      const parts = [
        intent.dong ?? '',
        intent.process ?? '',
        intent.role ?? '',
        intent.urgent ? '급구' : '',
        intent.dateFilter ?? '',
      ].filter(Boolean);
      const head = parts.join(' · ');
      return {
        title: head ? `${head} 구인 보기` : '구인구직 열기',
        detail: intent.query ? `검색어 "${intent.query}" 도 함께 걸어요` : '구인구직 탭에 이 조건을 걸어 보여 드려요',
        cta: '구인구직에서 보기',
      };
    }
    case 'draft_job': {
      const what = intent.process ? `${intent.process} 공고` : '구인 공고';
      const parts = [
        intent.draftDate && intent.draftDate !== '오늘' ? intent.draftDate : '',
        intent.process ?? '',
        intent.draftPay ? payManText(intent.draftPay) : '',
        intent.urgent ? '급구' : '',
      ].filter(Boolean);
      return {
        title: `${what} 초안 열기`,
        detail: parts.length ? `${parts.join(' · ')} · 등록 화면에서 확인 후 올려요` : '등록 화면에서 내용을 채워 올려요',
        cta: '공고 초안 열기',
      };
    }
    case 'open_tab': {
      const label = HOME_TAB_LABELS[intent.tab ?? 'home'];
      return { title: `${label} 열기`, detail: '탭을 바로 열어 드려요', cta: '바로 이동' };
    }
    case 'answer':
      return { title: '라임의 답변', detail: intent.reply ?? '', cta: '' };
    default:
      return {
        title: `"${intent.query ?? ''}" 검색`,
        detail: '글자 검색 결과를 보여 드려요',
        cta: '',
      };
  }
}

/* ───────────── 필터 적용 · 로컬 매칭 ───────────── */

export function toJobFilter(intent: HomeCommandIntent): HomeJobFilter {
  return {
    dong: intent.dong,
    dongs: resolveDongNames(intent.dong),
    process: intent.process,
    role: intent.role,
    urgent: intent.urgent === true,
    dateFilter: intent.dateFilter,
    query: intent.query,
  };
}

export function toJobDraft(intent: HomeCommandIntent): HomeJobDraft {
  return {
    title: intent.draftTitle,
    process: intent.process,
    role: intent.role,
    pay: intent.draftPay,
    date: intent.draftDate,
    dong: intent.dong,
    urgent: intent.urgent,
  };
}

export interface JobFilterLike {
  title: string;
  site: string;
  dong: string;
  process: string;
  role: string;
  urgent: boolean;
  contractor: string;
  startInDays: number;
}

/** 커맨드 시트에서 조건에 맞는 구인을 바로 보여 줄 때 쓰는 로컬 매칭 */
export function jobMatchesIntent(job: JobFilterLike, intent: HomeCommandIntent): boolean {
  if (intent.action !== 'filter_jobs') return false;
  const dongs = resolveDongNames(intent.dong);
  if (dongs.length) {
    const hit = dongs.some((d) => job.dong.includes(d) || d.includes(job.dong));
    if (!hit) return false;
  }
  if (intent.process && job.process !== intent.process) return false;
  if (intent.role) {
    const roles = job.role.split(',').map((s) => s.trim());
    if (!roles.includes(intent.role)) return false;
  }
  if (intent.urgent && !job.urgent) return false;
  if (intent.dateFilter === '오늘' && job.startInDays !== 0) return false;
  if (intent.dateFilter === '내일' && job.startInDays !== 1) return false;
  if (intent.dateFilter === '이번 주' && job.startInDays > 7) return false;
  if (intent.query) {
    const q = intent.query.toLowerCase();
    const hay = `${job.title} ${job.site} ${job.dong} ${job.process} ${job.role} ${job.contractor}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

/* ───────────── 공고 초안 → /register 초기값 ───────────── */

const DATE_LABEL_DAYS: Record<string, number> = {
  오늘: 0,
  내일: 1,
  모레: 2,
  '2일 후': 2,
  '3일 후': 3,
  '일주일 후': 7,
  '1주일 후': 7,
};

/** "내일" · "2일 후" · "2026-12-30" → 오늘로부터 며칠 뒤 (못 읽으면 null) */
export function draftDateToStartDays(date: string | undefined | null, now: number = Date.now()): number | null {
  const s = (date ?? '').trim();
  if (!s) return null;
  if (DATE_LABEL_DAYS[s] !== undefined) return DATE_LABEL_DAYS[s];
  if (!/^\d{4}-\d{1,2}-\d{1,2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const today = new Date(now);
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const target = new Date(y, m - 1, d);
  const diff = Math.round((target.getTime() - base.getTime()) / 86400000);
  if (!Number.isFinite(diff) || diff < 0 || diff > 90) return null;
  return diff;
}

/** 기본 선택(0·1·2·3·7일) 밖의 날짜를 시작일 입력칸에 넣을 'M/D' 문자열로 */
export function formatDraftStartText(days: number, now: number = Date.now()): string {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export interface RegisterParamLike {
  process?: string | string[];
  role?: string | string[];
  title?: string | string[];
  pay?: string | string[];
  date?: string | string[];
  dong?: string | string[];
  urgent?: string | string[];
}

export interface RegisterPrefill {
  process?: Process;
  roles?: WorkerRole[];
  title?: string;
  payAmount?: number;
  /** 기본 선택 START_OPTIONS(0·1·2·3·7일) 밖이면 startCustom=true */
  startDays?: number;
  startCustom?: boolean;
  startText?: string;
  dongName?: string;
  urgent?: boolean;
}

function paramFirst(v: string | string[] | undefined): string {
  if (Array.isArray(v)) return v[0] ?? '';
  return v ?? '';
}

/** /register 라우트 파라미터 → 구인 등록 화면 초기값 (잘못된 값은 조용히 버린다) */
export function readRegisterPrefill(params: RegisterParamLike, now: number = Date.now()): RegisterPrefill {
  const out: RegisterPrefill = {};

  const proc = paramFirst(params.process).trim();
  if (isHomeProcess(proc)) out.process = proc;

  const rolesRaw = paramFirst(params.role).trim();
  if (rolesRaw) {
    const roles = rolesRaw
      .split(',')
      .map((s) => s.trim())
      .filter(isHomeRole);
    if (roles.length) out.roles = roles as WorkerRole[];
  }

  const title = paramFirst(params.title).trim().slice(0, 50);
  if (title) out.title = title;

  const payRaw = Number(paramFirst(params.pay));
  if (Number.isFinite(payRaw) && payRaw >= 10000 && payRaw <= 10_000_000) {
    out.payAmount = Math.round(payRaw / 100) * 100;
  }

  const days = draftDateToStartDays(paramFirst(params.date), now);
  if (days !== null) {
    if ([0, 1, 2, 3, 7].includes(days)) out.startDays = days;
    else {
      out.startCustom = true;
      out.startText = formatDraftStartText(days, now);
    }
  }

  const dongRaw = paramFirst(params.dong).trim();
  if (dongRaw) {
    const names = resolveDongNames(dongRaw);
    if (names.length) out.dongName = names[0];
  }

  const urgent = paramFirst(params.urgent).trim();
  if (urgent === '1' || urgent === 'true') out.urgent = true;

  return out;
}
