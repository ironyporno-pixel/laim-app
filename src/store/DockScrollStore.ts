import { useSyncExternalStore } from 'react';

import { nextDockCompact } from '@/domain/orbDock';

/**
 * 하단 도크 스크롤 축소 상태 (2026-12-31 — IMG_5392 도크)
 *
 *  · 탭 화면(홈·구인구직·채팅)이 스크롤 위치를 `reportDockScroll(y)` 로 알리면
 *    도크 높이가 62 → 50 으로 부드럽게 줄고, 맨 위로 돌아오면 다시 펴진다(문턱은 `@/domain/orbDock`).
 *  · 문턱을 넘을 때만 바뀌므로 구독자(도크)는 그때만 다시 그린다.
 *  · 다른 탭으로 옮기면 `resetDockScroll()` 로 항상 펴진 상태에서 시작한다.
 */

let compact = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => {
    try {
      l();
    } catch {
      /* 구독자 오류가 상태 변경을 막지 않게 */
    }
  });
}

function set(next: boolean) {
  if (next === compact) return;
  compact = next;
  emit();
}

export function getDockCompact(): boolean {
  return compact;
}

export function subscribeDockCompact(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 탭 화면 ScrollView 의 스크롤 위치(y)를 알린다 */
export function reportDockScroll(y: number) {
  set(nextDockCompact(compact, Number.isFinite(y) ? y : 0));
}

/** 탭을 옮겼을 때 — 도크를 항상 펴진 상태로 */
export function resetDockScroll() {
  set(false);
}

export function useDockCompact(): boolean {
  return useSyncExternalStore(subscribeDockCompact, getDockCompact, getDockCompact);
}
