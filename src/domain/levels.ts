import type { LevelKey, LevelMetrics, LevelSpec } from './types';

/**
 * 메이커 등급 5단계 — projects/라임-앱/2026-12-22-v1-기획서.md §4-B
 * · Lv.1 루키   : 가입 완료
 * · Lv.2 레귤러 : 완료 3건+ · 신뢰도 40°+
 * · Lv.3 프로   : 완료 10건+ · 신뢰도 55°+ · 재요청 2회+
 * · Lv.4 마스터 : 완료 30건+ · 신뢰도 70°+ · 노쇼 0건 · 추천 20개+
 * · Lv.5 장인   : 완료 60건+ · 신뢰도 85°+ · 다수 재호출(5회+)
 */
export const LEVELS: readonly LevelSpec[] = [
  { key: 'rookie', lv: 1, ko: '루키', en: 'Rookie', minTemp: 0, minJobs: 0, minRehires: 0, minTags: 0 },
  { key: 'regular', lv: 2, ko: '레귤러', en: 'Regular', minTemp: 40, minJobs: 3, minRehires: 0, minTags: 0 },
  { key: 'pro', lv: 3, ko: '프로', en: 'PRO', minTemp: 55, minJobs: 10, minRehires: 2, minTags: 0 },
  { key: 'master', lv: 4, ko: '마스터', en: 'Master', minTemp: 70, minJobs: 30, minRehires: 0, minTags: 20 },
  { key: 'artisan', lv: 5, ko: '장인', en: 'Artisan', minTemp: 85, minJobs: 60, minRehires: 5, minTags: 0 },
] as const;

export const TEMP_START = 36.5;
export const TEMP_MAX = 99.9;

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
  return spec.key === 'master' || spec.key === 'artisan';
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
  /** 예: "프로(PRO)까지 작업 4건 · 재요청 1회 · 신뢰도 12.2° 남았어요" */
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
      summary: '최고 등급 장인(Artisan)이에요. 라임의 시그니처 배지가 붙어요.',
    };
  }

  const remaining = {
    jobs: Math.max(0, next.minJobs - m.completedJobs),
    rehires: Math.max(0, next.minRehires - m.rehires),
    temp: Math.max(0, round1(next.minTemp - m.temp)),
    tags: Math.max(0, next.minTags - m.tagsCount),
  };

  const ratios: number[] = [];
  if (next.minJobs > 0) ratios.push(Math.min(1, m.completedJobs / next.minJobs));
  if (next.minTemp > current.minTemp) {
    ratios.push(Math.min(1, Math.max(0, (m.temp - current.minTemp) / (next.minTemp - current.minTemp))));
  }
  if (next.minRehires > 0) ratios.push(Math.min(1, m.rehires / next.minRehires));
  if (next.minTags > 0) ratios.push(Math.min(1, m.tagsCount / next.minTags));
  const progress = ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : 0;

  const parts: string[] = [];
  if (remaining.jobs > 0) parts.push(`작업 ${remaining.jobs}건`);
  if (remaining.rehires > 0) parts.push(`재요청 ${remaining.rehires}회`);
  if (remaining.tags > 0) parts.push(`추천 태그 ${remaining.tags}개`);
  if (remaining.temp > 0) parts.push(`신뢰도 ${remaining.temp.toFixed(1)}°`);
  const name = next.key === 'pro' ? '프로(PRO)' : next.key === 'master' ? '마스터(Master)' : '장인(Artisan)';
  const summary = parts.length
    ? `${name}까지 ${parts.join(' · ')} 남았어요`
    : `${name} 조건을 모두 채웠어요!`;

  return { current, next, progress, remaining, summary };
}

/** 긍정 추천 태그 5종 (plan §3-4) */
export const REVIEW_TAGS = [
  '시간 약속을 잘 지켜요',
  '마감이 깔끔해요',
  '현장 소통이 빨라요',
  '뒷정리가 좋아요',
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
