/**
 * 매핑 · AI와 말하며 맞추기 (Gemini Live 카메라 코칭) — 전체화면 몰입 카메라 · 손 안 대고 실시간 대화
 *
 *  · 이 파일은 expo-audio 네이티브 모듈(빌드 20+)이 있을 때만 불러온다 (MappingTool 의 loadLiveCoachModal 참고).
 *    빌드 19 이하·웹에서는 이 모듈을 require 하지 않고 기존 「실시간 AI 코칭(연속 자동 진단)」으로 폴백한다.
 *
 *  ※ 2026-12-26 — 실시간 마이크 스트림 복원(빌드 20 전용 · 안전 가드 + 자동 폴백):
 *    · 마이크: expo-audio useAudioStream(16kHz · int16 · mono) → PCM 청크를 realtimeInput.audio 로 보낸다.
 *      useAudioStream 훅은 조건부로만 마운트되는 자식 LiveMicStreamer 안에서만 부른다(꺼지면 아예 마운트 안 됨).
 *      샘플레이트·채널이 기기마다 다르면 pcmChunkFromStream 이 모노 다운믹스·리샘플(16kHz)한다.
 *    · 반이중: expo-audio iOS AudioStream.start() 가 AVAudioSession 을 .record 로 잡아 스피커 재생이 묻힌다
 *      (node_modules/expo-audio/ios/AudioStream.swift). 그래서 AI 가 말하기 시작하면 마이크 스트림을 멈추고
 *      (.playback 으로 전환) 재생이 끝나면 LIVE_MIC_RESUME_DELAY_MS 뒤에 다시 켠다.
 *    · 안전 가드: ① 마이크 권한 거부 시 조용히 마이크만 끔 ② 스트림 start/stop 은 try/catch · 실패하면
 *      재생 전용(질문 칩·입력창)으로 자동 폴백 ③ AudioStream 네이티브 클래스가 없는 빌드에서는 마이크만 끔.
 *      질문 칩·입력창은 언제나 그대로 남아 있다.
 *
 *  흐름
 *   1) 카메라 · 마이크 권한 → POST /api/mapping/live-token (15분 일회용 토큰 · 코치 지시문은 토큰에 잠김)
 *   2) wss://…BidiGenerateContentConstrained?access_token=… 연결 → {"setup":{}} → setupComplete
 *      ※ Gemini Live 서버는 UTF-8 JSON 을 바이너리 프레임(ArrayBuffer · Blob)으로 보낸다 —
 *        ws.binaryType = 'arraybuffer' 로 받고 onmessage 에서 문자열·바이너리를 모두 UTF-8 디코딩한다.
 *   3) 카메라 프레임: takePictureAsync(원본) → (긴 변 1280px · JPEG 0.55 · EXIF 회전) → realtimeInput.video
 *      (1.2초 간격 · mediaResolution HIGH · 1 FPS 한도는 LIVE_FRAME_MIN_GAP_MS 로 보호)
 *      마이크 목소리: setupComplete 되면 자동으로 스트림 시작 → 100ms 청크(16kHz PCM16 base64) → realtimeInput.audio
 *   4) 질문: clientContent.turns (빠른 질문 칩 · 직접 입력한 한 줄 질문 · 첫 인사)
 *      ※ 질문 턴은 지금 화면 한 장을 같은 턴에 inlineData 사진으로 붙이고 앞에 화면 확인 지침을 붙인다 —
 *        realtimeInput.video 프레임은 바로 뒤 질문 턴에 붙지 않아서(실측: 시각 토큰 0) 질문만 보내면 화면을 못 본다.
 *      ※ 마이크로 말을 시작하거나 마치면(조용한 시간 LIVE_SPEECH_END_SILENCE_MS) 최신 프레임 한 장을 바로 보낸다.
 *   5) 서버 응답: serverContent.outputTranscription.text → 화면 자막(최대 3줄)
 *                serverContent.modelTurn.parts[].inlineData(audio/pcm;rate=24000) → WAV 로 감싸
 *                한 응답(turn)을 expo-audio AudioPlaylist(AVQueuePlayer) 하나에 이어 붙여 재생 (2026-12-26 · 끊김 수정)
 *   6) ✕ 나오기 → ws.close() · 마이크 정지 · 타이머 해제 · 재생 큐 정지 · 임시 WAV 삭제 · 오디오 세션 원복
 *
 *  ※ 2026-12-26 — AI 목소리 끊김(렉) 수정:
 *    · 예전: 500ms/250ms 쪼개진 조각마다 새 WAV 파일 + 새 createAudioPlayer 를 만들어 전환 (15초 응답에 35개 전환).
 *    · 이제: createAudioPlaylist({ sources: [] }) 하나를 응답마다 만들어, 준비된 조각을 add({ uri }) 로 이어 붙인다.
 *      네이티브 AVQueuePlayer 가 다음 조각을 미리 준비해 이어 재생하므로 조각 사이 플레이어 전환·세션 전환이 없다.
 *      첫 조각 800ms, 그 뒤로는 600ms 쌓일 때마다 큐에 붙이고, turnComplete(또는 generationComplete)가 오면 남은 만큼 바로 붙인다.
 *      도착이 늦어 큐가 바닥나면(didJustFinish) 문턱을 기다리지 않고 남은 오디오를 바로 이어 붙여 다시 play() 한다.
 *    · 폴백: AudioPlaylist 를 만들지 못하거나 add 가 실패하면 playlistBrokenRef=true → 예전 조각별 createAudioPlayer 경로로 자동 폴백.
 *
 *  ※ 2026-12-26 — AI 코치 목소리 고르기 (기본: 미스리 같은 밝은 목소리 · ko-kr-concierge-1):
 *    · 목소리는 클라이언트 setup 메시지로 바꿀 수 없다 — 서버가 토큰에 bidiGenerateContentSetup 을 fieldMask 없이 잠그면
 *      Live 연결의 setup 메시지는 무시된다(Google AuthToken.fieldMask 문서 · 실측: 클라이언트 setup 에 없는 목소리 이름을 넣어도 setupComplete).
 *      → 토큰을 받을 때 { voice } 로 함께 보내고 서버가 speechConfig.voiceConfig.voice 에 넣어 토큰에 잠근다(src/domain/liveVoice.ts).
 *    · 카드의 「목소리」 줄을 누르면 목소리 고르기 시트가 열린다 — 고른 값은 AsyncStorage(laim:mapping:live-voice:v1)에 기억하고,
 *      고르면 새 목소리로 세션을 다시 연결한다. 빈 문자열 · 미지원 값이면 voice 를 아예 보내지 않고 기본 목소리로 연결한다.
 */

