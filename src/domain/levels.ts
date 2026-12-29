import type { LevelKey, LevelMetrics, LevelSpec } from './types';

/**
 * 메이커 등급 5단계 — 시공자·발주자 공통
 * · Lv.1 베이직       : 가입 완료
 * · Lv.2 스탠다드     : 완료 2건+ · 신뢰도 38+
 * · Lv.3 프로         : 완료 8건+ · 신뢰도 55+
 * · Lv.4 마스터       : 완료 15건+ · 신뢰도 68+ · 노쇼 0건
 * · Lv.5 그랜드마스터 : 완료 35건+ · 신뢰도 80+ · 재호출 3회+ · 노쇼 0건
 */
export const LEVELS: readonly LevelSpec[] = [
  { key: 'rookie', lv: 1, ko: '베이직', en: 'Basic', minTemp: 0, minJobs: 0, minRehires: 0, minTags: 0 },
  { key: 'standard', lv: 2, ko: '스탠다드', en: 'Standard', minTemp: 38, minJobs: 2, minRehires: 0, minTags: 0 },
  { key: 'pro', lv: 3, ko: '프로', en: 'PRO', minTemp: 55, minJobs: 8, minRehires: 0, minTags: 0 },
  { key: 'master', lv: 4, ko: '마스터', en: 'Master', minTemp: 68, minJobs: 15, minRehires: 0, minTags: 0 },
  { key: 'grandmaster', lv: 5, ko: '그랜드마스터', en: 'Grand Master', minTemp: 80, minJobs: 35, minRehires: 3, minTags: 0 },
] as const;

export const TEMP_START = 36.5;
export const TEMP_MAX = 99.9;

/**
 * 신뢰도 게이지(수평계 바)가 펼쳐 보여 주는 눈금 범위.
 * 실제 신뢰도는 36.5 에서 시작하고 최고 등급 문턱(80)을 넘기면 최대 99.9 까지 간다.
 * 예전처럼 0~100 을 그대로 쓰면 눈금 38·55·68·80 이 막대 왼쪽 40% 에 몰리고,
 * 36.5 의 기포가 38 눈금 위에 걸쳐 보인다. 35~85 구간을 막대 전체에 펼치면
 * 36.5 는 3%(38 눈금 6% 의 왼쪽)에 떨어지고 눈금은 6%·40%·66%·90% 로 고르게 퍼진다.
 */
export const GAUGE_MIN = 35;
export const GAUGE_MAX = 85;

/** 등급 문턱 눈금 — 레벨 정의에서 뽑아 쓴다 (38 · 55 · 68 · 80) */
export const TEMP_TICKS: readonly number[] = LEVELS.filter((l) => l.minTemp > 0).map((l) => l.minTemp);

/**
 * 신뢰도 → 게이지 가로 위치 0~100%.
 * 막대 채움(fill) · 기포(bubble) · 눈금 선 · 눈금 숫자가 모두 이 값 하나를 써서
 * 비율이 어긋날 수 없다.
 */
