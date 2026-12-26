/**
 * 매핑 Gemini Live 양방향 음성 + 카메라 코칭 — 순수 프로토콜 · 상태 헬퍼
 *
 * React Native · Expo 의존이 없다(화면 GeminiLiveCoachModal.tsx 와 테스트 tests/geminiLive.test.mjs 가 그대로 쓴다).
 *
 *  1. 64비트 없이 쓰는 base64 인코더·디코더 (Hermes·Node 공용)
 *  2. PCM(16-bit mono) → WAV(44바이트 헤더) — Gemini 가 보내는 `audio/pcm;rate=24000` 조각을
 *     expo-audio 가 재생할 수 있는 WAV 파일로 감싼다 (`buildPcmWavBase64`)
 *  3. Gemini Live WebSocket 메시지 빌더
 *       · setup {}          → setupComplete (모델·한국어 지시문·AUDIO 응답은 서버 토큰에 잠겨 있다)
 *       · realtimeInput.video  { data, mimeType: 'image/jpeg' }  → 카메라 프레임
 *       · realtimeInput.audio  { data, mimeType: 'audio/pcm;rate=16000' } → 마이크 실시간 PCM(16kHz·16bit mono)
 *       · clientContent.turns  → 글 질문(빠른 질문 칩 · 입력창 · 첫 인사)
 *  3-1. 마이크 버퍼(실제 샘플레이트·채널은 하드웨어에 따라 다르다) → 16kHz mono PCM16 청크
 *       (`pcmChunkFromStream` · 채널 평균 다운믹스 · 정수배 데시메이션/선형 보간 리샘플 · RMS 말 감지)
 *  4. 서버 메시지 파서 (`parseLiveServerMessage`) — setupComplete · audio · text ·
 *     output/inputTranscription · interrupted · generationComplete · turnComplete · goAway · error
 *  5. 재생 조각 판단(`shouldStartSegment` · 첫 800ms · 다음 600ms) · 자막 누적(`appendCaption`) · 상태 배지 문구
 *
 *  ※ 응답 오디오 재생(2026-12-26): 한 응답(turn)의 조각들을 expo-audio `AudioPlaylist`(AVQueuePlayer) 하나에
 *     `add({uri})` 로 이어 붙여 끊김 없이 재생한다. 예전처럼 조각마다 `createAudioPlayer` 를 새로 만들어
 *     전환하던 방식이 250ms 마다 끊기던 원인이었다 (그 경로는 AudioPlaylist 를 못 쓸 때의 폴백으로만 남김).
 *
 *  ※ 화면 인식 개선(2026-12-26):
 *    · 프레임 1280px · JPEG 0.55 · 1.2초 간격(최대 1 FPS 안) · realtimeInput.video 에 mediaResolution HIGH — 실측: 시각 토큰 271 → 545
 *    · 글 질문(질문 칩·입력창·첫 인사)은 최신 프레임을 같은 clientContent 턴에 inlineData 사진으로 붙인다 —
 *      실측: realtimeInput.video 프레임은 바로 뒤 clientContent 질문 턴에 붙지 않았는데(질문만 보내면 시각 토큰 0),
 *      inlineData 로 붙이면 질문과 함께 그대로 보인다(1064토큰). 앞에는 화면 확인 지침(LIVE_SCREEN_LOOK_NOTE)을 보탠다.
 *    · 마이크 RMS 로 말의 시작·끝을 감지해 그 순간 최신 카메라 프레임 한 장을 바로 보낸다(stepLiveSpeechGate).
 *
 *  ※ 실제 프로토콜은 2026-12-26 라이브 토큰으로 실측 확인했다:
 *     setupComplete {} → realtimeInput.video(image/jpeg) 수신 → clientContent 글 질문 →
 *     serverContent.outputTranscription.text 조각 + modelTurn.parts[].inlineData(audio/pcm;rate=24000) →
 *     generationComplete → turnComplete. realtimeInput.audio(audio/pcm;rate=16000) 도 오류 없이 수용된다.
 *
 *  ※ 실시간 마이크는 반이중이다: expo-audio iOS AudioStream.start() 가 AVAudioSession 을 .record 로 잡아
 *     그동안 스피커 재생이 묻힌다(node_modules/expo-audio/ios/AudioStream.swift). 그래서 AI 가 말하기 시작하면
 *     마이크 스트림을 멈추고(.playback 으로 전환) 재생이 끝나면 LIVE_MIC_RESUME_DELAY_MS 뒤에 다시 켠다.
 */

import { MappingDiagnoseError, buildLiveWebSocketUrl, type MappingLiveToken } from './projectionMapping.ts';

/* ─────────────────────────── 상수 ─────────────────────────── */

/**
 * 카메라 프레임 전송 간격 (ms) — Gemini Live 영상 입력은 최대 1 FPS 다 (1200ms = 0.83 FPS).
 *  · 캡처에 걸린 시간을 빼고 다음 주기를 잡아 「시작 간격」이 이 값에 가깝게 유지한다 (`liveFrameNextDelayMs`).
 *  · 2026-12-26 상향: 1800 → 1200 (화면이 바뀐 뒤 모델이 새 화면을 보기까지 최대 1.8초 → 1.2초)
 */
export const LIVE_FRAME_INTERVAL_MS = 1200;
/**
 * 프레임 긴 변 최대 px · JPEG 품질 — 2026-12-26 상향: 960px·0.35 → 1280px·0.55
 *  · 작은 어긋남(1~2px)·겹침 구간의 밝기/색 차이·번짐이 뭉개지지 않게 (예전 960px·0.35 는 작고 흐려 「화면을 잘 인식 못 한다」는 원인)
 *  · 사진 한 장 ~50~250KB (base64 ~65~340k자) · 1.2초마다 = 평균 0.4~2.3 Mbps → 10분에 약 30~170MB
 */
export const LIVE_FRAME_MAX_SIDE = 1280;
export const LIVE_FRAME_QUALITY = 0.55;
/**
 * 리사이즈 전 카메라 원본 촬영 JPEG 품질 — 최종 전송 품질(LIVE_FRAME_QUALITY)보다 높게 찍어
 * 줄이고 다시 압축할 때 디테일이 덜 뭉개지게 한다 (보내는 건 리사이즈된 프레임 뿐)
 */
export const LIVE_FRAME_CAPTURE_QUALITY = 0.8;
/**
 * 전송 프레임 한 장의 base64 문자 수 상한 (700,000자 ≈ 512KB JPEG) — 넘으면 compressPhotoForDiagnose 가
 * 품질을 낮춰 다시 압축한다. WebSocket 메시지 한 개가 ~700KB 를 넘지 않게 하는 안전선이다.
 */
