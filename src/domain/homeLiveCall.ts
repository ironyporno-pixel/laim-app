/**
 * 홈 AI 비서 실시간 음성 통화 — 순수 상태 기계 · 레벨 계산 (React Native 의존 없음 → node 테스트)
 *
 *  홈 AI 시트(HomeCommandSheet)의 전화 버튼 → POST /api/home/live-token → Gemini Live 1 WebSocket(음성만).
 *  이 파일은 화면과 오디오 배관(useHomeLiveCall 훅)이 같이 쓰는 '순수' 부분만 담는다:
 *
 *   1) callState: 'idle' | 'connecting' | 'listening' | 'speaking' | 'error' — nextHomeCallState(state, event)
 *   2) 상태 문구: '연결 중…' · '듣고 있어요' · '말하는 중' · '연결이 끊겼어요'
 *   3) 오브 레벨: PCM16 RMS → 0~1 (마이크 소리 = 듣는 중 · AI 출력 소리 = 말하는 중)
 *      · 홈 검색 받아쓰기(voiceMeter.ts)와 같은 dBFS 정규화 · 비대칭 스무딩을 그대로 쓴다
 *   4) 토큰 오류 → 통화 화면에 바로 띄우는 한국어 안내 문구
 */

import { formatCallClock } from './call.ts';
import { hasMetering, normalizeMeteringDb, smoothVoiceLevel, VOICE_POLL_MS } from './voiceMeter.ts';

/* ─────────────────────────── 상태 ─────────────────────────── */

export type HomeCallState = 'idle' | 'connecting' | 'listening' | 'speaking' | 'error';

export type HomeCallEvent =
  /** 전화 버튼 → 토큰 · WebSocket 연결 시작 */
  | 'connect'
  /** setupComplete — 이제부터 듣는다 */
  | 'connected'
  /** AI 오디오(또는 AI 자막)가 오기 시작 — 반이중이라 마이크를 잠시 멈춘다 */
  | 'ai_start'
  /** AI 가 이번 턴을 마쳤다(재생 끝) → 다시 듣는다 */
  | 'ai_done'
  /** 서버 interrupted — 하던 말을 멈추고 다시 듣는다 */
  | 'interrupted'
  /** 연결 실패 · 권한 거부 · 서버 오류 */
  | 'fail'
  /** 사용자가 통화 종료(빨간 버튼) 또는 시트 닫힘 */
  | 'hangup';

/** 상태 기계 — 잘못된 전이는 무시하고 현재 상태를 그대로 둔다 */
export function nextHomeCallState(state: HomeCallState, event: HomeCallEvent): HomeCallState {
  switch (event) {
    case 'connect':
      return state === 'connecting' ? state : 'connecting';
    case 'connected':
      return state === 'connecting' ? 'listening' : state;
    case 'ai_start':
      return state === 'listening' ? 'speaking' : state === 'speaking' ? 'speaking' : state;
    case 'ai_done':
    case 'interrupted':
      return state === 'speaking' ? 'listening' : state;
    case 'fail':
      return state === 'idle' ? state : 'error';
    case 'hangup':
      return 'idle';
    default:
      return state;
  }
}

/** 통화 중인가 (연결 중 · 듣는 중 · 말하는 중) — 입력줄 대신 통화 조작줄을 보여 준다 */
export function isHomeCallLive(state: HomeCallState): boolean {
  return state === 'connecting' || state === 'listening' || state === 'speaking';
}

/**
 * AI 비서 목소리 고르기 잠금 — 통화 상태가 idle 이 아니면(연결 중 · 듣는 중 · 말하는 중 · 오류)
 * 목소리를 바꿀 수 없다. 고른 목소리는 토큰에 잠겨 그 통화가 끝난 뒤 다음 통화부터 적용된다.
 */
export function isHomeVoicePickerLocked(state: HomeCallState): boolean {
  return state !== 'idle';
}

/** 오브 옆 상태 알약 문구 */
export function homeCallStatusLabel(state: HomeCallState): string {
  switch (state) {
    case 'connecting':
      return '연결 중…';
    case 'listening':
      return '듣고 있어요';
    case 'speaking':
      return '말하는 중';
    case 'error':
      return '연결이 끊겼어요';
    default:
      return '';
  }
}

/** 통화 조작줄 가운데 한 줄 안내 */
export function homeCallStatusHint(state: HomeCallState, muted: boolean): string {
  switch (state) {
    case 'connecting':
      return 'AI 비서와 연결하고 있어요';
    case 'listening':
      return muted ? '마이크가 꺼져 있어요' : '편하게 말을 걸어 보세요';
    case 'speaking':
      return 'AI 비서가 말하고 있어요';
    case 'error':
      return '통화를 다시 눌러 보세요';
    default:
      return '';
  }
}

/** 경과 시간 — 통화 화면 형식 "00:05" (call.ts 와 같은 규칙) */
export function homeCallClock(elapsedMs: number): string {
  return formatCallClock(elapsedMs);
}

/* ─────────────────────────── 오브 레벨 (PCM16 RMS → 0~1) ─────────────────────────── */

