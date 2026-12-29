/**
 * 앱 내 1:1 음성 통화 세션 매니저 (CallProvider)
 *
 *  · 신호 수신: AppStore 의 사용자 실시간 WS (`type:'call'`) → callSignals 버스 → 여기서 구독
 *  · 신호 송신: POST /api/rooms/:roomId/call (invite · accept · reject · cancel · end)
 *  · 오디오: accept 뒤 양쪽이 /api/call-ws (1회용 ws 티켓) 로 연결 → RoomHub DO `call:<callId>` 가
 *            두 소켓 사이로 바이너리 PCM(16kHz·16bit·mono, 100ms=3200바이트)을 중계한다.
 *  · 화면(CallOverlay)은 이 컨텍스트의 session · muted · speakerOn · elapsedMs 를 그린다.
 *  · 오디오 장치(마이크 스트림 · WAV 재생 큐)는 CallOverlay 안의 CallAudioBridge 가 맡고,
 *    여기서는 sendPcm / registerAudioSink 로만 연결한다.
 *
 *  상태 전이 규칙은 domain/call.ts 의 reduceCallSession (순수 함수 · 테스트 있음).
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import * as api from '@/api/client';
import { getStoredToken } from '@/api/client';
import { subscribeCallSignal } from '@/call/callSignals';
import {
  CALL_CONNECT_TIMEOUT_MS,
  CALL_ENDED_DISMISS_MS,
  CALL_RING_TIMEOUT_MS,
  callElapsedMs,
  isCallLivePhase,
  reduceCallSession,
  type CallSessionEvent,
  type CallSessionState,
  type CallSignal,
} from '@/domain/call';
import { useApp } from '@/store/AppStore';

export interface CallContextValue {
  /** 진행 중이거나 방금 끝난 통화 (없으면 null) */
  session: CallSessionState | null;
  muted: boolean;
  /** true = 스피커, false = 이어피스 */
  speakerOn: boolean;
  /** 통화 중 경과 시간(ms) — active 일 때 0.5초마다 갱신 */
  elapsedMs: number;
  /** 두 사람 모두 오디오 채널에 붙었는지 */
  audioConnected: boolean;
  /** 마이크 권한이 없어 듣기만 하는 등의 안내 */
  audioNotice: string | null;
  startCall: (room: { id: string; peerName: string }) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => Promise<void>;
  cancelCall: (reason?: 'timeout') => Promise<void>;
  endCall: () => Promise<void>;
  toggleMute: () => void;
  toggleSpeaker: () => void;
  /** 방 화면 폴링용 — 이 방에 걸려 오는 통화가 있는지 확인한다 (실시간 WS 가 끊겨 있던 사이 놓친 벨) */
  syncRoomCall: (roomId: string) => Promise<void>;
  dismissEnded: () => void;
  /** CallAudioBridge → 여기: 마이크 PCM 바이트를 통화 채널로 보낸다 (음소거면 버린다) */
  sendPcm: (pcm: Uint8Array) => void;
  /** CallAudioBridge ← 여기: 상대가 보낸 PCM 바이트를 받을 함수를 등록한다 */
  registerAudioSink: (sink: ((pcm: Uint8Array) => void) | null) => void;
  setAudioNotice: (text: string | null) => void;
}

const CallContext = createContext<CallContextValue | null>(null);

export function useCall(): CallContextValue {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCall must be used inside CallProvider');
  return ctx;
}