export const LIVE_FRAME_MAX_BASE64_CHARS = 700_000;
/** 영상 프레임 두 장 사이 최소 간격 (ms) — Gemini Live 1 FPS 한도 보호 (말 시작·끝의 즉시 프레임과 주기 프레임이 겹쳐도 1초에 한 장을 넘지 않게) */
export const LIVE_FRAME_MIN_GAP_MS = 900;
/** 방금 찍은 프레임이 이보다 최근이면 다시 찍지 않고 재사용한다 (ms) */
export const LIVE_FRAME_REUSE_MAX_AGE_MS = 800;
/**
 * Gemini Live 비디오 프레임의 mediaResolution — 기본(지정 안 함)은 프레임당 시각 토큰이 적어 작은 디테일이 뭉개진다.
 *  · 2026-12-26 실측(잠긴 토큰으로 realtimeInput.video + realtimeInput.text 질문): 똑같은 1280px 프레임이
 *    지정 안 함 271토큰 → HIGH 545토큰으로 2배 자세히 처리됐다. 형식은 `{ level: 'MEDIA_RESOLUTION_HIGH' }`.
 *  · 글 질문 턴에 사진을 inlineData 로 붙일 때는 이미지 기본 해상도(1064토큰)로 처리된다.
 */
export const LIVE_VIDEO_MEDIA_RESOLUTION = { level: 'MEDIA_RESOLUTION_HIGH' } as const;
/**
 * 말을 마친 걸로 보기까지의 조용한 시간 (ms) — 말이 끝나고 이만큼 조용하면
 * 「지금 화면」 한 장을 바로 보내, 서버가 답을 만들기 전에 최신 프레임이 도착하게 한다.
 */
export const LIVE_SPEECH_END_SILENCE_MS = 400;

/** 실시간 PCM 입력 규격 — expo-audio AudioStream(16kHz · int16 · mono) → realtimeInput.audio */
export const LIVE_AUDIO_INPUT_RATE = 16000;
export const LIVE_AUDIO_OUTPUT_RATE = 24000;
export const LIVE_AUDIO_CHANNELS = 1;
export const LIVE_AUDIO_INPUT_MIME = 'audio/pcm;rate=16000';
export const LIVE_AUDIO_OUTPUT_MIME = 'audio/pcm;rate=24000';

/**
 * 응답 오디오 재생 조각 문턱 (ms) — 한 응답을 하나의 재생 큐(AVQueuePlayer · AudioPlaylist)에 이어 붙여 재생하므로
 * 조각 사이 전환은 네이티브 큐가 맡는다. 첫 조각은 800ms 로 빨리 시작하고, 그 뒤로는 600ms 쌓일 때마다 큐에 이어 붙인다.
 *  · Gemini Live 응답 오디오는 실시간과 거의 같은 속도(약 1.0~1.05배)로, 0~555ms 간격의 들쭉날쭉한 조각(40~560ms)으로 온다
 *    (2026-12-26 실측: 15초 응답 = 54조각 · 14.86초 분량). 그래서 첫 조각 뒤에 1.5~2.5초를 더 기다리면 재생이 먼저
 *    바닥나 오히려 끊긴다 — 큐가 바닥나면 문턱을 기다리지 않고 남은 오디오를 바로 이어 붙인다 (`forceFlush`).
 */
export const LIVE_PLAY_FIRST_SEGMENT_MS = 800;
export const LIVE_PLAY_NEXT_SEGMENT_MS = 600;
/**
 * AI 가 말을 마친 뒤 마이크 스트림을 다시 켜기까지 쉬는 시간 (ms)
 *  · expo-audio AudioPlayer 가 끝나고 제거될 때 오디오 세션을 100ms 뒤 비활성화하는 지연 작업과
 *    겹치지 않게 하려고 남겨 둔 값 (반이중 — 말하는 동안 멈춘 마이크를 다시 켤 때)
 */
export const LIVE_MIC_RESUME_DELAY_MS = 350;
/** 실시간 마이크 PCM 한 조각의 권장 길이 (ms) — 16kHz·16bit mono 100ms = 3200바이트 */
export const LIVE_AUDIO_INPUT_CHUNK_MS = 100;
/** 사용자가 말을 시작했다고 볼 최소 RMS (0~32768 · 대략 -35dBFS) — 첫 인사 글 질문을 거두는 데만 쓴다 */
export const LIVE_MIC_SPEECH_RMS = 600;
/** 연속 몇 조각(100ms) 이상 커야 말로 인정할지 */
export const LIVE_MIC_SPEECH_HITS = 2;

/** 화면 자막 최대 글자 수 (3줄 표시용) · 내가 한 말 1줄 표시용 */
export const LIVE_CAPTION_MAX_CHARS = 220;
export const LIVE_USER_CAPTION_MAX_CHARS = 80;

/** setup {} 를 보낸 뒤 setupComplete 를 기다리는 최대 시간 (ms) */
export const LIVE_SETUP_TIMEOUT_MS = 10_000;
/** setupComplete 뒤 이만큼 조용하면 AI 가 먼저 말을 건다 (인사 + 첫 코칭) */
export const LIVE_OPENING_DELAY_MS = 2200;
export const LIVE_OPENING_TEXT =
  '현장에서 카메라를 켰어요. 짧게 인사하고, 지금 화면에서 가장 먼저 볼 것을 한 가지만 말해 주세요.';

/** 실시간 통화 카드의 빠른 글 질문 칩 — 목소리 대신 글로 물어도 된다 */
export const LIVE_QUESTION_CHIPS: string[] = [
  '지금 화면 어때요?',
  '뭘 먼저 고치죠?',
  '겹침 부분 밝기가 이상해요',
  '색이 달라 보여요',
];

/** 카메라 권한이 없을 때의 안내 (질문으로는 계속 대화할 수 있다) */
export const LIVE_CAM_DENIED_MESSAGE = '카메라 권한이 없어 화면 없이 질문으로만 대화해요.';
/** 마이크 권한이 없을 때 — 조용히 재생 전용(질문 칩·입력창)으로 이어 간다 */
export const LIVE_MIC_DENIED_MESSAGE = '마이크 권한이 없어 목소리로는 말할 수 없어요. 질문 칩·입력창으로 대화할 수 있어요.';
/** 마이크 스트림을 열지 못했을 때(자동 폴백) */
export const LIVE_MIC_FALLBACK_MESSAGE = '마이크를 열지 못해 글 질문으로 이어 갈게요. 질문 칩이나 입력창을 눌러 주세요.';
/** 이 빌드에 expo-audio AudioStream 네이티브 클래스가 없을 때 */
export const LIVE_MIC_UNSUPPORTED_MESSAGE = '이 빌드에서는 실시간 듣기를 쓸 수 없어요. 질문 칩·입력창으로 대화해 주세요.';
export const LIVE_NO_AUDIO_MODULE_MESSAGE =
  '이 빌드에서는 실시간 통화 코치를 쓸 수 없어요. 실시간 AI 코칭으로 열어 드릴게요.';
