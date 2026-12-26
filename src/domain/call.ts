/**
 * 라임(LAIM) 앱 내 1:1 음성 통화 — 순수 로직 (React Native · Expo 의존 없음 → node 테스트)
 *
 *  · 신호(CallSignal): 서버가 기존 사용자 실시간 WebSocket(`type:'call'`) · Expo 푸시(`data.type='call'`)로 보내는 이벤트
 *      invite → 상대가 accept/reject · 발신자 cancel · 양쪽 end
 *  · 상태 전이(reduceCallSession): outgoing → connecting → active → ended
 *                                   incoming → (수락) connecting → active → ended
 *  · 오디오: 16kHz · 16bit · mono PCM (양방향 100ms 청크)
 *      보낼 때: expo-audio AudioStream 버퍼 → streamBufferToPcm16 → 통화 WebSocket 바이너리 프레임(100ms = 3200바이트)
 *      받을 때: PcmChunkBuffer 에 모아 첫 조각 200ms · 이후 300ms 마다 WAV 로 감싸 AudioPlaylist 로 이어 재생
 *  · 통화 기록 카드 문구(서버 laim-web functions/_lib/calls.ts 와 같아야 한다):
 *      "📞 통화 2분 30초" · "📞 통화 거절" · "📞 부재중 통화"
 */

import {
  buildPcmWavBytes,
  downmixToMono,
  int16ToPcmBytes,
  pcmBytesToInt16,
  resampleMonoInt16,
} from './geminiLive.ts';

/* ─────────────────────────── 상수 ─────────────────────────── */

export const CALL_AUDIO_RATE = 16000;
export const CALL_AUDIO_CHANNELS = 1;
/** 마이크 버퍼(보통 100ms)를 그대로 보낸다 — 16kHz·16bit mono 100ms = 3200바이트 */
export const CALL_SEND_CHUNK_MS = 100;
/** 받은 PCM → 재생 조각: 첫 조각은 빨리 시작(200ms), 그 뒤 300ms 씩 */
export const CALL_PLAY_FIRST_CHUNK_MS = 200;
export const CALL_PLAY_CHUNK_MS = 300;
/** 재생 대기 버퍼 상한 — 넘으면 오래된 오디오부터 버려 지연을 따라잡는다 */
export const CALL_JITTER_MAX_MS = 1500;
/** 재생 큐에 미리 쌓아 둘 최대 조각 수 — 넘으면 새 오디오를 버린다 */
export const CALL_MAX_QUEUED_CHUNKS = 5;
/** 벨이 울리는 최대 시간 — 넘으면 발신자가 취소(부재중 처리) */
export const CALL_RING_TIMEOUT_MS = 45_000;
/** 수락 뒤 오디오 채널이 서로 이어지기를 기다리는 최대 시간 — 넘으면 연결 실패로 마무리 */
export const CALL_CONNECT_TIMEOUT_MS = 15_000;
/** 통화가 끝난 화면을 자동으로 닫는 시간 */
export const CALL_ENDED_DISMISS_MS = 1600;

export const CALL_ID_PATTERN = /^call_[A-Za-z0-9_-]{8,64}$/;
export const CALL_ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{3,80}$/;

/** 채팅에 남는 시스템 카드 문구 (서버 calls.ts 와 동일) */
export const CALL_SYSTEM_REJECTED = '📞 통화 거절';
export const CALL_SYSTEM_MISSED = '📞 부재중 통화';

export function callSystemEndedText(durationMs: number): string {
  return `📞 통화 ${formatCallDuration(durationMs)}`;
}

/* ─────────────────────────── 타입 ─────────────────────────── */

export type CallAction = 'invite' | 'accept' | 'reject' | 'cancel' | 'end';

/** 서버 실시간 WS · 푸시 data 로 오는 통화 신호 */
export interface CallSignal {
  type: 'call';
  action: CallAction;
  callId: string;
  roomId: string;
  /** invite 일 때 발신자 이름 */
  fromName?: string;
  createdAt?: number;
  acceptedAt?: number;
  durationMs?: number;
  reason?: string;
}

