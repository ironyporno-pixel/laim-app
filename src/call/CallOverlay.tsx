/**
 * 앱 내 1:1 음성 통화 화면 (CallOverlay) + 오디오 브리지 (CallAudioBridge)
 *
 *  · 화면: 발신자 이름 · 경과 시간 · 음소거 · 스피커/이어피스 · 빨간 통화 종료 버튼
 *    - incoming: [거절] [받기]
 *    - outgoing: [취소]  ("벨이 울리고 있어요…")
 *    - connecting/active: [음소거] [스피커/이어피스] + [통화 종료]
 *    - ended: 결과 한 줄 뒤 1.6초 만에 자동으로 닫힌다 (닫기 버튼도 있음)
 *  · 오디오 (CallAudioBridge) — 통화 화면이 connecting/active 일 때만 마운트된다
 *      마이크: expo-audio AudioStream (16kHz · int16 · mono) → streamBufferToPcm16 → sendPcm (통화 WebSocket 바이너리)
 *      재생  : 상대 PCM → PcmChunkBuffer (첫 200ms · 이후 300ms) → WAV 임시 파일 → AudioPlaylist(AVQueuePlayer) 이어 재생
 *      세션  : playAndRecord (allowsRecording + playsInSilentMode + shouldRouteThroughEarpiece)
 *              ※ expo-audio AudioStream.start() 는 원래 .record 로 세션을 바꿔 재생이 묻힌다 →
 *                patches/expo-audio+58.0.12.patch 가 "이미 playAndRecord 면 유지" 하게 해 두었고,
 *                패치가 없는 빌드에서도 시작 직후 한 번 더 playAndRecord 로 되돌려 본다.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  AudioModule,
  createAudioPlaylist,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioStream,
  type AudioPlaylist,
  type AudioPlaylistStatus,
  type AudioStreamBuffer,
} from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { StatusBar } from 'expo-status-bar';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCall } from '@/call/CallProvider';
import { PressableScale } from '@/components/PressableScale';
import {
  CALL_AUDIO_RATE,
  CALL_JITTER_MAX_MS,
  CALL_MAX_QUEUED_CHUNKS,
  CALL_PLAY_CHUNK_MS,
  CALL_PLAY_FIRST_CHUNK_MS,
  PcmChunkBuffer,
  buildCallWavBytes,
  callPcmBytesForMs,
  formatCallClock,
  streamBufferToPcm16,
} from '@/domain/call';

/* 통화 화면 고유 팔레트 — 스킨과 무관하게 어두운 통화 화면으로 고정 */
const CALL_BG = '#0B0C0D';
const CALL_INK = '#FFFFFF';
const CALL_INK2 = 'rgba(255,255,255,0.64)';
const CALL_INK3 = 'rgba(255,255,255,0.42)';
const CALL_SURFACE = 'rgba(255,255,255,0.09)';
const CALL_SURFACE_ACTIVE = 'rgba(255,255,255,0.26)';
const CALL_END = '#FF453A';
const CALL_ACCEPT = '#C8FF3E';
const CALL_ON_ACCEPT = '#0E0F10';

/** 이 빌드의 expo-audio 네이티브 모듈에 AudioStream 클래스가 있는지 (GeminiLiveCoachModal 과 같은 확인) */
export function hasNativeCallAudioStream(): boolean {
  try {
    const mod = AudioModule as unknown as { AudioStream?: unknown } | null | undefined;
    return !!mod && typeof mod.AudioStream === 'function';
  } catch {
    return false;
  }
}

/* ─────────────────────────── 통화 화면 ─────────────────────────── */

