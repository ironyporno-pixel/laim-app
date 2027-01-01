import { useSyncExternalStore } from 'react';

/**
 * 「내 주문」 시트(자재 편집샵 주문/견적 요청 내역) 열림 상태 — 2026-01-02
 *
 * 헤더 오버레이(HeaderOverlayStore) · 설정 카드(SettingsSheetStore)와 같은 작은 외부 스토어다:
 *  · 시트 호스트는 (tabs)/_layout 의 HeaderOverlayHost 에 하나만 두고,
 *  · 마이 탭 화면(my.tsx)과 마이 오버레이 시트(MyPanel)가 이 값을 같이 본다.
 *  · 도크 탭을 누르면 TabBar 가 이 값을 먼저 false 로 내려 시트를 닫고 그 탭으로 옮긴다.
 */
let current = false;
/**
 * 다른 화면(자재 편집샵 /shop)의 「내 주문 보기」를 눌렀을 때 남기는 신호 —
 * 탭 화면(헤더 오버레이 호스트)으로 돌아가면 이 신호를 한 번 받아 「내 주문」 시트를 연다.
 * (화면이 바뀔 때 시트를 닫는 규칙과 부딪히지 않게, 경로가 바뀐 그 순간에 소비한다)
 */
let pendingOpen = false;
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

export function getShopOrdersOpen(): boolean {
  return current;
}

export function setShopOrdersOpen(next: boolean) {
  if (current === next) return;
  current = next;
  listeners.forEach((l) => l());
}

export function useShopOrdersOpen(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** 자재 편집샵 화면에서 「내 주문 보기」 — 탭 화면으로 돌아가면 「내 주문」 시트를 열라는 신호 */
export function requestShopOrdersOpen() {
  pendingOpen = true;
}

/** 헤더 오버레이 호스트가 경로가 바뀐 순간 한 번만 확인한다 (소비하면 신호는 사라진다) */
export function consumeShopOrdersPendingOpen(): boolean {
  if (!pendingOpen) return false;
  pendingOpen = false;
  return true;
}