export const LIVE_SOCKET_CLOSED_MESSAGE = '실시간 연결이 끊겼어요. 다시 연결해 주세요.';
export const LIVE_TOKEN_EXPIRED_MESSAGE = '연결 시간이 다 되어 끊겼어요. 다시 연결해 주세요.';

/* ─────────────────────────── base64 (Hermes·Node 공용) ─────────────────────────── */

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
let B64_LOOKUP: Int16Array | null = null;

function base64Lookup(): Int16Array {
  if (B64_LOOKUP) return B64_LOOKUP;
  const table = new Int16Array(256).fill(-1);
  for (let i = 0; i < B64_ALPHABET.length; i++) table[B64_ALPHABET.charCodeAt(i)] = i;
  table['-'.charCodeAt(0)] = 62; // URL-safe 변형도 받아 둔다
  table['_'.charCodeAt(0)] = 63;
  B64_LOOKUP = table;
  return table;
}

/** Uint8Array · ArrayBuffer → base64 (패딩 포함 표준 형식) */
export function bytesToBase64(input: ArrayBuffer | Uint8Array): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const len = bytes.length;
  let out = '';
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < len;
    const has2 = i + 2 < len;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    out +=
      B64_ALPHABET[b0 >> 2] +
      B64_ALPHABET[((b0 & 3) << 4) | (b1 >> 4)] +
      (has1 ? B64_ALPHABET[((b1 & 15) << 2) | (b2 >> 6)] : '=') +
      (has2 ? B64_ALPHABET[b2 & 63] : '=');
  }
  return out;
}

/** base64 → Uint8Array (공백·줄바꿈 무시 · '=' 패딩 앞에서 종료 · 잘못된 문자는 건너뜀) */
export function base64ToBytes(input: string): Uint8Array {
  const table = base64Lookup();
  const src = input ?? '';
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < src.length; i++) {
    const code = src.charCodeAt(i);
    if (code === 61 /* '=' */) break;
    const v = code < 256 ? table[code] : -1;
    if (v < 0) continue;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
      acc &= (1 << bits) - 1;
    }
  }
  return Uint8Array.from(out);
}

/* ─────────────────────────── UTF-8 바이트 디코더 (Hermes·Node 공용) ─────────────────────────── */

/**
 * 순수 JS UTF-8 디코더 — Hermes(iOS)처럼 TextDecoder 가 없는 곳에서도 한글·이모지(4바이트 서러게이트 페어)를
 * 그대로 복원한다.
 *  · 맨 앞 UTF-8 BOM(EF BB BF)은 건너뛴다 (TextDecoder 기본 동작과 같게)
 *  · 잘못된 바이트 · 잘린 꼬리는 U+FFFD 로 바꾸고 계속 읽는다 (던지지 않는다)
 */
export function decodeUtf8BytesFallback(bytes: Uint8Array): string {
  const len = bytes.length;
  let i = len >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  let out = '';
  const units: number[] = [];
  const flush = () => {
    if (units.length === 0) return;
    out += String.fromCharCode.apply(null, units);
    units.length = 0;
  };
  const push = (unit: number) => {
    units.push(unit);
    if (units.length >= 8192) flush();
  };
  while (i < len) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      push(b0);
      i += 1;
      continue;
    }
    if (b0 >= 0xc2 && b0 <= 0xdf) {
      if (i + 1 < len && (bytes[i + 1] & 0xc0) === 0x80) {
        push(((b0 & 0x1f) << 6) | (bytes[i + 1] & 0x3f));
        i += 2;
        continue;
      }
      push(0xfffd);
      i += 1;
      continue;
    }
    if (b0 >= 0xe0 && b0 <= 0xef) {
      if (i + 2 >= len) {
        // 잘린 꼬리 — 남은 바이트를 한 번에 소비하고 치환 문자 하나만 남긴다
        push(0xfffd);
        break;
      }
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      const b1ok = (b1 & 0xc0) === 0x80 && !(b0 === 0xe0 && b1 < 0xa0) && !(b0 === 0xed && b1 >= 0xa0);
      if (b1ok && (b2 & 0xc0) === 0x80) {
        push(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
        i += 3;
        continue;
      }
      push(0xfffd);
      i += 1;
      continue;
    }
    if (b0 >= 0xf0 && b0 <= 0xf4) {
      if (i + 3 >= len) {
        push(0xfffd);
        break;
      }
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      const b3 = bytes[i + 3];
      const b1ok = (b1 & 0xc0) === 0x80 && !(b0 === 0xf0 && b1 < 0x90) && !(b0 === 0xf4 && b1 >= 0x90);
      if (b1ok && (b2 & 0xc0) === 0x80 && (b3 & 0xc0) === 0x80) {
        const cp =
          (((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)) - 0x10000;
        push(0xd800 + (cp >> 10));
        push(0xdc00 + (cp & 0x3ff));
        i += 4;
        continue;
      }
      push(0xfffd);
      i += 1;
      continue;
    }
    // 0x80~0xC1 · 0xF5~0xFF — 홀로 나온 잘못된 바이트
    push(0xfffd);
    i += 1;
  }
  flush();
  return out;
}

/** Uint8Array · ArrayBuffer · ArrayBufferView → 한 개의 Uint8Array (byteOffset·byteLength 존중) */
function asUtf8Bytes(input: ArrayBuffer | ArrayBufferView | Uint8Array): Uint8Array {
  if (input instanceof Uint8Array) return input;
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  return new Uint8Array(input as ArrayBuffer);
}

/**
 * UTF-8 바이트 → 문자열
 *  · TextDecoder 가 있으면 그대로 쓴다 (Node · 최신 런타임)
 *  · Hermes(iOS) 처럼 TextDecoder 가 없거나 실패하면 순수 JS 디코더로 폴백한다
 */