export function CallOverlay() {
  const insets = useSafeAreaInsets();
  const {
    session,
    muted,
    speakerOn,
    elapsedMs,
    audioConnected,
    audioNotice,
    acceptCall,
    rejectCall,
    cancelCall,
    endCall,
    toggleMute,
    toggleSpeaker,
    dismissEnded,
  } = useCall();
  const audioSupported = useMemo(() => hasNativeCallAudioStream(), []);

  if (!session) return null;
  const phase = session.phase;
  const incoming = phase === 'incoming';
  const outgoing = phase === 'outgoing';
  const inCall = phase === 'connecting' || phase === 'active';
  const initial = Array.from(session.peerName)[0] ?? '?';

  const onBack = () => {
    if (phase === 'incoming') void rejectCall();
    else if (phase === 'outgoing') void cancelCall();
    else if (inCall) void endCall();
    else dismissEnded();
  };

  const statusText =
    phase === 'incoming'
      ? '라임 통화가 왔어요'
      : phase === 'outgoing'
        ? '벨이 울리고 있어요…'
        : phase === 'connecting'
          ? '연결 중…'
          : phase === 'ended'
            ? (session.endText ?? '통화가 끝났어요')
            : '';

  return (
    <Modal
      visible
      animationType="fade"
      onRequestClose={onBack}
      statusBarTranslucent
      navigationBarTranslucent>
      <StatusBar style="light" />
      <View style={[styles.root, { paddingTop: insets.top + 26, paddingBottom: insets.bottom + 28 }]}>
        {/* 통화 오디오(마이크 스트림 · 재생 큐) — 연결 중/통화 중에만 마운트 */}
        {inCall && audioSupported ? <CallAudioBridge /> : null}

        <View style={styles.top}>
          <View style={styles.brandPill}>
            <Ionicons name="call" size={12} color={CALL_ACCEPT} />
            <Text style={styles.brandText}>라임 통화</Text>
          </View>
        </View>

        <View style={styles.center}>
          <View style={[styles.avatar, incoming ? styles.avatarRinging : null]}>
            <Text style={styles.avatarText}>{initial}</Text>
          </View>
          <Text style={styles.peerName} numberOfLines={1}>
            {session.peerName}
          </Text>

          {phase === 'active' ? (
            <Text style={styles.clock} accessibilityLabel={`통화 시간 ${formatCallClock(elapsedMs)}`}>
              {formatCallClock(elapsedMs)}
            </Text>
          ) : phase === 'ended' ? (
            <Text style={styles.status} numberOfLines={2}>
              {statusText}
            </Text>
          ) : (
            <Text style={styles.status}>{statusText}</Text>
          )}

          {outgoing ? <Text style={styles.hint}>상대가 받을 때까지 기다려 주세요</Text> : null}
          {phase === 'active' && !audioConnected ? <Text style={styles.hint}>오디오 연결 중…</Text> : null}
          {inCall && audioNotice ? (
            <Text style={styles.notice} accessibilityLiveRegion="polite">
              {audioNotice}
            </Text>
          ) : null}
          {inCall && !audioSupported ? (
            <Text style={styles.notice}>이 빌드에서는 통화 오디오를 열 수 없어요.</Text>
          ) : null}
        </View>

        <View style={styles.controls}>
          {incoming ? (
            <View style={styles.ctrlRow}>
              <ControlButton icon="close" label="거절" bg={CALL_END} fg="#FFFFFF" onPress={() => void rejectCall()} />
              <ControlButton
                icon="call"
                label="받기"
                bg={CALL_ACCEPT}
                fg={CALL_ON_ACCEPT}
                onPress={() => void acceptCall()}
              />
            </View>
          ) : outgoing ? (
            <View style={styles.ctrlRow}>
              <ControlButton icon="close" label="취소" bg={CALL_END} fg="#FFFFFF" onPress={() => void cancelCall()} />
            </View>
          ) : inCall ? (
            <>
              <View style={styles.ctrlRow}>
                <ControlButton
                  icon={muted ? 'mic-off' : 'mic'}
                  label={muted ? '음소거됨' : '음소거'}
                  active={muted}
                  onPress={toggleMute}
                />
                <ControlButton
                  icon={speakerOn ? 'volume-high' : 'ear-outline'}
                  label={speakerOn ? '스피커' : '이어피스'}
                  active={speakerOn}
                  onPress={toggleSpeaker}
                />
              </View>
              <View style={styles.endRow}>
                <ControlButton icon="call" label="통화 종료" bg={CALL_END} fg="#FFFFFF" large onPress={() => void endCall()} />
              </View>
            </>
          ) : (
            <PressableScale
              onPress={dismissEnded}
              style={styles.dismissBtn}
              accessibilityRole="button"
              accessibilityLabel="통화 화면 닫기">
              <Text style={styles.dismissText}>닫기</Text>
            </PressableScale>
          )}
        </View>
      </View>
    </Modal>
  );
}

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

