import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from 'expo-audio';
import { Alert, Linking, Platform, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import { tapHaptic } from '@/components/toolKit';
import {
  ALERT_DB,
  BAR_DB_MAX,
  BAR_DB_MIN,
  DEFAULT_DB_OFFSET,
  EMPTY_NOISE_STATS,
  NOISE_HISTORY_LENGTH,
  addNoiseSample,
  clampDbOffset,
  createNoiseRecord,
  crossedAlertThreshold,
  dbFromDbfsSamples,
  dbToBarRatio,
  dbfsToDb,
  formatDb,
  formatElapsedClock,
  formatNoiseDateTime,
  formatNoiseDuration,
  noiseBand,
  noiseRecordSummary,
  pushDbHistory,
  summarizeNoise,
  type NoiseBandId,
  type NoiseRecord,
  type NoiseStats,
} from '@/domain/noiseMeter';
import { deleteNoiseRecordFromStore, loadNoiseRecords, saveNoiseRecordToStore } from '@/domain/noiseStorage';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 소음 측정기(데시벨) 도구 본문 — /tool/noise 전체 화면(ToolFrame) 안에서 연다.
 *
 *  · expo-audio 마이크 녹음(메터링 켜짐 · 빌드 24 내장 모듈이라 무료 OTA 가능)의 dBFS(-160~0)를
 *    보정 오프셋(+100 dB 기본, 80~120 조절)으로 더해 추정 dB(SPL)로 보여 준다.
 *  · 큰 현재 dB · 소음 단계(조용함 < 45 · 보통 45~65 · 공사 소음/주의 65~80 · 민원 위험 80+) ·
 *    최소/평균/최대 · 최근 30샘플 막대 그래프(80 dB 기준선) · 측정 시간.
 *  · 80 dB 를 위로 넘어설 때만 가벼운 Warning 햅틱(4초 쿨다운) — 계속 울리지 않게.
 *  · 측정 중에는 화면이 꺼지지 않게 keep-awake, 시작/일시정지/계속 · 초기화, 화면을 떠나면 마이크 정리.
 *  · [기록 저장] — 측정 시각 · 현장명/메모 · 평균/최대/최소 dB · 측정 시간 · 선택 사진 1장을
 *    AsyncStorage(사진은 문서 폴더 laim-noise/)에 저장. 저장 목록에서 복사 · 공유 · 삭제.
 *  · 휴대폰 마이크 기반 '추정치' — 공인 소음계·법적 측정용이 아니라는 안내를 화면·요약에 항상 남긴다.
 */

/** 녹음 옵션 — 메터링(isMeteringEnabled)을 켠 1채널 저용량 녹음(파일은 기록용이 아니라 상태만 읽는다) */
const NOISE_RECORDING_OPTIONS: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 64000,
  isMeteringEnabled: true,
};

/** 화면 꺼짐 방지 태그 */
const NOISE_KEEP_AWAKE_TAG = 'laim-noise-meter';
/** 80 dB 경고 햅틱 사이 최소 간격 */
const ALERT_COOLDOWN_MS = 4000;
/** 막대 그래프 높이(px) */
const BAR_HEIGHT = 72;
/** 상태 갱신 주기(ms) — 초당 약 6~7샘플 */
const METER_POLL_MS = 150;

type Phase = 'idle' | 'measuring' | 'paused';

function bandAccent(band: NoiseBandId): string {
  if (band === 'caution') return colors.gold;
  if (band === 'danger') return colors.danger;
  return colors.limeInk;
}

function barColor(band: NoiseBandId): string {
  if (band === 'caution') return colors.gold;
  if (band === 'danger') return colors.danger;
  return colors.lime;
}