export type CallServerStatus = 'ringing' | 'active' | 'rejected' | 'canceled' | 'ended' | 'missed';

/** GET/POST /api/rooms/:roomId/call 응답의 통화 DTO */
export interface CallServerDto {
  id: string;
  roomId: string;
  callerId: string;
  calleeId: string;
  callerName: string;
  calleeName: string;
  /** 요청한 사람(viewer) 관점 — incoming 이면 내가 받는 전화 */
  direction: 'incoming' | 'outgoing';
  status: CallServerStatus;
  createdAt: number;
  acceptedAt: number | null;
  endedAt: number | null;
  durationMs: number | null;
}

/* ─────────────────────────── 표시 형식 ─────────────────────────── */

/** 통화 화면 경과 시간 — "00:05" · "01:02" · 한 시간 넘으면 "1:02:03" */
export function formatCallClock(ms: number): string {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** 통화 기록 문구 — "2분 30초" · "45초" · "1시간 2분" (1초 미만이지만 0보다 크면 "1초") */
export function formatCallDuration(ms: number): string {
  const safe = Number.isFinite(ms) && ms > 0 ? ms : 0;
  let totalSec = Math.floor(safe / 1000);
  if (safe > 0 && totalSec === 0) totalSec = 1;
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return m > 0 ? `${h}시간 ${m}분` : `${h}시간`;
  if (m > 0) return s > 0 ? `${m}분 ${s}초` : `${m}분`;
  return `${s}초`;
}

/* ─────────────────────────── 신호 파서 ─────────────────────────── */

/** 서버가 보낸 실시간 WS 메시지 중 통화 신호만 골라 검증한다 */
export function parseCallSignal(raw: unknown): CallSignal | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.type !== 'call') return null;
  const action = typeof r.action === 'string' ? r.action : '';
  if (action !== 'invite' && action !== 'accept' && action !== 'reject' && action !== 'cancel' && action !== 'end') {
    return null;
  }
  const callId = typeof r.callId === 'string' ? r.callId : '';
  if (!CALL_ID_PATTERN.test(callId)) return null;
  const roomId = typeof r.roomId === 'string' ? r.roomId : '';
  if (!CALL_ROOM_ID_PATTERN.test(roomId)) return null;
  const sig: CallSignal = { type: 'call', action, callId, roomId };
  if (typeof r.fromName === 'string' && r.fromName.trim()) sig.fromName = r.fromName.trim().slice(0, 40);
  if (typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) && r.createdAt >= 0) sig.createdAt = r.createdAt;
  if (typeof r.acceptedAt === 'number' && Number.isFinite(r.acceptedAt) && r.acceptedAt >= 0) {
    sig.acceptedAt = r.acceptedAt;
  }
  if (typeof r.durationMs === 'number' && Number.isFinite(r.durationMs) && r.durationMs >= 0) {
    sig.durationMs = r.durationMs;
  }
  if (typeof r.reason === 'string' && r.reason) sig.reason = r.reason.slice(0, 40);
  return sig;
}

/* ─────────────────────────── 상태 전이 ─────────────────────────── */

export type CallPhase = 'outgoing' | 'incoming' | 'connecting' | 'active' | 'ended';

export interface CallSessionState {
  callId: string;
  roomId: string;
  peerName: string;
  phase: CallPhase;
  /** 내가 건 통화면 true, 받는 통화면 false */
  isCaller: boolean;
  createdAt: number;
  acceptedAt?: number;
  endedAt?: number;
  /** 종료 화면에 보여 줄 한 줄 */
  endText?: string;
}

export type CallSessionEvent =
  | { type: 'signal'; signal: CallSignal }
  /** 내가 받기 버튼을 눌렀을 때 (수신자 쪽) */
  | { type: 'accepted-local'; at?: number }
  /** 통화 오디오 WebSocket 에 연결된 참여자 수 */
  | { type: 'peers'; count: number }
  /** 상대 통화 WebSocket 이 끊겼을 때 */
  | { type: 'peer-left' }
  /** 내가 종료·거절·취소를 눌렀을 때 */
  | { type: 'ended-local'; at?: number; text?: string };