function ControlButton({
  icon,
  label,
  onPress,
  bg,
  fg,
  active = false,
  large = false,
}: {
  icon: IoniconName;
  label: string;
  onPress: () => void;
  bg?: string;
  fg?: string;
  active?: boolean;
  large?: boolean;
}) {
  return (
    <View style={styles.ctrlItem}>
      <PressableScale
        onPress={onPress}
        style={[
          styles.ctrl,
          large && styles.ctrlLarge,
          bg ? { backgroundColor: bg } : null,
          active && !bg ? styles.ctrlActive : null,
        ]}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: active }}>
        <Ionicons name={icon} size={large ? 30 : 26} color={fg ?? CALL_INK} />
      </PressableScale>
      <Text style={styles.ctrlLabel}>{label}</Text>
    </View>
  );
}

/* ─────────────────────────── 오디오 브리지 ─────────────────────────── */

function deleteFileQuietly(file: File | null): void {
  if (!file) return;
  try {
    if (file.exists) file.delete();
  } catch {
    // 무시
  }
}

/** 통화 오디오 세션 — 재생(스피커/이어피스)과 녹음을 함께 허용한다 */
async function applyCallAudioMode(earpiece: boolean): Promise<void> {
  try {
    await setAudioModeAsync({
      allowsRecording: true,
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
      shouldRouteThroughEarpiece: earpiece,
    });
  } catch {
    // 세션 전환이 실패해도 재생·녹음은 시도한다
  }
}