export function utf8BytesToString(input: ArrayBuffer | ArrayBufferView | Uint8Array): string {
  const bytes = asUtf8Bytes(input);
  if (bytes.length === 0) return '';
  const Decoder = (globalThis as { TextDecoder?: typeof TextDecoder }).TextDecoder;
  if (typeof Decoder === 'function') {
    try {
      return new Decoder('utf-8').decode(bytes);
    } catch {
      // 폴백
    }
  }
  return decodeUtf8BytesFallback(bytes);
}

/** ArrayBuffer 인지 — 다른 JS 컨텍스트(브리지)에서 온 ArrayBuffer 도 tag 로 인정한다 */
export function isArrayBufferLike(value: unknown): value is ArrayBuffer {
  if (!value || typeof value !== 'object') return false;
  if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) return true;
  return Object.prototype.toString.call(value) === '[object ArrayBuffer]';
}

/** Blob 모양인지 — .text() · .arrayBuffer() · FileReader 로 읽을 수 있는 객체 */
export function isBlobLike(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  if (typeof Blob !== 'undefined' && value instanceof Blob) return true;
  const tag = Object.prototype.toString.call(value);
  if (tag === '[object Blob]' || tag === '[object File]') return true;
  const v = value as { text?: unknown; arrayBuffer?: unknown };
  return typeof v.text === 'function' || typeof v.arrayBuffer === 'function';
}

/**
 * WebSocket onmessage 의 event.data → UTF-8 문자열 (동기 프레임만)
 *  · string 그대로 · ArrayBuffer / TypedArray(ArrayBufferView) 는 UTF-8 JSON 바이트를 디코딩
 *  · Blob 등 비동기 변환이 필요한 모양은 null — readLiveSocketFrameText 가 맡는다
 */
export function liveSocketFrameToText(data: unknown): string | null {
  if (typeof data === 'string') return data.length > 0 ? data : null;
  if (!data || typeof data !== 'object') return null;
  if (ArrayBuffer.isView(data)) {
    const view = data as ArrayBufferView;
    const text = utf8BytesToString(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
    return text.length > 0 ? text : null;
  }
  if (isArrayBufferLike(data)) {
    const text = utf8BytesToString(new Uint8Array(data));
    return text.length > 0 ? text : null;
  }
  return null;
}

function readBlobThroughFileReader(blob: unknown): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const ReaderCtor = (globalThis as { FileReader?: typeof FileReader }).FileReader;
      if (typeof ReaderCtor !== 'function') {
        resolve(null);
        return;
      }
      const reader = new ReaderCtor();
      reader.onload = () => {
        const result = (reader as { result?: unknown }).result;
        if (typeof result === 'string') resolve(result);
        else if (isArrayBufferLike(result)) resolve(utf8BytesToString(new Uint8Array(result)));
        else resolve(null);
      };
      reader.onerror = () => resolve(null);
      reader.onabort = () => resolve(null);
      try {
        reader.readAsText(blob as Blob);
      } catch {
        resolve(null);
      }
    } catch {
      resolve(null);
    }
  });
}

/**
 * WebSocket event.data (string · ArrayBuffer · TypedArray · Blob) → UTF-8 문자열
 *  · Gemini Live 는 setupComplete · outputTranscription · inlineData 오디오를 바이너리 UTF-8 프레임으로도 보낸다
 *  · Blob 은 .text() → .arrayBuffer() → FileReader 순서로 읽는다 (React Native Blob 은 FileReader 만 있을 수 있다)
 */
export async function readLiveSocketFrameText(data: unknown): Promise<string | null> {
  const sync = liveSocketFrameToText(data);
  if (sync !== null) return sync;
  if (!isBlobLike(data)) return null;
  const blob = data as { text?: () => Promise<string>; arrayBuffer?: () => Promise<ArrayBuffer> };
  if (typeof blob.text === 'function') {
    try {
      const text = await blob.text();
      if (typeof text === 'string' && text.length > 0) return text;
    } catch {
      // 다음 방법으로
    }
  }
  if (typeof blob.arrayBuffer === 'function') {
    try {
      const buf = await blob.arrayBuffer();
      const text = utf8BytesToString(new Uint8Array(buf));
      if (text.length > 0) return text;
    } catch {
      // 다음 방법으로
    }
  }
  const viaReader = await readBlobThroughFileReader(data);
  return viaReader !== null && viaReader.length > 0 ? viaReader : null;
}

/* ─────────────────────────── PCM → WAV ─────────────────────────── */

const WAV_HEADER_BYTES = 44;

/**
 * 44바이트 RIFF/WAVE 헤더 (16-bit PCM · little-endian)
 *  · 0  "RIFF" · 4  파일 크기-8 · 8  "WAVE" · 12 "fmt " · 16 16
 *  · 20 PCM(1) · 22 채널 · 24 샘플레이트 · 28 바이트레이트 · 32 블록정렬 · 34 16bit
 *  · 36 "data" · 40 데이터 크기
 */
export function buildWavHeader(
  pcmByteLength: number,
  sampleRate: number = LIVE_AUDIO_OUTPUT_RATE,
  channels: number = LIVE_AUDIO_CHANNELS,
): Uint8Array {
  const dataLen = Math.max(0, Math.floor(pcmByteLength));
  const blockAlign = Math.max(1, channels) * 2;
  const byteRate = Math.max(1, sampleRate) * blockAlign;
  const buf = new ArrayBuffer(WAV_HEADER_BYTES);
  const view = new DataView(buf);
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataLen, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, Math.max(1, channels), true);
  view.setUint32(24, Math.max(1, sampleRate), true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataLen, true);
  return new Uint8Array(buf);
}

/** PCM 바이트 → WAV 바이트 (홀수 바이트는 16-bit 샘플 반쪽이라 잘라 낸다) */
export function buildPcmWavBytes(
  pcm: ArrayBuffer | Uint8Array,
  sampleRate: number = LIVE_AUDIO_OUTPUT_RATE,
  channels: number = LIVE_AUDIO_CHANNELS,
): Uint8Array {
  const source = pcm instanceof Uint8Array ? pcm : new Uint8Array(pcm);
  const evenLen = source.length - (source.length % 2);
  const out = new Uint8Array(WAV_HEADER_BYTES + evenLen);
  out.set(buildWavHeader(evenLen, sampleRate, channels), 0);
  out.set(source.subarray(0, evenLen), WAV_HEADER_BYTES);
  return out;
}

/** PCM 바이트 → WAV base64 (필요할 때 data URI 로 감싼다) */
export function buildPcmWavBase64(
  pcm: ArrayBuffer | Uint8Array,
  sampleRate: number = LIVE_AUDIO_OUTPUT_RATE,
  channels: number = LIVE_AUDIO_CHANNELS,
): string {
  return bytesToBase64(buildPcmWavBytes(pcm, sampleRate, channels));
}