import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  AudioModule,
  createAudioPlayer,
  createAudioPlaylist,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioStream,
  type AudioPlayer,
  type AudioPlaylist,
  type AudioPlaylistStatus,
  type AudioStatus,
  type AudioStreamBuffer,
} from 'expo-audio';
import { CameraView, useCameraPermissions } from 'expo-camera';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths } from 'expo-file-system';
import { StatusBar } from 'expo-status-bar';
import {
  ActivityIndicator,
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/PressableScale';
import {
  LIVE_DEFAULT_VOICE_ID,
  LIVE_VOICE_OPTIONS,
  LIVE_VOICE_STORAGE_KEY,
  liveVoiceOptionById,
  resolveLiveVoiceId,
} from '@/domain/liveVoice';
import {
  LIVE_AUDIO_INPUT_RATE,
  LIVE_AUDIO_OUTPUT_RATE,
  LIVE_CAM_DENIED_MESSAGE,
  LIVE_FRAME_CAPTURE_QUALITY,
  LIVE_FRAME_INTERVAL_MS,
  LIVE_FRAME_MAX_BASE64_CHARS,
  LIVE_FRAME_MAX_SIDE,
  LIVE_FRAME_QUALITY,
  LIVE_FRAME_REUSE_MAX_AGE_MS,
  LIVE_MIC_DENIED_MESSAGE,
  LIVE_MIC_FALLBACK_MESSAGE,
  LIVE_MIC_RESUME_DELAY_MS,
  LIVE_MIC_UNSUPPORTED_MESSAGE,
  LIVE_OPENING_DELAY_MS,
  LIVE_OPENING_TEXT,
  LIVE_QUESTION_CHIPS,
  LIVE_SETUP_TIMEOUT_MS,
  LIVE_VIDEO_MEDIA_RESOLUTION,
  appendCaption,
  appendUserCaption,
  base64ToBytes,
  buildLiveAudioMessage,
  buildLiveScreenQuestionText,
  buildLiveSetupMessage,
  buildLiveSocketUrlFromToken,
  buildLiveTextMessage,
  buildLiveVideoMessage,
  buildPcmWavBytes,
  concatBytes,
  createLiveSpeechGate,
  liveCaptionText,
  liveFrameNextDelayMs,
  livePhaseBadge,
  liveSocketCloseMessage,
  liveVideoFrameGapOk,
  parseLiveServerMessage,
  pcmBytesToMs,
  pcmChunkFromStream,
  readLiveSocketFrameText,
  redactLiveSecret,
  serializeLiveMessage,
  shouldStartSegment,
  stepLiveSpeechGate,
  type LivePhase,
  type LiveSpeechGate,
} from '@/domain/geminiLive';
import {
  MappingDiagnoseError,
  requestMappingLiveToken,
  type DiagnoseContext,
  type MappingLiveToken,
} from '@/domain/projectionMapping';
import { compressPhotoForDiagnose } from '@/utils/mappingPhoto';
import { colors, themedStyles } from '@/theme/tokens';

/* 몰입 모드(카메라 위 오버레이)는 스킨과 무관하게 항상 어두운 배경 기준 */
/** 한 줄 질문 최대 글자 수 */
const QUESTION_MAX_CHARS = 200;

export type GeminiLiveCoachProps = {
  visible: boolean;
  /** 진단 API 와 같은 현장 정보 — 토큰 발급 때 코치 지시문에 함께 잠긴다 */
  context?: DiagnoseContext;
  onClose: () => void;
};

type PlayerHandle = {
  player: AudioPlayer;
  sub: { remove: () => void };
  file: File;
  timer: ReturnType<typeof setTimeout> | null;
  /** 이 조각의 PCM 바이트 수 · 샘플레이트 (안전 타이머 계산용) */
  pcmBytes: number;
  sampleRate: number;
};

function deleteFileQuietly(file: File | null | undefined) {
  if (!file) return;
  try {
    if (file.exists) file.delete();
  } catch {
    // 이미 지워졌거나 접근할 수 없으면 무시
  }
}

/**
 * 바깥 껍데기 — visible=false 면 아무것도 렌더하지 않는다.
 *  · visible 이 켜졌을 때만 본문을 마운트하고, 꺼지거나 부모가 언마운트하면 본문 effect 정리가 돌아
 *    WebSocket · 재생 조각 · 오디오 세션을 모두 되돌린다.
 */
export function GeminiLiveCoachModal(props: GeminiLiveCoachProps) {
  if (!props.visible) return null;
  return <GeminiLiveCoachSession {...props} visible />;
}

/* ─────────────────────────── 실시간 마이크 스트림 (조건부 마운트) ─────────────────────────── */

/**
 * 이 빌드의 expo-audio 네이티브 모듈에 AudioStream 클래스가 있는지
 *  · useAudioStream 은 `new AudioModule.AudioStream(...)` 을 만든다 — 클래스가 없으면 렌더 중 예외가 나므로
 *    마운트 전에 확인하고, 없으면 실시간 듣기만 조용히 끈다(재생 전용으로 계속).
 */
function hasNativeAudioStream(): boolean {
  try {
    const mod = AudioModule as unknown as { AudioStream?: unknown } | null | undefined;
    return !!mod && typeof mod.AudioStream === 'function';
  } catch {
    return false;
  }
}

export type LiveMicHandle = { stopNow: () => void };

type LiveMicStreamerProps = {
  /** true 면 마이크 스트림을 켠다 · false 면 잠시 멈춘다(AI 가 말하는 동안 — 반이중) */
  active: boolean;
  onBuffer: (buffer: AudioStreamBuffer) => void;
  onStreamingChange: (streaming: boolean) => void;
  /** 스트림 시작 실패 → 부모가 재생 전용 모드로 자동 폴백 */
  onError: (reason: string) => void;
};

/**
 * 실시간 마이크 스트림(16kHz · int16 · mono PCM) 전용 자식 컴포넌트.
 *  · useAudioStream 훅은 이 안에서만 부른다 — 「실시간 듣기」가 꺼져 있거나 연결 전이면 아예 마운트되지 않는다.
 *  · start()/stop() 은 반드시 try/catch 로 감싸고, 실패하면 onError → 부모가 재생 전용으로 폴백한다.
 *  · iOS 구현(node_modules/expo-audio/ios/AudioStream.swift)이 start() 때 AVAudioSession 을 .record 로 잡으므로
 *    AI 음성 재생 전에는 부모가 stopNow() 로 스트림을 먼저 멈춘 뒤 .playback 으로 되돌린다.
 */
const LiveMicStreamer = React.forwardRef<LiveMicHandle, LiveMicStreamerProps>(function LiveMicStreamer(
  { active, onBuffer, onStreamingChange, onError },
  ref,
) {
  const { stream } = useAudioStream({
    sampleRate: LIVE_AUDIO_INPUT_RATE,
    channels: 1,
    encoding: 'int16',
    onBuffer,
  });
  const streamRef = useRef(stream);
  streamRef.current = stream;
  const runningRef = useRef(false);
  const activeRef = useRef(active);
  activeRef.current = active;
  const onStreamingChangeRef = useRef(onStreamingChange);
  onStreamingChangeRef.current = onStreamingChange;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const stopNow = useCallback(() => {
    if (!runningRef.current) return;
    runningRef.current = false;
    try {
      streamRef.current.stop();
    } catch {
      // 이미 멈췄으면 무시
    }
    onStreamingChangeRef.current(false);
  }, []);

  useImperativeHandle(ref, () => ({ stopNow }), [stopNow]);

  useEffect(() => {
    if (!active) {
      stopNow();
      return;
    }
    let cancelled = false;
    const current = streamRef.current;
    const begin = async () => {
      if (runningRef.current) return;
      try {
        await current.start();
        if (cancelled || !activeRef.current) {
          // 시작하는 사이에 멈추거나 언마운트됐다 — 바로 정리
          try {
            current.stop();
          } catch {
            // 무시
          }
          return;
        }
        runningRef.current = true;
        onStreamingChangeRef.current(true);
      } catch {
        runningRef.current = false;
        onStreamingChangeRef.current(false);
        if (!cancelled) onErrorRef.current('start_failed');
      }
    };
    void begin();
    return () => {
      cancelled = true;
      stopNow();
    };
    // stream.id 가 바뀌면(스트림 재생성) 다시 시작한다
  }, [active, stream.id, stopNow]);

  return null;
});

function GeminiLiveCoachSession({ visible, context, onClose }: GeminiLiveCoachProps) {
  const insets = useSafeAreaInsets();
  const [camPerm, requestCamPerm] = useCameraPermissions();
  const camGrantedRef = useRef(false);
  camGrantedRef.current = !!camPerm?.granted;

  /* ── 화면 상태 ── */
  const [phase, setPhaseState] = useState<LivePhase>('requesting');
  const phaseRef = useRef<LivePhase>('requesting');
  const setPhase = useCallback((next: LivePhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const [speakerMuted, setSpeakerMutedState] = useState(false);
  const speakerMutedRef = useRef(false);
  const setSpeakerMuted = useCallback((next: boolean) => {
    speakerMutedRef.current = next;
    setSpeakerMutedState(next);
  }, []);

  const [aiCaption, setAiCaption] = useState('');
  const captionRef = useRef('');
  const [userCaption, setUserCaption] = useState('');
  const userCaptionRef = useRef('');
  const [questionText, setQuestionText] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cardCollapsed, setCardCollapsed] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  /* ── AI 코치 목소리 (토큰 발급 때 서버로 보낸다 — 클라이언트 setup 으로는 못 바꿈) ── */
  /** 화면에 보이는 선택값 — 기본은 「미스리 같은 밝은 목소리」 */
  const [voiceId, setVoiceIdState] = useState(LIVE_DEFAULT_VOICE_ID);
  const voiceIdRef = useRef(LIVE_DEFAULT_VOICE_ID);
  const setVoiceId = useCallback((next: unknown) => {
    const id = resolveLiveVoiceId(next);
    voiceIdRef.current = id;
    setVoiceIdState(id);
  }, []);
  /** 목소리 고르기 시트 열림 */
  const [voiceSheetOpen, setVoiceSheetOpen] = useState(false);
  /** 목소리를 바꿔 다시 연결할 때 새 세션 시작 뒤에 띄울 안내 */
  const voiceNoticeRef = useRef<string | null>(null);

  /* ── 세션 참조 ── */
  const cameraRef = useRef<CameraView>(null);
  const cameraReadyRef = useRef(false);
  const openRef = useRef(false);
  const sessionRef = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const setupDoneRef = useRef(false);
  const sawGoAwayRef = useRef(false);
  /** 이번 세션에서 서버 프레임을 몇 개 받았는지 — setup 타임아웃 진단용 */
  const receivedFrameRef = useRef(0);
  /** onmessage 를 도착 순서대로 디코딩·처리하기 위한 직렬 큐 (Blob 비동기 변환 포함) */
  const frameChainRef = useRef<Promise<void>>(Promise.resolve());

  const frameTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 프레임 캡처는 한 번에 하나만 — 가져오기 요청을 차례대로 줄 세운다 */
  const frameLockRef = useRef<Promise<void>>(Promise.resolve());
  /** 마지막으로 찍은 프레임 — 아주 최근이면 다시 찍지 않고 재사용한다 */
  const lastCaptureRef = useRef<{ base64: string; at: number; usedForTurn: boolean } | null>(null);
  /** 마지막으로 realtimeInput.video 를 보낸 시각 (1 FPS 한도 보호) */
  const lastVideoSentAtRef = useRef(0);
  const setupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openingSentRef = useRef(false);

  /** 이번 세션에서 오디오 세션(재생 모드)을 건드렸는지 — 정리할 때만 재생 모드로 되돌린다 */
  const touchedAudioRef = useRef(false);

  /* ── 실시간 마이크 (손 안 대고 말하기) ── */
  /** 이 빌드에 expo-audio AudioStream 네이티브 클래스가 있는지 (없으면 마이크 기능만 조용히 끔) */
  const [micSupported] = useState(() => hasNativeAudioStream());
  /** 사용자가 원하는 상태 — 기본 ON (Live 연결이 되면 자동으로 마이크가 켜진다) */
  const [micOn, setMicOnState] = useState(true);
  const micOnRef = useRef(true);
  const setMicOn = useCallback((next: boolean) => {
    micOnRef.current = next;
    setMicOnState(next);
  }, []);
  /** 마이크 권한 — 거부되면 조용히 마이크만 끄고 재생 전용으로 계속한다 */
  const [micPerm, setMicPermState] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const micPermRef = useRef<'unknown' | 'granted' | 'denied'>('unknown');
  const setMicPerm = useCallback((next: 'unknown' | 'granted' | 'denied') => {
    micPermRef.current = next;
    setMicPermState(next);
  }, []);
  /** 스트림 시작이 실패하면 true — 재생 전용(질문 칩·입력창)으로 자동 폴백 */
  const [micFailed, setMicFailedState] = useState(false);
  const micFailedRef = useRef(false);
  const setMicFailed = useCallback((next: boolean) => {
    micFailedRef.current = next;
    setMicFailedState(next);
  }, []);
  /** 반이중 스위치 — AI 말이 끝나고 LIVE_MIC_RESUME_DELAY_MS 뒤에 true 가 되어 다시 들어간다 */
  const [micArmed, setMicArmedState] = useState(false);
  const micArmedRef = useRef(false);
  const setMicArmed = useCallback((next: boolean) => {
    micArmedRef.current = next;
    setMicArmedState(next);
  }, []);
  /** 지금 PCM 청크가 실제로 들어오고 있는지 */
  const [micStreaming, setMicStreamingState] = useState(false);
  const micStreamingRef = useRef(false);
  const setMicStreaming = useCallback((next: boolean) => {
    micStreamingRef.current = next;
    setMicStreamingState(next);
  }, []);
  /** LiveMicStreamer 를 멈추는 제어 손잡이 (AI 말이 시작될 때 즉시 stop) */
  const micCtrlRef = useRef<LiveMicHandle | null>(null);
  const micResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * 마이크 RMS 로 보는 말 상태 — 말이 시작되면 첫 인사 글 질문을 거두고, 말이 시작·끝날 때 최신 화면 한 장을 바로 보낸다.
   *  (onMicBuffer 는 useCallback([]) 이라 아래 sendFreshVideoFrame 을 ref 로 부른다)
   */
  const speechGateRef = useRef<LiveSpeechGate>(createLiveSpeechGate());
  const sendFreshVideoFrameRef = useRef<() => void>(() => {});

  /* ── 응답 오디오 재생 ── */
  const playQueueRef = useRef<Uint8Array[]>([]);
  const playPendingBytesRef = useRef(0);
  const playingRef = useRef(false);
  const segmentStartedRef = useRef(false);
  const turnDoneRef = useRef(false);
  const responseActiveRef = useRef(false);
  const inputActiveRef = useRef(false);
  const outputSampleRateRef = useRef(LIVE_AUDIO_OUTPUT_RATE);
  /** 폴백(예전 조각별 AudioPlayer 경로)에서 지금 재생 중인 조각 */
  const playerRef = useRef<PlayerHandle | null>(null);
  /** 폴백: 재생 중에 미리 만들어 둔 다음 조각 */
  const nextHandleRef = useRef<PlayerHandle | null>(null);
  /** 다음 조각을 만드는 중인지 (동시 준비 방지) */
  const preparingRef = useRef(false);
  /** 중단·음소거로 재생을 비울 때마다 올린다 — 이미 시작한 prepare 결과를 버리기 위한 세대 번호 */
  const playEpochRef = useRef(0);
  const segSeqRef = useRef(0);

  /* ── 이어 재생 큐 (AudioPlaylist = AVQueuePlayer · 한 응답을 하나의 플레이어로 끊김 없이 재생) ── */
  /** 지금 응답(turn)의 재생 큐 — 첫 오디오 조각이 준비될 때 만들어지고 응답이 끝나면 정리된다 */
  const playlistRef = useRef<AudioPlaylist | null>(null);
  const playlistStatusSubRef = useRef<{ remove: () => void } | null>(null);
  const playlistTrackSubRef = useRef<{ remove: () => void } | null>(null);
  /** 큐에 붙인 임시 WAV (배열 순서 = 큐의 트랙 인덱스) */
  const playlistFilesRef = useRef<(File | null)[]>([]);
  /** 큐에 첫 조각을 넣고 play() 를 시작했는지 */
  const queueStartedRef = useRef(false);
  /** 큐가 지금 재생 중인지 (마지막 조각이 끝나 didJustFinish 가 오면 false) */
  const queuePlayingRef = useRef(false);
  /** 도착이 늦어 큐가 재생 도중 바닥났는지 — 다음 조각이 오면 문턱을 기다리지 않고 바로 이어 붙인다 */
  const queueDrainedRef = useRef(false);
  /** 이 빌드에서 AudioPlaylist 를 쓸 수 없으면 true — 예전 조각별 createAudioPlayer 경로로 폴백 */
  const playlistBrokenRef = useRef(false);
  /** 렌더마다 갱신되는 큐 이벤트 핸들러 — 네이티브 리스너가 항상 최신 함수를 부르도록 */
  const playlistStatusHandlerRef = useRef<(status: AudioPlaylistStatus) => void>(() => {});
  const playlistTrackHandlerRef = useRef<(e: { previousIndex: number; currentIndex: number }) => void>(() => {});

  /* ── 타이머 정리 ── */
  const clearTimer = (ref: React.MutableRefObject<ReturnType<typeof setTimeout> | null>) => {
    if (ref.current) {
      clearTimeout(ref.current);
      ref.current = null;
    }
  };

  /* ─────────────────────────── 실시간 마이크 제어 (반이중 · 안전 가드) ─────────────────────────── */

  /** 마이크 스트림을 바로 멈추고 다시 듣기 예약을 거둔다 (AI 가 말하기 시작할 때 · 백그라운드 전환) */
  const stopMicNow = useCallback(() => {
    if (micResumeTimerRef.current) {
      clearTimeout(micResumeTimerRef.current);
      micResumeTimerRef.current = null;
    }
    setMicArmed(false);
    try {
      micCtrlRef.current?.stopNow();
    } catch {
      // 무시
    }
  }, [setMicArmed]);

  /**
   * AI 말이 끝난 뒤 마이크를 다시 켜도록 예약한다.
   *  · expo-audio 가 오디오 조각을 정리하며 세션을 100ms 뒤 비활성화하는 지연 작업과 겹치지 않도록
   *    LIVE_MIC_RESUME_DELAY_MS 만큼 쉬었다가 켠다.
   *  · 첫 연결(setupComplete)에는 기다릴 필요가 없어 0ms 로 바로 켠다.
   */
  const scheduleMicRearm = (delayMs: number = LIVE_MIC_RESUME_DELAY_MS) => {
    if (micResumeTimerRef.current) {
      clearTimeout(micResumeTimerRef.current);
      micResumeTimerRef.current = null;
    }
    micResumeTimerRef.current = setTimeout(() => {
      micResumeTimerRef.current = null;
      if (!openRef.current || phaseRef.current !== 'listening') return;
      if (!micOnRef.current || micFailedRef.current || micPermRef.current !== 'granted') return;
      setMicArmed(true);
    }, Math.max(0, delayMs));
  };

  /**
   * 마이크 버퍼(보통 100ms = 1600샘플) → 16kHz·16bit mono PCM 청크 → realtimeInput.audio
   *  · listening 이고 스트림이 실제 돌고 있을 때만 보낸다 (AI 말하는 동안은 스트림이 멈춰 있음)
   *  · 청크의 RMS 로 말의 시작·끝을 감지한다 — 말이 시작되면 「첫 인사」 글 질문을 거두고,
   *    말이 시작되거나 끝나는 순간 최신 카메라 프레임 한 장을 바로 보내 서버가 지금 화면을 보고 답하게 한다.
   */
  const onMicBuffer = useCallback((buffer: AudioStreamBuffer) => {
    if (!openRef.current || !micStreamingRef.current) return;
    if (phaseRef.current !== 'listening' || !setupDoneRef.current) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1) return;
    try {
      const chunk = pcmChunkFromStream(buffer.data, buffer.sampleRate, buffer.channels, LIVE_AUDIO_INPUT_RATE);
      if (!chunk) return;
      ws.send(serializeLiveMessage(buildLiveAudioMessage(chunk.pcmBase64, LIVE_AUDIO_INPUT_RATE)));
      const step = stepLiveSpeechGate(speechGateRef.current, chunk.rms, Date.now());
      speechGateRef.current = step.state;
      if (step.speechStarted) {
        // 사용자가 먼저 말을 걸었으면 「첫 인사」 글 질문은 보내지 않는다(말 중간에 글 질문이 끼어들지 않게)
        if (openingTimerRef.current) {
          clearTimeout(openingTimerRef.current);
          openingTimerRef.current = null;
        }
        sendFreshVideoFrameRef.current?.();
      } else if (step.speechEnded) {
        // 말을 마친 직후의 「지금 화면」 — 서버가 답을 만들기 전에 도착하도록 바로 찍어 보낸다
        sendFreshVideoFrameRef.current?.();
      }
    } catch {
      // 보내지 못한 조각은 다음 조각으로 이어 간다
    }
  }, []);

  /** LiveMicStreamer 가 스트림 시작/정지를 알려 준다 */
  const handleMicStreamingChange = useCallback(
    (streaming: boolean) => {
      setMicStreaming(streaming);
      if (streaming) touchedAudioRef.current = true;
    },
    [setMicStreaming],
  );

  /** LiveMicStreamer 가 스트림 시작에 실패하면 — 재생 전용 모드로 자동 폴백한다 */
  const handleMicError = useCallback(
    (_reason: string) => {
      setMicStreaming(false);
      setMicArmed(false);
      setMicFailed(true);
      setNotice(LIVE_MIC_FALLBACK_MESSAGE);
      // 스트림이 세션을 .record 로 잡았을 수 있으니 재생 모드(.playback)로 되돌린다
      try {
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, interruptionMode: 'doNotMix' }).catch(() => {});
      } catch {
        // 무시
      }
    },
    [setMicArmed, setMicFailed, setMicStreaming],
  );

  /* ─────────────────────────── 응답 오디오 재생 (PCM → WAV → 이어 재생 큐 AudioPlaylist) ─────────────────────────── */

  /* ── 이어 재생 큐 (AudioPlaylist = 네이티브 AVQueuePlayer) ── */

  /** 지금 응답의 재생 큐 · 리스너 · 임시 WAV 를 모두 정리한다 (응답 끝 · 중단 · 음소거 · 나가기) */
  const disposePlaylist = useCallback(() => {
    const pl = playlistRef.current;
    playlistRef.current = null;
    try {
      playlistStatusSubRef.current?.remove();
    } catch {
      // 무시
    }
    playlistStatusSubRef.current = null;
    try {
      playlistTrackSubRef.current?.remove();
    } catch {
      // 무시
    }
    playlistTrackSubRef.current = null;
    queueStartedRef.current = false;
    queuePlayingRef.current = false;
    queueDrainedRef.current = false;
    if (pl) {
      try {
        pl.pause();
      } catch {
        // 무시
      }
      try {
        pl.destroy();
      } catch {
        // 무시
      }
    }
    const files = playlistFilesRef.current;
    playlistFilesRef.current = [];
    for (const f of files) deleteFileQuietly(f);
  }, []);

  /**
   * 이번 응답의 재생 큐를 만든다 — 응답마다 AudioPlaylist 하나만 만들어 모든 조각을 add({ uri }) 로 이어 붙인다.
   *  · 조각 사이 전환은 네이티브 AVQueuePlayer 가 다음 항목을 미리 준비해 처리하므로 JS 플레이어 교체·세션 전환이 없다.
   *  · 만들어지지 않으면 playlistBrokenRef=true — 예전 조각별 createAudioPlayer 경로로 자동 폴백한다.
   */
  const ensurePlaylist = (): AudioPlaylist | null => {
    if (playlistRef.current) return playlistRef.current;
    if (playlistBrokenRef.current) return null;
    try {
      const pl = createAudioPlaylist({ sources: [], updateInterval: 250, loop: 'none' });
      playlistFilesRef.current = [];
      playlistStatusSubRef.current = pl.addListener('playlistStatusUpdate', (status: AudioPlaylistStatus) => {
        playlistStatusHandlerRef.current(status);
      });
      playlistTrackSubRef.current = pl.addListener(
        'trackChanged',
        (e: { previousIndex: number; currentIndex: number }) => {
          playlistTrackHandlerRef.current(e);
        },
      );
      playlistRef.current = pl;
      return pl;
    } catch {
      playlistBrokenRef.current = true;
      return null;
    }
  };

  /**
   * 재생 큐가 마지막 조각까지 다 재생했을 때 (playlistStatusUpdate.didJustFinish).
   *  · turnComplete 까지 왔으면 응답 끝 → finishSpeaking()
   *  · 아직 말이 끝나지 않았으면(도착이 늦어 큐가 바닥남) 문턱을 기다리지 않고 남은 오디오를 바로 이어 붙인다
   */
  const handlePlaylistStatus = (status: AudioPlaylistStatus) => {
    if (!status.didJustFinish) return;
    if (!playlistRef.current) return;
    queuePlayingRef.current = false;
    if (!openRef.current || speakerMutedRef.current) return;
    if (turnDoneRef.current && playPendingBytesRef.current <= 0 && !preparingRef.current) {
      finishSpeaking();
      return;
    }
    queueDrainedRef.current = true;
    pumpPlayback();
  };

  /** 다음 트랙으로 넘어가면 이미 끝난 트랙의 임시 WAV 를 지운다 */
  const handlePlaylistTrackChanged = (e: { previousIndex: number; currentIndex: number }) => {
    if (!(e.previousIndex >= 0) || e.previousIndex === e.currentIndex) return;
    const files = playlistFilesRef.current;
    const done = files[e.previousIndex];
    if (done) {
      files[e.previousIndex] = null;
      deleteFileQuietly(done);
    }
  };

  playlistStatusHandlerRef.current = handlePlaylistStatus;
  playlistTrackHandlerRef.current = handlePlaylistTrackChanged;

  /**
   * 준비한 WAV 를 재생 큐에 붙인다 — 첫 조각이거나 큐가 바닥난 뒤면 곧바로 play() 로 이어 재생한다.
   *  · add/play 가 네이티브에서 실패하면 false (부모가 예전 조각별 AudioPlayer 경로로 폴백)
   */
  const enqueuePlaylistFile = (file: File): boolean => {
    const pl = ensurePlaylist();
    if (!pl) return false;
    try {
      pl.add({ uri: file.uri });
      playlistFilesRef.current.push(file);
      if (!queueStartedRef.current || !queuePlayingRef.current) {
        queueStartedRef.current = true;
        queuePlayingRef.current = true;
        queueDrainedRef.current = false;
        pl.play();
      }
      return true;
    } catch {
      return false;
    }
  };

  /** PCM 조각 → 임시 WAV 파일 (재생 큐에 붙이기 직전까지 · 캐시 폴더) */
  const preparePlaylistFile = async (
    pcm: Uint8Array,
    sampleRate: number,
    session: number,
  ): Promise<File | null> => {
    const seq = ++segSeqRef.current;
    const file = new File(Paths.cache, `laim-live-${session}-${seq}.wav`);
    try {
      const wav = buildPcmWavBytes(pcm, sampleRate, 1);
      if (file.exists) file.delete();
      file.create({ overwrite: true, intermediates: true });
      await file.write(wav);
      if (!openRef.current || session !== sessionRef.current || speakerMutedRef.current) {
        deleteFileQuietly(file);
        return null;
      }
      return file;
    } catch {
      deleteFileQuietly(file);
      return null;
    }
  };

  /* ── 폴백: 조각별 createAudioPlayer (AudioPlaylist 를 못 쓸 때만) ── */

  /** 조각 하나의 리소스 정리 (타이머 · 상태 리스너 · 플레이어 · 임시 WAV) */
  const releaseHandle = useCallback((handle: PlayerHandle | null) => {
    if (!handle) return;
    if (handle.timer) {
      clearTimeout(handle.timer);
      handle.timer = null;
    }
    try {
      handle.sub.remove();
    } catch {
      // 무시
    }
    try {
      handle.player.pause();
    } catch {
      // 무시
    }
    try {
      handle.player.remove();
    } catch {
      // 무시
    }
    deleteFileQuietly(handle.file);
  }, []);

  /** 모든 재생 상태를 비운다 (중단 · 음소거 · 나가기) */
  const clearPlayback = useCallback(() => {
    playEpochRef.current += 1;
    playQueueRef.current = [];
    playPendingBytesRef.current = 0;
    playingRef.current = false;
    preparingRef.current = false;
    segmentStartedRef.current = false;
    const current = playerRef.current;
    playerRef.current = null;
    releaseHandle(current);
    const next = nextHandleRef.current;
    nextHandleRef.current = null;
    releaseHandle(next);
    disposePlaylist();
  }, [releaseHandle, disposePlaylist]);

  /** 스피커 재생 모드 (.playback · 무음 스위치와 무관하게 스피커로 크게 · 녹음은 하지 않는다) */
  const ensurePlaybackMode = async () => {
    try {
      touchedAudioRef.current = true;
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, interruptionMode: 'doNotMix' });
    } catch {
      // 세션 전환이 실패해도 재생은 시도한다
    }
  };

  const finishSpeaking = () => {
    if (phaseRef.current !== 'speaking') return;
    turnDoneRef.current = false;
    responseActiveRef.current = false;
    segmentStartedRef.current = false;
    // 재생 큐 · 리스너 · 임시 WAV 정리 (다음 응답은 새 큐로 이어 재생한다)
    disposePlaylist();
    setPhase('listening');
    // 반이중: AI 말이 끝나면 잠시 뒤 마이크를 다시 켠다
    scheduleMicRearm();
  };

  /** 재생이 끝난 조각을 정리하고, 미리 준비해 둔 다음 조각이 있으면 곧바로 이어 재생한다 */
  const onSegmentFinished = (handle: PlayerHandle) => {
    if (playerRef.current !== handle) return;
    playerRef.current = null;
    releaseHandle(handle);
    playingRef.current = false;
    const next = nextHandleRef.current;
    if (next) {
      nextHandleRef.current = null;
      startHandle(next);
    }
    pumpPlayback();
  };

  /** 준비된 조각을 실제로 재생 — 끝나면 didJustFinish(또는 안전 타이머)가 onSegmentFinished 를 부른다 */
  const startHandle = (handle: PlayerHandle) => {
    playerRef.current = handle;
    playingRef.current = true;
    if (handle.timer) clearTimeout(handle.timer);
    handle.timer = setTimeout(
      () => {
        if (playerRef.current === handle) onSegmentFinished(handle);
      },
      Math.max(1500, pcmBytesToMs(handle.pcmBytes, handle.sampleRate) + 1200),
    );
    try {
      handle.player.play();
    } catch {
      if (playerRef.current === handle) onSegmentFinished(handle);
    }
  };

  /**
   * 응답 오디오 조각(PCM) → 44바이트 WAV 헤더 + PCM → 캐시 폴더 임시 파일 → createAudioPlayer({ uri })
   *  · 재생은 startHandle 에서 — 재생 중에 다음 조각을 미리 만들어 두면 조각 사이 끊김이 거의 없다
   */
  const prepareSegment = async (pcm: Uint8Array, sampleRate: number, session: number): Promise<PlayerHandle | null> => {
    const seq = ++segSeqRef.current;
    const file = new File(Paths.cache, `laim-live-${session}-${seq}.wav`);
    let player: AudioPlayer | null = null;
    try {
      const wav = buildPcmWavBytes(pcm, sampleRate, 1);
      if (file.exists) file.delete();
      file.create({ overwrite: true, intermediates: true });
      await file.write(wav);
      if (!openRef.current || session !== sessionRef.current || speakerMutedRef.current) {
        deleteFileQuietly(file);
        return null;
      }
      await ensurePlaybackMode();
      if (!openRef.current || session !== sessionRef.current || speakerMutedRef.current) {
        deleteFileQuietly(file);
        return null;
      }
      // keepAudioSessionActive: 조각이 끝나도 세션을 바로 내리지 않는다 (다음 조각 재생이 세션 비활성화와 겹치지 않게)
      player = createAudioPlayer({ uri: file.uri }, { updateInterval: 100, keepAudioSessionActive: true });
      const created: PlayerHandle = {
        player,
        sub: { remove: () => {} },
        file,
        timer: null,
        pcmBytes: pcm.length,
        sampleRate,
      };
      created.sub = player.addListener('playbackStatusUpdate', (status: AudioStatus) => {
        if (playerRef.current === created && status.didJustFinish) onSegmentFinished(created);
      });
      return created;
    } catch {
      if (player) {
        try {
          player.remove();
        } catch {
          // 무시
        }
      }
      deleteFileQuietly(file);
      return null;
    }
  };

  /**
   * 쌓인 오디오에서 재생 조각 하나를 떼어 낸다
   *  · 첫 조각 800ms · 다음 조각 600ms · turnComplete 뒤에는 남은 만큼
   *  · forceFlush: 재생 큐가 바닥난 뒤에 온 오디오 — 문턱에 못 미쳐도 바로 이어 붙인다
   */
  const takeSegmentPcm = (forceFlush = false): { pcm: Uint8Array; sampleRate: number } | null => {
    const pending = playPendingBytesRef.current;
    if (pending <= 0) return null;
    const sampleRate = outputSampleRateRef.current || LIVE_AUDIO_OUTPUT_RATE;
    if (!shouldStartSegment(pending, sampleRate, turnDoneRef.current, !segmentStartedRef.current, forceFlush)) return null;
    const pcm = concatBytes(playQueueRef.current);
    playQueueRef.current = [];
    playPendingBytesRef.current = 0;
    const evenLen = pcm.length - (pcm.length % 2);
    if (evenLen < 2) return null;
    segmentStartedRef.current = true;
    return { pcm: evenLen === pcm.length ? pcm : pcm.subarray(0, evenLen), sampleRate };
  };

  /**
   * 기본 재생 경로 — 쌓인 오디오를 재생 큐(AudioPlaylist = AVQueuePlayer) 하나에 이어 붙인다.
   *  · 조각을 만들고(임시 WAV) 맞으면 큐에 add({uri}) → 첫 조각 또는 바닥난 뒤면 play()
   *  · turnComplete 가 오면 남은 오디오를 바로 붙이고, 끝까지 재생되면(didJustFinish) finishSpeaking()
   */
  const pumpPlaylistPlayback = () => {
    if (!openRef.current || speakerMutedRef.current) return;
    // 조각을 만드는 중이면 끝날 때까지 기다린다 (완료 콜백이 이어서 처리)
    if (preparingRef.current) return;

    const forceFlush = queueDrainedRef.current && segmentStartedRef.current;
    const seg = takeSegmentPcm(forceFlush);
    if (!seg) {
      // 남은 오디오가 없고 AI 가 말을 마쳤으면 다시 듣기로 돌아간다
      if (turnDoneRef.current && playPendingBytesRef.current <= 0 && !queuePlayingRef.current) {
        finishSpeaking();
      }
      return;
    }
    preparingRef.current = true;
    const session = sessionRef.current;
    const epoch = playEpochRef.current;
    void preparePlaylistFile(seg.pcm, seg.sampleRate, session).then((file) => {
      preparingRef.current = false;
      if (epoch !== playEpochRef.current) {
        deleteFileQuietly(file);
        return;
      }
      if (!file) {
        if (
          openRef.current &&
          phaseRef.current === 'speaking' &&
          turnDoneRef.current &&
          playPendingBytesRef.current <= 0 &&
          !queuePlayingRef.current
        ) {
          finishSpeaking();
        }
        return;
      }
      if (!openRef.current || session !== sessionRef.current || speakerMutedRef.current) {
        deleteFileQuietly(file);
        return;
      }
      if (!enqueuePlaylistFile(file)) {
        // AudioPlaylist 를 못 쓰면 조각별 AudioPlayer 경로로 자동 폴백한다 — 이번 조각은 큐 앞으로 되돌려 잃지 않는다
        deleteFileQuietly(file);
        playlistBrokenRef.current = true;
        disposePlaylist();
        playQueueRef.current.unshift(seg.pcm);
        playPendingBytesRef.current += seg.pcm.length;
        pumpLegacyPlayback();
        return;
      }
      // 문턱만큼 더 쌓였으면 다음 조각도 이어서 큐에 붙인다
      pumpPlaylistPlayback();
    });
  };

  /** 폴백 재생 경로 — 조각마다 createAudioPlayer 를 만들어 차례로 재생 (AudioPlaylist 를 못 쓸 때만) */
  const pumpLegacyPlayback = () => {
    if (!openRef.current) return;
    if (speakerMutedRef.current) {
      playQueueRef.current = [];
      playPendingBytesRef.current = 0;
      const mutedNext = nextHandleRef.current;
      nextHandleRef.current = null;
      releaseHandle(mutedNext);
      if (phaseRef.current === 'speaking' && turnDoneRef.current && !playingRef.current) finishSpeaking();
      return;
    }

    if (playingRef.current) {
      // 재생 중 — 다음 조각을 미리 만들어 둔다 (조각 사이 끊김 최소화)
      if (nextHandleRef.current || preparingRef.current) return;
      const seg = takeSegmentPcm();
      if (!seg) return;
      preparingRef.current = true;
      const session = sessionRef.current;
      const epoch = playEpochRef.current;
      void prepareSegment(seg.pcm, seg.sampleRate, session).then((handle) => {
        preparingRef.current = false;
        if (!handle) return;
        if (epoch !== playEpochRef.current) {
          releaseHandle(handle);
          return;
        }
        if (!openRef.current || session !== sessionRef.current || speakerMutedRef.current) {
          releaseHandle(handle);
          return;
        }
        if (playingRef.current && !nextHandleRef.current) {
          nextHandleRef.current = handle;
        } else if (!playingRef.current && !playerRef.current) {
          startHandle(handle);
        } else {
          releaseHandle(handle);
        }
      });
      return;
    }

    // 조각을 만드는 중이면 끝날 때까지 기다린다 (완료 콜백이 이어서 처리)
    if (preparingRef.current) return;

    // 미리 준비해 둔 조각이 있으면 곧바로 재생
    const ready = nextHandleRef.current;
    if (ready) {
      nextHandleRef.current = null;
      startHandle(ready);
      return;
    }

    const seg = takeSegmentPcm();
    if (seg) {
      preparingRef.current = true;
      const session = sessionRef.current;
      const epoch = playEpochRef.current;
      void prepareSegment(seg.pcm, seg.sampleRate, session).then((handle) => {
        preparingRef.current = false;
        if (epoch !== playEpochRef.current) {
          releaseHandle(handle);
          return;
        }
        if (!handle) {
          if (
            openRef.current &&
            phaseRef.current === 'speaking' &&
            turnDoneRef.current &&
            playPendingBytesRef.current <= 0 &&
            !playingRef.current
          ) {
            finishSpeaking();
          }
          return;
        }
        if (!openRef.current || session !== sessionRef.current || speakerMutedRef.current) {
          releaseHandle(handle);
          return;
        }
        if (!playingRef.current && !playerRef.current) {
          startHandle(handle);
        } else if (!nextHandleRef.current) {
          nextHandleRef.current = handle;
        } else {
          releaseHandle(handle);
        }
        pumpLegacyPlayback();
      });
      return;
    }

    // 남은 오디오가 없고 AI 가 말을 마쳤으면 다시 카메라 보기로 돌아간다
    if (playPendingBytesRef.current <= 0 && turnDoneRef.current && phaseRef.current === 'speaking') {
      finishSpeaking();
    }
  };

  /** 쌓인 응답 오디오를 재생 — 이어 재생 큐(AudioPlaylist) 로 한 응답을 끊김 없이 재생하고, turnComplete 면 다시 듣기로 돌아간다 */
  const pumpPlayback = () => {
    if (!openRef.current) return;
    if (speakerMutedRef.current) {
      playQueueRef.current = [];
      playPendingBytesRef.current = 0;
      const mutedNext = nextHandleRef.current;
      nextHandleRef.current = null;
      releaseHandle(mutedNext);
      if (phaseRef.current === 'speaking' && turnDoneRef.current && !playingRef.current && !queuePlayingRef.current) {
        finishSpeaking();
      }
      return;
    }
    if (!playlistBrokenRef.current) {
      pumpPlaylistPlayback();
      return;
    }
    pumpLegacyPlayback();
  };

  /* ─────────────────────────── 서버 이벤트 처리 ─────────────────────────── */

  const beginResponse = () => {
    if (responseActiveRef.current) return;
    responseActiveRef.current = true;
    captionRef.current = '';
    setAiCaption('');
    inputActiveRef.current = false;
    turnDoneRef.current = false;
    segmentStartedRef.current = false;
    if (phaseRef.current === 'listening') {
      // 반이중: AI 가 말하기 시작하면 마이크 스트림을 즉시 멈춘다
      //  (expo-audio iOS AudioStream 이 세션을 .record 로 잡고 있어 스피커 재생이 묻힘 → .playback 으로 전환)
      stopMicNow();
      setPhase('speaking');
    }
    // 스피커 재생 모드(.playback)는 응답이 시작될 때 한 번만 전환한다 (조각마다 setAudioModeAsync 를 부르지 않음)
    void ensurePlaybackMode();
  };

  const onModelAudio = (data: string, sampleRate: number) => {
    beginResponse();
    if (sampleRate > 0) outputSampleRateRef.current = sampleRate;
    if (speakerMutedRef.current) return;
    const bytes = base64ToBytes(data);
    const evenLen = bytes.length - (bytes.length % 2);
    if (evenLen < 2) return;
    playQueueRef.current.push(evenLen === bytes.length ? bytes : bytes.subarray(0, evenLen));
    playPendingBytesRef.current += evenLen;
    pumpPlayback();
  };

  const onOutputText = (text: string) => {
    beginResponse();
    captionRef.current = appendCaption(captionRef.current, text);
    setAiCaption(captionRef.current);
  };

  const onInputText = (text: string) => {
    clearTimer(openingTimerRef);
    if (!inputActiveRef.current) {
      inputActiveRef.current = true;
      userCaptionRef.current = '';
    }
    userCaptionRef.current = appendUserCaption(userCaptionRef.current, text);
    setUserCaption(userCaptionRef.current);
  };

  const onTurnComplete = () => {
    if (!responseActiveRef.current) return; // 이미 끝난 응답에 늦게 온 turnComplete 는 무시
    turnDoneRef.current = true;
    if (phaseRef.current === 'speaking') pumpPlayback();
  };

  const onInterrupted = () => {
    clearPlayback();
    turnDoneRef.current = false;
    responseActiveRef.current = false;
    if (phaseRef.current === 'speaking') {
      setPhase('listening');
      scheduleMicRearm();
    }
  };

  /* ─────────────────────────── 카메라 프레임 (지금 화면을 Gemini 에게) ─────────────────────────── */

  /** 카메라로 지금 화면을 찍을 수 있는 상태인지 */
  const canCaptureLiveFrame = (): boolean =>
    openRef.current && !!camGrantedRef.current && cameraReadyRef.current && !!cameraRef.current;

  /**
   * 지금 카메라에 보이는 화면 한 장 → 긴 변 1280px · JPEG 0.55 base64 (실패하면 null)
   *  · takePictureAsync 는 원본 크기로 찍기만 하고(base64 안 씀 → 큰 base64 문자열을 JS 로 안 넘김),
   *    compressPhotoForDiagnose 가 긴 변을 줄이고(EXIF 회전 반영) LIVE_FRAME_QUALITY 로 다시 압축한다.
   *  · 결과가 LIVE_FRAME_MAX_BASE64_CHARS 를 넘으면 품질을 낮춰 다시 압축한다.
   */
  const doCaptureLiveFrame = async (session: number): Promise<string | null> => {
    const cam = cameraRef.current;
    if (!camGrantedRef.current || !cameraReadyRef.current || !cam) return null;
    const shot = await cam.takePictureAsync({
      quality: LIVE_FRAME_CAPTURE_QUALITY,
      base64: false,
      shutterSound: false,
      skipProcessing: true,
    });
    if (!openRef.current || session !== sessionRef.current) return null;
    if (!shot?.uri) return null;
    const compressed = await compressPhotoForDiagnose(shot.uri, shot.width ?? null, shot.height ?? null, {
      maxSide: LIVE_FRAME_MAX_SIDE,
      quality: LIVE_FRAME_QUALITY,
      maxBase64Chars: LIVE_FRAME_MAX_BASE64_CHARS,
    });
    const comma = compressed.dataUrl.indexOf(',');
    return comma >= 0 ? compressed.dataUrl.slice(comma + 1) : null;
  };

  /**
   * 최신 프레임 base64 를 가져온다 — 캡처는 한 번에 하나만 돌고(frameLockRef),
   * 방금 찍은 프레임이 reuseWithinMs 안이면 다시 찍지 않고 쓴다.
   *  · forTurn: 글 질문·첫 인사 턴에 사진으로 붙일 캡처 — 같은 캡처를 두 턴이 나눠 쓰지 않는다(usedForTurn)
   */
  const getLiveFrameBase64 = (
    session: number,
    opts?: { reuseWithinMs?: number; forTurn?: boolean },
  ): Promise<string | null> => {
    const run = frameLockRef.current
      .catch(() => {})
      .then(async (): Promise<string | null> => {
        if (!openRef.current || session !== sessionRef.current || !canCaptureLiveFrame()) return null;
        const last = lastCaptureRef.current;
        const reuseMs = Math.max(0, opts?.reuseWithinMs ?? 0);
        if (last && Date.now() - last.at <= reuseMs && (!opts?.forTurn || !last.usedForTurn)) {
          if (opts?.forTurn) last.usedForTurn = true;
          return last.base64;
        }
        let base64: string | null = null;
        try {
          base64 = await doCaptureLiveFrame(session);
        } catch {
          base64 = null;
        }
        if (!base64 || !openRef.current || session !== sessionRef.current) return null;
        lastCaptureRef.current = { base64, at: Date.now(), usedForTurn: !!opts?.forTurn };
        return base64;
      });
    frameLockRef.current = run.then(() => undefined).catch(() => undefined);
    return run;
  };

  /** realtimeInput.video 한 장을 보낸다 — 1 FPS 한도(LIVE_FRAME_MIN_GAP_MS) 안에서만. 보냈으면 true */
  const sendLiveVideoFrame = (session: number, base64: string): boolean => {
    if (!base64) return false;
    if (!liveVideoFrameGapOk(lastVideoSentAtRef.current, Date.now())) return false;
    if (!openRef.current || session !== sessionRef.current || !setupDoneRef.current) return false;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1) return false;
    try {
      ws.send(serializeLiveMessage(buildLiveVideoMessage(base64, 'image/jpeg', LIVE_VIDEO_MEDIA_RESOLUTION)));
    } catch {
      return false;
    }
    lastVideoSentAtRef.current = Date.now();
    return true;
  };

  const scheduleFrame = (delayMs: number) => {
    clearTimer(frameTimerRef);
    if (!openRef.current) return;
    frameTimerRef.current = setTimeout(() => {
      frameTimerRef.current = null;
      void runPeriodicFrame();
    }, Math.max(0, delayMs));
  };

  /**
   * 주기 프레임 한 장 — 지금 화면을 찍어 realtimeInput.video 로 보내고, 캡처에 걸린 시간을 빼서
   * 「시작 간격」이 LIVE_FRAME_INTERVAL_MS 에 가깝게 다음 주기를 잡는다.
   */
  const runPeriodicFrame = async () => {
    if (!openRef.current) return;
    const session = sessionRef.current;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1 || !setupDoneRef.current) {
      scheduleFrame(600);
      return;
    }
    if (!canCaptureLiveFrame()) {
      scheduleFrame(900);
      return;
    }
    const startedAt = Date.now();
    const base64 = await getLiveFrameBase64(session);
    if (!openRef.current || session !== sessionRef.current) return;
    if (base64) sendLiveVideoFrame(session, base64);
    if (openRef.current && session === sessionRef.current) {
      scheduleFrame(liveFrameNextDelayMs(Date.now() - startedAt));
    }
  };

  /**
   * 말을 걸기 시작했거나 말을 마친 순간 — 다음 주기를 기다리지 않고 지금 화면 한 장을 바로 보낸다.
   *  · 방금 찍은 프레임(LIVE_FRAME_REUSE_MAX_AGE_MS 안)이 있으면 그걸 쓰고, 1 FPS 한도는 sendLiveVideoFrame 이 지킨다.
   *  · 보낸 뒤 다음 주기 프레임은 그 뒤 LIVE_FRAME_INTERVAL_MS 부터.
   */
  const sendFreshVideoFrame = () => {
    if (!openRef.current || !setupDoneRef.current) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1) return;
    if (!canCaptureLiveFrame()) return;
    const session = sessionRef.current;
    void getLiveFrameBase64(session, { reuseWithinMs: LIVE_FRAME_REUSE_MAX_AGE_MS })
      .then((base64) => {
        if (!base64 || !openRef.current || session !== sessionRef.current) return;
        if (sendLiveVideoFrame(session, base64)) scheduleFrame(LIVE_FRAME_INTERVAL_MS);
      })
      .catch(() => {});
  };
  // onMicBuffer(useCallback([])) 가 항상 최신 함수를 부르도록 (playlistStatusHandlerRef 와 같은 패턴)
  sendFreshVideoFrameRef.current = sendFreshVideoFrame;

  /**
   * 글 턴 하나를 보낸다 — 카메라가 있으면 지금 화면 한 장을 같은 턴에 inlineData 사진으로 붙이고(모델이 확실히 보게),
   * 질문이면 앞에 화면 확인 지침(LIVE_SCREEN_LOOK_NOTE)을 보탠다.
   *  · 실측: realtimeInput.video 로 보낸 프레임은 바로 뒤 clientContent 질문 턴에 붙지 않는다(시각 토큰 0).
   *    같은 턴 parts 에 inlineData 로 붙이면 질문과 함께 그대로 보인다(1064토큰).
   */
  const sendTextTurnWithScreen = async (text: string, opts?: { guide?: boolean; abortIfSpeech?: boolean }): Promise<boolean> => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1 || !setupDoneRef.current) return false;
    const session = sessionRef.current;
    let frame: string | null = null;
    if (canCaptureLiveFrame()) {
      try {
        // forTurn: 방금 찍은 프레임도 「사진」으로는 아직 안 쓴 경우에만 재사용하고, 새로 찍어 최대한 지금 화면을 쓴다
        frame = await getLiveFrameBase64(session, { forTurn: true, reuseWithinMs: LIVE_FRAME_REUSE_MAX_AGE_MS });
      } catch {
        frame = null;
      }
    }
    if (!openRef.current || session !== sessionRef.current) return false;
    // 첫 인사: 사진을 찍는 사이에 사용자가 먼저 말을 걸었으면 글 질문은 보내지 않는다
    if (opts?.abortIfSpeech && speechGateRef.current.inSpeech) return false;
    const live = wsRef.current;
    if (!live || live.readyState !== 1 || !setupDoneRef.current) return false;
    const body = frame && opts?.guide !== false ? buildLiveScreenQuestionText(text) : (text ?? '').trim();
    try {
      live.send(
        serializeLiveMessage(buildLiveTextMessage(body, frame ? { data: frame, mimeType: 'image/jpeg' } : undefined)),
      );
    } catch {
      return false;
    }
    // 방금 프레임을 턴에 썼으니 다음 주기 프레임은 그 뒤부터 (같은 화면을 곧바로 또 보내지 않게)
    if (frame) scheduleFrame(LIVE_FRAME_INTERVAL_MS);
    return true;
  };

  const sendOpeningGreeting = () => {
    if (openingSentRef.current || responseActiveRef.current) return;
    if (phaseRef.current !== 'listening' || !setupDoneRef.current) return;
    if (speechGateRef.current.inSpeech) return;
    openingSentRef.current = true;
    void sendTextTurnWithScreen(LIVE_OPENING_TEXT, { guide: false, abortIfSpeech: true }).then((sent) => {
      if (!sent) openingSentRef.current = false;
    });
  };

  /* ─────────────────────────── 세션 시작 · 정리 ─────────────────────────── */

  const cleanupSession = () => {
    openRef.current = false;
    sessionRef.current += 1;
    setupDoneRef.current = false;
    clearTimer(frameTimerRef);
    clearTimer(setupTimerRef);
    clearTimer(openingTimerRef);
    clearTimer(micResumeTimerRef);
    lastCaptureRef.current = null;
    // 마이크 스트림을 먼저 멈춘다 (스트림이 세션을 .record 로 잡고 있으면 아래 .playback 전환이 묻힌다)
    setMicArmed(false);
    setMicStreaming(false);
    speechGateRef.current = createLiveSpeechGate();
    try {
      micCtrlRef.current?.stopNow();
    } catch {
      // 무시
    }
    clearPlayback();
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        // 무시
      }
    }
    // 오디오 세션을 재생 모드로 되돌려 둔다 (다음에 쓰는 TTS·다른 앱 소리가 묻히지 않게)
    if (touchedAudioRef.current) {
      touchedAudioRef.current = false;
      try {
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, interruptionMode: 'doNotMix' }).catch(() => {});
      } catch {
        // 무시
      }
    }
  };

  const failSession = (message: string) => {
    openRef.current = false;
    sessionRef.current += 1;
    setupDoneRef.current = false;
    clearTimer(frameTimerRef);
    clearTimer(setupTimerRef);
    clearTimer(openingTimerRef);
    clearTimer(micResumeTimerRef);
    lastCaptureRef.current = null;
    setMicArmed(false);
    setMicStreaming(false);
    speechGateRef.current = createLiveSpeechGate();
    try {
      micCtrlRef.current?.stopNow();
    } catch {
      // 무시
    }
    clearPlayback();
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        // 무시
      }
    }
    setErrorText(message);
    setPhase('error');
  };

  const handleServerMessage = (raw: string) => {
    const events = parseLiveServerMessage(raw);
    for (const ev of events) {
      switch (ev.type) {
        case 'setupComplete': {
          setupDoneRef.current = true;
          clearTimer(setupTimerRef);
          setPhase('listening');
          // 손 안 대고 말하기 — 연결되면 마이크 스트림을 바로 켠다 (기본 ON)
          scheduleMicRearm(0);
          scheduleFrame(350);
          // 사용자가 먼저 말을 걸지 않으면 AI 가 먼저 인사하고 첫 코칭을 건다
          clearTimer(openingTimerRef);
          openingTimerRef.current = setTimeout(() => {
            openingTimerRef.current = null;
            sendOpeningGreeting();
          }, LIVE_OPENING_DELAY_MS);
          break;
        }
        case 'transcript':
          if (ev.source === 'output') onOutputText(ev.text);
          else onInputText(ev.text);
          break;
        case 'text':
          onOutputText(ev.text);
          break;
        case 'audio':
          onModelAudio(ev.data, ev.sampleRate);
          break;
        case 'turnComplete':
          onTurnComplete();
          break;
        case 'interrupted':
          onInterrupted();
          break;
        case 'generationComplete':
          // 모델이 이번 턴의 음성 생성을 마쳤다 — turnComplete 와 같게 남은 오디오를 바로 이어 붙인다
          //  (실측: generationComplete → turnComplete 사이 약 40ms · 그 뒤로는 오디오가 더 오지 않는다)
          onTurnComplete();
          break;
        case 'goAway':
          sawGoAwayRef.current = true;
          setNotice('연결 시간이 곧 끝나요. 끊기면 「다시 연결」을 눌러 주세요.');
          break;
        case 'error':
          failSession(redactLiveSecret(ev.message));
          return;
        default:
          break;
      }
    }
  };

  const startSession = async () => {
    cleanupSession();
    openRef.current = true;
    const session = ++sessionRef.current;
    sawGoAwayRef.current = false;
    receivedFrameRef.current = 0;
    frameChainRef.current = Promise.resolve();
    openingSentRef.current = false;
    responseActiveRef.current = false;
    inputActiveRef.current = false;
    turnDoneRef.current = false;
    segmentStartedRef.current = false;
    outputSampleRateRef.current = LIVE_AUDIO_OUTPUT_RATE;
    captionRef.current = '';
    userCaptionRef.current = '';
    cameraReadyRef.current = false;
    // 실시간 듣기는 기본 ON — 연결되면 자동으로 마이크가 켜진다
    setMicOn(true);
    setMicFailed(false);
    setMicArmed(false);
    setMicStreaming(false);
    speechGateRef.current = createLiveSpeechGate();
    lastCaptureRef.current = null;
    lastVideoSentAtRef.current = 0;
    frameLockRef.current = Promise.resolve();
    setSpeakerMuted(false);
    setAiCaption('');
    setUserCaption('');
    setQuestionText('');
    setErrorText(null);
    setNotice(null);
    setCardCollapsed(false);
    setPhase('requesting');

    // 0) AI 코치 목소리 — 저장해 둔 선택(AsyncStorage)을 먼저 읽는다. 없거나 미지원이면 기본 목소리
    let chosenVoice = voiceIdRef.current;
    try {
      const stored = await AsyncStorage.getItem(LIVE_VOICE_STORAGE_KEY);
      if (stored !== null) chosenVoice = resolveLiveVoiceId(stored);
    } catch {
      // 저장소를 못 읽어도 기본값으로 계속한다
    }
    if (session !== sessionRef.current) return;
    if (chosenVoice !== voiceIdRef.current) setVoiceId(chosenVoice);
    if (voiceNoticeRef.current) {
      setNotice(voiceNoticeRef.current);
      voiceNoticeRef.current = null;
    }

    // 1) 카메라 권한 — 없어도 질문으로만 계속한다
    let camOK = camGrantedRef.current;
    if (!camOK) {
      try {
        const perm = await requestCamPerm();
        camOK = !!perm?.granted;
      } catch {
        camOK = false;
      }
    }
    camGrantedRef.current = camOK;
    if (session !== sessionRef.current) return;
    if (!camOK) setNotice(LIVE_CAM_DENIED_MESSAGE);

    // 2) 마이크 권한 — 거부되면 조용히 마이크 기능만 끄고 재생 전용(질문 칩·입력창)으로 계속한다
    let micOK = false;
    if (micSupported) {
      try {
        const perm = await requestRecordingPermissionsAsync();
        micOK = !!perm?.granted;
      } catch {
        micOK = false;
      }
    }
    setMicPerm(micOK ? 'granted' : 'denied');
    if (session !== sessionRef.current) return;
    if (!micOK) setNotice(micSupported ? LIVE_MIC_DENIED_MESSAGE : LIVE_MIC_UNSUPPORTED_MESSAGE);

    // 3) 15분 일회용 토큰 (GEMINI_API_KEY 는 서버에만 있다)
    //    · voice: 고른 목소리 — 서버가 토큰의 speechConfig 에 넣어 잠근다(토큰 setup 은 통째로 잠겨 있어 클라이언트 setup 은 무시됨)
    let token: MappingLiveToken | null = null;
    let url = '';
    try {
      token = await requestMappingLiveToken(context ?? undefined, { voice: chosenVoice });
      url = buildLiveSocketUrlFromToken(token);
    } catch (err) {
      if (session !== sessionRef.current) return;
      const msg =
        err instanceof MappingDiagnoseError
          ? err.message
          : '실시간 코치에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.';
      failSession(redactLiveSecret(msg, token?.token));
      return;
    }
    if (session !== sessionRef.current) return;

    // 3) WebSocket → setup {} → setupComplete
    setPhase('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      failSession('실시간 연결을 열지 못했어요. 다시 시도해 주세요.');
      return;
    }
    wsRef.current = ws;
    try {
      // Gemini Live 는 UTF-8 JSON 을 바이너리 프레임으로 보낸다 — RN iOS(Hermes) 에서 ArrayBuffer 로 받는다
      ws.binaryType = 'arraybuffer';
    } catch {
      // binaryType 을 못 바꾸는 런타임이면 Blob 으로 오더라도 아래 onmessage 가 변환해 처리한다
    }
    setupTimerRef.current = setTimeout(() => {
      if (session !== sessionRef.current || setupDoneRef.current) return;
      const received = receivedFrameRef.current;
      failSession(
        received > 0
          ? 'AI 코치가 연결을 마치지 못했어요. 다시 연결해 주세요.'
          : 'AI 코치가 응답하지 않아요. 다시 연결해 주세요.',
      );
    }, LIVE_SETUP_TIMEOUT_MS);

    ws.onopen = () => {
      if (session !== sessionRef.current) return;
      try {
        ws.send(serializeLiveMessage(buildLiveSetupMessage()));
      } catch {
        failSession('실시간 연결을 열지 못했어요. 다시 시도해 주세요.');
      }
    };
    ws.onmessage = (event) => {
      if (session !== sessionRef.current || !openRef.current) return;
      const data = (event as { data?: unknown })?.data;
      if (data === undefined || data === null) return;
      receivedFrameRef.current += 1;
      // Gemini Live 는 setupComplete · outputTranscription · inlineData 오디오를
      // 문자열 또는 UTF-8 JSON 바이너리(ArrayBuffer · Blob) 프레임으로 보낸다.
      // 둘 다 디코딩하고, Blob 의 비동기 변환 중에도 순서가 뒤바뀌지 않도록 도착 순서대로 직렬 처리한다.
      frameChainRef.current = frameChainRef.current
        .then(async () => {
          if (session !== sessionRef.current || !openRef.current) return;
          const text = await readLiveSocketFrameText(data);
          if (!text) return;
          if (session !== sessionRef.current || !openRef.current) return;
          handleServerMessage(text);
        })
        .catch(() => {
          // 프레임 하나를 못 읽어도 다음 프레임 처리는 계속한다
        });
    };
    ws.onerror = () => {
      // 곧 onclose 가 따라온다 — 거기서 한 번만 안내한다
    };
    ws.onclose = (event) => {
      if (session !== sessionRef.current || !openRef.current) return;
      const code = typeof (event as { code?: unknown })?.code === 'number' ? (event as { code: number }).code : undefined;
      failSession(liveSocketCloseMessage(code, sawGoAwayRef.current));
    };
  };

  /* visible 이 켜지면 새 세션, 꺼지거나 언마운트되면 정리 (「다시 연결」을 누르면 새 세션) */
  useEffect(() => {
    if (!visible) {
      cleanupSession();
      phaseRef.current = 'requesting';
      setPhaseState('requesting');
      return;
    }
    let cancelled = false;
    void startSession().catch(() => {
      if (cancelled) return;
      try {
        failSession('실시간 코치를 시작하지 못했어요. 다시 시도해 주세요.');
      } catch {
        // 무시
      }
    });
    return () => {
      cancelled = true;
      cleanupSession();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, retryTick]);

  /* 앱이 백그라운드로 가면 마이크 스트림을 멈추고, 돌아오면 다시 듣는다 */
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background' || next === 'inactive') {
        stopMicNow();
        return;
      }
      if (next !== 'active') return;
      if (!openRef.current || phaseRef.current !== 'listening') return;
      if (!micOnRef.current || micFailedRef.current || micPermRef.current !== 'granted') return;
      setMicArmed(true);
    });
    return () => {
      try {
        sub.remove();
      } catch {
        // 무시
      }
    };
  }, [stopMicNow, setMicArmed]);

  /* ─────────────────────────── 버튼 ─────────────────────────── */

  const handleClose = () => {
    Keyboard.dismiss();
    try {
      cleanupSession();
    } catch {
      // 정리에 실패해도 닫기는 계속한다
    }
    try {
      onClose();
    } catch {
      // 부모 핸들러 오류로 화면이 죽지 않게
    }
  };

  /** 큰 「🎙 실시간 듣기」 토글 — 끄기/켜기 · 권한 재요청 · 실패 후 다시 시도 */
  const toggleMic = () => {
    if (!micSupported) return;
    if (micFailedRef.current) {
      // 스트림 시작이 한 번 실패한 상태 — 다시 시도해 본다
      setMicFailed(false);
      setMicOn(true);
      setNotice(null);
      if (phaseRef.current === 'listening') {
        setMicArmed(true);
      }
      return;
    }
    if (micPermRef.current !== 'granted') {
      // 권한 거부 상태에서 다시 누르면 한 번 더 확인한다 (설정에서 허용했을 때를 위해)
      void (async () => {
        try {
          const perm = await requestRecordingPermissionsAsync();
          if (perm?.granted) {
            setMicPerm('granted');
            setNotice(null);
            setMicOn(true);
            if (phaseRef.current === 'listening') {
              setMicArmed(true);
            }
          } else {
            setNotice(LIVE_MIC_DENIED_MESSAGE);
          }
        } catch {
          // 무시
        }
      })();
      return;
    }
    const next = !micOnRef.current;
    setMicOn(next);
    if (!next) {
      stopMicNow();
    } else if (phaseRef.current === 'listening') {
      scheduleMicRearm(LIVE_MIC_RESUME_DELAY_MS);
    }
  };

  const toggleSpeaker = () => {
    const next = !speakerMutedRef.current;
    setSpeakerMuted(next);
    if (next) {
      // 지금 말하는 소리를 바로 끄고 쌓인 오디오는 버린다 — 자막은 계속 올라온다
      clearPlayback();
      if (phaseRef.current === 'speaking' && turnDoneRef.current) finishSpeaking();
    }
  };

  /**
   * 목소리 고르기 — 시트를 닫고, 다른 목소리면 저장한 뒤 새 목소리로 세션을 다시 연결한다.
   *  · 저장값은 AsyncStorage(LIVE_VOICE_STORAGE_KEY) 에 ID 문자열 그대로 기억한다.
   */
  const selectVoice = (id: string) => {
    setVoiceSheetOpen(false);
    const next = resolveLiveVoiceId(id);
    if (next === voiceIdRef.current) return;
    setVoiceId(next);
    try {
      AsyncStorage.setItem(LIVE_VOICE_STORAGE_KEY, next).catch(() => {});
    } catch {
      // 저장 실패해도 이번 세션에는 적용된다
    }
    voiceNoticeRef.current = `목소리를 「${liveVoiceOptionById(next).name}」로 바꿨어요. 새 목소리로 다시 연결합니다.`;
    setRetryTick((n) => n + 1);
  };

  /**
   * 글 질문 한 개를 보낸다 (빠른 질문 칩 · 직접 입력한 한 줄 질문)
   *  · 지금 화면 한 장을 같은 턴에 사진으로 붙여 보내고(생각 사진을 찍는 동안 ~0.5초), 앞에 화면 확인 지침을 붙인다.
   *  · 연결이 안 돼 있으면 예전처럼 바로 안내를 띄운다.
   */
  const sendQuestionText = (text: string): boolean => {
    const clean = (text ?? '').trim();
    if (!clean) return false;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1 || !setupDoneRef.current) {
      setNotice(
        phaseRef.current === 'connecting' || phaseRef.current === 'requesting'
          ? '아직 연결 중이에요. 연결되면 바로 물어볼 수 있어요.'
          : '지금은 질문을 보낼 수 없어요. 다시 연결해 주세요.',
      );
      return false;
    }
    clearTimer(openingTimerRef);
    setNotice(null);
    inputActiveRef.current = false;
    userCaptionRef.current = clean;
    setUserCaption(clean);
    void sendTextTurnWithScreen(clean, { guide: true }).then((sent) => {
      if (!sent && openRef.current && phaseRef.current !== 'error') {
        setNotice('지금은 질문을 보낼 수 없어요. 다시 연결해 주세요.');
      }
    });
    return true;
  };

  const onQuickQuestion = (text: string) => {
    sendQuestionText(text);
  };

  /** 한 줄 질문 입력창 전송 (키보드의 받아쓰기 마이크로 말한 뒤 전송 키를 눌러도 된다) */
  const submitQuestion = () => {
    if (sendQuestionText(questionText)) {
      setQuestionText('');
      Keyboard.dismiss();
    }
  };

  const handleRetry = () => {
    setRetryTick((n) => n + 1);
  };

  /* ─────────────────────────── 화면 ─────────────────────────── */

  const connecting = phase === 'requesting' || phase === 'connecting';
  const wsReady = phase === 'listening' || phase === 'speaking';
  const canSend = wsReady && questionText.trim().length > 0;

  /* 실시간 듣기(마이크) 상태 */
  const micAllowed = micSupported && micPerm === 'granted' && !micFailed;
  /** LiveMicStreamer 마운트 조건 — 켜져 있고 · 권한 있고 · 연결된 뒤에만 마이크를 연다 */
  const micMounted = micAllowed && micOn && wsReady;
  /** 실제로 스트림을 켜는 조건 — AI 가 말하는 동안은 잠시 멈춘다 (반이중) */
  const micActive = micMounted && micArmed && phase === 'listening';
  const micLive = micStreaming && phase === 'listening';

  const badge = livePhaseBadge(phase, { micLive });
  const caption = liveCaptionText(phase, aiCaption);
  /** 지금 고른 AI 코치 목소리 (이름 · 설명) */
  const voiceOption = liveVoiceOptionById(voiceId);

  /** 큰 「🎙 실시간 듣기」 토글 문구 */
  const micButtonLabel = !micSupported
    ? '🎙 실시간 듣기 (이 빌드에서는 지원 안 됨)'
    : micFailed
      ? '🎙 실시간 듣기 다시 시도'
      : micPerm !== 'granted'
        ? '🎙 실시간 듣기 — 마이크 권한 켜기'
        : !micOn
          ? '🎙 실시간 듣기 — 눌러서 말로 대화'
          : connecting
            ? '🎙 실시간 듣기 준비 중…'
            : phase === 'speaking'
              ? '🔇 AI가 말하는 중… 끝나면 자동으로 들어요'
              : micLive
                ? '🎙 듣는 중… 말을 걸어 보세요'
                : '🎙 마이크 켜는 중…';

  const hintText = speakerMuted
    ? '소리가 꺼져 있어요. AI 대답은 자막으로 보여 드려요.'
    : connecting
      ? '연결되면 마이크가 자동으로 켜져요. 그냥 말을 걸면 돼요.'
      : phase === 'speaking'
        ? micAllowed && micOn
          ? 'AI가 말하는 중이에요. 끝나면 자동으로 다시 들어요.'
          : 'AI가 말하는 중이에요. 자막을 보거나 다음 질문을 준비해 보세요.'
        : micLive
          ? '듣고 있어요. 그냥 말을 걸면 AI가 바로 대답해요.'
          : micAllowed && micOn
            ? '마이크를 준비하고 있어요…'
            : '질문 칩을 누르거나, 아래 입력창에 쓰거나 키보드 🎤 받아쓰기로 말해 보세요.';

  return (
    <Modal
      visible={visible}
      animationType="fade"
      onRequestClose={handleClose}
      presentationStyle="fullScreen"
      statusBarTranslucent
      navigationBarTranslucent
    >
      <StatusBar hidden />
      <View style={styles.root}>
        {camPerm?.granted ? (
          <CameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing="back"
            onCameraReady={() => {
              cameraReadyRef.current = true;
            }}
          />
        ) : null}

        {/* 실시간 마이크 스트림 — 켜져 있고 · 권한 있고 · Live 연결이 된 뒤에만 마운트된다 (화면은 그리지 않는다) */}
        {micMounted ? (
          <LiveMicStreamer
            ref={micCtrlRef}
            active={micActive}
            onBuffer={onMicBuffer}
            onStreamingChange={handleMicStreamingChange}
            onError={handleMicError}
          />
        ) : null}

        {/* 화면 아무 곳이나 탭 → 하단 자막 카드 접기/펼치기 (✕ 나오기는 항상 보임) */}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            // 키보드가 올라와 있으면 먼저 내리기만 한다 — 자막 카드는 그대로
            if (Keyboard.isVisible()) {
              Keyboard.dismiss();
              return;
            }
            setCardCollapsed((v) => !v);
          }}
          accessibilityLabel="자막 카드 접기 또는 펼치기"
        />

        <KeyboardAvoidingView
          style={styles.overlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          pointerEvents="box-none"
        >
          {/* 좌측 상단 상태 배지 · 우측 상단 ✕ 나오기 */}
          <View style={[styles.topBar, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
            <View style={styles.topPill} pointerEvents="none">
              <View style={[styles.dot, { backgroundColor: badge.color }]} />
              <Text style={styles.topText}>{badge.label}</Text>
              <Text style={styles.topRemain}>{micLive ? '· 실시간 대화' : '· 실시간 코칭'}</Text>
            </View>
            <PressableScale onPress={handleClose} style={styles.exitBtn} haptic="medium">
              <Ionicons name="close" size={17} color="#FFFFFF" />
              <Text style={styles.exitText}>나오기</Text>
            </PressableScale>
          </View>

          <View style={styles.stage} pointerEvents="none">
            <View style={styles.frameGuide} />
          </View>

          {!cardCollapsed ? (
            <View
              style={[styles.bottomWrap, { paddingBottom: Math.max(insets.bottom, 10) + 4 }]}
              pointerEvents="box-none"
            >
              {/* 키보드가 뜨면 남은 높이(화면 − 키보드) 안에서 카드가 줄어들고 안쪽이 스크롤된다 — 질문 입력칸이 키보드에 가리지 않게 */}
              <ScrollView
                style={styles.cardScroll}
                contentContainerStyle={styles.card}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}>
                <View style={styles.cardHead}>
                  <View style={styles.cardHeadLeft}>
                    <View style={[styles.dot, { backgroundColor: badge.color }]} />
                    <Text style={styles.cardHeadText}>{badge.label}</Text>
                    {micLive ? (
                      <View style={styles.liveTag}>
                        <Ionicons name="mic" size={10} color={colors.onLime} />
                        <Text style={styles.liveTagText}>마이크 켜짐</Text>
                      </View>
                    ) : null}
                  </View>
                  <PressableScale onPress={() => setCardCollapsed(true)} style={styles.foldBtn} haptic="light">
                    <Ionicons name="chevron-down" size={16} color="rgba(255,255,255,0.85)" />
                  </PressableScale>
                </View>

                {errorText ? (
                  <View style={styles.errorBox}>
                    <Text style={styles.errorText}>{errorText}</Text>
                    <PressableScale onPress={handleRetry} style={styles.retryBtn} haptic="medium">
                      <Ionicons name="refresh" size={15} color={colors.onLime} />
                      <Text style={styles.retryBtnText}>다시 연결</Text>
                    </PressableScale>
                  </View>
                ) : (
                  <View style={styles.captionBox}>
                    {connecting ? <ActivityIndicator size="small" color={colors.lime} /> : null}
                    <Text style={styles.caption} numberOfLines={3}>
                      {caption}
                    </Text>
                  </View>
                )}

                {userCaption ? (
                  <Text style={styles.userCaption} numberOfLines={1}>
                    🙋 {userCaption}
                  </Text>
                ) : null}

                {notice && !errorText ? (
                  <Text style={styles.noticeText} numberOfLines={2}>
                    ⓘ {notice}
                  </Text>
                ) : null}

                {/* AI 코치 목소리 — 누르면 목소리 고르기 시트 (고르면 새 목소리로 바로 다시 연결) */}
                <PressableScale
                  onPress={() => {
                    Keyboard.dismiss();
                    setVoiceSheetOpen(true);
                  }}
                  style={styles.voiceBtn}
                  haptic="light"
                  pressedScale={0.97}
                  accessibilityLabel="AI 코치 목소리 고르기"
                >
                  <Ionicons name="volume-medium" size={15} color={colors.lime} />
                  <Text style={styles.voiceBtnLabel}>목소리</Text>
                  <Text style={styles.voiceBtnValue} numberOfLines={1}>
                    {voiceOption.name}
                  </Text>
                  <Ionicons name="chevron-down" size={15} color="rgba(255,255,255,0.72)" />
                </PressableScale>

                {!errorText ? (
                  <>
                    {/* 손 안 대고 말하기 — 큰 「🎙 실시간 듣기」 토글 (기본 ON · 연결되면 자동으로 켜짐) */}
                    <PressableScale
                      onPress={toggleMic}
                      style={[
                        styles.micToggle,
                        micLive && styles.micToggleLive,
                        (!micSupported || !micAllowed) && !micLive && styles.micToggleOff,
                      ]}
                      haptic="medium"
                      pressedScale={0.97}
                      disabled={!micSupported}
                      accessibilityLabel="실시간 듣기 켜기 또는 끄기"
                    >
                      <Text style={[styles.micToggleText, micLive && styles.micToggleTextLive]} numberOfLines={2}>
                        {micButtonLabel}
                      </Text>
                    </PressableScale>

                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.chipRow}
                      keyboardShouldPersistTaps="handled"
                    >
                      {LIVE_QUESTION_CHIPS.map((q) => (
                        <PressableScale
                          key={q}
                          onPress={() => onQuickQuestion(q)}
                          style={[styles.chip, !wsReady && styles.chipDisabled]}
                          haptic="light"
                          disabled={!wsReady}
                        >
                          <Text style={styles.chipText}>{q}</Text>
                        </PressableScale>
                      ))}
                    </ScrollView>

                    <View style={styles.inputRow}>
                      <TextInput
                        style={styles.input}
                        value={questionText}
                        onChangeText={setQuestionText}
                        placeholder="직접 질문하기 (키보드 🎤 받아쓰기 가능)"
                        placeholderTextColor="rgba(255,255,255,0.42)"
                        returnKeyType="send"
                        submitBehavior="submit"
                        onSubmitEditing={submitQuestion}
                        editable={wsReady}
                        maxLength={QUESTION_MAX_CHARS}
                        autoCorrect={false}
                        accessibilityLabel="AI 코치에게 질문 입력"
                      />
                      <PressableScale
                        onPress={submitQuestion}
                        style={[styles.sendBtn, !canSend && styles.sendBtnDisabled]}
                        haptic="light"
                        pressedScale={0.92}
                        disabled={!canSend}
                      >
                        <Ionicons name="arrow-up" size={20} color={colors.onLime} />
                      </PressableScale>
                    </View>

                    <View style={styles.footerRow}>
                      <PressableScale
                        onPress={toggleSpeaker}
                        style={[styles.speakerBtn, speakerMuted && styles.speakerBtnOff]}
                        haptic="light"
                        pressedScale={0.95}
                      >
                        <Ionicons
                          name={speakerMuted ? 'volume-mute' : 'volume-high'}
                          size={15}
                          color={speakerMuted ? '#FF8072' : '#FFFFFF'}
                        />
                        <Text style={[styles.speakerBtnText, speakerMuted && { color: '#FF8072' }]}>
                          {speakerMuted ? '소리 꺼짐' : '소리 켜짐'}
                        </Text>
                      </PressableScale>
                      <Text style={styles.hintText} numberOfLines={2}>
                        {hintText}
                      </Text>
                    </View>
                  </>
                ) : null}
              </ScrollView>
            </View>
          ) : (
            <View
              style={[styles.bottomWrap, { paddingBottom: Math.max(insets.bottom, 10) + 4 }]}
              pointerEvents="box-none"
            >
              <PressableScale onPress={() => setCardCollapsed(false)} style={styles.collapsedPill} haptic="light">
                <View style={[styles.dot, { backgroundColor: badge.color }]} />
                <Text style={styles.collapsedText} numberOfLines={1}>
                  {errorText ?? caption}
                </Text>
                <Ionicons name="chevron-up" size={16} color="#FFFFFF" />
              </PressableScale>
            </View>
          )}
        </KeyboardAvoidingView>

        {/* AI 코치 목소리 고르기 시트 — 바깥을 누르거나 목소리를 누르면 닫힌다 */}
        {voiceSheetOpen ? (
          <View style={styles.sheetWrap}>
            <Pressable
              style={styles.sheetBackdrop}
              onPress={() => setVoiceSheetOpen(false)}
              accessibilityLabel="목소리 고르기 닫기"
            />
            <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
              <View style={styles.sheetHead}>
                <Text style={styles.sheetTitle}>AI 코치 목소리</Text>
                <PressableScale onPress={() => setVoiceSheetOpen(false)} style={styles.sheetClose} haptic="light">
                  <Ionicons name="close" size={18} color="#FFFFFF" />
                </PressableScale>
              </View>
              <Text style={styles.sheetHint}>
                고르면 새 목소리로 바로 다시 연결돼요. 느낌 설명은 Google Gemini 음성 목록 기준이에요.
              </Text>
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetList}>
                {LIVE_VOICE_OPTIONS.map((opt, idx) => {
                  const active = opt.id === voiceId;
                  return (
                    <PressableScale
                      key={opt.id}
                      onPress={() => selectVoice(opt.id)}
                      style={[styles.voiceRow, active && styles.voiceRowActive]}
                      haptic="light"
                      pressedScale={0.98}
                      accessibilityLabel={`${opt.name} 고르기`}
                    >
                      <View style={styles.voiceRowBody}>
                        <View style={styles.voiceRowTitleLine}>
                          <Text style={styles.voiceRowName}>{opt.name}</Text>
                          {idx === 0 ? (
                            <View style={styles.voiceDefaultTag}>
                              <Text style={styles.voiceDefaultTagText}>기본</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.voiceRowDesc}>{opt.description}</Text>
                      </View>
                      {active ? <Ionicons name="checkmark-circle" size={24} color={colors.lime} /> : null}
                    </PressableScale>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

export default GeminiLiveCoachModal;

const styles = themedStyles(() =>
  StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  overlay: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 8,
    gap: 8,
  },
  topPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  topText: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },
  topRemain: { fontSize: 11.5, fontWeight: '700', color: 'rgba(255,255,255,0.72)' },
  exitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingLeft: 10,
    paddingRight: 14,
    minHeight: 44,
    minWidth: 44,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.58)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  exitText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  frameGuide: {
    width: '78%',
    aspectRatio: 16 / 9,
    borderRadius: 22,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.38)',
  },
  bottomWrap: { paddingHorizontal: 12, flexShrink: 1 },
  cardScroll: { flexShrink: 1 },
  card: {
    paddingHorizontal: 12,
    paddingTop: 9,
    paddingBottom: 10,
    borderRadius: 24,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardAccent,
    gap: 5,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardHeadLeft: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  cardHeadText: { fontSize: 11.5, fontWeight: '800', color: 'rgba(255,255,255,0.85)' },
  liveTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: colors.lime,
  },
  liveTagText: { fontSize: 10, fontWeight: '800', color: colors.onLime },
  micToggle: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 54,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginTop: 2,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  micToggleLive: {
    backgroundColor: colors.lime,
    borderColor: colors.lime,
  },
  micToggleOff: { opacity: 0.75 },
  micToggleText: { fontSize: 15.5, lineHeight: 21, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
  micToggleTextLive: { color: colors.onLime },
  foldBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  captionBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 7, minHeight: 42 },
  caption: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '800', color: '#FFFFFF' },
  userCaption: { fontSize: 12.5, lineHeight: 17, fontWeight: '700', color: 'rgba(255,255,255,0.72)' },
  noticeText: { fontSize: 11.5, lineHeight: 16, fontWeight: '700', color: '#FFC24B' },
  errorBox: { gap: 8, paddingVertical: 4 },
  errorText: { fontSize: 14, lineHeight: 20, fontWeight: '800', color: '#FF8072' },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: colors.lime,
  },
  retryBtnText: { fontSize: 13.5, fontWeight: '800', color: colors.onLime },
  chipRow: { gap: 6, paddingRight: 4, paddingVertical: 2 },
  chip: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  chipDisabled: { opacity: 0.45 },
  chipText: { fontSize: 12.5, fontWeight: '800', color: '#FFFFFF' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  input: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  sendBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.lime,
  },
  sendBtnDisabled: { opacity: 0.4 },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  speakerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  speakerBtnOff: { backgroundColor: 'rgba(255,128,114,0.16)' },
  speakerBtnText: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },
  hintText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.62)',
  },
  collapsedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    alignSelf: 'center',
    maxWidth: '92%',
    paddingHorizontal: 14,
    minHeight: 42,
    borderRadius: 999,
    backgroundColor: 'rgba(14,15,16,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  collapsedText: { flexShrink: 1, fontSize: 12.5, fontWeight: '700', color: '#FFFFFF' },
  /* AI 코치 목소리 — 카드의 「목소리」 줄 · 고르기 시트 */
  voiceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  voiceBtnLabel: { fontSize: 12.5, fontWeight: '800', color: 'rgba(255,255,255,0.72)' },
  voiceBtnValue: { flex: 1, fontSize: 13.5, fontWeight: '800', color: '#FFFFFF' },
  sheetWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'flex-end',
  },
  sheetBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.62)',
  },
  sheet: {
    maxHeight: '82%',
    paddingHorizontal: 14,
    paddingTop: 12,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: '#141516',
    borderTopWidth: 1,
    borderColor: 'rgba(200,255,62,0.35)',
    gap: 6,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontSize: 18, fontWeight: '900', color: '#FFFFFF' },
  sheetClose: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  sheetHint: { fontSize: 12.5, lineHeight: 17, fontWeight: '700', color: 'rgba(255,255,255,0.68)' },
  sheetList: { gap: 8, paddingTop: 4, paddingBottom: 4 },
  voiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  voiceRowActive: {
    backgroundColor: 'rgba(200,255,62,0.14)',
    borderColor: colors.lime,
  },
  voiceRowBody: { flex: 1, gap: 3 },
  voiceRowTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  voiceRowName: { fontSize: 16, fontWeight: '900', color: '#FFFFFF' },
  voiceRowDesc: { fontSize: 12.5, lineHeight: 17, fontWeight: '700', color: 'rgba(255,255,255,0.68)' },
  voiceDefaultTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: colors.lime,
  },
  voiceDefaultTagText: { fontSize: 10.5, fontWeight: '900', color: colors.onLime },
  }),
);