export function endTextForDuration(durationMs: number): string {
  return `통화가 끝났어요 · ${formatCallDuration(durationMs)}`;
}

/** 통화가 아직 살아 있는 단계인지 (새 통화를 막을 때 쓴다) */
export function isCallLivePhase(phase: CallPhase): boolean {
  return phase === 'outgoing' || phase === 'incoming' || phase === 'connecting' || phase === 'active';
}

/** 통화 경과 시간(ms) — 수락된 시각부터, 끝났으면 종료 시각까지 */
export function callElapsedMs(state: CallSessionState | null, now: number): number {
  if (!state || !state.acceptedAt) return 0;
  const end = state.endedAt ?? now;
  return Math.max(0, end - state.acceptedAt);
}

/**
 * 통화 세션 상태 전이 — 순수 함수.
 *  · 다른 통화(callId)의 신호는 무시한다
 *  · 이미 ended 면 어떤 신호도 다시 바꾸지 않는다
 */
export function reduceCallSession(
  state: CallSessionState,
  event: CallSessionEvent,
  now: number = Date.now(),
): CallSessionState {
  if (!state) return state;
  if (state.phase === 'ended' && event.type !== 'ended-local') return state;

  switch (event.type) {
    case 'signal': {
      const sig = event.signal;
      if (sig.callId !== state.callId) return state;
      switch (sig.action) {
        case 'accept':
          if (state.isCaller && state.phase === 'outgoing') {
            return { ...state, phase: 'connecting', acceptedAt: sig.acceptedAt ?? now };
          }
          return state;
        case 'reject':
          if (state.isCaller && state.phase === 'outgoing') {
            return { ...state, phase: 'ended', endedAt: now, endText: '상대가 통화를 거절했어요' };
          }
          return state;
        case 'cancel':
          if (!state.isCaller && state.phase === 'incoming') {
            return { ...state, phase: 'ended', endedAt: now, endText: '상대가 통화를 취소했어요' };
          }
          return state;
        case 'end': {
          if (state.phase === 'incoming') {
            return { ...state, phase: 'ended', endedAt: now, endText: endTextForDuration(sig.durationMs ?? 0) };
          }
          const next = { ...state, acceptedAt: state.acceptedAt ?? now, endedAt: now };
          const duration = sig.durationMs ?? callElapsedMs(next, now);
          return { ...next, phase: 'ended', endText: endTextForDuration(duration) };
        }
        default:
          return state;
      }
    }
    case 'accepted-local':
      if (!state.isCaller && state.phase === 'incoming') {
        return { ...state, phase: 'connecting', acceptedAt: event.at ?? now };
      }
      return state;
    case 'peers':
      if (state.phase === 'connecting' && event.count >= 2) {
        return { ...state, phase: 'active', acceptedAt: state.acceptedAt ?? now };
      }
      return state;
    case 'peer-left': {
      if (state.phase === 'active' || state.phase === 'connecting') {
        return { ...state, phase: 'ended', endedAt: now, endText: endTextForDuration(callElapsedMs(state, now)) };
      }
      return state;
    }
    case 'ended-local': {
      const endedAt = event.at ?? now;
      return {
        ...state,
        phase: 'ended',
        endedAt,
        endText: event.text ?? endTextForDuration(callElapsedMs({ ...state, endedAt }, endedAt)),
      };
    }
    default:
      return state;
  }
}

/* ─────────────────────────── 오디오 변환 ─────────────────────────── */

/** ms → 16kHz·16bit mono PCM 바이트 수 */
export function callPcmBytesForMs(ms: number): number {
  if (!(ms > 0)) return 0;
  return Math.round((ms / 1000) * CALL_AUDIO_RATE * CALL_AUDIO_CHANNELS * 2);
}

