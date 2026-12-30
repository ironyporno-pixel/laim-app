import { useSyncExternalStore } from 'react';

/**
 * 「내 프로필 · 설정」 카드(아래에서 올라오는 시트) 열림 상태 — 2026-12-30 대표님 지시:
 * 마이 탭의 프로필 카드를 누르면 프로필 편집으로 바로 넘어가지 않고, 이 카드가 먼저 열린다.
 *
 * 헤더 오버레이(HeaderOverlayStore)와 같은 작은 외부 스토어다:
 *  · 카드 호스트는 (tabs)/_layout 의 HeaderOverlayHost 에 하나만 두고,
 *  · 마이 탭 화면(my.tsx) · 마이 오버레이 시트 · 하단 도크(TabBar)가 이 상태를 같이 본다.
 *  · 도크 탭을 누르면 TabBar 가 이 값을 먼저 false 로 내려 카드를 닫고 그 탭으로 옮긴다
 *    (카드가 다른 탭 위에 얹혀 남지 않게).
 */
let current = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): boolean {
  return current;
}

export function getSettingsSheetOpen(): boolean {
  return current;
}

export function setSettingsSheetOpen(next: boolean) {
  if (current === next) return;
  current = next;
  listeners.forEach((l) => l());
}

export function useSettingsSheetOpen(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
