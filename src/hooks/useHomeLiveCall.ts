/**
 * 홈 AI 비서 실시간 양성 통화 훅 — Gemini Live 1 (음성만 · 카메라 없음)
 *
 *  흐름
 *   1) 전화 버튼 → 마이크 권한 → POST /api/home/live-token (15분 일회용 토큰 · AI 비서 지시문·목소리는 토큰에 잠김)
 *   2) wss://…BidiGenerateContentConstrained?access_token=… 연결 → {"setup":{}} → setupComplete
 *      ※ Gemini Live 서버는 UTF-8 JSON 을 바이너리 프레임(ArrayBuffer · Blob)으로 보낸다 — 도착 순서대로 직렬 처리한다.
 *   3) 연결되면 AI 가 먼저 짧게 인사한다(HOME_CALL_OPENING_TEXT · 사용자가 먼저 말을 걸면 거둔다).
 *      마이크: LiveMicStreamer(expo-audio AudioStream · 16kHz int16 mono) → PcmChunk → realtimeInput.audio
 *   4) 반이중 — AI 오디오가 오기 시작하면 마이크 스트림을 멈추고(.playback 으로 전환),
 *      재생이 끝나면 LIVE_MIC_RESUME_DELAY_MS 뒤에 다시 켠다 (GeminiLiveCoachModal 과 같은 방식 · 에코 방지).
 *   5) AI 오디오(PCM 24kHz) → 44바이트 WAV → AudioPlaylist(AVQueuePlayer) 하나에 이어 붙여 끊김 없이 재생.
 *      - 첫 조각 800ms · 다음 600ms · turnComplete 면 남은 만큼 바로
 *      - 재생 큐가 바닥나면(도착이 늦음) 문턱 없이 바로 이어 붙인다
 *      - AudioPlaylist 를 못 만드는 기기에서는 응답 끝에 한 번에 재생하는 폴백으로 내려간다
 *   6) 종료(빨간 버튼 · 시트 닫힘 · 언마운트 · 오류) — 마이크 정지 · WS 닫기 · 재생 정지 · 임시 WAV 삭제 · 오디오 세션 원복.
 *
 *  오브 레벨
 *   · 듣는 중(listening): 내 마이크 PCM 의 RMS(82ms 마다 도착) → dBFS → 0~1
 *   · 말하는 중(speaking): AI 출력 PCM 조각의 RMS → 0~1
 *   · 80ms 간격으로 비대칭 스무딩(homeLiveCall.smoothHomeCallLevel) → HomeCommandSheet 의 VoiceReactiveOrb 로 전달.
 *   · 마이크가 실제로 흐르지 않거나(웹 · 스트림 실패) 소리가 없으면 levelLive=false → 오브가 은은한 호흡으로 보인다.
 *
 *  새 네이티브 모듈 · 새 패키지 없음 — 이미 빌드에 들어 있는 expo-audio · expo-file-system 만 쓴다 (무료 OTA).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import {
  createAudioPlayer,
  createAudioPlaylist,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  type AudioPlayer,
  type AudioPlaylist,
  type AudioPlaylistStatus,
  type AudioStatus,
  type AudioStreamBuffer,
} from 'expo-audio';
import { File, Paths } from 'expo-file-system';

import type { HomeLiveTokenResponse } from '@/api/client';
import { apiHomeLiveToken } from '@/api/client';
import {
  HOME_CALL_FAILED_MESSAGE,
  HOME_CALL_MIC_DENIED_MESSAGE,
  HOME_CALL_OPENING_DELAY_MS,
  HOME_CALL_OPENING_TEXT,
  HOME_CALL_WEB_MESSAGE,
  aiAudioLevelFromPcm,
  homeCallStatusHint,
  homeCallStatusLabel,
  homeCallTargetLevel,
  isHomeCallLive,
  nextHomeCallState,
  pcmLevelFromRms,
  smoothHomeCallLevel,
  type HomeCallEvent,
  type HomeCallState,
} from '@/domain/homeLiveCall';
import {
  LIVE_AUDIO_INPUT_RATE,
  LIVE_AUDIO_OUTPUT_RATE,
  LIVE_MIC_RESUME_DELAY_MS,
  LIVE_SETUP_TIMEOUT_MS,
  appendCaption,
  appendUserCaption,
  base64ToBytes,
  buildLiveAudioMessage,
  buildLiveSetupMessage,
  buildLiveTextMessage,
  buildPcmWavBytes,
  concatBytes,
  createLiveSpeechGate,
  liveSocketCloseMessage,
  parseLiveServerMessage,
  pcmChunkFromStream,
  readLiveSocketFrameText,
  redactLiveSecret,
  serializeLiveMessage,
  shouldStartSegment,
  stepLiveSpeechGate,
  type LiveSpeechGate,
} from '@/domain/geminiLive';
import { buildLiveWebSocketUrl } from '@/domain/projectionMapping';
import { VOICE_POLL_MS } from '@/domain/voiceMeter';
import { hasNativeAudioStream, type LiveMicHandle } from '@/components/LiveMicStreamer';

const HOME_CALL_MIC_FAILED_MESSAGE = '마이크를 열지 못해 통화를 이어 갈 수 없어요. 잠시 후 다시 시도해 주세요.';
const HOME_CALL_UNSUPPORTED_MESSAGE = '이 빌드에서는 실시간 AI 통화를 쓸 수 없어요. 라임 앱을 최신으로 업데이트해 주세요.';

export interface HomeLiveCallOptions {
  /** AI 비서 목소리 ID (선택 — 없으면 서버 기본 ko-kr-concierge-1) */
  voice?: string;
  /** AI 비서가 아는 짧은 정보 (선택) */
  context?: { userName?: string; dong?: string };
  /** 한 턴(내 말 + AI 말 자막)이 끝나면 채팅 영역에 남길 자막 */
  onExchange?: (turn: { user: string; ai: string }) => void;
}