/** PCM 바이트 → `data:audio/wav;base64,…` */
export function pcmWavDataUri(
  pcm: ArrayBuffer | Uint8Array,
  sampleRate: number = LIVE_AUDIO_OUTPUT_RATE,
  channels: number = LIVE_AUDIO_CHANNELS,
): string {
  return `data:audio/wav;base64,${buildPcmWavBase64(pcm, sampleRate, channels)}`;
}

/** 오디오 조각 여러 개를 하나로 이어 붙인다 */
export function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/* ─────────────────────────── PCM 길이 ↔ 시간 ─────────────────────────── */

/** PCM 바이트 수 → 재생 시간(ms) — 16-bit mono 기준 */
export function pcmBytesToMs(
  bytes: number,
  sampleRate: number = LIVE_AUDIO_OUTPUT_RATE,
  channels: number = LIVE_AUDIO_CHANNELS,
): number {
  if (!(sampleRate > 0) || !(channels > 0) || !(bytes > 0)) return 0;
  return Math.round((bytes / (sampleRate * channels * 2)) * 1000);
}

/** 재생 시간(ms) → PCM 바이트 수 — 16-bit mono 기준 */
export function pcmMsToBytes(
  ms: number,
  sampleRate: number = LIVE_AUDIO_OUTPUT_RATE,
  channels: number = LIVE_AUDIO_CHANNELS,
): number {
  if (!(sampleRate > 0) || !(channels > 0) || !(ms > 0)) return 0;
  return Math.round((ms / 1000) * sampleRate * channels * 2);
}

/**
 * 지금 쌓인 응답 오디오를 재생 조각으로 잘라 큐에 붙일지 —
 *  · turnComplete 가 이미 왔으면 남은 게 1바이트라도 바로 재생
 *  · forceFlush(재생 큐가 바닥난 뒤) 면 문턱과 무관하게 남은 만큼 바로 이어 재생
 *  · 첫 조각은 800ms, 그다음 조각은 600ms 이상 모이면 자른다
 */
export function shouldStartSegment(
  pendingBytes: number,
  sampleRate: number = LIVE_AUDIO_OUTPUT_RATE,
  turnComplete: boolean = false,
  firstSegment: boolean = true,
  forceFlush: boolean = false,
): boolean {
  if (!(pendingBytes > 0)) return false;
  if (!(sampleRate > 0)) return false;
  if (turnComplete || forceFlush) return true;
  const minMs = firstSegment ? LIVE_PLAY_FIRST_SEGMENT_MS : LIVE_PLAY_NEXT_SEGMENT_MS;
  return pendingBytes >= pcmMsToBytes(minMs, sampleRate, LIVE_AUDIO_CHANNELS);
}

/* ─────────────────────────── 마이크 PCM → 16kHz·16bit mono 청크 ─────────────────────────── */

function clampInt16(value: number): number {
  if (value > 32767) return 32767;
  if (value < -32768) return -32768;
  return Math.round(value);
}

/** little-endian 16-bit PCM 바이트 → Int16Array (홀수 꼬리는 버린다 · 메모리 정렬에 기대지 않는다) */
export function pcmBytesToInt16(bytes: Uint8Array | ArrayBuffer): Int16Array {
  const src = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const count = Math.floor(src.length / 2);
  const out = new Int16Array(count);
  for (let i = 0; i < count; i++) {
    const lo = src[i * 2];
    const hi = src[i * 2 + 1];
    const raw = lo | (hi << 8);
    out[i] = raw >= 0x8000 ? raw - 0x10000 : raw;
  }
  return out;
}

/** Int16Array → little-endian 16-bit PCM 바이트 */
export function int16ToPcmBytes(samples: Int16Array): Uint8Array {
  const out = new Uint8Array(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] & 0xffff;
    out[i * 2] = v & 0xff;
    out[i * 2 + 1] = (v >> 8) & 0xff;
  }
  return out;
}

/** 인터리브 채널 PCM → 모노 (채널 평균) */
export function downmixToMono(samples: Int16Array, channels: number): Int16Array {
  const ch = Math.max(1, Math.floor(channels || 1));
  if (ch === 1) return samples;
  const frames = Math.floor(samples.length / ch);
  const out = new Int16Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < ch; c++) sum += samples[i * ch + c];
    out[i] = clampInt16(sum / ch);
  }
  return out;
}

/**
 * 모노 Int16 PCM 샘플레이트 변환 (순수 TS)
 *  · 같으면 그대로 돌려준다
 *  · 정수배 다운샘플(48k·32k·24k → 16k)은 묶음 평균 — 간단한 저역통과 + 데시메이션
 *  · 그 외(44.1k → 16k 등)는 선형 보간
 */
export function resampleMonoInt16(samples: Int16Array, fromRate: number, toRate: number): Int16Array {
  const from = Math.round(fromRate);
  const to = Math.round(toRate);
  if (samples.length === 0 || !(from > 0) || !(to > 0) || from === to) return samples;
  if (to < from && from % to === 0) {
    const factor = from / to;
    const outLen = Math.floor(samples.length / factor);
    const out = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      let sum = 0;
      const base = i * factor;
      for (let k = 0; k < factor; k++) sum += samples[base + k];
      out[i] = clampInt16(sum / factor);
    }
    return out;
  }
  // 선형 보간 — 업샘플(8k → 16k)과 비정수 다운샘플(44.1k → 16k) 공용
  const ratio = from / to;
  const outLen = Math.floor(samples.length / ratio);
  const out = new Int16Array(outLen);
  const last = samples.length - 1;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.min(Math.floor(pos), last);
    const i1 = Math.min(i0 + 1, last);
    const frac = pos - i0;
    out[i] = clampInt16(samples[i0] + (samples[i1] - samples[i0]) * frac);
  }
  return out;
}

