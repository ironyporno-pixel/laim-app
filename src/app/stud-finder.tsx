import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { useRouter } from 'expo-router';
import { Magnetometer, type MagnetometerMeasurement } from 'expo-sensors';
import { StatusBar } from 'expo-status-bar';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/PressableScale';
import { colors, themedStyles, useThemeVersion } from '@/theme/tokens';
import {
  INITIAL_DETECTOR_STATE,
  STUD_CALIBRATION_SAMPLES,
  STUD_CAUTION_TIP,
  STUD_DEFAULT_SENSITIVITY,
  STUD_SAMPLE_INTERVAL_MS,
  STUD_SENSITIVITY,
  STUD_SENSITIVITY_KEYS,
  STUD_USAGE_TIP,
  appendFinding,
  buildBeepWavBytes,
  deviationOf,
  findingGapSec,
  findingTitle,
  formatClock,
  formatDelta,
  formatGap,
  formatMicroTesla,
  heatBand,
  heatOf,
  magneticMagnitude,
  relativePercent,
  stepDetector,
  summarizeSamples,
  type Baseline,
  type DetectorPhase,
  type DetectorState,
  type HeatBand,
  type StudFinding,
  type StudSensitivityKey,
} from '@/domain/studFinder';

/**
 * 벽 속 각재 찾기 — 자기 센서(스터드 파인더) 전용 실기기 화면.
 *
 *  · 대표님 지시(2026-12-26 21:4x): 도구를 열면 화면을 거의 꽉 채우는 단일 계기 화면.
 *    상단엔 작은 로고와 ?(도움말)만, 조작은 "화면 아무 곳이나 짧게 탭 = 기준 잡기"와
 *    아래쪽 큰 원형 전원(끄기) 버튼뿐. 끄면 화면이 아래로 슥 내려가며 라임으로 돌아간다.
 *  · 찾으면 라임 초록으로 확 켜지고(펄스/글로우) 진동·삑 소리, 벗어나면 다시 어두워진다.
 *  · 신호 처리는 전부 src/domain/studFinder.ts 순수 함수 (기준 보정 · 편차 · 히스테리시스 · 발견 기록).
 *  · 새 네이티브 모듈 없음 — 빌드 20에 이미 있는 expo-sensors(Magnetometer) · expo-haptics ·
 *    expo-audio · expo-file-system · expo-keep-awake 만 쓴다 (무료 OTA 가능).
 *  · 기기 계기 느낌을 위해 색은 스킨과 무관한 어두운 장비 팔레트(theme/tokens.ts 의 laser 스킨과 같은 색 군)를 쓴다.
 */

/* 어두운 장비 팔레트 — theme/tokens.ts laser 스킨과 같은 색 군 (다크 + 라임) */
const D = {
  get bg() { return colors.bg; },
  get panel() { return colors.surface; },
  get panel2() { return colors.surface2; },
  get track() { return colors.surface3; },
  get line() { return colors.cardBorder; },
  get line2() { return colors.cardBorder2; },
  get ink() { return colors.ink; },
  get ink2() { return colors.ink2; },
  get ink3() { return colors.ink3; },
  get ink4() { return colors.ink4; },
  get lime() { return colors.lime; },
  get limeDim() { return colors.limeDim; },
  get onLime() { return colors.onLime; },
  get warm() { return colors.gold; },
  get hot() { return colors.danger; },
  get hotDim() { return colors.dangerDim; },
};

const FOUND_FLASH_MS = 2200;
/** 끄기 슬라이드 다운 시간 (ms) */
const CLOSE_SLIDE_MS = 260;

type SensorStatus = 'checking' | 'ok' | 'unavailable' | 'error';

interface Reading {
  mag: number;
  delta: number;
  heat: number;
  band: HeatBand;
  phase: DetectorPhase;
}

const INITIAL_READING: Reading = { mag: 0, delta: 0, heat: 0, band: 'calm', phase: 'idle' };

