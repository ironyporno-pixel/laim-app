/**
 * 실시간 마이크 스트림(16kHz · int16 · mono PCM) — 조건부 마운트 전용 컴포넌트
 *
 *  · GeminiLiveCoachModal(매핑 코치)에서 떼어 낸 공용 조각이다 (2027-01-01) — 홈 AI 실시간 통화도 같은 스트림을 쓴다.
 *  · useAudioStream 훅은 이 안에서만 부른다 — 「실시간 듣기」가 꺼져 있거나 연결 전이면 아예 마운트되지 않는다.
 *  · start()/stop() 은 반드시 try/catch 로 감싸고, 실패하면 onError → 부모가 재생 전용으로 폴백한다.
 *  · iOS 구현(node_modules/expo-audio/ios/AudioStream.swift)이 start() 때 AVAudioSession 을 .record 로 잡으므로
 *    AI 음성 재생 전에는 부모가 stopNow() 로 스트림을 먼저 멈춘 뒤 .playback 으로 되돌린다.
 *  · 새 네이티브 모듈 없음 — 이미 빌드 20+ 에 들어 있는 expo-audio 만 쓴다 (무료 OTA).
 */

import React, { useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { AudioModule, useAudioStream, type AudioStreamBuffer } from 'expo-audio';

import { LIVE_AUDIO_INPUT_RATE } from '@/domain/geminiLive';

/**
 * 이 빌드의 expo-audio 네이티브 모듈에 AudioStream 클래스가 있는지
 *  · useAudioStream 은 `new AudioModule.AudioStream(...)` 을 만든다 — 클래스가 없으면 렌더 중 예외가 나므로
 *    마운트 전에 확인하고, 없으면 실시간 듣기만 조용히 끈다(재생 전용으로 계속).
 */
export function hasNativeAudioStream(): boolean {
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
export const LiveMicStreamer = React.forwardRef<LiveMicHandle, LiveMicStreamerProps>(function LiveMicStreamer(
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

