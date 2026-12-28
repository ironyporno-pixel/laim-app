import type { JobStatus } from './types';

/** 구인 정렬 모드 — 구인구직 탭의 '추천순 · 가까운 순 · 날짜 순' */
export type JobSortMode = '추천순' | '가까운 순' | '날짜 순';

/**
 * 채용이 끝난 공고인지 — '마감'(작업자 확정) · '완료'(작업 완료)는 채용이 끝난 공고로 본다.
 * 2026-12-28 대표님: 채용 완료 표시를 보여 주고, 끝난 글은 목록 맨 아래로 내린다.
 */
export function isHiringClosed(status: JobStatus): boolean {
  return status !== '모집중';
}

interface JobLike {
  status: JobStatus;
  minsAgo: number;
  urgent: boolean;
  justCreated?: boolean;
  startInDays: number;
}

interface JobItemLike<J extends JobLike = JobLike> {
  job: J;
  distanceKm: number;
}

/**
 * 구인 목록 정렬 — 채용이 끝난 공고(마감·완료)는 어떤 정렬 모드에서도 항상 모집중 공고 아래(맨 아래)로.
 * · 모집중 공고끼리, 끝난 공고끼리는 기존 정렬 규칙(추천순 · 가까운 순 · 날짜 순)을 그대로 따른다.
 */
export function sortJobItems<T extends JobItemLike>(items: T[], sortMode: JobSortMode): T[] {
  const byMode = (a: T, b: T): number => {
    if (sortMode === '가까운 순') return a.distanceKm - b.distanceKm;
    if (sortMode === '날짜 순') {
      if (a.job.startInDays !== b.job.startInDays) return a.job.startInDays - b.job.startInDays;
      return a.job.minsAgo - b.job.minsAgo;
    }
    // 추천순: 방금 등록한 내 공고 → 급구 우선 → 최신 등록
    const aNew = a.job.justCreated ? 0 : 1;
    const bNew = b.job.justCreated ? 0 : 1;
    if (aNew !== bNew) return aNew - bNew;
    if (a.job.urgent !== b.job.urgent) return a.job.urgent ? -1 : 1;
    return a.job.minsAgo - b.job.minsAgo;
  };
  return [...items].sort((a, b) => {
    const aClosed = isHiringClosed(a.job.status) ? 1 : 0;
    const bClosed = isHiringClosed(b.job.status) ? 1 : 0;
    if (aClosed !== bClosed) return aClosed - bClosed;
    return byMode(a, b);
  });
}