function vibrateLight() {
  if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

export default function StudFinderScreen() {
  useThemeVersion();
  useKeepAwake();
  const router = useRouter();
  const { height: screenHeight } = useWindowDimensions();

  /* ── 화면 닫기: 아래로 슥 내려간 뒤 라임 홈으로 ── */
  const slideAnim = useRef(new Animated.Value(0)).current;
  const closingRef = useRef(false);
  const translateY = useMemo(
    () => slideAnim.interpolate({ inputRange: [0, 1], outputRange: [0, screenHeight] }),
    [slideAnim, screenHeight],
  );

  /* ── 상태 ── */
  const [sensorStatus, setSensorStatus] = useState<SensorStatus>('checking');
  const [reading, setReading] = useState<Reading>(INITIAL_READING);
  const [baselineInfo, setBaselineInfo] = useState<{ mean: number; std: number; at: number } | null>(null);
  const [calibrating, setCalibrating] = useState(false);
  const [calCount, setCalCount] = useState(0);
  const [findings, setFindings] = useState<StudFinding[]>([]);
  const [flash, setFlash] = useState<StudFinding | null>(null);
  const [sensitivity, setSensitivity] = useState<StudSensitivityKey>(STUD_DEFAULT_SENSITIVITY);
  const [soundOn, setSoundOn] = useState(true);
  const [hapticOn, setHapticOn] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);

  /* ── 센서 콜백이 읽는 ref (구독을 다시 만들지 않기 위해) ── */
  const baselineRef = useRef<Baseline | null>(null);
  const calibratingRef = useRef(false);
  const calibrationSamplesRef = useRef<number[]>([]);
  const detectorRef = useRef<DetectorState>(INITIAL_DETECTOR_STATE);
  const sensitivityRef = useRef(STUD_SENSITIVITY[STUD_DEFAULT_SENSITIVITY]);
  const soundOnRef = useRef(true);
  const hapticOnRef = useRef(true);
  const beepPlayerRef = useRef<AudioPlayer | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    soundOnRef.current = soundOn;
  }, [soundOn]);

  useEffect(() => {
    hapticOnRef.current = hapticOn;
  }, [hapticOn]);

  useEffect(() => {
    sensitivityRef.current = STUD_SENSITIVITY[sensitivity];
    detectorRef.current = { ...detectorRef.current, phase: 'idle', peakDelta: 0, peakAt: 0 };
    setReading((prev) => (prev.phase === 'idle' && prev.band === 'calm' ? prev : { ...prev, phase: 'idle', heat: 0, band: 'calm' }));
  }, [sensitivity]);

  /* ── 삑 소리 WAV 준비 (expo-audio · 실패해도 조용히 진동만) ── */
  useEffect(() => {
    if (Platform.OS === 'web' || !soundOn) return;
    let alive = true;
    let player: AudioPlayer | null = null;
    (async () => {
      try {
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, interruptionMode: 'doNotMix' });
        const file = new File(Paths.cache, 'laim-stud-beep.wav');
        try {
          if (file.exists) file.delete();
        } catch {
          // 없으면 그냥 새로 만든다
        }
        file.create({ overwrite: true, intermediates: true });
        await file.write(buildBeepWavBytes());
        if (!alive) return;
        player = createAudioPlayer({ uri: file.uri }, { updateInterval: 200, keepAudioSessionActive: true });
        beepPlayerRef.current = player;
      } catch {
        beepPlayerRef.current = null;
      }
    })();
    return () => {
      alive = false;
      try {
        player?.remove();
      } catch {
        // 무시
      }
      if (beepPlayerRef.current === player) beepPlayerRef.current = null;
    };
  }, [soundOn]);

  /* ── 자기 센서 구독: 화면을 벗어나면 반드시 해제 ── */
  useEffect(() => {
    let alive = true;
    let sub: { remove: () => void } | null = null;

    if (Platform.OS === 'web') {
      setSensorStatus('unavailable');
      return;
    }

    const fireAlert = () => {
      if (hapticOnRef.current) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        setTimeout(() => {
          if (hapticOnRef.current) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
        }, 110);
      }
      if (soundOnRef.current) {
        const player = beepPlayerRef.current;
        if (player) {
          const play = () => {
            try {
              player.play();
            } catch {
              // 무시
            }
          };
          try {
            player.seekTo(0).then(play).catch(play);
          } catch {
            play();
          }
        }
      }
    };

    const handleSample = (m: MagnetometerMeasurement) => {
      if (!alive) return;
      const mag = magneticMagnitude(m.x, m.y, m.z);

      // ① 기준 보정 중이면 평균을 모으고 판정하지 않는다
      if (calibratingRef.current) {
        const buf = calibrationSamplesRef.current;
        buf.push(mag);
        setCalCount(buf.length);
        if (buf.length >= STUD_CALIBRATION_SAMPLES) {
          const base = summarizeSamples(buf);
          calibrationSamplesRef.current = [];
          calibratingRef.current = false;
          setCalibrating(false);
          setCalCount(0);
          if (base) {
            baselineRef.current = base;
            setBaselineInfo({ mean: base.mean, std: base.std, at: Date.now() });
            detectorRef.current = INITIAL_DETECTOR_STATE;
            setReading({ mag, delta: 0, heat: 0, band: 'calm', phase: 'idle' });
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          }
        }
        return;
      }

      const base = baselineRef.current;
      // ② 기준이 없으면 현재 값만 보여 주고 기준 보정을 기다린다
      if (!base) {
        setReading({ mag, delta: 0, heat: 0, band: 'calm', phase: 'idle' });
        return;
      }

      // ③ 편차 → 발견 판정(문턱 · 히스테리시스 · 쿨다운) → 게이지
      const sens = sensitivityRef.current;
      const delta = deviationOf(mag, base.mean);
      const now = Date.now();
      const res = stepDetector(detectorRef.current, delta, now, {
        enterDelta: sens.enterDelta,
        exitDelta: sens.exitDelta,
        baseline: base.mean,
      });
      detectorRef.current = res.state;
      const heat = heatOf(delta, sens.enterDelta);
      setReading({ mag, delta, heat, band: heatBand(heat), phase: res.state.phase });

      if (res.event === 'found' && res.finding) {
        const finding = res.finding;
        setFindings((prev) => appendFinding(prev, finding));
        setFlash(finding);
        if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
        flashTimerRef.current = setTimeout(() => setFlash(null), FOUND_FLASH_MS);
        fireAlert();
      }
    };

    (async () => {
      try {
        const ok = await Magnetometer.isAvailableAsync();
        if (!alive) return;
        if (!ok) {
          setSensorStatus('unavailable');
          return;
        }
        Magnetometer.setUpdateInterval(STUD_SAMPLE_INTERVAL_MS);
        sub = Magnetometer.addListener(handleSample);
        setSensorStatus('ok');
      } catch {
        if (alive) setSensorStatus('error');
      }
    })();

    return () => {
      alive = false;
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      try {
        sub?.remove();
      } catch {
        // 무시
      }
      try {
        Magnetometer.removeAllListeners();
      } catch {
        // 무시
      }
    };
  }, []);

  /* ── 발견 글로우/펄스 모션 ── */
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!flash) {
      pulse.stopAnimation();
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 300, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 420, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [flash, pulse]);

  /* ── 조작: 화면(계기 영역) 아무 곳이나 짧게 탭 = 기준 잡기 ── */
  const beginCalibration = useCallback(() => {
    if (closingRef.current) return;
    if (sensorStatus !== 'ok') {
      if (sensorStatus === 'unavailable' || sensorStatus === 'error') setHelpOpen(true);
      return;
    }
    vibrateLight();
    calibrationSamplesRef.current = [];
    setCalCount(0);
    calibratingRef.current = true;
    setCalibrating(true);
    detectorRef.current = INITIAL_DETECTOR_STATE;
    setFlash(null);
    setReading((prev) => ({ ...prev, delta: 0, heat: 0, band: 'calm', phase: 'idle' }));
  }, [sensorStatus]);

  /* ── 끄기: 아래로 슥 내려가고 라임 홈으로 ── */
  const closeTool = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    Animated.timing(slideAnim, {
      toValue: 1,
      duration: CLOSE_SLIDE_MS,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      try {
        router.dismissTo('/(tabs)/tools');
      } catch {
        router.replace('/(tabs)/tools' as never);
      }
    });
  }, [router, slideAnim]);

  /* ── 화면 파생값 ── */
  const sens = STUD_SENSITIVITY[sensitivity];
  const hasBaseline = baselineInfo !== null;
  const isFound = flash !== null;
  const isRising = reading.phase === 'rising';
  const displayDelta = isFound ? flash.peakDelta : reading.delta;
  const heat = isFound ? 1 : reading.heat;
  const gaugeColor = isFound
    ? D.lime
    : reading.band === 'hot'
      ? D.hot
      : reading.band === 'warm'
        ? D.warm
        : 'rgba(200,255,62,0.40)';
  const numberColor = isFound
    ? D.lime
    : !hasBaseline
      ? D.ink4
      : isRising
        ? reading.band === 'hot'
          ? D.hot
          : D.warm
        : D.ink4;

  let statusLabel: string;
  let statusColor = D.ink3;
  if (sensorStatus === 'checking') {
    statusLabel = '자기 센서 준비 중…';
  } else if (sensorStatus === 'unavailable' || sensorStatus === 'error') {
    statusLabel = '이 기기에서는 자기 센서를 쓸 수 없어요';
    statusColor = D.hot;
  } else if (calibrating) {
    statusLabel = `기준 잡는 중… ${calCount}/${STUD_CALIBRATION_SAMPLES}`;
    statusColor = D.lime;
  } else if (isFound) {
    statusLabel = `금속 발견! · 발견 ${flash.id}`;
    statusColor = D.lime;
  } else if (isRising) {
    statusLabel = '반응 감지 — 계속 훑어보세요';
    statusColor = D.warm;
  } else if (!hasBaseline) {
    statusLabel = '화면을 톡 눌러 기준 잡기';
    statusColor = D.lime;
  } else {
    statusLabel = '벽을 천천히 훑으세요';
  }

  const bigText = !hasBaseline && !isFound ? '—' : formatDelta(displayDelta).replace(' μT', '');
  const caption = isFound
    ? `최고 ${formatDelta(flash.peakDelta)} 지점`
    : calibrating
      ? '벽에 폰을 편평하게 대고 잠시 가만히…'
      : !hasBaseline
        ? '평탄한 벽 구간에서 화면을 짧게 탭'
        : `기준 ${formatMicroTesla(baselineInfo.mean)} 대비`;

  const recentDots = findings.slice(0, 12).reverse();
  const glowStyle = {
    opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.3, 0.85] }),
    transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1.08] }) }],
  };

  return (
    <Animated.View style={[styles.root, { transform: [{ translateY }] }]}>
      <StatusBar style="light" />
      <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
        {/* 상단: 작은 로고 + 도움말(?) */}
        <View style={styles.topBar}>
          <View style={styles.brand}>
            <Ionicons name="magnet-outline" size={16} color={D.lime} />
            <Text style={styles.brandText}>LAIM · 각재 찾기</Text>
          </View>
          <PressableScale
            onPress={() => setHelpOpen(true)}
            style={styles.helpBtn}
            haptic="light"
            accessibilityRole="button"
            accessibilityLabel="사용법과 설정"
            hitSlop={8}>
            <Ionicons name="help-outline" size={22} color={D.ink} />
          </PressableScale>
        </View>

        {/* 계기 — 화면 대부분. 아무 곳이나 짧게 탭 = 기준 잡기 */}
        <Pressable
          style={styles.stage}
          onPress={beginCalibration}
          accessibilityRole="button"
          accessibilityLabel="각재 찾기 계기 — 짧게 누르면 기준을 보정합니다"
          accessibilityHint="평탄한 벽에 대고 누르면 기준값을 잡고, 벽을 천천히 훑으면 금속이 있으면 알려 줍니다.">
          <View
            style={[
              styles.statusPill,
              isFound && styles.statusPillFound,
              isRising && !isFound && styles.statusPillRising,
              calibrating && styles.statusPillCal,
            ]}>
            <Animated.View
              style={[
                styles.statusDot,
                { backgroundColor: statusColor },
                isFound ? { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) } : null,
              ]}
            />
            <Text style={[styles.statusText, { color: statusColor }]} numberOfLines={1}>
              {statusLabel}
            </Text>
          </View>

          {/* 큰 숫자 + 발견 글로우 */}
          <View style={styles.readoutWrap}>
            {isFound ? <Animated.View pointerEvents="none" style={[styles.glow, glowStyle]} /> : null}
            <Text
              style={[styles.bigNumber, { color: numberColor }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.5}>
              {bigText}
            </Text>
            <Text style={[styles.bigUnit, isFound && { color: D.lime }]}>μT 편차</Text>
          </View>
          <Text style={styles.caption} numberOfLines={2}>
            {caption}
          </Text>

          {/* 전폭 막대 게이지 */}
          <View style={styles.gaugeWrap}>
            <View style={[styles.gaugeTrack, isFound && styles.gaugeTrackFound]}>
              <View
                style={[styles.gaugeFill, { width: `${Math.round(heat * 100)}%`, backgroundColor: gaugeColor }]}
              />
              <View style={styles.gaugeThreshold} />
            </View>
            <View style={styles.gaugeLabels}>
              <Text style={styles.gaugeLabel}>0</Text>
              <Text style={styles.gaugeLabel}>문턱 {sens.enterDelta} μT</Text>
              <Text style={styles.gaugeLabel}>{sens.enterDelta * 2} μT</Text>
            </View>
          </View>

          {/* 보조 수치 */}
          <View style={styles.metaRow}>
            <View style={styles.metaCol}>
              <Text style={styles.metaLabel}>현재</Text>
              <Text style={styles.metaVal}>{sensorStatus === 'ok' ? formatMicroTesla(reading.mag) : '—'}</Text>
            </View>
            <View style={styles.metaCol}>
              <Text style={styles.metaLabel}>기준</Text>
              <Text style={styles.metaVal}>{baselineInfo ? formatMicroTesla(baselineInfo.mean) : '—'}</Text>
            </View>
            <View style={styles.metaCol}>
              <Text style={styles.metaLabel}>상대</Text>
              <Text style={styles.metaVal}>
                {hasBaseline ? `${relativePercent(reading.delta, baselineInfo.mean).toFixed(0)}%` : '—'}
              </Text>
            </View>
          </View>

          {sensorStatus === 'unavailable' || sensorStatus === 'error' ? (
            <Text style={styles.offlineText}>
              {Platform.OS === 'web'
                ? '웹에서는 자기 센서를 쓸 수 없어요. 아이폰 라임 앱에서 열어 주세요.'
                : '자기 센서를 열지 못했어요. 기기를 다시 시작한 뒤 시도해 주세요.'}
            </Text>
          ) : (
            <Text style={styles.tapHint}>화면 아무 곳이나 짧게 탭 = 기준 잡기</Text>
          )}
        </Pressable>

        {/* 하단: 찾은 자리 점 · 큰 원형 전원(끄기) 버튼 */}
        <View style={styles.footer}>
          <Pressable
            style={styles.dotsRow}
            onPress={() => setHelpOpen(true)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={`찾은 기록 ${findings.length}곳 보기`}>
            {recentDots.length > 0 ? (
              <View style={styles.dots}>
                {recentDots.map((f) => (
                  <View key={f.id} style={styles.dot} />
                ))}
                {findings.length > 12 ? <Text style={styles.dotMore}>+{findings.length - 12}</Text> : null}
              </View>
            ) : null}
            <Text style={styles.dotsText}>{findings.length > 0 ? `찾은 곳 ${findings.length}` : '찾은 곳 없음'}</Text>
          </Pressable>

          <PressableScale
            onPress={closeTool}
            style={styles.powerBtn}
            haptic="medium"
            accessibilityRole="button"
            accessibilityLabel="각재 찾기 끄기"
            accessibilityHint="도구를 닫고 라임으로 돌아갑니다">
            <Ionicons name="power" size={30} color={D.onLime} />
          </PressableScale>
          <Text style={styles.powerLabel}>끄기</Text>
        </View>
      </SafeAreaView>

      {/* ? 도움말 · 설정 · 찾은 기록 시트 */}
      <Modal visible={helpOpen} transparent animationType="slide" onRequestClose={() => setHelpOpen(false)}>
        <View style={styles.sheetWrap}>
          <Pressable style={styles.sheetScrim} onPress={() => setHelpOpen(false)} accessibilityLabel="도움말 닫기" />
          <View style={styles.sheet}>
            <SafeAreaView edges={['bottom']}>
              <ScrollView contentContainerStyle={styles.sheetContent} showsVerticalScrollIndicator={false}>
                <View style={styles.sheetHead}>
                  <Text style={styles.sheetTitle}>각재 찾기</Text>
                  <PressableScale
                    onPress={() => setHelpOpen(false)}
                    style={styles.sheetClose}
                    haptic="light"
                    accessibilityRole="button"
                    accessibilityLabel="도움말 닫기">
                    <Ionicons name="close" size={20} color={D.ink} />
                  </PressableScale>
                </View>

                <Text style={styles.sheetSection}>사용법 · 한계</Text>
                <Text style={styles.sheetBody}>{STUD_USAGE_TIP}</Text>
                <Text style={styles.sheetBody}>{STUD_CAUTION_TIP}</Text>

                <Text style={styles.sheetSection}>민감도</Text>
                <View style={styles.chipRow}>
                  {STUD_SENSITIVITY_KEYS.map((key) => {
                    const s = STUD_SENSITIVITY[key];
                    const on = key === sensitivity;
                    return (
                      <PressableScale
                        key={key}
                        onPress={() => setSensitivity(key)}
                        style={[styles.chip, on && styles.chipOn]}
                        haptic="light"
                        accessibilityRole="button"
                        accessibilityLabel={`민감도 ${s.label}, ${s.note}`}
                        accessibilityState={{ selected: on }}>
                        <Text style={[styles.chipLabel, on && styles.chipLabelOn]}>{s.label}</Text>
                        <Text style={[styles.chipNote, on && styles.chipNoteOn]}>{s.note}</Text>
                      </PressableScale>
                    );
                  })}
                </View>

                <View style={styles.chipRow}>
                  <PressableScale
                    onPress={() => {
                      vibrateLight();
                      setHapticOn((v) => !v);
                    }}
                    style={[styles.chip, hapticOn && styles.chipOn]}
                    haptic="none"
                    accessibilityRole="button"
                    accessibilityLabel={hapticOn ? '진동 끄기' : '진동 켜기'}
                    accessibilityState={{ selected: hapticOn }}>
                    <Text style={[styles.chipLabel, hapticOn && styles.chipLabelOn]}>
                      {hapticOn ? '진동 켜짐' : '진동 꺼짐'}
                    </Text>
                  </PressableScale>
                  <PressableScale
                    onPress={() => setSoundOn((v) => !v)}
                    style={[styles.chip, soundOn && styles.chipOn]}
                    haptic="light"
                    accessibilityRole="button"
                    accessibilityLabel={soundOn ? '삑 소리 끄기' : '삑 소리 켜기'}
                    accessibilityState={{ selected: soundOn }}>
                    <Text style={[styles.chipLabel, soundOn && styles.chipLabelOn]}>
                      {soundOn ? '삑 소리 켜짐' : '삑 소리 꺼짐'}
                    </Text>
                  </PressableScale>
                </View>

                <View style={styles.findHead}>
                  <Text style={styles.sheetSection}>찾은 기록{findings.length > 0 ? ` ${findings.length}곳` : ''}</Text>
                  {findings.length > 0 ? (
                    <PressableScale
                      onPress={() => setFindings([])}
                      style={styles.clearBtn}
                      haptic="light"
                      accessibilityRole="button"
                      accessibilityLabel="찾은 기록 지우기">
                      <Text style={styles.clearText}>기록 지우기</Text>
                    </PressableScale>
                  ) : null}
                </View>
                {findings.length === 0 ? (
                  <Text style={styles.sheetBody}>
                    아직 기록이 없어요. 문턱을 넘었다가 내려오면 자동으로 여기에 쌓여요.
                  </Text>
                ) : (
                  findings.map((f, i) => (
                    <View key={f.id} style={styles.findRow}>
                      <View style={styles.findLeft}>
                        <Text style={styles.findTitle}>{findingTitle(f.id)}</Text>
                        <Text style={styles.findSub}>
                          {formatClock(f.at)} · {formatGap(findingGapSec(f, findings[i + 1]))}
                        </Text>
                      </View>
                      <Text style={styles.findDelta}>{formatDelta(f.peakDelta)}</Text>
                    </View>
                  ))
                )}
                <Text style={styles.sheetFoot}>
                  기록의 시간 간격으로 벽 한 곡면에 나사가 대략 몇 초 간격인지 가늠할 수 있어요.
                </Text>
              </ScrollView>
            </SafeAreaView>
          </View>
        </View>
      </Modal>
    </Animated.View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
  root: { flex: 1, backgroundColor: D.bg },
  safe: { flex: 1 },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 6,
    paddingBottom: 4,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  brandText: { color: D.ink3, fontSize: 13, lineHeight: 18, fontWeight: '700', letterSpacing: 0.4 },
  helpBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: D.panel2,
    borderWidth: 1,
    borderColor: D.line,
    alignItems: 'center',
    justifyContent: 'center',
  },

  stage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    gap: 12,
  },

  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: D.panel,
    borderWidth: 1,
    borderColor: D.line,
  },
  statusPillFound: { backgroundColor: D.limeDim, borderColor: D.lime },
  statusPillRising: { backgroundColor: 'rgba(255,176,32,0.14)', borderColor: D.warm },
  statusPillCal: { backgroundColor: D.limeDim, borderColor: D.lime },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 16, lineHeight: 22, fontWeight: '700' },

  readoutWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 150,
    alignSelf: 'stretch',
  },
  glow: {
    position: 'absolute',
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: 'rgba(200,255,62,0.20)',
  },
  bigNumber: {
    fontSize: 88,
    lineHeight: 100,
    fontWeight: '800',
    letterSpacing: -2,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  bigUnit: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: D.ink3, marginTop: -4 },
  caption: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: D.ink3, textAlign: 'center' },

  gaugeWrap: { alignSelf: 'stretch', gap: 8, marginTop: 4 },
  gaugeTrack: {
    height: 46,
    borderRadius: 23,
    backgroundColor: D.track,
    borderWidth: 1,
    borderColor: D.line2,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  gaugeTrackFound: { borderColor: D.lime },
  gaugeFill: { height: '100%', borderRadius: 23 },
  gaugeThreshold: {
    position: 'absolute',
    left: '50%',
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: 'rgba(255,255,255,0.45)',
  },
  gaugeLabels: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
  gaugeLabel: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: D.ink4 },

  metaRow: { flexDirection: 'row', alignSelf: 'stretch', marginTop: 6 },
  metaCol: { flex: 1, alignItems: 'center', gap: 2 },
  metaLabel: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: D.ink4 },
  metaVal: { fontSize: 19, lineHeight: 25, fontWeight: '700', color: D.ink2, fontVariant: ['tabular-nums'] },

  tapHint: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: D.ink4, marginTop: 4 },
  offlineText: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
    color: D.hot,
    textAlign: 'center',
    marginTop: 4,
    paddingHorizontal: 8,
  },

  footer: { alignItems: 'center', paddingBottom: 10, gap: 8 },
  dotsRow: { alignItems: 'center', gap: 6, paddingVertical: 2, paddingHorizontal: 12 },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: D.lime },
  dotMore: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: D.lime },
  dotsText: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: D.ink3 },
  powerBtn: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: D.lime,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: D.lime,
    shadowOpacity: 0.45,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 0 },
    elevation: 12,
  },
  powerLabel: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: D.ink3 },

  /* 도움말 시트 */
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheetScrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.62)' },
  sheet: {
    maxHeight: '84%',
    backgroundColor: D.panel,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: D.line,
  },
  sheetContent: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 28 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  sheetTitle: { fontSize: 22, lineHeight: 29, fontWeight: '800', color: D.ink },
  sheetClose: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: D.panel2,
    borderWidth: 1,
    borderColor: D.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetSection: { fontSize: 17, lineHeight: 23, fontWeight: '700', color: D.ink, marginTop: 16, marginBottom: 8 },
  sheetBody: { fontSize: 16, lineHeight: 24, fontWeight: '500', color: D.ink2, marginBottom: 8 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: D.panel2,
    borderWidth: 1,
    borderColor: D.line,
    gap: 2,
  },
  chipOn: { backgroundColor: D.limeDim, borderColor: D.lime },
  chipLabel: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: D.ink2 },
  chipLabelOn: { color: D.lime },
  chipNote: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: D.ink4 },
  chipNoteOn: { color: D.ink2 },

  findHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  clearBtn: {
    marginTop: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: D.line2,
  },
  clearText: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: D.ink3 },
  findRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: D.line,
    gap: 10,
  },
  findLeft: { flex: 1, minWidth: 0 },
  findTitle: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: D.ink },
  findSub: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: D.ink4, marginTop: 2 },
  findDelta: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: D.lime, fontVariant: ['tabular-nums'] },
  sheetFoot: { fontSize: 13, lineHeight: 19, fontWeight: '500', color: D.ink4, marginTop: 12 },
  }),
);