/** Int16 PCM 의 RMS (0~32768) — 말 감지·레벨 표시용 */
export function int16Rms(samples: Int16Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

/** 이 RMS 가 「말」로 볼 만큼 큰지 */
export function isSpeechLevel(rms: number, threshold: number = LIVE_MIC_SPEECH_RMS): boolean {
  return Number.isFinite(rms) && rms >= threshold;
}

/** 한 마이크 버퍼 → Gemini Live 로 보낼 16kHz·16bit mono PCM 청크 */
export type LivePcmChunk = {
  /** realtimeInput.audio.data 로 그대로 넣는 base64 PCM16 */
  pcmBase64: string;
  /** 보낸 PCM 바이트 수 (16-bit mono) */
  byteLength: number;
  /** 보낸 샘플 수 */
  sampleCount: number;
  /** 원본(모노 변환 뒤)의 RMS — 말 감지용 */
  rms: number;
  /** 샘플레이트 변환이 필요했는지 (false 면 원본 그대로) */
  resampled: boolean;
};

/**
 * expo-audio AudioStream 버퍼(ArrayBuffer · 실제 샘플레이트/채널은 기기에 따라 다름) →
 * Gemini Live 입력 규격(16kHz · 16bit mono · little-endian) PCM 청크로 변환한다.
 *  · 비어 있으면 null
 *  · 스테레오 이상이면 채널 평균으로 모노 다운믹스
 *  · 16kHz 가 아니면 `resampleMonoInt16` 으로 바꿔 준다
 */
export function pcmChunkFromStream(
  data: ArrayBuffer | ArrayBufferView,
  sampleRate: number,
  channels: number = LIVE_AUDIO_CHANNELS,
  targetRate: number = LIVE_AUDIO_INPUT_RATE,
): LivePcmChunk | null {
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
  const rms = int16Rms(samples);
  const from = sampleRate > 0 ? Math.round(sampleRate) : Math.round(targetRate);
  const target = Math.round(targetRate);
  const resampled = from !== target;
  if (resampled) samples = resampleMonoInt16(samples, from, target);
  if (samples.length === 0) return null;
  const out = int16ToPcmBytes(samples);
  return {
    pcmBase64: bytesToBase64(out),
    byteLength: out.length,
    sampleCount: samples.length,
    rms,
    resampled,
  };
}

/* ─────────────────────────── 메시지 빌더 ─────────────────────────── */

/** 첫 메시지 — setup 은 서버 토큰에 잠겨 있어 빈 객체만 보낸다 */
export function buildLiveSetupMessage(): { setup: Record<string, never> } {
  return { setup: {} };
}

export type LiveVideoMediaResolution = { level: string };

/**
 * 카메라 프레임 (JPEG base64, 접두사 없는 순수 데이터)
 *  · mediaResolution 을 주면 같은 realtimeInput 메시지에 함께 넣는다 — `{ level: 'MEDIA_RESOLUTION_HIGH' }` (실측: 토큰 271 → 545)
 *  · 지정하지 않으면 예전과 똑같은 모양 { realtimeInput: { video } }
 */
export function buildLiveVideoMessage(
  jpegBase64: string,
  mimeType: string = 'image/jpeg',
  mediaResolution?: LiveVideoMediaResolution | null,
): {
  realtimeInput: {
    video: { data: string; mimeType: string };
    mediaResolution?: LiveVideoMediaResolution;
  };
} {
  const realtimeInput: {
    video: { data: string; mimeType: string };
    mediaResolution?: LiveVideoMediaResolution;
  } = { video: { data: jpegBase64, mimeType } };
  if (mediaResolution) realtimeInput.mediaResolution = mediaResolution;
  return { realtimeInput };
}

/** 마이크 PCM (16kHz · 16-bit mono · base64) */
export function buildLiveAudioMessage(
  pcmBase64: string,
  sampleRate: number = LIVE_AUDIO_INPUT_RATE,
): { realtimeInput: { audio: { data: string; mimeType: string } } } {
  return { realtimeInput: { audio: { data: pcmBase64, mimeType: `audio/pcm;rate=${sampleRate}` } } };
}

/** 마이크 입력 끝 — 사용자가 말을 마쳤을 때 서버가 바로 이어 말하게 한다 */
export function buildLiveAudioStreamEndMessage(): { realtimeInput: { audioStreamEnd: true } } {
  return { realtimeInput: { audioStreamEnd: true } };
}

/** 글 질문 턴에 함께 붙이는 사진 (inlineData) — realtimeInput.video 와 달리 질문 턴에 확실히 포함된다 (실측 확인) */
export type LiveTurnImage = { data: string; mimeType?: string };
export type LiveTurnPart = { text: string } | { inlineData: { mimeType: string; data: string } };

/**
 * 글 질문 한 턴 (빠른 질문 칩 · 입력창 · 첫 인사)
 *  · image 를 주면 같은 턴의 parts 뒤에 inlineData(JPEG) 로 붙인다 — 실측: realtimeInput.video 로 보낸 프레임은
 *    clientContent 질문 턴에 바로 붙지 않았는데(질문만 보내면 시각 토큰 0), inlineData 로 붙이면 질문과 함께 그대로 보인다.
 *  · image 가 없으면 예전과 똑같은 모양 [{ text }] 이다.
 */
export function buildLiveTextMessage(
  text: string,
  image?: LiveTurnImage | null,
): {
  clientContent: { turns: { role: string; parts: LiveTurnPart[] }[]; turnComplete: true };
} {
  const parts: LiveTurnPart[] = [{ text: (text ?? '').trim() }];
  if (image && image.data) {
    parts.push({ inlineData: { mimeType: image.mimeType ?? 'image/jpeg', data: image.data } });
  }
  return {
    clientContent: {
      turns: [{ role: 'user', parts }],
      turnComplete: true,
    },
  };
}

/**
 * 글 질문 앞에 붙이는 화면 확인 지침 — 코치 시스템 지시문은 서버 토큰에 잠겨 있어 앱에서 못 바꾸므로
 * 질문 턴 텍스트로 「먼저 화면에서 보이는 것을 구체적으로 짚은 뒤 답하기」를 보탠다.
 */
export const LIVE_SCREEN_LOOK_NOTE =
  '[지금 막 찍은 최신 카메라 화면 사진을 함께 첨부했어요. 답하기 전에 이 사진에서 실제로 보이는 것(기울기·어긋난 방향과 크기, 겹침 구간의 밝기·색 차이, 번짐 등)을 구체적으로 한 줄 확인한 다음에 답해 주세요. 사진이 흐리거나 어두워 판단이 안 되면 지어내지 말고 그렇다고 말해 주세요.]';

/** 글 질문 + 화면 확인 지침 — 빈 질문은 그대로 빈 문자열 */
export function buildLiveScreenQuestionText(question: string, note: string = LIVE_SCREEN_LOOK_NOTE): string {
  const q = (question ?? '').trim();
  if (!q) return q;
  return `${note}\n${q}`;
}

/**
 * 주기 프레임의 다음 대기 시간 (ms) — 캡처에 걸린 시간을 빼서 「시작 간격」이 LIVE_FRAME_INTERVAL_MS 에 가깝게
 *  · 캡처가 간격보다 오래 걸리면 0 (곧바로 다음 장)
 */
export function liveFrameNextDelayMs(elapsedMs: number, intervalMs: number = LIVE_FRAME_INTERVAL_MS): number {
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const interval = Number.isFinite(intervalMs) ? Math.max(0, intervalMs) : 0;
  return Math.max(0, interval - elapsed);
}

/** 영상 프레임 두 장 사이 간격이 1 FPS 한도에 맞는지 (첫 장은 항상 보낸다) */
export function liveVideoFrameGapOk(
  lastSentAtMs: number,
  nowMs: number,
  minGapMs: number = LIVE_FRAME_MIN_GAP_MS,
): boolean {
  if (!(lastSentAtMs > 0)) return true;
  return nowMs - lastSentAtMs >= Math.max(0, minGapMs);
}

/* ─────────────────────────── 말의 시작·끝 감지 (마이크 RMS) ─────────────────────────── */

export type LiveSpeechGate = {
  /** 지금 말하는 중으로 보고 있는지 (연속으로 LIVE_MIC_SPEECH_HITS 조각 이상 컸을 때부터) */
  inSpeech: boolean;
  /** 연속으로 말 크기 이상인 청크 수 */
  hits: number;
  /** 마지막으로 말 크기 이상이었던 시각 (ms) */
  lastSpeechAt: number;
};

export function createLiveSpeechGate(): LiveSpeechGate {
  return { inSpeech: false, hits: 0, lastSpeechAt: 0 };
}

export type LiveSpeechGateStep = {
  state: LiveSpeechGate;
  /** 이번 청크에서 말이 시작됐다 (말 크기 청크가 처음으로 문턱을 넘음) */
  speechStarted: boolean;
  /** 이번 청크에서 말이 끝났다 (말이 있은 뒤 조용한 시간이 silenceMs 이상 지남) */
  speechEnded: boolean;
};

/**
 * 마이크 청크 하나의 RMS → 말 상태 갱신
 *  · loud(>= threshold) 면 hits+1, 문턱(hits)을 넘어 처음 inSpeech 가 되면 speechStarted
 *  · 조용한 청크가 silenceMs 이상 이어지면 inSpeech 를 끄고 speechEnded
 *  · 말 시작·끝에는 호출 쪽이 최신 카메라 프레임 한 장을 바로 보낸다
 */
export function stepLiveSpeechGate(
  prev: LiveSpeechGate,
  rms: number,
  nowMs: number,
  opts?: { threshold?: number; hits?: number; silenceMs?: number },
): LiveSpeechGateStep {
  const threshold = opts?.threshold ?? LIVE_MIC_SPEECH_RMS;
  const minHits = Math.max(1, opts?.hits ?? LIVE_MIC_SPEECH_HITS);
  const silenceMs = Math.max(0, opts?.silenceMs ?? LIVE_SPEECH_END_SILENCE_MS);
  const loud = Number.isFinite(rms) && rms >= threshold;
  if (loud) {
    const hits = (prev.hits ?? 0) + 1;
    const started = !prev.inSpeech && hits >= minHits;
    return {
      state: { inSpeech: prev.inSpeech || started, hits, lastSpeechAt: nowMs },
      speechStarted: started,
      speechEnded: false,
    };
  }
  if (prev.inSpeech && nowMs - prev.lastSpeechAt >= silenceMs) {
    return {
      state: { inSpeech: false, hits: 0, lastSpeechAt: prev.lastSpeechAt },
      speechStarted: false,
      speechEnded: true,
    };
  }
  return { state: { ...prev, hits: 0 }, speechStarted: false, speechEnded: false };
}

/** 클라이언트 메시지를 WebSocket 으로 보낼 문자열로 */
export function serializeLiveMessage(message: unknown): string {
  return JSON.stringify(message);
}

/* ─────────────────────────── 토큰 · 주소 정리 ─────────────────────────── */

/** 로그·오류 문구에 토큰 원문이 남지 않게 가린다 — `auth_tokens/…1a2b` */
export function maskLiveToken(token: string | null | undefined): string {
  const t = (token ?? '').trim();
  if (!t) return '';
  if (!t.startsWith('auth_tokens/')) return '***(invalid)';
  return `auth_tokens/…${t.slice(-4)}`;
}

/** 토큰 응답 → 연결할 WebSocket 주소. 토큰 모양이 아니면 연결하지 않는다 */
export function buildLiveSocketUrlFromToken(token: Pick<MappingLiveToken, 'token' | 'wsUrl'> | null | undefined): string {
  const value = typeof token?.token === 'string' ? token.token.trim() : '';
  if (!value.startsWith('auth_tokens/')) {
    throw new MappingDiagnoseError(
      502,
      'gemini_invalid_response',
      '실시간 코치 토큰을 받지 못했어요. 다시 시도해 주세요.',
    );
  }
  return buildLiveWebSocketUrl(value, (token?.wsUrl ?? '').trim() || undefined);
}

/** 오류 문구·로그에서 토큰(그리고 `access_token=` 쿼리)을 지운다 */
export function redactLiveSecret(text: string, token?: string | null): string {
  let out = String(text ?? '');
  const secret = (token ?? '').trim();
  if (secret) out = out.split(secret).join('[token]');
  out = out.replace(/(access_token=)[^&\s"']+/gi, '$1[token]');
  out = out.replace(/auth_tokens\/[A-Za-z0-9._-]+/g, 'auth_tokens/[token]');
  return out;
}

/* ─────────────────────────── 서버 메시지 파서 ─────────────────────────── */

export type LiveServerEvent =
  | { type: 'setupComplete' }
  | { type: 'audio'; data: string; mimeType: string; sampleRate: number }
  | { type: 'text'; text: string }
  | { type: 'transcript'; source: 'output' | 'input'; text: string }
  | { type: 'interrupted' }
  | { type: 'generationComplete' }
  | { type: 'turnComplete' }
  | { type: 'goAway'; timeLeft?: string }
  | { type: 'error'; message: string; code?: number }
  | { type: 'unknown' };

function asObj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** `audio/pcm;rate=24000` → 24000 (없으면 fallback) */
export function parsePcmRateFromMime(mimeType: string | null | undefined, fallback: number = LIVE_AUDIO_OUTPUT_RATE): number {
  const m = /rate\s*=\s*(\d+)/i.exec(mimeType ?? '');
  if (m) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > 0) return Math.round(n);
  }
  return fallback;
}

/**
 * Gemini Live 서버 메시지(JSON 문자열 또는 객체) → 화면이 처리할 이벤트 목록
 *  한 메시지에 자막 조각과 오디오 조각이 함께 올 수 있어 배열로 돌려준다.
 */
export function parseLiveServerMessage(raw: unknown): LiveServerEvent[] {
  let msg: Record<string, unknown> | null = null;
  if (typeof raw === 'string') {
    try {
      msg = asObj(JSON.parse(raw));
    } catch {
      return [{ type: 'unknown' }];
    }
  } else {
    msg = asObj(raw);
  }
  if (!msg) return [{ type: 'unknown' }];

  const events: LiveServerEvent[] = [];

  if (msg.setupComplete !== undefined && msg.setupComplete !== null) {
    events.push({ type: 'setupComplete' });
  }

  const sc = asObj(msg.serverContent);
  if (sc) {
    const outTx = asObj(sc.outputTranscription);
    if (outTx && typeof outTx.text === 'string' && outTx.text) {
      events.push({ type: 'transcript', source: 'output', text: outTx.text });
    }
    const inTx = asObj(sc.inputTranscription);
    if (inTx && typeof inTx.text === 'string' && inTx.text) {
      events.push({ type: 'transcript', source: 'input', text: inTx.text });
    }
    const modelTurn = asObj(sc.modelTurn);
    const parts = Array.isArray(modelTurn?.parts) ? (modelTurn!.parts as unknown[]) : [];
    for (const rawPart of parts) {
      const part = asObj(rawPart);
      if (!part) continue;
      if (part.thought === true) continue; // 생각(thought) 파트는 읽지 않는다
      const inline = asObj(part.inlineData);
      if (inline && typeof inline.data === 'string' && inline.data) {
        const mimeType =
          typeof inline.mimeType === 'string' && inline.mimeType.trim()
            ? inline.mimeType.trim()
            : LIVE_AUDIO_OUTPUT_MIME;
        events.push({
          type: 'audio',
          data: inline.data,
          mimeType,
          sampleRate: parsePcmRateFromMime(mimeType, LIVE_AUDIO_OUTPUT_RATE),
        });
      } else if (typeof part.text === 'string' && part.text) {
        events.push({ type: 'text', text: part.text });
      }
    }
    if (sc.interrupted === true) events.push({ type: 'interrupted' });
    if (sc.generationComplete === true) events.push({ type: 'generationComplete' });
    if (sc.turnComplete === true) events.push({ type: 'turnComplete' });
  }

  const goAway = asObj(msg.goAway);
  if (goAway) {
    events.push({ type: 'goAway', timeLeft: typeof goAway.timeLeft === 'string' ? goAway.timeLeft : undefined });
  }

  const err = asObj(msg.error);
  if (err) {
    const message =
      typeof err.message === 'string' && err.message.trim()
        ? err.message.trim()
        : typeof err.status === 'string' && err.status.trim()
          ? err.status.trim()
          : 'Gemini Live 오류가 났어요.';
    events.push({ type: 'error', message, code: typeof err.code === 'number' ? err.code : undefined });
  }

  if (events.length === 0) events.push({ type: 'unknown' });
  return events;
}

/* ─────────────────────────── 자막 · 상태 ─────────────────────────── */

/** AI 가 말한 자막을 이어 붙이고, 너무 길면 뒷부분만 남긴다 (최대 3줄 표시용) */
export function appendCaption(prev: string, chunk: string, maxChars: number = LIVE_CAPTION_MAX_CHARS): string {
  const combined = `${prev ?? ''}${chunk ?? ''}`.replace(/\s+/g, ' ');
  if (combined.length <= maxChars) return combined.trimStart();
  return combined.slice(combined.length - maxChars).trimStart();
}

export type LivePhase = 'requesting' | 'connecting' | 'listening' | 'speaking' | 'paused' | 'error';

export type LiveBadgeOptions = {
  /** 실시간 마이크가 듣고 있는 중인지 (듣는 중… 표시) */
  micLive?: boolean;
};

/** 좌측 상단·카드 머리 상태 배지 — 실시간 마이크가 켜져 있으면 listening 을 「듣는 중…」으로 */
export function livePhaseBadge(phase: LivePhase, opts?: LiveBadgeOptions): { label: string; color: string } {
  if (phase === 'requesting' || phase === 'connecting') return { label: '연결 중…', color: '#C8FF3E' };
  if (phase === 'listening') {
    return opts?.micLive
      ? { label: '듣는 중…', color: '#C8FF3E' }
      : { label: '카메라 보는 중', color: '#4ADE80' };
  }
  if (phase === 'speaking') return { label: 'AI가 말하는 중', color: '#7DD3FC' };
  if (phase === 'paused') return { label: '일시정지', color: '#FFFFFF' };
  return { label: '연결 끊김', color: '#FF8072' };
}

/** 자막이 비어 있을 때 보여 줄 안내 문구 */
export function liveCaptionPlaceholder(phase: LivePhase): string {
  switch (phase) {
    case 'requesting':
    case 'connecting':
      return 'AI 코치와 연결하고 있어요…';
    case 'speaking':
      return 'AI가 말하는 중…';
    case 'paused':
      return '일시정지했어요.';
    case 'error':
      return '연결을 다시 시도해 주세요.';
    default:
      return '카메라를 프로젝터 화면에 비추고, 그냥 말을 걸어 보세요.';
  }
}

/** WebSocket 이 끊겼을 때의 안내 — 정상 종료(1000)면 조용히, 비정상이면 다시 연결 안내 */
export function liveSocketCloseMessage(code?: number, sawGoAway: boolean = false): string {
  if (sawGoAway) return LIVE_TOKEN_EXPIRED_MESSAGE;
  if (code === 1000) return LIVE_SOCKET_CLOSED_MESSAGE;
  if (code === 1006 || code === 1001 || code === 1011) return LIVE_SOCKET_CLOSED_MESSAGE;
  return LIVE_SOCKET_CLOSED_MESSAGE;
}

/** 내가 한 말 자막 — 한 줄용으로 짧게 자른다 */
export function appendUserCaption(prev: string, chunk: string, maxChars: number = LIVE_USER_CAPTION_MAX_CHARS): string {
  const combined = `${prev ?? ''}${chunk ?? ''}`.replace(/\s+/g, ' ');
  if (combined.length <= maxChars) return combined.trimStart();
  return `…${combined.slice(combined.length - maxChars).trimStart()}`;
}

/** 화면에 보여 줄 자막을 고른다 — AI 자막이 있으면 그것, 없으면 안내 문구 */
export function liveCaptionText(phase: LivePhase, caption: string | null | undefined): string {
  const text = (caption ?? '').trim();
  return text ? text : liveCaptionPlaceholder(phase);
}