function CallAudioBridge() {
  const {
    speakerOn,
    sendPcm,
    registerAudioSink,
    setAudioNotice,
  } = useCall();

  const [micPerm, setMicPerm] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const sendPcmRef = useRef(sendPcm);
  sendPcmRef.current = sendPcm;
  const setNoticeRef = useRef(setAudioNotice);
  setNoticeRef.current = setAudioNotice;

  /* ── 재생 큐 (AudioPlaylist = AVQueuePlayer) ── */
  const playlistRef = useRef<AudioPlaylist | null>(null);
  const queueStartedRef = useRef(false);
  const queuePlayingRef = useRef(false);
  const filesRef = useRef<(File | null)[]>([]);
  const bufferRef = useRef(new PcmChunkBuffer());
  const firstChunkRef = useRef(true);
  const writeChainRef = useRef<Promise<void>>(Promise.resolve());
  const seqRef = useRef(0);
  const disposedRef = useRef(false);

  const disposePlaylist = useCallback(() => {
    const pl = playlistRef.current;
    playlistRef.current = null;
    queueStartedRef.current = false;
    queuePlayingRef.current = false;
    firstChunkRef.current = true;
    bufferRef.current.clear();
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
    // 재생 큐가 가리키던 임시 WAV 파일 정리
    const files = filesRef.current;
    filesRef.current = [];
    for (const f of files) deleteFileQuietly(f);
  }, []);

  const ensurePlaylist = useCallback((): AudioPlaylist | null => {
    if (playlistRef.current) return playlistRef.current;
    try {
      const pl = createAudioPlaylist({ sources: [], updateInterval: 250, loop: 'none' });
      pl.addListener('playlistStatusUpdate', (status: AudioPlaylistStatus) => {
        if (!status.didJustFinish) return;
        queuePlayingRef.current = false;
        // 큐가 마지막 조각까지 다 재생됐다 — 오래 돌면 조각이 쌓이므로, 남은 게 없을 때 새 큐로 갈아탄다
        try {
          if (pl.trackCount >= 24) {
            disposePlaylist();
          }
        } catch {
          // 무시
        }
      });
      pl.addListener('trackChanged', (e: { previousIndex: number; currentIndex: number }) => {
        if (!(e.previousIndex >= 0) || e.previousIndex === e.currentIndex) return;
        const done = filesRef.current[e.previousIndex];
        if (done) {
          filesRef.current[e.previousIndex] = null;
          deleteFileQuietly(done);
        }
        queuePlayingRef.current = true;
      });
      playlistRef.current = pl;
      return pl;
    } catch {
      return null;
    }
  }, [disposePlaylist]);

  /** PCM 조각 → 임시 WAV 파일 → 재생 큐에 이어 붙이기 (순서를 지키려고 writeChain 으로 직렬화) */
  const enqueueChunk = useCallback(
    async (pcm: Uint8Array) => {
      if (disposedRef.current) return;
      const pl = ensurePlaylist();
      if (!pl) return;
      const seq = ++seqRef.current;
      const file = new File(Paths.cache, `laim-call-${seq}.wav`);
      try {
        const wav = buildCallWavBytes(pcm);
        if (file.exists) file.delete();
        file.create({ overwrite: true, intermediates: true });
        await file.write(wav);
      } catch {
        deleteFileQuietly(file);
        return;
      }
      if (disposedRef.current) {
        deleteFileQuietly(file);
        return;
      }
      try {
        pl.add({ uri: file.uri });
        filesRef.current.push(file);
        if (!queueStartedRef.current || !queuePlayingRef.current) {
          queueStartedRef.current = true;
          queuePlayingRef.current = true;
          pl.play();
        }
      } catch {
        deleteFileQuietly(file);
      }
    },
    [ensurePlaylist],
  );

  /** 상대가 보낸 PCM 바이트 — 버퍼에 모아 재생 단위(첫 200ms · 이후 300ms)로 잘라 큐에 넣는다 */
  const onIncomingPcm = useCallback(
    (pcm: Uint8Array) => {
      if (disposedRef.current) return;
      const buf = bufferRef.current;
      buf.push(pcm);
      const maxBytes = callPcmBytesForMs(CALL_JITTER_MAX_MS);
      if (buf.byteLength > maxBytes) buf.dropOldest(maxBytes);

      // 재생이 따라가지 못할 만큼 조각이 쌓였으면 이번 오디오를 버려 지연을 되돌린다
      const pl = playlistRef.current;
      if (pl) {
        try {
          const pending = pl.trackCount - pl.currentIndex - 1;
          if (pending >= CALL_MAX_QUEUED_CHUNKS) {
            buf.clear();
            return;
          }
        } catch {
          // 무시
        }
      }

      for (;;) {
        const thresholdMs = firstChunkRef.current ? CALL_PLAY_FIRST_CHUNK_MS : CALL_PLAY_CHUNK_MS;
        const chunk = buf.take(callPcmBytesForMs(thresholdMs));
        if (!chunk) break;
        firstChunkRef.current = false;
        writeChainRef.current = writeChainRef.current.then(() => enqueueChunk(chunk)).catch(() => {});
      }
    },
    [enqueueChunk],
  );

  const onIncomingPcmRef = useRef(onIncomingPcm);
  onIncomingPcmRef.current = onIncomingPcm;

  /* ── 마운트: 마이크 권한 요청 · 재생 큐 등록 · 정리 ── */
  useEffect(() => {
    disposedRef.current = false;
    registerAudioSink((pcm) => onIncomingPcmRef.current(pcm));
    if (!ensurePlaylist()) {
      setNoticeRef.current('이 기기에서는 통화 소리를 재생할 수 없어요.');
    }

    let cancelled = false;
    (async () => {
      try {
        const perm = await requestRecordingPermissionsAsync();
        if (cancelled) return;
        if (perm.granted) {
          setMicPerm('granted');
        } else {
          setMicPerm('denied');
          setNoticeRef.current('마이크 권한이 없어 듣기만 돼요.');
          // 듣기 전용 — 무음 스위치와 무관하게 재생되도록 .playback 세션으로
          try {
            await setAudioModeAsync({
              allowsRecording: false,
              playsInSilentMode: true,
              shouldPlayInBackground: true,
              interruptionMode: 'doNotMix',
            });
          } catch {
            // 무시
          }
        }
      } catch {
        if (cancelled) return;
        setMicPerm('denied');
        setNoticeRef.current('마이크를 열지 못해 듣기만 돼요.');
      }
    })();

    return () => {
      cancelled = true;
      disposedRef.current = true;
      registerAudioSink(null);
      disposePlaylist();
      // 오디오 세션을 기본 상태로 되돌린다 (Gemini Live·미디어 재생에 영향 없게)
      try {
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, interruptionMode: 'doNotMix' }).catch(
          () => {},
        );
      } catch {
        // 무시
      }
    };
  }, [disposePlaylist, ensurePlaylist, registerAudioSink]);

  const onMicBuffer = useCallback((buffer: AudioStreamBuffer) => {
    try {
      const pcm = streamBufferToPcm16(buffer.data, buffer.sampleRate, buffer.channels, CALL_AUDIO_RATE);
      if (pcm && pcm.length >= 2) sendPcmRef.current(pcm);
    } catch {
      // 보내지 못한 조각은 다음 조각으로 이어 간다
    }
  }, []);

  const onMicStartFailed = useCallback(() => {
    setNoticeRef.current('마이크를 열지 못해 듣기만 돼요.');
    try {
      void setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
        shouldPlayInBackground: true,
        interruptionMode: 'doNotMix',
      }).catch(() => {});
    } catch {
      // 무시
    }
  }, []);

  if (micPerm !== 'granted') return null;
  return <CallMicStreamer speakerOn={speakerOn} onBuffer={onMicBuffer} onStartFailed={onMicStartFailed} />;
}