export interface HomeLiveCallApi {
  state: HomeCallState;
  /** 통화 중(연결 중 · 듣는 중 · 말하는 중) — 입력줄 대신 통화 조작줄 */
  live: boolean;
  elapsedSec: number;
  /** 마이크 음소거 */
  muted: boolean;
  /** 오브가 따라갈 부드러운 레벨 0~1 */
  level: number;
  /** 지금 레벨이 실제 소리(마이크 · AI 출력)에서 오고 있는지 — false 면 오브가 은은한 호흡 */
  levelLive: boolean;
  statusLabel: string;
  statusHint: string;
  errorText: string | null;
  userCaption: string;
  aiCaption: string;
  /** LiveMicStreamer 를 마운트할 조건 (권한 · 지원 · 통화 중) */
  micMounted: boolean;
  /** LiveMicStreamer active — 듣는 중이고 음소거가 아닐 때만 */
  micActive: boolean;
  micRef: React.RefObject<LiveMicHandle | null>;
  onMicBuffer: (buffer: AudioStreamBuffer) => void;
  onMicStreamingChange: (streaming: boolean) => void;
  onMicError: (reason: string) => void;
  start: () => void;
  hangup: () => void;
  toggleMute: () => void;
}

function deleteFileQuietly(file: File | null | undefined) {
  if (!file) return;
  try {
    if (file.exists) file.delete();
  } catch {
    // 이미 지워졌거나 접근할 수 없으면 무시
  }
}

