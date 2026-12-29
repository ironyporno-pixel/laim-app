import { useSyncExternalStore } from 'react';

/**
 * 헤더 오버레이(알림 · 마이) 상태 — 2026-12-28 대표님 지시:
 * 헤더의 종/마이 아이콘을 누르면 다른 화면으로 밀려 들어가지 않고 그 자리에서 X 로 바뀌며,
 * 알림/마이 내용이 탭 화면 위로 오버레이 시트로 뜬다. 열려 있는 동안 헤더에는 X 하나만 보인다.
 *
 * 헤더는 홈(home.tsx)과 공용 헤더(TabTopHeader.tsx) 두 곳에 있고, 시트 호스트는 (tabs)/_layout 에
 * 하나만 두므로 작은 외부 스토어로 상태를 공유한다. + 시트(TabBar)도 이 상태를 보고 서로 겹치지 않게 한다.
 */
export type HeaderOverlay = 'notifications' | 'me' | null;

let current: HeaderOverlay = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): HeaderOverlay {
  return current;
}

export function getHeaderOverlay(): HeaderOverlay {
  return current;
}

export function setHeaderOverlay(next: HeaderOverlay) {
  if (current === next) return;
  current = next;
  listeners.forEach((l) => l());
}

export function useHeaderOverlay(): HeaderOverlay {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