function errorText(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const message = (err as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return fallback;
}

export function CallProvider({ children }: { children: React.ReactNode }) {
  const { mode, notify, refreshRoom, state } = useApp();

  /* ── 렌더마다 최신 값을 읽기 위한 ref ── */
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const refreshRoomRef = useRef(refreshRoom);
  refreshRoomRef.current = refreshRoom;
  const roomsRef = useRef(state.rooms);
  roomsRef.current = state.rooms;

  /* ── 세션 ── */
  const [session, setSessionState] = useState<CallSessionState | null>(null);
  const sessionRef = useRef<CallSessionState | null>(null);
  const setSession = useCallback((next: CallSessionState | null) => {
    sessionRef.current = next;
    setSessionState(next);
  }, []);
  const applyEvent = useCallback((event: CallSessionEvent) => {
    const prev = sessionRef.current;
    if (!prev) return;
    const next = reduceCallSession(prev, event, Date.now());
    if (next === prev) return;
    sessionRef.current = next;
    setSessionState(next);
  }, []);

  /* ── 통화 화면 상태 ── */
  const [muted, setMutedState] = useState(false);
  const mutedRef = useRef(false);
  const [speakerOn, setSpeakerOnState] = useState(false);
  const speakerOnRef = useRef(false);
  const [audioConnected, setAudioConnectedState] = useState(false);
  const [audioNotice, setAudioNoticeState] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  const setAudioNotice = useCallback((text: string | null) => {
    setAudioNoticeState(text);
  }, []);

  const resetAudioFlags = useCallback(() => {
    mutedRef.current = false;
    setMutedState(false);
    speakerOnRef.current = false;
    setSpeakerOnState(false);
    setAudioConnectedState(false);
    setAudioNoticeState(null);
    setElapsedMs(0);
  }, []);

  /* ── 통화 오디오 WebSocket (RoomHub DO call:<callId>) ── */
  const callWsRef = useRef<WebSocket | null>(null);
  const wsGenRef = useRef(0);
  const audioSinkRef = useRef<((pcm: Uint8Array) => void) | null>(null);

  const registerAudioSink = useCallback((sink: ((pcm: Uint8Array) => void) | null) => {
    audioSinkRef.current = sink;
  }, []);

  const detachCallSocket = useCallback(() => {
    wsGenRef.current += 1;
    const ws = callWsRef.current;
    callWsRef.current = null;
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onclose = null;
    ws.onerror = null;
    try {
      ws.close(1000, 'bye');
    } catch {
      // 무시
    }
  }, []);

  /** 늦게 도착하는 비동기 콜백이 최신 함수를 부르도록 하는 참조 (선언 순서 문제를 피한다) */
  const actionsRef = useRef({
    onPeers: (_count: number) => {},
    onPeerLeft: () => {},
    onSocketClosed: () => {},
    onAudioConnectFailed: () => {},
  });

  const attachCallSocket = useCallback((socket: WebSocket, gen: number) => {
    callWsRef.current = socket;
    socket.binaryType = 'arraybuffer';
    socket.onmessage = (ev: MessageEvent) => {
      if (wsGenRef.current !== gen || callWsRef.current !== socket) return;
      if (typeof ev.data === 'string') {
        let data: { type?: string; count?: number };
        try {
          data = JSON.parse(ev.data) as { type?: string; count?: number };
        } catch {
          return;
        }
        if (data.type === 'call-peers') {
          actionsRef.current.onPeers(typeof data.count === 'number' ? data.count : 0);
        } else if (data.type === 'call-peer-left') {
          actionsRef.current.onPeerLeft();
        }
        return;
      }
      // 바이너리 = 상대 PCM 청크 (16kHz · 16bit · mono)
      try {
        if (ev.data instanceof ArrayBuffer) {
          audioSinkRef.current?.(new Uint8Array(ev.data));
        } else if (ArrayBuffer.isView(ev.data)) {
          const view = ev.data as ArrayBufferView;
          audioSinkRef.current?.(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
        }
      } catch {
        // 재생 쪽 오류는 다음 조각으로 잇는다
      }
    };
    socket.onclose = () => {
      if (wsGenRef.current !== gen || callWsRef.current !== socket) return;
      callWsRef.current = null;
      actionsRef.current.onSocketClosed();
    };
    socket.onerror = () => {
      try {
        socket.close();
      } catch {
        // 무시
      }
    };
  }, []);

  /** 통화 오디오 채널을 연다 — 1회용 ws 티켓 → /api/call-ws (실패 시 workers.dev 예비 경로) */
  const openCallSocket = useCallback(
    async (callId: string) => {
      detachCallSocket();
      const gen = wsGenRef.current;
      const token = getStoredToken();
      if (!token) {
        actionsRef.current.onAudioConnectFailed();
        return;
      }
      let ticket = '';
      const nextTicket = async (): Promise<boolean> => {
        try {
          const res = await api.apiWsTicket(token);
          ticket = res.ticket;
          return true;
        } catch {
          return false;
        }
      };
      if (!(await nextTicket())) {
        if (wsGenRef.current === gen) actionsRef.current.onAudioConnectFailed();
        return;
      }
      const bases = api.apiCallWsEndpointBases();
      for (let i = 0; i < bases.length; i += 1) {
        if (wsGenRef.current !== gen) return;
        if (i > 0 && !(await nextTicket())) break;
        if (wsGenRef.current !== gen) return;
        const url = `${bases[i]}?ticket=${encodeURIComponent(ticket)}&callId=${encodeURIComponent(callId)}`;
        try {
          const socket = await new Promise<WebSocket>((resolve, reject) => {
            let s: WebSocket;
            try {
              s = new WebSocket(url);
            } catch (err) {
              reject(err);
              return;
            }
            try {
              s.binaryType = 'arraybuffer';
            } catch {
              // 무시
            }
            let settled = false;
            const finish = (ok: boolean, err?: unknown) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              if (ok) resolve(s);
              else reject(err);
            };
            const timer = setTimeout(() => finish(false, new Error('ws_ready_timeout')), 5000);
            s.onmessage = (ev) => {
              if (typeof ev.data !== 'string') return;
              try {
                const d = JSON.parse(ev.data) as { type?: string };
                if (d && d.type === 'ready') finish(true);
              } catch {
                // 무시
              }
            };
            s.onerror = () => finish(false, new Error('ws_error'));
            s.onclose = () => finish(false, new Error('ws_closed'));
          });
          if (wsGenRef.current !== gen) {
            try {
              socket.close();
            } catch {
              // 무시
            }
            return;
          }
          attachCallSocket(socket, gen);
          return;
        } catch {
          // 이 입구 실패 → 다음 입구를 새 티켓으로 시도
        }
      }
      if (wsGenRef.current === gen) actionsRef.current.onAudioConnectFailed();
    },
    [attachCallSocket, detachCallSocket],
  );

  /* ── 사용자에게 보여 줄 동작 ── */

  const startCall = useCallback(async (room: { id: string; peerName: string }) => {
    if (modeRef.current !== 'live') {
      notifyRef.current('통화는 실서버 로그인 후에 사용할 수 있어요.');
      return;
    }
    const cur = sessionRef.current;
    if (cur && isCallLivePhase(cur.phase)) {
      notifyRef.current(cur.phase === 'incoming' ? '받는 통화가 울리고 있어요.' : '이미 통화 중이에요.');
      return;
    }
    if (cur) return; // 끝난 통화 화면이 잠시 떠 있는 중
    const token = getStoredToken();
    if (!token) {
      notifyRef.current('로그인이 만료됐어요. 다시 로그인해 주세요.');
      return;
    }
    try {
      const res = await api.apiCallSignal(token, room.id, { action: 'invite' });
      if (sessionRef.current) return;
      resetAudioFlags();
      setSession({
        callId: res.call.id,
        roomId: room.id,
        peerName: room.peerName,
        phase: 'outgoing',
        isCaller: true,
        createdAt: res.call.createdAt,
      });
    } catch (err) {
      notifyRef.current(errorText(err, '통화를 걸지 못했어요.'));
    }
  }, [resetAudioFlags, setSession]);

  const cancelCall = useCallback(async (reason?: 'timeout') => {
    const cur = sessionRef.current;
    if (!cur || !cur.isCaller || cur.phase !== 'outgoing') return;
    applyEvent({ type: 'ended-local', text: reason === 'timeout' ? '응답이 없어요' : '통화를 취소했어요' });
    detachCallSocket();
    const token = getStoredToken();
    if (!token) return;
    try {
      await api.apiCallSignal(
        token,
        cur.roomId,
        reason === 'timeout' ? { action: 'cancel', callId: cur.callId, reason: 'timeout' } : { action: 'cancel', callId: cur.callId },
      );
      await refreshRoomRef.current(cur.roomId).catch(() => {});
    } catch {
      // 상대가 먼저 거절했거나 이미 끝난 경우 — 통화는 이미 화면에서 끝났다
    }
  }, [applyEvent, detachCallSocket]);

  const acceptCall = useCallback(async () => {
    const cur = sessionRef.current;
    if (!cur || cur.isCaller || cur.phase !== 'incoming') return;
    const token = getStoredToken();
    if (!token) {
      notifyRef.current('로그인이 만료됐어요. 다시 로그인해 주세요.');
      applyEvent({ type: 'ended-local', text: '로그인이 만료됐어요' });
      return;
    }
    try {
      const res = await api.apiCallSignal(token, cur.roomId, { action: 'accept', callId: cur.callId });
      if (!sessionRef.current || sessionRef.current.callId !== cur.callId) return;
      applyEvent({ type: 'accepted-local', at: res.call.acceptedAt ?? Date.now() });
      void openCallSocket(cur.callId);
    } catch (err) {
      const message = errorText(err, '이미 끝난 통화예요.');
      notifyRef.current(message);
      applyEvent({ type: 'ended-local', text: message });
    }
  }, [applyEvent, openCallSocket]);

  const rejectCall = useCallback(async () => {
    const cur = sessionRef.current;
    if (!cur || cur.phase !== 'incoming') return;
    applyEvent({ type: 'ended-local', text: '통화를 거절했어요' });
    const token = getStoredToken();
    if (!token) return;
    try {
      await api.apiCallSignal(token, cur.roomId, { action: 'reject', callId: cur.callId });
      await refreshRoomRef.current(cur.roomId).catch(() => {});
    } catch {
      // 이미 취소·만료된 통화 — 화면은 이미 끝났다
    }
  }, [applyEvent]);

  const endCall = useCallback(async () => {
    const cur = sessionRef.current;
    if (!cur) return;
    if (cur.phase === 'incoming') {
      void rejectCall();
      return;
    }
    if (cur.phase === 'outgoing') {
      void cancelCall();
      return;
    }
    if (cur.phase !== 'connecting' && cur.phase !== 'active') return;
    applyEvent({ type: 'ended-local' });
    detachCallSocket();
    setAudioConnectedState(false);
    const token = getStoredToken();
    if (!token) return;
    try {
      await api.apiCallSignal(token, cur.roomId, { action: 'end', callId: cur.callId });
      await refreshRoomRef.current(cur.roomId).catch(() => {});
    } catch {
      // 서버 기록 실패는 다음 조회에서 정리된다
    }
  }, [applyEvent, cancelCall, detachCallSocket, rejectCall]);

  const toggleMute = useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMutedState(next);
  }, []);

  const toggleSpeaker = useCallback(() => {
    const next = !speakerOnRef.current;
    speakerOnRef.current = next;
    setSpeakerOnState(next);
  }, []);

  const dismissEnded = useCallback(() => {
    const cur = sessionRef.current;
    if (cur && cur.phase !== 'ended') return;
    detachCallSocket();
    resetAudioFlags();
    setSession(null);
  }, [detachCallSocket, resetAudioFlags, setSession]);

  /** 방 화면에서 폴링 — 실시간 WS 가 끊겨 있던 사이 걸려온 벨을 따라잡는다 */
  const syncRoomCall = useCallback(async (roomId: string) => {
    if (modeRef.current !== 'live') return;
    if (sessionRef.current) return; // 통화 중이거나 끝난 화면이 떠 있으면 건드리지 않는다
    const token = getStoredToken();
    if (!token) return;
    try {
      const res = await api.apiCallState(token, roomId);
      const call = res.call;
      if (!call || call.status !== 'ringing' || call.direction !== 'incoming') return;
      if (sessionRef.current) return;
      resetAudioFlags();
      setSession({
        callId: call.id,
        roomId,
        peerName: call.callerName || '상대방',
        phase: 'incoming',
        isCaller: false,
        createdAt: call.createdAt,
      });
    } catch {
      // 조용히 넘긴다 (다음 폴링에 다시)
    }
  }, [resetAudioFlags, setSession]);

  /** 마이크 PCM(16kHz·16bit mono) → 통화 WebSocket 바이너리 프레임 */
  const sendPcm = useCallback((pcm: Uint8Array) => {
    if (mutedRef.current) return;
    const cur = sessionRef.current;
    if (!cur || cur.phase !== 'active') return;
    const ws = callWsRef.current;
    if (!ws || ws.readyState !== 1) return;
    try {
      // 정확히 이 조각만큼의 ArrayBuffer 로 복사해 보낸다 (뒤에 남은 버퍼까지 딸려 가지 않게)
      const frame = new ArrayBuffer(pcm.byteLength);
      new Uint8Array(frame).set(pcm);
      ws.send(frame);
    } catch {
      // 보내지 못한 조각은 다음 조각으로 이어 간다
    }
  }, []);

  /* ── 통화 WebSocket 이벤트 처리 ── */

  actionsRef.current.onPeers = (count: number) => {
    setAudioConnectedState(count >= 2);
    applyEvent({ type: 'peers', count });
  };

  actionsRef.current.onPeerLeft = () => {
    const cur = sessionRef.current;
    if (!cur || (cur.phase !== 'active' && cur.phase !== 'connecting')) return;
    applyEvent({ type: 'peer-left' });
    detachCallSocket();
    const token = getStoredToken();
    if (token) {
      void api
        .apiCallSignal(token, cur.roomId, { action: 'end', callId: cur.callId })
        .then(() => refreshRoomRef.current(cur.roomId).catch(() => {}))
        .catch(() => {});
    }
  };

  actionsRef.current.onSocketClosed = () => {
    const cur = sessionRef.current;
    if (!cur || (cur.phase !== 'active' && cur.phase !== 'connecting')) return;
    // 통화 오디오 채널이 예고 없이 끊겼다 → 통화 종료로 정리하고 서버 기록도 남긴다
    applyEvent({ type: 'peer-left' });
    setAudioConnectedState(false);
    const token = getStoredToken();
    if (token) {
      void api
        .apiCallSignal(token, cur.roomId, { action: 'end', callId: cur.callId })
        .then(() => refreshRoomRef.current(cur.roomId).catch(() => {}))
        .catch(() => {});
    }
  };

  actionsRef.current.onAudioConnectFailed = () => {
    const cur = sessionRef.current;
    if (!cur || cur.phase !== 'connecting') return;
    applyEvent({ type: 'ended-local', text: '통화를 연결하지 못했어요' });
    const token = getStoredToken();
    if (token) {
      void api
        .apiCallSignal(token, cur.roomId, { action: 'end', callId: cur.callId })
        .then(() => refreshRoomRef.current(cur.roomId).catch(() => {}))
        .catch(() => {});
    }
  };

  /* ── 사용자 실시간 WS 통화 신호 구독 ── */
  useEffect(() => {
    return subscribeCallSignal((signal: CallSignal) => {
      if (modeRef.current !== 'live') return;
      const cur = sessionRef.current;

      if (!cur || cur.callId !== signal.callId) {
        if (signal.action !== 'invite') return;
        if (cur && isCallLivePhase(cur.phase)) {
          // 다른 통화 중이거나 끝난 화면이 떠 있다 → 새 벨은 거절로 돌려보낸다 (부재중 카드가 남는다)
          if (cur.phase === 'incoming' || cur.phase === 'outgoing' || cur.phase === 'connecting' || cur.phase === 'active') {
            const token = getStoredToken();
            if (token) {
              void api
                .apiCallSignal(token, signal.roomId, { action: 'reject', callId: signal.callId })
                .then(() => refreshRoomRef.current(signal.roomId).catch(() => {}))
                .catch(() => {});
            }
          }
          return;
        }
        if (cur) return; // ended 화면이 잠시 떠 있는 중이면 무시 (자동으로 닫힌다)
        resetAudioFlags();
        const room = roomsRef.current.find((r) => r.id === signal.roomId);
        setSession({
          callId: signal.callId,
          roomId: signal.roomId,
          peerName: signal.fromName || room?.peerName || '상대방',
          phase: 'incoming',
          isCaller: false,
          createdAt: signal.createdAt ?? Date.now(),
        });
        void refreshRoomRef.current(signal.roomId).catch(() => {});
        return;
      }

      // 같은 통화의 신호
      if (signal.action === 'accept' && cur.isCaller && cur.phase === 'outgoing') {
        applyEvent({ type: 'signal', signal });
        void openCallSocket(signal.callId);
        return;
      }
      applyEvent({ type: 'signal', signal });
      if (signal.action === 'reject' || signal.action === 'cancel' || signal.action === 'end') {
        void refreshRoomRef.current(signal.roomId).catch(() => {});
      }
    });
  }, [applyEvent, openCallSocket, resetAudioFlags, setSession]);

  /* ── 벨 45초 시간 초과 → 발신자가 부재중으로 취소 ── */
  const activePhase = session?.phase ?? null;
  const activeCallId = session?.callId ?? null;
  useEffect(() => {
    if (activePhase !== 'outgoing' || !activeCallId) return;
    const timer = setTimeout(() => {
      const cur = sessionRef.current;
      if (cur && cur.callId === activeCallId && cur.phase === 'outgoing') {
        void cancelCall('timeout');
      }
    }, CALL_RING_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [activePhase, activeCallId, cancelCall]);

  /* ── 수락 뒤 오디오 채널이 이어지지 않으면 연결 실패로 마무리 (상대 앱이 제대로 못 붙은 경우) ── */
  useEffect(() => {
    if (activePhase !== 'connecting') return;
    const timer = setTimeout(() => {
      const cur = sessionRef.current;
      if (cur && cur.phase === 'connecting') actionsRef.current.onAudioConnectFailed();
    }, CALL_CONNECT_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [activePhase]);

  /* ── 통화가 끝나면 오디오 채널을 닫고 잠시 뒤 화면을 닫는다 ── */
  useEffect(() => {
    if (activePhase !== 'ended') return;
    detachCallSocket();
    setAudioConnectedState(false);
    const timer = setTimeout(() => {
      const cur = sessionRef.current;
      if (cur && cur.phase === 'ended') dismissEnded();
    }, CALL_ENDED_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [activePhase, detachCallSocket, dismissEnded]);

  /* ── 경과 시간 타이머 (통화 중 0.5초마다) ── */
  useEffect(() => {
    if (activePhase !== 'active') {
      setElapsedMs(0);
      return;
    }
    const tick = () => setElapsedMs(callElapsedMs(sessionRef.current, Date.now()));
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [activePhase]);

  /* ── 로그아웃·언마운트 정리 ── */
  useEffect(() => {
    if (mode !== 'live') {
      detachCallSocket();
      sessionRef.current = null;
      setSessionState(null);
    }
  }, [mode, detachCallSocket]);

  useEffect(() => {
    return () => {
      detachCallSocket();
    };
  }, [detachCallSocket]);

  const value = useMemo<CallContextValue>(
    () => ({
      session,
      muted,
      speakerOn,
      elapsedMs,
      audioConnected,
      audioNotice,
      startCall,
      acceptCall,
      rejectCall,
      cancelCall,
      endCall,
      toggleMute,
      toggleSpeaker,
      syncRoomCall,
      dismissEnded,
      sendPcm,
      registerAudioSink,
      setAudioNotice,
    }),
    [
      session,
      muted,
      speakerOn,
      elapsedMs,
      audioConnected,
      audioNotice,
      startCall,
      acceptCall,
      rejectCall,
      cancelCall,
      endCall,
      toggleMute,
      toggleSpeaker,
      syncRoomCall,
      dismissEnded,
      sendPcm,
      registerAudioSink,
      setAudioNotice,
    ],
  );

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}