export function NoiseMeterTool() {
  useThemeVersion();

  const recorder = useAudioRecorder(NOISE_RECORDING_OPTIONS);
  const recState = useAudioRecorderState(recorder, METER_POLL_MS);

  const [phase, setPhase] = useState<Phase>('idle');
  const [starting, setStarting] = useState(false);
  const [denied, setDenied] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [offset, setOffset] = useState(DEFAULT_DB_OFFSET);
  const [currentDb, setCurrentDb] = useState<number | null>(null);
  const [stats, setStats] = useState<NoiseStats>(EMPTY_NOISE_STATS);
  const [history, setHistory] = useState<number[]>([]);
  const [siteName, setSiteName] = useState('');
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [records, setRecords] = useState<NoiseRecord[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** 세션 전체 dBFS 원본 — 보정 오프셋을 바꿀 때 통계·그래프를 다시 계산한다 */
  const dbfsSamplesRef = useRef<number[]>([]);
  /** 같은 상태 알림이 반복될 때 샘플을 두 번 더하지 않게 */
  const lastSampleKeyRef = useRef('');
  /** 80 dB 기준선을 넘었는지 비교할 직전 dB */
  const prevDbRef = useRef<number | null>(null);
  const lastHapticAtRef = useRef(0);

  /* ── 저장된 기록 읽기 ── */
  useEffect(() => {
    let alive = true;
    loadNoiseRecords()
      .then((list) => {
        if (alive) setRecords(list);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  /* ── 측정 중에만 화면 꺼짐 방지 ── */
  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (recState.isRecording) {
      activateKeepAwakeAsync(NOISE_KEEP_AWAKE_TAG).catch(() => {});
    } else {
      deactivateKeepAwake(NOISE_KEEP_AWAKE_TAG).catch(() => {});
    }
  }, [recState.isRecording]);

  /* ── 화면을 떠나면 마이크·오디오 세션·keep-awake 정리 ── */
  useEffect(() => {
    return () => {
      try {
        recorder.stop().catch(() => {});
      } catch {
        /* 이미 멈췄을 수 있음 */
      }
      setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      if (Platform.OS !== 'web') deactivateKeepAwake(NOISE_KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [recorder]);

  /* ── 실시간 dBFS → dB(추정) ── */
  useEffect(() => {
    if (!recState.isRecording) return;
    const metering = recState.metering;
    if (typeof metering !== 'number' || !Number.isFinite(metering)) return;
    const dur = recState.durationMillis ?? 0;
    const key = `${dur}:${metering}`;
    if (lastSampleKeyRef.current === key) return;
    lastSampleKeyRef.current = key;

    const db = dbfsToDb(metering, offset);
    if (db === null) return;

    dbfsSamplesRef.current.push(metering);
    setCurrentDb(db);
    setStats((prev) => addNoiseSample(prev, db));
    setHistory((prev) => pushDbHistory(prev, db));

    if (crossedAlertThreshold(prevDbRef.current, db, ALERT_DB)) {
      const now = Date.now();
      if (now - lastHapticAtRef.current > ALERT_COOLDOWN_MS) {
        lastHapticAtRef.current = now;
        if (Platform.OS !== 'web') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        }
      }
    }
    prevDbRef.current = db;
  }, [recState.isRecording, recState.durationMillis, recState.metering, offset]);

  const startMeasuring = useCallback(async () => {
    if (starting) return;
    tapHaptic();
    setNotice(null);
    setStarting(true);
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setDenied(true);
        setErrorNotice('마이크 권한이 필요해요. 설정에서 라임의 마이크를 허용해 주세요.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      lastSampleKeyRef.current = '';
      prevDbRef.current = null;
      setDenied(false);
      setErrorNotice(null);
      setPhase('measuring');
    } catch {
      setErrorNotice('마이크를 켜지 못했어요. 잠시 후 다시 시도해 주세요.');
      setPhase('idle');
      setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    } finally {
      setStarting(false);
    }
  }, [recorder, starting]);

  const pauseMeasuring = useCallback(() => {
    tapHaptic();
    try {
      recorder.pause();
    } catch {
      /* 이미 멈췄을 수 있음 */
    }
    setPhase('paused');
  }, [recorder]);

  const resumeMeasuring = useCallback(() => {
    tapHaptic();
    try {
      recorder.record();
      setErrorNotice(null);
      setPhase('measuring');
    } catch {
      setErrorNotice('측정을 이어 가지 못했어요. 초기화 후 다시 시작해 주세요.');
      setPhase('paused');
    }
  }, [recorder]);

  const onPrimaryPress = () => {
    if (starting) return;
    if (phase === 'idle') void startMeasuring();
    else if (phase === 'measuring') pauseMeasuring();
    else resumeMeasuring();
  };

  const resetSession = useCallback(async () => {
    tapHaptic();
    const wasMeasuring = phase === 'measuring';
    dbfsSamplesRef.current = [];
    lastSampleKeyRef.current = '';
    prevDbRef.current = null;
    lastHapticAtRef.current = 0;
    setCurrentDb(null);
    setStats(EMPTY_NOISE_STATS);
    setHistory([]);
    setNotice(null);
    try {
      await recorder.stop();
    } catch {
      /* 이미 멈췄을 수 있음 */
    }
    if (wasMeasuring) {
      try {
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        setPhase('measuring');
        return;
      } catch {
        await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      }
    }
    setPhase('idle');
    await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
  }, [phase, recorder]);

  const applyOffset = (next: number) => {
    const clamped = clampDbOffset(next);
    if (clamped === offset) return;
    tapHaptic();
    setOffset(clamped);
    const samples = dbfsSamplesRef.current;
    if (samples.length > 0) {
      const dbs = dbFromDbfsSamples(samples, clamped);
      setStats(summarizeNoise(dbs));
      setHistory(dbs.slice(-NOISE_HISTORY_LENGTH));
      const last = dbs.length > 0 ? dbs[dbs.length - 1] : null;
      setCurrentDb(last);
      prevDbRef.current = last;
    }
  };

  /* ── 현장 사진 1장 고르기 (expo-image-picker) ── */
  const pickFromLibrary = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setNotice('사진 보관함 권한이 필요해요.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: false,
        quality: 0.7,
      });
      if (!res.canceled && res.assets[0]?.uri) {
        setPhotoUri(res.assets[0].uri);
        setNotice(null);
      }
    } catch {
      setNotice('사진을 가져오지 못했어요.');
    }
  };

  const takePhoto = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setNotice('카메라 권한이 필요해요.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 });
      if (!res.canceled && res.assets[0]?.uri) {
        setPhotoUri(res.assets[0].uri);
        setNotice(null);
      }
    } catch {
      setNotice('사진을 찍지 못했어요.');
    }
  };

  const openPhotoMenu = () => {
    tapHaptic();
    if (Platform.OS === 'web') return;
    Alert.alert('현장 사진 첨부', '기록에 붙일 사진 한 장을 고르세요.', [
      { text: '카메라로 촬영', onPress: () => void takePhoto() },
      { text: '보관함에서 선택', onPress: () => void pickFromLibrary() },
      { text: '취소', style: 'cancel' },
    ]);
  };

  const elapsedMs = phase === 'idle' ? 0 : (recState.durationMillis ?? 0);

  const saveRecord = async () => {
    if (busy) return;
    if (stats.count <= 0) {
      setNotice('아직 측정한 값이 없어요. [측정 시작]을 눌러 주세요.');
      return;
    }
    tapHaptic();
    const rec = createNoiseRecord({
      now: Date.now(),
      siteName,
      stats,
      durationSec: Math.round(elapsedMs / 1000),
      offset,
      photoUri,
    });
    if (!rec) {
      setNotice('저장할 측정값이 없어요.');
      return;
    }
    setBusy(true);
    try {
      const res = await saveNoiseRecordToStore(rec);
      setRecords(res.list);
      if (!res.stored) {
        setNotice('기록을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
      } else {
        setSiteName('');
        setPhotoUri(null);
        setNotice('기록을 저장했어요. 아래 「저장한 기록」에서 복사·공유할 수 있어요.');
      }
    } catch {
      setNotice('기록을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const copyRecord = async (rec: NoiseRecord) => {
    tapHaptic();
    try {
      await Clipboard.setStringAsync(noiseRecordSummary(rec));
      setNotice('기록을 복사했어요.');
    } catch {
      setNotice('복사하지 못했어요.');
    }
  };

  const shareRecord = async (rec: NoiseRecord) => {
    tapHaptic();
    try {
      await Share.share({ message: noiseRecordSummary(rec), title: '소음 측정 기록' });
    } catch {
      /* 공유 시트를 닫은 경우 등 */
    }
  };

  const deleteRecord = (rec: NoiseRecord) => {
    tapHaptic();
    const message = '이 소음 측정 기록을 삭제할까요?';
    const doDelete = async () => {
      try {
        const res = await deleteNoiseRecordFromStore(rec.id);
        setRecords(res.list);
        setNotice('기록을 삭제했어요.');
      } catch {
        setNotice('삭제하지 못했어요.');
      }
    };
    if (Platform.OS === 'web') {
      const confirmFn = (globalThis as unknown as { confirm?: (m: string) => boolean }).confirm;
      if (typeof confirmFn === 'function' && confirmFn(message)) void doDelete();
      return;
    }
    Alert.alert('기록 삭제', message, [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => void doDelete() },
    ]);
  };

  if (Platform.OS === 'web') {
    return (
      <View style={styles.card}>
        <View style={styles.deniedRow}>
          <View style={styles.iconCircle}>
            <Ionicons name="mic-off-outline" size={22} color={colors.limeInk} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>이 기기에서는 마이크를 쓸 수 없어요</Text>
            <Text style={styles.cardSub}>소음 측정기는 마이크가 있는 아이폰 앱에서만 열려요.</Text>
          </View>
        </View>
      </View>
    );
  }

  const band = currentDb !== null ? noiseBand(currentDb) : null;
  const accent = band ? bandAccent(band.id) : colors.ink3;
  const thresholdBottom = Math.round(dbToBarRatio(ALERT_DB, BAR_DB_MIN, BAR_DB_MAX) * BAR_HEIGHT);
  const statusText =
    phase === 'measuring'
      ? `측정 중 · ${formatElapsedClock(elapsedMs)}`
      : phase === 'paused'
        ? `일시정지 · ${formatElapsedClock(elapsedMs)}`
        : starting
          ? '마이크 켜는 중…'
          : '측정 전';
  const primaryLabel = phase === 'idle' ? '측정 시작' : phase === 'measuring' ? '일시정지' : '계속 측정';
  const primaryIcon: React.ComponentProps<typeof Ionicons>['name'] =
    phase === 'measuring' ? 'pause' : 'play';

  const slots: (number | null)[] = [];
  for (let i = 0; i < NOISE_HISTORY_LENGTH; i += 1) {
    const idx = i - (NOISE_HISTORY_LENGTH - history.length);
    slots.push(idx >= 0 ? history[idx] : null);
  }

  return (
    <View style={styles.root}>
      {/* ── 실시간 측정 카드 ── */}
      <View style={styles.card}>
        <View style={styles.meterHead}>
          <View style={styles.bandBadge}>
            <View style={[styles.bandDot, { backgroundColor: accent }]} />
            <Text style={[styles.bandLabel, { color: accent }]}>{band ? band.label : '대기'}</Text>
          </View>
          <Text style={styles.statusText}>{statusText}</Text>
        </View>

        <View style={styles.bigRow}>
          <Text style={[styles.bigNum, { color: accent }]}>{formatDb(currentDb)}</Text>
          <Text style={styles.bigUnit}>dB</Text>
        </View>
        <Text style={styles.bandHint}>{band ? band.hint : '측정 시작을 누르면 주변 소음을 재요.'}</Text>

        <View style={styles.chartWrap}>
          <View style={styles.chart}>
            <View pointerEvents="none" style={[styles.thresholdLine, { bottom: thresholdBottom }]} />
            {slots.map((v, i) => {
              if (v === null) {
                return (
                  <View key={`slot-${i}`} style={styles.chartSlot}>
                    <View style={styles.chartBarEmpty} />
                  </View>
                );
              }
              const b = noiseBand(v).id;
              const h = Math.max(3, Math.round(dbToBarRatio(v, BAR_DB_MIN, BAR_DB_MAX) * BAR_HEIGHT));
              return (
                <View key={`slot-${i}`} style={styles.chartSlot}>
                  <View style={[styles.chartBar, { height: h, backgroundColor: barColor(b) }]} />
                </View>
              );
            })}
          </View>
          <View style={styles.chartFoot}>
            <Text style={styles.chartFootText}>최근 {NOISE_HISTORY_LENGTH}샘플</Text>
            <Text style={styles.chartFootText}>가로 기준선 = 민원 위험 기준 {ALERT_DB} dB</Text>
          </View>
        </View>

        <View style={styles.statsBox}>
          <View style={styles.statCell}>
            <Text style={styles.statVal}>{formatDb(stats.minDb)}</Text>
            <Text style={styles.statLabel}>최소 dB</Text>
          </View>
          <View style={styles.statDiv} />
          <View style={styles.statCell}>
            <Text style={styles.statVal}>{formatDb(stats.avgDb)}</Text>
            <Text style={styles.statLabel}>평균 dB</Text>
          </View>
          <View style={styles.statDiv} />
          <View style={styles.statCell}>
            <Text style={styles.statVal}>{formatDb(stats.maxDb)}</Text>
            <Text style={styles.statLabel}>최대 dB</Text>
          </View>
        </View>

        {errorNotice ? (
          <Text style={styles.errorText}>{errorNotice}</Text>
        ) : null}

        <View style={styles.ctrlRow}>
          <PressableScale
            style={[styles.btn, styles.btnPrimary, starting && styles.btnDisabled]}
            onPress={onPrimaryPress}
            haptic="medium"
            pressedScale={0.96}
            accessibilityRole="button"
            accessibilityLabel={primaryLabel}
          >
            <Ionicons name={primaryIcon} size={18} color={colors.onLime} />
            <Text style={styles.btnPrimaryText}>{starting ? '마이크 켜는 중…' : primaryLabel}</Text>
          </PressableScale>
          <PressableScale
            style={styles.btn}
            onPress={() => void resetSession()}
            haptic="light"
            pressedScale={0.96}
            accessibilityRole="button"
            accessibilityLabel="측정값 초기화"
          >
            <Ionicons name="refresh-outline" size={18} color={colors.limeInk} />
            <Text style={styles.btnText}>초기화</Text>
          </PressableScale>
        </View>
      </View>

      {/* ── 마이크 권한 거부 안내 ── */}
      {denied ? (
        <View style={styles.card}>
          <View style={styles.deniedRow}>
            <View style={styles.iconCircle}>
              <Ionicons name="mic-off-outline" size={22} color={colors.limeInk} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>마이크 권한이 필요해요</Text>
              <Text style={styles.cardSub}>
                아이폰 설정 → 라임 → 마이크에서 허용한 뒤 다시 눌러 주세요.
              </Text>
            </View>
          </View>
          <View style={styles.ctrlRow}>
            <PressableScale
              style={[styles.btn, styles.btnPrimary]}
              onPress={() => void startMeasuring()}
              haptic="medium"
              accessibilityRole="button"
              accessibilityLabel="마이크 권한 다시 요청"
            >
              <Ionicons name="mic-outline" size={18} color={colors.onLime} />
              <Text style={styles.btnPrimaryText}>권한 다시 요청</Text>
            </PressableScale>
            <PressableScale
              style={styles.btn}
              onPress={() => {
                Linking.openSettings().catch(() => {});
              }}
              haptic="light"
              accessibilityRole="button"
              accessibilityLabel="아이폰 설정 열기"
            >
              <Ionicons name="settings-outline" size={18} color={colors.limeInk} />
              <Text style={styles.btnText}>설정 열기</Text>
            </PressableScale>
          </View>
        </View>
      ) : null}

      {/* ── 기준 보정 ── */}
      <View style={styles.card}>
        <View style={styles.calibRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.calibLabel}>마이크 기준 보정</Text>
            <Text style={styles.calibValue}>
              {offset >= 0 ? '+' : ''}
              {offset} dB
            </Text>
          </View>
          <View style={styles.calibBtns}>
            {[-5, -1, 1, 5].map((step) => (
              <PressableScale
                key={`step-${step}`}
                style={styles.calibBtn}
                onPress={() => applyOffset(offset + step)}
                haptic="light"
                pressedScale={0.94}
                accessibilityRole="button"
                accessibilityLabel={step > 0 ? `보정 ${step} 올리기` : `보정 ${-step} 내리기`}
              >
                <Text style={styles.calibBtnText}>{step > 0 ? `+${step}` : `${step}`}</Text>
              </PressableScale>
            ))}
          </View>
        </View>
        <Text style={styles.helperText}>
          공인 소음계와 나란히 재 보며 오프셋을 맞추세요. 기본 +{DEFAULT_DB_OFFSET} dB, 80~120 dB 범위예요.
        </Text>
      </View>

      {/* ── 민원 대비 기록 저장 ── */}
      <View style={styles.card}>
        <View>
          <Text style={styles.cardTitle}>민원 대비 기록 저장</Text>
          <Text style={styles.cardSub}>
            측정을 마친 뒤 현장명 · 사진과 함께 저장하면 복사·공유로 정리할 수 있어요.
          </Text>
        </View>
        <Text style={styles.fieldLabel}>현장명 · 메모 (선택)</Text>
        <TextInput
          value={siteName}
          onChangeText={setSiteName}
          placeholder="예: 잠실 17평 리모델링 · 2층 철거"
          placeholderTextColor={colors.ink4}
          maxLength={60}
          style={styles.input}
          returnKeyType="done"
        />

        {photoUri ? (
          <View style={styles.photoRow}>
            <Image source={{ uri: photoUri }} style={styles.photoThumb} contentFit="cover" />
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={styles.photoNote}>현장 사진 1장이 기록에 함께 저장돼요.</Text>
              <View style={styles.smallBtnRow}>
                <PressableScale style={styles.smallBtn} onPress={openPhotoMenu} haptic="light">
                  <Text style={styles.smallBtnText}>사진 바꾸기</Text>
                </PressableScale>
                <PressableScale
                  style={styles.smallBtn}
                  onPress={() => {
                    tapHaptic();
                    setPhotoUri(null);
                  }}
                  haptic="light"
                >
                  <Text style={styles.smallBtnText}>빼기</Text>
                </PressableScale>
              </View>
            </View>
          </View>
        ) : (
          <PressableScale
            style={styles.photoAddBtn}
            onPress={openPhotoMenu}
            haptic="light"
            pressedScale={0.97}
            accessibilityRole="button"
            accessibilityLabel="현장 사진 첨부"
          >
            <Ionicons name="image-outline" size={18} color={colors.limeInk} />
            <Text style={styles.btnText}>현장 사진 첨부 (선택)</Text>
          </PressableScale>
        )}

        <PressableScale
          style={[styles.btn, styles.btnPrimary, (stats.count <= 0 || busy) && styles.btnDisabled]}
          onPress={() => void saveRecord()}
          haptic="medium"
          pressedScale={0.96}
          accessibilityRole="button"
          accessibilityLabel="소음 측정 기록 저장"
        >
          <Ionicons name="bookmark-outline" size={18} color={colors.onLime} />
          <Text style={styles.btnPrimaryText}>{busy ? '저장하는 중…' : '기록 저장'}</Text>
        </PressableScale>

        {notice ? <Text style={styles.noticeText}>{notice}</Text> : null}
        <Text style={styles.helperText}>
          ※ 휴대폰 마이크 기반 추정치예요. 공인 소음계·법적 측정용이 아닙니다.
        </Text>
      </View>

      {/* ── 저장한 기록 ── */}
      <View style={styles.card}>
        <View style={styles.recSectionHead}>
          <Text style={styles.cardTitle}>저장한 기록</Text>
          <Text style={styles.countText}>{records.length}건</Text>
        </View>

        {records.length === 0 ? (
          <Text style={styles.emptyText}>
            아직 저장한 기록이 없어요. 측정을 마친 뒤 「기록 저장」을 누르면 여기에 쌓여요.
          </Text>
        ) : (
          records.map((rec) => (
            <View key={rec.id} style={styles.recCard}>
              <View style={styles.recHead}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.recName} numberOfLines={1}>
                    {rec.siteName || '현장 소음 기록'}
                  </Text>
                  <Text style={styles.recDate}>
                    {formatNoiseDateTime(rec.createdAt)} · {formatNoiseDuration(rec.durationSec)}
                  </Text>
                </View>
                {rec.photoUri ? (
                  <Image source={{ uri: rec.photoUri }} style={styles.recPhoto} contentFit="cover" />
                ) : null}
              </View>

              <View style={styles.recStatsRow}>
                <Text style={styles.recStatText}>평균 {formatDb(rec.avgDb)}</Text>
                <Text style={styles.recStatDot}>·</Text>
                <Text style={styles.recStatText}>최대 {formatDb(rec.maxDb)}</Text>
                <Text style={styles.recStatDot}>·</Text>
                <Text style={styles.recStatText}>최소 {formatDb(rec.minDb)}</Text>
                <Text style={styles.recStatUnit}>dB</Text>
              </View>

              <View style={styles.recActions}>
                <PressableScale
                  style={styles.recAction}
                  onPress={() => void copyRecord(rec)}
                  haptic="light"
                  pressedScale={0.95}
                  accessibilityRole="button"
                  accessibilityLabel="기록 복사"
                >
                  <Ionicons name="copy-outline" size={15} color={colors.limeInk} />
                  <Text style={styles.recActionText}>복사</Text>
                </PressableScale>
                <PressableScale
                  style={styles.recAction}
                  onPress={() => void shareRecord(rec)}
                  haptic="light"
                  pressedScale={0.95}
                  accessibilityRole="button"
                  accessibilityLabel="기록 공유"
                >
                  <Ionicons name="share-social-outline" size={15} color={colors.limeInk} />
                  <Text style={styles.recActionText}>공유</Text>
                </PressableScale>
                <PressableScale
                  style={[styles.recAction, styles.recActionDanger]}
                  onPress={() => deleteRecord(rec)}
                  haptic="light"
                  pressedScale={0.95}
                  accessibilityRole="button"
                  accessibilityLabel="기록 삭제"
                >
                  <Ionicons name="trash-outline" size={15} color={colors.danger} />
                  <Text style={[styles.recActionText, { color: colors.danger }]}>삭제</Text>
                </PressableScale>
              </View>
            </View>
          ))
        )}
      </View>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { gap: sp.md },
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: sp.lg,
      gap: sp.md,
    },
    meterHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: sp.sm },
    bandBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 32,
      paddingHorizontal: 12,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    bandDot: { width: 8, height: 8, borderRadius: 4 },
    bandLabel: { fontSize: 13.5, fontWeight: '800' },
    statusText: { fontSize: 12.5, fontWeight: '700', color: colors.ink3 },
    bigRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 6 },
    bigNum: {
      fontSize: 86,
      lineHeight: 96,
      fontWeight: '800',
      letterSpacing: -2,
      fontVariant: ['tabular-nums'],
    },
    bigUnit: { fontSize: 22, lineHeight: 30, fontWeight: '800', color: colors.ink3, marginBottom: 14 },
    bandHint: {
      textAlign: 'center',
      fontSize: 13.5,
      lineHeight: 19,
      fontWeight: '600',
      color: colors.ink2,
      marginTop: -6,
    },
    chartWrap: { paddingTop: sp.xs },
    chart: { height: BAR_HEIGHT, flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
    chartSlot: { flex: 1, height: '100%', justifyContent: 'flex-end' },
    chartBar: { borderRadius: 2 },
    chartBarEmpty: { height: 3, borderRadius: 2, backgroundColor: colors.inset },
    thresholdLine: {
      position: 'absolute',
      left: 0,
      right: 0,
      height: 1,
      backgroundColor: colors.ink4,
      opacity: 0.6,
      zIndex: 1,
    },
    chartFoot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
    chartFootText: { fontSize: 11, fontWeight: '600', color: colors.ink4 },
    statsBox: {
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingVertical: sp.sm,
    },
    statCell: { flex: 1, alignItems: 'center', gap: 2 },
    statVal: { fontSize: 19, lineHeight: 24, fontWeight: '800', color: colors.ink, fontVariant: ['tabular-nums'] },
    statLabel: { fontSize: 11.5, fontWeight: '700', color: colors.ink3 },
    statDiv: { width: 1, alignSelf: 'stretch', backgroundColor: colors.line, marginVertical: 4 },
    ctrlRow: { flexDirection: 'row', gap: sp.sm },
    btn: {
      flex: 1,
      minHeight: 50,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      paddingHorizontal: 10,
    },
    btnPrimary: { backgroundColor: colors.lime, borderColor: colors.lime },
    btnDisabled: { opacity: 0.45 },
    btnText: { fontSize: 15, fontWeight: '800', color: colors.limeInk },
    btnPrimaryText: { fontSize: 15, fontWeight: '800', color: colors.onLime },
    errorText: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.danger },
    deniedRow: { flexDirection: 'row', alignItems: 'center', gap: sp.sm },
    iconCircle: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardTitle: { fontSize: 16.5, lineHeight: 22, fontWeight: '800', color: colors.ink },
    cardSub: { fontSize: 12.5, lineHeight: 17, fontWeight: '500', color: colors.ink3, marginTop: 2 },
    calibRow: { flexDirection: 'row', alignItems: 'center', gap: sp.sm },
    calibLabel: { fontSize: 13, fontWeight: '700', color: colors.ink3 },
    calibValue: { fontSize: 17, lineHeight: 22, fontWeight: '800', color: colors.limeInk, marginTop: 2 },
    calibBtns: { flexDirection: 'row', gap: 6 },
    calibBtn: {
      minWidth: 42,
      minHeight: 38,
      paddingHorizontal: 8,
      borderRadius: radius.sm,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    calibBtnText: { fontSize: 13, fontWeight: '800', color: colors.limeInk },
    helperText: { fontSize: 12, lineHeight: 17, fontWeight: '500', color: colors.ink4 },
    noticeText: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.limeInk },
    fieldLabel: { fontSize: 12.5, fontWeight: '700', color: colors.ink3, marginBottom: -4 },
    input: {
      minHeight: 46,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 12,
      color: colors.ink,
      fontSize: 16,
      fontWeight: '700',
    },
    photoAddBtn: {
      minHeight: 46,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      paddingHorizontal: 12,
    },
    photoRow: { flexDirection: 'row', alignItems: 'center', gap: sp.sm },
    photoThumb: { width: 64, height: 64, borderRadius: radius.sm, backgroundColor: colors.inset },
    photoNote: { fontSize: 12.5, lineHeight: 17, fontWeight: '600', color: colors.ink2 },
    smallBtnRow: { flexDirection: 'row', gap: 6 },
    smallBtn: {
      minHeight: 34,
      paddingHorizontal: 12,
      borderRadius: radius.sm,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    smallBtnText: { fontSize: 12.5, fontWeight: '800', color: colors.limeInk },
    recSectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    countText: { fontSize: 13, fontWeight: '800', color: colors.limeInk },
    emptyText: { fontSize: 13.5, lineHeight: 20, fontWeight: '500', color: colors.ink3 },
    recCard: {
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: sp.md,
      gap: sp.sm,
    },
    recHead: { flexDirection: 'row', alignItems: 'center', gap: sp.sm },
    recName: { fontSize: 15, lineHeight: 20, fontWeight: '800', color: colors.ink },
    recDate: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: colors.ink3, marginTop: 2 },
    recPhoto: { width: 54, height: 54, borderRadius: radius.sm, backgroundColor: colors.surface },
    recStatsRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 5 },
    recStatText: { fontSize: 14.5, fontWeight: '800', color: colors.limeInk, fontVariant: ['tabular-nums'] },
    recStatDot: { fontSize: 13, fontWeight: '700', color: colors.ink4 },
    recStatUnit: { fontSize: 12.5, fontWeight: '700', color: colors.ink3 },
    recActions: { flexDirection: 'row', gap: 6 },
    recAction: {
      flex: 1,
      minHeight: 38,
      borderRadius: radius.sm,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingHorizontal: 6,
    },
    recActionDanger: { backgroundColor: colors.dangerDim },
    recActionText: { fontSize: 12.5, fontWeight: '800', color: colors.limeInk },
  }),
);
