/**
 * 구인·구직 정렬/상세 필터 — 2027-01-01 대표님 "필터 안에 추천순 날짜순 다넣어도 되잖아" 결정.
 *
 * 화면(jobs.tsx)의 가로 정렬 칩 줄을 없애고, 정렬 + 상세 조건을 모두 한 유리 시트(JobsFilterSheet)에서
 * 고른다. 이 파일은 그 시트가 쓰는 순수 필터 규칙이다 — 실제 데이터에 있는 필드만으로 거른다.
 *
 *  · 구인: 역할(job.role, 쉼표로 이어 저장된 값도 분해) · 급여 형태(job.payType) ·
 *          급구만(job.urgent) · 투입 날짜(job.startInDays — 오늘 0 · 내일 1 · 이번 주 7일 이내)
 *  · 구직: 역할(post.role) · 경력(post.careerYears 최소) · 신뢰도(post.temp 최소) · 평판(post.tagsCount 최소)
 *    (구직글에는 '인증' 필드가 따로 없어서, 카드에 보이는 실제 값인 신뢰도·평판으로 거른다)
 */
import type { DateFilter, PayType, RoleFilter, WorkerRole } from './types';

/* ───────────────────────── 정렬 ───────────────────────── */

/** 구인 정렬 — jobSort.ts 의 JobSortMode 와 같은 값 */
export const JOB_SORT_MODES = ['추천순', '가까운 순', '날짜 순'] as const;
export type JobSortMode = (typeof JOB_SORT_MODES)[number];
/** 구인 기본 정렬 — AppStore.createInitialState · resetFilters 와 같은 값 */
export const DEFAULT_JOB_SORT: JobSortMode = '가까운 순';

/** 구직 정렬 — AppStore.SeekerSortMode 와 같은 값 */
export const SEEKER_SORT_MODES = ['추천순', '신뢰도 순', '경력 순', '날짜 순'] as const;
export type SeekerSortMode = (typeof SEEKER_SORT_MODES)[number];
/** 구직 기본 정렬 — jobs.tsx 의 seekerSort 초기값과 같은 값 */
export const DEFAULT_SEEKER_SORT: SeekerSortMode = '추천순';

/* ───────────────────────── 선택지 ───────────────────────── */

/** 역할 선택지 — WorkerRole 5종(단일 선택, '전체'가 기본) */
export const ROLE_FILTER_OPTIONS: RoleFilter[] = ['전체', '반장/팀', '기공', '준기공', '조공', '인부'];

/** 급여 형태 — Job.payType 이 가질 수 있는 실제 값 4종(다중 선택) */
export const JOB_PAY_OPTIONS: PayType[] = ['일당', '도급', '팀', '협의'];

/** 투입 날짜 — DateFilter 4종(단일 선택) */
export const JOB_DATE_OPTIONS: DateFilter[] = ['전체', '오늘', '내일', '이번 주'];

export interface MinOption {
  label: string;
  min: number;
}

/** 경력 최소값(년) */
export const SEEKER_CAREER_OPTIONS: MinOption[] = [
  { label: '전체', min: 0 },
  { label: '5년+', min: 5 },
  { label: '10년+', min: 10 },
  { label: '20년+', min: 20 },
];

/** 신뢰도(temp) 최소값 */
export const SEEKER_TEMP_OPTIONS: MinOption[] = [
  { label: '전체', min: 0 },
  { label: '50+', min: 50 },
  { label: '60+', min: 60 },
];

/** 평판(받은 추천 태그 수, tagsCount) 최소값 */
export const SEEKER_TAGS_OPTIONS: MinOption[] = [
  { label: '전체', min: 0 },
  { label: '5+', min: 5 },
  { label: '10+', min: 10 },
];

/* ───────────────────────── 구인 상세 필터 ───────────────────────── */

export interface JobDetailFilters {
  /** 모집 역할 — '전체'면 역할 조건 없음 */
  role: RoleFilter;
  /** 급여 형태 — 빈 배열이면 조건 없음, 여러 개 고르면 그중 하나라도 맞으면 통과 */
  payTypes: PayType[];
  /** 급구 공고만 */
  urgentOnly: boolean;
  /** 투입 날짜 — '전체'면 날짜 조건 없음 */
  dateFilter: DateFilter;
}

export const DEFAULT_JOB_FILTERS: JobDetailFilters = {
  role: '전체',
  payTypes: [],
  urgentOnly: false,
  dateFilter: '전체',
};

export interface JobDetailLike {
  /** '기공' 또는 '기공, 조공' 처럼 쉼표로 이어 저장된 역할 */
  role: string;
  payType: PayType;
  urgent: boolean;
  startInDays: number;
}