function clampLevel(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

/**
 * little-endian PCM16 바이트의 RMS (0~32768)
 *  · 홀수 꼬리 바이트는 무시 · 빈 버퍼는 0
 */
export function pcm16Rms(bytes: Uint8Array | ArrayBuffer | null | undefined): number {
  if (!bytes) return 0;
  const src = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const count = Math.floor(src.length / 2);
  if (count <= 0) return 0;
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const lo = src[i * 2];
    const hi = src[i * 2 + 1];
    const raw = lo | (hi << 8);
    const v = raw >= 0x8000 ? raw - 0x10000 : raw;
    sum += v * v;
  }
  return Math.sqrt(sum / count);
}

/**
 * PCM16 RMS(0~32768) → 말소리 레벨 0~1
 *  · 20·log10(rms / 32768) dBFS → voiceMeter.normalizeMeteringDb (-50 dBFS = 0 · -6 dBFS = 1)
 *  · 무음 · NaN · 0 이하는 0
 */
export function pcmLevelFromRms(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0) return 0;
  const dbfs = 20 * Math.log10(Math.min(rms, 32768) / 32768);
  return normalizeMeteringDb(dbfs);
}

/** 음성 통화 중 오브가 따라갈 목표 레벨 — 듣는 중에는 내 목소리, 말하는 중에는 AI 목소리 크기 */
export function homeCallTargetLevel(state: HomeCallState, micLevel: number, aiLevel: number): number {
  if (state === 'listening') return clampLevel(micLevel);
  if (state === 'speaking') return clampLevel(aiLevel);
  return 0;
}

/** 직전 레벨(prev)에서 목표 레벨로 dtMs 동안 비대칭 스무딩 (voiceMeter.smoothVoiceLevel 그대로) */
export function smoothHomeCallLevel(prev: number | null | undefined, target: number | null | undefined, dtMs: number = VOICE_POLL_MS): number {
  return smoothVoiceLevel(hasMetering(prev) ? prev : 0, hasMetering(target) ? target : 0, dtMs);
}

/** AI 오디오 조각(base64 PCM16) → 레벨 0~1 (조각마다 도착하는 실제 출력 파형 크기) */
export function aiAudioLevelFromPcm(bytes: Uint8Array | ArrayBuffer | null | undefined): number {
  return pcmLevelFromRms(pcm16Rms(bytes));
}

/* ─────────────────────────── 토큰 오류 문구 ─────────────────────────── */

/** POST /api/home/live-token 실패(HTTP 상태 · 서버 code) → 통화 화면에 띄우는 짧은 한국어 안내 */
export function homeLiveTokenErrorMessage(status: number, code?: string, serverMessage?: string): string {
  if (status === 400) return '통화 연결 정보를 읽지 못했어요. 다시 시도해 주세요.';
  if (status === 405) return '통화 연결 요청 형식이 맞지 않았어요. 잠시 후 다시 시도해 주세요.';
  if (status === 413) return '요청 내용이 너무 커요. 조금 줄여서 다시 시도해 주세요.';
  if (status === 429) return '통화 연결 요청이 너무 잦아요. 10분쯤 뒤에 다시 시도해 주세요.';
  if (status === 503) return 'AI 통화가 아직 준비 중이에요. 잠시 후 다시 시도해 주세요.';
  if (status === 502) {
    switch (code) {
      case 'gemini_timeout':
        return '통화 연결 준비가 시간 안에 끝나지 않았어요. 잠시 후 다시 시도해 주세요.';
      case 'gemini_unreachable':
        return 'AI 통화 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.';
      case 'gemini_invalid_response':
        return '통화 응답을 해석하지 못했어요. 다시 시도해 주세요.';
      case 'gemini_failed':
      default:
        return '통화 연결 토큰을 발급하지 못했어요. 잠시 후 다시 시도해 주세요.';
    }
  }
  if (status === 0) {
    if (code === 'timeout') return '통화 연결 요청이 20초 안에 끝나지 않았어요. 인터넷 연결을 확인하고 다시 시도해 주세요.';
    return '서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.';
  }
  const server = (serverMessage ?? '').trim();
  if (server && status >= 400 && status < 500) return server;
  return `통화 연결에 실패했어요 (${status}). 잠시 후 다시 시도해 주세요.`;
}

/* ─────────────────────────── 통화 중 화면 문구 ─────────────────────────── */

/** 통화가 연결되자마자 AI 가 먼저 건네는 인사 — 첫 마디가 바로 들려 통화가 됐다는 걸 알게 한다 */
export const HOME_CALL_OPENING_TEXT =
  '전화가 연결됐어요. 상냥하고 친근하게 웃는 톤으로 다음 문장 그대로 짧게 인사하며 시작하세요: "안녕하세요. 현장 비서 미스리예요. 오늘은 어떤 거 도와드릴까요?"';

/** setupComplete 뒤 AI 인사를 보내기까지의 여유 (ms) — 사용자가 먼저 말을 걸면 인사는 거둔다 */
export const HOME_CALL_OPENING_DELAY_MS = 500;

/** 통화가 실패했을 때 기본 문구 */
export const HOME_CALL_FAILED_MESSAGE = '통화가 끊겼어요. 전화 버튼을 눌러 다시 연결해 주세요.';
export const HOME_CALL_MIC_DENIED_MESSAGE = '통화를 하려면 마이크 권한이 필요해요. 설정에서 라임의 마이크를 허용해 주세요.';
export const HOME_CALL_WEB_MESSAGE = '실시간 AI 통화는 라임 앱(아이폰)에서 쓸 수 있어요.';
