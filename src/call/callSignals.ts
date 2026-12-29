/**
 * 통화 신호 버스 — AppStore 의 사용자 실시간 WebSocket 이 받은 `type:'call'` 메시지를
 * CallProvider 로 넘긴다 (순수 모듈 · React Native 의존 없음 → node 테스트 가능).
 *
 * AppStore 는 연결·재연결만 맡고, 통화 상태는 CallProvider 하나만 들고 있게 하려고 얇은 발행/구독을 둔다.
 */

import { parseCallSignal, type CallSignal } from '../domain/call.ts';

type CallSignalListener = (signal: CallSignal) => void;

const listeners = new Set<CallSignalListener>();

/** 통화 신호 구독 — 해제 함수를 돌려준다 */
export function subscribeCallSignal(listener: CallSignalListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 실시간 WS 메시지(unknown) 를 검증해 구독자에게 넘긴다 — 통화 신호가 아니면 null */
export function publishCallSignal(raw: unknown): CallSignal | null {
  const signal = parseCallSignal(raw);
  if (!signal) return null;
  for (const listener of Array.from(listeners)) {
    try {
      listener(signal);
    } catch {
      // 한 구독자의 오류가 다른 구독자·WS 처리를 막지 않게
    }
  }
  return signal;
}

/** 테스트용 — 구독자 수 */
export function callSignalListenerCount(): number {
  return listeners.size;
}