export function useHomeLiveCall(options: HomeLiveCallOptions = {}): HomeLiveCallApi {
  /* ── 화면 상태 ── */
  const [state, setStateValue] = useState<HomeCallState>('idle');
  const stateRef = useRef<HomeCallState>('idle');
  const setCallState = useCallback((next: HomeCallState) => {
    if (stateRef.current === next) return;
    stateRef.current = next;
    setStateValue(next);
  }, []);

  const [elapsedSec, setElapsedSec] = useState(0);
  const startedAtRef = useRef(0);
  const [muted, setMutedValue] = useState(false);
  const mutedRef = useRef(false);
  const setMuted = useCallback((next: boolean) => {
    mutedRef.current = next;
    setMutedValue(next);
  }, []);

  const [errorText, setErrorText] = useState<string | null>(null);
  const [userCaption, setUserCaption] = useState('');
  const userCaptionRef = useRef('');
  const [aiCaption, setAiCaption] = useState('');
  const aiCaptionRef = useRef('');
  const [level, setLevel] = useState(0);
  const levelSmoothRef = useRef(0);
  const micLevelRef = useRef(0);
  const aiLevelRef = useRef(0);
  const speakingAudioLiveRef = useRef(false);
  const [speakingAudioLive, setSpeakingAudioLiveValue] = useState(false);

  /* ── 마이크 (LiveMicStreamer) ── */
  const [micSupported] = useState(() => Platform.OS !== 'web' && hasNativeAudioStream());
  const [micPerm, setMicPermValue] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const micPermRef = useRef<'unknown' | 'granted' | 'denied'>('unknown');
  const setMicPerm = useCallback((next: 'unknown' | 'granted' | 'denied') => {
    micPermRef.current = next;
    setMicPermValue(next);
  }, []);
  const [micFailed, setMicFailedValue] = useState(false);
  const micFailedRef = useRef(false);
  const setMicFailed = useCallback((next: boolean) => {
    micFailedRef.current = next;
    setMicFailedValue(next);
  }, []);
  const [micStreaming, setMicStreamingValue] = useState(false);
  const micStreamingRef = useRef(false);
  const setMicStreaming = useCallback((next: boolean) => {
    if (micStreamingRef.current === next) return;
    micStreamingRef.current = next;
    if (!next) micLevelRef.current = 0;
    setMicStreamingValue(next);
  }, []);
  const [micArmed, setMicArmedValue] = useState(false);
  const micArmedRef = useRef(false);
  const setMicArmed = useCallback((next: boolean) => {
    if (micArmedRef.current === next) return;
    micArmedRef.current = next;
    setMicArmedValue(next);
  }, []);
  const micCtrlRef = useRef<LiveMicHandle | null>(null);
  const micResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* ── 세션 참조 ── */
  const openRef = useRef(false);
  const sessionRef = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const setupDoneRef = useRef(false);
  const sawGoAwayRef = useRef(false);
  const receivedFrameRef = useRef(0);
  const frameChainRef = useRef<Promise<void>>(Promise.resolve());
  const setupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openingSentRef = useRef(false);
  const speechGateRef = useRef<LiveSpeechGate>(createLiveSpeechGate());
  const touchedAudioRef = useRef(false);

  /* ── 응답 오디오 재생 ── */
  const playQueueRef = useRef<Uint8Array[]>([]);
  const playPendingBytesRef = useRef(0);
  const segmentStartedRef = useRef(false);
  const turnDoneRef = useRef(false);
  const responseActiveRef = useRef(false);
  const outputSampleRateRef = useRef(LIVE_AUDIO_OUTPUT_RATE);
  const playlistRef = useRef<AudioPlaylist | null>(null);
  const playlistStatusSubRef = useRef<{ remove: () => void } | null>(null);
  const playlistTrackSubRef = useRef<{ remove: () => void } | null>(null);
  const playlistFilesRef = useRef<(File | null)[]>([]);
  const queueStartedRef = useRef(false);
  const queuePlayingRef = useRef(false);
  const queueDrainedRef = useRef(false);
  const playlistBrokenRef = useRef(false);
  const preparingRef = useRef(false);
  const playEpochRef = useRef(0);
  const segSeqRef = useRef(0);
  /** 폴백: 응답 끝에 한 번에 재생하는 플레이어 */
  const fallbackPlayerRef = useRef<AudioPlayer | null>(null);
  const fallbackSubRef = useRef<{ remove: () => void } | null>(null);
  const fallbackFileRef = useRef<File | null>(null);
  const fallbackPlayingRef = useRef(false);

  const onExchangeRef = useRef<HomeLiveCallOptions['onExchange']>(options.onExchange);
  onExchangeRef.current = options.onExchange;
  const voiceRef = useRef(options.voice);
  voiceRef.current = options.voice;
  const contextRef = useRef(options.context);
  contextRef.current = options.context;

  const clearTimer = (ref: React.MutableRefObject<ReturnType<typeof setTimeout> | null>) => {
    if (ref.current) {
      clearTimeout(ref.current);
      ref.current = null;
    }
  };

  const setSpeakingAudioLive = useCallback((next: boolean) => {
    if (speakingAudioLiveRef.current === next) return;
    speakingAudioLiveRef.current = next;
    setSpeakingAudioLiveValue(next);
  }, []);

  /* ─────────────────────────── 자막(대화 턴) 확정 ─────────────────────────── */

  const finalizeExchange = () => {
    const u = userCaptionRef.current.trim();
    const a = aiCaptionRef.current.trim();
    if (!u && !a) return;
    userCaptionRef.current = '';
    aiCaptionRef.current = '';
    setUserCaption('');
    setAiCaption('');
    try {
      onExchangeRef.current?.({ user: u, ai: a });
    } catch {
      // 부모 콜백 오류로 통화가 끊기지 않게
    }
  };

  /* ─────────────────────────── 마이크 제어 (반이중) ─────────────────────────── */

  const stopMicNow = useCallback(() => {
    clearTimer(micResumeTimerRef);
    micArmedRef.current = false;
    setMicArmedValue(false);
    micLevelRef.current = 0;
    try {
      micCtrlRef.current?.stopNow();
    } catch {
      // 무시
    }
  }, []);

  const scheduleMicRearm = useCallback(
    (delayMs: number = LIVE_MIC_RESUME_DELAY_MS) => {
      clearTimer(micResumeTimerRef);
      micResumeTimerRef.current = setTimeout(() => {
        micResumeTimerRef.current = null;
        if (!openRef.current || stateRef.current !== 'listening') return;
        if (mutedRef.current || micFailedRef.current || micPermRef.current !== 'granted') return;
        micArmedRef.current = true;
        setMicArmedValue(true);
      }, Math.max(0, delayMs));
    },
    [],
  );

  /* ─────────────────────────── 재생 정리 ─────────────────────────── */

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

  const releaseFallbackPlayer = useCallback(() => {
    const player = fallbackPlayerRef.current;
    fallbackPlayerRef.current = null;
    fallbackPlayingRef.current = false;
    try {
      fallbackSubRef.current?.remove();
    } catch {
      // 무시
    }
    fallbackSubRef.current = null;
    if (player) {
      try {
        player.pause();
      } catch {
        // 무시
      }
      try {
        player.remove();
      } catch {
        // 무시
      }
    }
    const file = fallbackFileRef.current;
    fallbackFileRef.current = null;
    deleteFileQuietly(file);
  }, []);

  const clearPlayback = useCallback(() => {
    playEpochRef.current += 1;
    playQueueRef.current = [];
    playPendingBytesRef.current = 0;
    preparingRef.current = false;
    segmentStartedRef.current = false;
    disposePlaylist();
    releaseFallbackPlayer();
  }, [disposePlaylist, releaseFallbackPlayer]);

  const ensurePlaybackMode = async () => {
    try {
      touchedAudioRef.current = true;
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, interruptionMode: 'doNotMix' });
    } catch {
      // 세션 전환이 실패해도 재생은 시도한다
    }
  };

  /* ─────────────────────────── 재생 파이프 ─────────────────────────── */

  // 아래 함수들은 렌더마다 새로 만들어지고, 네이티브 리스너 · WS 핸들러는 ref 를 통해 항상 최신 함수를 부른다.
  const pumpPlaybackRef = useRef<() => void>(() => {});
  const finishSpeakingRef = useRef<() => void>(() => {});

  const maybeFinishAfterAudio = () => {
    if (
      openRef.current &&
      stateRef.current === 'speaking' &&
      turnDoneRef.current &&
      playPendingBytesRef.current <= 0 &&
      !queuePlayingRef.current &&
      !fallbackPlayingRef.current &&
      !preparingRef.current
    ) {
      finishSpeakingRef.current();
    }
  };

  const handlePlaylistStatus = (status: AudioPlaylistStatus) => {
    if (!status.didJustFinish) return;
    if (!playlistRef.current) return;
    queuePlayingRef.current = false;
    if (!openRef.current) return;
    if (turnDoneRef.current && playPendingBytesRef.current <= 0 && !preparingRef.current) {
      finishSpeakingRef.current();
      return;
    }
    queueDrainedRef.current = true;
    pumpPlaybackRef.current();
  };

  const handlePlaylistTrackChanged = (e: { previousIndex: number; currentIndex: number }) => {
    if (!(e.previousIndex >= 0) || e.previousIndex === e.currentIndex) return;
    const done = playlistFilesRef.current[e.previousIndex];
    if (done) {
      playlistFilesRef.current[e.previousIndex] = null;
      deleteFileQuietly(done);
    }
  };

  const playlistStatusHandlerRef = useRef(handlePlaylistStatus);
  playlistStatusHandlerRef.current = handlePlaylistStatus;
  const playlistTrackHandlerRef = useRef(handlePlaylistTrackChanged);
  playlistTrackHandlerRef.current = handlePlaylistTrackChanged;

  const ensurePlaylist = (): AudioPlaylist | null => {
    if (playlistRef.current) return playlistRef.current;
    if (playlistBrokenRef.current) return null;
    try {
      const pl = createAudioPlaylist({ sources: [], updateInterval: 250, loop: 'none' });
      playlistFilesRef.current = [];
      playlistStatusSubRef.current = pl.addListener('playlistStatusUpdate', (status: AudioPlaylistStatus) => {
        playlistStatusHandlerRef.current(status);
      });
      playlistTrackSubRef.current = pl.addListener('trackChanged', (e: { previousIndex: number; currentIndex: number }) => {
        playlistTrackHandlerRef.current(e);
      });
      playlistRef.current = pl;
      return pl;
    } catch {
      playlistBrokenRef.current = true;
      return null;
    }
  };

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

  const prepareWavFile = async (pcm: Uint8Array, sampleRate: number, session: number): Promise<File | null> => {
    const seq = ++segSeqRef.current;
    const file = new File(Paths.cache, `laim-homecall-${session}-${seq}.wav`);
    try {
      const wav = buildPcmWavBytes(pcm, sampleRate, 1);
      if (file.exists) file.delete();
      file.create({ overwrite: true, intermediates: true });
      await file.write(wav);
      if (!openRef.current || session !== sessionRef.current) {
        deleteFileQuietly(file);
        return null;
      }
      return file;
    } catch {
      deleteFileQuietly(file);
      return null;
    }
  };

  /** 쌓인 응답 오디오에서 재생 조각 하나를 떼어 낸다 (첫 800ms · 다음 600ms · turnDone/forceFlush 면 남은 만큼) */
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

  /** 폴백 — AudioPlaylist 를 못 만드는 기기: turnComplete 뒤 남은 오디오를 한 파일로 만들어 한 번에 재생한다 */
  const pumpFallback = () => {
    if (!openRef.current) return;
    if (fallbackPlayingRef.current || preparingRef.current) return;
    if (!turnDoneRef.current) return;
    const pending = playPendingBytesRef.current;
    if (pending <= 0) {
      maybeFinishAfterAudio();
      return;
    }
    const sampleRate = outputSampleRateRef.current || LIVE_AUDIO_OUTPUT_RATE;
    const pcm = concatBytes(playQueueRef.current);
    playQueueRef.current = [];
    playPendingBytesRef.current = 0;
    const evenLen = pcm.length - (pcm.length % 2);
    if (evenLen < 2) {
      maybeFinishAfterAudio();
      return;
    }
    preparingRef.current = true;
    const session = sessionRef.current;
    const epoch = playEpochRef.current;
    void (async () => {
      const slice = evenLen === pcm.length ? pcm : pcm.subarray(0, evenLen);
      const file = await prepareWavFile(slice, sampleRate, session);
      preparingRef.current = false;
      if (epoch !== playEpochRef.current) {
        deleteFileQuietly(file);
        return;
      }
      if (!file || !openRef.current || session !== sessionRef.current) {
        deleteFileQuietly(file);
        maybeFinishAfterAudio();
        return;
      }
      try {
        await ensurePlaybackMode();
        if (epoch !== playEpochRef.current || !openRef.current || session !== sessionRef.current) {
          deleteFileQuietly(file);
          return;
        }
        const player = createAudioPlayer({ uri: file.uri }, { updateInterval: 100, keepAudioSessionActive: true });
        fallbackPlayerRef.current = player;
        fallbackFileRef.current = file;
        fallbackPlayingRef.current = true;
        fallbackSubRef.current = player.addListener('playbackStatusUpdate', (status: AudioStatus) => {
          if (fallbackPlayerRef.current !== player || !status.didJustFinish) return;
          releaseFallbackPlayer();
          finishSpeakingRef.current();
        });
        player.play();
      } catch {
        preparingRef.current = false;
        releaseFallbackPlayer();
        maybeFinishAfterAudio();
      }
    })();
  };

  const pumpPlayback = () => {
    if (!openRef.current) return;
    if (playlistBrokenRef.current) {
      pumpFallback();
      return;
    }
    if (preparingRef.current) return;
    const forceFlush = queueDrainedRef.current && segmentStartedRef.current;
    const seg = takeSegmentPcm(forceFlush);
    if (!seg) {
      maybeFinishAfterAudio();
      return;
    }
    preparingRef.current = true;
    const session = sessionRef.current;
    const epoch = playEpochRef.current;
    void prepareWavFile(seg.pcm, seg.sampleRate, session).then((file) => {
      preparingRef.current = false;
      if (epoch !== playEpochRef.current) {
        deleteFileQuietly(file);
        return;
      }
      if (!file) {
        maybeFinishAfterAudio();
        return;
      }
      if (!openRef.current || session !== sessionRef.current) {
        deleteFileQuietly(file);
        return;
      }
      if (!enqueuePlaylistFile(file)) {
        // AudioPlaylist 를 못 쓰면 한 번에 재생하는 폴백으로 내려간다 — 이번 조각은 큐 앞으로 되돌려 잃지 않는다
        deleteFileQuietly(file);
        playlistBrokenRef.current = true;
        disposePlaylist();
        playQueueRef.current.unshift(seg.pcm);
        playPendingBytesRef.current += seg.pcm.length;
        pumpPlaybackRef.current();
        return;
      }
      pumpPlaybackRef.current();
    });
  };
  pumpPlaybackRef.current = pumpPlayback;

  const finishSpeaking = () => {
    if (stateRef.current !== 'speaking') return;
    turnDoneRef.current = false;
    responseActiveRef.current = false;
    segmentStartedRef.current = false;
    disposePlaylist();
    releaseFallbackPlayer();
    aiLevelRef.current = 0;
    setSpeakingAudioLive(false);
    setCallState(nextHomeCallState(stateRef.current, 'ai_done'));
    scheduleMicRearm();
  };
  finishSpeakingRef.current = finishSpeaking;

  const beginResponse = () => {
    if (responseActiveRef.current) return;
    // 직전 턴의 자막이 남아 있으면 이제 채팅 영역으로 확정한다
    finalizeExchange();
    responseActiveRef.current = true;
    turnDoneRef.current = false;
    segmentStartedRef.current = false;
    queueDrainedRef.current = false;
    if (stateRef.current === 'listening') {
      // 반이중: AI 가 말하기 시작하면 마이크 스트림을 즉시 멈춘다 (스피커 재생이 묻히지 않게 .playback 으로)
      stopMicNow();
      setCallState(nextHomeCallState(stateRef.current, 'ai_start'));
    }
    void ensurePlaybackMode();
  };

  const onModelAudio = (data: string, sampleRate: number) => {
    beginResponse();
    if (sampleRate > 0) outputSampleRateRef.current = sampleRate;
    const bytes = base64ToBytes(data);
    const evenLen = bytes.length - (bytes.length % 2);
    if (evenLen < 2) return;
    const chunk = evenLen === bytes.length ? bytes : bytes.subarray(0, evenLen);
    // 오브 레벨 — 지금 도착한 AI 목소리 조각의 실제 파형 크기
    aiLevelRef.current = aiAudioLevelFromPcm(chunk);
    setSpeakingAudioLive(true);
    playQueueRef.current.push(chunk);
    playPendingBytesRef.current += evenLen;
    pumpPlaybackRef.current();
  };

  const onOutputText = (text: string) => {
    beginResponse();
    aiCaptionRef.current = appendCaption(aiCaptionRef.current, text);
    setAiCaption(aiCaptionRef.current);
  };

  const onInputText = (text: string) => {
    clearTimer(openingTimerRef);
    userCaptionRef.current = appendUserCaption(userCaptionRef.current, text);
    setUserCaption(userCaptionRef.current);
  };

  const onTurnComplete = () => {
    if (!responseActiveRef.current) return;
    turnDoneRef.current = true;
    if (stateRef.current === 'speaking') pumpPlaybackRef.current();
  };

  const onInterrupted = () => {
    clearPlayback();
    turnDoneRef.current = false;
    responseActiveRef.current = false;
    aiLevelRef.current = 0;
    setSpeakingAudioLive(false);
    finalizeExchange();
    if (stateRef.current === 'speaking') {
      setCallState(nextHomeCallState(stateRef.current, 'interrupted'));
      scheduleMicRearm();
    }
  };

  /* ─────────────────────────── 마이크 콜백 ─────────────────────────── */

  const onMicBuffer = useCallback((buffer: AudioStreamBuffer) => {
    if (!openRef.current || !micStreamingRef.current) return;
    if (stateRef.current !== 'listening' || !setupDoneRef.current || mutedRef.current) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1) return;
    try {
      const chunk = pcmChunkFromStream(buffer.data, buffer.sampleRate, buffer.channels, LIVE_AUDIO_INPUT_RATE);
      if (!chunk) return;
      ws.send(serializeLiveMessage(buildLiveAudioMessage(chunk.pcmBase64, LIVE_AUDIO_INPUT_RATE)));
      micLevelRef.current = pcmLevelFromRms(chunk.rms);
      const step = stepLiveSpeechGate(speechGateRef.current, chunk.rms, Date.now());
      speechGateRef.current = step.state;
      if (step.speechStarted) clearTimer(openingTimerRef);
    } catch {
      // 보내지 못한 조각은 다음 조각으로 이어 간다
    }
  }, []);

  const onMicStreamingChange = useCallback(
    (streaming: boolean) => {
      setMicStreaming(streaming);
      if (streaming) touchedAudioRef.current = true;
    },
    [setMicStreaming],
  );

  const failSessionRef = useRef<(message: string) => void>(() => {});

  const onMicError = useCallback((_reason: string) => {
    setMicStreaming(false);
    micArmedRef.current = false;
    setMicArmedValue(false);
    micFailedRef.current = true;
    setMicFailedValue(true);
    failSessionRef.current(HOME_CALL_MIC_FAILED_MESSAGE);
  }, [setMicStreaming]);

  /* ─────────────────────────── 세션 정리 · 실패 ─────────────────────────── */

  const teardownTransport = () => {
    setupDoneRef.current = false;
    clearTimer(setupTimerRef);
    clearTimer(openingTimerRef);
    clearTimer(micResumeTimerRef);
    micArmedRef.current = false;
    setMicArmedValue(false);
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
    if (touchedAudioRef.current) {
      touchedAudioRef.current = false;
      try {
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, interruptionMode: 'doNotMix' }).catch(() => {});
      } catch {
        // 무시
      }
    }
  };

  const cleanupSession = () => {
    openRef.current = false;
    sessionRef.current += 1;
    teardownTransport();
  };

  const failSession = (message: string) => {
    openRef.current = false;
    sessionRef.current += 1;
    teardownTransport();
    finalizeExchange();
    micLevelRef.current = 0;
    aiLevelRef.current = 0;
    setSpeakingAudioLive(false);
    levelSmoothRef.current = 0;
    setLevel(0);
    setMicArmed(false);
    setErrorText(message || HOME_CALL_FAILED_MESSAGE);
    setCallState(nextHomeCallState(stateRef.current, 'fail'));
  };
  failSessionRef.current = failSession;

  /* ─────────────────────────── 서버 메시지 ─────────────────────────── */

  const sendOpeningGreeting = () => {
    if (openingSentRef.current || responseActiveRef.current) return;
    if (stateRef.current !== 'listening' || !setupDoneRef.current) return;
    if (speechGateRef.current.inSpeech) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1) return;
    openingSentRef.current = true;
    try {
      ws.send(serializeLiveMessage(buildLiveTextMessage(HOME_CALL_OPENING_TEXT)));
    } catch {
      openingSentRef.current = false;
    }
  };

  const handleServerMessageRef = useRef<(raw: string) => void>(() => {});
  const handleServerMessage = (raw: string) => {
    const events = parseLiveServerMessage(raw);
    for (const ev of events) {
      switch (ev.type) {
        case 'setupComplete': {
          setupDoneRef.current = true;
          clearTimer(setupTimerRef);
          setCallState(nextHomeCallState(stateRef.current, 'connected'));
          scheduleMicRearm(0);
          clearTimer(openingTimerRef);
          openingTimerRef.current = setTimeout(() => {
            openingTimerRef.current = null;
            sendOpeningGreeting();
          }, HOME_CALL_OPENING_DELAY_MS);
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
        case 'generationComplete':
          onTurnComplete();
          break;
        case 'interrupted':
          onInterrupted();
          break;
        case 'goAway':
          sawGoAwayRef.current = true;
          break;
        case 'error':
          failSessionRef.current(redactLiveSecret(ev.message));
          return;
        default:
          break;
      }
    }
  };
  handleServerMessageRef.current = handleServerMessage;

  /* ─────────────────────────── 통화 시작 ─────────────────────────── */

  const startSession = async () => {
    cleanupSession();
    openRef.current = true;
    const session = ++sessionRef.current;
    sawGoAwayRef.current = false;
    receivedFrameRef.current = 0;
    frameChainRef.current = Promise.resolve();
    openingSentRef.current = false;
    responseActiveRef.current = false;
    turnDoneRef.current = false;
    segmentStartedRef.current = false;
    outputSampleRateRef.current = LIVE_AUDIO_OUTPUT_RATE;
    playlistBrokenRef.current = false;
    userCaptionRef.current = '';
    aiCaptionRef.current = '';
    setUserCaption('');
    setAiCaption('');
    micLevelRef.current = 0;
    aiLevelRef.current = 0;
    levelSmoothRef.current = 0;
    setLevel(0);
    setSpeakingAudioLive(false);
    speechGateRef.current = createLiveSpeechGate();
    setMuted(false);
    setMicFailed(false);
    setMicArmed(false);
    setMicStreaming(false);
    setErrorText(null);
    startedAtRef.current = Date.now();
    setElapsedSec(0);
    setCallState(nextHomeCallState('idle', 'connect'));

    // 1) 마이크 권한 (웹은 권한 없이 토큰까지 간 뒤 앱 전용 안내로 정리한다)
    if (Platform.OS !== 'web' && micSupported) {
      let granted = micPermRef.current === 'granted';
      if (!granted) {
        try {
          const perm = await requestRecordingPermissionsAsync();
          granted = !!perm?.granted;
        } catch {
          granted = false;
        }
      }
      if (session !== sessionRef.current) return;
      setMicPerm(granted ? 'granted' : 'denied');
      if (!granted) {
        failSession(HOME_CALL_MIC_DENIED_MESSAGE);
        return;
      }
    }

    // 2) 15분 일회용 토큰 (GEMINI_API_KEY 는 서버에만 있다 · AI 비서 지시문·목소리는 토큰에 잠긴다)
    let token: HomeLiveTokenResponse | null = null;
    try {
      token = await apiHomeLiveToken(voiceRef.current, contextRef.current);
    } catch (err) {
      if (session !== sessionRef.current) return;
      const msg = err instanceof Error && err.message ? err.message : HOME_CALL_FAILED_MESSAGE;
      failSession(redactLiveSecret(msg));
      return;
    }
    if (session !== sessionRef.current) return;

    // 3) 웹 · 구빌드는 실시간 마이크 스트림(AudioStream)이 없어 통화를 열지 않는다
    if (Platform.OS === 'web') {
      failSession(HOME_CALL_WEB_MESSAGE);
      return;
    }
    if (!micSupported) {
      failSession(HOME_CALL_UNSUPPORTED_MESSAGE);
      return;
    }

    // 4) WebSocket → setup {} → setupComplete
    let url = '';
    try {
      url = buildLiveWebSocketUrl(token.token, token.wsUrl);
    } catch {
      failSession(HOME_CALL_FAILED_MESSAGE);
      return;
    }
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      failSession('실시간 연결을 열지 못했어요. 다시 시도해 주세요.');
      return;
    }
    wsRef.current = ws;
    try {
      ws.binaryType = 'arraybuffer';
    } catch {
      // binaryType 을 못 바꾸는 런타임이면 Blob 으로 와도 onmessage 가 변환해 처리한다
    }
    setupTimerRef.current = setTimeout(() => {
      if (session !== sessionRef.current || setupDoneRef.current) return;
      const received = receivedFrameRef.current;
      failSession(
        received > 0
          ? 'AI 비서가 연결을 마치지 못했어요. 전화 버튼을 눌러 다시 연결해 주세요.'
          : 'AI 비서가 응답하지 않아요. 전화 버튼을 눌러 다시 연결해 주세요.',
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
      frameChainRef.current = frameChainRef.current
        .then(async () => {
          if (session !== sessionRef.current || !openRef.current) return;
          const text = await readLiveSocketFrameText(data);
          if (!text) return;
          if (session !== sessionRef.current || !openRef.current) return;
          handleServerMessageRef.current(text);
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

  const startSessionRef = useRef(startSession);
  startSessionRef.current = startSession;

  /* ─────────────────────────── 버튼 동작 ─────────────────────────── */

  const start = useCallback(() => {
    void startSessionRef.current().catch(() => {
      if (!openRef.current) return;
      try {
        failSessionRef.current(HOME_CALL_FAILED_MESSAGE);
      } catch {
        // 무시
      }
    });
  }, []);

  const hangup = useCallback(() => {
    finalizeExchange();
    cleanupSession();
    micLevelRef.current = 0;
    aiLevelRef.current = 0;
    levelSmoothRef.current = 0;
    setSpeakingAudioLive(false);
    setLevel(0);
    setMuted(false);
    setUserCaption('');
    setAiCaption('');
    userCaptionRef.current = '';
    aiCaptionRef.current = '';
    setElapsedSec(0);
    setErrorText(null);
    setCallState(nextHomeCallState(stateRef.current, 'hangup'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanupSession, setCallState, setMuted, setSpeakingAudioLive]);

  const toggleMute = useCallback(() => {
    if (!isHomeCallLive(stateRef.current)) return;
    const next = !mutedRef.current;
    setMuted(next);
    if (next) {
      stopMicNow();
      micLevelRef.current = 0;
    } else if (stateRef.current === 'listening' && micPermRef.current === 'granted' && !micFailedRef.current) {
      scheduleMicRearm(LIVE_MIC_RESUME_DELAY_MS);
    }
  }, [scheduleMicRearm, setMuted, stopMicNow]);

  /* ─────────────────────────── 타이머 · 레벨 루프 ─────────────────────────── */

  // 경과 시간 — 연결 중부터 1초마다 갱신
  useEffect(() => {
    if (!isHomeCallLive(state)) return;
    const tick = () => setElapsedSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [state]);

  // 오브 레벨 — 80ms 마다 내 목소리(듣는 중) · AI 목소리(말하는 중) 크기를 비대칭 스무딩
  useEffect(() => {
    if (!isHomeCallLive(state)) return;
    const timer = setInterval(() => {
      const target = homeCallTargetLevel(stateRef.current, micLevelRef.current, aiLevelRef.current);
      const next = smoothHomeCallLevel(levelSmoothRef.current, target, VOICE_POLL_MS);
      levelSmoothRef.current = next;
      const rounded = Math.round(next * 100) / 100;
      setLevel((prev) => (Math.abs(prev - rounded) < 0.01 ? prev : rounded));
    }, VOICE_POLL_MS);
    return () => clearInterval(timer);
  }, [state]);

  // 앱이 백그라운드로 가면 마이크를 멈추고, 돌아오면 다시 듣는다
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background' || next === 'inactive') {
        stopMicNow();
        return;
      }
      if (next !== 'active') return;
      if (!openRef.current || stateRef.current !== 'listening') return;
      if (mutedRef.current || micFailedRef.current || micPermRef.current !== 'granted') return;
      micArmedRef.current = true;
      setMicArmedValue(true);
    });
    return () => {
      try {
        sub.remove();
      } catch {
        // 무시
      }
    };
  }, [stopMicNow]);

  // 언마운트(시트 닫힘) → 통화 정리
  useEffect(
    () => () => {
      try {
        finalizeExchange();
      } catch {
        // 무시
      }
      openRef.current = false;
      sessionRef.current += 1;
      clearTimer(setupTimerRef);
      clearTimer(openingTimerRef);
      clearTimer(micResumeTimerRef);
      setMicStreaming(false);
      micArmedRef.current = false;
      setMicArmedValue(false);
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
      if (touchedAudioRef.current) {
        touchedAudioRef.current = false;
        try {
          void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, interruptionMode: 'doNotMix' }).catch(() => {});
        } catch {
          // 무시
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const live = isHomeCallLive(state);
  const micMounted = live && micSupported && micPerm === 'granted' && !micFailed;
  const micActive = micMounted && micArmed && state === 'listening' && !muted;
  const levelLive = state === 'listening' ? micStreaming && !muted : state === 'speaking' ? speakingAudioLive : false;

  return {
    state,
    live,
    elapsedSec,
    muted,
    level,
    levelLive,
    statusLabel: homeCallStatusLabel(state),
    statusHint: homeCallStatusHint(state, muted),
    errorText,
    userCaption,
    aiCaption,
    micMounted,
    micActive,
    micRef: micCtrlRef,
    onMicBuffer,
    onMicStreamingChange,
    onMicError,
    start,
    hangup,
    toggleMute,
  };
}
