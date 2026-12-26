/**
 * 매핑 · AI와 말하며 맞추기 (Gemini Live 카메라 코칭) — 전체화면 몰입 카메라 · 재생 전용
 *
 *  · 이 파일은 expo-audio 네이티브 모듈(빌드 20+)이 있을 때만 불러온다 (MappingTool 의 loadLiveCoachModal 참고).
 *    빌드 19 이하·웹에서는 이 모듈을 require 하지 않고 기존 「실시간 AI 코칭(연속 자동 진단)」으로 폴백한다.
 *
 *  ※ 2026-12-26 — iOS 네이티브 크래시(실시간 마이크 스트림) 원인 제거:
 *    앱은 마이크를 직접 열지 않는다(녹음 스트림도, 입력 탭도 없다).
 *    소리는 AI 응답 재생 전용(createAudioPlayer · .playback)만 쓴다.
 *    질문은 ① 하단 빠른 질문 칩 ② 한 줄 질문 입력창(아이폰 기본 키보드의 받아쓰기 마이크로 말해도 된다)으로 보낸다.
 *
 *  흐름
 *   1) 카메라 권한 → POST /api/mapping/live-token (15분 일회용 토큰 · 코치 지시문은 토큰에 잠김)
 *   2) wss://…BidiGenerateContentConstrained?access_token=… 연결 → {"setup":{}} → setupComplete
 *      ※ Gemini Live 서버는 UTF-8 JSON 을 바이너리 프레임(ArrayBuffer · Blob)으로 보낸다 —
 *        ws.binaryType = 'arraybuffer' 로 받고 onmessage 에서 문자열·바이너리를 모두 UTF-8 디코딩한다.
 *   3) 카메라 프레임: takePictureAsync → (긴 변 960px JPEG · EXIF 회전) → realtimeInput.video (1.8초 간격 · 전송 중이면 건너뜀)
 *   4) 질문: clientContent.turns (빠른 질문 칩 · 직접 입력한 한 줄 질문 · 첫 인사)
 *   5) 서버 응답: serverContent.outputTranscription.text → 화면 자막(최대 3줄)
 *                serverContent.modelTurn.parts[].inlineData(audio/pcm;rate=24000) → WAV 로 감싸 expo-audio createAudioPlayer(.playback) 로 재생
 *   6) ✕ 나오기 → ws.close() · 타이머 해제 · 임시 WAV 삭제 · 오디오 세션 원복
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer, type AudioStatus } from 'expo-audio';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { File, Paths } from 'expo-file-system';
import { StatusBar } from 'expo-status-bar';
import {
  ActivityIndicator,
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
  LIVE_AUDIO_OUTPUT_RATE,
  LIVE_CAM_DENIED_MESSAGE,
  LIVE_FRAME_DIRECT_MAX_CHARS,
  LIVE_FRAME_INTERVAL_MS,
  LIVE_FRAME_MAX_SIDE,
  LIVE_FRAME_QUALITY,
  LIVE_OPENING_DELAY_MS,
  LIVE_OPENING_TEXT,
  LIVE_QUESTION_CHIPS,
  LIVE_SETUP_TIMEOUT_MS,
  appendCaption,
  appendUserCaption,
  base64ToBytes,
  buildLiveSetupMessage,
  buildLiveSocketUrlFromToken,
  buildLiveTextMessage,
  buildLiveVideoMessage,
  buildPcmWavBytes,
  concatBytes,
  liveCaptionText,
  livePhaseBadge,
  liveSocketCloseMessage,
  parseLiveServerMessage,
  pcmBytesToMs,
  readLiveSocketFrameText,
  redactLiveSecret,
  serializeLiveMessage,
  shouldStartSegment,
  type LivePhase,
} from '@/domain/geminiLive';
import {
  MappingDiagnoseError,
  requestMappingLiveToken,
  type DiagnoseContext,
  type MappingLiveToken,
} from '@/domain/projectionMapping';
import { compressPhotoForDiagnose } from '@/utils/mappingPhoto';

/* 몰입 모드(카메라 위 오버레이)는 스킨과 무관하게 항상 어두운 배경 기준 */
const LIME = '#C8FF3E';
const ON_LIME = '#0E0F10';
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
  const frameBusyRef = useRef(false);
  const setupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openingSentRef = useRef(false);

  /** 이번 세션에서 오디오 세션(재생 모드)을 건드렸는지 — 정리할 때만 재생 모드로 되돌린다 */
  const touchedAudioRef = useRef(false);

  /* ── 응답 오디오 재생 ── */
  const playQueueRef = useRef<Uint8Array[]>([]);
  const playPendingBytesRef = useRef(0);
  const playingRef = useRef(false);
  const segmentStartedRef = useRef(false);
  const turnDoneRef = useRef(false);
  const responseActiveRef = useRef(false);
  const inputActiveRef = useRef(false);
  const outputSampleRateRef = useRef(LIVE_AUDIO_OUTPUT_RATE);
  const playerRef = useRef<PlayerHandle | null>(null);
  /** 재생 중에 미리 만들어 둔 다음 조각 */
  const nextHandleRef = useRef<PlayerHandle | null>(null);
  /** 다음 조각을 만드는 중인지 (동시 준비 방지) */
  const preparingRef = useRef(false);
  /** 중단·음소거로 재생을 비울 때마다 올린다 — 이미 시작한 prepare 결과를 버리기 위한 세대 번호 */
  const playEpochRef = useRef(0);
  const segSeqRef = useRef(0);

  /* ── 타이머 정리 ── */
  const clearTimer = (ref: React.MutableRefObject<ReturnType<typeof setTimeout> | null>) => {
    if (ref.current) {
      clearTimeout(ref.current);
      ref.current = null;
    }
  };

  /* ─────────────────────────── 응답 오디오 재생 (PCM → WAV → createAudioPlayer) ─────────────────────────── */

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
  }, [releaseHandle]);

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
    setPhase('listening');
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

  /** 쌓인 오디오에서 재생 조각 하나를 떼어 낸다 (첫 조각 500ms · 다음 250ms · turnComplete 뒤에는 남은 만큼) */
  const takeSegmentPcm = (): { pcm: Uint8Array; sampleRate: number } | null => {
    const pending = playPendingBytesRef.current;
    if (pending <= 0) return null;
    const sampleRate = outputSampleRateRef.current || LIVE_AUDIO_OUTPUT_RATE;
    if (!shouldStartSegment(pending, sampleRate, turnDoneRef.current, !segmentStartedRef.current)) return null;
    const pcm = concatBytes(playQueueRef.current);
    playQueueRef.current = [];
    playPendingBytesRef.current = 0;
    const evenLen = pcm.length - (pcm.length % 2);
    if (evenLen < 2) return null;
    segmentStartedRef.current = true;
    return { pcm: evenLen === pcm.length ? pcm : pcm.subarray(0, evenLen), sampleRate };
  };

  /** 쌓인 응답 오디오를 조각내어 차례로 재생 — 다 재생하고 turnComplete 면 다시 듣기로 돌아간다 */
  const pumpPlayback = () => {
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
        pumpPlayback();
      });
      return;
    }

    // 남은 오디오가 없고 AI 가 말을 마쳤으면 다시 카메라 보기로 돌아간다
    if (playPendingBytesRef.current <= 0 && turnDoneRef.current && phaseRef.current === 'speaking') {
      finishSpeaking();
    }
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
      setPhase('speaking');
    }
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
    turnDoneRef.current = true;
    if (phaseRef.current === 'speaking') pumpPlayback();
  };

  const onInterrupted = () => {
    clearPlayback();
    turnDoneRef.current = false;
    responseActiveRef.current = false;
    if (phaseRef.current === 'speaking') {
      setPhase('listening');
    }
  };

  const sendTextTurn = (text: string): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1 || !setupDoneRef.current) return false;
    try {
      ws.send(serializeLiveMessage(buildLiveTextMessage(text)));
      return true;
    } catch {
      return false;
    }
  };

  const sendOpeningGreeting = () => {
    if (openingSentRef.current || responseActiveRef.current) return;
    if (phaseRef.current !== 'listening' || !setupDoneRef.current) return;
    if (sendTextTurn(LIVE_OPENING_TEXT)) openingSentRef.current = true;
  };

  /* ─────────────────────────── 카메라 프레임 (1.8초 간격 · 전송 중이면 건너뜀) ─────────────────────────── */

  const scheduleFrame = (delayMs: number) => {
    clearTimer(frameTimerRef);
    if (!openRef.current) return;
    frameTimerRef.current = setTimeout(() => {
      frameTimerRef.current = null;
      void sendFrame();
    }, Math.max(0, delayMs));
  };

  const sendFrame = async () => {
    if (!openRef.current) return;
    const session = sessionRef.current;
    if (frameBusyRef.current) {
      scheduleFrame(LIVE_FRAME_INTERVAL_MS);
      return;
    }
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1 || !setupDoneRef.current) {
      scheduleFrame(600);
      return;
    }
    const cam = cameraRef.current;
    if (!camGrantedRef.current || !cameraReadyRef.current || !cam) {
      scheduleFrame(900);
      return;
    }
    frameBusyRef.current = true;
    try {
      const shot = await cam.takePictureAsync({
        quality: LIVE_FRAME_QUALITY,
        base64: true,
        shutterSound: false,
        skipProcessing: true,
      });
      if (!openRef.current || session !== sessionRef.current) return;
      let b64 = '';
      if (shot?.base64 && shot.base64.length > 0 && shot.base64.length <= LIVE_FRAME_DIRECT_MAX_CHARS) {
        b64 = shot.base64;
      } else if (shot?.uri) {
        // 긴 변 960px 이하 JPEG 로 줄이고 EXIF 회전까지 반영한다
        const compressed = await compressPhotoForDiagnose(shot.uri, shot.width ?? null, shot.height ?? null, {
          maxSide: LIVE_FRAME_MAX_SIDE,
          quality: LIVE_FRAME_QUALITY,
        });
        const comma = compressed.dataUrl.indexOf(',');
        if (comma >= 0) b64 = compressed.dataUrl.slice(comma + 1);
      }
      if (!b64) return;
      const live = wsRef.current;
      if (!live || live.readyState !== 1 || session !== sessionRef.current) return;
      live.send(serializeLiveMessage(buildLiveVideoMessage(b64, 'image/jpeg')));
    } catch {
      // 프레임 한 장 실패는 다음 주기에 다시 시도한다
    } finally {
      frameBusyRef.current = false;
      if (openRef.current && session === sessionRef.current) scheduleFrame(LIVE_FRAME_INTERVAL_MS);
    }
  };

  /* ─────────────────────────── 세션 시작 · 정리 ─────────────────────────── */

  const cleanupSession = () => {
    openRef.current = false;
    sessionRef.current += 1;
    setupDoneRef.current = false;
    clearTimer(frameTimerRef);
    clearTimer(setupTimerRef);
    clearTimer(openingTimerRef);
    frameBusyRef.current = false;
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
    frameBusyRef.current = false;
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
    setSpeakerMuted(false);
    setAiCaption('');
    setUserCaption('');
    setQuestionText('');
    setErrorText(null);
    setNotice(null);
    setCardCollapsed(false);
    setPhase('requesting');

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

    // 2) 15분 일회용 토큰 (GEMINI_API_KEY 는 서버에만 있다)
    let token: MappingLiveToken | null = null;
    let url = '';
    try {
      token = await requestMappingLiveToken(context);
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

  const toggleSpeaker = () => {
    const next = !speakerMutedRef.current;
    setSpeakerMuted(next);
    if (next) {
      // 지금 말하는 소리를 바로 끄고 쌓인 오디오는 버린다 — 자막은 계속 올라온다
      clearPlayback();
      if (phaseRef.current === 'speaking' && turnDoneRef.current) finishSpeaking();
    }
  };

  /** 글 질문 한 개를 보낸다 (빠른 질문 칩 · 직접 입력한 한 줄 질문) */
  const sendQuestionText = (text: string): boolean => {
    const clean = (text ?? '').trim();
    if (!clean) return false;
    if (!sendTextTurn(clean)) {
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

  const badge = livePhaseBadge(phase);
  const caption = liveCaptionText(phase, aiCaption);
  const connecting = phase === 'requesting' || phase === 'connecting';
  const wsReady = phase === 'listening' || phase === 'speaking';
  const canSend = wsReady && questionText.trim().length > 0;

  const hintText = speakerMuted
    ? '소리가 꺼져 있어요. AI 대답은 자막으로 보여 드려요.'
    : connecting
      ? '연결되면 카메라를 보며 질문할 수 있어요.'
      : phase === 'speaking'
        ? 'AI가 말하는 중이에요. 자막을 보거나 다음 질문을 준비해 보세요.'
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
              <Text style={styles.topRemain}>· 실시간 코칭</Text>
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
              <View style={styles.card}>
                <View style={styles.cardHead}>
                  <View style={styles.cardHeadLeft}>
                    <View style={[styles.dot, { backgroundColor: badge.color }]} />
                    <Text style={styles.cardHeadText}>{badge.label}</Text>
                  </View>
                  <PressableScale onPress={() => setCardCollapsed(true)} style={styles.foldBtn} haptic="light">
                    <Ionicons name="chevron-down" size={16} color="rgba(255,255,255,0.85)" />
                  </PressableScale>
                </View>

                {errorText ? (
                  <View style={styles.errorBox}>
                    <Text style={styles.errorText}>{errorText}</Text>
                    <PressableScale onPress={handleRetry} style={styles.retryBtn} haptic="medium">
                      <Ionicons name="refresh" size={15} color={ON_LIME} />
                      <Text style={styles.retryBtnText}>다시 연결</Text>
                    </PressableScale>
                  </View>
                ) : (
                  <View style={styles.captionBox}>
                    {connecting ? <ActivityIndicator size="small" color={LIME} /> : null}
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

                {!errorText ? (
                  <>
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
                        <Ionicons name="arrow-up" size={20} color={ON_LIME} />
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
              </View>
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
      </View>
    </Modal>
  );
}

export default GeminiLiveCoachModal;

const styles = StyleSheet.create({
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
  bottomWrap: { paddingHorizontal: 12 },
  card: {
    paddingHorizontal: 12,
    paddingTop: 9,
    paddingBottom: 10,
    borderRadius: 24,
    backgroundColor: 'rgba(14,15,16,0.74)',
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.35)',
    gap: 5,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardHeadLeft: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  cardHeadText: { fontSize: 11.5, fontWeight: '800', color: 'rgba(255,255,255,0.85)' },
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
    backgroundColor: LIME,
  },
  retryBtnText: { fontSize: 13.5, fontWeight: '800', color: ON_LIME },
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
    backgroundColor: LIME,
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
});
