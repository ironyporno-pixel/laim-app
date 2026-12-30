import { useSyncExternalStore } from 'react';

/**
 * 구인구직 탭이 지금 보고 있는 보드 — 구인(jobs) / 구직(seekers) (2026-12-30)
 *
 * 글쓰기 FAB 는 하단 도크(TabBar) 쪽에 하나로 떠 있어 구인구직 화면 밖에 있다.
 * 구인 보드면 구인 글쓰기(/register), 구직 보드면 구직 글쓰기(/seeker)로 보내야 해서
 * jobs.tsx 가 보드를 바꿀 때마다 여기에 알리고, WriteFab 이 이 값을 구독한다.
 */
export type JobsBoard = 'jobs' | 'seekers';

let current: JobsBoard = 'jobs';
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): JobsBoard {
  return current;
}

export function getJobsBoard(): JobsBoard {
  return current;
}

export function setJobsBoard(next: JobsBoard) {
  if (current === next) return;
  current = next;
  listeners.forEach((l) => l());
}

export function useJobsBoard(): JobsBoard {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