/**
 * expo-audio AudioStream 버퍼(ArrayBuffer · 실제 샘플레이트/채널은 기기에 따라 다름) →
 * 통화 규격(16kHz · 16bit mono little-endian) PCM 바이트.
 *  · pcmChunkFromStream(geminiLive) 과 같은 변환을 base64 없이 한다(통화는 WebSocket 바이너리로 그대로 보낸다)
 */
export function streamBufferToPcm16(
  data: ArrayBuffer | ArrayBufferView,
  sampleRate: number,
  channels: number = CALL_AUDIO_CHANNELS,
  targetRate: number = CALL_AUDIO_RATE,
): Uint8Array | null {
  const bytes =
    data instanceof Uint8Array
      ? data
      : ArrayBuffer.isView(data)
        ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
        : new Uint8Array(data as ArrayBuffer);
  let samples = pcmBytesToInt16(bytes);
  if (samples.length === 0) return null;
  if (channels > 1) samples = downmixToMono(samples, channels);
  if (samples.length === 0) return null;
  const from = sampleRate > 0 ? Math.round(sampleRate) : Math.round(targetRate);
  const target = Math.round(targetRate);
  if (from !== target) samples = resampleMonoInt16(samples, from, target);
  if (samples.length === 0) return null;
  return int16ToPcmBytes(samples);
}

/** 통화 PCM(16kHz·16bit mono) → expo-audio AudioPlaylist 로 재생할 WAV 바이트 */
export function buildCallWavBytes(pcm: Uint8Array): Uint8Array {
  return buildPcmWavBytes(pcm, CALL_AUDIO_RATE, CALL_AUDIO_CHANNELS);
}

/**
 * 받은 PCM 조각을 모아 재생 단위로 잘라 주는 버퍼 (순수 클래스).
 *  · take(bytes) 는 정확히 그만큼(짝수로 내림) 꺼낸다 — 모자라면 null
 *  · dropOldest(maxBytes) 는 지연이 쌓였을 때 오래된 오디오부터 버린다
 */
export class PcmChunkBuffer {
  private chunks: Uint8Array[] = [];
  private total = 0;

  get byteLength(): number {
    return this.total;
  }

  push(data: ArrayBuffer | ArrayBufferView | Uint8Array): void {
    let bytes: Uint8Array;
    if (data instanceof Uint8Array) bytes = data;
    else if (ArrayBuffer.isView(data)) bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    else bytes = new Uint8Array(data);
    const even = bytes.length - (bytes.length % 2);
    if (even <= 0) return;
    this.chunks.push(even === bytes.length ? bytes : bytes.subarray(0, even));
    this.total += even;
  }

  take(targetBytes: number): Uint8Array | null {
    const need = Math.floor(targetBytes / 2) * 2;
    if (need <= 0 || this.total < need) return null;
    const out = new Uint8Array(need);
    let written = 0;
    while (written < need) {
      const head = this.chunks[0];
      const remain = need - written;
      if (head.length <= remain) {
        out.set(head, written);
        written += head.length;
        this.chunks.shift();
      } else {
        out.set(head.subarray(0, remain), written);
        this.chunks[0] = head.subarray(remain);
        written += remain;
      }
    }
    this.total -= need;
    return out;
  }

  /** 맨 앞(오래된) 오디오를 maxBytes 이하가 될 때까지 버린다 — 반환값: 버린 바이트 수 */
  dropOldest(maxBytes: number): number {
    let dropped = 0;
    while (this.total > maxBytes && this.chunks.length > 0) {
      const head = this.chunks[0];
      const excess = this.total - maxBytes;
      if (head.length <= excess) {
        this.chunks.shift();
        this.total -= head.length;
        dropped += head.length;
      } else {
        this.chunks[0] = head.subarray(excess);
        this.total -= excess;
        dropped += excess;
      }
    }
    return dropped;
  }

  clear(): void {
    this.chunks = [];
    this.total = 0;
  }
}