export function gaugePercent(temp: number): number {
  const t = Math.min(GAUGE_MAX, Math.max(GAUGE_MIN, temp));
  return ((t - GAUGE_MIN) / (GAUGE_MAX - GAUGE_MIN)) * 100;
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function clampTemp(n: number): number {
  return Math.min(TEMP_MAX, Math.max(0, round1(n)));
}

export function levelSpec(key: LevelKey): LevelSpec {
  return LEVELS.find((l) => l.key === key) ?? LEVELS[0];
}

function strictNoShow(spec: LevelSpec): boolean {
  return spec.key === 'master' || spec.key === 'grandmaster';
}

export function meetsLevel(spec: LevelSpec, m: LevelMetrics): boolean {
  if (m.temp < spec.minTemp) return false;
  if (m.completedJobs < spec.minJobs) return false;
  if (m.rehires < spec.minRehires) return false;
  if (m.tagsCount < spec.minTags) return false;
  if (strictNoShow(spec) && (m.noShows ?? 0) > 0) return false;
  return true;
}

export function levelOf(m: LevelMetrics): LevelKey {
  let key: LevelKey = 'rookie';
  for (const spec of LEVELS) {
    if (meetsLevel(spec, m)) key = spec.key;
  }
  return key;
}

export interface NextLevelInfo {
  current: LevelSpec;
  next: LevelSpec | null;
  /** 0 ~ 1 */
  progress: number;
  remaining: { jobs: number; rehires: number; temp: number; tags: number };
  /** 예: "프로까지 작업 4건 · 재요청 1회 · 신뢰도 12.2 남았어요" (줄바꿈은 구분점 ' · ' 뒤에서만 일어난다) */
  summary: string;
}

export function nextLevelInfo(m: LevelMetrics): NextLevelInfo {
  const currentKey = levelOf(m);
  const current = levelSpec(currentKey);
  const next = LEVELS.find((l) => l.lv === current.lv + 1) ?? null;
  if (!next) {
    return {
      current,
      next: null,
      progress: 1,
      remaining: { jobs: 0, rehires: 0, temp: 0, tags: 0 },
      summary: '최고 등급 그랜드마스터예요. 라임의 시그니처 배지가 붙어요.',
    };
  }

  const remaining = {
    jobs: Math.max(0, next.minJobs - m.completedJobs),
    rehires: Math.max(0, next.minRehires - m.rehires),
    temp: Math.max(0, round1(next.minTemp - m.temp)),
    tags: Math.max(0, next.minTags - m.tagsCount),
  };

  // 신뢰도 진행 비율은 '현재 등급 문턱'이 아니라 '신뢰도 시작점(36.5)'부터 잰다.
  // 베이직의 minTemp 는 0 이라 그대로 쓰면 36.5 에서도 36.5/38 = 96% 로 부풀려져
  // 작업 0건인데 진행률이 48% 로 보였다.
  const tempFloor = Math.max(current.minTemp, TEMP_START);
  const ratios: number[] = [];
  if (next.minJobs > 0) ratios.push(Math.min(1, m.completedJobs / next.minJobs));
  if (next.minTemp > tempFloor) {
    ratios.push(Math.min(1, Math.max(0, (m.temp - tempFloor) / (next.minTemp - tempFloor))));
  }
  if (next.minRehires > 0) ratios.push(Math.min(1, m.rehires / next.minRehires));
  if (next.minTags > 0) ratios.push(Math.min(1, m.tagsCount / next.minTags));
  const progress = ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : 0;

  // 항목 안쪽 공백은 줄바꿈 없는 공백(NBSP) — '신뢰도 / 1.5 남았어요' 처럼
  // 한 항목이 두 줄로 쪼개지지 않고, 구분점 ' · ' 뒤에서만 줄이 바뀐다.
  const NBSP = '\u00A0';
  const parts: string[] = [];
  if (remaining.jobs > 0) parts.push(`작업${NBSP}${remaining.jobs}건`);
  if (remaining.rehires > 0) parts.push(`재요청${NBSP}${remaining.rehires}회`);
  if (remaining.tags > 0) parts.push(`평판${NBSP}${remaining.tags}개`);
  if (remaining.temp > 0) parts.push(`신뢰도${NBSP}${remaining.temp.toFixed(1)}`);
  const name = next.ko;
  const summary = parts.length
    ? `${name}까지 ${parts.join(`${NBSP}· `)}${NBSP}남았어요`
    : `${name} 조건을 모두 채웠어요!`;

  return { current, next, progress, remaining, summary };
}

/** 긍정 평판 7종 (plan §3-4) */
export const REVIEW_TAGS = [
  '시간 약속을 잘 지켜요',
  '마감이 깔끔해요',
  '현장 소통이 빨라요',
  '뒷정리가 좋아요',
  '작업 속도가 빨라요',
  '정교해요',
  '다시 부르고 싶어요',
] as const;

export const REHIRE_TAG = '다시 부르고 싶어요';

/**
 * 추천 태그로 오르는 신뢰도 (plan §4-A)
 * · 긍정 추천 태그: 태그 1개 0.5° / 2개 1.0° / 3개 이상 최대 1.5°
 * · "다시 부르고 싶어요" 재요청 체크: +2.0°
 */
export function reviewDelta(tags: readonly string[]): number {
  const unique = Array.from(new Set(tags));
  if (unique.length === 0) return 0;
  let delta = Math.min(1.5, 0.5 * unique.length);
  if (unique.includes(REHIRE_TAG)) delta += 2.0;
  return round1(delta);
}

/** 작업 완료 1건: +1.0° */
export const COMPLETE_DELTA = 1.0;