/* ─────────────────────────── 마이크 스트림 (조건부 마운트) ─────────────────────────── */

function CallMicStreamer({
  speakerOn,
  onBuffer,
  onStartFailed,
}: {
  speakerOn: boolean;
  onBuffer: (buffer: AudioStreamBuffer) => void;
  onStartFailed: () => void;
}) {
  const { stream } = useAudioStream({
    sampleRate: CALL_AUDIO_RATE,
    channels: 1,
    encoding: 'int16',
    onBuffer,
  });
  const streamRef = useRef(stream);
  streamRef.current = stream;
  const runningRef = useRef(false);
  const speakerOnRef = useRef(speakerOn);
  speakerOnRef.current = speakerOn;
  const onStartFailedRef = useRef(onStartFailed);
  onStartFailedRef.current = onStartFailed;

  // 1) 먼저 playAndRecord 세션으로 맞춘다 (패치된 AudioStream 은 이미 playAndRecord 면 그 카테고리를 유지)
  // 2) 스트림 시작
  // 3) 패치가 없는 빌드를 위해 다시 한 번 playAndRecord 로 — 시작 때 .record 로 바뀌었을 수 있다
  useEffect(() => {
    let cancelled = false;
    const current = streamRef.current;
    const begin = async () => {
      if (runningRef.current) return;
      await applyCallAudioMode(!speakerOnRef.current);
      try {
        await current.start();
        if (cancelled) {
          try {
            current.stop();
          } catch {
            // 무시
          }
          return;
        }
        runningRef.current = true;
        await applyCallAudioMode(!speakerOnRef.current);
      } catch {
        runningRef.current = false;
        if (!cancelled) onStartFailedRef.current();
      }
    };
    void begin();
    return () => {
      cancelled = true;
      if (runningRef.current) {
        runningRef.current = false;
        try {
          current.stop();
        } catch {
          // 무시
        }
      }
    };
  }, [stream.id]);

  // 스피커 ↔ 이어피스 전환 (iOS: playAndRecord 에서만 shouldRouteThroughEarpiece 가 동작)
  useEffect(() => {
    if (!runningRef.current) return;
    void applyCallAudioMode(!speakerOn);
  }, [speakerOn]);

  return null;
}

/* ─────────────────────────── 스타일 ─────────────────────────── */

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: CALL_BG,
    paddingHorizontal: 24,
  },
  top: {
    alignItems: 'center',
  },
  brandPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(200,255,62,0.12)',
  },
  brandText: {
    color: CALL_ACCEPT,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  avatar: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: CALL_SURFACE,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  avatarRinging: {
    borderColor: CALL_ACCEPT,
    backgroundColor: 'rgba(200,255,62,0.12)',
  },
  avatarText: {
    color: CALL_INK,
    fontSize: 40,
    fontWeight: '800',
  },
  peerName: {
    color: CALL_INK,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.4,
    maxWidth: '90%',
  },
  clock: {
    color: CALL_INK,
    fontSize: 30,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.5,
    marginTop: 2,
  },
  status: {
    color: CALL_INK2,
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  hint: {
    color: CALL_INK3,
    fontSize: 13,
    fontWeight: '500',
    marginTop: 2,
  },
  notice: {
    color: '#F2E3A6',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 8,
    paddingHorizontal: 8,
  },
  controls: {
    alignItems: 'center',
    gap: 22,
    paddingTop: 12,
  },
  ctrlRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-start',
    gap: 44,
  },
  endRow: {
    alignItems: 'center',
  },
  ctrlItem: {
    alignItems: 'center',
    width: 88,
    gap: 8,
  },
  ctrl: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: CALL_SURFACE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlLarge: {
    width: 76,
    height: 76,
    borderRadius: 38,
  },
  ctrlActive: {
    backgroundColor: CALL_SURFACE_ACTIVE,
  },
  ctrlLabel: {
    color: CALL_INK2,
    fontSize: 12,
    fontWeight: '600',
  },
  dismissBtn: {
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 999,
    backgroundColor: CALL_SURFACE,
  },
  dismissText: {
    color: CALL_INK,
    fontSize: 15,
    fontWeight: '700',
  },
});