/** 모집 역할 문자열에 고른 역할이 들어 있는지 ('양중'은 '인부'로 본다 — format.splitRoles 와 같은 규칙) */
function roleMatches(jobRole: string, wanted: RoleFilter): boolean {
  if (wanted === '전체') return true;
  return jobRole
    .split(',')
    .map((r) => {
      const t = r.trim();
      return t === '양중' ? '인부' : t;
    })
    .includes(wanted);
}

/** 공고 하나가 구인 상세 필터에 맞는지 */
export function matchesJobFilters(job: JobDetailLike, f: JobDetailFilters): boolean {
  if (!roleMatches(job.role, f.role)) return false;
  if (f.payTypes.length > 0 && !f.payTypes.includes(job.payType)) return false;
  if (f.urgentOnly && !job.urgent) return false;
  if (f.dateFilter === '오늘' && job.startInDays !== 0) return false;
  if (f.dateFilter === '내일' && job.startInDays !== 1) return false;
  if (f.dateFilter === '이번 주' && job.startInDays > 7) return false;
  return true;
}

/** 구인 목록(JobItem 모양)에서 상세 필터에 맞는 것만 — 원래 순서(정렬)는 그대로 둔다 */
export function filterJobsByDetails<T extends { job: JobDetailLike }>(items: T[], f: JobDetailFilters): T[] {
  return items.filter((it) => matchesJobFilters(it.job, f));
}

/** 켜져 있는 구인 상세 필터 묶음 수 — 급여 형태는 여러 개 골라도 한 묶음으로 센다 */
export function activeJobFilterCount(f: JobDetailFilters): number {
  let n = 0;
  if (f.role !== '전체') n += 1;
  if (f.payTypes.length > 0) n += 1;
  if (f.urgentOnly) n += 1;
  if (f.dateFilter !== '전체') n += 1;
  return n;
}

export function isDefaultJobFilters(f: JobDetailFilters): boolean {
  return activeJobFilterCount(f) === 0;
}

/* ───────────────────────── 구직 상세 필터 ───────────────────────── */

export interface SeekerDetailFilters {
  /** 역할 — '전체'면 역할 조건 없음 */
  role: RoleFilter;
  /** 경력 최소 년수 — 0이면 조건 없음 */
  careerMin: number;
  /** 신뢰도(post.temp) 최소 — 0이면 조건 없음 */
  minTemp: number;
  /** 평판(post.tagsCount) 최소 — 0이면 조건 없음 */
  minTags: number;
}

export const DEFAULT_SEEKER_FILTERS: SeekerDetailFilters = {
  role: '전체',
  careerMin: 0,
  minTemp: 0,
  minTags: 0,
};

export interface SeekerDetailLike {
  role: WorkerRole | string;
  careerYears: number;
  /** 신뢰도 — 없는 글(서버 이전 데이터 등)은 어떤 신뢰도 기준도 통과하지 못한다 */
  temp?: number;
  /** 평판(받은 추천 태그 수) — 없는 글은 어떤 평판 기준도 통과하지 못한다 */
  tagsCount?: number;
}

/** 구직글 하나가 구직 상세 필터에 맞는지 */
export function matchesSeekerFilters(p: SeekerDetailLike, f: SeekerDetailFilters): boolean {
  if (f.role !== '전체' && p.role !== f.role) return false;
  if (f.careerMin > 0 && !(p.careerYears >= f.careerMin)) return false;
  if (f.minTemp > 0 && !(typeof p.temp === 'number' && p.temp >= f.minTemp)) return false;
  if (f.minTags > 0 && !(typeof p.tagsCount === 'number' && p.tagsCount >= f.minTags)) return false;
  return true;
}

/** 구직 목록에서 상세 필터에 맞는 것만 — 정렬 순서는 그대로 둔다 */
export function filterSeekersByDetails<T extends SeekerDetailLike>(posts: T[], f: SeekerDetailFilters): T[] {
  return posts.filter((p) => matchesSeekerFilters(p, f));
}

/** 켜져 있는 구직 상세 필터 묶음 수 */
export function activeSeekerFilterCount(f: SeekerDetailFilters): number {
  let n = 0;
  if (f.role !== '전체') n += 1;
  if (f.careerMin > 0) n += 1;
  if (f.minTemp > 0) n += 1;
  if (f.minTags > 0) n += 1;
  return n;
}

export function isDefaultSeekerFilters(f: SeekerDetailFilters): boolean {
  return activeSeekerFilterCount(f) === 0;
}
