import { useSyncExternalStore } from 'react';

import { nextDockCompact } from '@/domain/orbDock';

/**
 * 하단 도크 스크롤 축소 상태 (2026-12-31 — IMG_5392 도크)
 *
 *  · 2027-01-01 대표님 "내려가면서 사이즈 줄어드는것도 불필요" — 시각 축소(도크 62→50 · 오브 62→48 ·
 *    콘텐츠 0.806배) 는 제거됐다. `nextDockCompact` 가 항상 false 를 돌려주므로 상태는 늘 '펴짐'이고,
 *    탭 화면(홈·구인구직·채팅)의 `reportDockScroll(y)` 호출은 그대로 두어도 아무것도 움직이지 않는다.
 *  · 호출처 호환을 위해 reportDockScroll · resetDockScroll · useDockCompact 인터페이스만 유지한다.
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
