import React, { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { Accelerometer } from 'expo-sensors';
import { StatusBar } from 'expo-status-bar';
import { Linking, Modal, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { PressableScale } from '@/components/PressableScale';
import {
  EMPTY_LEVEL_READING,
  LEVEL_EXIT_TOLERANCE_DEG,
  LEVEL_SENSOR_INTERVAL_MS,
  LEVEL_SMOOTH_ALPHA,
  LEVEL_TOLERANCE_DEG,
  formatDegrees,
  levelFromAccel,
  levelHint,
  levelModeLabel,
  lowPassAccel,
  nextLevelTick,
  toggleLevelMode,
  type AccelSample,
  type LevelMode,
  type LevelReading,
} from '@/domain/laserLevel';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 카메라 레이저 레벨 — 도구 탭의 「카메라 레이저 레벨」을 누르면 화면을 거의 꽉 채우는
 * 전용 레이저 레벨기 화면으로 바로 열린다(풀스크린 모달, 아래에서 올라옴).
 *  · 후면 카메라 실시간 화면 위 십자선(수평↔수직) · 큰 0.0° 각도
 *  · ±0.5° 안이면 선이 라임색으로 켜지고 글로우가 맥동 + "틱" 진동
 *  · 조작은 수평/수직 전환과 화면 아래 큰 원형 전원(끄기) 버튼 — 누르면 아래로 슥 내려가며 닫힌다
 *  · 각도·진동 판단은 src/domain/laserLevel.ts 의 순수 함수, 센서는 expo-sensors Accelerometer
 *  · 새 네이티브 모듈·권한 문구 없이 JS 만으로 동작한다(빌드 20+ OTA)
 */

const LIME_BRIGHT = '#C8FF3E';
const LINE_IDLE = 'rgba(255,255,255,0.32)';
const LINE_ACTIVE = 'rgba(255,255,255,0.94)';
/** 끄기 버튼을 누른 뒤 슬라이드 다운 애니메이션을 기다리는 시간(ms) */
const CLOSE_ANIM_MS = 420;

export function CameraLaserLevelTool({ onClose }: { onClose: () => void }) {
  const [visible, setVisible] = useState(true);
  const finishedRef = useRef(false);

  const finish = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onClose();
  };

  // 끄기 → Modal 을 slide 애니메이션으로 아래로 내리고, 끝나면 부모가 도구 화면을 내린다
  const requestClose = () => {
    setVisible(false);
    setTimeout(finish, CLOSE_ANIM_MS);
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={requestClose}
      onDismiss={finish}
    >
      <CameraLaserLevelScreen onClose={requestClose} />
    </Modal>
  );
}

export default CameraLaserLevelTool;

function CameraLaserLevelScreen({ onClose }: { onClose: () => void }) {
  useThemeVersion();
  useKeepAwake();
  const insets = useSafeAreaInsets();

  const [camPerm, requestCamPerm] = useCameraPermissions();
  const [permBusy, setPermBusy] = useState(false);
  const [permDenied, setPermDenied] = useState(false);
  const [sensorOk, setSensorOk] = useState(true);

  const [mode, setMode] = useState<LevelMode>('horizontal');
  const [reading, setReading] = useState<LevelReading>(EMPTY_LEVEL_READING);
  const [helpOpen, setHelpOpen] = useState(false);

  const modeRef = useRef<LevelMode>('horizontal');
  const insideRef = useRef(false);
  const filterRef = useRef<AccelSample | null>(null);
  const askedRef = useRef(false);

  const granted = !!camPerm?.granted;
  const aligned = reading.inTolerance;
  const horizontalActive = mode === 'horizontal';

  // 맞음 상태에서 글로우가 살아 숨쉬듯 맥동한다 (라임 초록으로 확 켜짐)
  const glow = useSharedValue(0);
  useEffect(() => {
    if (aligned) {
      glow.value = withRepeat(withTiming(1, { duration: 520, easing: Easing.inOut(Easing.quad) }), -1, true);
    } else {
      glow.value = withTiming(0, { duration: 160 });
    }
  }, [aligned, glow]);
  const beamStyle = useAnimatedStyle(() => ({ opacity: 0.25 + glow.value * 0.75 }));

  // 처음 열 때 카메라 권한이 아직 없으면 한 번만 시스템 권한 창을 띄운다
  useEffect(() => {
    if (!camPerm || camPerm.granted || !camPerm.canAskAgain || askedRef.current) return;
    askedRef.current = true;
    requestCamPerm()
      .then((res) => {
        if (!res.granted) setPermDenied(true);
      })
      .catch(() => setPermDenied(true));
  }, [camPerm, requestCamPerm]);

  // 가속도계 구독 — 화면이 열려 있는 동안만. 언마운트(끄기)되면 반드시 해제한다.
  useEffect(() => {
    if (!granted) return;
    let cancelled = false;
    let sub: { remove: () => void } | null = null;

    try {
      Accelerometer.setUpdateInterval(LEVEL_SENSOR_INTERVAL_MS);
    } catch {
      /* 웹 등에서 미지원 */
    }

    Accelerometer.isAvailableAsync()
      .then((ok) => {
        if (cancelled) return;
        if (!ok) {
          setSensorOk(false);
          return;
        }
        setSensorOk(true);
        sub = Accelerometer.addListener((m) => {
          const smooth = lowPassAccel(filterRef.current, { x: m.x, y: m.y, z: m.z }, LEVEL_SMOOTH_ALPHA);
          filterRef.current = smooth;
          const r = levelFromAccel(smooth, modeRef.current, LEVEL_TOLERANCE_DEG);
          setReading(r);

          // 눕혀진 상태(수평 모드)나 잘못된 값은 "밖"으로 보고 진동하지 않는다
          const usable = r.valid && !(modeRef.current === 'horizontal' && r.flat);
          const res = nextLevelTick(
            insideRef.current,
            usable ? r.error : Number.POSITIVE_INFINITY,
            LEVEL_TOLERANCE_DEG,
            LEVEL_EXIT_TOLERANCE_DEG,
          );
          insideRef.current = res.inside;
          if (res.tick && Platform.OS !== 'web') {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
          }
        });
      })
      .catch(() => {
        if (!cancelled) setSensorOk(false);
      });

    return () => {
      cancelled = true;
      sub?.remove();
      sub = null;
    };
  }, [granted]);

  const switchMode = (next: LevelMode) => {
    if (next === modeRef.current) return;
    if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
    modeRef.current = next;
    insideRef.current = false;
    filterRef.current = null;
    setMode(next);
  };

  const askPermission = async () => {
    setPermBusy(true);
    setPermDenied(false);
    try {
      const res = await requestCamPerm();
      if (!res.granted) setPermDenied(true);
    } catch {
      setPermDenied(true);
    } finally {
      setPermBusy(false);
    }
  };

  const activeColor = aligned ? LIME_BRIGHT : LINE_ACTIVE;
  const hLineColor = horizontalActive ? activeColor : LINE_IDLE;
  const vLineColor = horizontalActive ? LINE_IDLE : activeColor;

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      {granted ? (
        <CameraView style={StyleSheet.absoluteFill} facing="back" />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.darkBg]} />
      )}

      {/* ── 십자선 · 중앙 목표 마커 (맞으면 글로우 빔이 맥동) ── */}
      {granted ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {aligned && horizontalActive ? <Animated.View style={[styles.beamH, beamStyle]} /> : null}
          {aligned && !horizontalActive ? <Animated.View style={[styles.beamV, beamStyle]} /> : null}
          <View
            style={[
              styles.hLine,
              { backgroundColor: hLineColor, height: horizontalActive ? 3 : 2, marginTop: horizontalActive ? -1.5 : -1 },
              aligned && horizontalActive ? styles.lineGlow : null,
            ]}
          />
          <View
            style={[
              styles.vLine,
              { backgroundColor: vLineColor, width: horizontalActive ? 2 : 3, marginLeft: horizontalActive ? -1 : -1.5 },
              aligned && !horizontalActive ? styles.lineGlow : null,
            ]}
          />
          <View style={[styles.ring, { borderColor: activeColor }, aligned ? styles.ringGlow : null]} />
          <View style={[styles.dot, { backgroundColor: activeColor }]} />
        </View>
      ) : null}

      {/* ── 상단: 작은 표시 + ? 도움말 (닫기는 아래 전원 버튼) ── */}
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.topTag} pointerEvents="none">
          <View style={[styles.tagDot, { backgroundColor: aligned ? LIME_BRIGHT : 'rgba(255,255,255,0.6)' }]} />
          <Text style={styles.topTagText}>{granted ? `레이저 레벨 · ${levelModeLabel(mode)}` : '레이저 레벨'}</Text>
        </View>
        <PressableScale
          onPress={() => setHelpOpen(true)}
          style={styles.helpBtn}
          haptic="light"
          accessibilityLabel="사용법 보기"
        >
          <Text style={styles.helpBtnText}>?</Text>
        </PressableScale>
      </View>

      {/* ── 권한 없음: 전체 화면 안내 ── */}
      {!granted ? (
        <View style={[styles.permWrap, { paddingTop: insets.top, paddingBottom: insets.bottom + 120 }]}>
          <View style={styles.permCard}>
            <View style={styles.permIcon}>
              <Ionicons name="camera-outline" size={34} color={LIME_BRIGHT} />
            </View>
            <Text style={styles.permTitle}>카메라 권한이 필요해요</Text>
            <Text style={styles.permBody}>
              카메라 화면 위에 레이저 기준선을 띄우려면 카메라 접근 권한을 허용해 주세요.{'\n'}
              허용하면 바로 레이저 레벨기 화면이 열려요.
            </Text>
            {permDenied ? <Text style={styles.permWarn}>권한이 허용되지 않았어요. 아래 버튼으로 다시 허용해 주세요.</Text> : null}
            {camPerm?.canAskAgain === false ? (
              <PressableScale
                onPress={() => {
                  Linking.openSettings().catch(() => {});
                }}
                style={styles.permBtn}
                haptic="medium"
              >
                <Text style={styles.permBtnText}>설정에서 카메라 권한 켜기</Text>
              </PressableScale>
            ) : (
              <PressableScale onPress={askPermission} style={styles.permBtn} haptic="medium" disabled={permBusy}>
                <Text style={styles.permBtnText}>{permBusy ? '권한 창 여는 중…' : '카메라 권한 허용'}</Text>
              </PressableScale>
            )}
          </View>
        </View>
      ) : (
        <>
          {/* ── 큰 각도 표시 ── */}
          <View style={[styles.readout, { top: insets.top + 62 }]} pointerEvents="none">
            <Text style={[styles.angleText, { color: aligned ? LIME_BRIGHT : '#FFFFFF' }]}>
              {reading.valid ? formatDegrees(reading.error) : '– . – °'}
            </Text>
            <Text style={[styles.statusText, { color: aligned ? LIME_BRIGHT : 'rgba(255,255,255,0.94)' }]}>
              {levelHint(reading, mode)}
            </Text>
            <Text style={styles.subAngles}>
              좌우 {formatDegrees(reading.roll)}  ·  앞뒤 {formatDegrees(reading.pitch)}
            </Text>
          </View>
        </>
      )}

      {/* ── 하단: 수평↔수직 전환 · 큰 원형 전원(끄기) 버튼 ── */}
      <View style={[styles.bottomWrap, { paddingBottom: insets.bottom + 10 }]} pointerEvents="box-none">
        {granted && !sensorOk ? (
          <Text style={styles.sensorWarn}>이 기기에서는 기울기 센서를 쓸 수 없어요.</Text>
        ) : null}

        {granted ? (
          <>
            <View style={styles.segment}>
              {(['horizontal', 'vertical'] as LevelMode[]).map((m) => {
                const on = mode === m;
                return (
                  <PressableScale
                    key={m}
                    onPress={() => switchMode(m)}
                    style={[styles.segBtn, on && styles.segBtnOn]}
                    haptic="light"
                    accessibilityLabel={m === 'horizontal' ? '수평 모드' : '수직 모드'}
                  >
                    <Ionicons
                      name={m === 'horizontal' ? 'swap-horizontal' : 'swap-vertical'}
                      size={22}
                      color={on ? colors.onLime : 'rgba(255,255,255,0.92)'}
                    />
                    <Text style={[styles.segText, on && styles.segTextOn]}>{levelModeLabel(m)}</Text>
                  </PressableScale>
                );
              })}
            </View>
            <Text style={styles.footHint}>
              {horizontalActive
                ? '가로 십자선을 수평 기준에 맞추세요 · ±0.5° 안에 들면 라임색과 진동'
                : '폰을 세워 세로 십자선을 수직 기준에 맞추세요 · ±0.5° 안에 들면 라임색과 진동'}
            </Text>
          </>
        ) : null}

        {/* 끄기 — 전원 아이콘의 큰 원형 버튼. 누르면 화면이 아래로 슬라이드하며 닫힌다 */}
        <View style={styles.powerWrap}>
          <PressableScale
            onPress={onClose}
            style={styles.powerBtn}
            haptic="medium"
            pressedScale={0.93}
            accessibilityLabel="레이저 레벨 끄기"
          >
            <Ionicons name="power" size={44} color={colors.onLime} />
          </PressableScale>
          <Text style={styles.powerLabel}>끄기</Text>
        </View>
      </View>

      {/* ── 도움말 시트 (?) ── */}
      <Modal visible={helpOpen} transparent animationType="fade" onRequestClose={() => setHelpOpen(false)}>
        <PressableScale onPress={() => setHelpOpen(false)} style={styles.helpBackdrop} haptic="none">
          <View style={[styles.helpSheet, { paddingBottom: insets.bottom + sp.lg }]}>
            <Text style={styles.helpTitle}>카메라 레이저 레벨 사용법</Text>
            <Text style={styles.helpLine}>· 수평 모드 — 폰을 세워 가로 십자선을 벽·문틀·창틀의 수평 라인에 맞춥니다.</Text>
            <Text style={styles.helpLine}>· 수직 모드 — 폰을 세로로 세워 세로 십자선을 문틀·기둥의 수직 라인에 맞춥니다.</Text>
            <Text style={styles.helpLine}>· 각도가 ±0.5° 안에 들어오면 선이 라임색으로 켜지고 한 번 “틱” 진동이 울립니다(벗어났다 다시 들어올 때만).</Text>
            <Text style={styles.helpLine}>· 위쪽 큰 숫자는 현재 모드의 오차, 그 아래는 좌우(롤)·앞뒤(피치) 기울기입니다.</Text>
            <Text style={styles.helpNote}>
              휴대폰 가속도 센서 기준이라 ±0.5~1° 정도 오차가 있을 수 있어요. 정밀 시공 기준은 레이저 레벨기로 한 번 더 확인해 주세요.
            </Text>
            <PressableScale onPress={() => setHelpOpen(false)} style={styles.helpClose} haptic="light">
              <Text style={styles.helpCloseText}>알겠어요</Text>
            </PressableScale>
          </View>
        </PressableScale>
      </Modal>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: '#000000' },
    darkBg: { backgroundColor: '#0A0B0C' },

    // 십자선 · 목표 마커
    beamH: { position: 'absolute', left: 0, right: 0, top: '50%', marginTop: -16, height: 32, backgroundColor: 'rgba(200,255,62,0.22)' },
    beamV: { position: 'absolute', top: 0, bottom: 0, left: '50%', marginLeft: -16, width: 32, backgroundColor: 'rgba(200,255,62,0.22)' },
    hLine: { position: 'absolute', left: 0, right: 0, top: '50%' },
    vLine: { position: 'absolute', top: 0, bottom: 0, left: '50%' },
    lineGlow: { shadowColor: LIME_BRIGHT, shadowOpacity: 1, shadowRadius: 12, shadowOffset: { width: 0, height: 0 } },
    ring: {
      position: 'absolute',
      left: '50%',
      top: '50%',
      width: 64,
      height: 64,
      marginLeft: -32,
      marginTop: -32,
      borderRadius: 32,
      borderWidth: 2.5,
      backgroundColor: 'transparent',
    },
    ringGlow: { shadowColor: LIME_BRIGHT, shadowOpacity: 1, shadowRadius: 12, shadowOffset: { width: 0, height: 0 } },
    dot: {
      position: 'absolute',
      left: '50%',
      top: '50%',
      width: 8,
      height: 8,
      marginLeft: -4,
      marginTop: -4,
      borderRadius: 4,
    },

    // 상단 바
    topBar: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      paddingHorizontal: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    topTag: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(10,11,12,0.62)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.16)',
    },
    tagDot: { width: 8, height: 8, borderRadius: 4 },
    topTagText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
    helpBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(10,11,12,0.62)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.18)',
    },
    helpBtnText: { fontSize: 20, fontWeight: '800', color: '#FFFFFF' },

    // 큰 각도 표시
    readout: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 16 },
    angleText: {
      fontSize: 64,
      lineHeight: 72,
      fontWeight: '800',
      letterSpacing: -1.5,
      textShadowColor: 'rgba(0,0,0,0.65)',
      textShadowOffset: { width: 0, height: 2 },
      textShadowRadius: 8,
    },
    statusText: {
      fontSize: 18,
      fontWeight: '800',
      marginTop: 2,
      textShadowColor: 'rgba(0,0,0,0.65)',
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 6,
    },
    subAngles: {
      fontSize: 14,
      fontWeight: '700',
      color: 'rgba(255,255,255,0.82)',
      marginTop: 5,
      textShadowColor: 'rgba(0,0,0,0.65)',
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 5,
    },

    // 하단 모드 전환 + 전원
    bottomWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, alignItems: 'stretch', gap: 8 },
    sensorWarn: { fontSize: 14, fontWeight: '700', color: colors.gold, textAlign: 'center' },
    segment: {
      flexDirection: 'row',
      gap: 6,
      padding: 5,
      borderRadius: radius.xxl,
      backgroundColor: 'rgba(10,11,12,0.8)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.16)',
    },
    segBtn: {
      flex: 1,
      minHeight: 56,
      borderRadius: radius.xl,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: 'transparent',
    },
    segBtnOn: { backgroundColor: colors.lime },
    segText: { fontSize: 20, fontWeight: '800', color: 'rgba(255,255,255,0.92)' },
    segTextOn: { color: colors.onLime },
    footHint: {
      fontSize: 13.5,
      fontWeight: '700',
      color: 'rgba(255,255,255,0.82)',
      textAlign: 'center',
      lineHeight: 19,
      textShadowColor: 'rgba(0,0,0,0.7)',
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 4,
    },
    powerWrap: { alignItems: 'center', marginTop: 6, gap: 4 },
    powerBtn: {
      width: 88,
      height: 88,
      borderRadius: 44,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: '#C8FF3E',
      borderWidth: 4,
      borderColor: 'rgba(10,11,12,0.9)',
      shadowColor: '#C8FF3E',
      shadowOpacity: 0.65,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 0 },
      elevation: 10,
    },
    powerLabel: {
      fontSize: 15,
      fontWeight: '800',
      color: '#FFFFFF',
      textShadowColor: 'rgba(0,0,0,0.7)',
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 4,
    },

    // 권한 화면
    permWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
    permCard: {
      width: '100%',
      maxWidth: 420,
      alignItems: 'center',
      padding: sp.xxl,
      borderRadius: radius.xxl,
      backgroundColor: 'rgba(18,20,22,0.96)',
      borderWidth: 1,
      borderColor: colors.cardBorder,
      gap: 12,
    },
    permIcon: {
      width: 68,
      height: 68,
      borderRadius: 34,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    permTitle: { fontSize: 22, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
    permBody: { fontSize: 16, lineHeight: 24, fontWeight: '500', color: 'rgba(255,255,255,0.84)', textAlign: 'center' },
    permWarn: { fontSize: 14.5, fontWeight: '700', color: colors.gold, textAlign: 'center' },
    permBtn: {
      alignSelf: 'stretch',
      minHeight: 54,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
      marginTop: 6,
    },
    permBtnText: { fontSize: 17, fontWeight: '800', color: colors.onLime },

    // 도움말 시트
    helpBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
    helpSheet: {
      padding: sp.xl,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      backgroundColor: '#141618',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.14)',
      gap: 9,
    },
    helpTitle: { fontSize: 20, fontWeight: '800', color: '#FFFFFF', marginBottom: 2 },
    helpLine: { fontSize: 15.5, lineHeight: 23, fontWeight: '600', color: 'rgba(255,255,255,0.88)' },
    helpNote: { fontSize: 14, lineHeight: 21, fontWeight: '500', color: 'rgba(255,255,255,0.66)', marginTop: 4 },
    helpClose: {
      minHeight: 52,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
      marginTop: 10,
    },
    helpCloseText: { fontSize: 17, fontWeight: '800', color: colors.onLime },
  }),
);
