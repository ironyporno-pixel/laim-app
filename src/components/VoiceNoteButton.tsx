import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { File } from 'expo-file-system';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import { ApiClientError, apiHomeTranscribe } from '@/api/client';
import { colors, radius, themedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 음성 메모 한마디 — 녹음 → 기존 라임 받아쓰기 API(POST /api/home/transcribe) → 글자.
 *
 *  · 화면(배관·전선 지도 · 하자 검수)의 메모 칸 옆에 붙여, 손으로 타이핑하지 않고 말로 적는다.
 *  · 최대 15초 녹음(넘으면 자동으로 멈춰 받아쓴다). 받아쓴 글은 onText 로 넘기고, 화면이 글 칸에 채운다.
 *  · 인터넷·로그인이 안 되거나 API 가 실패하면 실패 안내를 띄우고 — 화면의 글 입력으로 그대로 적을 수 있다.
 *  · 새 패키지 없음 — HomeCommandSheet 의 음성 입력과 같은 expo-audio · apiHomeTranscribe 를 쓴다(무료 OTA).
 */

const MAX_RECORD_MS = 15_000;

function mimeForUri(uri: string): string {
  const lower = uri.toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.webm')) return 'audio/webm';
  return 'audio/mp4';
}

export function VoiceNoteButton({
  onText,
  label = '말로 적기',
  disabled,
  compact,
}: {
  /** 받아쓴 글 (빈 문자열이면 안내만) */
  onText: (text: string) => void;
  label?: string;
  disabled?: boolean;
  compact?: boolean;
}) {
  useThemeVersion();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recState = useAudioRecorderState(recorder, 200);
  const isRecording = recState.isRecording;
  const [transcribing, setTranscribing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const stoppingRef = useRef(false);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  const stopAndTranscribe = useCallback(async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    try {
      await recorder.stop();
    } catch {
      /* 이미 멈췄을 수 있음 */
    }
    try {
      await setAudioModeAsync({ allowsRecording: false });
    } catch {
      /* 무시 */
    }
    const uri = recorder.uri;
    if (!uri) {
      setNotice('녹음을 저장하지 못했어요. 다시 한 번 말해 주세요.');
      stoppingRef.current = false;
      return;
    }
    setTranscribing(true);
    setNotice(null);
    try {
      const base64 = await new File(uri).base64();
      const res = await apiHomeTranscribe(base64, mimeForUri(uri));
      const text = (res.transcript ?? '').trim();
      if (!text) {
        setNotice('잘 안 들렸어요. 다시 한 번 말해 주세요.');
        return;
      }
      onTextRef.current(text);
      setNotice(`"${text}"`);
    } catch (err) {
      const message =
        err instanceof ApiClientError && err.message
          ? err.message
          : '음을 글로 바꾸지 못했어요. 아래 칸에 직접 적어 주세요.';
      setNotice(message);
    } finally {
      setTranscribing(false);
      stoppingRef.current = false;
    }
  }, [recorder]);

  useEffect(() => {
    if (isRecording && (recState.durationMillis ?? 0) >= MAX_RECORD_MS) {
      void stopAndTranscribe();
    }
  }, [isRecording, recState.durationMillis, stopAndTranscribe]);

  useEffect(() => {
    return () => {
      if (recorder.isRecording) {
        recorder.stop().catch(() => {});
        setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = async () => {
    if (disabled || transcribing) return;
    if (isRecording) {
      void stopAndTranscribe();
      return;
    }
    setNotice(null);
    try {
      if (Platform.OS !== 'web') {
        const perm = await requestRecordingPermissionsAsync();
        if (!perm.granted) {
          setNotice('마이크 권한이 없어요. 아이폰 설정 > 라임 에서 마이크를 허용해 주세요.');
          return;
        }
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch {
      setNotice('마이크를 열지 못했어요. 아래 칸에 직접 적어 주세요.');
      setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    }
  };

  const secs = Math.min(MAX_RECORD_MS, recState.durationMillis ?? 0) / 1000;

  return (
    <View style={compact ? styles.rootCompact : styles.root}>
      <PressableScale
        onPress={() => void toggle()}
        style={[styles.btn, isRecording && styles.btnRec, (disabled || transcribing) && styles.btnOff]}
        haptic="light"
        pressedScale={0.96}
        accessibilityRole="button"
        accessibilityLabel={isRecording ? '녹음 멈추기' : label}
      >
        {transcribing ? (
          <ActivityIndicator color={colors.limeInk} size="small" />
        ) : (
          <Ionicons name={isRecording ? 'stop' : 'mic-outline'} size={18} color={isRecording ? colors.onLime : colors.limeInk} />
        )}
        <Text style={[styles.btnText, isRecording && styles.btnTextRec]}>
          {transcribing ? '글로 바꾸는 중…' : isRecording ? `멈추기 ${secs.toFixed(1)}초` : label}
        </Text>
      </PressableScale>
      {notice ? (
        <Text style={styles.notice} numberOfLines={2}>
          {notice}
        </Text>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { gap: 6 },
    rootCompact: { gap: 4 },
    btn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      minHeight: 46,
      paddingHorizontal: 14,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    btnRec: { backgroundColor: colors.lime, borderColor: colors.lime },
    btnOff: { opacity: 0.55 },
    btnText: { fontSize: 14.5, fontWeight: '800', color: colors.limeInk },
    btnTextRec: { color: colors.onLime },
    notice: { fontSize: 12.5, lineHeight: 17, fontWeight: '600', color: colors.ink2 },
  }),
);
